// The car you drive yourself (Drive) in the world: the rigid-body car (src/sim/carPhysics.ts) on the city's ground
// (src/sim/driveGround.ts), stepped at a fixed rate whatever the screen's, and drawn between its last two steps. It
// meets walls, parked cars, traffic and trams as bodies: an impulse and a stop, never a crash and a new start (R puts
// a stuck car back on the road). It writes its pose into the agent's Vehicle, so route, sensors, lights and the speedo
// read it as before. The networks keep their own car (src/sim/vehicle.ts). No DOM.
import { CAR, type Vehicle } from './vehicle';
import { Fate } from './agent';
import { overlapDepth, outlineLength, outlineWidth } from './outline';
import { PARKED_IDS } from './parking';
import { Car, PRESETS, type CarInput, type CarSpec } from './carPhysics';
import { DriveGround, type DeckGround } from './driveGround';
import { LEVEL, LOW_DECK } from './decks';
import type { PolySet } from './surface';

/** the fixed step (s) */
export const DRIVE_STEP = 1 / 240;
/** a wall query: the distance from (x, y) to the nearest wall (negative inside a building) and the way out of it, for
 *  a car standing on a road `z` m up (a deck's: what stands under it is not in its way) */
export type Walls = (x: number, y: number, out: { d: number; nx: number; ny: number }, z?: number) => void;
/** the houses' walls near a point: each wall segment (ax, ay)-(bx, by) within about r of (x, y), once, with its unit
 *  normal out of its house (src/city/placement.ts Footprints.segmentsNear), and a deck's railings, fascia and banks
 *  (src/city/decks.ts DeckSolids), standing at the height of a car on a road `z` m up */
export type WallSegments = (x: number, y: number, r: number, fn: (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => void, z?: number) => void;
/** the posts near a point (lamp posts, poles, tree trunks, bollards): each a circle (x, y, radius) standing from height
 *  `pz` for `ph` metres; `mass` (kg) for one the car knocks over (a bin, a bollard, a sign), 0 for one it stops on;
 *  `id` its number. src/sim/drivePosts.ts */
export type Posts = (x: number, y: number, r: number, fn: (px: number, py: number, pr: number, pz: number, ph: number, kind: number, mass?: number, id?: number) => void) => void;

/** what a contact was with */
export type ContactKind = 'wall' | 'car' | 'parked' | 'tram' | 'post' | 'ground' | 'sill' | 'parapet' | '';
/**
 * What the car met in a frame, for the sound, the camera and the effects: never read back by the physics, so with
 * every effect off the car drives the same.
 */
export interface DriveEvents {
  /** the hardest new hit: how fast the body went into it (m/s), where, the normal out of what it hit, what it was */
  impact: number; ix: number; iy: number; iz: number; inx: number; iny: number; inz: number; impactKind: ContactKind;
  /** the hardest scrape: the slide along it (m/s) and how hard the body pressed (N), where, its normal, what it was */
  scrape: number; scrapeForce: number; sx: number; sy: number; sz: number; snx: number; sny: number; scrapeKind: ContactKind;
  /** a tyre struck a kerb's edge: how fast it went into it (m/s), where */
  kerb: number; kx: number; ky: number; kz: number;
  /** the posts knocked over this frame: per post (8 numbers) its id, where it was met (x, y, z), the speed it was flung
   *  at (vx, vy), how fast the body went into it (m/s) and its kind (src/sim/drivePosts.ts POST_KINDS) */
  knocks: number[];
}

/** the body's sills over the ground at rest (m), and its roof's height at the full-size Outlaw's (scaled with the car) */
const BODY_UNDER = 0.19, BODY_ROOF = 1.42;
/** how far an upright car's sill corner may go below the ground's top before the body meets it (m) */
const BODY_GIVE = 0.06;
/** contacts: the depth left in (m), and the share of the rest pushed out each step (as a pseudo-speed) */
const SLOP = 0.004, BETA = 0.3;
/** past these the car is lost (HandDrive.lost): speed (m/s; its top is under 60), spin (rad/s), its centre above or
 *  under the ground (m), and seconds on its roof or side */
const LOST_SPEED = 90, LOST_SPIN = 20, LOST_HIGH = 15, LOST_LOW = 3, LOST_ROOF = 2;
/** the ground under a point: its height and a kerb's push (DriveGround, or flat) */
type Ground = { wheel(x: number, y: number, fx: number, fy: number, r: number, w: number, out: { h: number; nx: number; ny: number }): void };

/** a car the driven car shoves, a parked one or one in the traffic: where it is and how it moves while it moves, its
 *  mass and yaw inertia, and its body in the obstacle field */
interface Shove { id: number; body: { x: number; y: number; h: number; v: number }; x: number; y: number; h: number; vx: number; vy: number; w: number; m: number; I: number; parked: boolean }
/** a car's mass (kg) and yaw inertia (kg m2) as shoved: a small family car, 4.3 by 1.8 m */
const SHOVE_M = 1250, SHOVE_I = (1250 * (4.3 * 4.3 + 1.8 * 1.8)) / 12;
/** a parked car shoved: its tyres, its handbrake on and in gear, slow it (m/s2) and stop its turn (rad/s2) */
const SHOVE_DECEL = 6.5, SHOVE_SPIN = 6;

class Contact {
  kind: ContactKind = '';
  x = 0; y = 0; z = 0; nx = 0; ny = 0; nz = 0; depth = 0; ovx = 0; ovy = 0;
  rx = 0; ry = 0; rz = 0; kn = 0; k1 = 0; k2 = 0;
  t1x = 0; t1y = 0; t1z = 0; t2x = 0; t2y = 0; t2z = 0;
  e = 0; mu = 0; target = 0; bias = 0; vn0 = 0; slide = 0;
  pn = 0; p1 = 0; p2 = 0; pb = 0;
  /** the most it can push back (N s): a post the car knocks over gives way past it; its id */
  cap = Infinity; id = -1; pk = -1;
  /** a car it shoves (null: what it met does not move), and the contact from that car's middle */
  ob: Shove | null = null; orx = 0; ory = 0;
}

/** is (x, y) inside the box at (bx, by) along (ux, uy), half length hl and half width hw? */
const inBox = (x: number, y: number, bx: number, by: number, ux: number, uy: number, hl: number, hw: number) => {
  const dx = x - bx, dy = y - by;
  return Math.abs(dx * ux + dy * uy) < hl && Math.abs(-dx * uy + dy * ux) < hw;
};

interface Others {
  level: number | null;
  underAt: ((x: number, y: number) => boolean) | null;
  near(x: number, y: number, r: number, fn: (b: { id: number; x: number; y: number; h: number; v: number; module?: { x: number; y: number; h: number }; moduleLen?: number }) => void): void;
}
interface Driven { readonly car: Vehicle; readonly id: number; readonly on: number; readonly fate: Fate; under?: boolean; lvl?: number; readonly route?: { zAt(s: number): number; length: number } | null; readonly progress?: number }
interface Road { isRoadOn(x: number, y: number, on: number): boolean; isRoad(x: number, y: number): boolean; isUnder(x: number, y: number): boolean; isDeck(x: number, y: number): boolean }

/** a body point of the drawn car's outline (corners, sides' middles, nose and tail), in its frame from its middle */
const OUTLINE: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0], [0.5, 1], [0.5, -1], [-0.5, 1], [-0.5, -1]];

