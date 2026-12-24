using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace RoomAgent
{
    // Remote mouse and keyboard through a virtual device made with /dev/uinput. It sits below
    // the compositor, so it works on the desktop, in Game Mode and on the lock screen. Clients
    // send Windows virtual key codes, and text is typed as on a US keyboard.
    internal sealed class UinputSender : IRemoteInputSender
    {
        private const ushort EvSyn = 0, EvKey = 1, EvRel = 2;
        private const ushort RelX = 0, RelY = 1, RelHWheel = 6, RelWheel = 8, RelWheelHiRes = 11, RelHWheelHiRes = 12;
        private const ushort LeftShift = 42;
        private const int WheelNotch = 120;

        [DllImport("libc", SetLastError = true)] private static extern int open(string path, int flags);
        [DllImport("libc", SetLastError = true)] private static extern nint write(int fd, byte[] buffer, nint count);
        [DllImport("libc", SetLastError = true)] private static extern int ioctl(int fd, nuint request, int value);

        private static readonly Dictionary<ushort, ushort> Keys = BuildKeys();
        // Characters on a US keyboard, unshifted and shifted, with their key codes.
        private static readonly Dictionary<char, (ushort Code, bool Shift)> Characters = BuildCharacters();

        private readonly object _lock = new object();
        private readonly ILogger _logger;
        private int _device = -1;
        private int _wheel;
        private int _horizontalWheel;

        public UinputSender(ILogger logger = null)
        {
            _logger = logger;
        }

        public bool MoveMouseRelative(int dx, int dy)
        {
            return Send((EvRel, RelX, dx), (EvRel, RelY, dy));
        }

        public bool SendMouseButton(string button, string action)
        {
            ushort code = button == "right" ? (ushort)0x111 : button == "middle" ? (ushort)0x112 : (ushort)0x110;
            return Press(code, action);
        }

        // Deltas are 120 to a wheel notch, positive away from the user and to the right.
        public bool SendMouseScroll(int deltaX, int deltaY)
        {
            lock (_lock)
            {
                _wheel += deltaY;
                _horizontalWheel += deltaX;
                int notches = _wheel / WheelNotch;
                int horizontalNotches = _horizontalWheel / WheelNotch;
                _wheel -= notches * WheelNotch;
                _horizontalWheel -= horizontalNotches * WheelNotch;
                return Send((EvRel, RelWheelHiRes, deltaY), (EvRel, RelHWheelHiRes, deltaX),
                    (EvRel, RelWheel, notches), (EvRel, RelHWheel, horizontalNotches));
            }
        }

        public bool SendKey(ushort vk, string action)
        {
            return Keys.TryGetValue(vk, out ushort code) && Press(code, action);
        }

        public bool SendKeyCombo(ushort[] vks)
        {
            List<ushort> codes = new List<ushort>();
            foreach (ushort vk in vks)
            {
                if (!Keys.TryGetValue(vk, out ushort code)) return false;
                codes.Add(code);
            }
            lock (_lock)
            {
                bool sent = true;
                for (int i = 0; i < codes.Count; i++) sent &= Press(codes[i], "down");
                for (int i = codes.Count - 1; i >= 0; i--) sent &= Press(codes[i], "up");
                return sent;
            }
        }

        public bool SendUnicodeText(string text)
        {
            lock (_lock)
            {
                bool all = true;
                foreach (char raw in text.Replace("\r\n", "\n"))
                {
                    // Phone keyboards put typographic punctuation in place of the plain kind.
                    char c = raw == '\u2018' || raw == '\u2019' ? '\'' : raw == '\u201C' || raw == '\u201D' ? '"'
                        : raw == '\u2013' || raw == '\u2014' ? '-' : raw == '\r' ? '\n' : raw;
                    if (!Characters.TryGetValue(c, out var key))
                    {
                        all = false;
                        continue;
                    }
                    if (key.Shift) Press(LeftShift, "down");
                    all &= Press(key.Code, "press");
                    if (key.Shift) Press(LeftShift, "up");
                    // Programs drop keys that arrive all at once.
                    Thread.Sleep(2);
                }
                if (!all) _logger?.Warn("Some characters are not on a US keyboard and were not typed.");
                return all;
            }
        }

        private bool Press(ushort code, string action)
        {
            lock (_lock)
            {
                if (action == "down") return Send((EvKey, code, 1));
                if (action == "up") return Send((EvKey, code, 0));
                return Send((EvKey, code, 1)) && Send((EvKey, code, 0));
            }
        }

        // Writes the events followed by a report marker.
        private bool Send(params (ushort Type, ushort Code, int Value)[] events)
        {
            lock (_lock)
            {
                if (_device < 0 && !Create()) return false;
                foreach (var e in events)
                {
                    if (e.Type == EvRel && e.Value == 0) continue;
                    if (!Write(e.Type, e.Code, e.Value)) return false;
                }
                return Write(EvSyn, 0, 0);
            }
        }

        // struct input_event: a timestamp the kernel fills in, then type, code and value.
        private bool Write(ushort type, ushort code, int value)
        {
            byte[] e = new byte[24];
            BitConverter.TryWriteBytes(e.AsSpan(16), type);
            BitConverter.TryWriteBytes(e.AsSpan(18), code);
            BitConverter.TryWriteBytes(e.AsSpan(20), value);
            return write(_device, e, e.Length) == e.Length;
        }

        private bool Create()
        {
            int device = open("/dev/uinput", 1 /* write only */);
            if (device < 0)
            {
                _logger?.Warn("Cannot open /dev/uinput (error " + Marshal.GetLastWin32Error() + "), so remote input is unavailable.");
                return false;
            }
            const nuint setEventBit = 0x40045564, setKeyBit = 0x40045565, setRelativeBit = 0x40045566, createDevice = 0x5501;
            ioctl(device, setEventBit, EvKey);
            ioctl(device, setEventBit, EvRel);
            foreach (ushort code in Keys.Values) ioctl(device, setKeyBit, code);
            for (int button = 0x110; button <= 0x112; button++) ioctl(device, setKeyBit, button);
            foreach (ushort axis in new[] { RelX, RelY, RelHWheel, RelWheel, RelWheelHiRes, RelHWheelHiRes }) ioctl(device, setRelativeBit, axis);

            // struct uinput_user_dev: name, then bus, vendor, product and version; the rest is zero.
            byte[] setup = new byte[1116];
            System.Text.Encoding.ASCII.GetBytes("Cerberus remote input").CopyTo(setup, 0);
            BitConverter.TryWriteBytes(setup.AsSpan(80), (ushort)6 /* virtual bus */);
            if (write(device, setup, setup.Length) != setup.Length || ioctl(device, createDevice, 0) != 0)
            {
                _logger?.Warn("Could not create the remote input device.");
                return false;
            }
            _device = device;
            // The compositor takes a moment to start listening to a new device.
            Thread.Sleep(500);
            return true;
        }

        private static Dictionary<ushort, ushort> BuildKeys()
        {
            Dictionary<ushort, ushort> keys = new Dictionary<ushort, ushort>
            {
                // Windows virtual key code to Linux key code.
                { 0x08, 14 }, { 0x09, 15 }, { 0x0D, 28 }, { 0x10, LeftShift }, { 0x11, 29 }, { 0x12, 56 },
                { 0x13, 119 }, { 0x14, 58 }, { 0x1B, 1 }, { 0x20, 57 }, { 0x21, 104 }, { 0x22, 109 },
                { 0x23, 107 }, { 0x24, 102 }, { 0x25, 105 }, { 0x26, 103 }, { 0x27, 106 }, { 0x28, 108 },
                { 0x2C, 99 }, { 0x2D, 110 }, { 0x2E, 111 }, { 0x5B, 125 }, { 0x5C, 126 }, { 0x5D, 127 },
                { 0x6A, 55 }, { 0x6B, 78 }, { 0x6D, 74 }, { 0x6E, 83 }, { 0x6F, 98 }, { 0x90, 69 }, { 0x91, 70 },
                { 0xA0, LeftShift }, { 0xA1, 54 }, { 0xA2, 29 }, { 0xA3, 97 }, { 0xA4, 56 }, { 0xA5, 100 },
                { 0xAD, 113 }, { 0xAE, 114 }, { 0xAF, 115 }, { 0xB0, 163 }, { 0xB1, 165 }, { 0xB2, 166 }, { 0xB3, 164 },
                { 0xBA, 39 }, { 0xBB, 13 }, { 0xBC, 51 }, { 0xBD, 12 }, { 0xBE, 52 }, { 0xBF, 53 }, { 0xC0, 41 },
                { 0xDB, 26 }, { 0xDC, 43 }, { 0xDD, 27 }, { 0xDE, 40 }, { 0xE2, 86 }
            };
            ushort[] letters = { 30, 48, 46, 32, 18, 33, 34, 35, 23, 36, 37, 38, 50, 49, 24, 25, 16, 19, 31, 20, 22, 47, 17, 45, 21, 44 };
            for (int i = 0; i < 26; i++) keys[(ushort)(0x41 + i)] = letters[i];
            for (int i = 1; i <= 9; i++) keys[(ushort)(0x30 + i)] = (ushort)(1 + i);
            keys[0x30] = 11;
            ushort[] numberPad = { 82, 79, 80, 81, 75, 76, 77, 71, 72, 73 };
            for (int i = 0; i < 10; i++) keys[(ushort)(0x60 + i)] = numberPad[i];
            for (int i = 0; i < 10; i++) keys[(ushort)(0x70 + i)] = (ushort)(59 + i);
            keys[0x7A] = 87;
            keys[0x7B] = 88;
            return keys;
        }

        private static Dictionary<char, (ushort, bool)> BuildCharacters()
        {
            Dictionary<char, (ushort, bool)> characters = new Dictionary<char, (ushort, bool)>
            {
                { ' ', (57, false) }, { '\n', (28, false) }, { '\t', (15, false) }, { '\b', (14, false) }
            };
            const string digits = "1234567890", shiftedDigits = "!@#$%^&*()";
            for (int i = 0; i < 10; i++)
            {
                characters[digits[i]] = ((ushort)(2 + i), false);
                characters[shiftedDigits[i]] = ((ushort)(2 + i), true);
            }
            const string punctuation = "-=[]\\;'`,./", shifted = "_+{}|:\"~<>?";
            ushort[] codes = { 12, 13, 26, 27, 43, 39, 40, 41, 51, 52, 53 };
            for (int i = 0; i < codes.Length; i++)
            {
                characters[punctuation[i]] = (codes[i], false);
                characters[shifted[i]] = (codes[i], true);
            }
            for (char c = 'a'; c <= 'z'; c++)
            {
                ushort code = BuildKeys()[(ushort)char.ToUpperInvariant(c)];
                characters[c] = (code, false);
                characters[char.ToUpperInvariant(c)] = (code, true);
            }
            return characters;
        }
    }
}
