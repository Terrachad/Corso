// Live frame-interval run of Corso in a real, on-screen Chrome window (fresh profile, vsync on, nothing uncapped).
// Starts the review server (tools/world/vite.config.ts, port 5197 or CORSO_SITE_PORT) of this worktree if it is not already up, opens one Chrome window at
// 1891x884, loads the page once (a new window, never a reload), runs the jobs in order, writes the results, closes
// Chrome and the server it started.
//
//   node tools/perf/live-bench.mjs <query> <jobs.json> <out.json>   (e.g. "v=next" tools/perf/jobs-default.json review/live.json)
//     query: the page's query string, e.g. "v=next" or "v=next&cull=0"
//     jobs.json: [{ "name": "...", "expr": "<JS evaluated in the page, may return a promise>", "timeoutS": 120 }]
//
// It refuses to start when commit headroom is under 6 GB or bf6.exe is running.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const [query, jobsFile, outFile] = process.argv.slice(2);
if (!query || !jobsFile || !outFile) { console.error('usage: node live-bench.mjs <query> <jobs.json> <out.json>'); process.exit(2); }
// (the checkout this script lies in, or CORSO_ROOT; the lock is the main checkout's, which every worktree shares)
const ROOT = process.env.CORSO_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..').split('\\').join('/');
const LOCKROOT = resolve(spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(), '..').split('\\').join('/');
// (CORSO_KEEP_LOCK=1: the sitting already holds the lock as corso-world and keeps it after the run)
const KEEP = process.env.CORSO_KEEP_LOCK === '1';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// (several sittings may run at once, each on its own port)
const SITE = Number(process.env.CORSO_SITE_PORT ?? 5197);
// (the debugging port is the one this Chrome picks for itself, read from its own profile: a fixed port can be held
// by something else, such as an adb forward to a phone, and the harness would drive that instead)
let PORT = 0;
const profile = join(tmpdir(), 'corso-live-bench-profile');
const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---- the desktop's browser lock, shared with the other project on this PC (tools/perf/desk-lock.sh): wait in line
const release = () => spawnSync('bash', ['tools/perf/desk-lock.sh', KEEP ? 'status' : 'release', 'world'], { cwd: LOCKROOT, stdio: 'inherit' });
log('taking the desktop browser lock');
spawnSync('bash', ['tools/perf/desk-lock.sh', 'acquire', 'world'], { cwd: LOCKROOT, stdio: 'inherit' });

// ---- guards, with the lock held (no other browser of ours loads meanwhile): commit headroom may wait up to 30 min
const ps = (cmd) => spawnSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).stdout.trim();
const headroom = () => Number(ps("$c=(Get-Counter '\\Memory\\Committed Bytes','\\Memory\\Commit Limit').CounterSamples; [math]::Round(($c[1].CookedValue-$c[0].CookedValue)/1GB,1)"));
let head = headroom();
for (let i = 0; i < 90 && !(head >= 6); i++) {
  if (i % 6 === 0) log(`commit headroom ${head} GB, waiting for 6`);
  await sleep(20000);
  head = headroom();
}
const bf6 = ps('(Get-Process bf6 -ErrorAction SilentlyContinue | Measure-Object).Count');
log(`commit headroom ${head} GB, bf6 processes ${bf6}`);
if (!(head >= 6)) { console.error(`REFUSED: commit headroom ${head} GB < 6 after 30 minutes`); release(); process.exit(3); }
if (bf6 !== '0') { console.error('REFUSED: bf6.exe is running'); release(); process.exit(3); }

// ---- the review server
const up = async () => { try { const r = await fetch(`http://localhost:${SITE}/`); return r.ok; } catch { return false; } };
let vite = null;
if (!(await up())) {
  log('starting the review server');
  vite = spawn(process.execPath, [`${ROOT}/node_modules/vite/bin/vite.js`, ROOT, '--config', `${ROOT}/tools/world/vite.config.ts`], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 120 && !(await up()); i++) await sleep(500);
  if (!(await up())) { console.error('the review server did not come up'); vite.kill(); process.exit(4); }
}

