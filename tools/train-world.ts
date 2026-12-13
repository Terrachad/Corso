// The training world, shared by tools/train-par.ts (its workers) and the audits that must score a network exactly
// as training does: the city, the street graph, trips, the 48 validation trips and the trip runner (traffic with
// the app's no-despawn rules, trams on the real lines, parked cars along the kerbs, lights and stop signs).
//
// Env, as train-par reads it: TRAFFIC (cars around the car on trips with a traffic seed), TRAMS_TRAIN (trams),
// TIGHT (share of trips with a bend tighter than 6 m), SMOOTH / RISK / STALL / CRASH (fitness, see agent.ts).
import { WEIGHTS } from './score-weights';
import { readFileSync } from 'node:fs';
import { Streets } from '../src/sim/streets';
import { Surface } from '../src/sim/surface';
import { deckMouths, Decks } from '../src/city/decks';
import { Rng } from '../src/sim/rng';
import { Brain, LAYOUT, useInputs } from '../src/sim/brain';
import { Agent, Fate, FITNESS, SENSORS } from '../src/sim/agent';
import { randomTrip } from '../src/sim/trips';
import { Obstacles } from '../src/sim/obstacles';
import { Traffic, makePool } from '../src/sim/traffic';
import { Signals, StopKind } from '../src/sim/signals';
import { CAR } from '../src/sim/vehicle';
import { Route, setRouteSurface } from '../src/sim/route';
import { Trams } from '../src/sim/trams';
import { tramLines } from '../src/sim/appSetup';
import { parkingSpots, carParkSpots, ParkedBodies, PARKED_IDS } from '../src/sim/parking';
import { carOverlap } from '../src/sim/outline';
import type { CityFile } from '../src/city/data';

export const DT = 1 / 30;
export const TRAFFIC = Number(process.env.TRAFFIC ?? 0);
export const TRAMS_TRAIN = Number(process.env.TRAMS_TRAIN ?? 0);
export const TIGHT = Number(process.env.TIGHT ?? 0);
/** ALL_TRAFFIC=1: traffic on every trip (in the app there is always traffic); else on every other one */
export const ALL_TRAFFIC = process.env.ALL_TRAFFIC === '1';
/** WARMUP: seconds the traffic (and trams) drive before the trip starts, so queues have formed at the lights as
 *  in the app, where traffic has been running all along (a fresh scatter puts every car mid-street at speed) */
export const WARMUP = Number(process.env.WARMUP ?? 0);
/** the bubble traffic lives in round the car (the app: 420 m with 130 cars) */
export const BUBBLE = Number(process.env.BUBBLE ?? 260);
/** whether trip k (of a generation's trips, or of the validation set) runs with traffic */
export const hasTraffic = (k: number) => !!TRAFFIC && (ALL_TRAFFIC || k % 2 === 0);
FITNESS.smooth = WEIGHTS.smooth;
FITNESS.risk = Number(process.env.RISK ?? 0);
// PEDAL_V: stop-go (pedal work and reversals) counted only above this speed (default 0.3 = as before)
FITNESS.pedalV = Number(process.env.PEDAL_V ?? 0.3);
FITNESS.stall = Number(process.env.STALL ?? 0);
FITNESS.crash = Number(process.env.CRASH ?? 15);
// PACE=8: arrivals earn by speed (see FITNESS.pace); LANE: cost of driving off the lane line
FITNESS.pace = Number(process.env.PACE ?? 0);
FITNESS.lane = Number(process.env.LANE ?? 0.04);
// FAR: cost per second of standing further back than QUEUE_GAP behind a stopped car / STOP_GAP short of a line
FITNESS.far = Number(process.env.FAR ?? 0);
// LAG: cost per metre fallen behind the good driver in the car's place (Agent.vRef)
FITNESS.lag = WEIGHTS.lag;
FITNESS.pedal = WEIGHTS.pedal;
FITNESS.queueGap = Number(process.env.QUEUE_GAP ?? 8);
FITNESS.stopGap = Number(process.env.STOP_GAP ?? 8);