export class HandDrive {
  car = new Car(PRESETS[0]);
  /** the preset in use (PRESETS), or -1 once the tune panel has changed it */
  preset = 0;
  readonly input: CarInput = { steer: 0, gas: 0, brake: 0, handbrake: false, held: false, keys: true };
  /** the world time it has been driven up to */
  clock = 0;
  /** the ground: built from the map's asphalt on entering Drive (`useGround`) */
  ground: DriveGround | null = null;
  walls: Walls | null = null;
  /** the hits this frame, strongest (m/s into it), and the body's hardest jolt on its springs (m/s2 past 1 g's
   *  wobble, a tenth), for the sound and the camera */
  hit = 0; jolt = 0;
  /** last two steps' poses, for drawing between them: position of the drawn car's origin (world) and orientation */
  readonly prev = new Float64Array(7); readonly cur = new Float64Array(7);
  /** how far into the next step the frame is drawn (0..1) */
  alpha = 1;
  private acc = 0;
  private wx = NaN; private wy = NaN; private wh = NaN;
  private metres = 0;
  private tmp = { d: 0, nx: 0, ny: 0 };
  private v3 = { x: 0, y: 0, z: 0 };

  /** The ground from the map's street asphalt (the road raster keeps real kerbs only) and its decks (null: the road's
   *  height along the route, as before), and the walls' query. */
  useGround(asphalt: PolySet, road: Road, walls: Walls | null, segs: WallSegments | null = null, posts: Posts | null = null, decks: DeckGround | null = null) {
    this.ground ??= new DriveGround(asphalt, (x, y) => road.isRoad(x, y) && !road.isUnder(x, y));
    this.ground.decks = decks;
    this.walls = walls; this.segs = segs; this.posts = posts;
    this.gone.clear();
  }

  /** Takes a spec (PRESETS or the tune panel's). */
  setSpec(spec: CarSpec, preset = -1) { this.car.setSpec(spec); this.preset = preset; }

  /** Takes the agent's car as it is (entering Drive, a new start), standing on its road. */
  take(a: Driven, clock: number) {
    const c = a.car, z = this.baseZ(a);
    // (the road it stands on: its route's height there, a deck's where the network's car was up on one)
    if (this.ground) this.ground.level = z;
    const h = c.h, ox = c.x, oy = c.y;
    // (the agent's car stands at the drawn car's origin: the centre of mass is cgx along and cgz up from it)
    this.car.place(ox + Math.cos(h) * this.car.cgx, oy + Math.sin(h) * this.car.cgx, h, z, Math.max(-5, Math.min(40, c.v)));
    this.seat(a);
    this.clock = clock; this.acc = 0;
    this.snap(this.cur); this.prev.set(this.cur); this.alpha = 1;
    this.wx = c.x; this.wy = c.y; this.wh = c.h;
    this.lost = null; this.lostT = 0; this.roofT = 0; this.keep(z);
  }

  /**
   * Why the car has to be set back on the street, or null while it drives: its numbers went bad ('state'), it went
   * absurdly fast ('speed'), high or under the ground ('height'), or spun ('spin'), or it has lain on its roof or side
   * for two seconds ('roof'). Until then nothing of it reaches the world: it stands where it was last sound, at rest,
   * and the page fades and sets it on the nearest lane (src/main.ts); if nothing has within a second, it is stood on
   * its wheels where it last was sound.
   */
  lost: 'state' | 'speed' | 'height' | 'spin' | 'roof' | null = null;
  private lostT = 0; private roofT = 0;
  /** where it was last sound: its centre's x and y, its heading and the ground's height under it */
  private good = new Float64Array(4);
  private keep(z: number) { const k = this.car, g = this.good; g[0] = k.px; g[1] = k.py; g[2] = k.heading; g[3] = z; }
  /** back where it was last sound, standing on its wheels, still */
  private restore() {
    const g = this.good;
    this.car.place(g[0], g[1], g[2], g[3], 0);
    this.snap(this.cur); this.prev.set(this.cur); this.alpha = 1; this.acc = 0;
  }
  /** Something threw while it drove (the page catches it): set aside, as if its numbers had gone bad. */
  fail() { this.lost = 'state'; this.lostT = 0; this.restore(); }
  /** after a step: is the car still a car on the ground? (null: yes; else why not) */
  private check(ground: Ground): HandDrive['lost'] {
    const k = this.car;
    if (!Number.isFinite(k.px + k.py + k.pz + k.vx + k.vy + k.vz + k.wx + k.wy + k.wz + k.qw + k.qx + k.qy + k.qz + k.steer)) return 'state';
    if (k.vx * k.vx + k.vy * k.vy + k.vz * k.vz > LOST_SPEED * LOST_SPEED) return 'speed';
    if (k.wx * k.wx + k.wy * k.wy + k.wz * k.wz > LOST_SPIN * LOST_SPIN) return 'spin';
    ground.wheel(k.px, k.py, 1, 0, 0.01, 0.01, this.gh);
    const up = k.pz - this.gh.h;
    if (!(up < LOST_HIGH && up > -LOST_LOW)) return 'height';
    if (k.R[8] < 0.5) { this.roofT += DRIVE_STEP; if (this.roofT > LOST_ROOF) return 'roof'; } else this.roofT = 0;
    // (sound, on its wheels and near the ground: kept every eighth of a second)
    if ((this.steps & 31) === 0 && k.R[8] > 0.85 && up < 1.5) this.keep(this.gh.h);
    return null;
  }

  /** steps taken since the page began, and a review helper's hook run before each (null: none) */
  steps = 0;
  stepHook: ((t: number) => void) | null = null;

