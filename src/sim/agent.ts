// A network-driven car: senses, thinks, acts, and keeps score along its route.
import { Brain } from './brain';
import { CAR, Vehicle, bodyOnRoad } from './vehicle';
import { ON_BOTH } from './surface';
import type { Route } from './route';
import type { Surface } from './surface';
import type { Obstacles } from './obstacles';
import { StopTracker, StopKind, type Signals } from './signals';
import { PARKED_IDS } from './parking';
import { RULES, mustGiveWay } from './rules';
import { hyp } from './fmath';

/** (the road rules) speeding counts only beyond this much over the limit (m/s, 3 km/h) */
const SPEED_TOL = 0.83;
/** the sat-nav's limit input looks this far ahead, braking comfortably (m, m/s²) */
const LIMIT_AHEAD = 50, LIMIT_BRAKE = 2.5;
/** the sat-nav's give-way input looks this far ahead (m) */
const GIVE_AHEAD = 40;

export const RAY_ANGLES = [-75, -45, -20, 0, 20, 45, 75].map((d) => (d * Math.PI) / 180);
export const RAY_LEN = 28;

export const enum Fate { Driving, Arrived, Crashed, Stalled, OffRoute, RanSignal }

/** how far ahead the network is told about a stop line it must respect */
export const STOP_RANGE = 45;

let nextId = 1;
/** A/B switch for the audits: SWIPE=0 counts only a car straight ahead as the network's crash */
const SWIPE = (globalThis as any).process?.env?.SWIPE !== '0';
/** A/B switch: CRASH_OUTLINE=1: the network's car also crashes where its drawn outline overlaps another's (outline.ts),
 *  not only where its two circles touch a body's (they leave a car's corners 0.4 m proud: see the audit, 9.4w) */
export const CRASH_OUTLINE = (globalThis as any).process?.env?.CRASH_OUTLINE === '1';
/** audit switch: NO_CARRAYS=1 holds the car-only rays (inputs 19-25) at their 'no car' value */
const NO_CARRAYS = (globalThis as any).process?.env?.NO_CARRAYS === '1';
const tmp = { x: 0, y: 0 };
/** the car-only rays skip parked cars (see sense) */
const moving = { d: 0, skipFrom: PARKED_IDS, skipTo: PARKED_IDS + 1_000_000 };
const proj = { s: 0, lat: 0, i: 0 };
const lead = { dist: 0, v: 0 };
const pp = { s: 0, lat: 0, i: 0 };
export const LEAD_RANGE = 40;
/** the most lag one standing spell adds (m): see followRef */
const LAG_SPELL = 100;
/** how far the corridor straight ahead is watched for cars (inputs 17-18) */
export const CORRIDOR_RANGE = 30;
/** half width of that corridor (m): two cars overlap below ~1.85 m between centre lines */
const CORRIDOR_HALF = Number((globalThis as any).process?.env?.CORR_W ?? 1.95);
/**
 * Fitness weights the trainer may set. smooth: cost per unit of steering change, weighted by speed
 * (|Δsteer| × v/vmax summed every step), so a network that weaves loses to one that holds its line;
 * full-lock turns at walking pace cost almost nothing. The current champion runs ~85 per km.
 */
export const FITNESS = { smooth: 0, risk: 0, stall: 0, crash: 15, pace: 0, lane: 0.04, far: 0, queueGap: 8, stopGap: 8, lag: 0, pedal: 0, pedalV: 0.3 };
/**
 * The honest sensor set (research/driving/PLAN.md 3.1, stage B), off by default: the app and the default trainer
 * sense exactly as before. honest: fills inputs 27-44 (the network must have 45 inputs, Brain useInputs(45)):
 *   27-31 rear and side lidar rays at -105, -135, 180, +105, +135 degrees (from the car's centre; kerbs, cars, trams);
 *   32-43 every ray's reading 0.3 s earlier (front 0-6, then 27-31): the network works out closing speed itself;
 *   44    the sat-nav's warning of tram tracks on the route ahead (1 on them, falling to 0 at 60 m);
 * and the camera's line of sight for 12-13: a tram between the car and the signal head hides the light, and the
 * inputs keep the state last seen. leadScale: inputs 14-15 (the route radar, no real sensor) scaled down while they
 * fade out. radar: the fallback, 14-15 from a front radar (narrow cone straight ahead) instead.
 * nearTrack: the world's tram-track test (Trams.nearTrack), set where trams exist.
 */
export const SENSORS: { honest: boolean; leadScale: number; radar: '' | 'cone' | 'path'; nearTrack: ((x: number, y: number) => boolean) | null } = { honest: false, leadScale: 1, radar: '', nearTrack: null };
/** radar 'path': an ACC radar as real cars have it - its target is the nearest vehicle on the car's predicted path (the
 *  sat-nav route and lane camera, as predictive ACC does) inside a ±45° field of view; it reports the straight range
 *  and the Doppler closing speed (along the line of sight), not distance along the route, and only with a line of
 *  sight that stays on the road (no seeing round corner blocks). 'cone': the plain fallback,
 *  a ±10° cone straight ahead (it loses cars in bends: weaving 49 -> 82 a km on session 1's cand3) */
