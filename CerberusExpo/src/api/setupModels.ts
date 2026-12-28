// The PC's saved settings as /api/config sends them. Fields the setup screen does not
// show are carried through untouched.
export interface PcProfile {
  Id: string;
  Name: string;
  IsDefault: boolean;
  /** Absent from older services. */
  Disabled?: boolean;
  Monitor: string;
  Audio: string;
  Width: number;
  Height: number;
  RefreshRate: number;
  Hdr: boolean | null;
  HueSync?: boolean;
  PowerOffDisplayOnExit: boolean;
  ConsoleEnvironmentMode: string;
  CloseApps: string[];
  Integrations: Record<string, Record<string, unknown>>;
}

export interface PcDisplayControl {
  Id: string;
  Name: string;
  Control: string;
  Host: string;
  MacAddress: string;
  ClientKey: string;
  Input: string;
}

export interface PcConfig {
  Port: number;
  Profiles: PcProfile[];
  Displays: PcDisplayControl[];
  /** A lighting provider's id or "none", by display name. Absent from older services. */
  DisplayLighting?: Record<string, string>;
  ControllerTriggerProfileId: string;
  XboxReceiverTriggerEnabled: boolean;
  DisplaySettleDelayMs: number;
  RunIntegrationsOnConsoleEnvironmentSwitch: boolean;
  StreamingConsoleEnvironmentMode: string;
  StreamingAutoDetectEnabled: boolean;
  StreamingRevertConsoleEnvironmentOnEnd: boolean;
  WakeGuardSeconds: number;
  IdleRevertMinutes: number;
  IdleSleepAfterRevert: boolean;
  SteamPath: string;
  SteamCloseMode: string;
  UpdateChannel: string;
  CheckForUpdatesOnStartup: boolean;
  ShortcutsDirectory: string;
  [other: string]: unknown;
}

export type Gamescope = 'system' | 'punktfunk';

export interface SetupOptions {
  platform: 'windows' | 'linux';
  displays: {
    name: string;
    connected: boolean;
    active: boolean;
    /** Width, height and refresh rate. */
    modes: [number, number, number][];
  }[];
  audioDevices: string[];
  apps: string[];
  /** Null or absent where there is nothing to choose. */
  gamescope?: { current: Gamescope; streamScreenReady: boolean } | null;
  /** Null or absent where the PC cannot run one. */
  nestedDesktop?: { installed: boolean } | null;
  /** Absent from older services. */
  lighting?: {
    id: string;
    name: string;
    /** Used by displays with no lighting chosen. */
    isDefault: boolean;
    /** Null for a provider that needs no pairing. */
    connected: boolean | null;
  }[];
}

export interface TvPairing {
  clientKey: string;
  macAddress: string;
  inputs: { id: string; label: string }[];
}