  /** After the car was set down by hand (a review helper): no jump drawn from where it stood, and the agent's car
   *  moved with it (so the next frame does not take it back from the agent) */
  settle(a: Driven) {
    if (this.car.R[8] > 0.8) this.seat(a);
    this.snap(this.cur); this.prev.set(this.cur); this.alpha = 1; this.acc = 0;
    this.write(a.car); this.wx = a.car.x; this.wy = a.car.y; this.wh = a.car.h;
    this.lost = null; this.lostT = 0; this.roofT = 0;
    this.keep(this.car.R[8] > 0.85 ? this.car.pz - this.car.cgz : this.good[3]);
  }

  /** a car set down (a start, a review helper): laid on the ground's own shape under its wheels (Car.seat) */
  private seat(a: Driven) {
    const g = this.ground;
    if (!g) return;
    this.road(a, g);
    const out = this.gh, k = this.car, fx = Math.cos(k.heading), fy = Math.sin(k.heading);
    k.seat((x, y, r, w) => { g.wheel(x, y, fx, fy, r, w, out); return out.h; });
  }

  /** the road's height under the agent (a deck, a ramp) */
  private baseZ(a: Driven) { const r = a.route; return r && a.progress !== undefined ? r.zAt(Math.max(0, Math.min(r.length, a.progress))) : 0; }
  /** The ground's road under the car: with the decks known, the street's (a tunnel's along the route) and a deck's
   *  wherever the car is on one, its route's or not; without, the route's height and no kerbs on a deck, as before. */
  private road(a: Driven, g: DriveGround) {
    if (g.decks) { g.base = a.under ? this.baseZ(a) : 0; g.flat = !!a.under; return; }
    g.base = this.baseZ(a); g.flat = !!a.under || (a.lvl ?? 0) >= 3;
  }
  /** the level the car you drive meets others on (src/sim/decks.ts LEVEL): with the decks known, by where it is */
  private levelOf(a: Driven) {
    const g = this.ground;
    if (!g?.decks || a.under) return a.lvl ?? (a.under ? 1 : 0);
    const h = g.deckAt(this.car.px, this.car.py);
    return h < 0 ? LEVEL.street : h >= LOW_DECK ? LEVEL.deck : LEVEL.ramp;
  }

  /** Drives `dt` seconds (with the frame) in fixed steps, and writes the car back into the agent's. */
  drive(dt: number, a: Driven, road: Road, others: Others) {
    const c = a.car;
    if (c.x !== this.wx || c.y !== this.wy || c.h !== this.wh) this.take(a, this.clock);
    // (it drives on through an arrival: the next stop is planned while it rolls)
    if ((a.fate !== Fate.Driving && a.fate !== Fate.Arrived) || !(dt > 0)) return;
    if (this.lost) {
      // (set aside: the page is setting it back on the street; if nothing has within a second, it stands up here)
      this.lostT += Math.min(dt, 0.25);
      if (this.lostT < 1) return;
      this.restore(); this.lost = null; this.roofT = 0;
      this.write(c); this.wx = c.x; this.wy = c.y; this.wh = c.h;
      return;
    }
    const g = this.ground;
    if (g) this.road(a, g);
    this.hit = 0; this.jolt = 0;
    this.clearEvents();
    this.acc += Math.min(dt, 0.25);
    const ground = g ?? FLAT;
    while (this.acc >= DRIVE_STEP) {
      this.prev.set(this.cur);
      // (a review helper may set the inputs step by step, by the car's own clock: src/main.ts drivePlay `simKeys`)
      this.stepHook?.(this.steps * DRIVE_STEP);
      this.steps++;
      const x0 = this.car.px, y0 = this.car.py;
      // (the road it stands on now: the deck's top where it is up on one)
      if (g?.decks) g.level = g.roadAt(x0, y0);
      this.car.step(DRIVE_STEP, this.input, ground);
      this.jolt = Math.max(this.jolt, Math.max(0, Math.abs(this.car.az) - 2.5) * 0.1);
      this.kerbs();
      this.collide(a, road, others);
      if (this.shoved.size) this.moveShoved(DRIVE_STEP, others);
      const lost = this.check(ground);
      if (lost) { this.lost = lost; this.lostT = 0; this.restore(); break; }
      this.metres += Math.hypot(this.car.px - x0, this.car.py - y0);
      this.snap(this.cur);
      this.acc -= DRIVE_STEP;
    }
    this.alpha = this.lost ? 1 : this.acc / DRIVE_STEP;
    this.write(c);
    this.wx = c.x; this.wy = c.y; this.wh = c.h;
  }

  /** World's step: drives the time no frame has (none while frames run), to `clock`. */
  catchUp(clock: number, a: Driven, road: Road, others: Others) {
    if (clock > this.clock + 1e-9) this.drive(clock - this.clock, a, road, others);
    this.clock = Math.max(this.clock, clock);
  }

  /** metres driven (forwards and backwards) since the last call */
  takeMetres() { const d = this.metres; this.metres = 0; return d; }

  /** the drawn car's origin (on the ground under its middle at rest) and the orientation, into p (7 numbers) */
  private snap(p: Float64Array) {
    const k = this.car, R = k.R;
    p[0] = k.px - (R[0] * k.cgx + R[2] * k.cgz); p[1] = k.py - (R[3] * k.cgx + R[5] * k.cgz); p[2] = k.pz - (R[6] * k.cgx + R[8] * k.cgz);
    p[3] = k.qw; p[4] = k.qx; p[5] = k.qy; p[6] = k.qz;
  }

  /** the pose into the agent's car: the drawn car's origin, its heading and speed, the wheel, the pedals */
  private write(c: Vehicle) {
    const k = this.car, p = this.cur;
    c.x = c.px = p[0]; c.y = c.py = p[1]; c.h = c.ph = k.heading;
    c.v = k.forward; c.wheel = k.steer; c.odo = k.wheels[2].angle * k.wheels[2].r;
    c.steerCmd = this.input.steer; c.throttle = k.reversing ? -this.input.brake : this.input.gas - this.input.brake;
  }

  // ------------------------------------------------------------------ contacts
  //
  // Each fixed step after the car has moved: every place its body is in something (a house's wall or corner, a parked
  // car, a car of the traffic, a tram, a post, the ground under its sills or roof) is gathered as a contact point with
  // a normal out of what was hit and a depth. Then the contacts are solved together, a few passes over all of them:
  // the speed into each is taken out (and a little given back on a hard hit: crumpling cars bounce little), the slide
  // along each is held back by friction up to mu times that push, and the depth is pushed out by a pseudo-speed of its
  // own that moves and turns the body but never adds to its speed (so being pushed out of a wall never throws the car).
  // Hits act at the height of the centre of mass: a hit turns the car about its upright axis and never rolls it.

