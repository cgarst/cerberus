import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { HealthResponse, WindowsUpdateStatus } from '../api/models';
import {
  RoomAgentClient,
  RoomAgentClientError,
  SIGNED_OUT_ERROR,
} from '../api/roomAgentClient';
import { sendWakeOnLanPacket } from '../utils/wakeOnLan';
import { ServerProfile } from './storage';
import { cacheTvs, controllableTvs, KnownTv, loadCachedTvs } from './tvCache';
import { usePCRemote } from './usePCRemote';

export type GroupAction =
  | 'wake'
  | 'lock'
  | 'sleep'
  | 'shutdown'
  | 'checkUpdates'
  | 'installUpdates'
  | 'restart'
  | 'broadcast';

export interface PCStatus {
  connection: 'checking' | 'online' | 'offline' | 'signin' | 'error';
  health: HealthResponse | null;
  /** Null when the PC has not reported yet. */
  update: WindowsUpdateStatus | null;
  /** When to give up on a wake in progress. */
  wakeDeadline: number | null;
  sending: boolean;
  notice: string | null;
  error: string | null;
}

export interface Broadcast {
  message: string;
  seconds: number;
}

const INITIAL: PCStatus = {
  connection: 'checking',
  health: null,
  update: null,
  wakeDeadline: null,
  sending: false,
  notice: null,
  error: null,
};

const SENT: Record<GroupAction, string> = {
  wake: 'Wake packet sent',
  lock: 'Lock sent',
  sleep: 'Sleep sent',
  shutdown: 'Shutdown sent',
  checkUpdates: 'Update check started',
  installUpdates: 'Update install started',
  restart: 'Restart sent',
  broadcast: 'Broadcast sent',
};

export function canRun(
  action: GroupAction,
  server: ServerProfile,
  pc: PCStatus
): boolean {
  if (pc.sending) return false;
  if (action === 'wake') {
    return (
      pc.connection === 'offline' &&
      !pc.wakeDeadline &&
      server.pcMac.trim().length > 0
    );
  }
  if (pc.connection !== 'online') return false;
  const updating = pc.update?.state === 'installing';
  switch (action) {
    case 'broadcast':
      return Boolean(pc.health?.broadcastSupported) && !pc.health?.locked;
    case 'lock':
      return pc.health?.locked === false;
    case 'sleep':
    case 'shutdown':
      return !updating;
    case 'checkUpdates':
      return pc.update?.state === 'idle';
    case 'installUpdates':
      return pc.update?.state === 'idle' && pc.update.updates.length > 0;
    case 'restart':
      return Boolean(pc.update) && !updating;
  }
}

function send(
  action: GroupAction,
  server: ServerProfile,
  broadcast: Broadcast
): Promise<void> {
  if (action === 'wake') {
    return sendWakeOnLanPacket(server.pcMac, server.broadcastIp);
  }
  const client = new RoomAgentClient(server);
  switch (action) {
    case 'lock':
      return client.lockPC();
    case 'sleep':
      return client.sleepPC();
    case 'shutdown':
      return client.shutdownPC();
    case 'checkUpdates':
      return client.checkWindowsUpdate();
    case 'installUpdates':
      return client.installWindowsUpdates();
    case 'restart':
      return client.restartPC();
    case 'broadcast':
      return client.broadcast(broadcast.message, broadcast.seconds);
  }
}

