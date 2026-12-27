using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;

namespace RoomAgent
{
    // Stops a game with SIGSTOP: every process under its "reaper", or a game started without Steam
    // and everything under it. Steam itself keeps running, and so does reaper, which adopts any
    // process whose parent exits. The state is kept on disk so
    // that a game left frozen by a crash or an update is resumed the next time the service starts.
    internal sealed class LinuxGameFreezer
    {
        private const int SigTerm = 15;
        private const int SigCont = 18;
        private const int SigStop = 19;
        private const int NoSuchProcess = 3;

        [DllImport("libc", SetLastError = true)]
        private static extern int kill(int pid, int signal);

        private readonly object _lock = new object();
        private readonly string _statePath;
        private readonly ILogger _logger;
        // Minimizes the windows of these processes and returns the ones it minimized.
        private readonly Func<ICollection<int>, List<long>> _minimize;
        private readonly Action<long> _restore;
        private FrozenGame _frozen;

        public LinuxGameFreezer(string statePath, ILogger logger,
            Func<ICollection<int>, List<long>> minimize, Action<long> restore)
        {
            _statePath = statePath;
            _logger = logger;
            _minimize = minimize;
            _restore = restore;
            try
            {
                if (File.Exists(_statePath)) _frozen = JsonSerializer.Deserialize<FrozenGame>(File.ReadAllText(_statePath));
            }
            catch (Exception ex)
            {
                _logger.Warn("Could not read the frozen game state: " + ex.Message);
            }
        }

        // Null when nothing is frozen, or the frozen game has since been ended.
        public FrozenGame Current
        {
            get
            {
                lock (_lock)
                {
                    if (_frozen != null && StartTime(_frozen.Pid) != _frozen.StartTimeUtcTicks)
                    {
                        // Anything that outlived reaper must not stay stopped.
                        Continue(_frozen);
                        Forget();
                    }
                    return _frozen;
                }
            }
        }

        public bool TryFreeze(int pid, string name, string heroUrl, out string error)
        {
            lock (_lock)
            {
                error = null;
                if (Current != null)
                {
                    if (_frozen.Pid == pid) return true;
                    error = _frozen.Name + " is already frozen.";
                    return false;
                }

                long started = pid > 0 ? StartTime(pid) : 0;
                Dictionary<int, long> processes = started == 0 ? null : Processes(pid);
                if (processes == null || processes.Count == 0)
                {
                    error = "No game is running.";
                    return false;
                }

                // A stopped window cannot minimize itself, so this comes first.
                _frozen = new FrozenGame
                {
                    Pid = pid,
                    Name = name,
                    HeroUrl = heroUrl,
                    StartTimeUtcTicks = started,
                    Windows = _minimize(processes.Keys),
                    Processes = processes
                };
                Save();

                if (!Stop(_frozen))
                {
                    Continue(_frozen);
                    _frozen.Windows.ForEach(_restore);
                    Forget();
                    error = "Could not freeze " + name + ".";
                    return false;
                }

                _logger.Info("Froze " + name + " (" + _frozen.Processes.Count + " processes).");
                return true;
            }
        }

        // Returns the game that was resumed, or null when none was frozen.
        public FrozenGame Resume()
        {
            lock (_lock)
            {
                FrozenGame game = Current;
                if (game == null) return null;

                if (!Continue(game))
                {
                    // Kept as frozen, so that resuming can be tried again.
                    _logger.Warn("Could not resume " + game.Name + ".");
                    return null;
                }
                game.Windows.ForEach(_restore);
                Forget();
                _logger.Info("Resumed " + game.Name + ".");
                return game;
            }
        }