  /** the contacts this step (a pool) and how many */
  private cs: Contact[] = Array.from({ length: 64 }, () => new Contact());
  private nc = 0;
  /** the houses' wall segments and the posts (lamps, poles, tree trunks) near the car: set with the ground */
  segs: WallSegments | null = null;
  posts: Posts | null = null;
  /** what the car met this frame, for the sound, the camera and the effects (never read back by the physics) */
  readonly events: DriveEvents = { impact: 0, ix: 0, iy: 0, iz: 0, inx: 0, iny: 0, inz: 0, impactKind: '', scrape: 0, scrapeForce: 0, sx: 0, sy: 0, sz: 0, snx: 0, sny: 0, scrapeKind: '', kerb: 0, kx: 0, ky: 0, kz: 0, knocks: [] };
  /** each wheel on a kerb's edge last step */
  private onKerb = [false, false, false, false];

  /** forgets what was met: each frame's driving starts afresh, and the page clears them once it has heard and shown them
   *  (a paused frame drives nothing and must not show them again) */
  clearEvents() {
    const ev = this.events;
    ev.impact = 0; ev.scrape = 0; ev.scrapeForce = 0; ev.kerb = 0; ev.impactKind = ''; ev.scrapeKind = ''; ev.knocks.length = 0;
  }

  private add(kind: ContactKind, x: number, y: number, z: number, nx: number, ny: number, nz: number, depth: number, ovx: number, ovy: number) {
    if (this.nc >= this.cs.length || !(depth > 0)) return;
    const c = this.cs[this.nc++];
    c.kind = kind; c.x = x; c.y = y; c.z = z; c.nx = nx; c.ny = ny; c.nz = nz; c.depth = Math.min(depth, 0.5); c.ovx = ovx; c.ovy = ovy;
    c.cap = Infinity; c.id = -1; c.pk = -1; c.ob = null;
  }
  /** the posts knocked over since the posts were set (never met again) */
  private gone = new Set<number>();

  /** walls, parked cars, traffic, trams, posts and the ground under the body: gathered, then solved */
  private collide(a: Driven, road: Road, others: Others) {
    const k = this.car, R = k.R, { bodyL, bodyW, bodyX } = k.spec;
    const hx = R[0], hy = R[3], hl0 = Math.hypot(hx, hy) || 1, fx = hx / hl0, fy = hy / hl0;
    const hl = bodyL / 2, hw = bodyW / 2;
    // the body's middle (world), its corners, and the height hits act at (the centre of mass's)
    const ox = k.px + fx * (bodyX - k.cgx), oy = k.py + fy * (bodyX - k.cgx), cz = k.pz;
    const C = this.corners(ox, oy, fx, fy, hl, hw, 0);
    this.nc = 0;
    // ---- the houses: each wall segment near as a solid's face (one-sided: the house behind it), corners included, at
    // the height of the road the car is on (a deck's railings with them)
    const z = this.ground?.decks ? this.ground.level : 0;
    if (this.segs) this.segs(ox, oy, hl + 0.8, (ax, ay, bx, by, nx, ny) => this.wall(C, ox, oy, fx, fy, hl, hw, cz, ax, ay, bx, by, nx, ny), z);
    // (the middle of the body in a house, as after a jump: out of it the shortest way)
    if (this.walls) {
      const t = this.tmp;
      this.walls(ox, oy, t, z);
      if (t.d < -0.3 && (t.nx || t.ny)) this.add('wall', ox, oy, cz, t.nx, t.ny, 0, -t.d, 0, 0);
    }
    // ---- the edge of a tunnel's road, or a deck's where the decks' own railings are not known: a parapet (the
    // street's kerbs are the ground's)
    const lvl = this.levelOf(a);
    if (a.under || (!this.ground?.decks && (a.lvl ?? 0) >= 3)) {
      for (const [l, w] of OUTLINE) {
        const px = ox + fx * hl * l - fy * hw * w, py = oy + fy * hl * l + fx * hw * w;
        if (road.isRoadOn(px, py, a.on)) continue;
        const nx = ox - px, ny = oy - py, nl = Math.hypot(nx, ny) || 1;
        this.add('parapet', px, py, cz, nx / nl, ny / nl, 0, 0.02, 0, 0);
      }
    }
    // ---- other bodies: the two boxes' least axis of separation, and every corner of either inside the other
    others.level = others.underAt ? lvl : null;
    this.others!.clear();
    others.near(ox, oy, 8, (b) => {
      if (b.id === a.id) return;
      this.others!.set(b.id, b as { x: number; y: number; h: number; v: number });
      const bx = b.module?.x ?? b.x, by = b.module?.y ?? b.y, bh = b.module?.h ?? b.h;
      const bl = b.moduleLen ?? outlineLength(b.id), bw = outlineWidth(b.id);
      if (overlapDepth(ox, oy, Math.atan2(fy, fx), bodyL, bodyW, bx, by, bh, bl, bw) <= 0) return;
      this.box(C, ox, oy, fx, fy, hl, hw, cz, b.id, bx, by, bh, bl, bw, Math.cos(b.h) * b.v, Math.sin(b.h) * b.v);
    });
    others.level = null;
    // ---- posts: a circle against the box
    // (only what stands where the body is: a car on a bridge's deck passes over the trees and poles under it)
    if (this.posts) this.posts(ox, oy, hl + 1, (px, py, pr, pz, ph, kind, mass = 0, id = -1) => {
      if (pz < cz + 1 && pz + ph > cz - 0.6 && !(mass > 0 && this.gone.has(id))) this.post(ox, oy, fx, fy, hl, hw, cz, px, py, pr, mass, id, kind);
    });
    // ---- the ground under the body's sills and over its roof (a car on its side, or bottoming out on a kerb)
    this.body(fx, fy);
    this.solve();
  }

