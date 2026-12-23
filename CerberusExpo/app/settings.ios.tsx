import React, { useEffect, useRef } from 'react';
import {
  Button,
  Form,
  Host,
  LabeledContent,
  Picker,
  Section,
  Text,
  TextField,
  Toggle,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  autocorrectionDisabled,
  disabled,
  foregroundStyle,
  keyboardType,
  multilineTextAlignment,
  pickerStyle,
  tag,
  textInputAutocapitalization,
} from '@expo/ui/swift-ui/modifiers';
import { Stack, useRouter } from 'expo-router';
import { CONSOLE_ENVIRONMENT_MODES, ConsoleEnvironmentMode } from '../src/api/models';
import {
  getServerLabel,
  isBroadcastSeconds,
  LaunchScreen,
} from '../src/state/storage';
import { useConfigBackup } from '../src/state/useConfigBackup';
import { useSettingsForm } from '../src/state/useSettingsForm';
import { usePCRemote } from '../src/state/usePCRemote';
import { triggerHaptic } from '../src/utils/haptics';
import { isWakeOnLanSupported } from '../src/utils/wakeOnLan';

export default function SettingsScreen() {
  const { settingsLoaded, activeServerId } = usePCRemote();
  if (!settingsLoaded) return null;
  return <SettingsForm key={activeServerId} />;
}

