// Ambient traffic: rule-based cars. Stanley lane tracking + curvature-aware speed profile +
// Intelligent Driver Model for gaps, explicit junction priority (never driving through another car).
// They live in a bubble around the camera focus so density stays high where you look.
import { Vehicle, CAR } from './vehicle';
import type { Body, Obstacles } from './obstacles';
import { Route, laneOffset } from './route';
import { PARKED_IDS } from './parking';
import type { Streets } from './streets';
import { Rng } from './rng';
import { randomTrip, type Bounds } from './trips';
import { StopTracker, StopKind, type Signals } from './signals';
import { RULES, priority, wayAt, type Way } from './rules';
import { hyp } from './fmath';

/** a car that should give way still goes when it reaches the conflict this much (s) before the car with priority */
const GAP_ACCEPT = 2.5;
/** traffic keeps to the speed limit: this share of it on a 50 road (as before the rules), all of it at 30 or below */
const limitShare = (v: number) => (v < 9 ? 1.0 : 0.82);
const wayA: Way = { j: 0, m: 0, o: 0, inX: 0, inY: 0, outX: 0, outY: 0, turn: 0 };
const wayB: Way = { j: 0, m: 0, o: 0, inX: 0, inY: 0, outX: 0, outY: 0, turn: 0 };
const oneProj = { s: 0, lat: 0, i: 0 };

/**
 * Routes planned for traffic, kept for reuse and indexed by the 200 m cells they pass through. Each Traffic keeps
 * its own: a pool shared between Traffics made what a trip's cars drove depend on every trip run before it in the
 * same process, so training scored the same network on the same trip differently from run to run.
 */
const POOL_CELL = 200, POOL_MAX = 2400;
/** the most edges a traffic plan may search when the step has a budget (Traffic.planBudget, the app) */
const PLAN_CAP = 4000;
export type Pool = { cells: Map<number, Route[]>; all: Route[]; frozen?: boolean };
const cellKey = (x: number, y: number) => (Math.floor(x / POOL_CELL) + 500) * 1000 + (Math.floor(y / POOL_CELL) + 500);
function poolAdd(p: Pool, r: Route) {
  if (p.frozen || p.all.length >= POOL_MAX) return;
  p.all.push(r);
  const seen = new Set<number>();
  for (let q = 0; q < r.size; q += 10) {
    const k = cellKey(r.x[q], r.y[q]);
    if (seen.has(k)) continue;
    seen.add(k);
    let list = p.cells.get(k);
    if (!list) p.cells.set(k, (list = []));
    list.push(r);
  }
}

/**
 * A ready pool for training: `n` routes planned across the area from a fixed seed, then frozen (never added to),
 * so every trip draws its cars from the same routes, fast and the same in every run and every worker.
 */
export function makePool(st: Streets, names: string[], seed: number, n: number, bounds: Bounds): Pool {
  const p: Pool = { cells: new Map(), all: [] };
  const rng = new Rng(seed);
  for (let k = 0; p.all.length < n && k < n * 4; k++) {
    const r = randomTrip(st, rng, names, { min: 250, max: 900, radius: 1900, bounds });
    if (r) poolAdd(p, r);
  }
  p.frozen = true;
  return p;
}

/** Per route: the speed each sample's bend allows (comfortable lateral acceleration), computed once. */
const bendLimits = new WeakMap<Route, Float32Array>();
function bendLimit(r: Route) {
  let v = bendLimits.get(r);
  if (v) return v;
  v = new Float32Array(r.size).fill(99);
  for (let q = 1; q + 1 < r.size; q++) {
    const h0 = Math.atan2(r.y[q] - r.y[q - 1], r.x[q] - r.x[q - 1]), h1 = Math.atan2(r.y[q + 1] - r.y[q], r.x[q + 1] - r.x[q]);
    let d = h1 - h0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const ds = Math.max(0.5, r.s[q + 1] - r.s[q - 1]) / 2;
    const k = Math.abs(d) / ds;
    if (k > 1e-3) v[q] = Math.sqrt(LAT_ACC / k);
  }
  bendLimits.set(r, v);
  return v;
}
const tmp = { x: 0, y: 0 };
const proj = { s: 0, lat: 0, i: 0 };
const projF = { s: 0, lat: 0, i: 0 };

export class TrafficCar implements Body {
  /** 1,000,000 + its place in its Traffic: the same in every run, so a trip replays the same way */
  readonly id: number;
  readonly car = new Vehicle();
  route!: Route;
  /** seconds until the next try to plan on from the end of this trip (see Traffic.continueTrip) */
  nextTry = 0;
  /** the tries already made at planning on (Traffic.continueTrip goes on from here when a step's plans ran out) */
  planTries = 0;
  /** sideways shift from the lane line (m, + = right): pulling aside for the network's car */
  aside = 0;
  /** seconds left in which this car stops predicting the network's car's path (to clear a junction) */
  goFirst = 0;
  /** in a tunnel (Obstacles.add sets it) */
  under?: boolean;
  lvl?: number;
  /** seconds face to face with the network's car, waiting on it (creeping included): when to make room for it */
  faceHero = 0;
  /** the car I wait for holds me only softly (its predicted path, a merge, or face to face), not as a queue */
  soft = false;
  /** what I wait for stands in the junction box ahead (see driveStep): a wait the ring breaker never passes */
  boxWait = false;
  /** seconds left of a right of way taken in a knot (see the ring breaker): I give way to no other car's path,
   *  but still stop for anything standing in front of me */
  passFor = 0;
  /** seconds left of squeezing slowly through a knot that stood for long (see the ring breaker) */
  ghostFor = 0;
  idx = 0;
  idxF = 0;
  progress = 0;
  /** seconds stopped in a row (used for junction priority and deadlock clearing) */
  stuck = 0;
  /** the car we're waiting for (0 = none), and one we may ignore for a few seconds to break a mutual standoff */
  blocker = 0;
  /** why it is slow, for diagnostics: target speed and whether a stop line is what holds it */
  v0 = 0;
  atLine = false;
  gap = 0;
  acc = 0;
  ignore = 0;
  ignoreFor = 0;
  /** cruise speed preference, so the stream isn't uniform */
  readonly temper: number;
  readonly tint: number;
  active = false;
  readonly stops = new StopTracker();
  /** this car's predicted path (next 24 m, every 2 m) and its bounding box, cached once per step */
  readonly path = new Float64Array(26);
  pathN = 0;
  pathStamp = -1;
  /** last verdict of the conflict prediction (run at 15 Hz, half the cars each step) */
  cGap = Infinity;
  cHero = false;
  cBlocker = 0;
  /** (the road rules) the network's car I had the right of way over in the last prediction (0 none), and the one I
   *  had it over but gave way to all the same, since it could no longer stop; seconds before another break counts */
  priHero = 0;
  rowHero = 0;
  rowCool = 0;
  box = [0, 0, 0, 0];
  constructor(rng: Rng, id: number) { this.id = id; this.temper = rng.range(0.78, 1.0); this.tint = rng.next(); }
  get x() { return this.car.x; }
  get y() { return this.car.y; }
  get h() { return this.car.h; }
  get v() { return this.car.v; }
}

const FRONT = CAR.wheelbase / 2;     // front axle ahead of the body centre
const LAT_ACC = 2.0;                 // comfortable lateral acceleration in bends (m/s²)
const BRAKE = 2.5;                   // comfortable deceleration used for planning (m/s²)
const CORRIDOR = 1.95;
/** experiment switch for the audits: no loop breaking */
const NO_BREAK = typeof process !== 'undefined' && process.env?.NO_BREAK === '1';
/** how much a car's next trip leans towards the network's car (0..1): CONT_TOWARD */
const TOWARD = Number((typeof process !== 'undefined' && process.env?.CONT_TOWARD) || 0.3);
/** a car whose crossing with the network's path is this close (m) goes first while the network's car stands; it
 *  stops 5 m short of that path, so closer than that it is in the way already (GO_FIRST_AT=4: as before) */
const GO_FIRST_AT = Number((typeof process === 'undefined' ? undefined : process.env?.GO_FIRST_AT) ?? 5.5);
/** A/B switch: STALE_YIELD=0: a car keeps giving way to one that has stood for long (see driveStep) */
const STALE_YIELD = typeof process === 'undefined' || process.env?.STALE_YIELD !== '0';
/** A/B switch: HERO_RING=0: the ring breaker stops at the network's car, as before (see heroLead) */
const HERO_RING = typeof process === 'undefined' || process.env?.HERO_RING !== '0';
/** A/B switch: SQUEEZE=0 leaves a long-standing knot of traffic standing (see the ring breaker) */
const SQUEEZE = typeof process === 'undefined' || process.env?.SQUEEZE !== '0';
/** A/B switch, off by default (no measurable gain over 16 drives at 130 cars, 2026-11-29): KNOT_PASS=1 hands a knot's
 *  right of way to a car whose way is clear, for every car it gives way to */
