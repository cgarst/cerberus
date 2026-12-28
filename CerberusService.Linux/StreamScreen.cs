using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Threading;

namespace RoomAgent
{
    // punktfunk streaming of a running Game Mode. punktfunk tells the service when a stream
    // starts and stops (scripts/install-punktfunk-stream.sh sets up the hooks), and Game Mode
    // moves to a virtual screen of the client's mode for as long as it lasts.
    internal static class StreamScreen
    {
        private const string HelperSocket = "/run/cerberus-virtual-screen.sock";

        public static bool HelperInstalled { get { return File.Exists(HelperSocket); } }

        public sealed class Mode
        {
            public int Width;
            public int Height;
            public int Refresh;

            public override string ToString() { return Width + "x" + Height + "@" + Refresh; }

            // "2556x1178@120", as punktfunk writes it.
            public static Mode Parse(string text)
            {
                string[] parts = (text ?? "").Trim().Split('x', '@');
                if (parts.Length != 3 || !int.TryParse(parts[0], out int width) ||
                    !int.TryParse(parts[1], out int height) || !int.TryParse(parts[2], out int refresh)) return null;
                return new Mode { Width = width, Height = height, Refresh = refresh };
            }
        }

        // The port the virtual screen is on, or null where this is not set up.
        public static string Connector(AgentConfig config)
        {
            string connector = IntegrationConfigHelper.GetGlobalString(config, "gameMode", "streamScreen", null);
            return string.IsNullOrWhiteSpace(connector) ? null : connector;
        }

        // Written by the hooks. It is in the runtime directory, so a restart of the PC clears it.
        private static string MarkerPath
        {
            get
            {
                return Path.Combine(Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR") ?? "/tmp", "cerberus", "stream");
            }
        }

        public static void Started()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(MarkerPath));
            File.WriteAllText(MarkerPath, Environment.GetEnvironmentVariable("PF_EVENT_STREAM_MODE") ?? "");
        }

        public static void Stopped() { File.Delete(MarkerPath); }

        public static bool Active { get { return File.Exists(MarkerPath); } }

        public static Mode Current()
        {
            try { return Active ? Mode.Parse(File.ReadAllText(MarkerPath)) : null; }
            catch (IOException) { return null; }
        }

        // Ends every punktfunk session through its management API, with the token and the address
        // that punktfunk leaves for programs of the same user.
        public static bool Stop(ILogger logger)
        {
            try
            {
                string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config/punktfunk");
                string url = Setting(Path.Combine(directory, "mgmt-endpoint"), "PUNKTFUNK_MGMT_URL");
                string token = Setting(Path.Combine(directory, "mgmt-token"), "PUNKTFUNK_MGMT_TOKEN");
                using (X509Certificate2 pinned = X509CertificateLoader.LoadCertificateFromFile(Path.Combine(directory, "native-cert.pem")))
                using (HttpClientHandler handler = new HttpClientHandler { UseProxy = false })
                {
                    // The certificate is self-signed. Only that one is given the token.
                    handler.ServerCertificateCustomValidationCallback = (request, certificate, chain, errors) =>
                        certificate != null && certificate.RawData.SequenceEqual(pinned.RawData);
                    using (HttpClient client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(10) })
                    using (HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Delete, url.TrimEnd('/') + "/api/v1/session"))
                    {
                        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                        using (HttpResponseMessage response = client.Send(request)) response.EnsureSuccessStatusCode();
                    }
                }
                // The hook says the same a moment later, but the app asks straight away.
                Stopped();
                return true;
            }
            catch (Exception ex)
            {
                logger.Error("Could not stop the punktfunk stream", ex);
                return false;
            }
        }

        // The value of a NAME=value line.
        private static string Setting(string path, string name)
        {
            string line = File.ReadLines(path).FirstOrDefault(l => l.StartsWith(name + "=", StringComparison.Ordinal));
            if (line == null) throw new InvalidDataException(path + " has no " + name + ".");
            return line.Substring(name.Length + 1).Trim();
        }

        // punktfunk idles Game Mode for a stream by writing a file, and attaches to the running
        // one if it cannot. A directory in the file's place makes sure it cannot. This relies on
        // how punktfunk 0.49 behaves, and it is gone after a restart of the PC.
        public static void KeepGameMode(ILogger logger)
        {
            string runtime = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR");
            if (string.IsNullOrEmpty(runtime)) return;
            string path = Path.Combine(runtime, "systemd/user/gamescope-session-plus@.service.d/zz-punktfunk-idle.conf");
            if (Directory.Exists(path)) return;
            if (File.Exists(path))
            {
                logger.Warn("A punktfunk stream has Game Mode idled; restart the service after it ends.");
                return;
            }
            Directory.CreateDirectory(path);
            Command.Read("systemctl", "--user", "daemon-reload");
        }

        // Shows and hides the virtual screen as streams and Game Mode come and go.
        public static void Watch(AgentConfig config, ILogger logger, WaitHandle stop)
        {
            string connector = Connector(config);
            string shown = null;
            string failed = null;
            int gone = 0;
            while (!stop.WaitOne(1000))
            {
                try
                {
                    // A host that crashed never says that its stream stopped.
                    if (Active && Command.Read("systemctl", "--user", "is-active", "punktfunk-host.service") == null) Stopped();

                    Mode mode = GameModeIntegration.IsActive() ? Current() : null;
                    string wanted = mode?.ToString();
                    // Undone by a profile switch or by Game Mode stopping. A switch made in Steam or
                    // on the desktop during a stream stands until the stream ends or changes its mode.
                    if (shown != null && !GameModeScreens.IsVirtualShown())
                    {
                        failed = shown;
                        shown = null;
                    }
                    if (wanted == null)
                    {
                        failed = null;
                        // A moment's grace, so that a client reconnecting keeps its screen.
                        if (GameModeScreens.IsVirtualShown() && ++gone >= 3)
                        {
                            GameModeScreens.HideVirtual(connector, logger);
                            shown = null;
                        }
                        continue;
                    }
                    gone = 0;
                    if (wanted == shown || wanted == failed) continue;
                    try
                    {
                        Show(connector, mode, logger);
                        shown = wanted;
                        failed = null;
                    }
                    catch (Exception)
                    {
                        // Not tried again for this mode until the stream ends.
                        failed = wanted;
                        throw;
                    }
                }
                catch (Exception ex)
                {
                    logger.Error("Stream screen error", ex);
                }
            }
        }

        private static void Show(string connector, Mode mode, ILogger logger)
        {
            // Disconnected first, so that the port is read afresh with the new description.
            GameModeScreens.HideVirtual(connector, logger);
            Describe(mode);
            GameModeScreens.ShowVirtual(connector, () => GameModeIntegration.SaveStreamMode(connector, mode), logger);
        }

        private static void Describe(Mode mode)
        {
            using (Socket socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified))
            {
                socket.ReceiveTimeout = 5000;
                socket.Connect(new UnixDomainSocketEndPoint(HelperSocket));
                socket.Send(Encoding.ASCII.GetBytes(mode.Width + " " + mode.Height + " " + mode.Refresh + "\n"));
                byte[] buffer = new byte[256];
                string answer = Encoding.UTF8.GetString(buffer, 0, socket.Receive(buffer)).Trim();
                if (answer != "ok") throw new InvalidOperationException("The virtual screen helper said: " + answer);
            }
        }
    }
}
