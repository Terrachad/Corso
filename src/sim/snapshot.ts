// The simulation's state after a step, packed for the page (src/sim/link.ts, src/sim/sim.worker.ts): what the page
// draws and reads, and nothing else. Numbers go in one Float64Array laid out below, handed over without a copy; what
// changes rarely (routes, a brain's weights, events, the destination) rides beside it as a small object.
//
// Routes are sent once each: the first snapshot that names a route carries its line (`RouteDef`), every later one
// only its number, and the page is told to forget a route no car holds any more. The page's copy is the line and
// what is read off it (heights, speed limits, nodes): enough to draw, to read the heads-up display and to drive by
// hand along it, never to plan.
import { Route } from './route';
import { Brain } from './brain';
import { Agent, RAY_ANGLES } from './agent';
import type { World, WorldEvent, Mode, Destination } from './world';

const MODES: Mode[] = ['autopilot', 'evolve', 'drive'];
const NRAY = RAY_ANGLES.length;
/** the network's car (and the car the camera follows in Evolve): pose, way along its route, rays */
const AGENT = 21 + NRAY;
/** a car of the population (Evolve): pose and way along the trip */
const GHOST = 13;
/** a car of the traffic */
const CAR = 14;
/** the numbers before the cars */
const HEAD = 20;

export interface RouteDef {
  id: number; x: Float64Array; y: Float64Array; s: Float64Array; z: Float32Array; vlim: Float32Array; on: Uint8Array | null;
  nodes: number[]; nodeSample: number[]; streets: string[]; length: number; minRadius: number;
}
export type SentEvent = Exclude<WorldEvent, { type: 'route' }> | { type: 'route'; route: number };
export interface SnapMeta {
  routes?: RouteDef[]; drop?: number[]; events?: SentEvent[];
  brain?: { stamp: number; layout: number[]; w: Float32Array };
  destination?: { lm: number } | { x: number; y: number; label: string } | null;
  history?: { best: number; arrived: number }[]; evoBest?: { layout: number[]; w: Float32Array } | null;
}
export interface Snap { k: number; buf: Float64Array; meta: SnapMeta }

const lvlOf = (v: number | undefined) => (v === undefined ? -1 : v);
const unLvl = (v: number) => (v < 0 ? undefined : v);
const bool3 = (v: boolean | undefined) => (v === undefined ? -1 : v ? 1 : 0);
const unBool3 = (v: number) => (v < 0 ? undefined : v === 1);

/** The worker's side: packs its world after each step. Keeps what the page has been sent. */
export class SnapWriter {
  private ids = new WeakMap<Route, number>();
  private nextId = 1;
  /** route numbers the page holds now */
  private held = new Set<number>();
  private brains = new WeakMap<Brain, number>();
  private nextStamp = 1;
  private sentStamp = 0;
  private lastGrp: Uint8Array | null = null;
  private lastPhase: Uint8Array | null = null;
  private lastDest: Destination | null | undefined = undefined;
  private lastHistory = -1;
  private lastHistEntry: unknown = null;
  private lastBest: Brain | null = null;
  /** placements of the network's car (Agent.start), and the command that made the last (0: the world itself) */
  placed = 0;
  placedBy = 0;

  constructor(private w: World) {}

  private id(r: Route | null | undefined, used: Set<number>, defs: RouteDef[]) {
    if (!r) return 0;
    let id = this.ids.get(r);
    if (id === undefined) this.ids.set(r, (id = this.nextId++));
    used.add(id);
    if (!this.held.has(id)) {
      this.held.add(id);
      defs.push({ id, x: r.x, y: r.y, s: r.s, z: r.z, vlim: r.vlim, on: r.on ?? null, nodes: r.nodes, nodeSample: r.nodeSample, streets: r.streets, length: r.length, minRadius: r.minRadius });
    }
    return id;
  }

  private stamp(b: Brain) {
    let s = this.brains.get(b);
    if (s === undefined) this.brains.set(b, (s = this.nextStamp++));
    return s;
  }

