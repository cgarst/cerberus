using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // Application icons as PNG data URLs, or "" where there is none.
    internal static class DesktopIcons
    {
        private static readonly ConcurrentDictionary<string, string> Cache = new ConcurrentDictionary<string, string>();
        private static readonly object ConvertLock = new object();

        // By the name or path in a desktop file's Icon line.
        public static string Named(string name)
        {
            if (string.IsNullOrEmpty(name)) return "";
            return Cache.GetOrAdd(name, n =>
            {
                try
                {
                    lock (ConvertLock) return Load(n);
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    return "";
                }
            });
        }

        // By application ID, which is the name of its desktop file.
        public static string ForApp(string app)
        {
            if (string.IsNullOrEmpty(app)) return "";
            string icon = null;
            EntryFor(app)?.TryGetValue("Icon", out icon);
            return Named(icon ?? app);
        }

        // The application's desktop file, or null if it has none.
        public static IReadOnlyDictionary<string, string> EntryFor(string app)
        {
            string file = Shares().Select(s => Path.Combine(s, "applications", app + ".desktop")).FirstOrDefault(File.Exists);
            return file == null ? null : DesktopShortcuts.Entry(file);
        }

        private static string[] Shares()
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return new[]
            {
                Path.Combine(home, ".local/share"), Path.Combine(home, ".local/share/flatpak/exports/share"),
                "/var/lib/flatpak/exports/share", "/usr/local/share", "/usr/share"
            };
        }

        private static string Load(string name)
        {
            string[] shares = Shares();
            // Ordinary sizes first, then scalable ones, then the desktop theme's.
            string[] places =
            {
                "icons/hicolor/64x64/apps/{0}.png", "icons/hicolor/128x128/apps/{0}.png", "icons/hicolor/48x48/apps/{0}.png",
                "icons/hicolor/256x256/apps/{0}.png", "icons/hicolor/32x32/apps/{0}.png", "pixmaps/{0}.png", "icons/hicolor/scalable/apps/{0}.svg",
                "icons/breeze/apps/48/{0}.svg", "icons/breeze/apps/32/{0}.svg"
            };
            string icon = Path.IsPathRooted(name) ? name : places
                .SelectMany(place => shares.Select(s => Path.Combine(s, string.Format(CultureInfo.InvariantCulture, place, name))))
                .FirstOrDefault(File.Exists);
            if (icon == null || !File.Exists(icon)) return "";

            // Phone apps cannot show SVG, so ImageMagick turns it into a PNG.
            if (icon.EndsWith(".svg", StringComparison.OrdinalIgnoreCase))
            {
                string png = Path.Combine(HostPlatform.DataDirectory, "icon.png");
                Directory.CreateDirectory(HostPlatform.DataDirectory);
                if (Command.Read("magick", "-background", "none", "-density", "192", icon, "-resize", "64x64", png) == null) return "";
                icon = png;
            }
            return icon.EndsWith(".png", StringComparison.OrdinalIgnoreCase)
                ? "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(icon))
                : "";
        }
    }
}
