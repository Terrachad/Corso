#!/usr/bin/env bash
# Night run: 1,400 generations of the 17·24·2 network on the final model (route radar, tight-corner curriculum:
# half the trips include a bend under 6 m; successive halving and 10 Hz distant traffic keep it ~20 s a generation),
# then the incident study, three soaks and a rebuild of dist/ (the share link serves dist/).
#
# Start:   bash tools/overnight.sh            (from portfolio-projects/milano-drive)
# Resume:  same command. The best network is saved in public/brains/milano.json each time validation improves,
#          so after an interruption (power cut) it carries on from there with a fresh generation count.
cd "$(dirname "$0")/.."
FLAG="$(pwd)/.training"
touch "$FLAG"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/keep-awake.ps1 -Flag "$(cygpath -w "$FLAG")" &
[ -f train-log.txt ] && mv train-log.txt "data-raw/train-log-$(date +%m%d-%H%M).txt"
cp public/brains/milano.json "data-raw/champions/night-start-$(date +%m%d-%H%M).json"
echo "start $(date)" > overnight-report.txt
RUN_NAME="${RUN_NAME:-Corridor sense}" RUN_NOTE="${RUN_NOTE:-Two new inputs: the nearest car anywhere in the path ahead, lined up with the lane or not, and how fast it is closing. Divided roads keep right (Cadorna); trams take their own track, leave a car that stands in their way room, and cars clear tracks they stand on; crashes cost 150, stuck trips 80, close calls 8 a second.}" SEED_NEW_INPUTS=1 NEW_INPUTS=17,18 NEW_INPUT_SCALE=${NEW_INPUT_SCALE:-0.4} RISK=${RISK:-8} STALL=${STALL:-80} CRASH=${CRASH:-150} TRAMS_TRAIN=6 TIGHT=0.5 TRAFFIC=${TRAFFIC:-45} TRIPS=${TRIPS:-8} GEN0=124 SIGMA_MIN=0.035 npx tsx tools/train-par.ts ${GENS:-150} ${POP:-320} ${SEED:-6042} > train-log.txt 2>&1
echo "training finished $(date)" >> overnight-report.txt
grep -E "baseline|validation" train-log.txt | tail -3 >> overnight-report.txt
echo '--- incident study, as the app runs today (no trams)' >> overnight-report.txt
npx tsx tools/audit/incidents.ts 30 1,2,3,4,5,6 >> overnight-report.txt 2>&1
echo '--- incident study with trams (TRAMS=10)' >> overnight-report.txt
TRAMS=10 npx tsx tools/audit/incidents.ts 30 7,8,9,10,11,12 >> overnight-report.txt 2>&1
for s in 1 2 3; do TRAMS=10 npx tsx tools/soak.ts 30 $s >> overnight-report.txt 2>&1; done
# Model card: training curves of every run + fresh measurements of the network now live
npx tsx tools/stats/training-history.ts >> overnight-report.txt 2>&1
npx tsx tools/stats/model-card.ts >> overnight-report.txt 2>&1
# no build here: the share link is updated only after the frames have been reviewed
echo "done $(date)" >> overnight-report.txt
rm -f "$FLAG"
