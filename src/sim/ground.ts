// The ground the city stands on: the surveyed height field the map carries (tools/lib/ground.mjs, the city file's
// `ground`), as a mesh of right triangles over its grid that follows the field to within MAX_ERROR, refined where the
// ground bends and coarse where it is plane (a right-triangulated irregular network: each triangle split at its long
// side's middle while the field there lies farther than MAX_ERROR from the triangle's plane, a split shared with the
// triangle across that side so the mesh has no cracks).
//
// Everything reads its height from that one mesh: `at` (the height at a point), and `drape`, which cuts flat geometry
// (the ground's layers, the pavements, the markings) along the mesh's edges and lifts every piece onto the face it lies
// in, so what lies on the ground lies on the very faces the ground does and a thing placed at `at` stands on it.
// Heights are metres over the map's datum (`base`, above sea level); past the field's square the ground is the plane
// that fits the city best (`plane`), as the field comes to it at the square's edge. Without a field every height is 0, as the city was before. No DOM.

/** the city file's `ground` (tools/lib/ground.mjs): grid step and origin in dm, nodes a side, the datum and the plane's
 *  height at the origin in cm, its tilt (1e-5 m a metre east and south), the heights as zigzag varint differences along each row in base64 */
export interface GroundBlock { step: number; x0: number; y0: number; n: number; base: number; edge: number; tilt?: [number, number]; h: string; feet?: string; source?: string; sample?: boolean; test?: number }

/** how far the mesh may lie from the field (m): the redesign's, and the lite tier's (phones, weak graphics), whose
 *  layers would otherwise be cut into as many pieces. Every height the city reads is the mesh's own (`at`), so what
 *  stands on the ground stands on what is drawn, whichever is used; the worker and the page use the same one. */
export const MAX_ERROR = 0.2, LITE_ERROR = 0.45;

