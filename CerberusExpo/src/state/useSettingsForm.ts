import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { normalizeHostInput } from '../api/models';
import { getServerLabel, ServerProfile } from './storage';
import { usePCRemote } from './usePCRemote';
import { triggerHaptic } from '../utils/haptics';
import { callShell, shellMode } from '../shell';

function confirmRemove(server: ServerProfile, onConfirm: () => void) {
  const title = 'Remove Server';
  const message = `Remove ${getServerLabel(server)} and its saved sign-in from this device?`;
  if (shellMode === 'manager') {
    void callShell<boolean>('confirm', { title, body: message, action: 'Remove' }).then(
      (yes) => yes && onConfirm()
    );
    return;
  }
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: onConfirm },
  ]);
}

/**
 * Shared form state and validation logic for the platform-specific Settings screens.
 */
export function useSettingsForm() {
  const vm = usePCRemote();
  const router = useRouter();
  // The form edits the server it was opened for. Screens remount it (by key)
  // when the active server changes, and late commits still land on this one.
  const [serverId] = useState(vm.activeServerId);
  const server = vm.servers.find((s) => s.id === serverId);

  const [hostText, setHostText] = useState(vm.pcHost);
  const [portText, setPortText] = useState(String(vm.pcPort));
  const [timeoutText, setTimeoutText] = useState(String(vm.wakeTimeoutSeconds));
  const hostTextRef = useRef(hostText);
  const portTextRef = useRef(portText);

  useEffect(() => {
    hostTextRef.current = hostText;
  }, [hostText]);

  useEffect(() => {
    portTextRef.current = portText;
  }, [portText]);

  const commitHostAndPort = useCallback(() => {
    const portNum = Number(portTextRef.current);
    const fallbackPort =
      Number.isInteger(portNum) && portNum > 0 && portNum <= 65535
        ? portNum
        : (server?.pcPort ?? 8090);
    const normalized = normalizeHostInput(hostTextRef.current, fallbackPort);
    vm.updateServer(serverId, 'pcHost', normalized.host);
    vm.updateServer(serverId, 'pcPort', normalized.port);
    setHostText(normalized.host);
    setPortText(String(normalized.port));
    return normalized;
  }, [server?.pcPort, serverId, vm]);

  const [testing, setTesting] = useState(false);
  // Kept with the address it was for, so editing the address hides it.
  const [tested, setTested] = useState<{
    target: string;
    ok: boolean;
    message: string;
  } | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Call after commitHostAndPort, passing what it returned. */
  const testConnection = useCallback(
    async ({ host, port }: { host: string; port: number }) => {
      setTesting(true);
      setTested(null);
      const result = await vm.testConnection();
      if (!mountedRef.current) return;
      setTesting(false);
      if (!result) return;

      const messages = {
        ok: vm.isDemoMode ? 'Demo PC is responding.' : 'PC is responding.',
        sign_in: 'PC is responding. Sign-in required.',
        password_not_set: 'PC is responding, but has no password set.',
      };
      setTested({
        target: `${host}:${port}`,
        ok: result.status !== 'failed',
        message: result.status === 'failed' ? result.error : messages[result.status],
      });
      triggerHaptic(result.status === 'ok' ? 'success' : 'warning');

      // The sign-in prompt stays hidden while Settings is open, so close it.
      if (result.status === 'sign_in' || result.status === 'password_not_set') {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }
    },
    [router, vm]
  );

  const testResult =
    tested && tested.target === `${vm.pcHost}:${vm.pcPort}` ? tested : null;

  const commitRef = useRef(commitHostAndPort);
  useEffect(() => {
    commitRef.current = commitHostAndPort;
  }, [commitHostAndPort]);

  useEffect(() => {
    return () => {
      commitRef.current();
    };
  }, []);

  const handlePortChange = useCallback(
    (text: string) => {
      setPortText(text);
      const val = Number(text);
      if (Number.isInteger(val) && val > 0 && val <= 65535) {
        vm.updateServer(serverId, 'pcPort', val);
      }
    },
    [serverId, vm]
  );

  const handleTimeoutChange = useCallback(
    (text: string) => {
      setTimeoutText(text);
      const val = Number(text);
      if (Number.isInteger(val) && val >= 5 && val <= 180) {
        vm.updateServer(serverId, 'wakeTimeoutSeconds', val);
      }
    },
    [serverId, vm]
  );

  const setName = useCallback(
    (text: string) => vm.updateServer(serverId, 'name', text),
    [serverId, vm]
  );

  const confirmRemoveServer = useCallback(() => {
    if (server) confirmRemove(server, () => vm.removeServer(server.id));
  }, [server, vm]);


  return {
    vm,
    name: server?.name ?? '',
    setName,
    confirmRemoveServer,
    hostText,
    setHostText,
    portText,
    handlePortChange,
    timeoutText,
    handleTimeoutChange,
    commitHostAndPort,
    testing,
    testResult,
    testConnection,
  };
}
