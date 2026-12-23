#!/bin/sh
# film.sh <simulator> <file.mov>: the app going through its tour on the open screen.
# The tour starts 1.5 s after the link; the link is opened once the recorder says it is recording.
rm -f "$2" "$2.log"; xcrun simctl openurl $1 "dinnershelf://"; sleep 2
xcrun simctl io $1 recordVideo --display 3 --codec h264 --force "$2" 2>"$2.log" & P=$!
until grep -q "Recording started" "$2.log"; do sleep 0.1; done
xcrun simctl openurl $1 "dinnershelf://?tour=1"; sleep 28.2
kill -INT $P; wait $P; rm -f "$2.log"