  /** the state now; `events` what the world said since the last snapshot */
  write(k: number, events: WorldEvent[]): Snap {
    const w = this.w, W = w as any, used = new Set<number>(), defs: RouteDef[] = [], meta: SnapMeta = {};
    const cars = w.traffic.cars, pop = w.population, trams = w.trams?.trams ?? [];
    const sig = W.signals, grp: Uint8Array = sig.grp, phase: Uint8Array = sig.phase;
    const sigChanges: number[] = [];
    if (!this.lastGrp || this.lastGrp.length !== grp.length) { this.lastGrp = new Uint8Array(grp.length).fill(255); this.lastPhase = new Uint8Array(grp.length).fill(255); }
    for (let c = 0; c < grp.length; c++) if (grp[c] !== this.lastGrp[c] || phase[c] !== this.lastPhase![c]) { sigChanges.push(c, grp[c], phase[c]); this.lastGrp[c] = grp[c]; this.lastPhase![c] = phase[c]; }
    let tramLen = 0;
    for (const t of trams) tramLen += 5 + t.modules.length * 3 + t.bodies.length * 4;
    const focus = w.focus, fb = focus.brain, act = fb.act;
    let actLen = 0;
    for (const a of act) actLen += a.length;
    const n = HEAD + AGENT + 1 + cars.length * CAR + 1 + tramLen + 2 + pop.length * GHOST + 1 + NRAY + actLen + 1 + sigChanges.length;
    const b = new Float64Array(n);
    let o = 0;
    const st = this.stamp(fb);
    // head
    b[o++] = k; b[o++] = w.time; b[o++] = MODES.indexOf(w.mode); b[o++] = w.stats.trips; b[o++] = w.stats.metres; b[o++] = w.stats.crashes;
    b[o++] = this.placed; b[o++] = this.placedBy; b[o++] = W.evoClock; b[o++] = w.evoTripIndex; b[o++] = w.generation;
    b[o++] = this.id(w.evoTrip, used, defs); b[o++] = sig.time; b[o++] = focus === w.hero ? -1 : pop.indexOf(focus); b[o++] = st; b[o++] = actLen;
    b[o++] = w.cruise ? 1 : 0; b[o++] = 0; b[o++] = 0; b[o++] = 0;
    // the network's car
    o = this.agent(b, o, w.hero, used, defs);
    // traffic
    b[o++] = cars.length;
    for (const c of cars) {
      const v = c.car;
      b[o++] = c.active ? 1 : 0; b[o++] = bool3(c.under);
      b[o++] = v.x; b[o++] = v.y; b[o++] = v.h; b[o++] = v.v; b[o++] = v.px; b[o++] = v.py; b[o++] = v.ph; b[o++] = v.wheel; b[o++] = v.odo;
      b[o++] = c.progress; b[o++] = c.idx; b[o++] = c.active ? this.id(c.route, used, defs) : 0;
    }
    // trams
    b[o++] = trams.length;
    for (const t of trams) {
      b[o++] = t.active ? 1 : 0; b[o++] = t.v; b[o++] = t.odo; b[o++] = t.modules.length; b[o++] = t.bodies.length;
      for (const m of t.modules) { b[o++] = m.x; b[o++] = m.y; b[o++] = m.h; }
      for (const q of t.bodies) { b[o++] = q.x; b[o++] = q.y; b[o++] = q.h; b[o++] = q.v; }
    }
    // the population
    b[o++] = pop.length; b[o++] = w.evoSize;
    for (const a of pop) {
      const v = a.car;
      b[o++] = v.x; b[o++] = v.y; b[o++] = v.h; b[o++] = v.v; b[o++] = v.px; b[o++] = v.py; b[o++] = v.ph; b[o++] = v.wheel; b[o++] = v.odo;
      b[o++] = a.progress; b[o++] = a.idx; b[o++] = a.fate; b[o++] = this.id(a.route, used, defs);
    }
    // the car followed: its rays (the network's car has its own above) and its network's activations
    b[o++] = NRAY;
    for (let i = 0; i < NRAY; i++) b[o++] = focus.rays[i];
    for (const a of act) for (let i = 0; i < a.length; i++) b[o++] = a[i];
    // the lights that changed
    b[o++] = sigChanges.length / 3;
    for (const v of sigChanges) b[o++] = v;
    if (st !== this.sentStamp) { this.sentStamp = st; meta.brain = { stamp: st, layout: [...fb.layout], w: fb.w.slice() }; }
    // what the world said, with its routes
    if (events.length) meta.events = events.map((e) => (e.type === 'route' ? { type: 'route', route: this.id(e.route, used, defs) } : e));
    for (const id of this.held) if (!used.has(id)) { (meta.drop ??= []).push(id); this.held.delete(id); }
    if (defs.length) meta.routes = defs;
    if (w.destination !== this.lastDest) {
      this.lastDest = w.destination;
      const d = w.destination, lm = d ? w.landmarks.indexOf(d) : -1;
      meta.destination = !d ? null : lm >= 0 ? { lm } : { x: d.x, y: d.y, label: d.label };
    }
    const hl = w.history.length, last = w.history[hl - 1];
    if (hl !== this.lastHistory || last !== this.lastHistEntry) { this.lastHistory = hl; this.lastHistEntry = last; meta.history = w.history.map((h) => ({ ...h })); }
    if (w.evoBest !== this.lastBest) { this.lastBest = w.evoBest; meta.evoBest = w.evoBest ? { layout: [...w.evoBest.layout], w: w.evoBest.w.slice() } : null; }
    return { k, buf: b, meta };
  }

