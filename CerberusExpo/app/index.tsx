import React, { useEffect } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { GameShelf } from '../src/components/GameLibrary';
import { useActionBar } from '../src/components/home/ActionBar';
import { Banners } from '../src/components/home/Banners';
import { Hero } from '../src/components/home/Hero';
import { Online, WIDE } from '../src/components/home/Online';
import { SignInCard } from '../src/components/home/SignInCard';
import { Waking } from '../src/components/home/Waking';
import { KnownTv, useTvs } from '../src/state/tvCache';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors } from '../src/theme';
import { HeaderButtons } from '../src/ui/headerButtons';
import type { HeaderItem } from '../src/ui/headerTypes';
import { Btn, Card, Screen, T } from '../src/ui/kit';
import { isWakeOnLanSupported } from '../src/utils/wakeOnLan';

// Outside the component, as opening a PC from Manage PCs can mount home again.
let launchHandled = false;

const NO_TVS: KnownTv[] = [];

export default function HomeScreen() {
  const vm = usePCRemote();
  const router = useRouter();
  const navigation = useNavigation();
  const wide = useWindowDimensions().width >= WIDE;
  const actionBar = useActionBar();
  const savedTvs = useTvs(vm.activeServerId, vm.health);
  // The remote talks to a real PC, which demo mode lacks.
  const tvs = vm.isDemoMode ? NO_TVS : savedTvs;
  const canManagePCs =
    Platform.OS !== 'web' && !vm.isDemoMode && vm.servers.some((s) => s.pcHost.trim());

  // Decided once, when the saved settings arrive, so that adding a second PC
  // or changing the setting doesn't navigate anywhere. Replacing home makes
  // Manage PCs the first screen, with nothing to go back to.
  useEffect(() => {
    if (!vm.settingsLoaded || launchHandled) return;
    launchHandled = true;
    if (canManagePCs && vm.launchScreen === 'manage-pcs') router.replace('/group');
  }, [canManagePCs, router, vm.launchScreen, vm.settingsLoaded]);

  const openTv = (tv: KnownTv) =>
    router.push({ pathname: '/tv', params: { server: vm.activeServerId, tv: tv.id, name: tv.name } });

  const items: HeaderItem[] = [];
  if (vm.pcOnline) {
    items.push({ label: 'Remote Input', icon: 'computermouse', onPress: () => router.push('/remote') });
  }
  // One TV opens straight away; several are picked from a menu.
  if (tvs.length === 1) {
    items.push({ label: 'TV Remote', icon: 'av.remote', onPress: () => openTv(tvs[0]) });
  } else if (tvs.length > 1) {
    items.push({
      label: 'TV Remote',
      icon: 'av.remote',
      menu: tvs.map((tv) => ({ key: tv.id, label: tv.name, onPress: () => openTv(tv) })),
    });
  }
  if (canManagePCs) {
    items.push({
      label: 'Manage PCs',
      icon: 'display.2',
      onPress: () => {
        // Home sits above Manage PCs when the app opened there.
        if (navigation.getState()?.routes.some((r) => r.name === 'group')) router.dismissTo('/group');
        else router.push('/group');
      },
    });
  }
  // Native clients refresh by pulling down.
  if (Platform.OS === 'web') {
    items.push({ label: 'Refresh', icon: 'arrow.clockwise', onPress: () => void vm.refreshNow() });
  }
  items.push({ label: 'Settings', icon: 'gearshape', onPress: () => router.push('/settings') });

  return (
    <>
      <HeaderButtons items={items} />
      <Screen onRefresh={vm.refreshNow} footer={actionBar} width={wide ? 1100 : 640}>
        {!vm.settingsLoaded ? null : !vm.pcHost.trim() && !vm.isDemoMode ? (
          <Card>
            <T s="headline">Connect to your PC</T>
            <T s="footnote" color={Colors.textSecondary}>
              Add your PC&apos;s IP address or hostname in Settings, then sign in.
            </T>
            <Btn variant="plain" onPress={() => router.push('/settings')} style={{ alignSelf: 'flex-start' }}>
              <T color={Colors.steamBlue}>Open Settings</T>
            </Btn>
          </Card>
        ) : (
          <>
            <Hero />
            <Banners />
            {vm.wakeInProgress ? (
              <Waking />
            ) : !vm.hasCompletedInitialCheck ? null : vm.pcOnline ? (
              <Online />
            ) : isWakeOnLanSupported ? (
              <GameShelf onSeeAll={() => router.push('/games')} />
            ) : (
              <Card>
                <T s="headline">PC is offline or asleep</T>
                <T s="footnote" color={Colors.textSecondary}>
                  Make sure your PC is powered on and connected to the network. Waking it needs the mobile app.
                </T>
              </Card>
            )}
            <SignInCard />
          </>
        )}
      </Screen>
    </>
  );
}