const decode64 = (s: string): Uint8Array => {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export class Ground {
  /** heights at the grid's nodes (m over the datum), rows of `n` */
  readonly h: Float32Array;
  /** per node: the largest error of the triangles split at it (the network's split rule) */
  private err: Float32Array;
  readonly n: number; readonly step: number; readonly x0: number; readonly z0: number;
  /** the datum (m above sea level) and the height past the field's square (m over the datum) */
  readonly base: number; readonly edge: number;
  /** past the square the ground is a plane: `edge` at the map's origin, rising `tiltX` a metre east and `tiltZ` south */
  readonly tiltX: number; readonly tiltZ: number;
  /** each of the map's buildings' own foot as the survey gives it (cm over the datum, -32768 where it gives none) */
  private feet: Int16Array | null = null;
  readonly any: boolean;
  readonly source: string;
  readonly sample: boolean;
  private max: number;
  /** the square's far corner (m) */
  readonly x1: number; readonly z1: number;

  constructor(block?: GroundBlock | null, maxError = MAX_ERROR) {
    this.max = maxError;
    if (!block || !block.h) {
      this.any = false; this.n = 2; this.step = 1; this.x0 = 0; this.z0 = 0; this.base = 0; this.edge = 0; this.tiltX = 0; this.tiltZ = 0; this.source = ''; this.sample = false;
      this.h = new Float32Array(4); this.err = new Float32Array(4); this.x1 = 1; this.z1 = 1;
      return;
    }
    this.any = true;
    const n = (this.n = block.n);
    this.step = block.step / 10; this.x0 = block.x0 / 10; this.z0 = block.y0 / 10;
    this.base = block.base / 100; this.edge = block.edge / 100;
    this.tiltX = (block.tilt?.[0] ?? 0) / 1e5; this.tiltZ = (block.tilt?.[1] ?? 0) / 1e5;
    this.source = block.source ?? ''; this.sample = !!block.sample;
    this.x1 = this.x0 + (n - 1) * this.step; this.z1 = this.z0 + (n - 1) * this.step;
    const bytes = decode64(block.h), h = (this.h = new Float32Array(n * n));
    let p = 0, rowFirst = 0;
    for (let j = 0; j < n; j++) {
      let prev = rowFirst;
      for (let i = 0; i < n; i++) {
        let u = 0, mul = 1, b: number;
        do { b = bytes[p++]; u += (b & 127) * mul; mul *= 128; } while (b & 128);
        const q = prev + (u & 1 ? -(u + 1) / 2 : u / 2);
        h[j * n + i] = q / 100;
        prev = q;
        if (i === 0) rowFirst = q;
      }
    }
    this.err = errors(h, n);
    if (block.feet) { const b = decode64(block.feet); this.feet = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1); }
  }

  // ---- the network

  /** whether the triangle with long side a-b and right angle at c splits (grid coordinates) */
  private splits(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
    return Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && this.err[((ay + by) >> 1) * this.n + ((ax + bx) >> 1)] > this.max;
  }

  /** the leaf triangle of the network over grid point (gx, gy), as its corners a, b, c into `out` */
  leaf(gx: number, gy: number, out: Int32Array) {
    const m = this.n - 1;
    let ax: number, ay: number, bx: number, by: number, cx: number, cy: number;
    if (gx >= gy) { ax = 0; ay = 0; bx = m; by = m; cx = m; cy = 0; } else { ax = m; ay = m; bx = 0; by = 0; cx = 0; cy = m; }
    while (this.splits(ax, ay, bx, by, cx, cy)) {
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      // (the child with a, or the one with b: by the side of the line c-m the point lies on)
      const ux = mx - cx, uy = my - cy;
      const sp = ux * (gy - cy) - uy * (gx - cx), sa = ux * (ay - cy) - uy * (ax - cx);
      if ((sp >= 0) === (sa >= 0)) { bx = ax; by = ay; ax = cx; ay = cy; } // (c, a, m)
      else { ax = bx; ay = by; bx = cx; by = cy; } // (b, c, m)
      cx = mx; cy = my;
    }
    out[0] = ax; out[1] = ay; out[2] = bx; out[3] = by; out[4] = cx; out[5] = cy;
  }
  private tri = new Int32Array(6);

  /** the ground's height (m over the datum) at (x, z), metres in the map's frame (x east, z south) */
  at(x: number, z: number) {
    if (!this.any) return 0;
    if (x < this.x0 || z < this.z0 || x > this.x1 || z > this.z1) return this.plane(x, z);
    const gx = (x - this.x0) / this.step, gy = (z - this.z0) / this.step;
    const t = this.tri, n = this.n, h = this.h;
    this.leaf(gx, gy, t);
    return planeAt(t[0], t[1], h[t[1] * n + t[0]], t[2], t[3], h[t[3] * n + t[2]], t[4], t[5], h[t[5] * n + t[4]], gx, gy);
  }

  /** the ground's rise per metre east and south at (x, z) (the face's slope there) into `out` */
  slope(x: number, z: number, out: { x: number; z: number }) {
    out.x = 0; out.z = 0;
    if (!this.any) return out;
    if (x < this.x0 || z < this.z0 || x > this.x1 || z > this.z1) { out.x = this.tiltX; out.z = this.tiltZ; return out; }
    const gx = (x - this.x0) / this.step, gy = (z - this.z0) / this.step;
    const t = this.tri, n = this.n, h = this.h;
    this.leaf(gx, gy, t);
    const ha = h[t[1] * n + t[0]], hb = h[t[3] * n + t[2]], hc = h[t[5] * n + t[4]];
    const e1x = t[2] - t[0], e1y = t[3] - t[1], e2x = t[4] - t[0], e2y = t[5] - t[1], d = e1x * e2y - e2x * e1y;
    out.x = ((hb - ha) * e2y - (hc - ha) * e1y) / d / this.step;
    out.z = ((hc - ha) * e1x - (hb - ha) * e2x) / d / this.step;
    return out;
  }

  /** the survey's own foot of the map's building `bi` (m over the datum), where it gives one */
  footOf(bi: number): number | undefined {
    const v = this.feet?.[bi];
    return v === undefined || v === -32768 ? undefined : v / 100;
  }

  /** the plane the ground comes to past its square (m over the datum) */
  plane(x: number, z: number) { return this.edge + this.tiltX * x + this.tiltZ * z; }

  /** the lowest and highest ground round a ring of points (x, z pairs, metres), sampled along its sides every `every` m */
  span(ring: ArrayLike<number>, every = 2): [number, number] {
    if (!this.any) return [0, 0];
    let lo = Infinity, hi = -Infinity;
    const k = ring.length / 2;
    for (let i = 0; i < k; i++) {
      const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[((i + 1) % k) * 2], bz = ring[((i + 1) % k) * 2 + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / every));
      for (let s = 0; s < steps; s++) { const v = this.at(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps); if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    return [lo, hi];
  }

  /** calls `fn` with every leaf triangle of the network whose box meets (x0, z0)-(x1, z1), in metres: its three corners
   *  in metres and their heights; past the square, the four level regions round it as `fn(null, ...)` with a region code */
  leaves(x0: number, z0: number, x1: number, z1: number, fn: (c: Float64Array | null, region: number) => void) {
    const S = this.step, X0 = this.x0, Z0 = this.z0, n = this.n, h = this.h, m = n - 1;
    const c = new Float64Array(9);
    // (beyond the square: left, right, above and below it, the last two between its sides)
    if (x0 < X0) fn(null, 0);
    if (x1 > this.x1) fn(null, 1);
    if (z0 < Z0 && x1 >= X0 && x0 <= this.x1) fn(null, 2);
    if (z1 > this.z1 && x1 >= X0 && x0 <= this.x1) fn(null, 3);
    const gx0 = (x0 - X0) / S, gy0 = (z0 - Z0) / S, gx1 = (x1 - X0) / S, gy1 = (z1 - Z0) / S;
    if (gx1 < 0 || gy1 < 0 || gx0 > m || gy0 > m) return;
    const visit = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
      if (Math.max(ax, bx, cx) < gx0 || Math.min(ax, bx, cx) > gx1 || Math.max(ay, by, cy) < gy0 || Math.min(ay, by, cy) > gy1) return;
      if (this.splits(ax, ay, bx, by, cx, cy)) {
        const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
        visit(cx, cy, ax, ay, mx, my);
        visit(bx, by, cx, cy, mx, my);
        return;
      }
      c[0] = X0 + ax * S; c[1] = Z0 + ay * S; c[2] = h[ay * n + ax];
      c[3] = X0 + bx * S; c[4] = Z0 + by * S; c[5] = h[by * n + bx];
      c[6] = X0 + cx * S; c[7] = Z0 + cy * S; c[8] = h[cy * n + cx];
      fn(c, -1);
    };
    visit(0, 0, m, m, m, 0);
    visit(m, m, 0, 0, 0, m);
  }

  /** how many triangles the network has */
  count() {
    let k = 0;
    if (this.any) this.leaves(this.x0, this.z0, this.x1, this.z1, (c) => { if (c) k++; });
    return k;
  }

  /** the half planes of a level region past the square (see `leaves`): [nx, nz, d] with nx x + nz z <= d inside */
  region(r: number): number[][] {
    const { x0, z0, x1, z1 } = this;
    if (r === 0) return [[1, 0, x0]];
    if (r === 1) return [[-1, 0, -x1]];
    if (r === 2) return [[0, 1, z0], [-1, 0, -x0], [1, 0, x1]];
    return [[0, -1, -z1], [-1, 0, -x0], [1, 0, x1]];
  }
}

