using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace RoomAgent
{
    public sealed class WindowsUpdateItem
    {
        public string Id { get; set; }
        public string Title { get; set; }
        public double SizeMb { get; set; }
    }

    public sealed class WindowsUpdateSnapshot
    {
        // "idle", "checking", "downloading" or "installing"
        public string State { get; set; }
        public List<WindowsUpdateItem> Updates { get; set; }
        public int Current { get; set; }
        public int Total { get; set; }
        public bool RebootRequired { get; set; }
        public DateTime? LastCheckedUtc { get; set; }
        public string Message { get; set; }
        public string Error { get; set; }
    }

    public interface IWindowsUpdateClient
    {
        List<WindowsUpdateItem> Search();
        void Download(string id);
        void Install(string id);
        bool IsRebootRequired();
    }

    // Runs one Windows Update check or install at a time on a background thread.
    public sealed class WindowsUpdateService
    {
        private const uint EsContinuous = 0x80000000;
        private const uint EsSystemRequired = 0x00000001;

        private readonly IWindowsUpdateClient _client;
        private readonly ILogger _logger;
        private readonly object _lock = new object();
        private string _state = "idle";
        private List<WindowsUpdateItem> _updates = new List<WindowsUpdateItem>();
        private int _current;
        private int _total;
        private bool _rebootRequired;
        private DateTime? _lastCheckedUtc;
        private string _message;
        private string _error;

        public WindowsUpdateService(ILogger logger, IWindowsUpdateClient client = null)
        {
            _logger = logger;
            _client = client ?? HostPlatform.CreateOsUpdateClient();
        }

        public bool IsInstalling
        {
            get { lock (_lock) { return _state == "downloading" || _state == "installing"; } }
        }

        public WindowsUpdateSnapshot GetSnapshot()
        {
            bool idle;
            lock (_lock) { idle = _state == "idle"; }
            // A restart can also be pending from updates that Windows installed by itself.
            if (idle) RefreshRebootRequired();

            lock (_lock)
            {
                return new WindowsUpdateSnapshot
                {
                    State = _state,
                    Updates = new List<WindowsUpdateItem>(_updates),
                    Current = _current,
                    Total = _total,
                    RebootRequired = _rebootRequired,
                    LastCheckedUtc = _lastCheckedUtc,
                    Message = _message,
                    Error = _error
                };
            }
        }

        public bool StartCheck()
        {
            return Start("checking", Check);
        }

        public bool StartInstall()
        {
            return Start("downloading", Install);
        }

        private bool Start(string state, Action job)
        {
            lock (_lock)
            {
                if (_state != "idle") return false;
                _state = state;
                _current = 0;
                _total = 0;
                _message = null;
                _error = null;
            }

            Thread thread = new Thread(() => Run(job));
            thread.IsBackground = true;
            thread.Start();
            return true;
        }

        private void Run(Action job)
        {
            // Stops Windows idle sleep for as long as this thread is working.
            SetThreadExecutionState(EsContinuous | EsSystemRequired);
            try
            {
                job();
            }
            catch (Exception ex)
            {
                _logger.Error("Windows Update failed", ex);
                lock (_lock) { _error = Describe(ex); }
            }
            finally
            {
                RefreshRebootRequired();
                SetThreadExecutionState(EsContinuous);
                lock (_lock)
                {
                    _state = "idle";
                    _current = 0;
                    _total = 0;
                }
            }
        }

        private void Check()
        {
            List<WindowsUpdateItem> found = _client.Search();
            lock (_lock)
            {
                _updates = found;
                _lastCheckedUtc = DateTime.UtcNow;
            }
        }

        private void Install()
        {
            Check();
            List<WindowsUpdateItem> pending;
            lock (_lock)
            {
                pending = new List<WindowsUpdateItem>(_updates);
                _total = pending.Count;
            }

            int installed = 0;
            string firstError = null;
            for (int i = 0; i < pending.Count; i++)
            {
                WindowsUpdateItem item = pending[i];
                try
                {
                    lock (_lock) { _current = i + 1; _state = "downloading"; }
                    _client.Download(item.Id);
                    lock (_lock) { _state = "installing"; }
                    _logger.Info("Installing Windows update: " + item.Title);
                    _client.Install(item.Id);
                    installed++;
                    lock (_lock) { _updates.RemoveAll(u => u.Id == item.Id); }
                }
                catch (Exception ex)
                {
                    _logger.Error("Windows update failed: " + item.Title, ex);
                    if (firstError == null) firstError = item.Title + ": " + Describe(ex);
                }
            }

            lock (_lock)
            {
                _message = pending.Count == 0
                    ? "No updates to install."
                    : string.Format("Installed {0} of {1} updates.", installed, pending.Count);
                _error = firstError;
            }
        }

        private void RefreshRebootRequired()
        {
            try
            {
                bool required = _client.IsRebootRequired();
                lock (_lock) { _rebootRequired = required; }
            }
            catch (Exception ex)
            {
                _logger.Warn("Could not read the Windows restart state: " + ex.Message);
            }
        }

        private static string Describe(Exception ex)
        {
            COMException com = ex as COMException;
            return com != null ? string.Format("Windows Update error 0x{0:X8}", com.HResult) : ex.Message;
        }

        [DllImport("kernel32.dll")]
        private static extern uint SetThreadExecutionState(uint flags);
    }
}