// CITY_FILE: another map for the audits (the old one is data-raw/map-backup-1128/milano.json)
export const city: CityFile = JSON.parse(readFileSync(process.env.CITY_FILE ?? 'public/data/milano.json', 'utf8'));
export const streets = new Streets(city.graph);
// one-way streets with tram tracks keep their lane right, as in the app (Streets.markTramEdges)
streets.markTramEdges(tramLines(city.trams));
// car lanes off the oncoming trams' track, as in the app (Streets.markTramLanes), before any route is planned
const TRACKS = new Trams(tramLines(city.trams), 0, 0);
TRACKS.orient(streets);
{ const tk = TRACKS.tracks(); streets.markTramLanes(tk.lines, tk.way); }
// the honest sensor set (PLAN.md 3.1, stage B; all off by default): INPUTS=45 HONEST=1, LEAD_SCALE (inputs 14-15
// while they fade), RADAR=path (an ACC radar on the predicted path, Agent SENSORS) or RADAR=cone (a plain cone). The sat-nav knows the tracks, with trams on the trip or not
if (process.env.INPUTS) useInputs(Number(process.env.INPUTS));
SENSORS.honest = process.env.HONEST === '1';
SENSORS.radar = process.env.RADAR === 'path' ? 'path' : process.env.RADAR === '1' || process.env.RADAR === 'cone' ? 'cone' : '';
SENSORS.leadScale = Number(process.env.LEAD_SCALE ?? 1);
if (SENSORS.honest) SENSORS.nearTrack = (x, y) => TRACKS.nearTrack(x, y, 2.0);
if (SENSORS.honest && LAYOUT[0] < 45) throw new Error('HONEST=1 needs INPUTS=45');
export const BOUNDS = city.bounds.map((v) => v / 10) as [number, number, number, number];
// the drivable surface, set before any route is planned: routes fit their bends and keep their lane line on the
// road with it, so a route planned here (the trips of a generation, the validation set) is the same route a worker
// or the app plans from the same nodes
export const surface = new Surface(city.asphalt);
deckMouths(surface, city.graph);
setRouteSurface(surface);

export type Result = { f: number; arrived: number; crashed: number; time: number; red: number; risk: number; /** steering work */ steer: number; /** metres driven */ metres: number };

/** The world a trip runs in: traffic cars round the car, trams, seconds of warm-up (the curriculum eases these). */
export type WorldCfg = { traffic: number; trams: number; warmup: number };
/** the full world, as the env sets it (validation always runs in it) */
export const FULL: WorldCfg = { traffic: TRAFFIC, trams: TRAMS_TRAIN, warmup: WARMUP };

/**
 * The graded trip score (since 2026-11-29). A trip used to end at the first crash or stall: arriving earned up to 600,
 * a crash lost all of it and 150 more, and one trip's score swung by about 580 while networks differed by about 56,
 * so a generation's 3-6 trips ranked them almost at random. Now a trip runs for its time budget as the app drives: after
 * a crash, a long stall or a red light run the car is put back on the lane (just behind, or past a spot that keeps
 * failing) and drives on. The score: metres driven along the route, an arrival credit (ARRIVE plus PACE_TIME per second
 * left of the budget), less CRASH per crash, STALL per stall, RED per red light, and the lane, far-standing,
 * close-call and smoothness costs of FITNESS.
 */
// A crash and a red light cost what a viewer would make of them (since 2026-11-29; G_CRASH, G_RED): at 150 and 40 a
// crash was worth 25 s of pace, and a network that crashed on 60% of trips and weaved (no steering cost) outscored
// calmer ones (tools/audit/score-why.ts). The first, empty-street levels keep FITNESS.crash in the classic score,
// where a trip ends at the crash and a still-learning network must not prefer standing still.
// A stall (G_STALL) is a car standing with nothing in its way for 6 s, or 90 s in any wait: the viewer sees it stuck.
export const GRADED = { arrive: 100, paceTime: Number(process.env.PACE_TIME ?? 6), crash: WEIGHTS.crash, stall: WEIGHTS.stall, red: WEIGHTS.red, hold: 1.4,
  /** (the road rules) a metre over the speed limit, a right-of-way break */
  speeding: WEIGHTS.speeding, row: WEIGHTS.row };
