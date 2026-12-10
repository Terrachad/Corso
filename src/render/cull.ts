import * as THREE from 'three';
import { NEXT } from '../flags';

// What the redesign (?v=next, desktop tier) leaves undrawn: everything outside the view, everything behind the
// house fronts, and every shadow caster whose shadow cannot reach the view.
//
// Switches, for measuring one against the other: ?cull=0 turns all of it off (the city as it was drawn before),
// ?cull=-occlusion,-casters turns the named ones off. `occlusion`, `casters` and `frustum` can also be flipped
// while the app runs (window.__milano.cull): the picture must not change when they are.
const param = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('cull');
const off = new Set(param === '0' ? ['*'] : (param ?? '').split(',').filter((s) => s.startsWith('-')).map((s) => s.slice(1)));
// (none of it without the redesign's flag)
const flag = (name: string) => NEXT && !off.has('*') && !off.has(name);
/** ?cells=400: the side of a cell, to measure one size against another */
const cellParam = Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('cells'));
export const CULL = {
  /** ground, pavements and road layer cut into 400 m cells in place of 800 m ones, each entered in the view; at load.
   *  (200 m cells drew fewer triangles and cost more: a frame here is bound by its draw calls, not its triangles) */
  cells: flag('cells'),
  /** the side of a cell of ground, pavement and road layer, and of house blocks (m) */
  cellSize: flag('cells') ? (cellParam >= 100 ? cellParam : 400) : 800,
  /** nothing behind the house fronts is drawn (the horizon below) */
  occlusion: flag('occlusion'),
  /** instanced things (trees, props, cars) outside the view are not sent to the graphics card */
  frustum: flag('frustum'),
  /** the shadow pass draws only what can throw a shadow into the view */
  casters: flag('casters'),
  /** lighter copies sooner: trees, cars, shadow stand-ins, relief; at load */
  lod: flag('lod'),
  /** the reflection probe sees the street, not its furniture */
  probe: flag('probe'),
  /** cheaper full-screen passes */
  post: flag('post'),
  /** house blocks drawn before the ground and the sky after everything solid, so neither is shaded where a house stands */
  // (off unless asked for with ?cull=+order: timed against the old order it gained nothing, 12.0 against 12.7 ms
  // in a reading that drifts by more, and it moves one-pixel lines where a wall's foot meets the pavement)
  order: flag('order') && (param ?? '').includes('+order'),
  /** (proofs only, set while the app runs) every tree and car at its full detail whatever its distance, so that a
   *  picture drawn from an old sort and one from a new sort can differ only by what was culled */
  proof: false,
};

const BINS = 1024, STEPS = 10;
/** how far the camera may move while an answer is in use (m); every test allows for it */
const MOVE = 2;
/** the travel after which the horizon and the view are taken again (m). The difference to MOVE is what the
 *  sorters that follow a take a few frames later (trees, props, parked cars: one a frame) may still travel */
