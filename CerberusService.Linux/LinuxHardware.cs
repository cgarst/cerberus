using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // CPU, memory and GPU readings from /proc and /sys, which need no special rights.
    // GPU readings come from amdgpu only.
    internal sealed class LinuxHardware
    {
        private const double BytesPerGb = 1024.0 * 1024.0 * 1024.0;

        private readonly string _cpuName;
        private readonly string _ramName;
        private readonly string _gpuName;
        private readonly string _cpuSensor;
        private readonly string _gpu;
        private readonly string _gpuSensors;
        private ulong _previousBusy;
        private ulong _previousTotal;

        public LinuxHardware()
        {
            _cpuName = ReadCpuName();
            _ramName = ReadRamName();
            _cpuSensor = Directories("/sys/class/hwmon", "hwmon*")
                .FirstOrDefault(d => new[] { "k10temp", "zenpower", "coretemp" }.Contains(Read(d, "name")));
            // With a second GPU built into the processor, the one with the most memory runs games.
            _gpu = Directories("/sys/class/drm", "card*")
                .Where(d => !Path.GetFileName(d).Contains('-'))
                .Select(d => Path.Combine(d, "device"))
                .Where(d => File.Exists(Path.Combine(d, "gpu_busy_percent")))
                .OrderByDescending(d => ReadNumber(d, "mem_info_vram_total") ?? 0)
                .FirstOrDefault();
            if (_gpu != null)
            {
                _gpuSensors = Directories(Path.Combine(_gpu, "hwmon"), "hwmon*").FirstOrDefault();
                _gpuName = ReadGpuName(_gpu);
            }
        }

        public SystemMetricsSnapshot Read()
        {
            SystemMetricsSnapshot snapshot = new SystemMetricsSnapshot
            {
                CpuName = _cpuName,
                CpuPercent = ReadCpuPercent(),
                CpuTempC = Temperature(_cpuSensor, "temp1_input"),
                RamName = _ramName,
                GpuName = _gpuName
            };

            Dictionary<string, double> memory = ReadMemory();
            if (memory.TryGetValue("MemTotal", out double total) && memory.TryGetValue("MemAvailable", out double available) && total > 0)
            {
                snapshot.RamTotalGb = Math.Round(total / (1024 * 1024), 1);
                snapshot.RamUsedGb = Math.Round((total - available) / (1024 * 1024), 1);
                snapshot.RamPercent = Math.Round((total - available) / total * 100, 1);
            }

            if (_gpu != null)
            {
                snapshot.GpuPercent = (int?)ReadNumber(_gpu, "gpu_busy_percent");
                double? used = ReadNumber(_gpu, "mem_info_vram_used");
                double? size = ReadNumber(_gpu, "mem_info_vram_total");
                if (used != null) snapshot.GpuVramUsedGb = Math.Round(used.Value / BytesPerGb, 1);
                if (size != null) snapshot.GpuVramTotalGb = Math.Round(size.Value / BytesPerGb, 1);
                snapshot.GpuTempC = Temperature(_gpuSensors, "temp1_input");
                // amdgpu numbers edge, junction and memory temperatures 1 to 3.
                snapshot.GpuHotspotTempC = Temperature(_gpuSensors, "temp2_input");
            }
            return snapshot;
        }

        // Busy share of all cores since the previous reading.
        private double? ReadCpuPercent()
        {
            string line = ReadLines("/proc/stat").FirstOrDefault();
            if (line == null) return null;
            // user nice system idle iowait irq softirq steal; guest time is already in user.
            ulong[] times = line.Split(' ', StringSplitOptions.RemoveEmptyEntries).Skip(1).Take(8)
                .Select(t => ulong.Parse(t, CultureInfo.InvariantCulture)).ToArray();
            ulong total = times.Aggregate(0UL, (sum, t) => sum + t);
            ulong busy = total - times[3] - times[4];
            double? percent = null;
            if (_previousTotal != 0 && total > _previousTotal)
            {
                percent = Math.Round(Math.Clamp(100.0 * ((double)busy - _previousBusy) / (total - _previousTotal), 0, 100), 1);
            }
            _previousBusy = busy;
            _previousTotal = total;
            return percent;
        }

        // /proc/meminfo values, in kilobytes.
        private static Dictionary<string, double> ReadMemory()
        {
            Dictionary<string, double> values = new Dictionary<string, double>();
            foreach (string line in ReadLines("/proc/meminfo"))
            {
                string[] parts = line.Split(new[] { ':', ' ' }, StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length > 1) values[parts[0]] = double.Parse(parts[1], CultureInfo.InvariantCulture);
            }
            return values;
        }

        private static string ReadCpuName()
        {
            string line = ReadLines("/proc/cpuinfo").FirstOrDefault(l => l.StartsWith("model name", StringComparison.Ordinal));
            return line?.Substring(line.IndexOf(':') + 1).Trim();
        }

        // Installed size and type, such as "32 GB DDR5", from what udev read out of the firmware.
        private static string ReadRamName()
        {
            string properties = Command.Read("udevadm", "info", "--query=property", "/sys/devices/virtual/dmi/id");
            if (properties == null) return null;
            double bytes = 0;
            string type = null;
            foreach (string line in properties.Split('\n'))
            {
                string[] parts = line.Split('=', 2);
                if (parts.Length != 2 || !parts[0].StartsWith("MEMORY_DEVICE_", StringComparison.Ordinal)) continue;
                if (parts[0].EndsWith("_SIZE", StringComparison.Ordinal) && !parts[0].Contains("VOLATILE") &&
                    !parts[0].Contains("CACHE") && !parts[0].Contains("LOGICAL") &&
                    double.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out double size)) bytes += size;
                else if (parts[0].EndsWith("_TYPE", StringComparison.Ordinal) && parts[1].StartsWith("DDR", StringComparison.Ordinal)) type = parts[1];
            }
            if (bytes <= 0) return null;
            return string.Format(CultureInfo.InvariantCulture, "{0:0} GB{1}", bytes / BytesPerGb, type == null ? "" : " " + type);
        }

        // amdgpu.ids lines read "device id, revision, name".
        private static string ReadGpuName(string gpu)
        {
            string device = Read(gpu, "device")?.Replace("0x", "");
            string revision = Read(gpu, "revision")?.Replace("0x", "");
            foreach (string line in ReadLines("/usr/share/libdrm/amdgpu.ids"))
            {
                string[] parts = line.Split(',', 3);
                if (parts.Length == 3 && string.Equals(parts[0].Trim(), device, StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(parts[1].Trim(), revision, StringComparison.OrdinalIgnoreCase)) return parts[2].Trim();
            }
            return "AMD GPU";
        }

        private static int? Temperature(string sensor, string file)
        {
            double? milli = sensor == null ? null : ReadNumber(sensor, file);
            return milli == null ? null : (int)Math.Round(milli.Value / 1000);
        }

        private static string[] Directories(string parent, string pattern)
        {
            return Directory.Exists(parent) ? Directory.GetDirectories(parent, pattern) : Array.Empty<string>();
        }

        private static IEnumerable<string> ReadLines(string path)
        {
            try { return File.ReadAllLines(path); }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException) { return Array.Empty<string>(); }
        }

        private static string Read(string directory, string file)
        {
            return ReadLines(Path.Combine(directory, file)).FirstOrDefault()?.Trim();
        }

        private static double? ReadNumber(string directory, string file)
        {
            return double.TryParse(Read(directory, file), NumberStyles.Float, CultureInfo.InvariantCulture, out double value) ? value : null;
        }
    }
}