/** the world of the trip being driven, for the audits (tools/audit/ref-driver.ts) */
export const debugTrip: { traffic: Traffic | null; trams: Trams | null; obstacles: Obstacles | null } = { traffic: null, trams: null, obstacles: null };
export type TripScore = { score: number; arrived: boolean; time: number; crashes: number; stalls: number; red: number; driven: number; risk: number; lag: number; steer: number; pedal: number;
  /** odometer (km, restarts included) and the reversals a viewer sees: steering (|steer| > 0.2 changes side, over 2 m/s), throttle/brake (|pedal| > 0.3, moving) */
  km: number; steerRev: number; pedalRev: number;
  /** (the road rules) metres over the speed limit, right-of-way breaks */
  speeding: number; row: number };
/** SCORE=costkm: a network's score is minus its pooled cost per km against the good driver, with penalties above
 *  the weaving and stop-go limits (research/driving/PLAN.md 4.2). KS, KT: penalty per reversal a km over TAU_S, TAU_T */
export const COSTKM = process.env.SCORE === 'costkm';
const KS = Number(process.env.KS ?? 6), KT = Number(process.env.KT ?? 12);
const TAU_S = Number(process.env.TAU_S ?? 82), TAU_T = Number(process.env.TAU_T ?? 35);
/** RAND_WORLD=1: each trip's traffic (x0.7-1.3), trams (4-8) and warm-up (30-60 s) drawn from its seed */
const RAND_WORLD = process.env.RAND_WORLD === '1';
/** the world one trip runs in: `cfg`, or with RAND_WORLD drawn from the trip's seed (the same for every network) */
export function worldFor(seed: number, cfg: WorldCfg): WorldCfg {
  if (!RAND_WORLD || !seed || cfg.traffic <= 0) return cfg;
  const q = new Rng((seed ^ 0x9e3779b9) >>> 0);
  return { traffic: Math.round(cfg.traffic * q.range(0.7, 1.3)), trams: cfg.trams > 0 ? 4 + q.int(5) : 0, warmup: cfg.warmup > 0 ? 30 + q.range(0, 30) : 0 };
}

// WHOLE_MAP=1: trip origins anywhere on the map (default: within 1.6 km of the centre, which left the edges untrained)
const WHOLE = process.env.WHOLE_MAP === '1';
const MAPC = { centerX: (BOUNDS[0] + BOUNDS[2]) / 2, centerY: (BOUNDS[1] + BOUNDS[3]) / 2, radius: Math.max(BOUNDS[2] - BOUNDS[0], BOUNDS[3] - BOUNDS[1]) / 2 };
// TRIP_ORIGIN=length: the origin is the start of a directed edge drawn by its length, so every street is trained in
// proportion to how much of it there is (PLAN.md item 2c)
const BY_LENGTH = process.env.TRIP_ORIGIN === 'length';
let edgeCum: Float64Array | null = null, edgeFrom: Int32Array | null = null;
const originByLength = (r: Rng) => {
  if (!edgeCum) {
    const st = streets as any, n = st.adj.length;
    edgeCum = new Float64Array(n); edgeFrom = new Int32Array(n);
    let acc = 0;
    for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
      const b = st.adj[e];
      acc += Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]); edgeCum[e] = acc; edgeFrom[e] = a;
    }
  }
  const u = r.next() * edgeCum[edgeCum.length - 1];
  let lo = 0, hi = edgeCum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (edgeCum[m] < u) lo = m + 1; else hi = m; }
  const a = edgeFrom![lo];
  return { centerX: (streets as any).x[a], centerY: (streets as any).y[a], radius: 1 };
};
export const trip = (r: Rng, min: number, max: number, tight = false) => {
  for (let k = 0; ; k++) {
    const t = BY_LENGTH ? randomTrip(streets, r, city.names, { min, max, bounds: BOUNDS, ...originByLength(r) }, 8)
      : randomTrip(streets, r, city.names, WHOLE ? { min, max, bounds: BOUNDS, ...MAPC } : { min, max, radius: 1600, bounds: BOUNDS });
    if (t && (!tight || t.minRadius < 6 || k > 200)) return t;
  }
};

/** TRIP_MIX=tramturn (PLAN.md item 19, stage B's sensor arm): a trip that turns across tram tracks (a bend under 15 m
 *  radius within 20 m of where the route reaches tracks) or crosses them with no light (no signal stop line in the
 *  25 m before); after 60 tries, any trip */