  private agent(b: Float64Array, o: number, a: Agent, used: Set<number>, defs: RouteDef[]) {
    const v = a.car;
    b[o++] = v.x; b[o++] = v.y; b[o++] = v.h; b[o++] = v.v; b[o++] = v.px; b[o++] = v.py; b[o++] = v.ph; b[o++] = v.wheel; b[o++] = v.odo;
    b[o++] = v.steerCmd; b[o++] = v.throttle;
    b[o++] = a.progress; b[o++] = a.idx; b[o++] = a.fate; b[o++] = a.time; b[o++] = bool3(a.under); b[o++] = lvlOf(a.lvl);
    b[o++] = a.leadGap; b[o++] = a.leadV; b[o++] = a.lateral; b[o++] = this.id(a.route, used, defs);
    for (let i = 0; i < NRAY; i++) b[o++] = a.rays[i];
    return o;
  }
}

/** The page's side: writes a snapshot into the page's own world, which the drawing code reads as it always has. */
export class SnapReader {
  private routes = new Map<number, Route>();
  private grp: Uint8Array | null = null;
  private phase: Uint8Array | null = null;
  /** placements of the network's car the page has taken in */
  placedSeen = 0;
  private brain: Brain | null = null;
  private stamp = 0;

  constructor(private w: World) {}

  /** Route lines and forgotten routes: taken in as each snapshot arrives (a later one may name a route again). */
  receive(m: SnapMeta) {
    for (const id of m.drop ?? []) this.routes.delete(id);
    for (const d of m.routes ?? []) {
      const r = Object.create(Route.prototype) as Route;
      Object.assign(r, { x: d.x, y: d.y, s: d.s, z: d.z, vlim: d.vlim, on: d.on, nodes: d.nodes, nodeSample: d.nodeSample, streets: d.streets, length: d.length, minRadius: d.minRadius, ring: new Uint8Array(d.x.length), oneLane: new Uint8Array(d.x.length), merges: [], mergeHalfW: [], bodyHint: 0 });
      this.routes.set(d.id, r);
    }
  }
  /** a snapshot's events with their routes (for a step passed over) */
  events(m: SnapMeta): WorldEvent[] { return (m.events ?? []).map((e) => (e.type === 'route' ? { type: 'route', route: this.route(e.route) } : e) as WorldEvent); }
  route(id: number): Route { return (id ? this.routes.get(id) : undefined) ?? (null as unknown as Route); }