  /** a house's wall segment against the body's box (C: its corners), the normal (nx, ny) out of the house */
  private wall(C: Float64Array, ox: number, oy: number, fx: number, fy: number, hl: number, hw: number, cz: number, ax: number, ay: number, bx: number, by: number, nx: number, ny: number) {
    // (one-sided: the body's middle stands in front of the wall's line, never behind it in the house)
    const off = (ox - ax) * nx + (oy - ay) * ny;
    if (off < -0.15) return;
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    // along the wall's normal: how far the body reaches behind its line
    const rn = hl * Math.abs(fx * nx + fy * ny) + hw * Math.abs(-fy * nx + fx * ny), dn = rn - off;
    if (dn <= 0) return;
    // along the wall: the body must reach between its ends
    const cu = (ox - ax) * ux + (oy - ay) * uy, ru = hl * Math.abs(fx * ux + fy * uy) + hw * Math.abs(-fy * ux + fx * uy);
    if (cu + ru <= 0 || cu - ru >= L) return;
    // along the body's own axes: the segment must reach into the box; the least push that frees it
    let best = dn, dx = nx, dy = ny, endX = 0, endY = 0;
    for (let ax2 = 0; ax2 < 2; ax2++) {
      const ex = ax2 ? -fy : fx, ey = ax2 ? fx : fy, half = ax2 ? hw : hl;
      const pa = (ax - ox) * ex + (ay - oy) * ey, pb = (bx - ox) * ex + (by - oy) * ey;
      const lo = Math.min(pa, pb), hi = Math.max(pa, pb);
      if (hi <= -half || lo >= half) return;
      // (moving the box along +e clears it by hi + half; along -e by half - lo)
      const up = hi + half, dn2 = half - lo;
      const t = Math.min(up, dn2), s = up < dn2 ? 1 : -1;
      // (never a push into the house)
      if (t < best && (s * ex * nx + s * ey * ny) > -0.2) {
        best = t; dx = s * ex; dy = s * ey;
        const deepA = s > 0 ? pa >= pb : pa <= pb;
        endX = deepA ? ax : bx; endY = deepA ? ay : by;
      }
    }
    if (dx === nx && dy === ny) {
      // the face: every corner of the body behind the wall's line and between its ends
      const n0 = this.nc;
      for (let i = 0; i < 8; i += 2) {
        const qx = C[i] - ax, qy = C[i + 1] - ay, d = -(qx * nx + qy * ny), u = qx * ux + qy * uy;
        if (d > 0 && u > -0.05 && u < L + 0.05) this.add('wall', C[i], C[i + 1], cz, nx, ny, 0, d, 0, 0);
      }
      if (this.nc > n0) return;
      // (the box's side crosses the segment's end: the end is the contact)
      const ea = (ax - ox) * nx + (ay - oy) * ny, eb = (bx - ox) * nx + (by - oy) * ny;
      endX = ea < eb ? ax : bx; endY = ea < eb ? ay : by;
      this.add('wall', endX, endY, cz, nx, ny, 0, dn, 0, 0);
      return;
    }
    // a corner of the house in the body's side, nose or tail: pushed off it along the body's axis
    this.add('wall', endX, endY, cz, dx, dy, 0, best, 0, 0);
  }

  /** another body's box (b) against ours (C: our corners), moving at (ovx, ovy) */
  private box(C: Float64Array, ox: number, oy: number, fx: number, fy: number, hl: number, hw: number, cz: number, id: number, bx: number, by: number, bh: number, bl: number, bw: number, ovx: number, ovy: number) {
    const n = this.sat(ox, oy, fx, fy, bx, by, bh, bl, bw);
    if (!n) return;
    const kind: ContactKind = id >= 16_000_000 ? 'tram' : id >= 8_000_000 ? 'parked' : 'car';
    const ux = Math.cos(bh), uy = Math.sin(bh), B = this.corners(bx, by, ux, uy, bl / 2, bw / 2, 1);
    // along n (from the other toward us): the other's far side and our near side
    let b1 = -Infinity, a0 = Infinity;
    for (let i = 0; i < 8; i += 2) { b1 = Math.max(b1, B[i] * n.nx + B[i + 1] * n.ny); a0 = Math.min(a0, C[i] * n.nx + C[i + 1] * n.ny); }
    const n0 = this.nc;
    for (let i = 0; i < 8; i += 2) {
      // our corners in the other, the other's corners in us
      if (inBox(C[i], C[i + 1], bx, by, ux, uy, bl / 2 + 0.02, bw / 2 + 0.02)) this.add(kind, C[i], C[i + 1], cz, n.nx, n.ny, 0, b1 - (C[i] * n.nx + C[i + 1] * n.ny), ovx, ovy);
      if (inBox(B[i], B[i + 1], ox, oy, fx, fy, hl + 0.02, hw + 0.02)) this.add(kind, B[i], B[i + 1], cz, n.nx, n.ny, 0, (B[i] * n.nx + B[i + 1] * n.ny) - a0, ovx, ovy);
    }
    if (this.nc === n0) this.add(kind, n.px, n.py, cz, n.nx, n.ny, 0, n.depth, ovx, ovy);
    // (a parked car or one in the traffic gives: it is shoved, its mass in the contact; a tram is too heavy to)
    if (kind !== 'tram' && this.nc > n0 && this.others) {
      const ob = this.shoveOf(id, kind === 'parked');
      if (ob) for (let i = n0; i < this.nc; i++) { const c = this.cs[i]; c.ob = ob; c.orx = c.x - ob.x; c.ory = c.y - ob.y; }
    }
  }

  /** the cars being shoved (by their id), and the body each stands for in the obstacle field this step */
  private shoved = new Map<number, Shove>();
  private others: Map<number, { x: number; y: number; h: number; v: number }> | null = new Map();
  /** a car met this step as one that can be shoved: as it moves now (a parked car at rest, one in the traffic at its
   *  speed along its way) */
  private shoveOf(id: number, parked: boolean) {
    let ob = this.shoved.get(id);
    const b = this.others!.get(id);
    if (!b) return null;
    if (!ob) {
      ob = { id, body: b, x: b.x, y: b.y, h: b.h, vx: Math.cos(b.h) * b.v, vy: Math.sin(b.h) * b.v, w: 0, m: SHOVE_M, I: SHOVE_I, parked };
      this.shoved.set(id, ob);
    } else if (!parked) { ob.body = b; ob.x = b.x; ob.y = b.y; ob.h = b.h; ob.vx = Math.cos(b.h) * b.v; ob.vy = Math.sin(b.h) * b.v; ob.w = 0; }
    return ob;
  }
  /** A parked car shoved by the driven car, at its new place (x, y, heading): the page draws it there (src/main.ts) */
  onShove: ((id: number, x: number, y: number, h: number) => void) | null = null;
  /** A car in the traffic shoved: the change of its speed along its way (m/s; it keeps to its lane) */
  onPush: ((id: number, dv: number) => void) | null = null;

