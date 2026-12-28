using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;

namespace RoomAgent
{
    // Moves a running Game Mode to another screen. Gamescope picks its screen at startup and only
    // looks again when screens come and go, so the other screens are forced to look unplugged.
    // Needs write access to the kernel's connector status files (scripts/allow-screen-moves.sh).
    internal static class GameModeScreens
    {
        private sealed class Screen
        {
            public string Connector;
            public string Monitor;
            public bool Forced;
        }

        // Screens seen so far and which are forced off, kept across service restarts.
        private static string StatePath
        {
            get { return Path.Combine(HostPlatform.DataDirectory, "game-mode-screens.txt"); }
        }

        private static readonly object Gate = new object();

        // The port of the virtual screen while it is shown. The other screens are forced off
        // for that time without changing what is recorded about them, to be put back after.
        private static string VirtualPath
        {
            get { return Path.Combine(HostPlatform.DataDirectory, "game-mode-virtual-screen.txt"); }
        }

        public static bool IsVirtualShown() { return File.Exists(VirtualPath); }

        // describe runs once the port is connected and before gamescope looks at it.
        public static void ShowVirtual(string connector, Action describe, ILogger logger)
        {
            if (!CanMove()) throw new InvalidOperationException("Run scripts/allow-screen-moves.sh with sudo first.");
            lock (Gate)
            {
                List<Screen> screens = Load();
                Record(screens, connector);
                Save(screens);
                Directory.CreateDirectory(Path.GetDirectoryName(VirtualPath));
                File.WriteAllText(VirtualPath, connector);
                try
                {
                    Write(connector, "on");
                    describe();
                    foreach (string other in Connectors().Where(c => c != connector)) Write(other, "off");
                }
                catch (Exception)
                {
                    HideVirtual(connector, logger);
                    throw;
                }
            }
            Rescan();
            for (int attempt = 0; attempt < 40; attempt++)
            {
                if (IsShowing(connector))
                {
                    logger.Info("Game Mode is on the virtual screen on " + connector + ".");
                    return;
                }
                Thread.Sleep(250);
            }
            HideVirtual(connector, logger);
            throw new InvalidOperationException("Game Mode did not move to the virtual screen on " + connector + ".");
        }

        // Puts the screens back as they were before ShowVirtual. Does nothing if it is not shown.
        public static void HideVirtual(string connector, ILogger logger)
        {
            lock (Gate)
            {
                if (!IsVirtualShown()) return;
                string shown = File.ReadAllText(VirtualPath).Trim();
                List<Screen> screens = Load();
                foreach (string other in Connectors().Where(c => c != shown))
                {
                    Write(other, screens.Any(s => s.Connector == other && s.Forced) ? "off" : "detect");
                }
                Write(shown, "detect");
                File.Delete(VirtualPath);
            }
            if (GameModeIntegration.IsActive()) Rescan();
            logger?.Info("Put the screens back.");
        }

        public static bool CanMove()
        {
            List<string> connectors = Connectors();
            return connectors.Count > 0 && connectors.All(connector =>
            {
                try
                {
                    using (File.OpenHandle(Attribute(connector, "status"), FileMode.Open, FileAccess.Write)) { }
                    return true;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    return false;
                }
            });
        }

        // The port the monitor was on when last recorded, or null.
        public static string LastConnector(string monitor)
        {
            lock (Gate) return Load().FirstOrDefault(s => DisplayCatalog.Contains(s.Monitor, monitor))?.Connector;
        }

        // A screen forced off cannot be detected, so it counts as there until it is asked for.
        public static bool IsForced(string monitor)
        {
            lock (Gate) return Load().Any(s => (s.Forced || IsVirtualShown()) && DisplayCatalog.Contains(s.Monitor, monitor));
        }

        // The screens in Game Mode, from the kernel. One forced off reads as unplugged there, so it
        // is listed from what was recorded. HDR and refresh rate are not known here.
        public static List<DisplayDeviceInfo> Displays()
        {
            List<DisplayDeviceInfo> displays = new List<DisplayDeviceInfo>();
            foreach (string connector in Connectors())
            {
                string name = LinuxDisplays.MonitorName(connector);
                if (name == null && Read(connector, "status") != "connected") continue;
                displays.Add(new DisplayDeviceInfo
                {
                    FriendlyName = name ?? connector,
                    DevicePath = connector,
                    IsActive = IsShowing(connector),
                    IsAvailable = true
                });
            }
            lock (Gate)
            {
                foreach (Screen screen in Load().Where(s => s.Forced || IsVirtualShown()))
                {
                    if (displays.Any(d => d.DevicePath == screen.Connector)) continue;
                    displays.Add(new DisplayDeviceInfo { FriendlyName = screen.Monitor, DevicePath = screen.Connector, IsAvailable = true });
                }
            }
            return displays;
        }

