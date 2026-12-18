// The laptop's half of tools/rig/rig-bench.mjs: copied to the laptop with every sitting and run there inside one SSH
// call (Windows ends a session's processes with it, so the server, the browser and the jobs all live in this one
// process). Not meant to be started by hand.
//
//   node .bin/rig-run.mjs <run id>        (in %USERPROFILE%\corso-rig; reads .runs/<run id>/run.json)
//
// It moves the objects that came with this sitting into the store (each checked against its hash), lays out the
// build as hard links in <worktree>-<build hash>\, serves it on 127.0.0.1 (with the dev server's capture endpoint),
// runs the jobs in the laptop's Chromium exactly as live-bench runs them on the desktop, and writes everything into
// .runs/<run id>/out for the desktop to pull back. Nothing it measures is a performance number.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const HOME = os.homedir();
const BASE = path.join(HOME, 'corso-rig');
const STORE = path.join(BASE, '.store');
const RUN_ID = process.argv[2];
if (!/^[a-z0-9-]+$/.test(RUN_ID ?? '')) { console.error('usage: node rig-run.mjs <run id>'); process.exit(2); }
const RUN = path.join(BASE, '.runs', RUN_ID);
const cfg = JSON.parse(fs.readFileSync(path.join(RUN, 'run.json'), 'utf8'));
const OUT = path.join(RUN, 'out');
fs.mkdirSync(path.join(OUT, 'files'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'capture'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const VISUAL = 'laptop: visual only, not a performance number';
const LOCK_OWNER = path.join(HOME, 'facet-rig', 'rig.lock', 'owner.txt');
const holds = () => { try { return fs.readFileSync(LOCK_OWNER, 'utf8').includes(cfg.who); } catch { return false; } };

const results = {
  laptop: VISUAL, rig: cfg.rig, query: cfg.query, root: cfg.root, build: cfg.build, started: new Date().toISOString(),
  freeGB: cfg.freeGB, jobs: [], console: [], consoleCounts: {}, pageErrors: [], requestsFailed: [], httpErrors: [],
};
const save = () => fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
let browser = null, server = null;
// (the GPU-timeout baseline: set once the build is laid out, read by finish)
let baseline = null, since = null;
const finish = async (code) => {
  save();
  try { await browser?.close(); } catch {}
  try { server?.close(); } catch {}
  if (cfg.events && baseline) {
    const fresh = gpuEvents(since, true).filter((e) => !baseline.has(e));
    if (fresh.length) stopForGpu(fresh, 'after the last job');
  }
  save();
  try { tidy(); } catch (e) { log(`tidy: ${e.message}`); }
  log(`done (${code})`);
  process.exit(code);
};

// ---- the objects that came with this sitting go into the store, each checked against its name (its hash)
const incoming = path.join(BASE, '.incoming', RUN_ID);
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
fs.mkdirSync(STORE, { recursive: true });
if (fs.existsSync(incoming)) {
  for (const name of fs.readdirSync(incoming)) {
    const f = path.join(incoming, name);
    if (sha(f) !== name) { results.error = `object ${name} arrived damaged`; log(`STOPPED: ${results.error}`); fs.rmSync(f, { force: true }); await finish(9); }
    fs.renameSync(f, path.join(STORE, name));
  }
  fs.rmSync(incoming, { recursive: true, force: true });
}

// ---- the build as hard links into the store, in its own folder (reused as it is by every sitting of this build)
const SITE = path.join(BASE, cfg.site);
const missing = cfg.manifest.filter(([, h]) => !fs.existsSync(path.join(STORE, h)));
if (missing.length) { results.error = `${missing.length} objects are missing from the store (first: ${missing[0][0]})`; log(`STOPPED: ${results.error}`); await finish(9); }
for (const [rel, h, size] of cfg.manifest) {
  const dst = path.join(SITE, ...rel.split('/'));
  if (!dst.startsWith(SITE + path.sep)) { results.error = `a path outside the build: ${rel}`; await finish(9); }
  try { if (fs.statSync(dst).size === size) continue; fs.rmSync(dst, { force: true }); } catch {}
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try { fs.linkSync(path.join(STORE, h), dst); } catch { fs.copyFileSync(path.join(STORE, h), dst); }
}
fs.writeFileSync(path.join(SITE, '.corso-manifest.json'), JSON.stringify(cfg.manifest.map(([, h]) => h)));
const now = new Date();
fs.utimesSync(SITE, now, now);
log(`build ${cfg.site}: ${cfg.manifest.length} files`);

// ---- GPU timeouts: the watchdog's reports (LiveKernelEvent 141) and the System log (141, 4101), before and after
// every job. Windows Error Reporting files every report again every few hours, so an event is new only by its name:
// the report folder, the log record, the dump file. Between jobs the folders and the log are read directly (a tenth
// of a second); the reports' dump names, which take PowerShell seconds to read, at the start and the end.
const ps = (script) => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='SilentlyContinue'\n${script}`, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 120000 }).stdout ?? '';
const WER = 'C:\\ProgramData\\Microsoft\\Windows\\WER';
const quickEvents = () => [
  ...['ReportQueue', 'ReportArchive'].flatMap((d) => { try { return fs.readdirSync(path.join(WER, d)).filter((n) => n.startsWith('Kernel_141')).map((n) => `report ${n}`); } catch { return []; } }),
  ...[...(spawnSync('wevtutil', ['qe', 'System', '/q:*[System[(EventID=141 or EventID=4101)]]', '/c:200', '/rd:true', '/f:xml'], { encoding: 'utf8', timeout: 60000 }).stdout ?? '')
    .matchAll(/<EventID[^>]*>(\d+)<\/EventID>[\s\S]*?<EventRecordID>(\d+)<\/EventRecordID>/g)].map((m) => `system ${m[1]} ${m[2]}`),
];
const dumpNames = (from) => ps(`
$f = @{LogName='Application';ProviderName='Windows Error Reporting';Id=1001}
${from ? `$f.StartTime = [datetime]'${from}'` : ''}
Get-WinEvent -FilterHashtable $f -MaxEvents 4000 | Where-Object { $_.Message -match 'P1: 141' } | ForEach-Object { [regex]::Matches($_.Message, 'WATCHDOG-\\d{8}-\\d{4}\\.dmp') | ForEach-Object { 'dump ' + $_.Value } }`).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const gpuEvents = (from, full) => [...quickEvents(), ...(full ? dumpNames(from) : [])];
const stopForGpu = (fresh, when) => {
  results.error = `GPU timeout on this laptop ${when}: ${fresh.join('; ')}`;
  results.gpuEvents = fresh;
  log(`STOPPED: ${results.error}`);
  // (the latch: no Corso sitting starts here again until it has been looked at and corso-rig\.stopped removed)
  fs.writeFileSync(path.join(BASE, '.stopped'), `${new Date().toISOString()} ${cfg.who} ${when}: ${fresh.join('; ')}\n`);
};
if (cfg.events) {
  since = ps('(Get-Date).ToString("s")').trim();
  baseline = new Set(gpuEvents(null, true));
  log(`GPU timeouts on record: ${baseline.size} (only new ones count)`);
}
const gpuCheck = (when) => {
  if (!baseline) return true;
  const fresh = gpuEvents(since, false).filter((e) => !baseline.has(e));
  if (!fresh.length) return true;
  stopForGpu(fresh, when);
  return false;
};

// ---- the server: the build at the root, plus what the dev server answers and a build does not (the capture
// endpoint, the load marks) and this sitting's token
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};
const body = (req, limit) => new Promise((res) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size <= limit) chunks.push(c); });
  req.on('end', () => res(size > limit ? null : Buffer.concat(chunks)));
});
const captured = [];
server = http.createServer(async (req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://rig').pathname); } catch { res.writeHead(400).end(); return; }
  if (req.method === 'POST' && p.startsWith('/__capture/')) {
    // (the dev server's rule: lower-case names of a-z, 0-9 and -, a JPEG of 8 MB at most)
    const name = /^\/__capture\/([a-z0-9][a-z0-9-]{0,60})\.jpg$/.exec(p)?.[1];
    if (!name) { res.writeHead(403).end(); return; }
    const b = await body(req, 8_000_000);
    if (!b || b[0] !== 0xff || b[1] !== 0xd8) { res.writeHead(400).end('expected a jpeg'); return; }
    fs.writeFileSync(path.join(OUT, 'capture', `${name}.jpg`), b);
    captured.push(`${name}.jpg`);
    res.end(`saved ${b.length} bytes`);
    return;
  }
  if (req.method === 'POST' && (p === '/__mark' || p.startsWith('/__drivelog/'))) { await body(req, 4_000_000); res.writeHead(204).end(); return; }
  if (p === `/review/${cfg.token}`) { res.writeHead(200, { 'content-type': 'text/plain' }).end(cfg.tokenText); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(SITE, ...p.split('/').filter(Boolean));
  let st = null;
  try { st = f.startsWith(SITE + path.sep) && fs.statSync(f); } catch {}
  if (!st || !st.isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-store' });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(f).pipe(res);
});
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));
log(`serving on 127.0.0.1:${port}`);

// ---- the browser: the laptop's Chromium (FACET's playwright and its launch switches: Direct3D 11, the GPU forced
// on, the high-performance adapter asked for, which on the XPS is the GTX 1050 Ti)
const require = createRequire(path.join(HOME, 'facet-rig', 'package.json'));
const { chromium } = require('playwright');
const ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(cfg.gpuDefault ? [] : ['--force_high_performance_gpu'])];
browser = await chromium.launch({ headless: true, args: ARGS });
results.browser = browser.version();
const context = await browser.newContext({ viewport: { width: 1891, height: 884 }, deviceScaleFactor: 1 });
// (which GPU draws, and how often a frame comes, read in a blank page of the same browser before the app loads: a
// frame rate over 66 Hz means nothing holds frames to the 60 Hz beat, and the sitting stops)
{
  const blank = await context.newPage();
  results.gpu = await blank.evaluate(() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); if (!g) return 'no webgl2'; const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'no debug ext'; });
  results.rafHz = Math.round(await blank.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); })) * 10) / 10;
  await blank.close();
}
log(`GPU ${results.gpu}; frames at ${results.rafHz} Hz; chromium ${results.browser}`);
if (/swiftshader|llvmpipe|software|no webgl/i.test(results.gpu)) { results.error = `no hardware WebGL2 here (${results.gpu})`; log(`STOPPED: ${results.error}`); await finish(5); }
if (cfg.expectGpu && !new RegExp(cfg.expectGpu, 'i').test(results.gpu)) { results.gpuWarning = `expected a ${cfg.expectGpu} GPU, drawing on ${results.gpu}`; log(`WARNING: ${results.gpuWarning}`); }
if (!(results.rafHz <= 66)) { results.error = `frames are not held to 60 Hz (${results.rafHz} Hz): not run uncapped`; log(`STOPPED: ${results.error}`); await finish(5); }

const page = await context.newPage();
const t0 = Date.now();
const atS = () => Math.round((Date.now() - t0) / 100) / 10;
page.on('console', (m) => {
  const type = m.type();
  results.consoleCounts[type] = (results.consoleCounts[type] ?? 0) + 1;
  if (results.console.length < 1500) { const l = m.location(); results.console.push({ atS: atS(), type, text: m.text().slice(0, 3000), ...(l?.url && { at: `${l.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, '')}:${l.lineNumber}` }) }); }
});
page.on('pageerror', (e) => { if (results.pageErrors.length < 300) results.pageErrors.push({ atS: atS(), error: String(e?.stack ?? e?.message ?? e).slice(0, 4000) }); });
page.on('requestfailed', (r) => { if (results.requestsFailed.length < 300) results.requestsFailed.push({ atS: atS(), url: r.url().replace(/^http:\/\/127\.0\.0\.1:\d+/, ''), failure: r.failure()?.errorText }); });
page.on('response', (r) => { if (r.status() >= 400 && results.httpErrors.length < 300) results.httpErrors.push({ atS: atS(), url: r.url().replace(/^http:\/\/127\.0\.0\.1:\d+/, ''), status: r.status() }); });
const cdpSession = await context.newCDPSession(page);
const cdp = (method, params = {}, timeoutMs = 60000) => {
  let t;
  return Promise.race([cdpSession.send(method, params), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout ${method}`)), timeoutMs); })]).finally(() => clearTimeout(t));
};
const ev = async (expr, timeoutS = 120) => {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, timeoutS * 1000);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