/** Watches every configured PC while the screen is focused, and controls them. */
export function useGroupPCs() {
  const { servers: allServers, updateServer } = usePCRemote();
  const servers = useMemo(
    () => allServers.filter((s) => s.pcHost.trim().length > 0),
    [allServers]
  );

  const [statuses, setStatuses] = useState<Record<string, PCStatus>>({});
  const statusesRef = useRef(statuses);
  const pollingRef = useRef(new Set<string>());
  const failuresRef = useRef(new Map<string, number>());

  const [tvs, setTvs] = useState<Record<string, KnownTv[]>>({});
  const savedTvsRef = useRef(new Map<string, string>());
  useEffect(() => {
    servers.forEach(async ({ id }) => {
      const cached = await loadCachedTvs(id);
      // A PC that has already answered knows better than the cache.
      setTvs((prev) => (prev[id] ? prev : { ...prev, [id]: cached }));
    });
  }, [servers]);

  const getStatus = useCallback(
    (id: string): PCStatus => statuses[id] ?? INITIAL,
    [statuses]
  );

  const patch = useCallback((id: string, change: Partial<PCStatus>) => {
    const current = statusesRef.current;
    statusesRef.current = {
      ...current,
      [id]: { ...(current[id] ?? INITIAL), ...change },
    };
    setStatuses(statusesRef.current);
  }, []);

  const poll = useCallback(
    async (server: ServerProfile) => {
      const { id } = server;
      if (pollingRef.current.has(id)) return;
      pollingRef.current.add(id);
      const client = new RoomAgentClient(server);
      try {
        const health = await client.fetchHealth(2500);
        failuresRef.current.set(id, 0);
        const woke = statusesRef.current[id]?.wakeDeadline;
        patch(id, {
          connection: 'online',
          health,
          wakeDeadline: null,
          ...(woke ? { notice: null } : null),
          // A request refused before anyone signed in no longer applies.
          ...(!health.signedOut && statusesRef.current[id]?.error === SIGNED_OUT_ERROR
            ? { error: null }
            : null),
        });

        // A signed-out PC cannot say which TVs it has.
        if (health.displays && !health.signedOut) {
          const found = controllableTvs(health.displays);
          const serialized = JSON.stringify(found);
          if (savedTvsRef.current.get(id) !== serialized) {
            savedTvsRef.current.set(id, serialized);
            setTvs((prev) => ({ ...prev, [id]: found }));
            void cacheTvs(id, found);
          }
        }

        const mac = health.wolMac?.trim();
        if (mac && !server.pcMac.trim()) updateServer(id, 'pcMac', mac);
        const broadcast = health.wolBroadcastIp?.trim();
        if (broadcast && server.broadcastIp === '255.255.255.255') {
          updateServer(id, 'broadcastIp', broadcast);
        }

        let update: WindowsUpdateStatus | null = null;
        if (health.windowsUpdateSupported) {
          try {
            update = await client.fetchWindowsUpdate();
          } catch {
            update = statusesRef.current[id]?.update ?? null;
          }
        }
        // "Update ... started" is out of date once the PC is idle again.
        const notice = statusesRef.current[id]?.notice;
        const finished =
          update?.state === 'idle' &&
          (notice === SENT.checkUpdates || notice === SENT.installUpdates);
        patch(id, { update, ...(finished ? { notice: null } : null) });
      } catch (err) {
        const kind = err instanceof RoomAgentClientError ? err.kind : null;
        if (kind && kind !== 'unreachable') {
          // Something answered, so the PC is awake.
          failuresRef.current.set(id, 0);
          patch(id, {
            connection: kind === 'unauthorized' ? 'signin' : 'error',
            health: null,
            update: null,
            wakeDeadline: null,
            ...(kind === 'unauthorized'
              ? null
              : { error: (err as Error).message }),
          });
          return;
        }
        // Allow one dropped request before calling an online PC offline.
        const failures = (failuresRef.current.get(id) ?? 0) + 1;
        failuresRef.current.set(id, failures);
        const current = statusesRef.current[id] ?? INITIAL;
        if (current.connection === 'online' && failures < 2) return;
        const timedOut =
          current.wakeDeadline !== null && Date.now() > current.wakeDeadline;
        patch(id, {
          connection: 'offline',
          health: null,
          update: null,
          ...(timedOut
            ? {
                wakeDeadline: null,
                notice: null,
                error: 'Timed out waiting for PC to wake up.',
              }
            : null),
        });
      } finally {
        pollingRef.current.delete(id);
      }
    },
    [patch, updateServer]
  );

  const refresh = useCallback(() => {
    servers.forEach((server) => void poll(server));
  }, [poll, servers]);

  useFocusEffect(
    useCallback(() => {
      refresh();
      const timer = setInterval(refresh, 3000);
      return () => clearInterval(timer);
    }, [refresh])
  );

  /** Runs an action on each of the given PCs that can currently take it. */
  const run = useCallback(
    (
      action: GroupAction,
      ids: string[],
      broadcast: Broadcast = { message: '', seconds: 0 }
    ) => {
      servers
        .filter((server) => ids.includes(server.id))
        .forEach(async (server) => {
          const { id } = server;
          if (!canRun(action, server, statusesRef.current[id] ?? INITIAL)) {
            return;
          }
          patch(id, { sending: true, notice: null, error: null });
          try {
            await send(action, server, broadcast);
            patch(id, {
              sending: false,
              notice: SENT[action],
              ...(action === 'wake'
                ? {
                    wakeDeadline:
                      Date.now() +
                      Math.max(10, server.wakeTimeoutSeconds) * 1000,
                  }
                : null),
            });
          } catch (err) {
            patch(id, {
              sending: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          void poll(server);
        });
    },
    [patch, poll, servers]
  );

  return { servers, getStatus, run, tvs };
}
