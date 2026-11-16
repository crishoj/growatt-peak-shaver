#!/bin/sh
# Capture the touchscreen without leaving it on: if the display was asleep (swayidle turned it off),
# wake it just for the capture and put it back to sleep. swayidle doesn't notice wlopm, so a display
# left on by a screenshot would otherwise stay on until someone touches it.
#   tools/screenshot.sh [/tmp/screen.png]
OUT=${1:-/tmp/screen.png}
export XDG_RUNTIME_DIR=/run/user/$(id -u) WAYLAND_DISPLAY=wayland-0
WAS=$(wlopm | awk '{print $2}')
[ "$WAS" = off ] && { wlopm --on '*'; sleep 2; }
grim "$OUT"
[ "$WAS" = off ] && wlopm --off '*'
echo "$OUT"
