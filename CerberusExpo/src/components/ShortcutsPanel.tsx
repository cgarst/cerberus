import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePCRemote } from '../state/usePCRemote';
import { Colors, Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { Base64Image } from './Base64Image';
import { SteamPressable } from './SteamSurface';

export function ShortcutsPanel() {
  const vm = usePCRemote();
  const insets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return vm.shortcuts;
    return vm.shortcuts.filter((s) => s.name.toLowerCase().includes(q));
  }, [searchText, vm.shortcuts]);

  const onRefresh = async () => {
    setRefreshing(true);
    await vm.fetchShortcuts();
    setRefreshing(false);
  };

  const renderShortcutItem = (item: (typeof filtered)[number]) => (
    <SteamPressable
      key={item.path}
      onPress={() => {
        triggerHaptic('medium');
        void vm.launchShortcut(item);
      }}
      disabled={vm.busy}
      style={[styles.row, vm.busy && styles.disabled]}
    >
      <Base64Image
        dataUrl={item.icon}
        size={22}
        fallbackIcon="play-circle"
        fallbackColor={Colors.steamBlue}
      />
      <Text style={styles.rowTitle} numberOfLines={1}>
        {item.name}
      </Text>
      <Ionicons
        name="play"
        size={11}
        color={Colors.steamGreenBright}
      />
    </SteamPressable>
  );

  const emptyMessage = (
    <Text style={styles.emptyText}>
      {!vm.pcOnline
        ? 'PC offline'
        : vm.shortcuts.length === 0
        ? 'No desktop shortcuts found'
        : 'No matching shortcuts'}
    </Text>
  );

  return (
    <View style={styles.panel}>
      <View style={styles.searchBar}>
        <Ionicons name="search" size={14} color={Colors.textSecondary} />
        <TextInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Filter by name"
          placeholderTextColor={Colors.textMuted}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchText.length > 0 ? (
          <SteamPressable onPress={() => setSearchText('')} hitSlop={8}>
            <Ionicons
              name="close-circle"
              size={14}
              color={Colors.textSecondary}
            />
          </SteamPressable>
        ) : null}
      </View>

      {/* Always a list, so an empty or offline screen can still be pulled. */}
      <FlatList
        data={vm.pcOnline ? filtered : []}
        ListEmptyComponent={emptyMessage}
        keyExtractor={(item) => item.path}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: 24 + insets.bottom },
        ]}
        refreshControl={
          Platform.OS !== 'web' ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Colors.steamBlue}
            />
          ) : undefined
        }
        renderItem={({ item }) => renderShortcutItem(item)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    gap: 10,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.bgDeep,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.xs,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.text,
  },
  listContent: {
    gap: 6,
    paddingBottom: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: Radii.xs,
    backgroundColor: Colors.sidebar,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    fontWeight: '500',
    color: Colors.text,
  },
  emptyText: {
    fontSize: 13,
    color: Colors.textSecondary,
    paddingVertical: 8,
  },
  disabled: { opacity: 0.45 },
});
