// Test drives of the app's world, in a window of their own: the network drives 15 min from each test start, several
// drives at a time, as tools/audit/viewer.ts measures them (speed, incidents with where and when, hanging back).
// Pausable and resumable; a stopped run picks up where it stopped (drives already done are kept).
//
//   npm run drives:start      open the window and run (env below is passed on)
//   npm run drives            run here, in this terminal
//   npm run drives:pause      the drives stand still (no CPU) until resumed
//   npm run drives:resume     go on
//
// env: LABEL (results in data-raw/drives/<LABEL>/, default "now"), SEEDS ("21-68" or "21,22,30"; default 21-68: 48
// drives), JOBS (drives at a time, default 6), BRAIN (default data-raw/champions/g288-46of48.json), MIN (15), CARS
// (130), TRAMS (10), and the world's A/B switches (TRAM_LANE_MOVE, HERO_RING, ...). FRESH=1 drops earlier results.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const env = process.env;
const cmd = process.argv[2] ?? 'run';
const PAUSE = '.drives-pause';
const SWITCHES = ['LABEL', 'SEEDS', 'JOBS', 'BRAIN', 'MIN', 'CARS', 'TRAMS', 'FRESH', 'TRAM_LANE_MOVE', 'TRAM_LANES', 'HERO_RING',
  'HERO_PASS', 'SQUEEZE', 'ONE_SQUARE', 'SIG_FIXED', 'BUBBLE_APP', 'REF_PEDALS', 'KNOT_PASS'];

if (cmd === 'pause') { writeFileSync(PAUSE, ''); console.log('test drives paused (npm run drives:resume to go on)'); process.exit(0); }
if (cmd === 'resume') { rmSync(PAUSE, { force: true }); console.log('test drives go on'); process.exit(0); }
if (cmd === 'start') {
  const sets = SWITCHES.filter((k) => env[k] !== undefined).map((k) => `$env:${k}='${String(env[k]).replace(/'/g, "''")}'; `).join('');
  const inner = `$Host.UI.RawUI.WindowTitle = 'Milano drives'; Set-Location -LiteralPath '${root.replace(/'/g, "''")}'; ${sets}npm run drives`;
  const outer = `Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand','${Buffer.from(inner, 'utf16le').toString('base64')}'`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(outer, 'utf16le').toString('base64')]);
  console.log(`test drives started in their own window ("Milano drives"), results in data-raw/drives/${env.LABEL ?? 'now'}/`);
  process.exit(0);
}

const LABEL = env.LABEL ?? 'now';
const range = (s) => s.split(',').flatMap((p) => { const [a, b] = p.split('-').map(Number); return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]; });
const SEEDS = range(env.SEEDS ?? '21-68');
const JOBS = Number(env.JOBS ?? 6), MIN = Number(env.MIN ?? 15);
const BRAIN = env.BRAIN ?? 'data-raw/champions/g288-46of48.json';
const dir = `data-raw/drives/${LABEL}`;
if (env.FRESH === '1') rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const done = (s) => existsSync(`${dir}/${s}.json`);
const todo = SEEDS.filter((s) => !done(s));
const tsx = resolve('node_modules/tsx/dist/cli.mjs');
const stamp = () => new Date().toLocaleTimeString();
console.log(`${stamp()}  ${SEEDS.length} test drives of ${MIN} min, ${SEEDS.length - todo.length} done before, ${JOBS} at a time; brain ${BRAIN}`);
console.log(`          npm run drives:pause / drives:resume; closing the window stops (the same command picks up again)`);
if (existsSync('.training') && !existsSync('.train-pause')) console.log('          (training is running too: both go slower; npm run train:pause pauses it)');

let running = 0, finished = SEEDS.length - todo.length, failed = 0;
const queue = [...todo];
const t0 = Date.now();

