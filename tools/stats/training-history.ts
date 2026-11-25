// Training history for the Model card: every logged training run of the live network's lineage, in order,
// as compact series the app can chart. Reads the text logs (older runs) and the JSON stats that
// tools/train-par.ts now writes per run (data-raw/training/*.json, richer: top-half averages too).
//   npx tsx tools/stats/training-history.ts            -> public/stats/training.json
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';

interface Run {
  name: string;
  note: string;
  finished: string;
  gens: number;
  seconds: number;
  /** validation arrivals of the network the run started from (n/48), null if not logged */
  baseline: number | null;
  /** best validation champion at the end of the run */
  champion: number | null;
  validationTrips: number;
  /** harder validation set (half the trips with a bend under 6 m) */
  tight: boolean;
  series: {
    gen: number[];
    best: number[];          // fitness of the generation's best network (8 training trips)
    bestArrived: number[];   // trips (of 8) the best network finished
    topMean?: number[];      // average fitness of the better half (JSON runs only)
    topArrivedRate?: number[]; // share of trips the better half finished (JSON runs only)
    topCrashRate?: number[];
  };
  validation: { gen: number[]; champion: number[] };
}

// the lineage of the live network, oldest first (text logs of runs before stats were recorded as JSON)
const LOGS: { file: string; name: string; note: string; tight: boolean }[] = [
  { file: 'data-raw/train-log-aborted-0145.txt', name: 'Warm-up', note: 'First run on the full city with traffic; stopped early to fix the traffic model.', tight: false },
  { file: 'data-raw/train-log-16in-0326.txt', name: '16 inputs', note: 'Radar for the car ahead and a brake-need input added.', tight: false },
  { file: 'data-raw/train-log-17in-1124-1806.txt', name: '17 inputs', note: 'A "bend ahead" input added: how hard to brake for the next corner.', tight: false },
  { file: 'data-raw/train-log-tight-part1-1855.txt', name: 'Tight corners I', note: 'Half of all trips now include a bend tighter than 6 m (validation too).', tight: true },
  { file: 'data-raw/train-log-tight-part2-2026.txt', name: 'Tight corners II', note: 'Resumed after a power cut.', tight: true },
  { file: 'data-raw/train-log-night-1125.txt', name: 'Night run', note: '1,400 generations overnight on 11 CPU threads.', tight: true },
];

const LINE = /^gen\s+(\d+)\s+best\s+(-?\d+)\s+arrived (\d+)\/(\d+)\s+crashed (\d+)\s+red (\d+)\s+σ ([\d.]+)\s+(\d+)s(?:\s+\|\s+validation champion (\d+)\/(\d+))?/;

function parseLog(file: string, name: string, note: string, tight: boolean): Run | null {
  if (!existsSync(file)) return null;
  const txt = readFileSync(file, 'utf8');
  const base = txt.match(/baseline: starting network arrives on (\d+)\/(\d+)/);
  const run: Run = {
    name, note, finished: statSync(file).mtime.toISOString(), gens: 0, seconds: 0,
    baseline: base ? +base[1] : null, champion: null, validationTrips: base ? +base[2] : 48, tight,
    series: { gen: [], best: [], bestArrived: [] }, validation: { gen: [], champion: [] },
  };
  for (const l of txt.split(/\r?\n/)) {
    const m = l.match(LINE);
    if (!m) continue;
    const g = +m[1];
    run.series.gen.push(g); run.series.best.push(+m[2]); run.series.bestArrived.push(+m[3]);
    run.gens = g; run.seconds = +m[8];
    if (m[9]) { run.validation.gen.push(g); run.validation.champion.push(+m[9]); run.champion = +m[9]; run.validationTrips = +m[10]; }
  }
  return run.gens ? run : null;
}

/** Averages a long series into at most n buckets (keeps the chart light). */
function thin(r: Run, n = 300) {
  const s = r.series, len = s.gen.length;
  if (len <= n) return;
  const k = Math.ceil(len / n);
  const pick = <T extends number>(a?: T[]) => {
    if (!a) return a;
    const o: number[] = [];
    for (let i = 0; i < len; i += k) { const sl = a.slice(i, i + k); o.push(+(sl.reduce((p, q) => p + q, 0) / sl.length).toFixed(3)); }
    return o;
  };
  r.series = {
    gen: s.gen.filter((_, i) => i % k === 0), best: pick(s.best)!, bestArrived: pick(s.bestArrived)!,
    topMean: pick(s.topMean), topArrivedRate: pick(s.topArrivedRate), topCrashRate: pick(s.topCrashRate),
  };
}

const runs: Run[] = [];
for (const l of LOGS) { const r = parseLog(l.file, l.name, l.note, l.tight); if (r) runs.push(r); }
// runs recorded by train-par as JSON (newer), oldest first
if (existsSync('data-raw/training')) {
  for (const f of readdirSync('data-raw/training').filter((f) => f.endsWith('.json')).sort()) {
    const r = JSON.parse(readFileSync(`data-raw/training/${f}`, 'utf8')) as Run;
    if (r.gens) runs.push(r);
  }
}
for (const r of runs) thin(r);
const totals = { runs: runs.length, generations: runs.reduce((p, r) => p + r.gens, 0), hours: +(runs.reduce((p, r) => p + r.seconds, 0) / 3600).toFixed(1) };
mkdirSync('public/stats', { recursive: true });
writeFileSync('public/stats/training.json', JSON.stringify({ written: new Date().toISOString(), totals, runs }));
console.log(`training history: ${totals.runs} runs, ${totals.generations} generations, ${totals.hours} h of training`);
for (const r of runs) console.log(`  ${r.name.padEnd(18)} ${String(r.gens).padStart(5)} gens  ${(r.seconds / 3600).toFixed(1).padStart(5)} h  validation ${r.baseline ?? '?'} -> ${r.champion ?? '?'} / ${r.validationTrips}${r.tight ? ' (tight set)' : ''}`);
