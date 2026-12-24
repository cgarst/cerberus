
namespace RoomAgent
{
    internal static class BroadcastLimits
    {
        public const int MaxMessageLength = 200;
        public const int MinSeconds = 3;
        public const int MaxSeconds = 300;
        public const int DefaultSeconds = 10;
    }

    internal interface IBroadcastPresenter
    {
        void Show(string message, int seconds);
    }
}
