import React, { useLayoutEffect, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { getServerLabel, isBroadcastSeconds, LaunchScreen } from '../src/state/storage';
import { inShell } from '../src/shell';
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
  const {
    vm,
    name,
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
  } = useSettingsForm();
  const [broadcastText, setBroadcastText] = useState(String(vm.broadcastSeconds));

  useLayoutEffect(() => {
    if (Platform.OS === 'ios') return;
    navigation.setOptions({
      headerRight: () => (
        <SteamPressable
          onPress={() => {
            triggerHaptic('light');
            commitHostAndPort();
            router.back();
          }}
          hitSlop={10}
          style={styles.doneBtn}
        >
          <Text style={styles.doneText}>DONE</Text>
        </SteamPressable>
      ),
    });
  }, [commitHostAndPort, navigation, router]);

  return (
    <>
      {Platform.OS === 'ios' && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            onPress={() => {
              triggerHaptic('light');
              commitHostAndPort();
              router.back();
            }}
          >
            Done
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
      <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.scrollContent,
        {
          paddingBottom: 14 + insets.bottom,
          paddingLeft: 14 + insets.left,
          paddingRight: 14 + insets.right,
        },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.container}>
        <View style={styles.section}>
          <Text style={styles.sectionHeader}>SERVERS</Text>
          <SteamSurface style={styles.card}>
            {vm.servers.map((server) => {
              const active = server.id === vm.activeServerId;
              return (
                <React.Fragment key={server.id}>
                  <SteamPressable
                    onPress={() => {
                      if (active) return;
                      triggerHaptic('light');
                      vm.selectServer(server.id);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    style={styles.wolButton}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={active ? Colors.steamBlue : Colors.textMuted}
                    />
                    <Text style={styles.toggleLabel} numberOfLines={1}>
                      {getServerLabel(server)}
                    </Text>
                  </SteamPressable>
                  <View style={styles.divider} />
                </React.Fragment>
              );
            })}
            <SteamPressable
              onPress={() => {
                triggerHaptic('light');
                vm.addServer();
              }}
              style={styles.wolButton}
            >
              <Ionicons name="add" size={18} color={Colors.steamBlue} />
              <Text style={styles.wolButtonText}>Add Server</Text>
            </SteamPressable>
          </SteamSurface>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionHeader}>PC CONNECTION</Text>
          <SteamSurface style={styles.card}>
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>NAME</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Optional, e.g. Office PC"
                placeholderTextColor={Colors.textMuted}
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            <View style={styles.divider} />

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>PC HOST / IP</Text>
              <TextInput
                value={hostText}
                onChangeText={setHostText}
                onEndEditing={commitHostAndPort}
                placeholder="192.168.1.100"
                placeholderTextColor={Colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={Platform.OS === 'ios' ? 'url' : 'default'}
                style={styles.input}
              />
            </View>
            <View style={styles.divider} />

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>PORT</Text>
              <TextInput
                value={portText}
                onChangeText={handlePortChange}
                placeholder="8090"
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.divider} />

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>AUTHENTICATION</Text>
              <Text style={styles.toggleLabel}>
                {vm.bearerToken.trim().length > 0
                  ? 'Signed in (access token stored)'
                  : 'Not signed in'}
              </Text>
            </View>
            <View style={styles.divider} />
            <SteamPressable
              onPress={() => {
                triggerHaptic('light');
                void testConnection(commitHostAndPort());
              }}
              disabled={testing}
              style={styles.wolButton}
            >
              <Ionicons name="pulse" size={18} color={Colors.steamBlue} />
              <Text style={styles.wolButtonText}>
                {testing ? 'Testing…' : 'Test Connection'}
              </Text>
            </SteamPressable>
            {testResult ? (
              <Text
                style={[
                  styles.testResult,
                  { color: testResult.ok ? Colors.steamGreenBright : Colors.red },
                ]}
              >
                {testResult.message}
              </Text>
            ) : null}
            {vm.bearerToken.trim().length > 0 ? (
              <>
                <View style={styles.divider} />
                <SteamPressable
                  onPress={vm.signOut}
                  style={styles.wolButton}
                >
                  <Ionicons
                    name="log-out-outline"
                    size={18}
                    color={Colors.steamBlue}
                  />
                  <Text style={styles.wolButtonText}>Sign Out</Text>
                </SteamPressable>
              </>
            ) : null}
            {vm.servers.length > 1 ? (
              <>
                <View style={styles.divider} />
                <SteamPressable
                  onPress={confirmRemoveServer}
                  style={styles.wolButton}
                >
                  <Ionicons name="trash-outline" size={18} color={Colors.red} />
                  <Text style={styles.removeText}>Remove Server</Text>
                </SteamPressable>
              </>
            ) : null}
          </SteamSurface>
        </View>

        {isWakeOnLanSupported ? (
          <View style={styles.section}>
            <Text style={styles.sectionHeader}>WAKE-ON-LAN</Text>
            <SteamSurface style={styles.card}>
              <View style={styles.fieldRow}>
                <Text style={styles.fieldLabel}>PC MAC ADDRESS</Text>
                <TextInput
                  value={vm.pcMac}
                  onChangeText={(text) => vm.updateSetting('pcMac', text)}
                  placeholder="AA-BB-CC-DD-EE-FF"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  style={styles.input}
                />
              </View>
              <View style={styles.divider} />

              <View style={styles.fieldRow}>
                <Text style={styles.fieldLabel}>BROADCAST IP</Text>
                <TextInput
                  value={vm.broadcastIp}
                  onChangeText={(text) => vm.updateSetting('broadcastIp', text)}
                  placeholder="192.168.1.255"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType={
                    Platform.OS === 'ios' ? 'decimal-pad' : 'default'
                  }
                  style={styles.input}
                />
              </View>
              <View style={styles.divider} />

              <View style={styles.fieldRow}>
                <Text style={styles.fieldLabel}>WAKE TIMEOUT (SECONDS)</Text>
                <TextInput
                  value={timeoutText}
                  onChangeText={handleTimeoutChange}
                  placeholder="90"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
              <View style={styles.divider} />

              <SteamPressable
                onPress={() => {
                  triggerHaptic('medium');
                  void vm.wakeOnly();
                }}
                style={styles.wolButton}
              >
                <Ionicons name="flash" size={16} color={Colors.steamBlue} />
                <Text style={styles.wolButtonText}>
                  Send Wake-on-LAN Packet
                </Text>
              </SteamPressable>
            </SteamSurface>
          </View>
        ) : null}

        {/* The phone apps have these in their own settings screens. */}
        {inShell ? (
          <>
            <View style={styles.section}>
              <Text style={styles.sectionHeader}>OPEN TO</Text>
              <SteamSurface style={styles.card}>
                {LAUNCH_SCREENS.map(({ id, label }, index) => (
                  <React.Fragment key={id}>
                    {index > 0 ? <View style={styles.divider} /> : null}
                    <SteamPressable
                      onPress={() => {
                        triggerHaptic('light');
                        vm.updateSetting('launchScreen', id);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: vm.launchScreen === id }}
                      style={styles.wolButton}
                    >
                      <Ionicons
                        name={vm.launchScreen === id ? 'radio-button-on' : 'radio-button-off'}
                        size={18}
                        color={vm.launchScreen === id ? Colors.steamBlue : Colors.textMuted}
                      />
                      <Text style={styles.toggleLabel}>{label}</Text>
                    </SteamPressable>
                  </React.Fragment>
                ))}
              </SteamSurface>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionHeader}>BROADCAST</Text>
              <SteamSurface style={styles.card}>
                <View style={styles.fieldRow}>
                  <Text style={styles.fieldLabel}>DURATION (SECONDS, 3–300)</Text>
                  <TextInput
                    value={broadcastText}
                    onChangeText={(text) => {
                      setBroadcastText(text);
                      if (isBroadcastSeconds(Number(text))) {
                        vm.updateSetting('broadcastSeconds', Number(text));
                      }
                    }}
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                </View>
              </SteamSurface>
            </View>
          </>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionHeader}>TESTING</Text>
          <SteamSurface style={styles.card}>
            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>Demo Mode (Simulated PC)</Text>
              <Switch
                value={vm.isDemoMode}
                onValueChange={(val) => vm.updateSetting('isDemoMode', val)}
                trackColor={{ false: '#323a45', true: Colors.steamBlue }}
                thumbColor="#ffffff"
              />
            </View>
          </SteamSurface>
        </View>
      </View>
    </ScrollView>
    </>
  );
}

const LAUNCH_SCREENS: { id: LaunchScreen; label: string }[] = [
  { id: 'last-pc', label: 'Last Connected PC' },
  { id: 'manage-pcs', label: 'Manage PCs' },
];

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  container: {
    width: '100%',
    maxWidth: 560,
    gap: 18,
    paddingBottom: 32,
  },
  doneBtn: {
    paddingHorizontal: Platform.OS === 'ios' ? 8 : 10,
    paddingVertical: Platform.OS === 'ios' ? 4 : 5,
    ...(Platform.OS !== 'ios'
      ? {
          borderRadius: Radii.xs,
          backgroundColor: Colors.steamBlueBg,
          borderWidth: 1,
          borderColor: Colors.steamBlueBorder,
          marginRight: 14,
        }
      : null),
  },
  doneText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: Colors.steamBlue,
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    paddingHorizontal: 2,
    letterSpacing: 0.9,
  },
  card: {
    borderRadius: Radii.md,
  },
  fieldRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.textSecondary,
  },
  input: {
    fontSize: 14,
    color: Colors.textBright,
    paddingVertical: 4,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
  },
  wolButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  wolButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.steamBlue,
  },
  testResult: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  removeText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.red,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  toggleLabel: {
    fontSize: 14,
    color: Colors.text,
  },
});
