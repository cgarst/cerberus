using System;
using System.Collections.Generic;

namespace RoomAgent
{
    public interface IIdleMonitor
    {
        void Sample();
        TimeSpan GetIdleDuration();
        void Reset();
    }

    public interface IControllerMonitor
    {
        IList<string> PollNewlyConnectedControllers();
    }
}
