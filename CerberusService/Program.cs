using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using Microsoft.Win32;

namespace RoomAgent
{
    internal static class Program
    {
        private static string ResolveDefaultConfigPath()
        {
            string portablePath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "config.json");
            if (File.Exists(portablePath))
            {
                return portablePath;
            }

            string programData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
            return Path.Combine(programData, "CerberusService", "config.json");
        }

        private static AgentConfig CreateConfigFromCurrentSetup()
        {
            NativeInterop.DisplayDeviceInfo display = null;
            try
            {
                display = NativeInterop.GetPrimaryDisplayInfo();
            }
            catch { }

            // Never record a streaming virtual display as the desk monitor.
            if (display != null && new AgentConfig().StreamingVirtualDisplayPatterns.Any(
                pattern => display.FriendlyName.Contains(pattern, StringComparison.OrdinalIgnoreCase)))
            {
                display = null;
            }

            return AgentConfig.CreateForCurrentSetup(
                display?.FriendlyName,
                display?.Width ?? 0,
                display?.Height ?? 0,
                display?.RefreshRate ?? 0,
                display != null && display.HdrSupported ? display.HdrEnabled : (bool?)null,
                NativeInterop.GetDefaultAudioPlaybackDeviceName());
        }

        private static AgentConfig LoadOrCreateConfig(string configPath, bool allowCreate)
        {
            if (allowCreate && !File.Exists(configPath))
            {
                AgentConfig created = CreateConfigFromCurrentSetup();
                created.ConfigPath = configPath;
                created.Save(configPath);
                return created;
            }

            if (!File.Exists(configPath))
            {
                AgentConfig fallback = new AgentConfig();
                fallback.ApplyDefaultsAndNormalize();
                return fallback;
            }

            return AgentConfig.Load(configPath);
        }

        private static int RunSetupCommand(
            bool configureMode,
            bool unconfigureMode,
            bool autostart,
            bool explicitConfig,
            string configPath,
            bool consoleMode)
        {
            AgentConfig config;
            try
            {
                config = LoadOrCreateConfig(configPath, configureMode);
            }
            catch
            {
                config = new AgentConfig();
                config.ApplyDefaultsAndNormalize();
            }

            string configDir = Path.GetDirectoryName(Path.GetFullPath(configPath)) ?? AppDomain.CurrentDomain.BaseDirectory;
            string logDir = Path.IsPathRooted(config.LogDirectory)
                ? config.LogDirectory
                : Path.Combine(configDir, config.LogDirectory);

            FileLogger logger = new FileLogger(logDir, consoleMode);
            try
            {
                if (unconfigureMode)
                {
                    StartupTaskManager.UnconfigureSystem(config.Port, logger);
                    return 0;
                }

                // Constructing this moves window state left by earlier versions into the user's
                // folder, which needs these elevated rights. An update run by the service is
                // not any user, so it leaves the files alone.
                using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
                {
                    if (!identity.IsSystem)
                    {
                        _ = new WindowsSystemActions(config, logger);
                    }
                }

                string exePath = Environment.ProcessPath ?? System.Windows.Forms.Application.ExecutablePath;
                StartupTaskManager.ConfigureSystem(config.Port, autostart, exePath, configDir, logger);
                return 0;
            }
            catch (Exception ex)
            {
                logger.Error("Setup command failed", ex);
                if (consoleMode)
                {
                    Console.Error.WriteLine("Setup command failed: " + ex.Message);
                }
                return 1;
            }
        }

        private static bool IsElevated()
        {
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            {
                return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
            }
        }

        private static int RelaunchElevated(string[] args)
        {
            ProcessStartInfo psi = new ProcessStartInfo(Environment.ProcessPath)
            {
                UseShellExecute = true,
                Verb = "runas"
            };
            foreach (string arg in args)
            {
                psi.ArgumentList.Add(arg);
            }
            try
            {
                Process.Start(psi);
                return 0;
            }
            catch (System.ComponentModel.Win32Exception)
            {
                // The administrator prompt was declined.
                return 1;
            }
        }

