// The simulation in one place: streets, surface, traffic and the network-driven cars.
// Fixed time step; no DOM or renderer dependencies.
import { Streets, type GraphSource } from './streets';
import { Surface, type Asphalt } from './surface';
import { deckMouths, Decks } from '../city/decks';
import { Obstacles } from './obstacles';
import { Traffic } from './traffic';
import { Rng } from './rng';
import { Brain } from './brain';
import { Agent, Fate, CRASH_OUTLINE } from './agent';
import { CAR } from './vehicle';
import { HandDrive } from './handling';
import { Route, setRouteSurface } from './route';
import { randomTrip, type Bounds } from './trips';
import { Signals, StopKind, type Furniture } from './signals';
import { Trams } from './trams';
import { parkingSpots, carParkSpots, ParkedBodies, PARKED_IDS } from './parking';
import { hyp } from './fmath';

/** tightest lane-line radius (m) the cars can follow; tighter plans are re-planned */
const DRIVABLE = 3.5;
/** A/B switch: RESCATTER=0 leaves the traffic where it is when the network's car is put down far away (see placeHero) */
const RESCATTER = (globalThis as any).process?.env?.RESCATTER !== '0';

/** samples of a route where the lane line bends tighter than DRIVABLE (circle through samples two apart, as
 *  Route.minRadius measures it) */
function tightSamples(r: Route): number[] {
  const out: number[] = [];
  for (let q = 2; q + 2 < r.size; q++) {
    const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (area2 < 1e-6) continue;
    const R = (hyp(bx - ax, by - ay) * hyp(cx - bx, cy - by) * hyp(ax - cx, ay - cy)) / (2 * area2);
    if (R < DRIVABLE) out.push(q);
  }
  return out;
}

/** the more drivable of two plans: one a car can follow on the road, then the one with fewer places it can't, then
 *  the gentler tightest bend */
function better(a: Route, b: Route) {
  const fa = a.minRadius >= DRIVABLE && !a.offRoadAt.length, fb = b.minRadius >= DRIVABLE && !b.offRoadAt.length;
  if (fa !== fb) return fa;
  if (a.offRoadAt.length !== b.offRoadAt.length) return a.offRoadAt.length < b.offRoadAt.length;
  return a.minRadius > b.minRadius;
}

export type Mode = 'autopilot' | 'evolve' | 'drive';
/** Same rate the network was trained at; rendering interpolates between steps. */
export const STEP = 1 / 30;

export interface Destination { x: number; y: number; label: string }

export type WorldEvent =
  | { type: 'arrived'; label: string; seconds: number; metres: number }
  | { type: 'crashed'; reason: 'collision' | 'off-road' | 'stalled' | 'signal' }
  | { type: 'generation'; generation: number; best: number; arrived: number }
  | { type: 'route'; route: Route }
  /** (the road rules) the network's car took a right of way: a car with priority braked hard or stopped for it */
  | { type: 'rowBreak' };

export class World {
  readonly streets: Streets;
  readonly surface: Surface;
  readonly obstacles = new Obstacles();
  /** Evolve: traffic's and trams' view of the road, the population included (see step) */
  private seen = new Obstacles();
  readonly traffic: Traffic;
  readonly signals: Signals;
  readonly rng: Rng;
  mode: Mode = 'autopilot';

  /** network used by autopilot and as the drive-mode co-pilot */
  pilot: Brain;
  hero: Agent;
  destination: Destination | null = null;
  cruise = true;
  stats = { trips: 0, metres: 0, crashes: 0 };
  /** the car you drive yourself (Drive): its model, its pedals and wheel, its rules (src/sim/handling.ts) */
  readonly manual = new HandDrive();
  /** seconds left in a pause after arriving/crashing */
  private hold = 0;
  private holdAction: (() => void) | null = null;
  /** where the last failure happened, to break restart loops */
  private lastFail = { x: 1e9, y: 1e9, count: 0 };
  /** seconds the car has waited to be put back with nowhere free (see respawn) */
  private respawnTries = 0;
  private tripStart = 0;

  // evolution
  population: Agent[] = [];
  generation = 0;
  history: { best: number; arrived: number }[] = [];
  evoTrip: Route | null = null;
  evoTripIndex = 0;
  private evoClock = 0;
  private evoArrivedStreak = 0;
  evoBest: Brain | null = null;
  evoSize = 100;
  private evoFromTrained = false;

  private listeners: ((e: WorldEvent) => void)[] = [];
  private clock = 0;

  /** trams on the real tram lines (setTrams); bodies in the obstacle field like cars */
  trams: Trams | null = null;

