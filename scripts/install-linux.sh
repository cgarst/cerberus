#!/usr/bin/env bash
# Installs the published Linux service for the current user. Publish it first (see DEVELOPMENT.md).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

install -D -m 755 "$ROOT/build/linux/CerberusService" "$HOME/.local/lib/cerberus/CerberusService"
install -D -m 644 "$ROOT/CerberusService.Linux/cerberus.service" "$HOME/.config/systemd/user/cerberus.service"
install -D -m 644 "$ROOT/CerberusService.Linux/gamescope-session.conf" \
    "$HOME/.config/systemd/user/gamescope-session-plus@.service.d/cerberus.conf"
# Frame rates reach the service through MangoHud's log. Its settings are only written if there
# are none, so that yours are never changed.
mangohud_conf="$HOME/.config/MangoHud/MangoHud.conf"
logs="$HOME/.local/share/cerberus/mangohud"
mkdir -p "$logs"
if [ ! -e "$mangohud_conf" ]; then
    mkdir -p "$(dirname "$mangohud_conf")"
    printf '# Added by Cerberus, which reads frame rates from the log.\nautostart_log=1\nlog_interval=500\noutput_folder=%s\n' "$logs" > "$mangohud_conf"
elif ! grep -qF "output_folder=$logs" "$mangohud_conf"; then
    echo "To show frame rates, add to $mangohud_conf: autostart_log=1, log_interval=500, output_folder=$logs"
fi
systemctl --user daemon-reload
# reenable also moves the link if the [Install] section has changed.
systemctl --user reenable cerberus.service

if [ ! -e /etc/udev/rules.d/70-cerberus-screens.rules ]; then
    echo "To keep games running when Game Mode changes screen:  sudo $ROOT/scripts/allow-screen-moves.sh"
fi

echo "Installed. Set a password if you have not:  ~/.local/lib/cerberus/CerberusService --set-password"
echo "Then start it:  systemctl --user restart cerberus"
echo "If other devices cannot connect, open TCP port 8090 in the firewall."
