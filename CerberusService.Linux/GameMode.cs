using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // Steam's Game Mode as the console environment of a profile: {"gameMode": {"enabled": true}}
    // under the profile's Integrations. Switching sessions closes every desktop program, so only
    // profiles that ask for it do so.
    internal sealed class GameModeIntegration : ISessionIntegration, IGameClosingIntegration
    {
        private readonly GameModeWindows.GameLookup _games;
        // Waits for a screen that is asleep, until another switch replaces it.
        private CancellationTokenSource _waiting;

        private readonly DesktopGame _desktopGame;

        public GameModeIntegration(GameModeWindows.GameLookup games, DesktopGame desktopGame)
        {
            _desktopGame = desktopGame;
            _games = games;
        }

        public string Id { get { return "gameMode"; } }
        public string DisplayName { get { return "Steam Game Mode"; } }
        public bool IsEnabled(AgentConfig config) { return true; }

        public static bool Wants(EnvironmentConfig profile)
        {
            return IntegrationConfigHelper.GetProfileBool(profile, "gameMode", "enabled", false);
        }

        // The Game Mode profile for the screen that Game Mode is on, or null.
        public static EnvironmentConfig ShownProfile(IEnumerable<EnvironmentConfig> profiles)
        {
            foreach (EnvironmentConfig profile in profiles)
            {
                if (!Wants(profile) || string.IsNullOrWhiteSpace(profile.Monitor)) continue;
                string connector = LinuxDisplays.ScanConnectors(profile.Monitor);
                if (connector != null && GameModeScreens.IsShowing(connector)) return profile;
            }
            return null;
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

        // Steam turns gamescope's forced compositing off again, which undoes --force-composition and
        // brings back the flash as the cursor hides. This turns it back on where gamescope was
        // started with that option.
        public static void KeepCompositing(ILogger logger)
        {
            const string property = "GAMESCOPE_COMPOSITE_FORCE";
            if (!StartedCompositing()) return;
            foreach (string socket in Directory.GetFiles("/tmp/.X11-unix", "X*"))
            {
                string display = ":" + Path.GetFileName(socket).Substring(1);
                // Gamescope's first X server, the one Steam writes to.
                if (!Xprop(display, "GAMESCOPE_XWAYLAND_SERVER_ID").TrimEnd().EndsWith("= 0", StringComparison.Ordinal)) continue;
                if (!Xprop(display, property).TrimEnd().EndsWith("= 0", StringComparison.Ordinal)) continue;
                Xprop(display, "-f", property, "32c", "-set", property, "1");
                logger.Info("Turned gamescope's forced compositing back on.");
            }
        }

        private static bool StartedCompositing()
        {
            foreach (string dir in Directory.GetDirectories("/proc"))
            {
                if (!int.TryParse(Path.GetFileName(dir), out _)) continue;
                try
                {
                    string[] args = File.ReadAllText(Path.Combine(dir, "cmdline")).Split('\0');
                    if (args[0].EndsWith("gamescope", StringComparison.Ordinal) &&
                        Array.IndexOf(args, "--force-composition") > 0) return true;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // Ended meanwhile, or another user's.
                }
            }
            return false;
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
                else logger?.Warn("No connected display matches \"" + profile.Monitor + "\"; Game Mode picks one itself.");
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
        // and so does moving Game Mode to another screen where it cannot be moved while running.
        public void OnBeforeProfileSwitch(EnvironmentConfig targetProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            StopWaiting();
            if (!IsActive() || KeepsGameMode(targetProfile, context.Logger)) return;
            ReturnToDesktop(context.Logger);
        }

        // Whether Game Mode, already on, can stay as it is for the profile.
        private static bool KeepsGameMode(EnvironmentConfig profile, ILogger logger)
        {
            return Wants(profile) && (GameModeScreens.CanMove() || File.Exists(SettingsPath) &&
                File.ReadAllText(SettingsPath) == Settings(profile, logger, out _));
        }

        // Entering Game Mode closes the desktop's programs, and leaving or restarting it closes Steam's.
        public string GameClosedBy(EnvironmentConfig targetProfile)
        {
            bool steam = RunningGame.TryFind(out uint appId, out _);
            DesktopGame.Game desktop = steam ? null : _desktopGame.Current;
            if (!steam && desktop == null) return null;
            bool stays = IsActive() ? KeepsGameMode(targetProfile, null) : !Wants(targetProfile);
            if (stays) return null;
            if (desktop != null) return desktop.Name;
            return _games(appId, out string name) ? name : "the running game";
        }

        public bool TakesOverDisplay(EnvironmentConfig profile) { return Wants(profile); }

        // A stream's virtual screen is left where it is.
        public bool IsRunning { get { return IsActive() && !GameModeScreens.IsVirtualShown(); } }

        public void EnterSession(EnvironmentConfig profile, IntegrationContext context, Action started)
        {
            StopWaiting();
            if (IsActive() && GameModeScreens.CanMove() && !string.IsNullOrWhiteSpace(profile.Monitor))
            {
                // Failing here would send the controller back to the default profile, which
                // closes the game. Game Mode stays on its screen instead.
                try
                {
                    Move(profile, context, started);
                }
                catch (Exception ex)
                {
                    context.Logger.Error("Could not move Game Mode", ex);
                }
                return;
            }

            if (!IsActive())
            {
                GameModeScreens.Release();
                WriteSettings(profile, context.Logger);
                context.Logger.Info("Switching to Game Mode.");
                if (Command.Read("steamosctl", "switch-to-game-mode") == null)
                {
                    throw new InvalidOperationException("Could not switch to Game Mode.");
                }
                for (int attempt = 0; attempt < 60 && !IsActive(); attempt++) Thread.Sleep(500);
                if (!IsActive()) throw new InvalidOperationException("Game Mode did not start within half a minute.");
            }
            else WriteSettings(profile, context.Logger);
            started();
            SetAudio(profile, context.Logger);
        }

        // Takes the running Game Mode, and what runs in it, to the profile's screen.
        private void Move(EnvironmentConfig profile, IntegrationContext context, Action started)
        {
            GameModeScreens.Reveal(profile.Monitor);
            started();
            // Named now, so that Game Mode starts there even if it is restarted before the move.
            PreferScreen(profile, context.Config);

            // A TV that was just woken takes a moment to be there.
            for (int attempt = 0; attempt < 40; attempt++)
            {
                if (LinuxDisplays.ScanConnectors(profile.Monitor) != null)
                {
                    Show(profile, context.Logger);
                    return;
                }
                Thread.Sleep(500);
            }

            // A monitor in standby is not there until it is woken. Game Mode stays where it is.
            context.Logger.Info("Waiting for \"" + profile.Monitor + "\" before moving Game Mode to it.");
            CancellationTokenSource waiting = new CancellationTokenSource();
            _waiting = waiting;
            Task.Run(() =>
            {
                try
                {
                    for (int second = 0; second < 600; second++)
                    {
                        if (waiting.Token.WaitHandle.WaitOne(1000) || !IsActive()) return;
                        if (LinuxDisplays.ScanConnectors(profile.Monitor) == null) continue;
                        Show(profile, context.Logger);
                        return;
                    }
                    context.Logger.Warn("\"" + profile.Monitor + "\" did not appear; Game Mode was not moved.");
                }
                catch (Exception ex)
                {
                    context.Logger.Error("Could not move Game Mode", ex);
                }
            });
        }

        private static void Show(EnvironmentConfig profile, ILogger logger)
        {
            string connector = LinuxDisplays.FindConnector(profile.Monitor);
            if (connector == null) throw new InvalidOperationException("Monitor \"" + profile.Monitor + "\" is not connected.");
            string before = File.Exists(SettingsPath) ? File.ReadAllText(SettingsPath) : null;
            // Gamescope reads the saved mode as it takes the screen, so this comes first.
            WriteSettings(profile, logger);
            if (!GameModeScreens.IsShowing(connector) || before != File.ReadAllText(SettingsPath))
            {
                GameModeScreens.MoveTo(connector, logger);
            }
            SetAudio(profile, logger);
        }

        // A TV's sound output appears only once something is driving the TV.
        private static void SetAudio(EnvironmentConfig profile, ILogger logger)
        {
            if (string.IsNullOrWhiteSpace(profile.Audio)) return;
            if (StreamScreen.Active)
            {
                logger.Info("Leaving the audio output to the punktfunk stream.");
                return;
            }
            for (int attempt = 0; attempt < 30; attempt++)
            {
                if (LinuxAudio.TrySetDefault(profile.Audio, out string matched))
                {
                    logger.Info("Set default audio output to \"" + matched + "\"");
                    return;
                }
                Thread.Sleep(1000);
            }
            logger.Warn("Could not set the audio output matching \"" + profile.Audio + "\"");
        }

        private void StopWaiting()
        {
            _waiting?.Cancel();
            _waiting = null;
        }

        private static void WriteSettings(EnvironmentConfig profile, ILogger logger)
        {
            string settings = Settings(profile, logger, out string savedName);
            Directory.CreateDirectory(Path.GetDirectoryName(SettingsPath));
            File.WriteAllText(SettingsPath, settings);
            if (savedName != null) SaveMode(savedName, profile);
        }

        // The virtual screen's mode, so that gamescope takes it rather than one saved before.
        public static void SaveStreamMode(string connector, StreamScreen.Mode mode)
        {
            string name = null;
            // A forced port takes a moment to have its description.
            for (int attempt = 0; attempt < 20 && (name = LinuxDisplays.GamescopeName(connector)) == null; attempt++) Thread.Sleep(100);
            if (name != null)
            {
                SaveMode(name, new EnvironmentConfig { Width = mode.Width, Height = mode.Height, RefreshRate = mode.Refresh });
            }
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
                PreferScreen(activeProfile, context.Config);
                return;
            }
            // EnterSession has already started Game Mode for a switch; this covers the other
            // ways into a profile.
            if (IsActive()) return;
            EnterSession(activeProfile, context, () => { });
        }

        public void OnProfileSwitchFailed(EnvironmentConfig targetProfile, EnvironmentConfig fallbackProfile, IntegrationContext context)
        {
            if (!Wants(fallbackProfile)) PreferScreen(fallbackProfile, context.Config);
        }

        // For Game Mode entered without Cerberus, as with the desktop's shortcut: gamescope would
        // take whichever screen it finds first, so this names the screen of the profile in use.
        public static void PreferScreen(EnvironmentConfig profile, AgentConfig config)
        {
            string connector = null;
            // Left alone where no profile uses Game Mode.
            if (!string.IsNullOrWhiteSpace(profile.Monitor) && config.Profiles.Exists(p => !p.Disabled && Wants(p)))
            {
                // A monitor in standby is not listed; it is named by the port it was last on.
                connector = LinuxDisplays.FindConnector(profile.Monitor) ??
                    GameModeScreens.LastConnector(profile.Monitor);
            }
            if (connector == null)
            {
                File.Delete(SettingsPath);
                return;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(SettingsPath));
            // The size is left empty for the reason given in Settings.
            File.WriteAllText(SettingsPath, "# Written by Cerberus: the screen Game Mode starts on.\n" +
                "OUTPUT_CONNECTOR=" + connector + ",*,eDP-1\nSCREEN_WIDTH=\nSCREEN_HEIGHT=\n");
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
                // The screens gamescope was kept off are the desktop's again.
                if (!IsActive()) GameModeScreens.Release();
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
