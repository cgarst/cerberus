using System;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // HyperLED, the Decky plugin that runs HyperHDR and captures gamescope for it, driven
    // through its local web API. Both are started on entry and stopped on leaving.
    public class HyperLedLighting : IPairedLightingProvider
    {
        private const string PinFileName = "webui-pin.txt";
        private readonly HttpClient _http;
        private readonly TimeSpan _retryDelay;
        private readonly object _lock = new object();
        private Task _queue = Task.CompletedTask;
        private CancellationTokenSource _starting;

        public HyperLedLighting(string address = "http://127.0.0.1:8095", TimeSpan? retryDelay = null)
        {
            _http = new HttpClient(new SocketsHttpHandler { UseProxy = false })
            {
                BaseAddress = new Uri(address),
                Timeout = TimeSpan.FromSeconds(30)
            };
            _retryDelay = retryDelay ?? TimeSpan.FromSeconds(3);
        }

        public string Id { get { return "hyperLed"; } }
        public string Name { get { return "HyperLED"; } }
        // Only used where a display asks for it.
        public bool IsDefault { get { return false; } }

        // The work queued so far.
        public Task Pending { get { lock (_lock) return _queue; } }

        public void Start(IntegrationContext context)
        {
            lock (_lock)
            {
                _starting?.Cancel();
                _starting = new CancellationTokenSource();
                CancellationToken cancelled = _starting.Token;
                Queue(() => StartAsync(context.Config, context.Logger, cancelled), context.Logger);
            }
        }

        public void Stop(IntegrationContext context)
        {
            lock (_lock)
            {
                _starting?.Cancel();
                Queue(() => StopAsync(context.Config, context.Logger), context.Logger);
            }
        }

        // One at a time, so that a stop never overtakes the start before it. A profile
        // switch does not wait: Decky may still be loading the plugin.
        private void Queue(Func<Task> work, ILogger logger)
        {
            _queue = _queue.ContinueWith(async _ =>
            {
                try { await work().ConfigureAwait(false); }
                catch (OperationCanceledException) { }
                catch (Exception ex) { logger.Warn("HyperLED: " + ex.Message); }
            }, TaskScheduler.Default).Unwrap();
        }

        private async Task StartAsync(AgentConfig config, ILogger logger, CancellationToken cancelled)
        {
            string token = ReadToken(config);
            if (token == null)
            {
                logger.Warn("HyperLED is not connected. Connect it from the display's Lighting setting.");
                return;
            }
            for (int attempt = 1; ; attempt++)
            {
                cancelled.ThrowIfCancellationRequested();
                try
                {
                    if (!(await CallAsync(token, "status_running").ConfigureAwait(false)).GetBoolean())
                    {
                        await CallAsync(token, "start_hyperhdr").ConfigureAwait(false);
                    }
                    cancelled.ThrowIfCancellationRequested();
                    // Capture only has a toggle, so ask first.
                    if (!(await CallAsync(token, "status_pipe").ConfigureAwait(false)).GetBoolean())
                    {
                        await CallAsync(token, "toggle_pipe").ConfigureAwait(false);
                    }
                    break;
                }
                catch (HttpRequestException ex) when (ex.StatusCode == null && attempt < 20)
                {
                    await Task.Delay(_retryDelay, cancelled).ConfigureAwait(false);
                }
            }

            // Capture runs even when it finds no screen to read, so see that it connected.
            await Task.Delay(_retryDelay, cancelled).ConfigureAwait(false);
            JsonElement status = await CallAsync(token, "get_bridge_status").ConfigureAwait(false);
            if (IsTrue(status, "running") && IsTrue(status, "connected"))
            {
                logger.Info("HyperLED is syncing the lights.");
            }
            else
            {
                logger.Warn("HyperLED started, but its screen capture has not connected.");
            }
        }

        private async Task StopAsync(AgentConfig config, ILogger logger)
        {
            string token = ReadToken(config);
            if (token == null) return;
            try
            {
                if ((await CallAsync(token, "status_pipe").ConfigureAwait(false)).GetBoolean())
                {
                    await CallAsync(token, "toggle_pipe").ConfigureAwait(false);
                }
                // HyperHDR holds the lamps for as long as it runs.
                await CallAsync(token, "stop_hyperhdr").ConfigureAwait(false);
            }
            catch (HttpRequestException ex) when (ex.StatusCode == null)
            {
                logger.Info("HyperLED is not running, so there are no lights to stop.");
            }
        }

        private static bool IsTrue(JsonElement value, string name)
        {
            return value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out JsonElement found) &&
                found.ValueKind == JsonValueKind.True;
        }

        private async Task<JsonElement> CallAsync(string token, string method)
        {
            JsonElement reply = await SendAsync("/api/rpc", new { method, args = new object[0] }, token).ConfigureAwait(false);
            return reply.GetProperty("result");
        }

        private async Task<JsonElement> SendAsync(string path, object body, string token)
        {
            using (HttpRequestMessage request = new HttpRequestMessage(body == null ? HttpMethod.Get : HttpMethod.Post, path))
            {
                if (body != null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
                if (token != null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                using (HttpResponseMessage response = await _http.SendAsync(request).ConfigureAwait(false))
                {
                    if (!response.IsSuccessStatusCode)
                    {
                        throw new HttpRequestException((int)response.StatusCode == 401
                            ? "Cerberus is no longer signed in. Connect HyperLED again."
                            : "HyperLED refused the request (" + (int)response.StatusCode + ").", null, response.StatusCode);
                    }
                    using (JsonDocument document = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false)))
                    {
                        return document.RootElement.Clone();
                    }
                }
            }
        }

        private static string TokenPath(AgentConfig config)
        {
            string directory = Path.GetDirectoryName(config.ConfigPath ?? "");
            return Path.Combine(string.IsNullOrEmpty(directory) ? "." : directory, "hyperled-token");
        }

        private static string ReadToken(AgentConfig config)
        {
            string path = TokenPath(config);
            string token = File.Exists(path) ? File.ReadAllText(path).Trim() : "";
            return token.Length > 0 ? token : null;
        }

        public bool IsConnected(AgentConfig config) { return ReadToken(config) != null; }

        // HyperLED writes a PIN to a file only its user can read. Reading it shows that
        // Cerberus runs as that user.
        public async Task ConnectAsync(AgentConfig config)
        {
            try
            {
                JsonElement status = await SendAsync("/api/auth/status", null, null).ConfigureAwait(false);
                string pinPath = status.GetProperty("pin_hint_path").GetString() ?? "";
                // Whatever answers on the port names this file, so send only what looks like a PIN.
                string pin = Path.GetFileName(pinPath) == PinFileName && File.Exists(pinPath)
                    ? File.ReadAllText(pinPath).Trim()
                    : "";
                if (!Regex.IsMatch(pin, "^[0-9]{6}$"))
                {
                    throw new InvalidOperationException("HyperLED's PIN could not be read.");
                }
                JsonElement reply = await SendAsync("/api/auth/pin", new { pin }, null).ConfigureAwait(false);
                WriteToken(TokenPath(config), reply.GetProperty("token").GetString());
            }
            catch (HttpRequestException ex)
            {
                throw new InvalidOperationException(ex.StatusCode == null
                    ? "HyperLED did not answer. Check that the plugin is running."
                    : "HyperLED did not accept the PIN.");
            }
        }

        private static void WriteToken(string path, string token)
        {
            File.Delete(path);
            FileStreamOptions options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
            if (!OperatingSystem.IsWindows()) options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
            using (StreamWriter writer = new StreamWriter(path, options))
            {
                writer.Write(token);
            }
        }
    }
}