const RADAR_FOV = (45 * Math.PI) / 180;
export const REAR_RAY_ANGLES = [-105, -135, 180, 105, 135].map((d) => (d * Math.PI) / 180);
/** steps the earlier readings lag (0.3 s at 30 steps a second) */
const DELAY = 9;
const NRAY = RAY_ANGLES.length + REAR_RAY_ANGLES.length;
const camRay = { d: 0, skipFrom: 0, skipTo: 16_000_000 };
const radarCone = 10 * Math.PI / 180;
/** the route positions (m) where it reaches tram tracks: the start of each stretch near a track */
const trackPoints = new WeakMap<Route, Float32Array>();
function trackEntries(r: Route, near: (x: number, y: number) => boolean) {
  let pts = trackPoints.get(r);
  if (pts) return pts;
  const list: number[] = [], p = { x: 0, y: 0 };
  let was = false;
  for (let s = 0; s <= r.length; s += 2) {
    r.at(s, p, 0);
    const on = near(p.x, p.y);
    if (on && !was) list.push(s);
    was = on;
  }
  pts = Float32Array.from(list);
  trackPoints.set(r, pts);
  return pts;
}
/** pedalV (m/s): throttle/brake change counts (pedalWork, and the trainer's stop-go reversals) only above this speed.
 *  0.3 counts creeping at a line too; training from session 2 uses 2 (research/driving/session1/review.md). */
/**
 * risk: cost per second of driving dangerously close to the car ahead on our path: under 0.7 s of headway,
 * or closing on it with under 1.5 s to impact. stall: cost of a trip that ends stuck or out of time.
 * crash: cost of hitting a car ahead or leaving the road. The app keeps the defaults (no risk/stall cost).
 * pace (m/s): when set, an arrival earns 200 + 400 x (the trip at that average speed / the time it took, at most 1),
 * so every second of a trip counts. The old bonus (600 - 4 per second) was gone after 150 s, which is most trips in
 * traffic: crawling and waiting cost nothing, and training bred a slow, hesitant driver that arrived.
 * lane: cost per metre of driving per metre off the lane line.
 * far: cost per second of standing further back than queueGap (m, bumper to bumper) behind a stopped car, or
 * further than stopGap (m) short of the line at a red light or stop sign. Standing there counts as waiting, not
 * stalling (that stays as it was), so with no cost training never paid for stopping 20 m behind a queue or 12 m
 * short of a light, and the networks learned to: a viewer sees a car stuck in the middle of nowhere.
 * lag: cost per metre the car falls behind a good driver in its place (see Agent.vRef): hanging back, standing far
 * behind a queue, waiting for no reason, crawling on a clear street, not taking a gap all cost.
 * pedal: cost per unit of throttle/brake change while moving (stop-go: pumping between throttle and brake).
 */

export class Agent {
  readonly id = nextId++;
  /** in a tunnel (Obstacles.add sets it): the car senses only what is in a tunnel too */
  under?: boolean;
  lvl?: number;
  readonly car = new Vehicle();
  readonly rays = new Float32Array(RAY_ANGLES.length); // metres to the first hit
  /** metres to the first car (traffic, tram, parked) along each ray, before any kerb; RAY_LEN when none */
  readonly carRays = new Float32Array(RAY_ANGLES.length);
  brain: Brain;
  route!: Route;
  idx = 0;
  progress = 0;
  lateral = 0;
  fate = Fate.Driving;
  time = 0;
  /** seconds without forward progress */
  idle = 0;
  /** accumulated |lateral| × distance, for lane-keeping score */
  laneError = 0;
  /** speed-weighted steering change so far (see FITNESS.smooth) */
  steerWork = 0;
  private lastSteer = 0;
  /** throttle/brake change while moving (see FITNESS.pedal) */
  pedalWork = 0;
  private lastPedal = 0;
  /** seconds spent tailgating or closing fast on the car ahead (see FITNESS.risk) */
  risk = 0;
  private danger = false;
  /** seconds spent (nearly) motionless in a row, whatever the reason */
  still = 0;
  /** id of a car that ran into us from behind/side this step (not our fault) */
  hitBy = 0;
  /** a car sits close ahead: waiting behind it is not stalling */
  blocked = false;
  /** signals / stop signs; null = empty streets */
  sig: Signals | null = null;
  readonly stops = new StopTracker();
  /** distance to a stop line that currently demands stopping (Infinity if none) */
  stopDist = Infinity;
  /** bumper gap to the car ahead on the path (LEAD_RANGE when none) and its speed, from the last sense */
  leadGap = LEAD_RANGE;
  leadV = 0;
  /** seconds stood far back from a stopped car or a stop line (see FITNESS.far) */
  farStand = 0;
  /**
   * The good driver's speed here and now (m/s): how fast a confident, safe driver in this car's place would be going.
   * Full speed on a clear street; a comfortable speed for the coming bends (2.6 m/s2 sideways, braking at 2.5);
   * stopping a metre short of a line that demands it; 1.2 s behind the car ahead and 2.5 m behind a standing one;
   * giving way only to a vehicle that would cross its way within 3 s (oncoming ones too, where its way turns across
   * them). It speeds up as the car can at 85% throttle and slows at once. The car's own speed doesn't set it, so a car
   * that hangs back is told so: lag adds up the metres it falls behind (max(0, vRef - v) a second).
   */
  vRef = 0;
  /** metres fallen behind the good driver this trip (see vRef) */
  lag = 0;
  private spellLag = 0;
  /** the nearest car in the straight corridor ahead (gap, m) and how fast we close on it (m/s), from the last sense */
  corrGap = CORRIDOR_RANGE;
  corrClose = 0;
  /** a vehicle (oncoming ones too, where the way ahead turns across them) reaches the way ahead within 3 s */
  yieldNow = false;
  /** (the road rules) metres driven over the speed limit this trip, beyond SPEED_TOL; right-of-way breaks this trip
   *  (Traffic.onRowBreak, and entering a one-lane road with someone coming the other way on it) */
  overSpeed = 0;
  rowBreaks = 0;
  /** the same over the car's whole life (never reset by start: the app's drive reports) */
  overSpeedAll = 0;
  rowBreaksAll = 0;
  /** the one-lane stretch the car's front was last on (its start, m), to catch entering one */
  private oneLaneAt = -1;
  /** the speed that matters for the limit now (m/s): the lowest of sqrt(limit^2 + 2 a d) over the next 50 m */
  vLimit: number = CAR.vmax;
  /** the next route node the give-way input may look at (a cursor that moves with the car) */
  private gwK = 0;
  /** a right-of-way break by this car (the world passes it on to its viewers) */
  onRowBreak: (() => void) | null = null;
  noteRowBreak() { this.rowBreaks++; this.rowBreaksAll++; this.onRowBreak?.(); }
  private best = 0;

