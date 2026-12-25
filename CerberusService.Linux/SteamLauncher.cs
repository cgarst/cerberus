using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // Holds a game launch until Steam can take it. Just after a boot or a switch of session Steam
    // is still starting, and a link sent to it then is lost.
    internal sealed class SteamLauncher
    {
        // Longest wait, which allows for Steam updating itself as it starts.
        private static readonly TimeSpan Limit = TimeSpan.FromMinutes(3);
        // On the desktop Steam need not be running, and the link then starts it.
        private static readonly TimeSpan DesktopStartGrace = TimeSpan.FromSeconds(20);
        // A Steam that has run this long is ready even if its log no longer shows the start.
        private static readonly TimeSpan Settled = TimeSpan.FromMinutes(2);

        private readonly ILogger _logger;
        private readonly Action<string> _open;
        private CancellationTokenSource _pending;

        public SteamLauncher(ILogger logger, Action<string> open)
        {
            _logger = logger;
            _open = open;
        }

        private enum State { NotRunning, Starting, Ready }

        // Sends the link now if Steam is ready, or else as soon as it is. A later launch
        // replaces one that is still waiting.
        public void Launch(string link)
        {
            CancellationTokenSource pending = new CancellationTokenSource();
            Interlocked.Exchange(ref _pending, pending)?.Cancel();
            if (Check(GameModeIntegration.IsActive()) == State.Ready)
            {
                _open(link);
                return;
            }
            _logger.Info("Waiting for Steam before sending " + link);
            Task.Run(() => WaitAndOpen(link, pending.Token));
        }

        private void WaitAndOpen(string link, CancellationToken replaced)
        {
            try
            {
                Stopwatch waited = Stopwatch.StartNew();
                while (waited.Elapsed < Limit)
                {
                    if (replaced.WaitHandle.WaitOne(1000)) return;
                    // Asked each time, as the profile can change while waiting.
                    bool gameMode = GameModeIntegration.IsActive();
                    State state = Check(gameMode);
                    if (state == State.Ready || state == State.NotRunning && !gameMode && waited.Elapsed >= DesktopStartGrace)
                    {
                        _logger.Info("Sending " + link + " to Steam");
                        _open(link);
                        return;
                    }
                }
                _logger.Warn("Steam was not ready in time; " + link + " was not sent");
            }
            catch (Exception ex)
            {
                _logger.Error("Could not send " + link + " to Steam", ex);
            }
        }

        // Steam, as the current session runs it: the one for the other session, which may still
        // be closing, does not count.
        private static State Check(bool gameMode)
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            try
            {
                int pid = int.Parse(File.ReadAllText(Path.Combine(home, ".steam", "steam.pid")).Trim(), CultureInfo.InvariantCulture);
                string[] args = File.ReadAllText("/proc/" + pid + "/cmdline").Split('\0');
                if (Path.GetFileName(args[0]) != "steam") return State.NotRunning;
                if (Array.IndexOf(args, "-gamepadui") >= 0 != gameMode) return State.NotRunning;
                using (Process process = Process.GetProcessById(pid))
                {
                    DateTime started = process.StartTime;
                    if (DateTime.Now - started >= Settled) return State.Ready;
                    string log = Path.Combine(home, ".local", "share", "Steam", "logs", "console_log.txt");
                    return LogsStartSince(log, started) ? State.Ready : State.Starting;
                }
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException || ex is FormatException
                || ex is ArgumentException || ex is InvalidOperationException || ex is Win32Exception)
            {
                // No pid file, or the process it names has ended.
                return State.NotRunning;
            }
        }

        // Steam logs "[2026-01-31 12:00:00] System startup time: 2.60 seconds" once it takes links.
        private static bool LogsStartSince(string path, DateTime since)
        {
            // Log times are to the second.
            DateTime earliest = since.AddSeconds(-1);
            using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (StreamReader reader = new StreamReader(stream))
            {
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    if (line.Length > 21 && line.Contains("] System startup time:", StringComparison.Ordinal)
                        && DateTime.TryParseExact(line.Substring(1, 19), "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture,
                            DateTimeStyles.None, out DateTime logged)
                        && logged >= earliest) return true;
                }
            }
            return false;
        }
    }
}
