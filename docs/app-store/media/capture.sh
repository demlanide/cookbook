#!/bin/sh
# capture.sh <simulator> <display: 1 outer, 3 inner> <folder> name=route…: one still a route, straight from the app.
N=$1; D=$2; O=$3; shift 3; mkdir -p "$O"
for p in "$@"; do xcrun simctl openurl $N "dinnershelf://${p#*=}"; sleep 3; xcrun simctl io $N screenshot --display $D "$O/${p%%=*}.png" >/dev/null 2>&1; done
