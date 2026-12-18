using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;

namespace RoomAgent
{
    public sealed class FrozenGame
    {
        public int Pid { get; set; }
        public string Name { get; set; }
        public string HeroUrl { get; set; }
        // Tells the frozen process apart from a later one that was given the same ID.
        public long StartTimeUtcTicks { get; set; }
        // Windows minimized before freezing, to bring back afterwards.
        public List<long> Windows { get; set; } = new List<long>();
    }

    // Suspends one game at a time. The state is kept on disk so that a game left
    // frozen by a crash or an update is resumed the next time the app starts.
    internal sealed class GameFreezer
    {
        private const uint ProcessSuspendResume = 0x0800;
        private const int SwMinimize = 6;
        private const int SwRestore = 9;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint access, bool inheritHandle, int processId);
        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);
        [DllImport("ntdll.dll")]
        private static extern int NtSuspendProcess(IntPtr process);
        [DllImport("ntdll.dll")]
        private static extern int NtResumeProcess(IntPtr process);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern bool ShowWindowAsync(IntPtr hWnd, int command);

        private readonly object _lock = new object();
        private readonly string _statePath;
        private readonly ILogger _logger;
        private FrozenGame _frozen;

        public GameFreezer(string statePath, ILogger logger)
        {
            _statePath = statePath;
            _logger = logger;
            try
            {
                if (!string.IsNullOrEmpty(_statePath) && File.Exists(_statePath))
                {
                    _frozen = JsonSerializer.Deserialize<FrozenGame>(File.ReadAllText(_statePath));
                }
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
                    if (_frozen != null && StartTicks(_frozen.Pid) != _frozen.StartTimeUtcTicks)
                    {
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

                long started = pid > 0 ? StartTicks(pid) : 0;
                if (started == 0 || pid == Environment.ProcessId || IsShell(pid))
                {
                    error = "No game is running.";
                    return false;
                }

                string refused = "Windows did not allow freezing " + name +
                    ". Games that run as administrator or use anti-cheat can't be frozen.";
                IntPtr process = OpenProcess(ProcessSuspendResume, false, pid);
                if (process == IntPtr.Zero)
                {
                    _logger.Warn("Could not open " + name + " to freeze it: " + new Win32Exception().Message);
                    error = refused;
                    return false;
                }

                try
                {
                    // A suspended window cannot minimize itself, so this comes first.
                    FrozenGame game = new FrozenGame
                    {
                        Pid = pid,
                        Name = name,
                        HeroUrl = heroUrl,
                        StartTimeUtcTicks = started,
                        Windows = Minimize(pid)
                    };
                    _frozen = game;
                    Save();

                    int status = NtSuspendProcess(process);
                    if (status != 0)
                    {
                        _logger.Warn("Freezing " + name + " failed with status 0x" + status.ToString("X8"));
                        Restore(game.Windows);
                        Forget();
                        error = refused;
                        return false;
                    }

                    _logger.Info("Froze " + name + " (pid " + pid + ").");
                    return true;
                }
                finally
                {
                    CloseHandle(process);
                }
            }
        }

        // Returns the game that was resumed, or null when none was frozen.
        public FrozenGame Resume()
        {
            lock (_lock)
            {
                FrozenGame game = Current;
                if (game == null) return null;

                IntPtr process = OpenProcess(ProcessSuspendResume, false, game.Pid);
                if (process == IntPtr.Zero)
                {
                    // Kept as frozen, so that resuming can be tried again.
                    _logger.Warn("Could not open " + game.Name + " to resume it: " + new Win32Exception().Message);
                    return null;
                }
                try
                {
                    int status = NtResumeProcess(process);
                    if (status != 0)
                    {
                        _logger.Warn("Resuming " + game.Name + " failed with status 0x" + status.ToString("X8"));
                        return null;
                    }
                }
                finally
                {
                    CloseHandle(process);
                }

                Restore(game.Windows);
                Forget();
                _logger.Info("Resumed " + game.Name + " (pid " + game.Pid + ").");
                return game;
            }
        }

        public bool OwnsWindow(long hwnd)
        {
            FrozenGame game = Current;
            uint pid;
            GetWindowThreadProcessId(new IntPtr(hwnd), out pid);
            return game != null && pid == game.Pid;
        }

        private static long StartTicks(int pid)
        {
            try
            {
                using (Process process = Process.GetProcessById(pid))
                {
                    return process.HasExited ? 0 : process.StartTime.ToUniversalTime().Ticks;
                }
            }
            catch (Exception ex) when (ex is ArgumentException || ex is InvalidOperationException || ex is Win32Exception)
            {
                return 0;
            }
        }

        private static bool IsShell(int pid)
        {
            using (Process process = Process.GetProcessById(pid))
            {
                string name = process.ProcessName;
                return name.Equals("explorer", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("dwm", StringComparison.OrdinalIgnoreCase);
            }
        }

        private static List<long> Minimize(int pid)
        {
            List<long> windows = new List<long>();
            EnumWindows((hWnd, lParam) =>
            {
                uint owner;
                GetWindowThreadProcessId(hWnd, out owner);
                if (owner == pid && IsWindowVisible(hWnd) && !IsIconic(hWnd))
                {
                    ShowWindowAsync(hWnd, SwMinimize);
                    windows.Add(hWnd.ToInt64());
                }
                return true;
            }, IntPtr.Zero);

            // Give the game a moment to act on it while it can still run.
            for (int i = 0; i < 20 && windows.Exists(w => !IsIconic(new IntPtr(w))); i++)
            {
                Thread.Sleep(50);
            }
            return windows;
        }

        private static void Restore(List<long> windows)
        {
            foreach (long window in windows)
            {
                ShowWindowAsync(new IntPtr(window), SwRestore);
            }
        }

        private void Save()
        {
            try
            {
                if (!string.IsNullOrEmpty(_statePath))
                {
                    File.WriteAllText(_statePath, JsonSerializer.Serialize(_frozen));
                }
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
                if (!string.IsNullOrEmpty(_statePath))
                {
                    File.Delete(_statePath);
                }
            }
            catch (Exception ex)
            {
                _logger.Warn("Could not delete the frozen game state: " + ex.Message);
            }
        }
    }
}
