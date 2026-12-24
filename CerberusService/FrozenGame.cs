using System;
using System.Collections.Generic;

namespace RoomAgent
{
    public sealed class FrozenGame
    {
        public int Pid { get; set; }
        public string Name { get; set; }
        public string HeroUrl { get; set; }
        // Tells the frozen process apart from a later one that was given the same ID.
        // On Linux, in clock ticks since boot.
        public long StartTimeUtcTicks { get; set; }
        // Windows minimized before freezing, to bring back afterwards.
        public List<long> Windows { get; set; } = new List<long>();
        // Linux only: each stopped process and its start time.
        public Dictionary<int, long> Processes { get; set; } = new Dictionary<int, long>();
    }
}
