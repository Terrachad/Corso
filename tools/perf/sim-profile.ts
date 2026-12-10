// Where the simulation's step spends its time, the way the app runs it (setupLikeApp: 130 cars, 10 trams, parked
// cars), headless. Each step is timed whole and by part (signals, trams, traffic, the hero, route planning inside
// them); the long steps are listed with their parts. Single thread, run it on a quiet machine.
//
//   npx tsx tools/perf/sim-profile.ts [brain.json]      env SEEDS (default 201,202,203,204), MIN (default 5)
import { readFileSync, writeFileSync } from 'node:fs';
import { performance, PerformanceObserver } from 'node:perf_hooks';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const file = process.argv[2] ?? 'data-raw/champions/g288-46of48.json';
const raw = JSON.parse(readFileSync(file, 'utf8'));
const brain = Brain.fromJSON(raw.brain ?? raw)!;
const SEEDS = (process.env.SEEDS ?? '201,202,203,204').split(',').map(Number);
const MIN = Number(process.env.MIN ?? 5);
const lm = city.landmarks.map(([l, x, y]: [string, number, number]) => ({ label: l, x: x / 10, y: y / 10 }));

type Parts = Record<string, number>;
let cur: Parts = {};
const wrap = (obj: any, name: string, key: string) => {
  const f = obj[name];
  if (typeof f !== 'function') return;
  obj[name] = function (this: unknown, ...a: unknown[]) {
    const t0 = performance.now();
    try { return f.apply(this, a); } finally { cur[key] = (cur[key] ?? 0) + performance.now() - t0; }
  };
};
const count = (obj: any, name: string, key: string) => {
  const f = obj[name];
  if (typeof f !== 'function') return;
  obj[name] = function (this: unknown, ...a: unknown[]) {
    const t0 = performance.now();
    try { return f.apply(this, a); } finally { cur[key] = (cur[key] ?? 0) + performance.now() - t0; cur[key + ' n'] = (cur[key + ' n'] ?? 0) + 1; }
  };
};

