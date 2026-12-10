// Spatial hash of moving cars, used by sensors (ray hits) and traffic (who is ahead of me).
import { CAR } from './vehicle';
import { LEVEL_MASK } from './decks';
import { carOverlap } from './outline';

export interface Body {
  x: number; y: number; h: number; v: number; id: number; route?: import('./route').Route; progress?: number;
  /** a vehicle off the street graph (a tram) writes its own path ahead, every `step` m; returns the point count */
  pathAhead?: (out: Float64Array, step: number) => number;
  /** a standing tram: the body it waits for (that car may clear the tracks through the tram's 'wall') */
  waitingFor?: number;
  /** in a tunnel (set by Obstacles.add when the world gives `underAt`): out of sight */
  under?: boolean;
  /** (a tram's body) the module it lies in, whose outline the outline tests use (outline.ts), and its length */
  module?: { x: number; y: number; h: number };
  moduleLen?: number;
  /** the level it meets others on (set by Obstacles.add): 0 the street, 1 a tunnel, 2 both (at a tunnel's mouth),
   *  3 a deck (a raised road), 4 both (where a deck is low, near its foot; see decks.ts LEVEL) */
  lvl?: number;
  /** a body that stays where it is (a parked car) keeps the level it was given here */
  fixedLvl?: number;
}

const CELL = 16;
const R = 1.05; // each car = two circles of this radius at ±1.15 m along its axis
const OFF = 1.15;

export class Obstacles {
  private cells = new Map<number, Body[]>();
  private pool: Body[][] = [];
  /** where the road runs in a tunnel (Surface.isUnder): a body added there is under; null = no tunnels */
  underAt: ((x: number, y: number) => boolean) | null = null;
  /** the level of a body on a route, from the road it is on (Streets.levelAt): 0 the street, 1 a tunnel, 2 both, 3 a
   *  deck, 4 a deck's end.
   *  (Without it, by position: the tunnels' surface ends short of the tunnel road in places, and four cars in the
   *  Porta Nuova tunnel stood nose to nose with the network's car on the promenade above them.) */
  roadLevel: ((r: import('./route').Route, s: number, x: number, y: number) => number) | null = null;
  /** the level the queries see (as Body.lvl; null = all): set while a body looks round, so a car in a tunnel and one
   *  on the street above never meet */
  level: number | null = null;
  /** the level of a body off the road graph (a parked car, a tram) by where it stands, as Decks.pointLevel: 0 or a
   *  deck's (null: the street) */
  pointLevel: ((x: number, y: number) => number) | null = null;

  clear() {
    for (const c of this.cells.values()) { c.length = 0; this.pool.push(c); }
    this.cells.clear();
  }

  add(b: Body) {
    if (b.fixedLvl !== undefined) { b.under = false; b.lvl = b.fixedLvl; }
    else if (this.underAt) {
      b.under = this.underAt(b.x, b.y);
      b.lvl = this.roadLevel && b.route ? this.roadLevel(b.route, b.progress ?? 0, b.x, b.y) : b.under ? 1 : this.pointLevel ? this.pointLevel(b.x, b.y) : 0;
    }
    const k = key(Math.floor(b.x / CELL), Math.floor(b.y / CELL));
    let c = this.cells.get(k);
    if (!c) { c = this.pool.pop() ?? []; this.cells.set(k, c); }
    c.push(b);
  }

  /** Visits bodies within ~one cell of a box around (x,y). */
  near(x: number, y: number, radius: number, fn: (b: Body) => void) {
    const x0 = Math.floor((x - radius) / CELL), x1 = Math.floor((x + radius) / CELL);
    const y0 = Math.floor((y - radius) / CELL), y1 = Math.floor((y + radius) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) {
      const c = this.cells.get(key(i, j));
      if (!c) continue;
      const lv = this.level;
      if (lv === null) for (const b of c) fn(b);
      else { const m = LEVEL_MASK[lv]; for (const b of c) if (LEVEL_MASK[b.lvl ?? (b.under ? 1 : 0)] & m) fn(b); }
    }
  }

