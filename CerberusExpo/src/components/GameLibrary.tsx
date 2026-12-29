import React, { useEffect, useMemo, useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { getBaseUrl, SteamGame } from '../api/models';
import { cachedCoverUri } from '../state/gameCache';
import { usePCRemote } from '../state/usePCRemote';
import { Colors, Radii } from '../theme';
import { Btn, Card, Header, Icon, Row, T } from '../ui/kit';
import { isWakeOnLanSupported } from '../utils/wakeOnLan';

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
  const needsFetch = Platform.OS === 'web' && relative && uri !== null;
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
    if (!uri) return null;
    if (needsFetch) return fetched?.uri === uri ? { uri: fetched.objectUrl } : null;
    return relative && token
      ? { uri, headers: { Authorization: `Bearer ${token}` } }
      : { uri };
  }, [saved, uri, needsFetch, fetched, relative, token]);
}

export function Cover({
  game,
  width,
  playBadge,
  onPicked,
}: {
  game: SteamGame;
  width: number;
  /** For covers whose tap wakes the PC first. */
  playBadge?: boolean;
  /** Called when the tap needs the home screen next. */
  onPicked?: () => void;
}) {
  const vm = usePCRemote();
  const source = useCoverSource(game);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const height = Math.round(width * 1.5);
  // With the PC asleep a tap only picks the game; a wake button starts it.
  const picking = isWakeOnLanSupported && vm.hasCompletedInitialCheck && !vm.pcOnline && !vm.wakeInProgress;
  const picked = picking && vm.pickedGame?.id === game.id;

  return (
    <Btn
      variant="plain"
      feel="medium"
      disabled={vm.busy}
      label={picking ? game.name : `Play ${game.name}`}
      selected={picking ? picked : undefined}
      onPress={() => {
        // The home screen has the wake buttons, progress and cancel button.
        const leaves = !vm.pcOnline || vm.wakeInProgress;
        if (picking) {
          vm.pickGame(picked ? null : game);
          onPicked?.();
        } else {
          void vm.launchGame(game).then((asleep) => {
            if (asleep || leaves) onPicked?.();
          });
        }
      }}
    >
      <View style={[styles.cover, { width, height }]}>
        <T s="caption2" center color={Colors.text} numberOfLines={4} style={styles.name}>
          {game.name}
        </T>
        {source && source.uri !== failedUri ? (
          <Image
            source={source}
            style={[styles.art, { width, height }]}
            resizeMode="cover"
            onError={() => setFailedUri(source.uri)}
          />
        ) : null}
        {picked ? <View style={styles.outline} /> : null}
        {playBadge || picked ? (
          <View style={[styles.badge, picked && styles.pickedBadge]}>
            <Icon name={picked ? 'checkmark' : 'play.fill'} size={15} color={Colors.textBright} />
          </View>
        ) : null}
      </View>
    </Btn>
  );
}

/** Big art to fill an offline home screen, leaving the next cover peeking in. */
export function GameShelf({ onSeeAll }: { onSeeAll: () => void }) {
  const vm = usePCRemote();
  const screen = useWindowDimensions();
  if (vm.games.length === 0) return null;
  const width = Math.round(Math.min(screen.width * 0.52, screen.height * 0.24));

  return (
    <Card>
      <Row style={styles.header}>
        <Header text="WAKE & PLAY" />
        <Btn variant="plain" onPress={onSeeAll}>
          <T s="caption" color={Colors.steamBlue}>
            See all
          </T>
        </Btn>
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
        {vm.games.slice(0, 12).map((game) => (
          <Cover key={game.id} game={game} width={width} playBadge />
        ))}
      </ScrollView>
      {vm.pickedGame ? (
        <T s="footnote" color={Colors.textSecondary}>
          {vm.pickedGame.name} starts after you press a button below.
        </T>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { justifyContent: 'space-between' },
  shelf: { gap: 8 },
  cover: {
    borderRadius: Radii.md,
    overflow: 'hidden',
    backgroundColor: '#272e39',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { padding: 6 },
  art: { position: 'absolute', top: 0, left: 0 },
  outline: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderWidth: 3,
    borderColor: Colors.steamBlue,
    borderRadius: Radii.md,
  },
  pickedBadge: { backgroundColor: Colors.steamBlue },
  badge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.steamGreenBright,
  },
});
