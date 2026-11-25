#!/usr/bin/env bash
# Network watchdog, run every minute by net-watchdog.timer.
# The Pi has dropped off WiFi and not come back on its own (2026-11-25: 5 h 40 min, until a power cycle).
#   gateway unreachable  5 min -> restart WiFi (again at 10 min)
#   gateway unreachable 15 min -> reboot, but only after 1 h uptime, so a dead router can't cause a reboot loop
# Only the local gateway is checked: an ISP outage is not something a reboot fixes.
set -u
STATE=/run/net-watchdog.fails   # tmpfs: the counter starts over after a reboot
BOUNCE_AT="5 10"
REBOOT_AFTER=15
MIN_UPTIME=3600

gw=$(ip -4 route show default | awk '{print $3; exit}')
if [ -n "$gw" ] && ping -c 3 -W 2 -q "$gw" >/dev/null 2>&1; then
  [ -s "$STATE" ] && echo "gateway $gw reachable again after $(cat "$STATE") failed check(s)"
  rm -f "$STATE"
  exit 0
fi

fails=$(( $(cat "$STATE" 2>/dev/null || echo 0) + 1 ))
echo "$fails" > "$STATE"
echo "gateway ${gw:-(no default route)} unreachable, check $fails"

if [[ " $BOUNCE_AT " == *" $fails "* ]]; then
  echo "restarting WiFi"
  nmcli radio wifi off; sleep 5; nmcli radio wifi on
elif [ "$fails" -ge "$REBOOT_AFTER" ]; then
  up=$(cut -d. -f1 /proc/uptime)
  if [ "$up" -ge "$MIN_UPTIME" ]; then
    echo "rebooting"
    systemctl reboot
  else
    echo "not rebooting: uptime ${up}s < ${MIN_UPTIME}s"
  fi
fi
