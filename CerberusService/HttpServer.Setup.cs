using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // What the web and mobile setup screen needs beyond reading and saving /api/config.
    public partial class HttpServer
    {
        // Shorter than the service waits for the signed-in app to answer.
        private static readonly TimeSpan PairTimeout = TimeSpan.FromSeconds(50);

        private async Task<bool> TryHandleSetupAsync(HttpListenerRequest req, HttpListenerResponse res, string method, string path)
        {
            if (method == "GET" && path == "/api/setup")
            {
                WriteSetupOptions(res);
                return true;
            }

            if (method == "POST" && (path == "/api/setup/tv/pair" || path == "/api/setup/tv/test"))
            {
                await HandleTvSetupAsync(req, res, path.EndsWith("/pair", StringComparison.Ordinal)).ConfigureAwait(false);
                return true;
            }

            if (method == "POST" && path == "/api/setup/lighting/connect")
            {
                await HandleLightingConnectAsync(req, res).ConfigureAwait(false);
                return true;
            }

            if (method == "POST" && path == "/api/setup/nested-desktop")
            {
                await HandleNestedDesktopAsync(req, res).ConfigureAwait(false);
                return true;
            }

            if (method == "POST" && path == "/api/setup/gamescope")
            {
                HandleGamescope(req, res);
                return true;
            }

            if (method == "POST" && (path == "/api/auth/password" || path == "/api/auth/revoke"))
            {
                HandleCredentialChange(req, res, path == "/api/auth/password");
                return true;
            }

            return false;
        }

        private void WriteSetupOptions(HttpListenerResponse res)
        {
            var displays = DisplayCatalog.Build(_config, HostPlatform.GetAllDisplayInfos()).Select(entry => new
            {
                name = entry.Name,
                connected = entry.Connected,
                active = entry.Active,
                modes = entry.Connected ? HostPlatform.GetDisplayModes(entry.Name) : new List<int[]>()
            }).ToList();

            WriteJson(res, 200, JsonSerializer.Serialize(new
            {
                platform = OperatingSystem.IsWindows() ? "windows" : "linux",
                displays,
                audioDevices = HostPlatform.GetAudioPlaybackDevices().Select(a => a.Name).Distinct().ToList(),
                apps = HostPlatform.GetAppSuggestions(),
                // Null where there is nothing to choose.
                gamescope = HostPlatform.Gamescope?.Available == true
                    ? new
                    {
                        current = HostPlatform.Gamescope.UsingPunktfunk ? "punktfunk" : "system",
                        streamScreenReady = HostPlatform.Gamescope.StreamScreenReady(_config)
                    }
                    : null,
                // Null where the PC cannot run one.
                nestedDesktop = HostPlatform.NestedDesktop?.Available == true
                    ? new { installed = HostPlatform.NestedDesktop.Installed }
                    : null,
                lighting = HostPlatform.LightingProviders.Select(p => new
                {
                    id = p.Id,
                    name = p.Name,
                    isDefault = p.IsDefault,
                    // Null for a provider that needs no pairing.
                    connected = (p as IPairedLightingProvider)?.IsConnected(_config)
                }).ToList()
            }, JsonOptions));
        }

        // Works on a display as the setup screen has it, which may not be saved yet.
        private async Task HandleTvSetupAsync(HttpListenerRequest req, HttpListenerResponse res, bool pair)
        {
            TvSetupRequest body = null;
            try { body = JsonSerializer.Deserialize<TvSetupRequest>(ReadRawBody(req), JsonOptions); }
            catch (JsonException) { }
            DisplayConfig tv = body?.Display;
            if (tv == null || string.IsNullOrWhiteSpace(tv.Host))
            {
                WriteJson(res, 400, "{\"error\":\"Enter the TV's IP address first.\"}");
                return;
            }
            tv.Host = tv.Host.Trim();

            ITvDriver driver = new LgTvDriver();
            try
            {
                using (CancellationTokenSource limit = new CancellationTokenSource(PairTimeout))
                {
                    if (pair)
                    {
                        TvPairing pairing = await driver.PairAsync(tv, limit.Token).ConfigureAwait(false);
                        WriteJson(res, 200, JsonSerializer.Serialize(new
                        {
                            clientKey = pairing.ClientKey,
                            macAddress = pairing.MacAddress,
                            inputs = pairing.Inputs.Select(i => new { id = i.Key, label = i.Value }).ToList()
                        }, JsonOptions));
                        return;
                    }

                    if (body.On)
                    {
                        await driver.PowerOnAsync(tv, limit.Token).ConfigureAwait(false);
                        await driver.SetInputAsync(tv, tv.Input, limit.Token).ConfigureAwait(false);
                    }
                    else
                    {
                        await driver.PowerOffAsync(tv, limit.Token).ConfigureAwait(false);
                    }
                }
                WriteJson(res, 200, "{\"status\":\"ok\"}");
            }
            catch (OperationCanceledException)
            {
                WriteJson(res, 502, "{\"error\":\"The TV did not answer in time.\"}");
            }
            catch (Exception ex)
            {
                _logger.Warn("TV setup failed: " + ex.Message);
                WriteJson(res, 502, JsonSerializer.Serialize(new { error = ex.Message }, JsonOptions));
            }
        }

        private async Task HandleLightingConnectAsync(HttpListenerRequest req, HttpListenerResponse res)
        {
            string id = GetString(ReadJsonBody(req), "id") ?? "";
            IPairedLightingProvider provider = HostPlatform.LightingProviders.OfType<IPairedLightingProvider>()
                .FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.OrdinalIgnoreCase));
            if (provider == null)
            {
                WriteJson(res, 404, "{\"error\":\"Unknown lighting.\"}");
                return;
            }
            try
            {
                await provider.ConnectAsync(_config).ConfigureAwait(false);
                WriteJson(res, 200, "{\"status\":\"ok\"}");
            }
            catch (Exception ex)
            {
                _logger.Warn("Connecting " + provider.Name + " failed: " + ex.Message);
                WriteJson(res, 502, JsonSerializer.Serialize(new { error = ex.Message }, JsonOptions));
            }
        }

        private async Task HandleNestedDesktopAsync(HttpListenerRequest req, HttpListenerResponse res)
        {
            INestedDesktop desktop = HostPlatform.NestedDesktop;
            Dictionary<string, object> body = ReadJsonBody(req);
            string install = GetString(body, "install");
            if (desktop?.Available != true || !bool.TryParse(install, out bool wanted))
            {
                WriteJson(res, 400, "{\"error\":\"This PC cannot run a nested desktop.\"}");
                return;
            }
            try
            {
                string message = wanted
                    ? await desktop.InstallAsync().ConfigureAwait(false)
                    : await desktop.UninstallAsync().ConfigureAwait(false);
                WriteJson(res, 200, JsonSerializer.Serialize(new { message }, JsonOptions));
            }
            catch (Exception ex)
            {
                _logger.Warn("Nested desktop setup failed: " + ex.Message);
                WriteJson(res, 502, JsonSerializer.Serialize(new { error = ex.Message }, JsonOptions));
            }
        }

        private void HandleGamescope(HttpListenerRequest req, HttpListenerResponse res)
        {
            IGamescopeChoice gamescope = HostPlatform.Gamescope;
            string wanted = GetString(ReadJsonBody(req), "use");
            if (gamescope?.Available != true || (wanted != "system" && wanted != "punktfunk"))
            {
                WriteJson(res, 400, "{\"error\":\"This PC has no such gamescope.\"}");
                return;
            }
            try
            {
                string message = gamescope.Use(wanted == "punktfunk");
                WriteJson(res, 200, JsonSerializer.Serialize(new { message }, JsonOptions));
            }
            catch (Exception ex)
            {
                _logger.Warn("Choosing gamescope failed: " + ex.Message);
                WriteJson(res, 502, JsonSerializer.Serialize(new { error = ex.Message }, JsonOptions));
            }
        }

        // Both sign out every device, so the caller gets a new token.
        private void HandleCredentialChange(HttpListenerRequest req, HttpListenerResponse res, bool newPassword)
        {
            if (newPassword)
            {
                Dictionary<string, object> body = ReadJsonBody(req);
                string current = GetString(body, "currentPassword") ?? "";
                string next = GetString(body, "newPassword") ?? "";
                string clientIp = req.RemoteEndPoint?.Address?.ToString() ?? "unknown";
                if (!_auth.IsLoginAllowed(clientIp, out int retryAfter))
                {
                    WriteJson(res, 429, JsonSerializer.Serialize(new { error = "Too many attempts. Try again in " + retryAfter + " seconds." }, JsonOptions));
                    return;
                }
                // Not 401, which clients take to mean their token has expired.
                if (!AuthService.VerifyPassword(_config, current))
                {
                    _auth.RecordLoginFailure(clientIp);
                    WriteJson(res, 400, "{\"error\":\"The current password is wrong.\"}");
                    return;
                }
                if (next.Length == 0)
                {
                    WriteJson(res, 400, "{\"error\":\"Enter a new password.\"}");
                    return;
                }
                _auth.ResetLoginFailures(clientIp);
                AuthService.SetPassword(_config, next);
            }
            else
            {
                AuthService.RotateTokenSecret(_config);
            }
            _config.Save();
            WriteJson(res, 200, JsonSerializer.Serialize(new { token = AuthService.IssueToken(_config) }, JsonOptions));
        }

        private sealed class TvSetupRequest
        {
            public DisplayConfig Display { get; set; }
            public bool On { get; set; }
        }
    }
}
