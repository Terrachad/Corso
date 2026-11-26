// The state of a training run, from the status file train-par.ts keeps current (every few seconds and after
// every generation).
//
//   npm run train:status            once
//   npm run train:watch             live, refreshed every 5 seconds (Ctrl+C to leave; training goes on)
//
// Shows the newest of the two runs (train:new, train:full); `new` or `full` as an argument picks one.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const args = process.argv.slice(2);
const watch = args.includes('--watch');
const RUNS = { new: { status: 'train-new-status.json', log: 'train-new-log.txt', cmd: 'train:new' }, full: { status: 'train-full-status.json', log: 'train-full-log.txt', cmd: 'train:full' } };

const pick = () => {
  const named = args.find((a) => a in RUNS);
  if (named) return RUNS[named];
  const have = Object.values(RUNS).filter((r) => existsSync(r.status) || existsSync(r.log));
  have.sort((a, b) => mtime(b) - mtime(a));
  return have[0] ?? null;
};
const mtime = (r) => Math.max(...[r.status, r.log].map((f) => (existsSync(f) ? statSync(f).mtimeMs : 0)));

const pct = (x) => (x === null || x === undefined || Number.isNaN(x) ? '-' : `${(100 * x).toFixed(0)}%`);
const dur = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min`;
  return `${sec} s`;
};
const bar = (x, n = 24) => { const k = Math.round(Math.max(0, Math.min(1, x)) * n); return '[' + '#'.repeat(k) + '.'.repeat(n - k) + ']'; };
const trendWord = (now, before, higherIsBetter) => {
  if (now === null || before === null || before === undefined) return '';
  const d = now - before;
  if (Math.abs(d) < 0.01) return ' (steady)';
  return ` (${d > 0 ? 'up' : 'down'} from ${pct(before)}, ${(d > 0) === higherIsBetter ? 'better' : 'worse'})`;
};

function render() {
  const run = pick();
  if (!run) return 'No training run yet. Start one with: npm run train:new   (or npm run train:full)';
  const out = [];
  let s = null;
  try { s = JSON.parse(readFileSync(run.status, 'utf8')); } catch { /* not there yet, or an older run */ }
  const paused = existsSync('.train-pause');
  if (!s) {
    out.push(`${run.log} (no live state yet: it starts with the next run)`);
    if (existsSync(run.log)) out.push(...readFileSync(run.log, 'utf8').trim().split('\n').slice(-8));
    return out.join('\n');
  }
  const age = (Date.now() - Date.parse(s.updated ?? s.started)) / 1000;
  const stopped = s.state !== 'finished' && age > 90;
  const state = stopped ? `NOT RUNNING (last sign of life ${dur(age)} ago: run npm run ${run.cmd} to continue)`
    : s.state === 'paused' ? `paused${s.pausedAt ? ` since ${new Date(s.pausedAt).toLocaleTimeString()}` : ''} (npm run train:resume to go on)`
    : s.state + (paused ? ', will pause after this generation' : '');
  out.push(`${s.run || 'Training'}: ${state}`);
  out.push(`  updated ${dur(age)} ago, started ${new Date(s.started).toLocaleString()}${s.resumedAt ? `, resumed after generation ${s.resumedAt}` : ''}`);
  out.push('');
  const done = s.done ?? 0, gens = s.gens ?? 0;
  out.push(`Generation   ${s.gen ?? '-'} of ${gens}   ${bar(gens ? done / gens : 0)} ${pct(gens ? done / gens : 0)} done`);
  if (s.work && !stopped) out.push(`Now          ${s.work.what || 'evaluating'}: ${s.work.done}/${s.work.total} trips  ${bar(s.work.total ? s.work.done / s.work.total : 0, 16)}`);
  if (s.secondsPerGen) {
    out.push(`Pace         ${dur(s.secondsPerGen)} a generation, about ${dur(s.secondsLeft)} left (done around ${new Date(s.eta).toLocaleString()})`);
  }
  out.push(`Running for  ${dur(s.elapsedSeconds ?? 0)} of training   |   ${s.population} networks x ${s.trips} trips   |   trips up to ${s.tripLength ?? '-'} m   |   mutation ${s.sigma ?? '-'}`);
  if (s.levelName) out.push(`Stage        ${s.phase === 'es' ? s.levelName : `level ${s.level} of 4: ${s.levelName}`}${s.runBest ? `   |   the run's best: ${s.runBest.arrived}/${s.validationTrips} validation trips, score ${s.runBest.score} (generation ${s.runBest.gen})` : ''}`);
  out.push('');
  if (s.last) {
    const L = s.last, t = s.trend ?? {};
    out.push(`Last generation   best network: arrived ${L.arrived}/${s.trips}, crashed ${L.crashed}, red lights ${L.red}, close calls ${L.close} s, score ${L.best}`);
    out.push(`                  better half:  arrives on ${pct(L.topArrivedRate)} of trips, crashes on ${pct(L.topCrashRate)}`);
    out.push(`Last 10 gens      arrives ${pct(t.arrivedRate10)}${trendWord(t.arrivedRate10, t.arrivedRatePrev10, true)}, crashes ${pct(t.crashRate10)}${trendWord(t.crashRate10, t.crashRatePrev10, false)}`);
  }
  const champs = s.champions ?? [];
  const holder = champs.length
    ? `${s.champion}/${s.validationTrips} validation trips, from generation ${champs.at(-1).gen} (in the app's brain file)`
    : `${s.champion ?? '-'}/${s.validationTrips} validation trips: ${s.newNetwork ? 'the current network, not beaten yet (the app keeps it)' : 'the starting network'}`;
  out.push(`Champion          ${holder}`);
  if (s.newNetwork && s.bar !== null && s.bar !== undefined) out.push(`Bar to beat       ${s.bar}/${s.validationTrips} (the current network when the run started)`);
  if (champs.length) out.push(`New champions     ${champs.slice(-8).map((c) => `g${c.gen} ${c.arrived}`).join(', ')}${champs.length > 8 ? ` (${champs.length} in all)` : ''}`);
  if (s.lastValidation) out.push(`Last validation   generation ${s.lastValidation.gen} (every 4 generations)`);
  if (s.recent?.length) {
    out.push('');
    out.push('Recent generations');
    for (const l of s.recent.slice(-6)) out.push('  ' + l);
  }
  return out.join('\n');
}

if (!watch) console.log(render());
else {
  const draw = () => { process.stdout.write('\x1b[2J\x1b[H' + render() + '\n\n(refreshes every 5 s; Ctrl+C leaves this view, training goes on)\n'); };
  draw();
  setInterval(draw, 5000);
}