// ---- Chrome
// (the last run's Chrome can still be letting go of its profile: Windows refuses the removal for a moment)
rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
mkdirSync(profile, { recursive: true });
const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-sync', '--window-position=0,0', '--window-size=1920,1080', '--new-window', 'about:blank',
], { stdio: 'ignore' });
const results = { query, started: new Date().toISOString(), headroomGB: head, jobs: [] };
const finish = async (code) => {
  writeFileSync(outFile, JSON.stringify(results, null, 2));
  try { await cdp('Browser.close', {}, true); } catch {}
  await sleep(1500);
  spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
  if (vite) vite.kill();
  spawnSync('bash', ['tools/perf/desk-lock.sh', KEEP ? 'status' : 'release', 'world'], { cwd: LOCKROOT, stdio: 'inherit' });
  log(`wrote ${outFile}`);
  process.exit(code);
};

let ws, browserWs, seq = 0;
const waiting = new Map();
const open = (url) => new Promise((res, rej) => {
  const s = new WebSocket(url);
  s.onopen = () => res(s);
  s.onerror = (e) => rej(e);
  s.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
});
const cdp = (method, params = {}, browser = false, timeoutMs = 60000) => new Promise((res, rej) => {
  const id = ++seq;
  const t = setTimeout(() => { waiting.delete(id); rej(new Error(`timeout ${method}`)); }, timeoutMs);
  waiting.set(id, (d) => { clearTimeout(t); d.error ? rej(new Error(`${method}: ${d.error.message}`)) : res(d.result); });
  (browser ? browserWs : ws).send(JSON.stringify({ id, method, params }));
});

let targets = null;
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 60 && !PORT; i++) { try { PORT = Number(readFileSync(portFile, 'utf8').split(/\r?\n/)[0]); } catch { await sleep(500); } }
if (!PORT) { console.error('Chrome did not write its debugging port'); await finish(5); }
log(`debugging port ${PORT} (this Chrome's own)`);
for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(500); } }
if (!targets) { console.error('Chrome did not open its debugging port'); await finish(5); }
const page = targets.find((t) => t.type === 'page');
const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
browserWs = await open(ver.webSocketDebuggerUrl);
ws = await open(page.webSocketDebuggerUrl);
await cdp('Page.enable');
await cdp('Page.bringToFront');
await cdp('Emulation.setDeviceMetricsOverride', { width: 1891, height: 884, deviceScaleFactor: 1, mobile: false });
const url = `http://localhost:${SITE}/?${query}`;
log(`loading ${url}`);
const t0 = Date.now();
await cdp('Page.navigate', { url });
const ev = async (expr, timeoutS = 120) => {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, false, timeoutS * 1000);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
let ready = false;
for (let i = 0; i < 360 && !ready; i++) { await sleep(500); try { ready = await ev("document.body?.classList.contains('ready') && !!window.__milano", 5); } catch {} }
results.loadS = Math.round((Date.now() - t0) / 100) / 10;
if (!ready) { results.error = 'the page did not become ready in 180 s'; await finish(6); }
log(`ready after ${results.loadS} s`);
const readyAt = Date.now();
results.page = await ev("({ hidden: document.hidden, visibility: document.visibilityState, focus: document.hasFocus(), w: innerWidth, h: innerHeight, dpr: devicePixelRatio, readyAtMs: Math.round(window.__readyAt ?? -1), gpu: window.__milano.stage.gpuName })");
log('page', JSON.stringify(results.page));
for (const j of jobs) {
  const s = Date.now();
  try {
    // (a screenshot job: { name, shotAtS, file }: the window as shown, that many seconds after the page was ready)
    if (j.shotAtS !== undefined) {
      const wait = readyAt + j.shotAtS * 1000 - Date.now();
      if (wait > 0) await sleep(wait);
      const shot = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
      writeFileSync(join(ROOT, j.file), Buffer.from(shot.data, 'base64'));
      results.jobs.push({ name: j.name, atS: Math.round((Date.now() - readyAt) / 100) / 10, file: j.file });
      log(`${j.name}: ${j.file}`);
      continue;
    }
    const value = await ev(j.expr, j.timeoutS ?? 120);
    const vis = await ev('document.visibilityState');
    results.jobs.push({ name: j.name, ms: Date.now() - s, visibilityAfter: vis, value });
    log(`${j.name}: done in ${Math.round((Date.now() - s) / 1000)} s (${vis})`);
  } catch (e) {
    results.jobs.push({ name: j.name, ms: Date.now() - s, error: String(e.message ?? e) });
    log(`${j.name}: ERROR ${e.message ?? e}`);
  }
  writeFileSync(outFile, JSON.stringify(results, null, 2));
}
await finish(0);
