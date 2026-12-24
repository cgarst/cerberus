using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;

namespace RoomAgent
{
    // Steam's Game Mode as the console environment of a profile: {"gameMode": {"enabled": true}}
    // under the profile's Integrations. Switching sessions closes every desktop program, so only
    // profiles that ask for it do so.
    internal sealed class GameModeIntegration : ISessionIntegration
    {
        public string Id { get { return "gameMode"; } }
        public string DisplayName { get { return "Steam Game Mode"; } }
        public bool IsEnabled(AgentConfig config) { return true; }

        public static bool Wants(EnvironmentConfig profile)
        {
            return IntegrationConfigHelper.GetProfileBool(profile, "gameMode", "enabled", false);
        }

        public static bool IsActive()
        {
            return !string.IsNullOrWhiteSpace(Command.Read("systemctl", "--user", "list-units",
                "--state=active,activating", "--no-legend", "gamescope-session-plus@*.service"));
        }

        // Gamescope's HDR colour settings stay on the graphics card after it exits and wash out
        // the desktop, so this turns HDR off while gamescope can still undo them. Steam's own HDR
        // setting is unchanged and applies again the next time Game Mode starts. Turn this off with
        // {"gameMode": {"turnHdrOffOnExit": false}} under Integrations, outside the profiles.
        public static void TurnHdrOffBeforeExit(AgentConfig config)
        {
            if (!IntegrationConfigHelper.GetGlobalBool(config, "gameMode", "turnHdrOffOnExit", true)) return;
            bool changed = false;
            foreach (string socket in Directory.GetFiles("/tmp/.X11-unix", "X*"))
            {
                string display = ":" + Path.GetFileName(socket).Substring(1);
                // Only gamescope sets this. Other GAMESCOPE_ properties can be left on the desktop.
                if (!Xprop(display, "GAMESCOPE_XWAYLAND_SERVER_ID").StartsWith("GAMESCOPE_XWAYLAND_SERVER_ID(", StringComparison.Ordinal)) continue;
                Xprop(display, "-f", "GAMESCOPE_DISPLAY_HDR_ENABLED", "32c", "-set", "GAMESCOPE_DISPLAY_HDR_ENABLED", "0");
                Console.WriteLine("Turned HDR off on " + display);
                changed = true;
            }
            // Give gamescope a moment to apply it before it is stopped.
            if (changed) Thread.Sleep(2000);
        }

        // Output of xprop on one X server's root window, or "" if it fails.
        private static string Xprop(string display, params string[] args)
        {
            ProcessStartInfo info = new ProcessStartInfo("xprop") { RedirectStandardOutput = true, RedirectStandardError = true };
            info.Environment["DISPLAY"] = display;
            info.ArgumentList.Add("-root");
            foreach (string arg in args) info.ArgumentList.Add(arg);
            using (Process process = Process.Start(info))
            {
                if (!process.WaitForExit(2000))
                {
                    process.Kill();
                    return "";
                }
                return process.ExitCode == 0 ? process.StandardOutput.ReadToEnd() : "";
            }
        }

