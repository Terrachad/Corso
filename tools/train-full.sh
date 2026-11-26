#!/usr/bin/env bash
# (npm run train:full now runs tools/train-full.mjs, which works in any shell; this bash version is kept for reference)
# Full training run of the driving network: 1800 generations on the world as the app runs it (traffic with the
# no-despawn rules, trams on the real lines, parked cars along the kerbs, the 19-input network with the corridor
# sense). Pausable and resumable at any generation.
#
#   npm run train:full      start, or continue where it stopped (Ctrl+C, a reboot: the same command resumes)
#   npm run train:pause     pause after the generation that is running (the run waits, nothing is lost)
#   npm run train:resume    go on after a pause
#   npm run train:status    the last lines of the log
#
# Size: 200 networks a generation, 6 trips each (about 100-140 s a generation on a 12-thread desktop, so 2-3 days
# for 1800). POP=320 TRIPS=8 is the full size, about twice as long. Keep one size for the whole run: a checkpoint
# made at one size is not resumed at another (that starts fresh).
#
# Every generation is checkpointed to data-raw/training/full-run.ckpt.json (population, generation, random state,
# champion, statistics). To start over from the current network instead, delete that file first.
# The best network so far is always in public/brains/milano.json (written only when it beats the reigning one on
# the 48 validation trips, re-scored against it each time); every new champion is also kept in data-raw/champions.
# When all 1800 are done the script measures the result (incidents, standing time, model card). It does not
# rebuild dist/ or touch the share link.
cd "$(dirname "$0")/.."
GENS="${GENS:-1800}"
CKPT="data-raw/training/full-run.ckpt.json"
LOG="train-full-log.txt"
REPORT="train-full-report.txt"
mkdir -p data-raw/training data-raw/champions

FLAG="$(pwd)/.training"
touch "$FLAG"
# keep the machine awake while training (Windows); harmless elsewhere
if command -v powershell.exe >/dev/null 2>&1; then
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/keep-awake.ps1 -Flag "$(cygpath -w "$FLAG")" &
fi
trap 'rm -f "$FLAG"' EXIT

if [ ! -f "$CKPT" ]; then
  cp public/brains/milano.json "data-raw/champions/full-start-$(date +%m%d-%H%M).json"
  echo "start $(date)" > "$REPORT"
else
  echo "resumed $(date)" >> "$REPORT"
fi

RUN_NAME="${RUN_NAME:-Full run 1800}" \
RUN_NOTE="${RUN_NOTE:-1800 generations on the world as the app runs it: no-despawn traffic, trams on the real lines, parked cars as obstacles, corridor sense; crashes cost 150, stuck trips 80, close calls 8 a second.}" \
CKPT="$CKPT" PAUSE_FILE=".train-pause" \
TRAMS_TRAIN=6 TIGHT=0.5 TRAFFIC=45 TRIPS="${TRIPS:-6}" GEN0=124 SIGMA_MIN=0.035 RISK=8 STALL=80 CRASH=150 \
  npx tsx tools/train-par.ts "$GENS" "${POP:-200}" 6100 2>&1 | grep --line-buffered -v "npm notice" | tee -a "$LOG"

# finished all generations? (a stop part-way leaves the checkpoint short of GENS: just run the command again)
DONE=$(node -e "try{console.log(require('./$CKPT').gen)}catch{console.log(0)}")
if [ "$DONE" -ge "$GENS" ]; then
  echo "training finished $(date): $DONE generations" >> "$REPORT"
  grep -E "baseline|validation" "$LOG" | tail -3 >> "$REPORT"
  echo '--- incident study (app setup, 6 x 30 min)' >> "$REPORT"
  npx tsx tools/audit/incidents.ts 30 1,2,3,4,5,6 >> "$REPORT" 2>&1
  echo '--- standing time (3 x 30 min)' >> "$REPORT"
  npx tsx tools/audit/standtime.ts 30 21,22,23 >> "$REPORT" 2>&1
  npx tsx tools/stats/training-history.ts >> "$REPORT" 2>&1
  npx tsx tools/stats/model-card.ts >> "$REPORT" 2>&1
  echo "done $(date)" >> "$REPORT"
else
  echo "stopped after generation $DONE of $GENS ($(date)); run 'npm run train:full' to continue" | tee -a "$REPORT"
fi
