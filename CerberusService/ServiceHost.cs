using System;
using System.IO;
using System.ServiceProcess;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // The Windows service: runs from boot as SYSTEM, whoever is or is not signed in.
    internal sealed class ServiceHost : ServiceBase
    {
        public const string Name = "CerberusService";

        private readonly string _configPath;
        private readonly CancellationTokenSource _cts = new CancellationTokenSource();
        private AgentConfig _config;
        private FileLogger _logger;
        private AgentRegistry _agents;
        private HttpServer _server;
        private UpdateService _updates;
        private FileSystemWatcher _watcher;
        private Timer _reloadTimer;

        public ServiceHost(string configPath)
        {
            ServiceName = Name;
            _configPath = configPath;
        }

        public static bool IsInstalled()
        {
            foreach (ServiceController service in ServiceController.GetServices())
            {
                using (service)
                {
                    if (string.Equals(service.ServiceName, Name, StringComparison.OrdinalIgnoreCase)) return true;
                }
            }
            return false;
        }

        protected override void OnStart(string[] args)
        {
            _config = AgentConfig.Load(_configPath);
            string configDir = Path.GetDirectoryName(Path.GetFullPath(_configPath));
            _logger = new FileLogger(Path.Combine(configDir, "logs"), false);
            _logger.Info("CerberusService background service starting...");

            WindowsUpdateService windowsUpdate = new WindowsUpdateService(_logger);
            _agents = new AgentRegistry(_logger);
            _agents.ConsoleModeChanged = SaveConsoleMode;
            _agents.Start();

            _updates = new UpdateService(_config, _logger, () => { });
            _server = new HttpServer(_config, null, _logger, null, _updates, windowsUpdate);
            _server.Gateway = new ServiceGateway(_config, _agents, new WindowsSystemActions(_config, _logger), windowsUpdate, _logger);
            _server.Start();

            // Setup saves these files from the signed-in user's desktop.
            _reloadTimer = new Timer(_ => Reload());
            _watcher = new FileSystemWatcher(configDir, "*.json");
            FileSystemEventHandler changed = (sender, e) => _reloadTimer.Change(500, Timeout.Infinite);
            _watcher.Changed += changed;
            _watcher.Created += changed;
            _watcher.EnableRaisingEvents = true;

            Task.Run(() => TellAppsWhenBusyAsync(windowsUpdate));
            Task.Run(CheckForUpdatesAsync);
        }

        private void SaveConsoleMode(string profileId, string mode)
        {
            try
            {
                _config.SetRoomConsoleEnvironmentMode(profileId, mode);
                _config.Save();
            }
            catch (Exception ex)
            {
                _logger.Error("Could not save the console environment mode", ex);
            }
        }

        private void Reload()
        {
            try
            {
                int port = _config.Port;
                _config.UpdateFrom(AgentConfig.Load(_configPath), File.ReadAllText(_configPath));
                if (_config.Port != port)
                {
                    StartupTaskManager.EnsureFirewallRule(_config.Port, _logger);
                    _server.Restart();
                }
                _agents.Broadcast("reload");
            }
            catch (Exception ex)
            {
                _logger.Warn("Could not reload the configuration: " + ex.Message);
            }
        }

        private async Task TellAppsWhenBusyAsync(WindowsUpdateService windowsUpdate)
        {
            while (!_cts.IsCancellationRequested)
            {
                _agents.SetBusy(windowsUpdate.IsInstalling);
                await Task.Delay(1000).ConfigureAwait(false);
            }
        }

        private async Task CheckForUpdatesAsync()
        {
            try
            {
                await Task.Delay(TimeSpan.FromSeconds(30), _cts.Token).ConfigureAwait(false);
                while (!_cts.IsCancellationRequested)
                {
                    if (_config.CheckForUpdatesOnStartup)
                    {
                        await _updates.CheckForUpdatesAsync(_cts.Token).ConfigureAwait(false);
                    }
                    await Task.Delay(TimeSpan.FromHours(6), _cts.Token).ConfigureAwait(false);
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception ex)
            {
                _logger.Warn("Background update check error: " + ex.Message);
            }
        }

        protected override void OnStop()
        {
            _cts.Cancel();
            _watcher?.Dispose();
            _reloadTimer?.Dispose();
            _server?.Dispose();
            _updates?.Dispose();
            _agents?.Dispose();
            _logger?.Info("CerberusService background service stopped.");
        }
    }
}
