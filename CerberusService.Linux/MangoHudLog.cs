using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

namespace RoomAgent
{
    // Frame rates from the logs that MangoHud writes while a program runs, which the installer
    // turns on in MangoHud.conf. Rows start "fps,frametime," with frametime in milliseconds.
    internal static class MangoHudLog
    {
        private static readonly TimeSpan Fresh = TimeSpan.FromSeconds(3);

        private static DateTime _asked = DateTime.MinValue;

        private static string Folder { get { return Path.Combine(HostPlatform.DataDirectory, "mangohud"); } }

        // Every program run leaves logs behind; only the current ones are of any use.
        public static void DeleteOld()
        {
            try
            {
                if (!Directory.Exists(Folder)) return;
                foreach (string log in Directory.GetFiles(Folder, "*.csv"))
                {
                    if (DateTime.UtcNow - File.GetLastWriteTimeUtc(log) > TimeSpan.FromDays(1)) File.Delete(log);
                }
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
            }
        }

        // mangoapp does not start logging by itself, and stops when Steam changes the overlay.
        private static void StartOverlayLog()
        {
            if (DateTime.UtcNow - _asked < TimeSpan.FromSeconds(5)) return;
            _asked = DateTime.UtcNow;
            Process[] overlays = Process.GetProcessesByName("mangoapp");
            foreach (Process overlay in overlays) overlay.Dispose();
            if (overlays.Length > 0) Command.Read("mangohudctl", "set", "log_session", "true");
        }

        public static bool TryRead(bool gameRunning, out double fps, out double frametimeMs)
        {
            fps = 0;
            frametimeMs = 0;
            try
            {
                if (!Directory.Exists(Folder)) return false;
                // Game Mode's overlay, mangoapp, times every game, whether or not it loads
                // MangoHud. Otherwise launchers and overlays that draw get logs of their own,
                // and the game's grows longest.
                FileInfo log = new DirectoryInfo(Folder).GetFiles("*.csv")
                    .Where(f => !f.Name.EndsWith("_summary.csv", StringComparison.Ordinal))
                    .Where(f => DateTime.UtcNow - f.LastWriteTimeUtc < Fresh)
                    // The overlay also times Steam's own menus, which are of no interest.
                    .Where(f => gameRunning || !f.Name.StartsWith("mangoapp_", StringComparison.Ordinal))
                    .OrderByDescending(f => f.Name.StartsWith("mangoapp_", StringComparison.Ordinal))
                    .ThenByDescending(f => f.Length)
                    .FirstOrDefault();
                if (gameRunning && (log == null || !log.Name.StartsWith("mangoapp_", StringComparison.Ordinal))) StartOverlayLog();
                if (log == null) return false;

                using (FileStream stream = new FileStream(log.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    stream.Seek(Math.Max(0, stream.Length - 4096), SeekOrigin.Begin);
                    string[] lines = new StreamReader(stream, Encoding.ASCII).ReadToEnd().Split('\n');
                    // The last entry is empty, or a row still being written.
                    if (lines.Length < 2) return false;
                    string[] values = lines[lines.Length - 2].Split(',');
                    return values.Length > 2 &&
                        double.TryParse(values[0], NumberStyles.Float, CultureInfo.InvariantCulture, out fps) &&
                        double.TryParse(values[1], NumberStyles.Float, CultureInfo.InvariantCulture, out frametimeMs);
                }
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
                return false;
            }
        }
    }
}
