// Live frame-interval run of Corso in a real, on-screen Chrome window (fresh profile, vsync on, nothing uncapped).
// Starts its own review server (vite, no hot reload) on a port no other server holds, opens one Chrome window at
// 1891x884, loads the page once (a new window, never a reload), runs the jobs in order, writes the results, closes
// Chrome and the server it started.
//
//   node tools/perf/live-bench.mjs <query> <jobs.json> <out.json>   (e.g. "v=next" tools/perf/jobs-default.json review/live.json)
//     query: the page's query string, e.g. "v=next" or "v=next&cull=0"
//     jobs.json: [{ "name": "...", "expr": "<JS evaluated in the page, may return a promise>", "timeoutS": 120 }]
//     A job with "file" also saves the window as shown, interface included (.png or .jpg), once its expression has
//     resolved or "shotAtS" seconds after the page was ready. A job with "clip": { "seconds", "dir" } records the
//     window's frames for that long after its expression, as numbered JPEGs with their times in dir/frames.json.
//     A job with "keys" presses those keys first, as the keyboard does (["Enter", "w", ...]; "hold:w:800" holds w
//     for 800 ms), so focus moves and buttons are pressed the way a person's keys would.
//     A job with "size": "844x390" sets the window's size first (a phone turned, say), so one sitting can show
//     several sizes.
//   CORSO_SIZE=390x844: the window's size in CSS pixels (1891x884 by default, the owner's window).
//   CORSO_LOAD_SHOTS=1,4,8 [CORSO_LOAD_DIR=review/x]: pictures of the window that many seconds into the load.
//
// It refuses to start when commit headroom is under 6 GB or bf6.exe is running.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';

