using System;
using System.Collections.Generic;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace RoomAgent
{
    public static class WakeOnLanSender
    {
        public static byte[] BuildPacket(string macAddress)
        {
            string hex = (macAddress ?? "").Replace(":", "").Replace("-", "").Trim();
            if (hex.Length != 12)
            {
                throw new FormatException("\"" + macAddress + "\" is not a MAC address.");
            }
            byte[] mac = Convert.FromHexString(hex);
            byte[] packet = new byte[102];
            for (int i = 0; i < 6; i++) packet[i] = 0xFF;
            for (int i = 0; i < 16; i++) Array.Copy(mac, 0, packet, 6 + i * 6, 6);
            return packet;
        }

        // macAddresses may hold several, comma separated.
        public static void Send(string macAddresses)
        {
            List<byte[]> packets = new List<byte[]>();
            foreach (string mac in (macAddresses ?? "").Split(new[] { ',', ';', ' ' }, StringSplitOptions.RemoveEmptyEntries))
            {
                packets.Add(BuildPacket(mac));
            }
            if (packets.Count == 0)
            {
                throw new InvalidOperationException("The TV has no MAC address, so it cannot be woken. Pair it again or enter one in Setup.");
            }

            // A PC with virtual adapters sends a plain broadcast out of only one of them,
            // so send from every interface's own address.
            foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType == NetworkInterfaceType.Loopback)
                {
                    continue;
                }
                foreach (UnicastIPAddressInformation address in nic.GetIPProperties().UnicastAddresses)
                {
                    if (address.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    try
                    {
                        using (UdpClient udp = new UdpClient(new IPEndPoint(address.Address, 0)))
                        {
                            udp.EnableBroadcast = true;
                            byte[] local = address.Address.GetAddressBytes();
                            byte[] mask = address.IPv4Mask.GetAddressBytes();
                            for (int i = 0; i < 4; i++) local[i] |= (byte)~mask[i];
                            foreach (byte[] packet in packets)
                            {
                                udp.Send(packet, packet.Length, new IPEndPoint(IPAddress.Broadcast, 9));
                                udp.Send(packet, packet.Length, new IPEndPoint(new IPAddress(local), 9));
                            }
                        }
                    }
                    catch (SocketException)
                    {
                        // Some adapters cannot broadcast; the others still can.
                    }
                }
            }
        }
    }
}