const TAKE = 1.05;
const TWO_PI = Math.PI * 2;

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

  /** `walls`: ax, az, bx, bz, top (m) per wall standing on the ground */
  constructor(private walls: Float32Array) {
    const n = walls.length / 5;
    for (let i = 0; i < n; i++) {
      // (a wall no longer than twice the allowance is narrowed to nothing from anywhere: never entered)
      if (Math.hypot(walls[i * 5 + 2] - walls[i * 5], walls[i * 5 + 3] - walls[i * 5 + 1]) <= MOVE * 2) continue;
      const k = this.key((walls[i * 5] + walls[i * 5 + 2]) / 2, (walls[i * 5 + 1] + walls[i * 5 + 3]) / 2);
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(i);
    }
    this.stats.walls = n;
    this.w = { a0: new Float32Array(4096), a1: new Float32Array(4096), t: new Float32Array(4096), n: 0 };
  }
  private key(x: number, z: number) { return (Math.floor(x / 100) + 512) * 1024 + Math.floor(z / 100) + 512; }

  get active() { return this.on; }

  /**
   * Takes the horizon from the camera if it has moved. `cut`: the point the cutaway keeps in sight (the facade
   * shader dissolves walls between the camera and the car): walls near that line hide nothing.
   */
  update(cam: THREE.Vector3, cut: THREE.Vector3 | null, force = false) {
    // (a camera that is nowhere hides nothing; the grid walk below must be given a place it can count across)
    if (!CULL.occlusion || !(Math.abs(cam.x) < 1e6 && Math.abs(cam.z) < 1e6 && Math.abs(cam.y) < 1e6)) { if (this.on) { this.on = false; this.version++; } return; }
    // (the cutaway's corridor follows the car: taken again when it appears, goes, or has moved 3 m)
    const cutMoved = cut ? !this.cutOn || Math.abs(cut.x - this.cutX) + Math.abs(cut.z - this.cutZ) > 3 : this.cutOn;
    if (this.on && !force && !cutMoved && Math.abs(cam.x - this.cx) + Math.abs(cam.z - this.cz) < TAKE && Math.abs(cam.y - this.cy) < 0.4) return;
    this.cutOn = !!cut; if (cut) { this.cutX = cut.x; this.cutZ = cut.z; }
    const t0 = performance.now();
    this.on = true; this.version++;
    this.cx = cam.x; this.cy = cam.y; this.cz = cam.z;
    this.cnt.fill(0);
    const W = this.walls, R = this.reach, eye = cam.y + 0.5;
    const cdx = cut ? cut.x - cam.x : 0, cdz = cut ? cut.z - cam.z : 0, cl = Math.hypot(cdx, cdz) || 1;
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
        const da = Math.hypot(ax, az), db = Math.hypot(bx, bz), far = Math.max(da, db) + MOVE;
        if (far > R) continue;
        // nearest point of the wall to the camera
        const ex = bx - ax, ez = bz - az, el2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, -(ax * ex + az * ez) / el2));
        const near = Math.hypot(ax + ex * u, az + ez * u);
        if (near < 4) continue;
        if (cut) {
          // (the cutaway's corridor: 5 m and widening, from the camera to 5 m short of the car)
          const ta = (ax * cdx + az * cdz) / cl, tb = (bx * cdx + bz * cdz) / cl;
          if (Math.min(ta, tb) < cl && Math.max(ta, tb) > 0) {
            const pa = Math.abs(ax * cdz - az * cdx) / cl, pb = Math.abs(bx * cdz - bz * cdx) / cl;
            const cross = (ax * cdz - az * cdx) * (bx * cdz - bz * cdx) < 0;
            if (cross || Math.min(pa, pb) < 12 + cl * 0.07) continue;
          }
        }
        let a0 = Math.atan2(az, ax), a1 = Math.atan2(bz, bx);
        let d = a1 - a0;
        if (d > Math.PI) d -= TWO_PI; else if (d < -Math.PI) d += TWO_PI;
        if (d < 0) { a0 = a0 + d; d = -d; }
        // narrower by what a sideways step of the camera could uncover
        const shrink = MOVE / near;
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
    const near = Math.hypot(nx, nz) - MOVE;
    if (near < 6) return true;
    const mx = (x0 + x1) / 2 - cx, mz = (z0 + z1) / 2 - cz;
    const mid = Math.atan2(mz, mx);
    let lo = 0, hi = 0, far = 0;
    for (let c = 0; c < 4; c++) {
      const px = (c & 1 ? x1 : x0) - cx, pz = (c & 2 ? z1 : z0) - cz;
      let a = Math.atan2(pz, px) - mid;
      if (a > Math.PI) a -= TWO_PI; else if (a < -Math.PI) a += TWO_PI;
      if (a < lo) lo = a; if (a > hi) hi = a;
      const d = Math.hypot(px, pz);
      if (d > far) far = d;
    }
    const pad = MOVE / near;
    const top2 = top - this.cy + 0.5;
    // the steepest line to any part of it: its top at its near edge, or (below the eye) at its far edge
    const t = top2 > 0 ? top2 / near : top2 / (far + MOVE);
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

/**
 * The view a frame is drawn from, for everything that is not one mesh with its own bounds: the camera's frustum
 * (a little wider than it is, so a turn of a few degrees needs no new answer) and the horizon. Trees, props and
 * parked cars ask `sees` per copy; meshes that stand for a piece of the city are entered once and switched here.
 */
export class View {
  readonly horizon: Horizon;
  private planes = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  private wide = new THREE.PerspectiveCamera();
  private m = new THREE.Matrix4();
  private fr = new THREE.Frustum();
  private dir = new THREE.Vector3(); private lastDir = new THREE.Vector3(); private lastPos = new THREE.Vector3(1e9, 0, 0);
  private lastH = -1; private lastFlags = '';
  /** grows whenever an answer may have changed: copies are sorted again when it does */
  version = 0;
  /** where a shadow falls from a point a metre up: (x, z) per metre of height */
  private sx = 0; private sz = 0;
  private entries: Entry[] = [];
  private frustumOn = false;
  /** groups drawn into the shadow map only (lighter stand-ins that cast for what is seen) */
  readonly shadowOnly: THREE.Object3D[] = [];
  stats = { entries: 0, seen: 0, casting: 0 };

