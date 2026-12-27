import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { PCConnectionConfig, ProfileSummary } from '../api/models';

const SERVERS_KEY = 'servers';
const DEMO_MODE_KEY = 'demo_mode';
const KEEP_DISPLAY_ON_KEY = 'keep_display_on';
const BROADCAST_SECONDS_KEY = 'broadcast_seconds';
const DEFAULT_BROADCAST_SECONDS = 10;
const LAUNCH_SCREEN_KEY = 'launch_screen';
const SHOW_POWER_KEY = 'show_power';

/** Single-server keys written by earlier versions, migrated on first load. */
const LEGACY_KEYS = {
  pcHost: 'pc_host',
  pcPort: 'pc_port',
  pcMac: 'pc_mac',
  broadcastIp: 'broadcast_ip',
  bearerToken: 'bearer_token',
  wakeTimeoutSeconds: 'wake_timeout_seconds',
} as const;

/** What the app shows when it starts, if there are several PCs. */
export type LaunchScreen = 'last-pc' | 'manage-pcs';

export interface ServerProfile extends PCConnectionConfig {
  id: string;
  /** Optional label; the host is shown when empty. */
  name: string;
  /** Profiles the PC last reported, for use while it is unreachable. */
  knownProfiles: ProfileSummary[];
  /** The Windows computer name the PC last reported. */
  pcName: string;
  /** The profile picked to wake into. Empty until one is picked. */
  wakeProfileId: string;
}

export interface ServerStore {
  servers: ServerProfile[];
  activeServerId: string;
}

export interface PersistedSettings extends PCConnectionConfig {
  isDemoMode: boolean;
  keepDisplayOn: boolean;
  /** How long a broadcast stays on screen. */
  broadcastSeconds: number;
  launchScreen: LaunchScreen;
  /** Restart and Shut Down on the home screen. */
  showPower: boolean;
}

export interface LoadedSettings extends ServerStore {
  isDemoMode: boolean;
  keepDisplayOn: boolean;
  /** How long a broadcast stays on screen. */
  broadcastSeconds: number;
  launchScreen: LaunchScreen;
  /** Restart and Shut Down on the home screen. */
  showPower: boolean;
}

export function getServerLabel(server: ServerProfile): string {
  return server.name.trim() || server.pcName.trim() || server.pcHost.trim() || 'New Server';
}

export function isBroadcastSeconds(value: number): boolean {
  return Number.isInteger(value) && value >= 3 && value <= 300;
}

function parseBroadcastSeconds(raw: string | null): number {
  const value = Number(raw);
  return isBroadcastSeconds(value) ? value : DEFAULT_BROADCAST_SECONDS;
}

export function parseLaunchScreen(raw: unknown): LaunchScreen {
  return raw === 'manage-pcs' ? 'manage-pcs' : 'last-pc';
}

