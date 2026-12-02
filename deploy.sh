#!/usr/bin/env bash
# Deploy this repo to the Pi running Home Assistant (Docker) + the touchscreen kiosk.
#
#   ./deploy.sh [host]             default host: growatt-pi (restarts HA only when backend files changed)
#   NO_RESTART=1 ./deploy.sh       copy + check only
#   FORCE_RESTART=1 ./deploy.sh    always restart HA even for frontend/tool-only changes
#
# Copies an explicit file list (never deletes anything on the Pi: .storage/, secrets.yaml, the database
# and UI-managed files stay untouched), validates the HA config, rolls back on failure, restarts HA only
# when needed (card-only changes reload Lovelace resources via optional `ha_token` in secrets.yaml),
# reloads the kiosk browser and prints the key states.
set -euo pipefail
HOST=${1:-growatt-pi}
cd "$(dirname "$0")"

# repo path -> path on the Pi (relative to the user's home)
FILES=(
  "homeassistant/compose.yaml:homeassistant/compose.yaml"
  "homeassistant/config/configuration.yaml:homeassistant/config/configuration.yaml"
  "homeassistant/config/kiosk.yaml:homeassistant/config/kiosk.yaml"
  "homeassistant/config/packages/growatt.yaml:homeassistant/config/packages/growatt.yaml"
  "homeassistant/config/packages/prices.yaml:homeassistant/config/packages/prices.yaml"
  "homeassistant/config/packages/battery_control.yaml:homeassistant/config/packages/battery_control.yaml"
  "homeassistant/config/packages/peak_shaving.yaml:homeassistant/config/packages/peak_shaving.yaml"
  "homeassistant/config/packages/savings.yaml:homeassistant/config/packages/savings.yaml"
  "homeassistant/config/www/battery-plan-card.js:homeassistant/config/www/battery-plan-card.js"
  "pi/bin/kiosk.sh:bin/kiosk.sh"
  "pi/labwc/autostart:.config/labwc/autostart"
  "pi/labwc/rc.xml:.config/labwc/rc.xml"
  "pi/kanshi/config:.config/kanshi/config"
  "tools/hastate.py:growatt-peak-shaver/tools/hastate.py"
  "tools/write_test.sh:growatt-peak-shaver/tools/write_test.sh"
  "tools/screenshot.sh:growatt-peak-shaver/tools/screenshot.sh"
  "pi/networkmanager/wifi-powersave-off.conf:growatt-peak-shaver/pi/networkmanager/wifi-powersave-off.conf"
  "pi/journald/persistent.conf:growatt-peak-shaver/pi/journald/persistent.conf"
  "pi/bin/net-watchdog.sh:growatt-peak-shaver/pi/bin/net-watchdog.sh"
  "pi/systemd/net-watchdog.service:growatt-peak-shaver/pi/systemd/net-watchdog.service"
  "pi/systemd/net-watchdog.timer:growatt-peak-shaver/pi/systemd/net-watchdog.timer"
)
REQUIRED_SECRETS=(growatt_serial_port kiosk_user_id support_contact)

# Cache-bust the dashboard card: the repo says ?v=dev, the Pi gets the file's content hash.
CARD_HASH=$(shasum homeassistant/config/www/battery-plan-card.js | cut -c1-8)

echo "== Checking secrets on $HOST"
for k in "${REQUIRED_SECRETS[@]}"; do
  ssh "$HOST" "sudo grep -q '^$k:' homeassistant/config/secrets.yaml" \
    || { echo "Missing '$k' in ~/homeassistant/config/secrets.yaml on $HOST (see secrets.yaml.example)"; exit 1; }
