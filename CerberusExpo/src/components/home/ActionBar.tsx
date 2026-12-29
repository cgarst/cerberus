import React from 'react';
import { StyleSheet } from 'react-native';
import { pickedWakeProfile } from '../../state/storage';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors } from '../../theme';
import { BigButton, Btn, Feel, Row, Surface, T } from '../../ui/kit';
import { Segmented } from '../../ui/Segmented';
import { isWakeOnLanSupported } from '../../utils/wakeOnLan';

interface Primary {
  title: string;
  icon: string;
  color: string;
  run: () => void;
  /** The other targets, as quieter buttons above it. */
  others: { title: string; feel?: Feel; run: () => void }[];
}

/** Wake, switch or close the stream: whatever the main button would be now. */
function usePrimaryAction(): { primary: Primary | null; wake: ReturnType<typeof pickedWakeProfile> } {
  const vm = usePCRemote();
  const server = vm.servers.find((s) => s.id === vm.activeServerId);
  const wake = server ? pickedWakeProfile(server, vm.profiles) : undefined;
  const none = { primary: null, wake };
  if (vm.wakeInProgress || !vm.hasCompletedInitialCheck || !vm.pcHost.trim()) return none;

  if (!vm.pcOnline) {
    if (!isWakeOnLanSupported) return none;
    const run = () => (wake ? void vm.switchMode(wake.id) : vm.wakePC());
    return { primary: { title: 'WAKE PC', icon: 'power', color: Colors.steamGreen, run, others: [] }, wake };
  }

  const { health, defaultProfile: fallback, activeProfile: active } = vm;
  // With nobody signed in the PC refuses every switch.
  if (!health || health.signedOut || !fallback || !active) return none;
  const rooms = vm.nonDefaultProfiles;
  const to = (p: { id: string; name: string }) => ({
    title: p.name.toUpperCase(),
    run: () => void vm.switchMode(p.id),
  });

  if (vm.isStreaming) {
    const run = () => void vm.stopStreaming(fallback.available === false ? '' : fallback.id);
    return { primary: { title: 'CLOSE STREAM', icon: 'xmark', color: '#1283d6', run, others: [] }, wake };
  }
  if (vm.isNonDefaultActive) {
    return {
      primary: {
        title: `SWITCH TO ${fallback.name.toUpperCase()}`,
        icon: 'house',
        color: '#1283d6',
        run: () => void vm.switchMode(fallback.id),
        others: rooms.filter((p) => p.id !== active.id).map(to),
      },
      wake,
    };
  }
  const room = rooms.find((p) => p.available !== false) ?? rooms[0];
  if (!room) return none;
  return {
    primary: {
      title: `SWITCH TO ${room.name.toUpperCase()}`,
      icon: 'play.fill',
      color: Colors.steamGreen,
      run: () => void vm.switchMode(room.id),
      others: rooms.filter((p) => p.id !== room.id).map((p) => ({ ...to(p), feel: 'medium' as const })),
    },
    wake,
  };
}

/** The floating controls of the home screen, or null when there is nothing to do. */
export function useActionBar(): React.ReactNode {
  const vm = usePCRemote();
  const { primary, wake } = usePrimaryAction();
  if (!primary) return null;
  return (
    <>
      {!vm.pcOnline && vm.profiles.length > 1 && wake ? (
        <Surface radius={9}>
          <Segmented
            label="Wake into"
            menu={vm.profiles.length > 3}
            options={vm.profiles.map((p) => ({ id: p.id, label: p.name }))}
            value={wake.id}
            onChange={(id) => vm.updateServer(vm.activeServerId, 'wakeProfileId', id)}
          />
        </Surface>
      ) : null}
      {primary.others.length ? (
        <Row>
          {primary.others.map((other) => (
            <Btn
              key={other.title}
              variant="glass"
              feel={other.feel}
              disabled={vm.busy}
              onPress={other.run}
              style={styles.other}
              contentStyle={styles.otherContent}
            >
              <T s="caption" bold numberOfLines={1} adjustsFontSizeToFit>
                {other.title}
              </T>
            </Btn>
          ))}
        </Row>
      ) : null}
      <BigButton
        floating
        title={primary.title}
        icon={primary.icon}
        color={primary.color}
        disabled={vm.busy}
        onPress={primary.run}
      />
    </>
  );
}

const styles = StyleSheet.create({ other: { flex: 1 }, otherContent: { minHeight: 42 } });
