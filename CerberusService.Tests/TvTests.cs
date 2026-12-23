using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent.Tests
{
    internal class FakeTv : ITvAutomation
    {
        public readonly List<string> Calls = new List<string>();
        public Task ActivateAsync(string tvId) { lock (Calls) Calls.Add("on:" + tvId); return Task.CompletedTask; }
        public Task PowerOffAsync(string tvId) { lock (Calls) Calls.Add("off:" + tvId); return Task.CompletedTask; }
        public string Log() { lock (Calls) return string.Join(",", Calls); }
    }

    // Speaks enough of LG's SSAP to check what the driver sends.
    internal sealed class FakeLgServer : IDisposable
    {
        private readonly HttpListener _listener = new HttpListener();
        public readonly List<string> Requests = new List<string>();
        public string PowerState = "Active";
        // False answers as a TV paired without the remote's permission.
        public bool AllowRemote = true;
        public bool AllowRunningApps = true;
        public int RemoteConnections;
        private WebSocket _buttons;
        public string Host { get; }

        public FakeLgServer(int port)
        {
            Host = "localhost:" + port;
            _listener.Prefixes.Add("http://" + Host + "/");
            _listener.Start();
            _ = Task.Run(AcceptAsync);
        }

        private async Task AcceptAsync()
        {
            try
            {
                while (true)
                {
                    HttpListenerContext ctx = await _listener.GetContextAsync();
                    HttpListenerWebSocketContext ws = await ctx.AcceptWebSocketAsync(null);
                    if (ctx.Request.Url.AbsolutePath == "/buttons")
                    {
                        _buttons = ws.WebSocket;
                        RemoteConnections++;
                        _ = Task.Run(() => ServeButtonsAsync(ws.WebSocket));
                        continue;
                    }
                    _ = Task.Run(() => ServeAsync(ws.WebSocket));
                }
            }
            catch (HttpListenerException) { }
            catch (ObjectDisposedException) { }
        }

        private async Task ServeButtonsAsync(WebSocket socket)
        {
            byte[] buffer = new byte[1024];
            try
            {
                while (true)
                {
                    WebSocketReceiveResult received = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);
                    if (received.MessageType == WebSocketMessageType.Close) return;
                    lock (Requests) Requests.Add(Encoding.UTF8.GetString(buffer, 0, received.Count).Trim().Replace("\n", " "));
                }
            }
            catch (WebSocketException) { }
        }

        public void DropRemote() { _buttons.Abort(); }

        private async Task ServeAsync(WebSocket socket)
        {
            byte[] buffer = new byte[16384];
            try
            {
                while (true)
                {
                    WebSocketReceiveResult received = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);
                    if (received.MessageType == WebSocketMessageType.Close) return;
                    JsonNode message = JsonNode.Parse(Encoding.UTF8.GetString(buffer, 0, received.Count));
                    string id = (string)message["id"];
                    if ((string)message["type"] == "register")
                    {
                        if ((string)message["payload"]["client-key"] == null)
                        {
                            await SendAsync(socket, "{\"id\":\"register\",\"type\":\"response\",\"payload\":{\"pairingType\":\"PROMPT\"}}");
                        }
                        await SendAsync(socket, "{\"id\":\"register\",\"type\":\"registered\",\"payload\":{\"client-key\":\"abc\"}}");
                        continue;
                    }

                    string uri = ((string)message["uri"]).Substring("ssap://".Length);
                    lock (Requests) Requests.Add(uri + (message["payload"] != null ? " " + message["payload"].ToJsonString() : ""));
                    if (uri.EndsWith("getForegroundAppInfo") && !AllowRunningApps)
                    {
                        await SendAsync(socket, "{\"id\":\"" + id + "\",\"type\":\"error\",\"error\":\"401 insufficient permissions\"}");
                        continue;
                    }
                    if (uri.EndsWith("getPointerInputSocket") && !AllowRemote)
                    {
                        await SendAsync(socket, "{\"id\":\"" + id + "\",\"type\":\"error\",\"error\":\"401 insufficient permissions\"}");
                        continue;
                    }
                    string payload = "{\"returnValue\":true}";
                    if (uri.EndsWith("getPointerInputSocket")) payload = "{\"returnValue\":true,\"socketPath\":\"ws://" + Host + "/buttons\"}";
                    else if (uri.EndsWith("getPowerState")) payload = "{\"returnValue\":true,\"state\":\"" + PowerState + "\"}";
                    else if (uri == "audio/getVolume") payload = "{\"returnValue\":true,\"volumeStatus\":{\"volume\":7,\"muteStatus\":false}}";
                    else if (uri.EndsWith("turnOnScreen")) PowerState = "Active";
                    else if (uri == "system/turnOff") PowerState = "Active Standby";
                    else if (uri.EndsWith("getinfo")) payload = "{\"returnValue\":true,\"wiredInfo\":{\"macAddress\":\"AA:BB:CC:DD:EE:01\"},\"wifiInfo\":{\"macAddress\":\"AA:BB:CC:DD:EE:02\"}}";
                    else if (uri.EndsWith("getExternalInputList")) payload = "{\"returnValue\":true,\"devices\":[{\"id\":\"HDMI_3\",\"label\":\"PC\",\"appId\":\"com.webos.app.hdmi3\"}]}";
                    else if (uri.EndsWith("getForegroundAppInfo")) payload = "{\"returnValue\":true,\"appId\":\"com.webos.app.hdmi3\"}";
                    await SendAsync(socket, "{\"id\":\"" + id + "\",\"type\":\"response\",\"payload\":" + payload + "}");
                }
            }
            catch (WebSocketException) { }
        }

        private static Task SendAsync(WebSocket socket, string text)
        {
            return socket.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(text)), WebSocketMessageType.Text, true, CancellationToken.None);
        }

        public string Log() { lock (Requests) return string.Join(";", Requests); }

        public void Dispose() { _listener.Close(); }
    }

    internal static class TvTests
    {
        private static void Assert(bool condition, string message)
        {
            if (!condition) throw new Exception(message);
        }

        private static void WaitFor(Func<string> log, string expected)
        {
            SpinWait.SpinUntil(() => log() == expected, 3000);
            Assert(log() == expected, "Expected \"" + expected + "\", got \"" + log() + "\"");
        }

        private static AgentConfig Config()
        {
            AgentConfig config = new AgentConfig
            {
                Profiles = new List<EnvironmentConfig>
                {
                    new EnvironmentConfig { Id = "desk", Name = "Desk", IsDefault = true, Monitor = "Desk Monitor" },
                    new EnvironmentConfig { Id = "couch", Name = "Couch", Monitor = "LG TV", PowerOffDisplayOnExit = true }
                },
                Displays = new List<DisplayConfig> { new DisplayConfig { Id = "lg", Name = "LG TV SSCR2", Input = "HDMI_3" } },
                DisplaySettleDelayMs = 0
            };
            config.ApplyDefaultsAndNormalize();
            return config;
        }

        public static void ProfileSwitchDrivesTv()
        {
            FakeTv tv = new FakeTv();
            using (RoomController ctrl = new RoomController(Config(), new FakeSystemActions(), new FakeIdleMonitor(), new FakeLogger()))
            {
                ctrl.Tv = tv;
                ctrl.SwitchToProfileAsync("couch", true).GetAwaiter().GetResult();
                WaitFor(tv.Log, "on:lg");
                ctrl.SwitchToProfileAsync("desk", true).GetAwaiter().GetResult();
                WaitFor(tv.Log, "on:lg,off:lg");
                // Staying on a profile without a TV leaves the TV alone.
                ctrl.SwitchToProfileAsync("desk", true).GetAwaiter().GetResult();
                ctrl.SleepAsync().GetAwaiter().GetResult();
                Assert(tv.Log() == "on:lg,off:lg", "Unexpected TV calls: " + tv.Log());
            }
        }

        public static void SleepTurnsTvOff()
        {
            FakeTv tv = new FakeTv();
            using (RoomController ctrl = new RoomController(Config(), new FakeSystemActions(), new FakeIdleMonitor(), new FakeLogger()))
            {
                ctrl.Tv = tv;
                ctrl.SwitchToProfileAsync("couch", true).GetAwaiter().GetResult();
                WaitFor(tv.Log, "on:lg");
                ctrl.SleepAsync().GetAwaiter().GetResult();
                WaitFor(tv.Log, "on:lg,off:lg");
            }
        }

        public static void PowerDownTurnsOffDefaultTv()
        {
            AgentConfig config = Config();
            config.GetProfile("desk").IsDefault = false;
            config.GetProfile("couch").IsDefault = true;
            FakeTv tv = new FakeTv();
            using (RoomController ctrl = new RoomController(config, new FakeSystemActions(), new FakeIdleMonitor(), new FakeLogger()))
            {
                ctrl.Tv = tv;
                ctrl.OnSessionEnding("Logoff");
                Assert(tv.Log() == "", "Signing out must leave the TV on: " + tv.Log());
                ctrl.SleepAsync().GetAwaiter().GetResult();
                WaitFor(tv.Log, "off:lg");
                ctrl.ShutdownAsync().GetAwaiter().GetResult();
                WaitFor(tv.Log, "off:lg,off:lg");
                ctrl.OnPowerSuspend();
                ctrl.OnSessionEnding("SystemShutdown");
                WaitFor(tv.Log, "off:lg,off:lg,off:lg,off:lg");
                ctrl.RestartAsync().GetAwaiter().GetResult();
                ctrl.OnSessionEnding("SystemShutdown");
                Assert(tv.Log() == "off:lg,off:lg,off:lg,off:lg", "A restart must leave the TV on: " + tv.Log());
            }
        }

        public static void TvWakesBeforeItsDisplayAppears()
        {
            FakeTv tv = new FakeTv();
            FakeSystemActions actions = new FakeSystemActions { MonitorAvailableResult = false };
            using (RoomController ctrl = new RoomController(Config(), actions, new FakeIdleMonitor(), new FakeLogger()))
            {
                ctrl.Tv = tv;
                ctrl.SwitchToProfileAsync("couch", true).GetAwaiter().GetResult();
                Assert(ctrl.PendingProfileId == "couch", "Expected a pending switch");
                WaitFor(tv.Log, "on:lg");
                ctrl.CancelPendingSwitch();
            }
        }

        public static void DisplayControlSurvivesOlderConfig()
        {
            AgentConfig config = Config();
            string json = "{\"Profiles\":[{\"Id\":\"desk\",\"Name\":\"Desk\",\"IsDefault\":true}]}";
            config.UpdateFrom(JsonSerializer.Deserialize<AgentConfig>(json), json);
            Assert(config.Displays.Count == 1, "Settings without displays must not remove them");

            json = "{\"Profiles\":[{\"Id\":\"desk\",\"Name\":\"Desk\",\"IsDefault\":true}],\"Displays\":[]}";
            config.UpdateFrom(JsonSerializer.Deserialize<AgentConfig>(json), json);
            Assert(config.Displays.Count == 0, "An empty display list removes them");
        }

        public static void TvsMigrateToDisplays()
        {
            string path = Path.Combine(Path.GetTempPath(), "cerberus-tvs-" + Guid.NewGuid().ToString("N") + ".json");
            File.WriteAllText(path, "{\"Profiles\":[{\"Id\":\"couch\",\"Name\":\"Couch\",\"IsDefault\":true,\"Monitor\":\"LG TV SSCR2\"," +
                "\"Integrations\":{\"tv\":{\"device\":\"tv-1\",\"powerOffOnExit\":true}}}]," +
                "\"Tvs\":[{\"Id\":\"tv-1\",\"Name\":\"Den\",\"Type\":\"lg\",\"Host\":\"10.0.0.5\",\"ClientKey\":\"abc\",\"Input\":\"HDMI_2\"}]}");
            try
            {
                AgentConfig config = AgentConfig.Load(path);
                config.Save(path);
                string saved = File.ReadAllText(path);
                Assert(!saved.Contains("\"Tvs\"") && !saved.Contains("\"tv\""), "Old TV settings must be gone: " + saved);

                AgentConfig reloaded = AgentConfig.Load(path);
                DisplayConfig display = reloaded.GetDisplayFor("LG TV SSCR2");
                Assert(reloaded.Displays.Count == 1 && display != null, "Expected the TV on the profile's display");
                Assert(display.ClientKey == "abc" && display.Host == "10.0.0.5" && display.Input == "HDMI_2", "Pairing must be kept");
                Assert(reloaded.GetProfile("couch").PowerOffDisplayOnExit, "Expected power off on exit to be kept");
            }
            finally
            {
                File.Delete(path);
            }
        }

        public static void DisplayCatalogMergesDisplays()
        {
            AgentConfig config = Config();
            List<NativeInterop.DisplayDeviceInfo> detected = new List<NativeInterop.DisplayDeviceInfo>
            {
                new NativeInterop.DisplayDeviceInfo { FriendlyName = "Desk Monitor", IsActive = true },
                new NativeInterop.DisplayDeviceInfo { FriendlyName = "SudoMaker Virtual Display" }
            };
            List<DisplayEntry> entries = DisplayCatalog.Build(config, detected);
            Assert(entries.Count == 2, "Expected the monitor and the absent TV, got " + entries.Count);
            Assert(entries[0].Name == "Desk Monitor" && entries[0].Active && entries[0].Config == null, "Unexpected monitor entry");
            Assert(entries[1].Id == "lg" && !entries[1].Connected && entries[1].Config != null, "Unexpected TV entry");

            detected.Add(new NativeInterop.DisplayDeviceInfo { FriendlyName = "LG TV SSCR2" });
            entries = DisplayCatalog.Build(config, detected);
            Assert(entries.Count == 2 && entries[1].Connected, "A connected TV must not be listed twice");

            EnvironmentConfig tvProfile = new EnvironmentConfig { Monitor = "SSCR2" };
            Assert(DisplayCatalog.IsUsedBy(config, entries[1], tvProfile), "The profile's TV is in use");
            Assert(!DisplayCatalog.IsUsedBy(config, entries[0], tvProfile), "Another monitor is not in the profile");
            EnvironmentConfig anyProfile = new EnvironmentConfig { Monitor = "" };
            Assert(DisplayCatalog.IsUsedBy(config, entries[0], anyProfile), "Without a monitor the active one counts");
            Assert(!DisplayCatalog.IsUsedBy(config, entries[1], anyProfile), "Without a monitor an inactive TV does not");
        }

        public static void LgDriverSpeaksSsap(int port)
        {
            using (FakeLgServer server = new FakeLgServer(port))
            {
                List<string> wakes = new List<string>();
                LgTvDriver driver = new LgTvDriver { SendWake = wakes.Add, RetryDelay = TimeSpan.FromMilliseconds(10) };
                DisplayConfig tv = new DisplayConfig { Host = server.Host, MacAddress = "AA:BB:CC:DD:EE:01" };
                CancellationToken none = CancellationToken.None;

                TvPairing pairing = driver.PairAsync(tv, none).GetAwaiter().GetResult();
                Assert(pairing.ClientKey == "abc", "Expected a client key");
                Assert(pairing.MacAddress == "AA:BB:CC:DD:EE:01,AA:BB:CC:DD:EE:02", "Unexpected MACs " + pairing.MacAddress);
                Assert(pairing.Inputs["HDMI_3"] == "PC", "Expected the input label");
                tv.ClientKey = pairing.ClientKey;

                TvState state = driver.GetStateAsync(tv, none).GetAwaiter().GetResult();
                Assert(state.On && state.Volume == 7 && state.Muted == false, "Unexpected state");

                server.Requests.Clear();
                driver.SetInputAsync(tv, "HDMI_3", none).GetAwaiter().GetResult();
                Assert(server.Log() == "tv/switchInput {\"inputId\":\"HDMI_3\"}", server.Log());

                List<TvInput> inputs = driver.GetInputsAsync(tv, none).GetAwaiter().GetResult();
                Assert(inputs.Count == 1 && inputs[0].Id == "HDMI_3" && inputs[0].Label == "PC", "Unexpected inputs");
                Assert(inputs[0].Current, "Expected the input on screen");

                server.AllowRunningApps = false;
                inputs = driver.GetInputsAsync(tv, none).GetAwaiter().GetResult();
                Assert(inputs.Count == 1 && !inputs[0].Current, "Without permission the inputs are still listed");

                driver.PowerOffAsync(tv, none).GetAwaiter().GetResult();
                server.Requests.Clear();
                driver.PowerOffAsync(tv, none).GetAwaiter().GetResult();
                Assert(!server.Log().Contains("turnOff"), "A TV in standby must not be told to turn off");

                driver.PowerOnAsync(tv, none).GetAwaiter().GetResult();
                Assert(wakes.Count == 1 && server.PowerState == "Active", "Expected a wake from standby");
            }
        }

        public static void LgDriverSendsButtons(int port)
        {
            using (FakeLgServer server = new FakeLgServer(port))
            {
                LgTvDriver driver = new LgTvDriver();
                DisplayConfig tv = new DisplayConfig { Host = server.Host, ClientKey = "abc" };
                CancellationToken none = CancellationToken.None;
                const string open = "com.webos.service.networkinput/getPointerInputSocket";

                driver.SendButtonAsync(tv, "up", none).GetAwaiter().GetResult();
                driver.SendButtonAsync(tv, "ok", none).GetAwaiter().GetResult();
                WaitFor(server.Log, open + ";type:button name:UP;type:button name:ENTER");
                Assert(server.RemoteConnections == 1, "Presses must share a connection");

                server.DropRemote();
                Thread.Sleep(200);
                server.Requests.Clear();
                driver.SendButtonAsync(tv, "home", none).GetAwaiter().GetResult();
                WaitFor(server.Log, open + ";type:button name:HOME");

                driver.RemoteIdleTimeout = TimeSpan.FromMilliseconds(20);
                driver.SendButtonAsync(tv, "back", none).GetAwaiter().GetResult();
                Thread.Sleep(200);
                driver.SendButtonAsync(tv, "back", none).GetAwaiter().GetResult();
                SpinWait.SpinUntil(() => server.RemoteConnections == 3, 3000);
                Assert(server.RemoteConnections == 3, "An idle connection must be closed");

                Assert(!LgTvDriver.IsButton("power") && !LgTvDriver.IsButton(null), "Unexpected button");
            }
        }

        public static void LgDriverAsksToPairAgainForButtons(int port)
        {
            using (FakeLgServer server = new FakeLgServer(port) { AllowRemote = false })
            {
                DisplayConfig tv = new DisplayConfig { Host = server.Host, ClientKey = "abc" };
                try
                {
                    new LgTvDriver().SendButtonAsync(tv, "up", CancellationToken.None).GetAwaiter().GetResult();
                    Assert(false, "Expected the button to be refused");
                }
                catch (InvalidOperationException ex)
                {
                    Assert(ex.Message.Contains("Pair the TV again"), ex.Message);
                }
            }
        }

        public static void UnreachableTvReadsAsOff(int port)
        {
            LgTvDriver driver = new LgTvDriver { ConnectTimeout = TimeSpan.FromSeconds(1), PowerOnTimeout = TimeSpan.Zero, SendWake = mac => { } };
            DisplayConfig tv = new DisplayConfig { Host = "localhost:" + port, ClientKey = "abc" };
            Assert(!driver.GetStateAsync(tv, CancellationToken.None).GetAwaiter().GetResult().On, "Expected off");
            driver.PowerOffAsync(tv, CancellationToken.None).GetAwaiter().GetResult();
            try
            {
                driver.PowerOnAsync(tv, CancellationToken.None).GetAwaiter().GetResult();
                Assert(false, "Expected power on to fail");
            }
            catch (TvUnreachableException) { }
        }

        public static void WakePacketRepeatsTheAddress()
        {
            byte[] packet = WakeOnLanSender.BuildPacket("AA:BB:CC:DD:EE:28");
            Assert(packet.Length == 102 && packet[0] == 0xFF && packet[6] == 0xAA && packet[101] == 0x28, "Unexpected packet");
        }
    }
}
