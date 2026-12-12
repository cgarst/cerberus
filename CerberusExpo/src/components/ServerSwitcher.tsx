import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { getServerLabel } from '../state/storage';
import { usePCRemote } from '../state/usePCRemote';
import { Colors, Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { SteamPressable } from './SteamSurface';

/** Row of server chips. Renders nothing when there is only one server. */
export function ServerSwitcher() {
  const vm = usePCRemote();
  if (vm.isDemoMode || vm.servers.length < 2) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {vm.servers.map((server) => {
        const active = server.id === vm.activeServerId;
        return (
          <SteamPressable
            key={server.id}
            onPress={() => {
              if (active) return;
              triggerHaptic('light');
              vm.selectServer(server.id);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.chip, active && styles.chipActive]}
          >
            <Text
              style={[styles.label, active && styles.labelActive]}
              numberOfLines={1}
            >
              {getServerLabel(server)}
            </Text>
          </SteamPressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 0,
  },
  row: {
    gap: 8,
  },
  chip: {
    maxWidth: 200,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.chrome,
  },
  chipActive: {
    backgroundColor: Colors.steamBlueBg,
    borderColor: Colors.steamBlueBorder,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  labelActive: {
    color: Colors.textBright,
    fontWeight: '700',
  },
});
