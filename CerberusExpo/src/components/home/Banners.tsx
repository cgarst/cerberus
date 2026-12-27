import React from 'react';
import { StyleSheet } from 'react-native';
import { isUpdateInProgress, ServerUpdate } from '../../state/serverUpdate';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors } from '../../theme';
import { Btn, Card, Icon, Row, T } from '../../ui/kit';

function describe(update: ServerUpdate): string {
  switch (update.phase) {
    case 'starting':
      return 'Checking for the update…';
    case 'downloading':
      return `Downloading update… ${update.percent ?? 0}%`;
    case 'installing':
      return 'Installing. Your PC will reconnect in a moment.';
    case 'succeeded':
      return `Your PC now runs v${update.version}.`;
    case 'failed':
      return update.error ?? 'The server update failed.';
    case 'unconfirmed':
      return "Couldn't confirm the update. Check the Cerberus tray icon on your PC.";
  }
}

function Dismiss({ onPress }: { onPress: () => void }) {
  return (
    <Btn variant="plain" label="Dismiss" onPress={onPress}>
      <Icon name="xmark" color={Colors.textSecondary} />
    </Btn>
  );
}

export function Banners() {
  const vm = usePCRemote();
  const update = vm.serverUpdate;
  const advisory = vm.serverUpdateAdvisory;
  const done = update?.phase === 'succeeded';
  const offer = advisory?.canInstallUpdate && (!update || update.phase === 'failed');

  return (
    <>
      {vm.lastError ? (
        <Card>
          <Row>
            <Icon name="exclamationmark.triangle.fill" color={Colors.red} />
            <T s="footnote" color={Colors.text} style={styles.text}>
              {vm.lastError}
            </T>
            <Dismiss onPress={vm.clearError} />
          </Row>
        </Card>
      ) : null}
      {update || advisory ? (
        <Card>
          <Row>
            <Icon
              name={done ? 'checkmark.circle.fill' : 'arrow.up.circle.fill'}
              color={done ? Colors.steamGreenBright : Colors.orange}
            />
            <T s="footnote" color={Colors.text} style={styles.text} accessibilityLiveRegion="polite">
              {update ? describe(update) : advisory?.message}
            </T>
            {offer ? (
              <Btn variant="plain" feel="medium" onPress={() => void vm.updateServerNow()}>
                <T color={Colors.steamBlue}>Update</T>
              </Btn>
            ) : null}
            {!isUpdateInProgress(update) && !done ? (
              <Dismiss onPress={update ? vm.dismissServerUpdate : vm.dismissServerUpdateAdvisory} />
            ) : null}
          </Row>
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ text: { flex: 1 } });
