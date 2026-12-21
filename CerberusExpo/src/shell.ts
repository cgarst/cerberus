/**
 * The web app running inside the Scriptable script (scripts/scriptable).
 *
 * - `manager`: the copy the script carries, showing Manage PCs. The script makes
 *   its requests, keeps its settings and wakes PCs.
 * - `hosted`: a PC's own web UI, opened from the manager.
 */
import { Platform } from 'react-native';

type ShellWindow = Window & {
  CerberusShell?: { call<T>(type: string, data?: object): Promise<T> };
  cerberusBack?: boolean;
};

const page =
  Platform.OS === 'web' && typeof window !== 'undefined' ? (window as ShellWindow) : null;

function findMode(): 'manager' | 'hosted' | null {
  if (!page) return null;
  if (page.CerberusShell) return 'manager';
  try {
    // Set by the script before it opens a PC's web UI.
    return page.localStorage.getItem('cerberus_shell') ? 'hosted' : null;
  } catch {
    return null;
  }
}

export const shellMode = findMode();

if (shellMode) {
  // Draw behind Scriptable's buttons and the home indicator, not around them.
  const viewport = document.querySelector('meta[name="viewport"]');
  const content = viewport?.getAttribute('content') ?? '';
  if (!content.includes('viewport-fit')) {
    viewport?.setAttribute('content', `${content}, viewport-fit=cover`);
  }
  document.documentElement.style.background = '#171a21';
  // Tells the script this page lays itself out.
  document.documentElement.dataset.cerberusShell = shellMode;
}

/** Asks the script for something only it can do. For `manager` only. */
export function callShell<T = void>(type: string, data?: object): Promise<T> {
  return page!.CerberusShell!.call<T>(type, data);
}

/** Leaves a PC's web UI for Manage PCs. For `hosted` only. */
export function returnToManager(): void {
  page!.cerberusBack = true;
}