/** the height at (px, py) of the plane through three points (grid coordinates) */
function planeAt(ax: number, ay: number, ha: number, bx: number, by: number, hb: number, cx: number, cy: number, hc: number, px: number, py: number) {
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  const wa = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
  const wb = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
  return wa * ha + wb * hb + (1 - wa - wb) * hc;
}

/** the network's split errors: per node, the largest error of the triangles whose long side it halves, and of their
 *  children (finest triangles first; a triangle's corners from its number in the implicit tree) */
function errors(h: Float32Array, n: number) {
  const tile = n - 1, count = tile * tile * 2 - 2, parents = count - tile * tile;
  const err = new Float32Array(n * n);
  for (let i = count - 1; i >= 0; i--) {
    let id = i + 2, ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0;
    if (id & 1) { bx = by = cx = tile; } else { ax = ay = cy = tile; }
    while ((id >>= 1) > 1) {
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
      cx = mx; cy = my;
    }
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1, mid = my * n + mx;
    const e = Math.abs((h[ay * n + ax] + h[by * n + bx]) / 2 - h[mid]);
    let v = Math.max(err[mid], e);
    if (i < parents) {
      const lx = (ax + cx) >> 1, ly = (ay + cy) >> 1, rx = (bx + cx) >> 1, ry = (by + cy) >> 1;
      v = Math.max(v, err[ly * n + lx], err[ry * n + rx]);
    }
    err[mid] = v;
  }
  return err;
}

// ---------------- draping ----------------

/** one per-vertex attribute of a mesh to drape: its array, its size, and whether new vertices take it blended from
 *  the triangle's corners ('lerp') or from the nearest corner ('pick': kinds, materials) */
