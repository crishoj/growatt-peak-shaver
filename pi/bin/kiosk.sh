#!/bin/sh
# Touchscreen kiosk: wait for Home Assistant, then show the "Strøm" dashboard full-screen.
# --force-dark-mode makes the page see prefers-color-scheme: dark, so HA's default theme renders dark
# (on this screen only — other browsers keep following their own setting).
# Started from ~/.config/labwc/autostart via lwrespawn (restarts it if Chromium exits).
URL="http://localhost:8123/dashboard-strom/nu"

# HA needs 1–2 minutes after boot; opening the page earlier leaves an error page on screen.
until curl -sf -o /dev/null --max-time 5 http://localhost:8123/manifest.json; do
  sleep 5
done

/usr/bin/chromium \
  --kiosk \
  --force-dark-mode \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --password-store=basic \
  --disable-session-crashed-bubble \
  --disable-features=Translate \
  --ozone-platform=wayland \
  "$URL" &
PID=$!

# Chromium sometimes restores its saved window size instead of honouring --kiosk, occasionally *after*
# the window first appears. labwc treats a fullscreen request as a toggle, so only ask while the window
# is NOT fullscreen, and check again a few times while the page settles.
for _ in $(seq 1 30); do
  wlrctl toplevel find app_id:chromium 2>/dev/null && break
  sleep 1
done
for delay in 2 3 5 10 20; do
  sleep "$delay"
  wlrctl toplevel find app_id:chromium state:fullscreen 2>/dev/null \
    || wlrctl toplevel fullscreen app_id:chromium 2>/dev/null || true
done

wait $PID