  /** the shoved cars after the step: a parked one slides on its braked tyres and turns till it stops, where it then
   *  stands (in the obstacle field and as drawn); one in the traffic takes what it was given along its way */
  private moveShoved(dt: number, others: Others) {
    for (const ob of this.shoved.values()) {
      if (!ob.parked) {
        const dv = ob.vx * Math.cos(ob.h) + ob.vy * Math.sin(ob.h) - ob.body.v;
        if (Math.abs(dv) > 0.01) this.onPush?.(ob.id, dv);
        this.shoved.delete(ob.id);
        continue;
      }
      const sp = Math.hypot(ob.vx, ob.vy);
      if (sp < 0.03 && Math.abs(ob.w) < 0.03) { this.shoved.delete(ob.id); continue; }
      const nx = ob.x + ob.vx * dt, ny = ob.y + ob.vy * dt, nh = ob.h + ob.w * dt;
      // (into a house's front or the next parked car it stops: it gives the blow to the kerb, the wall, the car)
      let blocked = false;
      if (this.walls) { this.walls(nx, ny, this.tmp); blocked = this.tmp.d < 0.95; }
      if (!blocked) others.near(nx, ny, 6, (b) => {
        if (blocked || b.id === ob.id || b.id < PARKED_IDS || b.id >= 16_000_000) return;
        if (overlapDepth(nx, ny, nh, 4.3, 1.8, b.x, b.y, b.h, outlineLength(b.id), outlineWidth(b.id)) > 0.02) blocked = true;
      });
      if (blocked) { ob.vx = ob.vy = ob.w = 0; this.shoved.delete(ob.id); continue; }
      ob.x = nx; ob.y = ny; ob.h = nh;
      const f = Math.max(0, 1 - (SHOVE_DECEL * dt) / Math.max(sp, 1e-6));
      ob.vx *= f; ob.vy *= f;
      ob.w = Math.sign(ob.w) * Math.max(0, Math.abs(ob.w) - SHOVE_SPIN * dt);
      ob.body.x = ob.x; ob.body.y = ob.y; ob.body.h = ob.h;
      this.onShove?.(ob.id, ob.x, ob.y, ob.h);
    }
  }

  /** a post (a circle at (px, py), radius pr) against the body's box */
  private post(ox: number, oy: number, fx: number, fy: number, hl: number, hw: number, cz: number, px: number, py: number, pr: number, mass = 0, id = -1, kind = -1) {
    const lx = (px - ox) * fx + (py - oy) * fy, ly = -(px - ox) * fy + (py - oy) * fx;
    if (Math.abs(lx) > hl + pr || Math.abs(ly) > hw + pr) return;
    const qx = Math.max(-hl, Math.min(hl, lx)), qy = Math.max(-hw, Math.min(hw, ly));
    let nlx: number, nly: number, depth: number;
    if (qx === lx && qy === ly) {
      // the post's middle in the box: out along the nearer side
      const ex = hl - Math.abs(lx), ey = hw - Math.abs(ly);
      if (ex < ey) { nlx = -Math.sign(lx) || 1; nly = 0; depth = ex + pr; } else { nlx = 0; nly = -Math.sign(ly) || 1; depth = ey + pr; }
    } else {
      const dx = qx - lx, dy = qy - ly, d = Math.hypot(dx, dy);
      if (d >= pr) return;
      nlx = dx / d; nly = dy / d; depth = pr - d;
    }
    // (back to the world: the point on the box nearest the post, the normal from the post toward the body)
    this.add('post', ox + fx * qx - fy * qy, oy + fy * qx + fx * qy, cz, fx * nlx - fy * nly, fy * nlx + fx * nly, 0, depth, 0, 0);
    // (one it knocks over: it pushes back only as much as it takes to fling it, set in solve)
    if (mass > 0 && this.nc > 0) { const c = this.cs[this.nc - 1]; c.cap = -mass; c.id = id; c.pk = kind; }
  }

  /**
   * The ground against the body's sills (BODY_UNDER over the ground at rest) and roof corners: a car tipped past 35
   * degrees lies on its body, and an upright one only meets the ground with its body when a corner is driven well into
   * it (BODY_GIVE: bottoming out hard), and then slides on it. A corner brushing a kerb's top on the wheels' way over it
   * is the tyres' business (src/sim/driveGround.ts), as it always was: a sill catching a kerb's edge tripped the car.
   */
  private body(fx: number, fy: number) {
    const k = this.car, R = k.R, s = k.spec, g = this.ground;
    const tipped = R[8] < 0.82, give = tipped ? 0 : BODY_GIVE;
    const x0 = s.bodyX - k.cgx, hl = s.bodyL / 2 - 0.1, hw = s.bodyW / 2 - 0.08;
    const zs = [BODY_UNDER - k.cgz, BODY_ROOF * s.size[1] - k.cgz];
    const gh = this.gh;
    for (const z of zs) for (let i = 0; i < 4; i++) {
      const x = x0 + (i & 1 ? hl : -hl), y = i & 2 ? hw : -hw;
      const wx = k.px + R[0] * x + R[1] * y + R[2] * z, wy = k.py + R[3] * x + R[4] * y + R[5] * z, wz = k.pz + R[6] * x + R[7] * y + R[8] * z;
      if (g) g.wheel(wx, wy, fx, fy, 0.01, 0.01, gh); else gh.h = 0;
      if (wz < gh.h - give) this.add(tipped ? 'ground' : 'sill', wx, wy, wz, 0, 0, 1, gh.h - give - wz, 0, 0);
    }
  }
  private gh = { h: 0, nx: 0, ny: 0 };

