using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Net.Http;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    internal sealed class SetupChange
    {
        // The settings as JSON. Its password fields are ignored.
        public string ConfigJson { get; set; }
        public string NewPassword { get; set; }
        public bool ClearPassword { get; set; }
        public bool RevokeTokens { get; set; }
    }

    // Under the service the Setup window runs with normal rights. Saving hands the change to
    // an elevated copy of this program, so Windows asks for approval at that moment. The
    // change travels over a pipe, keeping a new password off the command line and disk.
    internal static class SetupSave
    {
        private static readonly JsonSerializerOptions JsonOptions = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        };
        private const string Saved = "saved";

        public static bool IsAdministratorAccount()
        {
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            {
                // The claim is present even while UAC has the group switched off.
                return identity.HasClaim(c => c.Value == "S-1-5-32-544");
            }
        }

        // Null when the service cannot be asked.
        public static bool? IsPasswordSet(int port)
        {
            try
            {
                return Task.Run(async () =>
                {
                    using (HttpClient http = new HttpClient(new SocketsHttpHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(2) })
                    using (JsonDocument status = JsonDocument.Parse(await http.GetStringAsync("http://localhost:" + port + "/api/auth/status")))
                    {
                        return (bool?)status.RootElement.GetProperty("enabled").GetBoolean();
                    }
                }).GetAwaiter().GetResult();
            }
            catch (Exception ex) when (ex is HttpRequestException || ex is OperationCanceledException || ex is JsonException)
            {
                return null;
            }
        }

        // Throws with a message for the user when nothing was saved.
        public static async Task SaveAsync(SetupChange change, Action<string> launch)
        {
            string name = "CerberusService.Setup." + Guid.NewGuid().ToString("N");
            PipeSecurity security = new PipeSecurity();
            security.AddAccessRule(new PipeAccessRule(
                WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
            using (NamedPipeServerStream pipe = NamedPipeServerStreamAcl.Create(
                name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, security))
            using (CancellationTokenSource limit = new CancellationTokenSource())
            {
                launch(name);
                limit.CancelAfter(TimeSpan.FromSeconds(30));
                try
                {
                    await pipe.WaitForConnectionAsync(limit.Token);
                    StreamWriter writer = new StreamWriter(pipe, AgentMessage.Encoding) { AutoFlush = true };
                    await writer.WriteLineAsync(JsonSerializer.Serialize(change));
                    string reply = await new StreamReader(pipe, AgentMessage.Encoding).ReadLineAsync(limit.Token);
                    if (reply != Saved)
                    {
                        throw new InvalidOperationException(reply ?? "The elevated save stopped unexpectedly.");
                    }
                }
                catch (OperationCanceledException)
                {
                    throw new InvalidOperationException("The elevated save did not respond.");
                }
            }
        }

        public static void LaunchElevated(string pipeName)
        {
            ProcessStartInfo psi = new ProcessStartInfo(Environment.ProcessPath)
            {
                UseShellExecute = true,
                Verb = "runas"
            };
            psi.ArgumentList.Add("--apply-setup");
            psi.ArgumentList.Add(pipeName);
            try
            {
                Process.Start(psi);
            }
            catch (System.ComponentModel.Win32Exception)
            {
                throw new InvalidOperationException("Administrator approval was not given.");
            }
        }

        // The elevated side.
        public static int ApplyFromPipe(string pipeName, string configPath)
        {
            using (NamedPipeClientStream pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut))
            {
                pipe.Connect(10000);
                StreamReader reader = new StreamReader(pipe, AgentMessage.Encoding);
                StreamWriter writer = new StreamWriter(pipe, AgentMessage.Encoding) { AutoFlush = true };
                string result = Saved;
                try
                {
                    Apply(configPath, JsonSerializer.Deserialize<SetupChange>(reader.ReadLine()));
                }
                catch (Exception ex)
                {
                    result = ex.Message.Replace('\r', ' ').Replace('\n', ' ');
                }
                writer.WriteLine(result);
                return result == Saved ? 0 : 1;
            }
        }

        public static void Apply(string configPath, SetupChange change)
        {
            AgentConfig config = AgentConfig.Load(configPath);
            AgentConfig updated = JsonSerializer.Deserialize<AgentConfig>(change.ConfigJson, JsonOptions);
            updated.AuthPasswordHash = config.AuthPasswordHash;
            updated.AuthPasswordSalt = config.AuthPasswordSalt;
            updated.AuthTokenSecret = config.AuthTokenSecret;
            config.UpdateFrom(updated, change.ConfigJson);

            if (change.ClearPassword) AuthService.ClearPassword(config);
            if (change.RevokeTokens) AuthService.RotateTokenSecret(config);
            if (!string.IsNullOrEmpty(change.NewPassword)) AuthService.SetPassword(config, change.NewPassword);
            config.Save(configPath);
        }
    }
}
