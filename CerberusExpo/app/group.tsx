import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { Redirect, useNavigation, useRouter } from 'expo-router';
import { getServerLabel, ServerProfile } from '../src/state/storage';
import {
  canRun,
  GroupAction,
  PCStatus,
  useGroupPCs,
} from '../src/state/useGroupPCs';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { HeaderButtons } from '../src/ui/headerButtons';
import { Btn, Card, Field, Header, Icon, Row, Screen, T, Tile } from '../src/ui/kit';
import { triggerHaptic } from '../src/utils/haptics';

interface ActionSpec {
  id: GroupAction;
  label: string;
  /** An SF Symbol name. */
  icon: string;
  color: string;
  /** Asked before running; omitted for harmless actions. */
  confirm?: { title: string; body: string };
}

const POWER_ACTIONS: ActionSpec[] = [
  { id: 'wake', label: 'Wake', icon: 'power', color: Colors.steamGreenBright },
  {
    id: 'lock',
    label: 'Lock',
    icon: 'lock.fill',
    color: Colors.text,
    confirm: { title: 'Lock', body: 'Unlocking has to be done at the PC.' },
  },
  {
    id: 'sleep',
    label: 'Sleep',
    icon: 'moon.fill',
    color: Colors.orange,
    confirm: {
      title: 'Sleep',
      body: 'Each PC reverts to its default profile first.',
    },
  },
  {
    id: 'shutdown',
    label: 'Shut Down',
    icon: 'power',
    color: Colors.red,
    confirm: {
      title: 'Shut down',
      body: 'Each PC reverts to its default profile first.',
    },
  },
];

const UPDATE_ACTIONS: ActionSpec[] = [
  { id: 'checkUpdates', label: 'Check', icon: 'magnifyingglass', color: Colors.text },
  {
    id: 'installUpdates',
    label: 'Install',
    icon: 'arrow.down.circle',
    color: Colors.steamBlue,
    confirm: {
      title: 'Install updates on',
      body: 'Sleep and shutdown are unavailable until the install finishes.',
    },
  },
  {
    id: 'restart',
    label: 'Restart',
    icon: 'arrow.clockwise',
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

/** Managing several PCs is for the mobile apps only. */
export default function GroupRoute() {
  return Platform.OS === 'web' ? <Redirect href="/" /> : <GroupScreen />;
}

function GroupScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  // False when the app opened here, and home isn't underneath.
  const hasHomeBelow = Boolean(
    navigation.getState()?.routes.some((r) => r.name === 'index')
  );
  const openSettings = () => router.push('/settings');
  const { selectServer, broadcastSeconds } = usePCRemote();
  const { servers, getStatus, run } = useGroupPCs();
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
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action.label,
        style: 'destructive',
        onPress: () => run(action.id, ids),
      },
    ]);
  };

  const buttons = (actions: ActionSpec[]) => (
    <Row>
      {actions.map((action) => {
        const eligible = selected.filter((s) => canRun(action.id, s, getStatus(s.id)));
        return (
          <Tile
            key={action.id}
            title={eligible.length ? `${action.label} (${eligible.length})` : action.label}
            icon={action.icon}
            color={action.color}
            textColor={action.color}
            tint={action.color}
            disabled={!eligible.length}
            onPress={() => request(action, eligible)}
          />
        );
      })}
    </Row>
  );

  return (
    <>
      {/* As the first screen, this needs its own way into Settings. */}
      <HeaderButtons items={[{ label: 'Settings', icon: 'gearshape', onPress: openSettings }]} />
      <Screen gap={12}>
        <Card>
          <Row style={styles.between}>
            <T s="headline">
              {selected.length} of {servers.length} selected
            </T>
            <Btn variant="plain" onPress={() => setExcluded(allSelected ? servers.map((s) => s.id) : [])}>
              <T color={Colors.steamBlue}>{allSelected ? 'Select none' : 'Select all'}</T>
            </Btn>
          </Row>
          {buttons(POWER_ACTIONS)}
          <Header text="WINDOWS UPDATE" />
          {buttons(UPDATE_ACTIONS)}
          <Header text="BROADCAST" />
          <Field
            value={message}
            onChangeText={setMessage}
            onSubmitEditing={sendBroadcast}
            placeholder="Message to show full screen"
            maxLength={200}
            returnKeyType="send"
            accessibilityLabel="Broadcast message"
          />
          <Btn feel="medium" tint={Colors.steamBlue} disabled={!canBroadcast} onPress={sendBroadcast}>
            <Icon name="megaphone.fill" color={Colors.steamBlue} size={15} />
            <T s="caption" bold color={Colors.steamBlue}>
              {canBroadcast ? `Send (${receivers.length})` : 'Send'}
            </T>
          </Btn>
          <T s="caption" color={Colors.textSecondary}>
            Shows for {broadcastSeconds} seconds. Change this in Settings.
          </T>
        </Card>

        {servers.map((server) => {
          const pc = getStatus(server.id);
          const checked = !excluded.includes(server.id);
          const state = describe(server, pc);
          const update = describeUpdate(pc);
          return (
            <Card key={server.id}>
              <Row gap={10}>
                <Btn
                  variant="plain"
                  label={`Select ${getServerLabel(server)}`}
                  style={styles.flex}
                  onPress={() =>
                    setExcluded((prev) =>
                      checked ? [...prev, server.id] : prev.filter((id) => id !== server.id)
                    )
                  }
                >
                  <Row gap={10}>
                    <Icon
                      name={checked ? 'checkmark.square.fill' : 'square'}
                      size={20}
                      color={checked ? Colors.steamBlue : Colors.textSecondary}
                    />
                    <View style={styles.identity}>
                      <T s="headline" numberOfLines={1}>
                        {getServerLabel(server)}
                      </T>
                      <Detail text={state.text} color={state.color} />
                      {update ? <Detail text={update} /> : null}
                      {pc.health && !pc.health.signedOut && !pc.health.broadcastSupported ? (
                        <Detail text="Update Cerberus on this PC to receive broadcasts." />
                      ) : null}
                      {pc.notice ? <Detail text={pc.notice} /> : null}
                      {pc.error ? <Detail text={pc.error} color={Colors.red} /> : null}
                    </View>
                  </Row>
                </Btn>
                <Btn
                  variant="plain"
                  onPress={() => {
                    selectServer(server.id);
                    if (hasHomeBelow) router.dismissTo('/');
                    else router.push('/');
                  }}
                >
                  <T color={Colors.steamBlue}>Open</T>
                </Btn>
              </Row>
            </Card>
          );
        })}
      </Screen>
    </>
  );
}

function Detail({ text, color = Colors.textSecondary }: { text: string; color?: string }) {
  return (
    <T s="caption" color={color}>
      {text}
    </T>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between' },
  flex: { flex: 1 },
  identity: { flex: 1, gap: 2, borderRadius: Radii.xs },
});
