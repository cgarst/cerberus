import { useCallback } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { usePCRemote } from './usePCRemote';

/** Loads a PC list as its screen is shown, and leaves if the PC is signed out of. */
export function useScreenRefresh(load: () => Promise<void>) {
  const vm = usePCRemote();
  const router = useRouter();
  const { pcOnline } = vm;
  useFocusEffect(
    useCallback(() => {
      if (pcOnline) void load();
    }, [pcOnline, load])
  );
  const signedOut = Boolean(vm.health?.signedOut);
  useFocusEffect(
    useCallback(() => {
      if (signedOut) router.dismissTo('/');
    }, [signedOut, router])
  );
}
