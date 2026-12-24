using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // The .desktop files on the Desktop, or in the configured shortcuts folder, plus Steam Big Picture.
    internal static class DesktopShortcuts
    {
        public const string BigPicture = "steam://open/bigpicture";

        public static IList<DesktopShortcutInfo> List(string configuredFolder)
        {
            bool custom = !string.IsNullOrWhiteSpace(configuredFolder);
            string folder = custom ? Environment.ExpandEnvironmentVariables(configuredFolder.Trim())
                : Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            List<DesktopShortcutInfo> shortcuts = new List<DesktopShortcutInfo>();
            if (Directory.Exists(folder))
            {
                foreach (string file in Directory.GetFiles(folder, "*.desktop"))
                {
                    Dictionary<string, string> entry = Entry(file);
                    if (entry == null || !entry.TryGetValue("Name", out string name) || Is(entry, "Hidden", "true")) continue;
                    entry.TryGetValue("Icon", out string icon);
                    shortcuts.Add(new DesktopShortcutInfo
                    {
                        Name = name,
                        Path = file,
                        Extension = "desktop",
                        Source = custom ? "custom" : "user",
                        IconDataUrl = DesktopIcons.Named(icon)
                    });
                }
            }
            if (!shortcuts.Any(s => s.Name.Contains("Big Picture", StringComparison.OrdinalIgnoreCase)))
            {
                shortcuts.Add(new DesktopShortcutInfo
                {
                    Name = "Steam Big Picture",
                    Path = BigPicture,
                    Extension = "uri",
                    Source = "builtin",
                    IconDataUrl = DesktopIcons.Named("steam")
                });
            }
            shortcuts.Sort((a, b) => string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));
            return shortcuts;
        }

        // The keys of the [Desktop Entry] group, without translations, or null if unreadable.
        public static Dictionary<string, string> Entry(string file)
        {
            try
            {
                Dictionary<string, string> entry = new Dictionary<string, string>();
                bool inside = false;
                foreach (string line in File.ReadLines(file))
                {
                    if (line.StartsWith('[')) inside = line.Trim() == "[Desktop Entry]";
                    else if (inside && line.Split('=', 2) is { Length: 2 } parts) entry[parts[0].Trim()] = parts[1].Trim();
                }
                return entry;
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
                return null;
            }
        }

        // The address a shortcut opens, if it is a link or runs Steam with one.
        public static string Link(Dictionary<string, string> entry)
        {
            if (Is(entry, "Type", "Link")) return entry.TryGetValue("URL", out string url) ? url : null;
            if (!entry.TryGetValue("Exec", out string exec)) return null;
            return exec.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(a => a.Trim('"', '\''))
                .FirstOrDefault(a => a.StartsWith("steam://", StringComparison.Ordinal));
        }

        private static bool Is(Dictionary<string, string> entry, string key, string value)
        {
            return entry.TryGetValue(key, out string found) && string.Equals(found, value, StringComparison.OrdinalIgnoreCase);
        }
    }
}
