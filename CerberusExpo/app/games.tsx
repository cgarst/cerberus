import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { Cover } from '../src/components/GameLibrary';
import { usePCRemote } from '../src/state/usePCRemote';
import { useScreenRefresh } from '../src/state/useScreenRefresh';
import { HeaderButtons } from '../src/ui/headerButtons';
import { Empty, Field, Screen } from '../src/ui/kit';
import { Segmented } from '../src/ui/Segmented';

const SORT_KEY = 'game_sort';

export default function GamesScreen() {
  const vm = usePCRemote();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('recent');
  const [space, setSpace] = useState(0);
  useScreenRefresh(vm.fetchGames);

  useEffect(() => {
    AsyncStorage.getItem(SORT_KEY)
      .then((saved) => {
        if (saved === 'name') setSort(saved);
      })
      .catch(() => {});
  }, []);

  const query = search.trim().toLowerCase();
  const matches = query ? vm.games.filter((g) => g.name.toLowerCase().includes(query)) : vm.games;
  // The server already lists games most recently played first.
  const games =
    sort === 'name'
      ? [...matches].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      : matches;
  const columns = Math.max(3, Math.floor((space + 8) / 128));
  const width = Math.floor((space - 8 * (columns - 1)) / columns);

  return (
    <>
      {/* Native clients refresh by pulling down. */}
      {Platform.OS === 'web' ? (
        <HeaderButtons items={[{ label: 'Refresh', icon: 'arrow.clockwise', onPress: () => void vm.fetchGames() }]} />
      ) : null}
      <Screen onRefresh={vm.fetchGames} gap={10} width={900}>
        <Field
          value={search}
          onChangeText={setSearch}
          placeholder="Filter by name"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Segmented
          label="Sort"
          options={[
            { id: 'recent', label: 'Recent' },
            { id: 'name', label: 'A–Z' },
          ]}
          value={sort}
          onChange={(next) => {
            setSort(next);
            AsyncStorage.setItem(SORT_KEY, next).catch(() => {});
          }}
        />
        <View
          onLayout={(e) => setSpace(e.nativeEvent.layout.width)}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
        >
          {space > 0
            ? games.map((game) => (
                <Cover
                  key={game.id}
                  game={game}
                  width={width}
                  onPicked={() => {
                    // The home screen shows the wake's progress and its cancel button.
                    if (!vm.pcOnline || vm.wakeInProgress) router.dismissTo('/');
                  }}
                />
              ))
            : null}
        </View>
        {games.length ? null : (
          <Empty
            text={vm.games.length ? 'No matching games' : vm.pcOnline ? 'No installed Steam games found' : 'PC offline'}
          />
        )}
      </Screen>
    </>
  );
}
