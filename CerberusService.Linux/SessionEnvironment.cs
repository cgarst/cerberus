using System;
using System.Diagnostics;

namespace RoomAgent
{
    // The service outlives the desktop and Game Mode sessions, so commands that draw on the
    // screen take the current session's display settings from the systemd user manager.
    internal static class SessionEnvironment
    {
        private static readonly string[] Names = { "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE" };

        public static void Apply(ProcessStartInfo info)
        {
            string current = ReadManagerEnvironment();
            if (current == null) return;
            foreach (string name in Names) info.Environment.Remove(name);
            foreach (string line in current.Split('\n'))
            {
                int equals = line.IndexOf('=');
                if (equals > 0 && Array.IndexOf(Names, line.Substring(0, equals)) >= 0)
                {
                    info.Environment[line.Substring(0, equals)] = line.Substring(equals + 1);
                }
            }
        }

        private static string ReadManagerEnvironment()
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo("systemctl") { RedirectStandardOutput = true };
                info.ArgumentList.Add("--user");
                info.ArgumentList.Add("show-environment");
                using (Process process = Process.Start(info))
                {
                    string output = process.StandardOutput.ReadToEnd();
                    process.WaitForExit();
                    return process.ExitCode == 0 ? output : null;
                }
            }
            catch (Exception)
            {
                return null;
            }
        }
    }
}
