// The training program's launcher (research/driving/PLAN.md, item 5): runs tools/race.ts in its own window
// ("Corso training") with the PC kept awake, around the clock until the owner pauses or stops it.
//   node tools/program.mjs start     start, or carry on from the checkpoint
//   node tools/program.mjs pause     wait after the running generation (the trainer stays loaded, 0 CPU)
//   node tools/program.mjs resume
//   node tools/program.mjs status    the state, training hours and the last log lines
//   node tools/program.mjs watch     a live view, refreshed every 5 s (start opens it in its own window too)
//   node tools/program.mjs arms [b0,b1,b2]   stage B: the arms of tools/session-env.mjs ARMS, each in its own window
//                                    ("Corso training - b0", ...), after a memory check; pause/resume act on all
//   node tools/program.mjs arms-status
// A trainer that stops with an error restarts from its checkpoint after 10 s; five such stops within an hour end
// it (PLAN.md 5.3 S0). A NaN stop (exit 2) or a clean end is final. Before every start and restart it waits until
// at least 5 GB of memory is free: on 2026-12-09 05:17 Blender (another job, 8-12 GB) took the PC to its commit limit
// and the trainer died ("JavaScript heap out of memory") at generation 71.
// The session's settings are in tools/session-env.mjs (CURRENT). Session 2 (stage A again, from 2026-12-09):
// session 1's networks, red lights priced as a crash, close calls cost, stop-go counted above 2 m/s, the stricter
// probation. 11 worker threads at normal priority. Output: research/driving/<session>/.
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SESSIONS, CURRENT, ARMS } from './session-env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const PAUSE = '.program-pause', FLAG = '.program-running';
const ENV = { ...SESSIONS[CURRENT], PAUSE_FILE: PAUSE };
const DIR = ENV.DIR, SESSION_NO = CURRENT.replace(/\D/g, '');
const cmd = process.argv[2] ?? 'status';