  constructor(brain: Brain) { this.brain = brain; }

  get alive() { return this.fate === Fate.Driving; }
  get x() { return this.car.x; }
  get y() { return this.car.y; }
  get h() { return this.car.h; }
  get v() { return this.car.v; }

  start(route: Route, startAt = Math.min(4, route.length * 0.1)) {
    this.route = route;
    this.idx = route.at(startAt, tmp, 0);
    const a = tmp.x, b = tmp.y;
    route.at(startAt + 3, tmp, this.idx);
    this.car.place(a, b, Math.atan2(tmp.y - b, tmp.x - a));
    this.progress = startAt; this.best = startAt;
    this.fate = Fate.Driving; this.time = 0; this.idle = 0; this.farStand = 0; this.still = 0; this.laneError = 0; this.lateral = 0;
    this.steerWork = 0; this.lastSteer = 0; this.pedalWork = 0; this.lastPedal = 0; this.risk = 0; this.danger = false;
    this.ringN = 0; this.camStop = null; this.camRed = false; this.camHidden = false;
    this.brain.resetState();
    this.vRef = this.car.v; this.lag = 0; this.spellLag = 0;
    this.overSpeed = 0; this.rowBreaks = 0; this.oneLaneAt = -1; this.gwK = 0;
    this.stops.reset(this.sig ? this.sig.stopsFor(route) : [], startAt);
  }

  /** Switches to a new route from where the car is, keeping its pose and speed. */
  retarget(route: Route) {
    this.route = route;
    this.idx = route.nearestSample(this.car.x, this.car.y);
    this.fate = Fate.Driving;
    this.track(0);
    this.fate = Fate.Driving;
    this.best = this.progress;
    this.idle = 0;
    this.oneLaneAt = -1; this.gwK = 0;
    this.stops.reset(this.sig ? this.sig.stopsFor(route) : [], this.progress);
  }