const url = `http://127.0.0.1:${port}/${cfg.query ? `?${cfg.query}` : ''}`;
results.url = url.replace(/^http:\/\/127\.0\.0\.1:\d+/, '');
log(`loading ${results.url}`);
await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
let ready = false;
for (let i = 0; i < cfg.readyS * 2 && !ready; i++) { await sleep(500); try { ready = await ev("document.body?.classList.contains('ready') && !!window.__milano", 5); } catch {} }
results.loadS = Math.round((Date.now() - t0) / 100) / 10;
// (the page itself, from its own origin, hands back this sitting's token, and its own index.html hashes to the one built)
let served = false, indexSha = '';
try { served = (await ev(`fetch('/review/${cfg.token}').then((r) => r.text())`, 10)) === cfg.tokenText; } catch {}
try { indexSha = await ev("fetch('./index.html', { cache: 'no-store' }).then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-256', b)).then((d) => [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join(''))", 10); } catch {}
results.proof = { token: served, indexSha, buildIndexSha: cfg.indexSha, scripts: await ev('[...document.scripts].map((s) => s.src.replace(location.origin, ""))', 10).catch(() => []) };
if (!served || indexSha !== cfg.indexSha) { results.error = `the page is not this build (token ${served ? 'ok' : 'wrong'}, index.html ${indexSha === cfg.indexSha ? 'ok' : 'differs'})`; log(`STOPPED: ${results.error}`); await finish(4); }
if (!ready) { results.error = `the page did not become ready in ${cfg.readyS} s`; log(`STOPPED: ${results.error}`); await finish(6); }
log(`ready after ${results.loadS} s (this build: token and index.html match)`);
const readyAt = Date.now();
// (every frame the app draws waits for 15 ms since the last one, always: a stepped helper cannot drive the GPU faster
// than 60 frames a second)
results.frameCap = await ev("(() => { const s = __milano.stage; if (!s.__rigCap) { const draw = s.render; let last = 0; s.render = function (dt) { const wait = last + 15 - performance.now(); if (wait > 0) { const end = performance.now() + wait; while (performance.now() < end); } last = performance.now(); return draw.call(this, dt); }; s.__rigCap = true; } return s.__rigCap; })()", 10);
// (the desktop look, held: the tier was asked for in the address (lite=0); here the stage is pinned at full detail and
// full resolution as the app's own stills pin it, which also holds the frame governor)
results.pinned = cfg.pin ? await ev("(() => { const s = __milano.stage; s.adapt = () => {}; s.dpr = 1; s.setQuality(4); s.resize(); return { lite: s.lite, quality: s.quality, dpr: s.dpr }; })()", 10) : false;
results.page = await ev("({ hidden: document.hidden, visibility: document.visibilityState, focus: document.hasFocus(), w: innerWidth, h: innerHeight, dpr: devicePixelRatio, readyAtMs: Math.round(window.__readyAt ?? -1), gpu: window.__milano.stage.gpuName, lite: window.__milano.stage.lite })");
results.desktopLook = !results.page.lite;
log('page', JSON.stringify(results.page));
if (results.page.lite) log('WARNING: the page runs the lite tier: these frames are NOT the desktop look');
try { results.marks = await ev('window.__loadMarks'); results.load = await ev('window.__loadReport ? window.__loadReport() : null'); } catch (e) { results.loadError = String(e.message ?? e); }
save();

