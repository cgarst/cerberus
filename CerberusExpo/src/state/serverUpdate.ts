import type { UpdateStatusResponse } from '../api/models';
import { normalizeVersionString } from '../utils/version';

export type ServerUpdatePhase =
  | 'starting'
  | 'downloading'
  | 'installing'
  | 'succeeded'
  | 'failed'
  | 'unconfirmed';

export interface ServerUpdate {
  phase: ServerUpdatePhase;
  /** Version the server ran before the update. */
  fromVersion: string;
  /** New version once the server reports it. */
  version?: string;
  percent?: number;
  error?: string;
}

/** Longest wait without download progress or a confirmed new version. */
export const UPDATE_CONFIRM_TIMEOUT_MS = 3 * 60 * 1000;

export function isUpdateInProgress(update: ServerUpdate | null): boolean {
  return (
    update?.phase === 'starting' ||
    update?.phase === 'downloading' ||
    update?.phase === 'installing'
  );
}

export function readUpdateStatus(snap: UpdateStatusResponse) {
  return {
    status: (snap.Status ?? snap.status ?? '').toLowerCase(),
    version: normalizeVersionString(snap.CurrentVersion ?? snap.currentVersion),
    percent: snap.DownloadProgressPercent ?? snap.downloadProgressPercent ?? 0,
    error: snap.ErrorMessage ?? snap.errorMessage ?? undefined,
  };
}

/**
 * Watches a running update until the server reports a new version, reports an
 * error, or stops making progress. Lost connections are expected while the
 * server restarts. Returns early, without a result, once `stale` is true.
 */
export async function followServerUpdate({
  fromVersion,
  fetchStatus,
  report,
  stale,
  sleep,
  now = Date.now,
}: {
  fromVersion: string;
  fetchStatus: () => Promise<UpdateStatusResponse>;
  report: (update: ServerUpdate) => void;
  stale: () => boolean;
  sleep: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<void> {
  let deadline = now() + UPDATE_CONFIRM_TIMEOUT_MS;
  let lastPercent = -1;

  for (;;) {
    await sleep(1500);
    if (stale()) return;

    // Polled before the deadline test: time passes while the app is suspended.
    let snap: ReturnType<typeof readUpdateStatus> | null = null;
    try {
      snap = readUpdateStatus(await fetchStatus());
    } catch {
      snap = null;
    }
    if (stale()) return;

    if (snap?.version && snap.version !== fromVersion) {
      report({ phase: 'succeeded', fromVersion, version: snap.version });
      return;
    }
    if (snap?.status === 'error') {
      report({
        phase: 'failed',
        fromVersion,
        error: snap.error ?? 'The server update failed.',
      });
      return;
    }
    if (snap?.status === 'downloading') {
      if (snap.percent !== lastPercent) {
        lastPercent = snap.percent;
        deadline = now() + UPDATE_CONFIRM_TIMEOUT_MS;
      }
      report({ phase: 'downloading', fromVersion, percent: snap.percent });
    } else {
      report({ phase: 'installing', fromVersion });
    }

    if (now() >= deadline) {
      report({ phase: 'unconfirmed', fromVersion });
      return;
    }
  }
}
