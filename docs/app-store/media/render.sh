#!/bin/sh
# render.sh <folder with captures> <language>…: pictures (or, with VIDEO=1, previews) made on the Mac mini, brought back to docs/app-store/duo/,
# or with KIND=iphone, for an ordinary iPhone, to docs/app-store/iphone/.
# PLACE=1 KIND=iphone: the product page header and the search results picture instead.
cd "$(dirname "$0")"; CAP=$1; shift; KIND=${KIND:-duo}; OUT=out; [ $KIND = iphone ] && OUT=out-iphone
M=~/.claude/skills/mac-mini/scripts/mini; P=projects/dinnershelf-store
G=../../../node_modules/@expo-google-fonts
T=$(mktemp -d); mkdir -p $T/public/fonts $T/public/img $T/public/cap $T/strings
cp $G/bodoni-moda/400Regular*/*.ttf $G/playfair-display/400Regular*/*.ttf $G/jost/400Regular/*.ttf $G/jost/500Medium/*.ttf $T/public/fonts/
cp ../../../apps/web/public/img/*.jpg $T/public/img/
cp strings/*.json $T/strings/; cp -R remotion/src remotion/*.mjs $T/
for l in "$@"; do mkdir -p $T/public/cap/$l $T/raw/$l; cp "$CAP/$l"/*.png $T/public/cap/$l/; [ -n "$VIDEO" ] && cp "$CAP/$l/tour.mov" $T/raw/$l/; done
$M push $T/ $P; rm -rf $T
if [ -n "$VIDEO" ]; then
  J=$($M job start duo-preview "cd $P && KIND=$KIND node preview.mjs $*" | grep -oE 'duo-preview-[0-9-]+' | head -1); echo "$J"
  while $M job status $J | grep -q running; do sleep 5; done
  $M job status $J | tail -2; $M job log $J 8
elif [ -n "$PLACE" ]; then $M run "cd $P && node placements.mjs $*" || exit 1
else $M run "cd $P && KIND=$KIND ONLY=$ONLY node stills.mjs $*" || exit 1; fi
for l in "$@"; do mkdir -p ../$KIND/$l; $M pull $P/$OUT/$l/ ../$KIND/$l; done
