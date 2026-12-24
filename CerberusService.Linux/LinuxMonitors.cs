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

    // Hardware readings, the game library and its art. The running game and frame rate are not ported yet.
    internal sealed class LinuxSystemMonitor : ISystemMonitor
    {
        private readonly SteamHeroResolver _steam = new SteamHeroResolver(storeArt: new SteamStoreArtResolver());

        private readonly LinuxHardware _hardware = new LinuxHardware();
        private readonly Timer _timer;
        private volatile SystemMetricsSnapshot _latest;

        public LinuxSystemMonitor()
        {
            _latest = _hardware.Read();
            // Run once per interval, so that readings never overlap.
            _timer = new Timer(_ => Sample(), null, 1000, Timeout.Infinite);
        }

        private void Sample()
        {
            try
            {
                _latest = _hardware.Read();
                _timer.Change(1000, Timeout.Infinite);
            }
            catch (ObjectDisposedException)
            {
            }
        }

        public SystemMetricsSnapshot GetSnapshot() { return _latest; }
        public IList<SteamGame> GetInstalledGames() { return _steam.GetInstalledGames(); }
        public bool TryGetHeroImage(string key, out byte[] bytes, out string contentType) { return _steam.TryGetHeroImage(key, out bytes, out contentType); }
        public bool TryGetGameArt(string id, out byte[] bytes, out string contentType) { return _steam.TryGetGameArt(id, out bytes, out contentType); }
        public void Dispose() { _timer.Dispose(); }
    }
}
