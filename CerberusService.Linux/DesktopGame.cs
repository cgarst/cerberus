using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // A game started on the desktop without Steam, which has no "reaper" to find it by. It is
    // taken to be a fullscreen window of a program that does not say it is something else, and
    // stays the game while it has a window, so that leaving fullscreen does not lose it.
    internal sealed class DesktopGame
    {
        internal sealed record Game(int Pid, string Name, string Icon);

        // Fullscreen programs from the games menu that only start or stream games.
        private static readonly string[] Launchers =
        {
            "steam", "steamwebhelper", "heroic", "com.heroicgameslauncher.hgl", "lutris", "net.lutris.Lutris"
        };

        // Asking KWin starts several processes, so it is not done at every reading.
        private static readonly TimeSpan Interval = TimeSpan.FromSeconds(5);

        private readonly KWinWindows _windows;
        private readonly ILogger _logger;
        private DateTime _looked;
        private volatile Game _current;

        public DesktopGame(KWinWindows windows, ILogger logger)
        {
            _windows = windows;
            _logger = logger;
        }

        // Null when there is none.
        public Game Current
        {
            get
            {
                Game game = _current;
                return game != null && Directory.Exists("/proc/" + game.Pid) ? game : null;
            }
        }

        public void Refresh()
        {
            if (DateTime.UtcNow - _looked < Interval) return;
            _looked = DateTime.UtcNow;

            try
            {
                Look();
            }
            catch (Exception ex)
            {
                _logger.Error("Could not look for a game on the desktop", ex);
            }
        }

        private void Look()
        {
            // None in Game Mode, where every game is started by Steam.
            List<KWinWindows.Window> windows = _windows.Windows();
            KWinWindows.Window found = windows.Where(w => w.fullScreen && IsGame(w)).OrderByDescending(w => w.active).FirstOrDefault();
            Game current = Current;
            // Another fullscreen window takes over only when it is the one in front.
            if (current != null && windows.Any(w => w.pid == current.Pid) && (found == null || !found.active)) return;
            _current = found == null ? null : Describe(found);
        }

        private static bool IsGame(KWinWindows.Window window)
        {
            string id = Id(window);
            if (window.pid <= 0 || Launchers.Contains(id, StringComparer.OrdinalIgnoreCase)) return false;
            // Games run through Wine, or straight from a folder, often have no desktop entry or categories.
            string categories = null;
            DesktopIcons.EntryFor(id)?.TryGetValue("Categories", out categories);
            return string.IsNullOrEmpty(categories) || categories.Split(';').Contains("Game");
        }

        private static Game Describe(KWinWindows.Window window)
        {
            string name = null;
            DesktopIcons.EntryFor(Id(window))?.TryGetValue("Name", out name);
            return new Game(window.pid, string.IsNullOrEmpty(name) ? window.title : name, DesktopIcons.ForApp(Id(window)));
        }

        private static string Id(KWinWindows.Window window)
        {
            return string.IsNullOrEmpty(window.desktopFile) ? window.app : window.desktopFile;
        }
    }
}
