using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    internal static class Program
    {
        private static int Main(string[] args)
        {
            string configPath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "cerberus", "config.json");
            bool setPassword = false;
            bool gamescopeStopping = false;
            // punktfunk's hooks. They only leave a note for the running service.
            if (args.Length == 1 && args[0] == "--stream-started") { StreamScreen.Started(); return 0; }
            if (args.Length == 1 && args[0] == "--stream-stopped") { StreamScreen.Stopped(); return 0; }
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--set-password") setPassword = true;
                else if (args[i] == "--gamescope-stopping") gamescopeStopping = true;
                else if (args[i] == "--config" && i + 1 < args.Length) configPath = Path.GetFullPath(args[++i]);
                else
                {
                    Console.Error.WriteLine("Usage: CerberusService [--config <path>] [--set-password]");
                    return 2;
                }
            }

            AgentConfig config = LoadOrCreateConfig(configPath);
            if (gamescopeStopping)
            {
                GameModeIntegration.TurnHdrOffBeforeExit(config);
                GameModeScreens.Release();
                return 0;
            }
            return setPassword ? SetPassword(config) : Serve(config);
        }

        private static AgentConfig LoadOrCreateConfig(string configPath)
        {
            if (File.Exists(configPath)) return AgentConfig.Load(configPath);

            // The config holds the password hash, so only this user may read the folder.
            Directory.CreateDirectory(Path.GetDirectoryName(configPath),
                UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            AgentConfig config = AgentConfig.CreateForCurrentSetup("", 0, 0, 0, null, "");
            config.ConfigPath = configPath;
            config.Save(configPath);
            File.SetUnixFileMode(configPath, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            return config;
        }

        private static int SetPassword(AgentConfig config)
        {
            string password = ReadPassword("New Cerberus password: ");
            if (password.Length == 0 || password != ReadPassword("Again: "))
            {
                Console.Error.WriteLine("The passwords are empty or do not match. Nothing changed.");
                return 1;
            }
            AuthService.SetPassword(config, password);
            config.Save();
            Console.WriteLine("Password saved. Restart the service if it is running.");
            return 0;
        }

        private static string ReadPassword(string prompt)
        {
            Console.Write(prompt);
            if (Console.IsInputRedirected) return Console.ReadLine() ?? "";
            StringBuilder password = new StringBuilder();
            while (true)
            {
                ConsoleKeyInfo key = Console.ReadKey(true);
                if (key.Key == ConsoleKey.Enter) break;
                if (key.Key == ConsoleKey.Backspace) { if (password.Length > 0) password.Length--; }
                else if (!char.IsControl(key.KeyChar)) password.Append(key.KeyChar);
            }
            Console.WriteLine();
            return password.ToString();
        }

        private static int Serve(AgentConfig config)
        {
            string logDir = Path.Combine(Path.GetDirectoryName(config.ConfigPath), config.LogDirectory);
            FileLogger logger = new FileLogger(logDir, true);
            logger.Info("CerberusService starting...");
            if (!AuthService.HasPassword(config))
            {
                logger.Warn("No password is set, so nothing can connect. Run with --set-password.");
            }

            // Left forced off if Game Mode or the service ended without undoing it.
            if (!GameModeIntegration.IsActive()) GameModeScreens.Release();

            using (ManualResetEventSlim stop = new ManualResetEventSlim())
            {
                // Shared, as each one listens on D-Bus for every answer KWin gives.
                KWinWindows windows = new KWinWindows(logger);
                DesktopGame desktopGame = new DesktopGame(windows, logger);
                using LinuxSystemMonitor monitor = new LinuxSystemMonitor(desktopGame);
                LinuxSystemActions actions = new LinuxSystemActions(logger, () => config.ShortcutsDirectory, monitor.TryGetGameName, windows);
                using (RoomController controller = new RoomController(config, actions, new LinuxIdleMonitor(), new LinuxControllerMonitor(),
                    new IntegrationManager(new IRoomIntegration[] { new GameModeIntegration(monitor.TryGetGameName, desktopGame), new SteamIntegration(), new LightingIntegration(HostPlatform.LightingProviders), new AppLauncherIntegration() }), logger))
                using (HttpServer server = new HttpServer(config, controller, logger, monitor))
                {
                    Action<PosixSignalContext> handle = signal => { signal.Cancel = true; stop.Set(); };
                    using (PosixSignalRegistration.Create(PosixSignal.SIGINT, handle))
                    using (PosixSignalRegistration.Create(PosixSignal.SIGTERM, handle))
                    {
                        if (StreamScreen.Connector(config) != null) StreamScreen.KeepGameMode(logger);
                        controller.RestoreActiveProfile(profile =>
                            GameModeIntegration.Wants(profile) == GameModeIntegration.IsActive() &&
                            actions.VerifyOutputDevices(profile, true, out _),
                            HostPlatform.BootId(), HostPlatform.BootedByRestart);
                        server.Start();
                        ((NestedDesktop)HostPlatform.NestedDesktop).Refresh(logger);
                        Task startup = ApplyStartupProfile(config, controller, logger, stop.WaitHandle);
                        Task controllers = WatchControllers(config, controller, desktopGame, logger, stop.WaitHandle);
                        Task gameMode = WatchGameMode(config, controller, logger, startup, stop.WaitHandle);
                        // Waits for the startup profile, which may not be the one saved as active.
                        using CancellationTokenSource lightingStop = new CancellationTokenSource();
                        Task lighting = startup.ContinueWith(_ => controller.WatchLightingAsync(lightingStop.Token), TaskScheduler.Default).Unwrap();
                        Task streams = StreamScreen.Connector(config) == null ? Task.CompletedTask
                            : Task.Run(() => StreamScreen.Watch(config, logger, stop.WaitHandle));
                        stop.Wait();
                        lightingStop.Cancel();
                        lighting.Wait(TimeSpan.FromSeconds(5));
                        streams.Wait(TimeSpan.FromSeconds(5));
                        gameMode.Wait(TimeSpan.FromSeconds(5));
                        controllers.Wait(TimeSpan.FromSeconds(5));
                        startup.Wait(TimeSpan.FromSeconds(5));
                    }
                }
            }
            return 0;
        }

        private static Task ApplyStartupProfile(AgentConfig config, RoomController controller, ILogger logger, WaitHandle stop)
        {
            return Task.Run(async () =>
            {
                try
                {
                    // The service starts at login, which can be before the desktop and sound are up.
                    for (int second = 0; second < 60 && !SessionReady(); second++)
                    {
                        if (stop.WaitOne(1000)) return;
                    }
                    // Plasma restores its own display layout as it starts; change it after that.
                    if (stop.WaitOne(5000)) return;
                    await controller.ReconcileStartupStateAsync().ConfigureAwait(false);
                    // A desktop that is already as the profile wants it is not switched to it, so the
                    // screen Game Mode starts on is named here. Where a running Game Mode cannot be
                    // moved, its settings are left to show which screen it was started on.
                    if (!GameModeIntegration.IsActive() || GameModeScreens.CanMove())
                    {
                        GameModeIntegration.PreferScreen(controller.ActiveProfile, config);
                    }
                }
                catch (Exception ex)
                {
                    logger.Error("Startup state reconciliation error", ex);
                }
            });
        }

        private static bool SessionReady()
        {
            try
            {
                return (GameModeIntegration.IsActive() || LinuxDisplays.Query() != null) &&
                    LinuxAudio.DefaultName().Length > 0;
            }
            catch (Exception)
            {
                return false;
            }
        }

        // Game Mode can be entered and left without Cerberus, which nothing tells the service.
        private static Task WatchGameMode(AgentConfig config, RoomController controller, ILogger logger, Task startup, WaitHandle stop)
        {
            return Task.Run(async () =>
            {
                // Until then, the active profile may not be the one the PC is to start in.
                await startup.ConfigureAwait(false);
                int entered = 0;
                int left = 0;
                int seconds = 0;
                while (!stop.WaitOne(1000))
                {
                    try
                    {
                        bool active = GameModeIntegration.IsActive();
                        if (active && ++seconds % 5 == 0) GameModeIntegration.KeepCompositing(logger);
                        bool expected = GameModeIntegration.Wants(controller.ActiveProfile);
                        bool idle = !controller.IsSwitching;
                        entered = idle && active && !expected ? entered + 1 : 0;
                        // The desktop has to be up, which it is not while the PC shuts down from Game Mode.
                        left = idle && !active && expected && !GameModeIntegration.Wants(config.GetDefaultProfile()) &&
                            LinuxDisplays.Query() != null ? left + 1 : 0;
                        // Both wait a while: gamescope takes a moment to pick its screen, and Plasma
                        // restores its own display layout as it starts.
                        if (entered >= 5)
                        {
                            entered = 0;
                            EnvironmentConfig shown = GameModeIntegration.ShownProfile(controller.GetProfiles());
                            if (shown != null) await controller.JoinStartedSessionAsync(shown).ConfigureAwait(false);
                        }
                        if (left >= 5)
                        {
                            left = 0;
                            logger.Info("Game Mode was left outside Cerberus.");
                            await controller.LeaveEndedSessionAsync().ConfigureAwait(false);
                        }
                    }
                    catch (Exception ex)
                    {
                        logger.Error("Game Mode watch error", ex);
                    }
                }
            });
        }

        private static Task WatchControllers(AgentConfig config, RoomController controller, DesktopGame desktopGame, ILogger logger, WaitHandle stop)
        {
            return Task.Run(async () =>
            {
                while (!stop.WaitOne(Math.Max(100, config.ControllerPollIntervalMs)))
                {
                    try
                    {
                        // Switching to Game Mode closes desktop programs, a running game among them.
                        // Checked only here, so a controller that connects mid-game stays unnoticed
                        // until it is turned on again.
                        bool playing = RunningGame.TryFind(out _, out _) || desktopGame.Current != null;
                        await controller.CheckControllerTriggerAsync(playing).ConfigureAwait(false);
                    }
                    catch (Exception ex)
                    {
                        logger.Error("Controller trigger loop error", ex);
                    }
                }
            });
        }
    }
}
