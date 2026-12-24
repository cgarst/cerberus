#!/usr/bin/env bash
# Runs as Game Mode stops. Gamescope's HDR colour settings stay on the graphics card after it
# exits and wash out the desktop, so turn HDR off while it can still undo them. This does not
# change Steam's own HDR setting, which comes back the next time Game Mode starts.
for socket in /tmp/.X11-unix/X*; do
    display=":${socket##*X}"
    # Only gamescope sets this on an X server. Other GAMESCOPE_ properties can be left on the desktop.
    if DISPLAY="$display" timeout 2 xprop -root GAMESCOPE_XWAYLAND_SERVER_ID 2>/dev/null | grep -q "^GAMESCOPE_XWAYLAND_SERVER_ID("; then
        DISPLAY="$display" timeout 2 xprop -root -f GAMESCOPE_DISPLAY_HDR_ENABLED 32c -set GAMESCOPE_DISPLAY_HDR_ENABLED 0
        echo "Turned HDR off on $display"
    fi
done
# Give gamescope a moment to apply it before it is stopped.
sleep 2
