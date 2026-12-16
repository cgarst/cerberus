using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // The named pipe between the service and the tray app of each signed-in user.
    // An app registers the loopback port it listens on and a secret for reaching it.
    internal sealed class AgentMessage
    {
        public string Type { get; set; }
        public int Port { get; set; }
        public string Secret { get; set; }
        public string ProfileId { get; set; }
        public string Mode { get; set; }
        public bool Busy { get; set; }

        public static readonly UTF8Encoding Encoding = new UTF8Encoding(false);

        public string ToLine()
        {
            return JsonSerializer.Serialize(this);
        }

        public static AgentMessage Parse(string line)
        {
            try { return JsonSerializer.Deserialize<AgentMessage>(line); }
            catch (JsonException) { return null; }
        }
    }

    internal sealed class AgentEndpoint
    {
        public uint SessionId;
        public int Port;
        public string Secret;
        public StreamWriter Writer;
        public readonly object WriteLock = new object();

        public void Send(AgentMessage message)
        {
            try
            {
                lock (WriteLock) { Writer.WriteLine(message.ToLine()); }
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
        }
    }

    // Service side. Windows reports each client's session, so an app can only
    // register for the session it really runs in.
    internal sealed class AgentRegistry : IDisposable
    {
        public const string DefaultPipeName = "CerberusService.Agents";
        private const int MaxLineLength = 4096;

        private readonly string _pipeName;
        private readonly ILogger _logger;
        private readonly Func<uint> _activeSession;
        private readonly Dictionary<uint, AgentEndpoint> _agents = new Dictionary<uint, AgentEndpoint>();
        private readonly CancellationTokenSource _cts = new CancellationTokenSource();
        private bool _busy;

        public Action<string, string> ConsoleModeChanged { get; set; }

        public AgentRegistry(ILogger logger, string pipeName = DefaultPipeName, Func<uint> activeSession = null)
        {
            _logger = logger;
            _pipeName = pipeName;
            _activeSession = activeSession ?? WTSGetActiveConsoleSessionId;
        }

        public void Start()
        {
            NamedPipeServerStream first = CreatePipe();
            Task.Run(() => AcceptLoopAsync(first));
        }

        // The app of the user who is on the physical screen, or null.
        public AgentEndpoint Active
        {
            get
            {
                uint session = _activeSession();
                lock (_agents)
                {
                    AgentEndpoint agent;
                    return _agents.TryGetValue(session, out agent) ? agent : null;
                }
            }
        }

        public void Broadcast(string type)
        {
            foreach (AgentEndpoint agent in Snapshot())
            {
                agent.Send(new AgentMessage { Type = type });
            }
        }

        public void SetBusy(bool busy)
        {
            if (_busy == busy) return;
            _busy = busy;
            foreach (AgentEndpoint agent in Snapshot())
            {
                agent.Send(new AgentMessage { Type = "busy", Busy = busy });
            }
        }

        private List<AgentEndpoint> Snapshot()
        {
            lock (_agents) { return new List<AgentEndpoint>(_agents.Values); }
        }

        private NamedPipeServerStream CreatePipe()
        {
            PipeSecurity security = new PipeSecurity();
            SecurityIdentifier self = WindowsIdentity.GetCurrent().User;
            security.SetOwner(self);
            security.AddAccessRule(new PipeAccessRule(self, PipeAccessRights.FullControl, AccessControlType.Allow));
            // Users may connect and talk, but may not create more instances of this pipe.
            security.AddAccessRule(new PipeAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null),
                PipeAccessRights.ReadWrite | PipeAccessRights.Synchronize,
                AccessControlType.Allow));
            return NamedPipeServerStreamAcl.Create(
                _pipeName, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances,
                PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, security);
        }

        private async Task AcceptLoopAsync(NamedPipeServerStream pipe)
        {
            while (!_cts.IsCancellationRequested)
            {
                try
                {
                    await pipe.WaitForConnectionAsync(_cts.Token).ConfigureAwait(false);
                    NamedPipeServerStream connected = pipe;
                    pipe = CreatePipe();
                    _ = Task.Run(() => ServeAsync(connected));
                }
                catch (OperationCanceledException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    _logger.Error("Agent pipe error", ex);
                    pipe.Dispose();
                    await Task.Delay(1000).ConfigureAwait(false);
                    pipe = CreatePipe();
                }
            }
            pipe.Dispose();
        }

        private async Task ServeAsync(NamedPipeServerStream pipe)
        {
            AgentEndpoint agent = null;
            try
            {
                using (pipe)
                {
                    uint session;
                    if (!GetNamedPipeClientSessionId(pipe.SafePipeHandle.DangerousGetHandle(), out session)) return;

                    StreamReader reader = new StreamReader(pipe, AgentMessage.Encoding);
                    StreamWriter writer = new StreamWriter(pipe, AgentMessage.Encoding) { AutoFlush = true };
                    string line;
                    while ((line = await reader.ReadLineAsync().ConfigureAwait(false)) != null && line.Length <= MaxLineLength)
                    {
                        AgentMessage message = AgentMessage.Parse(line);
                        if (message == null) continue;
                        if (message.Type == "register" && message.Port > 0 && !string.IsNullOrEmpty(message.Secret))
                        {
                            agent = new AgentEndpoint { SessionId = session, Port = message.Port, Secret = message.Secret, Writer = writer };
                            lock (_agents) { _agents[session] = agent; }
                            _logger.Info("Signed-in app connected from session " + session + ".");
                            if (_busy) agent.Send(new AgentMessage { Type = "busy", Busy = true });
                        }
                        else if (message.Type == "consoleMode" && agent != null && ConsoleModeChanged != null)
                        {
                            ConsoleModeChanged(message.ProfileId, message.Mode);
                        }
                    }
                }
            }
            catch (IOException) { }
            catch (Exception ex)
            {
                _logger.Warn("Agent connection closed: " + ex.Message);
            }
            finally
            {
                if (agent != null)
                {
                    lock (_agents)
                    {
                        AgentEndpoint current;
                        if (_agents.TryGetValue(agent.SessionId, out current) && current == agent)
                        {
                            _agents.Remove(agent.SessionId);
                        }
                    }
                    _logger.Info("Signed-in app in session " + agent.SessionId + " disconnected.");
                }
            }
        }

        public void Dispose()
        {
            _cts.Cancel();
        }

        [DllImport("kernel32.dll")]
        private static extern uint WTSGetActiveConsoleSessionId();

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetNamedPipeClientSessionId(IntPtr pipe, out uint sessionId);
    }

    // Tray app side. Reconnects for as long as the app runs.
    internal sealed class AgentLink : IDisposable
    {
        private readonly string _pipeName;
        private readonly int _port;
        private readonly string _secret;
        private readonly ILogger _logger;
        private readonly SecurityIdentifier _serverOwner;
        private readonly CancellationTokenSource _cts = new CancellationTokenSource();
        private readonly object _writeLock = new object();
        private StreamWriter _writer;

        public Action ConfigChanged { get; set; }
        public volatile bool Busy;

        public AgentLink(int port, string secret, ILogger logger,
            string pipeName = AgentRegistry.DefaultPipeName, SecurityIdentifier serverOwner = null)
        {
            _port = port;
            _secret = secret;
            _logger = logger;
            _pipeName = pipeName;
            _serverOwner = serverOwner ?? new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
        }

        public void Start()
        {
            Task.Run(RunAsync);
        }

        public void SaveConsoleMode(string profileId, string mode)
        {
            Send(new AgentMessage { Type = "consoleMode", ProfileId = profileId, Mode = mode });
        }

        private void Send(AgentMessage message)
        {
            try
            {
                lock (_writeLock)
                {
                    if (_writer != null) _writer.WriteLine(message.ToLine());
                }
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
        }

        private async Task RunAsync()
        {
            while (!_cts.IsCancellationRequested)
            {
                try
                {
                    using (NamedPipeClientStream pipe = new NamedPipeClientStream(
                        ".", _pipeName, PipeAccessRights.ReadWrite | PipeAccessRights.ReadPermissions,
                        PipeOptions.Asynchronous, TokenImpersonationLevel.Identification, HandleInheritability.None))
                    {
                        await pipe.ConnectAsync(5000, _cts.Token).ConfigureAwait(false);

                        // Another account could create a pipe with this name while the service is down.
                        IdentityReference owner = pipe.GetAccessControl().GetOwner(typeof(SecurityIdentifier));
                        if (!_serverOwner.Equals(owner))
                        {
                            throw new UnauthorizedAccessException("The agent pipe is not owned by the Cerberus service.");
                        }

                        StreamReader reader = new StreamReader(pipe, AgentMessage.Encoding);
                        lock (_writeLock) { _writer = new StreamWriter(pipe, AgentMessage.Encoding) { AutoFlush = true }; }
                        Send(new AgentMessage { Type = "register", Port = _port, Secret = _secret });

                        string line;
                        while ((line = await reader.ReadLineAsync(_cts.Token).ConfigureAwait(false)) != null)
                        {
                            AgentMessage message = AgentMessage.Parse(line);
                            if (message == null) continue;
                            if (message.Type == "busy") Busy = message.Busy;
                            else if (message.Type == "reload" && ConfigChanged != null) ConfigChanged();
                        }
                    }
                }
                catch (OperationCanceledException)
                {
                    break;
                }
                catch (TimeoutException)
                {
                }
                catch (Exception ex)
                {
                    _logger.Warn("Cannot reach the Cerberus service: " + ex.Message);
                }
                finally
                {
                    lock (_writeLock) { _writer = null; }
                    Busy = false;
                }

                try { await Task.Delay(3000, _cts.Token).ConfigureAwait(false); }
                catch (OperationCanceledException) { break; }
            }
        }

        public void Dispose()
        {
            _cts.Cancel();
        }
    }
}
