using System;
using System.Collections.Generic;
using System.Linq;

namespace RoomAgent
{
    public class DisplayEntry
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public bool Connected { get; set; }
        public bool Active { get; set; }
        // Null for a display without network control.
        public DisplayConfig Config { get; set; }
    }

    // Every display worth showing: those Windows sees, those with saved network control,
    // and those a profile targets, which may be off or unplugged.
    public static class DisplayCatalog
    {
        // Windows names are matched by substring, the way profile switching finds them.
        public static bool Contains(string name, string part)
        {
            return !string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(part) &&
                name.IndexOf(part, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        // A profile without a monitor keeps whatever is on screen.
        public static bool IsUsedBy(AgentConfig config, DisplayEntry entry, EnvironmentConfig profile)
        {
            string monitor = profile?.Monitor;
            if (string.IsNullOrWhiteSpace(monitor)) return entry.Active;
            DisplayConfig saved = config.GetDisplayFor(monitor);
            return (saved != null && entry.Config == saved) || Contains(entry.Name, monitor);
        }

        internal static List<DisplayEntry> Build(AgentConfig config, IList<DisplayDeviceInfo> detected)
        {
            List<DisplayEntry> entries = new List<DisplayEntry>();
            foreach (DisplayDeviceInfo device in detected)
            {
                string name = device.FriendlyName;
                if (string.IsNullOrWhiteSpace(name) || IsVirtual(config, name)) continue;
                DisplayEntry same = entries.Find(e => string.Equals(e.Name, name, StringComparison.OrdinalIgnoreCase));
                if (same == null) entries.Add(same = new DisplayEntry { Name = name, Connected = true });
                same.Active |= device.IsActive;
            }

            foreach (DisplayConfig saved in config.Displays)
            {
                DisplayEntry match = entries.Find(e => e.Config == null && config.GetDisplayFor(e.Name) == saved);
                if (match == null) entries.Add(match = new DisplayEntry { Name = saved.Name });
                match.Config = saved;
                match.Id = saved.Id;
            }

            foreach (EnvironmentConfig profile in config.Profiles)
            {
                string monitor = profile.Monitor;
                if (string.IsNullOrWhiteSpace(monitor)) continue;
                DisplayConfig saved = config.GetDisplayFor(monitor);
                if (entries.Exists(e => Contains(e.Name, monitor) || (saved != null && e.Config == saved))) continue;
                entries.Add(new DisplayEntry { Name = monitor });
            }

            HashSet<string> ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (DisplayEntry entry in entries)
            {
                if (entry.Config != null) ids.Add(entry.Id);
            }
            foreach (DisplayEntry entry in entries)
            {
                if (entry.Config == null) entry.Id = AgentConfig.UniqueId(entry.Name, "display", ids);
            }
            entries.Sort((a, b) => string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));
            return entries;
        }

        // Whether a profile's display, or any real one for a profile that names none, is among
        // those showing a picture. A stream to a virtual display leaves none of them.
        public static bool IsShowing(AgentConfig config, IEnumerable<string> showing, string monitor)
        {
            return showing.Any(name => !IsVirtual(config, name) &&
                (string.IsNullOrWhiteSpace(monitor) || Contains(name, monitor)));
        }

        private static bool IsVirtual(AgentConfig config, string name)
        {
            return Array.Exists(config.StreamingVirtualDisplayPatterns ?? new string[0], pattern => Contains(name, pattern));
        }
    }
}
