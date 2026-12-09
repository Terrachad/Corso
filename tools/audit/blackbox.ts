// The incident black box (research/driving/PLAN.md item 10, the avoidability audit). It keeps the last 2.5 s of what the
// network's car sensed (its pose, its inputs, every body within 45 m) and, at an incident, answers: was the thing it
// hit visible 1.5 s before (any frame 1.4-1.6 s before) in today's inputs (the 7 front lidar rays, the lead-car
// radar), or only to the sensors stage B adds (rear and side lidar rays at ±105°, ±135°, 180°; the map's warning of a
// tram-track crossing on the route within 60 m), or to none of them? Plus where it came from (ahead, side, behind),
// whether the car was turning (a route bend under 15 m radius within 20 m), and whether the other vehicle braked.
// Used by tools/audit/viewer.ts (the app world) and tools/audit/heldout.ts (training's world); reported by
// tools/audit/incidents.ts --report.
import { RAY_ANGLES, RAY_LEN, LEAD_RANGE } from '../../src/sim/agent';
import type { Agent } from '../../src/sim/agent';
import type { Obstacles } from '../../src/sim/obstacles';
import type { Surface } from '../../src/sim/surface';
import type { Route } from '../../src/sim/route';
import { PARKED_IDS } from '../../src/sim/parking';

const NEW_RAYS = [105, 135, 180, -105, -135].map((d) => (d * Math.PI) / 180);
const HZ = 30, FRAMES = 75; // 2.5 s
// bodies are two circles of radius R at ±OFF along their axis (src/sim/obstacles.ts)
const R = 1.05, OFF = 1.15;
type Obj = { id: number; x: number; y: number; h: number; v: number };
type Frame = { x: number; y: number; h: number; v: number; inp: Float32Array; objs: Obj[]; progress: number };
export type Audit = {
  kind: 'kerb' | 'car' | 'tram' | 'parked' | 'red' | 'lost' | 'stall';
  /** visible 1.4-1.6 s before: 'ray' (a front lidar ray reported it), 'lead' (the lead-car radar), 'kerb' (the rays see
   *  the kerb), 'camera' (a red light: the stop input was on) or null */
  seenNow: string | null;
  /** only the sensors stage B adds would have seen it: 'side/rear lidar', 'track map' (trams), or null */
  seenNew: string | null;
  /** where the other vehicle was 1.5 s before, relative to the car's heading */
  from: 'ahead' | 'side' | 'behind' | null;
  /** a route bend under 15 m radius within 20 m of the incident (turning at a junction) */
  turning: boolean;
  /** the other vehicle slowed by over 1.5 m/s in the last 1.5 s */
  otherBraked: boolean | null;
  /** the car's speed 1.5 s before and at the incident (m/s) */
  v15: number; v0: number;
  /** trams only: the tram's speed 1.5 s before and at the crash, and whether the car's path (heading and speed held
   *  from 1.5 s before) came within 2.5 m of the tram's inside 2 s */
  tram?: { v15: number; v0: number; predictable: boolean; minGap: number };
};

const sameBody = (a: number, b: number) => (a >= 16_000_000 && b >= 16_000_000 ? Math.floor(a / 16) === Math.floor(b / 16) : a === b);

/** distance along the ray (ox,oy)+(dx,dy)·t to the first hit on the body, or Infinity */
function rayHit(ox: number, oy: number, dx: number, dy: number, b: Obj) {
  let best = Infinity;
  const cx = Math.cos(b.h) * OFF, cy = Math.sin(b.h) * OFF;
  for (let s = -1; s <= 1; s += 2) {
    const px = b.x + cx * s - ox, py = b.y + cy * s - oy;
    const t = px * dx + py * dy;
    if (t < 0) continue;
    const d2 = px * px + py * py - t * t;
    if (d2 > R * R) continue;
    best = Math.min(best, Math.max(0, t - Math.sqrt(R * R - d2)));
  }
  return best;
}

/** the tightest route bend (m) within `win` m of arc length s */
function bendNear(r: Route, s: number, win: number) {
  let minR = Infinity;
  for (let q = 2; q < r.size - 2; q++) {
    if (Math.abs(r.s[q] - s) > win) continue;
    const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (area2 < 1e-4) continue;
    minR = Math.min(minR, (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy)) / (2 * area2));
  }
  return minR;
}

