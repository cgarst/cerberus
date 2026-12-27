import {
  createServer,
  isBroadcastSeconds,
  LaunchScreen,
  LoadedSettings,
  parseLaunchScreen,
  parseServer,
  ServerProfile,
} from './storage';

const BACKUP_TYPE = 'cerberus-client-backup';
const BACKUP_VERSION = 1;

/** A parsed backup. Its servers have new ids and no access tokens. */
export interface ConfigBackup {
  servers: ServerProfile[];
  activeServerId: string;
  keepDisplayOn: boolean;
  /** Absent in backups made before broadcasts. */
  broadcastSeconds?: number;
  /** Absent in backups made before the setting. */
  launchScreen?: LaunchScreen;
  /** Absent in backups made before the setting. */
  showPower?: boolean;
}

/**
 * Serializes the configuration. Server fields are listed one by one so that
 * access tokens, and any secret added later, stay out of the file.
 */
export function serializeBackup(settings: LoadedSettings): string {
  return JSON.stringify(
    {
      type: BACKUP_TYPE,
      version: BACKUP_VERSION,
      keepDisplayOn: settings.keepDisplayOn,
      broadcastSeconds: settings.broadcastSeconds,
      launchScreen: settings.launchScreen,
      showPower: settings.showPower,
      activeServer: Math.max(
        0,
        settings.servers.findIndex((s) => s.id === settings.activeServerId)
      ),
      servers: settings.servers.map((s) => ({
        name: s.name,
        pcHost: s.pcHost,
        pcPort: s.pcPort,
        pcMac: s.pcMac,
        broadcastIp: s.broadcastIp,
        wakeTimeoutSeconds: s.wakeTimeoutSeconds,
        knownProfiles: s.knownProfiles,
        pcName: s.pcName,
        wakeProfileId: s.wakeProfileId,
      })),
    },
    null,
    2
  );
}

/** Throws an Error with a message for the user if the file can't be used. */
export function parseBackup(json: string): ConfigBackup {
  let data: any;
  try {
    data = JSON.parse(json);
  } catch {
    data = null;
  }
  if (
    data?.type !== BACKUP_TYPE ||
    !Array.isArray(data.servers) ||
    data.servers.length === 0
  ) {
    throw new Error('This file is not a Cerberus backup.');
  }
  if (data.version !== BACKUP_VERSION) {
    throw new Error(
      'This backup was made by a different version of Cerberus. Update the app and try again.'
    );
  }

  const servers: ServerProfile[] = data.servers.map((raw: unknown) => {
    const fallback = createServer();
    return {
      ...parseServer(raw, fallback),
      id: fallback.id,
      bearerToken: '',
    };
  });

  return {
    servers,
    activeServerId: (servers[data.activeServer] ?? servers[0]).id,
    keepDisplayOn: data.keepDisplayOn === true,
    showPower: typeof data.showPower === 'boolean' ? data.showPower : undefined,
    broadcastSeconds: isBroadcastSeconds(data.broadcastSeconds)
      ? data.broadcastSeconds
      : undefined,
    launchScreen:
      data.launchScreen === undefined
        ? undefined
        : parseLaunchScreen(data.launchScreen),
  };
}

/**
 * Keeps this device's sign-ins for servers the backup has at the same address.
 * A token is never carried to a different host or port.
 */
export function keepSignIns(
  restored: ServerProfile[],
  current: ServerProfile[]
): ServerProfile[] {
  const address = (s: ServerProfile) =>
    `${s.pcHost.trim().toLowerCase()}:${s.pcPort}`;
  return restored.map((server) => {
    const match = current.find(
      (s) => s.bearerToken && address(s) === address(server)
    );
    return match ? { ...server, bearerToken: match.bearerToken } : server;
  });
}
