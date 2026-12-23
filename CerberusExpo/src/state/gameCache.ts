import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { SteamGame } from '../api/models';
import { callShell, inShell, isApp } from '../shell';

// The apps keep each PC's library so a game can be picked while it sleeps. A PC's
// web page is served by the PC itself, so it has nothing to show then.
// In Scriptable the script keeps the covers, as the page cannot reach files.

const listKey = (serverId: string) => `games.${serverId}`;
const coverDirectory = (serverId: string) => new Directory(Paths.cache, 'covers', serverId);

/** The art link changes with the file, so a new cover gets a new name. */
function coverName(game: SteamGame): string {
  const version = game.artUrl?.split('?v=')[1]?.replace(/\W/g, '') ?? '';
  return `${game.id}-${version}.img`;
}

/**
 * A cover from the script's copy as a data: URL, saving it first when a link is
 * given and there is no copy yet. For `inShell` only.
 */
export function shellCover(
  serverId: string,
  game: SteamGame,
  url: string | null,
  token: string
): Promise<string | null> {
  return callShell('cover', { folder: serverId, name: coverName(game), url, token, read: true });
}

export async function loadCachedGames(serverId: string): Promise<SteamGame[]> {
  if (!isApp) return [];
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(listKey(serverId))) ?? '[]');
    return Array.isArray(parsed)
      ? (parsed as SteamGame[]).filter(
          (g) => typeof g?.id === 'string' && typeof g.name === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

export function cachedCoverUri(serverId: string, game: SteamGame): string | null {
  if (!isApp || inShell || !game.artUrl) return null;
  try {
    const file = new File(coverDirectory(serverId), coverName(game));
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

const running = new Set<string>();

/** Saves the list, then fetches any covers not yet on this device. */
export async function cacheGames(
  serverId: string,
  games: SteamGame[],
  baseUrl: string | null,
  token: string
): Promise<void> {
  if (!isApp) return;
  try {
    await AsyncStorage.setItem(listKey(serverId), JSON.stringify(games));
    if (!baseUrl || running.has(serverId)) return;
    running.add(serverId);
    try {
      if (inShell) {
        await callShell('pruneCovers', { folder: serverId, keep: games.map(coverName) });
        for (const game of games) {
          if (!game.artUrl?.startsWith('/')) continue;
          await callShell('cover', {
            folder: serverId,
            name: coverName(game),
            url: `${baseUrl}${game.artUrl}`,
            token,
          });
        }
        return;
      }
      const directory = coverDirectory(serverId);
      directory.create({ intermediates: true, idempotent: true });
      const wanted = new Set(games.map(coverName));
      for (const entry of directory.list()) {
        if (!wanted.has(entry.name)) entry.delete();
      }
      for (const game of games) {
        if (!game.artUrl?.startsWith('/') || cachedCoverUri(serverId, game)) continue;
        // Downloaded aside first, so a cut-off transfer is never taken for a cover.
        const partial = new File(directory, `${coverName(game)}.part`);
        try {
          await File.downloadFileAsync(`${baseUrl}${game.artUrl}`, partial, {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            idempotent: true,
          });
          await partial.move(new File(directory, coverName(game)));
        } catch {
          // Tried again the next time the list loads.
        }
      }
    } finally {
      running.delete(serverId);
    }
  } catch {
    // Without a cache the library still works while the PC is reachable.
  }
}

export async function clearCachedGames(serverId: string): Promise<void> {
  if (!isApp) return;
  try {
    await AsyncStorage.removeItem(listKey(serverId));
    if (inShell) {
      await callShell('pruneCovers', { folder: serverId, keep: [] });
      return;
    }
    const directory = coverDirectory(serverId);
    if (directory.exists) directory.delete();
  } catch {
    // Nothing to remove.
  }
}
