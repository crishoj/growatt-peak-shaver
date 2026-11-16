#!/bin/bash
# Controlled AC-charge write test on Growatt SPH 10000TL3 BH-UP.
# Sets Battery First window 1 to cover "now" and enables AC charge (1092),
# logs battery/grid for a few minutes, then ALWAYS restores the original values.
set -u
P=${GROWATT_PORT:?set GROWATT_PORT to the RS485 adapter, e.g. /dev/serial/by-id/usb-FTDI_...-if00-port0}
MB="mbpoll -m rtu -b 9600 -P none -a 1 -0 -1 -o 2"
DURATION=${1:-300}

rd()  { $MB -t 4 -r "$1" -c "${2:-1}" $P 2>&1 | grep '^\['; }
wr()  { echo "WRITE $1 = $2"; $MB -t 4 -r "$1" $P "$2" 2>&1 | grep -iE 'written|error|exception|timeout' ; sleep 1; }
live() {
  $MB -t 3 -r 1009 -c 14 $P 2>&1 | awk -v t="$(date +%T)" '
    /^\[/ { gsub(/[\[\]:]/,"",$1); v[$1]=$2 }
    END {
      dis=(v[1009]*65536+v[1010])/10; chg=(v[1011]*65536+v[1012])/10
      imp=(v[1021]*65536+v[1022])/10
      printf "%s  SOC %s%%  charge %6.0f W  discharge %6.0f W  grid import %6.0f W\n", t, v[1014], chg, dis, imp
    }'
}

echo "== Original settings"
ORIG_1044=$(rd 1044 | awk '{print $2}')
ORIG_1092=$(rd 1092 | awk '{print $2}')
ORIG_1100=$(rd 1100 | awk '{print $2}')
ORIG_1101=$(rd 1101 | awk '{print $2}')
ORIG_1102=$(rd 1102 | awk '{print $2}')
echo "1044=$ORIG_1044 1092=$ORIG_1092 1100=$ORIG_1100 1101=$ORIG_1101 1102=$ORIG_1102"
if [ -z "$ORIG_1092" ] || [ -z "$ORIG_1100" ] || [ -z "$ORIG_1101" ]; then
  echo "Could not read originals — aborting without writing"; exit 1
fi

restore() {
  echo; echo "== Restoring original settings"
  wr 1092 "$ORIG_1092"
  wr 1100 "$ORIG_1100"
  wr 1101 "$ORIG_1101"
  wr 1102 "$ORIG_1102"
  echo "Read back:"; rd 1092; rd 1100 2; rd 1102
}
trap restore EXIT

echo; echo "== Baseline"; live; sleep 20; live

H=$(date +%H); M=$(date +%M)
START=$(( 10#$H * 256 + 10#$M ))          # hour*256 + minute
END=$(( 23 * 256 + 59 ))                   # 23:59
echo; echo "== Battery First window 1 -> $(date +%H:%M)-23:59, then AC charge on"
wr 1100 $START
wr 1101 $END
wr 1102 1
echo "-- window set, AC charge still off:"; live; sleep 30; live
wr 1092 1
echo "Read back:"; rd 1092; rd 1100 3

echo; echo "== Observing for $DURATION s"
END_T=$(( $(date +%s) + DURATION ))
while [ "$(date +%s)" -lt "$END_T" ]; do live; sleep 20; done
