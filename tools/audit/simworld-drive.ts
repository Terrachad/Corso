// Trips of the sample (review/simworld/trips.json) driven exactly as stage B scores them (makeRunner().drive, the
// trip's own traffic seed and world, RAND_WORLD), and what the world did on the way:
//  - every failure (crash into a car, a tram, a parked car, the kerb; a stall; a red light): where, how long after the
//    start or the last restart, whether in a junction box, on a track, near a light whose groups conflict;
//  - restarts: the time the car stood waiting for a free slot (the 8 m rule counts parked cars), trips whose last
//    failure was never followed by a restart (the rest of the budget lost), and failures within 5 s of a restart;
//  - the start: trams and cars already waiting on the car when the trip begins (after the warm-up);
//  - trams dwelling with their body in a junction box within 60 m of the car's way ahead;
//  - the road rules' prices: metres over the limit and right-of-way breaks;
//  - how far the car runs off its line (|lateral|, m), on straights and in turns: percentiles of the moving steps.
// The driver: BRAIN=<file> (default session 2's cand-3, stage B's yardstick), or REF=1 the scripted reference driver
// of tools/audit/ref-driver.ts (pedals by Agent.refSpeed, pure pursuit), brain-independent: where it fails, the world
// left it no good way.
//   <session env> N=120 node node_modules/tsx/dist/cli.mjs tools/audit/simworld-drive.ts   (OFFSET=k: from trip k; KIND=tight|plain|tramturn)
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Agent, Fate } from '../../src/sim/agent';
import { CAR } from '../../src/sim/vehicle';
import { makeRunner, debugTrip, worldFor, FULL, DT, surface } from '../train-world';
import { signals, tracks, boxAt, bodyInBox, loadTrips, cluster, save, fmt, pct, st, type Item } from './simworld-lib';

const REF = process.env.REF === '1';
const BRAIN = process.env.BRAIN ?? 'research/driving/session2/cand-3.json';
const N = Number(process.env.N ?? 120), OFFSET = Number(process.env.OFFSET ?? 0), KIND = process.env.KIND ?? '', SEED_SHIFT = Number(process.env.SEED_SHIFT ?? 0);
const TAG = process.env.TAG ?? (REF ? 'ref' : 'cand3');
const loaded = REF ? null : Brain.fromJSON(JSON.parse(readFileSync(BRAIN, 'utf8')).brain ?? JSON.parse(readFileSync(BRAIN, 'utf8')))!;

class RefPilot extends Brain {
  agent: Agent | null = null;
  forward(): Float32Array {
    const out = this.act[this.act.length - 1], inp = this.act[0], a = this.agent;
    if (!a) { out[0] = 0; out[1] = 0; return out; }
    const v = a.car.v;
    const ang = inp[8] * 1.2, ld = 5 + v * 0.6;
    const wheel = Math.atan((2 * CAR.wheelbase * Math.sin(ang)) / Math.max(3, ld));
    const lock = Math.min(0.62, Math.atan((9 * CAR.wheelbase) / (v * v + 1)));
    out[0] = Math.max(-1, Math.min(1, wheel / lock));
    const dv = a.refSpeed() - v;
    out[1] = dv > 0 ? Math.min(1, dv * 0.8) : Math.max(-1, dv * 0.6);
    return out;
  }
}

const sig = signals(), trk = tracks();
// approaches in a strong conflict (simworld-signals.ts): crossing ways green together
const strongCtrl = new Set<number>();
for (let c = 0; c < sig.ctrlX.length; c++) {
  const ap = sig.approaches.filter((a) => a.ctrl === c);
  for (let i = 0; i < ap.length; i++) for (let j = i + 1; j < ap.length; j++) if (ap[i].group === ap[j].group && Math.abs(Math.cos(Math.atan2(ap[i].dy, ap[i].dx) - Math.atan2(ap[j].dy, ap[j].dx))) < 0.7071) strongCtrl.add(c);
}
const nearStrong = (x: number, y: number) => { for (const [v, c] of sig.junctionCtrl) if (strongCtrl.has(c) && Math.abs(st.x[v] - x) < 35 && Math.abs(st.y[v] - y) < 35) return true; return false; };

