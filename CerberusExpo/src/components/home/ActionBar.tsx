import React from 'react';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors } from '../../theme';
import { BigButton } from '../../ui/kit';
import { isWakeOnLanSupported } from '../../utils/wakeOnLan';
import { ProfileButtons } from './ProfileButtons';

/** What floats over the home screen, or null when there is nothing to do. */
export function useActionBar(): React.ReactNode {
  const vm = usePCRemote();
  const { profiles, health } = vm;
  const several = profiles.length > 1;

  if (!vm.hasCompletedInitialCheck || !vm.pcHost.trim()) return null;

  if (vm.wakeInProgress) {
    return several ? (
      <ProfileButtons
        profiles={profiles}
        selectedId={vm.wakeTargetMode}
        icon="power"
        onPick={vm.switchWakeTarget}
      />
    ) : null;
  }

  if (!vm.pcOnline) {
    if (!isWakeOnLanSupported) return null;
    return several ? (
      <ProfileButtons profiles={profiles} icon="power" disabled={vm.busy} onPick={vm.wakeInto} />
    ) : (
      <BigButton
        floating
        title="WAKE PC"
        icon="power"
        color={Colors.steamGreen}
        disabled={vm.busy}
        onPress={() => vm.wakeInto(profiles[0]?.id ?? null)}
      />
    );
  }

  // With nobody signed in the PC refuses every switch.
  if (!health || health.signedOut) return null;

  if (vm.isStreaming) {
    const fallback = vm.defaultProfile;
    if (!fallback) return null;
    return (
      <BigButton
        floating
        title="CLOSE STREAM"
        icon="xmark"
        color="#1283d6"
        disabled={vm.busy}
        onPress={() => void vm.stopStreaming(fallback.available === false ? '' : fallback.id)}
      />
    );
  }

  return several ? (
    <ProfileButtons
      profiles={profiles}
      selectedId={vm.activeProfile?.id}
      icon="display"
      disabled={vm.busy}
      onPick={(id) => void vm.switchMode(id)}
    />
  ) : null;
}
