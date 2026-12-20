import { Platform } from 'react-native';

export type ConsoleEnvironmentMode = 'off' | 'minimize-all' | 'virtual-desktop' | 'xbox';

export const CONSOLE_ENVIRONMENT_MODES: {
  id: ConsoleEnvironmentMode;
  shortLabel: string;
  fullLabel: string;
}[] = [
  { id: 'off', shortLabel: 'Off', fullLabel: 'Off' },
  { id: 'minimize-all', shortLabel: 'Minimized', fullLabel: 'Minimize All' },
  { id: 'virtual-desktop', shortLabel: 'Virtual', fullLabel: 'Virtual Desktop' },
  { id: 'xbox', shortLabel: 'Xbox', fullLabel: 'Xbox Mode' },
];

export type OsdMode = 'off' | 'afterburner' | 'radeon';

export const OSD_MODES: {
  id: OsdMode;
  shortLabel: string;
  fullLabel: string;
}[] = [
  { id: 'off', shortLabel: 'Off', fullLabel: 'Off' },
  { id: 'afterburner', shortLabel: 'Afterburner', fullLabel: 'Afterburner' },
  { id: 'radeon', shortLabel: 'Radeon', fullLabel: 'Radeon' },
];

export interface ProfileSummary {
  id: string;
  name: string;
  isDefault?: boolean;
  available?: boolean;
  consoleEnvironmentMode?: string | null;
}

export interface SystemMetrics {
  cpuName?: string | null;
  cpuPercent?: number | null;
  cpuTempC?: number | null;
  ramName?: string | null;
  ramPercent?: number | null;
  ramUsedGb?: number | null;
  ramTotalGb?: number | null;
  gpuName?: string | null;
  gpuPercent?: number | null;
  gpuTempC?: number | null;
  gpuHotspotTempC?: number | null;
  gpuVramUsedGb?: number | null;
  gpuVramTotalGb?: number | null;
  fps?: number | null;
  frametimeMs?: number | null;
  fpsHistory?: (number | null)[] | null;
  frametimeHistoryMs?: (number | null)[] | null;
  frameAppName?: string | null;
  frameAppIcon?: string | null;
  frameAppHeroUrl?: string | null;
  osdEnabled?: boolean | null;
  osdMode?: OsdMode | null;
  availableOsdModes?: OsdMode[] | null;
}

export interface HealthResponse {
  status?: string | null;
  version?: string | null;
  authEnabled?: boolean | null;
  mode?: string | null;
  underlyingMode?: string | null;
  activeProfileId?: string | null;
  activeProfileName?: string | null;
  defaultProfileId?: string | null;
  /** The PC's Windows computer name. */
  pcName?: string | null;
  pendingProfileId?: string | null;
  pendingSwitchReason?: string | null;
  profiles?: ProfileSummary[] | null;
  streamingActive?: boolean | null;
  streamingDisplay?: string | null;
  streamingReason?: string | null;
  idleSeconds?: number | null;
  locked?: boolean | null;
  signedOut?: boolean | null;
  gameFreezeSupported?: boolean | null;
  frozenGame?: { name: string; heroUrl?: string | null } | null;
  windowsUpdateSupported?: boolean | null;
  broadcastSupported?: boolean | null;
  displays?: DisplaySummary[] | null;
  /** The PC can press TV remote buttons. Absent from older services. */
  tvRemoteSupported?: boolean | null;
  audioDevice?: string | null;
  consoleEnvironmentMode?: string | null;
  wolMac?: string | null;
  wolBroadcastIp?: string | null;
  metrics?: SystemMetrics | null;
}

export interface DisplaySummary {
  id: string;
  name: string;
  connected?: boolean;
  active?: boolean;
  /** The current profile uses it. Absent from older services. */
  inProfile?: boolean;
  /** Cerberus can control its power, volume and input over the network. */
  controllable?: boolean;
}

export interface TvState {
  on: boolean;
  volume?: number | null;
  muted?: boolean | null;
}

export type TvCommand =
  | { action: 'power'; on: boolean }
  | { action: 'mute'; muted: boolean }
  | { action: 'volume'; direction: 'up' | 'down' }
  | { action: 'input' }
  | { action: 'button'; button: TvButtonName };

