import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { StyleSheet, Text as RNText } from 'react-native';
import {
  Button,
  Card,
  Column,
  Host,
  HorizontalDivider,
  LazyColumn,
  ListItem,
  OutlinedTextField,
  RadioButton,
  Switch,
  Text,
  useNativeState,
} from '@expo/ui/jetpack-compose';
import { clickable, fillMaxSize, fillMaxWidth, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CONSOLE_ENVIRONMENT_MODES } from '../src/api/models';
import { SteamPressable } from '../src/components/SteamSurface';
import {
  getServerLabel,
  isBroadcastSeconds,
} from '../src/state/storage';
import { useConfigBackup } from '../src/state/useConfigBackup';
import { useSettingsForm } from '../src/state/useSettingsForm';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';
import { isWakeOnLanSupported } from '../src/utils/wakeOnLan';

export default function SettingsScreen() {
  const { settingsLoaded, activeServerId } = usePCRemote();
  if (!settingsLoaded) return null;
  return <SettingsForm key={activeServerId} />;
}

function SettingsForm() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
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

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <SteamPressable
          onPress={() => {
            triggerHaptic('light');
            form.commitHostAndPort();
            router.back();
          }}
          hitSlop={10}
          style={styles.doneBtn}
        >
          <RNText style={styles.doneText}>DONE</RNText>
        </SteamPressable>
      ),
    });
  }, [form, navigation, router]);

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
    <Host style={styles.host} colorScheme="dark" seedColor={Colors.steamBlue}>
      <LazyColumn
        modifiers={[fillMaxSize()]}
        contentPadding={{
          start: 16 + insets.left,
          top: 16,
          end: 16 + insets.right,
          bottom: 32 + insets.bottom,
        }}
        verticalArrangement={{ spacedBy: 16 }}
      >
        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          SERVERS
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <Column modifiers={[fillMaxWidth()]}>
            {vm.servers.map((server) => {
              const select = () => {
                if (server.id === vm.activeServerId) return;
                triggerHaptic('light');
                vm.selectServer(server.id);
              };
              return (
                <ListItem key={server.id} modifiers={[clickable(select)]}>
                  <ListItem.LeadingContent>
                    <RadioButton
                      selected={server.id === vm.activeServerId}
                      onClick={select}
                    />
                  </ListItem.LeadingContent>
                  <ListItem.HeadlineContent>
                    <Text>{getServerLabel(server)}</Text>
                  </ListItem.HeadlineContent>
                </ListItem>
              );
            })}
            <Button
              onClick={() => {
                triggerHaptic('light');
                vm.addServer();
              }}
              modifiers={[fillMaxWidth(), paddingAll(8)]}
            >
              <Text>Add Server</Text>
            </Button>
          </Column>
        </Card>

        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          PC CONNECTION
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <Column modifiers={[fillMaxWidth(), paddingAll(16)]} verticalArrangement={{ spacedBy: 12 }}>
            <OutlinedTextField
              value={nameState}
              singleLine
              onValueChange={form.setName}
              keyboardOptions={{ autoCorrectEnabled: false, imeAction: 'done' }}
              modifiers={[fillMaxWidth()]}
            >
              <OutlinedTextField.Label>
                <Text>Name (optional)</Text>
              </OutlinedTextField.Label>
            </OutlinedTextField>

            <OutlinedTextField
              value={hostState}
              singleLine
              onValueChange={form.setHostText}
              keyboardOptions={{
                keyboardType: 'uri',
                autoCorrectEnabled: false,
                capitalization: 'none',
                imeAction: 'done',
              }}
              keyboardActions={{
                onDone: () => {
                  const normalized = form.commitHostAndPort();
                  hostState.set(normalized.host);
                  portState.set(String(normalized.port));
                },
              }}
              modifiers={[fillMaxWidth()]}
            >
              <OutlinedTextField.Label>
                <Text>PC Host / IP</Text>
              </OutlinedTextField.Label>
              <OutlinedTextField.Placeholder>
                <Text>192.168.1.100</Text>
              </OutlinedTextField.Placeholder>
            </OutlinedTextField>

            <OutlinedTextField
              value={portState}
              singleLine
              onValueChange={form.handlePortChange}
              keyboardOptions={{
                keyboardType: 'number',
                imeAction: 'done',
              }}
              modifiers={[fillMaxWidth()]}
            >
              <OutlinedTextField.Label>
                <Text>Port</Text>
              </OutlinedTextField.Label>
              <OutlinedTextField.Placeholder>
                <Text>8090</Text>
              </OutlinedTextField.Placeholder>
            </OutlinedTextField>

            <HorizontalDivider />

            <ListItem>
              <ListItem.HeadlineContent>
                <Text>Authentication</Text>
              </ListItem.HeadlineContent>
              <ListItem.SupportingContent>
                <Text>
                  {isSignedIn ? 'Signed in (access token stored)' : 'Not signed in'}
                </Text>
              </ListItem.SupportingContent>
            </ListItem>

            <Button
              enabled={!form.testing}
              onClick={() => {
                triggerHaptic('light');
                const normalized = form.commitHostAndPort();
                hostState.set(normalized.host);
                portState.set(String(normalized.port));
                void form.testConnection(normalized);
              }}
              modifiers={[fillMaxWidth()]}
            >
              <Text>{form.testing ? 'Testing…' : 'Test Connection'}</Text>
            </Button>
            {form.testResult ? (
              <Text
                color={form.testResult.ok ? Colors.steamGreenBright : Colors.red}
                style={{ typography: 'bodySmall' }}
              >
                {form.testResult.message}
              </Text>
            ) : null}

            {isSignedIn ? (
              <Button
                onClick={() => {
                  triggerHaptic('light');
                  vm.signOut();
                }}
                modifiers={[fillMaxWidth()]}
              >
                <Text>Sign Out</Text>
              </Button>
            ) : null}

            {vm.servers.length > 1 ? (
              <Button
                onClick={form.confirmRemoveServer}
                modifiers={[fillMaxWidth()]}
              >
                <Text>Remove Server</Text>
              </Button>
            ) : null}
          </Column>
        </Card>

        {showConsole ? (
          <>
            <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
              CONSOLE ENVIRONMENT
            </Text>
            <Card modifiers={[fillMaxWidth()]}>
              <Column modifiers={[fillMaxWidth()]}>
                {CONSOLE_ENVIRONMENT_MODES.map((mode) => {
                  const active = vm.currentConsoleEnvironmentMode === mode.id;
                  const select = () => {
                    if (active || vm.busy) return;
                    triggerHaptic('light');
                    void vm.setConsoleEnvironmentMode(mode.id);
                  };
                  return (
                    <ListItem key={mode.id} modifiers={[clickable(select)]}>
                      <ListItem.LeadingContent>
                        <RadioButton selected={active} onClick={select} />
                      </ListItem.LeadingContent>
                      <ListItem.HeadlineContent>
                        <Text>{mode.fullLabel}</Text>
                      </ListItem.HeadlineContent>
                    </ListItem>
                  );
                })}
              </Column>
            </Card>
          </>
        ) : null}

        {isWakeOnLanSupported ? (
          <>
            <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
              WAKE-ON-LAN
            </Text>
            <Card modifiers={[fillMaxWidth()]}>
              <Column modifiers={[fillMaxWidth(), paddingAll(16)]} verticalArrangement={{ spacedBy: 12 }}>
                <OutlinedTextField
                  value={macState}
                  singleLine
                  onValueChange={(text) => {
                    lastTypedMacRef.current = text;
                    vm.updateSetting('pcMac', text);
                  }}
                  keyboardOptions={{
                    capitalization: 'characters',
                    autoCorrectEnabled: false,
                    imeAction: 'next',
                  }}
                  modifiers={[fillMaxWidth()]}
                >
                  <OutlinedTextField.Label>
                    <Text>PC MAC Address</Text>
                  </OutlinedTextField.Label>
                  <OutlinedTextField.Placeholder>
                    <Text>AA-BB-CC-DD-EE-FF</Text>
                  </OutlinedTextField.Placeholder>
                </OutlinedTextField>

                <OutlinedTextField
                  value={broadcastState}
                  singleLine
                  onValueChange={(text) => {
                    lastTypedBroadcastRef.current = text;
                    vm.updateSetting('broadcastIp', text);
                  }}
                  keyboardOptions={{
                    keyboardType: 'decimal',
                    autoCorrectEnabled: false,
                    capitalization: 'none',
                    imeAction: 'next',
                  }}
                  modifiers={[fillMaxWidth()]}
                >
                  <OutlinedTextField.Label>
                    <Text>Broadcast IP</Text>
                  </OutlinedTextField.Label>
                  <OutlinedTextField.Placeholder>
                    <Text>192.168.1.255</Text>
                  </OutlinedTextField.Placeholder>
                </OutlinedTextField>

                <OutlinedTextField
                  value={timeoutState}
                  singleLine
                  onValueChange={form.handleTimeoutChange}
                  keyboardOptions={{
                    keyboardType: 'number',
                    imeAction: 'done',
                  }}
                  modifiers={[fillMaxWidth()]}
                >
                  <OutlinedTextField.Label>
                    <Text>Wake Timeout (Seconds)</Text>
                  </OutlinedTextField.Label>
                  <OutlinedTextField.Placeholder>
                    <Text>90</Text>
                  </OutlinedTextField.Placeholder>
                </OutlinedTextField>

                <Button
                  onClick={() => {
                    triggerHaptic('medium');
                    void vm.wakeOnly();
                  }}
                  modifiers={[fillMaxWidth()]}
                >
                  <Text>Send Wake-on-LAN Packet</Text>
                </Button>
              </Column>
            </Card>
          </>
        ) : null}

        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          OPEN APP TO
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <Column modifiers={[fillMaxWidth()]}>
            {(
              [
                ['last-pc', 'Last Connected PC'],
                ['manage-pcs', 'Manage PCs'],
              ] as const
            ).map(([value, label]) => {
              const select = () => {
                if (vm.launchScreen === value) return;
                triggerHaptic('light');
                vm.updateSetting('launchScreen', value);
              };
              return (
                <ListItem key={value} modifiers={[clickable(select)]}>
                  <ListItem.LeadingContent>
                    <RadioButton
                      selected={vm.launchScreen === value}
                      onClick={select}
                    />
                  </ListItem.LeadingContent>
                  <ListItem.HeadlineContent>
                    <Text>{label}</Text>
                  </ListItem.HeadlineContent>
                </ListItem>
              );
            })}
          </Column>
        </Card>

        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          BROADCAST
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <Column modifiers={[fillMaxWidth(), paddingAll(16)]} verticalArrangement={{ spacedBy: 12 }}>
            <OutlinedTextField
              value={durationState}
              singleLine
              onValueChange={handleDurationChange}
              keyboardOptions={{
                keyboardType: 'number',
                imeAction: 'done',
              }}
              modifiers={[fillMaxWidth()]}
            >
              <OutlinedTextField.Label>
                <Text>Duration (Seconds)</Text>
              </OutlinedTextField.Label>
            </OutlinedTextField>
            <Text color={Colors.textSecondary} style={{ typography: 'bodySmall' }}>
              How long a broadcast message stays on screen, from 3 to 300 seconds.
            </Text>
          </Column>
        </Card>

        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          DISPLAY
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <ListItem>
            <ListItem.HeadlineContent>
              <Text>Keep Display On</Text>
            </ListItem.HeadlineContent>
            <ListItem.SupportingContent>
              <Text>While Cerberus is open</Text>
            </ListItem.SupportingContent>
            <ListItem.TrailingContent>
              <Switch
                value={vm.keepDisplayOn}
                onCheckedChange={(val) => {
                  triggerHaptic('light');
                  vm.updateSetting('keepDisplayOn', val);
                }}
              />
            </ListItem.TrailingContent>
          </ListItem>
        </Card>

        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          BACKUP
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <Column modifiers={[fillMaxWidth(), paddingAll(8)]}>
            <Button
              onClick={() => {
                triggerHaptic('light');
                void backUp();
              }}
              modifiers={[fillMaxWidth()]}
            >
              <Text>Back Up to File</Text>
            </Button>
            <Button
              onClick={() => {
                triggerHaptic('light');
                void restore();
              }}
              modifiers={[fillMaxWidth()]}
            >
              <Text>Restore from File</Text>
            </Button>
            <Text
              color={Colors.textSecondary}
              style={{ typography: 'bodySmall' }}
              modifiers={[paddingAll(8)]}
            >
              Sign-ins are not included in backup files.
            </Text>
          </Column>
        </Card>

        <Text color={Colors.textSecondary} style={{ typography: 'labelLarge' }}>
          TESTING
        </Text>
        <Card modifiers={[fillMaxWidth()]}>
          <ListItem>
            <ListItem.HeadlineContent>
              <Text>Demo Mode (Simulated PC)</Text>
            </ListItem.HeadlineContent>
            <ListItem.TrailingContent>
              <Switch
                value={vm.isDemoMode}
                onCheckedChange={(val) => {
                  triggerHaptic('light');
                  vm.updateSetting('isDemoMode', val);
                }}
              />
            </ListItem.TrailingContent>
          </ListItem>
        </Card>
      </LazyColumn>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  doneBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.xs,
    backgroundColor: Colors.steamBlueBg,
    borderWidth: 1,
    borderColor: Colors.steamBlueBorder,
    marginRight: 14,
  },
  doneText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: Colors.steamBlue,
  },
});
