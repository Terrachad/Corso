#!/usr/bin/env bash
# Plan measurement M5: g288's robustness (ray scale 0.9 / 1.1, traffic 15 / 45 within 260 m) and the scripted good driver,
# on the same 96 fresh trips as M3 (training's full world otherwise), 5 processes.
cd "$(dirname "$0")/../../.."
export TRAFFIC=30 TRAMS_TRAIN=6 ALL_TRAFFIC=1 WARMUP=30 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 SMOOTH=0 PEDAL=0 PACE=0 LANE=0.04 FAR=0
G=data-raw/champions/g288-46of48.json O=research/driving/plan/out
t() { SETS=fresh FRESH_N=96 npx tsx research/driving/plan/trips.ts $G $1 2>&1 | grep -v "npm notice"; }
( RAY_SCALE=0.9 t g288-ray09 ) > $O/m5-ray09.txt &
( RAY_SCALE=1.1 t g288-ray11 ) > $O/m5-ray11.txt &
( TRAFFIC=15 t g288-cars15 ) > $O/m5-cars15.txt &
( TRAFFIC=45 t g288-cars45 ) > $O/m5-cars45.txt &
( REF=1 t refdriver ) > $O/m5-ref.txt &
wait
echo done
