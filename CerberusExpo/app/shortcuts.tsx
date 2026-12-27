import React, { useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { usePCRemote } from '../src/state/usePCRemote';
import { useScreenRefresh } from '../src/state/useScreenRefresh';
import { Colors, Radii } from '../src/theme';
import { HeaderButtons } from '../src/ui/headerButtons';
import { Btn, DataIcon, Empty, Field, Icon, Screen, T } from '../src/ui/kit';

export default function ShortcutsScreen() {
  const vm = usePCRemote();
  const [search, setSearch] = useState('');
  useScreenRefresh(vm.fetchShortcuts);
  const query = search.trim().toLowerCase();
  const shown = vm.shortcuts.filter((s) => s.name.toLowerCase().includes(query));

  return (
    <>
      {Platform.OS === 'web' ? (
        <HeaderButtons items={[{ label: 'Refresh', icon: 'arrow.clockwise', onPress: () => void vm.fetchShortcuts() }]} />
      ) : null}
      <Screen onRefresh={vm.fetchShortcuts} gap={8}>
        <Field
          value={search}
          onChangeText={setSearch}
          placeholder="Filter by name"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {!vm.pcOnline ? (
          <Empty text="PC offline" />
        ) : !shown.length ? (
          <Empty text={vm.shortcuts.length ? 'No matching shortcuts' : 'No desktop shortcuts found'} />
        ) : (
          shown.map((shortcut) => (
            <Btn
              key={shortcut.path}
              radius={Radii.lg}
              feel="medium"
              disabled={vm.busy}
              onPress={() => void vm.launchShortcut(shortcut)}
              contentStyle={styles.row}
            >
              <DataIcon data={shortcut.icon} fallback="play.circle" />
              <T numberOfLines={1} style={styles.name}>
                {shortcut.name}
              </T>
              <Icon name="play.fill" color={Colors.steamGreenBright} />
            </Btn>
          ))
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 46, gap: 10, justifyContent: 'flex-start' },
  name: { flex: 1 },
});
