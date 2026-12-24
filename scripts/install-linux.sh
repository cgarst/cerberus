#!/usr/bin/env bash
# Installs the published Linux service for the current user. Publish it first (see DEVELOPMENT.md).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

install -D -m 755 "$ROOT/build/linux/CerberusService" "$HOME/.local/lib/cerberus/CerberusService"
install -D -m 644 "$ROOT/CerberusService.Linux/cerberus.service" "$HOME/.config/systemd/user/cerberus.service"
install -D -m 755 "$ROOT/CerberusService.Linux/gamescope-hdr-off.sh" "$HOME/.local/lib/cerberus/gamescope-hdr-off.sh"
install -D -m 644 "$ROOT/CerberusService.Linux/gamescope-session.conf" \
    "$HOME/.config/systemd/user/gamescope-session-plus@.service.d/cerberus.conf"
systemctl --user daemon-reload
# reenable also moves the link if the [Install] section has changed.
systemctl --user reenable cerberus.service

echo "Installed. Set a password if you have not:  ~/.local/lib/cerberus/CerberusService --set-password"
echo "Then start it:  systemctl --user restart cerberus"
echo "If other devices cannot connect, open TCP port 8090 in the firewall."
