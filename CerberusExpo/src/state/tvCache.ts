import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DisplaySummary, HealthResponse } from '../api/models';

/** A TV a PC can control, remembered so it stays listed while the PC is off. */
export interface KnownTv {
  id: string;
  name: string;
}

const key = (serverId: string) => `tvs.${serverId}`;

export function controllableTvs(displays: DisplaySummary[]): KnownTv[] {
  return displays.filter((d) => d.controllable).map(({ id, name }) => ({ id, name }));
}

export async function loadCachedTvs(serverId: string): Promise<KnownTv[]> {
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(key(serverId))) ?? '[]');
    return Array.isArray(parsed)
      ? (parsed as KnownTv[]).filter(
          (t) => typeof t?.id === 'string' && typeof t.name === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

export async function cacheTvs(serverId: string, tvs: KnownTv[]): Promise<void> {
  try {
    await AsyncStorage.setItem(key(serverId), JSON.stringify(tvs));
  } catch {
    // The list is read again from the PC when it is next reachable.
  }
}

export async function clearCachedTvs(serverId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key(serverId));
  } catch {
    // Nothing to remove.
  }
}

/**
 * The TVs of a PC that is answering. A signed-out PC cannot list them, so the
 * last list it gave is used then.
 */
export function useTvs(serverId: string, health: HealthResponse | null): KnownTv[] {
  const listed =
    health?.displays && !health.signedOut
      ? JSON.stringify(controllableTvs(health.displays))
      : null;
  const [saved, setSaved] = useState<{ serverId: string; tvs: KnownTv[] }>();

  useEffect(() => {
    if (listed !== null) {
      void cacheTvs(serverId, JSON.parse(listed) as KnownTv[]);
      return;
    }
    let stale = false;
    void loadCachedTvs(serverId).then((tvs) => {
      if (!stale) setSaved({ serverId, tvs });
    });
    return () => {
      stale = true;
    };
  }, [serverId, listed]);

  const online = Boolean(health);
  return useMemo(() => {
    if (!online) return [];
    if (listed !== null) return JSON.parse(listed) as KnownTv[];
    return saved?.serverId === serverId ? saved.tvs : [];
  }, [online, listed, saved, serverId]);
}
