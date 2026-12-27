using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;

namespace RoomAgent
{
    // Desktop windows through KWin scripting. A script cannot return anything to whoever loads
    // it, so it makes a D-Bus call with the answer, which "busctl monitor" sees go past.
    // Game Mode has no KWin, so there the list is empty.
    //
    // Clients know a window by a number: the first 13 hex digits of KWin's ID, which a
    // JavaScript client can hold exactly.
    internal sealed class KWinWindows
    {
        private const string Interface = "org.cerberus.Windows";

        private readonly ILogger _logger;
        private readonly object _lock = new object();
        private readonly BlockingCollection<(string Request, string Answer)> _answers = new BlockingCollection<(string, string)>();
        private Process _monitor;

        public KWinWindows(ILogger logger)
        {
            _logger = logger;
            AppDomain.CurrentDomain.ProcessExit += (sender, e) => StopMonitor();
        }

        internal sealed class Window
        {
            public string id { get; set; }
            public int pid { get; set; }
            public string app { get; set; }
            public string desktopFile { get; set; }
            public string title { get; set; }
            public bool fullScreen { get; set; }
            public bool active { get; set; }
        }

        // The windows that have a place on the taskbar; none if KWin cannot be asked.
        public List<Window> Windows()
        {
            string answer = Run(@"JSON.stringify(workspace.windowList()
                .filter(w => w.normalWindow && !w.skipTaskbar)
                .map(w => ({ id: String(w.internalId), pid: w.pid, app: String(w.resourceClass),
                             desktopFile: String(w.desktopFileName), title: w.caption,
                             fullScreen: w.fullScreen, active: w === workspace.activeWindow })))");
            return answer == null ? new List<Window>() : JsonSerializer.Deserialize<List<Window>>(answer);
        }

        public IList<OpenWindowInfo> List()
        {
            return Windows().Select(w => new OpenWindowInfo
            {
                Hwnd = Number(w.id),
                Pid = w.pid,
                ProcessName = w.app,
                Title = w.title,
                IconDataUrl = DesktopIcons.ForApp(string.IsNullOrEmpty(w.desktopFile) ? w.app : w.desktopFile)
            }).ToList();
        }

        public bool Focus(long id) { return Act(id, "w.minimized = false; workspace.activeWindow = w;"); }
        public bool Maximize(long id) { return Act(id, "w.minimized = false; w.setMaximize(true, true); workspace.activeWindow = w;"); }
        public bool Close(long id) { return Act(id, "w.closeWindow();"); }
        public bool Restore(long id) { return Act(id, "w.minimized = false;"); }

        // Minimizes the windows these processes have on screen, and returns them.
        public List<long> Minimize(ICollection<int> pids)
        {
            string answer = Run("JSON.stringify(workspace.windowList().filter(w => w.normalWindow && !w.minimized && [" +
                string.Join(",", pids) + "].includes(w.pid)).map(w => { w.minimized = true; return String(w.internalId); }))");
            if (answer == null) return new List<long>();
            List<long> minimized = JsonSerializer.Deserialize<List<string>>(answer).Select(Number).ToList();
            // Give the game a moment to act on it while it can still run.
            if (minimized.Count > 0) Thread.Sleep(500);
            return minimized;
        }

        private bool Act(long id, string action)
        {
            string hex = id.ToString("x13", CultureInfo.InvariantCulture);
            return Run("(() => { const w = workspace.windowList().find(w => String(w.internalId).replace(/[{}-]/g, '').startsWith('" +
                hex + "')); if (!w) return 'missing'; " + action + " return 'done'; })()") == "done";
        }

        private static long Number(string kwinId)
        {
            return long.Parse(kwinId.Replace("{", "").Replace("-", "").Substring(0, 13), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        }

        // Runs a JavaScript expression inside KWin and returns its string value, or null.
        private string Run(string expression)
        {
            if (GameModeIntegration.IsActive()) return null;
            lock (_lock)
            {
                if (!StartMonitor()) return null;
                string request = Guid.NewGuid().ToString("N");
                string script = Path.Combine(HostPlatform.DataDirectory, "kwin-" + request + ".js");
                Directory.CreateDirectory(HostPlatform.DataDirectory);
                File.WriteAllText(script, "callDBus('org.cerberus.Service', '/', '" + Interface + "', 'result', '" +
                    request + "', " + expression + ");\n");
                try
                {
                    if (Scripting("loadScript", "ss", script, request) == null || Scripting("start") == null) return null;
                    string answer = Wait(request, TimeSpan.FromSeconds(3));
                    if (answer == null) _logger.Warn("KWin did not answer.");
                    return answer;
                }
                finally
                {
                    Scripting("unloadScript", "s", request);
                    File.Delete(script);
                }
            }
        }

        private static string Scripting(string method, params string[] args)
        {
            return Command.Read("busctl", new[] { "--user", "call", "org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting", method }
                .Concat(args).ToArray());
        }

        private string Wait(string request, TimeSpan timeout)
        {
            Stopwatch waited = Stopwatch.StartNew();
            while (waited.Elapsed < timeout)
            {
                TimeSpan left = timeout - waited.Elapsed;
                if (left > TimeSpan.Zero && _answers.TryTake(out var message, left) && message.Request == request) return message.Answer;
            }
            return null;
        }

        private bool StartMonitor()
        {
            if (_monitor != null && !_monitor.HasExited) return true;
            ProcessStartInfo info = new ProcessStartInfo("busctl") { RedirectStandardOutput = true };
            foreach (string arg in new[] { "--user", "monitor", "--json=short", "--match=type='method_call',interface='" + Interface + "'" })
            {
                info.ArgumentList.Add(arg);
            }
            _monitor = Process.Start(info);
            _monitor.OutputDataReceived += (sender, e) => Receive(e.Data);
            _monitor.BeginOutputReadLine();

            // Calls made before the monitor is listening are missed, so send some until one arrives.
            for (int attempt = 0; attempt < 20; attempt++)
            {
                Command.Read("busctl", "--user", "call", "org.cerberus.Service", "/", Interface, "result", "ss", "ready", "");
                if (Wait("ready", TimeSpan.FromMilliseconds(100)) != null) return true;
            }
            _logger.Warn("Cannot watch D-Bus, so desktop windows are unavailable.");
            StopMonitor();
            return false;
        }

        private void Receive(string line)
        {
            if (string.IsNullOrEmpty(line)) return;
            try
            {
                using (JsonDocument message = JsonDocument.Parse(line))
                {
                    JsonElement data = message.RootElement.GetProperty("payload").GetProperty("data");
                    _answers.Add((data[0].GetString(), data[1].GetString()));
                }
            }
            catch (Exception ex) when (ex is JsonException || ex is KeyNotFoundException || ex is InvalidOperationException)
            {
            }
        }

        private void StopMonitor()
        {
            try { _monitor?.Kill(); }
            catch (InvalidOperationException) { }
        }
    }
}
