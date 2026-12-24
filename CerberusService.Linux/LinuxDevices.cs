using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;

namespace RoomAgent
{
    internal static class Command
    {
        // Standard output, or null if the command is missing, fails or takes too long.
        public static string Read(string command, params string[] args)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(command)
                {
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                };
                foreach (string arg in args) info.ArgumentList.Add(arg);
                if (command != "systemctl") SessionEnvironment.Apply(info);
                using (Process process = Process.Start(info))
                {
                    var output = process.StandardOutput.ReadToEndAsync();
                    var error = process.StandardError.ReadToEndAsync();
                    if (!process.WaitForExit(10000))
                    {
                        process.Kill();
                        return null;
                    }
                    error.Wait();
                    return process.ExitCode == 0 ? output.Result : null;
                }
            }
            catch (Exception)
            {
                return null;
            }
        }
    }

    // Displays through KWin's kscreen-doctor. Game Mode has no KWin, so there queries return
    // null and callers leave the displays alone.
    internal static class LinuxDisplays
    {
        internal sealed class Mode
        {
            public string Id;
            public int Width;
            public int Height;
            public double Refresh;
        }

        internal sealed class Output
        {
            public string Connector;
            public string Name;
            public bool Connected;
            public bool Enabled;
            public bool HdrSupported;
            public bool HdrEnabled;
            public string CurrentModeId;
            public List<Mode> Modes = new List<Mode>();

            public Mode Current { get { return Modes.FirstOrDefault(m => m.Id == CurrentModeId); } }
        }

        public static List<Output> Query()
        {
            if (GameModeIntegration.IsActive()) return null;
            string json = Command.Read("kscreen-doctor", "-j");
            if (string.IsNullOrWhiteSpace(json)) return null;
            using (JsonDocument document = JsonDocument.Parse(json))
            {
                // KWin leaves properties out while a display is coming or going.
                if (!document.RootElement.TryGetProperty("outputs", out JsonElement listed)) return null;
                List<Output> outputs = new List<Output>();
                foreach (JsonElement o in listed.EnumerateArray())
                {
                    if (!o.TryGetProperty("name", out JsonElement name)) continue;
                    Output output = new Output
                    {
                        Connector = name.GetString(),
                        Connected = IsTrue(o, "connected"),
                        Enabled = IsTrue(o, "enabled"),
                        CurrentModeId = o.TryGetProperty("currentModeId", out JsonElement current) ? current.ToString() : null
                    };
                    if (o.TryGetProperty("hdr", out JsonElement hdr))
                    {
                        output.HdrSupported = true;
                        output.HdrEnabled = hdr.ValueKind == JsonValueKind.True;
                    }
                    if (o.TryGetProperty("modes", out JsonElement modes))
                    {
                        foreach (JsonElement m in modes.EnumerateArray())
                        {
                            if (!m.TryGetProperty("id", out JsonElement id) || !m.TryGetProperty("size", out JsonElement size) ||
                                !size.TryGetProperty("width", out JsonElement width) || !size.TryGetProperty("height", out JsonElement height) ||
                                !m.TryGetProperty("refreshRate", out JsonElement refresh)) continue;
                            output.Modes.Add(new Mode
                            {
                                Id = id.ToString(),
                                Width = width.GetInt32(),
                                Height = height.GetInt32(),
                                Refresh = refresh.GetDouble()
                            });
                        }
                    }
                    output.Name = ReadMonitorName(output.Connector) ?? output.Connector;
                    outputs.Add(output);
                }
                return outputs;
            }
        }

        private static bool IsTrue(JsonElement element, string property)
        {
            return element.TryGetProperty(property, out JsonElement value) && value.ValueKind == JsonValueKind.True;
        }

        // The monitor's own name, from the descriptor tagged 0xFC in its EDID.
        private static string ReadMonitorName(string connector)
        {
            try
            {
                foreach (string dir in Directory.GetDirectories("/sys/class/drm", "card*-" + connector))
                {
                    byte[] edid = File.ReadAllBytes(Path.Combine(dir, "edid"));
                    for (int i = 54; i + 18 <= Math.Min(edid.Length, 126); i += 18)
                    {
                        if (edid[i] != 0 || edid[i + 1] != 0 || edid[i + 2] != 0 || edid[i + 3] != 0xFC) continue;
                        return Encoding.ASCII.GetString(edid, i + 5, 13).Split('\n')[0].Trim();
                    }
                }
            }
            catch (IOException)
            {
            }
            return null;
        }

        // The name gamescope saves a display's mode under: the maker, looked up from the code in
        // the EDID, then the monitor's name. Null if it cannot be read.
        public static string GamescopeName(string connector)
        {
            if (connector.StartsWith("eDP", StringComparison.Ordinal) || connector.StartsWith("LVDS", StringComparison.Ordinal) ||
                connector.StartsWith("DSI", StringComparison.Ordinal)) return "Internal screen";
            string model = ReadMonitorName(connector);
            if (model == null) return null;
            try
            {
                foreach (string dir in Directory.GetDirectories("/sys/class/drm", "card*-" + connector))
                {
                    byte[] edid = File.ReadAllBytes(Path.Combine(dir, "edid"));
                    if (edid.Length < 10) continue;
                    // Three letters, five bits each.
                    int packed = edid[8] << 8 | edid[9];
                    string code = new string(new[] { Letter(packed >> 10), Letter(packed >> 5), Letter(packed) });
                    foreach (string line in File.ReadLines("/usr/share/hwdata/pnp.ids"))
                    {
                        if (line.StartsWith(code + "\t", StringComparison.Ordinal)) return line.Substring(4) + " " + model;
                    }
                    return model;
                }
            }
            catch (IOException)
            {
            }
            return null;
        }

        private static char Letter(int bits) { return (char)('A' - 1 + (bits & 31)); }

        // Works in Game Mode too, where kscreen-doctor does not.
        public static string FindConnector(string name)
        {
            // A TV changing inputs drops off for a moment, so give it a few seconds to return.
            for (int attempt = 1; ; attempt++)
            {
                string connector = ScanConnectors(name);
                if (connector != null || attempt == 20) return connector;
                Thread.Sleep(250);
            }
        }

        public static string ScanConnectors(string name)
        {
            foreach (string dir in Directory.GetDirectories("/sys/class/drm", "card*-*"))
            {
                string connector = dir.Substring(dir.IndexOf('-', dir.LastIndexOf('/')) + 1);
                if (DisplayCatalog.Contains(ReadMonitorName(connector), name)) return connector;
            }
            return null;
        }

        public static Output Find(List<Output> outputs, string name)
        {
            return outputs.FirstOrDefault(o => o.Connected && DisplayCatalog.Contains(o.Name, name));
        }

        // Makes the profile's monitor the only one on, as the Windows service does.
        public static void SwitchTo(EnvironmentConfig env, ILogger logger)
        {
            List<Output> outputs = Query();
            if (outputs == null)
            {
                logger.Warn("Displays cannot be changed in this session; leaving them as they are.");
                return;
            }
            Output target = Find(outputs, env.Monitor);
            if (target == null) throw new InvalidOperationException("Monitor \"" + env.Monitor + "\" is not connected.");

            string prefix = "output." + target.Connector + ".";
            List<string> args = new List<string> { prefix + "enable", prefix + "priority.1", prefix + "position.0,0" };

            // Modes are picked by ID: kscreen-doctor rejects some refresh rates that it lists.
            Mode current = target.Current;
            int width = env.Width > 0 ? env.Width : current?.Width ?? 0;
            int height = env.Height > 0 ? env.Height : current?.Height ?? 0;
            List<Mode> sized = target.Modes.Where(m => m.Width == width && m.Height == height).ToList();
            Mode mode = env.RefreshRate > 0
                ? sized.OrderBy(m => Math.Abs(m.Refresh - env.RefreshRate)).FirstOrDefault()
                : sized.OrderByDescending(m => m.Refresh).FirstOrDefault();
            if (mode != null) args.Add(prefix + "mode." + mode.Id);
            else if (env.Width > 0) logger.Warn(string.Format(CultureInfo.InvariantCulture, "{0} has no {1}x{2} mode.", target.Name, width, height));

            if (env.Hdr.HasValue && target.HdrSupported)
            {
                string state = env.Hdr.Value ? "enable" : "disable";
                args.Add(prefix + "hdr." + state);
                args.Add(prefix + "wcg." + state);
            }
            foreach (Output other in outputs)
            {
                if (other != target && other.Enabled) args.Add("output." + other.Connector + ".disable");
            }
            if (Command.Read("kscreen-doctor", args.ToArray()) == null)
            {
                logger.Warn("kscreen-doctor failed: " + string.Join(" ", args));
            }
        }
    }

    // Audio through pactl. A graphics card drives one of its HDMI outputs at a time, so each
    // HDMI output counts as a device of its own, named after its display.
    internal static class LinuxAudio
    {
        internal sealed class Device
        {
            public string Id;
            public string Name;
            public bool IsDefault;
            // Set for HDMI outputs only.
            public string Card;
            public string Port;
            public string Profile;
            public bool ProfileActive;
        }

        private sealed class Sink
        {
            public string Name;
            public string Description;
            public string Card;
            public string Port;
        }

        private static List<Sink> Sinks()
        {
            List<Sink> sinks = new List<Sink>();
            string json = Command.Read("pactl", "--format=json", "list", "sinks");
            if (json == null) return sinks;
            using (JsonDocument document = JsonDocument.Parse(json))
            {
                foreach (JsonElement s in document.RootElement.EnumerateArray())
                {
                    JsonElement properties = s.GetProperty("properties");
                    sinks.Add(new Sink
                    {
                        Name = s.GetProperty("name").GetString(),
                        Description = s.GetProperty("description").GetString(),
                        Card = properties.TryGetProperty("device.name", out JsonElement card) ? card.GetString() : null,
                        Port = s.TryGetProperty("active_port", out JsonElement port) ? port.GetString() : null
                    });
                }
            }
            return sinks;
        }

        public static List<Device> List()
        {
            List<Device> devices = new List<Device>();
            string defaultSink = Command.Read("pactl", "get-default-sink")?.Trim();
            List<Sink> sinks = Sinks();
            HashSet<string> hdmiCards = new HashSet<string>();
            string json = Command.Read("pactl", "--format=json", "list", "cards");
            if (json != null)
            {
                using (JsonDocument document = JsonDocument.Parse(json))
                {
                    foreach (JsonElement c in document.RootElement.EnumerateArray())
                    {
                        string card = c.GetProperty("name").GetString();
                        string active = c.GetProperty("active_profile").GetString();
                        if (!c.TryGetProperty("ports", out JsonElement ports) || ports.ValueKind != JsonValueKind.Object) continue;
                        foreach (JsonProperty port in ports.EnumerateObject())
                        {
                            if (!string.Equals(port.Value.GetProperty("type").GetString(), "HDMI", StringComparison.OrdinalIgnoreCase)) continue;
                            hdmiCards.Add(card);
                            if (!port.Value.GetProperty("properties").TryGetProperty("device.product.name", out JsonElement product)) continue;
                            List<string> profiles = port.Value.GetProperty("profiles").EnumerateArray().Select(p => p.GetString()).ToList();
                            if (profiles.Count == 0) continue;
                            bool activeHere = profiles.Contains(active);
                            devices.Add(new Device
                            {
                                Id = card + "/" + port.Name,
                                Name = product.GetString(),
                                Card = card,
                                Port = port.Name,
                                // Keep a surround profile that is already chosen; else stereo, listed first.
                                Profile = activeHere ? active : profiles[0],
                                ProfileActive = activeHere,
                                IsDefault = sinks.Any(s => s.Name == defaultSink && s.Card == card && s.Port == port.Name)
                            });
                        }
                    }
                }
            }
            foreach (Sink sink in sinks)
            {
                if (sink.Card != null && hdmiCards.Contains(sink.Card)) continue;
                devices.Add(new Device { Id = sink.Name, Name = sink.Description, IsDefault = sink.Name == defaultSink });
            }
            return devices;
        }

        public static string DefaultName()
        {
            return List().FirstOrDefault(d => d.IsDefault)?.Name ?? "";
        }

        public static bool TrySetDefault(string expected, out string matched)
        {
            matched = "";
            if (string.IsNullOrWhiteSpace(expected)) return false;
            Device device = List().FirstOrDefault(d => DisplayCatalog.Contains(d.Name, expected));
            if (device == null) return false;

            string sink = device.Id;
            if (device.Card != null)
            {
                if (!device.ProfileActive && Command.Read("pactl", "set-card-profile", device.Card, device.Profile) == null) return false;
                sink = null;
                // The output's sink appears shortly after its profile is chosen.
                for (int attempt = 0; attempt < 15 && sink == null; attempt++)
                {
                    sink = Sinks().FirstOrDefault(s => s.Card == device.Card && s.Port == device.Port)?.Name;
                    if (sink == null) Thread.Sleep(200);
                }
            }
            if (sink == null || Command.Read("pactl", "set-default-sink", sink) == null) return false;
            matched = device.Name;
            return true;
        }
    }
}
