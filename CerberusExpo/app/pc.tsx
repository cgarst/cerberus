import React, { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { normalizeHostInput } from '../src/api/models';
import { RoomAgentClient, RoomAgentClientError } from '../src/api/roomAgentClient';
import { clearCachedGames } from '../src/state/gameCache';
import { getServerLabel } from '../src/state/storage';
import { clearCachedTvs } from '../src/state/tvCache';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors } from '../src/theme';
import { confirm, notify } from '../src/ui/dialogs';
import { ButtonRow, FieldRow, Form, NoteRow, Section } from '../src/ui/Form';
import { usePasswordPrompt } from '../src/ui/usePasswordPrompt';
import { triggerHaptic } from '../src/utils/haptics';
import { isWakeOnLanSupported, sendWakeOnLanPacket } from '../src/utils/wakeOnLan';

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** One PC's connection and Wake-on-LAN details. */
export default function PcScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const vm = usePCRemote();
  if (!vm.settingsLoaded) return null;
  if (!vm.servers.some((s) => s.id === id)) return <Redirect href="/settings" />;
  return <PcForm key={id} id={id} />;
}

function PcForm({ id }: { id: string }) {
  const vm = usePCRemote();
  const router = useRouter();
  const server = vm.servers.find((s) => s.id === id)!;
  const prompt = usePasswordPrompt();
  const [host, setHost] = useState(server.pcHost);
  const [port, setPort] = useState(String(server.pcPort));
  const [timeoutText, setTimeoutText] = useState(String(server.wakeTimeoutSeconds));
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  /** Saves a host or port that is still being typed, and returns the PC with it. */
  const commit = () => {
    const number = Number(port);
    const fallback = Number.isInteger(number) && number > 0 && number <= 65535 ? number : server.pcPort;
    const next = normalizeHostInput(host, fallback);
    vm.updateServer(id, 'pcHost', next.host);
    vm.updateServer(id, 'pcPort', next.port);
    setHost(next.host);
    setPort(String(next.port));
    return { ...server, pcHost: next.host, pcPort: next.port };
  };
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(() => () => void commitRef.current(), []);

  const test = async () => {
    const pc = commit();
    setResult({ ok: true, message: 'Testing…' });
    try {
      await new RoomAgentClient(pc).fetchHealth(4000);
      triggerHaptic('success');
      setResult({ ok: true, message: 'PC is responding.' });
    } catch (error) {
      const answered = error instanceof RoomAgentClientError && error.kind === 'unauthorized';
      triggerHaptic('warning');
      setResult({ ok: answered, message: answered ? 'PC is responding. Sign-in required.' : errorText(error) });
    }
  };

  const signIn = () => {
    const pc = commit();
    prompt.ask({
      title: `Sign in to ${getServerLabel(pc)}`,
      submit: (password) => {
        new RoomAgentClient(pc)
          .login(password)
          .then(({ token }) => vm.updateServer(id, 'bearerToken', token))
          .catch((error) => notify('Sign-in failed', errorText(error)));
      },
    });
  };

  const signOut = () => {
    if (id === vm.activeServerId) return vm.signOut();
    vm.updateServer(id, 'bearerToken', '');
    void clearCachedGames(id);
    void clearCachedTvs(id);
  };

  const signedIn = Boolean(server.bearerToken.trim());

  return (
    <>
      <Stack.Screen options={{ title: getServerLabel(server) }} />
      <Form>
        {id !== vm.activeServerId ? (
          <Section>
            <ButtonRow title="Show on Home Screen" icon="house" onPress={() => vm.selectServer(id)} />
          </Section>
        ) : null}
        <Section title="PC Connection">
          <FieldRow
            label="Name"
            placeholder="Name (optional)"
            autoCapitalize="sentences"
            value={server.name}
            onChange={(name) => vm.updateServer(id, 'name', name)}
          />
          <FieldRow label="Host or IP" placeholder="192.168.1.100" keyboard={Platform.OS === 'ios' ? 'url' : 'default'} value={host} onChange={setHost} onBlur={commit} />
          <FieldRow label="Port" placeholder="8090" keyboard="number-pad" value={port} onChange={setPort} onBlur={commit} />
          <NoteRow text={signedIn ? 'Signed in' : 'Not signed in'} />
          <ButtonRow title="Test Connection" icon="antenna.radiowaves.left.and.right" onPress={() => void test()} />
          {result ? <NoteRow text={result.message} color={result.ok ? Colors.steamGreenBright : Colors.red} /> : null}
          {signedIn && !vm.isDemoMode ? (
            <ButtonRow
              title="PC Setup"
              icon="wrench.and.screwdriver"
              onPress={() => {
                commit();
                vm.selectServer(id);
                router.push('/setup');
              }}
            />
          ) : null}
          {signedIn ? (
            <ButtonRow title="Sign Out" icon="rectangle.portrait.and.arrow.right" onPress={signOut} />
          ) : (
            <ButtonRow title="Sign In" icon="key.fill" onPress={signIn} />
          )}
        </Section>

        {isWakeOnLanSupported ? (
          <Section title="Wake-on-LAN">
            <FieldRow
              label="MAC address"
              placeholder="AA-BB-CC-DD-EE-FF"
              autoCapitalize="characters"
              value={server.pcMac}
              onChange={(mac) => vm.updateServer(id, 'pcMac', mac)}
            />
            <FieldRow
              label="Broadcast IP"
              placeholder="192.168.1.255"
              keyboard="decimal-pad"
              value={server.broadcastIp}
              onChange={(ip) => vm.updateServer(id, 'broadcastIp', ip)}
            />
            <FieldRow
              label="Wake timeout in seconds"
              placeholder="90"
              keyboard="number-pad"
              value={timeoutText}
              onChange={(text) => {
                setTimeoutText(text);
                const seconds = Number(text);
                if (Number.isInteger(seconds) && seconds >= 5 && seconds <= 180) {
                  vm.updateServer(id, 'wakeTimeoutSeconds', seconds);
                }
              }}
            />
            <ButtonRow
              title="Send Wake-on-LAN Packet"
              icon="bolt.fill"
              onPress={() => {
                sendWakeOnLanPacket(server.pcMac, server.broadcastIp).then(
                  () => setResult({ ok: true, message: 'Wake packet sent' }),
                  (error) => notify('Wake failed', errorText(error))
                );
              }}
            />
          </Section>
        ) : null}

        {/* iOS removes a PC by swiping its row in Settings. */}
        {Platform.OS !== 'ios' && vm.servers.length > 1 ? (
          <Section>
            <ButtonRow
              title="Remove PC"
              icon="trash"
              destructive
              onPress={async () => {
                const message = `Remove ${getServerLabel(server)} and its saved sign-in from this device?`;
                if (await confirm('Remove PC', message, 'Remove')) vm.removeServer(id);
              }}
            />
          </Section>
        ) : null}
        {prompt.element}
      </Form>
    </>
  );
}
