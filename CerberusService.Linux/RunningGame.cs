using System;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // Steam runs each game it starts, Steam or not, under "reaper SteamLaunch AppId=<id> -- ...".
    internal static class RunningGame
    {
        // The most recently started one, if there are several.
        public static bool TryFind(out uint appId, out int pid)
        {
            appId = 0;
            pid = 0;
            long latest = -1;
            foreach (string directory in Directory.EnumerateDirectories("/proc"))
            {
                if (!int.TryParse(Path.GetFileName(directory), out int id)) continue;
                try
                {
                    string[] args = File.ReadAllText(Path.Combine(directory, "cmdline")).Split('\0');
                    if (args.Length < 3 || Path.GetFileName(args[0]) != "reaper" || args[1] != "SteamLaunch") continue;
                    string value = args.FirstOrDefault(a => a.StartsWith("AppId=", StringComparison.Ordinal));
                    if (value == null || !uint.TryParse(value.Substring("AppId=".Length), out uint found)) continue;
                    // Start time in clock ticks: the 20th field after the parenthesized program name.
                    string stat = File.ReadAllText(Path.Combine(directory, "stat"));
                    long started = long.Parse(stat.Substring(stat.LastIndexOf(')') + 2).Split(' ')[19]);
                    if (started <= latest) continue;
                    latest = started;
                    appId = found;
                    pid = id;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // The process ended, or belongs to another user.
                }
            }
            return appId != 0;
        }
    }
}