const [query, jobsFile, outFile] = process.argv.slice(2);
if (!query || !jobsFile || !outFile) { console.error('usage: node live-bench.mjs <query> <jobs.json> <out.json>'); process.exit(2); }
// (the checkout this script lies in is the one it serves and writes to: the main one on its review port, a git
// worktree on the harness's own port with its own dependency cache, tools/perf/vite.config.ts. The lock is shared.)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..').split('\\').join('/');
// (the main checkout: the one every worktree's git directory belongs to)
const MAIN = resolve(spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(), '..').split('\\').join('/');
const WORKTREE = ROOT.toLowerCase() !== MAIN.toLowerCase();
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// (the page's port: CORSO_PORT if given, else one derived from this checkout's path, so two checkouts never share
// one; a port another server already holds is never used, the next free one is: a server this run did not start
// may be another checkout's, serving other code)
const pathPort = 5300 + [...ROOT.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 500;
const portFree = (port) => Promise.all(['127.0.0.1', '::1'].map((host) => new Promise((res) => {
  const srv = createServer().once('error', (e) => res(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT')).once('listening', () => srv.close(() => res(true)));
  srv.listen(port, host);
}))).then((a) => a.every(Boolean));
let SITE = Number(process.env.CORSO_PORT ?? pathPort);
// (the debugging port is the one this Chrome picks for itself, read from its own profile: a fixed port can be held
// by something else, such as an adb forward to a phone, and the harness would drive that instead)
let PORT = 0;

const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// (each run its own name in the queue: two runs under one name would both think they hold it)
const LOCK_NAME = `bench-${process.pid}`;
// ---- the desktop's browser lock, shared with the other project on this PC (tools/perf/desk-lock.sh): wait in line
// (CORSO_LOCK_AS=<who>: a sitting that already holds the lock under its own name runs under it and keeps it after)
const WHO = process.env.CORSO_LOCK_AS ?? LOCK_NAME, KEEP = !!process.env.CORSO_LOCK_AS;
const release = () => KEEP || spawnSync('bash', ['tools/perf/desk-lock.sh', 'release', WHO], { cwd: ROOT, stdio: 'inherit' });
log('taking the desktop browser lock');
// (a run of its own passes its pid: the lock is given back if it dies; under a sitting's name the sitting keeps it)
spawnSync('bash', ['tools/perf/desk-lock.sh', 'acquire', WHO, ...(KEEP ? [] : [String(process.pid)])], { cwd: ROOT, stdio: 'inherit' });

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

// ---- the review server: always this run's own, on a free port, and proven to serve this checkout
for (let i = 0; i < 50 && !(await portFree(SITE)); i++) {
  if (process.env.CORSO_PORT) { console.error(`REFUSED: port ${SITE} (CORSO_PORT) is held by another server`); release(); process.exit(4); }
  SITE++;
}
if (!(await portFree(SITE))) { console.error('REFUSED: no free port for the review server'); release(); process.exit(4); }
// (one profile per port: a second Chrome given a profile already open hands its window to the first, and the run
// would drive another checkout's page)
const profile = join(tmpdir(), `corso-live-bench-profile-${SITE}`);
// (a file only this run knows, written into the checkout it serves: the server and then the page must hand it back)
const TOKEN = `bench-token-${process.pid}-${Date.now()}.txt`, tokenText = `${ROOT} ${process.pid} ${Math.random()}`;
mkdirSync(join(ROOT, 'review'), { recursive: true });
writeFileSync(join(ROOT, 'review', TOKEN), tokenText);
const dropToken = () => { try { rmSync(join(ROOT, 'review', TOKEN), { force: true }); } catch {} };
const up = async () => { try { const r = await fetch(`http://localhost:${SITE}/`); return r.ok; } catch { return false; } };
const ours = async () => { try { const r = await fetch(`http://localhost:${SITE}/review/${TOKEN}`); return r.ok && (await r.text()) === tokenText; } catch { return false; } };
log(`starting the review server on ${SITE}`);
const vite = spawn(process.execPath, [`${ROOT}/node_modules/vite/bin/vite.js`, ...(WORKTREE ? [] : [ROOT]), '--config', `${ROOT}/${WORKTREE ? 'tools/perf/vite.config.ts' : 'vite.review.config.ts'}`, '--port', String(SITE), '--strictPort'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, CORSO_PORT: String(SITE) } });
for (let i = 0; i < 120 && !(await up()); i++) await sleep(500);
if (!(await up())) { console.error('the review server did not come up'); vite.kill(); dropToken(); release(); process.exit(4); }
if (!(await ours())) { console.error(`REFUSED: the server on ${SITE} does not serve this checkout (${ROOT})`); vite.kill(); dropToken(); release(); process.exit(4); }

// ---- Chrome
// (CORSO_KEEP_PROFILE=1: the profile of the run before is kept, with its shader cache: a second visit)
if (!process.env.CORSO_KEEP_PROFILE) rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-sync', '--window-position=0,0', '--window-size=1920,1080', '--new-window', 'about:blank',
  // (a window covered by another is otherwise taken as hidden: its timers slow to one a second and a stepped proof
  // of 1,200 frames never ends. Uncovered, these change nothing)
  '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
], { stdio: 'ignore' });
const results = { query, root: ROOT, started: new Date().toISOString(), headroomGB: head, jobs: [] };
const finish = async (code) => {
  writeFileSync(outFile, JSON.stringify(results, null, 2));
  try { await cdp('Browser.close', {}, true); } catch {}
  await sleep(1500);
  spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
  vite.kill();
  dropToken();
  release();
  log(`wrote ${outFile}`);
  process.exit(code);
};

