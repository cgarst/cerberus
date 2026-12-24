
namespace RoomAgent
{
    public class DisplayDeviceInfo
    {
        public string FriendlyName { get; set; }
        public string DevicePath { get; set; }
        public bool IsActive { get; set; }
        public bool IsAvailable { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public int RefreshRate { get; set; }
        public bool HdrSupported { get; set; }
        public bool HdrEnabled { get; set; }
    }

    public class AudioDeviceInfo
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public bool IsDefault { get; set; }
    }
}
