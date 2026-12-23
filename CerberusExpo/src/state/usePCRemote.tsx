import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import {
  ConsoleEnvironmentMode,
  DesktopShortcut,
  getBaseUrl,
  SteamGame,
  HealthResponse,
  OpenWindow,
  OsdMode,
  TvCommand,
  TvState,
  PCConnectionConfig,
  ProfileSummary,
} from '../api/models';
import { RoomAgentClient, RoomAgentClientError } from '../api/roomAgentClient';
import { launchGameId, launchWake } from '../shell';
import { ConfigBackup, keepSignIns, serializeBackup } from './backup';
import {
  buildDemoHealth,
  buildDemoSeed,
  DEMO_ACTIVE_GAME,
  DEMO_INITIAL_WINDOWS,
  DEMO_GAMES,
  DEMO_SHORTCUTS,
  DEMO_SYSTEM_SPECS,
} from './demoData';
import {
  createServer,
  getDefaultSettings,
  getServerLabel,
  getDemoInitialMode,
  isDemoIdleEnabled,
  isDemoStreamingEnabled,
  LaunchScreen,
  LoadedSettings,
  loadSettings,
  PersistedSettings,
  saveDemoMode,
  saveKeepDisplayOn,
  saveBroadcastSeconds,
  saveLaunchScreen,
  isBroadcastSeconds,
  saveServers,
  ServerProfile,
} from './storage';
import { isWakeOnLanSupported, sendWakeOnLanPacket } from '../utils/wakeOnLan';
import { cacheGames, clearCachedGames, loadCachedGames } from './gameCache';
import { clearCachedTvs } from './tvCache';
import { useKeepDisplayOn } from '../utils/keepDisplayOn';
import {
  getClientVersion,
  isServerVersionOlder,
  normalizeVersionString,
} from '../utils/version';
import {
  followServerUpdate,
  isUpdateInProgress,
  readUpdateStatus,
  ServerUpdate,
} from './serverUpdate';

export interface ServerUpdateAdvisory {
  clientVersion: string;
  serverVersion: string | null;
  message: string;
  canInstallUpdate: boolean;
}

export type ConnectionTestResult =
  | { status: 'ok' | 'sign_in' | 'password_not_set' }
  | { status: 'failed'; error: string };

interface PCRemoteContextValue {
  settingsLoaded: boolean;
  pcHost: string;
  pcPort: number;
  pcMac: string;
  broadcastIp: string;
  bearerToken: string;
  wakeTimeoutSeconds: number;
  isDemoMode: boolean;
  keepDisplayOn: boolean;
  broadcastSeconds: number;
  launchScreen: LaunchScreen;
  updateSetting: <K extends keyof PersistedSettings>(
    key: K,
    value: PersistedSettings[K]
  ) => void;

  servers: ServerProfile[];
  activeServerId: string;
  updateServer: <K extends ServerField>(
    id: string,
    key: K,
    value: ServerProfile[K]
  ) => void;
  selectServer: (id: string) => void;
  addServer: () => void;
  removeServer: (id: string) => void;
  /** The configuration as backup file contents, without sign-ins. */
  createBackup: () => string;
  /** Replaces the servers and preferences with those from a backup. */
  restoreBackup: (backup: ConfigBackup) => void;

  pcOnline: boolean;
  hasCompletedInitialCheck: boolean;
  health: HealthResponse | null;
  shortcuts: DesktopShortcut[];
  games: SteamGame[];
  windows: OpenWindow[];
  busy: boolean;
  wakeInProgress: boolean;
  wakeTargetMode: string | null;
  /** The game to start once the PC being woken is ready. */
  wakeGameName: string | null;
  /** What to call the selected PC on screen. */
  pcLabel: string;
  lastError: string | null;
  clearError: () => void;
  serverUpdateAdvisory: ServerUpdateAdvisory | null;
  dismissServerUpdateAdvisory: () => void;
  serverUpdate: ServerUpdate | null;
  dismissServerUpdate: () => void;
  updateServerNow: () => Promise<void>;
  needsHostSetup: boolean;
  authRequired: boolean;
  /** The PC refuses everything until a password is set on it. */
  passwordNotSet: boolean;
  authError: string | null;
  authSubmitting: boolean;
  testConnection: () => Promise<ConnectionTestResult | null>;
  connectHost: (
    host: string,
    port: number
  ) => Promise<{ ok: boolean; error?: string }>;
  login: (password: string) => Promise<boolean>;
  signOut: () => void;

  profiles: ProfileSummary[];
  defaultProfile: ProfileSummary | undefined;
  activeProfile: ProfileSummary | undefined;
  nonDefaultProfiles: ProfileSummary[];
  isStreaming: boolean;
  isNonDefaultActive: boolean;
  currentConsoleEnvironmentMode: ConsoleEnvironmentMode;
  statusChipText: string;

  refreshNow: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  switchMode: (mode: string) => Promise<void>;
  cancelPendingSwitch: () => Promise<void>;
  switchWakeTarget: (mode: string) => void;
  cancelWake: () => void;
  wakeOnly: () => Promise<void>;
  /** Wakes the PC and waits for it, without switching profiles. */
  wakePC: () => void;
  stopStreaming: (targetMode: string) => Promise<void>;
  setConsoleEnvironmentMode: (mode: ConsoleEnvironmentMode) => Promise<void>;
  setOsdMode: (next: OsdMode) => Promise<void>;
  lockPC: () => Promise<void>;
  /** Null when the TV could not be read. */
  fetchTvState: (id: string) => Promise<TvState | null>;
  /** False when the command failed. */
  sendTvCommand: (id: string, command: TvCommand) => Promise<boolean>;
  setGameFrozen: (frozen: boolean) => Promise<void>;
  sleepPC: () => Promise<void>;
  shutdownPC: () => Promise<void>;
  fetchShortcuts: () => Promise<void>;
  fetchGames: () => Promise<void>;
  launchGame: (game: SteamGame) => Promise<void>;
  launchShortcut: (shortcut: DesktopShortcut) => Promise<void>;
  fetchWindows: () => Promise<void>;
  focusWindow: (win: OpenWindow) => Promise<void>;
  closeWindow: (win: OpenWindow) => Promise<void>;
  closeAllWindows: () => Promise<void>;
  openTaskView: () => Promise<void>;
}

type ServerField = Exclude<keyof ServerProfile, 'id'>;

function findActiveServer(store: LoadedSettings): ServerProfile {
  return (
    store.servers.find((s) => s.id === store.activeServerId) ?? store.servers[0]
  );
}

const PCRemoteContext = createContext<PCRemoteContextValue | null>(null);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** What the service answers when it has no signed-in app to pass a request to. */
const SIGNED_OUT_ERROR = 'Nobody is signed in on the PC.';

