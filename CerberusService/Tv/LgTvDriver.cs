using System;
using System.Collections.Generic;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // LG webOS TVs: Wake-on-LAN to turn on, then SSAP (JSON over a WebSocket) for the rest.
    public class LgTvDriver : ITvDriver
    {
        public TimeSpan ConnectTimeout { get; set; } = TimeSpan.FromSeconds(3);
        public TimeSpan PowerOnTimeout { get; set; } = TimeSpan.FromSeconds(45);
        public TimeSpan RetryDelay { get; set; } = TimeSpan.FromSeconds(2);
        public Action<string> SendWake { get; set; } = WakeOnLanSender.Send;

        public async Task<TvState> GetStateAsync(DisplayConfig tv, CancellationToken token)
        {
            try
            {
                using (Session session = await ConnectAsync(tv, token).ConfigureAwait(false))
                {
                    TvState state = new TvState { On = await IsScreenOnAsync(session, token).ConfigureAwait(false) };
                    if (state.On)
                    {
                        JsonNode volume = await session.RequestAsync("ssap://audio/getVolume", null, token).ConfigureAwait(false);
                        // Newer firmware nests these under volumeStatus.
                        JsonNode status = volume["volumeStatus"] ?? volume;
                        state.Volume = (int?)status["volume"];
                        state.Muted = (bool?)status["muteStatus"] ?? (bool?)status["muted"];
                    }
                    return state;
                }
            }
            catch (TvUnreachableException)
            {
                return new TvState { On = false };
            }
        }

        public async Task PowerOnAsync(DisplayConfig tv, CancellationToken token)
        {
            DateTime deadline = DateTime.UtcNow + PowerOnTimeout;
            while (true)
            {
                token.ThrowIfCancellationRequested();
                try
                {
                    using (Session session = await ConnectAsync(tv, token).ConfigureAwait(false))
                    {
                        if (await IsScreenOnAsync(session, token).ConfigureAwait(false)) return;
                        // Still on the network but dark: standby, or only the screen is off.
                        SendWake(tv.MacAddress);
                        await session.TryRequestAsync("ssap://com.webos.service.tvpower/power/turnOnScreen", null, token).ConfigureAwait(false);
                    }
                }
                catch (TvUnreachableException ex)
                {
                    if (DateTime.UtcNow >= deadline) throw new TvUnreachableException("The TV did not turn on: " + ex.Message);
                    SendWake(tv.MacAddress);
                }
                if (DateTime.UtcNow >= deadline) throw new TvUnreachableException("The TV did not turn on.");
                await Task.Delay(RetryDelay, token).ConfigureAwait(false);
            }
        }

        public async Task PowerOffAsync(DisplayConfig tv, CancellationToken token)
        {
            try
            {
                using (Session session = await ConnectAsync(tv, token).ConfigureAwait(false))
                {
                    // In standby, turnOff can wake some models.
                    if (await IsScreenOnAsync(session, token).ConfigureAwait(false))
                    {
                        await session.RequestAsync("ssap://system/turnOff", null, token).ConfigureAwait(false);
                    }
                }
            }
            catch (TvUnreachableException)
            {
                // Already off.
            }
        }

        public async Task SetInputAsync(DisplayConfig tv, string input, CancellationToken token)
        {
            using (Session session = await ConnectAsync(tv, token).ConfigureAwait(false))
            {
                await session.RequestAsync("ssap://tv/switchInput", new JsonObject { ["inputId"] = input }, token).ConfigureAwait(false);
            }
        }

        public async Task StepVolumeAsync(DisplayConfig tv, bool up, CancellationToken token)
        {
            // Stepping, unlike setting a level, also works through a soundbar on ARC.
            using (Session session = await ConnectAsync(tv, token).ConfigureAwait(false))
            {
                await session.RequestAsync(up ? "ssap://audio/volumeUp" : "ssap://audio/volumeDown", null, token).ConfigureAwait(false);
            }
        }

        public async Task SetMuteAsync(DisplayConfig tv, bool muted, CancellationToken token)
        {
            using (Session session = await ConnectAsync(tv, token).ConfigureAwait(false))
            {
                await session.RequestAsync("ssap://audio/setMute", new JsonObject { ["mute"] = muted }, token).ConfigureAwait(false);
            }
        }

        public async Task<TvPairing> PairAsync(DisplayConfig tv, CancellationToken token)
        {
            using (Session session = await ConnectAsync(tv, token, pairing: true).ConfigureAwait(false))
            {
                TvPairing pairing = new TvPairing { ClientKey = session.ClientKey };

                JsonNode network = await session.TryRequestAsync("ssap://com.webos.service.connectionmanager/getinfo", null, token).ConfigureAwait(false);
                List<string> macs = new List<string>();
                foreach (string section in new[] { "wiredInfo", "wifiInfo" })
                {
                    string mac = (string)network?[section]?["macAddress"];
                    if (!string.IsNullOrWhiteSpace(mac)) macs.Add(mac);
                }
                pairing.MacAddress = string.Join(",", macs);

                JsonNode inputs = await session.TryRequestAsync("ssap://tv/getExternalInputList", null, token).ConfigureAwait(false);
                if (inputs?["devices"] is JsonArray devices)
                {
                    foreach (JsonNode device in devices)
                    {
                        string id = (string)device?["id"];
                        if (!string.IsNullOrEmpty(id)) pairing.Inputs[id] = (string)device["label"] ?? id;
                    }
                }
                return pairing;
            }
        }

        private static async Task<bool> IsScreenOnAsync(Session session, CancellationToken token)
        {
            JsonNode power = await session.TryRequestAsync("ssap://com.webos.service.tvpower/power/getPowerState", null, token).ConfigureAwait(false);
            string state = (string)power?["state"];
            // Old models have no power state; if they answer at all they are on.
            return state == null || state == "Active" || state == "Screen Saver";
        }

        private async Task<Session> ConnectAsync(DisplayConfig tv, CancellationToken token, bool pairing = false)
        {
            string host = (tv.Host ?? "").Trim();
            if (host.Length == 0) throw new InvalidOperationException("The TV has no IP address.");
            if (!pairing && string.IsNullOrEmpty(tv.ClientKey))
            {
                throw new InvalidOperationException("The TV is not paired. Pair it in Setup.");
            }

            // Current firmware only takes TLS on 3001; older models only plain 3000.
            // A host with an explicit port is used as given.
            string[] urls = host.Contains(':')
                ? new[] { "ws://" + host }
                : new[] { "wss://" + host + ":3001", "ws://" + host + ":3000" };

            string failure = "";
            foreach (string url in urls)
            {
                ClientWebSocket socket = new ClientWebSocket();
                socket.Options.Proxy = null;
                // The TV's certificate is self-signed.
                socket.Options.RemoteCertificateValidationCallback = (sender, certificate, chain, errors) => true;
                Session session = new Session(socket);
                try
                {
                    using (CancellationTokenSource limit = CancellationTokenSource.CreateLinkedTokenSource(token))
                    {
                        limit.CancelAfter(ConnectTimeout);
                        await socket.ConnectAsync(new Uri(url), limit.Token).ConfigureAwait(false);
                    }
                }
                catch (Exception ex) when (ex is WebSocketException || (ex is OperationCanceledException && !token.IsCancellationRequested))
                {
                    failure = ex.Message;
                    session.Dispose();
                    continue;
                }

                try
                {
                    await session.RegisterAsync(pairing ? null : tv.ClientKey, token).ConfigureAwait(false);
                    return session;
                }
                catch
                {
                    session.Dispose();
                    throw;
                }
            }
            throw new TvUnreachableException("Cannot reach " + host + " (" + failure + ")");
        }

        private sealed class Session : IDisposable
        {
            private static readonly string[] Permissions =
            {
                "CONTROL_AUDIO", "CONTROL_INPUT_TV", "CONTROL_POWER", "CONTROL_TV_SCREEN", "LAUNCH",
                "READ_INPUT_DEVICE_LIST", "READ_NETWORK_STATE", "READ_POWER_STATE"
            };
            private static readonly TimeSpan ReplyTimeout = TimeSpan.FromSeconds(8);

            private readonly ClientWebSocket _socket;
            private int _nextId;

            public string ClientKey { get; private set; }

            public Session(ClientWebSocket socket)
            {
                _socket = socket;
            }

            // With no key the TV shows a prompt, so the caller's token bounds the wait.
            public async Task RegisterAsync(string clientKey, CancellationToken token)
            {
                JsonArray permissions = new JsonArray();
                foreach (string permission in Permissions) permissions.Add(permission);
                JsonObject payload = new JsonObject
                {
                    ["pairingType"] = "PROMPT",
                    ["manifest"] = new JsonObject { ["manifestVersion"] = 1, ["permissions"] = permissions }
                };
                if (clientKey != null) payload["client-key"] = clientKey;

                using (CancellationTokenSource limit = CancellationTokenSource.CreateLinkedTokenSource(token))
                {
                    if (clientKey != null) limit.CancelAfter(ReplyTimeout);
                    try
                    {
                        await SendAsync(new JsonObject { ["id"] = "register", ["type"] = "register", ["payload"] = payload }, limit.Token).ConfigureAwait(false);
                        while (true)
                        {
                            JsonNode reply = await ReceiveAsync(limit.Token).ConfigureAwait(false);
                            string type = (string)reply["type"];
                            if (type == "registered")
                            {
                                ClientKey = (string)reply["payload"]?["client-key"] ?? clientKey;
                                return;
                            }
                            if (type == "error")
                            {
                                throw new InvalidOperationException("The TV refused the connection: " + (string)reply["error"]);
                            }
                            // Anything else means a prompt is showing. A saved key that
                            // brings one up is no longer accepted.
                            if (clientKey != null)
                            {
                                throw new InvalidOperationException("The TV no longer accepts the pairing key. Pair it again in Setup.");
                            }
                        }
                    }
                    catch (OperationCanceledException) when (!token.IsCancellationRequested)
                    {
                        throw new TvUnreachableException("The TV stopped responding.");
                    }
                    catch (WebSocketException ex)
                    {
                        throw new TvUnreachableException(ex.Message);
                    }
                }
            }

            public async Task<JsonNode> RequestAsync(string uri, JsonObject payload, CancellationToken token)
            {
                string id = "r" + (++_nextId);
                JsonObject message = new JsonObject { ["id"] = id, ["type"] = "request", ["uri"] = uri };
                if (payload != null) message["payload"] = payload;

                using (CancellationTokenSource limit = CancellationTokenSource.CreateLinkedTokenSource(token))
                {
                    limit.CancelAfter(ReplyTimeout);
                    try
                    {
                        await SendAsync(message, limit.Token).ConfigureAwait(false);
                        while (true)
                        {
                            JsonNode reply = await ReceiveAsync(limit.Token).ConfigureAwait(false);
                            if ((string)reply["id"] != id) continue;
                            JsonNode result = reply["payload"] ?? new JsonObject();
                            if ((string)reply["type"] == "error" || (bool?)result["returnValue"] == false)
                            {
                                throw new TvRequestException((string)reply["error"] ?? (string)result["errorText"] ?? "The TV rejected " + uri);
                            }
                            return result;
                        }
                    }
                    catch (OperationCanceledException) when (!token.IsCancellationRequested)
                    {
                        throw new TvUnreachableException("The TV stopped responding.");
                    }
                    catch (WebSocketException ex)
                    {
                        throw new TvUnreachableException(ex.Message);
                    }
                }
            }

            // For requests some models do not have: null when the TV rejects it.
            public async Task<JsonNode> TryRequestAsync(string uri, JsonObject payload, CancellationToken token)
            {
                try
                {
                    return await RequestAsync(uri, payload, token).ConfigureAwait(false);
                }
                catch (TvRequestException)
                {
                    return null;
                }
            }

            private Task SendAsync(JsonObject message, CancellationToken token)
            {
                byte[] bytes = Encoding.UTF8.GetBytes(message.ToJsonString());
                return _socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, token);
            }

            private async Task<JsonNode> ReceiveAsync(CancellationToken token)
            {
                byte[] buffer = new byte[8192];
                using (MemoryStream message = new MemoryStream())
                {
                    WebSocketReceiveResult received;
                    do
                    {
                        received = await _socket.ReceiveAsync(new ArraySegment<byte>(buffer), token).ConfigureAwait(false);
                        if (received.MessageType == WebSocketMessageType.Close)
                        {
                            throw new TvUnreachableException("The TV closed the connection.");
                        }
                        message.Write(buffer, 0, received.Count);
                        if (message.Length > 1 << 20) throw new TvUnreachableException("The TV sent too much data.");
                    }
                    while (!received.EndOfMessage);
                    return JsonNode.Parse(Encoding.UTF8.GetString(message.ToArray()));
                }
            }

            // Dropping the connection without a close handshake is fine for these one-off calls,
            // and never blocks on a TV that is powering down.
            public void Dispose()
            {
                _socket.Dispose();
            }
        }
    }

    public class TvUnreachableException : Exception
    {
        public TvUnreachableException(string message) : base(message) { }
    }

    public class TvRequestException : InvalidOperationException
    {
        public TvRequestException(string message) : base(message) { }
    }
}
