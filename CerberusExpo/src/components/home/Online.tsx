import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { OSD_MODES } from '../../api/models';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors } from '../../theme';
import { confirm } from '../../ui/dialogs';
import { Btn, Card, Header, Row, T, Tile } from '../../ui/kit';
import { Segmented } from '../../ui/Segmented';
import { TelemetrySection } from '../TelemetrySection';

/** From this width the controls and the stats sit side by side. */
export const WIDE = 900;

function PendingSwitch() {
  const vm = usePCRemote();
  const pending = vm.health?.pendingProfileId;
  if (!pending) return null;
  const name = vm.profiles.find((p) => p.id.toLowerCase() === pending.toLowerCase())?.name ?? pending;
  const waitingFor = vm.health?.pendingSwitchReason === 'waiting-for-display-ready' ? 'TV/HDR' : 'display';
  return (
    <Card>
      <Row>
        <T s="footnote" color={Colors.orange} style={styles.flex}>
          Waiting for {name} {waitingFor} to come online...
        </T>
        <Btn variant="plain" disabled={vm.busy} onPress={() => void vm.cancelPendingSwitch()}>
          <T color={Colors.steamBlue}>Cancel</T>
        </Btn>
      </Row>
    </Card>
  );
}

export function Online() {
  const vm = usePCRemote();
  const router = useRouter();
  const wide = useWindowDimensions().width >= WIDE;
  const health = vm.health;
  if (!health) return null;
  // With nobody signed in there is no desktop to arrange, launch on or list.
  const signedOut = Boolean(health.signedOut);
  const metrics = health.metrics;
  const available = metrics?.availableOsdModes;
  const osd = available?.length
    ? OSD_MODES.filter((m) => available.includes(m.id))
    : metrics?.osdEnabled != null
    ? OSD_MODES.slice(0, 2)
    : [];

  const power = async (title: string, message: string, label: string, run: () => Promise<void>) => {
    if (await confirm(title, message, label)) await run();
  };
  // A service too old to report Windows Update support can't restart.
  const canRestart = health.windowsUpdateSupported != null;
  // The mobile apps update Windows from Manage PCs, which the web UI doesn't have.
  const canUpdate = Platform.OS === 'web' && Boolean(health.windowsUpdateSupported);

  const stats = metrics ? <TelemetrySection metrics={metrics} /> : null;
  const controls = (
    <>
      {signedOut ? null : (
        <View style={styles.section}>
          <Header text="DESKTOP" />
          <Row>
            {vm.games.length ? (
              <Tile title={`Games (${vm.games.length})`} icon="gamecontroller.fill" onPress={() => router.push('/games')} />
            ) : null}
            <Tile title={`Shortcuts (${vm.shortcuts.length})`} icon="square.grid.2x2.fill" onPress={() => router.push('/shortcuts')} />
            <Tile title={`Windows (${vm.windows.length})`} icon="macwindow.on.rectangle" onPress={() => router.push('/windows')} />
          </Row>
        </View>
      )}
      {osd.length ? (
        <View style={styles.section}>
          <Header text="OSD" />
          <Segmented
            label="OSD"
            options={osd.map((m) => ({ id: m.id, label: m.shortLabel }))}
            value={metrics?.osdMode ?? (metrics?.osdEnabled ? 'afterburner' : 'off')}
            onChange={(id) => void vm.setOsdMode(id as (typeof OSD_MODES)[number]['id'])}
          />
        </View>
      ) : null}
      {vm.showPower || canUpdate ? (
        <View style={styles.section}>
          <Header text="POWER" />
          <Row>
            {canUpdate ? (
              <Tile title="UPDATES" icon="arrow.down.circle" onPress={() => router.push('/updates')} />
            ) : null}
            {vm.showPower && canRestart ? (
              <Tile
                title="RESTART"
                icon="arrow.clockwise"
                feel="warning"
                color={Colors.orange}
                disabled={vm.busy}
                onPress={() =>
                  void power(
                    'Restart PC?',
                    'Unsaved work may stop the restart. Cerberus comes back only after you are signed in.',
                    'Restart',
                    vm.restartPC
                  )
                }
              />
            ) : null}
            {vm.showPower ? (
              <Tile
                title="SHUT DOWN"
                icon="power"
                feel="warning"
                color={Colors.red}
                disabled={vm.busy}
                onPress={() =>
                  void power(
                    'Shut down PC?',
                    'If another profile is active, CerberusService will revert to the default profile before shutting down.',
                    'Shut Down',
                    vm.shutdownPC
                  )
                }
              />
            ) : null}
          </Row>
        </View>
      ) : null}
    </>
  );

  return (
    <>
      <PendingSwitch />
      {wide ? (
        <Row gap={14} style={styles.columns}>
          <View style={styles.column}>{controls}</View>
          <View style={styles.column}>{stats}</View>
        </Row>
      ) : (
        <>
          {stats}
          {controls}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: 8 },
  columns: { alignItems: 'flex-start' },
  column: { flex: 1, gap: 14 },
});