if (cmd === 'pause') { writeFileSync(PAUSE, ''); console.log('training pauses after the running generation (node tools/program.mjs resume)'); }
else if (cmd === 'resume') { rmSync(PAUSE, { force: true }); console.log('training goes on'); }
else if (cmd === 'status') {
  const s = existsSync(`${DIR}/status.json`) ? JSON.parse(readFileSync(`${DIR}/status.json`, 'utf8')) : null;
  console.log(s ? `${s.state}: generation ${s.gen}, ${s.hours} h of training, tau ${s.tau?.map((x) => Math.round(x)).join('/')}, updated ${s.updated}` : 'not started');
  if (existsSync(`${DIR}/train-log.txt`)) console.log(readFileSync(`${DIR}/train-log.txt`, 'utf8').trim().split('\n').slice(-8).join('\n'));
} else if (cmd === 'watch') {
  // a live view for anyone: is the new driver beating g288, and is it getting better?
  const bar = (f, w = 30) => { const n = Math.max(0, Math.min(w, Math.round(w * f))); return '[' + '#'.repeat(n) + '.'.repeat(w - n) + ']'; };
  const pc = (now, was) => (was ? Math.round((100 * (now - was)) / was) : 0);
  const verdict = (now, was, lowerBetter = true, tol = 3) => { const d = pc(now, was); if (Math.abs(d) < tol) return 'about the same'; return (d < 0) === lowerBetter ? 'BETTER' : 'worse'; };
  const hm = (h) => { const m = Math.max(0, Math.round(h * 60)); return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
  const show = () => {
    const s = existsSync(DIR + '/status.json') ? JSON.parse(readFileSync(DIR + '/status.json', 'utf8')) : null;
    const L = [];
    L.push('CORSO TRAINING - session ' + SESSION_NO + ': smoother than g288, and now safer too (red lights = crash, close calls cost)     ' + new Date().toLocaleTimeString());
    L.push('='.repeat(96));
    if (!s) { L.push('Not started yet.'); }
    else {
      const age = (Date.now() - Date.parse(s.updated)) / 1000, R = s.reviewHours ?? 12, h = s.hours;
      const t = s.trend ?? [], per = t.length ? (h * 3600) / Math.max(1, s.gen) : 0;
      const state = existsSync(PAUSE) ? 'PAUSED (node tools/program.mjs resume to go on)' : age > 180 ? 'NO NEWS FOR ' + Math.round(age) + ' s - check the "Corso training" window' : 'training';
      L.push('Status     ' + state);
      L.push('Progress   ' + h.toFixed(1) + ' h of ' + R + ' h  ' + bar(h / R) + ' ' + Math.round((100 * h) / R) + '%   generation ' + s.gen + (per ? '   about ' + Math.round(per / 60) + ' min a generation   review in ' + hm(R - h) : ''));
      const w = Object.entries(s.work ?? {}).filter(([, v]) => v.done < v.total);
      if (w.length) L.push('Right now  generation ' + s.genRunning + ': ' + w.map(([k, v]) => k + ' ' + Math.round((100 * v.done) / v.total) + '%').join(', '));
      L.push('');
      // the trend: best network against g288 on the same trips, generation by generation
      L.push('IS IT IMPROVING?   (best network vs g288 on the same trips; cost = everything bad per km: lower is better)');
      if (t.length) {
        const avg = (xs) => xs.reduce((p, q) => p + q, 0) / Math.max(1, xs.length);
        const last = t.slice(-10).map((x) => x.rel), prev = t.slice(-20, -10).map((x) => x.rel);
        const a1 = avg(last), a0 = prev.length ? avg(prev) : null;
        L.push('  Last ' + last.length + ' generations: the best network costs ' + Math.abs(a1).toFixed(0) + '% ' + (a1 <= 0 ? 'LESS' : 'MORE') + ' than g288 on the same trips' + (a0 === null ? '' : ' (the 10 before: ' + Math.abs(a0).toFixed(0) + '% ' + (a0 <= 0 ? 'less' : 'more') + ')'));
        L.push('  Trend: ' + (a0 === null ? 'too early to tell (needs 20 generations)' : a1 < a0 - 2 ? 'IMPROVING' : a1 > a0 + 2 ? 'slipping' : 'holding steady'));
      } else L.push('  Waiting for the first generation.');
      L.push('');
      // the honest test: 96 trips neither network has ever driven
      const v = (s.valHist ?? []).slice(-1)[0];
      L.push('LATEST FAIR TEST   (96 brand-new trips, both drivers on the same trips; every 10 generations)');
      if (v) {
        const row = (name, k, unit, lb = true) => '  ' + name.padEnd(26) + String(v.ref[k] ?? '-').padStart(8) + String(v.best[k] ?? '-').padStart(12) + ('  ' + (pc(v.best[k], v.ref[k]) > 0 ? '+' : '') + pc(v.best[k], v.ref[k]) + '%').padStart(9) + '   ' + verdict(v.best[k], v.ref[k], lb) + (unit ? '' : '');
        L.push('  (generation ' + v.gen + (v.heldOut ? ', the best as chosen before this test' : '') + ')' + ' '.repeat(v.heldOut ? 1 : 22) + 'g288    new best    change');
        L.push(row('Weaving (swerves a km)', 'weaving'));
        L.push(row('Stop-go (pumps a km, moving)', 'stopGo'));
        L.push(row('Crashes a trip', 'crashPerTrip') + '   (noisy: judge over several tests)');
        L.push(row('Red lights a trip', 'redPerTrip'));
        L.push(row('Close calls (s a km)', 'closeCallsPerKm'));
        L.push(row('Hanging back (m a km)', 'lagPerKm'));
        L.push(row('Overall cost a km', 'cost'));
        const all = s.valHist.slice(-5).map((x) => 'g' + x.gen + ' ' + (pc(x.best.cost, x.ref.cost) > 0 ? '+' : '') + pc(x.best.cost, x.ref.cost) + '%').join('  ');
        L.push('  Overall cost vs g288 in the recent tests: ' + all);
      } else L.push('  The first one runs at generation 10.');
      L.push('');
      // the plan's goals for a fully capable driver (the ones training can measure here)
      const best = s.summary?.best;
      L.push('GOALS              (from g288 toward the plan\'s gates for a fully capable driver)');
      if (best) {
        const goal = (name, now, from, to, unit) => '  ' + name.padEnd(26) + 'now ' + String(now).padStart(5) + unit + '   goal ' + to + unit + '   ' + bar((from - now) / (from - to), 20) + ' ' + Math.max(0, Math.round((100 * (from - now)) / (from - to))) + '%';
        // from g288's level to the gate, in this session's counts (stop-go: research/driving/session2/score-check.md)
        L.push(goal('Weaving', best.weaving, 85, 50, ' /km'));
        L.push(goal('Stop-go', best.stopGo, Number(ENV.STOPGO_G288 ?? 36), Number(ENV.TAU_T_MIN ?? 20), ' /km'));
        L.push('  Crashes: judged at the review in the app world (goal: under 2 incidents an hour; g288 has 3.8)');
      }
      L.push('  Training pushes below: weaving ' + s.tau?.[0] + ', stop-go ' + s.tau?.[1] + ' a km (these tighten as the best networks get there)');
      L.push('');
      if (s.summary?.note) L.push('Events     ' + s.summary.note);
      L.push('Networks   ' + s.elites + ' best kept, ' + s.probation + ' on probation, ' + s.fame + ' in the hall of fame' + ([1, 2, 3].some((i) => existsSync(DIR + '/cand-' + i + '.json')) ? '; candidates in ' + DIR : ''));
    }
    L.push('');
    L.push('Pause: node tools/program.mjs pause    Resume: node tools/program.mjs resume    (closing this view does not stop training)');
    process.stdout.write(String.fromCharCode(27) + '[2J' + String.fromCharCode(27) + '[H' + L.join(String.fromCharCode(10)) + String.fromCharCode(10));
  };
  show(); setInterval(show, 5000);
} else if (cmd === 'start') {
  rmSync(PAUSE, { force: true });
  writeFileSync(FLAG, '');
  awake();
  launch('Corso training', ENV);
  const watching = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'program.mjs watch' }).Count"], { encoding: 'utf8' }).stdout.trim() !== '0';
  const watch = `$Host.UI.RawUI.WindowTitle = 'Corso training - watch'; Set-Location -LiteralPath '${root.replace(/'/g, "''")}'; node tools/program.mjs watch`;
  if (!watching) spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand','${Buffer.from(watch, 'utf16le').toString('base64')}'`, 'utf16le').toString('base64')]);
  console.log(`training started in its own window ("Corso training"), with a live view ("Corso training - watch"); output in ${DIR}`);
} else if (cmd === 'arms') {
  // stage B: the arms side by side (PLAN.md 5.1, item 12)
  const names = (process.argv[3] ?? Object.keys(ARMS).join(',')).split(',');
  const free = freeCommitGB(), need = names.length * 1.6 + 2;
  let run = names;
  if (free < need) {
    // memory: at least 2 GB must stay free after the start (PLAN.md item 12); the control arm goes first
    run = names.filter((n) => n !== 'b0').slice(0, Math.max(1, Math.floor((free - 2) / 1.6)));
    console.log(`only ${free.toFixed(1)} GB of memory free (${need.toFixed(1)} wanted for ${names.length} arms): running ${run.join(', ')}`);
  }
  // the limits go on from stage A's checkpoint
  const from = JSON.parse(readFileSync(ARMS[run[0]].INIT_FROM, 'utf8'));
  rmSync(PAUSE, { force: true });
  writeFileSync(FLAG, '');
  awake();
  for (const n of run) launch('Corso training - ' + n, { ...ARMS[n], TAU_S: String(Math.round(from.tau[0])), TAU_T: String(Math.round(from.tau[1])), PAUSE_FILE: PAUSE });
  console.log(`stage B arms started: ${run.map((n) => `${n} (${ARMS[n].DIR})`).join(', ')}; limits from stage A ${from.tau.map(Math.round).join('/')}`);
} else if (cmd === 'arms-status') {
  for (const [n, a] of Object.entries(ARMS)) {
    const f = `${a.DIR}/status.json`;
    const s = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
    console.log(`${n}: ${s ? `${s.state}, generation ${s.gen}, ${s.hours} h, best elite ${s.summary?.best?.cost ?? '-'} cost/km (${s.summary?.bestVsYardstickThisGen ?? '-'}% vs g288 this generation); ${s.lastValidation || 'no validation yet'}` : 'not started'}`);
  }
} else console.log('node tools/program.mjs start | pause | resume | status | watch | arms [b0,b1,b2] | arms-status');

