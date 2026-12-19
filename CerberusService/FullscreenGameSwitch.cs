using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace RoomAgent
{
    internal interface IForegroundDesktop
    {
        int NotificationState { get; }
        IntPtr Foreground { get; }
        bool Responds(IntPtr window);
        bool Focus(IntPtr window);
        void Minimize(IntPtr window);
    }

    internal sealed class WindowsForegroundDesktop : IForegroundDesktop
    {
        private const int SwMinimize = 6;

        [DllImport("shell32.dll")]
        private static extern int SHQueryUserNotificationState(out int state);

        [DllImport("user32.dll")]
        private static extern bool IsHungAppWindow(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr window, int command);

        public int NotificationState => SHQueryUserNotificationState(out int state) == 0 ? state : 0;
        public IntPtr Foreground => new IntPtr(NativeInterop.GetForegroundWindowHandle());
        // A frozen game stops responding, and switching to or from it would hang with it.
        public bool Responds(IntPtr window) => !IsHungAppWindow(window);
        public bool Focus(IntPtr window) => NativeInterop.FocusWindowByHandle(window.ToInt64());
        public void Minimize(IntPtr window) => ShowWindow(window, SwMinimize);
    }

    // An exclusive fullscreen game draws over other windows, so a broadcast has to
    // take the game off the screen and put it back afterwards.
    internal sealed class FullscreenGameSwitch
    {
        // QUNS_RUNNING_D3D_FULL_SCREEN. Borderless games report another state.
        internal const int ExclusiveFullscreen = 3;

        private readonly IForegroundDesktop _desktop;
        private readonly ILogger _logger;
        private IntPtr _game;
        private IntPtr _leftInFront;

        public FullscreenGameSwitch(IForegroundDesktop desktop, ILogger logger)
        {
            _desktop = desktop;
            _logger = logger;
        }

        // Puts the overlay in front of an exclusive fullscreen game. previous holds
        // the windows of a broadcast this one replaces. True while a game is set aside.
        public bool Leave(IntPtr overlay, ICollection<IntPtr> previous)
        {
            if (_game != IntPtr.Zero && !StillAway(previous)) _game = IntPtr.Zero;

            if (_game == IntPtr.Zero)
            {
                int state = _desktop.NotificationState;
                IntPtr game = _desktop.Foreground;
                _logger?.Info("Broadcast: notification state " + state);
                if (state != ExclusiveFullscreen || game == IntPtr.Zero || !_desktop.Responds(game)) return false;
                _game = game;
            }

            bool focused = _desktop.Focus(overlay);
            if (!focused) _desktop.Minimize(_game);
            _leftInFront = _desktop.Foreground;
            _logger?.Info("Broadcast: left the fullscreen game, overlay focused: " + focused);
            return true;
        }

        // Goes back to the game, unless someone has since switched to something else.
        public void Return(ICollection<IntPtr> overlays)
        {
            if (_game == IntPtr.Zero) return;
            IntPtr game = _game;
            bool away = StillAway(overlays);
            _game = IntPtr.Zero;
            if (!away || !_desktop.Responds(game)) return;
            bool returned = _desktop.Focus(game);
            _logger?.Info("Broadcast: returned to the game: " + returned);
        }

        private bool StillAway(ICollection<IntPtr> overlays)
        {
            IntPtr front = _desktop.Foreground;
            return front == IntPtr.Zero || front == _game || front == _leftInFront || overlays.Contains(front);
        }
    }
}
