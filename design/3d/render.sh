#!/bin/bash
# Все картинки шкафа. Нужны: python 3.13 c пакетом bpy, serif800.ttf (Noto Serif SC, wght 800). PY=python, OUT=папка для PNG.
set -e; cd "$(dirname "$0")"
hsk="#B3150F,#7E0D0B,#2A0605,#7A1020,#5A0D0B"; en="#1B55B8,#0E2F69,#06122B,#12306E,#0A1F4A"; hist="#0F7A55,#084732,#031B13,#0A4A38,#062E22"; soc="#6A3199,#3B1A5B,#160824,#42206B,#291243"
for l in calm happy oops; do LOOK=$l $PY sprite.py -- $OUT/luna-$l.png 48 .52; done
for c in hsk en hist soc; do for k in done due new; do COL=${!c} KIND=$k $PY drawer.py -- $OUT/drawer-$c-$k.png 32 .7; done; done
home() { COL=${!1} $PY home.py -- $OUT/room-$1.png 48 .667; COL=${!1} DONE=1 LOOK=happy $PY home.py -- $OUT/room-$1-done.png 48 .667; }
home hsk
LB="A B C D E F G H I J K L M N O P" CARD=Hi home en
LB="862 988 1147 1240 1380 1480 1547 1613 1709 1812 1861 1905 1917 1945 1961 1991" TX=.62 CTX=1.3 CARD=988 home hist
LB="А Б В Г Д Е Ж З И К Л М Н О П Р" CARD=Мы home soc
echo ALLDONE