/** the trainer in its own PowerShell window, restarted from its checkpoint after an error stop (three within an hour end it) */
function launch(title, env) {
  const sets = Object.entries(env).map(([k, v]) => `$env:${k}='${v}'`).join('; ');
  const wait = `while (((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory / 1MB) -lt 5) { (Get-Date -Format HH:mm) + ' waiting for memory: ' + [math]::Round((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory / 1MB, 1) + ' GB free, 5 GB needed'; Start-Sleep 30 }`;
  const loop = `$starts = @(); while ($true) { ${wait}; node node_modules/tsx/dist/cli.mjs tools/race.ts; $code = $LASTEXITCODE; if ($code -eq 0 -or $code -eq 2) { break }; $now = Get-Date; $starts = @($starts | Where-Object { ($now - $_).TotalMinutes -lt 60 }) + $now; if ($starts.Count -ge 5) { 'Five error stops within an hour: training ends here.'; break }; 'The trainer stopped (exit ' + $code + '); restarting from the checkpoint in 10 s.'; Start-Sleep 10 }`;
  const inner = `$Host.UI.RawUI.WindowTitle = '${title}'; Set-Location -LiteralPath '${root.replace(/'/g, "''")}'; ${sets}; ${loop}; Remove-Item ${FLAG} -ErrorAction SilentlyContinue`;
  const outer = `Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand','${Buffer.from(inner, 'utf16le').toString('base64')}'`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(outer, 'utf16le').toString('base64')]);
}
/** the keep-awake helper, for as long as the training flag exists */
function awake() {
  spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/keep-awake.ps1', '-Flag', resolve(FLAG)], { stdio: 'ignore', detached: true }).unref();
}
/** free commit (GB): the PC has no page file, so this is the memory that is really left */
function freeCommitGB() {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'], { encoding: 'utf8' });
  return Number(r.stdout.trim()) / 1048576;
}