        // A process that is still running can start another, so this looks again until there
        // are no new ones. One with a stop signal on the way cannot start any.
        private bool Stop(FrozenGame game)
        {
            HashSet<int> signalled = new HashSet<int>();
            for (int pass = 0; pass < 20; pass++)
            {
                List<KeyValuePair<int, long>> found = Processes(game.Pid).Where(p => !signalled.Contains(p.Key)).ToList();
                if (found.Count == 0) return true;
                foreach (KeyValuePair<int, long> process in found) game.Processes[process.Key] = process.Value;
                // Saved before stopping, so that a crash here leaves a record of them.
                Save();
                foreach (KeyValuePair<int, long> process in found)
                {
                    if (!Signal(process.Key, SigStop)) return false;
                    signalled.Add(process.Key);
                }
                Thread.Sleep(20);
            }
            return false;
        }

        private bool Continue(FrozenGame game)
        {
            Dictionary<int, long> processes = Processes(game.Pid);
            // A recorded ID may since have been given to another process.
            foreach (KeyValuePair<int, long> process in game.Processes)
            {
                if (StartTime(process.Key) == process.Value) processes[process.Key] = process.Value;
            }
            bool all = true;
            foreach (int pid in processes.Keys) all &= Signal(pid, SigCont);
            return all;
        }

        // True if the signal was sent, or the process has exited.
        private bool Signal(int pid, int signal)
        {
            if (kill(pid, signal) == 0) return true;
            int error = Marshal.GetLastWin32Error();
            if (error == NoSuchProcess) return true;
            _logger.Warn("Could not signal process " + pid + " (error " + error + ").");
            return false;
        }

        // Asks every process under this one to exit. A frozen one has to run again to do so.
        public static bool Terminate(int root)
        {
            bool any = false;
            foreach (int pid in Descendants(root).Keys)
            {
                any |= kill(pid, SigTerm) == 0;
                kill(pid, SigCont);
            }
            return any;
        }

        // What freezing stops. Reaper is left running; a game without one is stopped itself.
        private static Dictionary<int, long> Processes(int root)
        {
            Dictionary<int, long> processes = Descendants(root);
            long started = StartTime(root);
            if (started != 0 && !RunningGame.IsReaper(root)) processes[root] = started;
            return processes;
        }

        // Every process under this one, with its start time.
        private static Dictionary<int, long> Descendants(int root)
        {
            Dictionary<int, List<(int Id, long Started)>> children = new Dictionary<int, List<(int, long)>>();
            foreach (string directory in Directory.EnumerateDirectories("/proc"))
            {
                if (!int.TryParse(Path.GetFileName(directory), out int id) || !TryStat(id, out int parent, out long started)) continue;
                if (!children.TryGetValue(parent, out var list)) children[parent] = list = new List<(int, long)>();
                list.Add((id, started));
            }
            Dictionary<int, long> found = new Dictionary<int, long>();
            Queue<int> parents = new Queue<int>(new[] { root });
            while (parents.Count > 0)
            {
                if (!children.TryGetValue(parents.Dequeue(), out var list)) continue;
                foreach ((int id, long started) in list)
                {
                    if (found.TryAdd(id, started)) parents.Enqueue(id);
                }
            }
            return found;
        }

        // 0 if there is no such process, or it has exited.
        private static long StartTime(int pid)
        {
            return TryStat(pid, out _, out long started) ? started : 0;
        }

        private static bool TryStat(int pid, out int parent, out long started)
        {
            parent = 0;
            started = 0;
            try
            {
                string stat = File.ReadAllText("/proc/" + pid + "/stat");
                // After the parenthesized program name: state, parent, and 20th the start time.
                string[] fields = stat.Substring(stat.LastIndexOf(')') + 2).Split(' ');
                if (fields[0] == "Z" || fields[0] == "X") return false;
                parent = int.Parse(fields[1]);
                started = long.Parse(fields[19]);
                return true;
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
                return false;
            }
        }

        private void Save()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_statePath));
                File.WriteAllText(_statePath, JsonSerializer.Serialize(_frozen));
            }
            catch (Exception ex)
            {
                _logger.Warn("Could not save the frozen game state: " + ex.Message);
            }
        }

        private void Forget()
        {
            _frozen = null;
            try
            {
                File.Delete(_statePath);
            }
            catch (Exception ex)
            {
                _logger.Warn("Could not delete the frozen game state: " + ex.Message);
            }
        }
    }
}
