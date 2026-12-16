import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoomAgentClient } from '../src/api/roomAgentClient';
import { WindowsUpdateStatus } from '../src/api/models';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { DEMO_WINDOWS_UPDATE } from '../src/state/demoData';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';

const RESTART_TITLE = 'Restart PC?';
const RESTART_BODY =
  'Unsaved work may stop the restart. Cerberus comes back only after Windows signs you in.';

export default function WindowsUpdateScreen() {
  const vm = usePCRemote();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<WindowsUpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { isDemoMode, pcOnline, pcHost, pcPort, bearerToken } = vm;
  const passwordMissing =
    !isDemoMode && pcOnline && vm.health?.authEnabled === false;
  const available = pcOnline && !passwordMissing;

  const run = useCallback(
    async (op?: (client: RoomAgentClient) => Promise<void>) => {
      if (isDemoMode) {
        setStatus((prev) => prev ?? DEMO_WINDOWS_UPDATE);
        return;
      }
      const client = new RoomAgentClient({
        pcHost,
        pcPort,
        bearerToken,
        pcMac: '',
        broadcastIp: '',
        wakeTimeoutSeconds: 0,
      });
      try {
        if (op) await op(client);
        setStatus(await client.fetchWindowsUpdate());
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [isDemoMode, pcHost, pcPort, bearerToken]
  );

  useFocusEffect(
    useCallback(() => {
      if (available) void run();
    }, [available, run])
  );

  const working = Boolean(status && status.state !== 'idle');
  useEffect(() => {
    if (!available || !working) return;
    const id = setInterval(() => void run(), 2000);
    return () => clearInterval(id);
  }, [available, working, run]);

  const confirmRestart = () => {
    triggerHaptic('warning');
    const restart = () => void run((c) => c.restartPC());
    if (Platform.OS === 'web') {
      if (window.confirm(`${RESTART_TITLE}\n\n${RESTART_BODY}`)) restart();
      return;
    }
    Alert.alert(RESTART_TITLE, RESTART_BODY, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Restart Now', style: 'destructive', onPress: restart },
    ]);
  };

  let headline = 'Loading…';
  if (!pcOnline) headline = 'PC is offline';
  else if (passwordMissing) headline = 'Password required';
  else if (status?.state === 'checking') headline = 'Checking for updates…';
  else if (status && working) {
    const verb = status.state === 'installing' ? 'Installing' : 'Downloading';
    headline = status.total
      ? `${verb} ${status.current} of ${status.total}…`
      : 'Checking for updates…';
  } else if (status?.rebootRequired) headline = 'Restart required';
  else if (status?.updates.length) {
    headline = `${status.updates.length} update${status.updates.length === 1 ? '' : 's'} available`;
  } else if (status) {
    headline = status.lastCheckedUtc ? 'Up to date' : 'Not checked yet';
  }

  const button = (
    label: string,
    onPress: () => void,
    disabled: boolean,
    color: string = Colors.text
  ) => (
    <SteamPressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </SteamPressable>
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[
        styles.content,
        { paddingLeft: 14 + insets.left, paddingRight: 14 + insets.right },
      ]}
    >
      <SteamSurface featured>
        <View style={styles.card}>
          <Text style={styles.headline}>{headline}</Text>
          {passwordMissing ? (
            <Text style={styles.detail}>
              Set a password in CerberusService Setup to manage Windows Update.
            </Text>
          ) : null}
          {status?.lastCheckedUtc ? (
            <Text style={styles.detail}>
              Last checked {new Date(status.lastCheckedUtc).toLocaleString()}
            </Text>
          ) : null}
          {status?.message ? (
            <Text style={styles.detail}>{status.message}</Text>
          ) : null}
          {error || status?.error ? (
            <Text style={styles.error}>{error || status?.error}</Text>
          ) : null}
        </View>
      </SteamSurface>

      <View style={styles.actions}>
        {button(
          'CHECK',
          () => void run((c) => c.checkWindowsUpdate()),
          !available || working || isDemoMode
        )}
        {button(
          'INSTALL',
          () => void run((c) => c.installWindowsUpdates()),
          !available || working || isDemoMode || !status?.updates.length
        )}
        {button(
          'RESTART',
          confirmRestart,
          !available || working || isDemoMode,
          Colors.orange
        )}
      </View>

      {status?.updates.map((update) => (
        <View key={update.id} style={styles.row}>
          <Text style={styles.rowTitle}>{update.title}</Text>
          <Text style={styles.detail}>Up to {update.sizeMb} MB</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
    paddingVertical: 14,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  card: { padding: 16, gap: 6 },
  headline: { fontSize: 16, fontWeight: '700', color: Colors.textBright },
  detail: { fontSize: 12, color: Colors.textSecondary },
  error: { fontSize: 12, color: Colors.red },
  actions: { flexDirection: 'row', gap: 8 },
  button: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  buttonText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.7 },
  disabled: { opacity: 0.45 },
  row: {
    padding: 12,
    gap: 4,
    borderRadius: Radii.xs,
    backgroundColor: Colors.sidebar,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  rowTitle: { fontSize: 13, color: Colors.text },
});
