#!/usr/bin/env bash
# Plan measurement M3: per-trip numbers in training's full world (the input test's env). BATCH=1 or 2, 6 processes at most.
cd "$(dirname "$0")/../../.."
export TRAFFIC=30 TRAMS_TRAIN=6 ALL_TRAFFIC=1 WARMUP=30 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 SMOOTH=0 PEDAL=0 PACE=0 LANE=0.04 FAR=0
C=data-raw/champions A=research/driving/arms B=public/brains O=research/driving/plan/out
t() { SETS=$1 FRESH_N=96 npx tsx research/driving/plan/trips.ts $2 $3 2>&1 | grep -v "npm notice"; }
if [ "${BATCH:-1}" = 1 ]; then
( t val,fresh $C/g288-46of48.json g288 ) > $O/m3-p1.txt &
( t val,fresh $A/in17-s801.json in17-s801 ) > $O/m3-p2.txt &
( t val,fresh $A/in17-s802.json in17-s802 ) > $O/m3-p3.txt &
( t val,fresh $A/in27-s801.rescored.json in27-s801 ) > $O/m3-p4.txt &
( t val $B/milano.json g24; t val $B/latest.json g318; t val $B/run-best.json g264 ) > $O/m3-p5.txt &
( MIN=10 SEEDS=21,22,23,24,25,26,27,28 npx tsx research/driving/plan/view.ts $C/g288-46of48.json $A/in27-s801.rescored.json 2>&1 | grep -v "npm notice" ) > $O/jump-timing.txt &
else
( t val $C/g36-48of48.json g36; t val $C/g16-47of48.json g16; t val $C/g3-46of48.json g3 ) > $O/m3-p6.txt &
( t val $C/g652-44of48.json g652; t val $C/g20-44of48.json g20; t val $C/g624-42of48.json g624 ) > $O/m3-p7.txt &
( t val $C/g728-42of48.json g728; t val $B/g509.json g509 ) > $O/m3-p8.txt &
( t val $C/g288-46of48.json g288; t val $B/milano.json g24 ) > $O/m3-p9.txt &
( MIN=10 SEEDS=21,22,23,24,25,26,27,28 npx tsx research/driving/plan/view.ts $C/g288-46of48.json $A/in27-s801.rescored.json 2>&1 | grep -v "npm notice" ) > $O/seen.txt &
( npx tsx research/driving/plan/coverage.ts 2>&1 | grep -v "npm notice" ) > $O/coverage.txt &
fi
wait
echo done
