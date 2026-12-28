using System;
using System.Collections.Generic;
using System.Diagnostics.Eventing.Reader;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using Microsoft.Win32;

namespace RoomAgent
{
    // What the code shared with the Linux build needs from the operating system.
    internal static class HostPlatform
    {
        public const bool OsUpdatesSupported = true;
        public const bool BroadcastSupported = true;
        public const bool GameFreezeSupported = true;

        public static string DataDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "CerberusService"); }
        }

        public static IReadOnlyList<ILightingProvider> LightingProviders { get; } = new ILightingProvider[] { new HueSyncLighting() };

        public static INestedDesktop NestedDesktop { get { return null; } }
        public static IGamescopeChoice Gamescope { get { return null; } }
        public static IRemoteInputSender CreateRemoteInputSender() { return new WindowsRemoteInputSender(); }
        public static IBroadcastPresenter CreateBroadcastPresenter(ILogger logger) { return new WpfBroadcastPresenter(logger); }
        public static IWindowsUpdateClient CreateOsUpdateClient() { return new WindowsUpdateAgentClient(); }
        public static void EnsureNetworkAccess(int port, ILogger logger) { StartupTaskManager.EnsureNetworkAccess(port, logger); }

        // Kernel-Boot logs event 27 on every start, a fast startup among them.
        private static EventRecord LatestEvent(string provider, int id, DateTime? before = null)
        {
            EventLogQuery query = new EventLogQuery("System", PathType.LogName,
                "*[System[Provider[@Name='" + provider + "'] and EventID=" + id +
                (before.HasValue ? " and TimeCreated[@SystemTime<='" + before.Value.ToUniversalTime().ToString("o") + "']" : "") + "]]")
            { ReverseDirection = true };
            using (EventLogReader reader = new EventLogReader(query)) return reader.ReadEvent();
        }

        // Identifies this start of the PC, or "" if the event log cannot be read.
        public static string BootId()
        {
            try
            {
                using (EventRecord boot = LatestEvent("Microsoft-Windows-Kernel-Boot", 27))
                {
                    return boot?.RecordId?.ToString() ?? "";
                }
            }
            catch (Exception)
            {
                return "";
            }
        }

        // Whether the PC started just now because it was restarted, from any menu or program.
        public static bool BootedByRestart()
        {
            try
            {
                using (EventRecord boot = LatestEvent("Microsoft-Windows-Kernel-Boot", 27))
                {
                    if (boot?.TimeCreated == null) return false;
                    using (EventRecord down = LatestEvent("Microsoft-Windows-Kernel-Power", 109, boot.TimeCreated))
                    {
                        if (down?.TimeCreated == null || boot.TimeCreated - down.TimeCreated > TimeSpan.FromMinutes(15)) return false;
                        // 5 is a restart (POWER_ACTION PowerActionShutdownReset).
                        return XDocument.Parse(down.ToXml()).Descendants()
                            .Any(e => (string)e.Attribute("Name") == "ShutdownActionType" && e.Value == "5");
                    }
                }
            }
            catch (Exception)
            {
                return false;
            }
        }
        public static string GetDefaultAudioPlaybackDeviceName() { return NativeInterop.GetDefaultAudioPlaybackDeviceName(); }
        public static List<AudioDeviceInfo> GetAudioPlaybackDevices() { return NativeInterop.GetAudioPlaybackDevices(); }
        public static List<DisplayDeviceInfo> GetAllDisplayInfos() { return NativeInterop.GetAllDisplayInfos(); }
        // Width, height and refresh rate.
        public static List<int[]> GetDisplayModes(string monitor)
        {
            return NativeInterop.GetDisplayModes(monitor).ConvertAll(m => new[] { m.Width, m.Height, m.RefreshRate });
        }
        // Process names a profile can close or launch.
        public static List<string> GetAppSuggestions()
        {
            List<string> names = AppDiscovery.MergeApps(AppDiscovery.GetRunningApps(), AppDiscovery.GetInstalledApps())
                .ConvertAll(a => a.ProcessName);
            names.RemoveAll(string.IsNullOrWhiteSpace);
            return names;
        }
        public static string ExtractFileIconDataUrl(string path) { return NativeInterop.ExtractShellFileIconDataUrl(path); }

        public static string[] SteamRootCandidates()
        {
            return new[]
            {
                ReadRegistryValue(Registry.CurrentUser, @"Software\Valve\Steam", "SteamPath"),
                ReadRegistryValue(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
                ReadRegistryValue(Registry.LocalMachine, @"SOFTWARE\Valve\Steam", "InstallPath"),
                @"C:\Program Files (x86)\Steam"
            };
        }

        private static string ReadRegistryValue(RegistryKey hive, string subKey, string valueName)
        {
            try
            {
                using (RegistryKey key = hive.OpenSubKey(subKey))
                {
                    return key != null ? key.GetValue(valueName) as string : null;
                }
            }
            catch
            {
                return null;
            }
        }

        public static byte[] BuildWebIconPng(int size)
        {
            using (Bitmap bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb))
            using (Graphics g = Graphics.FromImage(bmp))
            using (Brush bg = new SolidBrush(Color.FromArgb(255, 15, 23, 42)))
            using (Brush fg = new SolidBrush(Color.FromArgb(255, 56, 189, 248)))
            using (Pen framePen = new Pen(Color.FromArgb(255, 56, 189, 248), 10f))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.FillRectangle(bg, 0, 0, size, size);

                using (GraphicsPath frame = CreateRoundedRectPath(37, 49, 106, 66, 10))
                {
                    g.DrawPath(framePen, frame);
                }

                g.FillRectangle(fg, 85, 118, 10, 18);
                using (GraphicsPath standBase = CreateRoundedRectPath(62, 132, 56, 10, 5))
                {
                    g.FillPath(fg, standBase);
                }

                using (MemoryStream ms = new MemoryStream())
                {
                    bmp.Save(ms, ImageFormat.Png);
                    return ms.ToArray();
                }
            }
        }

        private static GraphicsPath CreateRoundedRectPath(float x, float y, float width, float height, float radius)
        {
            float d = radius * 2f;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(x, y, d, d, 180, 90);
            path.AddArc(x + width - d, y, d, d, 270, 90);
            path.AddArc(x + width - d, y + height - d, d, d, 0, 90);
            path.AddArc(x, y + height - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}