let mixSignals: Signals | null = null;
export function tramTrip(r: Rng, min: number, max: number) {
  if (!mixSignals) { mixSignals = new Signals(streets, city.furniture, surface); mixSignals.trackAt = (x, y) => TRACKS.nearTrack(x, y, 2.2); }
  const p = { x: 0, y: 0 };
  const bendAt = (rt: Route, s: number) => {
    let minR = Infinity;
    for (let q = 2; q < rt.size - 2; q++) {
      if (Math.abs(rt.s[q] - s) > 20) continue;
      const ax = rt.x[q - 2], ay = rt.y[q - 2], bx = rt.x[q], by = rt.y[q], cx = rt.x[q + 2], cy = rt.y[q + 2];
      const a2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
      if (a2 > 1e-4) minR = Math.min(minR, (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy)) / (2 * a2));
    }
    return minR;
  };
  for (let k = 0; ; k++) {
    const t = trip(r, min, max, false);
    if (k >= 60) return t;
    const stops = mixSignals.stopsFor(t).filter((st) => st.kind === StopKind.Signal);
    let was = false;
    for (let s = 0; s <= t.length; s += 2) {
      t.at(s, p, 0);
      const on = TRACKS.nearTrack(p.x, p.y, 2.0);
      if (on && !was && s > 30 && (bendAt(t, s) < 15 || !stops.some((st) => st.s > s - 25 && st.s < s + 5))) return t;
      was = on;
    }
  }
}

/** the 48 validation trips (500-1400 m; with TIGHT half include a tight bend) and their traffic seeds */
export function validationSet() {
  const vr = new Rng(424242);
  const routes: Route[] = Array.from({ length: 48 }, (_, k) => trip(vr, 500, 1400, TIGHT > 0 && k % 2 === 0));
  const seeds = routes.map((_, k) => (hasTraffic(k) ? 7000 + k : 0));
  return { routes, seeds };
}

/** n trips never used for selection (held-out and review sets, PLAN.md item 2e): half with a tight bend, each with a traffic seed */
export function freshSet(seed: number, n: number) {
  const r = new Rng(seed);
  const routes: Route[] = Array.from({ length: n }, (_, k) => trip(r, 500, 1400, k % 2 === 0));
  return { routes, seeds: routes.map(() => 1 + r.int(1e9)) };
}

/**
 * Where a failed car may be put back (the graded drive's restart), as a test of a place `at` metres along its route:
 * why a car started there (Agent.start: on the lane line, facing it 3 m on) would stand wrong, or '' when it may. Off
 * the road; with its body (and a metre) in a junction's box, from the mouth the route comes in by to the one it
 * leaves by (Signals.mouthOf: where each street narrows back to its own width); on or by a tram track (2.2 m: the
 * tram's half width and the car's); on a parked car (its centre within 2.2 m, as the app's World.respawn counts one,
 * or the two touching); within 8 m of any other car or tram.
 * Until 2026-12-13 a parked car anywhere within 8 m took a place: parked cars stand within 8 m of a quarter of the
 * route's length, and on a street lined with them no place was ever free, so the car stood out the rest of the trip's
 * budget (tools/audit/simworld-restarts.ts).
 */
export function restartCheck(sig: Signals) {
  const boxes = new WeakMap<Route, number[]>();
  const boxesOf = (r: Route) => {
    let b = boxes.get(r);
    if (b) return b;
    b = [];
    for (let k = 0; k < r.nodes.length; k++) {
      const j = r.nodes[k];
      if (sig.degree[j] < 3) continue;
      const sj = r.s[r.nodeSample[k]];
      b.push(sj - (k > 0 ? sig.mouthOf(r.nodes[k - 1], j).t : 6), sj + (k + 1 < r.nodes.length ? sig.mouthOf(r.nodes[k + 1], j).t : 6));
    }
    boxes.set(r, b);
    return b;
  };
  const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
  return (r: Route, at: number, obstacles: Obstacles | null, self: number): string => {
    if (!r.fitsAt(at)) return 'kerb';
    const B = boxesOf(r), half = CAR.length / 2 + 1;
    for (let i = 0; i < B.length; i += 2) if (at + half > B[i] && at - half < B[i + 1]) return 'box';
    r.at(at, p); r.at(at + 3, q);
    const h = Math.atan2(q.y - p.y, q.x - p.x), hx = Math.cos(h), hy = Math.sin(h);
    for (const d of [-2, 0, 2]) if (TRACKS.nearTrack(p.x + hx * d, p.y + hy * d, 2.2)) return 'track';
    let why = '';
    obstacles?.near(p.x, p.y, 10, (b) => {
      if (why || b.id === self) return;
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (b.id >= PARKED_IDS && b.id < PARKED_IDS + 8_000_000) { if (d < 2.2 || carOverlap(p.x, p.y, h, b) > 0) why = 'parked'; } else if (d < 8) why = 'vehicle';
    });
    return why;
  };
}

