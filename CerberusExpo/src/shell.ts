/**
 * The web app running inside the Scriptable script (scripts/scriptable). The
 * script makes its requests, keeps its settings and cover art, and wakes PCs, so
 * there it behaves like the phone apps rather than a PC's web UI.
 */
import { Platform } from 'react-native';

type ShellWindow = Window & {
  CerberusShell?: { call<T>(type: string, data?: object): Promise<T> };
};

const page =
  Platform.OS === 'web' && typeof window !== 'undefined' ? (window as ShellWindow) : null;

export const inShell = Boolean(page?.CerberusShell);

/** The phone apps, or the Scriptable script: anything but a PC's own web UI. */
export const isApp = Platform.OS !== 'web' || inShell;

if (inShell) {
  // Draw behind Scriptable's buttons and the home indicator, not around them.
  const viewport = document.querySelector('meta[name="viewport"]');
  const content = viewport?.getAttribute('content') ?? '';
  if (!content.includes('viewport-fit')) {
    viewport?.setAttribute('content', `${content}, viewport-fit=cover`);
  }
  document.documentElement.style.background = '#171a21';
}

/**
 * The game a widget tap asked to start, if any. The script puts it in storage
 * before the app runs, for the PC it has made the active one.
 */
export const launchGameId = inShell ? window.localStorage.getItem('cerberus.launch') : null;

/**
 * The profile a command asked to wake the PC into, or "*" to only wake it. Set
 * like `launchGameId`.
 */
export const launchWake = inShell ? window.localStorage.getItem('cerberus.wake') : null;

/** Asks the script for something only it can do. Only when `inShell`. */
export function callShell<T = void>(type: string, data?: object): Promise<T> {
  return page!.CerberusShell!.call<T>(type, data);
}
