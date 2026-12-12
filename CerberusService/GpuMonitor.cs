using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace RoomAgent
{
    internal sealed class GpuAdapter
    {
        public long Luid;
        public uint VendorId;
        public string Name;
        public double? DedicatedVramGb;
    }

    internal struct GpuEngineSample
    {
        public long Luid;
        public uint ProcessId;
        public int Engine;
        public string EngineType;
        public double Percent;
    }

    internal sealed class GpuReading
    {
        public string Name;
        public int? Percent;
        public int? TempC;
        public int? HotspotTempC;
        public double? VramUsedGb;
        public double? VramTotalGb;
    }

    /// <summary>
    /// Picks the GPU that is doing the work: the one the game renders on,
    /// otherwise the busiest one.
    /// </summary>
    internal sealed class GpuSelector
    {
        // While no game is running, another GPU has to stay ahead by this much for
        // this many samples before the display moves to it.
        private const double SwitchMarginPercent = 5.0;
        private const int SwitchSamples = 3;

        private long? _current;
        private long? _challenger;
        private int _challengerSamples;

        public long? Select(IList<GpuAdapter> adapters, IList<GpuEngineSample> samples, uint gameProcessId)
        {
            if (adapters == null || adapters.Count == 0)
            {
                return null;
            }

            if (gameProcessId != 0)
            {
                long? gameLuid = Busiest(adapters, Loads(samples, gameProcessId));
                if (gameLuid.HasValue)
                {
                    return Switch(gameLuid.Value);
                }
            }

            Dictionary<long, double> loads = Loads(samples, 0);
            long? busiest = Busiest(adapters, loads);

            if (!_current.HasValue || !Contains(adapters, _current.Value))
            {
                // Nothing to go on yet: assume the card with the most memory.
                return Switch(busiest ?? Largest(adapters));
            }

            if (!busiest.HasValue || busiest.Value == _current.Value ||
                Load(loads, busiest.Value) < Load(loads, _current.Value) + SwitchMarginPercent)
            {
                _challenger = null;
                return _current;
            }

            if (_challenger != busiest)
            {
                _challenger = busiest;
                _challengerSamples = 0;
            }
            _challengerSamples++;
            return _challengerSamples >= SwitchSamples ? Switch(busiest.Value) : _current;
        }

        private long? Switch(long luid)
        {
            _current = luid;
            _challenger = null;
            return _current;
        }

        /// <summary>
        /// Load per adapter, taken from its busiest engine as Task Manager does.
        /// Copy engines are ignored: on hybrid laptops they only move finished
        /// frames between GPUs.
        /// </summary>
        public static Dictionary<long, double> Loads(IList<GpuEngineSample> samples, uint processId)
        {
            Dictionary<long, double> loads = new Dictionary<long, double>();
            if (samples == null)
            {
                return loads;
            }

            Dictionary<(long, int), double> engines = new Dictionary<(long, int), double>();
            foreach (GpuEngineSample sample in samples)
            {
                if ((processId != 0 && sample.ProcessId != processId) ||
                    string.Equals(sample.EngineType, "Copy", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                (long, int) key = (sample.Luid, sample.Engine);
                double total;
                engines.TryGetValue(key, out total);
                engines[key] = total + sample.Percent;
            }

            foreach (KeyValuePair<(long, int), double> engine in engines)
            {
                long luid = engine.Key.Item1;
                double percent = Math.Min(engine.Value, 100.0);
                if (percent > Load(loads, luid))
                {
                    loads[luid] = percent;
                }
            }
            return loads;
        }

        private static double Load(Dictionary<long, double> loads, long luid)
        {
            double value;
            return loads.TryGetValue(luid, out value) ? value : 0.0;
        }

        private static long? Busiest(IList<GpuAdapter> adapters, Dictionary<long, double> loads)
        {
            long? best = null;
            double bestLoad = 0.0;
            foreach (GpuAdapter adapter in adapters)
            {
                double load = Load(loads, adapter.Luid);
                if (load > bestLoad)
                {
                    bestLoad = load;
                    best = adapter.Luid;
                }
            }
            return best;
        }

        private static long Largest(IList<GpuAdapter> adapters)
        {
            GpuAdapter best = adapters[0];
            foreach (GpuAdapter adapter in adapters)
            {
                if ((adapter.DedicatedVramGb ?? 0) > (best.DedicatedVramGb ?? 0))
                {
                    best = adapter;
                }
            }
            return best.Luid;
        }

        private static bool Contains(IList<GpuAdapter> adapters, long luid)
        {
            foreach (GpuAdapter adapter in adapters)
            {
                if (adapter.Luid == luid)
                {
                    return true;
                }
            }
            return false;
        }
    }

    /// <summary>
    /// GPU telemetry. Windows performance counters say which adapter is in use
    /// (any vendor); NVML or AMD ADL then supply that adapter's sensor readings.
    /// Not thread safe.
    /// </summary>
    internal sealed class GpuMonitor : IDisposable
    {
        private const uint VendorNvidia = 0x10DE;
        private const uint VendorAmd = 0x1002;
        private static readonly TimeSpan AdapterRefreshInterval = TimeSpan.FromSeconds(30);

        private readonly ILogger _logger;
        private readonly GpuSelector _selector = new GpuSelector();
        private readonly GpuCounters _counters;
        private readonly NvmlReader _nvml;
        private readonly AdlReader _adl;
        private List<GpuAdapter> _adapters = new List<GpuAdapter>();
        private DateTime _adaptersReadUtc;

        public GpuMonitor(ILogger logger)
        {
            _logger = logger;
            _counters = new GpuCounters(logger);
            _nvml = new NvmlReader(logger);
            _adl = new AdlReader(logger);
            RefreshAdapters();
        }

        public GpuReading Read(uint gameProcessId)
        {
            List<GpuEngineSample> samples = _counters.Collect();

            // Adapters come and go with driver updates and eGPUs.
            if (DateTime.UtcNow - _adaptersReadUtc >= AdapterRefreshInterval)
            {
                RefreshAdapters();
            }

            long? luid = _selector.Select(_adapters, samples, gameProcessId);
            GpuAdapter adapter = _adapters.Find(a => a.Luid == luid);
            if (adapter == null)
            {
                return null;
            }

            GpuReading reading = new GpuReading
            {
                Name = adapter.Name,
                VramTotalGb = adapter.DedicatedVramGb,
                VramUsedGb = _counters.DedicatedVramUsedGb(adapter.Luid)
            };
            if (samples.Count > 0)
            {
                double load;
                GpuSelector.Loads(samples, 0).TryGetValue(adapter.Luid, out load);
                reading.Percent = (int)Math.Round(load);
            }

            // Only the selected GPU is queried, so an idle laptop dGPU can stay asleep.
            if (adapter.VendorId == VendorNvidia)
            {
                _nvml.Fill(adapter.Name, reading);
            }
            else if (adapter.VendorId == VendorAmd)
            {
                _adl.Fill(adapter.Name, reading);
            }
            return reading;
        }

        private void RefreshAdapters()
        {
            _adaptersReadUtc = DateTime.UtcNow;
            try
            {
                _adapters = DxgiAdapters.Enumerate();
            }
            catch (Exception ex)
            {
                if (_logger != null) _logger.Warn("Could not list GPUs: " + ex.Message);
            }
        }

        public void Dispose()
        {
            _counters.Dispose();
            _nvml.Dispose();
            _adl.Dispose();
        }
    }

    internal static class DxgiAdapters
    {
        private const uint AdapterFlagSoftware = 2;
        private const int EnumAdapters1Slot = 12;
        private const int GetDesc1Slot = 10;

        public static List<GpuAdapter> Enumerate()
        {
            List<GpuAdapter> adapters = new List<GpuAdapter>();
            Guid factoryId = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
            IntPtr factory;
            Marshal.ThrowExceptionForHR(CreateDXGIFactory1(ref factoryId, out factory));
            try
            {
                EnumAdapters1Delegate enumAdapters = Method<EnumAdapters1Delegate>(factory, EnumAdapters1Slot);
                IntPtr adapter;
                for (uint i = 0; enumAdapters(factory, i, out adapter) == 0; i++)
                {
                    try
                    {
                        AdapterDesc1 desc;
                        if (Method<GetDesc1Delegate>(adapter, GetDesc1Slot)(adapter, out desc) != 0 ||
                            (desc.Flags & AdapterFlagSoftware) != 0)
                        {
                            continue;
                        }

                        ulong vramBytes = desc.DedicatedVideoMemory.ToUInt64();
                        adapters.Add(new GpuAdapter
                        {
                            Luid = ((long)desc.LuidHigh << 32) | desc.LuidLow,
                            VendorId = desc.VendorId,
                            Name = desc.Description.Trim(),
                            DedicatedVramGb = vramBytes > 0
                                ? Math.Round(vramBytes / (1024.0 * 1024.0 * 1024.0), 1)
                                : (double?)null
                        });
                    }
                    finally
                    {
                        Marshal.Release(adapter);
                    }
                }
            }
            finally
            {
                Marshal.Release(factory);
            }
            return adapters;
        }

        private static T Method<T>(IntPtr comObject, int slot)
        {
            IntPtr vtable = Marshal.ReadIntPtr(comObject);
            return Marshal.GetDelegateForFunctionPointer<T>(Marshal.ReadIntPtr(vtable, slot * IntPtr.Size));
        }

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int EnumAdapters1Delegate(IntPtr factory, uint index, out IntPtr adapter);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int GetDesc1Delegate(IntPtr adapter, out AdapterDesc1 desc);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct AdapterDesc1
        {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string Description;
            public uint VendorId;
            public uint DeviceId;
            public uint SubSysId;
            public uint Revision;
            public UIntPtr DedicatedVideoMemory;
            public UIntPtr DedicatedSystemMemory;
            public UIntPtr SharedSystemMemory;
            public uint LuidLow;
            public int LuidHigh;
            public uint Flags;
        }

        [DllImport("dxgi.dll")]
        private static extern int CreateDXGIFactory1(ref Guid riid, out IntPtr factory);
    }

    /// <summary>The "GPU Engine" and "GPU Adapter Memory" performance counters.</summary>
    internal sealed class GpuCounters : IDisposable
    {
        private const uint PdhFmtDouble = 0x00000200;
        private const uint PdhFmtNoCap100 = 0x00008000;
        private const uint PdhMoreData = 0x800007D2;

        private static readonly Regex EngineInstance = new Regex(
            @"^pid_(\d+)_luid_0x([0-9A-Fa-f]+)_0x([0-9A-Fa-f]+)_phys_\d+_eng_(\d+)_engtype_(.*)$");
        private static readonly Regex MemoryInstance = new Regex(
            @"^luid_0x([0-9A-Fa-f]+)_0x([0-9A-Fa-f]+)_phys_\d+");

        private IntPtr _query;
        private IntPtr _engineCounter;
        private IntPtr _memoryCounter;
        private readonly Dictionary<long, double> _vramUsedBytes = new Dictionary<long, double>();

        public GpuCounters(ILogger logger)
        {
            if (PdhOpenQuery(null, IntPtr.Zero, out _query) != 0)
            {
                _query = IntPtr.Zero;
            }
            else if (PdhAddEnglishCounter(_query, @"\GPU Engine(*)\Utilization Percentage", IntPtr.Zero, out _engineCounter) != 0)
            {
                Dispose();
            }
            else
            {
                PdhAddEnglishCounter(_query, @"\GPU Adapter Memory(*)\Dedicated Usage", IntPtr.Zero, out _memoryCounter);
                // Utilization is a rate, so it needs an earlier sample to compare against.
                PdhCollectQueryData(_query);
            }

            if (_query == IntPtr.Zero && logger != null)
            {
                logger.Warn("GPU performance counters unavailable; cannot tell which GPU is in use.");
            }
        }

        public List<GpuEngineSample> Collect()
        {
            List<GpuEngineSample> samples = new List<GpuEngineSample>();
            _vramUsedBytes.Clear();
            if (_query == IntPtr.Zero || PdhCollectQueryData(_query) != 0)
            {
                return samples;
            }

            foreach (KeyValuePair<string, double> value in Values(_engineCounter))
            {
                Match m = EngineInstance.Match(value.Key);
                if (m.Success)
                {
                    samples.Add(new GpuEngineSample
                    {
                        ProcessId = uint.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture),
                        Luid = Luid(m.Groups[2].Value, m.Groups[3].Value),
                        Engine = int.Parse(m.Groups[4].Value, CultureInfo.InvariantCulture),
                        EngineType = m.Groups[5].Value,
                        Percent = value.Value
                    });
                }
            }

            foreach (KeyValuePair<string, double> value in Values(_memoryCounter))
            {
                Match m = MemoryInstance.Match(value.Key);
                if (m.Success)
                {
                    _vramUsedBytes[Luid(m.Groups[1].Value, m.Groups[2].Value)] = value.Value;
                }
            }
            return samples;
        }

        public double? DedicatedVramUsedGb(long luid)
        {
            double bytes;
            return _vramUsedBytes.TryGetValue(luid, out bytes)
                ? Math.Round(bytes / (1024.0 * 1024.0 * 1024.0), 1)
                : (double?)null;
        }

        private static long Luid(string high, string low)
        {
            return ((long)Convert.ToUInt32(high, 16) << 32) | Convert.ToUInt32(low, 16);
        }

        private static List<KeyValuePair<string, double>> Values(IntPtr counter)
        {
            List<KeyValuePair<string, double>> values = new List<KeyValuePair<string, double>>();
            if (counter == IntPtr.Zero)
            {
                return values;
            }

            uint format = PdhFmtDouble | PdhFmtNoCap100;
            uint size = 0;
            uint count;
            if (PdhGetFormattedCounterArray(counter, format, ref size, out count, IntPtr.Zero) != PdhMoreData || size == 0)
            {
                return values;
            }

            IntPtr buffer = Marshal.AllocHGlobal((int)size);
            try
            {
                if (PdhGetFormattedCounterArray(counter, format, ref size, out count, buffer) != 0)
                {
                    return values;
                }

                int itemSize = Marshal.SizeOf<CounterItem>();
                for (int i = 0; i < count; i++)
                {
                    CounterItem item = Marshal.PtrToStructure<CounterItem>(IntPtr.Add(buffer, i * itemSize));
                    // 0 = valid data, 1 = new data
                    if (item.Status == 0 || item.Status == 1)
                    {
                        values.Add(new KeyValuePair<string, double>(Marshal.PtrToStringUni(item.Name), item.Value));
                    }
                }
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
            return values;
        }

        public void Dispose()
        {
            if (_query != IntPtr.Zero)
            {
                PdhCloseQuery(_query);
                _query = IntPtr.Zero;
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CounterItem
        {
            public IntPtr Name;
            public uint Status;
            public double Value;
        }

        [DllImport("pdh.dll", CharSet = CharSet.Unicode, EntryPoint = "PdhOpenQueryW")]
        private static extern uint PdhOpenQuery(string dataSource, IntPtr userData, out IntPtr query);

        [DllImport("pdh.dll", CharSet = CharSet.Unicode, EntryPoint = "PdhAddEnglishCounterW")]
        private static extern uint PdhAddEnglishCounter(IntPtr query, string path, IntPtr userData, out IntPtr counter);

        [DllImport("pdh.dll")]
        private static extern uint PdhCollectQueryData(IntPtr query);

        [DllImport("pdh.dll", EntryPoint = "PdhGetFormattedCounterArrayW")]
        private static extern uint PdhGetFormattedCounterArray(IntPtr counter, uint format, ref uint bufferSize, out uint itemCount, IntPtr buffer);

        [DllImport("pdh.dll")]
        private static extern uint PdhCloseQuery(IntPtr query);
    }

    /// <summary>NVIDIA sensors through nvml.dll, which ships with the driver.</summary>
    internal sealed class NvmlReader : IDisposable
    {
        private const int TemperatureGpu = 0;

        private readonly ILogger _logger;
        private bool _initialized;
        private bool _unavailable;

        public NvmlReader(ILogger logger)
        {
            _logger = logger;
        }

        public void Fill(string adapterName, GpuReading reading)
        {
            if (_unavailable)
            {
                return;
            }

            try
            {
                if (!_initialized)
                {
                    if (nvmlInit_v2() != 0)
                    {
                        return;
                    }
                    _initialized = true;
                }

                IntPtr device = FindDevice(adapterName);
                if (device == IntPtr.Zero)
                {
                    // The driver may have restarted; initialize again next time.
                    Shutdown();
                    return;
                }

                Utilization utilization;
                if (nvmlDeviceGetUtilizationRates(device, out utilization) == 0)
                {
                    reading.Percent = (int)Math.Min(utilization.Gpu, 100u);
                }

                uint temperature;
                if (nvmlDeviceGetTemperature(device, TemperatureGpu, out temperature) == 0)
                {
                    reading.TempC = (int)temperature;
                }

                MemoryInfo memory;
                if (nvmlDeviceGetMemoryInfo(device, out memory) == 0 && memory.Total > 0)
                {
                    const double bytesPerGb = 1024.0 * 1024.0 * 1024.0;
                    reading.VramTotalGb = Math.Round(memory.Total / bytesPerGb, 1);
                    reading.VramUsedGb = Math.Round(memory.Used / bytesPerGb, 1);
                }
            }
            catch (Exception ex) when (ex is DllNotFoundException || ex is EntryPointNotFoundException)
            {
                _unavailable = true;
                if (_logger != null) _logger.Warn("NVIDIA NVML unavailable: " + ex.Message);
            }
        }

        private static IntPtr FindDevice(string adapterName)
        {
            uint count;
            if (nvmlDeviceGetCount_v2(out count) != 0)
            {
                return IntPtr.Zero;
            }

            IntPtr first = IntPtr.Zero;
            for (uint i = 0; i < count; i++)
            {
                IntPtr device;
                if (nvmlDeviceGetHandleByIndex_v2(i, out device) != 0)
                {
                    continue;
                }
                byte[] name = new byte[96];
                if (nvmlDeviceGetName(device, name, (uint)name.Length) == 0 &&
                    string.Equals(Encoding.UTF8.GetString(name).TrimEnd('\0'), adapterName, StringComparison.OrdinalIgnoreCase))
                {
                    return device;
                }
                if (first == IntPtr.Zero)
                {
                    first = device;
                }
            }
            return first;
        }

        private void Shutdown()
        {
            if (_initialized)
            {
                nvmlShutdown();
                _initialized = false;
            }
        }

        public void Dispose()
        {
            Shutdown();
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Utilization
        {
            public uint Gpu;
            public uint Memory;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MemoryInfo
        {
            public ulong Total;
            public ulong Free;
            public ulong Used;
        }

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlInit_v2();

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlShutdown();

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlDeviceGetCount_v2(out uint count);

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlDeviceGetHandleByIndex_v2(uint index, out IntPtr device);

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlDeviceGetName(IntPtr device, byte[] name, uint length);

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlDeviceGetUtilizationRates(IntPtr device, out Utilization utilization);

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlDeviceGetTemperature(IntPtr device, int sensorType, out uint temperature);

        [DllImport("nvml.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int nvmlDeviceGetMemoryInfo(IntPtr device, out MemoryInfo memory);
    }

    /// <summary>AMD sensors through the driver's ADL library.</summary>
    internal sealed class AdlReader : IDisposable
    {
        // AMD ADL PMLog sensor IDs (adl_structures.h -> ADL_PMLOG_SENSORS)
        private const int SensorTempEdge = 8;
        private const int SensorTempHotspot = 9;
        private const int SensorActivityGfx = 19;

        // Keep delegate alive for the lifetime of ADL2_Main_Control_Create
        private static readonly MallocCallback MallocDelegate = Malloc;

        private readonly ILogger _logger;
        private bool _unavailable;
        private bool _warned;
        private IntPtr _context = IntPtr.Zero;
        private int _adapterIndex = -1;
        private string _adapterName;

        public AdlReader(ILogger logger)
        {
            _logger = logger;
        }

        public void Fill(string adapterName, GpuReading reading)
        {
            if (_unavailable)
            {
                return;
            }

            try
            {
                if (_context != IntPtr.Zero && _adapterName != adapterName)
                {
                    Destroy();
                }
                if (_context == IntPtr.Zero && !Init(adapterName))
                {
                    return;
                }

                int vramUsedMb;
                if (ADL2_Adapter_DedicatedVRAMUsage_Get(_context, _adapterIndex, out vramUsedMb) == 0 && vramUsedMb >= 0)
                {
                    reading.VramUsedGb = Math.Round(vramUsedMb / 1024.0, 1);
                }

                AdlMemoryInfoX4 memory;
                if (ADL2_Adapter_MemoryInfoX4_Get(_context, _adapterIndex, out memory) == 0 && memory.iMemorySize > 0)
                {
                    reading.VramTotalGb = Math.Round(memory.iMemorySize / (1024.0 * 1024.0 * 1024.0), 1);
                }

                PmLogData data = new PmLogData();
                data.size = Marshal.SizeOf(typeof(PmLogData));
                data.sensors = new SensorData[256];

                if (ADL2_New_QueryPMLogData_Get(_context, _adapterIndex, ref data) == 0 && data.sensors != null)
                {
                    if (data.sensors[SensorActivityGfx].supported != 0)
                    {
                        reading.Percent = Math.Max(0, Math.Min(100, data.sensors[SensorActivityGfx].value));
                    }
                    if (data.sensors[SensorTempEdge].supported != 0)
                    {
                        reading.TempC = data.sensors[SensorTempEdge].value;
                    }
                    if (data.sensors[SensorTempHotspot].supported != 0)
                    {
                        reading.HotspotTempC = data.sensors[SensorTempHotspot].value;
                    }
                }
                else
                {
                    // Driver or display topology may have reset; re-init on next sample
                    Destroy();
                }
            }
            catch (Exception ex) when (ex is DllNotFoundException || ex is EntryPointNotFoundException)
            {
                _unavailable = true;
                if (_logger != null) _logger.Warn("AMD ADL2 unavailable: " + ex.Message);
            }
            catch (Exception ex)
            {
                Destroy();
                if (!_warned && _logger != null)
                {
                    _warned = true;
                    _logger.Warn("AMD ADL2 telemetry error: " + ex.Message);
                }
            }
        }

        private bool Init(string adapterName)
        {
            IntPtr context;
            if (ADL2_Main_Control_Create(MallocDelegate, 1, out context) != 0 || context == IntPtr.Zero)
            {
                return false;
            }

            int count;
            if (ADL2_Adapter_NumberOfAdapters_Get(context, out count) != 0 || count <= 0)
            {
                ADL2_Main_Control_Destroy(context);
                return false;
            }

            int structSize = Marshal.SizeOf(typeof(AdlAdapterInfo));
            IntPtr buffer = Marshal.AllocHGlobal(structSize * count);
            try
            {
                if (ADL2_Adapter_AdapterInfo_Get(context, buffer, structSize * count) != 0)
                {
                    ADL2_Main_Control_Destroy(context);
                    return false;
                }

                // ADL lists an adapter once per display output. Take the entry that
                // matches the wanted adapter's name, else the first present one.
                int chosen = -1;
                for (int i = 0; i < count; i++)
                {
                    AdlAdapterInfo info = (AdlAdapterInfo)Marshal.PtrToStructure(IntPtr.Add(buffer, i * structSize), typeof(AdlAdapterInfo));
                    if (info.iExist == 0 || info.iPresent == 0)
                    {
                        continue;
                    }
                    if (string.Equals((info.strAdapterName ?? "").Trim(), adapterName, StringComparison.OrdinalIgnoreCase))
                    {
                        chosen = info.iAdapterIndex;
                        break;
                    }
                    if (chosen < 0)
                    {
                        chosen = info.iAdapterIndex;
                    }
                }

                if (chosen < 0)
                {
                    ADL2_Main_Control_Destroy(context);
                    return false;
                }

                _context = context;
                _adapterIndex = chosen;
                _adapterName = adapterName;
                return true;
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
        }

        private void Destroy()
        {
            if (_context != IntPtr.Zero)
            {
                try
                {
                    ADL2_Main_Control_Destroy(_context);
                }
                catch
                {
                }
                _context = IntPtr.Zero;
            }
            _adapterIndex = -1;
        }

        public void Dispose()
        {
            Destroy();
        }

        private static IntPtr Malloc(int size)
        {
            return Marshal.AllocHGlobal(size);
        }

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate IntPtr MallocCallback(int size);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
        private struct AdlAdapterInfo
        {
            public int iSize;
            public int iAdapterIndex;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strUDID;
            public int iBusNumber;
            public int iDeviceNumber;
            public int iFunctionNumber;
            public int iVendorID;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strAdapterName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strDisplayName;
            public int iPresent;
            public int iExist;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strDriverPath;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strDriverPathExt;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strPNPString;
            public int iOSDisplayIndex;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SensorData
        {
            public int supported;
            public int value;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PmLogData
        {
            public int size;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 256)]
            public SensorData[] sensors;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
        private struct AdlMemoryInfoX4
        {
            public long iMemorySize;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
            public string strMemoryType;
            public long iMemoryBandwidth;
            public long iHyperMemorySize;
            public long iInvisibleMemorySize;
            public long iVisibleMemorySize;
            public long iVramVendorRevId;
            public long iMemoryBandwidthX2;
            public long iMemoryBitRateX2;
        }

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_Main_Control_Create(MallocCallback callback, int iEnumConnectedAdapters, out IntPtr context);

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_Main_Control_Destroy(IntPtr context);

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_Adapter_NumberOfAdapters_Get(IntPtr context, out int numAdapters);

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_Adapter_AdapterInfo_Get(IntPtr context, IntPtr info, int inputSize);

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_New_QueryPMLogData_Get(IntPtr context, int iAdapterIndex, ref PmLogData output);

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_Adapter_DedicatedVRAMUsage_Get(IntPtr context, int iAdapterIndex, out int iVRAMUsageInMB);

        [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern int ADL2_Adapter_MemoryInfoX4_Get(IntPtr context, int iAdapterIndex, out AdlMemoryInfoX4 info);
    }
}
