// The input test: does the original network (g288, 17 inputs) evolve better keeping its own 17 inputs, or with all 27
// (the 2 corridor inputs, the 7 car-only rays and the crossing hazard)? Two arms, three seeds each, the same in every
// way but the inputs: the same start (g288), the original recipe (selection with the classic score: a trip ends at the
// first failure; crashes 150, stuck trips 80, close calls 8 a second, no steering or pedal cost), today's full world
// (30 cars within 260 m on every trip, 30 s of traffic before it starts, 6 trams, half the trips with a bend under 6 m),
// 200 networks a generation, 6 trips each, GENS generations. Nothing is promoted: the app's network, data-raw/champions
// and the training history are untouched, and the stopped 1800-generation run stays as it is.
//
//   node tools/input-arms.mjs           run (or carry on: finished runs are kept) in this terminal
//   node tools/input-arms.mjs start     the same in a window of its own ("Milano input test")
//   node tools/input-arms.mjs pause     wait after the running generation (or drive); resume goes on
//   node tools/input-arms.mjs resume
//
// Each run's best network on the 48 validation trips lands in research/driving/arms/<arm>-s<seed>.json. Then each one
// and the start network drive the app's world (tools/audit/viewer.ts, 16 drives of 10 min, the same drives for all)
// and the numbers go to research/driving/arms/summary.txt.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync, copyFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const cmd = process.argv[2] ?? 'run';
const PAUSE = '.arms-pause', VIEW_PAUSE = '.drives-pause', FLAG = '.arms-running';
const DIR = 'research/driving/arms';
const GENS = Number(process.env.GENS ?? 20), POP = Number(process.env.POP ?? 200);
const SEEDS = (process.env.ARM_SEEDS ?? '801,802,803').split(',').map(Number);
const ARMS = [
  { name: 'in17', what: 'the original 17 inputs (17-26 kept at zero weight)', env: { MASK_INPUTS: '17-26' } },
  { name: 'in27', what: 'all 27 inputs (the 10 new ones seeded small, as runs added inputs before)', env: { SEED_NEW_INPUTS: '1', NEW_INPUTS: '17,18,19,20,21,22,23,24,25,26', NEW_INPUT_SCALE: '0.4' } },
];
// the original recipe in today's full world (see the header)
const COMMON = {
  CLASSIC: '1', PROMOTE: '0', ES_AFTER: '100000', TRIPS: '6', VAL_EVERY: '6', VAL_TOP: '3',
  TRAFFIC: '30', TRAMS_TRAIN: '6', ALL_TRAFFIC: '1', WARMUP: '30', TIGHT: '0.5',
  RISK: '8', STALL: '80', CRASH: '150', SMOOTH: '0', PEDAL: '0', PACE: '0', LANE: '0.04', FAR: '0',
  THREADS: process.env.THREADS ?? '11', PAUSE_FILE: PAUSE,
};

if (cmd === 'pause') { writeFileSync(PAUSE, ''); writeFileSync(VIEW_PAUSE, ''); console.log('input test: pauses after the running generation (node tools/input-arms.mjs resume)'); process.exit(0); }
if (cmd === 'resume') { rmSync(PAUSE, { force: true }); rmSync(VIEW_PAUSE, { force: true }); console.log('input test goes on'); process.exit(0); }
if (cmd === 'start') {
  const inner = `$Host.UI.RawUI.WindowTitle = 'Milano input test'; Set-Location -LiteralPath '${root.replace(/'/g, "''")}'; node tools/input-arms.mjs`;
  const outer = `Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand','${Buffer.from(inner, 'utf16le').toString('base64')}'`;
  // starting again after a pause (or a closed window) goes on where it stopped: the runs keep their checkpoints
  rmSync(PAUSE, { force: true }); rmSync(VIEW_PAUSE, { force: true });
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(outer, 'utf16le').toString('base64')]);
  console.log('input test started in its own window ("Milano input test"), carrying on from its last saved generation');
  process.exit(0);
}

mkdirSync(DIR, { recursive: true });
const START = `${DIR}/start-g288.json`;
if (!existsSync(START)) copyFileSync('data-raw/champions/g288-46of48.json', START);
const tsx = resolve('node_modules/tsx/dist/cli.mjs');
const stamp = () => new Date().toLocaleTimeString();
const log = (s) => { console.log(s); appendFileSync(`${DIR}/log.txt`, s + '\n'); };

