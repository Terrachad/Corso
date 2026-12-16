// The car you drive yourself (Drive) in the world: the rigid-body car (src/sim/carPhysics.ts) on the city's ground
// (src/sim/driveGround.ts), stepped at a fixed rate whatever the screen's, and drawn between its last two steps. It
// meets walls, parked cars, traffic and trams as bodies: an impulse and a stop, never a crash and a new start (R puts
// a stuck car back on the road). It writes its pose into the agent's Vehicle, so route, sensors, lights and the speedo
// read it as before. The networks keep their own car (src/sim/vehicle.ts). No DOM.
import { CAR, type Vehicle } from './vehicle';
import { Fate } from './agent';
import { overlapDepth, outlineLength, outlineWidth } from './outline';
import { Car, PRESETS, type CarInput, type CarSpec } from './carPhysics';
import { DriveGround } from './driveGround';
import type { PolySet } from './surface';

/** the fixed step (s) */
export const DRIVE_STEP = 1 / 240;
/** the drawn car's body (m): its length and width, and how far its middle stands ahead of its origin */

/** a wall query: the distance from (x, y) to the nearest wall (negative inside a building) and the way out of it */
export type Walls = (x: number, y: number, out: { d: number; nx: number; ny: number }) => void;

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

  /** The ground from the map's street asphalt (the road raster keeps real kerbs only), and the walls' query. */
  useGround(asphalt: PolySet, road: Road, walls: Walls | null) {
    this.ground ??= new DriveGround(asphalt, (x, y) => road.isRoad(x, y) && !road.isUnder(x, y));
    this.walls = walls;
  }

  /** Takes a spec (PRESETS or the tune panel's). */
  setSpec(spec: CarSpec, preset = -1) { this.car.setSpec(spec); this.preset = preset; }

  /** Takes the agent's car as it is (entering Drive, a new start), standing on its road. */
  take(a: Driven, clock: number) {
    const c = a.car, z = this.baseZ(a);
    const h = c.h, ox = c.x, oy = c.y;
    // (the agent's car stands at the drawn car's origin: the centre of mass is cgx along and cgz up from it)
    this.car.place(ox + Math.cos(h) * this.car.cgx, oy + Math.sin(h) * this.car.cgx, h, z, Math.max(-5, Math.min(40, c.v)));
    this.clock = clock; this.acc = 0;
    this.snap(this.cur); this.prev.set(this.cur); this.alpha = 1;
    this.wx = c.x; this.wy = c.y; this.wh = c.h;
  }

  /** steps taken since the page began, and a review helper's hook run before each (null: none) */
  steps = 0;
  stepHook: ((t: number) => void) | null = null;

  /** After the car was set down by hand (a review helper): no jump drawn from where it stood, and the agent's car
   *  moved with it (so the next frame does not take it back from the agent) */
  settle(a: Driven) {
    this.snap(this.cur); this.prev.set(this.cur); this.alpha = 1; this.acc = 0;
    this.write(a.car); this.wx = a.car.x; this.wy = a.car.y; this.wh = a.car.h;
  }

  /** the road's height under the agent (a deck, a ramp) */
  private baseZ(a: Driven) { const r = a.route; return r && a.progress !== undefined ? r.zAt(Math.max(0, Math.min(r.length, a.progress))) : 0; }

  /** Drives `dt` seconds (with the frame) in fixed steps, and writes the car back into the agent's. */
  drive(dt: number, a: Driven, road: Road, others: Others) {
    const c = a.car;
    if (c.x !== this.wx || c.y !== this.wy || c.h !== this.wh) this.take(a, this.clock);
    // (it drives on through an arrival: the next stop is planned while it rolls)
    if ((a.fate !== Fate.Driving && a.fate !== Fate.Arrived) || !(dt > 0)) return;
    const g = this.ground;
    if (g) { g.base = this.baseZ(a); g.flat = !!a.under || (a.lvl ?? 0) >= 3; }
    this.hit = 0; this.jolt = 0;
    this.acc += Math.min(dt, 0.25);
    const ground = g ?? FLAT;
    while (this.acc >= DRIVE_STEP) {
      this.prev.set(this.cur);
      // (a review helper may set the inputs step by step, by the car's own clock: src/main.ts drivePlay `simKeys`)
      this.stepHook?.(this.steps * DRIVE_STEP);
      this.steps++;
      const x0 = this.car.px, y0 = this.car.py;
      this.car.step(DRIVE_STEP, this.input, ground);
      this.jolt = Math.max(this.jolt, Math.max(0, Math.abs(this.car.az) - 2.5) * 0.1);
      this.collide(a, road, others);
      this.metres += Math.hypot(this.car.px - x0, this.car.py - y0);
      this.snap(this.cur);
      this.acc -= DRIVE_STEP;
    }
    this.alpha = this.acc / DRIVE_STEP;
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

  /** walls, parked cars, traffic and trams: pushed out of them, with an impulse at the contact */
  private collide(a: Driven, road: Road, others: Others) {
    const k = this.car, R = k.R, { bodyL: BODY_L, bodyW: BODY_W, bodyX: BODY_X } = k.spec;
    const hx = R[0], hy = R[3], hl = Math.hypot(hx, hy) || 1, fx = hx / hl, fy = hy / hl;
    // the body's middle (world) and the height contacts act at (a bumper's)
    const ox = k.px + fx * (BODY_X - k.cgx), oy = k.py + fy * (BODY_X - k.cgx), cz = k.pz - 0.15;
    // walls: each outline point inside a building is pushed out along the wall's normal
    const t = this.tmp;
    if (this.walls) {
      for (const [l, w] of OUTLINE) {
        const px = ox + fx * (BODY_L / 2) * l - fy * (BODY_W / 2) * w, py = oy + fy * (BODY_L / 2) * l + fx * (BODY_W / 2) * w;
        this.walls(px, py, t);
        if (t.d < 0) this.contact(px, py, cz, t.nx, t.ny, -t.d, 0, 0, 0.25, 0.5);
      }
    }
    // the edge of a deck or a tunnel's road: a parapet (the street's kerbs are the ground's)
    if (a.under || (a.lvl ?? 0) >= 3) {
      for (const [l, w] of OUTLINE) {
        const px = ox + fx * (BODY_L / 2) * l - fy * (BODY_W / 2) * w, py = oy + fy * (BODY_L / 2) * l + fx * (BODY_W / 2) * w;
        if (road.isRoadOn(px, py, a.on)) continue;
        const nx = ox - px, ny = oy - py, nl = Math.hypot(nx, ny) || 1;
        this.contact(px, py, cz, nx / nl, ny / nl, 0.02, 0, 0, 0.2, 0.4);
      }
    }
    // other bodies: separating axes between the two boxes, the shallowest axis the contact's normal
    others.level = others.underAt ? (a.lvl ?? (a.under ? 1 : 0)) : null;
    others.near(ox, oy, 8, (b) => {
      if (b.id === a.id) return;
      const bx = b.module?.x ?? b.x, by = b.module?.y ?? b.y, bh = b.module?.h ?? b.h;
      const bl = b.moduleLen ?? outlineLength(b.id), bw = outlineWidth(b.id);
      if (overlapDepth(ox, oy, Math.atan2(fy, fx), BODY_L, BODY_W, bx, by, bh, bl, bw) <= 0) return;
      const n = this.sat(ox, oy, fx, fy, bx, by, bh, bl, bw);
      if (!n) return;
      // the contact point: the deepest of our corners inside the other box, or the middle between the two
      this.contact(n.px, n.py, cz, n.nx, n.ny, n.depth, Math.cos(b.h) * b.v, Math.sin(b.h) * b.v, 0.2, 0.45);
    });
    others.level = null;
  }

  /** separating axes of two boxes: the axis of least overlap (normal from the other toward us), its depth and a point */
  private sat(ox: number, oy: number, fx: number, fy: number, bx: number, by: number, bh: number, bl: number, bw: number) {
    const ux = Math.cos(bh), uy = Math.sin(bh);
    const axes = [[fx, fy], [-fy, fx], [ux, uy], [-uy, ux]];
    const A = this.corners(ox, oy, fx, fy, this.car.spec.bodyL / 2, this.car.spec.bodyW / 2), B = this.corners(bx, by, ux, uy, bl / 2, bw / 2);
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
  private cbuf = [new Float64Array(8), new Float64Array(8)]; private cflip = 0;
  private corners(x: number, y: number, fx: number, fy: number, hl: number, hw: number) {
    const c = this.cbuf[(this.cflip ^= 1)];
    c[0] = x + fx * hl - fy * hw; c[1] = y + fy * hl + fx * hw; c[2] = x + fx * hl + fy * hw; c[3] = y + fy * hl - fx * hw;
    c[4] = x - fx * hl + fy * hw; c[5] = y - fy * hl - fx * hw; c[6] = x - fx * hl - fy * hw; c[7] = y - fy * hl + fx * hw;
    return c;
  }

  /**
   * A contact at (x, y, z) with the normal (nx, ny) out of what was hit, `depth` m deep, that thing moving at (ovx, ovy):
   * the car is put back out of it and, if it was going in, gets an impulse (restitution `e`, friction `mu`).
   */
  private contact(x: number, y: number, z: number, nx: number, ny: number, depth: number, ovx: number, ovy: number, e: number, mu: number) {
    const k = this.car;
    const push = Math.min(depth, 0.3);
    k.px += nx * push; k.py += ny * push;
    const v = k.pointVel(x, y, z, this.v3), rvx = v.x - ovx, rvy = v.y - ovy, vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;
    // the effective mass at the point along n: 1/m + n . ((I^-1 (r x n)) x r)
    const rx = x - k.px, ry = y - k.py, rz = z - k.pz;
    const cx = -rz * ny, cy = rz * nx, cz2 = rx * ny - ry * nx; // r x n (n has no z)
    const ii = k.invInertia(cx, cy, cz2, this.v3);
    const tx = ii.y * rz - ii.z * ry, ty = ii.z * rx - ii.x * rz;
    const kn = 1 / k.spec.mass + nx * tx + ny * ty;
    const j = (-(1 + e) * vn) / kn;
    // friction along the contact, at most mu times the push
    const tvx = rvx - vn * nx, tvy = rvy - vn * ny, tv = Math.hypot(tvx, tvy);
    const jt = tv > 1e-3 ? Math.min(mu * j, (tv * k.spec.mass) / 3) : 0;
    k.impulse(nx * j - (tv > 1e-3 ? (tvx / tv) * jt : 0), ny * j - (tv > 1e-3 ? (tvy / tv) * jt : 0), 0, x, y, z);
    this.hit = Math.max(this.hit, -vn);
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
