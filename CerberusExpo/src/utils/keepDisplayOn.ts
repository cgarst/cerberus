import { useEffect } from 'react';
import { Platform } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const TAG = 'cerberus-keep-display-on';

/** Stops the phone or tablet from sleeping while the app is open. Mobile only. */
export function useKeepDisplayOn(enabled: boolean): void {
  useEffect(() => {
    if (Platform.OS === 'web' || !enabled) return;
    const activated = activateKeepAwakeAsync(TAG).catch(() => {});
    return () => {
      // Wait for activation so a quick toggle can't leave the lock held.
      void activated.then(() => deactivateKeepAwake(TAG)).catch(() => {});
    };
  }, [enabled]);
}