  /** Senses the world and writes network inputs into brain.act[0]. */
  sense(surface: Surface, obstacles: Obstacles | null) {
    const c = this.car;
    const fx = c.x + Math.cos(c.h) * 1.9, fy = c.y + Math.sin(c.h) * 1.9;
    const inp = this.brain.act[0];
    let blocked = false;
    for (let k = 0; k < RAY_ANGLES.length; k++) {
      const a = c.h + RAY_ANGLES[k];
      const dx = Math.cos(a), dy = Math.sin(a);
      let d = surface.ray(fx, fy, dx, dy, RAY_LEN, this.on);
      this.carRays[k] = RAY_LEN;
      if (obstacles) {
        const car = obstacles.ray(fx, fy, dx, dy, d, this.id, moving);
        if (moving.d < d) this.carRays[k] = moving.d;
        if (car < d) { d = car; if (k >= 2 && k <= 4 && car < 9) blocked = true; }
      }
      this.rays[k] = d;
      inp[k] = 1 - d / RAY_LEN;
      // the same ray for traffic and trams only (moving or standing): the one above reports a kerb and a car alike, and the network
      // learned to drive close to kerbs; most of its collisions were with standing cars it had in view 2-3 s before.
      // Parked cars are left out (since 2026-11-29): passing one after another along a kerb they flickered in the
      // side rays, and a network trained on them weaved even on empty streets
      inp[19 + k] = this.carRays[k] < RAY_LEN && !NO_CARRAYS ? 1 - this.carRays[k] / RAY_LEN : 0;
    }
    inp[26] = this.crossing(obstacles);
    this.blocked = blocked;
    const r = this.route;
    inp[7] = c.v / CAR.vmax;
    inp[8] = aim(c, r, this.progress + 5 + c.v * 0.6, this.idx, 1.2);
    inp[9] = aim(c, r, this.progress + 18 + c.v * 2.2, this.idx, 1.5);
    inp[10] = Math.max(-1, Math.min(1, this.lateral / 2.5));
    inp[11] = Math.min(1, (r.length - this.progress) / 60);
    // 0 = nothing to stop for; rises to 1 at a red light or unhonoured stop sign
    this.stopDist = Infinity;
    let camDist = Infinity;
    if (this.sig) {
      const front = this.progress + CAR.length / 2;
      const d = this.stops.demand(this.sig, front, c.v);
      this.stopDist = camDist = d.dist;
      // waiting at a light is not stalling, and neither is the queue in front of it (anywhere the
      // network is told about the line; a wait that never ends is still caught by `still > 90`)
      if (d.dist < STOP_RANGE) this.blocked = true;
      // (honest sensors) the camera must see the signal head: a tram across the line of sight hides it, and the
      // inputs keep the state last seen (the sat-nav keeps the line's distance)
      if (SENSORS.honest && obstacles) {
        const st = this.stops.stopAhead(front);
        if (st && st.kind === StopKind.Signal && st.s - front < STOP_RANGE) {
          r.at(st.s, tmp, this.idx);
          const ex = c.x + Math.cos(c.h) * 0.8, ey = c.y + Math.sin(c.h) * 0.8, L = hyp(tmp.x - ex, tmp.y - ey);
          let hidden = false;
          if (L > 1) { obstacles.ray(ex, ey, (tmp.x - ex) / L, (tmp.y - ey) / L, L, this.id, camRay); hidden = camRay.d < L; }
          if (hidden && this.camStop === st) camDist = this.camRed ? st.s - front : Infinity;
          else { this.camStop = st; this.camRed = d.dist < Infinity && Math.abs(d.dist - (st.s - front)) < 0.5; }
          this.camHidden = hidden && this.camStop === st;
        } else this.camHidden = false;
      }
    }
    inp[12] = camDist < STOP_RANGE ? 1 - Math.max(0, camDist) / STOP_RANGE : 0;
    // deceleration needed to stop at the line (v² / 2d), scaled so 1 ≈ firm braking
    inp[13] = camDist < STOP_RANGE ? Math.min(1.5, (c.v * c.v) / (2 * Math.max(camDist, 0.5)) / 5) : 0;
    // radar: nearest car ahead in our lane and how fast we're closing on it
    // radar along our own route (through bends and across junctions, not just straight ahead):
    // the nearest car on our path, bumper to bumper, and its speed along the path
    lead.dist = LEAD_RANGE; lead.v = 0;
    if (obstacles) {
      obstacles.near(c.x, c.y, LEAD_RANGE + 4, (b) => {
        if (b.id === this.id) return;
        r.project(b.x, b.y, this.idx, pp);
        if (Math.abs(pp.lat) > 1.9) return;
        const gap = pp.s - this.progress - CAR.length;
        if (gap < -1.5 || gap >= lead.dist) return;
        const i = Math.min(r.size - 2, pp.i);
        const ph = Math.atan2(r.y[i + 1] - r.y[i], r.x[i + 1] - r.x[i]);
        lead.dist = Math.max(0, gap); lead.v = b.v * Math.cos(b.h - ph);
      });
    }
    inp[14] = lead.dist < LEAD_RANGE ? 1 - lead.dist / LEAD_RANGE : 0;
    inp[15] = lead.dist < LEAD_RANGE ? Math.max(-1, Math.min(1, (c.v - lead.v) / 8)) : 0;
    if (SENSORS.radar === 'path' && obstacles) {
      let gap = LEAD_RANGE, close = 0;
      const hx = Math.cos(c.h), hy = Math.sin(c.h), vx = hx * c.v, vy = hy * c.v;
      obstacles.near(c.x, c.y, LEAD_RANGE + 4, (b) => {
        if (b.id === this.id) return;
        r.project(b.x, b.y, this.idx, pp);
        if (Math.abs(pp.lat) > 1.9 || pp.s - this.progress < 0) return;
        const dx = b.x - c.x, dy = b.y - c.y, dist = hyp(dx, dy);
        if (Math.abs(Math.atan2(dy * hx - dx * hy, dx * hx + dy * hy)) > RADAR_FOV) return;
        const g = Math.max(0, dist - CAR.length);
        if (g >= gap) return;
        // line of sight: a radar can't see round a corner block (the line may not leave the road on the way)
        if (dist > 3 && surface.ray(c.x, c.y, dx / dist, dy / dist, dist, this.on) < dist - 2.5) return;
        gap = g; close = -(((Math.cos(b.h) * b.v - vx) * dx + (Math.sin(b.h) * b.v - vy) * dy) / Math.max(0.1, dist));
      });
      inp[14] = gap < LEAD_RANGE ? 1 - gap / LEAD_RANGE : 0;
      inp[15] = gap < LEAD_RANGE ? Math.max(-1, Math.min(1, close / 8)) : 0;
    } else if (SENSORS.radar === 'cone' && obstacles) {
      // the fallback (PLAN.md 3.1): a front radar, a narrow cone straight ahead, gap and closing speed along its axis
      let gap = LEAD_RANGE, close = 0;
      const hx = Math.cos(c.h), hy = Math.sin(c.h);
      obstacles.near(c.x + hx * LEAD_RANGE * 0.5, c.y + hy * LEAD_RANGE * 0.5, LEAD_RANGE * 0.5 + 4, (b) => {
        if (b.id === this.id) return;
        const dx = b.x - c.x, dy = b.y - c.y, f = dx * hx + dy * hy;
        if (f <= 0 || Math.abs(Math.atan2(dy * hx - dx * hy, f)) > radarCone) return;
        const g = Math.max(0, f - CAR.length);
        if (g < gap) { gap = g; close = c.v - b.v * Math.cos(b.h - c.h); }
      });
      inp[14] = gap < LEAD_RANGE ? 1 - gap / LEAD_RANGE : 0;
      inp[15] = gap < LEAD_RANGE ? Math.max(-1, Math.min(1, close / 8)) : 0;
    } else if (SENSORS.leadScale !== 1) { inp[14] *= SENSORS.leadScale; inp[15] *= SENSORS.leadScale; }
    // (the road rules) the limit that matters now, from the sat-nav: the good driver keeps to it (refSpeed)
    this.vLimit = CAR.vmax;
    if (RULES && this.route) {
      const r = this.route, front = this.progress + CAR.length / 2;
      for (let q = r.sampleAt(Math.min(r.length, front)); q < r.size && r.s[q] - front <= LIMIT_AHEAD; q++) {
        if (r.vlim[q] >= this.vLimit) continue;
        const d = Math.max(0, r.s[q] - front - 1);
        this.vLimit = Math.min(this.vLimit, Math.sqrt(r.vlim[q] * r.vlim[q] + 2 * LIMIT_BRAKE * d));
      }
    }
    if (SENSORS.honest) this.senseHonest(surface, obstacles, inp);
    // (the road rules, a 47-input network) 45: that limit; 46: give way at the junction ahead (1 at it, 0 at 40 m or none)
    if (inp.length >= 47) {
      inp[45] = this.vLimit / CAR.vmax;
      inp[46] = 0;
      if (RULES && this.sig && this.route) {
        const r = this.route, front = this.progress + CAR.length / 2, y = mustGiveWay(this.sig.st, this.sig, r);
        while (this.gwK < r.nodes.length - 1 && r.s[r.nodeSample[this.gwK]] < front - 2) this.gwK++;
        for (let k = this.gwK; k < r.nodes.length - 1; k++) {
          const d = r.s[r.nodeSample[k]] - front;
          if (d > GIVE_AHEAD) break;
          if (y[k]) { inp[46] = 1 - Math.max(0, d) / GIVE_AHEAD; break; }
        }
      }
    }
    // bend ahead: the braking needed now to take the tightest coming bend at a comfortable cornering
    // speed (v² = 2.6 m/s² × R), like "brake need" for stop lines; 1 ≈ firm braking
    inp[16] = bendNeed(r, this.progress, this.idx, c.v);
    // too close to the car ahead: under 0.7 s of headway, or closing on it with under 1.5 s to impact
    this.danger = false;
    if (lead.dist < LEAD_RANGE && c.v > 2) {
      const closing = c.v - lead.v;
      this.danger = lead.dist < c.v * 0.7 || (closing > 0.5 && lead.dist < closing * 1.5);
    }
    // corridor: the nearest car straight ahead, lined up with our lane or not (one creeping in from a side street,
    // one pulling out, one standing angled in a junction). The lane radar above only sees cars on our lane line.
    let cGap = CORRIDOR_RANGE, cClose = 0;
    if (obstacles) {
      const hx = Math.cos(c.h), hy = Math.sin(c.h);
      obstacles.near(c.x + hx * CORRIDOR_RANGE * 0.5, c.y + hy * CORRIDOR_RANGE * 0.5, CORRIDOR_RANGE * 0.5 + CAR.length + 2, (b) => {
        if (b.id === this.id) return;
        // parked cars never move: in the way only if they stand in my lane (measured across the lane; on a bend
        // the straight corridor ahead runs into the cars parked on the outside of the curve)
        if (b.id >= PARKED_IDS && b.id < PARKED_IDS + 1_000_000) { r.project(b.x, b.y, this.idx, pp); if (Math.abs(pp.lat) > CORRIDOR_HALF) return; }
        const dx = b.x - c.x, dy = b.y - c.y;
        const f = dx * hx + dy * hy, l = dy * hx - dx * hy;
        // in the way only if it would be hit: two cars overlap below ~1.85 m between centre lines (2.25 counted
        // the cars parked along the kerb, at 2.17 m or more from the lane, and the network stopped for them)
        if (f <= 0 || Math.abs(l) > CORRIDOR_HALF) return;
        const along = Math.cos(b.h - c.h);
        if (along < -0.5 && Math.abs(l) > 1.2) return; // oncoming, passing in the other lane
        const gap = Math.max(0, f - CAR.length);
        if (gap < cGap) { cGap = gap; cClose = c.v - b.v * along; }
      });
    }
    this.corrGap = cGap; this.corrClose = cClose;
    inp[17] = cGap < CORRIDOR_RANGE ? 1 - cGap / CORRIDOR_RANGE : 0;
    inp[18] = cGap < CORRIDOR_RANGE ? Math.max(-1, Math.min(1, cClose / 8)) : 0;
    // ... or that corridor car: under 0.6 s away, or under 2 s to impact at the speed we close on it
    if (!this.danger && c.v > 2 && cGap < CORRIDOR_RANGE && (cGap < c.v * 0.6 || (cClose > 1 && cGap < cClose * 2))) this.danger = true;
    // queued behind a car that is itself (nearly) stopped: waiting, not stalling
    if (lead.dist < 30 && lead.v < 1) this.blocked = true;
    this.leadGap = lead.dist; this.leadV = lead.v;
    // waiting for a car in or across the path just ahead (a merge, a crossing, a car pulling out): also waiting.
    // Only a wait that never ends (still > 90 s) counts against the network.
    if (!this.blocked && obstacles && c.v < 1) {
      obstacles.near(c.x, c.y, 16, (b) => {
        if (b.id === this.id || this.blocked) return;
        r.project(b.x, b.y, this.idx, pp);
        const ahead = pp.s - this.progress;
        if (ahead <= 0 || ahead >= 14) return;
        // in my lane, or crossing my path (not an oncoming car passing in the other lane)
        const i = Math.min(r.size - 2, pp.i);
        const cross = Math.abs(Math.cos(b.h - Math.atan2(r.y[i + 1] - r.y[i], r.x[i + 1] - r.x[i])));
        if (Math.abs(pp.lat) < 1.9 || (cross < 0.7 && Math.abs(pp.lat) < 4)) this.blocked = true;
      });
    }
  }

