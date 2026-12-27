using System;
using System.Collections.Generic;
using System.Threading;

namespace RoomAgent
{
    // Idle time is not read yet, so the PC never counts as idle and nothing reverts on its own.
    internal sealed class LinuxIdleMonitor : IIdleMonitor
    {
        public void Sample() { }
        public TimeSpan GetIdleDuration() { return TimeSpan.Zero; }
        public void Reset() { }
    }

    // Hardware readings, the running game, frame rate, and the game library with its art.
    internal sealed class LinuxSystemMonitor : ISystemMonitor
    {
        private readonly SteamHeroResolver _steam = new SteamHeroResolver(storeArt: new SteamStoreArtResolver());

        // One reading a second, so the charts cover the last minute.
        private const int HistoryLength = 60;

        private readonly LinuxHardware _hardware = new LinuxHardware();
        private readonly Queue<double?> _fps = new Queue<double?>();
        private readonly Queue<double?> _frametimes = new Queue<double?>();
        private readonly Timer _timer;
        private volatile SystemMetricsSnapshot _latest;

        private readonly DesktopGame _desktopGame;

        public LinuxSystemMonitor(DesktopGame desktopGame)
        {
            _desktopGame = desktopGame;
            MangoHudLog.DeleteOld();
            _latest = Read();
            // Run once per interval, so that readings never overlap.
            _timer = new Timer(_ => Sample(), null, 1000, Timeout.Infinite);
        }

        private void Sample()
        {
            try
            {
                _latest = Read();
                _timer.Change(1000, Timeout.Infinite);
            }
            catch (ObjectDisposedException)
            {
            }
        }

        public SystemMetricsSnapshot GetSnapshot() { return _latest; }

        private SystemMetricsSnapshot Read()
        {
            SystemMetricsSnapshot snapshot = _hardware.Read();
            bool gameRunning = RunningGame.TryFind(out uint appId, out int pid);
            if (gameRunning)
            {
                if (_steam.TryGetGame(appId, out string name, out string heroUrl))
                {
                    snapshot.FrameAppName = name;
                    snapshot.FrameAppHeroUrl = heroUrl;
                    snapshot.FrameAppProcessId = pid;
                }
            }
            else
            {
                _desktopGame.Refresh();
                DesktopGame.Game game = _desktopGame.Current;
                if (game != null)
                {
                    gameRunning = true;
                    snapshot.FrameAppName = game.Name;
                    snapshot.FrameAppIcon = game.Icon;
                    snapshot.FrameAppProcessId = game.Pid;
                }
            }
            if (MangoHudLog.TryRead(gameRunning, out double fps, out double frametime))
            {
                snapshot.Fps = Math.Round(fps, 1);
                snapshot.FrametimeMs = Math.Round(frametime, 2);
            }
            Add(_fps, snapshot.Fps);
            Add(_frametimes, snapshot.FrametimeMs);
            snapshot.FpsHistory = _fps.ToArray();
            snapshot.FrametimeHistoryMs = _frametimes.ToArray();
            return snapshot;
        }
        public bool TryGetGameName(uint appId, out string name) { return _steam.TryGetGame(appId, out name, out _); }
        public IList<SteamGame> GetInstalledGames() { return _steam.GetInstalledGames(); }
        private static void Add(Queue<double?> history, double? value)
        {
            history.Enqueue(value);
            if (history.Count > HistoryLength) history.Dequeue();
        }

        public bool TryGetHeroImage(string key, out byte[] bytes, out string contentType) { return _steam.TryGetHeroImage(key, out bytes, out contentType); }
        public bool TryGetGameArt(string id, out byte[] bytes, out string contentType) { return _steam.TryGetGameArt(id, out bytes, out contentType); }
        public void Dispose() { _timer.Dispose(); }
    }
}
