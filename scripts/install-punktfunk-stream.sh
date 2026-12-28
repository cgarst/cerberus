#!/usr/bin/env bash
# Streams a running Game Mode through punktfunk, in HDR and at the client's resolution, without
# restarting it. Run as yourself, not with sudo; it asks for sudo for the root helper.
# Needs install-linux.sh and allow-screen-moves.sh, and punktfunk with punktfunk-gamescope.
# The one argument is an unused DisplayPort for the virtual screen (default DP-1).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
connector="${1:-DP-1}"
config="$HOME/.config/cerberus/config.json"

[ "$(id -u)" -ne 0 ] || { echo "Run without sudo." >&2; exit 1; }
[[ "$connector" =~ ^DP-[0-9]+$ ]] || { echo "Name a DisplayPort, such as DP-1." >&2; exit 1; }
status=(/sys/class/drm/card*-"$connector"/status)
[ -e "${status[0]}" ] || { echo "There is no $connector." >&2; exit 1; }
[ -x /usr/bin/punktfunk-gamescope ] || { echo "Install punktfunk-gamescope first." >&2; exit 1; }
[ -w "${status[0]}" ] || { echo "Run first: sudo $ROOT/scripts/allow-screen-moves.sh" >&2; exit 1; }
[ -f "$config" ] || { echo "Run Cerberus once first." >&2; exit 1; }

# The root helper, started by systemd for each request on a socket only this user can open.
sudo install -D -m 755 "$ROOT/scripts/cerberus-virtual-screen.py" /usr/local/libexec/cerberus-virtual-screen
printf '[Socket]\nListenStream=/run/cerberus-virtual-screen.sock\nSocketUser=%s\nSocketMode=0600\nAccept=yes\n\n[Install]\nWantedBy=sockets.target\n' \
    "$USER" | sudo tee /etc/systemd/system/cerberus-virtual-screen.socket >/dev/null
printf '[Service]\nExecStart=/usr/bin/python3 -I /usr/local/libexec/cerberus-virtual-screen %s\nStandardInput=socket\nStandardOutput=socket\nStandardError=journal\n' \
    "$connector" | sudo tee /etc/systemd/system/cerberus-virtual-screen@.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable cerberus-virtual-screen.socket
sudo systemctl restart cerberus-virtual-screen.socket

# Game Mode in punktfunk's gamescope, which can be captured in HDR. PC Setup switches between it
# and the system's.
session="$HOME/.config/gamescope-session-plus"
install -D -m 755 "$ROOT/scripts/punktfunk-gamescope-wrapper.sh" "$session/punktfunk-gamescope-wrapper"
install -D -m 644 "$ROOT/scripts/punktfunk-gamescope-session.sh" "$session/sessions.d/ogui-steam"

# Attach mode would stream in SDR.
[ ! -f "$HOME/.config/punktfunk/host.env" ] || sed -i '/^PUNKTFUNK_GAMESCOPE_ATTACH=/d' "$HOME/.config/punktfunk/host.env"

hooks="$HOME/.config/punktfunk/hooks.json"
service="$HOME/.local/lib/cerberus/CerberusService"
if [ ! -e "$hooks" ]; then
    mkdir -p "$(dirname "$hooks")"
    printf '{"hooks": [\n  {"on": "stream.started", "run": "%s --stream-started"},\n  {"on": "stream.stopped", "run": "%s --stream-stopped"}\n]}\n' \
        "$service" "$service" > "$hooks"
elif ! grep -qF -- --stream-started "$hooks"; then
    echo "Add to $hooks: on stream.started run \"$service --stream-started\", and on stream.stopped \"$service --stream-stopped\"."
fi

python3 -I - "$config" "$connector" <<'PYTHON'
import json, sys
path, connector = sys.argv[1:]
with open(path, encoding="utf-8-sig") as f:
    config = json.load(f)
key = next((k for k in config if k.lower() == "integrations"), "Integrations")
config[key] = config.get(key) or {}
config[key].setdefault("gameMode", {})["streamScreen"] = connector
with open(path, "w", encoding="utf-8") as f:
    json.dump(config, f, indent=2)
PYTHON

systemctl --user restart cerberus punktfunk-host
echo "Installed. Restart Game Mode once, when no game is running, if it is running now."