  step(dt: number, surface: Surface, obstacles: Obstacles | null) {
    if (!this.alive) return;
    // the level it is on: a car in a tunnel and the traffic on the street above don't meet
    if (obstacles) obstacles.level = obstacles.underAt ? (this.lvl ?? (this.under ? 1 : 0)) : null;
    this.stepOn(dt, surface, obstacles);
    if (obstacles) obstacles.level = null;
  }

  private stepOn(dt: number, surface: Surface, obstacles: Obstacles | null) {
    this.sense(surface, obstacles);
    const out = this.brain.forward();
    const steer = Math.max(-1, Math.min(1, out[0]));
    this.steerWork += Math.abs(steer - this.lastSteer) * (this.car.v / CAR.vmax);
    this.lastSteer = steer;
    const pedal = Math.max(-1, Math.min(1, out[1]));
    if (this.car.v > FITNESS.pedalV) this.pedalWork += Math.abs(pedal - this.lastPedal);
    this.lastPedal = pedal;
    this.car.step(dt, out[0], out[1]);
    this.followRef(dt);
    const c0v = this.car.v;
    this.time += dt;
    if (this.danger) this.risk += dt;
    if (c0v < 0.3) {
      const line = this.stopDist, queue = this.leadV < 1 ? this.leadGap : Infinity;
      if ((queue < 30 && queue <= line && queue > FITNESS.queueGap) || (line < STOP_RANGE && line < queue && line > FITNESS.stopGap)) this.farStand += dt;
    }
    this.track(dt);
    if (RULES && this.alive) this.rules(dt, obstacles);
    // crossing a stop line while it demands a stop is an incident, like a crash
    if (this.alive && this.sig && this.stops.violated(this.sig, this.progress + CAR.length / 2, this.car.v)) this.fate = Fate.RanSignal;
    if (this.alive && !this.onRoad(surface)) this.fate = Fate.Crashed;
    if (this.alive && obstacles) {
      const other = obstacles.overlapping(this.car.x, this.car.y, this.car.h, this.id) || (CRASH_OUTLINE ? obstacles.outlineOverlapping(this.car.x, this.car.y, this.car.h, this.id) : 0);
      if (other) {
        // only the network's fault if it drove into something ahead of it. Standing (for over a second) while
        // a moving car runs into its nose, one cutting in or crossing, is the other driver's fault; creeping
        // into a standing queue is not
        let ahead = false;
        const fx = Math.cos(this.car.h), fy = Math.sin(this.car.h);
        const standing = this.car.v < 0.05 && this.still > 0.5;
        obstacles.near(this.car.x, this.car.y, 6, (b) => {
          if (b.id === other && (b.x - this.car.x) * fx + (b.y - this.car.y) * fy > 0.8 && !(standing && b.v > 0.05)) ahead = true;
          // ... or drove into something standing, from any side: brushing a stopped car's corner is a crash too
          // (it used to count only straight ahead, and the network learned to scrape past cars waiting at a junction)
          if (b.id === other && SWIPE && this.car.v > 0.5 && b.v < 0.3) ahead = true;
        });
        if (ahead) { this.fate = Fate.Crashed; this.hitBy = 0; } else this.hitBy = other;
      }
    }
  }