export type TvButtonName =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'ok'
  | 'back'
  | 'home'
  | 'exit'
  | 'settings'
  | 'info'
  | 'channelup'
  | 'channeldown'
  | 'play'
  | 'pause'
  | 'stop'
  | 'rewind'
  | 'fastforward'
  | `${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

export interface WindowsUpdateStatus {
  state: 'idle' | 'checking' | 'downloading' | 'installing';
  updates: { id: string; title: string; sizeMb: number }[];
  current: number;
  total: number;
  rebootRequired: boolean;
  lastCheckedUtc?: string | null;
  message?: string | null;
  error?: string | null;
}

export interface DesktopShortcut {
  name: string;
  path: string;
  extension?: string | null;
  source?: string | null;
  icon?: string | null;
}

export interface SteamGame {
  /** Steam's game id, a string because non-Steam ids do not fit a number. */
  id: string;
  name: string;
  /** Unix seconds, or 0 if never played. */
  lastPlayed: number;
  nonSteam?: boolean;
  /** Relative to the server, and needs the same sign-in as the API. */
  artUrl?: string | null;
}

export interface GamesResponse {
  games?: SteamGame[] | null;
}

export interface OpenWindow {
  hwnd: number;
  pid?: number | null;
  process?: string | null;
  title?: string | null;
  icon?: string | null;
}

export interface ShortcutsResponse {
  shortcuts?: DesktopShortcut[] | null;
}

export interface WindowsResponse {
  windows?: OpenWindow[] | null;
}

export interface OsdResponse {
  status?: string | null;
  osdEnabled?: boolean | null;
  osdMode?: OsdMode | null;
}

export interface UpdateStatusResponse {
  status?: string | null;
  Status?: string | null;
  currentVersion?: string | null;
  CurrentVersion?: string | null;
  downloadProgressPercent?: number | null;
  DownloadProgressPercent?: number | null;
  errorMessage?: string | null;
  ErrorMessage?: string | null;
}

export interface ApiErrorResponse {
  error?: string | null;
}

export interface PCConnectionConfig {
  pcHost: string;
  pcPort: number;
  pcMac: string;
  broadcastIp: string;
  bearerToken: string;
  wakeTimeoutSeconds: number;
}

export function getBaseUrl(config: PCConnectionConfig): string | null {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const win = window as Window & { __PC_HOSTED__?: boolean };
    const loc = window.location;
    if (win.__PC_HOSTED__ && loc?.origin) {
      const locPort = Number(loc.port) || (loc.protocol === 'https:' ? 443 : 80);
      if (
        config.pcHost.trim() === loc.hostname &&
        config.pcPort === locPort
      ) {
        return loc.origin;
      }
    }
  }

  const trimmedHost = config.pcHost.trim();
  if (!trimmedHost || config.pcPort <= 0 || config.pcPort > 65535) {
    return null;
  }
  return `http://${trimmedHost}:${config.pcPort}`;
}

export function getWsBaseUrl(config: PCConnectionConfig): string | null {
  const baseUrl = getBaseUrl(config);
  if (!baseUrl) return null;
  if (baseUrl.startsWith('https://')) {
    return `wss://${baseUrl.slice('https://'.length)}`;
  }
  if (baseUrl.startsWith('http://')) {
    return `ws://${baseUrl.slice('http://'.length)}`;
  }
  return baseUrl;
}

export function normalizeHostInput(
  rawHost: string,
  fallbackPort: number
): { host: string; port: number } {
  let cleaned = rawHost.trim();
  let port = fallbackPort;

  cleaned = cleaned.replace(/^https?:\/\//i, '');
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx !== -1) {
    cleaned = cleaned.slice(0, slashIdx);
  }

  const colonIdx = cleaned.lastIndexOf(':');
  if (colonIdx > 0 && !cleaned.includes(']')) {
    const maybePort = Number(cleaned.slice(colonIdx + 1));
    if (Number.isInteger(maybePort) && maybePort > 0 && maybePort <= 65535) {
      port = maybePort;
      cleaned = cleaned.slice(0, colonIdx);
    }
  }

  return { host: cleaned.trim(), port };
}
