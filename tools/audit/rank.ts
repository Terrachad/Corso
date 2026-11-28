// Does training's validation rank networks the way the app does? For a set of networks: the validation score (the
// training world, as the env sets it up) and the app drive test (tools/app-drive.ts), then the rank correlation
// between the two. A change to the training world is better when this correlation rises. Drive results are cached
// in data-raw/rank-cache.json (keyed by file, seed, minutes and WORLD, a tag to bump when the app world changes).
//   TRAFFIC=45 TRAMS_TRAIN=6 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 PACE=8 LANE=0.2 FAR=2 \
//     npx tsx tools/audit/rank.ts a.json b.json ...         (MIN=30 SEEDS=21,...,26 WORLD=w1 THREADS=11)
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { cpus } from 'node:os';

if (!isMainThread) {
  // a worker: drive jobs need only the app world; validation jobs build the training world
  parentPort!.on('message', async (m: { id: number; kind: 'drive' | 'val'; file: string; seed?: number; minutes?: number }) => {
    const { Brain } = await import('../../src/sim/brain');
    const b = Brain.fromJSON(JSON.parse(readFileSync(m.file, 'utf8')).brain)!;
    if (m.kind === 'drive') {
      const { driveOne } = await import('../app-drive');
      parentPort!.postMessage({ id: m.id, drive: driveOne(b, m.seed!, m.minutes!) });
    } else {
      const { makeRunner, validationSet } = await import('../train-world');
      const { score } = makeRunner();
      const { routes, seeds } = validationSet();
      const r = score(b, routes, seeds);
      // the traffic half and the empty half apart
      const t = score(b, routes.filter((_, k) => seeds[k]), seeds.filter((s) => s));
      parentPort!.postMessage({ id: m.id, val: { f: r.f, arrived: r.arrived, crashed: r.crashed, fTraffic: t.f, arrivedTraffic: t.arrived } });
    }
  });
} else {
  const { sum, driveScore } = await import('../app-drive');
  const files = process.argv.slice(2);
  const MIN = Number(process.env.MIN ?? 30), SEEDS = (process.env.SEEDS ?? '21,22,23,24,25,26').split(',').map(Number);
  const WORLD = process.env.WORLD ?? 'w1', THREADS = Number(process.env.THREADS ?? Math.max(1, cpus().length - 1));
  const CACHE = 'data-raw/rank-cache.json';
  const cache: Record<string, any> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
  const key = (f: string, s: number) => `${WORLD}|${f}|${s}|${MIN}`;
  type Job = { kind: 'drive' | 'val'; file: string; seed?: number };
  const jobs: Job[] = [];
  for (const f of files) {
    if (process.env.NO_VAL !== '1') jobs.push({ kind: 'val', file: f });
    for (const s of SEEDS) if (!cache[key(f, s)]) jobs.push({ kind: 'drive', file: f, seed: s });
  }
  // the long drive jobs first, so the end isn't one thread on its own
  jobs.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'drive' ? -1 : 1));
  const val: Record<string, any> = {};
  let next = 0, done = 0;
  const t0 = Date.now();
  await new Promise<void>((resolve) => {
    if (!jobs.length) return resolve();
    let open = 0;
    for (let k = 0; k < Math.min(THREADS, jobs.length); k++) {
      const w = new Worker(new URL(import.meta.url), { execArgv: process.execArgv });
      open++;
      const feed = () => {
        if (next >= jobs.length) { w.terminate(); if (--open === 0) resolve(); return; }
        const id = next++, j = jobs[id];
        w.postMessage({ id, kind: j.kind, file: j.file, seed: j.seed, minutes: MIN });
      };
      w.on('message', (m: any) => {
        const j = jobs[m.id];
        if (m.drive) { cache[key(j.file, j.seed!)] = m.drive; writeFileSync(CACHE, JSON.stringify(cache)); }
        else val[j.file] = m.val;
        done++;
        process.stderr.write(`\r${done}/${jobs.length} jobs, ${((Date.now() - t0) / 1000).toFixed(0)} s   `);
        feed();
      });
      feed();
    }
  });
  process.stderr.write('\n');
  const rows = files.map((f) => {
    const d = sum(SEEDS.map((s) => cache[key(f, s)]));
    const per = SEEDS.map((s) => driveScore(cache[key(f, s)]));
    return { f, d, ds: driveScore(d), per, v: val[f] };
  });
  const rank = (xs: number[]) => { const o = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); o.forEach(([, i], k) => (r[i] = k)); return r; };
  const spearman = (a: number[], b: number[]) => {
    const ra = rank(a), rb = rank(b), n = a.length, ma = (n - 1) / 2;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) { num += (ra[i] - ma) * (rb[i] - ma); da += (ra[i] - ma) ** 2; db += (rb[i] - ma) ** 2; }
    return num / Math.sqrt(da * db);
  };
  const short = (f: string) => f.replace(/^.*[\\/]/, '').replace(/\.json$/, '');
  console.log(`app drive ${MIN} min x seeds ${SEEDS.join(',')} (world ${WORLD}); validation with TRAFFIC=${process.env.TRAFFIC ?? 0}`);
  for (const r of rows.sort((a, b) => b.ds - a.ds)) {
    const per = 90 / r.d.minutes;
    console.log(`${short(r.f).padEnd(28)} drive ${r.ds.toFixed(1).padStart(6)}  (${((r.d.km / r.d.minutes) * 60).toFixed(1)} km/h, waits ${r.d.waits90}, incidents ${(r.d.incidents * per).toFixed(1)}/90min, lane ${r.d.lane.toFixed(2)}; per seed ${r.per.map((x) => x.toFixed(0)).join(' ')})` + (r.v ? `  val f ${r.v.f.toFixed(0)} ${r.v.arrived}/48, traffic half f ${r.v.fTraffic.toFixed(0)} ${r.v.arrivedTraffic}/24` : ''));
  }
  if (rows.every((r) => r.v)) {
    const ds = rows.map((r) => r.ds);
    console.log(`rank correlation with the app drive: validation f ${spearman(rows.map((r) => r.v.f), ds).toFixed(2)}, arrivals ${spearman(rows.map((r) => r.v.arrived), ds).toFixed(2)}, traffic-half f ${spearman(rows.map((r) => r.v.fTraffic), ds).toFixed(2)}`);
  }
}