function next() {
  while (running < JOBS && queue.length && !existsSync(PAUSE)) {
    const seed = queue.shift();
    running++;
    const child = spawn(process.execPath, [tsx, 'tools/audit/viewer.ts', BRAIN], {
      env: { ...env, SEEDS: String(seed), MIN: String(MIN), PER_DRIVE: '1', JSONL: '1', CARS: env.CARS ?? '130', TRAMS: env.TRAMS ?? '10' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      running--;
      const drive = out.split('\n').find((l) => l.startsWith('DRIVE '));
      if (!drive) { failed++; appendFileSync(`${dir}/errors.txt`, `seed ${seed} exit ${code}\n${err.slice(-2000)}\n`); console.log(`${stamp()}  drive ${seed} FAILED (see ${dir}/errors.txt)`); }
      else {
        const d = JSON.parse(drive.slice(6));
        d.incidents = out.split('\n').filter((l) => l.startsWith('INCIDENT ')).map((l) => JSON.parse(l.slice(9)));
        writeFileSync(`${dir}/${seed}.json`, JSON.stringify(d));
        finished++;
        const kmh = d.m.metres / 1000 / (MIN / 60);
        const eta = ((Date.now() - t0) / Math.max(1, finished - (SEEDS.length - todo.length))) * (queue.length + running) / 60000;
        console.log(`${stamp()}  drive ${seed}: ${kmh.toFixed(1)} km/h, ${d.incidents.length} incidents   (${finished}/${SEEDS.length}${queue.length + running ? `, about ${Math.ceil(eta)} min left` : ''})`);
      }
      if (!queue.length && !running) summary(); else next();
    });
  }
}
// while paused, look again every few seconds
setInterval(() => { if (queue.length && running < JOBS && !existsSync(PAUSE)) next(); }, 3000);
if (todo.length) next(); else summary();

function summary() {
  const ds = SEEDS.filter(done).map((s) => JSON.parse(readFileSync(`${dir}/${s}.json`, 'utf8')));
  if (!ds.length) { console.log('no drives'); process.exit(1); }
  const T = {};
  for (const d of ds) for (const k in d.m) T[k] = (T[k] ?? 0) + d.m[k];
  const g = (k) => T[k] ?? 0, hours = (MIN * ds.length) / 60, km = g('metres') / 1000, f1 = (x) => x.toFixed(1);
  const lines = [];
  const kmh = ds.map((d) => d.m.metres / 1000 / (MIN / 60));
  const mean = kmh.reduce((p, q) => p + q, 0) / kmh.length;
  const sd = Math.sqrt(kmh.reduce((p, q) => p + (q - mean) ** 2, 0) / Math.max(1, kmh.length - 1));
  lines.push(`== ${LABEL}: ${ds.length} drives of ${MIN} min, ${f1(km / hours)} km/h (drives ${f1(mean)} ± ${f1(sd / Math.sqrt(kmh.length))}), standing ${f1(100 * g('standing') / (MIN * 60 * ds.length))}% of the time`);
  const kinds = {};
  for (const d of ds) for (const i of d.incidents) kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
  lines.push(`   incidents (${Object.values(kinds).reduce((p, q) => p + q, 0)}, ${f1(Object.values(kinds).reduce((p, q) => p + q, 0) / hours)} an hour): ` + Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '));
  lines.push(`   hanging back: ${f1(g('lag') / km)} m behind a good driver a km (${f1(g('refMetres') / g('metres') * 100 - 100)}% more distance for the good driver); standing behind a standing car: mean gap ${f1(g('gapsSum') / Math.max(1, g('gapsN')))} m`);
  lines.push(`   weaving: ${f1(g('steerRev') / km)} steering reversals a km; lane ${(g('laneM') / g('metres')).toFixed(2)} m; clear straight street ${f1(3.6 * g('clearV') / Math.max(1, g('clearSamples')))} km/h`);
  // the same spot (within 25 m) hit in more than one drive: a place in the world, not chance
  const all = ds.flatMap((d) => d.incidents);
  const groups = [];
  for (const i of all) {
    const gp = groups.find((q) => q.kind === i.kind && Math.hypot(q.x - i.x, q.y - i.y) < 25);
    if (gp) { gp.list.push(i); } else groups.push({ kind: i.kind, x: i.x, y: i.y, list: [i] });
  }
  const rep = groups.map((q) => ({ ...q, drives: new Set(q.list.map((i) => i.seed)).size })).filter((q) => q.drives > 1).sort((a, b) => b.list.length - a.list.length);
  lines.push(`   spots hit in more than one drive:` + (rep.length ? '' : ' none'));
  for (const q of rep.slice(0, 15)) lines.push(`     ${q.list.length}x ${q.kind} @ ${q.x},${q.y} in ${q.drives} drives: ${q.list.map((i) => `${i.seed}@${i.t}s`).join(' ')}`);
  lines.push(`   drives: ` + ds.map((d, k) => `${d.seed} ${kmh[k].toFixed(1)}`).join(', '));
  const text = lines.join('\n');
  console.log('\n' + text);
  writeFileSync(`${dir}/summary.txt`, text + '\n');
  console.log(`\n${stamp()}  done${failed ? `, ${failed} failed` : ''}: ${dir}/summary.txt`);
  process.exit(0);
}
