// Corso on one of the two laptops ("rigs"): the jobs of tools/perf/live-bench.mjs, the same file and the same verbs,
// run in the laptop's own Chromium on this worktree's production build, so a visual check does not wait in the
// desktop browser's queue. For frames, clips, captures and the console. Nothing a laptop measures is a performance
// number, and every result says so.
//
//   node tools/rig/rig-bench.mjs <dell|xps|any> <query> <jobs.json> <out.json>
//     run from the worktree whose build should be checked (this script may be another checkout's copy); the query may
//     be "" (the plain address). `any` takes whichever laptop is free first.
//   node tools/rig/rig-bench.mjs status               each laptop: answering, its lock, free memory, a GPU stop
//   node tools/rig/rig-bench.mjs unlock <dell|xps>    gives back a Corso lock whose sitting is gone
//   node tools/rig/rig-bench.mjs clear-stop <dell|xps> lets Corso sittings start again after a GPU timeout was looked at
//
// A sitting: the build (vite, into review/ of the worktree, never on C:), the laptop's lock (the one FACET's rig jobs
// take: facet-rig\rig.lock; a busy lock is waited for, never skipped), only the files the laptop does not hold yet,
// one SSH call that serves the build and runs the jobs (tools/rig/rig-run.mjs), the frames and the results pulled
// back into the worktree, the lock given back. See tools/rig/README.md.
//
// The laptops' addresses and keys are not in this repository: .rig.json in the main checkout (kept out of git) names
// the rig helper script that knows them and each laptop's network name, expected GPU and memory floor.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, readdirSync, renameSync, copyFileSync, utimesSync } from 'node:fs';
import { join, resolve, dirname, relative, basename, isAbsolute, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import os from 'node:os';

const SELF = fileURLToPath(import.meta.url);
const HERE = dirname(SELF);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const VISUAL = 'laptop: visual only, not a performance number';

// ---- (internal) the production build of a checkout, without its public folder (that is shipped from the checkout)
if (process.argv[2] === '--build') {
  const [root, outDir] = process.argv.slice(3);
  const vite = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
  await vite.build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', clearScreen: false, build: { outDir, emptyOutDir: true, copyPublicDir: false, reportCompressedSize: false } });
  process.exit(0);
}

const usage = () => { console.error('usage: node tools/rig/rig-bench.mjs <dell|xps|any> <query> <jobs.json> <out.json>\n       node tools/rig/rig-bench.mjs status | unlock <dell|xps> | clear-stop <dell|xps>'); process.exit(2); };
const mode = process.argv[2];
if (!['dell', 'xps', 'any', 'status', 'unlock', 'clear-stop'].includes(mode)) usage();

// ---- the checkout: the worktree the command is run from (its build is the one checked), else this script's own
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
const top = git(process.cwd(), 'rev-parse', '--show-toplevel');
const ROOT = (top.status === 0 ? top.stdout.trim() : resolve(HERE, '../..')).split('\\').join('/');
const MAIN = resolve(git(ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir').stdout.trim(), '..').split('\\').join('/');
const WORKTREE = basename(ROOT).replace(/[^A-Za-z0-9._-]/g, '-');

// ---- the laptops: .rig.json (main checkout, or CORSO_RIG_CONFIG) names the rig helper script (rig_host and rig_opts
// for RIG=dell|xps, the pinned host keys with them) and each laptop's network name, GPU and memory floor
const CONF_FILE = process.env.CORSO_RIG_CONFIG ?? join(MAIN, '.rig.json');
let CONF;
try { CONF = JSON.parse(readFileSync(CONF_FILE, 'utf8')); } catch { console.error(`REFUSED: no laptop settings in ${CONF_FILE} (see tools/rig/README.md)`); process.exit(2); }
const SSH = existsSync('C:/Windows/System32/OpenSSH/ssh.exe') ? 'C:/Windows/System32/OpenSSH/ssh.exe' : 'ssh';
const TAR = existsSync('C:/Windows/System32/tar.exe') ? 'C:/Windows/System32/tar.exe' : 'tar';
// (Git Bash paths such as /c/Users/... as Windows paths, which both ssh programs read)
const winPath = (t) => t.replace(/(^|=)\/([a-zA-Z])\//, (m, p, d) => `${p}${d.toUpperCase()}:/`);
const rigOf = (name) => {
  const r = spawnSync('bash', ['-c', 'source "$1" >/dev/null 2>&1; rig_host; rig_opts', '_', CONF.rigSh], { encoding: 'utf8', env: { ...process.env, RIG: name } });
  const [host, opts] = r.stdout.trim().split(/\r?\n/);
  if (!host || !opts || !host.includes('@')) { console.error(`REFUSED: the rig helper (${CONF.rigSh}) gave no address for ${name}`); process.exit(2); }
  const [user, ip] = host.split('@');
  const o = CONF.rigs?.[name] ?? {};
  // (the pinned key is looked up under the address it was pinned for, also when the laptop is reached by its name;
  // the first value of an option wins, so these come first: no new key is ever accepted)
  const base = ['-o', 'StrictHostKeyChecking=yes', '-o', `HostKeyAlias=${ip}`, '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4', ...opts.split(/\s+/).map(winPath)];
  return { name, user, ip, target: host, base, netName: o.name, minFreeGB: o.minFreeGB ?? 3, gpu: o.gpu ?? '' };
};

/** one command on a laptop: { code, out, err }; `feed(stdin)` streams input, `line(l)` sees the output as it comes */
const sh = (rig, cmd, { feed, line } = {}) => new Promise((res) => {
  const c = spawn(SSH, [...rig.base, rig.target, cmd], { stdio: [feed ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', err = '', part = '';
  c.stdout.on('data', (d) => {
    const s = d.toString('utf8');
    out += s;
    if (line) { part += s; const ls = part.split(/\r?\n/); part = ls.pop(); ls.forEach(line); }
  });
  c.stderr.on('data', (d) => { err += d.toString('utf8'); });
  c.on('close', (code) => { if (line && part) line(part); res({ code, out, err }); });
  c.on('error', (e) => res({ code: -1, out, err: String(e) }));
  if (feed) {
    c.stdin.on('error', () => {});
    feed(c.stdin).then(() => c.stdin.end(), (e) => { err += String(e); c.stdin.destroy(); });
  }
});
const psCmd = (script) => `powershell -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(`$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='SilentlyContinue'\n${script}`, 'utf16le').toString('base64')}`;
const ps = async (rig, script) => {
  const r = await sh(rig, psCmd(script));
  return { ...r, lines: r.out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^#< CLIXML|^<Objs|^<\/Objs>/.test(l)) };
};
const field = (lines, key) => lines.find((l) => l === key || l.startsWith(`${key} `))?.slice(key.length + 1);

// ---- one look at a laptop; with `inventory` (its lock taken) also its disk, its node and the objects it holds
const probeScript = (inventory) => `
$h = $env:USERPROFILE; $c = "$h\\corso-rig"; $l = "$h\\facet-rig\\rig.lock"
$os = Get-CimInstance Win32_OperatingSystem
'FREE ' + [math]::Round($os.FreeVirtualMemory/1MB,2)
'POWER ' + (Get-CimInstance Win32_Battery | Select-Object -First 1 -ExpandProperty BatteryStatus)
if (Test-Path "$c\\.stopped") { 'STOPPED ' + ((Get-Content "$c\\.stopped" -Raw) -replace '\\s+',' ') }
if (Test-Path $l) { 'OWNER ' + ((Get-Content "$l\\owner.txt" -Raw) -replace '\\s+',' ') }
'RUNNER ' + @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'rig-run\\.mjs' }).Count
${inventory ? `New-Item -ItemType Directory -Force "$c\\.store","$c\\.runs","$c\\.bin","$c\\.incoming" | Out-Null
'CFREE ' + [math]::Round((Get-PSDrive C).Free/1GB,1)
'NODE ' + (& node --version)
Get-ChildItem "$c\\.store" -File | ForEach-Object { 'HAVE ' + $_.Name + ' ' + $_.Length }` : ''}`;
/** an attempt at the lock, the way the other project's jobs take it: mkdir is the one step that cannot be split, and
 *  plain cmd keeps a poll every 15 to 20 s light on a laptop that is busy with someone else's job */
const takeCmd = (owner) => `mkdir facet-rig\\rig.lock 2>nul && ((echo ${owner})>facet-rig\\rig.lock\\owner.txt & echo TAKEN) || (echo BUSY & type facet-rig\\rig.lock\\owner.txt 2>nul)`;
const probe = async (rig, inventory = false) => {
  let r = await ps(rig, probeScript(inventory));
  // (not answering at its address: DHCP may have moved it; its network name is tried, with the same pinned key)
  if (r.code === 255 && rig.netName && rig.target.endsWith(`@${rig.ip}`)) {
    const byName = { ...rig, target: `${rig.user}@${rig.netName}` };
    const r2 = await ps(byName, probeScript(inventory));
    if (r2.code !== 255) { log(`${rig.name}: not at its address, answering by its name ${rig.netName}`); rig.target = byName.target; r = r2; }
  }
  if (r.code === 255 || !field(r.lines, 'FREE')) return { down: true, why: (r.err || r.out).trim().split(/\r?\n/).pop() };
  return {
    free: Number(field(r.lines, 'FREE')), power: field(r.lines, 'POWER') === '1' ? 'battery' : 'mains', stopped: field(r.lines, 'STOPPED'),
    owner: field(r.lines, 'OWNER'), runners: Number(field(r.lines, 'RUNNER') ?? 0),
    cfree: Number(field(r.lines, 'CFREE')), node: field(r.lines, 'NODE'),
    have: new Map(r.lines.filter((l) => l.startsWith('HAVE ')).map((l) => { const [, h, n] = l.split(' '); return [h, Number(n)]; })),
  };
};
/** gives the lock back only while `who` holds it, and removes this sitting's folders */
const releaseScript = (who, runId) => `
$h = $env:USERPROFILE
${runId ? `Remove-Item -Recurse -Force "$h\\corso-rig\\.runs\\${runId}","$h\\corso-rig\\.incoming\\${runId}"` : ''}
$o = Get-Content "$h\\facet-rig\\rig.lock\\owner.txt" -Raw
if ($o -and $o.Contains('${who}')) { Remove-Item -Recurse -Force "$h\\facet-rig\\rig.lock"; 'RELEASED' } else { 'NOT-OURS ' + $o }`;
const pidAlive = (pid) => (spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8' }).stdout ?? '').includes(` ${pid} `);
const HOSTNAME = (process.env.COMPUTERNAME ?? os.hostname()).replace(/[^A-Za-z0-9-]/g, '');
/** a Corso lock taken from this PC by a sitting that is no longer running: its pid is gone and no runner is alive there */
const orphan = (p) => {
  const m = / corso \S+ pid (\d+) on (\S+) (corso-\S+)/.exec(p.owner ?? '');
  return m && m[2] === HOSTNAME && !pidAlive(Number(m[1])) && p.runners === 0 ? m[3] : null;
};

// ---- status / unlock / clear-stop
if (mode === 'status' || mode === 'unlock' || mode === 'clear-stop') {
  const names = mode === 'status' ? ['dell', 'xps'] : [process.argv[3]];
  if (!['dell', 'xps'].includes(names[0])) usage();
  for (const name of names) {
    const rig = rigOf(name);
    const p = await probe(rig, null);
    if (p.down) { console.log(`${name}: NOT ANSWERING (${p.why}): asleep or off the network; tell the owner`); continue; }
    if (mode === 'status') {
      console.log(`${name}: lock ${p.owner ? `held: ${p.owner}` : 'free'}; free memory ${p.free} GB (needs ${rig.minFreeGB}); ${p.power}; Corso runner ${p.runners ? 'running' : 'idle'}${p.stopped ? `; STOPPED after a GPU timeout: ${p.stopped}` : ''}`);
    } else if (mode === 'unlock') {
      const who = orphan(p);
      if (!p.owner) console.log(`${name}: the lock is free`);
      else if (!/ corso /.test(p.owner)) console.log(`${name}: not a Corso lock, left alone: ${p.owner}`);
      else if (!who) console.log(`${name}: that Corso sitting is still running (or was started on another PC): ${p.owner}`);
      else console.log(`${name}: ${(await ps(rig, releaseScript(who))).lines.join(' ')}`);
    } else {
      const r = await ps(rig, `$f = "$env:USERPROFILE\\corso-rig\\.stopped"; if (Test-Path $f) { Remove-Item -Force $f; 'CLEARED' } else { 'NO STOP' }`);
      console.log(`${name}: ${r.lines.join(' ')}`);
    }
  }
  process.exit(0);
}

// ---- the sitting
const [target, query, jobsFile, outFile] = process.argv.slice(2);
if (query === undefined || !jobsFile || !outFile) usage();
if (!existsSync(join(ROOT, 'node_modules/vite/dist/node/index.js')) || !existsSync(join(ROOT, 'vite.config.ts'))) { console.error(`REFUSED: ${ROOT} has no vite or no vite.config.ts`); process.exit(2); }
const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));
if (!Array.isArray(jobs)) { console.error('REFUSED: the jobs file is not a list of jobs'); process.exit(2); }
// (the paths a job writes are relative to the worktree, as live-bench takes them; on a laptop they must stay inside it)
for (const j of jobs) for (const p of [j.file, j.clip?.dir].filter((x) => x !== undefined)) {
  if (typeof p !== 'string' || !p || isAbsolute(p) || /^[a-zA-Z]:/.test(p) || p.split(/[\\/]/).includes('..')) { console.error(`REFUSED: job "${j.name}" writes to "${p}": paths must be relative to the worktree, without ..`); process.exit(2); }
}
const t0 = Date.now();
const secs = (from) => Math.round((Date.now() - from) / 100) / 10;
// (everything this run starts, the build included, runs below normal priority: the desktop stays the owner's)
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}

// ---- the desktop's own guards, for the build: no game running, room in the commit
const psLocal = (cmd) => spawnSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).stdout.trim();
if (psLocal('(Get-Process bf6 -ErrorAction SilentlyContinue | Measure-Object).Count') !== '0') { console.error('REFUSED: bf6.exe is running'); process.exit(3); }
const headroom = () => Number(psLocal("$c=(Get-Counter '\\Memory\\Committed Bytes','\\Memory\\Commit Limit').CounterSamples; [math]::Round(($c[1].CookedValue-$c[0].CookedValue)/1GB,1)"));
for (let i = 0, h = headroom(); !(h >= 3); i++, h = headroom()) {
  if (i >= 90) { console.error(`REFUSED: commit headroom ${h} GB < 3 after 30 minutes`); process.exit(3); }
  if (i % 6 === 0) log(`commit headroom ${h} GB, waiting for 3 before building`);
  await sleep(20000);
}

// ---- the build
const BUILD = (process.env.CORSO_RIG_BUILD_DIR ?? join(ROOT, 'review')).split('\\').join('/') + `/.rig-build-${process.pid}`;
if (/^c:/i.test(BUILD)) { console.error(`REFUSED: the build would go to C: (${BUILD}); set CORSO_RIG_BUILD_DIR to a folder on D: or F:`); process.exit(2); }
const commit = git(ROOT, 'rev-parse', '--short', 'HEAD').stdout.trim();
const dirty = git(ROOT, 'status', '--porcelain', '--untracked-files=no').stdout.split('\n').filter(Boolean).length;
log(`building ${WORKTREE} (${commit}${dirty ? `, ${dirty} files changed` : ''})`);
mkdirSync(dirname(BUILD), { recursive: true });
// (what runs that were stopped hard left behind: their build and pull folders, once their process is gone)
for (const d of [dirname(BUILD), join(ROOT, 'review')]) {
  for (const n of existsSync(d) ? readdirSync(d) : []) {
    const pid = /^\.rig-(?:build-(\d+)|pull-[a-z0-9]+-(\d+))$/.exec(n);
    if (pid && !pidAlive(Number(pid[1] ?? pid[2]))) rmSync(join(d, n), { recursive: true, force: true });
  }
}
const tBuild = Date.now();
const built = spawnSync(process.execPath, [SELF, '--build', ROOT, BUILD], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
const dropBuild = () => rmSync(BUILD, { recursive: true, force: true });
if (built.status !== 0) { console.error('the build failed'); dropBuild(); process.exit(4); }
const buildS = secs(tBuild);

// ---- what the laptop serves: the build over the public folder, each file by its hash (public's hashes are kept
// between runs while a file's size and time stay the same)
const tHash = Date.now();
const cacheFile = join(ROOT, 'review', '.rig-hash-cache.json');
let cache = {};
try { cache = JSON.parse(readFileSync(cacheFile, 'utf8')); } catch {}
const files = new Map();
const walk = (dir, base) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), st = statSync(p);
    if (st.isDirectory()) walk(p, base);
    else if (st.isFile()) files.set(relative(base, p).split(sep).join('/'), { p, st });
  }
};
if (existsSync(join(ROOT, 'public'))) walk(join(ROOT, 'public'), join(ROOT, 'public'));
walk(BUILD, BUILD);
const hashOf = ({ p, st }) => {
  const c = cache[p];
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.sha;
  const sha = createHash('sha256').update(readFileSync(p)).digest('hex');
  if (!p.startsWith(BUILD.split('/').join(sep)) && !p.startsWith(BUILD)) cache[p] = { size: st.size, mtimeMs: st.mtimeMs, sha };
  return sha;
};
const manifest = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rel, f]) => [rel, hashOf(f), f.st.size, f.p, f.st.mtimeMs]);
writeFileSync(cacheFile, JSON.stringify(cache));
const buildId = () => createHash('sha256').update(manifest.map(([rel, h]) => `${rel}\0${h}`).join('\n')).digest('hex').slice(0, 12);
let BUILD_ID = buildId();
const indexSha = manifest.find(([rel]) => rel === 'index.html')?.[1];
if (!indexSha) { console.error('the build has no index.html'); dropBuild(); process.exit(4); }
const totalMB = Math.round(manifest.reduce((s, m) => s + m[2], 0) / 104857.6) / 10;
log(`build ${WORKTREE}-${BUILD_ID}: ${manifest.length} files, ${totalMB} MB (built in ${buildS} s, hashed in ${secs(tHash)} s)`);