/**
 * The place a failed car is put back: the first place `check` passes (restartCheck), tried in order round `from`
 * metres along the route, as the app's World.respawn tries them: back first, then on (after a second failure at the
 * same spot only on, past it). Where none of those is free and only the street itself is in the way (a kerb, a box, a
 * track, a parked car), or after `waited` s of cars and trams in the way, the rest of the route too, nearest first, from
 * 48 m on and 108 m back (along a tram street a car's lane can lie on the track for 400 m and more). Returns the place,
 * -1 to wait a second and look again (cars or trams in the way), or -2 when no place on the whole route ever will be
 * (the trip is over, as when the route ends).
 */
export function restartPlace(r: Route, from: number, skip: boolean, waited: number, check: (at: number) => string): number {
  const near = skip ? [0, 8, 16, 24, 32, 45, 60, 80, 100] : [0, -8, -16, -24, -32, -45, -60, -80, -100, 12, 24, 40];
  let moving = false;
  const pick = (list: number[]) => {
    for (const d of list) {
      const at = from + d;
      if (at <= 2 || at >= r.length - 12) continue;
      const why = check(at);
      if (!why) return at;
      if (why === 'vehicle') moving = true;
    }
    return -1;
  };
  let at = pick(near);
  if (at >= 0 || (moving && waited < 4)) return at;
  const wide: number[] = [];
  for (let d = 48; d <= r.length; d += 8) wide.push(skip ? d + 60 : d, -d - 60);
  if (skip) wide.sort((a, b) => (a > 0 ? 0 : 1) - (b > 0 ? 0 : 1)); // (past the spot first, back only after)
  at = pick(wide);
  return at >= 0 ? at : moving ? -1 : -2;
}