// keep the PC awake while the test runs (tools/keep-awake.ps1 lets go when the flag file is gone)
writeFileSync(FLAG, '');
spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/keep-awake.ps1', '-Flag', resolve(FLAG)], { stdio: 'ignore', detached: true }).unref();
const finish = () => rmSync(FLAG, { force: true });
process.on('exit', finish);
process.on('SIGINT', () => process.exit(130));

const runs = SEEDS.flatMap((seed) => ARMS.map((arm) => ({ arm, seed, id: `${arm.name}-s${seed}` })));
const result = (r) => `${DIR}/${r.id}.json`;

function trainOne(r) {
  return new Promise((done) => {
    const rd = `${DIR}/${r.id}`;
    mkdirSync(rd, { recursive: true });
    const env = {
      ...process.env, ...COMMON, ...r.arm.env,
      START, OUT: `${rd}/never-written.json`, CKPT: `${rd}/ckpt.json`, STATUS: `${rd}/status.json`, STATS_FILE: `${rd}/record.json`,
      RUN_NAME: `Input test ${r.id}`, RUN_NOTE: r.arm.what,
    };
    const p = spawn(process.execPath, [tsx, 'tools/train-par.ts', String(GENS), String(POP), String(r.seed)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = (d) => { const s = d.toString(); process.stdout.write(s); appendFileSync(`${rd}/train-log.txt`, s); };
    p.stdout.on('data', out); p.stderr.on('data', out);
    p.on('exit', (code) => done(code));
  });
}

function exportBest(r) {
  const ck = JSON.parse(readFileSync(`${DIR}/${r.id}/ckpt.json`, 'utf8'));
  const best = ck.hof[0];
  writeFileSync(result(r), JSON.stringify({
    note: `Input test ${r.id}: ${r.arm.what}; from g288, the original recipe in today's full world; the run's best on the 48 validation trips (classic score).`,
    generation: best.gen, population: POP, seed: r.seed, traffic: 30,
    validation: { trips: 48, arrived: best.arrived, score: +best.f.toFixed(1) },
    brain: { layout: [27, 24, 2], weights: best.w },
  }));
  return best;
}

function view(file, label) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [tsx, 'tools/audit/viewer.ts', file], {
      env: { ...process.env, MIN: '10', SEEDS: '21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; });
    p.on('exit', () => { writeFileSync(`${DIR}/viewer-${label}.txt`, text); done(text); });
  });
}

log(`${stamp()}  input test: ${runs.length} runs (${ARMS.map((a) => a.name).join(' / ')} x seeds ${SEEDS.join(', ')}), ${GENS} generations of ${POP} each`);
for (const r of runs) {
  if (existsSync(result(r))) { log(`${stamp()}  ${r.id}: done before`); continue; }
  log(`${stamp()}  ${r.id}: training (${r.arm.what})`);
  const code = await trainOne(r);
  const ck = existsSync(`${DIR}/${r.id}/ckpt.json`) ? JSON.parse(readFileSync(`${DIR}/${r.id}/ckpt.json`, 'utf8')) : null;
  if (code !== 0 || !ck || ck.gen < GENS) { log(`${stamp()}  ${r.id}: stopped (exit ${code}, generation ${ck?.gen ?? 0}/${GENS}); run this again to carry on`); process.exit(1); }
  const best = exportBest(r);
  log(`${stamp()}  ${r.id}: best ${best.arrived}/48, score ${best.f.toFixed(0)} (generation ${best.gen})`);
}

log(`${stamp()}  every run is done: the app-world drives (16 x 10 min each, 4 at a time)`);
const files = [{ file: START, label: 'start-g288' }, ...runs.map((r) => ({ file: result(r), label: r.id }))];
const texts = {};
for (let i = 0; i < files.length; i += 4) {
  const batch = files.slice(i, i + 4);
  const got = await Promise.all(batch.map((f) => view(f.file, f.label)));
  batch.forEach((f, k) => { texts[f.label] = got[k]; });
}
const lines = files.map((f) => `### ${f.label}\n${(texts[f.label] ?? '').split('\n').filter((l) => /^(==|   )/.test(l)).join('\n')}`);
writeFileSync(`${DIR}/summary.txt`, lines.join('\n\n') + '\n');
log(`${stamp()}  done: ${DIR}/summary.txt`);