export function createServer(id?: string): ServerProfile {
  return {
    id:
      id ??
      `server-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    pcHost: '',
    pcPort: 8090,
    pcMac: '',
    broadcastIp: '255.255.255.255',
    bearerToken: '',
    wakeTimeoutSeconds: 90,
    knownProfiles: [],
    pcName: '',
    wakeProfileId: '',
  };
}

export function isDemoQueryEnabled(): boolean {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const val = params.get('demo');
      return val === '1' || val === 'true';
    } catch {
      return false;
    }
  }
  return false;
}

export function isDemoStreamingEnabled(): boolean {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const val = params.get('streaming');
      return val === '1' || val === 'true';
    } catch {
      return false;
    }
  }
  return false;
}

export function getDemoInitialMode(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const val = params.get('mode')?.trim();
      if (val) return val;
    } catch {
      // Ignore invalid URL
    }
  }
  return 'living-room';
}

export function isDemoIdleEnabled(): boolean {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const val = params.get('idle');
      return val === '1' || val === 'true';
    } catch {
      return false;
    }
  }
  return false;
}

/** The first server. On web it points at whatever host is serving the page. */
function getDefaultServer(): ServerProfile {
  const server = createServer('default');

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const loc = window.location;
    if (loc?.hostname) {
      server.pcHost = loc.hostname;
      if (loc.port) {
        const parsed = Number(loc.port);
        if (Number.isFinite(parsed) && parsed > 0) {
          server.pcPort = parsed;
        }
      } else if (loc.protocol === 'https:') {
        server.pcPort = 443;
      } else if (loc.protocol === 'http:') {
        server.pcPort = 80;
      }
    }
  }

  return server;
}

export function getDefaultSettings(): LoadedSettings {
  const server = getDefaultServer();
  return {
    servers: [server],
    activeServerId: server.id,
    isDemoMode: isDemoQueryEnabled(),
    keepDisplayOn: false,
    broadcastSeconds: DEFAULT_BROADCAST_SECONDS,
    launchScreen: 'last-pc',
    showPower: true,
  };
}

/** Builds a valid server from untrusted stored values. */
export function parseServer(raw: unknown, fallback: ServerProfile): ServerProfile {
  const value = (raw ?? {}) as Partial<Record<keyof ServerProfile, unknown>>;
  const text = (v: unknown, other: string) => (typeof v === 'string' ? v : other);
  const port = Number(value.pcPort);
  const timeout = Number(value.wakeTimeoutSeconds);

  return {
    id: text(value.id, '') || fallback.id,
    name: text(value.name, fallback.name),
    pcHost: text(value.pcHost, fallback.pcHost),
    pcPort:
      Number.isInteger(port) && port > 0 && port <= 65535
        ? port
        : fallback.pcPort,
    pcMac: text(value.pcMac, fallback.pcMac),
    broadcastIp: text(value.broadcastIp, fallback.broadcastIp),
    bearerToken: text(value.bearerToken, fallback.bearerToken),
    wakeTimeoutSeconds:
      Number.isFinite(timeout) && timeout >= 5 && timeout <= 180
        ? timeout
        : fallback.wakeTimeoutSeconds,
    knownProfiles: Array.isArray(value.knownProfiles)
      ? (value.knownProfiles as Partial<ProfileSummary>[]).filter(
          (p): p is ProfileSummary =>
            typeof p?.id === 'string' && typeof p.name === 'string'
        )
      : fallback.knownProfiles,
    pcName: text(value.pcName, fallback.pcName),
    wakeProfileId: text(value.wakeProfileId, fallback.wakeProfileId),
  };
}

function parseServerStore(json: string): ServerStore | null {
  try {
    const parsed = JSON.parse(json) as Partial<ServerStore>;
    if (!Array.isArray(parsed.servers) || parsed.servers.length === 0) {
      return null;
    }
    const servers = parsed.servers.map((raw) => parseServer(raw, createServer()));
    const active = servers.find((s) => s.id === parsed.activeServerId);
    return { servers, activeServerId: (active ?? servers[0]).id };
  } catch {
    return null;
  }
}

async function migrateLegacySettings(): Promise<ServerStore> {
  const defaults = getDefaultServer();
  const entries = await AsyncStorage.multiGet(Object.values(LEGACY_KEYS));
  const map = new Map(entries);
  const savedHost = map.get(LEGACY_KEYS.pcHost);

  const server = parseServer(
    {
      pcHost: savedHost?.trim() ? savedHost : undefined,
      pcPort: map.get(LEGACY_KEYS.pcPort),
      pcMac: map.get(LEGACY_KEYS.pcMac),
      broadcastIp: map.get(LEGACY_KEYS.broadcastIp),
      bearerToken: map.get(LEGACY_KEYS.bearerToken),
      wakeTimeoutSeconds: map.get(LEGACY_KEYS.wakeTimeoutSeconds),
    },
    defaults
  );
  const store = { servers: [server], activeServerId: server.id };

  if (entries.some(([, value]) => value !== null)) {
    await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify(store));
    // Don't leave a second copy of the access token behind.
    await AsyncStorage.multiRemove(Object.values(LEGACY_KEYS));
  }
  return store;
}

export async function loadSettings(): Promise<LoadedSettings> {
  try {
    const [
      savedServers,
      savedDemo,
      savedKeepDisplayOn,
      savedBroadcastSeconds,
      savedLaunchScreen,
      savedShowPower,
    ] = await Promise.all([
      AsyncStorage.getItem(SERVERS_KEY),
      AsyncStorage.getItem(DEMO_MODE_KEY),
      AsyncStorage.getItem(KEEP_DISPLAY_ON_KEY),
      AsyncStorage.getItem(BROADCAST_SECONDS_KEY),
      AsyncStorage.getItem(LAUNCH_SCREEN_KEY),
      AsyncStorage.getItem(SHOW_POWER_KEY),
    ]);
    const store =
      (savedServers ? parseServerStore(savedServers) : null) ??
      (await migrateLegacySettings());

    return {
      ...store,
      isDemoMode: isDemoQueryEnabled() || savedDemo === 'true',
      keepDisplayOn: savedKeepDisplayOn === 'true',
      broadcastSeconds: parseBroadcastSeconds(savedBroadcastSeconds),
      launchScreen: parseLaunchScreen(savedLaunchScreen),
      showPower: savedShowPower !== 'false',
    };
  } catch {
    return getDefaultSettings();
  }
}

export async function saveServers(store: ServerStore): Promise<void> {
  try {
    await AsyncStorage.setItem(
      SERVERS_KEY,
      JSON.stringify({
        servers: store.servers,
        activeServerId: store.activeServerId,
      })
    );
  } catch {
    // Ignore storage write errors
  }
}

export async function saveKeepDisplayOn(value: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(KEEP_DISPLAY_ON_KEY, String(value));
  } catch {
    // Ignore storage write errors
  }
}

export async function saveBroadcastSeconds(value: number): Promise<void> {
  try {
    await AsyncStorage.setItem(BROADCAST_SECONDS_KEY, String(value));
  } catch {
    // Ignore storage write errors
  }
}

export async function saveLaunchScreen(value: LaunchScreen): Promise<void> {
  try {
    await AsyncStorage.setItem(LAUNCH_SCREEN_KEY, value);
  } catch {
    // Ignore storage write errors
  }
}

export async function saveDemoMode(value: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(DEMO_MODE_KEY, String(value));
  } catch {
    // Ignore storage write errors
  }
}

export async function saveShowPower(value: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(SHOW_POWER_KEY, String(value));
  } catch {
    // Ignore storage write errors
  }
}

/** What waking switches to: the picked profile, or the first non-default one. */
export function pickedWakeProfile(
  server: ServerProfile,
  profiles: ProfileSummary[]
): ProfileSummary | undefined {
  const picked = server.wakeProfileId.toLowerCase();
  return (
    profiles.find((p) => p.id.toLowerCase() === picked) ??
    profiles.find((p) => !p.isDefault)
  );
}