  /** the contacts gathered this step, solved together (see above) */
  private solve() {
    const k = this.car, m = k.spec.mass, N = this.nc, dt = DRIVE_STEP, v = this.v3, ev = this.events;
    if (!N) return;
    for (let i = 0; i < N; i++) {
      const c = this.cs[i];
      c.rx = c.x - k.px; c.ry = c.y - k.py; c.rz = c.z - k.pz;
      c.kn = this.effMass(c, c.nx, c.ny, c.nz);
      this.rel(c, v);
      const vn = v.x * c.nx + v.y * c.ny + v.z * c.nz;
      c.vn0 = vn;
      // the slide along it now, and two directions across the normal for the friction
      let tx = v.x - vn * c.nx, ty = v.y - vn * c.ny, tz = v.z - vn * c.nz;
      const tl = Math.hypot(tx, ty, tz);
      c.slide = tl;
      if (tl > 1e-4) { tx /= tl; ty /= tl; tz /= tl; } else if (Math.abs(c.nz) < 0.9) { tx = -c.ny; ty = c.nx; tz = 0; } else { tx = 1; ty = 0; tz = 0; }
      c.t1x = tx; c.t1y = ty; c.t1z = tz;
      c.t2x = c.ny * tz - c.nz * ty; c.t2y = c.nz * tx - c.nx * tz; c.t2z = c.nx * ty - c.ny * tx;
      c.k1 = this.effMass(c, c.t1x, c.t1y, c.t1z); c.k2 = this.effMass(c, c.t2x, c.t2y, c.t2z);
      // what it hit sets the bounce and the grip: crumpling cars and a car's body on stone bounce little, more the
      // slower the hit; a wall or a post grinds the body along it; the body's sills slide on the road
      const sp = Math.max(0, -vn);
      c.e = sp < 0.8 ? 0 : c.kind === 'ground' || c.kind === 'sill' ? 0.05 : 0.06 + 0.22 * Math.exp(-sp / 5);
      c.mu = c.kind === 'ground' ? 0.55 : c.kind === 'sill' ? 0.12 : c.kind === 'post' ? 0.3 : c.kind === 'wall' || c.kind === 'parapet' ? 0.45 : 0.35;
      c.target = -c.e * vn;
      c.bias = Math.min(4, (Math.max(0, c.depth - SLOP) * BETA) / dt);
      c.pn = 0; c.p1 = 0; c.p2 = 0; c.pb = 0;
      // a post it knocks over (its mass kept as a negative cap till now): what flings it on at a little more than the
      // body's speed into it, and what it takes to tip it standing; never pushed out of it, it goes
      if (c.cap < 0) { c.cap = -c.cap * (Math.max(0, -vn) * 1.15 + 0.4); c.bias = 0; c.e = 0; c.target = 0; c.mu = 0.2; }
    }
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < N; i++) {
        const c = this.cs[i];
        this.rel(c, v);
        const vn = v.x * c.nx + v.y * c.ny + v.z * c.nz;
        let dp = (c.target - vn) / c.kn;
        const np = Math.max(0, Math.min(c.cap, c.pn + dp)); dp = np - c.pn; c.pn = np;
        if (dp) { k.impulse(c.nx * dp, c.ny * dp, c.nz * dp, c.x, c.y, c.z); this.give(c, c.nx * dp, c.ny * dp); }
        // friction, each way across the normal, at most mu times the push so far
        this.rel(c, v);
        const lim = c.mu * c.pn;
        let d1 = -(v.x * c.t1x + v.y * c.t1y + v.z * c.t1z) / c.k1;
        const n1 = Math.max(-lim, Math.min(lim, c.p1 + d1)); d1 = n1 - c.p1; c.p1 = n1;
        let d2 = -(v.x * c.t2x + v.y * c.t2y + v.z * c.t2z) / c.k2;
        const n2 = Math.max(-lim, Math.min(lim, c.p2 + d2)); d2 = n2 - c.p2; c.p2 = n2;
        if (d1 || d2) { k.impulse(c.t1x * d1 + c.t2x * d2, c.t1y * d1 + c.t2y * d2, c.t1z * d1 + c.t2z * d2, c.x, c.y, c.z); this.give(c, c.t1x * d1 + c.t2x * d2, c.t1y * d1 + c.t2y * d2); }
      }
    }
    // out of what it is in: a pseudo-speed of its own (moves and turns the body, adds no speed)
    const B = this.bias;
    B.fill(0);
    for (let it = 0; it < 5; it++) {
      for (let i = 0; i < N; i++) {
        const c = this.cs[i];
        if (c.bias <= 0) continue;
        const vbx = B[0] + B[4] * c.rz - B[5] * c.ry, vby = B[1] + B[5] * c.rx - B[3] * c.rz, vbz = B[2] + B[3] * c.ry - B[4] * c.rx;
        let dp = (c.bias - (vbx * c.nx + vby * c.ny + vbz * c.nz)) / c.kn;
        const np = Math.max(0, c.pb + dp); dp = np - c.pb; c.pb = np;
        if (!dp) continue;
        B[0] += (c.nx * dp) / m; B[1] += (c.ny * dp) / m; B[2] += (c.nz * dp) / m;
        const w = k.invInertia(c.ry * c.nz - c.rz * c.ny, c.rz * c.nx - c.rx * c.nz, c.rx * c.ny - c.ry * c.nx, v);
        B[3] += w.x * dp; B[4] += w.y * dp; B[5] += w.z * dp;
      }
    }
    k.nudge(B[0] * dt, B[1] * dt, B[2] * dt, B[3] * dt, B[4] * dt, B[5] * dt);
    // what was met, for the sound, the camera and the effects: the hardest new hit, the hardest scrape
    for (let i = 0; i < N; i++) {
      const c = this.cs[i];
      if (c.pn <= 0) continue;
      // (knocked over: gone from here on, flung the way the body met it)
      if (c.cap < Infinity) {
        if (c.pn >= c.cap * 0.98 && !this.gone.has(c.id)) {
          this.gone.add(c.id);
          const sp = Math.max(0, -c.vn0) * 1.15;
          ev.knocks.push(c.id, c.x, c.y, c.z, -c.nx * sp, -c.ny * sp, Math.max(0, -c.vn0), c.pk);
        }
        continue;
      }
      if (-c.vn0 > ev.impact && c.e > 0) {
        ev.impact = -c.vn0; ev.ix = c.x; ev.iy = c.y; ev.iz = c.z; ev.inx = c.nx; ev.iny = c.ny; ev.inz = c.nz; ev.impactKind = c.kind;
      }
      const force = c.pn / dt;
      if (c.slide > 0.6 && force > 300 && c.slide * force > ev.scrape * ev.scrapeForce) {
        ev.scrape = c.slide; ev.scrapeForce = force; ev.sx = c.x; ev.sy = c.y; ev.sz = c.kind === 'ground' || c.kind === 'sill' ? c.z : c.z - 0.12; ev.snx = c.nx; ev.sny = c.ny; ev.scrapeKind = c.kind;
      }
    }
    this.hit = Math.max(this.hit, ev.impact);
  }
  private bias = new Float64Array(6);
  private v4 = { x: 0, y: 0, z: 0 };

  /** the effective mass's inverse at contact c along (dx, dy, dz): 1/m + d . ((I^-1 (r x d)) x r) */
  private effMass(c: Contact, dx: number, dy: number, dz: number) {
    const k = this.car, ii = k.invInertia(c.ry * dz - c.rz * dy, c.rz * dx - c.rx * dz, c.rx * dy - c.ry * dx, this.v4);
    const own = 1 / k.spec.mass + dx * (ii.y * c.rz - ii.z * c.ry) + dy * (ii.z * c.rx - ii.x * c.rz) + dz * (ii.x * c.ry - ii.y * c.rx);
    // (a car it shoves: its mass and its turn about its middle, on the ground's plane)
    const ob = c.ob, t = ob ? c.orx * dy - c.ory * dx : 0;
    return ob ? own + (dx * dx + dy * dy) / ob.m + (t * t) / ob.I : own;
  }
  /** a push p (world, on the driven car) at contact c: the car it shoves takes it the other way */
  private give(c: Contact, px: number, py: number) {
    const ob = c.ob;
    if (!ob) return;
    ob.vx -= px / ob.m; ob.vy -= py / ob.m; ob.w -= (c.orx * py - c.ory * px) / ob.I;
  }
  /** the body's speed at contact c against what it touches (world) */
  private rel(c: Contact, out: { x: number; y: number; z: number }) {
    const v = this.car.pointVel(c.x, c.y, c.z, out), ob = c.ob;
    if (ob) { c.ovx = ob.vx - ob.w * c.ory; c.ovy = ob.vy + ob.w * c.orx; }
    v.x -= c.ovx; v.y -= c.ovy;
    return v;
  }

  /** a tyre struck a kerb's edge this step (its edge pushing it for the first time), how fast it went into it */
  private kerbs() {
    const k = this.car, ev = this.events, v = this.v3;
    k.wheels.forEach((w, i) => {
      const on = !!(w.kx || w.ky) && w.contact;
      if (on && !this.onKerb[i]) {
        const pl = Math.hypot(w.kx, w.ky), p = k.pointVel(w.cx, w.cy, w.cz, v);
        const into = -(p.x * w.kx + p.y * w.ky) / pl;
        if (into > ev.kerb) { ev.kerb = into; ev.kx = w.cx; ev.ky = w.cy; ev.kz = w.cz; }
      }
      this.onKerb[i] = on;
    });
  }

  /** separating axes of two boxes: the axis of least overlap (normal from the other toward us), its depth and a point */
  private sat(ox: number, oy: number, fx: number, fy: number, bx: number, by: number, bh: number, bl: number, bw: number) {
    const ux = Math.cos(bh), uy = Math.sin(bh);
    const axes = [[fx, fy], [-fy, fx], [ux, uy], [-uy, ux]];
    const A = this.corners(ox, oy, fx, fy, this.car.spec.bodyL / 2, this.car.spec.bodyW / 2, 2), B = this.corners(bx, by, ux, uy, bl / 2, bw / 2, 3);
    let best = Infinity, nx = 0, ny = 0;
    for (const [ax, ay] of axes) {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (let i = 0; i < 8; i += 2) { const p = A[i] * ax + A[i + 1] * ay; a0 = Math.min(a0, p); a1 = Math.max(a1, p); const q = B[i] * ax + B[i + 1] * ay; b0 = Math.min(b0, q); b1 = Math.max(b1, q); }
      const o = Math.min(a1, b1) - Math.max(a0, b0);
      if (o <= 0) return null;
      if (o < best) { best = o; const s = (ox - bx) * ax + (oy - by) * ay >= 0 ? 1 : -1; nx = ax * s; ny = ay * s; }
    }
    // our corner deepest along -n (into the other), else the point between the middles
    let px = (ox + bx) / 2, py = (oy + by) / 2, deep = -Infinity;
    for (let i = 0; i < 8; i += 2) { const d = -(A[i] * nx + A[i + 1] * ny); if (d > deep) { deep = d; px = A[i]; py = A[i + 1]; } }
    return { nx, ny, depth: best, px, py };
  }
  /** four buffers of box corners: 0 our body's this step, 1 the other's, 2 and 3 for sat */
  private cbuf = [new Float64Array(8), new Float64Array(8), new Float64Array(8), new Float64Array(8)];
  private corners(x: number, y: number, fx: number, fy: number, hl: number, hw: number, slot: number) {
    const c = this.cbuf[slot];
    c[0] = x + fx * hl - fy * hw; c[1] = y + fy * hl + fx * hw; c[2] = x + fx * hl + fy * hw; c[3] = y + fy * hl - fx * hw;
    c[4] = x - fx * hl + fy * hw; c[5] = y - fy * hl - fx * hw; c[6] = x - fx * hl - fy * hw; c[7] = y - fy * hl + fx * hw;
    return c;
  }

  /** the pose drawn this frame, between the last two steps: origin (x, y, z) and orientation (w, x, y, z) */
  pose(out: Float64Array) {
    const a = this.alpha, P = this.prev, C = this.cur;
    for (let i = 0; i < 3; i++) out[i] = P[i] + (C[i] - P[i]) * a;
    // (nlerp: the steps are 4 ms apart)
    let dot = P[3] * C[3] + P[4] * C[4] + P[5] * C[5] + P[6] * C[6];
    const s = dot < 0 ? -1 : 1; dot = 0;
    for (let i = 3; i < 7; i++) { out[i] = P[i] * s + (C[i] - P[i] * s) * a; dot += out[i] * out[i]; }
    const l = Math.sqrt(dot) || 1;
    for (let i = 3; i < 7; i++) out[i] /= l;
    // (never a pose that is not a number: the last step's, which the check after each step keeps sound)
    if (!Number.isFinite(out[0] + out[1] + out[2] + out[3] + out[4] + out[5] + out[6])) out.set(C);
    return out;
  }
}