  /**
   * Crossing hazard (0..1): a vehicle moving across my way (a car or a tram, not one in my lane or coming the other
   * way) that, held straight on at its speed, comes within 2.5 m of my lane line's next 30 m within 3 s; 1 = right now.
   * Fast crossing trams were in sight of the rays only 0.3 s before they hit.
   */
  /**
   * (the road rules) Speeding: metres over the limit where the car's front is, beyond SPEED_TOL. Entering a one-lane
   * road while a vehicle on it comes the other way is a right-of-way break (it was there first).
   */
  private rules(dt: number, obstacles: Obstacles | null) {
    const r = this.route, q = r.sampleAt(Math.min(r.length, this.progress + CAR.length / 2));
    const over = this.car.v - r.vlim[q] - SPEED_TOL;
    if (over > 0) { this.overSpeed += over * dt; this.overSpeedAll += over * dt; }
    if (!r.oneLane[q]) { this.oneLaneAt = -1; return; }
    let q0 = q;
    while (q0 > 0 && r.oneLane[q0 - 1]) q0--;
    if (this.oneLaneAt === q0) return;
    this.oneLaneAt = q0;
    if (!obstacles) return;
    let q1 = q;
    while (q1 + 1 < r.size && r.oneLane[q1 + 1]) q1++;
    const s1 = r.s[q1], mi = r.sampleAt((r.s[q0] + s1) / 2);
    let met = false;
    obstacles.near(r.x[mi], r.y[mi], (s1 - r.s[q0]) / 2 + 6, (b) => {
      if (met || b.id === this.id || b.id < 1_000_000 || (b.id >= PARKED_IDS && b.id < 16_000_000)) return;
      r.project(b.x, b.y, q0, pp);
      if (Math.abs(pp.lat) > 2.5 || pp.s < this.progress || pp.s > s1 + 2) return;
      const i = Math.min(r.size - 2, pp.i);
      if (Math.cos(b.h - Math.atan2(r.y[i + 1] - r.y[i], r.x[i + 1] - r.x[i])) < -0.3) met = true;
    });
    if (met) this.noteRowBreak();
  }

