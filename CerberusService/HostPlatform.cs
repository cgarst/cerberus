using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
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

        public static IRemoteInputSender CreateRemoteInputSender() { return new WindowsRemoteInputSender(); }
        public static IBroadcastPresenter CreateBroadcastPresenter(ILogger logger) { return new WpfBroadcastPresenter(logger); }
        public static IWindowsUpdateClient CreateOsUpdateClient() { return new WindowsUpdateAgentClient(); }
        public static void EnsureNetworkAccess(int port, ILogger logger) { StartupTaskManager.EnsureNetworkAccess(port, logger); }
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
