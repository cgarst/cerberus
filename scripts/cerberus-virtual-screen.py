#!/usr/bin/env python3
"""Root helper: describes a virtual HDR screen on one unused graphics card port.

Started by systemd for each connection to /run/cerberus-virtual-screen.sock. It reads one line,
"WIDTH HEIGHT REFRESH", and answers "ok" or an error. The port is named on the command line when
the helper is installed, and the description is built here, so a caller chooses only the mode.
It does not connect the port: Cerberus does that through the port's status file.
"""
import glob
import math
import sys

# The largest pixel clock the basic timing block can hold, in units of 10 kHz.
BASIC_LIMIT = 0xFFFF


def timing(w, h, hz):
    """Reduced-blanking timing: pixel clock in 10 kHz, then the blanking."""
    vtotal = math.ceil(h / (1 - 460e-6 * hz)) + 1
    vblank = vtotal - h
    clock = round((w + 80) * vtotal * hz / 10000)
    return clock, 80, vblank, 8, 32, vblank - 14, 8          # h front, h sync, v front, v sync


def basic_descriptor(w, h, hz):
    clock, hblank, vblank, hfp, hs, vfp, vs = timing(w, h, hz)
    mm_w, mm_h = 600, min(4095, round(600 * h / w))
    return bytes([clock & 255, clock >> 8,
                  w & 255, hblank & 255, ((w >> 8) << 4) | (hblank >> 8),
                  h & 255, vblank & 255, ((h >> 8) << 4) | (vblank >> 8),
                  hfp, hs, ((vfp & 15) << 4) | (vs & 15), ((vfp >> 4) << 2) | (vs >> 4),
                  mm_w & 255, mm_h & 255, ((mm_w >> 8) << 4) | (mm_h >> 8), 0, 0, 0x1A])


def checksum(block):
    return block + bytes([(-sum(block)) & 255])


def chroma(points):
    v = [round(c * 1024) for point in points for c in point]
    low = lambda a: (a[0] & 3) << 6 | (a[1] & 3) << 4 | (a[2] & 3) << 2 | (a[3] & 3)
    return bytes([low(v[:4]), low(v[4:])] + [c >> 2 for c in v])


def hdr_extension():
    blocks = bytes([0xE3, 0x05, 0xC0, 0x00])                   # BT.2020 colorimetry
    blocks += bytes([0xE6, 0x06, 0x05, 0x01, 138, 96, 18])     # HDR: SDR and PQ, 1000 nits
    block = bytes([2, 3, 4 + len(blocks), 0]) + blocks
    return checksum(block.ljust(127, b"\0"))


def displayid_extension(w, h, hz):
    """A DisplayID block, for modes past the basic descriptor's pixel clock."""
    clock, hblank, vblank, hfp, hs, vfp, vs = timing(w, h, hz)
    le = lambda value: bytes([value & 255, value >> 8])
    data = (clock - 1).to_bytes(3, "little") + bytes([0x80])   # preferred
    data += le(w - 1) + le(hblank - 1) + le((hfp - 1) | 0x8000) + le(hs - 1)
    data += le(h - 1) + le(vblank - 1) + le(vfp - 1) + le(vs - 1)
    section = bytes([0x13, 3 + len(data), 0, 0, 0x03, 0, len(data)]) + data
    section = checksum(section)
    return checksum((bytes([0x70]) + section).ljust(127, b"\0"))


def edid(w, h, hz):
    name = "PF %dx%d" % (w, h)
    extensions = [hdr_extension()]
    basic_hz = hz
    if timing(w, h, hz)[0] > BASIC_LIMIT:
        extensions.append(displayid_extension(w, h, hz))
        while basic_hz > 24 and timing(w, h, basic_hz)[0] > BASIC_LIMIT:
            basic_hz -= 1

    maker = (3 << 10) | (2 << 5) | 18                          # "CBR"
    base = bytes([0, 255, 255, 255, 255, 255, 255, 0, maker >> 8, maker & 255,
                  hz & 255, 0, w & 255, w >> 8, h & 255, h >> 8,   # a distinct product and serial
                  1, 36, 1, 4, 0xB5, 60, 28, 120, 0x22])       # 10-bit DisplayPort input
    base += chroma([(0.680, 0.320), (0.265, 0.690), (0.150, 0.060), (0.3127, 0.3290)])
    base += bytes(3) + bytes([1, 1] * 8)
    base += basic_descriptor(w, h, basic_hz)
    base += bytes([0, 0, 0, 0xFC, 0]) + (name + "\n").encode().ljust(13, b" ")[:13]
    max_khz = min(255, math.ceil(timing(w, h, hz)[0] * 10 / (w + 80)) + 5)
    max_clock = min(255, math.ceil(timing(w, h, hz)[0] / 1000) + 1)
    base += bytes([0, 0, 0, 0xFD, 0, min(48, hz), hz, 30, max_khz, max_clock, 1, 10]) + b" " * 6
    base += bytes([0, 0, 0, 0x10]) + bytes(14)
    base += bytes([len(extensions)])
    return checksum(base) + b"".join(extensions)


def parse(line):
    fields = line.split()
    if len(fields) != 3 or not all(f.isascii() and f.isdigit() and len(f) <= 5 for f in fields):
        raise ValueError("expected WIDTH HEIGHT REFRESH")
    w, h, hz = map(int, fields)
    # 4095 is the most the basic timing block can hold.
    if not (640 <= w <= 4095 and 360 <= h <= 4095 and 24 <= hz <= 240):
        raise ValueError("mode out of range")
    return w, h, hz


def load(connector, data):
    with open(glob.glob("/sys/class/drm/card*-%s/status" % connector)[0]) as status:
        state = status.read().strip()
    targets = sorted(glob.glob("/sys/kernel/debug/dri/*/%s/edid_override" % connector))
    if not targets:
        raise ValueError("no such port")
    # A port in use by a real monitor is left alone.
    if state == "connected":
        with open(targets[0], "rb") as current:
            if current.read()[8:10] != bytes([0x0C, 0x52]):    # not one of ours
                raise ValueError("a monitor is plugged into " + connector)
    with open(targets[0], "wb", buffering=0) as override:
        override.write(data)


if __name__ == "__main__":
    try:
        load(sys.argv[1], edid(*parse(sys.stdin.readline(64))))
        print("ok")
    except Exception as error:
        print("error: %s" % error)