  /** (honest sensors, SENSORS) inputs 27-44: rear and side lidar, every ray 0.3 s earlier, tram tracks ahead */
  private senseHonest(surface: Surface, obstacles: Obstacles | null, inp: Float32Array) {
    const c = this.car;
    for (let k = 0; k < REAR_RAY_ANGLES.length; k++) {
      const a = c.h + REAR_RAY_ANGLES[k], dx = Math.cos(a), dy = Math.sin(a);
      let d = surface.ray(c.x, c.y, dx, dy, RAY_LEN, this.on);
      if (obstacles) d = Math.min(d, obstacles.ray(c.x, c.y, dx, dy, d, this.id));
      inp[27 + k] = 1 - d / RAY_LEN;
    }
    // the delay line: this step's 12 readings in, the ones from DELAY steps ago out (the oldest kept until it fills)
    const ring = this.ring, at = (this.ringN % (DELAY + 1)) * NRAY;
    for (let k = 0; k < RAY_ANGLES.length; k++) ring[at + k] = inp[k];
    for (let k = 0; k < REAR_RAY_ANGLES.length; k++) ring[at + RAY_ANGLES.length + k] = inp[27 + k];
    const old = (this.ringN >= DELAY ? (this.ringN - DELAY) % (DELAY + 1) : 0) * NRAY;
    for (let k = 0; k < NRAY; k++) inp[32 + k] = ring[old + k];
    this.ringN++;
    // the sat-nav: tram tracks on the route ahead (1 on them, 0 at 60 m or beyond)
    inp[44] = 0;
    if (SENSORS.nearTrack && this.route) {
      if (SENSORS.nearTrack(c.x, c.y)) inp[44] = 1;
      else {
        const pts = trackEntries(this.route, SENSORS.nearTrack);
        for (let i = 0; i < pts.length; i++) {
          const d = pts[i] - this.progress;
          if (d < 0) continue;
          if (d < 60) inp[44] = 1 - d / 60;
          break;
        }
      }
    }
  }
  /** the delay line of the honest sensors: (DELAY + 1) steps of the 12 rays */
  private ring = new Float32Array((DELAY + 1) * NRAY);
  private ringN = 0;
  /** the camera's last view of the next signal (honest sensors): the stop, whether it was red, whether it's hidden now */
  private camStop: unknown = null;
  private camRed = false;
  camHidden = false;

  private crossing(obstacles: Obstacles | null) {
    if (!obstacles) return 0;
    const c = this.car, r = this.route;
    let n = 0;
    for (let d = 0; d <= 30 && this.progress + d <= r.length; d += 2) { r.at(this.progress + d, tmp, this.idx); PX[n] = tmp.x; PY[n] = tmp.y; n++; }
    let worst = 0;
    this.yieldNow = false;
    // where the way ahead has turned off the straight line (a turn across the other lane), oncoming vehicles count
    // for the good driver's giving way (vRef); the network's input stays as it was
    const hx = Math.cos(c.h), hy = Math.sin(c.h);
    for (let i = 0; i < n; i++) TURNED[i] = Math.abs((PY[i] - c.y) * hx - (PX[i] - c.x) * hy) > 2.5 ? 1 : 0;
    obstacles.near(c.x, c.y, 40, (b) => {
      if (b.id === this.id || b.v < 1) return;
      const along = Math.cos(b.h - c.h);
      if (along > 0.85) return; // going my way: the lead and corridor senses cover it
      const oncoming = along < -0.85;
      const vx = Math.cos(b.h) * b.v, vy = Math.sin(b.h) * b.v;
      for (let t = 0.5; t <= 3; t += 0.5) {
        const px = b.x + vx * t, py = b.y + vy * t;
        for (let i = 1; i < n; i++) {
          if (oncoming && !TURNED[i]) continue;
          if ((PX[i] - px) ** 2 + (PY[i] - py) ** 2 < 6.25) {
            this.yieldNow = true;
            if (!oncoming) worst = Math.max(worst, 1 - t / 3.5);
            return;
          }
        }
      }
    });
    return worst;
  }

  /** The good driver's speed for the situation just sensed (see vRef). */
  refSpeed() {
    // (the road rules: within the limit, braking ahead for a lower one)
    let v: number = this.vLimit;
    // the coming bends, braking comfortably to each
    v = Math.min(v, bendLimit(this.route, this.progress, this.idx));
    // a line that demands a stop: a metre short of it
    if (this.stopDist < STOP_RANGE) v = Math.min(v, Math.sqrt(2 * 2.5 * Math.max(0, this.stopDist - 1)));
    // keeping the junction clear: with the car ahead standing in it or just past it, wait at the line
    if (this.sig && this.leadGap < LEAD_RANGE && this.leadV < 1) {
      const line = this.stops.lineAhead(this.progress + CAR.length / 2);
      if (line < 25 && this.leadGap < line + 15) v = Math.min(v, Math.sqrt(2 * 2.5 * Math.max(0, line - 1)));
    }
    // the car ahead on the way, and the nearest in the corridor straight ahead
    if (this.leadGap < LEAD_RANGE) v = Math.min(v, follow(this.leadGap, this.leadV));
    if (this.corrGap < CORRIDOR_RANGE) v = Math.min(v, follow(this.corrGap, this.car.v - this.corrClose));
    // a traffic car or tram straight ahead in the rays (one standing angled in the way)
    for (let k = 2; k <= 4; k++) if (this.carRays[k] < RAY_LEN) v = Math.min(v, Math.sqrt(2 * 3 * Math.max(0, this.carRays[k] - 2.5)));
    // giving way: no faster than now while a vehicle is about to cross
    if (this.yieldNow) v = Math.min(v, this.car.v);
    return Math.max(0, v);
  }

  private followRef(dt: number) {
    const target = this.refSpeed();
    // it speeds up as this car can at 85% throttle, and slows at once
    this.vRef = target <= this.vRef ? target : Math.min(target, this.vRef + 0.85 * 3.2 * (1 - this.vRef / (CAR.vmax + 2)) * dt);
    if (this.vRef <= this.car.v) { if (this.car.v >= 0.3) this.spellLag = 0; return; }
    const add = (this.vRef - this.car.v) * dt;
    // a standing spell counts up to LAG_SPELL m: where the good driver is wrong to go, standing must stay cheaper than
    // a crash (a long wait is still caught as a stall)
    if (this.car.v < 0.3) { if (this.spellLag >= LAG_SPELL) return; this.spellLag += add; } else this.spellLag = 0;
    this.lag += add;
  }

