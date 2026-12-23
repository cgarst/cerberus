import { useEffect, useState } from 'react';
import { controllableTvs, cacheTvs, KnownTv, loadCachedTvs } from './tvCache';
import { usePCRemote } from './usePCRemote';

/** The active PC's TVs, remembered so they stay listed while it can't say. */
export function useActiveTvs(): KnownTv[] {
  const { activeServerId, health, pcOnline, isDemoMode } = usePCRemote();
  const [cached, setCached] = useState<{ id: string; tvs: KnownTv[] } | null>(null);
  // A signed-out PC cannot say which TVs it has.
  const live =
    pcOnline && health?.displays && !health.signedOut
      ? JSON.stringify(controllableTvs(health.displays))
      : null;

  useEffect(() => {
    // The demo has no TV to reach.
    if (isDemoMode || !activeServerId) return;
    if (live) void cacheTvs(activeServerId, JSON.parse(live) as KnownTv[]);
    let cancelled = false;
    void (live ? Promise.resolve(JSON.parse(live) as KnownTv[]) : loadCachedTvs(activeServerId)).then(
      (tvs) => {
        if (!cancelled) setCached({ id: activeServerId, tvs });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [activeServerId, isDemoMode, live]);

  return !isDemoMode && cached?.id === activeServerId ? cached.tvs : [];
}
