import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { getBaseUrl } from '../../api/models';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors, Radii } from '../../theme';
import { getCachedSteamHeroArt } from '../../utils/steamHero';
import { Btn, Icon, Row, T } from '../../ui/kit';

/** The running game's art. It sits behind the PC's sign-in, which web images cannot send. */
function useHeroSource(art: string | null | undefined, demoGame: string | null) {
  const vm = usePCRemote();
  const token = vm.bearerToken.trim();
  const base = getBaseUrl({
    pcHost: vm.pcHost,
    pcPort: vm.pcPort,
    pcMac: vm.pcMac,
    broadcastIp: vm.broadcastIp,
    bearerToken: token,
    wakeTimeoutSeconds: vm.wakeTimeoutSeconds,
  });
  const own = Boolean(art?.startsWith('/'));
  const uri = art
    ? own
      ? base
        ? `${base}${art}`
        : null
      : art
    : demoGame
    ? getCachedSteamHeroArt(demoGame)?.heroUrl ?? null
    : null;
  const needsFetch = Platform.OS === 'web' && own && Boolean(token);
  const [fetched, setFetched] = useState<{ uri: string; objectUrl: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!needsFetch || !uri) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    fetch(uri, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((resp) => (resp.ok ? resp.blob() : null))
      .then((blob) => {
        if (!blob || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setFetched({ uri, objectUrl });
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [needsFetch, uri, token]);

  if (!uri || uri === failed) return { source: null, onError: () => {} };
  const source = needsFetch
    ? fetched?.uri === uri
      ? { uri: fetched.objectUrl }
      : null
    : own && token
    ? { uri, headers: { Authorization: `Bearer ${token}` } }
    : { uri };
  return { source, onError: () => setFailed(uri) };
}

export function Hero() {
  const vm = usePCRemote();
  const online = vm.pcOnline;
  const health = online ? vm.health : null;
  const frozen = health?.frozenGame;
  const art = frozen ? frozen.heroUrl : health?.metrics?.frameAppHeroUrl;
  const game = frozen?.name || health?.metrics?.frameAppName || null;
  const signedOut = Boolean(health?.signedOut);
  const hero = useHeroSource(art, vm.isDemoMode ? game : null);

  const checked = vm.hasCompletedInitialCheck;
  const asleep = checked && !online && !vm.wakeInProgress;
  const colors: [string, string] = vm.wakeInProgress
    ? ['#281f15', '#1d222c']
    : asleep
    ? ['#3a4266', '#232940']
    : !online
    ? ['#161b22', '#19202a']
    : vm.isStreaming
    ? ['#221b33', '#1c2433']
    : vm.isNonDefaultActive
    ? ['#11283f', '#192638']
    : ['#14281b', '#192533'];
  const title = !checked
    ? 'Checking…'
    : !online
    ? 'Offline'
    : signedOut
    ? 'Signed Out'
    : game ?? (vm.authRequired || vm.passwordNotSet ? 'Sign-in required' : 'Ready');
  // With one profile there is nothing to tell apart.
  const where = !health
    ? null
    : vm.isStreaming
    ? 'Streaming'
    : vm.profiles.length > 1
    ? vm.activeProfile?.name
    : null;
  const canFreeze = Boolean(game && health?.gameFreezeSupported && !signedOut);

  return (
    <View style={styles.hero}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {hero.source ? (
        <Image source={hero.source} style={styles.art} resizeMode="cover" onError={hero.onError} />
      ) : null}
      {asleep ? (
        <View style={styles.moon} pointerEvents="none">
          <Icon name="moon.zzz.fill" size={76} color="rgba(150, 165, 230, 0.28)" />
        </View>
      ) : null}
      <View style={styles.text}>
        <Row gap={6}>
          <T s="caption" bold color={Colors.textSecondary} numberOfLines={1} style={styles.name}>
            {(where ? `${vm.pcLabel} · ${where}` : vm.pcLabel).toUpperCase()}
          </T>
          {frozen ? (
            <T s="caption2" bold color={Colors.steamBlue}>
              FROZEN
            </T>
          ) : null}
          {vm.isDemoMode ? (
            <T s="caption2" bold color={Colors.textSecondary}>
              DEMO
            </T>
          ) : null}
        </Row>
        <Row>
          <T s="title2" bold numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.title}>
            {title}
          </T>
          {canFreeze ? (
            <Btn feel="medium" disabled={vm.busy} onPress={() => void vm.setGameFrozen(!frozen)}>
              <T s="caption" bold color="#0a84ff">
                {frozen ? 'RESUME' : 'FREEZE'}
              </T>
            </Btn>
          ) : null}
        </Row>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { height: 150, borderRadius: Radii.card, overflow: 'hidden', justifyContent: 'flex-end' },
  art: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0.55 },
  moon: { position: 'absolute', top: 0, bottom: 0, right: 22, justifyContent: 'center' },
  text: { padding: 14, gap: 4 },
  name: { flexShrink: 1 },
  title: { flex: 1 },
});
