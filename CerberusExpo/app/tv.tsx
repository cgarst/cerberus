import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TvButtonName, TvCommand, TvInput, TvState } from '../src/api/models';
import { RoomAgentClient } from '../src/api/roomAgentClient';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { getServerLabel } from '../src/state/storage';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';

const POLL_MS = 5000;

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function Key({
  label,
  icon,
  text,
  caption,
  color = Colors.text,
  disabled,
  onPress,
  style,
}: {
  /** Read by screen readers. */
  label: string;
  icon?: IconName;
  text?: string;
  caption?: string;
  color?: string;
  disabled: boolean;
  onPress: () => void;
  style?: object;
}) {
  return (
    <SteamPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
      disabled={disabled}
      style={[styles.key, style, disabled && styles.disabled]}
    >
      {icon ? <Ionicons name={icon} size={22} color={color} /> : null}
      {text ? <Text style={styles.keyText}>{text}</Text> : null}
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </SteamPressable>
  );
}

function SourceRow({
  label,
  pc,
  current,
  onPress,
}: {
  label: string;
  pc?: boolean;
  current?: boolean;
  onPress: () => void;
}) {
  return (
    <SteamPressable
      accessibilityRole="button"
      accessibilityLabel={pc ? `${label}, PC input` : label}
      accessibilityState={{ selected: Boolean(current) }}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
      style={[styles.source, pc && styles.ok]}
    >
      <View style={styles.sourceName}>
        <Text style={styles.keyText}>{label}</Text>
        {current ? <Ionicons name="checkmark" size={18} color={Colors.steamGreenBright} /> : null}
      </View>
      {pc ? <Text style={styles.caption}>PC Input</Text> : null}
    </SteamPressable>
  );
}

function NumberPad({
  disabled,
  onPress,
}: {
  disabled: boolean;
  onPress: (button: TvButtonName) => void;
}) {
  const rows = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', '']] as const;
  return (
    <View style={styles.pad}>
      {rows.map((keys) => (
        <View key={keys.join('')} style={styles.row}>
          {keys.map((n, i) =>
            n ? (
              <Key key={n} label={n} text={n} disabled={disabled} onPress={() => onPress(n)} />
            ) : (
              <View key={i} style={styles.spacer} />
            )
          )}
        </View>
      ))}
    </View>
  );
}

/**
 * A remote for one TV, reached through the PC it belongs to. On web that is the
 * PC serving the page, at `/tv?tv=<id>&name=<name>`.
 */