  /**
   * Writes the snapshot in. `handCar`: the page drives the network's car itself (Drive), so its pose is the page's,
   * unless the simulation put it down somewhere (a placement the page did not make itself, `ownPlacement`).
   * Returns the events to say, in order.
   */
  apply(s: Snap, handCar: boolean, ownPlacement: (by: number) => boolean): WorldEvent[] {
    const w = this.w, W = w as any, b = s.buf, m = s.meta;
    let o = 0;
    o++; W.clock = b[o++]; w.mode = MODES[b[o++]] ?? w.mode; w.stats.trips = b[o++]; w.stats.metres = b[o++]; w.stats.crashes = b[o++];
    const placed = b[o++], placedBy = b[o++];
    W.evoClock = b[o++]; w.evoTripIndex = b[o++]; w.generation = b[o++];
    w.evoTrip = b[o] ? this.route(b[o]) : null; o++;
    const sigTime = b[o++], focusAt = b[o++], stamp = b[o++], actLen = b[o++]; w.cruise = b[o++] === 1; o += 3;
    // the network's car: the page's own pose while it drives it, the simulation's after a placement of the world's own
    let takeCar = !handCar;
    if (placed !== this.placedSeen) { if (handCar && !ownPlacement(placedBy)) takeCar = true; this.placedSeen = placed; }
    o = this.agent(b, o, w.hero, takeCar);
    // traffic
    const nc = b[o++], cars = w.traffic.cars;
    for (let i = 0; i < nc; i++) {
      // (a helper's setCount on one side only: the cars past the shorter list are skipped)
      if (i >= cars.length) { o += CAR; continue; }
      const c = cars[i], v = c.car;
      c.active = b[o++] === 1; c.under = unBool3(b[o++]);
      v.x = b[o++]; v.y = b[o++]; v.h = b[o++]; v.v = b[o++]; v.px = b[o++]; v.py = b[o++]; v.ph = b[o++]; v.wheel = b[o++]; v.odo = b[o++];
      c.progress = b[o++]; c.idx = b[o++]; const r = b[o++]; if (r) c.route = this.route(r);
    }
    // trams
    const nt = b[o++], trams = w.trams?.trams ?? [];
    for (let i = 0; i < nt; i++) {
      const t = trams[i], on = b[o++] === 1, v = b[o++], odo = b[o++], nm = b[o++], nb = b[o++];
      if (t) { t.active = on; t.v = v; t.odo = odo; }
      for (let j = 0; j < nm; j++) { const q = t?.modules[j]; if (q) { q.x = b[o]; q.y = b[o + 1]; q.h = b[o + 2]; } o += 3; }
      for (let j = 0; j < nb; j++) { const q = t?.bodies[j]; if (q) { q.x = b[o]; q.y = b[o + 1]; q.h = b[o + 2]; q.v = b[o + 3]; } o += 4; }
    }
    // the population
    const np = b[o++]; w.evoSize = b[o++];
    const pop = w.population;
    while (pop.length < np) pop.push(new Agent(w.pilot));
    pop.length = np;
    for (const a of pop) {
      const v = a.car;
      v.x = b[o++]; v.y = b[o++]; v.h = b[o++]; v.v = b[o++]; v.px = b[o++]; v.py = b[o++]; v.ph = b[o++]; v.wheel = b[o++]; v.odo = b[o++];
      a.progress = b[o++]; a.idx = b[o++]; a.fate = b[o++]; const r = b[o++]; a.route = this.route(r);
    }
    // the car followed: its rays, its network (its weights when they change) and the network's activations
    const nr = b[o++];
    const focus = focusAt < 0 ? w.hero : pop[focusAt] ?? w.hero;
    for (let i = 0; i < nr; i++) focus.rays[i] = b[o++];
    // (the network drawn is the one the simulation follows: a copy with its weights, sent when it changes)
    if (m.brain) { this.brain = new Brain(m.brain.w, m.brain.layout); this.stamp = m.brain.stamp; }
    if (this.brain && stamp === this.stamp) {
      if (focus.brain !== this.brain) focus.brain = this.brain;
      for (const a of this.brain.act) for (let i = 0; i < a.length; i++) a[i] = b[o++];
    } else o += actLen;
    // the lights
    const sig = W.signals;
    if (!this.grp) { sig.ensure(); this.grp = sig.grp; this.phase = sig.phase; }
    sig.time = sigTime;
    const ns = b[o++];
    for (let i = 0; i < ns; i++) { const c = b[o++]; this.grp![c] = b[o++]; this.phase![c] = b[o++]; }
    // what changes seldom
    if (m.destination !== undefined) {
      const d = m.destination;
      w.destination = !d ? null : 'lm' in d ? w.landmarks[d.lm] : { x: d.x, y: d.y, label: d.label };
    }
    if (m.history) w.history = m.history;
    if (m.evoBest !== undefined) w.evoBest = m.evoBest ? new Brain(m.evoBest.w, m.evoBest.layout) : null;
    return this.events(m);
  }

  private agent(b: Float64Array, o: number, a: Agent, takeCar: boolean) {
    const v = a.car;
    if (takeCar) {
      v.x = b[o]; v.y = b[o + 1]; v.h = b[o + 2]; v.v = b[o + 3]; v.px = b[o + 4]; v.py = b[o + 5]; v.ph = b[o + 6]; v.wheel = b[o + 7]; v.odo = b[o + 8];
      v.steerCmd = b[o + 9]; v.throttle = b[o + 10];
    }
    o += 11;
    a.progress = b[o++]; a.idx = b[o++]; a.fate = b[o++]; a.time = b[o++]; a.under = unBool3(b[o++]); a.lvl = unLvl(b[o++]);
    a.leadGap = b[o++]; a.leadV = b[o++]; a.lateral = b[o++];
    const r = b[o++]; a.route = this.route(r);
    for (let i = 0; i < NRAY; i++) a.rays[i] = b[o++];
    return o;
  }
}

/** a number that changes when anything a car does changes (the same seed must give the same world on both sides) */
export function checksum(w: World) {
  let h = w.hero.x * 3 + w.hero.y * 7 + w.time;
  for (const c of w.traffic.cars) if (c.active) h += c.car.x * 0.37 + c.car.y * 0.61 + c.car.h;
  for (const t of w.trams?.trams ?? []) if (t.active) h += t.bodies[0].x * 0.13 + t.bodies[0].y * 0.29;
  return h;
}
