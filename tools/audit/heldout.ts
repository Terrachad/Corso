// Held-out whole-map trips for the reviews (research/driving/PLAN.md item 7, 2.2 C-D, 5.2). Trips never used in any
// run, driven in training's full world (30 cars within 260 m, 6 trams, 30 s of traffic first; nominal density, no
// randomising), every trip with its own traffic seed, the same for every network (paired). Every incident carries its
// black box (tools/audit/blackbox.ts).
//
//   npx tsx tools/audit/heldout.ts <out-dir> name=brain.json [name=brain.json ...]
//   env: SET=sel   the selection set: 768 trips from seed 777777 in 4 strata of 192 (default)
//            exam  the sealed exam: 1536 trips from EXAM_SEED in the same 4 strata of 384
//        SWEEP=name,name  these networks also drive strata A+B under rays reading 0.9x / 1.1x and 15 / 45 cars
//        THREADS (default 11)
// Strata (each trip is drawn with its origin weighted by street length, over the whole map):
//   A whole map  the first trips drawn, whatever they are
//   B trams      the route runs along or crosses tram tracks
//   C tight      two or more bends under 6 m radius
//   D outer      starts in the outer band of the map, or runs along the four viali or through a tunnel
// Writes <out-dir>/heldout-<name>-<cond>.json (one record per trip) and prints a summary per network and condition.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';

for (const [k, v] of Object.entries({ TRAFFIC: '30', TRAMS_TRAIN: '6', ALL_TRAFFIC: '1', WARMUP: '30', TRIP_ORIGIN: 'length' })) process.env[k] ??= v;
delete process.env.RAND_WORLD;

type Cond = { cond: string; scale: number; traffic: number };
type Job = { id: number; net: number; cond: Cond; k: number };

