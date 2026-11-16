#!/bin/sh
# Touchscreen kiosk: wait for Home Assistant, then show the "Strøm" dashboard filling the screen.
# Started from ~/.config/labwc/autostart via lwrespawn (restarts it if Chromium exits).
URL="http://localhost:8123/dashboard-strom/nu"
SCREEN_W=800
SCREEN_H=480

# HA needs 1–2 minutes after boot; opening the page earlier leaves an error page on screen.
until curl -sf -o /dev/null --max-time 5 http://localhost:8123/manifest.json; do
  sleep 5
done

# Forget Chromium's saved window size/position — it would otherwise be restored over the flags below.
python3 -I - "$HOME/.config/chromium/Default/Preferences" <<'EOF' 2>/dev/null || true
import json, sys
p = sys.argv[1]
d = json.load(open(p))
for k in ("window_placement", "app_window_placement"):
    d.get("browser", {}).pop(k, None)
json.dump(d, open(p, "w"))
EOF

# Why not fullscreen: on this labwc (0.20) neither --kiosk, --start-fullscreen, a window rule nor external
# requests (wlrctl) reliably made the window fullscreen. App mode (no tabs/address bar) + a window exactly
# the size of the screen at 0,0 + no decorations (rc.xml rule) looks the same and is deterministic.
# --force-dark-mode: the page sees prefers-color-scheme: dark, so HA's default theme renders dark
# (on this screen only — other browsers keep following their own setting).
exec /usr/bin/chromium \
  --app="$URL" \
  --window-position=0,0 \
  --window-size="$SCREEN_W,$SCREEN_H" \
  --force-dark-mode \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --password-store=basic \
  --disable-session-crashed-bubble \
  --disable-features=Translate \
  --ozone-platform=wayland