  /** the parked cars (one layout for the renderer and the simulation; see setParking) */
  parked: ParkedBodies | null = null;
  /** the map's decks and their car park's bays (src/city/decks.ts), for the parked cars */
  private deckGraph: GraphSource;
  private carParkBays: ArrayLike<number>;

  constructor(graph: GraphSource, asphalt: Asphalt, private furniture: Furniture, readonly names: string[], pilot: Brain, readonly landmarks: Destination[], seed = Date.now() & 0xffff, readonly bounds?: Bounds) {
    this.rng = new Rng(seed);
    this.streets = new Streets(graph);
    this.surface = new Surface(asphalt);
    // (the decks' heights: a ramp low near its foot is the street's ground too, src/city/decks.ts)
    deckMouths(this.surface, graph);
    this.deckGraph = graph; this.carParkBays = asphalt.deckBays ?? [];
    // two levels: the street and the tunnels (a car in a tunnel and the traffic above never meet)
    const under = (x: number, y: number) => this.surface.isUnder(x, y);
    this.obstacles.underAt = under;
    this.seen.underAt = under;
    // (the level a car meets others on, from its road: see Obstacles.roadLevel)
    this.obstacles.roadLevel = this.seen.roadLevel = (r, s, x, y) => this.streets.levelAt(r, s, x, y);
    // (a parked car or a tram on a bridge deck over another road meets what is on the deck, not the street below)
    this.obstacles.pointLevel = this.seen.pointLevel = (x, y) => this.streets.pointLevel(x, y);
    setRouteSurface(this.surface);
    this.signals = new Signals(this.streets, furniture, this.surface);
    this.traffic = new Traffic(this.streets, names, this.rng, 70);
    this.traffic.sig = this.signals;
    this.traffic.onRowBreak = (heroId) => { if (heroId === this.hero.id) this.hero.noteRowBreak(); };
    this.traffic.bounds = bounds;
    this.pilot = pilot;
    this.hero = new Agent(pilot);
    this.hero.sig = this.signals;
    this.hero.onRowBreak = () => this.emit({ type: 'rowBreak' });
  }

  on(fn: (e: WorldEvent) => void) { this.listeners.push(fn); }

  /** Lays out the parked cars along the kerbs (clear of tram tracks: `tramPolylines`, flat x,y in metres). */
  setParking(tramPolylines: number[][]) {
    const cross: number[] = [];
    const C = this.furniture.crossings;
    for (let i = 0; i < C.length; i += 2) { const n = C[i]; cross.push(this.streets.x[n], this.streets.y[n]); }
    // (the kerbs' cars, then a deck's car park's: src/city/decks.ts, the map's bays)
    const decks = new Decks(this.deckGraph);
    this.parked = new ParkedBodies([...parkingSpots(this.streets, this.surface, tramPolylines, cross), ...carParkSpots(this.carParkBays, (x, z) => decks.heightAt(x, z, Decks.REACH))]);
  }

  /** Puts `count` trams on the tram lines (flat x,y polylines in metres). */
  setTrams(polylines: number[][], count: number) {
    this.streets.markTramEdges(polylines);
    this.trams = count > 0 ? new Trams(polylines, this.rng.int(1e9), count) : null;
    if (this.trams) {
      this.trams.orient(this.streets);
      const tk = this.trams.tracks();
      this.streets.markTramLanes(tk.lines, tk.way);
      this.trams.obeySignals(this.signals);
      this.trams.onBlocked = (id) => this.traffic.retire(id, 'in a tram way');
      const t = this.trams;
      this.traffic.onTrack = (x, y) => t.nearTrack(x, y);
      this.traffic.tramWaitOn = (id) => t.waitOnOf(id);
    }
  }
  private emit(e: WorldEvent) { for (const f of this.listeners) f(e); }

  get time() { return this.clock; }

  /** Focus of attention: the hero, or the evolution leader. */
  get focus(): Agent {
    if (this.mode === 'evolve' && this.population.length) return this.leader() ?? this.population[0];
    return this.hero;
  }

  leader(): Agent | null {
    let best: Agent | null = null;
    for (const a of this.population) if (a.alive && (!best || a.progress > best.progress)) best = a;
    if (best) return best;
    for (const a of this.population) if (!best || a.progress > best.progress) best = a;
    return best;
  }

  // ---------------------------------------------------------------- autopilot / drive