const { recs, routes } = loadTrips();
const pick = recs.map((r, i) => i).filter((i) => (KIND ? recs[i].kind === KIND : recs[i].kind === 'tight' || recs[i].kind === 'plain')).slice(OFFSET, OFFSET + N);
const { drive } = makeRunner();
const t0 = performance.now();

type Fail = { trip: number; kind: string; x: number; y: number; t: number; sinceStart: number; sinceRestart: number; box: number; lit: boolean; strong: boolean; track: boolean; v: number };
const fails: Fail[] = [];
const restartItems: Item[] = [], deadItems: Item[] = [], dwellItems: Item[] = [], startWaitItems: Item[] = [];
const appearItems: Item[] = [], endItems: Item[] = [], longRedItems: Item[] = [], trafficRedItems: Item[] = [];
const redWaits: number[] = [];
const tot = { trafficAtLineOver60Sec: 0, tramAppear: 0, tramAppearWithin100m: 0, tramAppearOnWayAhead: 0, trafficDeadAheadSec: 0, trips: 0, arrived: 0, km: 0, crashes: 0, stalls: 0, red: 0, speeding: 0, row: 0, driveSec: 0, budgetSec: 0, holdSec: 0, excessHoldSec: 0, deadTrips: 0, deadSec: 0, restarts: 0, restartOffRoad: 0, restartInBox: 0, restartOnTrack: 0, failAfterRestart5s: 0, startTramsWaiting: 0, startCarsWaiting: 0, tripsStartBlocked: 0, dwellInBoxNearSec: 0, tramStopsNearSec: 0 };
const kinds: Record<string, number> = {};
const p = { x: 0, y: 0 }, pj = { s: 0, lat: 0, i: 0 };
const LAT_BINS = 120, latHist = [new Float64Array(LAT_BINS), new Float64Array(LAT_BINS), new Float64Array(LAT_BINS), new Float64Array(LAT_BINS)];
const latStats = (h: Float64Array) => {
  const n = h.reduce((x, y) => x + y, 0), at = (q: number) => { let c = 0; for (let k = 0; k < LAT_BINS; k++) { c += h[k]; if (c >= q * n) return fmt((k + 1) * 0.05, 2); } return '6+'; };
  let max = 0; for (let k = 0; k < LAT_BINS; k++) if (h[k]) max = k;
  return { steps: n, p50: at(0.5), p90: at(0.9), p99: at(0.99), p999: at(0.999), max: fmt((max + 1) * 0.05, 2) };
};