        // Stops forcing the monitor's screen off, and remembers the screens that are connected now.
        public static void Reveal(string monitor)
        {
            HideVirtual(null, null);
            lock (Gate)
            {
                List<Screen> screens = Load();
                Record(screens, null);
                foreach (Screen screen in screens.Where(s => s.Forced && DisplayCatalog.Contains(s.Monitor, monitor)))
                {
                    Write(screen.Connector, "detect");
                    screen.Forced = false;
                }
                Save(screens);
            }
        }

        // Adds the screens that are connected now.
        private static void Record(List<Screen> screens, string except)
        {
            foreach (string connector in Connectors().Where(c => c != except))
            {
                string name = LinuxDisplays.MonitorName(connector);
                if (name == null) continue;
                screens.RemoveAll(s => s.Connector == connector && !s.Forced);
                if (!screens.Any(s => s.Connector == connector))
                {
                    screens.Add(new Screen { Connector = connector, Monitor = name });
                }
            }
        }

        public static bool IsShowing(string connector)
        {
            return Read(connector, "enabled") == "enabled";
        }

        // Forces off every other screen seen so far, and waits for gamescope to take the target.
        // A screen that is asleep is forced off too, so that it cannot take over on waking.
        public static void MoveTo(string target, ILogger logger)
        {
            HideVirtual(null, logger);
            lock (Gate)
            {
                List<Screen> screens = Load();
                foreach (Screen screen in screens)
                {
                    bool force = screen.Connector != target;
                    if (force == screen.Forced) continue;
                    Write(screen.Connector, force ? "off" : "detect");
                    screen.Forced = force;
                    // Saved each time, so that a failure part way can still be undone.
                    Save(screens);
                }
            }
            Rescan();
            for (int attempt = 0; attempt < 40; attempt++)
            {
                if (IsShowing(target))
                {
                    logger.Info("Game Mode is on " + target + ".");
                    return;
                }
                Thread.Sleep(250);
            }
            Release();
            throw new InvalidOperationException("Game Mode did not move to " + target + ".");
        }

        // Undoes every forced screen.
        public static void Release()
        {
            lock (Gate)
            {
                HideVirtual(null, null);
                List<Screen> screens = Load();
                if (!screens.Any(s => s.Forced)) return;
                foreach (Screen screen in screens.Where(s => s.Forced))
                {
                    try
                    {
                        Write(screen.Connector, "detect");
                        screen.Forced = false;
                    }
                    catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                    {
                        // Only if the permission was taken away; restarting the PC clears it too.
                        Console.Error.WriteLine("Could not restore " + screen.Connector + ": " + ex.Message);
                    }
                }
                Save(screens);
            }
        }

        private static void Rescan()
        {
            string runtime = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR");
            string socket = string.IsNullOrEmpty(runtime) ? null : Directory.GetFiles(runtime, "gamescope-?")
                .Select(Path.GetFileName).OrderBy(name => name).FirstOrDefault();
            ProcessStartInfo info = new ProcessStartInfo("gamescopectl");
            info.ArgumentList.Add("backend_set_dirty");
            if (socket != null) info.Environment["GAMESCOPE_WAYLAND_DISPLAY"] = socket;
            using (Process process = Process.Start(info))
            {
                if (!process.WaitForExit(5000)) process.Kill();
            }
        }

        private static List<string> Connectors()
        {
            return Directory.GetDirectories("/sys/class/drm", "card*-*")
                .Select(dir => Path.GetFileName(dir))
                .Select(name => name.Substring(name.IndexOf('-') + 1))
                .Where(name => !name.StartsWith("Writeback", StringComparison.Ordinal))
                .ToList();
        }

        private static string Attribute(string connector, string name)
        {
            return Path.Combine(Directory.GetDirectories("/sys/class/drm", "card*-" + connector)[0], name);
        }

        private static string Read(string connector, string name)
        {
            return File.ReadAllText(Attribute(connector, name)).Trim();
        }

        private static void Write(string connector, string value)
        {
            File.WriteAllText(Attribute(connector, "status"), value);
        }

        // One screen to a line: connector, monitor name, whether it is forced off.
        private static List<Screen> Load()
        {
            if (!File.Exists(StatePath)) return new List<Screen>();
            return File.ReadAllLines(StatePath).Select(line => line.Split('\t')).Where(f => f.Length == 3)
                .Select(f => new Screen { Connector = f[0], Monitor = f[1], Forced = f[2] == "off" }).ToList();
        }

        private static void Save(List<Screen> screens)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(StatePath));
            File.WriteAllLines(StatePath, screens.Select(s => s.Connector + "\t" + s.Monitor + "\t" + (s.Forced ? "off" : "on")));
        }
    }
}