  constructor(walls: Float32Array) { this.horizon = new Horizon(walls); }

  /** the sun's direction (towards it): shadows fall the other way */
  setSun(dir: THREE.Vector3) {
    const k = 1 / Math.max(0.2, dir.y);
    this.sx = -dir.x * k; this.sz = -dir.z * k;
    this.version++; this.lastH = -1;
  }

  update(camera: THREE.PerspectiveCamera, cut: THREE.Vector3 | null, force = false) {
    const flags = `${CULL.occlusion}${CULL.frustum}${CULL.casters}${CULL.proof}`;
    if (flags !== this.lastFlags) { this.lastFlags = flags; force = true; }
    this.horizon.update(camera.position, cut, force);
    camera.getWorldDirection(this.dir);
    const turned = this.dir.dot(this.lastDir) < 0.9986; // 3 degrees
    this.travel2 = camera.position.distanceToSquared(this.lastPos);
    const moved = this.travel2 > TAKE * TAKE;
    this.age++;
    if (force || turned || moved || this.horizon.version !== this.lastH || this.frustumOn !== CULL.frustum) {
      this.lastH = this.horizon.version;
      this.lastDir.copy(this.dir); this.lastPos.copy(camera.position);
      this.frustumOn = CULL.frustum;
      this.age = 0; this.travel2 = 0;
      // the frustum opened by 7 degrees a side (3 turn it again; the rest is for the sorters that follow), moved
      // back by what the camera may travel
      const w = this.wide;
      w.fov = Math.min(170, camera.fov + 14); w.aspect = camera.aspect; w.near = 0.1; w.far = camera.far;
      w.updateProjectionMatrix();
      w.position.copy(camera.position).addScaledVector(this.dir, -MOVE * 2); w.quaternion.copy(camera.quaternion);
      w.updateMatrixWorld(true);
      this.fr.setFromProjectionMatrix(this.m.multiplyMatrices(w.projectionMatrix, w.matrixWorldInverse));
      for (let i = 0; i < 6; i++) this.planes[i].copy(this.fr.planes[i]);
      this.version++;
      this.sort();
    }
  }

  /** frames drawn since the view was last sorted */
  age = 1000;
  /**
   * May a sorter of copies (trees, props, parked cars) take the view's new answers this frame? The view is sorted
   * in one frame and its followers one a frame after it, by `slot`, so their work and their buffers never land in
   * the same frame; one that has already missed a whole sort, or half a metre of travel, goes at once.
   */
  due(slot: number, lastVersion: number) { return this.age >= slot || this.version - lastVersion > 1 || this.travel2 > 0.25; }
  /** how far the camera has travelled since the view was sorted, squared (m2): a follower's turn in frames is cut
   *  short at half a metre, so its lag never uses up the allowance at speed or at a low frame rate */
  private travel2 = 0;

  /** inside the (widened) frustum: a ball of radius r about (x, y, z) */
  inView(x: number, y: number, z: number, r: number) {
    if (!this.frustumOn) return true;
    const P = this.planes;
    for (let i = 0; i < 6; i++) { const n = P[i].normal; if (n.x * x + n.y * y + n.z * z + P[i].constant < -r) return false; }
    return true;
  }
  /** a column of radius r, `top` high, standing at (x, z): in the view and not behind the house fronts */
  sees(x: number, z: number, r: number, top: number) {
    return this.inView(x, top / 2, z, r + top / 2) && this.horizon.box(x - r, z - r, x + r, z + r, top);
  }
  /** can its shadow be seen? (the ground it falls on, tested the same way) */
  shadowSeen(x: number, z: number, r: number, top: number) {
    if (!CULL.casters) return true;
    const ex = x + this.sx * top, ez = z + this.sz * top;
    const x0 = Math.min(x, ex) - r, x1 = Math.max(x, ex) + r, z0 = Math.min(z, ez) - r, z1 = Math.max(z, ez) + r;
    const R = Math.hypot(x1 - x0, z1 - z0) / 2;
    return this.inView((x0 + x1) / 2, top / 2, (z0 + z1) / 2, R + top / 2) && this.horizon.box(x0, z0, x1, z1, top);
  }

