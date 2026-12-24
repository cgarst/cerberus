using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace RoomAgent
{
    // Power, lock and Steam. Display, audio, window and overlay control are not ported yet:
    // those members report that nothing is there, or do nothing.
    internal sealed class LinuxSystemActions : ISystemActions
    {
        private readonly ILogger _logger;

        public LinuxSystemActions(ILogger logger)
        {
            _logger = logger;
        }

        // Returns false if the command is missing, fails or takes too long.
        private bool Run(string command, params string[] args)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(command);
                foreach (string arg in args) info.ArgumentList.Add(arg);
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
            ProcessStartInfo info = new ProcessStartInfo("xdg-open");
            info.ArgumentList.Add(target);
            using (Process.Start(info)) { }
        }

        public void LaunchApp(string target) { Open(target); }
        public void OpenSteamBigPicture() { Open("steam://open/bigpicture"); }

        public void CloseSteamBigPicture(string closeMode)
        {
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

        public bool IsMonitorAvailable(string expectedMonitor) { return true; }
        public void SwitchDisplay(EnvironmentConfig env) { }
        public bool VerifyOutputDevices(EnvironmentConfig env, bool checkAudio, out string details) { details = ""; return true; }
        public bool TrySwitchToVirtualDisplayFallback(out string displayName) { displayName = ""; return false; }
        public bool TrySetDefaultAudioPlaybackDevice(string expectedAudio, out string matchedDevice) { matchedDevice = ""; return false; }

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

        public IList<DesktopShortcutInfo> GetDesktopShortcuts() { return new List<DesktopShortcutInfo>(); }
        public bool LaunchDesktopShortcut(string pathOrName, out string launchedName) { launchedName = ""; return false; }
        public IList<OpenWindowInfo> GetOpenWindows() { return new List<OpenWindowInfo>(); }
        public bool FocusWindow(long hwnd) { return false; }
        public bool MaximizeWindow(long hwnd) { return false; }
        public bool CloseWindow(long hwnd) { return false; }
        public bool OpenTaskView() { return false; }
        public ICollection<long> GetOpenWindowHandles() { return new List<long>(); }
        public void FocusNewWindows(ICollection<long> existingWindows, ICollection<string> ignoredProcessNames) { }
        public void CancelWindowFocus() { }
        public void CloseSteamWindow() { }
        public void CloseApplications(string[] appNames) { }
        public void CloseWindowWhenReady(string processName, string exactTitle = null) { }
        public void StartHueSync() { }
        public void StopHueSync() { }

        public FrozenGame GetFrozenGame() { return null; }
        public bool TryFreezeGame(int pid, string name, string heroUrl, out string error) { error = "Freezing games is not available on Linux yet."; return false; }
        public void ResumeFrozenGame(bool focus) { }
        public bool? GetOsdEnabled() { return null; }
        public bool TrySetOsdEnabled(bool enabled, out bool currentState) { currentState = false; return false; }
        public string GetOsdMode() { return null; }
        public bool TrySetOsdMode(string mode, out string currentMode, out bool currentEnabled) { currentMode = "off"; currentEnabled = false; return false; }
        public StreamingSessionInfo GetStreamingSessionInfo() { return new StreamingSessionInfo(); }
        public bool StopStreamingSession() { return false; }
    }
}