        // The settings window, for an administrator. It saves the files the service watches.
        private static int RunSetup(string configPath)
        {
            AgentConfig config = LoadOrCreateConfig(configPath, false);
            config.ConfigPath = configPath;
            FileLogger logger = new FileLogger(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(configPath)), "logs"), false);
            WindowsSystemActions actions = new WindowsSystemActions(config, logger);
            using (RoomController controller = new RoomController(config, actions, new WindowsIdleMonitor(),
                new XboxReceiverControllerMonitor(config.XboxReceiverDevicePrefixes), logger))
            {
                Application app = new Application
                {
                    ShutdownMode = ShutdownMode.OnMainWindowClose,
                    ThemeMode = ThemeMode.System
                };
                SetupWindow window = new SetupWindow(config, controller, logger);
                app.MainWindow = window;
                window.Show();
                app.Run();
            }
            return 0;
        }

        private static int FreeLoopbackPort()
        {
            TcpListener probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            int port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            return port;
        }

        // Listens on loopback only and tells the service where, with a secret for calling back.
        private static AgentLink ConnectToService(AgentConfig config, string configPath, HttpServer server,
            RoomController controller, ILogger logger)
        {
            int port = FreeLoopbackPort();
            string secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            server.ListenPrefix = "http://localhost:" + port + "/";
            server.InternalSecret = secret;

            AgentLink link = new AgentLink(port, secret, logger);
            link.ConfigChanged = () =>
            {
                try
                {
                    controller.ReloadConfigAsync(AgentConfig.Load(configPath), File.ReadAllText(configPath), save: false).GetAwaiter().GetResult();
                }
                catch (Exception ex)
                {
                    logger.Warn("Could not reload the configuration: " + ex.Message);
                }
            };
            controller.PersistConsoleEnvironmentMode = link.SaveConsoleMode;
            controller.IsSleepBlocked = () => link.Busy;
            return link;
        }

        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        private static extern uint WTSGetActiveConsoleSessionId();

        [STAThread]
        private static int Main(string[] args)
        {
            System.Windows.Forms.Application.SetHighDpiMode(System.Windows.Forms.HighDpiMode.PerMonitorV2);
            bool consoleMode = false;
            bool explicitConfig = false;
            bool configureMode = false;
            bool unconfigureMode = false;
            bool autostart = false;
            bool demoSetupMode = false;
            bool serviceMode = false;
            bool setupMode = false;
            string inputPipe = null;
            string configPath = ResolveDefaultConfigPath();

            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--console", StringComparison.OrdinalIgnoreCase))
                {
                    consoleMode = true;
                }
                else if (string.Equals(args[i], "--configure", StringComparison.OrdinalIgnoreCase))
                {
                    configureMode = true;
                }
                else if (string.Equals(args[i], "--unconfigure", StringComparison.OrdinalIgnoreCase))
                {
                    unconfigureMode = true;
                }
                else if (string.Equals(args[i], "--autostart", StringComparison.OrdinalIgnoreCase))
                {
                    autostart = true;
                }
                else if (string.Equals(args[i], "--service", StringComparison.OrdinalIgnoreCase))
                {
                    serviceMode = true;
                }
                else if (string.Equals(args[i], "--input-helper", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    inputPipe = args[++i];
                }
                else if (string.Equals(args[i], "--setup", StringComparison.OrdinalIgnoreCase))
                {
                    setupMode = true;
                }
                else if (string.Equals(args[i], "--demo-setup", StringComparison.OrdinalIgnoreCase))
                {
                    demoSetupMode = true;
                }
                else if (string.Equals(args[i], "--config", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    configPath = args[++i];
                    explicitConfig = true;
                }
            }

            if (inputPipe != null)
            {
                string logDirectory = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(configPath)), "logs");
                InputHelper.Run(inputPipe, new WindowsRemoteInputSender(), InputHelper.AttachToInputDesktop,
                    new FileLogger(logDirectory, false));
                return 0;
            }

            if (serviceMode)
            {
                ServiceBase.Run(new ServiceHost(configPath));
                return 0;
            }

            if (configureMode || unconfigureMode)
            {
                if (!IsElevated())
                {
                    return RelaunchElevated(args);
                }
                return RunSetupCommand(configureMode, unconfigureMode, autostart, explicitConfig, configPath, consoleMode);
            }

            if (demoSetupMode)
            {
                AgentConfig demoConfig = new AgentConfig();
                demoConfig.ApplyDefaultsAndNormalize();
                foreach (var profile in demoConfig.Profiles)
                {
                    if (string.Equals(profile.Id, "office", StringComparison.OrdinalIgnoreCase))
                    {
                        profile.Name = "Desk";
                    }
                    profile.CloseApps = Array.Empty<string>();
                }
                FileLogger demoLogger = new FileLogger(Path.Combine(Path.GetTempPath(), "cerberus-demo-logs"), false);
                WindowsIdleMonitor demoIdle = new WindowsIdleMonitor();
                XboxReceiverControllerMonitor demoXbox = new XboxReceiverControllerMonitor(demoConfig.XboxReceiverDevicePrefixes);
                WindowsSystemActions demoActions = new WindowsSystemActions(demoConfig, demoLogger);
                using (RoomController demoController = new RoomController(demoConfig, demoActions, demoIdle, demoXbox, demoLogger))
                {
                    System.Windows.Media.RenderOptions.ProcessRenderMode = System.Windows.Interop.RenderMode.SoftwareOnly;
                    Application wpfApp = new Application
                    {
                        ShutdownMode = ShutdownMode.OnMainWindowClose,
                        ThemeMode = ThemeMode.Dark
                    };
                    SetupWindow window = new SetupWindow(demoConfig, demoController, demoLogger, "http://valkyrie-pc:8090");
                    wpfApp.MainWindow = window;
                    window.Show();
                    wpfApp.Run();
                }
                return 0;
            }

            // With the service installed this app runs with the user's normal rights. Without
            // it (the standalone exe) it serves the network itself, which needs elevation.
            bool underService = ServiceHost.IsInstalled();
            if ((setupMode || !underService) && !IsElevated())
            {
                return RelaunchElevated(args);
            }
            if (setupMode)
            {
                return RunSetup(configPath);
            }

            bool createdNew;
            using (Mutex singleInstance = new Mutex(true, "Local\\CerberusServiceSingleInstanceMutex", out createdNew))
            {
                if (!createdNew)
                {
                    return 0;
                }

                AgentConfig config;
                try
                {
                    config = LoadOrCreateConfig(configPath, !explicitConfig && !underService);
                }
                catch (Exception ex)
                {
                    if (consoleMode)
                    {
                        Console.Error.WriteLine("Failed to load config: " + ex.Message);
                    }
                    return 1;
                }

                string configDir = Path.GetDirectoryName(Path.GetFullPath(configPath)) ?? AppDomain.CurrentDomain.BaseDirectory;
                string logDir = Path.IsPathRooted(config.LogDirectory)
                    ? config.LogDirectory
                    : Path.Combine(configDir, config.LogDirectory);

                if (underService)
                {
                    // Each user logs to their own folder; the shared one is the service's.
                    logDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CerberusService", "logs");
                }

                FileLogger logger = new FileLogger(logDir, consoleMode);
                logger.Info("CerberusService starting...");

                WindowsIdleMonitor idleMonitor = new WindowsIdleMonitor();
                XboxReceiverControllerMonitor controllerMonitor = new XboxReceiverControllerMonitor(config.XboxReceiverDevicePrefixes);
                WindowsSystemActions actions = new WindowsSystemActions(config, logger);
                Application wpfApp = null;
                Action requestShutdown = () =>
                {
                    if (wpfApp != null)
                    {
                        wpfApp.Dispatcher.BeginInvoke(new Action(() => wpfApp.Shutdown()));
                    }
                    else if (Application.Current != null)
                    {
                        Application.Current.Dispatcher.BeginInvoke(new Action(() => Application.Current.Shutdown()));
                    }
                };
                using (WindowsSystemMonitor systemMonitor = new WindowsSystemMonitor(logger, config))
                using (RoomController controller = new RoomController(config, actions, idleMonitor, controllerMonitor, logger))
                using (UpdateService updateService = new UpdateService(config, logger, requestShutdown))
                using (HttpServer server = new HttpServer(config, controller, logger, systemMonitor, updateService))
                using (TrayIconHost trayIcon = new TrayIconHost(config.Port, configPath, config, controller, logger, updateService, underService))
                using (AgentLink link = underService ? ConnectToService(config, configPath, server, controller, logger) : null)
                {
                    PowerModeChangedEventHandler powerHandler = delegate(object sender, PowerModeChangedEventArgs e)
                    {
                        if (e.Mode == PowerModes.Suspend)
                        {
                            controller.OnPowerSuspend();
                        }
                        else if (e.Mode == PowerModes.Resume)
                        {
                            controller.OnPowerResume();
                        }
                    };

                    SystemEvents.PowerModeChanged += powerHandler;
                    SessionSwitchEventHandler sessionSwitchHandler = delegate(object sender, SessionSwitchEventArgs e)
                    {
                        if (e.Reason == SessionSwitchReason.SessionLock)
                        {
                            controller.IsSessionLocked = true;
                        }
                        else if (e.Reason == SessionSwitchReason.SessionUnlock)
                        {
                            controller.IsSessionLocked = false;
                        }
                    };
                    SystemEvents.SessionSwitch += sessionSwitchHandler;

                    SessionEndingEventHandler sessionEndingHandler = delegate(object sender, SessionEndingEventArgs e)
                    {
                        controller.OnSessionEnding(e.Reason.ToString());
                    };

                    SystemEvents.SessionEnding += sessionEndingHandler;

                    int ownSession = Process.GetCurrentProcess().SessionId;
                    Func<bool> onScreen = () => !underService || ownSession == (int)WTSGetActiveConsoleSessionId();

                    CancellationTokenSource idleCts = new CancellationTokenSource();
                    Task.Run(async () =>
                    {
                        while (!idleCts.Token.IsCancellationRequested)
                        {
                            try
                            {
                                await Task.Delay(TimeSpan.FromSeconds(15), idleCts.Token).ConfigureAwait(false);
                                if (!onScreen()) continue;
                                await controller.CheckIdleAsync().ConfigureAwait(false);
                            }
                            catch (TaskCanceledException)
                            {
                                break;
                            }
                            catch (Exception ex)
                            {
                                logger.Error("Idle check loop error", ex);
                            }
                        }
                    });

                    int pollMs = config.ControllerPollIntervalMs > 0 ? config.ControllerPollIntervalMs : 1000;
                    if (config.GetControllerTriggerProfile() != null)
                    {
                        logger.Info("Xbox receiver controller trigger enabled (poll=" + pollMs + "ms).");
                    }
                    else
                    {
                        logger.Info("Xbox receiver controller trigger disabled.");
                    }
                    Task.Run(async () =>
                    {
                        while (!idleCts.Token.IsCancellationRequested)
                        {
                            try
                            {
                                await Task.Delay(pollMs, idleCts.Token).ConfigureAwait(false);
                                if (!onScreen()) continue;
                                await controller.CheckStreamingStateAsync().ConfigureAwait(false);
                                await controller.CheckControllerTriggerAsync().ConfigureAwait(false);
                            }
                            catch (TaskCanceledException)
                            {
                                break;
                            }
                            catch (InvalidOperationException ex)
                            {
                                logger.Warn("Controller trigger skipped: " + ex.Message);
                            }
                            catch (Exception ex)
                            {
                                logger.Error("Controller trigger loop error", ex);
                            }
                        }
                    });

                    try
                    {
                        wpfApp = new Application
                        {
                            ShutdownMode = ShutdownMode.OnExplicitShutdown,
                            ThemeMode = ThemeMode.System
                        };

                        server.Start();
                        link?.Start();
                        Task.Run(async () =>
                        {
                            try
                            {
                                await controller.ReconcileStartupStateAsync().ConfigureAwait(false);
                            }
                            catch (Exception ex)
                            {
                                logger.Error("Startup state reconciliation error", ex);
                            }
                        });
                        Task.Run(async () =>
                        {
                            try
                            {
                                await Task.Delay(TimeSpan.FromSeconds(10), idleCts.Token).ConfigureAwait(false);
                                if (config.CheckForUpdatesOnStartup)
                                {
                                    await updateService.CheckForUpdatesAsync(idleCts.Token).ConfigureAwait(false);
                                }
                                while (!idleCts.Token.IsCancellationRequested)
                                {
                                    await Task.Delay(TimeSpan.FromHours(6), idleCts.Token).ConfigureAwait(false);
                                    if (config.CheckForUpdatesOnStartup)
                                    {
                                        await updateService.CheckForUpdatesAsync(idleCts.Token).ConfigureAwait(false);
                                    }
                                }
                            }
                            catch (TaskCanceledException)
                            {
                            }
                            catch (Exception ex)
                            {
                                logger.Warn("Background update check error: " + ex.Message);
                            }
                        });
                        // WPF message loop services SystemEvents, NotifyIcon, and SetupWindow with ThemeMode.System
                        wpfApp.Run();
                    }
                    finally
                    {
                        idleCts.Cancel();
                        idleCts.Dispose();
                        SystemEvents.PowerModeChanged -= powerHandler;
                        SystemEvents.SessionSwitch -= sessionSwitchHandler;
                        SystemEvents.SessionEnding -= sessionEndingHandler;
                        logger.Info("CerberusService stopped.");
                    }
                }
            }

            return 0;
        }
    }
}
