import React, { useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { getServerLabel, ServerProfile } from '../src/state/storage';
import {
  canRun,
  GroupAction,
  PCStatus,
  useGroupPCs,
} from '../src/state/useGroupPCs';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';
import { RoomAgentClient } from '../src/api/roomAgentClient';
import { getBaseUrl } from '../src/api/models';
import { callShell, shellMode } from '../src/shell';

interface ActionSpec {
  id: GroupAction;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  /** Asked before running; omitted for harmless actions. */
  confirm?: { title: string; body: string };
}

const POWER_ACTIONS: ActionSpec[] = [
  { id: 'wake', label: 'WAKE', icon: 'power', color: Colors.steamGreenBright },
  {
    id: 'lock',
    label: 'LOCK',
    icon: 'lock-closed',
    color: Colors.text,
    confirm: { title: 'Lock', body: 'Unlocking has to be done at the PC.' },
  },
  {
    id: 'sleep',
    label: 'SLEEP',
    icon: 'moon',
    color: Colors.orange,
    confirm: {
      title: 'Sleep',
      body: 'Each PC reverts to its default profile first.',
    },
  },
  {
    id: 'shutdown',
    label: 'SHUT DOWN',
    icon: 'power',
    color: Colors.red,
    confirm: {
      title: 'Shut down',
      body: 'Each PC reverts to its default profile first.',
    },
  },
];

const UPDATE_ACTIONS: ActionSpec[] = [
  { id: 'checkUpdates', label: 'CHECK', icon: 'search', color: Colors.text },
  {
    id: 'installUpdates',
    label: 'INSTALL',
    icon: 'download-outline',
    color: Colors.steamBlue,
    confirm: {
      title: 'Install updates on',
      body: 'Sleep and shutdown are unavailable until the install finishes.',
    },
  },
  {
    id: 'restart',
    label: 'RESTART',
    icon: 'refresh',
    color: Colors.orange,
    confirm: {
      title: 'Restart',
      body: 'Unsaved work may stop the restart. Cerberus comes back only after Windows signs you in.',
    },
  },
];

function describe(server: ServerProfile, pc: PCStatus) {
  if (pc.wakeDeadline) return { text: 'Waking…', color: Colors.orange };
  switch (pc.connection) {
    case 'checking':
      return { text: 'Checking…', color: Colors.textSecondary };
    case 'offline':
      return !server.pcMac.trim()
        ? { text: 'Offline · no MAC address saved', color: Colors.textMuted }
        : { text: 'Offline', color: Colors.textMuted };
    case 'signin':
      return { text: 'Sign-in required', color: Colors.orange };
    case 'error':
      return { text: 'Error', color: Colors.red };
    case 'online': {
      const state = pc.health?.signedOut
        ? 'Signed Out'
        : pc.health?.streamingActive
        ? 'Streaming'
        : pc.health?.metrics?.frameAppName ||
          pc.health?.activeProfileName ||
          'Online';
      return { text: state, color: Colors.steamGreenBright };
    }
  }
}

function describeUpdate(pc: PCStatus): string | null {
  if (pc.connection !== 'online' || !pc.health) return null;
  const status = pc.update;
  if (!status) return null;
  if (status.state === 'checking') return 'Checking for updates…';
  if (status.state !== 'idle') {
    const verb = status.state === 'installing' ? 'Installing' : 'Downloading';
    return status.total
      ? `${verb} update ${status.current} of ${status.total}…`
      : 'Checking for updates…';
  }
  if (status.error) return `Windows Update: ${status.error}`;
  if (status.rebootRequired) return 'Restart required to finish updates';
  const count = status.updates.length;
  if (count) return `${count} update${count === 1 ? '' : 's'} available`;
  return status.lastCheckedUtc ? 'Windows is up to date' : 'Updates not checked';
}

/** Managing several PCs is for the mobile apps and the Scriptable script. */
export default function GroupRoute() {
  return Platform.OS === 'web' && shellMode !== 'manager' ? (
    <Redirect href="/" />
  ) : (
    <GroupScreen />
  );
}

function GroupScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { selectServer, updateServer, broadcastSeconds } = usePCRemote();
  const { servers, getStatus, run, tvs } = useGroupPCs();
  const allTvs = servers.flatMap((server) =>
    (tvs[server.id] ?? []).map((tv) => ({ server, tv }))
  );
  // PCs are selected unless unchecked, so newly added ones are included.
  const [excluded, setExcluded] = useState<string[]>([]);
  const selected = servers.filter((s) => !excluded.includes(s.id));
  const allSelected = selected.length === servers.length;

  const [message, setMessage] = useState('');
  const receivers = selected.filter((s) =>
    canRun('broadcast', s, getStatus(s.id))
  );
  const canBroadcast = receivers.length > 0 && message.trim().length > 0;
  const sendBroadcast = () => {
    if (!canBroadcast) return;
    triggerHaptic('medium');
    run(
      'broadcast',
      receivers.map((s) => s.id),
      { message: message.trim(), seconds: broadcastSeconds }
    );
  };

  const request = (action: ActionSpec, targets: ServerProfile[]) => {
    const ids = targets.map((s) => s.id);
    triggerHaptic(action.confirm ? 'warning' : 'medium');
    if (!action.confirm) {
      run(action.id, ids);
      return;
    }

    const who =
      targets.length === 1
        ? getServerLabel(targets[0])
        : `${targets.length} PCs`;
    const title = `${action.confirm.title} ${who}?`;
    const names =
      targets.length === 1
        ? ''
        : `${targets.map(getServerLabel).join(', ')}\n\n`;
    const body = `${names}${action.confirm.body}`;
    // React Native's alerts do nothing on web.
    if (shellMode === 'manager') {
      void callShell<boolean>('confirm', { title, body, action: action.label }).then(
        (yes) => yes && run(action.id, ids)
      );
      return;
    }
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action.label,
        style: 'destructive',
        onPress: () => run(action.id, ids),
      },
    ]);
  };

  /** In Scriptable, the PC's own web UI takes the place of this screen. */
  const openInShell = (server: ServerProfile, path = '/') =>
    void callShell('open', {
      url: getBaseUrl(server),
      token: server.bearerToken,
      path,
    });

  const signIn = async (server: ServerProfile) => {
    const password = await callShell<string | null>('password', {
      name: getServerLabel(server),
    });
    if (!password) return;
    try {
      const { token } = await new RoomAgentClient(server).login(password);
      updateServer(server.id, 'bearerToken', token);
    } catch (err) {
      void callShell('notify', {
        title: 'Sign-in failed',
        body: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const buttons = (actions: ActionSpec[]) => (
    <View style={styles.actions}>
      {actions.map((action) => {
        const eligible = selected.filter((s) =>
          canRun(action.id, s, getStatus(s.id))
        );
        const disabled = eligible.length === 0;
        return (
          <SteamPressable
            key={action.id}
            onPress={() => request(action, eligible)}
            disabled={disabled}
            accessibilityRole="button"
            style={[styles.button, disabled && styles.disabled]}
          >
            <Ionicons name={action.icon} size={14} color={action.color} />
            <Text style={[styles.buttonText, { color: action.color }]}>
              {disabled ? action.label : `${action.label} (${eligible.length})`}
            </Text>
          </SteamPressable>
        );
      })}
    </View>
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={[
        styles.content,
        {
          paddingBottom: 14 + insets.bottom,
          paddingLeft: 14 + insets.left,
          paddingRight: 14 + insets.right,
        },
      ]}
    >
      {shellMode === 'manager' ? (
        <Stack.Screen
          options={{
            headerRight: () => (
              <SteamPressable
                onPress={() => router.push('/settings')}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Add or edit PCs"
              >
                <Ionicons name="settings-outline" size={22} color={Colors.textBright} />
              </SteamPressable>
            ),
          }}
        />
      ) : null}
      <SteamSurface featured>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {selected.length} of {servers.length} selected
            </Text>
            <SteamPressable
              onPress={() => {
                triggerHaptic('light');
                setExcluded(allSelected ? servers.map((s) => s.id) : []);
              }}
              hitSlop={10}
              accessibilityRole="button"
            >
              <Text style={styles.link}>
                {allSelected ? 'Select none' : 'Select all'}
              </Text>
            </SteamPressable>
          </View>
          {buttons(POWER_ACTIONS)}
          <Text style={styles.sectionHeader}>WINDOWS UPDATE</Text>
          {buttons(UPDATE_ACTIONS)}
          <Text style={styles.sectionHeader}>BROADCAST</Text>
          <TextInput
            value={message}
            onChangeText={setMessage}
            onSubmitEditing={sendBroadcast}
            placeholder="Message to show full screen"
            placeholderTextColor={Colors.textMuted}
            maxLength={200}
            returnKeyType="send"
            keyboardAppearance="dark"
            accessibilityLabel="Broadcast message"
            style={styles.input}
          />
          <View style={styles.actions}>
            <SteamPressable
              onPress={sendBroadcast}
              disabled={!canBroadcast}
              accessibilityRole="button"
              style={[styles.button, !canBroadcast && styles.disabled]}
            >
              <Ionicons name="megaphone" size={14} color={Colors.steamBlue} />
              <Text style={[styles.buttonText, { color: Colors.steamBlue }]}>
                {canBroadcast ? `SEND (${receivers.length})` : 'SEND'}
              </Text>
            </SteamPressable>
          </View>
          <Text style={styles.detail}>
            Shows for {broadcastSeconds} seconds. Change this in Settings.
          </Text>
        </View>
      </SteamSurface>

      <SteamSurface>
        {servers.map((server, index) => {
          const pc = getStatus(server.id);
          const checked = !excluded.includes(server.id);
          const state = describe(server, pc);
          const update = describeUpdate(pc);
          return (
            <View
              key={server.id}
              style={[styles.row, index > 0 && styles.divider]}
            >
              <SteamPressable
                onPress={() => {
                  triggerHaptic('light');
                  setExcluded((prev) =>
                    checked
                      ? [...prev, server.id]
                      : prev.filter((id) => id !== server.id)
                  );
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                style={styles.identity}
              >
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={checked ? Colors.steamBlue : Colors.textSecondary}
                />
                <View style={styles.flexOne}>
                  <Text style={styles.title} numberOfLines={1}>
                    {getServerLabel(server)}
                  </Text>
                  <Text
                    style={[styles.detail, { color: state.color }]}
                    numberOfLines={1}
                  >
                    {state.text}
                  </Text>
                  {update ? <Text style={styles.detail}>{update}</Text> : null}
                  {pc.connection === 'online' &&
                  pc.health &&
                  !pc.health.signedOut &&
                  !pc.health.broadcastSupported ? (
                    <Text style={styles.detail}>
                      Update Cerberus on this PC to receive broadcasts.
                    </Text>
                  ) : null}
                  {pc.notice ? (
                    <Text style={styles.detail}>{pc.notice}</Text>
                  ) : null}
                  {pc.error ? (
                    <Text style={styles.error}>{pc.error}</Text>
                  ) : null}
                </View>
              </SteamPressable>
              {shellMode === 'manager' && pc.connection === 'signin' ? (
                <SteamPressable
                  onPress={() => void signIn(server)}
                  hitSlop={10}
                  accessibilityRole="button"
                >
                  <Text style={styles.link}>Sign in</Text>
                </SteamPressable>
              ) : null}
              <SteamPressable
                onPress={() => {
                  triggerHaptic('light');
                  if (shellMode === 'manager') {
                    openInShell(server);
                    return;
                  }
                  selectServer(server.id);
                  router.back();
                }}
                disabled={
                  shellMode === 'manager' &&
                  (pc.connection === 'offline' || pc.connection === 'checking')
                }
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.link,
                    shellMode === 'manager' &&
                      (pc.connection === 'offline' || pc.connection === 'checking') &&
                      styles.disabled,
                  ]}
                >
                  Open
                </Text>
              </SteamPressable>
            </View>
          );
        })}
      </SteamSurface>

      {allTvs.length > 0 ? (
        <>
          <Text style={styles.sectionHeader}>TVs</Text>
          <SteamSurface>
            {allTvs.map(({ server, tv }, index) => {
              const online = getStatus(server.id).connection === 'online';
              return (
                <SteamPressable
                  key={`${server.id}/${tv.id}`}
                  onPress={() => {
                    triggerHaptic('light');
                    if (shellMode === 'manager') {
                      openInShell(
                        server,
                        `/tv?tv=${encodeURIComponent(tv.id)}&name=${encodeURIComponent(tv.name)}`
                      );
                      return;
                    }
                    router.push({
                      pathname: '/tv',
                      params: { server: server.id, tv: tv.id, name: tv.name },
                    });
                  }}
                  disabled={!online}
                  accessibilityRole="button"
                  style={[
                    styles.row,
                    index > 0 && styles.divider,
                    !online && styles.disabled,
                  ]}
                >
                  <Ionicons name="tv-outline" size={20} color={Colors.steamBlue} />
                  <View style={styles.flexOne}>
                    <Text style={styles.title} numberOfLines={1}>
                      {tv.name}
                    </Text>
                    <Text style={styles.detail} numberOfLines={1}>
                      via {getServerLabel(server)}
                      {online ? '' : ' · unavailable'}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={Colors.textSecondary}
                  />
                </SteamPressable>
              );
            })}
          </SteamSurface>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
    paddingTop: 14,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  card: { padding: 14, gap: 10 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  divider: { borderTopWidth: 1, borderTopColor: Colors.border },
  identity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flexOne: { flex: 1 },
  title: { fontSize: 15, fontWeight: '700', color: Colors.textBright },
  detail: { fontSize: 12, color: Colors.textSecondary },
  error: { fontSize: 12, color: Colors.red },
  link: { fontSize: 13, fontWeight: '600', color: Colors.steamBlue },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    letterSpacing: 0.9,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: Radii.sm,
    backgroundColor: Colors.bgDeep,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.text,
    fontSize: 14,
  },
  button: {
    flexGrow: 1,
    flexBasis: 'auto',
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  buttonText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.6 },
  disabled: { opacity: 0.4 },
});