const KNOT_PASS = typeof process !== 'undefined' && process.env?.KNOT_PASS === '1';
/** A/B switch, off by default (no measurable gain, see KNOT_PASS): TRACKS_CLEAR=1 keeps queues off crossing tram
 *  tracks (see driveStep, "keep tram tracks clear") */
const TRACKS_CLEAR = typeof process !== 'undefined' && process.env?.TRACKS_CLEAR === '1';
/** A/B switch, off by default (no measurable gain, see KNOT_PASS): BOX=1 keeps cars out of a junction with someone
 *  standing in it across their way out (see driveStep, "the junction box") */
const BOX = typeof process !== 'undefined' && process.env?.BOX === '1';
/** A/B switch: HERO_PASS=0 keeps cars waiting on the network's car however long it stands (see drive) */
const HERO_PASS = typeof process === 'undefined' || process.env?.HERO_PASS !== '0';
/** bodies with ids from here on are trams (src/sim/trams.ts) */
const TRAM_IDS = 16_000_000;
const parkProj = { s: 0, lat: 0, i: 0 };
const ENV = (globalThis as any).process?.env ?? {};
/** A/B switches for the audits (both on in the app) */
const STAND_TRAM = ENV.STAND_TRAM !== '0', KEEP_CLEAR = ENV.KEEP_CLEAR !== '0', TRAM_FACING = ENV.TRAM_FACING !== '0', TRAM_RING = ENV.TRAM_RING !== '0', HERO_SQUEEZE = ENV.HERO_SQUEEZE !== '0', HERO_BODY = ENV.HERO_BODY !== '0', HERO_SOLID = ENV.HERO_SOLID !== '0';
/** metres from the focus beyond which a car may leave the road unseen */
const OUT_OF_SIGHT = 160;               // lateral distance within which another car is in my path

export class Traffic {
  readonly cars: TrafficCar[] = [];
  bubble = 520;
  /** training only: cars further than this from the focus update every third step (0 = off; in the app they're visible) */
  lodRadius = 0;
  /**
   * Route searches a step may make for new arrivals and for trips planned on (Infinity: as many as needed, the tools).
   * A plan is usually a fraction of a millisecond, but a car planning on tries up to ten goals and a search can take
   * several: steps of 10 to 30 ms. The app sets a small number, so the rest wait a step; a car near its trip's end
   * has 120 m in hand.
   */
  planBudget = Infinity;
  /** this step's searches left (shared with randomTrip, which may search several times for one new arrival) */
  private searches = { left: Infinity };
  /** with a budget, each search also has a ceiling (Streets.route): most plans take a few hundred edges, one in a
   *  hundred 10,000, one that finds nothing the whole map (21,600, 6 ms); past 4,000 the car tries another goal */
  private get planCap() { return Number.isFinite(this.planBudget) ? PLAN_CAP : Infinity; }
  sig: Signals | null = null;
  /** true within a tram's swept width of a tram track (set when trams run): no car waits there by choice */
  onTrack: ((x: number, y: number) => boolean) | null = null;
  /** what a standing tram waits behind (Trams.waitOnOf), so the loop breaker sees knots that run through trams */
  tramWaitOn: ((bodyId: number) => number) | null = null;
  /** seconds the network's car has stood still (see update) */
  heroStill = 0;
  /** the car or tram the standing network's car stands behind (0: none, or it is moving): see the ring breaker */
  heroLead = 0;
  /** right-of-way breaks by the network's car: a car with priority had to brake hard or stop for it (the road rules) */
  rowBreaks = 0;
  onRowBreak: ((heroId: number, carId: number) => void) | null = null;
  private rowBreak(c: TrafficCar, hero: number) {
    if (c.rowCool > 0) return;
    c.rowCool = 10;
    this.rowBreaks++;
    this.onRowBreak?.(hero, c.id);
  }
  /** trips stay inside the mapped area */
  bounds: Bounds | undefined;
  private byId = new Map<number, TrafficCar>();
  private stopsOf = new WeakMap<Route, ReturnType<Signals['stopsFor']>>();
  private stamp = 0;
  private pool: Pool;
  /** focus of the last update, for measuring where removals happen */
  private fx = 0; private fy = 0;
  /** every removal of a car from the road, with why and how far from the focus (for the audits) */
  readonly removals: { reason: string; d: number }[] = [];
  /** why continuations failed (audit) */
  readonly contFail: Record<string, number> = {};
  private remove(c: TrafficCar, reason: string) {
    if (!c.active) return;
    c.active = false;
    if (this.removals.length < 50000) this.removals.push({ reason, d: hyp(c.x - this.fx, c.y - this.fy) });
  }

  /** distance from a car's centre to the give-way line of the next ring it enters (within 60 m), or -1 */
  private beforeMerge(c: TrafficCar) {
    const M = c.route.merges;
    for (let k = 0; k < M.length; k++) {
      const m = M[k];
      const d = m - c.progress - CAR.length / 2 - c.route.mergeHalfW[k] - 0.6;
      if (d > -CAR.length && m - c.progress < 60) return d;
    }
    return -1;
  }

  /** pool: routes to draw cars from (default its own, growing as cars plan new ones; training passes a frozen one) */
  constructor(private st: Streets, private names: string[], private rng: Rng, count: number, pool?: Pool) {
    this.pool = pool ?? { cells: new Map(), all: [] };
    this.setCount(count);
  }

  setCount(n: number) {
    while (this.cars.length < n) this.cars.push(new TrafficCar(this.rng, 1_000_000 + this.cars.length));
    for (let i = n; i < this.cars.length; i++) this.cars[i].active = false;
    this.cars.length = n;
    this.byId.clear();
    for (const c of this.cars) this.byId.set(c.id, c);
  }

  private spawn(c: TrafficCar, fx: number, fy: number, obstacles: Obstacles, far: boolean) {
    for (let t = 0; t < 12; t++) {
      // mostly reuse a route planned for an earlier arrival nearby; plan a fresh one now and then
      let r: Route | null = null;
      // (a frozen set (training) can't keep a route planned here, so it always draws from the set: planning fresh
      // ones, a third of the spawns did an A* search and built a route only to use it once)
      if (this.pool.frozen ? t < 12 : t < 8 && this.rng.next() < 0.6) {
        // a route already planned through a cell near the focus
        const list = this.pool.cells.get(cellKey(fx + this.rng.range(-this.bubble, this.bubble) * 0.7, fy + this.rng.range(-this.bubble, this.bubble) * 0.7));
        if (list && list.length >= 8) r = list[this.rng.int(list.length)];
      }
      if (!r) {
        if (this.pool.frozen && t < 11) continue;
        if (this.searches.left <= 0) continue;
        r = randomTrip(this.st, this.rng, this.names, { min: 250, max: 900, centerX: fx, centerY: fy, radius: this.bubble * 0.85, bounds: this.bounds, searches: this.searches, maxExpand: this.planCap });
        if (!r) continue;
        poolAdd(this.pool, r);
      }
      const s = this.rng.range(0, r.length * 0.7);
      const i = r.at(s, tmp, 0);
      const x = tmp.x, y = tmp.y;
      // a reused route may run elsewhere: the point must lie in the bubble round the focus
      if (hyp(x - fx, y - fy) > this.bubble * 1.2) continue;
      // new arrivals appear out of sight where possible
      if (far && hyp(x - fx, y - fy) < 140) continue;
      let clear = true;
      obstacles.near(x, y, 14, (b) => { if (hyp(b.x - x, b.y - y) < 12) clear = false; });
      if (!clear) continue;
      r.at(s + 2, tmp, i);
      c.route = r; c.idx = i; c.idxF = i; c.progress = s; c.stuck = 0; c.blocker = 0; c.ignore = 0; c.ignoreFor = 0; c.nextTry = 0; c.aside = 0; c.goFirst = 0; c.faceHero = 0;
      // include stop lines just ahead, and arrive slowly enough to honour them
      let stops = this.stopsOf.get(r);
      if (!stops) { stops = this.sig ? this.sig.stopsFor(r) : []; this.stopsOf.set(r, stops); }
      c.stops.reset(stops, s - 1);
      c.pathStamp = -1; c.cGap = Infinity; c.cBlocker = 0;
      let v = 6 * c.temper;
      if (this.sig) {
        const d = c.stops.demand(this.sig, s + CAR.length / 2, 0);
        if (d.dist < 40) v = Math.min(v, Math.sqrt(2 * 3 * Math.max(0, d.dist - 3)));
      }
      c.car.place(x, y, Math.atan2(tmp.y - y, tmp.x - x), v);
      c.active = true;
      obstacles.add(c);
      return;
    }
    c.active = false;
  }

