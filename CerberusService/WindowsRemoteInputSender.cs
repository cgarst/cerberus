
namespace RoomAgent
{
    internal sealed class WindowsRemoteInputSender : IRemoteInputSender
    {
        public bool MoveMouseRelative(int dx, int dy) { return NativeInterop.MoveMouseRelative(dx, dy); }
        public bool SendMouseButton(string button, string action) { return NativeInterop.SendMouseButton(button, action); }
        public bool SendMouseScroll(int deltaX, int deltaY) { return NativeInterop.SendMouseScroll(deltaX, deltaY); }
        public bool SendKey(ushort vk, string action) { return NativeInterop.SendKey(vk, action); }
        public bool SendKeyCombo(ushort[] vks) { return NativeInterop.SendKeyCombo(vks); }
        public bool SendUnicodeText(string text) { return NativeInterop.SendUnicodeText(text); }
    }
}
