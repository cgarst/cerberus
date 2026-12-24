using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace RoomAgent
{
    // Game controllers as the kernel lists them under /sys/class/input, whether on USB, a wireless
    // adapter or Bluetooth.
    internal sealed class LinuxControllerMonitor : IControllerMonitor
    {
        // Controllers already on when the service starts are not new.
        private HashSet<string> _known = new HashSet<string>(Connected());

        public IList<string> PollNewlyConnectedControllers()
        {
            IList<string> current = Connected();
            List<string> added = current.Where(id => !_known.Contains(id)).ToList();
            _known = new HashSet<string>(current);
            return added;
        }

        private static IList<string> Connected()
        {
            List<string> ids = new List<string>();
            foreach (string joystick in Directory.GetDirectories("/sys/class/input", "js*"))
            {
                try
                {
                    string path = new DirectoryInfo(joystick).ResolveLinkTarget(true)?.FullName;
                    // Steam makes virtual pads of its own, which are not a controller being turned on.
                    if (path == null || path.StartsWith("/sys/devices/virtual/input/", StringComparison.Ordinal)) continue;
                    // The serial number stays the same across reconnections; the path does not.
                    string serial = File.ReadAllText(Path.Combine(joystick, "device", "uniq")).Trim();
                    ids.Add(serial.Length > 0 ? serial : path);
                }
                catch (IOException)
                {
                    // Unplugged while being read.
                }
            }
            return ids;
        }
    }
}