const all: number[] = [];
let active = 0, nActive = 0;
// garbage collections (their pauses land in whatever part was running) and the bytes a step allocates
const gcs: { t: number; ms: number }[] = [];
const gcObs = new PerformanceObserver((list) => { for (const e of list.getEntries()) gcs.push({ t: e.startTime, ms: e.duration }); });
gcObs.observe({ entryTypes: ['gc'] });
// (the loop never yields, so the entries are taken at the end of each drive)
const takeGc = () => { for (const e of gcObs.takeRecords()) gcs.push({ t: e.startTime, ms: e.duration }); };
let allocated = 0, allocSteps = 0;
// (a step whose heap shrank had a collection inside it; the observer's entries are kept as well)
const stepSpans: { t0: number; t1: number; ms: number; gc: boolean }[] = [];
let gcSteps = 0;
const routeTimes: { ms: number; ok: boolean; len: number; ex: number }[] = [];
const long: { seed: number; t: number; ms: number; parts: Parts }[] = [];
const partSum: Parts = {};
// (env ALLOC=1: where the steps allocate, by function and line, collected garbage included, review/sim-alloc.txt)
const ALLOC = process.env.ALLOC === '1';
const insp = ALLOC ? new (await import('node:inspector/promises')).Session() : null;
if (insp) insp.connect();
const allocBy = new Map<string, number>();
const sampleAlloc = async (on: boolean) => {
  if (!insp) return;
  if (on) { await insp.post('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as any); return; }
  const { profile } = (await insp.post('HeapProfiler.stopSampling')) as any;
  const walk = (n: any) => {
    if (n.selfSize) { const c = n.callFrame; const k = `${c.functionName || '(anon)'} ${(c.url || '').replace(/^.*[\/]/, '')}`; allocBy.set(k, (allocBy.get(k) ?? 0) + n.selfSize); }
    for (const ch of n.children ?? []) walk(ch);
  };
  walk(profile.head);
};
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain.clone(), lm, seed, city.bounds.map((v: number) => v / 10));
  setupLikeApp(w, city.trams);
  // (env PLANS: the app's route searches a step, Traffic.planBudget; unset = as many as needed, as the tools run)
  if (process.env.PLANS) w.traffic.planBudget = Number(process.env.PLANS) || Infinity;
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  const W = w as any;
  wrap(W.signals, 'update', 'signals');
  if (W.trams) wrap(W.trams, 'update', 'trams');
  wrap(W.traffic, 'update', 'traffic');
  // inside traffic: new arrivals (a reused or a freshly planned trip), trips extended near their end, re-plans, and
  // the driving itself; the lights' stop lists built for each new route
  count(W.traffic, 'spawn', 'traffic.spawn');
  count(W.traffic, 'continueTrip', 'traffic.continueTrip');
  count(W.traffic, 'replanFrom', 'traffic.replanFrom');
  wrap(W.traffic, 'drive', 'traffic.drive');
  // inside the driving: the narrow-street check, the junction rules, the way-clear test and the network car's path
  for (const m of ['narrowAt', 'junctionRule', 'wayClear', 'pathOf']) wrap(W.traffic, m, 'traffic.' + m);
  if (W.signals) count(W.signals, 'stopsFor', 'signals.stopsFor');
  wrap(W, 'stepHero', 'hero');
  if (W.parked) wrap(W.parked, 'addNear', 'parked.addNear');
  count(W.streets, 'route', 'route');
  // (a plan that finds no way searches the whole reachable graph: those apart)
  {
    const f = W.streets.route;
    W.streets.route = function (this: unknown, ...a: unknown[]) {
      const t0 = performance.now();
      const r = f.apply(this, a);
      const ms = performance.now() - t0;
      routeTimes.push({ ms, ok: !!r, len: r ? r.length : 0, ex: W.streets.lastExpanded });
      if (!r) { cur['route failed'] = (cur['route failed'] ?? 0) + ms; cur['route failed n'] = (cur['route failed n'] ?? 0) + 1; }
      return r;
    };
  }
  // (warm-up: the first steps compile and fill caches)
  for (let i = 0; i < 300; i++) w.step(STEP);
  const n = Math.round((MIN * 60) / STEP);
  await sampleAlloc(true);
  for (let i = 0; i < n; i++) {
    cur = {};
    const h0 = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    w.step(STEP);
    const ms = performance.now() - t0;
    const dh = process.memoryUsage().heapUsed - h0;
    if (dh > 0) { allocated += dh; allocSteps++; }
    if (ms > 4) stepSpans.push({ t0, t1: t0 + ms, ms, gc: dh < 0 });
    if (dh < 0) gcSteps++;
    all.push(ms);
    active += w.traffic.cars.filter((c) => c.active).length; nActive++;
    for (const k in cur) partSum[k] = (partSum[k] ?? 0) + cur[k];
    if (ms > 4) long.push({ seed, t: Math.round(w.time), ms: +ms.toFixed(2), parts: Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, +v.toFixed(2)])) });
  }
  await sampleAlloc(false);
  takeGc();
  console.log(`seed ${seed}: ${n} steps`);
}
const s = [...all].sort((x, y) => x - y);
const q = (p: number) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
const out = {
  gc: (() => {
    const inLong = stepSpans.filter((sp) => sp.gc || gcs.some((g) => g.t < sp.t1 && g.t + g.ms > sp.t0));
    return { stepsWithGc: gcSteps, collections: gcs.length, totalMs: Math.round(gcs.reduce((p, g) => p + g.ms, 0)), maxMs: +Math.max(0, ...gcs.map((g) => g.ms)).toFixed(2),
      stepsOver4: stepSpans.length, stepsOver4WithGc: inLong.length, stepsOver8: stepSpans.filter((sp) => sp.ms > 8).length, stepsOver8WithGc: inLong.filter((sp) => sp.ms > 8).length,
      kbPerStep: Math.round(allocated / Math.max(1, allocSteps) / 1024), stepsWithoutGcInside: allocSteps };
  })(),
  plans: process.env.PLANS ?? 'unlimited', meanActiveCars: +(active / Math.max(1, nActive)).toFixed(1),
  steps: s.length, msPerStep: { p50: q(0.5), p95: q(0.95), p99: q(0.99), p999: q(0.999), max: +s[s.length - 1].toFixed(2) },
  over4: long.length, over8: long.filter((l) => l.ms > 8).length,
  meanPartMs: Object.fromEntries(Object.entries(partSum).map(([k, v]) => [k, +(v / s.length).toFixed(3)])),
  // what the long steps are made of: the mean of each part over them
  longPartMeans: (() => { const m: Parts = {}; for (const l of long) for (const k in l.parts) m[k] = (m[k] ?? 0) + l.parts[k] / Math.max(1, long.length); return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, +v.toFixed(2)])); })(),
  worst: [...long].sort((x, y) => y.ms - x.ms).slice(0, 15),
  // every route plan after the warm-up: found or not, how long
  routes: (() => {
    const sum = (ok: boolean) => {
      const t = routeTimes.filter((r) => r.ok === ok).map((r) => r.ms).sort((x, y) => x - y);
      if (!t.length) return { n: 0 };
      const pq = (p: number) => +t[Math.min(t.length - 1, Math.floor(t.length * p))].toFixed(2);
      return { n: t.length, totalMs: Math.round(t.reduce((p, v) => p + v, 0)), p50: pq(0.5), p95: pq(0.95), max: +t[t.length - 1].toFixed(2) };
    };
    // edges a search took from its queue: the ceiling a plan may be given is read off this
    const ex = (ok: boolean) => { const t = routeTimes.filter((r) => r.ok === ok).map((r) => r.ex).sort((x, y) => x - y); if (!t.length) return null; const pq = (p: number) => t[Math.min(t.length - 1, Math.floor(t.length * p))]; return { p50: pq(0.5), p90: pq(0.9), p99: pq(0.99), p999: pq(0.999), max: t[t.length - 1] }; };
    return { found: sum(true), none: sum(false), expandedFound: ex(true), expandedNone: ex(false) };
  })(),
};
if (insp) {
  // (the profiler's own bookkeeping, this file, is left out)
  const rows = [...allocBy].filter(([k]) => !k.endsWith('sim-profile.ts'));
  const tot = rows.reduce((p, [, v]) => p + v, 0);
  const mb = (v: number) => (v / 1024 / 1024).toFixed(1);
  const lines = rows.sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${mb(v).padStart(7)} MB  ${((100 * v) / tot).toFixed(1).padStart(5)}%  ${k}`);
  writeFileSync('review/sim-alloc.txt', `allocated over ${all.length} steps: ${mb(tot)} MB, ${Math.round(tot / all.length / 1024)} KB a step\n${lines.join('\n')}\n`);
}
writeFileSync('review/sim-profile.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ...out, worst: out.worst.slice(0, 8) }, null, 1));
