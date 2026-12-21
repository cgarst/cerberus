import { Platform } from 'react-native';
import {
  isNativeWakeOnLanAvailable,
  sendNativeMagicPacket,
} from '../../modules/wake-on-lan';
import { callShell, shellMode } from '../shell';

export const isWakeOnLanSupported = Platform.OS !== 'web' || shellMode === 'manager';

export async function sendWakeOnLanPacket(
  macAddress: string,
  broadcastIp: string
): Promise<void> {
  if (shellMode === 'manager') {
    const failure = await callShell<string | null>('wake', { mac: macAddress });
    if (failure) throw new Error(failure);
    return;
  }
  if (Platform.OS === 'web') {
    throw new Error('Waking a sleeping PC requires the iOS or Android app.');
  }
  if (!isNativeWakeOnLanAvailable()) {
    throw new Error(
      'Wake-on-LAN native module not loaded. Run a native build (npx expo run:ios / run:android).'
    );
  }
  await sendNativeMagicPacket(macAddress, broadcastIp);
}
