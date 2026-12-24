using System;
using System.Collections.Generic;

namespace RoomAgent
{
    public class SystemMetricsSnapshot
    {
        public string CpuName { get; set; }
        public double? CpuPercent { get; set; }
        public int? CpuTempC { get; set; }
        public string RamName { get; set; }
        public double? RamPercent { get; set; }
        public double? RamUsedGb { get; set; }
        public double? RamTotalGb { get; set; }
        public int? GpuPercent { get; set; }
        public int? GpuTempC { get; set; }
        public int? GpuHotspotTempC { get; set; }
        public double? GpuVramUsedGb { get; set; }
        public double? GpuVramTotalGb { get; set; }
        public string GpuName { get; set; }
        public double? Fps { get; set; }
        public double? FrametimeMs { get; set; }
        public double?[] FpsHistory { get; set; }
        public double?[] FrametimeHistoryMs { get; set; }
        public string FrameAppName { get; set; }
        public string FrameAppIcon { get; set; }
        public string FrameAppHeroUrl { get; set; }
        public int FrameAppProcessId { get; set; }
        public bool? OsdEnabled { get; set; }
        public string OsdMode { get; set; }
        public string[] AvailableOsdModes { get; set; }
    }

    public interface ISystemMonitor : IDisposable
    {
        SystemMetricsSnapshot GetSnapshot();
        bool TryGetHeroImage(string key, out byte[] bytes, out string contentType);
        IList<SteamGame> GetInstalledGames();
        bool TryGetGameArt(string id, out byte[] bytes, out string contentType);
    }
}