  /** Starts the hero somewhere sensible with a first destination. */
  begin(start: Destination, first: Destination) {
    // on a street it can leave without a U-turn (Torre UniCredit's nearest node is down a 4.1 m cul-de-sac)
    const a = this.streets.nearest(start.x, start.y, 300, true);
    const route = this.plan(a, first.x, first.y);
    if (route) {
      this.hero.start(route);
      this.destination = first;
      this.tripStart = this.clock;
      this.emit({ type: 'route', route });
    }
    this.scatterTraffic();
  }

  /** Puts the whole traffic down round the network's car, as at the start of a drive. */
  private scatterTraffic() {
    this.obstacles.clear();
    // (the network's car is there already, and the trams that run: no car of traffic is put down on them)
    if (this.hero.route) this.obstacles.add(this.hero);
    this.trams?.addTo(this.obstacles);
    this.traffic.scatter(this.hero.x, this.hero.y, this.obstacles);
  }

  /**
   * Plans from a node to the street nearest (tx, ty). A plan that needs a turn tighter than a car can
   * make is not a plan: turns are made progressively more expensive until the route goes round the
   * block instead (the most drivable attempt wins if none is fully drivable).
   */
  private plan(from: number, tx: number, ty: number, prefix: number[] = [], cameFrom = -1, avoid0?: Set<number>): Route | null {
    const b = this.streets.nearest(tx, ty, 400, true);
    if (b < 0 || from < 0) return null;
    let best: Route | null = null;
    // junctions to go round: where an attempt still needed a bend tighter than a car can turn (a U-turn through a
    // stub between two carriageways, two bends with no room between them). 39% of the landmark-to-landmark plans
    // had one; the car crashed there, was put back and crashed again (the app's incident hot spots)
    const avoid = new Set<number>(avoid0 ?? []);
    for (let round = 0; round < 4; round++) {
      for (const tw of [1, 4, 12]) {
        // prefer leaving the way we're facing; fall back to any route if that's impossible
        const tail = b === from ? [from] : this.streets.route(from, b, cameFrom, tw, avoid) ?? this.streets.route(from, b, -1, tw, avoid);
        if (!tail) return best;
        const nodes = prefix.length ? prefix.concat(tail.slice(1)) : tail;
        if (nodes.length < 2) return best;
        const r = new Route(this.streets, nodes, this.names);
        if (!best || better(r, best)) best = r;
        if (r.minRadius >= DRIVABLE && !r.offRoadAt.length) return r;
      }
      // the nodes round each undrivable bend of the most drivable attempt, and round each place where a car on its
      // line would have part of its body off the road (Route.offRoadAt) (not the kept stretch, not the goal)
      const r = best!;
      const before = avoid.size;
      for (const at of [...tightSamples(r).map((q) => r.s[q]), ...r.offRoadAt]) {
        for (let k = prefix.length ? prefix.length - 1 : 1; k < r.nodes.length - 1; k++) {
          if (Math.abs(r.s[r.nodeSample[k]] - at) < 12) avoid.add(r.nodes[k]);
        }
      }
      avoid.delete(from);
      if (avoid.size === before) break;
    }
    return best;
  }

  /**
   * Puts the hero on the street nearest (x, y), on its lane, facing along the street the way that best
   * matches (dx, dy) (one-way streets only their way), stopped; it then carries on to its destination.
   * Returns the street name, or null when there's no street within 30 m.
   */
  /** why the last placement found no street (null: it did) */
  placeFail: string | null = null;