// ---- a laptop, and its lock: wait in line for as long as it takes (never a smaller job instead)
const RUN_ID = `${Date.now().toString(36)}-${process.pid}`;
const WHO = `corso-${WORKTREE}-${process.pid}-${randomBytes(3).toString('hex')}`;
const ownerLine = () => `${new Date().toISOString().slice(0, 19)}Z corso ${WORKTREE} pid ${process.pid} on ${HOSTNAME} ${WHO}`;
// (`any`: the XPS first, the stronger of the two, then the Dell)
const names = target === 'any' ? ['xps', 'dell'] : [target];
const rigs = Object.fromEntries(names.map((n) => [n, rigOf(n)]));
let rig = null, got = null, held = false;
let released = false;
const release = async () => {
  if (!held || released) return;
  released = true;
  const r = await ps(rig, releaseScript(WHO, RUN_ID));
  try { writeFileSync(join(MAIN, '.rig-queue', `${rig.name}.released`), new Date().toISOString()); } catch {}
  log(`${rig.name}: ${r.code === 0 ? r.lines.join(' ') : `the lock could not be given back (${r.err.trim()}): run rig-bench.mjs unlock ${rig.name}`}`);
};
// (stopped by hand: the laptop is given back; a lock taken in the moment before is given back by the next waiter)
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, async () => { log(`${s}: giving the laptop back`); await release(); dropBuild(); process.exit(130); });
const fail = async (code, msg) => { console.error(msg); await release(); dropBuild(); process.exit(code); };
// (this PC's Corso sittings queue first come, first served for each laptop: a ticket in .rig-queue/<laptop> of the
// main checkout, touched while waiting; only the oldest ticket tries the lock, and one untouched for 3 minutes
// belongs to a waiter that is gone)
const TICKET = `${String(Date.now()).padStart(15, '0')}-${process.pid}`;
const tickets = Object.fromEntries(names.map((n) => [n, join(MAIN, '.rig-queue', n, TICKET)]));
for (const f of Object.values(tickets)) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, WHO); }
const touchTickets = () => { const now = new Date(); for (const f of Object.values(tickets)) { try { utimesSync(f, now, now); } catch { try { writeFileSync(f, WHO); } catch {} } } };
const dropTickets = () => { for (const f of Object.values(tickets)) rmSync(f, { force: true }); };
process.on('exit', dropTickets);
const firstInLine = (n) => {
  const dir = dirname(tickets[n]);
  const live = readdirSync(dir).filter((t) => /^\d{15}-\d+$/.test(t)).filter((t) => {
    try { if (Date.now() - statSync(join(dir, t)).mtimeMs < 180000) return true; rmSync(join(dir, t), { force: true }); } catch {}
    return false;
  }).sort();
  return live[0] === TICKET;
};
const tWait = Date.now();
const skip = new Map(), skipWhy = new Map(), gone = new Set();
let said = 0;
const noted = new Set();
const note = (key, msg) => { if (!noted.has(key)) { noted.add(key); log(msg); } };
for (;;) {
  const why = [];
  let usable = 0;
  touchTickets();
  for (const n of names) {
    const r = rigs[n];
    if (gone.has(n)) { why.push(`${n} not available`); continue; }
    if (skip.get(n) > Date.now()) { usable++; why.push(`${n}: ${skipWhy.get(n)}`); continue; }
    if (!firstInLine(n)) { usable++; why.push(`${n}: earlier Corso sittings first`); continue; }
    // (3 minutes after a Corso sitting gave this laptop back, the next one leaves it to the other project's waiters)
    let gap = Infinity;
    try { gap = Date.now() - statSync(join(MAIN, '.rig-queue', `${n}.released`)).mtimeMs; } catch {}
    if (gap < 180000) { usable++; why.push(`${n}: 3-minute gap after a Corso sitting`); continue; }
    const q = await sh(r, takeCmd(ownerLine()));
    touchTickets();
    if (!/TAKEN|BUSY/.test(q.out)) {
      // (no answer: the look tries its network name too; a laptop that answers there is tried again next round)
      const p = await probe(r);
      if (p.down) { gone.add(n); note(`down-${n}`, `${n}: NOT ANSWERING (${p.why}): asleep or off the network; tell the owner`); why.push(`${n} not answering`); continue; }
      usable++; why.push(`${n} answering again`); continue;
    }
    usable++;
    // (BUSY under this sitting's own name: an attempt whose answer was lost on the way did take it)
    if (q.out.includes('TAKEN') || q.out.includes(WHO)) {
      held = true; rig = r;
      const p = await probe(r, true);
      const no = p.down ? `not answering after the lock was taken (${p.why})` : p.stopped ? `Corso sittings are stopped there after a GPU timeout: ${p.stopped} (once it has been looked at: rig-bench.mjs clear-stop ${n})` : p.free < r.minFreeGB ? `free memory ${p.free} GB < ${r.minFreeGB}` : null;
      if (!no) { got = p; break; }
      await ps(r, releaseScript(WHO));
      held = false; rig = null;
      if (p.stopped) { usable--; gone.add(n); note(`stop-${n}`, `${n}: ${no}`); }
      else { skip.set(n, Date.now() + 120000); skipWhy.set(n, no); }
      why.push(`${n}: ${no}`);
      continue;
    }
    const owner = q.out.split(/\r?\n/).map((l) => l.trim()).find((l) => l && l !== 'BUSY') ?? '(no owner line)';
    if (/ corso /.test(owner)) {
      const stale = orphan(await probe(r));
      if (stale) { log(`${n}: a Corso lock left by a sitting that is gone: ${(await ps(r, releaseScript(stale))).lines.join(' ')}`); why.push(`${n} freed`); continue; }
    }
    why.push(`${n} busy: ${owner}`);
  }
  if (rig) { dropTickets(); break; }
  if (!usable) { console.error(`REFUSED: ${why.join('; ')}`); dropBuild(); process.exit(10); }
  if (Date.now() - said > 300000) { said = Date.now(); log(`waiting for a laptop: ${why.join('; ')}`); }
  await sleep(15000 + Math.random() * 5000);
}
const lockWaitS = secs(tWait);
log(`${rig.name}: lock taken after ${lockWaitS} s; free memory ${got.free} GB, ${got.power}, node ${got.node}, C: ${got.cfree} GB free`);