  /** Extends a car's trip from its route's last junction to a new goal, keeping the stretch it is on. */
  private continueTrip(c: TrafficCar, fx: number, fy: number) {
    const r = c.route, n = r.nodes.length;
    if (n < 2) return;
    // the junction to branch from: the last one still ahead of the car, or an earlier one if the trip
    // ends in a dead end (the way on may only exist from a junction before)
    const firstAhead = Math.min(n - 1, r.nodeAhead(c.progress, 15));
    for (let t = c.planTries; t < 10; t++) {
      // (no searches left this step: go on from this try in the next one)
      if (this.searches.left <= 0) { c.planTries = t; c.nextTry = 0; return; }
      const k = Math.max(firstAhead, n - 1 - (t % 3));
      if (k < 1) break;
      const from = r.nodes[k], prev = r.nodes[k - 1];
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(250, 700);
      // head back towards the focus a little, so cars stay where they are seen
      const gx = this.st.x[from] + Math.cos(a) * d * (1 - TOWARD) + (fx - this.st.x[from]) * TOWARD, gy = this.st.y[from] + Math.sin(a) * d * (1 - TOWARD) + (fy - this.st.y[from]) * TOWARD;
      const goal = this.st.nearest(gx, gy, 300, true);
      if (goal < 0 || goal === from) { this.contFail.goal = (this.contFail.goal ?? 0) + 1; continue; }
      this.searches.left--;
      const tail = this.st.route(from, goal, prev, t < 5 ? 4 : 12, null, this.planCap);
      if (!tail || tail.length < 3) { this.contFail.route = (this.contFail.route ?? 0) + 1; continue; }
      // keep the stretch the car is on (from ~40 m behind it) so its position projects onto the new trip
      let back = Math.max(0, r.nodeAhead(c.progress, 0) - 1);
      while (back > 0 && c.progress - r.s[r.nodeSample[back]] < 40) back--;
      if (back >= k) continue;
      const nr = new Route(this.st, r.nodes.slice(back, k + 1).concat(tail.slice(1)), this.names);
      // the script-driven traffic takes a slightly tighter turn than a fresh trip is allowed (3.5 m)
      if (nr.minRadius < 2.5) { this.contFail.radius = (this.contFail.radius ?? 0) + 1; continue; }
      const p = { s: 0, lat: 0, i: 0 };
      const i = nr.project(c.x, c.y, 0, p);
      if (Math.abs(p.lat) > 1.5) { this.contFail.lat = (this.contFail.lat ?? 0) + 1; continue; }
      this.contFail.ok = (this.contFail.ok ?? 0) + 1;
      c.route = nr; c.idx = i; c.idxF = i; c.progress = p.s;
      let stops = this.stopsOf.get(nr);
      if (!stops) { stops = this.sig ? this.sig.stopsFor(nr) : []; this.stopsOf.set(nr, stops); }
      c.stops.reset(stops, p.s - 1);
      c.pathStamp = -1;
      c.nextTry = 0;
      c.planTries = 0;
      return;
    }
    c.planTries = 0;
  }

  /** A fresh trip from the street nearest the car, if the car sits on its lane line. */
  private replanFrom(c: TrafficCar) {
    const n0 = this.st.nearest(c.x, c.y, 25);
    if (n0 < 0) return false;
    for (let t = 0; t < 4; t++) {
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(250, 600);
      const goal = this.st.nearest(this.st.x[n0] + Math.cos(a) * d, this.st.y[n0] + Math.sin(a) * d, 300, true);
      if (goal < 0 || goal === n0) continue;
      const nodes = this.st.route(n0, goal, -1, 4);
      if (!nodes || nodes.length < 3) continue;
      const nr = new Route(this.st, nodes, this.names);
      const p = { s: 0, lat: 0, i: 0 };
      const i = nr.project(c.x, c.y, 0, p);
      if (Math.abs(p.lat) > 2 || Math.cos(headingAt(nr, p.s, i) - c.car.h) < 0.5) continue;
      c.route = nr; c.idx = i; c.idxF = i; c.progress = p.s; c.pathStamp = -1; c.nextTry = 0;
      let stops = this.stopsOf.get(nr);
      if (!stops) { stops = this.sig ? this.sig.stopsFor(nr) : []; this.stopsOf.set(nr, stops); }
      c.stops.reset(stops, p.s - 1);
      return true;
    }
    return false;
  }

  /** Clears every car within `radius` of a point (they respawn out of sight). */
  clearAround(x: number, y: number, radius: number) {
    for (const c of this.cars) if (c.active && hyp(c.x - x, c.y - y) < radius) this.remove(c, 'cleared');
  }

  /** Removes a car (it will respawn out of sight). */
  retire(id: number, reason = 'retired') { const c = this.byId.get(id); if (c) this.remove(c, reason); }

  /** Re-seeds every car around a point (used when the camera jumps). */
  scatter(fx: number, fy: number, obstacles: Obstacles) {
    // (every car at once, as many plans as that takes: the street is filled before anyone sees it)
    const left = this.searches.left;
    this.searches.left = Infinity;
    for (const c of this.cars) this.spawn(c, fx, fy, obstacles, false);
    this.searches.left = left;
  }

  update(dt: number, fx: number, fy: number, obstacles: Obstacles) {
    this.stamp++;
    this.searches.left = this.planBudget;
    this.fx = fx; this.fy = fy;
    // how long the network's car (at the focus) has stood still
    let hv = -1, hb: Body | null = null;
    obstacles.near(fx, fy, 1, (b) => { if (b.id < 1_000_000) { hv = b.v; hb = b; } });
    this.heroStill = hv >= 0 && hv < 0.3 ? this.heroStill + dt : 0;
    // ... and what it stands behind: the car or tram just in front of it, in its lane (see the ring breaker)
    this.heroLead = 0;
    const H = hb as Body | null;
    if (H && HERO_RING && this.heroStill > 3) {
      const hx = Math.cos(H.h), hy = Math.sin(H.h);
      // (out to 25 m, the gap the network's car may keep: at 12 m the breaker missed the car in front of it, 8-10 m
      // ahead, and rings closing through its queue stood for good; RULES=0: 12 m)
      const reach = RULES ? 25 : 12;
      let best = reach;
      obstacles.near(H.x, H.y, reach, (b) => {
        if (b.id < 1_000_000 || (b.id >= PARKED_IDS && b.id < TRAM_IDS)) return;
        const dx = b.x - H.x, dy = b.y - H.y, ahead = dx * hx + dy * hy;
        if (ahead > 2 && ahead < best && Math.abs(-dx * hy + dy * hx) < 1.8) { best = ahead; this.heroLead = b.id; }
      });
    }
    for (const c of this.cars) {
      // near the end of its trip a car plans on from where it is and keeps driving (it doesn't vanish)
      if (c.active && c.route.length - c.progress < 120) {
        c.nextTry -= dt;
        if (c.nextTry <= 0) { c.nextTry = 1.5; this.continueTrip(c, fx, fy); }
      }
      const d = hyp(c.x - fx, c.y - fy);
      const atEnd = c.active && c.route.length - c.progress < 4;
      // Cars leave the road only out of sight: beyond the area around the focus, or (when no way on could be
      // planned) at the end of their trip once nobody can see them. In view they wait at the trip's end.
      if (!c.active || d > this.bubble * 1.35 || (atEnd && d > OUT_OF_SIGHT)) {
        if (c.active) this.remove(c, atEnd ? 'route end' : 'left the area');
        this.spawn(c, fx, fy, obstacles, true);
        continue;
      }
      if (atEnd) { c.car.step(dt, 0, -1); c.stuck = c.car.v < 0.3 ? c.stuck + dt : 0; continue; }
      // (on its own level: a car in a tunnel and the street above don't meet)
      obstacles.level = obstacles.underAt ? (c.lvl ?? (c.under ? 1 : 0)) : null;
      if (this.lodRadius && d > this.lodRadius) {
        if ((this.stamp + c.id) % 3 === 0) this.drive(c, dt * 3, obstacles, d);
      } else this.drive(c, dt, obstacles, d);
      obstacles.level = null;
      // on the lights' detectors (Signals.call)
      if (this.sig && c.active) {
        const front = c.progress + CAR.length / 2, st = c.stops.stopAhead(front);
        if (st && st.kind === StopKind.Signal) this.sig.call(st.ctrl, st.group, st.s - front, c.car.v);
      }
    }
  }