  /** Radar-style lead query: distance to the first car body along the ray and that car's speed along the ray. */
  lead(x: number, y: number, dx: number, dy: number, maxLen: number, self: number, out: { dist: number; v: number }) {
    out.dist = maxLen; out.v = 0;
    this.near(x + dx * maxLen * 0.5, y + dy * maxLen * 0.5, maxLen * 0.5 + 3, (b) => {
      if (b.id === self) return;
      const cx = Math.cos(b.h) * OFF, cy = Math.sin(b.h) * OFF;
      for (let s = -1; s <= 1; s += 2) {
        const ox = b.x + cx * s - x, oy = b.y + cy * s - y;
        const t = ox * dx + oy * dy;
        if (t < 0 || t - R > out.dist) continue;
        const d2 = ox * ox + oy * oy - t * t;
        if (d2 > (R + 0.5) * (R + 0.5)) continue; // a little wider than the body: a lane-width radar beam
        const hit = Math.max(0, t - R);
        if (hit < out.dist) { out.dist = hit; out.v = b.v * (Math.cos(b.h) * dx + Math.sin(b.h) * dy); }
      }
    });
  }

  /**
   * Nearest hit distance of a ray against car bodies (excluding `self`), or maxLen. With `moving`, the same pass
   * also writes into moving.d the nearest hit among bodies outside [skipFrom, skipTo) (parked cars), or maxLen.
   */
  ray(x: number, y: number, dx: number, dy: number, maxLen: number, self: number, moving?: { d: number; skipFrom: number; skipTo: number }): number {
    let best = maxLen;
    if (moving) moving.d = maxLen;
    this.near(x + dx * maxLen * 0.5, y + dy * maxLen * 0.5, maxLen * 0.5 + 3, (b) => {
      if (b.id === self) return;
      const skip = !!moving && b.id >= moving.skipFrom && b.id < moving.skipTo;
      const cx = Math.cos(b.h) * OFF, cy = Math.sin(b.h) * OFF;
      for (let s = -1; s <= 1; s += 2) {
        const ox = b.x + cx * s - x, oy = b.y + cy * s - y;
        const t = ox * dx + oy * dy;
        if (t < 0 || t - R > (moving ? moving.d : best)) continue;
        const d2 = ox * ox + oy * oy - t * t;
        if (d2 > R * R) continue;
        const hit = Math.max(0, t - Math.sqrt(R * R - d2));
        if (hit < best) best = hit;
        if (moving && !skip && hit < moving.d) moving.d = hit;
      }
    });
    return best;
  }

  /** Id of a body overlapping the car at (x,y,h), or 0. */
  overlapping(x: number, y: number, h: number, self: number): number {
    let hitId = 0;
    this.overlapsImpl(x, y, h, self, (id) => { hitId = id; });
    return hitId;
  }

  /** Id of a body whose drawn outline the car's outline at (x,y,h) overlaps by more than `tol` m (outline.ts), or 0. */
  outlineOverlapping(x: number, y: number, h: number, self: number, tol = 0.05): number {
    let hitId = 0, best = tol;
    this.near(x, y, 8, (b) => {
      if (b.id === self) return;
      const d = carOverlap(x, y, h, b);
      if (d > best) { best = d; hitId = b.id; }
    });
    return hitId;
  }

  /** True when the car at (x,y,h) overlaps another body. */
  overlaps(x: number, y: number, h: number, self: number): boolean {
    return this.overlapping(x, y, h, self) !== 0;
  }

  private overlapsImpl(x: number, y: number, h: number, self: number, found: (id: number) => void) {
    let hit = false;
    const ax = Math.cos(h) * OFF, ay = Math.sin(h) * OFF;
    this.near(x, y, CAR.length, (b) => {
      if (hit || b.id === self) return;
      const bx = Math.cos(b.h) * OFF, by = Math.sin(b.h) * OFF;
      for (let s = -1; s <= 1 && !hit; s += 2) for (let t = -1; t <= 1 && !hit; t += 2) {
        const dx = x + ax * s - (b.x + bx * t), dy = y + ay * s - (b.y + by * t);
        if (dx * dx + dy * dy < 4 * R * R * 0.81) { hit = true; found(b.id); }
      }
    });
  }
}

const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