export interface DrapeAttr { a: Float32Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Int32Array; size: number; mode: 'lerp' | 'pick' }
export interface Draped { position: Float32Array; index: Uint32Array; attrs: DrapeAttr['a'][]; split: number; added: number }

type TA = DrapeAttr['a'];
const like = (a: TA, n: number): TA => new (a.constructor as new (n: number) => TA)(n);

/**
 * Lays a mesh built on level ground (y over the ground, x and z in metres) onto the ground: each triangle that lies
 * in one face of the network keeps its corners, each one across faces is cut along the network's edges (one seen
 * edge-on, as a kerb's face, along the lines where the faces meet under it) and its pieces keep the triangle's
 * winding; every vertex is then lifted by `lift(x, y, z)` (the ground's height there, by default). New vertices take
 * the attributes blended from the triangle's corners; a vertex made on a triangle's side is shared with the triangle
 * across that side.
 */
export function drape(g: Ground, position: Float32Array, index: Uint32Array, attrs: DrapeAttr[] = [], lift?: (x: number, y: number, z: number) => number): Draped {
  const L = lift ?? ((x: number, _y: number, z: number) => g.at(x, z));
  if (!g.any) return { position, index, attrs: attrs.map((t) => t.a), split: 0, added: 0 };
  const P: number[] = [];
  const A: number[][] = attrs.map(() => []);
  const nv = position.length / 3;
  const out: number[] = [];
  const shared = new Map<string, number>();
  let split = 0;
  // (the face a point lies in, as a number: its corners a and b on the grid; past the square, the region round it)
  const tri = new Int32Array(6), N1 = g.n;
  const leafKey = (x: number, z: number) => {
    if (x < g.x0) return -1; if (x > g.x1) return -2; if (z < g.z0) return -3; if (z > g.z1) return -4;
    g.leaf((x - g.x0) / g.step, (z - g.z0) / g.step, tri);
    return ((tri[0] * N1 + tri[1]) * N1 + tri[2]) * N1 + tri[3];
  };
  const vx = new Float64Array(3), vy = new Float64Array(3), vz = new Float64Array(3);
  // (a new vertex: its place and its weights on the triangle's corners i0, i1, i2)
  const newVertex = (ids: number[], x: number, y: number, z: number, w: number[]) => {
    // (on a side of the triangle: shared by its two corners' ids and its place)
    let side = -1;
    for (let k = 0; k < 3; k++) if (Math.abs(w[k]) < 1e-9) side = k;
    let key: string | null = null;
    if (side >= 0) {
      const p = ids[(side + 1) % 3], q = ids[(side + 2) % 3];
      key = `${Math.min(p, q)},${Math.max(p, q)},${Math.round(x * 1000)},${Math.round(z * 1000)},${Math.round(y * 1000)}`;
      const had = shared.get(key);
      if (had !== undefined) return had;
    }
    const id = nv + P.length / 3;
    P.push(x, y, z);
    attrs.forEach((t, ai) => {
      const s = t.size, arr = A[ai];
      if (t.mode === 'pick') { const k = w[0] >= w[1] && w[0] >= w[2] ? 0 : w[1] >= w[2] ? 1 : 2; for (let c = 0; c < s; c++) arr.push(t.a[ids[k] * s + c]); }
      else for (let c = 0; c < s; c++) arr.push(t.a[ids[0] * s + c] * w[0] + t.a[ids[1] * s + c] * w[1] + t.a[ids[2] * s + c] * w[2]);
    });
    if (key) shared.set(key, id);
    return id;
  };

  for (let t = 0; t < index.length; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]];
    for (let k = 0; k < 3; k++) { vx[k] = position[ids[k] * 3]; vy[k] = position[ids[k] * 3 + 1]; vz[k] = position[ids[k] * 3 + 2]; }
    const k0 = leafKey(vx[0], vz[0]);
    if (k0 === leafKey(vx[1], vz[1]) && k0 === leafKey(vx[2], vz[2])) { out.push(ids[0], ids[1], ids[2]); continue; }
    // (the triangle in its own plane: on the ground's plan where it has an area there, else along its run and up)
    const area = (vx[1] - vx[0]) * (vz[2] - vz[0]) - (vx[2] - vx[0]) * (vz[1] - vz[0]);
    const flat = Math.abs(area) > 1e-6;
    let ux = 1, uz = 0;
    if (!flat) {
      // (edge-on: the run's direction, from its two farthest corners on the plan)
      let best = -1;
      for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) { const d = Math.hypot(vx[b] - vx[a], vz[b] - vz[a]); if (d > best) { best = d; ux = (vx[b] - vx[a]) / (d || 1); uz = (vz[b] - vz[a]) / (d || 1); } }
      if (best < 1e-6) { out.push(ids[0], ids[1], ids[2]); continue; }
    }
    split++;
    // corners as [x, y, z, w0, w1, w2]
    const corners = [0, 1, 2].map((k) => [vx[k], vy[k], vz[k], k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]);
    let minX = Math.min(vx[0], vx[1], vx[2]), maxX = Math.max(vx[0], vx[1], vx[2]), minZ = Math.min(vz[0], vz[1], vz[2]), maxZ = Math.max(vz[0], vz[1], vz[2]);
    const pieces: number[][][] = [];
    const clipBy = (poly: number[][], planes: number[][]) => {
      let cur = poly;
      for (const [nx, nz, d] of planes) {
        if (cur.length < 3 && flat) return [];
        const next: number[][] = [];
        for (let i = 0; i < cur.length; i++) {
          const p = cur[i], q = cur[(i + 1) % cur.length];
          const sp = d - (nx * p[0] + nz * p[2]), sq = d - (nx * q[0] + nz * q[2]);
          if (sp >= 0) next.push(p);
          if ((sp >= 0) !== (sq >= 0)) { const s = sp / (sp - sq); next.push(p.map((v, k) => v + (q[k] - v) * s)); }
        }
        cur = next;
      }
      return cur;
    };
    g.leaves(minX - 1e-6, minZ - 1e-6, maxX + 1e-6, maxZ + 1e-6, (c, region) => {
      let planes: number[][];
      if (c) {
        // (the face's three sides as half planes, its inside where n . p <= d)
        const s = (c[3] - c[0]) * (c[7] - c[1]) - (c[6] - c[0]) * (c[4] - c[1]) > 0 ? 1 : -1;
        planes = [[0, 3], [3, 6], [6, 0]].map(([a, b]) => { const ex = c[b] - c[a], ez = c[b + 1] - c[a + 1], nx = ez * s, nz = -ex * s; return [nx, nz, nx * c[a] + nz * c[a + 1]]; });
      } else planes = g.region(region);
      if (flat) {
        const poly = clipBy(corners, planes);
        if (poly.length >= 3) pieces.push(poly);
      } else {
        // (edge-on: the run's stretch over this face, as the part of the run's line inside it)
        let lo = -Infinity, hi = Infinity;
        const s0 = ux * vx[0] + uz * vz[0];
        for (const [nx, nz, d] of planes) {
          const a = nx * ux + nz * uz, b = d - (nx * vx[0] + nz * vz[0]) + a * 0;
          // (points on the line: p = v0 + u (s - s0); inside where a (s - s0) <= b)
          if (Math.abs(a) < 1e-12) { if (b < 0) { lo = Infinity; } continue; }
          if (a > 0) hi = Math.min(hi, s0 + b / a); else lo = Math.max(lo, s0 + b / a);
        }
        if (lo < hi) {
          const poly = clipBy(clipBy(corners, [[-ux, -uz, -lo]]), [[ux, uz, hi]]);
          if (poly.length >= 3) pieces.push(poly);
        }
      }
    });
    for (const poly of pieces) {
      const vid = poly.map((p) => {
        for (let k = 0; k < 3; k++) if (Math.abs(p[3 + k] - 1) < 1e-9) return ids[k];
        return newVertex(ids, p[0], p[1], p[2], [p[3], p[4], p[5]]);
      });
      for (let k = 1; k + 1 < vid.length; k++) if (vid[0] !== vid[k] && vid[k] !== vid[k + 1] && vid[0] !== vid[k + 1]) out.push(vid[0], vid[k], vid[k + 1]);
    }
  }
  const total = nv + P.length / 3;
  const pos = new Float32Array(total * 3);
  pos.set(position);
  pos.set(P, nv * 3);
  for (let i = 0; i < total; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; pos[i * 3 + 1] = y + L(x, y, z); }
  const outAttrs = attrs.map((t, ai) => { const a = like(t.a, total * t.size); a.set(t.a); (a as any).set(A[ai], nv * t.size); return a; });
  return { position: pos, index: Uint32Array.from(out), attrs: outAttrs, split, added: total - nv };
}