export function PCRemoteProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<LoadedSettings>(getDefaultSettings);
  const activeServer = findActiveServer(store);
  const settings: PersistedSettings = useMemo(
    () => ({
      ...activeServer,
      isDemoMode: store.isDemoMode,
      keepDisplayOn: store.keepDisplayOn,
      broadcastSeconds: store.broadcastSeconds,
      launchScreen: store.launchScreen,
    }),
    [
      activeServer,
      store.isDemoMode,
      store.keepDisplayOn,
      store.broadcastSeconds,
      store.launchScreen,
    ]
  );
  useKeepDisplayOn(store.keepDisplayOn);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [pcOnline, setPcOnline] = useState(false);
  const [hasCompletedInitialCheck, setHasCompletedInitialCheck] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [shortcuts, setShortcuts] = useState<DesktopShortcut[]>([]);
  const [games, setGames] = useState<SteamGame[]>([]);
  const [windows, setWindows] = useState<OpenWindow[]>([]);
  const [busy, setBusy] = useState(false);
  const [wakeInProgress, setWakeInProgress] = useState(false);
  const [wakeTargetMode, setWakeTargetMode] = useState<string | null>(null);
  const [wakeGameName, setWakeGameName] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [passwordNotSet, setPasswordNotSet] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [legacyServerDetected, setLegacyServerDetected] = useState(false);
  const [updateAdvisoryDismissed, setUpdateAdvisoryDismissed] = useState(false);
  const [serverUpdate, setServerUpdate] = useState<ServerUpdate | null>(null);

  // Written eagerly by the setters below so callbacks see changes immediately.
  const storeRef = useRef(store);
  const settingsRef = useRef(settings);
  // Bumped whenever the target PC changes. Async work started for an earlier
  // target compares against it and drops its result.
  const sessionRef = useRef(0);
  const pcOnlineRef = useRef(pcOnline);
  pcOnlineRef.current = pcOnline;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const wakeTargetRef = useRef(wakeTargetMode);
  wakeTargetRef.current = wakeTargetMode;

  const shortcutsLoadedRef = useRef(false);
  const osdPendingRef = useRef(false);
  const wakeCancelledRef = useRef(false);
  const wakeActiveRef = useRef(false);
  // Tells a cancelled wake apart from the one started after it.
  const wakeRunRef = useRef(0);
  const pendingGameRef = useRef<SteamGame | null>(null);
  const statusInFlightRef = useRef<Promise<boolean> | null>(null);
  const windowsInFlightRef = useRef<Promise<void> | null>(null);
  const consecutiveFailuresRef = useRef(0);
  const updateProbeDoneRef = useRef(false);
  const updateProbeTargetRef = useRef('');
  // Set while an update is followed, so the server restarting is not "offline".
  const serverUpdatingRef = useRef(false);
  const isAppActiveRef = useRef(
    AppState.currentState === 'active' || AppState.currentState === 'unknown'
  );

  const demoTickRef = useRef(0);
  const demoOsdRef = useRef<OsdMode>('afterburner');
  const demoInitialMode = getDemoInitialMode();
  const demoIdle = isDemoIdleEnabled();
  const demoModeRef = useRef<string>(demoInitialMode);
  const demoStreamingRef = useRef(isDemoStreamingEnabled());
  const demoConsoleEnvRef = useRef<ConsoleEnvironmentMode>(
    demoInitialMode === 'office' ? 'off' : 'virtual-desktop'
  );
  const demoActiveGameRef = useRef<string | null>(
    demoIdle ? null : DEMO_ACTIVE_GAME
  );
  const demoFrozenRef = useRef(false);
  const demoHistoryRef = useRef(buildDemoSeed());

  useEffect(() => {
    let mounted = true;
    loadSettings().then((loaded) => {
      if (!mounted) return;
      storeRef.current = loaded;
      settingsRef.current = {
        ...findActiveServer(loaded),
        isDemoMode: loaded.isDemoMode,
        keepDisplayOn: loaded.keepDisplayOn,
        broadcastSeconds: loaded.broadcastSeconds,
        launchScreen: loaded.launchScreen,
      };
      setStore(loaded);
      setSettingsLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const commitStore = useCallback((next: LoadedSettings) => {
    storeRef.current = next;
    settingsRef.current = {
      ...findActiveServer(next),
      isDemoMode: next.isDemoMode,
      keepDisplayOn: next.keepDisplayOn,
      broadcastSeconds: next.broadcastSeconds,
      launchScreen: next.launchScreen,
    };
    setStore(next);
  }, []);

  /** Drops everything learned from the current PC, including pending work. */
  const resetSession = useCallback(() => {
    sessionRef.current += 1;
    statusInFlightRef.current = null;
    windowsInFlightRef.current = null;
    shortcutsLoadedRef.current = false;
    consecutiveFailuresRef.current = 0;
    updateProbeDoneRef.current = false;
    updateProbeTargetRef.current = '';
    serverUpdatingRef.current = false;
    osdPendingRef.current = false;
    wakeCancelledRef.current = true;
    wakeActiveRef.current = false;
    pcOnlineRef.current = false;
    busyRef.current = false;

    setPcOnline(false);
    setHasCompletedInitialCheck(false);
    setHealth(null);
    setShortcuts([]);
    setGames([]);
    setWindows([]);
    setBusy(false);
    setWakeInProgress(false);
    pendingGameRef.current = null;
    setWakeGameName(null);
    setLastError(null);
    setAuthRequired(false);
    setPasswordNotSet(false);
    setAuthError(null);
    setAuthSubmitting(false);
    setServerVersion(null);
    setLegacyServerDetected(false);
    setUpdateAdvisoryDismissed(false);
    setServerUpdate(null);
  }, []);

  const updateServer = useCallback(
    <K extends ServerField>(id: string, key: K, value: ServerProfile[K]) => {
      const current = storeRef.current;
      const server = current.servers.find((s) => s.id === id);
      if (!server || server[key] === value) return;

      // A new address is usually the same PC, so its sign-in and Wake-on-LAN
      // details stay. A token the new target rejects is dropped on the 401.
      const next: ServerProfile = { ...server, [key]: value };
      const hostOrPortChanged = key === 'pcHost' || key === 'pcPort';

      const nextStore = {
        ...current,
        servers: current.servers.map((s) => (s.id === id ? next : s)),
      };
      commitStore(nextStore);
      void saveServers(nextStore);

      if (hostOrPortChanged && id === current.activeServerId) {
        resetSession();
      }
    },
    [commitStore, resetSession]
  );

  const updateSetting = useCallback(
    <K extends keyof PersistedSettings>(key: K, value: PersistedSettings[K]) => {
      if (key === 'isDemoMode') {
        const isDemoMode = value as boolean;
        if (storeRef.current.isDemoMode === isDemoMode) return;
        commitStore({ ...storeRef.current, isDemoMode });
        resetSession();
        void saveDemoMode(isDemoMode);
        return;
      }
      if (key === 'keepDisplayOn') {
        const keepDisplayOn = value as boolean;
        commitStore({ ...storeRef.current, keepDisplayOn });
        void saveKeepDisplayOn(keepDisplayOn);
        return;
      }
      if (key === 'broadcastSeconds') {
        const broadcastSeconds = value as number;
        if (!isBroadcastSeconds(broadcastSeconds)) return;
        commitStore({ ...storeRef.current, broadcastSeconds });
        void saveBroadcastSeconds(broadcastSeconds);
        return;
      }
      if (key === 'launchScreen') {
        const launchScreen = value as LaunchScreen;
        commitStore({ ...storeRef.current, launchScreen });
        void saveLaunchScreen(launchScreen);
        return;
      }
      updateServer(
        storeRef.current.activeServerId,
        key as ServerField,
        value as ServerProfile[ServerField]
      );
    },
    [commitStore, resetSession, updateServer]
  );

  const activateStore = useCallback(
    (next: LoadedSettings) => {
      const switched = next.activeServerId !== storeRef.current.activeServerId;
      commitStore(next);
      void saveServers(next);
      if (switched) resetSession();
    },
    [commitStore, resetSession]
  );

  const selectServer = useCallback(
    (id: string) => {
      const current = storeRef.current;
      if (!current.servers.some((s) => s.id === id)) return;
      activateStore({ ...current, activeServerId: id });
    },
    [activateStore]
  );

  const addServer = useCallback(() => {
    const current = storeRef.current;
    // Reuse an unconfigured entry rather than piling up blank ones.
    const server =
      current.servers.find((s) => !s.pcHost.trim()) ?? createServer();
    activateStore({
      ...current,
      servers: current.servers.includes(server)
        ? current.servers
        : [...current.servers, server],
      activeServerId: server.id,
    });
  }, [activateStore]);

  const removeServer = useCallback(
    (id: string) => {
      const current = storeRef.current;
      const index = current.servers.findIndex((s) => s.id === id);
      if (index === -1 || current.servers.length < 2) return;
      const servers = current.servers.filter((s) => s.id !== id);
      void clearCachedGames(id);
      void clearCachedTvs(id);
      activateStore({
        ...current,
        servers,
        activeServerId:
          current.activeServerId === id
            ? servers[Math.max(0, index - 1)].id
            : current.activeServerId,
      });
    },
    [activateStore]
  );

  const createBackup = useCallback(
    () => serializeBackup(storeRef.current),
    []
  );

  const restoreBackup = useCallback(
    (backup: ConfigBackup) => {
      const current = storeRef.current;
      const broadcastSeconds =
        backup.broadcastSeconds ?? current.broadcastSeconds;
      const launchScreen = backup.launchScreen ?? current.launchScreen;
      activateStore({
        ...current,
        broadcastSeconds,
        launchScreen,
        servers: keepSignIns(backup.servers, current.servers),
        activeServerId: backup.activeServerId,
        keepDisplayOn: backup.keepDisplayOn,
      });
      void saveKeepDisplayOn(backup.keepDisplayOn);
      void saveBroadcastSeconds(broadcastSeconds);
      void saveLaunchScreen(launchScreen);
    },
    [activateStore]
  );

  const getConfig = useCallback((): PCConnectionConfig => {
    const s = settingsRef.current;
    return {
      pcHost: s.pcHost,
      pcPort: s.pcPort,
      pcMac: s.pcMac,
      broadcastIp: s.broadcastIp,
      bearerToken: s.bearerToken,
      wakeTimeoutSeconds: s.wakeTimeoutSeconds,
    };
  }, []);

  const applyDemoTick = useCallback(() => {
    demoTickRef.current += 1;
    const t = demoTickRef.current;
    const nextFps =
      Math.round(
        (116 + Math.sin((60 + t) / 4) * 8 + (t % 19 === 0 ? -22 : 0)) * 10
      ) / 10;
    const nextFt =
      Math.round((1000 / nextFps + (t % 19 === 0 ? 6.8 : 0)) * 100) / 100;

    const hist = demoHistoryRef.current;
    hist.fps = [...hist.fps.slice(1), nextFps];
    hist.ft = [...hist.ft.slice(1), nextFt];

    setPcOnline(true);
    setHasCompletedInitialCheck(true);
    setShortcuts((prev) => (prev.length > 0 ? prev : DEMO_SHORTCUTS));
    setGames(DEMO_GAMES);
    setWindows((prev) => (prev.length > 0 ? prev : DEMO_INITIAL_WINDOWS));
    setHealth(
      buildDemoHealth({
        tick: t,
        mode: demoModeRef.current,
        streamingActive: demoStreamingRef.current,
        consoleEnvironmentMode: demoConsoleEnvRef.current,
        osdMode: demoOsdRef.current,
        activeGame: demoActiveGameRef.current,
        gameFrozen: demoFrozenRef.current,
        fpsHistory: hist.fps,
        ftHistory: hist.ft,
      })
    );
  }, []);

  const fetchShortcuts = useCallback(async () => {
    if (settingsRef.current.isDemoMode) return;
    const session = sessionRef.current;
    try {
      const list = await new RoomAgentClient(getConfig()).fetchShortcuts();
      if (session !== sessionRef.current) return;
      setShortcuts(list);
    } catch {
      // Keep existing list on transient error
    }
  }, [getConfig]);

  const fetchGames = useCallback(async () => {
    if (settingsRef.current.isDemoMode) return;
    const session = sessionRef.current;
    try {
      const config = getConfig();
      const serverId = storeRef.current.activeServerId;
      const list = await new RoomAgentClient(config).fetchGames();
      if (session !== sessionRef.current) return;
      setGames(list);
      void cacheGames(serverId, list, getBaseUrl(config), config.bearerToken.trim());
    } catch {
      // Keep the list on a transient error; older PCs have no library.
    }
  }, [getConfig]);

  useEffect(() => {
    if (!settingsLoaded || store.isDemoMode) return;
    const session = sessionRef.current;
    void loadCachedGames(store.activeServerId).then((cached) => {
      // A list the PC has already sent is newer than the saved one.
      if (session === sessionRef.current) {
        setGames((prev) => (prev.length > 0 ? prev : cached));
      }
    });
  }, [settingsLoaded, store.activeServerId, store.isDemoMode, settings.pcHost, settings.pcPort]);

  const fetchWindows = useCallback(async () => {
    if (settingsRef.current.isDemoMode) return;
    if (windowsInFlightRef.current) return windowsInFlightRef.current;
    const session = sessionRef.current;
    const req = (async () => {
      try {
        const list = await new RoomAgentClient(getConfig()).fetchWindows();
        if (session !== sessionRef.current) return;
        setWindows(list);
      } catch {
        // Keep existing list on transient error
      } finally {
        if (session === sessionRef.current) windowsInFlightRef.current = null;
      }
    })();
    windowsInFlightRef.current = req;
    return req;
  }, [getConfig]);

  /** Saves the PC's profiles so they can be offered while it is asleep. */
  const rememberProfiles = useCallback(
    (result: HealthResponse) => {
      const pcName = result.pcName?.trim();
      if (pcName) {
        const { activeServerId, servers } = storeRef.current;
        const current = servers.find((s) => s.id === activeServerId);
        if (current && current.pcName !== pcName) {
          updateServer(activeServerId, 'pcName', pcName);
        }
      }
      if (!result.profiles) return;
      const known = result.profiles.map(({ id, name }) => ({
        id,
        name,
        isDefault:
          id.toLowerCase() === result.defaultProfileId?.toLowerCase(),
      }));
      const id = storeRef.current.activeServerId;
      const server = storeRef.current.servers.find((s) => s.id === id);
      if (
        !server ||
        JSON.stringify(server.knownProfiles) === JSON.stringify(known)
      ) {
        return;
      }
      updateServer(id, 'knownProfiles', known);
    },
    [updateServer]
  );

  const refreshStatusInternal = useCallback(async (): Promise<boolean> => {
    if (settingsRef.current.isDemoMode) return true;
    if (statusInFlightRef.current) return statusInFlightRef.current;

    const session = sessionRef.current;
    const req = (async (): Promise<boolean> => {
      if (settingsRef.current.pcHost.trim().length === 0) {
        consecutiveFailuresRef.current = 0;
        pcOnlineRef.current = false;
        updateProbeDoneRef.current = false;
        setHasCompletedInitialCheck(true);
        setPcOnline(false);
        setHealth(null);
        setServerVersion(null);
        setLegacyServerDetected(false);
        setAuthRequired(false);
        setPasswordNotSet(false);
        setLastError(null);
        return false;
      }
      const targetKey = `${settingsRef.current.pcHost.trim()}:${settingsRef.current.pcPort}`;
      if (updateProbeTargetRef.current !== targetKey) {
        updateProbeTargetRef.current = targetKey;
        updateProbeDoneRef.current = false;
        setServerVersion(null);
        setLegacyServerDetected(false);
        setUpdateAdvisoryDismissed(false);
      }
      const client = new RoomAgentClient(getConfig());
      try {
        const result = await client.fetchHealth(2000);
        if (session !== sessionRef.current) return false;
        consecutiveFailuresRef.current = 0;
        pcOnlineRef.current = true;
        setHasCompletedInitialCheck(true);
        setPcOnline(true);
        setAuthRequired(false);
        setPasswordNotSet(false);
        setAuthError(null);
        setHealth(result);
        rememberProfiles(result);
        // A request refused while the PC was starting up no longer applies.
        if (!result.signedOut) {
          setLastError((error) => (error === SIGNED_OUT_ERROR ? null : error));
        }
        const healthVersion = result.version?.trim();
        if (healthVersion) {
          updateProbeDoneRef.current = true;
          setServerVersion(healthVersion);
          setLegacyServerDetected(false);
        } else if (!updateProbeDoneRef.current) {
          updateProbeDoneRef.current = true;
          void client
            .fetchUpdateStatus(3000)
            .then((upd) => {
              if (updateProbeTargetRef.current !== targetKey) return;
              const ver = (upd?.CurrentVersion ?? upd?.currentVersion)?.trim();
              if (ver) {
                setServerVersion(ver);
                setLegacyServerDetected(false);
              }
            })
            .catch((probeErr) => {
              if (updateProbeTargetRef.current !== targetKey) return;
              if (
                probeErr instanceof RoomAgentClientError &&
                probeErr.statusCode === 404
              ) {
                setLegacyServerDetected(true);
                setServerVersion(null);
              } else {
                updateProbeDoneRef.current = false;
              }
            });
        }
        const wolMac = result.wolMac?.trim();
        if (wolMac && settingsRef.current.pcMac.trim().length === 0) {
          updateSetting('pcMac', wolMac);
        }
        const wolBroadcastIp = result.wolBroadcastIp?.trim();
        const currentBroadcast = settingsRef.current.broadcastIp.trim();
        if (
          wolBroadcastIp &&
          (currentBroadcast.length === 0 || currentBroadcast === '255.255.255.255')
        ) {
          updateSetting('broadcastIp', wolBroadcastIp);
        }
        if (result.signedOut) {
          // Drop the lists, and load them again once someone signs in.
          shortcutsLoadedRef.current = false;
          setShortcuts([]);
          setWindows([]);
        } else if (!shortcutsLoadedRef.current) {
          shortcutsLoadedRef.current = true;
          void fetchShortcuts();
          void fetchGames();
          void fetchWindows();
        }
        return true;
      } catch (err) {
        if (session !== sessionRef.current) return false;
        if (err instanceof RoomAgentClientError && err.kind === 'unauthorized') {
          consecutiveFailuresRef.current = 0;
          pcOnlineRef.current = true;
          setHasCompletedInitialCheck(true);
          setPcOnline(true);
          setHealth(null);
          setAuthRequired(true);
          setPasswordNotSet(false);
          setLastError(null);
          if (settingsRef.current.bearerToken) {
            updateSetting('bearerToken', '');
          }
          return true;
        } else if (
          err instanceof RoomAgentClientError &&
          err.kind === 'password_not_set'
        ) {
          consecutiveFailuresRef.current = 0;
          pcOnlineRef.current = true;
          setHasCompletedInitialCheck(true);
          setPcOnline(true);
          setHealth(null);
          setAuthRequired(false);
          setPasswordNotSet(true);
          setLastError(null);
          shortcutsLoadedRef.current = false;
          setShortcuts([]);
          setWindows([]);
          return true;
        } else if (
          err instanceof RoomAgentClientError &&
          err.kind === 'invalid_configuration'
        ) {
          consecutiveFailuresRef.current = 0;
          pcOnlineRef.current = false;
          setHasCompletedInitialCheck(true);
          setPcOnline(false);
          setHealth(null);
          setLastError(err.message);
          return false;
        } else if (err instanceof RoomAgentClientError && !err.isConnectivityError) {
          consecutiveFailuresRef.current = 0;
          pcOnlineRef.current = true;
          setHasCompletedInitialCheck(true);
          setPcOnline(true);
          setHealth(null);
          setLastError(err.message);
          return true;
        } else if (serverUpdatingRef.current) {
          // The server restarts itself to finish an update; keep what we know.
          return false;
        } else {
          // Allow one transient timeout/blip when already online before wiping state.
          consecutiveFailuresRef.current += 1;
          if (!pcOnlineRef.current || consecutiveFailuresRef.current >= 2) {
            pcOnlineRef.current = false;
            updateProbeDoneRef.current = false;
            setHasCompletedInitialCheck(true);
            setPcOnline(false);
            setHealth(null);
            setServerVersion(null);
            setLegacyServerDetected(false);
            shortcutsLoadedRef.current = false;
            setShortcuts([]);
            setWindows([]);
          }
          return false;
        }
      } finally {
        if (session === sessionRef.current) statusInFlightRef.current = null;
      }
    })();

    statusInFlightRef.current = req;
    return req;
  }, [fetchShortcuts, fetchGames, fetchWindows, getConfig, updateSetting, rememberProfiles]);

  const refreshStatus = useCallback(async () => {
    await refreshStatusInternal();
  }, [refreshStatusInternal]);

  const refreshNow = useCallback(async () => {
    if (settingsRef.current.isDemoMode) {
      applyDemoTick();
      return;
    }
    const online = await refreshStatusInternal();
    if (online) {
      await Promise.all([fetchShortcuts(), fetchGames(), fetchWindows()]);
    }
  }, [applyDemoTick, fetchShortcuts, fetchGames, fetchWindows, refreshStatusInternal]);

  useEffect(() => {
    if (!settingsLoaded) return;

    if (settings.isDemoMode) {
      shortcutsLoadedRef.current = true;
      applyDemoTick();
      const id = setInterval(applyDemoTick, 1000);
      return () => clearInterval(id);
    }

    void refreshStatusInternal();
    const healthTimer = setInterval(() => {
      if (isAppActiveRef.current) {
        void refreshStatusInternal();
      }
    }, 1500);

    const windowsTimer = setInterval(() => {
      if (isAppActiveRef.current && pcOnlineRef.current && !busyRef.current) {
        void fetchWindows();
      }
    }, 3000);

    return () => {
      clearInterval(healthTimer);
      clearInterval(windowsTimer);
    };
  }, [
    settingsLoaded,
    settings.isDemoMode,
    store.activeServerId,
    settings.pcHost,
    settings.pcPort,
    settings.bearerToken,
    applyDemoTick,
    refreshStatusInternal,
    fetchWindows,
  ]);

  useEffect(() => {
    const triggerActiveRefresh = () => {
      isAppActiveRef.current = true;
      if (settingsLoaded && !settingsRef.current.isDemoMode) {
        void refreshStatusInternal().then((online) => {
          if (online && !busyRef.current) {
            void fetchWindows();
          }
        });
      }
    };

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        triggerActiveRefresh();
      } else {
        isAppActiveRef.current = false;
      }
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onFocus = () => triggerActiveRefresh();
      const onVisibilityChange = () => {
        if (typeof document !== 'undefined' && !document.hidden) {
          triggerActiveRefresh();
        } else {
          isAppActiveRef.current = false;
        }
      };
      window.addEventListener('focus', onFocus);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      return () => {
        sub.remove();
        window.removeEventListener('focus', onFocus);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
      };
    }

    return () => sub.remove();
  }, [settingsLoaded, refreshStatusInternal, fetchWindows]);

  const performAction = useCallback(
    async (op: () => Promise<void>, options?: { refreshWindowsAfter?: boolean }) => {
      const session = sessionRef.current;
      setBusy(true);
      setLastError(null);
      try {
        await op();
      } catch (err) {
        if (session === sessionRef.current) {
          setLastError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (session === sessionRef.current) {
          setBusy(false);
          const online = await refreshStatusInternal();
          if (options?.refreshWindowsAfter && online) {
            await sleep(400);
            await fetchWindows();
          }
        }
      }
    },
    [fetchWindows, refreshStatusInternal]
  );

  const startWakeAndSwitch = useCallback(
    (targetMode: string | null, game: SteamGame | null = null) => {
      setWakeTargetMode(targetMode);
      wakeTargetRef.current = targetMode;
      setLastError(null);
      pendingGameRef.current = game;
      setWakeGameName(game?.name ?? null);
      if (wakeActiveRef.current) return;

      if (!isWakeOnLanSupported) {
        setLastError('PC is offline. Waking a sleeping PC requires the mobile app.');
        return;
      }

      const session = sessionRef.current;
      const run = ++wakeRunRef.current;
      // A server switch cancels the wake, even if a later wake clears the flag.
      const cancelled = () =>
        wakeCancelledRef.current ||
        run !== wakeRunRef.current ||
        session !== sessionRef.current;
      wakeActiveRef.current = true;
      wakeCancelledRef.current = false;
      setWakeInProgress(true);

      void (async () => {
        try {
          const s = settingsRef.current;
          await sendWakeOnLanPacket(s.pcMac, s.broadcastIp);
          const deadline =
            Date.now() + Math.max(10, s.wakeTimeoutSeconds) * 1000;

          let awake = false;
          while (Date.now() < deadline && !cancelled()) {
            await sleep(1500);
            if (cancelled()) break;
            if (pcOnlineRef.current) {
              awake = true;
              break;
            }
            try {
              await new RoomAgentClient(getConfig()).fetchHealth(2500);
              awake = true;
              break;
            } catch (err) {
              if (
                err instanceof RoomAgentClientError &&
                !err.isConnectivityError
              ) {
                awake = true;
                break;
              }
            }
          }

          if (cancelled()) return;

          if (!awake) {
            setLastError('Timed out waiting for PC to wake up.');
            return;
          }

          try {
            // Waking to the sign-in screen, or still loading the desktop, is not ready.
            const waitFor = async (
              ready: (health: HealthResponse) => boolean,
              failure: string
            ): Promise<HealthResponse | null> => {
              const limit = Date.now() + Math.max(60, s.wakeTimeoutSeconds) * 1000;
              while (!cancelled()) {
                try {
                  const result = await new RoomAgentClient(getConfig()).fetchHealth(2500);
                  if (ready(result)) return result;
                } catch (err) {
                  if (!(err instanceof RoomAgentClientError && err.isConnectivityError)) {
                    throw err;
                  }
                }
                if (Date.now() >= limit) throw new Error(failure);
                await sleep(1500);
              }
              return null;
            };
            const signedOutMessage = 'The PC woke, but nobody is signed in, so the game was not started.';

            if (pendingGameRef.current) {
              await waitFor((h) => !h.signedOut, signedOutMessage);
              if (cancelled()) return;
            }
            const target = wakeTargetRef.current;
            if (target) {
              await new RoomAgentClient(getConfig()).switchMode(target);
            }
            if (cancelled()) return;
            if (pendingGameRef.current) {
              // Starting before the display is there would put the game on the wrong screen.
              const ready = await waitFor(
                (h) => !h.signedOut && !h.pendingProfileId,
                'The display never became available, so the game was not started.'
              );
              // Read again: another game may have been picked while waiting.
              const queued = pendingGameRef.current;
              if (cancelled() || !ready || !queued) return;
              for (let attempt = 1; ; attempt++) {
                try {
                  await new RoomAgentClient(getConfig()).launchGame(queued.id);
                  break;
                } catch (err) {
                  // Just after waking, a game drive or the desktop app can lag behind.
                  const notYet =
                    err instanceof RoomAgentClientError &&
                    (err.statusCode === 404 || err.statusCode === 409);
                  if (!notYet || attempt >= 5) throw err;
                  await sleep(2000);
                  if (cancelled()) return;
                }
              }
              if (ready.locked) {
                setLastError(`Started ${queued.name}, but the PC is locked. Unlock it to play.`);
              }
            }
            if (cancelled()) return;
            wakeActiveRef.current = false;
            setWakeInProgress(false);
            await refreshStatus();
          } catch (err) {
            if (!cancelled()) {
              if (
                err instanceof RoomAgentClientError &&
                err.kind === 'unauthorized'
              ) {
                await refreshStatus();
              } else {
                setLastError(
                  err instanceof Error ? err.message : String(err)
                );
                await refreshStatus();
              }
            }
          }
        } catch (err) {
          if (!cancelled()) {
            const msg = err instanceof Error ? err.message : String(err);
            setLastError(`Wake failed: ${msg}`);
          }
        } finally {
          if (session === sessionRef.current && run === wakeRunRef.current) {
            pendingGameRef.current = null;
            setWakeGameName(null);
            wakeActiveRef.current = false;
            setWakeInProgress(false);
          }
        }
      })();
    },
    [getConfig, refreshStatus]
  );

  const switchMode = useCallback(
    async (mode: string) => {
      if (settingsRef.current.isDemoMode) {
        demoModeRef.current = mode;
        demoConsoleEnvRef.current =
          mode !== 'office' ? 'virtual-desktop' : 'off';
        applyDemoTick();
        return;
      }
      if (!pcOnlineRef.current) {
        startWakeAndSwitch(mode);
        return;
      }
      const session = sessionRef.current;
      setBusy(true);
      setLastError(null);
      try {
        await new RoomAgentClient(getConfig()).switchMode(mode);
        if (session !== sessionRef.current) return;
        setBusy(false);
        const online = await refreshStatusInternal();
        if (online) {
          void fetchWindows();
        }
      } catch (err) {
        if (session !== sessionRef.current) return;
        setBusy(false);
        if (err instanceof RoomAgentClientError && err.isConnectivityError) {
          startWakeAndSwitch(mode);
        } else {
          setLastError(err instanceof Error ? err.message : String(err));
          await refreshStatus();
        }
      }
    },
    [fetchWindows, getConfig, refreshStatusInternal, startWakeAndSwitch]
  );

  const cancelPendingSwitch = useCallback(async () => {
    if (settingsRef.current.isDemoMode) return;
    await performAction(() =>
      new RoomAgentClient(getConfig()).cancelPendingSwitch()
    );
  }, [getConfig, performAction]);

  const switchWakeTarget = useCallback((mode: string) => {
    setWakeTargetMode(mode);
    wakeTargetRef.current = mode;
  }, []);

  const cancelWake = useCallback(() => {
    wakeCancelledRef.current = true;
    wakeActiveRef.current = false;
    setWakeInProgress(false);
    pendingGameRef.current = null;
    setWakeGameName(null);
  }, []);

  const wakePC = useCallback(
    () => startWakeAndSwitch(null),
    [startWakeAndSwitch]
  );

  const wakeOnly = useCallback(async () => {
    const session = sessionRef.current;
    setLastError(null);
    try {
      const s = settingsRef.current;
      await sendWakeOnLanPacket(s.pcMac, s.broadcastIp);
    } catch (err) {
      if (session !== sessionRef.current) return;
      setLastError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const stopStreaming = useCallback(
    async (targetMode: string) => {
      if (settingsRef.current.isDemoMode) {
        demoStreamingRef.current = false;
        demoModeRef.current = targetMode || 'office';
        demoConsoleEnvRef.current =
          !targetMode || targetMode === 'office' ? 'off' : 'virtual-desktop';
        applyDemoTick();
        return;
      }
      await performAction(
        () => new RoomAgentClient(getConfig()).stopStreaming(targetMode),
        { refreshWindowsAfter: true }
      );
    },
    [getConfig, performAction]
  );

  const setConsoleEnvironmentMode = useCallback(
    async (mode: ConsoleEnvironmentMode) => {
      if (settingsRef.current.isDemoMode) {
        demoConsoleEnvRef.current = mode;
        applyDemoTick();
        return;
      }
      await performAction(() =>
        new RoomAgentClient(getConfig()).setConsoleEnvironmentMode(mode)
      );
    },
    [getConfig, performAction]
  );

  const setOsdMode = useCallback(
    async (next: OsdMode) => {
      if (settingsRef.current.isDemoMode) {
        demoOsdRef.current = next;
        setHealth((prev) =>
          prev?.metrics
            ? {
                ...prev,
                metrics: {
                  ...prev.metrics,
                  osdMode: next,
                  osdEnabled: next !== 'off',
                },
              }
            : prev
        );
        return;
      }
      if (osdPendingRef.current) return;
      osdPendingRef.current = true;
      const session = sessionRef.current;

      let previousEnabled: boolean | null | undefined;
      let previousMode: OsdMode | null | undefined;
      setHealth((prev) => {
        previousEnabled = prev?.metrics?.osdEnabled;
        previousMode = prev?.metrics?.osdMode;
        if (!prev?.metrics) return prev;
        return {
          ...prev,
          metrics: {
            ...prev.metrics,
            osdMode: next,
            osdEnabled: next !== 'off',
          },
        };
      });

      try {
        const resp = await new RoomAgentClient(getConfig()).setOsdMode(next);
        if (session !== sessionRef.current) return;
        const confirmedMode =
          resp.osdMode ??
          (resp.osdEnabled !== undefined && resp.osdEnabled !== null
            ? resp.osdEnabled
              ? next === 'off'
                ? 'afterburner'
                : next
              : 'off'
            : undefined);
        const confirmedEnabled =
          resp.osdEnabled ??
          (confirmedMode !== undefined ? confirmedMode !== 'off' : undefined);

        if (confirmedMode !== undefined || confirmedEnabled !== undefined) {
          setHealth((prev) =>
            prev?.metrics
              ? {
                  ...prev,
                  metrics: {
                    ...prev.metrics,
                    ...(confirmedMode !== undefined
                      ? { osdMode: confirmedMode }
                      : {}),
                    ...(confirmedEnabled !== undefined
                      ? { osdEnabled: confirmedEnabled }
                      : {}),
                  },
                }
              : prev
          );
        }
      } catch (err) {
        if (session !== sessionRef.current) return;
        setHealth((prev) =>
          prev?.metrics
            ? {
                ...prev,
                metrics: {
                  ...prev.metrics,
                  osdMode: previousMode,
                  osdEnabled: previousEnabled,
                },
              }
            : prev
        );
        setLastError(err instanceof Error ? err.message : String(err));
      } finally {
        if (session === sessionRef.current) osdPendingRef.current = false;
      }
    },
    [getConfig]
  );

  const setGameFrozen = useCallback(
    async (frozen: boolean) => {
      if (settingsRef.current.isDemoMode) {
        demoFrozenRef.current = frozen;
        applyDemoTick();
        return;
      }
      await performAction(() => {
        const client = new RoomAgentClient(getConfig());
        return frozen ? client.freezeGame() : client.resumeGame();
      });
    },
    [applyDemoTick, getConfig, performAction]
  );

  const demoTvRef = useRef<TvState>({ on: true, volume: 12, muted: false });

  const fetchTvState = useCallback(
    async (id: string) => {
      if (settingsRef.current.isDemoMode) return { ...demoTvRef.current };
      try {
        return await new RoomAgentClient(getConfig()).fetchTvState(id);
      } catch {
        return null;
      }
    },
    [getConfig]
  );

  const sendTvCommand = useCallback(
    async (id: string, command: TvCommand) => {
      if (settingsRef.current.isDemoMode) {
        const tv = demoTvRef.current;
        if (command.action === 'power') tv.on = command.on;
        if (command.action === 'input') tv.on = true;
        if (command.action === 'mute') tv.muted = command.muted;
        if (command.action === 'volume') {
          tv.volume = Math.min(100, Math.max(0, (tv.volume ?? 0) + (command.direction === 'up' ? 1 : -1)));
        }
        return true;
      }
      // Not performAction: marking the whole screen busy would block repeated volume presses.
      try {
        await new RoomAgentClient(getConfig()).sendTvCommand(id, command);
        setLastError(null);
        return true;
      } catch (err) {
        setLastError(err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [getConfig]
  );

  const lockPC = useCallback(async () => {
    if (settingsRef.current.isDemoMode) {
      setHealth((prev) => (prev ? { ...prev, locked: true } : prev));
      return;
    }
    await performAction(() => new RoomAgentClient(getConfig()).lockPC());
  }, [getConfig, performAction]);

  const sleepPC = useCallback(async () => {
    if (settingsRef.current.isDemoMode) {
      setPcOnline(false);
      setHealth(null);
      return;
    }
    await performAction(() => new RoomAgentClient(getConfig()).sleepPC());
  }, [getConfig, performAction]);

  const shutdownPC = useCallback(async () => {
    if (settingsRef.current.isDemoMode) {
      setPcOnline(false);
      setHealth(null);
      return;
    }
    await performAction(() => new RoomAgentClient(getConfig()).shutdownPC());
  }, [getConfig, performAction]);

  const launchShortcut = useCallback(
    async (shortcut: DesktopShortcut) => {
      if (settingsRef.current.isDemoMode) {
        const entry = DEMO_SHORTCUTS.find((s) => s.path === shortcut.path);
        if (entry?.isGame) {
          demoActiveGameRef.current = entry.name;
          demoFrozenRef.current = false;
          setWindows((prev) => {
            const nonGame = prev.filter(
              (w) =>
                !DEMO_SHORTCUTS.some(
                  (s) => s.isGame && s.processName === w.process
                )
            );
            return [
              {
                hwnd: 1001,
                pid: 18420,
                process: entry.processName ?? 'Game',
                title: entry.name,
                icon: entry.icon ?? null,
              },
              ...nonGame,
            ];
          });
          applyDemoTick();
        }
        return;
      }
      await performAction(
        () => new RoomAgentClient(getConfig()).launchShortcut(shortcut.path),
        { refreshWindowsAfter: true }
      );
    },
    [getConfig, performAction]
  );

  const launchGame = useCallback(
    async (game: SteamGame) => {
      if (settingsRef.current.isDemoMode) {
        demoActiveGameRef.current = game.name;
        demoFrozenRef.current = false;
        applyDemoTick();
        return;
      }
      // Picking another game while waking replaces the queued one.
      if (wakeActiveRef.current) {
        pendingGameRef.current = game;
        setWakeGameName(game.name);
        return;
      }
      if (isWakeOnLanSupported) {
        // What the screen shows can be seconds old, so ask before deciding to wake.
        const session = sessionRef.current;
        let asleep = false;
        setBusy(true);
        try {
          await new RoomAgentClient(getConfig()).fetchHealth(2000);
        } catch (err) {
          asleep = err instanceof RoomAgentClientError && err.isConnectivityError;
        }
        if (session !== sessionRef.current) return;
        setBusy(false);
        if (asleep) {
          // The same target as the main Wake button: the first non-default profile.
          const target = findActiveServer(storeRef.current).knownProfiles.find((p) => !p.isDefault);
          startWakeAndSwitch(target?.id ?? null, game);
          return;
        }
      }
      await performAction(
        () => new RoomAgentClient(getConfig()).launchGame(game.id),
        { refreshWindowsAfter: true }
      );
    },
    [applyDemoTick, getConfig, performAction, startWakeAndSwitch]
  );

  // Started once, when the list it is in arrives from the script or the PC.
  const launchPendingRef = useRef(launchGameId);
  useEffect(() => {
    const game = games.find((g) => g.id === launchPendingRef.current);
    if (!game) return;
    launchPendingRef.current = null;
    void launchGame(game);
  }, [games, launchGame]);

  // Once, when the settings naming the PC have loaded.
  const wakePendingRef = useRef(launchWake);
  useEffect(() => {
    const target = wakePendingRef.current;
    if (!target || !settingsLoaded) return;
    wakePendingRef.current = null;
    startWakeAndSwitch(target === '*' ? null : target);
  }, [settingsLoaded, startWakeAndSwitch]);

  const focusWindow = useCallback(
    async (win: OpenWindow) => {
      if (settingsRef.current.isDemoMode) return;
      await performAction(
        () => new RoomAgentClient(getConfig()).focusWindow(win.hwnd),
        { refreshWindowsAfter: true }
      );
    },
    [getConfig, performAction]
  );

  const closeWindow = useCallback(
    async (win: OpenWindow) => {
      if (settingsRef.current.isDemoMode) {
        setWindows((prev) => prev.filter((w) => w.hwnd !== win.hwnd));
        if (win.title === demoActiveGameRef.current) {
          demoActiveGameRef.current = null;
          demoFrozenRef.current = false;
          applyDemoTick();
        }
        return;
      }
      await performAction(async () => {
        await new RoomAgentClient(getConfig()).closeWindow(win.hwnd);
        await sleep(400);
        await fetchWindows();
      });
    },
    [fetchWindows, getConfig, performAction]
  );

  const closeAllWindows = useCallback(async () => {
    if (settingsRef.current.isDemoMode) {
      setWindows([]);
      return;
    }
    await performAction(async () => {
      await new RoomAgentClient(getConfig()).closeAllWindows();
      await sleep(400);
      await fetchWindows();
    });
  }, [fetchWindows, getConfig, performAction]);

  const openTaskView = useCallback(async () => {
    if (settingsRef.current.isDemoMode) return;
    await performAction(
      () => new RoomAgentClient(getConfig()).openTaskView(),
      { refreshWindowsAfter: true }
    );
  }, [getConfig, performAction]);

  // While the PC is unreachable, fall back to what it last reported.
  const knownProfiles = activeServer.knownProfiles;
  const profiles: ProfileSummary[] = useMemo(
    () => health?.profiles ?? knownProfiles,
    [health, knownProfiles]
  );

  const defaultProfileId = health?.defaultProfileId;
  const defaultProfile: ProfileSummary | undefined = useMemo(() => {
    const byId = defaultProfileId
      ? profiles.find(
          (p) => p.id.toLowerCase() === defaultProfileId.toLowerCase()
        )
      : undefined;
    return byId ?? profiles.find((p) => p.isDefault) ?? profiles[0];
  }, [defaultProfileId, profiles]);

  const activeProfileIdRaw = health?.activeProfileId;
  const healthModeRaw = health?.mode;
  const underlyingModeRaw = health?.underlyingMode;
  const activeProfile: ProfileSummary | undefined = useMemo(() => {
    const activeId =
      activeProfileIdRaw ||
      (healthModeRaw && healthModeRaw !== 'streaming'
        ? healthModeRaw
        : underlyingModeRaw) ||
      defaultProfile?.id;
    return (
      profiles.find((p) => p.id.toLowerCase() === activeId?.toLowerCase()) ??
      defaultProfile
    );
  }, [
    activeProfileIdRaw,
    defaultProfile,
    healthModeRaw,
    profiles,
    underlyingModeRaw,
  ]);

  const nonDefaultProfiles = useMemo(
    () =>
      profiles.filter(
        (p) => p.id.toLowerCase() !== defaultProfile?.id.toLowerCase()
      ),
    [defaultProfile, profiles]
  );

  const isStreaming =
    pcOnline && (Boolean(health?.streamingActive) || health?.mode === 'streaming');
  const isNonDefaultActive =
    pcOnline &&
    !isStreaming &&
    activeProfile?.id.toLowerCase() !== defaultProfile?.id.toLowerCase();

  const currentConsoleEnvironmentMode: ConsoleEnvironmentMode = useMemo(() => {
    const raw = health?.consoleEnvironmentMode;
    if (
      raw === 'off' ||
      raw === 'minimize-all' ||
      raw === 'virtual-desktop' ||
      raw === 'xbox'
    ) {
      return raw;
    }
    return 'off';
  }, [health?.consoleEnvironmentMode]);

  const statusChipText = useMemo(() => {
    if (wakeInProgress) return 'Waking…';
    if (!hasCompletedInitialCheck) return 'Checking…';
    if (pcOnline) {
      if (health?.signedOut) return 'Signed Out';
      if (isStreaming) return 'Streaming';
      return activeProfile?.name || health?.activeProfileName || 'Online';
    }
    return 'Asleep';
  }, [
    wakeInProgress,
    hasCompletedInitialCheck,
    pcOnline,
    isStreaming,
    activeProfile?.name,
    health?.activeProfileName,
    health?.signedOut,
  ]);

  const clearError = useCallback(() => setLastError(null), []);
  const dismissServerUpdateAdvisory = useCallback(
    () => setUpdateAdvisoryDismissed(true),
    []
  );

  const serverUpdateAdvisory = useMemo<ServerUpdateAdvisory | null>(() => {
    if (settings.isDemoMode || !pcOnline || updateAdvisoryDismissed) {
      return null;
    }
    const clientVersion = getClientVersion();
    const isPasswordAuthed =
      Boolean(health?.authEnabled) && settings.bearerToken.trim().length > 0;
    if (legacyServerDetected) {
      return {
        clientVersion,
        serverVersion: null,
        canInstallUpdate: false,
        message: clientVersion
          ? `CerberusService on your PC is running an older version and requires an update (client v${clientVersion}).`
          : 'CerberusService on your PC is running an older version and requires an update.',
      };
    }
    if (
      serverVersion &&
      clientVersion &&
      isServerVersionOlder(serverVersion, clientVersion)
    ) {
      const normServer = normalizeVersionString(serverVersion);
      return {
        clientVersion,
        serverVersion: normServer,
        canInstallUpdate: isPasswordAuthed,
        message: `CerberusService on your PC (v${normServer}) is older than this client (v${clientVersion}) and requires an update.`,
      };
    }
    return null;
  }, [
    health?.authEnabled,
    legacyServerDetected,
    pcOnline,
    serverVersion,
    settings.bearerToken,
    settings.isDemoMode,
    updateAdvisoryDismissed,
  ]);

  const reportServerUpdate = useCallback((update: ServerUpdate) => {
    serverUpdatingRef.current = isUpdateInProgress(update);
    setServerUpdate(update);
    if (update.phase === 'succeeded' && update.version) {
      setServerVersion(update.version);
      setLegacyServerDetected(false);
      // Even if the app is still newer, there is nothing more to install now.
      setUpdateAdvisoryDismissed(true);
    }
  }, []);

  const watchServerUpdate = useCallback(
    async (client: RoomAgentClient, fromVersion: string) => {
      const session = sessionRef.current;
      await followServerUpdate({
        fromVersion,
        fetchStatus: () => client.fetchUpdateStatus(3000),
        report: reportServerUpdate,
        stale: () => session !== sessionRef.current,
        sleep,
      });
    },
    [reportServerUpdate]
  );

  const canUpdateServer = Boolean(serverUpdateAdvisory?.canInstallUpdate);
  const outdatedVersion = serverUpdateAdvisory?.serverVersion ?? null;

  const updateServerNow = useCallback(async () => {
    if (!canUpdateServer || !outdatedVersion || serverUpdatingRef.current) {
      return;
    }

    const client = new RoomAgentClient(getConfig());
    const session = sessionRef.current;
    const stale = () => session !== sessionRef.current;
    const fromVersion = outdatedVersion;
    reportServerUpdate({ phase: 'starting', fromVersion });
    setLastError(null);

    try {
      const check = readUpdateStatus(await client.checkForUpdates(15000));
      if (stale()) return;

      if (check.status === 'uptodate') {
        // Nothing can be installed, so asking for an update is no use.
        reportServerUpdate({
          phase: 'failed',
          fromVersion,
          error: 'No newer CerberusService release is published yet.',
        });
        return;
      }
      if (check.status === 'updateavailable') {
        await client.installUpdate(10000);
      } else if (
        check.status !== 'downloading' &&
        check.status !== 'installing'
      ) {
        throw new Error(
          check.error ?? 'Failed to check for CerberusService updates.'
        );
      }
      if (stale()) return;
      reportServerUpdate({ phase: 'downloading', fromVersion, percent: 0 });
      await watchServerUpdate(client, fromVersion);
    } catch (err) {
      if (stale()) return;
      reportServerUpdate({
        phase: 'failed',
        fromVersion,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, [
    canUpdateServer,
    getConfig,
    outdatedVersion,
    reportServerUpdate,
    watchServerUpdate,
  ]);

  // Picks up an update that is already running: the app was reopened, the user
  // switched back to this PC, or another device started it.
  useEffect(() => {
    if (!canUpdateServer || !outdatedVersion) return;
    const client = new RoomAgentClient(getConfig());
    const session = sessionRef.current;
    void client
      .fetchUpdateStatus(3000)
      .then((snap) => {
        const { status } = readUpdateStatus(snap);
        if (session !== sessionRef.current || serverUpdatingRef.current) return;
        if (status !== 'downloading' && status !== 'installing') return;
        reportServerUpdate({ phase: status, fromVersion: outdatedVersion });
        return watchServerUpdate(client, outdatedVersion);
      })
      .catch(() => {});
  }, [
    canUpdateServer,
    getConfig,
    outdatedVersion,
    reportServerUpdate,
    watchServerUpdate,
  ]);

  // A failed or unconfirmed update can still turn out to have worked.
  const shownServerUpdate = useMemo<ServerUpdate | null>(() => {
    const version = normalizeVersionString(serverVersion);
    if (
      (serverUpdate?.phase === 'failed' ||
        serverUpdate?.phase === 'unconfirmed') &&
      version &&
      version !== serverUpdate.fromVersion
    ) {
      return { ...serverUpdate, phase: 'succeeded', version };
    }
    return serverUpdate;
  }, [serverUpdate, serverVersion]);

  useEffect(() => {
    if (shownServerUpdate?.phase !== 'succeeded') return;
    const id = setTimeout(() => {
      setServerUpdate(null);
      setUpdateAdvisoryDismissed(true);
    }, 4000);
    return () => clearTimeout(id);
  }, [shownServerUpdate?.phase]);

  const dismissServerUpdate = useCallback(() => {
    setServerUpdate(null);
    setUpdateAdvisoryDismissed(true);
  }, []);

  const needsHostSetup =
    settingsLoaded &&
    !settings.isDemoMode &&
    settings.pcHost.trim().length === 0;

  /**
   * Asks the current PC to answer now, without the tolerance polling has for a
   * missed reply. Null means the target changed while waiting.
   */
  const testConnection = useCallback(async (): Promise<ConnectionTestResult | null> => {
    if (settingsRef.current.isDemoMode) return { status: 'ok' };
    if (!settingsRef.current.pcHost.trim()) {
      return { status: 'failed', error: 'Enter your PC IP address or hostname.' };
    }

    const session = sessionRef.current;
    let result: ConnectionTestResult = { status: 'ok' };
    try {
      await new RoomAgentClient(getConfig()).fetchHealth(4000);
    } catch (err) {
      const kind = err instanceof RoomAgentClientError ? err.kind : null;
      if (kind === 'unauthorized') {
        result = { status: 'sign_in' };
      } else if (kind === 'password_not_set') {
        result = { status: 'password_not_set' };
      } else {
        result = {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    if (session !== sessionRef.current) return null;
    // Brings the rest of the app, including the sign-in prompt, up to date.
    if (result.status !== 'failed') await refreshStatusInternal();
    return session === sessionRef.current ? result : null;
  }, [getConfig, refreshStatusInternal]);

  const connectHost = useCallback(
    async (
      host: string,
      port: number
    ): Promise<{ ok: boolean; error?: string }> => {
      const trimmedHost = host.trim();
      if (!trimmedHost || !Number.isInteger(port) || port <= 0 || port > 65535) {
        return { ok: false, error: 'Enter a valid PC IP address or hostname and port.' };
      }

      const client = new RoomAgentClient({
        ...getConfig(),
        pcHost: trimmedHost,
        pcPort: port,
        bearerToken: '',
      });

      const session = sessionRef.current;
      try {
        const status = await client.fetchAuthStatus(3500);
        if (session !== sessionRef.current) return { ok: false };
        updateSetting('pcHost', trimmedHost);
        updateSetting('pcPort', port);
        setLastError(null);
        setAuthError(null);
        setPcOnline(true);
        setAuthRequired(status.enabled);
        setPasswordNotSet(!status.enabled);
        return { ok: true };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : String(err);
        return { ok: false, error: message };
      }
    },
    [getConfig, updateSetting]
  );

  const login = useCallback(
    async (password: string): Promise<boolean> => {
      const session = sessionRef.current;
      setAuthSubmitting(true);
      setAuthError(null);
      try {
        const result = await new RoomAgentClient(getConfig()).login(password);
        if (session !== sessionRef.current) return false;
        updateSetting('bearerToken', result.token);
        setAuthRequired(false);
        setPasswordNotSet(false);
        setAuthError(null);
        setLastError(null);
        await refreshNow();
        return true;
      } catch (err) {
        if (session !== sessionRef.current) return false;
        setAuthError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        if (session === sessionRef.current) setAuthSubmitting(false);
      }
    },
    [getConfig, refreshNow, updateSetting]
  );

  const signOut = useCallback(() => {
    updateSetting('bearerToken', '');
    void clearCachedGames(storeRef.current.activeServerId);
    void clearCachedTvs(storeRef.current.activeServerId);
    setHealth(null);
    shortcutsLoadedRef.current = false;
    setShortcuts([]);
    setGames([]);
    setWindows([]);
    void refreshStatus();
  }, [refreshStatus, updateSetting]);

  const value: PCRemoteContextValue = {
    settingsLoaded,
    pcHost: settings.pcHost,
    pcPort: settings.pcPort,
    pcMac: settings.pcMac,
    broadcastIp: settings.broadcastIp,
    bearerToken: settings.bearerToken,
    wakeTimeoutSeconds: settings.wakeTimeoutSeconds,
    isDemoMode: settings.isDemoMode,
    keepDisplayOn: settings.keepDisplayOn,
    broadcastSeconds: settings.broadcastSeconds,
    launchScreen: settings.launchScreen,
    updateSetting,
    servers: store.servers,
    activeServerId: store.activeServerId,
    updateServer,
    selectServer,
    addServer,
    removeServer,
    createBackup,
    restoreBackup,
    pcOnline,
    hasCompletedInitialCheck,
    health,
    shortcuts,
    games,
    windows,
    busy,
    wakeInProgress,
    wakeTargetMode,
    wakeGameName,
    pcLabel: store.isDemoMode ? DEMO_SYSTEM_SPECS.pcName : getServerLabel(activeServer),
    lastError,
    clearError,
    serverUpdateAdvisory,
    dismissServerUpdateAdvisory,
    serverUpdate: shownServerUpdate,
    dismissServerUpdate,
    updateServerNow,
    needsHostSetup,
    authRequired,
    passwordNotSet,
    authError,
    authSubmitting,
    testConnection,
    connectHost,
    login,
    signOut,
    profiles,
    defaultProfile,
    activeProfile,
    nonDefaultProfiles,
    isStreaming,
    isNonDefaultActive,
    currentConsoleEnvironmentMode,
    statusChipText,
    refreshNow,
    refreshStatus,
    switchMode,
    cancelPendingSwitch,
    switchWakeTarget,
    cancelWake,
    wakeOnly,
    wakePC,
    stopStreaming,
    setConsoleEnvironmentMode,
    setOsdMode,
    lockPC,
    fetchTvState,
    sendTvCommand,
    setGameFrozen,
    sleepPC,
    shutdownPC,
    fetchShortcuts,
    launchShortcut,
    fetchGames,
    launchGame,
    fetchWindows,
    focusWindow,
    closeWindow,
    closeAllWindows,
    openTaskView,
  };

  return (
    <PCRemoteContext.Provider value={value}>
      {children}
    </PCRemoteContext.Provider>
  );
}

export function usePCRemote(): PCRemoteContextValue {
  const ctx = useContext(PCRemoteContext);
  if (!ctx) {
    throw new Error('usePCRemote must be used within PCRemoteProvider');
  }
  return ctx;
}
