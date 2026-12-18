#!/usr/bin/env bash
# A spot's aerial check sheet: tools/world/aerial-check.sh <name> <x> <z> [zoom=20] [out dir=review/marks/aerial]
# (the aerial from the cache or Google, our marks and plan at its scale, the three side by side)
set -e
name=$1; x=$2; z=$3; zoom=${4:-20}; out=${5:-review/marks/aerial}
mkdir -p "$out"
j=$(node tools/world/google-look.mjs aerial "$name" "$x" "$z" "$zoom")
file=$(echo "$j" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).file))")
mpp=$(echo "$j" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).mpp))")
half=$(echo "$j" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).half))")
PX=$mpp PLAN_DIR="$out" node node_modules/tsx/dist/cli.mjs tools/world/check-marks.ts --plan "$name-plan" "$x" "$z" "$half" > /dev/null
MARKS_ONLY=1 PX=$mpp PLAN_DIR="$out" node node_modules/tsx/dist/cli.mjs tools/world/check-marks.ts --plan "$name-marks" "$x" "$z" "$half" > /dev/null
python -P -E tools/world/aerial-sheet.py "$file" "$out/$name-marks.png" "$out/$name-plan.png" "$out/$name-sheet.jpg" "$name ($x, $z)"
rm -f "$out/$name-marks.png"
echo "$out/$name-sheet.jpg $(echo "$j" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify(JSON.parse(s).requests)))")"