  /**
   * Enters a mesh that stands for a piece of the city: its box on the plan and its top. From then on this decides
   * whether it is drawn (`mesh.visible`), and separately whether it is drawn into the shadow map. `held`: the
   * stream that owns it says whether it is in the city at all.
   */
  add(mesh: THREE.Object3D, x0: number, z0: number, x1: number, z1: number, top: number): Entry {
    const e: Entry = { mesh, x0, z0, x1, z1, top, held: true, seen: true, cast: true, fresh: 0, casts: (mesh as THREE.Mesh).castShadow === true };
    this.entries.push(e);
    this.stats.entries = this.entries.length;
    this.version++; this.lastH = -1;
    return e;
  }
  remove(e: Entry) {
    const i = this.entries.indexOf(e);
    if (i >= 0) this.entries.splice(i, 1);
    this.stats.entries = this.entries.length;
  }

  private sort() {
    let seen = 0, casting = 0;
    const H = this.horizon;
    for (const e of this.entries) {
      // (what the stream does not hold is not asked about: `test` answers for it when it is handed over)
      if (!e.held) continue;
      // (three.js tests each mesh against the true frustum itself: only the horizon is asked here)
      e.seen = H.box(e.x0, e.z0, e.x1, e.z1, e.top);
      if (e.casts) {
        // what its shadow covers: its own plan and the same pushed down-sun by its height
        const dx = this.sx * e.top, dz = this.sz * e.top;
        const x0 = Math.min(e.x0, e.x0 + dx), x1 = Math.max(e.x1, e.x1 + dx), z0 = Math.min(e.z0, e.z0 + dz), z1 = Math.max(e.z1, e.z1 + dz);
        // (whatever it shades lies inside that box, no higher than its own top)
        e.cast = !CULL.casters || (this.inView((x0 + x1) / 2, e.top / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0, e.top) / 2) && H.box(x0, z0, x1, z1, e.top));
        if (e.cast && e.held) casting++;
      }
      if (e.seen && e.held) seen++;
    }
    this.stats.seen = seen; this.stats.casting = casting;
    this.show(false);
  }

  /** one entry, now (a cell just handed over by its stream) */
  test(e: Entry) {
    const H = this.horizon;
    e.seen = H.box(e.x0, e.z0, e.x1, e.z1, e.top);
    if (e.casts) {
      const dx = this.sx * e.top, dz = this.sz * e.top;
      const x0 = Math.min(e.x0, e.x0 + dx), x1 = Math.max(e.x1, e.x1 + dx), z0 = Math.min(e.z0, e.z0 + dz), z1 = Math.max(e.z1, e.z1 + dz);
      e.cast = !CULL.casters || (this.inView((x0 + x1) / 2, e.top / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0, e.top) / 2) && H.box(x0, z0, x1, z1, e.top));
    }
  }

  /** called round the shadow pass: true swaps in the casters, false the seen */
  show(shadowPass: boolean) {
    for (const g of this.shadowOnly) g.visible = shadowPass;
    for (const e of this.entries) {
      if (shadowPass) { if (e.casts) e.mesh.visible = e.held && e.cast; }
      // (three.js skips an invisible mesh in both passes: one that casts nothing is simply left as it is)
      else e.mesh.visible = e.held && (e.seen || e.fresh > 0);
    }
  }
  /** everything held, whether in sight or not (the reflection probe looks all round the car) */
  all() { for (const e of this.entries) e.mesh.visible = e.held; }
  /** once a frame, after drawing: a cell just handed over was drawn once so its buffers are on the card */
  drawn() { for (const e of this.entries) if (e.fresh > 0) { e.fresh--; if (!e.fresh && !e.seen) e.mesh.visible = false; } }
}
export interface Entry {
  mesh: THREE.Object3D; x0: number; z0: number; x1: number; z1: number; top: number;
  /** in the city (its stream holds it) */
  held: boolean;
  seen: boolean; cast: boolean;
  /** frames it is still drawn regardless, so its buffers are uploaded while it is out of sight */
  fresh: number;
  casts: boolean;
}

/** the box of a geometry's positions on the plan, and its top */
export function planBox(g: THREE.BufferGeometry, index?: ArrayLike<number>) {
  const p = g.getAttribute('position').array as Float32Array;
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, top = 0;
  const each = (i: number) => {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y > top) top = y;
  };
  if (index) for (let k = 0; k < index.length; k++) each(index[k]);
  else for (let i = 0; i < p.length / 3; i++) each(i);
  return { x0, z0, x1, z1, top };
}
