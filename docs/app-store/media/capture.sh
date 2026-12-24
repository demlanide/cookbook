#!/bin/sh
# capture.sh <simulator> <display: 1 outer, 3 inner, 0 an ordinary iPhone> <folder> name=route…: one still a route, straight from the app.
N=$1; D=$2; O=$3; shift 3; [ $D = 0 ] && D=; mkdir -p "$O"
for p in "$@"; do xcrun simctl openurl $N "dinnershelf://${p#*=}"; sleep 4; xcrun simctl io $N screenshot ${D:+--display $D} "$O/${p%%=*}.png" >/dev/null 2>&1; done
