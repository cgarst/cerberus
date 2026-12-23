// Wake-on-LAN. Scripting's JavaScript has no UDP, so the embedded Python sends
// the packet. iOS refuses broadcasts to apps without Apple's multicast
// entitlement, so the one that works is addressed to the PC's own IP, which its
// network card keeps answering for while asleep (ARP offload).

import { Pc } from "./store"

export const SHORTCUT = "SendWOL"

export const isIPv4 = (host: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(host.trim())

export const SEND = `
import os, socket, sys

mac = bytes.fromhex(os.environ["WOL_MAC"].replace(":", "").replace("-", "").replace(".", "").strip())
packet = b"\\xff" * 6 + mac * 16

sent = 0
for target in os.environ["WOL_TARGETS"].split(","):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        try:
            for _ in range(3):
                s.sendto(packet, (target, 9))
            sent += 1
        except OSError as e:
            print(target, e)
sys.exit(0 if sent else 1)
`

const RESOLVE = `
import os, socket
print(socket.gethostbyname(os.environ["WOL_HOST"]))
`

/** The IPv4 address of a host name, or "" if it does not resolve. */
export async function resolveIp(host: string): Promise<string> {
  const result = await Python.run(RESOLVE, { env: { WOL_HOST: host.trim() } })
  const ip = result.output.trim()
  return result.exitCode === 0 && isIPv4(ip) ? ip : ""
}

async function runShortcut(mac: string) {
  const url =
    `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(SHORTCUT)}` +
    `&input=text&text=${encodeURIComponent(mac.trim().replace(/-/g, ":"))}` +
    `&x-success=${encodeURIComponent("scripting://")}`
  if (!(await Safari.openURL(url))) throw new Error(`Could not run the ${SHORTCUT} shortcut.`)
}

export async function wake(pc: Pc) {
  if (!/^[0-9a-f]{12}$/i.test(pc.pcMac.replace(/[:.\s-]/g, ""))) {
    throw new Error(`"${pc.pcMac}" is not a MAC address.`)
  }
  if (pc.useShortcut) return runShortcut(pc.pcMac)
  const ip = isIPv4(pc.pcHost) ? pc.pcHost.trim() : pc.wakeIp.trim() || pc.pcHost.trim()
  // The broadcast costs nothing where iOS allows it.
  const targets = [ip, pc.broadcastIp.trim()].filter(Boolean).join(",")
  const result = await Python.run(SEND, { env: { WOL_MAC: pc.pcMac, WOL_TARGETS: targets } })
  if (result.exitCode === 0) return
  await runShortcut(pc.pcMac)
}
