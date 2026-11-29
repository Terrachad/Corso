// Stop and start the training run around other work on the machine (training uses every core; traces and builds
// run slow and measure wrong beside it). Nothing is lost: the run saves its progress after every generation.
//
//   npm run train:pause       pause after the running generation (the window stays open, the cores go quiet)
//   npm run train:resume      go on: the paused run carries on, or a stopped one starts again in its own window
//   npm run train:stop        stop for good after the running generation (frees the memory too; waits for it)
//   npm run train:stop:now    stop at once (the running generation, up to ~10 min of work, is done again)
//   npm run train:start       start the run in its own window, from its checkpoint (picks up code changes)
//
// A paused run keeps the code it started with: after a change to the world, stop it and start it again.
// The run is the newest of train:new and train:full; `new` or `full` as an argument picks one.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const args = process.argv.slice(2);
const cmd = args[0];
const PAUSE = '.train-pause', FLAG = '.training';
const RUNS = { new: { status: 'train-new-status.json', ckpt: 'data-raw/training/new-run.ckpt.json', npm: 'train:new' },
  full: { status: 'train-full-status.json', ckpt: 'data-raw/training/full-run.ckpt.json', npm: 'train:full' } };
const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0);
const run = RUNS[args.find((a) => a in RUNS)] ?? Object.values(RUNS).sort((a, b) => mtime(b.status) - mtime(a.status))[0];

const ps = (script) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8' });
  return (r.stdout ?? '').trim();
};
// the run's processes: the npm wrapper, the launcher and the trainer (never this script)
const FIND = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'train-full\\.mjs|train-par\\.ts|run train:(new|full)' -and $_.CommandLine -notmatch 'train-ctl' }`;
const running = () => ps(`${FIND} | ForEach-Object { $_.ProcessId }`).split(/\s+/).filter(Boolean);
const state = () => { try { return JSON.parse(readFileSync(run.status, 'utf8')); } catch { return {}; } };

// the window train:start opens for a run (its command line is fixed, so the window can be found and closed again)
const windowCmd = (r) => Buffer.from(`$Host.UI.RawUI.WindowTitle = 'Milano training'; Set-Location -LiteralPath '${root.replace(/'/g, "''")}'; npm run ${r.npm}`, 'utf16le').toString('base64');

function kill() {
  ps(`${FIND} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
  rmSync(FLAG, { force: true }); // (the keep-awake helper ends with it)
  // and the window train:start opened for it (a window opened by hand stays, at its prompt)
  const codes = Object.values(RUNS).map(windowCmd).join('|');
  ps(`Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match '${codes}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
}

function start() {
  if (running().length) { console.log('training is already running (npm run train:resume if it is paused)'); return; }
  if (!existsSync(run.ckpt)) console.log(`no checkpoint at ${run.ckpt}: this starts the run from the beginning`);
  rmSync(PAUSE, { force: true });
  ps(`Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand','${windowCmd(run)}'`);
  console.log(`training started in its own window ("Milano training"), from ${existsSync(run.ckpt) ? 'its checkpoint' : 'the start'}`);
}

if (cmd === 'pause') {
  if (!running().length) { console.log('training is not running (npm run train:resume starts it)'); process.exit(0); }
  writeFileSync(PAUSE, '');
  console.log(state().state === 'paused' ? 'training is paused' : 'training will pause after the running generation (npm run train:status shows when)');
} else if (cmd === 'resume') {
  if (running().length) { rmSync(PAUSE, { force: true }); console.log('training resumes'); } else start();
} else if (cmd === 'start') {
  start();
} else if (cmd === 'stop') {
  if (!running().length) { kill(); console.log('training is not running'); process.exit(0); }
  if (args.includes('--now')) { kill(); console.log('training stopped; npm run train:resume starts it again from the last saved generation'); process.exit(0); }
  writeFileSync(PAUSE, '');
  const t0 = Date.now();
  if (state().state !== 'paused') console.log('waiting for the running generation to finish and be saved (up to ~10 min; Ctrl+C leaves it to pause on its own)...');
  for (let shown = 0; state().state !== 'paused' && running().length;) {
    spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},5000)']);
    const min = Math.floor((Date.now() - t0) / 60000);
    if (min > shown) { shown = min; console.log(`  ${min} min`); }
  }
  kill();
  console.log('training stopped after a saved generation; npm run train:resume starts it again where it stopped');
} else if (cmd === 'gentle' || cmd === 'full') {
  // the mode training starts in (tools/train-full.mjs): kept in a file, so every later start uses it
  if (cmd === 'gentle') writeFileSync('.train-gentle', ''); else rmSync('.train-gentle', { force: true });
  const what = cmd === 'gentle' ? 'gentle: 8 of the 12 threads, below-normal priority' : 'full power: 11 threads, normal priority';
  console.log(`training mode: ${what}. ${running().length ? 'The run going now keeps its mode until it is stopped and started again (npm run train:stop, then npm run train:resume).' : 'It applies from the next start (npm run train:resume).'}`);
} else {
  console.log('npm run train:pause | train:resume | train:stop | train:stop:now | train:start | train:gentle | train:full-power');
}
