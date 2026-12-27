import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { TvButtonName, TvCommand, TvInput, TvState } from '../src/api/models';
import { RoomAgentClient } from '../src/api/roomAgentClient';
import { getServerLabel } from '../src/state/storage';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { Btn, Card, Icon, Row, Screen, T } from '../src/ui/kit';

const POLL_MS = 5000;

function Key({
  label,
  icon,
  text,
  caption,
  color = Colors.text,
  disabled,
  onPress,
}: {
  /** Read by screen readers. */
  label: string;
  icon?: string;
  text?: string;
  caption?: string;
  color?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Btn
      label={label}
      radius={Radii.md}
      disabled={disabled}
      onPress={onPress}
      style={styles.flex}
      contentStyle={styles.key}
    >
      {icon ? <Icon name={icon} size={20} color={color} /> : null}
      {text ? <T s="headline">{text}</T> : null}
      {caption ? (
        <T s="caption2" color={Colors.textSecondary}>
          {caption}
        </T>
      ) : null}
    </Btn>
  );
}

const Gap = () => <View style={styles.flex} />;

/**
 * A remote for one TV, reached through the PC it belongs to. On web that is the
 * PC serving the page, at `/tv?tv=<id>&name=<name>`.
 */
export default function TvScreen() {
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
  const noNav = !on || !buttonsSupported;
  const status =
    readError ??
    (state === undefined
      ? 'Checking…'
      : !state.on
      ? 'Off'
      : ['On', state.volume != null ? `Volume ${state.volume}` : null, state.muted ? 'Muted' : null]
          .filter(Boolean)
          .join(' · '));
  const key = (name: string, icon: string, button: TvButtonName, caption?: string) => (
    <Key label={name} icon={icon} caption={caption} disabled={noNav} onPress={() => press(button)} />
  );
  const digit = (n: TvButtonName | '', i: number) =>
    n ? <Key key={n} label={n} text={n} disabled={noNav} onPress={() => press(n)} /> : <Gap key={i} />;
  const source = (title: string, pc: boolean, input?: string, current?: boolean) => (
    <Btn key={input ?? 'pc'} radius={Radii.md} onPress={() => selectInput(input)} contentStyle={styles.source}>
      <T s="headline">{title}</T>
      {current ? <Icon name="checkmark" color={Colors.steamGreenBright} /> : null}
      <View style={styles.flex} />
      {pc ? (
        <T s="caption2" color={Colors.textSecondary}>
          PC Input
        </T>
      ) : null}
    </Btn>
  );

  return (
    <>
      <Stack.Screen options={{ title: params.name || 'TV Remote' }} />
      <Screen gap={12}>
        <View>
          <T s="caption" color={Colors.textSecondary}>
            {status}
          </T>
          <T s="caption" color={Colors.textSecondary}>
            via {getServerLabel(server)}
          </T>
          {sendError ? (
            <T s="caption" color={Colors.red}>
              {sendError}
            </T>
          ) : null}
          {reachable && !buttonsSupported ? (
            <T s="caption" color={Colors.textSecondary}>
              Update Cerberus on this PC to use the navigation buttons.
            </T>
          ) : null}
        </View>

        <Card>
          <Row>
            <Key
              label="Power"
              icon="power"
              caption={on ? 'Off' : 'On'}
              color={on ? Colors.red : Colors.steamGreenBright}
              disabled={!reachable}
              onPress={() => void send({ action: 'power', on: !on })}
            />
            <Key label="Source" icon="rectangle.on.rectangle" caption="Source" disabled={!reachable} onPress={() => void toggleSources()} />
            {key('Settings', 'gearshape', 'settings', 'Settings')}
          </Row>
          {sources ? (
            <View style={styles.sources}>
              {!inputsSupported ? (
                <>
                  {source('PC Input', false)}
                  <T s="caption" color={Colors.textSecondary}>
                    Update Cerberus on this PC to list every input.
                  </T>
                </>
              ) : inputs === undefined ? (
                <T s="caption" color={Colors.textSecondary}>
                  Reading inputs…
                </T>
              ) : (
                inputs.map((i) => source(i.label, i.pc, i.id, i.current))
              )}
            </View>
          ) : null}
          <Row>
            <Gap />
            {key('Up', 'chevron.up', 'up')}
            <Gap />
          </Row>
          <Row>
            {key('Left', 'chevron.left', 'left')}
            <Key label="OK" text="OK" disabled={noNav} onPress={() => press('ok')} />
            {key('Right', 'chevron.right', 'right')}
          </Row>
          <Row>
            <Gap />
            {key('Down', 'chevron.down', 'down')}
            <Gap />
          </Row>
          <Row>
            {key('Back', 'arrow.uturn.backward', 'back', 'Back')}
            {key('Home', 'house', 'home', 'Home')}
            {key('Exit', 'xmark', 'exit', 'Exit')}
          </Row>
          <Row>
            <Key label="Volume down" icon="speaker.wave.1" caption="Vol −" disabled={!on} onPress={() => void send({ action: 'volume', direction: 'down' })} />
            <Key
              label={state?.muted ? 'Unmute' : 'Mute'}
              icon={state?.muted ? 'speaker.wave.3' : 'speaker.slash'}
              caption={state?.muted ? 'Unmute' : 'Mute'}
              disabled={!on}
              onPress={() => void send({ action: 'mute', muted: !state?.muted })}
            />
            <Key label="Volume up" icon="speaker.wave.3" caption="Vol +" disabled={!on} onPress={() => void send({ action: 'volume', direction: 'up' })} />
          </Row>
          <Row>
            {key('Channel down', 'minus', 'channeldown', 'CH −')}
            {key('Info', 'info.circle', 'info', 'Info')}
            {key('Channel up', 'plus', 'channelup', 'CH +')}
          </Row>
          <Row>
            {key('Rewind', 'backward.fill', 'rewind')}
            {key('Play', 'play.fill', 'play')}
            {key('Pause', 'pause.fill', 'pause')}
            {key('Stop', 'stop.fill', 'stop')}
            {key('Fast forward', 'forward.fill', 'fastforward')}
          </Row>
          <Btn variant="plain" onPress={() => setNumbers(!numbers)} style={styles.numbers}>
            <T color={Colors.steamBlue}>{numbers ? 'Hide numbers' : 'Numbers'}</T>
          </Btn>
          {numbers
            ? ([['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', '']] as const).map((row) => (
                <Row key={row.join('')}>
                  {row.map(digit)}
                </Row>
              ))
            : null}
        </Card>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  key: { flexDirection: 'column', gap: 3, minHeight: 60, paddingHorizontal: 2 },
  source: { minHeight: 50, justifyContent: 'flex-start' },
  sources: { gap: 8 },
  numbers: { alignSelf: 'center' },
});
