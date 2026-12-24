using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;

namespace RoomAgent
{
    // What stands in for open windows in Game Mode, which shows one program at a time and has no
    // window manager to ask: the games and other programs Steam is running. Clients know each by
    // the process ID of its "reaper".
    internal sealed class GameModeWindows
    {
        internal delegate bool GameLookup(uint appId, out string name);

        private readonly GameLookup _lookup;
        private readonly ILogger _logger;

        public GameModeWindows(GameLookup lookup, ILogger logger)
        {
            _lookup = lookup;
            _logger = logger;
        }

        public IList<OpenWindowInfo> List()
        {
            return RunningGame.FindAll().Select(game => new OpenWindowInfo
            {
                Hwnd = game.Pid,
                Pid = game.Pid,
                // Clients show this under the title, followed by ".exe".
                ProcessName = "",
                Title = _lookup(game.AppId, out string name) ? name : "Steam app " + game.AppId,
                // Steam installs this icon for games that have a shortcut.
                IconDataUrl = DesktopIcons.Named("steam_icon_" + game.AppId)
            }).ToList();
        }

        // Asks everything under the game's reaper to exit, which then exits itself. A game that
        // ignores the request stays in the list.
        public bool Close(long id)
        {
            RunningGame.Instance game = RunningGame.FindAll().FirstOrDefault(g => g.Pid == id);
            if (game.Pid == 0) return false;

            _logger.Info("Closing Steam app " + game.AppId + ".");
            if (!LinuxGameFreezer.Terminate(game.Pid)) return false;
            // So that the list a client reads next no longer has it.
            Stopwatch waited = Stopwatch.StartNew();
            while (waited.Elapsed < TimeSpan.FromSeconds(3) && RunningGame.FindAll().Any(g => g.Pid == id)) Thread.Sleep(200);
            return true;
        }
    }
}
