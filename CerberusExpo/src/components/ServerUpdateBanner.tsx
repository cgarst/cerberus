import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { isUpdateInProgress, ServerUpdate } from '../state/serverUpdate';
import { usePCRemote } from '../state/usePCRemote';
import { Colors, Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { SteamPressable } from './SteamSurface';

function describe(update: ServerUpdate): { title: string; message: string } {
  switch (update.phase) {
    case 'starting':
      return { title: 'Updating server', message: 'Checking for the update…' };
    case 'downloading':
      return {
        title: 'Updating server',
        message: `Downloading update… ${update.percent ?? 0}%`,
      };
    case 'installing':
      return {
        title: 'Updating server',
        message: 'Installing. Your PC will reconnect in a moment.',
      };
    case 'succeeded':
      return {
        title: 'Server updated',
        message: `Your PC now runs v${update.version}.`,
      };
    case 'failed':
      return {
        title: 'Server update failed',
        message: update.error ?? 'The server update failed.',
      };
    case 'unconfirmed':
      return {
        title: "Couldn't confirm the update",
        message: 'Check the Cerberus tray icon on your PC.',
      };
  }
}

/** Follows a server update from the offer through to a confirmed result. */
export function ServerUpdateBanner() {
  const vm = usePCRemote();
  const update = vm.serverUpdate;
  const advisory = vm.serverUpdateAdvisory;
  if (!update && !advisory) return null;

  const busy = isUpdateInProgress(update);
  const succeeded = update?.phase === 'succeeded';
  const { title, message } = update
    ? describe(update)
    : {
        title: advisory?.canInstallUpdate
          ? 'Server update available'
          : 'Server Update Required',
        message: advisory?.message ?? '',
      };

  let action: string | null = null;
  if (update?.phase === 'failed') {
    action = advisory?.canInstallUpdate ? 'Try again' : null;
  } else if (!update && advisory?.canInstallUpdate) {
    action = 'Update';
  }

  return (
    <View
      style={[styles.banner, succeeded && styles.bannerSucceeded]}
      accessibilityLiveRegion="polite"
    >
      <Ionicons
        name={succeeded ? 'checkmark-circle' : 'arrow-up-circle'}
        size={18}
        color={succeeded ? Colors.steamGreenBright : Colors.orange}
      />
      <View style={styles.textWrap}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.message}>{message}</Text>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={Colors.textBright} />
      ) : null}
      {action ? (
        <SteamPressable
          onPress={() => {
            triggerHaptic('medium');
            void vm.updateServerNow();
          }}
          style={styles.action}
        >
          <Text style={styles.actionText}>{action}</Text>
        </SteamPressable>
      ) : null}
      {!busy && !succeeded ? (
        <SteamPressable
          onPress={
            update ? vm.dismissServerUpdate : vm.dismissServerUpdateAdvisory
          }
          accessibilityLabel="Dismiss"
          hitSlop={8}
        >
          <Ionicons name="close" size={16} color={Colors.textSecondary} />
        </SteamPressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: Radii.sm,
    backgroundColor: Colors.orangeBg,
    borderWidth: 1,
    borderColor: Colors.orangeBorder,
  },
  bannerSucceeded: {
    backgroundColor: Colors.surfaceElevated,
    borderColor: Colors.steamGreenBright,
  },
  textWrap: { flex: 1, gap: 2 },
  title: { fontSize: 13, fontWeight: '700', color: Colors.textBright },
  message: { fontSize: 12, color: Colors.text, lineHeight: 17 },
  action: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.xs,
    backgroundColor: Colors.orange,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontSize: 12, fontWeight: '700', color: Colors.textBright },
});