let ws, browserWs, seq = 0;
const waiting = new Map();
// (the page's events by method: the screencast's frames arrive this way)
const listeners = new Map();
const open = (url) => new Promise((res, rej) => {
  const s = new WebSocket(url);
  s.onopen = () => res(s);
  s.onerror = (e) => rej(e);
  s.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); }
    else if (d.method) listeners.get(d.method)?.(d.params);
  };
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
const [VW, VH] = (process.env.CORSO_SIZE ?? '1891x884').split('x').map(Number);
await cdp('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
const url = `http://localhost:${SITE}/?${query}`;
log(`loading ${url}`);
const t0 = Date.now();
await cdp('Page.navigate', { url });
const ev = async (expr, timeoutS = 120) => {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, false, timeoutS * 1000);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
/** the window as shown, interface and all (the page's own helpers read the canvas only) */
const picture = async (file) => {
  const png = file.endsWith('.png');
  const shot = await cdp('Page.captureScreenshot', png ? { format: 'png' } : { format: 'jpeg', quality: 90 });
  mkdirSync(dirname(join(ROOT, file)), { recursive: true });
  writeFileSync(join(ROOT, file), Buffer.from(shot.data, 'base64'));
};
/** keys as the keyboard sends them: "Enter", "Escape", "Tab", "ArrowUp", a letter; "hold:w:800" holds w 800 ms */
const KEY = { Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], Tab: [9, 'Tab'], ' ': [32, 'Space', ' '], ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'] };
const press = async (spec) => {
  const [, held, ms] = /^hold:(.+):(\d+)$/.exec(spec) ?? [null, spec, 0];
  const shift = held.startsWith('Shift+'), key = shift ? held.slice(6) : held;
  const [code, name, text] = KEY[key] ?? [key.toUpperCase().charCodeAt(0), `Key${key.toUpperCase()}`, key];
  const base = { key, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
  await cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text && { text, unmodifiedText: text }) });
  await sleep(Number(ms) || 40);
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(60);
};
let ready = false;
const loadShots = (process.env.CORSO_LOAD_SHOTS ?? '').split(',').filter(Boolean).map(Number);
for (let i = 0; i < 360 && !ready; i++) {
  await sleep(500);
  const at = (Date.now() - t0) / 1000;
  while (loadShots.length && loadShots[0] <= at) { const s = loadShots.shift(); try { await picture(`${process.env.CORSO_LOAD_DIR ?? 'review'}/load-${String(s).padStart(2, '0')}s.jpg`); } catch {} }
  try { ready = await ev("document.body?.classList.contains('ready') && !!window.__milano", 5); } catch {}
}
results.loadS = Math.round((Date.now() - t0) / 100) / 10;
// (the page itself, from its own origin, hands the token back: it is this checkout's page)
let served = false;
try { served = (await ev(`fetch('/review/${TOKEN}').then((r) => r.text())`, 10)) === tokenText; } catch {}
if (!served) { results.error = `the page at ${SITE} is not this checkout's`; log(`STOPPED: ${results.error}`); await finish(4); }
if (!ready) { results.error = 'the page did not become ready in 180 s'; await finish(6); }
log(`ready after ${results.loadS} s`);
const readyAt = Date.now();
results.page = await ev("({ hidden: document.hidden, visibility: document.visibilityState, focus: document.hasFocus(), w: innerWidth, h: innerHeight, dpr: devicePixelRatio, readyAtMs: Math.round(window.__readyAt ?? -1), gpu: window.__milano.stage.gpuName })");
log('page', JSON.stringify(results.page));
// (the load's own account: every stage's mark, and with ?perf=load what the graphics side held the thread for)
try { results.marks = await ev('window.__loadMarks'); results.load = await ev('window.__loadReport ? window.__loadReport() : null'); } catch (e) { results.loadError = String(e.message ?? e); }
/** the window's frames as the compositor hands them over, for `seconds`; each frame is acknowledged at once so the
 *  next one comes, and its time is kept so the frames can be laid out on a steady clock afterwards */
