using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // The service's share of the API. It answers what must work with nobody signed in
    // sends keyboard and mouse input to its own helper, and forwards the rest to the
    // app of the user on screen. HttpServer has already
    // checked the caller's token before anything reaches this class.
    internal sealed class ServiceGateway
    {
        public const string SecretHeader = "X-Cerberus-Internal";
        private const int MaxConfigBytes = 1024 * 1024;
        private const int MaxInputBytes = 16384;

        private static readonly JsonSerializerOptions JsonOptions = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        };

        private readonly AgentConfig _config;
        private readonly AgentRegistry _agents;
        private readonly ISystemActions _power;
        private readonly WindowsUpdateService _windowsUpdate;
        private readonly ILogger _logger;
        private readonly Action<string, uint> _launchInputHelper;
        private readonly Func<uint> _consoleSession;
        private readonly HttpClient _http = new HttpClient(new SocketsHttpHandler { UseProxy = false })
        {
            Timeout = TimeSpan.FromSeconds(60)
        };

        public ServiceGateway(AgentConfig config, AgentRegistry agents, ISystemActions power,
            WindowsUpdateService windowsUpdate, ILogger logger,
            Action<string, uint> launchInputHelper = null, Func<uint> consoleSession = null)
        {
            _launchInputHelper = launchInputHelper ?? InputHelper.LaunchOnScreen;
            _consoleSession = consoleSession ?? InputHelper.ConsoleSession;
            _config = config;
            _agents = agents;
            _power = power;
            _windowsUpdate = windowsUpdate;
            _logger = logger;
        }

        // False leaves the request to HttpServer.
        public async Task<bool> TryHandleAsync(HttpListenerContext ctx, string method, string path)
        {
            HttpListenerRequest req = ctx.Request;
            HttpListenerResponse res = ctx.Response;

            if (!path.StartsWith("/api/", StringComparison.Ordinal)) return false;
            if (path.StartsWith("/api/auth/") || path == "/api/update" || path.StartsWith("/api/update/") ||
                path == "/api/windows-update" || path.StartsWith("/api/windows-update/"))
            {
                return false;
            }

            if (path == "/api/config")
            {
                if (method != "POST") return false;
                SaveConfig(req, res);
                return true;
            }

            if (method == "GET" && path == "/api/health")
            {
                await HealthAsync(req, res).ConfigureAwait(false);
                return true;
            }

            if (method == "POST" && path == "/api/input")
            {
                await SendInputOnceAsync(req, res).ConfigureAwait(false);
                return true;
            }

            AgentEndpoint agent = _agents.Active;

            if (method == "POST" && (path == "/api/sleep" || path == "/api/shutdown" || path == "/api/restart"))
            {
                if (path == "/api/restart" && !AuthService.IsAuthEnabled(_config))
                {
                    Write(res, 403, "{\"error\":\"auth_required_for_windows_update\"}");
                    return true;
                }
                if (_windowsUpdate.IsInstalling)
                {
                    Write(res, 409, "{\"error\":\"Windows updates are installing.\"}");
                    return true;
                }
                // The signed-in app restores the default displays before the power action.
                if (agent != null && await ForwardAsync(agent, req, res).ConfigureAwait(false)) return true;
                Write(res, 200, "{\"status\":\"ok\"}");
                _ = Task.Run(async () =>
                {
                    await Task.Delay(300).ConfigureAwait(false);
                    if (path == "/api/sleep") _power.SleepComputer();
                    else if (path == "/api/shutdown") _power.ShutdownComputer();
                    else _power.RestartComputer();
                });
                return true;
            }

            if (agent == null || !await ForwardAsync(agent, req, res).ConfigureAwait(false))
            {
                Write(res, 409, "{\"error\":\"Nobody is signed in on the PC.\"}");
            }
            return true;
        }

        private void SaveConfig(HttpListenerRequest req, HttpListenerResponse res)
        {
            string raw = ReadBody(req);
            AgentConfig updated = null;
            try { updated = string.IsNullOrWhiteSpace(raw) ? null : JsonSerializer.Deserialize<AgentConfig>(raw, JsonOptions); }
            catch (JsonException) { }
            if (updated == null)
            {
                Write(res, 400, "{\"error\":\"invalid_json\"}");
                return;
            }
            updated.AuthPasswordHash = _config.AuthPasswordHash;
            updated.AuthPasswordSalt = _config.AuthPasswordSalt;
            updated.AuthTokenSecret = _config.AuthTokenSecret;
            _config.UpdateFrom(updated, raw);
            _config.Save();
            _agents.Broadcast("reload");
            Write(res, 200, "{\"status\":\"ok\"}");
        }

        private static string ReadBody(HttpListenerRequest req)
        {
            if (!req.HasEntityBody) return null;
            using (StreamReader reader = new StreamReader(req.InputStream, Encoding.UTF8))
            {
                char[] buffer = new char[MaxConfigBytes + 1];
                int length = reader.ReadBlock(buffer, 0, buffer.Length);
                return length > MaxConfigBytes ? null : new string(buffer, 0, length);
            }
        }

        private async Task HealthAsync(HttpListenerRequest req, HttpListenerResponse res)
        {
            JsonObject health = null;
            AgentEndpoint agent = _agents.Active;
            if (agent != null)
            {
                try
                {
                    using (HttpRequestMessage message = Message(agent, HttpMethod.Get, "/api/health"))
                    using (CancellationTokenSource limit = new CancellationTokenSource(TimeSpan.FromSeconds(5)))
                    using (HttpResponseMessage response = await _http.SendAsync(message, limit.Token).ConfigureAwait(false))
                    {
                        if (response.IsSuccessStatusCode)
                        {
                            health = JsonNode.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false)) as JsonObject;
                        }
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException || ex is OperationCanceledException || ex is JsonException)
                {
                    _logger.Warn("The signed-in app did not answer: " + ex.Message);
                }
            }

            if (health == null)
            {
                health = SignedOutHealth();
            }

            // Only the service knows these: the app cannot read the password, and it sees a loopback address.
            health["authEnabled"] = AuthService.IsAuthEnabled(_config);
            WakeOnLanNetworkInfo wol = NetworkAddressHelper.GetWakeOnLanInfo(req.LocalEndPoint?.Address);
            health["wolMac"] = wol?.MacAddress ?? "";
            health["wolBroadcastIp"] = wol?.BroadcastIp ?? "";
            Write(res, 200, health.ToJsonString());
        }

        private JsonObject SignedOutHealth()
        {
            EnvironmentConfig def = _config.GetDefaultProfile();
            JsonArray profiles = new JsonArray();
            foreach (EnvironmentConfig p in _config.Profiles)
            {
                profiles.Add(new JsonObject
                {
                    ["id"] = p.Id,
                    ["name"] = p.Name,
                    ["isDefault"] = p.IsDefault,
                    ["available"] = false
                });
            }
            return new JsonObject
            {
                ["status"] = "ok",
                ["version"] = UpdateService.GetCurrentVersion(),
                ["signedOut"] = true,
                ["activeProfileId"] = def?.Id ?? "",
                ["defaultProfileId"] = def?.Id ?? "",
                ["profiles"] = profiles,
                ["windowsUpdateSupported"] = true
            };
        }

        private static HttpRequestMessage Message(AgentEndpoint agent, HttpMethod method, string pathAndQuery)
        {
            HttpRequestMessage message = new HttpRequestMessage(method, "http://localhost:" + agent.Port + pathAndQuery);
            message.Headers.Add(SecretHeader, agent.Secret);
            return message;
        }

        // False means the app could not be reached and nothing was written to the response.
        private async Task<bool> ForwardAsync(AgentEndpoint agent, HttpListenerRequest req, HttpListenerResponse res)
        {
            using (HttpRequestMessage message = Message(agent, new HttpMethod(req.HttpMethod), req.Url.PathAndQuery))
            {
                if (req.HasEntityBody)
                {
                    message.Content = new StreamContent(req.InputStream);
                    MediaTypeHeaderValue type;
                    if (MediaTypeHeaderValue.TryParse(req.ContentType, out type)) message.Content.Headers.ContentType = type;
                }

                HttpResponseMessage response;
                try
                {
                    response = await _http.SendAsync(message).ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is HttpRequestException || ex is OperationCanceledException)
                {
                    _logger.Warn("Forwarding " + req.Url.AbsolutePath + " failed: " + ex.Message);
                    return false;
                }

                using (response)
                {
                    byte[] body = await response.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                    res.StatusCode = (int)response.StatusCode;
                    res.ContentType = response.Content.Headers.ContentType?.ToString() ?? "application/json";
                    if (response.Headers.CacheControl != null) res.Headers["Cache-Control"] = response.Headers.CacheControl.ToString();
                    res.ContentLength64 = body.Length;
                    using (Stream output = res.OutputStream)
                    {
                        await output.WriteAsync(body, 0, body.Length).ConfigureAwait(false);
                    }
                }
                return true;
            }
        }

        private async Task SendInputOnceAsync(HttpListenerRequest req, HttpListenerResponse res)
        {
            if (!AuthService.IsAuthEnabled(_config))
            {
                Write(res, 403, "{\"error\":\"auth_required_for_remote_input\"}");
                return;
            }
            string raw = ReadBody(req);
            if (string.IsNullOrWhiteSpace(raw))
            {
                Write(res, 400, "{\"error\":\"empty_message\"}");
                return;
            }
            using (InputHelper helper = await InputHelper.StartAsync(_consoleSession(), _launchInputHelper, CancellationToken.None).ConfigureAwait(false))
            {
                helper.Send(raw);
            }
            Write(res, 200, "{\"status\":\"ok\"}");
        }

        // Remote mouse and keyboard: pass each message to a helper on whatever screen is in front.
        public async Task RelayInputAsync(HttpListenerContext ctx, CancellationToken token)
        {
            uint session = _consoleSession();
            InputHelper helper = await InputHelper.StartAsync(session, _launchInputHelper, token).ConfigureAwait(false);
            try
            {
                using (WebSocket client = (await ctx.AcceptWebSocketAsync(null).ConfigureAwait(false)).WebSocket)
                using (MemoryStream message = new MemoryStream())
                {
                    byte[] buffer = new byte[4096];
                    while (client.State == WebSocketState.Open)
                    {
                        WebSocketReceiveResult result = await client.ReceiveAsync(new ArraySegment<byte>(buffer), token).ConfigureAwait(false);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            await client.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", token).ConfigureAwait(false);
                            break;
                        }
                        if (message.Length + result.Count > MaxInputBytes)
                        {
                            await client.CloseOutputAsync(WebSocketCloseStatus.MessageTooBig, "Message too big", token).ConfigureAwait(false);
                            break;
                        }
                        message.Write(buffer, 0, result.Count);
                        if (!result.EndOfMessage) continue;

                        // Switching users moves the physical screen to another session.
                        uint current = _consoleSession();
                        if (current != session)
                        {
                            helper.Dispose();
                            session = current;
                            helper = await InputHelper.StartAsync(session, _launchInputHelper, token).ConfigureAwait(false);
                        }
                        helper.Send(Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length));
                        message.SetLength(0);
                    }
                }
            }
            catch (Exception ex) when (ex is WebSocketException || ex is OperationCanceledException || ex is IOException)
            {
                // The app reconnects, which starts a new helper.
                _logger.Warn("Remote input ended: " + ex.Message);
            }
            finally
            {
                helper.Dispose();
            }
        }

        private static void Write(HttpListenerResponse res, int status, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            res.StatusCode = status;
            res.ContentType = "application/json; charset=utf-8";
            res.ContentLength64 = bytes.Length;
            using (Stream output = res.OutputStream)
            {
                output.Write(bytes, 0, bytes.Length);
            }
        }
    }
}