  /** The street this car is on is too narrow for two cars to pass (under 5.5 m). */
  private narrowAt(c: TrafficCar) {
    const r = c.route, k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(c.progress, 0) - 1));
    const rd = this.st.roadBetween(r.nodes[k], r.nodes[k + 1]);
    return rd >= 0 && this.st.roadWidth[rd] < 5.5;
  }

  /**
   * (the road rules) Who goes first at the junction where my way and another's meet, near the conflict point (px,
   * py) dMe metres ahead of me: +1 I do, -1 they do, 0 no rule (rules.ts). Both ways must pass the same junction node
   * (or two nodes of the same lights).
   */
  private junctionRule(c: TrafficCar, px: number, py: number, dMe: number, br: Route | undefined, bProg: number) {
    if (!this.sig || !br) return 0;
    const r = c.route, st = this.st;
    let kA = -1, bd = 14 * 14;
    for (let k = r.nodeAhead(c.progress - 4, 0); k > 0 && k < r.nodes.length - 1; k++) {
      if (r.s[r.nodeSample[k]] - c.progress > dMe + 14) break;
      const j = r.nodes[k];
      if (this.sig.degree[j] < 3) continue;
      const d2 = (st.x[j] - px) ** 2 + (st.y[j] - py) ** 2;
      if (d2 < bd) { bd = d2; kA = k; }
    }
    if (kA < 0 || !wayAt(r, kA, wayA)) return 0;
    const ctrl = this.sig.junctionCtrl.get(wayA.j);
    for (let k = br.nodeAhead(bProg - 4, 0); k > 0 && k < br.nodes.length - 1; k++) {
      if (br.s[br.nodeSample[k]] - bProg > 60) break;
      const j = br.nodes[k];
      if (j !== wayA.j && (ctrl === undefined || this.sig.junctionCtrl.get(j) !== ctrl)) continue;
      return wayAt(br, k, wayB) ? priority(st, this.sig, wayA, wayB) : 0;
    }
    return 0;
  }

  /** Fills a car's path cache (next 24 m) and its bounding box for this step. */
  /** Nothing stands on the next ~8 m of this car's way (a body centre within 2 m of it): see the ring breaker. */
  private wayClear(o: TrafficCar, obstacles: Obstacles) {
    this.pathOf(o);
    for (let k = 1; k < Math.min(o.pathN, 5); k++) {
      const px = o.path[k * 2], py = o.path[k * 2 + 1];
      let hit = false;
      obstacles.near(px, py, 3, (b) => { if (!hit && b.id !== o.id && hyp(b.x - px, b.y - py) < 2) hit = true; });
      if (hit) return false;
    }
    return true;
  }

  private pathOf(c: TrafficCar) {
    const n = pathAhead(c.route, c.progress, c.idx, c.path);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = c.path[k * 2], y = c.path[k * 2 + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    c.pathN = n; c.box[0] = x0; c.box[1] = y0; c.box[2] = x1; c.box[3] = y1;
    c.pathStamp = this.stamp;
  }

  /**
   * One step of a car, and the rule that keeps traffic proper: it never moves into the network's car. A step that
   * would newly touch its body is undone and the car stands (whatever the reason: a misjudged gap, a car edging
   * aside, a turn past its corner). Touching cars used to be removed in view.
   */
  private drive(c: TrafficCar, dt: number, obstacles: Obstacles, distToFocus: number) {
    const car = c.car, x0 = car.x, y0 = car.y, h0 = car.h;
    this.driveStep(c, dt, obstacles, distToFocus);
    if (!HERO_SOLID || !c.active || (car.x === x0 && car.y === y0 && car.h === h0)) return;
    let undo = 0;
    obstacles.near(car.x, car.y, 6, (b) => {
      if (undo || b.id >= 1_000_000) return;
      if (touches(car.x, car.y, car.h, b) && !touches(x0, y0, h0, b)) undo = b.id;
    });
    if (undo) {
      car.x = car.px = x0; car.y = car.py = y0; car.h = car.ph = h0; car.v = 0;
      // I wait on the network's car (a merge into its lane beside it): said, so the ring breaker sees a ring through
      // it (at Via Manzoni the car beside it stood with nothing "ahead", the queue in front gave way to it, and the
      // network's car waited on that queue: 90 s, drive 36)
      c.blocker = undo;
      // a pass of the network's car that runs into it is called off: the car sees it again (and pulls aside if
      // they face each other)
      if (c.ignore > 0 && c.ignore < 1_000_000) { c.ignore = 0; c.ignoreFor = 0; }
      // (the road rules) stopped dead by the network's car where I had the right of way: it broke the rule
      if (RULES && c.priHero === undo && c.goFirst <= 0) this.rowBreak(c, undo);
    }
  }

  private driveStep(c: TrafficCar, dt: number, obstacles: Obstacles, distToFocus: number) {
    const car = c.car, r = c.route;
    c.idx = r.project(car.x, car.y, c.idx, proj);
    c.progress = proj.s;

    // ---- steering: Stanley on the front axle (heading error + cross-track correction)
    const hx = Math.cos(car.h), hy = Math.sin(car.h);
    c.idxF = r.project(car.x + hx * FRONT, car.y + hy * FRONT, Math.max(c.idx, c.idxF - 2), projF);
    // heading a little ahead of the front axle, so the wheel is already turning as the bend begins
    const pathH = headingAt(r, projF.s + Math.min(2.5, car.v * 0.25), projF.i);
    const psi = wrap(pathH - car.h);
    // positive lateral = right of the lane line; positive wheel angle turns right
    const wheel = psi - Math.atan2(1.8 * (projF.lat - c.aside), car.v + 1.2);
    const lock = Math.min(0.62, Math.atan((9 * CAR.wheelbase) / (car.v * car.v + 1)));
    const steer = Math.max(-1, Math.min(1, wheel / lock));

    // ---- speed profile: every bend within 45 m caps the speed we may carry now
    // (the road rules: within the speed limit, braking ahead for a lower one as for a bend)
    const vl = RULES ? r.vlim[Math.min(r.size - 1, r.sampleAt(c.progress + CAR.length / 2))] : CAR.vmax;
    let v0 = Math.min(CAR.vmax * 0.82, vl * limitShare(vl)) * c.temper;
    const lim = bendLimit(r);
    for (let q = c.idx + 1; q < r.size && r.s[q] - c.progress <= 45; q++) {
      const d = Math.max(0, r.s[q] - c.progress - 3);
      if (RULES && r.vlim[q] < vl) { const u = r.vlim[q] * limitShare(r.vlim[q]) * c.temper; v0 = Math.min(v0, Math.sqrt(u * u + 2 * BRAKE * d)); }
      if (lim[q] >= 98) continue;
      v0 = Math.min(v0, Math.sqrt(lim[q] * lim[q] + 2 * BRAKE * d));
    }
    v0 = Math.min(v0, Math.sqrt(2 * BRAKE * Math.max(0, r.length - c.progress - 2)));

    // ---- who is in my way
    let gap = 60, leadV = 0, leadIsHero = false, waitingOnCar = false, blocker = 0, heroOncoming = false, oncomingId = 0, oncomingSide = 0, tramFacing = 0, tramFacingSide = 0, heroFacing = false;
    if (c.ignoreFor > 0) c.ignoreFor -= dt;
    else if (c.ignore) {
      // the right of way lasts until we are actually clear of each other (never stop half inside another car)
      const o = this.byId.get(c.ignore);
      // (or it didn't help: still standing long after it was given, the pass is dropped; kept, it barred this car
      // from ever breaking another loop, and a three-car knot at Largo D'Ancona stood for good)
      if (!o || !o.active || hyp(o.x - car.x, o.y - car.y) > CAR.length + 1.5 || c.stuck > 12) c.ignore = 0;
    }
    if (c.goFirst > 0) c.goFirst -= dt;
    if (c.passFor > 0) c.passFor -= dt;
    if (c.ghostFor > 0) c.ghostFor -= dt;
    const ghost = c.ghostFor > 0 && SQUEEZE;
    if (ghost) v0 = Math.min(v0, 3); // (at a crawl)
    obstacles.near(car.x + hx * 20, car.y + hy * 20, 26, (b) => {
      if (b.id === c.id || b.id === c.ignore) return; // (ignore: breaking a ring of cars waiting on each other)
      if (ghost && b.id >= 1_000_000 && b.id < PARKED_IDS) return; // (squeezing through a knot: see the ring breaker)
      const dx = b.x - car.x, dy = b.y - car.y;
      const ahead = dx * hx + dy * hy;
      if (ahead <= 0 || ahead > 45) return;
      const side = Math.abs(-dx * hy + dy * hx);
      const same = Math.cos(b.h - car.h);
      const isHero = b.id < 1_000_000;
      const isTram = b.id >= TRAM_IDS;
      // a parked car is in my way only if it stands in my lane: measured across the lane, not straight ahead of
      // my bonnet (on a bend the straight line ahead runs into the cars parked on the outside of the curve)
      if (b.id >= PARKED_IDS && b.id < PARKED_IDS + 1_000_000) { r.project(b.x, b.y, c.idx, parkProj); if (Math.abs(parkProj.lat) > CORRIDOR) return; }
      // a tram's side across my path is a wall: stop short of it (prediction alone would miss a standing tram)
      // (unless that tram stands waiting for me: then I clear its tracks)
      if (isTram && Math.abs(same) <= 0.6 && b.waitingFor === c.id) return;
      if (isTram && Math.abs(same) <= 0.6) {
        const side = Math.abs(-dx * hy + dy * hx);
        if (side < CORRIDOR + 0.6) { const g = ahead - CAR.length / 2 - 1.6; if (g < gap) { gap = Math.max(0.1, g); leadV = 0; leadIsHero = false; waitingOnCar = true; blocker = b.id; } }
        return;
      }
      // a tram facing me in my path (whatever I wait for first): I'll have to make room for it
      if (TRAM_FACING && isTram && same < -0.6 && ahead < 15 && side < 2.3 && (!tramFacing || ahead < tramFacing)) {
        tramFacing = ahead; tramFacingSide = -dx * hy + dy * hx;
        // the side its track runs, where the tram is going (not where its front stands): on a curving track at
        // Viale D'Annunzio the car stepped 2 m aside towards the track and the tram waited for it for good
        if (b.pathAhead) {
          const n = b.pathAhead(bufB, 2);
          let best = Infinity;
          for (let k = 0; k < n; k++) {
            const px = bufB[k * 2] - car.x, py = bufB[k * 2 + 1] - car.y, d = px * px + py * py;
            if (d < best) { best = d; tramFacingSide = -px * hy + py * hx; }
          }
        }
      }
      if (same > 0.6) {
        if (side > CORRIDOR) return;                 // same direction, other lane
      } else if (same < -0.6) {
        // the network's car facing me close in front, off my line by less than two car widths: if I end up waiting
        // on it, it is a face to face in a narrow street and I pull aside (at 1.4 m apart it was neither in my
        // way here nor seen as oncoming, so neither car ever moved: 15 min at the foot of Torre UniCredit)
        if (isHero && ahead < 12 && side < 2.3) heroFacing = true;
        // (the road rules: face to face with the network's car standing in a street too narrow for two, I stop about
        // 6 m short of its nose instead of creeping up to it, until I pull aside and go by: see headOn below)
        if (RULES && isHero && side < 2.3 && ahead < 16 && b.v < 1 && c.goFirst <= 0 && c.ignore !== b.id && this.narrowAt(c)) {
          if (ahead < 12) heroFacing = true;
          const g = Math.max(0.1, ahead - CAR.length - 4);
          if (g < gap) { gap = g; leadV = 0; leadIsHero = true; waitingOnCar = true; blocker = b.id; heroOncoming = true; oncomingId = b.id; oncomingSide = -dx * hy + dy * hx; }
          return;
        }
        // oncoming: only an emergency brake when it's right in front of us; the conflict prediction below
        // decides who goes first, so two cars never both wait for each other
        // (a tram is 2.4 m wide: it passes only with more room than a car)
        if (side > (isTram ? 2.3 : 1.4) || ahead > 9) return;
      } else {
        return; // crossing traffic is handled by path prediction below
      }
      const g = ahead - CAR.length;
      if (g < gap) { gap = g; leadV = same > 0.6 ? b.v * same : 0; leadIsHero = isHero; waitingOnCar = true; blocker = b.id; heroOncoming = isHero && same < -0.6; oncomingId = same < -0.6 ? b.id : 0; oncomingSide = -dx * hy + dy * hx; }
    });
    // ---- keep junctions clear: following a queue that stands (or crawls) just past a junction where three or
    //      more streets meet, with no room for my whole length behind its last car, I wait before the junction
    //      instead of stopping inside it, where I would block the crossing traffic (and, on a ring, the cars
    //      entering it: a car parked in the network car's entry lane kept it waiting until it counted as stuck)
    if (KEEP_CLEAR && this.sig && waitingOnCar && blocker && !oncomingId && leadV < 2 && gap < 26) {
      const front = c.progress + CAR.length / 2;
      for (let k = r.nodeAhead(front, 0); k >= 0 && k < r.nodes.length - 1; k++) {
        const sj = r.s[r.nodeSample[k]];
        if (sj - front > gap + 8) break;               // past the car I follow: nothing to keep clear
        if (this.sig.degree[r.nodes[k]] < 3) continue;

        const entry = sj - 6 - front;                  // the junction box: ~6 m either side of the node
        const room = gap - (sj + 6 - front);           // free road between the box's far side and the car I follow
        // ... but never wait on tram tracks: the trams it held up locked whole knots (Largo D'Ancona)
        if (entry > 0.3 && room < CAR.length + 1 && this.onTrack) {
          const a = r.sampleAt(front + entry), b = r.sampleAt(front + entry - CAR.length);
          if (this.onTrack(r.x[a], r.y[a]) || this.onTrack(r.x[b], r.y[b])) break;
        }
        if (entry > 0.3 && room < CAR.length + 1) { gap = Math.max(0.1, entry); leadV = 0; }
        break;
      }
    }
    // ---- the junction box: I enter a junction (three or more streets) only when nobody stands in it across my way
    //      out. Two cars nose to nose inside a junction with a third wedged against them stood for good (nobody can
    //      move without driving through someone, and the ring breaker could only hand the right of way to the car
    //      boxed in): a car that waits outside never makes the knot. A car standing on my way out, going my way, is
    //      a queue (kept clear above); one in a tram's way stands only until the tram has passed.
    let boxBlocker = 0;
    if (BOX) {
      const front = c.progress + CAR.length / 2;
      for (let k = r.nodeAhead(front, 0); k >= 0 && k < r.nodes.length - 1; k++) {
        const sj = r.s[r.nodeSample[k]];
        if (sj - front > 20) break;
        const node = r.nodes[k];
        if ((this.sig ? this.sig.degree[node] : 3) < 3) continue;
        const entry = sj - 7 - front;
        if (entry < 0.3 || entry > gap) break;         // in the box already, or held before it anyway
        const nx = this.st.x[node], ny = this.st.y[node];
        const outH = headingAt(r, Math.min(r.length, sj + 8), r.nodeSample[k]);
        obstacles.near(nx, ny, 7, (b) => {
          if (boxBlocker || b.id === c.id || b.id === c.ignore || b.id >= PARKED_IDS) return;
          // inside the box (its middle, 5 m round the node: a car waiting at its line stands further out)
          if (b.v > 1 || hyp(b.x - nx, b.y - ny) > 5) return;
          const o = this.byId.get(b.id);
          // (one waiting at its own line, or waiting to enter a box itself, stands outside: two cars at closely
          // spaced junctions each counted the other as in its box and waited for each other for good)
          if (o && (o.atLine || o.boxWait)) return;
          if (Math.cos(b.h - outH) > 0.7) return;       // on my way out, going my way: a queue
          boxBlocker = b.id;
        });
        if (boxBlocker) { gap = Math.max(0.1, entry); leadV = 0; waitingOnCar = true; blocker = boxBlocker; leadIsHero = boxBlocker < 1_000_000; }
        break;
      }
    }
    // ---- (the road rules) a one-lane road is taken in turn: I wait at its start while someone comes the other way on
    //      it, or is about to enter it from its far end before I reach mine (ties: the lower id goes)
    if (RULES) {
      const front = c.progress + CAR.length / 2, qf = r.sampleAt(Math.min(r.length, front));
      let q0 = -1;
      if (!r.oneLane[qf]) for (let q = qf; q < r.size && r.s[q] - front < 40; q++) if (r.oneLane[q]) { q0 = q; break; }
      if (q0 >= 0) {
        let q1 = q0;
        while (q1 + 1 < r.size && r.oneLane[q1 + 1]) q1++;
        const s0 = r.s[q0], s1 = r.s[q1], mine = s0 - front;
        const mi = r.sampleAt((s0 + s1) / 2);
        let held = 0;
        obstacles.near(r.x[mi], r.y[mi], (s1 - s0) / 2 + 20, (b) => {
          if (held || b.id === c.id || (b.id >= PARKED_IDS && b.id < TRAM_IDS)) return;
          r.project(b.x, b.y, q0, oneProj);
          if (Math.abs(oneProj.lat) > 2.5 || oneProj.s < s0 - 3 || oneProj.s > s1 + 20) return;
          if (Math.cos(b.h - headingAt(r, oneProj.s, oneProj.i)) > -0.3) return; // not coming the other way
          const theirs = oneProj.s - s1; // how far it still is from its end of the stretch (<= 0: on it)
          if (theirs <= 0 || theirs < mine - 1 || (Math.abs(theirs - mine) <= 1 && b.id < c.id)) held = b.id;
        });
        if (held) {
          const g = Math.max(0.1, mine - 1);
          if (g < gap) { gap = g; leadV = 0; waitingOnCar = true; blocker = held; leadIsHero = held < 1_000_000; }
        }
      }
    }
    // ---- predicted conflicts: where my next 24 m and a neighbour's next 24 m come within a car width,
    //      whoever reaches the spot first goes (ties: lower id); the other stops short of it.
    //      Traffic always gives way to the network's car. Nobody ever drives through anyone.
    if ((this.stamp + c.id) % 2 === 0) {
      // fresh prediction on alternate steps; the verdict is kept for the step in between
      let cGap = Infinity, cHero = false, cBlocker = 0, cAt = Infinity;
      c.priHero = 0; c.rowHero = 0;
      const onRingNow = r.ring[c.idx] === 1;
      this.pathOf(c);
      const mine = c.pathN, A = c.path, mb = c.box;
      obstacles.near(car.x, car.y, 34, (b) => {
        if (b.id === c.id || b.id === c.ignore) return;
        if ((c.passFor > 0 || ghost) && b.id >= 1_000_000 && b.id < TRAM_IDS) return; // (my turn in a knot, or squeezing through one: see the ring breaker)
        const dh = Math.cos(b.h - car.h);
        const isHero = b.id < 1_000_000;
        // the network's car stands still and waits for me: I go first and clear the junction (its body still
        // stops me if it is in my way; only its predicted path no longer does)
        // ... but only while it is standing: once it moves off (say at a green light it was waiting at, not for
        // me) its path counts again and I give way
        // going first past the network's car (it stands waiting for me), its body is still in my way wherever it
        // stands, when my next 24 m pass within two car half-widths of it (not one coming the other way). Before,
        // only a body straight ahead stopped me, and a car going first past its rear corner clipped it
        if (isHero && c.goFirst > 0 && dh > -0.6 && HERO_BODY) {
          const ox = Math.cos(b.h) * 1.15, oy = Math.sin(b.h) * 1.15;
          for (let i = 1; i < mine; i++) {
            const px = A[i * 2], py = A[i * 2 + 1];
            if ((px - b.x - ox) ** 2 + (py - b.y - oy) ** 2 < 4.41 || (px - b.x + ox) ** 2 + (py - b.y + oy) ** 2 < 4.41) {
              const g = Math.max(0.1, i * 2 - 3.2);
              if (g < cGap) { cGap = g; cHero = true; cBlocker = b.id; cAt = i * 2; }
              break;
            }
          }
        }
        if (isHero && c.goFirst > 0) { if (b.v < 1.5) return; c.goFirst = 0; }
        const other = isHero ? null : this.byId.get(b.id);
        // on a ring I have the right of way over a car still waiting to enter it (it gives way to me)
        if (onRingNow && other && !other.route.ring[other.idx] && this.beforeMerge(other) > 0.3) return;
        const br = other ? other.route : b.route;
        if (!br && !b.pathAhead) return;
        // same-direction cars in my lane are leaders (handled above); behind me is not my problem
        const dx = b.x - car.x, dy = b.y - car.y;
        if (dh > 0.85 && Math.abs(-dx * hy + dy * hx) < CORRIDOR) return;
        if (dx * hx + dy * hy < -4) return;
        // the network's car is watched further ahead (about 4 s), so nobody pulls out in front of it
        const stepB = isHero ? Math.max(2, Math.min(4.5, b.v * 0.34)) : 2;
        // other traffic: its path from this step (or the last), computed once and shared by all its neighbours
        let theirs: number, B: Float64Array;
        if (other) {
          if (other.pathStamp < this.stamp - 1) this.pathOf(other);
          const ob = other.box;
          if (ob[0] > mb[2] + 2.2 || ob[2] < mb[0] - 2.2 || ob[1] > mb[3] + 2.2 || ob[3] < mb[1] - 2.2) return; // paths never meet
          theirs = other.pathN; B = other.path;
        } else if (b.pathAhead) {
          theirs = b.pathAhead(bufB, stepB); B = bufB;
        } else {
          theirs = pathAhead(br!, b.progress ?? 0, 0, bufB, stepB); B = bufB;
        }
        // the conflict both cars agree on: the closest-approach pair with the smallest combined distance
        let hit = -1, hitB = -1, best = Infinity;
        for (let i = 0; i < mine; i++) {
          for (let j = 0; j < theirs; j++) {
            const ex = A[i * 2] - B[j * 2], ey = A[i * 2 + 1] - B[j * 2 + 1];
            if (ex * ex + ey * ey < 2.2 * 2.2 && i + j < best) { best = i + j; hit = i; hitB = j; }
          }
        }
        if (hit < 0) return;
        // already standing in a tram's way (the conflict is at my own body): waiting there would hold the tram
        // for ever, which waits for me. Clear its tracks instead (its body still stops me if it is in my way)
        if (b.pathAhead && (hit <= 1 || b.waitingFor === c.id)) return;
        // a tram standing still (at a stop, or itself waiting) has no path to give way to: crossing in front of
        // it is fine, its body still stops me if it is in my way, and a tram that sets off brakes for anything in
        // its path. Giving way to the paths of standing trams froze the knot of lines at Largo D'Ancona
        if (STAND_TRAM && b.pathAhead && b.v < 0.3) return;
        const dMe = hit * 2, dThem = hitB * stepB;
        // the same arrival estimate on both sides, so the two cars always reach the same verdict
        const tMe = arrival(dMe, car.v), tThem = arrival(dThem, b.v);
        // a car that is itself stuck waiting on someone else won't use its turn: don't wait for it,
        // unless its body is already in our way (the conflict is within 4 m of where it stands)
        const theyWait = !!other && other.v < 0.3 && other.stuck > 2 && other.blocker !== 0 && other.blocker !== c.id && hitB >= 2;
        // (the road rules: at a junction the right of way decides, rules.ts; a car that should give way still goes
        // when it gets there GAP_ACCEPT s first. RULES=0: traffic always gives way to the network's car)
        const rule = RULES && !b.pathAhead ? this.junctionRule(c, A[hit * 2], A[hit * 2 + 1], dMe, br ?? undefined, other ? other.progress : (b.progress ?? 0)) : 0;
        let theyFirst: boolean;
        if (isHero) {
          theyFirst = true;
          if (rule > 0 && !(tThem < tMe - GAP_ACCEPT)) {
            // I have the right of way over the network's car: I go, unless it can no longer stop comfortably (4 m/s²)
            // short of where we meet. Then I give way all the same, and if that makes me brake hard or stop, it
            // broke the rule (see rowBreak)
            c.priHero = b.id;
            if ((b.v * b.v) / 8 + 1.5 < dThem) theyFirst = false; else c.rowHero = b.id;
          }
        } else if (b.pathAhead) theyFirst = true;
        else if (rule !== 0 && !theyWait) theyFirst = rule < 0 ? !(tMe < tThem - GAP_ACCEPT) : tThem < tMe - GAP_ACCEPT;
        else theyFirst = !theyWait && (tThem < tMe - 0.3 || (Math.abs(tThem - tMe) <= 0.3 && b.id < c.id));
        if (!theyFirst) return;
        // (giving way to the network's car: stop with the nose clear of its lane. At 3.5 m before the crossing point
        // a car coming in at an angle stood with its nose in that lane, and the network's car brushed it passing)
        const g = dMe - (isHero ? 5 : 3.5);
        if (g < cGap) { cGap = Math.max(0.1, g); cHero = isHero; cBlocker = b.id; cAt = dMe; }
      });
      c.cGap = cGap; c.cHero = cHero; c.cBlocker = cBlocker;
      // held by the network's predicted path while that car stands still. If my own body is already in its way
      // (the crossing point is right at my nose) it is waiting for me: I go first and clear it. Otherwise I keep
      // leaving the gap so it can merge (zipper), and the next car does the same.
      // (within the 5 m a car keeps short of the network's path it already stands in that lane, coming in at an
      // angle: at Via Fabio Filzi such a car waited there with its nose in the lane, and the network's car, setting
      // off, drove into it: 13 crashes in 6 drives)
      if (cHero && cAt <= GO_FIRST_AT && c.stuck > 3 && c.goFirst <= 0) {
        let heroStill = false;
        obstacles.near(car.x, car.y, 34, (b) => { if (b.id === cBlocker && b.v < 0.3) heroStill = true; });
        if (heroStill) { c.goFirst = 5; c.cGap = Infinity; c.cHero = false; }
      }
    } else if (c.cGap < Infinity) {
      // between predictions, the kept gap shrinks by the distance driven since
      c.cGap = Math.max(0.1, c.cGap - car.v * dt);
    }
    if (c.cGap < gap) { gap = c.cGap; leadV = 0; leadIsHero = c.cHero; waitingOnCar = true; blocker = c.cBlocker; }

    // ---- rings (roundabouts, gyratories round a piazza): traffic on the ring goes first. A car entering gives
    //      way to ring traffic about to reach the merge, and enters only when the merge is clear and there is
    //      room just past it, so the ring never fills up bumper to bumper and locks
    const toLine = this.beforeMerge(c);
    let mergeYield = 0;
    if (toLine > 0.3 && toLine < 40) {
      const mi = r.sampleAt(c.progress + toLine + CAR.length / 2 + 4);
      const mx = r.x[mi], my = r.y[mi];
      let yieldTo = 0;
      obstacles.near(mx, my, 28, (b) => {
        if (yieldTo || b.id === c.id || b.id === c.ignore || ((c.passFor > 0 || ghost) && b.id >= 1_000_000 && b.id < TRAM_IDS)) return;
        // a parked car at the kerb by the merge never moves off it: cars waited for one for good (Viale Monte
        // Grappa, once streets had their real widths and a parking place came within 6.5 m of a merge)
        if (b.id >= PARKED_IDS && b.id < TRAM_IDS) return;
        const isTram = b.id >= TRAM_IDS;
        const ox = b.x - car.x, oy = b.y - car.y;
        const side = Math.abs(-ox * hy + oy * hx);
        const other = b.id < 1_000_000 || isTram ? null : this.byId.get(b.id);
        const bRing = isTram ? false : other ? other.route.ring[other.idx] === 1 : !!b.route && b.route.ring[b.route.sampleAt(b.progress ?? 0)] === 1;
        // my own queue (ahead or behind me in the entry lane) is handled by following
        if (!bRing && side < CORRIDOR && Math.cos(b.h - car.h) > 0.7) return;
        // a car that is itself still waiting to enter (at this or another entry) occupies nothing: only ring
        // traffic, cars already entering, the network's car and trams count
        if (other && !bRing) { const bm = this.beforeMerge(other); if (bm > 0.3 || bm < -CAR.length) return; }
        const dx = mx - b.x, dy = my - b.y, dd = hyp(dx, dy);
        const toward = (Math.cos(b.h) * dx + Math.sin(b.h) * dy) / Math.max(dd, 0.1);
        if (dd < 6.5 && !(b.v > 2 && toward < 0)) { yieldTo = b.id; return; }          // the merge is occupied
        if (toward < -0.3 && dd < 11 && b.v < 1.5) { yieldTo = b.id; return; }         // no room just past it
        if (bRing && toward > 0.3 && b.v > 0.4 && dd < 28 && dd / b.v < 3.5) yieldTo = b.id; // ring traffic coming
      });
      if (yieldTo) {
        mergeYield = yieldTo;
        const g = Math.max(0.1, toLine);
        if (g < gap) { gap = g; leadV = 0; waitingOnCar = true; blocker = yieldTo; leadIsHero = yieldTo < 1_000_000; }
      }
    }

    // ---- keep tram tracks clear: waiting for something standing beyond tracks that cross my way, I stop before the
    //      tracks unless my whole length fits past them. Cars that stopped on the tracks behind their queue held
    //      the trams, which held the queues they stood across: seven waits in a ring round two trams stood for
    //      minutes in view (Stazione Centrale side). Rails along my street (over 15 m of my way) are not a crossing.
    if (TRACKS_CLEAR && this.onTrack && waitingOnCar && leadV < 1 && gap < 40 && !this.onTrack(car.x + hx * 2, car.y + hy * 2)) {
      const front = c.progress + CAR.length / 2;
      let t0 = -1, t1 = -1;
      for (let d = 1; d <= gap + 1; d++) {
        const i = r.sampleAt(Math.min(r.length, front + d));
        const on = this.onTrack(r.x[i], r.y[i]);
        if (on && t0 < 0) t0 = d;
        if (!on && t0 >= 0) { t1 = d; break; }
      }
      const end = t1 < 0 ? gap + 1 : t1;
      if (t0 >= 0 && end - t0 < 15 && end + CAR.length > gap) {
        const g = Math.max(0.1, t0 - 1);
        if (g < gap) { gap = g; leadV = 0; }
      }
    }

    // a stop line that demands stopping acts like a stationary car just past it
    let atLine = false;
    if (this.sig) {
      const d = c.stops.demand(this.sig, c.progress + CAR.length / 2, car.v);
      if (d.dist > -0.5 && d.dist + 1 < gap) { gap = Math.max(0.1, d.dist + 1); leadV = 0; leadIsHero = false; waitingOnCar = false; atLine = true; }
    }
    const T = 1.3, s0 = 2.2, a = 2.0, bComf = 3.0;
    const sStar = s0 + car.v * T + (car.v * (car.v - leadV)) / (2 * Math.sqrt(a * bComf));
    let acc = a * (1 - Math.pow(car.v / Math.max(v0, 0.5), 4) - Math.pow(Math.max(0, sStar) / Math.max(gap, 0.1), 2));
    acc = Math.max(-8, Math.min(3, acc));
    car.step(dt, steer, acc >= 0 ? acc / 3.2 : acc / 8);

    c.stuck = car.v < 0.3 ? c.stuck + dt : 0;
    c.blocker = waitingOnCar && !atLine ? blocker : 0;
    c.soft = c.blocker !== 0 && (c.blocker === c.cBlocker || c.blocker === mergeYield || c.blocker === oncomingId);
    c.boxWait = c.blocker !== 0 && c.blocker === boxBlocker;
    c.v0 = v0; c.atLine = atLine; c.gap = gap; c.acc = acc;
    // (the road rules) the network's car took my right of way: I had to brake hard or stop for it
    if (c.rowCool > 0) c.rowCool -= dt;
    if (RULES && c.rowHero && c.blocker === c.rowHero && (acc < -2 || car.v < 0.3)) this.rowBreak(c, c.rowHero);
    // a ring of cars each waiting for the next (two at a crossing, three or four round a big junction):
    // after a few seconds the lowest id in the ring takes the right of way until it is through
    if (c.stuck > 4 && c.blocker && c.ignore !== c.blocker && c.passFor <= 0 && !NO_BREAK) {
      // a car may take the pass only if what it waits on is a car (it can't ignore a tram, which can't swerve)
      // (nor one standing in the junction box ahead: passing it is driving into the knot)
      const canPass = (o: TrafficCar) => o.blocker < TRAM_IDS && o.blocker >= 1_000_000 && o.blocker < PARKED_IDS && !o.boxWait;
      let x = c.blocker, lowest = canPass(c) ? c.id : Infinity, ring = false;
      const members: TrafficCar[] = [c];
      // (followed up to 24 cars: a knot round a junction full of trams closed a loop of 14, which 6 never saw)
      // ... and through standing trams to what they wait behind: a queue on the tracks, the tram behind it, and a car
      // across the tracks waiting for that tram, for which the head of the queue waited in turn, stood for good in
      // view (Corso Magenta, 840 s); the loop breaker stopped at the tram and never saw the ring
      // ... and through the network's car to what it stands behind: a knot of 13 cars in Via Manzoni
      // closed its loop through the network's car (it stood behind one of them, the car behind it in the loop) and
      // stood 2 min with six trams waiting on it; the breaker stopped at the network's car and never saw the ring
      for (let k = 0; k < 24 && x; k++) {
        if (x < 1_000_000) {
          if (!this.heroLead) break;
          x = this.heroLead;
          if (x === c.id) { ring = true; break; }
          continue;
        }
        if (x >= TRAM_IDS) {
          if (!TRAM_RING || !this.tramWaitOn) break;
          x = this.tramWaitOn(x);
          if (x === c.id) { ring = true; break; }
          continue;
        }
        const o = this.byId.get(x);
        if (!o || o.stuck < 3) break;
        members.push(o);
        if (canPass(o)) lowest = Math.min(lowest, o.id);
        if (o.blocker === c.id) { ring = true; break; }
        x = o.blocker;
      }
      // The right of way goes to a car that can use it: one that only gives way to others' paths (a soft wait) and
      // has its own way physically clear for the next 8 m. It then gives way to no other car's path for 5 s (one
      // passed car at a time flipped between the two cars it gave way to, every step, and never moved: three-car
      // knots in junctions stood for good). Only if no car in the ring can, the old rule: the lowest id passes the
      // car it waits on.
      // A knot that has stood for long (two of its cars 40 s or more): the car that has stood longest squeezes through
      // the others at a crawl for up to 8 s, as drivers sort out a knot that no right of way can (cars nose to nose and
      // wedged in a junction from four sides stood there for good, new cars joining it all the time). It never touches
      // the network's car (a step that would is undone) and never drives through a tram.
      if (ring && SQUEEZE && members.every((o) => o.ghostFor <= 0)) {
        let oldest: TrafficCar | null = null, old = 0;
        // (only a car that waits on traffic: squeezing never passes the network's car or a tram)
        for (const o of members) if (o.stuck > 40) { old++; if ((!oldest || o.stuck > oldest.stuck) && o.blocker >= 1_000_000 && o.blocker < PARKED_IDS) oldest = o; }
        if (old >= 2 && oldest === c) c.ghostFor = 8;
      }
      if (ring) {
        let pick = Infinity;
        if (KNOT_PASS) for (const o of members) if (o.soft && !o.boxWait && o.blocker >= 1_000_000 && o.blocker < TRAM_IDS && o.id < pick && this.wayClear(o, obstacles)) pick = o.id;
        if (pick === c.id) c.passFor = 5;
        else if (pick === Infinity && lowest === c.id) { c.ignore = c.blocker; c.ignoreFor = 6; }
      }
    }
    // giving way to the network's car while it stands still (its way crosses mine, a merge, face to face) can last for
    // good: it may be waiting itself, for a tram or a queue that waits on me. A knot at Stazione Centrale stood for
    // minutes: the network's car waited for a tram, the tram for a car, that car for two others, the last of them for
    // the network's car, and the loop breaker above stopped at the network's car. After 5 s the car goes; it never
    // touches the standing car (a step that would is undone, HERO_SOLID)
    // (never face to face: there the car pulls aside to its kerb and goes by, see headOn below. Passed, it drove into
    // the standing car's nose, every step was undone, and while it passed it no longer pulled aside: 7 min, drive 44)
    // ... facing it, only once my own way is clear (it isn't in it: its predicted path crosses mine, at Via Fabio Filzi
    // a car in front of it gave way to that path for good, with six trams waiting behind)
    if (HERO_PASS && c.soft && c.blocker > 0 && c.blocker < 1_000_000 && this.heroStill > 3 && c.stuck > 5 && c.ignore !== c.blocker &&
      ((!heroFacing && !heroOncoming) || (c.stuck > 30 && this.wayClear(c, obstacles)))) { c.ignore = c.blocker; c.ignoreFor = 3; }
    // giving way to a car that has itself stood for long is waiting for nothing: it isn't coming. After 30 s of it
    // (the other standing 20 s or more) I take my turn, if the next 8 m of my way is clear. At Via Fabio Filzi a car
    // gave way to one that stood aside for a tram, the tram waited on the first car, and all three stood 2 min with
    // a queue and the network's car behind (STALE_YIELD=0: they wait)
    if (STALE_YIELD && c.soft && c.blocker >= 1_000_000 && c.blocker < PARKED_IDS && c.stuck > 30 && c.ignore !== c.blocker) {
      const o = this.byId.get(c.blocker);
      if (o && o.stuck > 20 && this.wayClear(c, obstacles)) { c.ignore = o.id; c.ignoreFor = 4; }
    }
    // already inside each other, face to face (a pass that was cut short): both let the other through
    if (c.stuck > 2 && c.blocker && c.blocker === oncomingId && gap < 0.2) {
      const o = this.byId.get(c.blocker);
      if (o && o.blocker === c.id) { c.ignore = o.id; c.ignoreFor = 3; o.ignore = c.id; o.ignoreFor = 3; }
    }
    // safety net: a car that has lost its lane by more than half a road width leaves (never drives through buildings)
    // off its lane by more than half a road: out of sight it leaves; in view it re-plans from where it is,
    // or stops and waits (it never drives on through buildings)
    if (Math.abs(proj.lat) > 3.2) {
      if (distToFocus > OUT_OF_SIGHT) { this.remove(c, 'lost its lane'); return; }
      if (!this.replanFrom(c)) { car.step(dt, 0, -1); c.stuck = car.v < 0.3 ? c.stuck + dt : 0; return; }
    }
    // held up by the network's car for a long time: step aside to break the standoff
    // Face to face with the network's car in a narrow street: pull aside towards my kerb, as a driver would
    // (the shift eases back once the way is clear). Waiting behind it is simply waiting.
    // The same between two cars of traffic stuck face to face (where a one-way street meets a two-way one, both
    // can end up on the same strip): each eases to its right until they can pass
    // face to face with a tram (where the map lays a track in my lane the other way): trams have priority and
    // can't swerve, so I make room, onto the kerb if I must, until it can pass
    // (also when a car between us is what I wait on: a queue facing a tram on its track must all make room)
    const tramHeadOn = c.stuck > 3 && ((waitingOnCar && blocker >= TRAM_IDS && oncomingId >= TRAM_IDS) || tramFacing > 0);
    if (tramFacing > 0 && !(blocker >= TRAM_IDS && oncomingId >= TRAM_IDS)) oncomingSide = tramFacingSide;

    // face to face with the network's car: counted while I wait on it facing it, creeping or not (creeping reset
    // `stuck`, so the car never got far enough aside)
    c.faceHero = HERO_SQUEEZE && waitingOnCar && leadIsHero && heroFacing && car.v < 1.5 ? c.faceHero + dt : Math.max(0, c.faceHero - dt * 0.5);
    const headOn = !tramHeadOn && waitingOnCar && blocker !== 0 && (leadIsHero ? (c.stuck > 3 && heroOncoming) || c.faceHero > 3 : c.stuck > 3 && blocker === oncomingId);
    let kerbRight = 0;
    if (headOn) {
      // room to my right: half the street, less where my lane line already sits
      const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(c.progress, 0) - 1));
      const rd = this.st.roadBetween(r.nodes[k], r.nodes[k + 1]);
      const w = rd >= 0 ? this.st.roadWidth[rd] : 6;
      kerbRight = w / 2 - laneOffset(w, rd >= 0 ? this.st.roadTwoWay[rd] || this.st.keepsRight(r.nodes[k], r.nodes[k + 1]) : 1);
    }
    // (away from the tram: where the map lays the track on my right, that is to my left; 2 m, since a tram is
    // 2.4 m wide and passes a car only with more than 1.75 m between their centre lines)
    // (on the road only, 0.3 m off the kerb: never onto the pavement)
    // (face to face with the network's car where the street is too narrow for two (a 4 m service road): onto the kerb
    // edge, 1 m aside, as for a tram, after 6 s. On the road alone they stood nose to nose until the network's car
    // counted as stalled, 100 s, Porta Nuova)
    const kerbRoom = kerbRight - CAR.width / 2 - 0.3;
    const narrowFace = headOn && leadIsHero && c.faceHero > 6 && kerbRoom < 0.6;
    const room = headOn ? (narrowFace ? 1 : Math.max(0, Math.min(1.3, kerbRoom))) : tramHeadOn ? (oncomingSide > 0 ? -2 : 2) : 0;
    c.aside += ((headOn || tramHeadOn ? room : 0) - c.aside) * Math.min(1, dt * 0.8);
    // ... and once aside, I go by: the network's predicted path runs along its lane line and mine along mine, so
    // they still meet, and I'd wait for it for ever (its body still stops me if it is in my way)
    if (headOn && leadIsHero && HERO_SQUEEZE && c.faceHero > 6 && Math.abs(c.aside - room) < 0.1 && Math.abs(projF.lat - c.aside) < 0.15 && c.goFirst <= 0) { c.goFirst = 5; c.cGap = Infinity; c.cHero = false; }
    // a standing car can't steer its way over: it edges across at walking pace (as a driver shuffles over)
    if ((headOn || tramHeadOn) && car.v < 0.5) {
      const shift = Math.max(-0.35 * dt, Math.min(0.35 * dt, c.aside - projF.lat));
      car.x -= Math.sin(car.h) * shift; car.y += Math.cos(car.h) * shift;
    }
    // a jam that isn't a red light dissolves out of sight (never drive through); in view it just waits
    if (!atLine && waitingOnCar && c.stuck > 20 && distToFocus > OUT_OF_SIGHT) this.remove(c, 'jam');
  }
}

