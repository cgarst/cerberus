using System;
using System.IO;
using System.Linq;
using System.Reflection;

namespace RoomAgent
{
    // Game Mode runs the system's gamescope unless a file of the user's names another one.
    internal sealed class GamescopeChoice : IGamescopeChoice
    {
        private const string Punktfunk = "/usr/bin/punktfunk-gamescope";
        private const string Marker = "# Added by Cerberus";

        private static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        private static readonly string Session = Path.Combine(Home, ".config/gamescope-session-plus");
        private static readonly string Wrapper = Path.Combine(Session, "punktfunk-gamescope-wrapper");
        private static readonly string Override = Path.Combine(Session, "sessions.d/ogui-steam");

        public bool Available { get { return File.Exists(Punktfunk); } }

        public bool UsingPunktfunk { get { return Available && File.Exists(Override) && Ours(); } }

        public bool StreamScreenReady(AgentConfig config)
        {
            return StreamScreen.Connector(config) != null && StreamScreen.HelperInstalled;
        }

        public string Use(bool punktfunk)
        {
            // Someone else's file of that name is left as it is.
            if (File.Exists(Override) && !Ours())
            {
                throw new InvalidOperationException(Override + " was not written by Cerberus. Move it away first.");
            }
            if (punktfunk)
            {
                if (!Available) throw new InvalidOperationException("Install punktfunk-gamescope first.");
                Write("punktfunk-gamescope-wrapper.sh", Wrapper, true);
                Write("punktfunk-gamescope-session.sh", Override, false);
                StopAttaching();
            }
            else
            {
                File.Delete(Override);
                File.Delete(Wrapper);
            }
            return "Game Mode uses " + (punktfunk ? "punktfunk's" : "the system's") + " gamescope from the next time it starts.";
        }

        private static bool Ours()
        {
            return File.ReadLines(Override).Any(line => line.StartsWith(Marker, StringComparison.Ordinal));
        }

        private static void Write(string resource, string path, bool executable)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
            using (FileStream target = File.Create(path))
            {
                source.CopyTo(target);
            }
            if (executable && !OperatingSystem.IsWindows())
            {
                File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute |
                    UnixFileMode.GroupRead | UnixFileMode.GroupExecute | UnixFileMode.OtherRead | UnixFileMode.OtherExecute);
            }
        }

        // Attach mode would stream punktfunk's gamescope in SDR.
        private static void StopAttaching()
        {
            string env = Path.Combine(Home, ".config/punktfunk/host.env");
            if (!File.Exists(env)) return;
            string[] lines = File.ReadAllLines(env);
            string[] kept = lines.Where(l => !l.StartsWith("PUNKTFUNK_GAMESCOPE_ATTACH=", StringComparison.Ordinal)).ToArray();
            if (kept.Length == lines.Length) return;
            File.WriteAllLines(env, kept);
            Command.Read("systemctl", "--user", "try-restart", "punktfunk-host");
        }
    }
}