function SettingsForm() {
  const router = useRouter();
  const form = useSettingsForm();
  const { vm } = form;

  const hostState = useNativeState(form.hostText);
  const portState = useNativeState(form.portText);
  const nameState = useNativeState(form.name);
  const macState = useNativeState(vm.pcMac);
  const broadcastState = useNativeState(vm.broadcastIp);
  const timeoutState = useNativeState(form.timeoutText);
  const lastTypedMacRef = useRef(vm.pcMac);
  const lastTypedBroadcastRef = useRef(vm.broadcastIp);
  const durationState = useNativeState(String(vm.broadcastSeconds));
  const lastTypedDurationRef = useRef(vm.broadcastSeconds);
  const { backUp, restore } = useConfigBackup(() => {
    const normalized = form.commitHostAndPort();
    hostState.set(normalized.host);
    portState.set(String(normalized.port));
  });

  useEffect(() => {
    if (vm.pcMac !== lastTypedMacRef.current) {
      lastTypedMacRef.current = vm.pcMac;
      macState.set(vm.pcMac);
    }
  }, [macState, vm.pcMac]);

  useEffect(() => {
    if (vm.broadcastIp !== lastTypedBroadcastRef.current) {
      lastTypedBroadcastRef.current = vm.broadcastIp;
      broadcastState.set(vm.broadcastIp);
    }
  }, [broadcastState, vm.broadcastIp]);

  // A restored backup can change the duration under the field.
  useEffect(() => {
    if (vm.broadcastSeconds !== lastTypedDurationRef.current) {
      lastTypedDurationRef.current = vm.broadcastSeconds;
      durationState.set(String(vm.broadcastSeconds));
    }
  }, [durationState, vm.broadcastSeconds]);

  const handleDurationChange = (text: string) => {
    const seconds = Number(text);
    if (!isBroadcastSeconds(seconds)) return;
    lastTypedDurationRef.current = seconds;
    vm.updateSetting('broadcastSeconds', seconds);
  };

  const isSignedIn = vm.bearerToken.trim().length > 0;
  // The setting lives on the PC, which needs someone signed in to apply it.
  const showConsole = vm.pcOnline && Boolean(vm.health) && !vm.health?.signedOut;

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          onPress={() => {
            triggerHaptic('light');
            const normalized = form.commitHostAndPort();
            hostState.set(normalized.host);
            portState.set(String(normalized.port));
            router.back();
          }}
        >
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>

      <Host style={{ flex: 1 }} colorScheme="dark">
        <Form>
          <Section title="Servers">
            {vm.servers.map((server) => (
              <Button
                key={server.id}
                systemImage={
                  server.id === vm.activeServerId
                    ? 'checkmark.circle.fill'
                    : 'circle'
                }
                label={getServerLabel(server)}
                onPress={() => {
                  if (server.id === vm.activeServerId) return;
                  triggerHaptic('light');
                  vm.selectServer(server.id);
                }}
              />
            ))}
            <Button
              systemImage="plus"
              label="Add Server"
              onPress={() => {
                triggerHaptic('light');
                vm.addServer();
              }}
            />
          </Section>

          <Section title="PC Connection">
            <LabeledContent label="Name">
              <TextField
                text={nameState}
                placeholder="Optional"
                onTextChange={form.setName}
                modifiers={[
                  autocorrectionDisabled(true),
                  multilineTextAlignment('trailing'),
                ]}
              />
            </LabeledContent>

            <LabeledContent label="PC Host / IP">
              <TextField
                text={hostState}
                placeholder="192.168.1.100"
                onTextChange={form.setHostText}
                onFocusChange={(focused) => {
                  if (!focused) {
                    const normalized = form.commitHostAndPort();
                    hostState.set(normalized.host);
                    portState.set(String(normalized.port));
                  }
                }}
                modifiers={[
                  keyboardType('url'),
                  textInputAutocapitalization('never'),
                  autocorrectionDisabled(true),
                  multilineTextAlignment('trailing'),
                ]}
              />
            </LabeledContent>

            <LabeledContent label="Port">
              <TextField
                text={portState}
                placeholder="8090"
                onTextChange={form.handlePortChange}
                modifiers={[
                  keyboardType('ascii-capable-number-pad'),
                  multilineTextAlignment('trailing'),
                ]}
              />
            </LabeledContent>

            <LabeledContent label="Authentication">
              <Text
                modifiers={[
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                ]}
              >
                {isSignedIn ? 'Signed in' : 'Not signed in'}
              </Text>
            </LabeledContent>

            <Button
              systemImage="antenna.radiowaves.left.and.right"
              label={form.testing ? 'Testing…' : 'Test Connection'}
              onPress={() => {
                if (form.testing) return;
                triggerHaptic('light');
                const normalized = form.commitHostAndPort();
                hostState.set(normalized.host);
                portState.set(String(normalized.port));
                void form.testConnection(normalized);
              }}
            />
            {form.testResult ? (
              <Text
                modifiers={[
                  foregroundStyle(form.testResult.ok ? 'green' : 'red'),
                ]}
              >
                {form.testResult.message}
              </Text>
            ) : null}

            {isSignedIn ? (
              <Button
                systemImage="rectangle.portrait.and.arrow.right"
                label="Sign Out"
                onPress={() => {
                  triggerHaptic('light');
                  vm.signOut();
                }}
              />
            ) : null}

            {vm.servers.length > 1 ? (
              <Button
                systemImage="trash"
                label="Remove Server"
                role="destructive"
                // The role reddens only the title, and tint() leaves the icon blue.
                modifiers={[foregroundStyle('red')]}
                onPress={form.confirmRemoveServer}
              />
            ) : null}
          </Section>

          {showConsole ? (
            <Section title="Console Environment">
              <Picker<ConsoleEnvironmentMode>
                label="Mode"
                selection={vm.currentConsoleEnvironmentMode}
                onSelectionChange={(val) => {
                  triggerHaptic('light');
                  void vm.setConsoleEnvironmentMode(val);
                }}
                modifiers={[pickerStyle('menu'), disabled(vm.busy)]}
              >
                {CONSOLE_ENVIRONMENT_MODES.map((mode) => (
                  <Text key={mode.id} modifiers={[tag(mode.id)]}>
                    {mode.fullLabel}
                  </Text>
                ))}
              </Picker>
            </Section>
          ) : null}

          {isWakeOnLanSupported ? (
            <Section title="Wake-on-LAN">
              <LabeledContent label="MAC Address">
                <TextField
                  text={macState}
                  placeholder="AA-BB-CC-DD-EE-FF"
                  onTextChange={(text) => {
                    lastTypedMacRef.current = text;
                    vm.updateSetting('pcMac', text);
                  }}
                  modifiers={[
                    textInputAutocapitalization('characters'),
                    autocorrectionDisabled(true),
                    multilineTextAlignment('trailing'),
                  ]}
                />
              </LabeledContent>

              <LabeledContent label="Broadcast IP">
                <TextField
                  text={broadcastState}
                  placeholder="192.168.1.255"
                  onTextChange={(text) => {
                    lastTypedBroadcastRef.current = text;
                    vm.updateSetting('broadcastIp', text);
                  }}
                  modifiers={[
                    keyboardType('decimal-pad'),
                    textInputAutocapitalization('never'),
                    autocorrectionDisabled(true),
                    multilineTextAlignment('trailing'),
                  ]}
                />
              </LabeledContent>

              <LabeledContent label="Wake Timeout (s)">
                <TextField
                  text={timeoutState}
                  placeholder="90"
                  onTextChange={form.handleTimeoutChange}
                  modifiers={[
                    keyboardType('ascii-capable-number-pad'),
                    multilineTextAlignment('trailing'),
                  ]}
                />
              </LabeledContent>

              <Button
                systemImage="bolt.fill"
                label="Send Wake-on-LAN Packet"
                onPress={() => {
                  triggerHaptic('medium');
                  void vm.wakeOnly();
                }}
              />
            </Section>
          ) : null}

          <Section title="Startup">
            <Picker<LaunchScreen>
              label="Open To"
              selection={vm.launchScreen}
              onSelectionChange={(val) => {
                triggerHaptic('light');
                vm.updateSetting('launchScreen', val);
              }}
              modifiers={[pickerStyle('menu')]}
            >
              <Text modifiers={[tag('last-pc')]}>Last Connected PC</Text>
              <Text modifiers={[tag('manage-pcs')]}>Manage PCs</Text>
            </Picker>
          </Section>

          <Section
            title="Broadcast"
            footer={<Text>How long a broadcast message stays on screen, from 3 to 300 seconds.</Text>}
          >
            <LabeledContent label="Duration (s)">
              <TextField
                text={durationState}
                placeholder="10"
                onTextChange={handleDurationChange}
                modifiers={[
                  keyboardType('ascii-capable-number-pad'),
                  multilineTextAlignment('trailing'),
                ]}
              />
            </LabeledContent>
          </Section>

          <Section title="Display">
            <Toggle
              isOn={vm.keepDisplayOn}
              label="Keep Display On"
              onIsOnChange={(val) => {
                triggerHaptic('light');
                vm.updateSetting('keepDisplayOn', val);
              }}
            />
          </Section>

          <Section
            title="Backup"
            footer={<Text>Sign-ins are not included in backup files.</Text>}
          >
            <Button
              systemImage="square.and.arrow.up"
              label="Back Up to File"
              onPress={() => {
                triggerHaptic('light');
                void backUp();
              }}
            />
            <Button
              systemImage="square.and.arrow.down"
              label="Restore from File"
              onPress={() => {
                triggerHaptic('light');
                void restore();
              }}
            />
          </Section>

          <Section title="Testing">
            <Toggle
              isOn={vm.isDemoMode}
              label="Demo Mode (Simulated PC)"
              onIsOnChange={(val) => {
                triggerHaptic('light');
                vm.updateSetting('isDemoMode', val);
              }}
            />
          </Section>
        </Form>
      </Host>
    </>
  );
}