const bufB = new Float64Array(26);
/** The same body test as Obstacles.overlapping (two circles each, 1.05 m, ±1.15 m along). */
function touches(x: number, y: number, h: number, b: Body) {
  const ax = Math.cos(h) * 1.15, ay = Math.sin(h) * 1.15, bx = Math.cos(b.h) * 1.15, by = Math.sin(b.h) * 1.15;
  for (let s = -1; s <= 1; s += 2) for (let t = -1; t <= 1; t += 2) {
    const dx = x + ax * s - (b.x + bx * t), dy = y + ay * s - (b.y + by * t);
    if (dx * dx + dy * dy < 4 * 1.05 * 1.05 * 0.81) return true;
  }
  return false;
}
/** Seconds to reach a point d metres ahead (a standing car is assumed to pull away at walking pace). */
const arrival = (d: number, v: number) => d / Math.max(v, 2);
/** Samples a route every 2 m for the next 24 m; returns the number of points written. */
function pathAhead(r: Route, s: number, hint: number, out: Float64Array, step = 2) {
  let n = 0;
  for (let d = 0; d <= 12 * step && s + d <= r.length; d += step) {
    r.at(s + d, tmp, hint);
    out[n * 2] = tmp.x; out[n * 2 + 1] = tmp.y;
    n++;
  }
  return n;
}

function headingAt(r: Route, s: number, hint: number) {
  const i = r.at(s, tmp, hint);
  const j = Math.min(r.size - 1, i + 1);
  const k = j === i ? Math.max(0, i - 1) : i;
  return Math.atan2(r.y[j === i ? i : j] - r.y[k], r.x[j === i ? i : j] - r.x[k]);
}
const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
