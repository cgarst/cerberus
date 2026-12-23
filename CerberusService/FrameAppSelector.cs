using System.Collections.Generic;

namespace RoomAgent
{
    internal struct FrameApp
    {
        public uint ProcessId;
        public string ExePath;
        public uint Time; // End of RTSS's last measurement, in tick-count milliseconds.
    }

    /// <summary>
    /// Picks the game among the processes RTSS has seen render. Several can render at once, each
    /// overtaking the others' timestamps, so the newest one alone makes the answer flip between them.
    /// </summary>
    internal sealed class FrameAppSelector
    {
        private const int StaleAfterMs = 3000;

        private uint _current;

        public FrameApp? Select(IList<FrameApp> apps, uint foregroundProcessId, uint now)
        {
            // RTSS keeps the entry of a process that has stopped rendering. Signed, to survive tick wraparound.
            List<FrameApp> rendering = new List<FrameApp>();
            foreach (FrameApp app in apps)
            {
                if (unchecked((int)(now - app.Time)) < StaleAfterMs) rendering.Add(app);
            }
            IList<FrameApp> candidates = rendering.Count > 0 ? rendering : apps;

            // The window in front, else the previous answer, else the newest.
            FrameApp? current = null;
            FrameApp? newest = null;
            foreach (FrameApp app in candidates)
            {
                if (app.ProcessId == foregroundProcessId)
                {
                    _current = app.ProcessId;
                    return app;
                }
                if (app.ProcessId == _current) current = app;
                if (newest == null || app.Time >= newest.Value.Time) newest = app;
            }

            FrameApp? picked = current ?? newest;
            _current = picked?.ProcessId ?? 0;
            return picked;
        }
    }
}
