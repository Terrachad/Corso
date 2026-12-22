// The horizon behind the house fronts: plain arithmetic over the walls, no three.js and no switches, so the page's
// view (src/render/cull.ts) and the worker that sorts the street's shared pieces (src/render/pieces.worker.ts) use
// the same code.
import { hyp } from '../sim/fmath';

const BINS = 1024, STEPS = 10;
/** how far the camera may move while an answer is in use (m); every test allows for it */
export const MOVE = 2;
/** the travel after which the horizon and the view are taken again (m). The difference to MOVE is what the
 *  sorters that follow a take a few frames later (trees, props, parked cars: one a frame) may still travel */
export const TAKE = 1.05;
const TWO_PI = Math.PI * 2;

/** a point: the camera's place, or any eye */
export interface Eye { x: number; y: number; z: number }

/**
 * Occlusion for a city on flat ground. Every wall that stands on the ground hides, from the camera, whatever
 * lies further off in the directions it spans and lower than the line over its top. Per direction (1,024 of
 * them round the camera) the walls leave a staircase: beyond this distance nothing below this slope is seen.
 * A box or a tree is then tested against the stairs of the directions it spans: O(its width), no rendering,
 * no latency, and nothing appears late. Walls are made narrower and lower by what the camera may move before
 * the next update, boxes wider and taller, so the answer errs toward drawing.
 */
export class Horizon {
  private cnt = new Uint8Array(BINS);
  private sd = new Float32Array(BINS * STEPS);
  private st = new Float32Array(BINS * STEPS);
  private grid = new Map<number, number[]>();
  private cx = 1e9; private cy = 0; private cz = 1e9;
  private on = false;
  private cutOn = false; private cutX = 0; private cutZ = 0;
  /** how far walls are taken as occluders (m) */
  reach = 420;
  /** grows each time the horizon is taken again */
  version = 0;
  stats = { walls: 0, used: 0, ms: 0 };
  // scratch
  private order: number[][] = [];
  private w = { a0: new Float32Array(0), a1: new Float32Array(0), t: new Float32Array(0), n: 0 };

  /** `walls`: ax, az, bx, bz, top (m) per wall standing on the ground. `move`: how far the eye may move while an
   *  answer is in use (m); every test allows for it (the street pieces' worker, ./pieces.worker.ts, sets it as the eye
   *  goes faster) */
  constructor(private walls: Float32Array, public move = MOVE) { this.enter(0); }

  /** more walls (a tile of the map built after the start, src/city/mapTiles.ts): taken in at the next update */
  addWalls(walls: Float32Array) {
    const all = new Float32Array(this.walls.length + walls.length);
    all.set(this.walls); all.set(walls, this.walls.length);
    const from = this.walls.length / 5;
    this.walls = all;
    this.enter(from);
    this.cx = 1e9;
  }

  private enter(from: number) {
    const walls = this.walls, n = walls.length / 5;
    for (let i = from; i < n; i++) {
      // (a wall no longer than twice the allowance is narrowed to nothing from anywhere: never entered)
      if (hyp(walls[i * 5 + 2] - walls[i * 5], walls[i * 5 + 3] - walls[i * 5 + 1]) <= this.move * 2) continue;
      const k = this.key((walls[i * 5] + walls[i * 5 + 2]) / 2, (walls[i * 5 + 1] + walls[i * 5 + 3]) / 2);
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(i);
    }
    this.stats.walls = n;
    if (!from) this.w = { a0: new Float32Array(4096), a1: new Float32Array(4096), t: new Float32Array(4096), n: 0 };
  }
  private key(x: number, z: number) { return (Math.floor(x / 100) + 512) * 1024 + Math.floor(z / 100) + 512; }

  get active() { return this.on; }

