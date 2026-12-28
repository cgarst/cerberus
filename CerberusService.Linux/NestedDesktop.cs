using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.WebSockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // Installs the nested desktop: its scripts, menu entry and Steam title, and points the desktop's
    // "Return to Gaming Mode" icon at a script that also works inside it.
    internal sealed class NestedDesktop : INestedDesktop
    {
        private const string Name = "Nested Desktop";
        private const string Launcher = "/usr/bin/steamos-nested-desktop";
        private const string BazziteReturn = "/usr/bin/return-to-gamemode";

        private static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        private static readonly string Library = Path.Combine(Home, ".local/lib/cerberus");
        private static readonly string Wrapper = Path.Combine(Library, "cerberus-nested-desktop");
        private static readonly string ReturnScript = Path.Combine(Library, "cerberus-return-to-gaming");
        private static readonly string MenuEntry = Path.Combine(Home, ".local/share/applications/cerberus-nested-desktop.desktop");
        private static readonly string ReturnIcon = Path.Combine(Home, "Desktop/Return.desktop");

        private readonly SemaphoreSlim _gate = new SemaphoreSlim(1, 1);

        public bool Available { get { return File.Exists(Launcher); } }
        public bool Installed { get { return File.Exists(Wrapper) && File.Exists(MenuEntry); } }

        // Brings an installed copy up to date with this version of the service.
        public void Refresh(ILogger logger)
        {
            try
            {
                if (Installed) WriteFiles();
            }
            catch (Exception ex)
            {
                logger.Warn("Updating the nested desktop failed: " + ex.Message);
            }
        }

        public async Task<string> InstallAsync()
        {
            await _gate.WaitAsync().ConfigureAwait(false);
            try
            {
                if (!Available) throw new InvalidOperationException("This PC has no " + Launcher + ".");
                WriteFiles();
                return await AddToSteamAsync().ConfigureAwait(false);
            }
            finally { _gate.Release(); }
        }

        public async Task<string> UninstallAsync()
        {
            await _gate.WaitAsync().ConfigureAwait(false);
            try
            {
                // Before the files go, so that a failure leaves it installed, to be tried again.
                string result = await RemoveFromSteamAsync().ConfigureAwait(false);
                Repoint(ReturnScript, BazziteReturn);
                File.Delete(MenuEntry);
                File.Delete(Wrapper);
                File.Delete(ReturnScript);
                return result;
            }
            finally { _gate.Release(); }
        }

        private static void WriteFiles()
        {
            WriteScript("cerberus-nested-desktop.sh", Wrapper);
            WriteScript("cerberus-return-to-gaming.sh", ReturnScript);
            Directory.CreateDirectory(Path.GetDirectoryName(MenuEntry));
            File.WriteAllText(MenuEntry,
                "[Desktop Entry]\nType=Application\nName=" + Name + "\nComment=Plasma inside Game Mode, sized to the screen\n" +
                "Exec=" + Wrapper + "\nIcon=preferences-desktop\nTerminal=false\nCategories=Utility;\n");
            Repoint(BazziteReturn, ReturnScript);
        }

        // Replaced whole, as bash reads a running script as it goes.
        private static void WriteScript(string resource, string path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temporary = path + ".new";
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
            using (FileStream target = File.Create(temporary))
            {
                source.CopyTo(target);
            }
            if (!OperatingSystem.IsWindows())
            {
                File.SetUnixFileMode(temporary, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute |
                    UnixFileMode.GroupRead | UnixFileMode.GroupExecute | UnixFileMode.OtherRead | UnixFileMode.OtherExecute);
            }
            File.Move(temporary, path, true);
        }

        // Changes what the desktop icon runs, leaving one that runs something else alone.
        private static void Repoint(string from, string to)
        {
            if (!File.Exists(ReturnIcon)) return;
            string[] lines = File.ReadAllLines(ReturnIcon);
            int exec = Array.IndexOf(lines, "Exec=" + from);
            if (exec < 0) return;
            lines[exec] = "Exec=" + to;
            File.WriteAllLines(ReturnIcon, lines);
        }

        // The ids Steam has saved for titles that run the wrapper.
        private static List<uint> SteamTitles()
        {
            var ids = new List<uint>();
            foreach (string root in HostPlatform.SteamRootCandidates())
            {
                string users = Path.Combine(root, "userdata");
                if (!Directory.Exists(users)) continue;
                foreach (string user in Directory.GetDirectories(users))
                {
                    string file = Path.Combine(user, "config/shortcuts.vdf");
                    if (File.Exists(file)) ids.AddRange(SteamHeroResolver.ShortcutsRunning(File.ReadAllBytes(file), Wrapper));
                }
            }
            return ids.Distinct().ToList();
        }

        private static async Task<string> AddToSteamAsync()
        {
            List<uint> ids = SteamTitles();
            string exe = JsonSerializer.Serialize("\"" + Wrapper + "\"");
            string name = JsonSerializer.Serialize(Name);
            string add = ids.Count > 0 ? "const id = " + ids[0] + ";" :
                "const id = await SteamClient.Apps.AddShortcut(" + name + ", " + exe + ", '', '');" +
                "SteamClient.Apps.SetShortcutName(id, " + name + ");" +
                "SteamClient.Apps.SetShortcutExe(id, " + exe + ");" +
                "SteamClient.Apps.SetShortcutStartDir(id, " + JsonSerializer.Serialize("\"" + Library + "/\"") + ");";
            if (await RunInSteamAsync(add + "SteamClient.Apps.SetAppResolutionOverride(id, 'Native');").ConfigureAwait(false))
            {
                return "Installed. " + Name + " is in your Steam library.";
            }

            const string resolution = " In Steam, set its Game Resolution to Native.";
            if (ids.Count > 0) return "Installed. " + Name + " is already in your Steam library." + resolution;
            if (!Process.GetProcessesByName("steam").Any())
            {
                return "Installed, but Steam is not running. Start it and choose Install again to add " + Name + " to it.";
            }
            // Steam's own way of being asked, which it takes only from a marked request.
            File.WriteAllText("/tmp/addnonsteamgamefile", "");
            ProcessStartInfo info = new ProcessStartInfo("steam");
            info.ArgumentList.Add("steam://addnonsteamgame/" + Uri.EscapeDataString(MenuEntry));
            SessionEnvironment.Apply(info);
            Process.Start(info)?.Dispose();
            return "Installed, and Steam was asked to add " + Name + "." + resolution;
        }

        private static async Task<string> RemoveFromSteamAsync()
        {
            List<uint> ids = SteamTitles();
            if (ids.Count == 0) return "Uninstalled.";
            string remove = string.Concat(ids.Select(id => "SteamClient.Apps.RemoveShortcut(" + id + ");"));
            return await RunInSteamAsync(remove).ConfigureAwait(false)
                ? "Uninstalled."
                : "Uninstalled. Remove " + Name + " from your Steam library by hand.";
        }

        // Runs JavaScript in Steam's interface, which listens for that only where its remote
        // debugging is on, as Decky turns it. False if it is not.
        private static async Task<bool> RunInSteamAsync(string script)
        {
            try
            {
                using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                using var http = new HttpClient();
                using JsonDocument pages = JsonDocument.Parse(
                    await http.GetStringAsync("http://127.0.0.1:8080/json", limit.Token).ConfigureAwait(false));
                string address = pages.RootElement.EnumerateArray()
                    .Where(p => p.GetProperty("title").GetString() == "SharedJSContext")
                    .Select(p => p.GetProperty("webSocketDebuggerUrl").GetString())
                    .FirstOrDefault();
                if (address == null) return false;

                using var socket = new ClientWebSocket();
                await socket.ConnectAsync(new Uri(address), limit.Token).ConfigureAwait(false);
                byte[] request = JsonSerializer.SerializeToUtf8Bytes(new
                {
                    id = 1,
                    method = "Runtime.evaluate",
                    @params = new { expression = "(async () => {" + script + "})()", awaitPromise = true }
                });
                await socket.SendAsync(request, WebSocketMessageType.Text, true, limit.Token).ConfigureAwait(false);

                var buffer = new byte[16384];
                using var answer = new MemoryStream();
                WebSocketReceiveResult received;
                do
                {
                    received = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), limit.Token).ConfigureAwait(false);
                    answer.Write(buffer, 0, received.Count);
                } while (!received.EndOfMessage);
                using JsonDocument reply = JsonDocument.Parse(Encoding.UTF8.GetString(answer.ToArray()));
                return reply.RootElement.TryGetProperty("result", out JsonElement result) &&
                    !result.TryGetProperty("exceptionDetails", out _);
            }
            catch (Exception ex) when (ex is HttpRequestException or WebSocketException or OperationCanceledException or JsonException)
            {
                return false;
            }
        }
    }
}
