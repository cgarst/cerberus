import { useCallback, type RefObject } from 'react';
import { useFocusEffect } from 'expo-router';
import type { RemoteInputClient } from '../api/remoteInputClient';
import { capturePhysicalKeyboard, type KeyboardCapture } from '../utils/physicalKeyboard';

/**
 * Forwards this computer's keyboard to the PC while the screen is in front, so a
 * screen underneath another one does not send every key a second time. `captureRef`
 * holds the capture, for releasing held keys before a socket closes.
 */
export function usePhysicalKeyboard(
  clientRef: RefObject<RemoteInputClient | null>,
  captureRef: RefObject<KeyboardCapture | null>,
  disabled = false
): void {
  useFocusEffect(
    useCallback(() => {
      if (disabled) return;
      const started = capturePhysicalKeyboard((vk, action) =>
        clientRef.current?.sendKey(vk, action)
      );
      captureRef.current = started;
      return () => {
        started.stop();
        captureRef.current = null;
      };
    }, [clientRef, captureRef, disabled])
  );
}
