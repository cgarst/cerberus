import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { OpenWindow } from '../src/api/models';
import { usePCRemote } from '../src/state/usePCRemote';
import { useScreenRefresh } from '../src/state/useScreenRefresh';
import { Colors } from '../src/theme';
import { HeaderButtons } from '../src/ui/headerButtons';
import { Btn, Card, DataIcon, Empty, Row, Screen, T, Tile } from '../src/ui/kit';

const processLabel = (w: OpenWindow) => (w.process ? `${w.process}.exe` : w.pid != null ? `PID ${w.pid}` : '');

export default function WindowsScreen() {
  const vm = usePCRemote();
  useScreenRefresh(vm.fetchWindows);

  return (
    <>
      {Platform.OS === 'web' ? (
        <HeaderButtons items={[{ label: 'Refresh', icon: 'arrow.clockwise', onPress: () => void vm.fetchWindows() }]} />
      ) : null}
      <Screen onRefresh={vm.fetchWindows} gap={8}>
        {vm.pcOnline ? (
          <Row>
            <Tile title="Task View" icon="square.on.square" disabled={vm.busy} onPress={() => void vm.openTaskView()} />
            <Tile
              title="Close All"
              feel="warning"
              icon="xmark.circle"
              color={Colors.red}
              disabled={vm.busy || !vm.windows.length}
              onPress={() => void vm.closeAllWindows()}
            />
          </Row>
        ) : null}
        {!vm.pcOnline ? (
          <Empty text="PC offline" />
        ) : !vm.windows.length ? (
          <Empty text="No open windows" />
        ) : (
          vm.windows.map((win) => (
            <Card key={win.hwnd}>
              <Row gap={10}>
                <DataIcon data={win.icon} fallback="macwindow" />
                <View style={styles.text}>
                  <T numberOfLines={1}>{win.title || '(untitled)'}</T>
                  <T s="caption" color={Colors.textSecondary} numberOfLines={1}>
                    {processLabel(win)}
                  </T>
                </View>
                <Btn variant="plain" disabled={vm.busy} onPress={() => void vm.focusWindow(win)}>
                  <T color={Colors.steamBlue}>Focus</T>
                </Btn>
                <Btn variant="plain" feel="warning" disabled={vm.busy} onPress={() => void vm.closeWindow(win)}>
                  <T color={Colors.red}>Close</T>
                </Btn>
              </Row>
            </Card>
          ))
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({ text: { flex: 1 } });
