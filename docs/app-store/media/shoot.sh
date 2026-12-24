#!/bin/sh
# shoot.sh <simulator> <open|folded|phone> <folder> <language>…: everything the pictures and the video need of each language.
# A Duo's hinge is set by hand before: all languages with the phone open, then all of them folded. phone: an ordinary iPhone.
cd "$(dirname "$0")"; N=$1; HOW=$2; O=$3; shift 3
W=$(python3 -c "import datetime as d; t=d.date.today(); print(t+d.timedelta(days=7-t.weekday()))")
for l in "$@"; do
  case $l in en) R=en_US;; es) R=es_MX;; pt-BR) R=pt_BR;; sv) R=sv_SE;; da) R=da_DK;; nb) R=nb_NO;; cs) R=cs_CZ;; uk) R=uk_UA;; ja) R=ja_JP;; ko) R=ko_KR;; zh-Hans) R=zh_CN;; zh-Hant) R=zh_TW;; *) R=${l}_$(echo $l | tr a-z A-Z);; esac
  python3 seed.py $N $l || exit 1
  sh open.sh $N $l $R
  if [ $HOW = open ]; then
    sh capture.sh $N 3 "$O/$l" x= recipe=recipe/salmon library= recipe=recipe/salmon x= cook="recipe/salmon/cook?step=2" x= plan="meals/plan?week=$W&collectionId=c1" x= groceries=groceries meals=meals have="search?pick=3"
    sh film.sh $N "$O/$l/tour.mov" >/dev/null 2>&1
  elif [ $HOW = phone ]; then
    xcrun simctl openurl $N "dinnershelf://"; sleep 2
    sh capture.sh $N 0 "$O/$l" library= recipe=recipe/salmon x= penne=recipe/penne x= recipe=recipe/salmon x= cook="recipe/salmon/cook?step=2" x= plan="meals/plan?week=$W&collectionId=c1" x= groceries=groceries meals=meals have="search?pick=3" x= quick="meals/quick?id=snack&lift=1"
    sh film.sh $N "$O/$l/tour.mov" 0 >/dev/null 2>&1
  else
    sh capture.sh $N 1 "$O/$l" x= c-recipe=recipe/salmon c-library= c-recipe=recipe/salmon x= c-groceries=groceries c-quick="meals/quick?id=snack&lift=1"
  fi
  rm -f "$O/$l/x.png"; echo "$l $HOW $(date +%T)"
done
