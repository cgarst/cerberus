import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { DisplaySummary, TvCommand, TvState } from '../api/models';
import { usePCRemote } from '../state/usePCRemote';
import { Colors, Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { SteamPressable, SteamSurface } from './SteamSurface';

const POLL_MS = 10000;

function TvButton({
  icon,
  label,
  tv,
  onPress,
  disabled = false,
  color = Colors.text,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  tv: string;
  onPress: () => void;
  disabled?: boolean;
  color?: string;
}) {
  return (
    <SteamPressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${tv}`}
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Ionicons name={icon} size={17} color={color} />
      <Text style={styles.buttonText} numberOfLines={1}>
        {label}
      </Text>
    </SteamPressable>
  );
}

function TvCard({ tv }: { tv: DisplaySummary }) {
  const { fetchTvState, sendTvCommand } = usePCRemote();
  // Undefined until first read, null when the PC could not read the TV.
  const [state, setState] = useState<TvState | null | undefined>(undefined);
  const [pending, setPending] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reading = useRef(false);

  const refresh = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    const next = await fetchTvState(tv.id);
    reading.current = false;
    setState(next);
  }, [fetchTvState, tv.id]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const poll = setInterval(() => void refresh(), POLL_MS);
      const pendingTimers = timers.current;
      return () => {
        clearInterval(poll);
        pendingTimers.splice(0).forEach(clearTimeout);
      };
    }, [refresh])
  );

  const run = async (command: TvCommand, label: string | null) => {
    triggerHaptic('light');
    if (label) setPending(label);
    const sent = await sendTvCommand(tv.id, command);
    // Power and input changes finish after the PC has answered.
    const delays = label ? [3000, 9000, 20000] : [0];
    delays.forEach((delay, i) => {
      timers.current.push(
        setTimeout(() => {
          if (i === delays.length - 1 || !sent) setPending(null);
          void refresh();
        }, delay)
      );
    });
  };

  const on = Boolean(state?.on);
  const status =
    pending ??
    (state === undefined
      ? 'Checking…'
      : state === null
      ? 'Unavailable'
      : !state.on
      ? 'Off'
      : [
          'On',
          state.volume != null ? `Volume ${state.volume}` : null,
          state.muted ? 'Muted' : null,
        ]
          .filter(Boolean)
          .join(' · '));

  return (
    <SteamSurface>
      <View style={styles.card}>
        <View style={styles.header}>
          <Ionicons name="tv-outline" size={17} color={Colors.steamBlue} />
          <Text style={styles.name} numberOfLines={1}>
            {tv.name}
          </Text>
          <Text style={styles.status}>{status}</Text>
        </View>
        <View style={styles.row}>
          <TvButton
            icon="power"
            label={on ? 'Off' : 'On'}
            tv={tv.name}
            color={on ? Colors.red : Colors.steamGreenBright}
            onPress={() => void run({ action: 'power', on: !on }, on ? 'Turning off…' : 'Turning on…')}
          />
          <TvButton
            icon="desktop-outline"
            label="PC Input"
            tv={tv.name}
            onPress={() => void run({ action: 'input' }, 'Switching…')}
          />
        </View>
        <View style={styles.row}>
          <TvButton
            icon="volume-low"
            label="Vol −"
            tv={tv.name}
            disabled={!on}
            onPress={() => void run({ action: 'volume', direction: 'down' }, null)}
          />
          <TvButton
            icon={state?.muted ? 'volume-high' : 'volume-mute'}
            label={state?.muted ? 'Unmute' : 'Mute'}
            tv={tv.name}
            disabled={!on}
            onPress={() => void run({ action: 'mute', muted: !state?.muted }, null)}
          />
          <TvButton
            icon="volume-high"
            label="Vol +"
            tv={tv.name}
            disabled={!on}
            onPress={() => void run({ action: 'volume', direction: 'up' }, null)}
          />
        </View>
      </View>
    </SteamSurface>
  );
}

function MonitorRow({ display }: { display: DisplaySummary }) {
  return (
    <SteamSurface>
      <View style={[styles.card, styles.header]}>
        <Ionicons name="desktop-outline" size={17} color={Colors.steamBlue} />
        <Text style={styles.name} numberOfLines={1}>
          {display.name}
        </Text>
        <Text style={styles.status}>
          {display.active ? 'In use' : ''}
        </Text>
      </View>
    </SteamSurface>
  );
}

export function DisplaysSection({ displays }: { displays?: DisplaySummary[] | null }) {
  // Only the current profile's displays. A TV that is off keeps its card, to turn it on.
  const shown = displays?.filter(
    (d) => d.inProfile !== false && (d.connected !== false || d.controllable)
  );
  if (!shown?.length) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionHeader}>DISPLAYS</Text>
      {shown.map((display) =>
        display.controllable ? (
          <TvCard key={display.id} tv={display} />
        ) : (
          <MonitorRow key={display.id} display={display} />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    paddingHorizontal: 2,
    letterSpacing: 0.9,
  },
  card: { padding: 12, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 13, fontWeight: '700', color: Colors.textBright },
  status: { fontSize: 12, color: Colors.textSecondary },
  row: { flexDirection: 'row', gap: 8 },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  buttonText: { fontSize: 12, fontWeight: '700', color: Colors.text },
  disabled: { opacity: 0.45 },
});
