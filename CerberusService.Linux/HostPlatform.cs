using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;

namespace RoomAgent
{
    // What the code shared with the Windows build needs from the operating system.
    internal static class HostPlatform
    {
        public const bool OsUpdatesSupported = false;
        public const bool BroadcastSupported = false;
        public const bool GameFreezeSupported = false;

        private static string Home
        {
            get { return Environment.GetFolderPath(Environment.SpecialFolder.UserProfile); }
        }

        public static string DataDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cerberus"); }
        }

        public static IRemoteInputSender CreateRemoteInputSender() { return new UnsupportedRemoteInputSender(); }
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

        private sealed class UnsupportedRemoteInputSender : IRemoteInputSender
        {
            public bool MoveMouseRelative(int dx, int dy) { return false; }
            public bool SendMouseButton(string button, string action) { return false; }
            public bool SendMouseScroll(int deltaX, int deltaY) { return false; }
            public bool SendKey(ushort vk, string action) { return false; }
            public bool SendKeyCombo(ushort[] vks) { return false; }
            public bool SendUnicodeText(string text) { return false; }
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