done

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
for f in "${FILES[@]}"; do
  src=${f%%:*}; dst=${f#*:}
  mkdir -p "$STAGE/$(dirname "$dst")"
  cp "$src" "$STAGE/$dst"
done
sed -i '' "s#battery-plan-card.js?v=dev#battery-plan-card.js?v=$CARD_HASH#" "$STAGE/homeassistant/config/configuration.yaml"

# Classify what actually changed on the Pi so frontend/tool-only deploys can skip restarting HA.
HASH_PY='import hashlib, pathlib, re, sys
root = pathlib.Path(sys.argv[1])
def digest(rels, norm_cfg=False):
    h = hashlib.sha256()
    for rel in rels:
        p = root / rel
        b = p.read_bytes() if p.exists() else b""
        if norm_cfg and rel.endswith("configuration.yaml"):
            b = re.sub(rb"battery-plan-card\.js\?v=[0-9a-zA-Z]+", b"battery-plan-card.js?v=dev", b)
        h.update(rel.encode() + b"\0" + b + b"\0")
    return h.hexdigest()[:16]
backend = digest([
    "homeassistant/compose.yaml",
    "homeassistant/config/configuration.yaml",
    "homeassistant/config/packages/growatt.yaml",
    "homeassistant/config/packages/prices.yaml",
    "homeassistant/config/packages/battery_control.yaml",
    "homeassistant/config/packages/peak_shaving.yaml",
    "homeassistant/config/packages/savings.yaml",
], norm_cfg=True)
card = digest(["homeassistant/config/www/battery-plan-card.js", "homeassistant/config/configuration.yaml"])
kiosk = digest(["homeassistant/config/kiosk.yaml"])
print(backend, card, kiosk)'

read -r LOCAL_BACKEND LOCAL_CARD LOCAL_KIOSK <<< "$(python3 -c "$HASH_PY" "$STAGE")"
read -r REMOTE_BACKEND REMOTE_CARD REMOTE_KIOSK <<< "$(printf '%s\n' "$HASH_PY" | ssh "$HOST" 'sudo python3 - "$HOME"')"
BACKEND_CHANGED=0; [ "$LOCAL_BACKEND" != "$REMOTE_BACKEND" ] && BACKEND_CHANGED=1
CARD_CHANGED=0;    [ "$LOCAL_CARD" != "$REMOTE_CARD" ]       && CARD_CHANGED=1
KIOSK_CHANGED=0;   [ "$LOCAL_KIOSK" != "$REMOTE_KIOSK" ]     && KIOSK_CHANGED=1

echo "== Backing up current files and copying"
BACKUP="deploy-backup-$(date +%Y%m%d-%H%M%S).tar"
DSTS=$(printf '%s\n' "${FILES[@]}" | cut -d: -f2 | tr '\n' ' ')
ssh "$HOST" "tar -cf /tmp/$BACKUP --ignore-failed-read $DSTS 2>/dev/null; echo backup: /tmp/$BACKUP"
tar -C "$STAGE" -cf - . | ssh "$HOST" "sudo tar -C ~ --no-same-owner -xf - && sudo chown -R \$USER: bin .config growatt-peak-shaver && chmod +x bin/kiosk.sh growatt-peak-shaver/tools/*.sh"

# System files (need root, live outside the home directory)
ssh "$HOST" 'cd growatt-peak-shaver/pi &&
  sudo install -m 644 networkmanager/wifi-powersave-off.conf /etc/NetworkManager/conf.d/ &&
  if ! cmp -s journald/persistent.conf /etc/systemd/journald.conf.d/50-persistent.conf; then
    sudo install -D -m 644 journald/persistent.conf /etc/systemd/journald.conf.d/50-persistent.conf &&
    sudo systemctl restart systemd-journald && echo "journal: now persistent"
  fi &&
  sudo install -m 755 bin/net-watchdog.sh /usr/local/bin/ &&
  sudo install -m 644 systemd/net-watchdog.service systemd/net-watchdog.timer /etc/systemd/system/ &&
  sudo systemctl daemon-reload && sudo systemctl enable --now net-watchdog.timer >/dev/null 2>&1'

echo "== Validating Home Assistant config"
if ! ssh "$HOST" "sudo docker exec homeassistant hass --script check_config -c /config > /tmp/check.log 2>&1 && ! grep -qiE 'invalid config|failed config' /tmp/check.log"; then
  echo "Config check FAILED — restoring backup"; ssh "$HOST" "cat /tmp/check.log; sudo tar -C ~ -xf /tmp/$BACKUP"; exit 1
fi
echo "config ok"

[ "${NO_RESTART:-}" = 1 ] && { echo "NO_RESTART=1 — done"; exit 0; }

RESTART_HA=0
RELOAD_KIOSK=0
if [ "${FORCE_RESTART:-}" = 1 ] || [ "$BACKEND_CHANGED" = 1 ]; then
  RESTART_HA=1
elif [ "$CARD_CHANGED" = 1 ]; then
  if ssh "$HOST" 'TOKEN=$(sudo awk -F": *" "/^ha_token:/{gsub(/[\"\x27 ]/, \"\", \$2); print \$2}" homeassistant/config/secrets.yaml)
    [ -n "$TOKEN" ] && curl -sf -X POST -H "Authorization: Bearer $TOKEN" http://localhost:8123/api/services/lovelace/reload_resources >/dev/null'; then
    echo "== Reloaded Lovelace resources (no HA restart)"
    RELOAD_KIOSK=1
  else
    echo "== Card changed and no valid ha_token in secrets.yaml — restarting HA"
    RESTART_HA=1
  fi
elif [ "$KIOSK_CHANGED" = 1 ]; then
  RELOAD_KIOSK=1
fi

if [ "$RESTART_HA" = 1 ]; then
  echo "== Restarting Home Assistant and the kiosk browser"
  ssh "$HOST" 'cd homeassistant && sudo docker-compose up -d >/dev/null 2>&1; sudo docker restart homeassistant >/dev/null
    for i in $(seq 1 60); do sleep 3; curl -sf -o /dev/null http://localhost:8123/manifest.json && break; done
    sleep 30; pkill -x chromium || true'
elif [ "$RELOAD_KIOSK" = 1 ]; then
  echo "== Reloading the kiosk browser (no HA restart)"
  ssh "$HOST" 'pkill -x chromium || true'
else
  echo "== No HA or dashboard files changed — skipped restart"
fi

echo "== Key states"
ssh "$HOST" 'sudo docker cp growatt-peak-shaver/tools/hastate.py homeassistant:/tmp/hastate.py >/dev/null &&
  sudo docker exec homeassistant python3 /tmp/hastate.py growatt_battery_soc battery_actual battery_desired battery_mode writes_today battery_plan'