// ---- ship: the runner, this sitting's settings, and the objects the laptop does not hold, as one tar stream
// (the worktree's public files may have changed while this sitting waited, the shared ones through their links most
// of all: they go as they are now)
let changed = 0;
for (const m of manifest) {
  let st;
  try { st = statSync(m[3]); } catch { await fail(9, `${m[0]} is gone from the worktree since the build: run again`); }
  if (st.size !== m[2] || st.mtimeMs !== m[4]) { m[1] = hashOf({ p: m[3], st }); m[2] = st.size; m[4] = st.mtimeMs; changed++; }
}
if (changed) { writeFileSync(cacheFile, JSON.stringify(cache)); BUILD_ID = buildId(); log(`${changed} files changed in the worktree while waiting: build ${WORKTREE}-${BUILD_ID}`); }
const need = new Map();
for (const [, h, size, p] of manifest) if (got.have.get(h) !== size && !need.has(h)) need.set(h, { p, size });
const needBytes = [...need.values()].reduce((s, o) => s + o.size, 0);
if (got.cfree && needBytes / 1073741824 + 3 > got.cfree) await fail(12, `REFUSED: ${rig.name} has ${got.cfree} GB free on C:, the build needs ${Math.round(needBytes / 1048576)} MB more and 3 GB room`);
const tokenText = `${ROOT} ${process.pid} ${randomBytes(8).toString('hex')}`;
const runOf = () => ({
  rig: rig.name, who: WHO, root: ROOT, site: `${WORKTREE}-${BUILD_ID}`, query: new URLSearchParams(query).has('lite') ? query : (query ? `${query}&lite=0` : 'lite=0'),
  manifest: manifest.map(([rel, h, size]) => [rel, h, size]), indexSha, token: `rig-token-${RUN_ID}.txt`, tokenText, jobs, freeGB: got.free,
  build: { worktree: WORKTREE, commit, changedFiles: dirty, id: BUILD_ID, files: manifest.length, MB: totalMB },
  expectGpu: rig.gpu, events: true, pin: process.env.CORSO_RIG_PIN !== '0', gpuDefault: process.env.CORSO_RIG_GPU === 'default',
  readyS: Number(process.env.CORSO_RIG_READY_S ?? 300),
});
let run = null;
const header = (name, size) => {
  const b = Buffer.alloc(512);
  b.write(name, 0, 100, 'utf8');
  b.write('0000644\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116);
  b.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  b.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136);
  b.write('        ', 148); b.write('0', 156); b.write('ustar\0', 257); b.write('00', 263);
  let sum = 0;
  for (const x of b) sum += x;
  b.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return b;
};
const tShip = Date.now();
log(`${rig.name}: sending ${need.size} of ${new Set(manifest.map((m) => m[1])).size} objects (${Math.round(needBytes / 104857.6) / 10} MB)`);
const shipped = await sh(rig, 'tar -xf - -C corso-rig', {
  feed: async (stdin) => {
    const put = (buf) => new Promise((res, rej) => { stdin.write(buf, (e) => (e ? rej(e) : res())); });
    const entry = async (name, data) => { await put(header(name, data.length)); await put(data); const pad = (512 - (data.length % 512)) % 512; if (pad) await put(Buffer.alloc(pad)); };
    await entry('.bin/rig-run.mjs', readFileSync(join(HERE, 'rig-run.mjs')));
    for (const [h, o] of need) {
      // (each object named by the hash of the bytes sent: a file that changed in this moment goes under its new hash)
      const data = readFileSync(o.p), real = createHash('sha256').update(data).digest('hex');
      if (real !== h) for (const m of manifest) if (m[3] === o.p) { m[1] = real; m[2] = data.length; }
      await entry(`.incoming/${RUN_ID}/${real}`, data);
    }
    BUILD_ID = buildId();
    run = runOf();
    await entry(`.runs/${RUN_ID}/run.json`, Buffer.from(JSON.stringify(run)));
    await put(Buffer.alloc(1024));
  },
});
dropBuild();
if (shipped.code !== 0) await fail(9, `${rig.name}: sending the build failed (${shipped.code}): ${shipped.err.trim()}`);
const shipS = secs(tShip);
log(`${rig.name}: sent in ${shipS} s`);