export default function TvScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ server: string; tv: string; name: string }>();
  const { servers, activeServerId, settingsLoaded } = usePCRemote();
  const server = servers.find((s) => s.id === (params.server ?? activeServerId));
  // Undefined until first read.
  const [state, setState] = useState<TvState | undefined>(undefined);
  // False for a PC whose Cerberus has no remote buttons.
  const [buttonsSupported, setButtonsSupported] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [numbers, setNumbers] = useState(false);
  // False for a PC whose Cerberus can only select its own input.
  const [inputsSupported, setInputsSupported] = useState(true);
  const [sources, setSources] = useState(false);
  // Undefined while being read.
  const [inputs, setInputs] = useState<TvInput[] | undefined>(undefined);
  const reading = useRef(false);

  const refresh = useCallback(async () => {
    // Before the settings load, the server has no sign-in yet.
    if (!settingsLoaded || !server || reading.current) return;
    reading.current = true;
    const client = new RoomAgentClient(server);
    try {
      const health = await client.fetchHealth(2500);
      setButtonsSupported(Boolean(health.tvRemoteSupported));
      setInputsSupported(Boolean(health.tvInputsSupported));
      setState(await client.fetchTvState(params.tv));
      setReadError(null);
    } catch (err) {
      setState(undefined);
      setReadError(err instanceof Error ? err.message : String(err));
    } finally {
      reading.current = false;
    }
  }, [params.tv, server, settingsLoaded]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = setInterval(() => void refresh(), POLL_MS);
      return () => clearInterval(timer);
    }, [refresh])
  );

  // Opened by its address, the screen renders before the servers are read.
  if (!settingsLoaded) return null;
  if (!server || !params.tv) {
    return <Redirect href="/" />;
  }

  const send = async (command: TvCommand) => {
    try {
      await new RoomAgentClient(server).sendTvCommand(params.tv, command);
      setSendError(null);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : String(err));
    }
    // Power and input changes finish later; the poll picks them up.
    if (command.action !== 'button') void refresh();
  };
  const press = (button: TvButtonName) => void send({ action: 'button', button });

  const toggleSources = async () => {
    setSources(!sources);
    if (sources || !inputsSupported) return;
    setInputs(undefined);
    try {
      setInputs(await new RoomAgentClient(server).fetchTvInputs(params.tv));
      setSendError(null);
    } catch (err) {
      setSources(false);
      setSendError(err instanceof Error ? err.message : String(err));
    }
  };
  const selectInput = (input?: string) => {
    setSources(false);
    void send({ action: 'input', input });
  };

  const reachable = state !== undefined;
  const on = Boolean(state?.on);
  const noNavigation = !on || !buttonsSupported;
  const status = readError
    ? readError
    : state === undefined
    ? 'Checking…'
    : !state.on
    ? 'Off'
    : [
        'On',
        state.volume != null ? `Volume ${state.volume}` : null,
        state.muted ? 'Muted' : null,
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[
        styles.content,
        {
          paddingBottom: 14 + insets.bottom,
          paddingLeft: 14 + insets.left,
          paddingRight: 14 + insets.right,
        },
      ]}
    >
      <Stack.Screen options={{ title: params.name || 'TV Remote' }} />

      <View>
        <Text style={styles.status}>{status}</Text>
        <Text style={styles.status}>via {getServerLabel(server)}</Text>
        {sendError ? <Text style={styles.error}>{sendError}</Text> : null}
        {reachable && !buttonsSupported ? (
          <Text style={styles.status}>
            Update Cerberus on this PC to use the navigation buttons.
          </Text>
        ) : null}
      </View>

      <SteamSurface featured>
        <View style={styles.card}>
          <View style={styles.row}>
            <Key
              label={on ? 'Turn off' : 'Turn on'}
              icon="power"
              caption={on ? 'Off' : 'On'}
              color={on ? Colors.red : Colors.steamGreenBright}
              disabled={!reachable}
              onPress={() => void send({ action: 'power', on: !on })}
            />
            <Key
              label="Source"
              icon="enter-outline"
              caption="Source"
              disabled={!reachable}
              onPress={() => void toggleSources()}
            />
            <Key
              label="Settings"
              icon="settings-outline"
              caption="Settings"
              disabled={noNavigation}
              onPress={() => press('settings')}
            />
          </View>

          {sources ? (
            <View style={styles.pad}>
              {!inputsSupported ? (
                <>
                  <SourceRow label="PC Input" onPress={() => selectInput()} />
                  <Text style={styles.status}>Update Cerberus on this PC to list every input.</Text>
                </>
              ) : inputs === undefined ? (
                <Text style={styles.status}>Reading inputs…</Text>
              ) : (
                inputs.map((input) => (
                  <SourceRow
                    key={input.id}
                    label={input.label}
                    pc={input.pc}
                    current={input.current}
                    onPress={() => selectInput(input.id)}
                  />
                ))
              )}
            </View>
          ) : null}

          <View style={styles.pad}>
            <View style={styles.row}>
              <View style={styles.spacer} />
              <Key label="Up" icon="chevron-up" disabled={noNavigation} onPress={() => press('up')} />
              <View style={styles.spacer} />
            </View>
            <View style={styles.row}>
              <Key label="Left" icon="chevron-back" disabled={noNavigation} onPress={() => press('left')} />
              <Key label="OK" text="OK" disabled={noNavigation} onPress={() => press('ok')} style={styles.ok} />
              <Key label="Right" icon="chevron-forward" disabled={noNavigation} onPress={() => press('right')} />
            </View>
            <View style={styles.row}>
              <View style={styles.spacer} />
              <Key label="Down" icon="chevron-down" disabled={noNavigation} onPress={() => press('down')} />
              <View style={styles.spacer} />
            </View>
          </View>

          <View style={styles.row}>
            <Key label="Back" icon="return-up-back" caption="Back" disabled={noNavigation} onPress={() => press('back')} />
            <Key label="Home" icon="home-outline" caption="Home" disabled={noNavigation} onPress={() => press('home')} />
            <Key label="Exit" icon="close" caption="Exit" disabled={noNavigation} onPress={() => press('exit')} />
          </View>

          <View style={styles.row}>
            <Key
              label="Volume down"
              icon="volume-low"
              caption="Vol −"
              disabled={!on}
              onPress={() => void send({ action: 'volume', direction: 'down' })}
            />
            <Key
              label={state?.muted ? 'Unmute' : 'Mute'}
              icon={state?.muted ? 'volume-high' : 'volume-mute'}
              caption={state?.muted ? 'Unmute' : 'Mute'}
              disabled={!on}
              onPress={() => void send({ action: 'mute', muted: !state?.muted })}
            />
            <Key
              label="Volume up"
              icon="volume-high"
              caption="Vol +"
              disabled={!on}
              onPress={() => void send({ action: 'volume', direction: 'up' })}
            />
          </View>

          <View style={styles.row}>
            <Key label="Channel down" icon="remove" caption="CH −" disabled={noNavigation} onPress={() => press('channeldown')} />
            <Key label="Info" icon="information-circle-outline" caption="Info" disabled={noNavigation} onPress={() => press('info')} />
            <Key label="Channel up" icon="add" caption="CH +" disabled={noNavigation} onPress={() => press('channelup')} />
          </View>

          <View style={styles.row}>
            <Key label="Rewind" icon="play-back" disabled={noNavigation} onPress={() => press('rewind')} />
            <Key label="Play" icon="play" disabled={noNavigation} onPress={() => press('play')} />
            <Key label="Pause" icon="pause" disabled={noNavigation} onPress={() => press('pause')} />
            <Key label="Stop" icon="stop" disabled={noNavigation} onPress={() => press('stop')} />
            <Key label="Fast forward" icon="play-forward" disabled={noNavigation} onPress={() => press('fastforward')} />
          </View>

          <SteamPressable
            onPress={() => {
              triggerHaptic('light');
              setNumbers(!numbers);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: numbers }}
          >
            <Text style={styles.link}>{numbers ? 'Hide numbers' : 'Numbers'}</Text>
          </SteamPressable>
          {numbers ? <NumberPad disabled={noNavigation} onPress={press} /> : null}
        </View>
      </SteamSurface>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
    paddingTop: 14,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  status: { fontSize: 12, color: Colors.textSecondary },
  error: { fontSize: 12, color: Colors.red },
  card: { padding: 14, gap: 14 },
  pad: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  spacer: { flex: 1 },
  key: {
    flex: 1,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  source: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  sourceName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ok: { backgroundColor: Colors.steamBlueBg, borderColor: Colors.steamBlueBorder },
  keyText: { fontSize: 16, fontWeight: '700', color: Colors.textBright },
  caption: { fontSize: 11, fontWeight: '700', color: Colors.textSecondary },
  link: { fontSize: 13, fontWeight: '600', color: Colors.steamBlue, textAlign: 'center' },
  disabled: { opacity: 0.4 },
});
