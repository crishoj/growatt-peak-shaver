#!/usr/bin/env bash
# Deploy this repo to the Pi running Home Assistant (Docker) + the touchscreen kiosk.
#
#   ./deploy.sh [host]          default host: growatt-pi
#   NO_RESTART=1 ./deploy.sh    copy + check only
#
# Copies an explicit file list (never deletes anything on the Pi: .storage/, secrets.yaml, the database
# and UI-managed files stay untouched), validates the HA config, rolls back on failure, restarts HA,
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

echo "== Backing up current files and copying"
BACKUP="deploy-backup-$(date +%Y%m%d-%H%M%S).tar"
DSTS=$(printf '%s\n' "${FILES[@]}" | cut -d: -f2 | tr '\n' ' ')
ssh "$HOST" "tar -cf /tmp/$BACKUP --ignore-failed-read $DSTS 2>/dev/null; echo backup: /tmp/$BACKUP"
tar -C "$STAGE" -cf - . | ssh "$HOST" "sudo tar -C ~ --no-same-owner -xf - && sudo chown -R \$USER: bin .config growatt-peak-shaver && chmod +x bin/kiosk.sh growatt-peak-shaver/tools/*.sh"

# System files (need root, live outside the home directory)
ssh "$HOST" "sudo install -m 644 growatt-peak-shaver/pi/networkmanager/wifi-powersave-off.conf /etc/NetworkManager/conf.d/"

echo "== Validating Home Assistant config"
if ! ssh "$HOST" "sudo docker exec homeassistant hass --script check_config -c /config > /tmp/check.log 2>&1 && ! grep -qiE 'invalid config|failed config' /tmp/check.log"; then
  echo "Config check FAILED — restoring backup"; ssh "$HOST" "cat /tmp/check.log; sudo tar -C ~ -xf /tmp/$BACKUP"; exit 1
fi
echo "config ok"

[ "${NO_RESTART:-}" = 1 ] && { echo "NO_RESTART=1 — done"; exit 0; }

echo "== Restarting Home Assistant and the kiosk browser"
ssh "$HOST" 'cd homeassistant && sudo docker-compose up -d >/dev/null 2>&1; sudo docker restart homeassistant >/dev/null
  for i in $(seq 1 60); do sleep 3; curl -sf -o /dev/null http://localhost:8123/manifest.json && break; done
  sleep 30; pkill -x chromium || true'

echo "== Key states"
ssh "$HOST" 'sudo docker cp growatt-peak-shaver/tools/hastate.py homeassistant:/tmp/hastate.py >/dev/null &&
  sudo docker exec homeassistant python3 /tmp/hastate.py growatt_battery_soc battery_actual battery_desired battery_mode writes_today battery_plan'
