using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace RoomAgent
{
    /// <summary>
    /// Finds art on the Steam store for games that Steam has no local art for. Lookups run in the
    /// background so metrics sampling never waits on the network, and only an exact title match is
    /// accepted so a game never gets another game's art.
    /// </summary>
    public sealed class SteamStoreArtResolver
    {
        private const string SearchUrl = "https://store.steampowered.com/api/storesearch/?l=english&cc=US&term=";
        private const string ArtBaseUrl = "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/";
        private static readonly string[] ArtNames = new[] { "library_hero.jpg", "header.jpg" };
        private static readonly TimeSpan NoMatchRetry = TimeSpan.FromHours(1);
        private static readonly TimeSpan ErrorRetry = TimeSpan.FromMinutes(5);

        private static readonly Regex BuildSuffix = new Regex(
            @"([-_ ](win64|win32|wingdk|x64|x86|shipping|dx11|dx12|vulkan))+$", RegexOptions.IgnoreCase);
        private static readonly Regex VersionSuffix = new Regex(
            @"([\s._-]+(v\.?\d[\w.]*|build[\s._-]*\d+|\d+(\.\d+)+)|\s*[\(\[][^\)\]]*[\)\]])+$", RegexOptions.IgnoreCase);

        // Folder and file names that say nothing about which game this is.
        private static readonly HashSet<string> GenericNames = new HashSet<string>(StringComparer.Ordinal)
        {
            "bin", "binaries", "win32", "win64", "wingdk", "x64", "x86", "retail", "shipping", "build", "release",
            "game", "games", "launcher", "client", "app", "start", "main", "engine", "content", "common",
            "steamapps", "steamlibrary", "programfiles", "programfilesx86", "lan", "downloads", "desktop",
            "documents", "users", "appdata", "local", "roaming", "programs"
        };

        private sealed class Lookup
        {
            public Task Pending;
            public string Name;
            public string FilePath;
            public DateTime RetryAfterUtc;
        }

        private readonly string _cacheDir;
        private readonly Func<string, byte[]> _download;
        private readonly object _lock = new object();
        private readonly Dictionary<string, Lookup> _lookups = new Dictionary<string, Lookup>(StringComparer.OrdinalIgnoreCase);

        /// <param name="download">Returns the response body, null when the server has no such resource, and throws otherwise.</param>
        public SteamStoreArtResolver(string cacheDir = null, Func<string, byte[]> download = null)
        {
            _cacheDir = cacheDir ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "CerberusService", "art");
            _download = download ?? CreateHttpDownload();
        }

        /// <summary>
        /// Returns what is known so far about the game at exePath, starting a background lookup if needed.
        /// Pass appId when the game's Steam AppID is already known, which skips the title search.
        /// </summary>
        public Task TryGet(string exePath, uint appId, IEnumerable<string> titles, out string name, out string filePath)
        {
            name = null;
            filePath = null;
            if (string.IsNullOrEmpty(exePath) || IsWindowsComponent(exePath))
            {
                return Task.CompletedTask;
            }

            lock (_lock)
            {
                Lookup lookup;
                if (!_lookups.TryGetValue(exePath, out lookup) ||
                    (lookup.Pending.IsCompleted && lookup.FilePath == null && DateTime.UtcNow >= lookup.RetryAfterUtc))
                {
                    lookup = new Lookup();
                    _lookups[exePath] = lookup;
                    List<string> queries = BuildQueries(exePath, titles);
                    Lookup current = lookup;
                    lookup.Pending = Task.Run(() => Run(current, appId, queries));
                }

                name = lookup.Name;
                filePath = lookup.FilePath;
                return lookup.Pending;
            }
        }

        private void Run(Lookup lookup, uint appId, List<string> queries)
        {
            try
            {
                string name = null;
                for (int i = 0; appId == 0 && i < queries.Count; i++)
                {
                    Search(queries[i], out appId, out name);
                }

                string filePath = appId == 0 ? null : FetchArt(appId);
                lock (_lock)
                {
                    lookup.Name = name;
                    lookup.FilePath = filePath;
                    lookup.RetryAfterUtc = DateTime.UtcNow + NoMatchRetry;
                }
            }
            catch
            {
                lock (_lock)
                {
                    lookup.RetryAfterUtc = DateTime.UtcNow + ErrorRetry;
                }
            }
        }

        private void Search(string query, out uint appId, out string name)
        {
            appId = 0;
            name = null;
            byte[] body = _download(SearchUrl + Uri.EscapeDataString(query));
            if (body == null)
            {
                return;
            }

            string wanted = MatchKey(query);
            using (JsonDocument doc = JsonDocument.Parse(body))
            {
                JsonElement items;
                if (!doc.RootElement.TryGetProperty("items", out items))
                {
                    return;
                }

                foreach (JsonElement item in items.EnumerateArray())
                {
                    string itemName = item.GetProperty("name").GetString();
                    if (MatchKey(itemName) == wanted)
                    {
                        appId = item.GetProperty("id").GetUInt32();
                        name = itemName.Replace("™", "").Replace("®", "").Trim();
                        return;
                    }
                }
            }
        }

        private string FetchArt(uint appId)
        {
            string filePath = Path.Combine(_cacheDir, appId + ".jpg");
            if (File.Exists(filePath))
            {
                return filePath;
            }

            for (int i = 0; i < ArtNames.Length; i++)
            {
                byte[] bytes = _download(ArtBaseUrl + appId + "/" + ArtNames[i]);
                if (bytes != null && bytes.Length > 0)
                {
                    Directory.CreateDirectory(_cacheDir);
                    string tempPath = filePath + ".tmp";
                    File.WriteAllBytes(tempPath, bytes);
                    File.Move(tempPath, filePath, true);
                    return filePath;
                }
            }

            return null;
        }

        /// <summary>
        /// Possible titles, most trustworthy first: the given titles, the exe name, then the two nearest
        /// meaningful folder names.
        /// </summary>
        private static List<string> BuildQueries(string exePath, IEnumerable<string> titles)
        {
            List<string> queries = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);

            bool Add(string raw)
            {
                if (string.IsNullOrWhiteSpace(raw))
                {
                    return false;
                }

                string title = raw.Trim();
                if (title.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                {
                    title = title.Substring(0, title.Length - 4);
                }
                title = VersionSuffix.Replace(BuildSuffix.Replace(title, ""), "").Replace('_', ' ').Trim();

                string key = MatchKey(title);
                if (key.Length < 3 || GenericNames.Contains(key) || !seen.Add(key))
                {
                    return false;
                }
                queries.Add(title);
                return true;
            }

            if (titles != null)
            {
                foreach (string title in titles)
                {
                    Add(title);
                }
            }
            Add(Path.GetFileNameWithoutExtension(exePath));

            int folders = 0;
            string dir = Path.GetDirectoryName(exePath);
            while (folders < 2 && !string.IsNullOrEmpty(dir) && dir != Path.GetPathRoot(dir))
            {
                if (Add(Path.GetFileName(dir)))
                {
                    folders++;
                }
                dir = Path.GetDirectoryName(dir);
            }

            return queries;
        }

        /// <summary>Letters and digits only, so "CrabChampions" matches "Crab Champions".</summary>
        private static string MatchKey(string title)
        {
            StringBuilder key = new StringBuilder();
            foreach (char c in title ?? "")
            {
                if (char.IsLetterOrDigit(c))
                {
                    key.Append(char.ToLowerInvariant(c));
                }
            }
            return key.ToString();
        }

        private static bool IsWindowsComponent(string exePath)
        {
            string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            return !string.IsNullOrEmpty(windows) &&
                exePath.StartsWith(windows + "\\", StringComparison.OrdinalIgnoreCase);
        }

        private static Func<string, byte[]> CreateHttpDownload()
        {
            HttpClient client = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
            client.DefaultRequestHeaders.UserAgent.ParseAdd("CerberusService/" + UpdateService.GetCurrentVersion());
            return url =>
            {
                using (HttpResponseMessage response = client.GetAsync(url).GetAwaiter().GetResult())
                {
                    if (response.StatusCode == HttpStatusCode.NotFound)
                    {
                        return null;
                    }
                    response.EnsureSuccessStatusCode();
                    return response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
                }
            };
        }
    }
}