// ---- the sitting on the laptop: one SSH call (rig-run.mjs), its lines shown as they come
const tRun = Date.now();
const ran = await sh(rig, `cd corso-rig && node .bin\\rig-run.mjs ${RUN_ID}`, { line: (l) => console.log(`[${rig.name}] ${l}`) });
const runS = secs(tRun);
if (ran.code === 255) log(`${rig.name}: the connection dropped during the sitting (${ran.err.trim()})`);

// ---- the frames and the results, back into the worktree
const tPull = Date.now();
const STAGE = join(ROOT, 'review', `.rig-pull-${RUN_ID}`);
mkdirSync(STAGE, { recursive: true });
const pulled = await new Promise((res) => {
  const x = spawn(TAR, ['-xf', '-', '-C', STAGE], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  const s = spawn(SSH, [...rig.base, rig.target, `cd corso-rig\\.runs\\${RUN_ID} && tar -cf - out`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let err = '';
  s.stderr.on('data', (d) => { err += d; });
  x.stderr.on('data', (d) => { err += d; });
  s.stdout.pipe(x.stdin);
  x.on('close', (code) => res({ code, err }));
});
await release();
let results = null;
try { results = JSON.parse(readFileSync(join(STAGE, 'out', 'results.json'), 'utf8')); } catch {}
const moved = [];
const place = (from, to) => {
  if (!existsSync(from)) return;
  for (const name of readdirSync(from)) {
    const p = join(from, name), q = join(to, name);
    if (statSync(p).isDirectory()) place(p, q);
    else { mkdirSync(to, { recursive: true }); try { renameSync(p, q); } catch { copyFileSync(p, q); } moved.push(relative(ROOT, q).split(sep).join('/')); }
  }
};
place(join(STAGE, 'out', 'files'), ROOT);
place(join(STAGE, 'out', 'capture'), process.env.CORSO_CAPTURE_DIR ?? join(ROOT, 'review'));
rmSync(STAGE, { recursive: true, force: true });
const pullS = secs(tPull);

// ---- out.json: the laptop's results as live-bench shapes them, with the sitting's own account
const out = {
  ...(results ?? { query: run?.query ?? query, root: ROOT, jobs: [], error: `no results came back from ${rig.name} (sitting exit ${ran.code}${pulled.code ? `, pull failed: ${pulled.err.trim()}` : ''})` }),
  laptop: VISUAL, rig: rig.name, exit: ran.code, files: moved,
  timing: { buildS, lockWaitS, shipS, shippedMB: Math.round(needBytes / 104857.6) / 10, sittingS: runS, pullS, totalS: secs(t0) },
};
mkdirSync(dirname(resolve(outFile)), { recursive: true });
writeFileSync(outFile, JSON.stringify(out, null, 2));
const c = out.consoleCounts ?? {};
log(`${rig.name}: ${out.jobs.length} jobs, ${moved.length} files back; console ${c.error ?? 0} errors, ${c.warning ?? 0} warnings, ${out.pageErrors?.length ?? 0} uncaught; ${out.desktopLook === false ? 'LITE TIER (not the desktop look)' : 'desktop look'}${out.error ? `; ERROR: ${out.error}` : ''}`);
log(`times: build ${buildS} s, lock wait ${lockWaitS} s, ship ${shipS} s (${out.timing.shippedMB} MB), sitting ${runS} s (load ${out.loadS ?? '?'} s, jobs ${out.jobsS ?? '?'} s), pull ${pullS} s, total ${out.timing.totalS} s`);
log(`wrote ${outFile} (${VISUAL})`);
process.exit(ran.code === 0 && results && !results.error ? 0 : ran.code || 1);
