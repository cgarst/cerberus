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
        public static string GetDefaultAudioPlaybackDeviceName() { return ""; }
        public static List<AudioDeviceInfo> GetAudioPlaybackDevices() { return new List<AudioDeviceInfo>(); }
        public static List<DisplayDeviceInfo> GetAllDisplayInfos() { return new List<DisplayDeviceInfo>(); }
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