const FLAT = { wheel(_x: number, _y: number, _fx: number, _fy: number, _r: number, _w: number, out: { h: number; nx: number; ny: number }) { out.h = 0; out.nx = 0; out.ny = 0; } };

/** A stick's x: a small dead zone, then a gentle expo (fine near the centre, all of it at the edge). */
export function stickCurve(x: number, dead = 0.07, expo = 0.35) {
  const a = Math.abs(x);
  if (a <= dead) return 0;
  const t = Math.min(1, (a - dead) / (1 - dead));
  return Math.sign(x) * ((1 - expo) * t + expo * t * t * t);
}

/**
 * The network's car's body on springs, from its kinematic speed and turn (fed once a drawn frame with the agent's car):
 * the same lean and dive the car you drive shows.
 */
export class Sway {
  pitch = 0; roll = 0;
  private pv = 0; private rv = 0; private v = NaN; private t = 0; private ax = 0; private ay = 0;
  feed(c: Vehicle) {
    const now = performance.now() / 1000, dt = Math.min(0.1, now - this.t || 0);
    this.t = now;
    const v = c.v;
    if (!(dt > 0)) { this.v = v; return; }
    const ax = Number.isNaN(this.v) ? 0 : (v - this.v) / Math.max(dt, 1 / 30);
    if (v !== this.v) this.ax += (Math.max(-10, Math.min(10, ax)) - this.ax) * 0.5;
    else this.ax *= Math.exp(-dt * 6);
    this.v = v;
    this.ay += ((v * v * Math.tan(c.wheel)) / CAR.wheelbase - this.ay) * (1 - Math.exp(-dt / 0.06));
    const w = 10, z = 0.6, pT = this.ax * 0.0028, rT = -this.ay * 0.0048;
    this.pv += (w * w * (pT - this.pitch) - 2 * z * w * this.pv) * dt; this.pitch += this.pv * dt;
    this.rv += (w * w * (rT - this.roll) - 2 * z * w * this.rv) * dt; this.roll += this.rv * dt;
  }
}