  /**
   * Takes the horizon from the camera if it has moved. `cut`: the point the cutaway keeps in sight (the facade
   * shader dissolves walls between the camera and the car): walls near that line hide nothing. `pad`: that corridor
   * made this much longer and wider (m), for an answer that must hold while the car moves on (./sight.worker.ts).
   */
  update(cam: Eye, cut: Eye | null, force = false, on = true, pad = 0) {
    // (a camera that is nowhere hides nothing; the grid walk below must be given a place it can count across)
    if (!on || !(Math.abs(cam.x) < 1e6 && Math.abs(cam.z) < 1e6 && Math.abs(cam.y) < 1e6)) { if (this.on) { this.on = false; this.version++; } return; }
    // (the cutaway's corridor follows the car: taken again when it appears, goes, or has moved 3 m)
    const cutMoved = cut ? !this.cutOn || Math.abs(cut.x - this.cutX) + Math.abs(cut.z - this.cutZ) > 3 : this.cutOn;
    if (this.on && !force && !cutMoved && Math.abs(cam.x - this.cx) + Math.abs(cam.z - this.cz) < TAKE && Math.abs(cam.y - this.cy) < 0.4) return;
    this.cutOn = !!cut; if (cut) { this.cutX = cut.x; this.cutZ = cut.z; }
    const t0 = performance.now();
    this.on = true; this.version++;
    this.cx = cam.x; this.cy = cam.y; this.cz = cam.z;
    this.cnt.fill(0);
    const W = this.walls, R = this.reach, eye = cam.y + 0.5;
    const cdx = cut ? cut.x - cam.x : 0, cdz = cut ? cut.z - cam.z : 0, cl = hyp(cdx, cdz) || 1;
    // walls by distance, two metres to a bucket, so each direction's stairs come out sorted
    const order = this.order;
    for (let b = 0; b < order.length; b++) if (order[b]) order[b].length = 0;
    let used = 0;
    let w = this.w;
    const g0 = Math.floor((cam.x - R) / 100), g1 = Math.floor((cam.x + R) / 100), h0 = Math.floor((cam.z - R) / 100), h1 = Math.floor((cam.z + R) / 100);
    for (let gi = g0; gi <= g1; gi++) for (let gj = h0; gj <= h1; gj++) {
      const list = this.grid.get((gi + 512) * 1024 + gj + 512);
      if (!list) continue;
      for (const i of list) {
        const top = W[i * 5 + 4];
        if (top <= eye) continue;
        const ax = W[i * 5] - cam.x, az = W[i * 5 + 1] - cam.z, bx = W[i * 5 + 2] - cam.x, bz = W[i * 5 + 3] - cam.z;
        const da = hyp(ax, az), db = hyp(bx, bz), far = Math.max(da, db) + this.move;
        if (far > R) continue;
        // nearest point of the wall to the camera
        const ex = bx - ax, ez = bz - az, el2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, -(ax * ex + az * ez) / el2));
        const near = hyp(ax + ex * u, az + ez * u);
        if (near < 4) continue;
        if (cut) {
          // (the cutaway's corridor: 5 m and widening, from the camera to 5 m short of the car)
          const ta = (ax * cdx + az * cdz) / cl, tb = (bx * cdx + bz * cdz) / cl;
          if (Math.min(ta, tb) < cl + pad && Math.max(ta, tb) > 0) {
            const pa = Math.abs(ax * cdz - az * cdx) / cl, pb = Math.abs(bx * cdz - bz * cdx) / cl;
            const cross = (ax * cdz - az * cdx) * (bx * cdz - bz * cdx) < 0;
            if (cross || Math.min(pa, pb) < 12 + cl * 0.07 + pad) continue;
          }
        }
        let a0 = Math.atan2(az, ax), a1 = Math.atan2(bz, bx);
        let d = a1 - a0;
        if (d > Math.PI) d -= TWO_PI; else if (d < -Math.PI) d += TWO_PI;
        if (d < 0) { a0 = a0 + d; d = -d; }
        // narrower by what a sideways step of the camera could uncover
        const shrink = this.move / near;
        if (d <= shrink * 2) continue;
        if (w.n >= w.t.length) {
          const grow = (a: Float32Array) => { const b = new Float32Array(a.length * 2); b.set(a); return b; };
          w = this.w = { a0: grow(w.a0), a1: grow(w.a1), t: grow(w.t), n: w.n };
        }
        const k = w.n++;
        w.a0[k] = a0 + shrink; w.a1[k] = a0 + d - shrink; w.t[k] = (top - eye) / far;
        const b = Math.floor(far / 2);
        (order[b] ??= []).push(k);
        used++;
      }
    }
    const cnt = this.cnt, sd = this.sd, st = this.st, scale = BINS / TWO_PI;
    for (let b = 0; b < order.length; b++) {
      const list = order[b];
      if (!list || !list.length) continue;
      const dist = (b + 1) * 2;
      for (const k of list) {
        // only directions the wall covers whole
        const i0 = Math.ceil(w.a0[k] * scale), i1 = Math.floor(w.a1[k] * scale) - 1, t = w.t[k];
        for (let i = i0; i <= i1; i++) {
          const bin = ((i % BINS) + BINS) % BINS, c = cnt[bin], at = bin * STEPS;
          if (c && st[at + c - 1] >= t) continue;
          if (c && sd[at + c - 1] === dist) st[at + c - 1] = t;
          else if (c < STEPS) { sd[at + c] = dist; st[at + c] = t; cnt[bin] = c + 1; }
        }
      }
    }
    w.n = 0;
    this.stats.used = used;
    this.stats.ms += (performance.now() - t0 - this.stats.ms) * 0.2;
  }

  /** is any of the box (x0, z0)-(x1, z1), from the ground up to `top`, in sight? */
  box(x0: number, z0: number, x1: number, z1: number, top: number): boolean {
    if (!this.on) return true;
    const cx = this.cx, cz = this.cz;
    const nx = cx < x0 ? x0 - cx : cx > x1 ? cx - x1 : 0, nz = cz < z0 ? z0 - cz : cz > z1 ? cz - z1 : 0;
    const near = hyp(nx, nz) - this.move;
    if (near < 6) return true;
    const mx = (x0 + x1) / 2 - cx, mz = (z0 + z1) / 2 - cz;
    const mid = Math.atan2(mz, mx);
    let lo = 0, hi = 0, far = 0;
    for (let c = 0; c < 4; c++) {
      const px = (c & 1 ? x1 : x0) - cx, pz = (c & 2 ? z1 : z0) - cz;
      let a = Math.atan2(pz, px) - mid;
      if (a > Math.PI) a -= TWO_PI; else if (a < -Math.PI) a += TWO_PI;
      if (a < lo) lo = a; if (a > hi) hi = a;
      const d = hyp(px, pz);
      if (d > far) far = d;
    }
    const pad = this.move / near;
    const top2 = top - this.cy + 0.5;
    // the steepest line to any part of it: its top at its near edge, or (below the eye) at its far edge
    const t = top2 > 0 ? top2 / near : top2 / (far + this.move);
    const scale = BINS / TWO_PI;
    const i0 = Math.floor((mid + lo - pad) * scale) - 1, i1 = Math.floor((mid + hi + pad) * scale) + 1;
    if (i1 - i0 >= BINS / 2) return true;
    const cnt = this.cnt, sd = this.sd, st = this.st;
    for (let i = i0; i <= i1; i++) {
      const bin = ((i % BINS) + BINS) % BINS, at = bin * STEPS;
      let c = cnt[bin] - 1;
      while (c >= 0 && sd[at + c] >= near) c--;
      if (c < 0 || st[at + c] < t) return true;
    }
    return false;
  }
}
