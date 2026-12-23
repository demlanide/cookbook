#!/bin/sh
# open.sh <simulator> <language> <locale>: the app, in that language, from the dev server.
xcrun simctl terminate $1 com.dinnershelf.app 2>/dev/null
xcrun simctl launch $1 com.dinnershelf.app -AppleLanguages "($2)" -AppleLocale "$3" -EXDevMenuShowsAtLaunch NO -EXDevMenuShowFloatingActionButton NO -EXDevMenuIsOnboardingFinished YES >/dev/null
sleep 4; xcrun simctl openurl $1 "exp+dinner-shelf://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"; sleep 10