  /** Updates route progress and the end conditions shared by every controller. */
  track(dt: number) {
    const r = this.route;
    this.idx = r.project(this.car.x, this.car.y, this.idx, proj);
    this.progress = proj.s;
    this.lateral = proj.lat;
    this.laneError += Math.abs(proj.lat) * this.car.v * dt;
    if (this.progress > this.best + 0.5) { this.best = this.progress; this.idle = 0; } else if (!this.blocked) this.idle += dt;
    this.still = this.car.v < 0.3 ? this.still + dt : 0;
    if (r.length - this.progress < 9) this.fate = Fate.Arrived;
    else if (Math.abs(proj.lat) > 9) this.fate = Fate.OffRoute;
    else if (this.idle > 6 || this.still > 90) this.fate = Fate.Stalled; // no wait, even in a queue at a light, lasts 90 s
  }

  onRoad(surface: Surface) {
    const c = this.car;
    this.onView.surface = surface; this.onView.on = this.on;
    return bodyOnRoad(this.onView, c.x, c.y, Math.cos(c.h), Math.sin(c.h));
  }

  /** the ground this car reads where it is on its route: the street's, a deck's or both (Route.on) */
  get on() { const r = this.route; return r && r.on ? r.on[Math.min(r.on.length - 1, Math.max(0, this.idx))] : ON_BOTH; }
  /** (the crash test reads the car's own level: a car on a deck is not on the street under it, nor the other way) */
  private onView = { surface: null as Surface | null, on: ON_BOTH, isRoad(x: number, y: number) { return this.surface!.isRoadOn(x, y, this.on); } };

  /** Score used for selection: distance covered, minus sloppy lanes, close calls, crashes and stalls, plus a finishing bonus. */
  fitness() {
    let f = this.best - this.farStand * FITNESS.far - this.laneError * FITNESS.lane - this.steerWork * FITNESS.smooth - this.risk * FITNESS.risk - this.lag * FITNESS.lag - this.pedalWork * FITNESS.pedal;
    if (this.fate === Fate.Arrived) {
      f += FITNESS.pace > 0
        ? 200 + 400 * Math.min(1, this.route.length / FITNESS.pace / Math.max(1, this.time))
        : 200 + Math.max(0, 600 - this.time * 4);
    }
    if (this.fate === Fate.Crashed) f -= FITNESS.crash;
    if (this.fate === Fate.Stalled) f -= FITNESS.stall;
    if (this.fate === Fate.RanSignal) f -= 40;
    return f;
  }
}

const PX = new Float64Array(16), PY = new Float64Array(16), TURNED = new Uint8Array(16);

/** Following speed (m/s) behind a vehicle `gap` m ahead (bumper to bumper) going lv along the way: the speed whose
 *  1.2 s headway plus 2.5 m fits the gap, and no faster than can stop behind it if it stops (3 m/s2). */
function follow(gap: number, lv: number) {
  const l = Math.max(0, lv), room = Math.max(0, gap - 2.5);
  return Math.min(room / 1.2, Math.sqrt(l * l + 2 * 3 * room));
}

/** Deceleration (scaled, 0..1.5) needed to slow from v to each coming bend's safe speed in time. */
function bendNeed(r: Route, s: number, hint: number, v: number) {
  const n = r.size;
  let i = Math.max(2, Math.min(n - 3, hint));
  while (i < n - 3 && r.s[i] < s) i++;
  const reach = Math.min(60, 20 + (v * v) / 3);
  let need = 0;
  for (let q = i; q < n - 2 && r.s[q] - s < reach; q++) {
    // curvature from the circle through samples two apart (≈4 m chords)
    const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (area2 < 1e-4) continue;
    const R = (hyp(bx - ax, by - ay) * hyp(cx - bx, cy - by) * hyp(ax - cx, ay - cy)) / (2 * area2);
    const vs2 = 2.6 * R;
    if (v * v <= vs2) continue;
    const d = Math.max(1, r.s[q] - s - 2);
    need = Math.max(need, (v * v - vs2) / (2 * d));
  }
  return Math.min(1.5, need / 4);
}

/** The highest speed (m/s) from which every bend in the next 60 m can be taken at 2.6 m/s2 sideways, braking at
 *  2.5 m/s2 towards it. */
function bendLimit(r: Route, s: number, hint: number) {
  const n = r.size;
  let i = Math.max(2, Math.min(n - 3, hint));
  while (i < n - 3 && r.s[i] < s) i++;
  let v2 = CAR.vmax * CAR.vmax;
  for (let q = i; q < n - 2 && r.s[q] - s < 60; q++) {
    const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (area2 < 1e-4) continue;
    const R = (hyp(bx - ax, by - ay) * hyp(cx - bx, cy - by) * hyp(ax - cx, ay - cy)) / (2 * area2);
    v2 = Math.min(v2, 2.6 * R + 2 * 2.5 * Math.max(0, r.s[q] - s - 2));
  }
  return Math.sqrt(v2);
}

function aim(c: Vehicle, r: Route, d: number, hint: number, norm: number) {
  r.at(d, tmp, hint);
  let a = Math.atan2(tmp.y - c.y, tmp.x - c.x) - c.h;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return Math.max(-1, Math.min(1, a / norm));
}