export class BlackBox {
  private ring: Frame[] = [];
  constructor(private surface: Surface, private nearTrack: ((x: number, y: number) => boolean) | null = null) {}
  setNearTrack(f: ((x: number, y: number) => boolean) | null) { this.nearTrack = f; }
  reset() { this.ring.length = 0; }
  /** call once per step, after the car has moved */
  record(a: Agent, obstacles: Obstacles) {
    const objs: Obj[] = [];
    obstacles.near(a.x, a.y, 45, (b) => { if (b.id !== a.id) objs.push({ id: b.id, x: b.x, y: b.y, h: b.h, v: b.v }); });
    this.ring.push({ x: a.x, y: a.y, h: a.h, v: a.v, inp: Float32Array.from(a.brain.act[0]), objs, progress: a.progress });
    if (this.ring.length > FRAMES) this.ring.shift();
  }
  /** what an incident was: `other` is the id of the body the car overlaps (0 = none) */
  analyse(a: Agent, other: number, reason: 'crash' | 'red' | 'lost' | 'stall'): Audit {
    const kind: Audit['kind'] = reason !== 'crash' ? reason : !other ? 'kerb' : other >= 16_000_000 ? 'tram' : other >= PARKED_IDS ? 'parked' : 'car';
    const n = this.ring.length, last = this.ring[n - 1];
    const at = (sec: number) => this.ring[Math.max(0, n - 1 - Math.round(sec * HZ))];
    const f15 = at(1.5);
    const out: Audit = { kind, seenNow: null, seenNew: null, from: null, turning: false, otherBraked: null, v15: f15 ? +f15.v.toFixed(1) : 0, v0: last ? +last.v.toFixed(1) : 0 };
    if (!n) return out;
    if (a.route) out.turning = bendNear(a.route, a.progress, 20) < 15;
    if (kind === 'kerb') { out.seenNow = 'kerb'; return out; }
    if (kind === 'red') { for (let s = 1.4; s <= 1.6; s += 1 / HZ) if (at(s).inp[12] > 0) out.seenNow = 'camera'; return out; }
    if (kind === 'lost' || kind === 'stall') return out;
    // the other body 1.5 s before: where it was, and was it seen
    for (let s = 1.4; s <= 1.6 + 1e-9 && n > 2; s += 1 / HZ) {
      const f = at(s);
      const bodies = f.objs.filter((o) => sameBody(o.id, other));
      if (!bodies.length) continue;
      const hx = Math.cos(f.h), hy = Math.sin(f.h);
      // where it was
      if (!out.from) {
        const b = bodies.reduce((p, q) => (Math.hypot(q.x - f.x, q.y - f.y) < Math.hypot(p.x - f.x, p.y - f.y) ? q : p));
        const ang = Math.abs(Math.atan2((b.y - f.y) * hx - (b.x - f.x) * hy, (b.x - f.x) * hx + (b.y - f.y) * hy)) * 180 / Math.PI;
        out.from = ang <= 60 ? 'ahead' : ang <= 120 ? 'side' : 'behind';
      }
      // the 7 front rays: the reading it gave (kerb or any body) is this body
      const fx = f.x + hx * 1.9, fy = f.y + hy * 1.9;
      for (let k = 0; k < RAY_ANGLES.length && !out.seenNow; k++) {
        const ang = f.h + RAY_ANGLES[k], dx = Math.cos(ang), dy = Math.sin(ang);
        const reported = (1 - f.inp[k]) * RAY_LEN;
        if (bodies.some((b) => rayHit(fx, fy, dx, dy, b) <= Math.min(RAY_LEN, reported + 0.3))) out.seenNow = 'ray';
      }
      // the lead-car radar (input 14): a body straight ahead at the gap it reported
      if (!out.seenNow && f.inp[14] > 0) {
        const gap = (1 - f.inp[14]) * LEAD_RANGE;
        for (const b of bodies) {
          const fwd = (b.x - f.x) * hx + (b.y - f.y) * hy, lat = Math.abs((b.y - f.y) * hx - (b.x - f.x) * hy);
          if (lat < 3 && Math.abs(fwd - 4.3 - gap) < 3) out.seenNow = 'lead';
        }
      }
      // stage B's rear and side rays (from the car's centre, up to the kerb)
      if (!out.seenNow && !out.seenNew) {
        for (const r of NEW_RAYS) {
          const ang = f.h + r, dx = Math.cos(ang), dy = Math.sin(ang);
          const kerb = this.surface.ray(f.x, f.y, dx, dy, RAY_LEN);
          if (bodies.some((b) => rayHit(f.x, f.y, dx, dy, b) <= kerb)) { out.seenNew = 'side/rear lidar'; break; }
        }
      }
    }
    // trams: would the map's track-crossing input have warned (tracks on the route within 60 m ahead, 1.5 s before)?
    if (kind === 'tram' && !out.seenNow && !out.seenNew && this.nearTrack && a.route && f15) {
      const p = { x: 0, y: 0 };
      for (let d = 0; d <= 60; d += 2) { a.route.at(f15.progress + d, p, 0); if (this.nearTrack(p.x, p.y)) { out.seenNew = 'track map'; break; } }
    }
    // did the other vehicle brake in the last 1.5 s?
    const b0 = last.objs.find((o) => sameBody(o.id, other)), b15 = f15.objs.find((o) => sameBody(o.id, other));
    if (b0 && b15) out.otherBraked = b15.v - b0.v > 1.5;
    // trams (PLAN item 16, the tram brake check): its speed, and whether the car was PREDICTABLY entering its path
    // (both carried on at heading and speed from 1.5 s before: they come within 2.5 m inside 2 s) - a real tram
    // driver would have braked
    if (kind === 'tram' && b15) {
      let minGap = Infinity;
      for (const m of f15.objs.filter((o) => sameBody(o.id, other))) {
        for (let t = 0; t <= 2 + 1e-9; t += 0.1) {
          const cx = f15.x + Math.cos(f15.h) * f15.v * t, cy = f15.y + Math.sin(f15.h) * f15.v * t;
          const mx = m.x + Math.cos(m.h) * m.v * t, my = m.y + Math.sin(m.h) * m.v * t;
          minGap = Math.min(minGap, Math.hypot(cx - mx, cy - my));
        }
      }
      out.tram = { v15: +b15.v.toFixed(1), v0: b0 ? +b0.v.toFixed(1) : 0, predictable: minGap < 2.5, minGap: +minGap.toFixed(1) };
    }
    return out;
  }
}
