#!/usr/bin/env bash
# Lets the Cerberus service mark screens as unplugged, which is how it moves a running Game Mode
# to another screen. Run with sudo. To undo, delete the rule and restart the PC.
set -euo pipefail

if [ "$(id -u)" -ne 0 ] || [ -z "${SUDO_USER:-}" ]; then
    echo "Run with sudo from the account that runs Cerberus." >&2
    exit 1
fi
group="$(id -gn "$SUDO_USER")"
printf '# Added by Cerberus: lets its service move Game Mode between screens.\nACTION=="add|change", SUBSYSTEM=="drm", KERNEL=="card[0-9]*-*", RUN+="/usr/bin/chgrp %s /sys%%p/status", RUN+="/usr/bin/chmod g+w /sys%%p/status"\n' \
    "$group" > /etc/udev/rules.d/70-cerberus-screens.rules
udevadm control --reload
udevadm trigger --action=change --subsystem-match=drm --sysname-match='card*-*'
udevadm settle
ls -l /sys/class/drm/card*-*/status