  /**
   * Puts the hero on the street nearest (x, y), facing (dx, dy) where the street allows. Tries the nearest pieces of
   * street within 60 m, nearest first, each way it may be driven, until one has a route on: a piece that cannot be
   * driven from (a one-way street's wrong end, a dead end) or a square with no street at hand no longer leaves the
   * car where it was without a word (`placeFail` says why).
   */
  placeHero(x: number, y: number, dx: number, dy: number): string | null {
    const st = this.streets;
    const near: [number, number][] = [];
    for (let k = 0; k < st.segA.length; k++) {
      const a = st.segA[k], b = st.segB[k];
      const ax = st.x[a], ay = st.y[a], ux = st.x[b] - ax, uy = st.y[b] - ay, ll = ux * ux + uy * uy;
      if (!ll) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / ll));
      const d = (ax + ux * t - x) ** 2 + (ay + uy * t - y) ** 2;
      if (d < 60 * 60) near.push([d, k]);
    }
    near.sort((p, q) => p[0] - q[0]);
    if (!near.length) { this.placeFail = 'no street within 60 m'; return null; }
    const edge = (u: number, v: number) => { for (let e = st.off[u]; e < st.off[u + 1]; e++) if (st.adj[e] === v) return true; return false; };
    const d = this.destination ?? this.nextCruiseStop();
    let a = -1, b = -1, route: ReturnType<World['plan']> = null;
    for (const [, k] of near.slice(0, 16)) {
      const sa = st.segA[k], sb = st.segB[k];
      const forward = (st.x[sb] - st.x[sa]) * dx + (st.y[sb] - st.y[sa]) * dy >= 0;
      for (const [u, v] of forward ? [[sa, sb], [sb, sa]] : [[sb, sa], [sa, sb]]) {
        if (!edge(u, v)) continue;
        route = this.plan(v, d.x, d.y, [u, v], u);
        if (route) { a = u; b = v; break; }
      }
      if (route) break;
    }
    if (!route) { this.placeFail = `no route on from the ${Math.min(16, near.length)} pieces of street within 60 m`; return null; }
    this.placeFail = null;
    const p = { s: 0, lat: 0, i: 0 };
    route.project(x, y, 0, p);
    const ox = this.hero.x, oy = this.hero.y, had = !!this.hero.route;
    // only a car literally where the driver put theirs makes room
    this.traffic.clearAround(x, y, 6);
    this.hero.start(route, Math.max(0, Math.min(route.length - 12, p.s)));
    // ... unless the car was put down further away than the traffic round it reaches: then the traffic is put down round
    // it anew, as at the start. Left to come back by itself, all of it came on the road in the next two seconds, on
    // the few routes planned so far near the new place, and packed the junctions there (at the start of ?v=next, the
    // car put on the bastione 1.1 km from the Castello: Piazzale Biancamano locked in 9 starts of 12,
    // tools/audit/start-knots.ts)
    if (RESCATTER && (!had || hyp(this.hero.x - ox, this.hero.y - oy) > this.traffic.bubble)) this.scatterTraffic();
    this.destination = d;
    this.hold = 0; this.holdAction = null;
    this.lastFail = { x: 0, y: 0, count: 0 }; this.respawnTries = 0;
    this.tripStart = this.clock;
    this.emit({ type: 'route', route });
    const r = st.roadBetween(a, b);
    return r >= 0 && st.roadName[r] >= 0 ? this.names[st.roadName[r]] : 'the street';
  }

  /** Sends the hero to a new destination, continuing smoothly from where it is. */
  goTo(d: Destination): boolean {
    const h = this.hero;
    const r = h.route;
    let route: Route | null = null;
    if (r && h.fate === Fate.Driving) {
      // keep the stretch we are on, re-plan from the next junction ahead. A plan that needs a turn
      // tighter than the car can make is not a plan: try harder turn costs, then a junction further on
      let back = r.nodeAhead(h.progress, 12 + h.v * 1.5);
      while (back > 0 && r.s[r.nodeSample[back]] > h.progress - 6) back--;
      let best: Route | null = null;
      // if the junction ahead only allows an undrivable turn, carry on further before turning
      for (const extra of [0, 20, 45]) {
        const k = r.nodeAhead(h.progress, 12 + h.v * 1.5 + extra);
        const cand = this.plan(r.nodes[k], d.x, d.y, r.nodes.slice(back, k + 1), k > 0 ? r.nodes[k - 1] : -1);
        if (!cand) continue;
        if (!best || better(cand, best)) best = cand;
        if (cand.minRadius >= DRIVABLE && !cand.offRoadAt.length) break;
      }
      route = best;
    } else if (r) {
      // after arriving: carry on from the last junction we drove through, in the same direction
      const last = r.nodes.length - 1;
      let back = last;
      while (back > 0 && r.s[r.nodeSample[last]] - r.s[r.nodeSample[back]] < 12) back--;
      route = this.plan(r.nodes[last], d.x, d.y, r.nodes.slice(back, last + 1), last > 0 ? r.nodes[last - 1] : -1);
    } else {
      route = this.plan(this.streets.nearest(h.x, h.y), d.x, d.y);
    }
    if (!route) return false;
    this.destination = d;
    this.hold = 0;
    if (r && (h.fate === Fate.Driving || h.fate === Fate.Arrived)) {
      // continue in place: no teleport, no flip
      h.retarget(route);
    } else {
      h.start(route);
    }
    this.tripStart = this.clock;
    this.emit({ type: 'route', route });
    return true;
  }

  private nextCruiseStop(): Destination {
    const h = this.hero;
    const far = this.landmarks.filter((l) => hyp(l.x - h.x, l.y - h.y) > 500);
    const pool = far.length ? far : this.landmarks;
    return pool[this.rng.int(pool.length)];
  }

  private respawn(retry = false) {
    const h = this.hero;
    let r = h.route;
    // back on the lane line a little behind where things went wrong, stopped
    // a second failure at the same spot restarts just past it instead of replaying it forever
    // (within 30 m: crashes into crossing traffic at Piazza Quattro Novembre spread over 25 m, so at 15 m the count
    // kept starting over and the car crashed there 25 times in 15 min)
    const same = hyp(h.x - this.lastFail.x, h.y - this.lastFail.y) < 30;
    if (!retry) this.lastFail = { x: h.x, y: h.y, count: same ? this.lastFail.count + 1 : 1 };
    let s = this.lastFail.count >= 2 ? Math.min(r.length - 10, h.progress + 18) : Math.max(0, h.progress - 4), skip = false;
    // a third failure there: the way is blocked (a tram standing head-on in the lane, a knot of traffic). Go another
    // way, from the junction 30 m or more before it, round the streets within 20 m of it (put back past it, the
    // car crashed into the tram again every two seconds: 484 incidents in 90 min at Corso Magenta)
    if (this.lastFail.count >= 3 && this.destination) {
      const st = this.streets, avoid = new Set<number>();
      // (the ends of every piece of the route passing within 20 m: a node near the spot is not enough, the piece of
      // street it is on can be long)
      for (let k = 0; k + 1 < r.nodes.length; k++) {
        const a = r.nodes[k], b = r.nodes[k + 1], ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], ll = ux * ux + uy * uy || 1;
        const t = Math.max(0, Math.min(1, ((h.x - st.x[a]) * ux + (h.y - st.y[a]) * uy) / ll));
        if (hyp(st.x[a] + ux * t - h.x, st.y[a] + uy * t - h.y) < 20) { avoid.add(a); avoid.add(b); }
      }
      let k0 = 0;
      for (let k = 1; k < r.nodes.length; k++) if (r.s[r.nodeSample[k]] < h.progress - 30) k0 = k;
      // the destination, or (when every way there passes the spot, as on the way into Stazione Centrale) another stop
      const stops = [this.destination, ...(this.mode === 'autopilot' && this.cruise ? [0, 1, 2].map(() => this.nextCruiseStop()) : [])];
      for (const d of stops) {
        const nr = k0 > 0 ? this.plan(r.nodes[k0], d.x, d.y, [r.nodes[k0 - 1], r.nodes[k0]], r.nodes[k0 - 1], avoid) : null;
        if (!nr || nr.nodes.slice(2).some((n) => avoid.has(n))) continue;
        r = nr;
        s = Math.min(r.length - 12, r.s[r.nodeSample[1]]);
        this.lastFail.count = 0;
        if (d !== this.destination) { this.destination = d; this.tripStart = this.clock; }
        this.emit({ type: 'route', route: r });
        break;
      }
      // no way round (a one-way street the spot is on): restart well past it, the spot can spread over 25 m
      if (this.lastFail.count >= 3 && r === h.route) { s = Math.min(r.length - 10, h.progress + 40); skip = true; }
    }
    // restart on a calm stretch: back up (up to 30 m) to where the lane runs straight, never mid-bend
    const straightAt = (q: number) => {
      if (q < 2 || q > r.size - 3) return true;
      const a1 = Math.atan2(r.y[q] - r.y[q - 2], r.x[q] - r.x[q - 2]), a2 = Math.atan2(r.y[q + 2] - r.y[q], r.x[q + 2] - r.x[q]);
      let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      return Math.abs(d) < 0.12;
    };
    let q = Math.max(0, Math.min(r.size - 1, Math.round((s / Math.max(1, r.length)) * (r.size - 1))));
    // (skipping past a spot: forward, never back onto it)
    for (let k = 0; k < 15 && q > 0 && q < r.size - 6 && !(straightAt(q) && straightAt(q + 2) && straightAt(q + 4)); k++) q += skip ? 1 : -1;
    s = r.s[q];
    // restart where the lane is free (further back, then just ahead), instead of towing away the cars around:
    // nothing on the road ever just disappears in view
    const p = { x: 0, y: 0 };
    // (a car parked at the kerb, 3 m from the lane line, is beside the spot, not on it: counted within 8 m, the cars
    // parked along a street kept every spot "taken" and the car waited to be put back for the whole drive)
    const free = (at: number) => {
      r.at(at, p, 0);
      let ok = true;
      this.obstacles.near(p.x, p.y, 10, (b) => {
        if (b.id === h.id) return;
        const d = hyp(b.x - p.x, b.y - p.y);
        if (d < (b.id >= PARKED_IDS && b.id < 16_000_000 ? 2.2 : 8)) ok = false;
      });
      return ok;
    };
    let pick = -1;
    const near = skip ? [0, 8, 16, 24, 32, 45, 60] : [0, -8, -16, -24, -32, -45, -60, -80, -100, 12, 24, 40];
    // a few seconds with nowhere free round the spot (a queue all along it): the rest of the route, ahead and behind
    if (retry && ++this.respawnTries > 4) for (let d = 48; d <= 400; d += 8) near.push(d, -d - 60);
    for (const d of near) { const at = s + d; if (at > 2 && at < r.length - 12 && free(at)) { pick = at; break; } }
    // nowhere free on this stretch: wait a second and look again. Nothing is cleared away in view (the cars round the
    // spot used to be removed)
    if (pick < 0) { this.hold = 1; this.holdAction = () => this.respawn(true); return; }
    this.respawnTries = 0;
    h.start(r, pick);
  }

  private stepHero(dt: number) {
    const h = this.hero;
    if (this.hold > 0) {
      this.hold -= dt;
      if (this.hold <= 0 && this.holdAction) { const f = this.holdAction; this.holdAction = null; f(); }
      // still integrate a coasting stop so the car doesn't freeze mid-roll
      // coming to rest after arriving: keep to the lane and brake firmly (never roll straight off a bend). The car you
      // drive is never taken from you: it drives on with each frame
      if (h.fate === Fate.Arrived && this.mode !== 'drive') {
        const r = h.route, p = { x: 0, y: 0 };
        r.at(Math.min(r.length, h.progress + 4), p, h.idx);
        let a = Math.atan2(p.y - h.y, p.x - h.x) - h.h;
        while (a > Math.PI) a -= 2 * Math.PI;
        while (a < -Math.PI) a += 2 * Math.PI;
        h.car.step(dt, Math.max(-1, Math.min(1, a / 0.45)), -1);
        h.track(dt);
        h.fate = Fate.Arrived;
      }
      return;
    }
    if (!h.route || h.fate !== Fate.Driving) return;
    if (this.mode === 'drive') {
      // the car you drive moves with each frame (main.ts); here it is caught up for any time no frame drove it (a
      // helper stepping the world), then its route, its sensors and its rules are read
      const hand = this.manual;
      hand.catchUp(this.clock, h, this.surface, this.obstacles);
      // (the network riding along and the route see the speeds the network knows: no reverse, nothing past its top)
      const v = h.car.v;
      h.car.v = Math.max(0, Math.min(CAR.vmax, v));
      h.sense(this.surface, this.obstacles);
      h.brain.forward(); // co-pilot opinion, shown but not applied
      h.time += dt;
      h.track(dt);
      h.car.v = v;
      const f0 = h.fate as Fate;
      if (f0 === Fate.OffRoute || f0 === Fate.Stalled || f0 === Fate.RanSignal) h.fate = Fate.Driving; // humans may wander
      // a kerb is a jolt, not a crash: the car's middle off the road is, and its leading end into another car (a car
      // that touched it from the side or behind stays where it is: nothing vanishes, nobody reverses)
      if (h.fate === Fate.Driving && hand.crashed) h.fate = Fate.Crashed;
      // (the line after this branch adds h.v · dt: the driven car's metres are the ones it drove, reversing included)
      this.stats.metres += hand.takeMetres() - h.v * dt;
    } else {
      h.step(dt, this.surface, this.obstacles);
      // a car that touched the network's car from the side or behind stays where it is (it used to be removed, in
      // view); traffic gives way early enough that this is rare
      h.hitBy = 0;
    }
    this.stats.metres += h.v * dt;
    const fate = h.fate as Fate;
    if (fate === Fate.Arrived) {
      this.stats.trips++;
      this.emit({ type: 'arrived', label: this.destination?.label ?? '', seconds: this.clock - this.tripStart, metres: h.route.length });
      if (this.cruise && (this.mode === 'autopilot' || this.mode === 'drive')) {
        // autopilot cruises on, and so does the car you drive: the next stop is planned from the junction ahead while
        // still rolling
        h.fate = Fate.Driving;
        if (!this.goTo(this.nextCruiseStop())) { h.fate = Fate.Arrived; this.hold = 2.6; this.holdAction = () => this.goTo(this.nextCruiseStop()); }
      } else {
        this.hold = 2.6;
        // a new destination after each arrival when you drive yourself
        this.holdAction = () => { if (this.cruise && this.mode !== 'evolve') this.goTo(this.nextCruiseStop()); };
      }
    } else if (fate !== Fate.Driving) {
      this.stats.crashes++;
      // (the car you drive is put back to touching what it hit: its rules say which it was)
      const collision = this.mode === 'drive' ? this.manual.crashed === 'collision' : this.obstacles.overlaps(h.x, h.y, h.h, h.id) || (CRASH_OUTLINE && this.obstacles.outlineOverlapping(h.x, h.y, h.h, h.id) !== 0);
      this.emit({ type: 'crashed', reason: fate === Fate.RanSignal ? 'signal' : fate === Fate.Stalled ? 'stalled' : collision ? 'collision' : 'off-road' });
      this.hold = 1.4;
      this.holdAction = () => this.respawn();
      h.car.v = 0; // (stopped where it crashed: the speed it had stayed on the speedo, and counted as driving)
    }
  }

  // ---------------------------------------------------------------- evolution

  startEvolution(fromScratch: boolean) {
    this.generation = 0;
    this.history = [];
    this.evoTripIndex = 0;
    this.evoArrivedStreak = 0;
    this.evoBest = null;
    const seed = this.pilot;
    this.evoFromTrained = !fromScratch;
    this.population = Array.from({ length: this.evoSize }, (_, i) => {
      const b = fromScratch ? Brain.random(this.rng, 0.7) : i === 0 ? seed.clone() : seed.clone().mutate(this.rng, 0.06, 0.2);
      const a = new Agent(b);
      a.sig = this.signals;
      return a;
    });
    this.newEvoTrip();
    this.launchGeneration();
  }

  private newEvoTrip() {
    const h = this.hero;
    // early trips are short; they grow as the population gets better
    const max = Math.min(1100, 260 + this.evoTripIndex * 140);
    this.evoTrip = randomTrip(this.streets, this.rng, this.names, { min: max * 0.45, max, centerX: h.x, centerY: h.y, radius: 500, bounds: this.bounds })
      ?? randomTrip(this.streets, this.rng, this.names, { min: 150, max: 1200, centerX: h.x, centerY: h.y, radius: 900, bounds: this.bounds });
    this.evoTripIndex++;
    if (this.evoTrip) this.emit({ type: 'route', route: this.evoTrip });
  }

  private launchGeneration() {
    this.generation++;
    this.evoClock = 0;
    // start where the lane is free: between generations traffic can stop on the start of the trip, and a population
    // started inside a car all crashed at once (100 of 100). A start with a queue standing on it gets a new trip:
    // a generation that ends in its first step lets no time pass, so that queue never moved again
    const freeStart = (r: Route) => {
      const p = { x: 0, y: 0 };
      for (const s of [4, 12, 20, 28, 36, 48]) {
        if (s > r.length * 0.5) break;
        r.at(s, p, 0);
        let free = true;
        this.obstacles.near(p.x, p.y, 9, (b) => { if (hyp(b.x - p.x, b.y - p.y) < 7) free = false; });
        if (free) return s;
      }
      return -1;
    };
    let at = freeStart(this.evoTrip!);
    for (let k = 0; k < 6 && at < 0; k++) { this.newEvoTrip(); at = freeStart(this.evoTrip!); }
    const r = this.evoTrip!;
    for (const a of this.population) a.start(r, at >= 0 ? at : Math.min(4, r.length * 0.1));
  }

  get evoTimeLimit() { return this.evoTrip ? this.evoTrip.length / 3 + 35 : 60; }
  get evoAlive() { let n = 0; for (const a of this.population) if (a.alive) n++; return n; }
  get evoElapsed() { return this.evoClock; }

  /** Ends the running generation now (button) or when everyone is done. */
  endGeneration() {
    const pop = this.population;
    for (const a of pop) if (a.alive) a.fate = Fate.Stalled;
    const scored = pop.map((a) => ({ a, f: a.fitness() })).sort((p, q) => q.f - p.f);
    const arrived = pop.filter((a) => a.fate === Fate.Arrived).length;
    const best = scored[0];
    this.history.push({ best: Math.max(0, Math.min(1, best.a.progress / this.evoTrip!.length)), arrived });
    if (this.history.length > 120) this.history.shift();
    this.evoBest = best.a.brain.clone();
    this.emit({ type: 'generation', generation: this.generation, best: best.a.progress, arrived });

    const n = pop.length;
    const elite = scored.slice(0, Math.max(2, Math.round(n * 0.05))).map((s) => s.a.brain);
    // from scratch: big steps that shrink; from the trained network: the small steps offline training uses (the
    // from-scratch 0.22 wrecked the trained network within a generation: 98 of 100 arrived, then 98 crashed)
    const sigma = this.evoFromTrained
      ? Math.max(0.03, 0.06 * Math.pow(0.98, this.generation))
      : Math.max(0.05, 0.22 * Math.pow(0.97, this.generation));
    const pick = () => {
      let w = scored[this.rng.int(Math.ceil(n / 2))];
      for (let k = 0; k < 3; k++) { const c = scored[this.rng.int(Math.ceil(n / 2))]; if (c.f > w.f) w = c; }
      return w.a.brain;
    };
    const next: Brain[] = elite.map((b) => b.clone());
    while (next.length < n) {
      const child = this.rng.next() < 0.35 ? Brain.cross(pick(), pick(), this.rng) : pick().clone();
      next.push(child.mutate(this.rng, sigma, 0.2));
    }
    pop.forEach((a, i) => { a.brain = next[i]; });

    // once the best car finishes twice in a row, move on to a new, longer trip
    this.evoArrivedStreak = best.a.fate === Fate.Arrived ? this.evoArrivedStreak + 1 : 0;
    if (this.evoArrivedStreak >= 2) { this.evoArrivedStreak = 0; this.newEvoTrip(); }
    this.launchGeneration();
  }

  private stepEvolution(dt: number) {
    if (!this.evoTrip) return;
    this.evoClock += dt;
    let alive = 0;
    for (const a of this.population) {
      if (!a.alive) continue;
      // population cars are ghosts to each other, but they share the streets with traffic, trams and parked
      // cars, see them with their sensors and crash into them (they used to learn on empty streets)
      a.step(dt, this.surface, this.obstacles);
      a.hitBy = 0;
      if (a.alive) alive++;
    }
    if (alive === 0 || this.evoClock > this.evoTimeLimit) this.endGeneration();
  }

  // ---------------------------------------------------------------- main step

  setMode(m: Mode) {
    if (m === this.mode) return;
    this.mode = m;
    this.hold = 0;
    this.holdAction = null;
    if (m === 'evolve') {
      if (!this.population.length) this.startEvolution(true);
    } else {
      this.hero.brain = this.pilot;
      if (this.hero.fate !== Fate.Driving && this.hero.route) this.respawn();
      if (m === 'autopilot' && this.hero.fate !== Fate.Driving && this.destination) this.goTo(this.destination);
    }
  }

  adopt(b: Brain) {
    this.pilot = b;
    this.hero.brain = b;
  }

  step(dt = STEP) {
    this.clock += dt;
    // the network's car on the lights' detectors, like every other car (Signals.call)
    {
      const h = this.hero;
      if (h.route && h.alive) {
        const front = h.progress + CAR.length / 2, st = h.stops.stopAhead(front);
        if (st && st.kind === StopKind.Signal) this.signals.call(st.ctrl, st.group, st.s - front, h.v);
      }
    }
    this.signals.update(dt);
    const evolve = this.mode === 'evolve';
    // around the network's car, or in Evolve the leading car of the population
    const f = evolve ? this.leader() ?? this.hero : this.hero;
    // what the cars see. In Evolve the population drives among traffic, trams and parked cars but its cars are
    // ghosts to each other (a hundred share one lane): they sense `obstacles`; traffic and trams sense `seen`,
    // which also holds the population, so they give way to it and stop for it as they do for the network's car
    const fill = (o: Obstacles, ghosts: boolean) => {
      o.clear();
      if (!evolve) o.add(this.hero);
      for (const c of this.traffic.cars) if (c.active) o.add(c);
      if (this.parked) this.parked.addNear(o, f.x, f.y, evolve ? 240 : 140);
      if (ghosts) for (const a of this.population) if (a.alive) o.add(a);
    };
    fill(this.obstacles, false);
    if (evolve) fill(this.seen, true);
    const view = evolve ? this.seen : this.obstacles;
    if (this.trams) {
      // the trams' own bodies go in first: a tram then sees the others (added after, no tram ever saw another, and
      // two on one track drove through each other)
      this.trams.addTo(this.obstacles);
      if (evolve) this.trams.addTo(this.seen);
      this.trams.update(dt, f.x, f.y, view);
    }
    if (evolve) {
      // distant traffic at 10 Hz while evolving, as in offline training: it can't reach the cars within the next few
      // seconds, and Max speed gets several times more steps a frame
      this.traffic.lodRadius = 120;
      this.traffic.update(dt, f.x, f.y, view);
      this.stepEvolution(dt);
    } else {
      this.traffic.lodRadius = 0;
      this.traffic.update(dt, f.x, f.y, this.obstacles);
      this.stepHero(dt);
    }
  }
}
