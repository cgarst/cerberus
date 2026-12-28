using System;
using System.Collections.Generic;

namespace RoomAgent
{
    public class DesktopShortcutInfo
    {
        public string Name { get; set; }
        public string Path { get; set; }
        public string Extension { get; set; }
        public string Source { get; set; }
        public string IconDataUrl { get; set; }
    }

    public class OpenWindowInfo
    {
        public long Hwnd { get; set; }
        public int Pid { get; set; }
        public string ProcessName { get; set; }
        public string Title { get; set; }
        public string IconDataUrl { get; set; }
    }

    public sealed class SavedWindowPlacement
    {
        public long Hwnd { get; set; }
        public int Pid { get; set; }
        public uint Flags { get; set; }
        public uint ShowCmd { get; set; }
        public int MinX { get; set; }
        public int MinY { get; set; }
        public int MaxX { get; set; }
        public int MaxY { get; set; }
        public int NormalLeft { get; set; }
        public int NormalTop { get; set; }
        public int NormalRight { get; set; }
        public int NormalBottom { get; set; }
        public bool HasWindowRect { get; set; }
        public int RectLeft { get; set; }
        public int RectTop { get; set; }
        public int RectRight { get; set; }
        public int RectBottom { get; set; }
    }

    public class StreamingSessionInfo
    {
        public bool Active { get; set; }
        public string DisplayName { get; set; }
        public string Reason { get; set; }
    }

    public interface ISystemActions
    {
        void SwitchToFreshVirtualDesktop();
        void RevertVirtualDesktop();
        void HideTaskbar();
        void ShowTaskbar();
        void HideDesktopIcons();
        void ShowDesktopIcons();
        void EnterXboxMode();
        void ExitXboxMode();
        void MoveCursorToRightEdge();
        bool HasPendingConsoleEnvironmentRevert();
        void MinimizeAllWindows();
        void RestoreMinimizedWindows();
        void SaveWindowPositions();
        void RestoreWindowPositions();
        IList<DesktopShortcutInfo> GetDesktopShortcuts();
        bool LaunchDesktopShortcut(string pathOrName, out string launchedName);
        IList<OpenWindowInfo> GetOpenWindows();
        bool FocusWindow(long hwnd);
        bool MaximizeWindow(long hwnd);
        bool CloseWindow(long hwnd);
        bool OpenTaskView();
        FrozenGame GetFrozenGame();
        bool TryFreezeGame(int pid, string name, string heroUrl, out string error);
        // focus brings the game back to the front, for when the user asked for it.
        void ResumeFrozenGame(bool focus);
        bool? GetOsdEnabled();
        bool TrySetOsdEnabled(bool enabled, out bool currentState);
        string GetOsdMode();
        bool TrySetOsdMode(string mode, out string currentMode, out bool currentEnabled);
        bool IsMonitorAvailable(string expectedMonitor);
        // The names of the displays showing a picture now, or null when that cannot be read.
        List<string> GetShowingDisplays();
        bool TrySwitchToVirtualDisplayFallback(out string displayName);
        void SwitchDisplay(EnvironmentConfig env);
        bool VerifyOutputDevices(EnvironmentConfig env, bool checkAudio, out string details);
        bool TrySetDefaultAudioPlaybackDevice(string expectedAudio, out string matchedDevice);
        void OpenSteamBigPicture();
        void CloseSteamBigPicture(string closeMode);
        void CloseSteamWindow();
        void CloseApplications(string[] appNames);
        void LaunchApp(string target);
        void CloseWindowWhenReady(string processName, string exactTitle = null);
        ICollection<long> GetOpenWindowHandles();
        void FocusNewWindows(ICollection<long> existingWindows, ICollection<string> ignoredProcessNames);
        void CancelWindowFocus();
        void StartHueSync();
        void StopHueSync();
        StreamingSessionInfo GetStreamingSessionInfo();
        bool StopStreamingSession();
        void SleepComputer();
        void ShutdownComputer();
        bool LockWorkstation();
        void RestartComputer();
    }
}
