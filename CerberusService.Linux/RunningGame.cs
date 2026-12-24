using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // Steam runs each game it starts, Steam or not, under "reaper SteamLaunch AppId=<id> -- ...".
    internal static class RunningGame
    {
        internal readonly record struct Instance(uint AppId, int Pid, long Started);

        // The most recently started one, if there are several.
        public static bool TryFind(out uint appId, out int pid)
        {
            Instance latest = FindAll().LastOrDefault();
            appId = latest.AppId;
            pid = latest.Pid;
            return appId != 0;
        }

        // Every one of them, oldest first.
        public static List<Instance> FindAll()
        {
            List<Instance> games = new List<Instance>();
            foreach (string directory in Directory.EnumerateDirectories("/proc"))
            {
                if (!int.TryParse(Path.GetFileName(directory), out int id)) continue;
                try
                {
                    string[] args = File.ReadAllText(Path.Combine(directory, "cmdline")).Split('\0');
                    if (args.Length < 3 || Path.GetFileName(args[0]) != "reaper" || args[1] != "SteamLaunch") continue;
                    string value = args.FirstOrDefault(a => a.StartsWith("AppId=", StringComparison.Ordinal));
                    if (value == null || !uint.TryParse(value.Substring("AppId=".Length), out uint found) || found == 0) continue;
                    // Start time in clock ticks: the 20th field after the parenthesized program name.
                    string stat = File.ReadAllText(Path.Combine(directory, "stat"));
                    long started = long.Parse(stat.Substring(stat.LastIndexOf(')') + 2).Split(' ')[19]);
                    games.Add(new Instance(found, id, started));
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // The process ended, or belongs to another user.
                }
            }
            return games.OrderBy(g => g.Started).ToList();
        }
    }
}
