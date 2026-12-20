import { useEffect, useRef, useState } from 'react';
import {
  RemoteInputClient,
  RemoteInputConnectionState,
} from '../api/remoteInputClient';
import { usePCRemote } from './usePCRemote';

/**
 * Keeps a remote input socket open to the current PC while the screen is mounted.
 * `clientRef` stays null in demo mode, so sends are no-ops there.
 */
export function useRemoteInput(beforeDisconnect?: (client: RemoteInputClient) => void) {
  const vm = usePCRemote();
  const [connState, setConnState] = useState<RemoteInputConnectionState>('connecting');
  const clientRef = useRef<RemoteInputClient | null>(null);
  const beforeDisconnectRef = useRef(beforeDisconnect);

  useEffect(() => {
    beforeDisconnectRef.current = beforeDisconnect;
  });

  useEffect(() => {
    if (vm.isDemoMode) {
      return;
    }

    const client = new RemoteInputClient(
      {
        pcHost: vm.pcHost,
        pcPort: vm.pcPort,
        pcMac: vm.pcMac,
        broadcastIp: vm.broadcastIp,
        bearerToken: vm.bearerToken,
        wakeTimeoutSeconds: vm.wakeTimeoutSeconds,
      },
      (nextState) => setConnState(nextState)
    );
    clientRef.current = client;
    client.connect();

    return () => {
      beforeDisconnectRef.current?.(client);
      client.disconnect();
      clientRef.current = null;
    };
  }, [
    vm.isDemoMode,
    vm.pcHost,
    vm.pcPort,
    vm.pcMac,
    vm.broadcastIp,
    vm.bearerToken,
    vm.wakeTimeoutSeconds,
  ]);

  const effectiveState: RemoteInputConnectionState = vm.isDemoMode ? 'connected' : connState;

  return { clientRef, connState: effectiveState };
}