for (const i of pick) {
  // (SEED_SHIFT=k: the same trips in another draw of traffic, trams and warm-up, to see how much a count moves with them
  // alone; a trip with no traffic stays without)
  const r = routes[i], seed = recs[i].seed && SEED_SHIFT ? ((recs[i].seed + SEED_SHIFT * 1000003) >>> 0) || 1 : recs[i].seed;
  const pilot = REF ? new RefPilot() : loaded!.clone();
  const cfg = worldFor(seed, FULL);
  let steps = 0, last = Fate.Driving as Fate, lastFailT = 0, restartStep = 0, startChecked = false, holdFrom = -1;
  let pendingRestart = false, failsHere = 0, sampleT = 0;
  const wasActive = new Map<object, boolean>();
  let redWait = 0, redAt: { x: number; y: number } | null = null;
  const limit = r.length / 3 + 70;
  const d = drive(pilot, r, seed, cfg, (a: Agent) => {
    if (REF) (pilot as RefPilot).agent = a;
    steps++;
    const t = steps * DT;
    if (!startChecked) {
      startChecked = true;
      // what already waits on the car when the trip begins (it stood through the warm-up)
      const tr: any = debugTrip.traffic, trams: any = debugTrip.trams;
      let cars = 0, tw = 0;
      if (tr) for (const c of tr.cars) if (c.active && c.blocker === a.id && Math.hypot(c.x - a.x, c.y - a.y) < 30) cars++;
      if (trams) for (const tm of trams.trams) if (tm.active && tm.waitOn === a.id) tw++;
      tot.startCarsWaiting += cars; tot.startTramsWaiting += tw;
      if (cars + tw) { tot.tripsStartBlocked++; startWaitItems.push({ x: a.x, y: a.y, note: `${cars} cars, ${tw} trams` }); }
    }
    // how far the car runs off its line, on straights and in turns (the turn over 4 m either side of it): the room a
    // lane needs beside the body
    if (a.v > 1) {
      const i0 = Math.max(0, a.idx - 16), i1 = Math.min(r.size - 1, a.idx + 16);
      const h0 = Math.atan2(r.y[a.idx] - r.y[i0], r.x[a.idx] - r.x[i0]), h1 = Math.atan2(r.y[i1] - r.y[a.idx], r.x[i1] - r.x[a.idx]);
      const turn = Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0))) > 0.3;
      const bin = Math.min(LAT_BINS - 1, Math.floor(Math.abs(a.lateral) / 0.05));
      latHist[turn ? 1 : 0][bin]++;
      // (in a turn, which side of the line: inside, toward the turn's centre, or outside; lateral is + right of travel)
      if (turn) {
        const cr = Math.cos(h0) * Math.sin(h1) - Math.sin(h0) * Math.cos(h1);
        latHist[Math.sign(a.lateral) === Math.sign(cr) ? 2 : 3][bin]++;
      }
    }
    if (pendingRestart) {
      // the first step after a failure: where the car was put back
      pendingRestart = false; tot.restarts++; restartStep = steps;
      const h = a.h;
      if (!r.fitsAt(a.progress)) tot.restartOffRoad++;
      if (bodyInBox(a.x, a.y, h) >= 0) tot.restartInBox++;
      if (trk.nearTrack(a.x, a.y, 2.2)) tot.restartOnTrack++;
      restartItems.push({ x: a.x, y: a.y });
    }
    // the network's car standing at a line that demands a stop (a red light): how long in one go
    if (a.stopDist < 12 && a.v < 0.3) { redWait += DT; redAt ??= { x: a.x, y: a.y }; }
    else if (redWait > 0) { redWaits.push(redWait); if (redWait > 60 && redAt) longRedItems.push({ x: redAt.x, y: redAt.y, note: `${Math.round(redWait)} s` }); redWait = 0; redAt = null; }
    // trams appearing (training sets hideBeyond = 0: anywhere 60 m or more from the car)
    {
      const trams: any = debugTrip.trams;
      if (trams) for (const tm of trams.trams) {
        const was = wasActive.get(tm) ?? false;
        if (tm.active && !was && steps > 1) {
          tot.tramAppear++;
          const f = tm.bodies[0], dd = Math.hypot(f.x - a.x, f.y - a.y);
          if (dd < 100) tot.tramAppearWithin100m++;
          let on = false;
          for (let s = a.progress; s < Math.min(r.length, a.progress + 60) && !on; s += 3) { r.at(s, p); for (const b of tm.bodies) if (Math.hypot(b.x - p.x, b.y - p.y) < 3) { on = true; break; } }
          if (on) { tot.tramAppearOnWayAhead++; appearItems.push({ x: f.x, y: f.y, note: `${Math.round(dd)} m from the car` }); }
        }
        wasActive.set(tm, tm.active);
      }
    }
    // once a second: trams dwelling (or standing) in a junction box near the car's way ahead
    if (t - sampleT >= 1) {
      sampleT = t;
      const trams: any = debugTrip.trams;
      if (trams) for (const tm of trams.trams) {
        if (!tm.active || tm.v > 0.2) continue;
        let inBox = -1;
        for (const b of tm.bodies) { const j = boxAt(b.x, b.y); if (j >= 0) { inBox = j; break; } }
        if (inBox < 0) continue;
        // near the car's way: the junction within 60 m of the route ahead
        let near = false;
        for (let s = a.progress; s < Math.min(r.length, a.progress + 80) && !near; s += 4) { r.at(s, p); if (Math.hypot(p.x - st.x[inBox], p.y - st.y[inBox]) < 25) near = true; }
        if (!near) continue;
        tot.tramStopsNearSec++;
        if (tm.dwell > 0) { tot.dwellInBoxNearSec++; dwellItems.push({ x: st.x[inBox], y: st.y[inBox] }); }
      }
      // traffic standing at the end of its trip (no way on planned) in the car's lane, within 40 m ahead
      const tr: any = debugTrip.traffic;
      if (tr) for (const c of tr.cars) {
        if (!c.active || c.car.v > 0.3 || c.route.length - c.progress > 4) continue;
        if (Math.hypot(c.x - a.x, c.y - a.y) > 45) continue;
        r.project(c.x, c.y, a.idx, pj);
        if (Math.abs(pj.lat) < 2 && pj.s > a.progress && pj.s < a.progress + 40) { tot.trafficDeadAheadSec++; endItems.push({ x: c.x, y: c.y }); }
      }
    }
    if (a.fate !== Fate.Driving && a.fate !== last && a.fate !== Fate.Arrived) {
      const onRoad = a.onRoad(surface);
      let kind = a.fate === Fate.Stalled ? 'stall' : a.fate === Fate.RanSignal ? 'red' : a.fate === Fate.OffRoute ? 'lost' : !onRoad ? 'kerb' : 'vehicle';
      if (kind === 'vehicle' && debugTrip.obstacles) {
        const id = debugTrip.obstacles.overlapping(a.x, a.y, a.h, a.id);
        kind = id >= 16_000_000 ? 'tram' : id >= 8_000_000 ? 'parked' : id >= 1_000_000 ? 'car' : 'vehicle';
      }
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      const box = bodyInBox(a.x, a.y, a.h);
      fails.push({ trip: i, kind, x: Math.round(a.x), y: Math.round(a.y), t: Math.round(t), sinceStart: Math.round(t), sinceRestart: restartStep ? Math.round((steps - restartStep) * DT * 10) / 10 : -1, box, lit: box >= 0 && sig.junctionCtrl.has(box), strong: nearStrong(a.x, a.y), track: trk.nearTrack(a.x, a.y, 2.2), v: Math.round(a.v * 10) / 10 });
      if (restartStep && (steps - restartStep) * DT < 5) tot.failAfterRestart5s++;
      lastFailT = t; pendingRestart = true; failsHere++;
      holdFrom = steps;
    }
    last = a.fate;
  });
  // the time the car stood held (a failure's 1.4 s, and the wait for a free restart slot)
  const end = d.arrived ? d.time : limit;
  const driveSec = steps * DT, hold = Math.max(0, end - driveSec);
  tot.trips++; tot.arrived += d.arrived ? 1 : 0; tot.km += d.km; tot.crashes += d.crashes; tot.stalls += d.stalls; tot.red += d.red; tot.speeding += d.speeding; tot.row += d.row;
  tot.driveSec += driveSec; tot.budgetSec += end; tot.holdSec += hold;
  const failures = d.crashes + d.stalls + d.red;
  tot.excessHoldSec += Math.max(0, hold - failures * 1.4);
  // the last failure never followed by a restart: the trip's remaining budget lost (no slot free, or the route's end)
  if (pendingRestart && !d.arrived && end - lastFailT > 3) {
    tot.deadTrips++; tot.deadSec += end - lastFailT;
    const lf = fails[fails.length - 1];
    deadItems.push({ x: lf.x, y: lf.y, w: end - lastFailT, note: `${lf.kind}, ${Math.round(end - lastFailT)} s left` });
  }
  void holdFrom; void failsHere;
  if (tot.trips % 10 === 0) console.log(`  ${tot.trips}/${pick.length} trips, ${((performance.now() - t0) / 1000).toFixed(0)} s, failures ${fails.length}, dead ${tot.deadTrips}`);
}

