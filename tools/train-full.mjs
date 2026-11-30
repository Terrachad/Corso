// Full training run of the driving network, for any shell (PowerShell, cmd, bash): 1800 generations on the world
// as the app runs it (no-despawn traffic, trams on the real lines, parked cars as obstacles, the 19-input network).
// Pausable and resumable at any generation.
//
//   npm run train:full      start, or continue where it stopped (Ctrl+C, a reboot: the same command resumes)
//   npm run train:pause     pause after the generation that is running (nothing is lost)
//   npm run train:resume    go on after a pause (or start a stopped run again, in its own window)
//   npm run train:stop      stop after the running generation (train:stop:now at once); train:start: its own window
//                           (see tools/train-ctl.mjs: a paused run keeps its code, a stopped and started one picks up changes)
//   npm run train:status    the state of the run (train:watch: live), from the status file the run keeps current
//   npm run train:new       a new network from random brains instead (own checkpoint new-run.ckpt.json, train-new-log.txt)
//
// Size: 200 networks a generation, 6 trips each, all of them in traffic (see the measured time a generation in the
// live line; about twice as long as when half the trips ran on empty streets). POP=320 TRIPS=8 is
// the full size, about twice as long. Keep one size for the whole run (a checkpoint of one size isn't resumed at another).
// Every generation is checkpointed to data-raw/training/full-run.ckpt.json; delete it to start over from the current
// network. A better network lands in public/brains/milano.json (and data-raw/champions/) only when it beats the
// reigning one on the 48 validation trips. When all generations are done the run is measured (incidents, standing
// time, model card) into train-full-report.txt. It doesn't rebuild dist/ or touch the share link.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync, appendFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setPriority, constants } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const env = process.env;
// `node tools/train-full.mjs new` (npm run train:new): a new network from random brains, with its own checkpoint and
// log; the current network stays in the app until a new one beats it on the validation trips
const NEW = process.argv.includes('new');
const GENS = Number(env.GENS ?? 1800), POP = Number(env.POP ?? 200), TRIPS = Number(env.TRIPS ?? 6);
const CKPT = env.CKPT ?? (NEW ? 'data-raw/training/new-run.ckpt.json' : 'data-raw/training/full-run.ckpt.json');
const LOG = env.LOG ?? (NEW ? 'train-new-log.txt' : 'train-full-log.txt'), REPORT = env.REPORT ?? (NEW ? 'train-new-report.txt' : 'train-full-report.txt');
const STATUS = env.STATUS ?? (NEW ? 'train-new-status.json' : 'train-full-status.json');
const win = process.platform === 'win32';
// full power by default (11 threads, normal priority, as the runs before). GENTLE=1 is kinder to a machine in use:
// 8 of the 12 threads and below-normal priority, which the trainer and its workers inherit (whatever else runs comes
// first). Added 2026-11-30, when the PC crashed under full load with its memory run past its rating (since put back)
// (the mode is kept in .train-gentle, so a restart after a crash or by another session keeps it: npm run train:gentle /
// train:full-power; GENTLE=1 or GENTLE=0 overrides it for one start)
const GENTLE = env.GENTLE === '1' || (env.GENTLE !== '0' && existsSync('.train-gentle'));
if (GENTLE) { try { setPriority(constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: normal priority */ } }
const stamp = () => new Date().toLocaleString();
mkdirSync('data-raw/training', { recursive: true });
mkdirSync('data-raw/champions', { recursive: true });

// keep the machine awake while training (Windows): the helper runs until the flag file is gone
const FLAG = resolve('.training');
writeFileSync(FLAG, '');
let awake = null;
if (win && existsSync('tools/keep-awake.ps1')) {
  awake = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/keep-awake.ps1', '-Flag', FLAG], { stdio: 'ignore' });
}
const cleanup = () => { try { rmSync(FLAG, { force: true }); } catch { /* gone */ } };
process.on('exit', cleanup);

if (!existsSync(CKPT)) {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  copyFileSync('public/brains/milano.json', `data-raw/champions/full-start-${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`);
  writeFileSync(REPORT, `start ${stamp()}\n`);
} else appendFileSync(REPORT, `resumed ${stamp()}\n`);

const trainEnv = {
  ...env,
  RUN_NAME: env.RUN_NAME ?? (NEW ? `New network ${GENS}` : `Full run ${GENS}`),
  // a new network starts from random brains on the curriculum (empty streets and short trips first, the full world
  // once it can drive: see LEVELS in train-par.ts); a trained one goes straight to the full world
  FROM_SCRATCH: NEW ? '1' : '0',
  RUN_NOTE: env.RUN_NOTE ?? `${GENS} generations${NEW ? ' of a new network from random brains, on a curriculum (empty streets and short trips first; light traffic; traffic and trams; the full world; up a level once the better half, over five generations, arrives on 70% of trips with at most a crash in four and steers calmly)' : ''} on the world as the app runs it: no-despawn traffic, which has driven 30 s before the trip starts (queues at the lights), trams on the real lines, parked cars, real street widths and tunnels; 27 inputs (the rays again for traffic and trams, a crossing hazard). The good-driver score: metres driven and time saved, less every metre the car falls behind a good driver in its place (full speed on a clear street, comfortable in bends, 1.2 s behind the car ahead and 2.5 m behind a standing one, giving way only to what would cross within 3 s), 500 a crash, 300 a red light, 300 a stall, steering work (weaving) and throttle-brake swings (stop-go). Offspring: fine-tuners, explorers and big jumps; the run's best three by the validation trips carried into every generation; at the plateau an evolution strategy fine-tunes the best. A network replaces the app's only if it beats it on 96 fresh trips (two standard errors) and drives better in the app on the same score (12 drives of 15 min, the same drives for both), weaving no more than it.`,
  CKPT, PAUSE_FILE: '.train-pause', STATUS,
  TRAMS_TRAIN: '6', TIGHT: '0.5', THREADS: env.THREADS ?? (GENTLE ? '8' : '11'),
  // the cars round the car as dense as the app's (130 within 540 m: 30 within training's 260 m; 45 was half as dense
  // again, and its junctions locked)
  TRAFFIC: env.TRAFFIC ?? '30', TRIPS: String(TRIPS), SIGMA_MIN: '0.03', RISK: '8', STALL: '80', CRASH: '150',
  // scoring since 2026-11-28 (see FITNESS in src/sim/agent.ts): the old one bred a slow, hesitant driver
  // FAR off: the good driver's lag (LAG, tools/score-weights.ts) prices standing far back, and more
  PACE: '8', LANE: '0.2', FAR: '0',
  // steering costs (|change| x speed share, tools/audit/score-why.ts): without it a network from random brains weaved
  // three times as much as the old one and still scored level
  SMOOTH: env.SMOOTH ?? '2',
  // trips as the app drives (2026-11-28): traffic on every trip (half ran on empty streets, the app never does) that
  // has been driving for 30 s before the trip starts, so the car meets queues at the lights as in the app
  ALL_TRAFFIC: '1', WARMUP: '30',
  // the owner's reference (the first network of the old line, before trams and full traffic): a new network must
  // beat it as well as the app's on the validation trips before it is checked for the app
  BAR_ALSO: env.BAR_ALSO ?? 'data-raw/champions/g288-46of48.json',
};
// one command string (numbers only), run through the shell so npx resolves on Windows too
console.log(`${trainEnv.RUN_NAME}: starting (loading the city takes a few seconds). Live state in another window: npm run train:watch`);
const child = spawn(`npx tsx tools/train-par.ts ${GENS} ${POP} ${NEW ? 6200 : 6100}`, { env: trainEnv, shell: true });
// a live line at the bottom of the window (generation, progress within it, pace, time left, champion), redrawn
// every 2 seconds from the status file; log lines print above it
const tty = process.stdout.isTTY;
let live = '';
const clearLive = () => { if (tty && live) { process.stdout.write('\r\x1b[K'); live = ''; } };
const dur = (sec) => { sec = Math.max(0, Math.round(sec)); const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
const drawLive = () => {
  if (!tty) return;
  let s;
  try { s = JSON.parse(readFileSync(STATUS, 'utf8')); } catch { return; }
  const w = s.work ? `${s.work.what}: ${s.work.total ? Math.round((100 * s.work.done) / s.work.total) : 0}%` : s.state;
  const parts = [s.gen ? `gen ${s.gen}/${s.gens ?? GENS}` : 'before generation 1, measuring the bar', w];
  if (s.secondsPerGen) parts.push(`${Math.round(s.secondsPerGen)} s/gen`, `${dur(s.secondsLeft)} left`);
  if (s.champion !== null && s.champion !== undefined) parts.push(`champion ${s.champion}/${s.validationTrips}`);
  if (existsSync('.train-pause') && s.state !== 'paused') parts.push('pausing after this generation');
  const text = '  > ' + parts.join('  |  ');
  const cols = process.stdout.columns || 120;
  live = text.length > cols - 1 ? text.slice(0, cols - 2) + '~' : text;
  process.stdout.write('\r\x1b[K' + live);
};
const liveTimer = setInterval(drawLive, 2000);
const pass = (chunk) => {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (!line || line.includes('npm notice')) continue;
    clearLive();
    console.log(line);
    appendFileSync(LOG, line + '\n');
  }
  drawLive();
};
child.stdout.on('data', pass);
child.stderr.on('data', pass);
// Ctrl+C reaches the training too; the checkpoint of the last finished generation is already on disk
process.on('SIGINT', () => { console.log(`\nstopping: run npm run ${NEW ? 'train:new' : 'train:full'} to continue`); });

child.on('close', () => {
  clearInterval(liveTimer);
  clearLive();
  let done = 0;
  try { done = JSON.parse(readFileSync(CKPT, 'utf8')).gen; } catch { /* none yet */ }
  if (done >= GENS && env.SKIP_STUDIES !== '1') {
    appendFileSync(REPORT, `training finished ${stamp()}: ${done} generations\n`);
    const log = existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter((l) => /baseline|validation/.test(l)).slice(-3).join('\n') : '';
    appendFileSync(REPORT, log + '\n');
    const study = (title, args) => {
      appendFileSync(REPORT, `--- ${title}\n`);
      const r = spawnSync(`npx tsx ${args.join(' ')}`, { shell: true, encoding: 'utf8', maxBuffer: 1 << 26 });
      appendFileSync(REPORT, (r.stdout ?? '') + (r.stderr ?? '').split('\n').filter((l) => !l.includes('npm notice')).join('\n') + '\n');
    };
    console.log('training finished: measuring the result (about an hour)...');
    study('incident study (app setup, 6 x 30 min)', ['tools/audit/incidents.ts', '30', '1,2,3,4,5,6']);
    study('standing time (3 x 30 min)', ['tools/audit/standtime.ts', '30', '21,22,23']);
    study('training history', ['tools/stats/training-history.ts']);
    study('model card', ['tools/stats/model-card.ts']);
    appendFileSync(REPORT, `done ${stamp()}\n`);
    console.log(`done: see ${REPORT}`);
  } else if (done < GENS) {
    const msg = `stopped after generation ${done} of ${GENS} (${stamp()}): run npm run ${NEW ? 'train:new' : 'train:full'} to continue`;
    console.log(msg);
    appendFileSync(REPORT, msg + '\n');
  }
  cleanup();
  if (awake) awake.kill();
  process.exit(0);
});