// ---- the jobs, as live-bench runs them
const outFile = (rel) => path.join(OUT, 'files', ...rel.split('/'));
const picture = async (file) => {
  const png = file.endsWith('.png');
  const shot = await cdp('Page.captureScreenshot', png ? { format: 'png' } : { format: 'jpeg', quality: 90 });
  fs.mkdirSync(path.dirname(outFile(file)), { recursive: true });
  fs.writeFileSync(outFile(file), Buffer.from(shot.data, 'base64'));
};
const clip = async (seconds, dir) => {
  fs.mkdirSync(outFile(dir), { recursive: true });
  const frames = [];
  const onFrame = (p) => {
    const file = `${String(frames.length).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(outFile(dir), file), Buffer.from(p.data, 'base64'));
    frames.push({ file, t: p.metadata.timestamp });
    cdpSession.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  };
  cdpSession.on('Page.screencastFrame', onFrame);
  await cdp('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
  await sleep(seconds * 1000);
  await cdp('Page.stopScreencast');
  cdpSession.off('Page.screencastFrame', onFrame);
  fs.writeFileSync(path.join(outFile(dir), 'frames.json'), JSON.stringify(frames));
  return frames.length;
};
const tier = async () => { try { return (await ev('window.__milano.stage.lite', 5)) ? 'lite' : 'desktop'; } catch { return '?'; } };
const jobsAt = Date.now();
for (const j of cfg.jobs) {
  if (!holds()) { results.error = `the laptop's lock was lost before "${j.name}"`; log(`STOPPED: ${results.error}`); await finish(7); }
  if (!gpuCheck(`before "${j.name}"`)) await finish(8);
  const s = Date.now();
  const errorsBefore = results.pageErrors.length;
  try {
    if (j.shotAtS !== undefined && !j.expr) {
      const wait = readyAt + j.shotAtS * 1000 - Date.now();
      if (wait > 0) await sleep(wait);
      await picture(j.file);
      results.jobs.push({ name: j.name, laptop: VISUAL, atS: Math.round((Date.now() - readyAt) / 100) / 10, file: j.file, tier: await tier() });
      log(`${j.name}: ${j.file}`);
    } else if (j.heap) {
      await cdp('HeapProfiler.enable');
      await cdp('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      const value = await ev(j.expr, j.timeoutS ?? 120);
      const { profile } = await cdp('HeapProfiler.stopSampling');
      const by = new Map();
      let total = 0;
      const walk = (n, from) => {
        const f = n.callFrame, at = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
        if (n.selfSize) { total += n.selfSize; const e = by.get(at) ?? { bytes: 0, via: from }; e.bytes += n.selfSize; by.set(at, e); }
        for (const c of n.children ?? []) walk(c, at);
      };
      walk(profile.head, '');
      const top = [...by].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, j.top ?? 40).map(([at, e]) => ({ at, kB: Math.round(e.bytes / 1024), via: e.via }));
      results.jobs.push({ name: j.name, laptop: VISUAL, ms: Date.now() - s, totalMB: Math.round(total / 104857.6) / 10, top, value });
      log(`${j.name}: ${Math.round(total / 1048576)} MB allocated`);
    } else {
      const value = j.expr ? await ev(j.expr, j.timeoutS ?? 120) : null;
      if (j.file) await picture(j.file);
      const frames = j.clip ? await clip(j.clip.seconds, j.clip.dir) : undefined;
      const vis = await ev('document.visibilityState');
      results.jobs.push({ name: j.name, laptop: VISUAL, ms: Date.now() - s, visibilityAfter: vis, value, ...(j.file && { file: j.file }), ...(j.clip && { frames }), tier: await tier() });
      log(`${j.name}: done in ${Math.round((Date.now() - s) / 1000)} s (${vis})`);
    }
  } catch (e) {
    results.jobs.push({ name: j.name, laptop: VISUAL, ms: Date.now() - s, error: String(e.message ?? e) });
    log(`${j.name}: ERROR ${e.message ?? e}`);
  }
  const last = results.jobs[results.jobs.length - 1];
  if (results.pageErrors.length > errorsBefore) last.pageErrors = results.pageErrors.length - errorsBefore;
  if (last.tier === 'lite') log(`WARNING: "${j.name}" ended on the lite tier: not the desktop look`);
  save();
}
results.jobsS = Math.round((Date.now() - jobsAt) / 100) / 10;
results.captured = captured;
const c = results.consoleCounts;
log(`console: ${c.error ?? 0} errors, ${c.warning ?? 0} warnings, ${results.pageErrors.length} uncaught, ${results.httpErrors.length} HTTP errors, ${results.requestsFailed.length} failed requests`);
await finish(0);

/** old builds out (the newest six are kept), and the store down to what the kept builds use */
function tidy() {
  const sites = fs.readdirSync(BASE, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && /-[0-9a-f]{12}$/.test(d.name))
    .map((d) => ({ name: d.name, at: fs.statSync(path.join(BASE, d.name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const s of sites.slice(6)) fs.rmSync(path.join(BASE, s.name), { recursive: true, force: true });
  const live = new Set();
  for (const s of sites.slice(0, 6)) { try { for (const h of JSON.parse(fs.readFileSync(path.join(BASE, s.name, '.corso-manifest.json'), 'utf8'))) live.add(h); } catch {} }
  // (what sittings that were cut off left behind, after six hours)
  for (const d of ['.runs', '.incoming']) {
    const dir = path.join(BASE, d);
    for (const n of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (n !== RUN_ID && Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 6 * 3600e3) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
  }
  if (!live.size) return;
  let gone = 0;
  for (const h of fs.readdirSync(STORE)) if (!live.has(h)) { fs.rmSync(path.join(STORE, h), { force: true }); gone++; }
  if (gone) log(`store: ${gone} objects no kept build uses were removed`);
}