if (!isMainThread) {
  const tw = await import('../train-world');
  const { Brain } = await import('../../src/sim/brain');
  const { Route } = await import('../../src/sim/route');
  const { Fate } = await import('../../src/sim/agent');
  const { BlackBox } = await import('./blackbox');
  const { drive, surface } = tw.makeRunner();
  const { trips, nets } = workerData as { trips: { nodes: number[]; seed: number; s: string }[]; nets: number[][] };
  const routes = trips.map((t) => new Route(tw.streets, t.nodes, tw.city.names));
  class Scaled extends Brain {
    constructor(w: ArrayLike<number>, private sc: number) { super(Float32Array.from(w)); }
    forward(): Float32Array { const a = this.act[0]; for (let k = 0; k < 7; k++) a[k] = 1 - Math.min(1, (1 - a[k]) * this.sc); return super.forward(); }
  }
  parentPort!.on('message', (j: Job) => {
    const t = trips[j.k], route = routes[j.k];
    const brain = j.cond.scale !== 1 ? new Scaled(nets[j.net], j.cond.scale) : new Brain(Float32Array.from(nets[j.net]));
    const cfg = { ...tw.FULL, traffic: j.cond.traffic };
    const bb = new BlackBox(surface, (x, y) => (tw.debugTrip.trams ? tw.debugTrip.trams.nearTrack(x, y, 1.5) : false));
    const inc: unknown[] = [];
    let last = Fate.Driving as number, standing = 0;
    const d = drive(brain, route, t.seed, cfg, (a) => {
      const ob = tw.debugTrip.obstacles!;
      if (a.fate !== last && a.fate !== Fate.Driving && a.fate !== Fate.Arrived) {
        const other = a.fate === Fate.Crashed ? ob.overlapping(a.x, a.y, a.h, a.id) : 0;
        const reason = a.fate === Fate.Crashed ? 'crash' : a.fate === Fate.RanSignal ? 'red' : a.fate === Fate.Stalled ? 'stall' : 'lost';
        inc.push({ x: Math.round(a.x), y: Math.round(a.y), s: Math.round(a.progress), audit: bb.analyse(a, other, reason) });
        bb.reset();
      }
      last = a.fate;
      if (a.v < 0.3) standing += tw.DT;
      bb.record(a, ob);
    });
    parentPort!.postMessage({
      id: j.id, rec: {
        s: t.s, len: +route.length.toFixed(0), driven: +d.driven.toFixed(1), arrived: d.arrived, clean: d.arrived && d.crashes + d.stalls + d.red === 0,
        time: +d.time.toFixed(1), crashes: d.crashes, stalls: d.stalls, red: d.red, lag: +d.lag.toFixed(1), steer: +d.steer.toFixed(2), pedal: +d.pedal.toFixed(2),
        km: +d.km.toFixed(4), sRev: d.steerRev, pRev: d.pedalRev, standing: +standing.toFixed(1), speeding: +d.speeding.toFixed(1), row: d.row, inc,
      },
    });
  });
} else {
  const out = process.argv[2];
  const nets = process.argv.slice(3).map((a) => { const [name, file] = a.split('='); const raw = JSON.parse(readFileSync(file, 'utf8')); return { name, w: (raw.brain ?? raw).weights as number[], layout: (raw.brain ?? raw).layout }; });
  if (!out || !nets.length) { console.log('usage: npx tsx tools/audit/heldout.ts <out-dir> name=brain.json [...]'); process.exit(1); }
  const tw = await import('../train-world');
  const { Rng } = await import('../../src/sim/rng');
  const { Brain } = await import('../../src/sim/brain');
  const { Trams } = await import('../../src/sim/trams');
  const { tramLines } = await import('../../src/sim/appSetup');
  // every network widened to today's layout (the 17-input ones losslessly)
  const W = nets.map((n) => Array.from(Brain.fromJSON({ layout: n.layout, weights: n.w })!.w));
  const SET = process.env.SET ?? 'sel', PER = Number(process.env.PER ?? (SET === 'exam' ? 384 : 192));
  const SEED = SET === 'exam' ? Number(process.env.EXAM_SEED ?? 5000001) : 777777;
  const THREADS = Math.max(1, Math.min(cpus().length - 1, Number(process.env.THREADS ?? 11)));
  const SWEEP = new Set((process.env.SWEEP ?? '').split(',').filter(Boolean));
  mkdirSync(out, { recursive: true });

  // ---- the trips, by stratum
  const tracks = new Trams(tramLines(tw.city.trams), 0, 0); tracks.orient(tw.streets);
  const st = tw.streets as any, names: string[] = tw.city.names, B = tw.BOUNDS;
  const VIALI = /Monte Nero|Premuda|Gian Galeazzo|Piave/i;
  const cx = (B[0] + B[2]) / 2, cy = (B[1] + B[3]) / 2, hw = (B[2] - B[0]) / 2, hh = (B[3] - B[1]) / 2;
  const features = (r: any) => {
    const p = { x: 0, y: 0 };
    let on = false, along = 0, crossings = 0, run = 0;
    for (let s = 0; s <= r.length; s += 3) {
      r.at(s, p, 0);
      const near = tracks.nearTrack(p.x, p.y, 2.0);
      if (near) { run += 3; if (!on) on = true; } else if (on) { if (run <= 15) crossings++; else along += run; on = false; run = 0; }
    }
    let bends = 0, inBend = false, lastEnd = -1e9;
    for (let q = 2; q < r.size - 2; q++) {
      const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], qx = r.x[q + 2], qy = r.y[q + 2];
      const a2 = Math.abs((bx - ax) * (qy - ay) - (by - ay) * (qx - ax));
      const R = a2 < 1e-4 ? Infinity : (Math.hypot(bx - ax, by - ay) * Math.hypot(qx - bx, qy - by) * Math.hypot(ax - qx, ay - qy)) / (2 * a2);
      if (R < 6) { if (!inBend && r.s[q] - lastEnd > 10) bends++; inBend = true; lastEnd = r.s[q]; } else inBend = false;
    }
    let special = 0;
    for (let i = 0; i + 1 < r.nodes.length; i++) {
      const rd = st.roadBetween(r.nodes[i], r.nodes[i + 1]);
      if (rd >= 0 && (st.roadTunnel[rd] || VIALI.test(names[st.roadName[rd]] ?? ''))) special += Math.hypot(st.x[r.nodes[i + 1]] - st.x[r.nodes[i]], st.y[r.nodes[i + 1]] - st.y[r.nodes[i]]);
    }
    const ox = r.x[0], oy = r.y[0];
    const outer = Math.abs(ox - cx) > 0.6 * hw || Math.abs(oy - cy) > 0.6 * hh;
    return { tram: crossings > 0 || along >= 30, tight: bends >= 2, outer: outer || special >= 30 };
  };
  const rng = new Rng(SEED);
  const trips: { nodes: number[]; seed: number; s: string }[] = [];
  const count = { A: 0, B: 0, C: 0, D: 0 };
  for (let tries = 0; (count.A < PER || count.B < PER || count.C < PER || count.D < PER) && tries < 40 * PER; tries++) {
    const r = tw.trip(rng, 500, 1400, false), seed = 1 + rng.int(1e9);
    let s: keyof typeof count | null = null;
    if (count.A < PER) s = 'A';
    else { const f = features(r); s = f.tram && count.B < PER ? 'B' : f.tight && count.C < PER ? 'C' : f.outer && count.D < PER ? 'D' : null; }
    if (!s) continue;
    count[s]++; trips.push({ nodes: r.nodes, seed, s });
  }
  console.log(`${trips.length} trips (A whole map ${count.A}, B trams ${count.B}, C tight ${count.C}, D outer ${count.D}), seed ${SEED}; ${nets.length} networks; ${THREADS} threads`);

  // ---- the jobs
  const nominal: Cond = { cond: 'nominal', scale: 1, traffic: Number(process.env.TRAFFIC) };
  const sweeps: Cond[] = [{ cond: 'ray09', scale: 0.9, traffic: nominal.traffic }, { cond: 'ray11', scale: 1.1, traffic: nominal.traffic }, { cond: 'cars15', scale: 1, traffic: 15 }, { cond: 'cars45', scale: 1, traffic: 45 }];
  const jobs: Job[] = [];
  nets.forEach((n, i) => {
    trips.forEach((_, k) => jobs.push({ id: jobs.length, net: i, cond: nominal, k }));
    if (SWEEP.has(n.name)) for (const c of sweeps) trips.forEach((t, k) => { if (t.s === 'A' || t.s === 'B') jobs.push({ id: jobs.length, net: i, cond: c, k }); });
  });
  const res: any[] = new Array(jobs.length);
  const t0 = Date.now();
  let next = 0, doneN = 0;
  await Promise.all(Array.from({ length: THREADS }, () => new Promise<void>((resolve) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { trips, nets: W } });
    const feed = () => { if (next >= jobs.length) { wk.terminate(); resolve(); return; } wk.postMessage(jobs[next++]); };
    wk.on('message', (m: { id: number; rec: unknown }) => {
      res[m.id] = m.rec; doneN++;
      if (doneN % 200 === 0) { const el = (Date.now() - t0) / 1000; console.log(`  ${doneN}/${jobs.length} trips, ${Math.round(el)} s, about ${Math.round((el / doneN) * (jobs.length - doneN) / 60)} min left`); }
      feed();
    });
    wk.on('error', (e) => { console.error(e); process.exit(1); });
    feed();
  })));

  // ---- write and summarise
  const groups = new Map<string, any[]>();
  jobs.forEach((j) => { const key = `${nets[j.net].name}|${j.cond.cond}`; if (!groups.has(key)) groups.set(key, []); groups.get(key)!.push(res[j.id]); });
  for (const [key, recs] of groups) {
    const [name, cond] = key.split('|');
    writeFileSync(`${out}/heldout-${name}-${cond}.json`, JSON.stringify(recs));
    const s = (k: string) => recs.reduce((p, q) => p + Number(q[k]), 0), km = s('km');
    const byS = ['A', 'B', 'C', 'D'].map((x) => { const r = recs.filter((q) => q.s === x); return r.length ? `${x} ${Math.round((100 * r.filter((q) => q.clean).length) / r.length)}%` : ''; }).filter(Boolean).join(' ');
    console.log(`${name.padEnd(10)} ${cond.padEnd(8)} ${recs.length} trips: clean ${(100 * s('clean') / recs.length).toFixed(1)}% (${byS}), crashes ${(s('crashes') / recs.length).toFixed(3)} a trip, red ${s('red')}, stalls ${s('stalls')}, weaving ${(s('sRev') / km).toFixed(1)}/km, stop-go ${(s('pRev') / km).toFixed(1)}/km, lag ${(s('lag') / km).toFixed(0)} m/km`);
  }
  console.log(`done in ${Math.round((Date.now() - t0) / 60000)} min -> ${out}`);
}