const byKind = (k: string) => fails.filter((f) => f.kind === k);
const share = (l: Fail[], f: (x: Fail) => boolean) => `${l.filter(f).length}/${l.length}`;
const out = {
  when: new Date().toISOString(), driver: REF ? 'reference driver' : BRAIN, trips: tot.trips, kind: KIND || 'generation', offset: OFFSET, seedShift: SEED_SHIFT,
  totals: { ...tot, km: fmt(tot.km, 2), perKm: { crashes: fmt(tot.crashes / tot.km, 2), stalls: fmt(tot.stalls / tot.km, 2), red: fmt(tot.red / tot.km, 2), speedingM: fmt(tot.speeding / tot.km, 1), row: fmt(tot.row / tot.km, 2) }, heldShareOfBudget: pct(tot.holdSec, tot.budgetSec), deadShareOfBudget: pct(tot.deadSec, tot.budgetSec) },
  failures: {
    kinds,
    atStart10s: share(fails, (f) => f.sinceStart <= 10 && f.sinceRestart < 0),
    within5sOfRestart: share(fails, (f) => f.sinceRestart >= 0 && f.sinceRestart < 5),
    inBox: share(fails, (f) => f.box >= 0), inLitBox: share(fails, (f) => f.lit), nearConflictingLight: share(fails, (f) => f.strong), onTrack: share(fails, (f) => f.track),
    byKind: Object.fromEntries(Object.keys(kinds).map((k) => [k, { n: byKind(k).length, inBox: share(byKind(k), (f) => f.box >= 0), nearConflictingLight: share(byKind(k), (f) => f.strong), onTrack: share(byKind(k), (f) => f.track), atStart10s: share(byKind(k), (f) => f.sinceStart <= 10 && f.sinceRestart < 0), afterRestart5s: share(byKind(k), (f) => f.sinceRestart >= 0 && f.sinceRestart < 5), spots: cluster(byKind(k).map((f) => ({ x: f.x, y: f.y }))).slice(0, 8) }])),
  },
  lateral: { straight: latStats(latHist[0]), turn: latStats(latHist[1]), turnInside: latStats(latHist[2]), turnOutside: latStats(latHist[3]) },
  redWaits: { n: redWaits.length, over45s: redWaits.filter((w) => w > 45).length, over60s: redWaits.filter((w) => w > 60).length, max: Math.round(Math.max(0, ...redWaits)), mean: fmt(redWaits.reduce((x, y) => x + y, 0) / Math.max(1, redWaits.length)) },
  spots: { longRed: cluster(longRedItems, 20).slice(0, 8), trafficLongRed: cluster(trafficRedItems, 20).slice(0, 8), tramAppearOnWayAhead: cluster(appearItems, 20).slice(0, 8), trafficDeadAhead: cluster(endItems, 20).slice(0, 8), all: cluster(fails.map((f) => ({ x: f.x, y: f.y, note: f.kind }))).slice(0, 15), dead: cluster(deadItems, 20).slice(0, 10), startBlocked: cluster(startWaitItems, 20).slice(0, 10), tramDwellInBox: cluster(dwellItems, 20).slice(0, 10) },
  fails,
};
save(`drive-${TAG}-${KIND || 'gen'}-${OFFSET}.json`, out);
console.log(JSON.stringify({ ...out, fails: undefined, failures: { ...out.failures, byKind: Object.fromEntries(Object.entries(out.failures.byKind).map(([k, v]) => [k, { ...v, spots: v.spots.slice(0, 4).map((c) => `${c.at.join(',')} ${c.street} (${c.n})`) }])) }, spots: Object.fromEntries(Object.entries(out.spots).map(([k, v]) => [k, v.slice(0, 6).map((c) => `${c.at.join(',')} ${c.street} (${c.n}${c.notes?.length ? `: ${c.notes[0]}` : ''})`)])) }, null, 1));
console.log(`done in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
