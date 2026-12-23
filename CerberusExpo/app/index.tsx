import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, Stack, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CONSOLE_ENVIRONMENT_MODES,
  getBaseUrl,
  OSD_MODES,
  OsdMode,
  ProfileSummary,
} from '../src/api/models';
import { DisplaysSection } from '../src/components/DisplaysSection';
import { PowerSection } from '../src/components/PowerSection';
import { RoomModeCard } from '../src/components/RoomModeCard';
import { ServerUpdateBanner } from '../src/components/ServerUpdateBanner';
import { GameShelf } from '../src/components/GameLibrary';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { TelemetrySection } from '../src/components/TelemetrySection';
import { WindowsPanel } from '../src/components/WindowsPanel';
import { useActiveTvs } from '../src/state/useActiveTvs';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';
import { getCachedSteamHeroArt } from '../src/utils/steamHero';
import { isWakeOnLanSupported } from '../src/utils/wakeOnLan';
import { callShell, inShell, isApp, launchGameId } from '../src/shell';

// Scriptable's header gives the buttons a whole row, with room for labels.
const iconSize = inShell ? 22 : 18;

// Outside the component, as opening a PC from Manage PCs can mount home again.
let launchHandled = false;

export default function HomeScreen() {
  const vm = usePCRemote();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;
  const isDesktop = width >= 1024;
  const isXL = width >= 1200;
  const [refreshing, setRefreshing] = useState(false);
  const canManagePCs =
    isApp &&
    !vm.isDemoMode &&
    vm.servers.some((s) => s.pcHost.trim());

  // Decided once, when the saved settings arrive, so that adding a second PC
  // or changing the setting doesn't navigate anywhere. Replacing home makes
  // Manage PCs the first screen, with nothing to go back to.
  useEffect(() => {
    if (!vm.settingsLoaded || launchHandled) return;
    launchHandled = true;
    // A widget tap starting a game stays here, where a wake shows its progress.
    if (launchGameId) return;
    if (canManagePCs && vm.launchScreen === 'manage-pcs') router.replace('/group');
  }, [canManagePCs, router, vm.launchScreen, vm.settingsLoaded]);

  // A frozen game stays on the banner, though it no longer renders any frames.
  const frozenGame = vm.pcOnline ? vm.health?.frozenGame : null;
  const runningGameName = vm.pcOnline
    ? frozenGame?.name ?? vm.health?.metrics?.frameAppName
    : null;
  const backendHeroUrl = vm.pcOnline
    ? frozenGame
      ? frozenGame.heroUrl
      : vm.health?.metrics?.frameAppHeroUrl
    : null;
  const canFreezeGame = Boolean(
    runningGameName && vm.health?.gameFreezeSupported && !vm.health.signedOut
  );
  const [failedHeroKey, setFailedHeroKey] = useState<string | null>(null);
  const [webAuthHeroUri, setWebAuthHeroUri] = useState<{
    sourceKey: string;
    objectUrl: string;
  } | null>(null);
  const [heroImageAspect, setHeroImageAspect] = useState<{
    uri: string;
    ratio: number;
  } | null>(null);

  const baseUrl = getBaseUrl({
    pcHost: vm.pcHost,
    pcPort: vm.pcPort,
    pcMac: vm.pcMac,
    broadcastIp: vm.broadcastIp,
    bearerToken: vm.bearerToken,
    wakeTimeoutSeconds: vm.wakeTimeoutSeconds,
  });

  const resolvedBackendHeroUrl =
    backendHeroUrl && backendHeroUrl.startsWith('/') && baseUrl
      ? `${baseUrl}${backendHeroUrl}`
      : backendHeroUrl;

  const demoHeroArt =
    vm.isDemoMode && runningGameName
      ? getCachedSteamHeroArt(runningGameName)
      : null;

  const bearerToken = vm.bearerToken.trim();
  const isBackendHero = Boolean(resolvedBackendHeroUrl);
  const heroCandidateUri = resolvedBackendHeroUrl
    ? resolvedBackendHeroUrl
    : demoHeroArt
    ? failedHeroKey === `${demoHeroArt.heroUrl}|`
      ? demoHeroArt.headerUrl
      : demoHeroArt.heroUrl
    : null;

  const heroAuthToken = isBackendHero ? bearerToken : '';
  const heroRequestKey = heroCandidateUri
    ? `${heroCandidateUri}|${heroAuthToken}`
    : null;
  const heroUri =
    heroCandidateUri && heroRequestKey !== failedHeroKey
      ? heroCandidateUri
      : null;
  const heroHeaders = useMemo(
    () =>
      heroUri && isBackendHero && bearerToken
        ? { Authorization: `Bearer ${bearerToken}` }
        : undefined,
    [heroUri, isBackendHero, bearerToken]
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !heroUri || !isBackendHero || !bearerToken) {
      return;
    }

    const sourceKey = `${heroUri}|${bearerToken}`;
    if (inShell) {
      let cancelled = false;
      // The token is only for the PC, never for art hosted elsewhere.
      const token = baseUrl && heroUri.startsWith(`${baseUrl}/`) ? bearerToken : '';
      void callShell<string | null>('image', { url: heroUri, token }).then((uri) => {
        if (cancelled) return;
        if (uri) setWebAuthHeroUri({ sourceKey, objectUrl: uri });
        else setFailedHeroKey(sourceKey);
      });
      return () => {
        cancelled = true;
      };
    }
    const controller = new AbortController();
    let activeObjectUrl: string | null = null;

    fetch(heroUri, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: controller.signal,
    })
      .then((resp) => {
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        return resp.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        activeObjectUrl = URL.createObjectURL(blob);
        setWebAuthHeroUri({ sourceKey, objectUrl: activeObjectUrl });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setWebAuthHeroUri(null);
          setFailedHeroKey(sourceKey);
        }
      });

    return () => {
      controller.abort();
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [heroUri, isBackendHero, bearerToken, baseUrl]);

  const displayHeroUri =
    Platform.OS === 'web' && isBackendHero && bearerToken
      ? webAuthHeroUri &&
        heroUri &&
        webAuthHeroUri.sourceKey === `${heroUri}|${bearerToken}`
        ? webAuthHeroUri.objectUrl
        : null
      : heroUri;

  const activeHeroAspectRatio =
    displayHeroUri && heroImageAspect?.uri === displayHeroUri
      ? heroImageAspect.ratio
      : null;

  useEffect(() => {
    if (!displayHeroUri) return;
    let cancelled = false;
    const onSize = (imgWidth: number, imgHeight: number) => {
      if (!cancelled && imgWidth > 0 && imgHeight > 0) {
        setHeroImageAspect({
          uri: displayHeroUri,
          ratio: imgWidth / imgHeight,
        });
      }
    };
    if (
      Platform.OS !== 'web' &&
      heroHeaders &&
      typeof Image.getSizeWithHeaders === 'function'
    ) {
      Image.getSizeWithHeaders(displayHeroUri, heroHeaders, onSize, () => {});
    } else {
      Image.getSize(displayHeroUri, onSize, () => {});
    }
    return () => {
      cancelled = true;
    };
  }, [displayHeroUri, heroHeaders]);

  const remoteInputEnabled = Boolean(vm.health) || vm.isDemoMode;

  const handleOpenManagePCs = React.useCallback(() => {
    triggerHaptic('light');
    // Home sits above Manage PCs when the app opened there.
    if (navigation.getState()?.routes.some((r) => r.name === 'group')) {
      router.dismissTo('/group');
    } else {
      router.push('/group');
    }
  }, [navigation, router]);

  const handleOpenRemoteInput = React.useCallback(() => {
    if (remoteInputEnabled) {
      triggerHaptic('light');
      router.push('/remote');
      return;
    }

    triggerHaptic('warning');
    const title = 'PC Unavailable';
    const message = 'Connect to CerberusService to use remote mouse and keyboard.';
    if (inShell) {
      void callShell('notify', { title, body: message });
    } else if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(`${title}\n\n${message}`);
    } else {
      Alert.alert(title, message);
    }
  }, [remoteInputEnabled, router]);

  const tvs = useActiveTvs();
  const handleOpenTv = React.useCallback(() => {
    triggerHaptic('light');
    // With several, Manage PCs lists them to pick from.
    if (tvs.length > 1 && canManagePCs) {
      handleOpenManagePCs();
      return;
    }
    const [tv] = tvs;
    router.push({
      pathname: '/tv',
      params: { server: vm.activeServerId, tv: tv.id, name: tv.name },
    });
  }, [canManagePCs, handleOpenManagePCs, router, tvs, vm.activeServerId]);

  useLayoutEffect(() => {
    if (Platform.OS === 'ios') return;
    navigation.setOptions({
      headerRight: () => (
        <View style={[styles.headerActions, inShell && styles.shellActions]}>
          <SteamPressable
            onPress={handleOpenRemoteInput}
            hitSlop={10}
            style={[
              styles.headerBtn,
              inShell && styles.shellBtn,
              !remoteInputEnabled && styles.headerBtnDisabled,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Remote Input"
          >
            {inShell ? (
              <>
                <MaterialCommunityIcons
                  name="mouse"
                  size={iconSize}
                  color={remoteInputEnabled ? Colors.text : Colors.textMuted}
                />
                <Text style={styles.shellBtnLabel} numberOfLines={1}>Mouse</Text>
              </>
            ) : (
              <Ionicons
                name="keypad-outline"
                size={iconSize}
                color={remoteInputEnabled ? Colors.text : Colors.textMuted}
              />
            )}
          </SteamPressable>
          {inShell && tvs.length > 0 ? (
            <SteamPressable
              onPress={handleOpenTv}
              disabled={!vm.pcOnline}
              hitSlop={10}
              style={[styles.headerBtn, styles.shellBtn, !vm.pcOnline && styles.headerBtnDisabled]}
              accessibilityRole="button"
              accessibilityLabel="TV Remote"
            >
              <MaterialCommunityIcons name="remote-tv" size={iconSize} color={Colors.text} />
              <Text style={styles.shellBtnLabel} numberOfLines={1}>TV</Text>
            </SteamPressable>
          ) : null}
          {canManagePCs ? (
            <SteamPressable
              onPress={handleOpenManagePCs}
              hitSlop={10}
              style={[styles.headerBtn, inShell && styles.shellBtn]}
              accessibilityRole="button"
              accessibilityLabel="Manage PCs"
            >
              <MaterialCommunityIcons name="monitor-multiple" size={iconSize} color={Colors.text} />
              {inShell ? <Text style={styles.shellBtnLabel}>PCs</Text> : null}
            </SteamPressable>
          ) : null}
          {/* Native clients refresh by pulling down. */}
          {Platform.OS === 'web' && (
            <SteamPressable
              onPress={() => {
                triggerHaptic('light');
                void vm.refreshNow();
              }}
              hitSlop={10}
              style={[styles.headerBtn, inShell && styles.shellBtn]}
              accessibilityRole="button"
              accessibilityLabel="Refresh"
            >
              <Ionicons name="refresh" size={iconSize} color={Colors.text} />
              {inShell ? <Text style={styles.shellBtnLabel}>Refresh</Text> : null}
            </SteamPressable>
          )}
          <SteamPressable
            onPress={() => {
              triggerHaptic('light');
              router.push('/settings');
            }}
            hitSlop={10}
            style={[styles.headerBtn, inShell && styles.shellBtn]}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <Ionicons name="settings-outline" size={iconSize} color={Colors.text} />
            {inShell ? <Text style={styles.shellBtnLabel}>Settings</Text> : null}
          </SteamPressable>
        </View>
      ),
    });
  }, [canManagePCs, handleOpenManagePCs, handleOpenRemoteInput, handleOpenTv, navigation, remoteInputEnabled, router, tvs, vm]);

  const stackRoutes = navigation.getState()?.routes;
  const isFirstScreen = !stackRoutes || stackRoutes[0]?.name === 'index';

  const onRefresh = async () => {
    setRefreshing(true);
    await vm.refreshNow();
    setRefreshing(false);
  };

  const heroGradientColors: [string, string, string] = vm.wakeInProgress
    ? ['#281f15', '#1d222c', Colors.bg]
    : !vm.pcOnline
    ? ['#161b22', '#19202a', Colors.bg]
    : vm.isStreaming
    ? ['#221b33', '#1c2433', Colors.bg]
    : vm.isNonDefaultActive
    ? ['#11283f', '#192638', Colors.bg]
    : ['#14281b', '#192533', Colors.bg];

  const heroImageOverlayColors: [string, string, string] = [
    'rgba(17, 23, 31, 0.42)',
    'rgba(17, 23, 31, 0.68)',
    'rgba(23, 29, 37, 0.94)',
  ];

  const heroTitle = !vm.pcOnline
    ? 'Offline'
    : vm.health?.signedOut
    ? 'Signed Out'
    : runningGameName || 'Ready';

  return (
    <>
      {Platform.OS === 'ios' && (
        <>
          {/* These would take the place of the back button. */}
          {isFirstScreen ? (
            <Stack.Toolbar placement="left">
              <Stack.Toolbar.View hidesSharedBackground>
                <View style={styles.headerTitleRow}>
                  <Image
                    source={require('../assets/icon.png')}
                    style={styles.headerIcon}
                    resizeMode="contain"
                  />
                  <Text style={styles.headerTitleText}>Cerberus</Text>
                </View>
              </Stack.Toolbar.View>
            </Stack.Toolbar>
          ) : null}
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button
              icon="computermouse"
              accessibilityLabel="Remote Input"
              tintColor={remoteInputEnabled ? undefined : Colors.textMuted}
              onPress={handleOpenRemoteInput}
            />
            {canManagePCs ? (
              <Stack.Toolbar.Button
                icon="display.2"
                accessibilityLabel="Manage PCs"
                onPress={handleOpenManagePCs}
              />
            ) : null}
            <Stack.Toolbar.Button
              icon="gearshape"
              accessibilityLabel="Settings"
              onPress={() => {
                triggerHaptic('light');
                router.push('/settings');
              }}
            />
          </Stack.Toolbar>
        </>
      )}
      <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.scrollContent,
        {
          paddingBottom: 12 + insets.bottom,
          paddingLeft: 14 + insets.left,
          paddingRight: 14 + insets.right,
        },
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
    >
      <View
        style={[
          styles.container,
          isWide && styles.containerTablet,
          isDesktop && styles.containerDesktop,
        ]}
      >
        {/* Steam Library Hero Header */}
        <View style={styles.heroBanner}>
          {displayHeroUri ? (
            <Image
              source={
                Platform.OS !== 'web' && heroHeaders
                  ? { uri: displayHeroUri, headers: heroHeaders }
                  : { uri: displayHeroUri }
              }
              style={[
                styles.heroImage,
                activeHeroAspectRatio
                  ? { aspectRatio: activeHeroAspectRatio }
                  : styles.heroImagePending,
              ]}
              resizeMode="cover"
              onLoad={(e) => {
                const nativeEvent = e.nativeEvent as {
                  source?: { width?: number; height?: number };
                  target?: { naturalWidth?: number; naturalHeight?: number };
                };
                const width =
                  nativeEvent?.source?.width ??
                  nativeEvent?.target?.naturalWidth ??
                  0;
                const height =
                  nativeEvent?.source?.height ??
                  nativeEvent?.target?.naturalHeight ??
                  0;
                if (width > 0 && height > 0) {
                  setHeroImageAspect({
                    uri: displayHeroUri,
                    ratio: width / height,
                  });
                }
              }}
              onError={() => {
                if (heroRequestKey) {
                  setFailedHeroKey(heroRequestKey);
                }
              }}
            />
          ) : null}
          <LinearGradient
            colors={displayHeroUri ? heroImageOverlayColors : heroGradientColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.heroGradient,
              displayHeroUri ? styles.heroGradientWithArt : null,
            ]}
          >
            <View style={styles.heroTopRow}>
              <View style={styles.pcNameRow}>
                <Ionicons name="desktop-outline" size={13} color={Colors.text} />
                <Text style={styles.pcName} numberOfLines={1}>
                  {vm.pcLabel}
                </Text>
              </View>
              <View style={styles.heroTags}>
                {frozenGame ? (
                  <View style={styles.heroTag}>
                    <Text style={styles.heroTagText}>FROZEN</Text>
                  </View>
                ) : null}
                {vm.isDemoMode ? (
                  <View style={styles.heroTag}>
                    <Text style={styles.heroTagText}>DEMO</Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.heroTitleBlock}>
              <Text style={styles.heroTitle} numberOfLines={2}>
                {heroTitle}
              </Text>
              {canFreezeGame ? (
                <SteamPressable
                  disabled={vm.busy}
                  onPress={() => {
                    triggerHaptic('medium');
                    void vm.setGameFrozen(!frozenGame);
                  }}
                  accessibilityRole="button"
                  style={[styles.freezeBtn, vm.busy && styles.disabled]}
                >
                  <Ionicons
                    name={frozenGame ? 'play' : 'snow-outline'}
                    size={14}
                    color={Colors.textBright}
                  />
                  <Text style={styles.freezeBtnText}>
                    {frozenGame ? 'RESUME' : 'FREEZE'}
                  </Text>
                </SteamPressable>
              ) : null}
            </View>
          </LinearGradient>
        </View>

        {vm.lastError ? (
          <View style={styles.errorBanner}>
            <Ionicons name="warning" size={17} color={Colors.red} />
            <Text style={styles.errorText}>{vm.lastError}</Text>
            <SteamPressable onPress={vm.clearError} hitSlop={8}>
              <Ionicons name="close" size={16} color={Colors.textSecondary} />
            </SteamPressable>
          </View>
        ) : null}

        <ServerUpdateBanner />

        {vm.wakeInProgress ? (
          <WakingSection
            targetMode={vm.wakeTargetMode}
            gameName={vm.wakeGameName}
            profiles={vm.profiles}
            defaultProfile={vm.defaultProfile}
            onSwitchTarget={vm.switchWakeTarget}
            onCancel={vm.cancelWake}
          />
        ) : vm.pcOnline ? (
          <OnlineSection
            isWide={isWide}
            isDesktop={isDesktop}
            isXL={isXL}
          />
        ) : (
          <>
            <OfflineSection
              busy={vm.busy}
              defaultProfile={vm.defaultProfile}
              otherProfile={vm.nonDefaultProfiles[0]}
              onWake={vm.wakePC}
              onWakeProfile={(id) => void vm.switchMode(id)}
            />
            {isWakeOnLanSupported ? (
              <GameShelf onSeeAll={() => router.push('/games')} />
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
    </>
  );
}

function OfflineSection({
  busy,
  defaultProfile,
  otherProfile,
  onWake,
  onWakeProfile,
}: {
  busy: boolean;
  defaultProfile?: ProfileSummary;
  otherProfile?: ProfileSummary;
  onWake: () => void;
  onWakeProfile: (id: string) => void;
}) {
  if (!isWakeOnLanSupported) {
    return (
      <View style={styles.offlineContainer}>
        <SteamSurface featured style={styles.webOfflineCard}>
          <View style={styles.webOfflineInner}>
            <View style={styles.webOfflineIconBox}>
              <Ionicons
                name="desktop-outline"
                size={22}
                color={Colors.steamBlue}
              />
            </View>
            <View style={styles.flexOne}>
              <Text style={styles.cardHeadline}>PC IS OFFLINE / ASLEEP</Text>
              <Text style={styles.cardSub}>
                CerberusService is not reachable. Make sure your PC is powered
                on and connected to the network.
              </Text>
            </View>
          </View>
        </SteamSurface>
      </View>
    );
  }

  return (
    <View style={styles.offlineContainer}>
      <SteamSurface glass style={styles.wakePlayBar}>
        <SteamPressable
          onPress={() => {
            triggerHaptic('medium');
            if (otherProfile) onWakeProfile(otherProfile.id);
            else onWake();
          }}
          disabled={busy}
          style={[styles.steamGreenWrap, busy && styles.disabled]}
        >
          <LinearGradient
            colors={[Colors.steamGreenBright, Colors.steamGreenDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.steamGreenBtn}
          >
            <Ionicons
              name={otherProfile ? 'play' : 'power'}
              size={16}
              color={Colors.textBright}
            />
            <Text style={styles.steamGreenText}>
              {otherProfile
                ? `WAKE & ${otherProfile.name.toUpperCase()}`
                : 'WAKE PC'}
            </Text>
          </LinearGradient>
        </SteamPressable>

        {otherProfile && defaultProfile ? (
          <SteamPressable
            onPress={() => {
              triggerHaptic('light');
              onWakeProfile(defaultProfile.id);
            }}
            disabled={busy}
            style={[styles.wakeSecondaryBtn, busy && styles.disabled]}
          >
            <Ionicons name="desktop-outline" size={16} color={Colors.text} />
            <Text style={styles.wakeSecondaryText}>
              WAKE TO {defaultProfile.name.toUpperCase()} ONLY
            </Text>
          </SteamPressable>
        ) : null}
      </SteamSurface>

    </View>
  );
}

function WakingSection({
  targetMode,
  gameName,
  profiles,
  defaultProfile,
  onSwitchTarget,
  onCancel,
}: {
  targetMode: string | null;
  gameName: string | null;
  profiles: ProfileSummary[];
  defaultProfile?: ProfileSummary;
  onSwitchTarget: (mode: string) => void;
  onCancel: () => void;
}) {
  const target = profiles.find((p) => p.id === targetMode);
  const alternative =
    target &&
    (target.id === defaultProfile?.id
      ? profiles.find((p) => p.id !== target.id)
      : defaultProfile);
  return (
    <View style={styles.offlineContainer}>
      <SteamSurface
        glass
        tintColor="rgba(229, 147, 38, 0.16)"
        style={styles.wakingCard}
      >
        <View style={styles.wakingInner}>
          <View style={styles.orangeIconBox}>
            <ActivityIndicator color={Colors.orange} />
          </View>
          <View style={styles.flexOne}>
            <Text style={styles.cardHeadline}>
              {target ? `WAKING FOR ${target.name.toUpperCase()}…` : 'WAKING PC…'}
            </Text>
            <Text style={styles.cardSub}>
              {gameName
                ? `${gameName} starts when the PC is ready`
                : 'Magic packet sent · waiting for CerberusService'}
            </Text>
          </View>
        </View>
      </SteamSurface>

      {alternative ? (
        <SteamPressable
          onPress={() => {
            triggerHaptic('light');
            onSwitchTarget(alternative.id);
          }}
          style={styles.wakeSecondaryBtn}
        >
          <Text style={styles.wakeSecondaryText}>
            SWITCH TARGET TO {alternative.name.toUpperCase()}
          </Text>
        </SteamPressable>
      ) : null}

      <SteamPressable
        onPress={() => {
          triggerHaptic('warning');
          onCancel();
        }}
        style={styles.cancelWakeBtn}
      >
        <Text style={styles.cancelWakeText}>Cancel Wake</Text>
      </SteamPressable>
    </View>
  );
}

function OnlineSection({
  isWide,
  isDesktop,
  isXL,
}: {
  isWide: boolean;
  isDesktop: boolean;
  isXL: boolean;
}) {
  const vm = usePCRemote();
  const router = useRouter();

  // With nobody signed in there is no desktop to arrange, launch on or list.
  const signedOut = Boolean(vm.health?.signedOut);

  const desktopSection = signedOut ? null : (
    <View style={styles.section}>
      <Text style={styles.sectionHeader}>CONSOLE ENVIRONMENT</Text>

      <View style={styles.steamSubNav}>
        {CONSOLE_ENVIRONMENT_MODES.map((m) => {
          const active = vm.currentConsoleEnvironmentMode === m.id;
          return (
            <SteamPressable
              key={m.id}
              disabled={vm.busy}
              onPress={() => {
                triggerHaptic('light');
                void vm.setConsoleEnvironmentMode(m.id);
              }}
              style={[
                styles.subNavTab,
                active && styles.subNavTabActive,
                vm.busy && styles.disabled,
              ]}
            >
              <Text
                style={[
                  styles.subNavLabel,
                  active && styles.subNavLabelActive,
                ]}
                numberOfLines={1}
              >
                {m.shortLabel}
              </Text>
              {active ? <View style={styles.subNavUnderline} /> : null}
            </SteamPressable>
          );
        })}
      </View>
    </View>
  );

  const desktopTilesSection = !isWide && !signedOut ? (
    <View style={styles.section}>
      <Text style={styles.sectionHeader}>DESKTOP</Text>
      <View style={styles.tilesRow}>
        {vm.games.length > 0 ? (
          <SteamPressable
            onPress={() => {
              triggerHaptic('light');
              router.push('/games');
            }}
            style={styles.navTilePressable}
          >
            <SteamSurface glass isInteractive style={styles.navTile}>
              <View style={styles.navTileTop}>
                <Ionicons
                  name="game-controller-outline"
                  size={19}
                  color={Colors.steamBlue}
                />
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{vm.games.length}</Text>
                </View>
              </View>
              <Text style={styles.navTileTitle}>Games</Text>
            </SteamSurface>
          </SteamPressable>
        ) : null}

        <SteamPressable
          onPress={() => {
            triggerHaptic('light');
            router.push('/shortcuts');
          }}
          style={styles.navTilePressable}
        >
          <SteamSurface glass isInteractive style={styles.navTile}>
            <View style={styles.navTileTop}>
              <Ionicons
                name="grid-outline"
                size={19}
                color={Colors.steamBlue}
              />
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>
                  {vm.shortcuts.length}
                </Text>
              </View>
            </View>
            <Text style={styles.navTileTitle}>Shortcuts</Text>
          </SteamSurface>
        </SteamPressable>

        <SteamPressable
          onPress={() => {
            triggerHaptic('light');
            router.push('/windows');
          }}
          style={styles.navTilePressable}
        >
          <SteamSurface glass isInteractive style={styles.navTile}>
            <View style={styles.navTileTop}>
              <Ionicons
                name="browsers-outline"
                size={19}
                color={Colors.steamBlue}
              />
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{vm.windows.length}</Text>
              </View>
            </View>
            <Text style={styles.navTileTitle}>Windows</Text>
          </SteamSurface>
        </SteamPressable>
      </View>
    </View>
  ) : null;

  const windowsUpdateTile = vm.health?.windowsUpdateSupported ? (
    <SteamPressable
      onPress={() => {
        triggerHaptic('light');
        router.push('/updates');
      }}
      style={styles.navTilePressable}
    >
      <SteamSurface>
        <View style={styles.updateRow}>
          <Ionicons name="download-outline" size={17} color={Colors.steamBlue} />
          <Text style={styles.navTileTitle}>Windows Update</Text>
        </View>
      </SteamSurface>
    </SteamPressable>
  ) : null;

  // Phones reach shortcuts from the DESKTOP tiles instead.
  const shortcutsTile = isWide && !signedOut ? (
    <SteamPressable
      onPress={() => {
        triggerHaptic('light');
        router.push('/shortcuts');
      }}
      accessibilityRole="button"
      style={styles.navTilePressable}
    >
      <SteamSurface>
        <View style={styles.updateRow}>
          <Ionicons name="grid-outline" size={17} color={Colors.steamBlue} />
          <Text style={[styles.navTileTitle, styles.flexOne]}>Shortcuts</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{vm.shortcuts.length}</Text>
          </View>
        </View>
      </SteamSurface>
    </SteamPressable>
  ) : null;

  const toolsRow =
    windowsUpdateTile || shortcutsTile ? (
      <View style={styles.tilesRow}>
        {windowsUpdateTile}
        {shortcutsTile}
      </View>
    ) : null;

  const osdEnabled = vm.health?.metrics?.osdEnabled;
  const availableOsdIds = vm.health?.metrics?.availableOsdModes;
  const visibleOsdModes = availableOsdIds
    ? OSD_MODES.filter((m) => availableOsdIds.includes(m.id))
    : osdEnabled !== null && osdEnabled !== undefined
      ? OSD_MODES.filter((m) => m.id === 'off' || m.id === 'afterburner')
      : [];
  const hasOsd = visibleOsdModes.length > 0;
  const currentOsdMode: OsdMode =
    vm.health?.metrics?.osdMode ?? (osdEnabled ? 'afterburner' : 'off');

  const osdSection = hasOsd ? (
    <View style={styles.section}>
      <Text style={styles.sectionHeader}>OSD</Text>

      <View style={styles.steamSubNav}>
        {visibleOsdModes.map((m) => {
          const active = currentOsdMode === m.id;
          return (
            <SteamPressable
              key={m.id}
              disabled={vm.busy}
              onPress={() => {
                triggerHaptic('light');
                if (!active) {
                  void vm.setOsdMode(m.id);
                }
              }}
              style={[
                styles.subNavTab,
                active && styles.subNavTabActive,
                vm.busy && styles.disabled,
              ]}
            >
              <Text
                style={[
                  styles.subNavLabel,
                  active && styles.subNavLabelActive,
                ]}
                numberOfLines={1}
              >
                {m.shortLabel}
              </Text>
              {active ? <View style={styles.subNavUnderline} /> : null}
            </SteamPressable>
          );
        })}
      </View>
    </View>
  ) : null;

  const displaysSection = <DisplaysSection displays={vm.health?.displays} />;

  if (!isWide) {
    return (
      <View style={styles.onlineColumn}>
        <RoomModeCard
          health={vm.health}
          defaultProfile={vm.defaultProfile}
          activeProfile={vm.activeProfile}
          nonDefaultProfiles={vm.nonDefaultProfiles}
          isStreaming={vm.isStreaming}
          isNonDefaultActive={vm.isNonDefaultActive}
          busy={vm.busy}
          onSwitchMode={(m) => void vm.switchMode(m)}
          onStopStreaming={(m) => void vm.stopStreaming(m)}
          onCancelPending={() => void vm.cancelPendingSwitch()}
        />
        {vm.health?.metrics ? (
          <TelemetrySection metrics={vm.health.metrics} />
        ) : null}
        {desktopTilesSection}
        {displaysSection}
        {desktopSection}
        {osdSection}
        {toolsRow}
        <PowerSection
          busy={vm.busy}
          locked={vm.health?.locked}
          onLock={() => void vm.lockPC()}
          onSleep={() => void vm.sleepPC()}
          onShutdown={() => void vm.shutdownPC()}
        />
      </View>
    );
  }

  if (!isDesktop) {
    return (
      <View style={styles.onlineColumn}>
        <RoomModeCard
          health={vm.health}
          defaultProfile={vm.defaultProfile}
          activeProfile={vm.activeProfile}
          nonDefaultProfiles={vm.nonDefaultProfiles}
          isStreaming={vm.isStreaming}
          isNonDefaultActive={vm.isNonDefaultActive}
          busy={vm.busy}
          compact
          onSwitchMode={(m) => void vm.switchMode(m)}
          onStopStreaming={(m) => void vm.stopStreaming(m)}
          onCancelPending={() => void vm.cancelPendingSwitch()}
        />

        <View style={styles.onlineGrid}>
          <View style={[styles.onlineColumn, styles.tabletLeftCol]}>
            {displaysSection}
            {desktopSection}
            {osdSection}
            {signedOut ? null : <WindowsPanel inline />}
            {toolsRow}
            <PowerSection
              busy={vm.busy}
              locked={vm.health?.locked}
              onLock={() => void vm.lockPC()}
              onSleep={() => void vm.sleepPC()}
              onShutdown={() => void vm.shutdownPC()}
            />
          </View>

          {vm.health?.metrics ? (
            <View style={[styles.onlineColumn, styles.flexOne]}>
              <TelemetrySection
                metrics={vm.health.metrics}
                alwaysShowGameStats
              />
            </View>
          ) : null}
        </View>

        {signedOut ? null : <GameShelf onSeeAll={() => router.push('/games')} />}
      </View>
    );
  }

  const leftWidth = isXL ? 400 : 350;
  const gaugesWidth = isXL ? 320 : 260;

  return (
    <View style={styles.onlineColumn}>
      <RoomModeCard
        health={vm.health}
        defaultProfile={vm.defaultProfile}
        activeProfile={vm.activeProfile}
        nonDefaultProfiles={vm.nonDefaultProfiles}
        isStreaming={vm.isStreaming}
        isNonDefaultActive={vm.isNonDefaultActive}
        busy={vm.busy}
        compact
        onSwitchMode={(m) => void vm.switchMode(m)}
        onStopStreaming={(m) => void vm.stopStreaming(m)}
        onCancelPending={() => void vm.cancelPendingSwitch()}
      />

      <View style={styles.onlineGrid}>
        <View style={[styles.onlineColumn, { width: leftWidth }]}>
          {displaysSection}
          {desktopSection}
          {osdSection}
          {signedOut ? null : <WindowsPanel inline />}
          {toolsRow}
          <PowerSection
            busy={vm.busy}
            locked={vm.health?.locked}
            onLock={() => void vm.lockPC()}
            onSleep={() => void vm.sleepPC()}
            onShutdown={() => void vm.shutdownPC()}
          />
        </View>

        <View style={[styles.onlineColumn, styles.flexOne]}>
          {vm.health?.metrics ? (
            <TelemetrySection
              metrics={vm.health.metrics}
              layout="desktop"
              gaugesWidth={gaugesWidth}
              alwaysShowGameStats
            />
          ) : null}
          {signedOut ? null : <GameShelf onSeeAll={() => router.push('/games')} />}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  container: {
    width: '100%',
    maxWidth: 560,
    gap: 12,
    paddingBottom: 28,
  },
  containerTablet: {
    maxWidth: 960,
  },
  containerDesktop: {
    maxWidth: 1320,
  },
  flexOne: { flex: 1 },
  disabled: { opacity: 0.45 },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIcon: {
    width: 24,
    height: 24,
    borderRadius: 5,
  },
  headerTitleText: {
    color: Colors.textBright,
    fontWeight: '700',
    fontSize: 16,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: Platform.OS === 'ios' ? 0 : 14,
  },
  headerBtn: {
    padding: Platform.OS === 'ios' ? 4 : 6,
    ...(Platform.OS !== 'ios'
      ? {
          borderRadius: Radii.sm,
          backgroundColor: Colors.surfaceElevated,
          borderWidth: 1,
          borderColor: Colors.border,
        }
      : null),
  },
  headerBtnDisabled: {
    opacity: 0.4,
  },
  shellActions: {
    flex: 1,
    gap: 8,
    marginRight: 0,
  },
  shellBtn: {
    flex: 1,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  shellBtnLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  heroBanner: {
    position: 'relative',
    borderRadius: Radii.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  heroImage: {
    width: '100%',
  },
  heroImagePending: {
    minHeight: 136,
  },
  heroGradient: {
    padding: 14,
    gap: 12,
  },
  heroGradientWithArt: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'space-between',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pcNameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pcName: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text,
  },
  heroTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radii.xs,
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  heroTagText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.textSecondary,
  },
  updateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    padding: 12,
  },
  heroTitleBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 'auto',
  },
  freezeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  freezeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.textBright,
  },
  heroTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: Colors.textBright,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: Radii.sm,
    backgroundColor: Colors.redBg,
    borderWidth: 1,
    borderColor: Colors.redBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: Colors.text,
  },
  offlineContainer: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 10,
  },
  webOfflineCard: {
    borderRadius: Radii.md,
  },
  webOfflineInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  webOfflineIconBox: {
    width: 42,
    height: 42,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wakePlayBar: {
    padding: 12,
    gap: 10,
  },
  steamGreenWrap: {
    borderRadius: Radii.sm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.steamGreenBorder,
  },
  steamGreenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  steamGreenText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: Colors.textBright,
  },
  wakingCard: {
    borderColor: Colors.orangeBorder,
  },
  wakingInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  orangeIconBox: {
    width: 42,
    height: 42,
    borderRadius: Radii.sm,
    backgroundColor: Colors.orangeBg,
    borderWidth: 1,
    borderColor: Colors.orangeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadline: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: Colors.textBright,
  },
  cardSub: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  wakeSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  wakeSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: Colors.text,
  },
  cancelWakeBtn: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelWakeText: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
  onlineGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  onlineColumn: {
    gap: 12,
  },
  tabletLeftCol: {
    width: 330,
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    paddingHorizontal: 2,
    letterSpacing: 0.9,
  },
  steamSubNav: {
    flexDirection: 'row',
    backgroundColor: Colors.chrome,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  subNavTab: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  subNavTabActive: {
    backgroundColor: Colors.surfaceElevated,
  },
  subNavLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  subNavLabelActive: {
    color: Colors.textBright,
    fontWeight: '700',
  },
  subNavUnderline: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: Colors.steamBlue,
  },
  tilesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  navTilePressable: {
    flex: 1,
  },
  navTile: {
    padding: 12,
    gap: 8,
  },
  navTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radii.xs,
    backgroundColor: Colors.steamBlueBg,
    borderWidth: 1,
    borderColor: Colors.steamBlueBorder,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.steamBlue,
  },
  navTileTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
});