/** the trip runner (builds the surface, signals and parked cars once) */
export function makeRunner() {
  const signals = new Signals(streets, city.furniture, surface);
  // cars' stop lines off the tram tracks in every trip, with trams or not (Signals.beforeTracks)
  signals.trackAt = (x, y) => TRACKS.nearTrack(x, y, 2.2);
  const tramPolys = tramLines(city.trams);
  // parked cars along the kerbs, as in the app: standing obstacles the network must see and never hit
  const cross: number[] = [];
  for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(streets.x[n], streets.y[n]); }
  const carDecks = new Decks(city.graph);
  const parked = new ParkedBodies([...parkingSpots(streets, surface, tramPolys, cross), ...carParkSpots(city.asphalt.deckBays ?? [], (x, z) => carDecks.heightAt(x, z, Decks.REACH))]);
  // the routes traffic draws its cars from: planned once from a fixed seed and frozen, so a trip replays the same
  // way whatever ran before it (and in whichever worker)
  const pool = makePool(streets, city.names, 99, 2400, BOUNDS);
  // where a failed car may be put back (see restartCheck)
  const restartFree = restartCheck(signals);

  // probe (audits): called once when the trip ends, with the world as it was at the end
  // the network's car on the lights' detectors, like every other car (Signals.call)
  const callFor = (a: Agent) => {
    const front = a.progress + CAR.length / 2;
    const st = a.stops.stopAhead(front);
    if (st && st.kind === StopKind.Signal) signals.call(st.ctrl, st.group, st.s - front, a.v);
  };
  const run = (brain: Brain, route: Route, trafficSeed: number, probe?: (w: { a: Agent; obstacles: Obstacles; traffic: Traffic | null; trams: Trams | null; timedOut: boolean }) => void, each?: (a: Agent) => void) => {
    const a = new Agent(brain);
    a.sig = signals;
    signals.reset((route.length * 7.31) % 1000);
    a.start(route);
    const limit = route.length / 3 + 70;
    if (trafficSeed && TRAFFIC) {
      const obstacles = new Obstacles();
      obstacles.underAt = (x, y) => surface.isUnder(x, y); obstacles.roadLevel = (r, s, x, y) => streets.levelAt(r, s, x, y); obstacles.pointLevel = (x, y) => streets.pointLevel(x, y);
      const traffic = new Traffic(streets, city.names, new Rng(trafficSeed), TRAFFIC, pool);
      traffic.sig = signals;
      traffic.onRowBreak = () => a.noteRowBreak();
      traffic.bounds = BOUNDS;
      traffic.bubble = BUBBLE;
      traffic.lodRadius = 120; // distant traffic at 10 Hz: it can't reach the car within the next few seconds
      const trams = TRAMS_TRAIN > 0 ? new Trams(tramPolys, trafficSeed, TRAMS_TRAIN) : null;
      if (trams) { trams.bubble = 450; trams.onBlocked = (id) => traffic.retire(id); trams.retireBeyond = 0; trams.hideBeyond = 0; trams.orient(streets); trams.obeySignals(signals); traffic.onTrack = (x, y) => trams.nearTrack(x, y); traffic.tramWaitOn = (id) => trams.waitOnOf(id); }
      obstacles.add(a);
      traffic.scatter(a.x, a.y, obstacles);
      // warm-up: the world runs on round the car standing at its start (traffic sees it and keeps clear of it)
      for (let t = 0; t < WARMUP; t += DT) {
        obstacles.clear();
        obstacles.add(a);
        parked.addNear(obstacles, a.x, a.y, 140);
        for (const c of traffic.cars) if (c.active) obstacles.add(c);
        if (trams) { trams.addTo(obstacles); trams.update(DT, a.x, a.y, obstacles); }
        traffic.update(DT, a.x, a.y, obstacles);
        callFor(a); signals.update(DT);
      }
      while (a.alive && a.time < limit) {
        obstacles.clear();
        obstacles.add(a);
        parked.addNear(obstacles, a.x, a.y, 140);
        for (const c of traffic.cars) if (c.active) obstacles.add(c);
        if (trams) { trams.addTo(obstacles); trams.update(DT, a.x, a.y, obstacles); } // bodies first: trams see each other
        traffic.update(DT, a.x, a.y, obstacles);
        callFor(a); signals.update(DT);
        a.step(DT, surface, obstacles);
        // same as the app: a car that touches us from behind or the side stays where it is
        a.hitBy = 0;
        each?.(a);
      }
      probe?.({ a, obstacles, traffic, trams, timedOut: a.alive });
    } else {
      // no traffic, but the parked cars are there
      const obstacles = new Obstacles();
      obstacles.underAt = (x, y) => surface.isUnder(x, y); obstacles.roadLevel = (r, s, x, y) => streets.levelAt(r, s, x, y); obstacles.pointLevel = (x, y) => streets.pointLevel(x, y);
      while (a.alive && a.time < limit) {
        obstacles.clear(); obstacles.add(a); parked.addNear(obstacles, a.x, a.y, 140);
        callFor(a); signals.update(DT); a.step(DT, surface, obstacles);
        each?.(a);
      }
      probe?.({ a, obstacles, traffic: null, trams: null, timedOut: a.alive });
    }
    if (a.alive) a.fate = Fate.Stalled;
    return a;
  };

  /** One trip with the graded score (see GRADED): the car drives the trip's whole time budget, put back after a failure. */
  const drive = (brain: Brain, route: Route, trafficSeed: number, cfg: WorldCfg = FULL, each?: (a: Agent) => void): TripScore => {
    const a = new Agent(brain);
    a.sig = signals;
    signals.reset((route.length * 7.31) % 1000);
    a.start(route);
    const limit = route.length / 3 + 70;
    const obstacles = new Obstacles();
    obstacles.underAt = (x, y) => surface.isUnder(x, y); obstacles.roadLevel = (r, s, x, y) => streets.levelAt(r, s, x, y); obstacles.pointLevel = (x, y) => streets.pointLevel(x, y);
    const withTraffic = !!trafficSeed && cfg.traffic > 0;
    const traffic = withTraffic ? new Traffic(streets, city.names, new Rng(trafficSeed), cfg.traffic, pool) : null;
    let trams: Trams | null = null;
    if (traffic) {
      traffic.sig = signals; traffic.bounds = BOUNDS; traffic.bubble = BUBBLE; traffic.lodRadius = 120;
      traffic.onRowBreak = () => a.noteRowBreak();
      if (cfg.trams > 0) {
        const tr = new Trams(tramPolys, trafficSeed, cfg.trams);
        tr.bubble = 450; tr.onBlocked = (id) => traffic.retire(id); tr.retireBeyond = 0; tr.hideBeyond = 0; tr.orient(streets); tr.obeySignals(signals);
        traffic.onTrack = (x, y) => tr.nearTrack(x, y); traffic.tramWaitOn = (id) => tr.waitOnOf(id);
        trams = tr;
      }
      obstacles.add(a);
      traffic.scatter(a.x, a.y, obstacles);
    }
    // the world round the car for one step (the car itself steps after, when it is driving)
    const world = () => {
      obstacles.clear();
      obstacles.add(a);
      parked.addNear(obstacles, a.x, a.y, 140);
      if (traffic) {
        for (const c of traffic.cars) if (c.active) obstacles.add(c);
        if (trams) { trams.addTo(obstacles); trams.update(DT, a.x, a.y, obstacles); }
        traffic.update(DT, a.x, a.y, obstacles);
      }
      callFor(a); signals.update(DT);
    };
    debugTrip.traffic = traffic; debugTrip.trams = trams; debugTrip.obstacles = obstacles;
    if (traffic) for (let t = 0; t < cfg.warmup; t += DT) world();
    const out: TripScore = { score: 0, arrived: false, time: limit, crashes: 0, stalls: 0, red: 0, driven: 0, risk: 0, lag: 0, steer: 0, pedal: 0, km: 0, steerRev: 0, pedalRev: 0, speeding: 0, row: 0 };
    let t = 0, reached = a.progress, hold = 0, lastX = 1e9, lastY = 1e9, failCount = 0, sSide = 0, pSide = 0;
    let lane = 0, far = 0, risk = 0, steer = 0, lag = 0, pedal = 0, speeding = 0, row = 0;
    const bank = () => { lane += a.laneError; far += a.farStand; risk += a.risk; steer += a.steerWork; lag += a.lag; pedal += a.pedalWork; speeding += a.overSpeed; row += a.rowBreaks; };
    // put the car back: just behind the failure, past a spot that keeps failing; on a free stretch of lane, out of
    // junction boxes, off tram tracks, clear of parked cars and away from traffic (restartCheck, restartPlace)
    let waited = 0;
    const restart = (): boolean | null => {
      const same = Math.hypot(a.x - lastX, a.y - lastY) < 30;
      failCount = same ? failCount + 1 : 1; lastX = a.x; lastY = a.y;
      const s = failCount >= 3 ? a.progress + 40 : failCount === 2 ? a.progress + 18 : Math.max(0, a.progress - 4);
      if (s > route.length - 12) return false;
      const at = restartPlace(route, s, failCount >= 2, waited, (x) => restartFree(route, x, obstacles, a.id));
      if (at === -2) return false; // no place on the whole route: the trip is over, as at the route's end
      if (at < 0) { failCount--; waited++; return null; } // nowhere free yet: wait and look again
      waited = 0;
      bank();
      a.start(route, at);
      // (a skip past the spot is no progress of the car's own)
      if (at > reached) reached = at;
      return true;
    };
    while (t < limit) {
      world();
      t += DT;
      if (hold > 0) {
        hold -= DT;
        if (hold <= 0) {
          const r = restart();
          if (r === false) break;
          if (r === null) hold = 1;
        }
        continue;
      }
      a.step(DT, surface, obstacles);
      a.hitBy = 0;
      if (a.progress > reached) { out.driven += a.progress - reached; reached = a.progress; }
      {
        const o = a.brain.act[a.brain.act.length - 1], st = Math.max(-1, Math.min(1, o[0])), th = Math.max(-1, Math.min(1, o[1]));
        out.km += (a.v * DT) / 1000;
        if (a.v > 2 && Math.abs(st) > 0.2) { const g = Math.sign(st); if (sSide && g !== sSide) out.steerRev++; sSide = g; }
        if (Math.abs(th) > 0.3) { const g = Math.sign(th); if (pSide && g !== pSide && a.v >= FITNESS.pedalV) out.pedalRev++; pSide = g; }
      }
      each?.(a);
      if (a.fate === Fate.Arrived) { out.arrived = true; out.time = t; break; }
      if (a.fate !== Fate.Driving) {
        if (a.fate === Fate.Stalled) out.stalls++;
        else if (a.fate === Fate.RanSignal) out.red++;
        else out.crashes++;
        hold = GRADED.hold;
      }
    }
    bank();
    out.risk = risk;
    out.score = out.driven + (out.arrived ? GRADED.arrive + (limit - out.time) * GRADED.paceTime : 0)
      - out.crashes * GRADED.crash - out.stalls * GRADED.stall - out.red * GRADED.red
      - far * FITNESS.far - lane * FITNESS.lane - risk * FITNESS.risk - steer * FITNESS.smooth - lag * FITNESS.lag - pedal * FITNESS.pedal
      - speeding * GRADED.speeding - row * GRADED.row;
    out.lag = lag; out.steer = steer; out.pedal = pedal; out.speeding = speeding; out.row = row;
    return out;
  };

  /** a network scored on a set of trips (graded, see GRADED), as one entry of a generation */
  const score = (brain: Brain, routes: Route[], seeds: number[], onTrip?: () => void, cfg: WorldCfg = FULL): Result => {
    let f = 0, arrived = 0, crashed = 0, time = 0, red = 0, risk = 0, steer = 0, metres = 0;
    let lag = 0, stalls = 0, pedal = 0, km = 0, sRev = 0, pRev = 0, speeding = 0, row = 0;
    routes.forEach((r, k) => {
      const seed = seeds[k] ?? 0;
      const d = drive(brain, r, seed, worldFor(seed, cfg));
      onTrip?.();
      f += d.score;
      risk += d.risk;
      if (d.arrived) { arrived++; time += d.time; }
      crashed += d.crashes;
      red += d.red;
      steer += d.steer; metres += d.driven;
      lag += d.lag; stalls += d.stalls; pedal += d.pedal; km += d.km; sRev += d.steerRev; pRev += d.pedalRev; speeding += d.speeding; row += d.row;
    });
    if (COSTKM) {
      const k = Math.max(0.05, km), rs = sRev / k, rt = pRev / k;
      // (the same formula as tools/race.ts cost(); risk = seconds of close calls, FITNESS.risk = RISK)
      const cost = (lag + GRADED.crash * crashed + GRADED.stall * stalls + GRADED.red * red + FITNESS.smooth * steer + FITNESS.pedal * pedal + FITNESS.risk * risk + GRADED.speeding * speeding + GRADED.row * row) / k
        + KS * Math.max(0, rs - TAU_S) + KT * Math.max(0, rt - TAU_T);
      return { f: -cost, arrived, crashed, time, red, risk, steer: rs, metres };
    }
    return { f: f / routes.length, arrived, crashed, time, red, risk, steer, metres };
  };
  /** the classic score (a trip ends at the first failure; Agent.fitness): the curriculum's first, empty-street
   *  levels, where a network still learning to steer would otherwise creep along to avoid the cost of each restart */
  const scoreClassic = (brain: Brain, routes: Route[], seeds: number[], onTrip?: () => void): Result => {
    let f = 0, arrived = 0, crashed = 0, time = 0, red = 0, risk = 0, steer = 0, metres = 0;
    routes.forEach((r, k) => {
      const a = run(brain, r, seeds[k] ?? 0);
      onTrip?.();
      // without the good driver's lag: here a trip ends at the first crash or red light, and ending it early would
      // stop the lag adding up (the first new run on this score ran red lights in 43 of its first 45 generations)
      f += a.fitness() + a.lag * FITNESS.lag;
      risk += a.risk;
      if (a.fate === Fate.Arrived) { arrived++; time += a.time; }
      if (a.fate === Fate.Crashed) crashed++;
      if (a.fate === Fate.RanSignal) red++;
      steer += a.steerWork; metres += a.progress;
    });
    return { f: f / routes.length, arrived, crashed, time, red, risk, steer, metres };
  };
  return { run, drive, score, scoreClassic, signals, surface, parked };
}
