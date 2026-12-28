#!/usr/bin/env bash
# A Plasma desktop as a program inside Game Mode, sized to the screen gamescope gives it and
# resized when that changes. PC Setup installs it and adds it to Steam as a non-Steam game, with
# its game resolution set to Native. It runs Bazzite's steamos-nested-desktop; KWin draws such a desktop at 60 Hz.

# Game Mode's settings for its own apps break Plasma: with QT_QPA_PLATFORM=xcb the
# shell sees no screens and draws no wallpaper or panel. The input method and
# Steam overlay settings belong to Game Mode too.
unset QT_QPA_PLATFORM QT_IM_MODULE GTK_IM_MODULE LD_PRELOAD
# punktfunk also asks every X display named by a process carrying this about HDR. One of
# the nested KWin's never answers, and the connection times out.
unset GAMESCOPE_WAYLAND_DISPLAY
# Nor may Game Mode's HDR Vulkan layer load here: it can't hook a window of this desktop, and
# its error dialog is a GTK program that fails the same way, opening another without end.
unset PUNKTFUNK_GAMESCOPE_WSI VK_ADD_IMPLICIT_LAYER_PATH DXVK_HDR
export DISABLE_GAMESCOPE_WSI=1 ENABLE_GAMESCOPE_WSI=0
# Game Mode sets this to nothing, which leaves the desktop's portal unable to open links in a
# browser or show file dialogs.
unset XDG_DESKTOP_PORTAL_DIR

launcher="${CERBERUS_NESTED_LAUNCHER:-/usr/bin/steamos-nested-desktop}"

# punktfunk picks what to stream by process name, and any "kwin_wayland" outranks gamescope:
# it then takes this PC for a KDE desktop and the connection fails. So this desktop's KWin
# runs under another name. Elsewhere the stand-in starts KWin as usual.
shim="${XDG_RUNTIME_DIR:?}/cerberus/nested-bin"
mkdir -p "$shim"
ln -sfn /usr/bin/kwin_wayland "$shim/kwin_nested"
cat > "$shim/kwin_wayland" <<SHIM
#!/bin/sh
case "\$XDG_RUNTIME_DIR" in
    */nested_plasma) exec "$shim/kwin_nested" "\$@" ;;
esac
exec /usr/bin/kwin_wayland "\$@"
SHIM
chmod +x "$shim/kwin_wayland"

# This desktop has a private D-Bus with no systemd on it, which podman needs to start a
# container, as distrobox shortcuts do. So podman alone gets the login's bus.
cat > "$shim/podman" <<SHIM
#!/bin/sh
DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus" exec /usr/bin/podman "\$@"
SHIM
chmod +x "$shim/podman"
export PATH="$shim:$PATH"

# "width height" of the X screen this runs on.
screen_size() { xwininfo -root 2>/dev/null | awk '/Width:/ { w = $2 } /Height:/ { h = $2 } END { print w, h }'; }

read -r width height <<< "$(screen_size)"
if [ -n "${width:-}" ] && [ -n "${height:-}" ]; then
    export STEAMOS_NESTED_DESKTOP_WIDTH="$width" STEAMOS_NESTED_DESKTOP_HEIGHT="$height"
fi

# KWin resizes its desktop to fit its window, so keeping the window the screen's size is enough.
follow() {
    local window size fitted=""
    while sleep 1; do
        window="$(xwininfo -root -tree 2>/dev/null | awk '/"KDE Wayland Compositor/ { print $1; exit }')"
        size="$(screen_size)"
        [ -n "$window" ] && [ "$fitted" != "$window $size" ] || continue
        # shellcheck disable=SC2086 # The size is two arguments.
        xdotool windowmove "$window" 0 0 windowsize "$window" $size 2>/dev/null && fitted="$window $size"
    done
}
# The nested KWin doesn't notice losing the keyboard, so a key it never sees released stays
# held: Shift+Tab opening Steam's menu leaves Shift down, which tapping it doesn't always clear,
# and Tab repeating. So when gamescope moves the keyboard elsewhere, those are released here. It
# names the display with the keyboard on its first X server, as a string packed in a number.
# Releases sent straight to the window. xdotool can't do this: it drops the release of a key
# that the X server doesn't have down.
send_releases='
import ctypes, sys
x = ctypes.CDLL("libX11.so.6")
x.XOpenDisplay.restype = ctypes.c_void_p
x.XOpenDisplay.argtypes = [ctypes.c_char_p]
x.XSendEvent.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_long, ctypes.c_void_p]
x.XCloseDisplay.argtypes = [ctypes.c_void_p]
class Key(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int),
                ("display", ctypes.c_void_p), ("window", ctypes.c_ulong), ("root", ctypes.c_ulong),
                ("subwindow", ctypes.c_ulong), ("time", ctypes.c_ulong), ("x", ctypes.c_int),
                ("y", ctypes.c_int), ("x_root", ctypes.c_int), ("y_root", ctypes.c_int),
                ("state", ctypes.c_uint), ("keycode", ctypes.c_uint), ("same_screen", ctypes.c_int),
                ("pad", ctypes.c_char * 96)]
display = x.XOpenDisplay(None)
window = int(sys.argv[1], 16)
for keycode in (23, 50, 62, 37, 105, 64, 108):  # Tab, and both Shift, Control and Alt keys
    event = Key(type=3, display=display, window=window, keycode=keycode, same_screen=1)
    x.XSendEvent(display, window, 0, 2, ctypes.byref(event))
x.XCloseDisplay(display)
'
release_modifiers() {
    local line number window
    number="${DISPLAY#:}"
    number="${number%%.*}"
    while read -r line; do
        case "$line" in
            *"= $((58 + 256 * (48 + number))),"* | *"not found"* | *"no such atom"*) continue ;;
        esac
        window="$(xwininfo -root -tree 2>/dev/null | awk '/"KDE Wayland Compositor/ { print $1; exit }')"
        [ -n "$window" ] || continue
        python3 -I -c "$send_releases" "$window"
    done
}
xprop -display :0 -spy -root GAMESCOPE_KEYBOARD_FOCUS_DISPLAY > >(release_modifiers) 2>/dev/null &
keyboard_watcher=$!

follow &
follower=$!
trap 'kill "$follower" "$keyboard_watcher" 2>/dev/null' EXIT

status=0
"$launcher" || status=$?

# Some of Plasma's programs outlive it, and Steam keeps the title open, on a blank screen, until
# they are all gone. They are told apart by the runtime directory the launcher gave them.
leftovers() {
    local process
    for process in /proc/[0-9]*; do
        if grep -qzxF "XDG_RUNTIME_DIR=$XDG_RUNTIME_DIR/nested_plasma" "$process/environ" 2>/dev/null; then
            echo "${process#/proc/}"
        fi
    done
}
# shellcheck disable=SC2046 # One argument for each process.
kill $(leftovers) 2>/dev/null
for _ in 1 2 3 4 5; do
    [ -n "$(leftovers)" ] || break
    sleep 1
done
# shellcheck disable=SC2046
kill -9 $(leftovers) 2>/dev/null
exit "$status"
