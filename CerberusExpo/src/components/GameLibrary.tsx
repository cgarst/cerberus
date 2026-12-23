import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getBaseUrl, SteamGame } from '../api/models';
import { cachedCoverUri, shellCover } from '../state/gameCache';
import { inShell } from '../shell';
import { usePCRemote } from '../state/usePCRemote';
import { Colors, Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { isWakeOnLanSupported } from '../utils/wakeOnLan';
import { SteamPressable, SteamSurface } from './SteamSurface';

const GAP = 8;
const INLINE_COUNT = 12;
const INLINE_WIDTH = 92;
const SORT_KEY = 'cerberus.gameSort';

// The server already lists games most recently played first.
const SORTS = [
  { id: 'recent', label: 'Recent' },
  { id: 'name', label: 'A–Z' },
] as const;
type GameSort = (typeof SORTS)[number]['id'];

/** The chosen order, remembered on this device. */
function useGameSort() {
  const [sort, setSort] = useState<GameSort>('recent');

  useEffect(() => {
    AsyncStorage.getItem(SORT_KEY)
      .then((saved) => {
        if (SORTS.some((s) => s.id === saved)) setSort(saved as GameSort);
      })
      .catch(() => {});
  }, []);

  const choose = (next: GameSort) => {
    setSort(next);
    AsyncStorage.setItem(SORT_KEY, next).catch(() => {});
  };

  return [sort, choose] as const;
}

/** Cover art sits behind the PC's sign-in. Web images cannot send headers, so they are fetched first. */
function useCoverSource(game: SteamGame) {
  const vm = usePCRemote();
  const artUrl = game.artUrl;
  const saved = cachedCoverUri(vm.activeServerId, game);
  const token = vm.bearerToken.trim();
  const base = getBaseUrl({
    pcHost: vm.pcHost,
    pcPort: vm.pcPort,
    pcMac: vm.pcMac,
    broadcastIp: vm.broadcastIp,
    bearerToken: token,
    wakeTimeoutSeconds: vm.wakeTimeoutSeconds,
  });
  const relative = Boolean(artUrl?.startsWith('/'));
  const uri = !artUrl ? null : relative ? (base ? `${base}${artUrl}` : null) : artUrl;
  const needsFetch = Platform.OS === 'web' && !inShell && relative && uri !== null;
  const saveable = inShell && relative;
  const serverId = vm.activeServerId;
  const online = vm.pcOnline;
  const [kept, setKept] = useState<{ key: string; uri: string } | null>(null);
  const keptKey = `${serverId}|${game.id}|${artUrl}`;

  useEffect(() => {
    if (!saveable) return;
    let cancelled = false;
    // Without a link the script only reads its copy, so a sleeping PC isn't tried.
    void shellCover(serverId, game, online ? uri : null, token).then((dataUrl) => {
      if (!cancelled && dataUrl) setKept({ key: keptKey, uri: dataUrl });
    });
    return () => {
      cancelled = true;
    };
    // The key covers the parts of the game the cover depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveable, keptKey, online, uri, token]);
  const [fetched, setFetched] = useState<{ uri: string; objectUrl: string } | null>(null);

  useEffect(() => {
    if (!needsFetch || !uri) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    fetch(uri, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    })
      .then((resp) => (resp.ok ? resp.blob() : null))
      .then((blob) => {
        if (!blob || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setFetched({ uri, objectUrl });
      })
      .catch(() => {
        // The tile keeps showing the game's name.
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [needsFetch, uri, token]);

  return useMemo(() => {
    if (saved) return { uri: saved };
    if (saveable) return kept?.key === keptKey ? { uri: kept.uri } : null;
    if (!uri) return null;
    if (needsFetch) return fetched?.uri === uri ? { uri: fetched.objectUrl } : null;
    return relative && token
      ? { uri, headers: { Authorization: `Bearer ${token}` } }
      : { uri };
  }, [saved, saveable, kept, keptKey, uri, needsFetch, fetched, relative, token]);
}

function GameTile({
  game,
  width,
  onPicked,
}: {
  game: SteamGame;
  width: number;
  onPicked?: () => void;
}) {
  const vm = usePCRemote();
  const source = useCoverSource(game);
  const [failedUri, setFailedUri] = useState<string | null>(null);

  return (
    <SteamPressable
      onPress={() => {
        triggerHaptic('medium');
        void vm.launchGame(game);
        onPicked?.();
      }}
      disabled={vm.busy}
      accessibilityLabel={`Play ${game.name}`}
      style={[styles.tile, { width, height: width * 1.5 }, vm.busy && styles.disabled]}
    >
      <Text style={styles.tileName} numberOfLines={4}>
        {game.name}
      </Text>
      {source && source.uri !== failedUri ? (
        <Image
          source={source}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          onError={() => setFailedUri(source.uri)}
        />
      ) : null}
    </SteamPressable>
  );
}

/** The most recently played games in one scrolling row, for the home screen. */
export function GameShelf({ onSeeAll }: { onSeeAll: () => void }) {
  const vm = usePCRemote();
  if (vm.games.length === 0) return null;

  return (
    <SteamSurface style={styles.shelfCard}>
      <View style={styles.shelfHeader}>
        <Text style={styles.sectionHeader}>LIBRARY · GAMES ({vm.games.length})</Text>
        <SteamPressable onPress={onSeeAll} hitSlop={8}>
          <Text style={styles.seeAll}>See all</Text>
        </SteamPressable>
      </View>
      <ScrollView horizontal contentContainerStyle={styles.shelfRow}>
        {vm.games.slice(0, INLINE_COUNT).map((game) => (
          <GameTile key={game.id} game={game} width={INLINE_WIDTH} />
        ))}
      </ScrollView>
    </SteamSurface>
  );
}

/** Every installed game as a searchable grid of covers. */
export function GameGrid() {
  const vm = usePCRemote();
  const router = useRouter();
  // The home screen shows the wake's progress and its cancel button.
  const onPicked = () => {
    if (!vm.pcOnline || vm.wakeInProgress) router.dismissTo('/');
  };
  const insets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [width, setWidth] = useState(0);

  const [sort, setSort] = useGameSort();

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const matches = q ? vm.games.filter((g) => g.name.toLowerCase().includes(q)) : vm.games;
    return sort === 'name'
      ? [...matches].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      : matches;
  }, [searchText, sort, vm.games]);

  const columns = Math.max(3, Math.floor((width + GAP) / (120 + GAP)));
  const tileWidth = Math.floor((width - GAP * (columns - 1)) / columns);

  const onRefresh = async () => {
    setRefreshing(true);
    await vm.fetchGames();
    setRefreshing(false);
  };

  return (
    <View style={styles.panel} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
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
            <Ionicons name="close-circle" size={14} color={Colors.textSecondary} />
          </SteamPressable>
        ) : null}
      </View>

      <View style={styles.sortBar}>
        {SORTS.map(({ id, label }) => (
          <SteamPressable
            key={id}
            onPress={() => {
              triggerHaptic('light');
              setSort(id);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: sort === id }}
            style={[styles.sortOption, sort === id && styles.sortOptionActive]}
          >
            <Text style={[styles.sortText, sort === id && styles.sortTextActive]}>{label}</Text>
          </SteamPressable>
        ))}
      </View>

      {width > 0 ? (
        <FlatList
          // FlatList cannot change its column count in place.
          key={columns}
          numColumns={columns}
          data={vm.pcOnline || isWakeOnLanSupported ? filtered : []}
          keyExtractor={(game) => game.id}
          renderItem={({ item }) => (
            <GameTile game={item} width={tileWidth} onPicked={onPicked} />
          )}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={[styles.gridContent, { paddingBottom: 24 + insets.bottom }]}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {vm.games.length > 0 && (vm.pcOnline || isWakeOnLanSupported)
                ? 'No matching games'
                : !vm.pcOnline
                ? 'PC offline'
                : 'No installed Steam games found'}
            </Text>
          }
          refreshControl={
            Platform.OS !== 'web' ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={Colors.steamBlue}
              />
            ) : undefined
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, gap: 10 },
  shelfCard: { padding: 14, gap: 10 },
  shelfHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    letterSpacing: 0.9,
  },
  seeAll: { fontSize: 12, fontWeight: '600', color: Colors.steamBlue },
  shelfRow: { gap: GAP },
  gridRow: { gap: GAP },
  gridContent: { gap: GAP },
  tile: {
    borderRadius: Radii.xs,
    backgroundColor: Colors.sidebar,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  tileName: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text,
    textAlign: 'center',
  },
  searchBar: {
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
  sortBar: {
    flexDirection: 'row',
    backgroundColor: Colors.chrome,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  sortOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  sortOptionActive: {
    backgroundColor: Colors.surfaceElevated,
    borderBottomColor: Colors.steamBlue,
  },
  sortText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  sortTextActive: { color: Colors.textBright },
  searchInput: { flex: 1, fontSize: 13, color: Colors.text },
  emptyText: { fontSize: 13, color: Colors.textSecondary, paddingVertical: 8 },
  disabled: { opacity: 0.45 },
});
