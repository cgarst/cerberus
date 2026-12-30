using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // Power, lock, Steam, displays, audio and windows. Overlay control and the like are not ported yet:
    // those members report that nothing is there, or do nothing.
    internal sealed class LinuxSystemActions : ISystemActions
    {
        private readonly ILogger _logger;
        private readonly KWinWindows _windows;
        private readonly GameModeWindows _games;
        private readonly UinputSender _keyboard;
        private readonly LinuxGameFreezer _freezer;
        private readonly SteamLauncher _launcher;

        private readonly Func<string> _shortcutsFolder;

        public LinuxSystemActions(ILogger logger, Func<string> shortcutsFolder, GameModeWindows.GameLookup games,
            KWinWindows windows)
        {
            _games = new GameModeWindows(games, logger);
            _keyboard = new UinputSender(logger);
            _shortcutsFolder = shortcutsFolder;
            _logger = logger;
            _windows = windows;
            _freezer = new LinuxGameFreezer(Path.Combine(HostPlatform.DataDirectory, "frozen-game.json"), logger,
                _windows.Minimize, id => _windows.Restore(id));
            _launcher = new SteamLauncher(logger, Open);
        }

        // Returns false if the command is missing, fails or takes too long.
        private bool Run(string command, params string[] args)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(command);
                foreach (string arg in args) info.ArgumentList.Add(arg);
                SessionEnvironment.Apply(info);
                using (Process process = Process.Start(info))
                {
                    if (process.WaitForExit(10000) && process.ExitCode == 0) return true;
                }
            }
            catch (Exception ex)
            {
                _logger.Error("Could not run " + command, ex);
                return false;
            }
            _logger.Warn(command + " " + string.Join(" ", args) + " failed");
            return false;
        }

        // Steam and the programs xdg-open starts keep running, so this does not wait for them.
        private void Open(string target)
        {
            // Game Mode has no file opener; its running Steam takes links from the steam command.
            bool steamLink = target.StartsWith("steam://", StringComparison.OrdinalIgnoreCase);
            Start(steamLink && GameModeIntegration.IsActive() ? "steam" : "xdg-open", target);
        }

        public void LaunchApp(string target)
        {
            // A game asked for just after a wake or a profile switch waits for Steam.
            if (target.StartsWith("steam://rungameid/", StringComparison.OrdinalIgnoreCase)) _launcher.Launch(target);
            else Open(target);
        }

        public void OpenSteamBigPicture() { Open("steam://open/bigpicture"); }

        public void CloseSteamBigPicture(string closeMode)
        {
            // In Game Mode, Big Picture is the session itself.
            if (GameModeIntegration.IsActive()) return;
            if (string.Equals(closeMode, "exit-steam", StringComparison.OrdinalIgnoreCase)) Open("steam://exit");
            else Open("steam://close/bigpicture");
        }

        public void SleepComputer() { Run("systemctl", "suspend"); }
        public void ShutdownComputer() { Run("systemctl", "poweroff"); }
        public void RestartComputer() { Run("systemctl", "reboot"); }

        public bool LockWorkstation()
        {
            return Run("busctl", "--user", "call", "org.freedesktop.ScreenSaver", "/ScreenSaver",
                "org.freedesktop.ScreenSaver", "Lock");
        }

        public bool IsMonitorAvailable(string expectedMonitor)
        {
            // Game Mode cannot list displays, so ask the kernel what is connected. Otherwise, no
            // answer means the desktop is not up yet, as just after boot, so a switch waits for it.
            if (GameModeIntegration.IsActive())
            {
                return LinuxDisplays.ScanConnectors(expectedMonitor) != null || GameModeScreens.IsForced(expectedMonitor);
            }
            var outputs = LinuxDisplays.Query();
            return outputs != null && LinuxDisplays.Find(outputs, expectedMonitor) != null;
        }

        public List<string> GetShowingDisplays()
        {
            if (GameModeIntegration.IsActive())
            {
                // A stream's virtual screen has taken over from the real ones.
                if (GameModeScreens.IsVirtualShown()) return new List<string>();
            }
            else if (LinuxDisplays.Query() == null) return null;
            return HostPlatform.GetAllDisplayInfos().Where(d => d.IsActive).Select(d => d.FriendlyName).ToList();
        }

        public void SwitchDisplay(EnvironmentConfig env)
        {
            if (string.IsNullOrWhiteSpace(env.Monitor)) return;
            _logger.Info(string.Format("Switching display to \"{0}\" ({1}x{2}@{3}Hz, hdr={4})",
                env.Monitor, env.Width, env.Height, env.RefreshRate, env.Hdr.HasValue ? env.Hdr.Value.ToString() : "unchanged"));
            LinuxDisplays.SwitchTo(env, _logger);
        }

        public bool VerifyOutputDevices(EnvironmentConfig env, bool checkAudio, out string details)
        {
            // A desktop profile does not match while Game Mode is on, even with the right devices.
            if (!GameModeIntegration.Wants(env) && GameModeIntegration.IsActive())
            {
                details = "Game Mode is on";
                return false;
            }
            var outputs = LinuxDisplays.Query();
            bool monitorOk = true;
            // Game Mode cannot list displays; the kernel says which one it is showing on. A stream's
            // virtual screen stands in for the profile's.
            if (GameModeIntegration.IsActive() && !GameModeScreens.IsVirtualShown() &&
                !string.IsNullOrWhiteSpace(env.Monitor))
            {
                string connector = LinuxDisplays.ScanConnectors(env.Monitor);
                monitorOk = connector != null && GameModeScreens.IsShowing(connector);
            }
            if (outputs != null && !string.IsNullOrWhiteSpace(env.Monitor))
            {
                var target = LinuxDisplays.Find(outputs, env.Monitor);
                monitorOk = target != null && target.Enabled &&
                    (!env.Hdr.HasValue || !target.HdrSupported || target.HdrEnabled == env.Hdr.Value);
            }
            // A stream has the sound until it ends, so the profile's output is not expected then.
            string audio = checkAudio && !StreamScreen.Active && !string.IsNullOrWhiteSpace(env.Audio) ? LinuxAudio.DefaultName() : null;
            bool audioOk = audio == null || DisplayCatalog.Contains(audio, env.Audio);
            details = string.Format("monitor \"{0}\" {1}, audio \"{2}\" (expected \"{3}\")",
                env.Monitor, monitorOk ? "ok" : "not ready", audio ?? "not checked", env.Audio);
            return monitorOk && audioOk;
        }

        public bool TrySwitchToVirtualDisplayFallback(out string displayName) { displayName = ""; return false; }

        public bool TrySetDefaultAudioPlaybackDevice(string expectedAudio, out string matchedDevice)
        {
            // punktfunk puts the previous output back when the stream ends.
            if (StreamScreen.Active)
            {
                matchedDevice = "";
                _logger.Info("Leaving the audio output to the punktfunk stream.");
                return true;
            }
            bool ok = LinuxAudio.TrySetDefault(expectedAudio, out matchedDevice);
            if (ok) _logger.Info("Set default audio output to \"" + matchedDevice + "\"");
            else _logger.Warn("Could not set the audio output matching \"" + expectedAudio + "\"");
            return ok;
        }

        public void SwitchToFreshVirtualDesktop() { }
        public void RevertVirtualDesktop() { }
        public void HideTaskbar() { }
        public void ShowTaskbar() { }
        public void HideDesktopIcons() { }
        public void ShowDesktopIcons() { }
        public void EnterXboxMode() { }
        public void ExitXboxMode() { }
        public void MoveCursorToRightEdge() { }
        public bool HasPendingConsoleEnvironmentRevert() { return false; }
        public void MinimizeAllWindows() { }
        public void RestoreMinimizedWindows() { }
        public void SaveWindowPositions() { }
        public void RestoreWindowPositions() { }

        public IList<DesktopShortcutInfo> GetDesktopShortcuts() { return DesktopShortcuts.List(_shortcutsFolder()); }

        // Only what the list offers can be launched, by its path or its name.
        public bool LaunchDesktopShortcut(string pathOrName, out string launchedName)
        {
            launchedName = "";
            IList<DesktopShortcutInfo> shortcuts = GetDesktopShortcuts();
            DesktopShortcutInfo match = shortcuts.FirstOrDefault(s => s.Path == pathOrName)
                ?? shortcuts.FirstOrDefault(s => string.Equals(s.Name, pathOrName?.Trim(), StringComparison.OrdinalIgnoreCase));
            if (match == null) return false;

            _logger.Info("Launching shortcut \"" + match.Name + "\"");
            if (match.Path == DesktopShortcuts.BigPicture) OpenSteamBigPicture();
            else
            {
                var entry = DesktopShortcuts.Entry(match.Path);
                if (entry == null) return false;
                string link = DesktopShortcuts.Link(entry);
                if (link != null) Open(link);
                else Start("gio", "launch", match.Path);
            }
            launchedName = match.Name;
            return true;
        }

        // For programs that keep running, so this does not wait for them.
        private void Start(string command, params string[] args)
        {
            ProcessStartInfo info = new ProcessStartInfo(command);
            foreach (string arg in args) info.ArgumentList.Add(arg);
            SessionEnvironment.Apply(info);
            using (Process.Start(info)) { }
        }
        public IList<OpenWindowInfo> GetOpenWindows() { return GameModeIntegration.IsActive() ? _games.List() : _windows.List(); }
        public bool FocusWindow(long hwnd) { return _windows.Focus(hwnd); }
        public bool MaximizeWindow(long hwnd) { return _windows.Maximize(hwnd); }
        public bool CloseWindow(long hwnd) { return GameModeIntegration.IsActive() ? _games.Close(hwnd) : _windows.Close(hwnd); }
        // KWin's Overview, the counterpart of Task View. In Game Mode, Shift+Tab, which opens
        // Steam's overlay over a game.
        public bool OpenTaskView()
        {
            if (GameModeIntegration.IsActive()) return _keyboard.SendKeyCombo(new ushort[] { 0x10 /* Shift */, 0x09 /* Tab */ });
            return Run("busctl", "--user", "call", "org.kde.kglobalaccel", "/component/kwin",
                "org.kde.kglobalaccel.Component", "invokeShortcut", "s", "Overview");
        }
        public ICollection<long> GetOpenWindowHandles() { return new List<long>(); }
        public void FocusNewWindows(ICollection<long> existingWindows, ICollection<string> ignoredProcessNames) { }
        public void CancelWindowFocus() { }
        public void CloseSteamWindow() { }
        public void CloseApplications(string[] appNames) { }
        public void CloseWindowWhenReady(string processName, string exactTitle = null) { }
        public void StartHueSync() { }
        public void StopHueSync() { }

        public FrozenGame GetFrozenGame() { return _freezer.Current; }
        public bool TryFreezeGame(int pid, string name, string heroUrl, out string error) { return _freezer.TryFreeze(pid, name, heroUrl, out error); }

        public void ResumeFrozenGame(bool focus)
        {
            FrozenGame game = _freezer.Resume();
            if (focus && game != null && game.Windows.Count > 0) _windows.Focus(game.Windows[0]);
        }
        public bool? GetOsdEnabled() { return null; }
        public bool TrySetOsdEnabled(bool enabled, out bool currentState) { currentState = false; return false; }
        public string GetOsdMode() { return null; }
        public bool TrySetOsdMode(string mode, out string currentMode, out bool currentEnabled) { currentMode = "off"; currentEnabled = false; return false; }
        // punktfunk only, and only once its hooks are set up.
        public StreamingSessionInfo GetStreamingSessionInfo()
        {
            return StreamScreen.Active
                ? new StreamingSessionInfo { Active = true, DisplayName = "punktfunk", Reason = "punktfunk stream" }
                : new StreamingSessionInfo { Active = false, DisplayName = "", Reason = "" };
        }
        public bool StopStreamingSession() { return StreamScreen.Stop(_logger); }
    }
}