const clip = async (seconds, dir) => {
  mkdirSync(join(ROOT, dir), { recursive: true });
  const frames = [];
  listeners.set('Page.screencastFrame', (p) => {
    const file = `${String(frames.length).padStart(4, '0')}.jpg`;
    writeFileSync(join(ROOT, dir, file), Buffer.from(p.data, 'base64'));
    frames.push({ file, t: p.metadata.timestamp });
    cdp('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  });
  await cdp('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
  await sleep(seconds * 1000);
  await cdp('Page.stopScreencast');
  listeners.delete('Page.screencastFrame');
  writeFileSync(join(ROOT, dir, 'frames.json'), JSON.stringify(frames));
  return frames.length;
};
// (the lock is checked before every job: a run that finds it taken from under it stops, rather than measure a
// desktop another browser shares)
const holds = () => spawnSync('bash', ['tools/perf/desk-lock.sh', 'holds', WHO], { cwd: ROOT }).status === 0;
// (the desktop is the owner's: the bench window may be covered or minimised now and then, and a hidden page draws
// no frames, so its jobs would wait out their time. Before every job a hidden window is brought back (restored and
// fronted) and the job waits until the page is on screen; a job the window was hidden during is run once more)
const visible = async () => { try { return (await ev('document.visibilityState', 5)) === 'visible'; } catch { return false; } };
const refront = async () => {
  try {
    const { windowId } = await cdp('Browser.getWindowForTarget', { targetId: page.id }, true);
    await cdp('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }, true);
  } catch {}
  try { await cdp('Page.bringToFront'); } catch {}
};
const onScreen = async (name) => {
  if (await visible()) return true;
  log(`${name}: the window is hidden, bringing it back`);
  for (let i = 0; i < 120; i++) { await refront(); await sleep(5000); if (await visible()) { log(`${name}: on screen again`); await sleep(2000); return true; } }
  return false;
};
// (the page counts the times it was hidden: a job that saw one is not a reading)
await ev("window.__benchHides = 0, document.addEventListener('visibilitychange', () => { if (document.hidden) window.__benchHides++; }), true");
const hides = async () => { try { return await ev('window.__benchHides', 5); } catch { return -1; } };
// (CORSO_TEST_HIDE=<n>: the window is minimised as job n starts, to try the above)
const TEST_HIDE = process.env.CORSO_TEST_HIDE === undefined ? -1 : Number(process.env.CORSO_TEST_HIDE);
const minimise = async () => {
  const { windowId } = await cdp('Browser.getWindowForTarget', { targetId: page.id }, true);
  await cdp('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } }, true);
};
const run = async (j, s) => {
  // (a picture job without an expression: the window that many seconds after the page was ready)
  if (j.shotAtS !== undefined && !j.expr) {
    const wait = readyAt + j.shotAtS * 1000 - Date.now();
    if (wait > 0) await sleep(wait);
    await picture(j.file);
    results.jobs.push({ name: j.name, atS: Math.round((Date.now() - readyAt) / 100) / 10, file: j.file });
    log(`${j.name}: ${j.file}`);
    return;
  }
  // (an allocation job: { name, expr, heap: true }: the engine's sampling heap profiler runs while the expression
  // does, and what was allocated is listed by function, largest first. Diagnosis only: sampling slows the page a
  // little, so no frame time from such a job is a reading)
  if (j.heap) {
    await cdp('HeapProfiler.enable');
    await cdp('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const value = await ev(j.expr, j.timeoutS ?? 120);
    const { profile } = await cdp('HeapProfiler.stopSampling');
    const by = new Map();
    let total = 0;
    const walk = (n, path) => {
      const f = n.callFrame, at = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
      if (n.selfSize) { total += n.selfSize; const e = by.get(at) ?? { bytes: 0, via: path }; e.bytes += n.selfSize; by.set(at, e); }
      for (const c of n.children ?? []) walk(c, at);
    };
    walk(profile.head, '');
    const top = [...by].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, j.top ?? 40).map(([at, e]) => ({ at, kB: Math.round(e.bytes / 1024), via: e.via }));
    results.jobs.push({ name: j.name, ms: Date.now() - s, totalMB: Math.round(total / 104857.6) / 10, top, value });
    log(`${j.name}: ${Math.round(total / 1048576)} MB allocated`);
    writeFileSync(outFile, JSON.stringify(results, null, 2));
    return;
  }
  if (j.size) {
    const [w, h] = String(j.size).split('x').map(Number);
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(700);
  }
  for (const k of j.keys ?? []) await press(k);
  if (j.waitS) await sleep(j.waitS * 1000);
  const value = j.expr ? await ev(j.expr, j.timeoutS ?? 120) : null;
  if (j.file) await picture(j.file);
  const frames = j.clip ? await clip(j.clip.seconds, j.clip.dir) : undefined;
  const vis = await ev('document.visibilityState');
  results.jobs.push({ name: j.name, ms: Date.now() - s, visibilityAfter: vis, value, ...(j.file && { file: j.file }), ...(j.clip && { frames }) });
  log(`${j.name}: done in ${Math.round((Date.now() - s) / 1000)} s (${vis})`);
};
for (let n = 0; n < jobs.length; n++) {
  const j = jobs[n];
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(await onScreen(j.name))) { results.jobs.push({ name: j.name, error: 'the window stayed hidden for 10 minutes' }); break; }
    if (!holds()) { results.error = `the desktop lock was lost before "${j.name}"`; log(`STOPPED: ${results.error}`); await finish(7); }
    const s = Date.now(), h0 = await hides();
    if (n === TEST_HIDE && attempt === 0) { await minimise(); log(`${j.name}: (test) the window minimised`); }
    try {
      await run(j, s);
      if (attempt === 0 && (await hides()) > h0) { results.jobs.pop(); log(`${j.name}: the window was hidden during it, again`); continue; }
      break;
    } catch (e) {
      if (attempt === 0 && (await hides()) > h0) { log(`${j.name}: ERROR while the window was hidden (${e.message ?? e}), again`); continue; }
      results.jobs.push({ name: j.name, ms: Date.now() - s, error: String(e.message ?? e) });
      log(`${j.name}: ERROR ${e.message ?? e}`);
      break;
    }
  }
  writeFileSync(outFile, JSON.stringify(results, null, 2));
}
await finish(0);