        // Read by gamescope-session-plus each time Game Mode starts, after its own defaults.
        private static string SettingsPath
        {
            get
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "environment.d", "zz-cerberus-gamescope.conf");
            }
        }

        // Gamescope keeps the mode of each display here, and Steam's display settings change it.
        private static string SavedModesPath
        {
            get
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "gamescope", "modes.cfg");
            }
        }

        // savedName is the display to save the profile's mode for, or null if there is none to save.
        private static string Settings(EnvironmentConfig profile, ILogger logger, out string savedName)
        {
            savedName = null;
            List<string> lines = new List<string> { "# Written by Cerberus while a Game Mode profile is active." };
            if (!string.IsNullOrWhiteSpace(profile.Monitor))
            {
                string connector = LinuxDisplays.FindConnector(profile.Monitor);
                if (connector != null)
                {
                    lines.Add("OUTPUT_CONNECTOR=" + connector);
                    if (profile.Width > 0 && profile.Height > 0 && profile.RefreshRate > 0)
                    {
                        savedName = LinuxDisplays.GamescopeName(connector);
                    }
                }
                else logger.Warn("No connected display matches \"" + profile.Monitor + "\"; Game Mode picks one itself.");
            }
            // Given SCREEN_WIDTH and SCREEN_HEIGHT, gamescope takes the display's first mode of that
            // size, often 60 Hz, and ignores the saved one.
            if (savedName != null)
            {
                // Left empty rather than left out: systemd keeps the values it has read from this
                // file, and Game Mode would start with those.
                lines.Add("SCREEN_WIDTH=");
                lines.Add("SCREEN_HEIGHT=");
                // So that a change of mode alone still counts as different settings.
                lines.Add(string.Format(CultureInfo.InvariantCulture, "# Mode: {0}x{1}@{2}",
                    profile.Width, profile.Height, profile.RefreshRate));
            }
            else if (profile.Width > 0 && profile.Height > 0)
            {
                lines.Add("SCREEN_WIDTH=" + profile.Width.ToString(CultureInfo.InvariantCulture));
                lines.Add("SCREEN_HEIGHT=" + profile.Height.ToString(CultureInfo.InvariantCulture));
            }
            return string.Join("\n", lines) + "\n";
        }

        // Before the screen and sound change: leaving Game Mode needs the desktop back first,
        // and so does moving Game Mode to another screen.
        public void OnBeforeProfileSwitch(EnvironmentConfig targetProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            if (!IsActive()) return;
            if (Wants(targetProfile) && File.Exists(SettingsPath) &&
                File.ReadAllText(SettingsPath) == Settings(targetProfile, context.Logger, out _)) return;
            ReturnToDesktop(context.Logger);
        }

        public bool TakesOverDisplay(EnvironmentConfig profile) { return Wants(profile); }

        public void EnterSession(EnvironmentConfig profile, IntegrationContext context, Action started)
        {
            WriteSettings(profile, context.Logger);
            if (!IsActive())
            {
                context.Logger.Info("Switching to Game Mode.");
                if (Command.Read("steamosctl", "switch-to-game-mode") == null)
                {
                    throw new InvalidOperationException("Could not switch to Game Mode.");
                }
                for (int attempt = 0; attempt < 60 && !IsActive(); attempt++) Thread.Sleep(500);
                if (!IsActive()) throw new InvalidOperationException("Game Mode did not start within half a minute.");
            }
            started();

            // A TV's sound output appears only once something is driving the TV.
            if (string.IsNullOrWhiteSpace(profile.Audio)) return;
            for (int attempt = 0; attempt < 30; attempt++)
            {
                if (LinuxAudio.TrySetDefault(profile.Audio, out string matched))
                {
                    context.Logger.Info("Set default audio output to \"" + matched + "\"");
                    return;
                }
                Thread.Sleep(1000);
            }
            context.Logger.Warn("Could not set the audio output matching \"" + profile.Audio + "\"");
        }

        private static void WriteSettings(EnvironmentConfig profile, ILogger logger)
        {
            string settings = Settings(profile, logger, out string savedName);
            Directory.CreateDirectory(Path.GetDirectoryName(SettingsPath));
            File.WriteAllText(SettingsPath, settings);
            if (savedName != null) SaveMode(savedName, profile);
        }

        // Replaces the display's line, "name:WIDTHxHEIGHT@REFRESH range", and keeps the others.
        private static void SaveMode(string name, EnvironmentConfig profile)
        {
            List<string> lines = File.Exists(SavedModesPath)
                ? new List<string>(File.ReadAllLines(SavedModesPath))
                : new List<string>();
            string range = "0";
            for (int i = lines.Count - 1; i >= 0; i--)
            {
                if (!lines[i].StartsWith(name + ":", StringComparison.Ordinal)) continue;
                // The colour range chosen in Steam, after the space.
                string[] parts = lines[i].Substring(name.Length + 1).Split(' ');
                if (parts.Length > 1) range = parts[1];
                lines.RemoveAt(i);
            }
            lines.Add(string.Format(CultureInfo.InvariantCulture, "{0}:{1}x{2}@{3} {4}",
                name, profile.Width, profile.Height, profile.RefreshRate, range));
            Directory.CreateDirectory(Path.GetDirectoryName(SavedModesPath));
            File.WriteAllLines(SavedModesPath, lines);
        }

        public void OnAfterProfileEntered(EnvironmentConfig activeProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            if (!Wants(activeProfile))
            {
                File.Delete(SettingsPath);
                return;
            }
            // EnterSession has already started Game Mode for a switch; this covers the other
            // ways into a profile.
            if (IsActive()) return;
            EnterSession(activeProfile, context, () => { });
        }

        public void OnProfileSwitchFailed(EnvironmentConfig targetProfile, EnvironmentConfig fallbackProfile, IntegrationContext context)
        {
            if (!Wants(fallbackProfile)) File.Delete(SettingsPath);
        }

        private static void ReturnToDesktop(ILogger logger)
        {
            logger.Info("Leaving Game Mode.");
            if (Command.Read("steamosctl", "switch-to-desktop-mode") == null)
            {
                throw new InvalidOperationException("Could not leave Game Mode.");
            }
            for (int second = 0; second < 60; second++)
            {
                Thread.Sleep(1000);
                if (!IsActive() && LinuxDisplays.Query() != null)
                {
                    // Plasma restores its own display layout as it starts; change it after that.
                    Thread.Sleep(5000);
                    return;
                }
            }
            throw new InvalidOperationException("The desktop did not come back within a minute.");
        }
    }
}
