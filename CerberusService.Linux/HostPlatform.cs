using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;

namespace RoomAgent
{
    // What the code shared with the Windows build needs from the operating system.
    internal static class HostPlatform
    {
        public const bool OsUpdatesSupported = false;
        public const bool BroadcastSupported = false;
        public const bool GameFreezeSupported = true;

        private static string Home
        {
            get { return Environment.GetFolderPath(Environment.SpecialFolder.UserProfile); }
        }

        public static string DataDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cerberus"); }
        }

        // Identifies this start of the PC.
        public static string BootId()
        {
            return File.ReadAllText("/proc/sys/kernel/random/boot_id").Trim();
        }

        // Whether the PC started just now because it was restarted, from any menu or program.
        // logind records how each boot ended; a power cut or a crash leaves no record.
        public static bool BootedByRestart()
        {
            string record = Command.Read("journalctl", "-b", "-1", "-q", "-n", "1", "-o", "json",
                "MESSAGE_ID=98268866d1d54a499c4e98921d93bc40");
            if (string.IsNullOrWhiteSpace(record)) return false;
            using (JsonDocument document = JsonDocument.Parse(record))
            {
                JsonElement root = document.RootElement;
                if (!root.TryGetProperty("SHUTDOWN", out JsonElement kind) || kind.GetString() != "reboot") return false;
                long downSeconds = long.Parse(root.GetProperty("__REALTIME_TIMESTAMP").GetString(), CultureInfo.InvariantCulture) / 1000000;
                string bootLine = File.ReadLines("/proc/stat").First(line => line.StartsWith("btime ", StringComparison.Ordinal));
                // Not an older restart, say into another operating system that was then shut down.
                return long.Parse(bootLine.Substring(6), CultureInfo.InvariantCulture) - downSeconds < 15 * 60;
            }
        }

        public static IReadOnlyList<ILightingProvider> LightingProviders { get; } = new ILightingProvider[] { new HyperLedLighting() };

        public static INestedDesktop NestedDesktop { get; } = new NestedDesktop();

        public static IGamescopeChoice Gamescope { get; } = new GamescopeChoice();

        public static IRemoteInputSender CreateRemoteInputSender() { return new UinputSender(); }
        public static IBroadcastPresenter CreateBroadcastPresenter(ILogger logger) { return new UnsupportedBroadcastPresenter(); }
        public static IWindowsUpdateClient CreateOsUpdateClient() { return new UnsupportedUpdateClient(); }
        // The port is opened in the firewall at install time.
        public static void EnsureNetworkAccess(int port, ILogger logger) { }
        public static string GetDefaultAudioPlaybackDeviceName() { return LinuxAudio.DefaultName(); }
        public static List<AudioDeviceInfo> GetAudioPlaybackDevices()
        {
            return LinuxAudio.List().ConvertAll(d => new AudioDeviceInfo { Id = d.Id, Name = d.Name, IsDefault = d.IsDefault });
        }
        public static List<DisplayDeviceInfo> GetAllDisplayInfos()
        {
            if (GameModeIntegration.IsActive()) return GameModeScreens.Displays();
            List<DisplayDeviceInfo> displays = new List<DisplayDeviceInfo>();
            foreach (LinuxDisplays.Output output in LinuxDisplays.Query() ?? new List<LinuxDisplays.Output>())
            {
                if (!output.Connected) continue;
                LinuxDisplays.Mode mode = output.Current;
                displays.Add(new DisplayDeviceInfo
                {
                    FriendlyName = output.Name,
                    DevicePath = output.Connector,
                    IsActive = output.Enabled,
                    IsAvailable = true,
                    Width = mode?.Width ?? 0,
                    Height = mode?.Height ?? 0,
                    RefreshRate = mode == null ? 0 : (int)Math.Round(mode.Refresh),
                    HdrSupported = output.HdrSupported,
                    HdrEnabled = output.HdrEnabled
                });
            }
            return displays;
        }
        // Width, height and refresh rate.
        public static List<int[]> GetDisplayModes(string monitor)
        {
            var outputs = LinuxDisplays.Query();
            var output = outputs == null ? null : LinuxDisplays.Find(outputs, monitor);
            if (output == null) return new List<int[]>();
            return output.Modes.ConvertAll(m => new[] { m.Width, m.Height, (int)Math.Round(m.Refresh) });
        }
        public static List<string> GetAppSuggestions() { return new List<string>(); }
        public static string ExtractFileIconDataUrl(string path) { return ""; }

        public static string[] SteamRootCandidates()
        {
            return new[]
            {
                Path.Combine(Home, ".local/share/Steam"),
                Path.Combine(Home, ".steam/steam"),
                Path.Combine(Home, ".var/app/com.valvesoftware.Steam/.local/share/Steam")
            };
        }

        public static byte[] BuildWebIconPng(int size)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("apple-touch-icon.png"))
            using (MemoryStream copy = new MemoryStream())
            {
                stream.CopyTo(copy);
                return copy.ToArray();
            }
        }

        private sealed class UnsupportedBroadcastPresenter : IBroadcastPresenter
        {
            public void Show(string message, int seconds)
            {
                throw new InvalidOperationException("Broadcast is not available on Linux yet.");
            }
        }

        private sealed class UnsupportedUpdateClient : IWindowsUpdateClient
        {
            public List<WindowsUpdateItem> Search() { throw new NotSupportedException(); }
            public void Download(string id) { throw new NotSupportedException(); }
            public void Install(string id) { throw new NotSupportedException(); }
            public bool IsRebootRequired() { return false; }
        }
    }
}
