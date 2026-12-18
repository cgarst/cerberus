using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace RoomAgent
{
    internal static class BroadcastLimits
    {
        public const int MaxMessageLength = 200;
        public const int MinSeconds = 3;
        public const int MaxSeconds = 300;
        public const int DefaultSeconds = 10;
    }

    internal interface IBroadcastPresenter
    {
        void Show(string message, int seconds);
    }

    // Covers every display with a message until it times out or someone clicks it.
    // It does not take focus, so a game keeps running underneath. Exclusive
    // fullscreen games draw over it.
    internal sealed class WpfBroadcastPresenter : IBroadcastPresenter
    {
        private static readonly IntPtr HwndTopmost = new IntPtr(-1);
        private const uint SwpNoActivate = 0x0010;

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int width, int height, uint flags);

        // Both are only touched on the UI thread.
        private readonly List<Window> _windows = new List<Window>();
        private DispatcherTimer _timer;

        public void Show(string message, int seconds)
        {
            Application app = Application.Current;
            if (app == null) throw new InvalidOperationException("The PC cannot show messages right now.");
            app.Dispatcher.Invoke(() => ShowOnUiThread(message, seconds));
        }

        private void ShowOnUiThread(string message, int seconds)
        {
            Close();
            foreach (System.Windows.Forms.Screen screen in System.Windows.Forms.Screen.AllScreens)
            {
                System.Drawing.Rectangle bounds = screen.Bounds;
                Window window = CreateWindow(message);
                IntPtr handle = new WindowInteropHelper(window).EnsureHandle();
                // Screen bounds are in pixels, which WPF's Left and Width are not.
                Action cover = () => SetWindowPos(handle, HwndTopmost, bounds.X, bounds.Y, bounds.Width, bounds.Height, SwpNoActivate);
                cover();
                _windows.Add(window);
                window.Show();
                // Moving to a display with different scaling resizes the window.
                cover();
            }

            _timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(seconds) };
            _timer.Tick += (sender, e) => Close();
            _timer.Start();
        }

        private void Close()
        {
            _timer?.Stop();
            _timer = null;
            foreach (Window window in _windows) window.Close();
            _windows.Clear();
        }

        // Its clicks reach the window, which closes on a click anywhere.
        private static Border CreateCloseButton()
        {
            Brush idle = new SolidColorBrush(Color.FromRgb(0x27, 0x2e, 0x39));
            Brush hover = new SolidColorBrush(Color.FromRgb(0x32, 0x3a, 0x45));
            Border button = new Border
            {
                Width = 64,
                Height = 64,
                Margin = new Thickness(32),
                CornerRadius = new CornerRadius(4),
                Background = idle,
                Cursor = Cursors.Hand,
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Top,
                Child = new TextBlock
                {
                    Text = "\u2715",
                    FontSize = 30,
                    Foreground = Brushes.White,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                }
            };
            button.MouseEnter += (sender, e) => button.Background = hover;
            button.MouseLeave += (sender, e) => button.Background = idle;
            return button;
        }

        private Window CreateWindow(string message)
        {
            // Laid out on a fixed canvas and scaled, so it reads the same on any display.
            StackPanel panel = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            panel.Children.Add(new TextBlock
            {
                Text = "BROADCAST",
                FontSize = 36,
                FontWeight = FontWeights.Bold,
                Foreground = new SolidColorBrush(Color.FromRgb(0x1a, 0x9f, 0xff)),
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 40)
            });
            panel.Children.Add(new Viewbox
            {
                StretchDirection = StretchDirection.DownOnly,
                MaxHeight = 800,
                Child = new TextBlock
                {
                    Text = message,
                    FontSize = 110,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = Brushes.White,
                    TextAlignment = TextAlignment.Center,
                    TextWrapping = TextWrapping.Wrap,
                    MaxWidth = 1600
                }
            });

            Window window = new Window
            {
                Title = "Cerberus Broadcast",
                WindowStyle = WindowStyle.None,
                ResizeMode = ResizeMode.NoResize,
                ShowInTaskbar = false,
                ShowActivated = false,
                Topmost = true,
                ThemeMode = ThemeMode.None,
                Background = new SolidColorBrush(Color.FromRgb(0x13, 0x17, 0x1d)),
                // The button sits outside the scaled canvas, so it stays in the display's corner.
                Content = new Grid
                {
                    Children =
                    {
                        new Viewbox { Child = new Grid { Width = 1920, Height = 1080, Children = { panel } } },
                        CreateCloseButton()
                    }
                }
            };
            window.MouseDown += (sender, e) => Close();
            window.KeyDown += (sender, e) => { if (e.Key == Key.Escape) Close(); };
            return window;
        }
    }
}
