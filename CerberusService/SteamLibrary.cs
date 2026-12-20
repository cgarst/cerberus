using System;
using System.Collections.Generic;
using System.IO;

namespace RoomAgent
{
    public sealed class SteamGame
    {
        /// <summary>What steam://rungameid takes. A string, since non-Steam ids do not fit a JSON number.</summary>
        public string Id;
        public string Name;
        /// <summary>Unix seconds, or 0 if never played.</summary>
        public long LastPlayed;
        /// <summary>Local cover image, or null when Steam has none cached.</summary>
        public string ArtPath;
        public bool NonSteam;
    }

    public sealed partial class SteamHeroResolver
    {
        // Steam installs these like games, but there is nothing to play.
        private static readonly string[] ToolNamePrefixes =
        {
            "Steamworks Common", "Steam Linux Runtime", "Proton ", "SteamVR"
        };

        /// <summary>Installed Steam games and non-Steam shortcuts, most recently played first.</summary>
        public IList<SteamGame> GetInstalledGames()
        {
            lock (_lock)
            {
                EnsureIndexFreshLocked();
                Dictionary<string, SteamGame> games = new Dictionary<string, SteamGame>(StringComparer.Ordinal);

                foreach (SteamAppEntry app in _steamApps)
                {
                    if (!app.Installed || string.IsNullOrWhiteSpace(app.Name) || IsTool(app.Name))
                    {
                        continue;
                    }
                    string id = app.AppId.ToString();
                    games[id] = new SteamGame
                    {
                        Id = id,
                        Name = app.Name.Trim(),
                        LastPlayed = app.LastPlayed,
                        ArtPath = FindCoverFileLocked(app.AppId, null, false)
                    };
                }

                foreach (NonSteamShortcutEntry shortcut in _nonSteamShortcuts)
                {
                    if (shortcut.AppId == 0 || string.IsNullOrWhiteSpace(shortcut.AppName))
                    {
                        continue;
                    }
                    string id = (((ulong)shortcut.AppId << 32) | 0x02000000UL).ToString();
                    SteamGame existing;
                    // Two Steam accounts can hold the same shortcut.
                    if (games.TryGetValue(id, out existing) && existing.LastPlayed >= shortcut.LastPlayed)
                    {
                        continue;
                    }
                    games[id] = new SteamGame
                    {
                        Id = id,
                        Name = shortcut.AppName.Trim(),
                        LastPlayed = shortcut.LastPlayed,
                        ArtPath = FindCoverFileLocked(shortcut.AppId, shortcut.UserId, true),
                        NonSteam = true
                    };
                }

                List<SteamGame> result = new List<SteamGame>(games.Values);
                result.Sort((a, b) => a.LastPlayed != b.LastPlayed
                    ? b.LastPlayed.CompareTo(a.LastPlayed)
                    : string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));
                return result;
            }
        }

        private static bool IsTool(string name)
        {
            foreach (string prefix in ToolNamePrefixes)
            {
                if (name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            return false;
        }

        private string FindCoverFileLocked(uint appId, string userId, bool isNonSteam)
        {
            string appIdStr = appId.ToString();

            // A cover the user chose in Steam wins.
            string cover = FindInGridDirsLocked(appIdStr + "p", userId);
            if (cover == null && !isNonSteam)
            {
                cover = FindInLibraryCacheLocked(appIdStr, "library_600x900")
                    ?? FindInLibraryCacheLocked(appIdStr, "library_capsule")
                    ?? FindInLibraryCacheLocked(appIdStr, "header")
                    ?? FindInLibraryCacheLocked(appIdStr, "library_header");
            }
            return cover ?? FindInGridDirsLocked(appIdStr, userId);
        }

        /// <summary>Reads the cover of a listed game. Only files found for a game can be read.</summary>
        public bool TryGetGameArt(string id, out byte[] bytes, out string contentType)
        {
            bytes = null;
            contentType = null;
            foreach (SteamGame game in GetInstalledGames())
            {
                if (game.Id != id || game.ArtPath == null)
                {
                    continue;
                }
                try
                {
                    bytes = File.ReadAllBytes(game.ArtPath);
                    contentType = GetImageContentType(game.ArtPath);
                    return bytes.Length > 0;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    return false;
                }
            }
            return false;
        }
    }
}
