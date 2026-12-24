using System;
using System.Collections.Generic;

namespace RoomAgent
{
    // Idle time is not read yet, so the PC never counts as idle and nothing reverts on its own.
    internal sealed class LinuxIdleMonitor : IIdleMonitor
    {
        public void Sample() { }
        public TimeSpan GetIdleDuration() { return TimeSpan.Zero; }
        public void Reset() { }
    }

    // The game library and its art. Hardware readings are not ported yet.
    internal sealed class LinuxSystemMonitor : ISystemMonitor
    {
        private readonly SteamHeroResolver _steam = new SteamHeroResolver(storeArt: new SteamStoreArtResolver());

        public SystemMetricsSnapshot GetSnapshot() { return null; }
        public IList<SteamGame> GetInstalledGames() { return _steam.GetInstalledGames(); }
        public bool TryGetHeroImage(string key, out byte[] bytes, out string contentType) { return _steam.TryGetHeroImage(key, out bytes, out contentType); }
        public bool TryGetGameArt(string id, out byte[] bytes, out string contentType) { return _steam.TryGetGameArt(id, out bytes, out contentType); }
        public void Dispose() { }
    }
}
