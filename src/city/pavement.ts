// Raised pavements and granite kerbs for the redesign (?v=next): new geometry beside the flat street surface.
// The drivable ground mesh is not touched; the kerb line is the asphalt outline the car already drives inside.
//
//  - pavement = the pavement band of the map minus the roadway minus the tram corridors, lifted to kerb height,
//    with a vertical face on every edge;
//  - kerb = a granite prism along every edge of the roadway (not on map-tile seams, not across tram tracks),
//    with a coordinate along the kerb so the stones can be jointed;
//  - gutter = a soft dark band on the roadway at the foot of the kerb.
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';
import type { CityFile } from './data';
import { F32, U8, U32, offsetRing, signedArea, type Ring } from './geomUtil';
import { Surface } from '../sim/surface';

export const KERB_H = 0.15;
/** the longest edge left in a ramp down to a crossing (m) */
const RAMP_STEP = 1.6;
const KERB_W = 0.3;
/** a dropped kerb's upstand at a crossing, the lean of a stone's face, where its top begins, and the round of its arris (m) */
const KERB_LOW = 0.04, KERB_LEAN = 0.01, KERB_ARRIS = 0.035, KERB_ROUND = 0.028;
/**
 * the built gutter's width, and where its row starts in the tram bed's across coordinate: there a course of blocks
 * is 0.62 across (odd courses shifted 0.31) and the stone is darkened as beside a rail (0.64 to 0.8), so from 0.64
 * the row is one block across, darkest at the kerb's foot
 */
const GUTTER_W = 0.3, GUTTER_V = 0.64;

export interface PaveBuffers { position: Float32Array; normal: Float32Array; uv: Float32Array; kind: Uint8Array; index: Uint32Array }
export interface GutterBuffers { position: Float32Array; alpha: Uint8Array; index: Uint32Array }
export interface Pavement { pave: PaveBuffers; kerb: PaveBuffers; bed: PaveBuffers; bedDepth: PaveBuffers; bedApron: PaveBuffers; gutter: GutterBuffers; stats: { paveTris: number; kerbTris: number; kerbSpikes: number } }

type Pt = { X: number; Y: number };

/** the world lead's switches for this build (?world=..., read by the city's worker) */
export interface PaveSwitches {
  /** kerb and pavement come down at every zebra */
  drops: boolean;
  /** a row of granite blocks laid along the kerb's foot, the gutter as built */
  gutter: boolean;
}
export function pavementSwitches(list: string[]): PaveSwitches {
  // (the gutter's row stays behind its switch: it does not read from the car at 1:1, design/WORLD.md, sixth sitting)
  // (the drops are built only with `drops` until they are cheap: meshed at 1.6 m they add some 4 s to this worker
  // under node and 0.9 million triangles)
  return { drops: list.includes('drops'), gutter: list.includes('gutter') };
}

class Mesh {
  p = new F32(); n = new F32(); uv = new F32(); kind = new U8(); idx = new U32();
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, kind: number) {
    this.p.p3(x, y, z); this.n.p3(nx, ny, nz); this.uv.p2(u, w);
    this.kind.p4(kind, 0, 0, 0);
    return this.p.n / 3 - 1;
  }
  out(): PaveBuffers {
    // (kind is one byte per vertex: keep the first of every four)
    const k4 = this.kind.out(), k = new Uint8Array(k4.length / 4);
    for (let i = 0; i < k.length; i++) k[i] = k4[i * 4];
    return { position: this.p.out(), normal: this.n.out(), uv: this.uv.out(), kind: k, index: this.idx.out() };
  }
}

/** a mesh's copy, to add to without touching the one it was taken from */
function copyMesh(m: Mesh): Mesh {
  const c = new Mesh();
  c.p.a = m.p.a.slice(); c.p.n = m.p.n; c.n.a = m.n.a.slice(); c.n.n = m.n.n; c.uv.a = m.uv.a.slice(); c.uv.n = m.uv.n;
  c.kind.a = m.kind.a.slice(); c.kind.n = m.kind.n; c.idx.a = m.idx.a.slice(); c.idx.n = m.idx.n;
  return c;
}
/** the tram beds of a map's tracks, by the map's own list of them */
const bedCache = new WeakMap<object, ReturnType<typeof trackBed>>();

type ExPoly = { outer: Pt[]; holes: Pt[][] };

/**
 * A cut's rings as polygons with their holes: an outer ring winds positively, a hole negatively, and each hole
 * belongs to the smallest outer that holds it (an island in a hole is an outer of its own, smaller than the hole).
 */
/** each polygon of a ring list on its own, its outer ring first, with the outer's box */
function polygonsOf(coords: number[], rings: number[]): { rings: Pt[][]; box: number[] }[] {
  const out: { rings: Pt[][]; box: number[] }[] = [];
  for (let i = 0; i < rings.length; ) {
    let st = rings[i];
    const lens = [rings[i + 1], ...rings.slice(i + 3, i + 3 + rings[i + 2])];
    i += 3 + rings[i + 2];
    const rs: Pt[][] = [];
    for (const len of lens) {
      const p: Pt[] = [];
      for (let k = 0; k < len; k++) p.push({ X: coords[(st + k) * 2], Y: coords[(st + k) * 2 + 1] });
      rs.push(p);
      st += len;
    }
    // (one entry for each, an empty one too, so that a list kept beside the rings, as the areas' kinds, still lines up)
    out.push({ rings: rs, box: ptBox(rs[0]) });
  }
  return out;
}
const ptBox = (r: Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { if (p.X < x0) x0 = p.X; if (p.X > x1) x1 = p.X; if (p.Y < y0) y0 = p.Y; if (p.Y > y1) y1 = p.Y; } return [x0, y0, x1, y1]; };
const boxesMeet = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

function exPolygons(rings: Pt[][]): ExPoly[] {
  const C = ClipperLib;
  const box = (r: Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { if (p.X < x0) x0 = p.X; if (p.X > x1) x1 = p.X; if (p.Y < y0) y0 = p.Y; if (p.Y > y1) y1 = p.Y; } return [x0, y0, x1, y1]; };
  const out: ExPoly[] = [], boxes: number[][] = [], areas: number[] = [];
  const CELL = 2000, cells = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  const holes: Pt[][] = [];
  for (const r of rings) {
    const a = C.Clipper.Area(r);
    if (a < 0) { holes.push(r); continue; }
    const b = box(r), n = out.length;
    out.push({ outer: r, holes: [] }); boxes.push(b); areas.push(a);
    for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[2] / CELL); i++) for (let j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++) {
      const k = key(i, j);
      let l = cells.get(k);
      if (!l) cells.set(k, (l = []));
      l.push(n);
    }
  }
  for (const h of holes) {
    const b = box(h);
    let best = -1;
    for (const n of cells.get(key(Math.floor(b[0] / CELL), Math.floor(b[1] / CELL))) ?? []) {
      const o = boxes[n];
      if (o[0] > b[0] || o[1] > b[1] || o[2] < b[2] || o[3] < b[3] || (best >= 0 && areas[n] >= areas[best])) continue;
      // (a point of the hole inside the outer, or on it where the hole touches its outer)
      let inside = 0;
      for (let q = 0; q < h.length && inside === 0; q++) inside = C.Clipper.PointInPolygon(h[q], out[n].outer);
      if (inside === 0) continue;
      best = n;
    }
    if (best >= 0) out[best].holes.push(h);
  }
  return out;
}

/** a zebra end's own kerb line: its lengths (start, run, length, metres along from the end at the start) and the pavement's side */
interface KerbLine { ax: number[]; az: number[]; dx: number[]; dz: number[]; len: number[]; u: number[]; side: number }

/**
 * Each zebra end's kerb as the roadway's outline draws it, over the length a drop reaches either side of the end
 * (`reach` m along). A crossing laid beside a rounded corner then drops the stone round the corner too, where a
 * drop laid out along the zebra's own square left it standing. The walk stops where the outline has turned by more
 * than a corner's quarter (a narrow island's nose: its far side stays high). null where no outline is near.
 */
function kerbLines(ends: number[], A: CityFile['asphalt'], reach: number): (KerbLine | null)[] {
  const Cc = A.coords, CELL = 4;
  const rings: { x: Float64Array; z: Float64Array }[] = [];
  for (let i = 0; i < A.rings.length; ) {
    let st = A.rings[i];
    const lens = [A.rings[i + 1], ...A.rings.slice(i + 3, i + 3 + A.rings[i + 2])];
    i += 3 + A.rings[i + 2];
    for (const n of lens) {
      const x = new Float64Array(n), z = new Float64Array(n);
      for (let k = 0; k < n; k++) { x[k] = Cc[(st + k) * 2] / 10; z[k] = Cc[(st + k) * 2 + 1] / 10; }
      rings.push({ x, z });
      st += n;
    }
  }
  // the outline's lengths in cells of 4 m, for the nearest length to each end
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 8192) * 16384 + (j + 8192);
  const want = new Set<number>();
  for (let e = 0; e < ends.length; e += 5) want.add(key(Math.floor(ends[e] / CELL), Math.floor(ends[e + 1] / CELL)));
  rings.forEach((r, ri) => {
    const n = r.x.length;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const i0 = Math.floor((Math.min(r.x[k], r.x[j]) - 2) / CELL), i1 = Math.floor((Math.max(r.x[k], r.x[j]) + 2) / CELL);
      const j0 = Math.floor((Math.min(r.z[k], r.z[j]) - 2) / CELL), j1 = Math.floor((Math.max(r.z[k], r.z[j]) + 2) / CELL);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 64) continue;
      for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) {
        const c = key(a, b);
        if (!want.has(c)) continue;
        let l = grid.get(c);
        if (!l) grid.set(c, (l = []));
        l.push(ri, k);
      }
    }
  });
  const out: (KerbLine | null)[] = [];
  for (let e = 0; e < ends.length; e += 5) {
    const ex = ends[e], ez = ends[e + 1], tx = ends[e + 2], tz = ends[e + 3], s = ends[e + 4];
    const l = grid.get(key(Math.floor(ex / CELL), Math.floor(ez / CELL)));
    let best = 1.5 * 1.5, br = -1, bk = -1, bt = 0;
    for (let q = 0; l && q < l.length; q += 2) {
      const r = rings[l[q]], k = l[q + 1], j = (k + 1) % r.x.length;
      const dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = Math.min(1, Math.max(0, ((ex - r.x[k]) * dx + (ez - r.z[k]) * dz) / l2));
      const d2 = (r.x[k] + dx * t - ex) ** 2 + (r.z[k] + dz * t - ez) ** 2;
      if (d2 < best) { best = d2; br = l[q]; bk = k; bt = t; }
    }
    if (br < 0) { out.push(null); continue; }
    const r = rings[br], n = r.x.length;
    const fx = r.x[bk] + (r.x[(bk + 1) % n] - r.x[bk]) * bt, fz = r.z[bk] + (r.z[(bk + 1) % n] - r.z[bk]) * bt;
    // walk the outline each way from the foot, up to `reach` along and a quarter turn and a bit
    const walk = (dir: 1 | -1) => {
      const px: number[] = [fx], pz: number[] = [fz];
      let k = dir > 0 ? (bk + 1) % n : bk, run = 0, hx = 0, hz = 0, turned = 0;
      for (let step = 0; step < n && run < reach; step++) {
        const x = r.x[k], z = r.z[k], lx = x - px[px.length - 1], lz = z - pz[pz.length - 1], ll = Math.hypot(lx, lz);
        if (ll < 1e-4) { k = (k + dir + n) % n; continue; }
        if (hx || hz) { turned += Math.abs(Math.atan2(hx * lz - hz * lx, hx * lx + hz * lz)); if (turned > 1.9) break; }
        hx = lx / ll; hz = lz / ll;
        if (run + ll > reach) { const f = (reach - run) / ll; px.push(px[px.length - 1] + lx * f); pz.push(pz[pz.length - 1] + lz * f); break; }
        px.push(x); pz.push(z); run += ll;
        k = (k + dir + n) % n;
      }
      return [px, pz] as const;
    };
    const [bx, bz] = walk(-1), [fx2, fz2] = walk(1);
    const xs0 = [...bx.slice(1).reverse(), ...fx2], zs0 = [...bz.slice(1).reverse(), ...fz2];
    // (the outline's arcs are fine-cut: kept to 2 cm, they need a few lengths, and every drop read walks them all;
    // the foot always stays)
    const keep = new Uint8Array(xs0.length);
    keep[0] = keep[xs0.length - 1] = keep[bx.length - 1] = 1;
    const dp = (a: number, b: number) => {
      const lx = xs0[b] - xs0[a], lz = zs0[b] - zs0[a], ll = Math.hypot(lx, lz) || 1;
      let worst = 0, at = -1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((xs0[i] - xs0[a]) * -lz + (zs0[i] - zs0[a]) * lx) / ll; if (d > worst) { worst = d; at = i; } }
      if (worst > 0.02) { keep[at] = 1; dp(a, at); dp(at, b); }
    };
    dp(0, bx.length - 1); dp(bx.length - 1, xs0.length - 1);
    const xs: number[] = [], zs: number[] = [];
    let footAt = 0;
    for (let i = 0; i < xs0.length; i++) if (keep[i]) { if (i === bx.length - 1) footAt = xs.length; xs.push(xs0[i]); zs.push(zs0[i]); }
    const L: KerbLine = { ax: [], az: [], dx: [], dz: [], len: [], u: [], side: 1 };
    let u = 0;
    for (let i = 0; i + 1 < xs.length; i++) {
      const dx = xs[i + 1] - xs[i], dz = zs[i + 1] - zs[i], len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      L.ax.push(xs[i]); L.az.push(zs[i]); L.dx.push(dx); L.dz.push(dz); L.len.push(len); L.u.push(u);
      u += len;
    }
    if (!L.len.length) { out.push(null); continue; }
    // (u is measured from the end itself; the pavement's side is the end's own, taken on the length at the foot)
    let u0 = 0;
    for (let i = 0; i < footAt; i++) u0 += Math.hypot(xs[i + 1] - xs[i], zs[i + 1] - zs[i]);
    let fi = 0;
    for (let i = 0; i < L.u.length; i++) { L.u[i] -= u0; if (L.u[i] <= 1e-6) fi = i; }
    L.side = (-L.dz[fi] * (-tz * s) + L.dx[fi] * (tx * s)) >= 0 ? 1 : -1;
    // (a kerb that runs straight past the end, as most do, is one length: the same to 4 cm, and quick to measure)
    const n0 = xs.length - 1, lx = xs[n0] - xs[0], lz = zs[n0] - zs[0], ll = Math.hypot(lx, lz);
    let bent = ll < 1e-3;
    for (let i = 1; i < n0 && !bent; i++) if (Math.abs(((xs[i] - xs[0]) * -lz + (zs[i] - zs[0]) * lx) / ll) > 0.04) bent = true;
    if (!bent && L.len.length > 1) {
      const u = L.u[0];
      L.ax = [xs[0]]; L.az = [zs[0]]; L.dx = [lx]; L.dz = [lz]; L.len = [ll]; L.u = [u];
    }
    out.push(L);
  }
  return out;
}

/**
 * Where the pavement comes down to the road. At each end of a zebra the kerb sinks over a metre of flare each
 * side to 4 cm for the width of the crossing, and the pavement behind it ramps up to its full height over a
 * metre and a half. One function of the plan gives the share of the drop at any point, and every mesh (kerb
 * stones, pavement top, edge faces) reads its heights from it, so they meet whatever their own vertices are.
 * `ends`: x, z, the kerb's direction (x, z) and the side the pavement lies on, five numbers each.
 */
function dropField(ends: number[], lines: (KerbLine | null)[] = []) {
  const HALF = 1.5, FLARE = 1.0, FLAT = KERB_W + 0.05, DEPTH = 1.8, CELL = 6;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 8192) * 16384 + (cz + 8192);
  for (let e = 0; e < ends.length; e += 5) {
    const k = key(Math.floor(ends[e] / CELL), Math.floor(ends[e + 1] / CELL));
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(e);
  }
  // (plane ramps, as they are laid: the meshes then need points only along the folds)
  const smooth = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  // where a point lies against an end's own kerb line: metres along it from the end (u) and behind it (v)
  const uv = [0, 0];
  const along = (L: KerbLine, x: number, z: number) => {
    let best = Infinity;
    const n = L.ax.length;
    for (let i = 0; i < n; i++) {
      const px = x - L.ax[i], pz = z - L.az[i];
      // (the first and last lengths run on past their ends, so the flare's far side is measured as on a straight kerb)
      let t = (px * L.dx[i] + pz * L.dz[i]) / L.len[i];
      if (i > 0) t = Math.max(t, 0);
      if (i < n - 1) t = Math.min(t, 1);
      const fx = px - L.dx[i] * t, fz = pz - L.dz[i] * t, d2 = fx * fx + fz * fz;
      if (d2 < best) { best = d2; uv[0] = L.u[i] + t * L.len[i]; uv[1] = (fx * -L.dz[i] + fz * L.dx[i]) / L.len[i] * L.side; }
    }
    return uv;
  };
  const drop = (x: number, z: number) => {
    let best = 0;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get(key(cx + i, cz + j));
      if (!l) continue;
      for (const e of l) {
        const px = x - ends[e], pz = z - ends[e + 1];
        let u: number, v: number;
        const L = lines[e / 5];
        if (L) {
          if (px * px + pz * pz > 16) continue;
          [u, v] = along(L, x, z);
        } else {
          const tx = ends[e + 2], tz = ends[e + 3], s = ends[e + 4];
          u = px * tx + pz * tz; v = (px * -tz + pz * tx) * s;
        }
        if (v < -1.3 || v > DEPTH || Math.abs(u) > HALF + FLARE) continue;
        best = Math.max(best, (1 - smooth(HALF, HALF + FLARE, Math.abs(u))) * (1 - smooth(FLAT, DEPTH, v)));
      }
    }
    return best;
  };
  /** may the stretch a to b pass through a ramp */
  const near = (ax: number, az: number, bx: number, bz: number) => {
    if (!ends.length) return false;
    const x0 = Math.floor((Math.min(ax, bx) - 3) / CELL), x1 = Math.floor((Math.max(ax, bx) + 3) / CELL);
    const z0 = Math.floor((Math.min(az, bz) - 3) / CELL), z1 = Math.floor((Math.max(az, bz) + 3) / CELL);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) return true;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const l = grid.get(key(i, j));
      if (!l) continue;
      for (const e of l) {
        const t = Math.min(1, Math.max(0, ((ends[e] - ax) * dx + (ends[e + 1] - az) * dz) / l2));
        if (Math.hypot(ax + dx * t - ends[e], az + dz * t - ends[e + 1]) < (lines[e / 5] ? 3.7 : 3.1)) return true;
      }
    }
    return false;
  };
  /** is the drop a plane along a to b, to a centimetre (read at its quarter points) */
  const plane = (ax: number, az: number, bx: number, bz: number) => {
    const a = drop(ax, az), b = drop(bx, bz);
    for (const t of [0.25, 0.5, 0.75]) if (Math.abs(drop(ax + (bx - ax) * t, az + (bz - az) * t) - (a + (b - a) * t)) > 0.08) return false;
    return true;
  };
  /** where to cut the stretch a to b so that it follows the ramps' folds to half a metre and whole outside them: shares of its length, ending at 1 */
  const cuts = (ax: number, az: number, bx: number, bz: number) => {
    const out: number[] = [];
    const walk = (t0: number, t1: number) => {
      const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (l <= 0.5 || !near(x0, z0, x1, z1) || (l <= 2.4 && plane(x0, z0, x1, z1))) { out.push(t1); return; }
      const m = (t0 + t1) / 2;
      walk(t0, m); walk(m, t1);
    };
    walk(0, 1);
    return out;
  };
  /** the ramps as rectangles in the clipper's units (decimetres), a little larger than where the drop is felt */
  const zones = () => {
    const out: Pt[][] = [];
    const U = HALF + FLARE + 0.2, V0 = -1, V1 = DEPTH + 0.2;
    // (every piece wound the same way, so the clip's non-zero fill takes them as one)
    const ccw = (r: Pt[]) => {
      let a = 0;
      for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p.X * q.Y - q.X * p.Y; }
      if (Math.abs(a) > 0) out.push(a > 0 ? r : r.reverse());
    };
    const P = (x: number, z: number) => ({ X: Math.round(x * 10), Y: Math.round(z * 10) });
    for (let e = 0; e < ends.length; e += 5) {
      const L = lines[e / 5];
      if (!L) {
        const tx = ends[e + 2], tz = ends[e + 3], s = ends[e + 4], nx = -tz * s, nz = tx * s;
        const at = (u: number, v: number) => P(ends[e] + tx * u + nx * v, ends[e + 1] + tz * u + nz * v);
        out.push([at(-U, V0), at(U, V0), at(U, V1), at(-U, V1)]);
        continue;
      }
      // (along a kerb that turns: a band on each of its lengths within reach, and the wedges between them at each turn)
      const n = L.ax.length;
      for (let i = 0; i < n; i++) {
        let t0 = (-U - L.u[i]) / L.len[i], t1 = (U - L.u[i]) / L.len[i];
        if (i > 0) t0 = Math.max(t0, 0);
        if (i < n - 1) t1 = Math.min(t1, 1);
        if (t1 <= t0) continue;
        const nx = (-L.dz[i] / L.len[i]) * L.side, nz = (L.dx[i] / L.len[i]) * L.side;
        const at = (t: number, v: number) => P(L.ax[i] + L.dx[i] * t + nx * v, L.az[i] + L.dz[i] * t + nz * v);
        ccw([at(t0, V0), at(t1, V0), at(t1, V1), at(t0, V1)]);
        if (i > 0 && Math.abs(L.u[i]) < U) {
          const mx = (-L.dz[i - 1] / L.len[i - 1]) * L.side, mz = (L.dx[i - 1] / L.len[i - 1]) * L.side, x = L.ax[i], z = L.az[i];
          ccw([P(x, z), P(x + mx * V1, z + mz * V1), P(x + nx * V1, z + nz * V1)]);
          ccw([P(x, z), P(x + mx * V0, z + mz * V0), P(x + nx * V0, z + nz * V0)]);
        }
      }
    }
    return out;
  };
  /**
   * Tactile paving behind each dropped kerb (`emit` a quad's four corners: x, z): a band 60 cm deep the crossing's
   * width, laid over the ramp, in 40 cm lengths that follow the kerb's own line round a corner.
   */
  const tactile = (emit: (q: number[], u0: number, u1: number) => void) => {
    const V0 = KERB_W + 0.03, V1 = KERB_W + 0.63, W = 1.4, STEP = 0.4;
    for (let e = 0; e < ends.length; e += 5) {
      const L = lines[e / 5];
      // a point at u along the end's kerb line and v behind it
      const at = (u: number, v: number): [number, number] => {
        if (!L) {
          const tx = ends[e + 2], tz = ends[e + 3], s = ends[e + 4];
          return [ends[e] + tx * u - tz * s * v, ends[e + 1] + tz * u + tx * s * v];
        }
        let i = 0;
        while (i < L.u.length - 1 && L.u[i + 1] <= u) i++;
        const t = (u - L.u[i]) / L.len[i], nx = (-L.dz[i] / L.len[i]) * L.side, nz = (L.dx[i] / L.len[i]) * L.side;
        return [L.ax[i] + L.dx[i] * t + nx * v, L.az[i] + L.dz[i] * t + nz * v];
      };
      for (let u = -W; u < W - 1e-6; u += STEP) {
        const u1 = Math.min(W, u + STEP);
        emit([...at(u, V0), ...at(u1, V0), ...at(u1, V1), ...at(u, V1)], u, u1);
      }
    }
  };
  return { drop, near, cuts, plane, zones, tactile };
}

/**
 * Splits at its middle every edge longer than `max` along which the height is not a plane and any edge over `cap` m, the same on both sides of it, so the mesh stays closed.
 */
function refine(flat: number[], tri: number[], max: number, plane: (ax: number, az: number, bx: number, bz: number) => boolean, cap: number) {
  const mids = new Map<number, number>();
  const mid = (a: number, b: number) => {
    const k = a < b ? a * 1048576 + b : b * 1048576 + a;
    let m = mids.get(k);
    if (m === undefined) { m = flat.length / 2; flat.push((flat[a * 2] + flat[b * 2]) / 2, (flat[a * 2 + 1] + flat[b * 2 + 1]) / 2); mids.set(k, m); }
    return m;
  };
  const out: number[] = [], todo = tri.slice(), limit = flat.length + 60000;
  const len2 = (a: number, b: number) => (flat[a * 2] - flat[b * 2]) ** 2 + (flat[a * 2 + 1] - flat[b * 2 + 1]) ** 2;
  while (todo.length) {
    const c = todo.pop()!, b = todo.pop()!, a = todo.pop()!;
    const ab = len2(a, b), bc = len2(b, c), ca = len2(c, a);
    // (a triangle with no area has nothing to show, and splitting one never ends: its corners lie on one line)
    if (Math.abs((flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2])) < 2e-4) continue;
    // (the longest edge that needs it: a rule of the edge alone, so both triangles on it agree)
    const needs = (p: number, q: number, l2: number) => l2 > max * max && (l2 > cap * cap || !plane(flat[p * 2], flat[p * 2 + 1], flat[q * 2], flat[q * 2 + 1]));
    const nab = needs(a, b, ab) ? ab : 0, nbc = needs(b, c, bc) ? bc : 0, nca = needs(c, a, ca) ? ca : 0, m = Math.max(nab, nbc, nca);
    if (m === 0 || flat.length > limit) { out.push(a, b, c); continue; }
    if (m === nab) { const p = mid(a, b); todo.push(a, p, c, p, b, c); }
    else if (m === nbc) { const p = mid(b, c); todo.push(a, b, p, a, p, c); }
    else { const p = mid(c, a); todo.push(a, b, p, p, b, c); }
  }
  return out;
}

/**
 * A ring of the roadway's outline as the kerb follows it: its points (m), its place among its polygon's rings
 * (0: the outer), and whether the length from point k to point j lies on a map tile's seam, where no kerb stands.
 */
interface Outline { r: Ring; li: number; seam: (k: number, j: number) => boolean }
/** The roadway's outline ring by ring, without the scatters and jogs a kerb passes by: the kerb stones and the pavements' street frame are both laid along these. */
function outlineRings(A: CityFile['asphalt']): Outline[] {
  const Cc = A.coords, out: Outline[] = [];
  for (let i = 0; i < A.rings.length; ) {
    let st = A.rings[i];
    const lens = [A.rings[i + 1], ...A.rings.slice(i + 3, i + 3 + A.rings[i + 2])];
    i += 3 + A.rings[i + 2];
    for (let li = 0; li < lens.length; li++) {
      const len0 = lens[li], s0 = st;
      const r: Ring = { x: [], z: [] };
      // (which point of the outline each of the kerb's is)
      const oi: number[] = [];
      for (let k = 0; k < len0; k++) { r.x.push(Cc[(st + k) * 2] / 10); r.z.push(Cc[(st + k) * 2 + 1] / 10); oi.push(k); }
      const seam = (k: number, j: number) => {
        const a = (s0 + oi[k]) * 2, b = (s0 + oi[j]) * 2;
        return (Cc[a] === Cc[b] && Cc[a] % 2500 === 0) || (Cc[a + 1] === Cc[b + 1] && Cc[a + 1] % 2500 === 0);
      };
      // The map's decimetre grid leaves the outline in places a scatter of points a few centimetres apart that
      // turn back on themselves (at -168, 1305 nine within 40 cm): a point within 15 cm of the last one kept is
      // passed by (never one on a tile's seam), and the kerb follows the line they make.
      {
        const onSeam = (k: number) => { const a = (s0 + oi[k]) * 2; return Cc[a] % 2500 === 0 || Cc[a + 1] % 2500 === 0; };
        let last = 0;
        for (let k = 1; k < r.x.length && r.x.length > 4; k++) {
          if (!onSeam(k) && Math.hypot(r.x[k] - r.x[last], r.z[k] - r.z[last]) < 0.15) { r.x.splice(k, 1); r.z.splice(k, 1); oi.splice(k, 1); k--; }
          else last = k;
        }
      }
      // The outline is a union of road shapes and carries jogs where two of them meet: a step of a few
      // centimetres taken in a length not much longer than the stone is deep. A kerb laid along one stands out as a
      // barb each side of the line. The kerb passes them by (the roadway keeps them: nothing that is driven on moves).
      for (let pass = 0; pass < 6; pass++) {
        let cut = false;
        for (let k = 0; k < r.x.length && r.x.length > 4; k++) {
          const n = r.x.length, p = (k + n - 1) % n, q = (k + 1) % n;
          const ax = r.x[k] - r.x[p], az = r.z[k] - r.z[p], bx = r.x[q] - r.x[k], bz = r.z[q] - r.z[k];
          const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
          // (a point on a map tile's seam stays: the lengths along a seam carry no kerb, and must go on being told apart)
          if (Math.min(la, lb) >= 0.45 || seam(p, k) || seam(k, q)) continue;
          // (a tight turn, not a step of an arc; and the line moves less than 30 cm by leaving the point out)
          if (la > 0 && lb > 0 && (ax * bx + az * bz) / (la * lb) > 0.35) continue;
          const cx = r.x[q] - r.x[p], cz = r.z[q] - r.z[p], lc = Math.hypot(cx, cz);
          const dev = lc > 1e-6 ? Math.abs(ax * cz - az * cx) / lc : la;
          if (dev > 0.3) continue;
          r.x.splice(k, 1); r.z.splice(k, 1); oi.splice(k, 1); k--; cut = true;
        }
        if (!cut) break;
      }
      out.push({ r, li, seam });
      st += len0;
    }
  }
  return out;
}

/**
 * Turns a polygon's triangles (as earcut leaves them: fans of slivers as long as the street) into the ones that
 * keep to their own neighbourhood, by flipping every inner edge whose two triangles would be squarer cut the other
 * way (Lawson's flips: the result is the constrained Delaunay triangulation, the outline untouched). A triangle
 * without area, three points of one straight kerb, is flipped away where its neighbour allows.
 */
function squarer(flat: number[], tri: number[]) {
  const n = tri.length, he = new Int32Array(n).fill(-1), open = new Map<number, number>();
  const nx = (e: number) => (e % 3 === 2 ? e - 2 : e + 1), pv = (e: number) => (e % 3 === 0 ? e + 2 : e - 1);
  for (let e = 0; e < n; e++) {
    const a = tri[e], b = tri[nx(e)], o = open.get(b * 4194304 + a);
    if (o !== undefined) { he[e] = o; he[o] = e; open.delete(b * 4194304 + a); } else open.set(a * 4194304 + b, e);
  }
  const area = (a: number, b: number, c: number) => (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]);
  const todo: number[] = [];
  for (let e = 0; e < n; e++) if (he[e] > e) todo.push(e);
  for (let flips = 0; todo.length && flips < n * 12; ) {
    const e = todo.pop()!, o = he[e];
    if (o < 0) continue;
    // the edge a to b, c across it on this side and d on the other
    const a = tri[e], b = tri[nx(e)], c = tri[pv(e)], d = tri[pv(o)];
    const t = area(a, b, c), w = t >= 0 ? 1 : -1;
    // (cut from c to d instead, both halves must lie the way these do)
    if (area(a, d, c) * w <= 1e-7 || area(d, b, c) * w <= 1e-7) continue;
    if (Math.abs(t) > 1e-7 && Math.abs(area(b, a, d)) > 1e-7) {
      const ax = flat[a * 2] - flat[d * 2], ay = flat[a * 2 + 1] - flat[d * 2 + 1], bx = flat[b * 2] - flat[d * 2], by = flat[b * 2 + 1] - flat[d * 2 + 1], cx = flat[c * 2] - flat[d * 2], cy = flat[c * 2 + 1] - flat[d * 2 + 1];
      const al = ax * ax + ay * ay, bl = bx * bx + by * by, cl = cx * cx + cy * cy;
      const inside = (ax * (by * cl - bl * cy) - ay * (bx * cl - bl * cx) + al * (bx * cy - by * cx)) * w;
      if (inside <= 1e-9 * (al + bl + cl) * (al + bl + cl)) continue;
    }
    // this side becomes (a, d, c) and the other (b, c, d): the edge a to d comes over from the other side, b to c
    // goes over to it, and the cut from d to c lies between them
    const eb = nx(e), oa = nx(o), ha = he[oa], hb = he[eb];
    const link = (x: number, y: number) => { he[x] = y; if (y >= 0) he[y] = x; };
    tri[eb] = d; tri[oa] = c;
    link(e, ha); link(o, hb); link(eb, oa);
    flips++;
    todo.push(e, pv(e), o, pv(o));
  }
  return tri;
}

/** how far from a kerb a pavement is still laid out against it, and how far a kerb may stray from a straight line and still be one run (m) */
const FRAME_REACH = 8, RUN_STRAY = 0.1;
/** the old city, where the pavements are stone: the Duomo and the reach round it (m), as the map build has it */
const STONE_TOWN = [118, 647, 900];

/**
 * The street frame of the pavements' tops: at any point, the run of kerb it lies against, the metres along that
 * run and the metres behind it, so paving can be laid in courses square to the kerb whichever way the street
 * runs. A run is a stretch of the roadway's outline that keeps within 10 cm of one straight line, and its frame
 * is that line's, carried on past both its ends: nothing in it is stretched or bent. Round a bend each length of
 * kerb is a run of its own, and the paving turns as stone is laid round one, wedge by wedge, each wedge square to
 * its own kerb and cut along a straight joint where it meets the next: the line through the point where two runs
 * meet that halves the angle between them. Runs that follow one another along a kerb are a line of kerb (`line`).
 * Metres along are the kerb stones' own, less a whole number of metres for each line of kerb: a joint of the paving
 * can meet a joint of the kerb, and a course runs on through the joint between two runs.
 */
function streetFrame(outlines: Outline[]) {
  // each length of kerb (start, direction, length, its run), hashed in 4 m cells; each run (start, direction, toward the pavement, metres along at its start)
  const ax: number[] = [], az: number[] = [], dx: number[] = [], dz: number[] = [], sl: number[] = [], run: number[] = [];
  const rx: number[] = [], rz: number[] = [], rdx: number[] = [], rdz: number[] = [], rs: number[] = [], ru: number[] = [], stone: boolean[] = [], line: number[] = [];
  let lines = 0;
  const cells = new Map<number, number[]>();
  const cellOf = (i: number, j: number) => (i + 8192) * 16384 + (j + 8192);
  for (const { r, li, seam } of outlines) {
    const n = r.x.length;
    if (n < 3) continue;
    const sign = (signedArea(r) > 0 ? 1 : -1) * (li > 0 ? -1 : 1);
    const len: number[] = [], ok: boolean[] = [], at: number[] = [];
    let total = 0;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, l = Math.hypot(r.x[j] - r.x[k], r.z[j] - r.z[k]);
      len.push(l); ok.push(l >= 0.02 && !seam(k, j)); at.push(total);
      if (l >= 0.02) total += l;
    }
    for (let k = 0, joined = false, base = 0; k < n; ) {
      if (!ok[k]) { k++; joined = false; continue; }
      // the run from point k: as many lengths as keep to the line from its first point to its last
      let e = k + 1;
      for (; e < n && ok[e]; e++) {
        const cx = r.x[(e + 1) % n] - r.x[k], cz = r.z[(e + 1) % n] - r.z[k], cl = Math.hypot(cx, cz);
        let stray = cl < 0.5;
        for (let q = k + 1; q <= e && !stray; q++) stray = Math.abs((r.x[q] - r.x[k]) * cz - (r.z[q] - r.z[k]) * cx) > RUN_STRAY * cl || (r.x[q] - r.x[q - 1]) * cx + (r.z[q] - r.z[q - 1]) * cz <= 0;
        if (stray) break;
      }
      const ex = r.x[e % n] - r.x[k], ez = r.z[e % n] - r.z[k], el = Math.hypot(ex, ez) || 1, id = rx.length;
      rx.push(r.x[k]); rz.push(r.z[k]); rdx.push(ex / el); rdz.push(ez / el); rs.push(sign);
      // (metres along run on through a line of kerb's joints: the courses of two runs meet at the kerb, and part only with depth)
      if (!joined) { lines++; base = Math.floor(at[k]); }
      ru.push(at[k] - base);
      line.push(lines - 1);
      joined = true;
      stone.push(Math.hypot(r.x[k] + ex / 2 - STONE_TOWN[0], r.z[k] + ez / 2 - STONE_TOWN[1]) < STONE_TOWN[2]);
      for (let q = k; q < e; q++) {
        const j = (q + 1) % n, si = ax.length;
        ax.push(r.x[q]); az.push(r.z[q]); dx.push((r.x[j] - r.x[q]) / len[q]); dz.push((r.z[j] - r.z[q]) / len[q]); sl.push(len[q]); run.push(id);
        const seen = new Set<number>(), steps = Math.max(1, Math.ceil(len[q] / 2));
        for (let t = 0; t <= steps; t++) {
          const key = cellOf(Math.floor((r.x[q] + ((r.x[j] - r.x[q]) * t) / steps) / 4), Math.floor((r.z[q] + ((r.z[j] - r.z[q]) * t) / steps) / 4));
          if (seen.has(key)) continue;
          seen.add(key);
          let c = cells.get(key);
          if (!c) cells.set(key, (c = []));
          c.push(si);
        }
      }
      k = e;
    }
  }
  return {
    /** the run of kerb a point is laid out against: the nearest within reach, of one line of kerb if `only` names it (-1: none) */
    runAt: (x: number, z: number, only = -1) => {
      let best = -1, bd = FRAME_REACH;
      const ci = Math.floor(x / 4), cj = Math.floor(z / 4);
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const c = cells.get(cellOf(ci + i, cj + j));
        if (!c) continue;
        for (const si of c) {
          if (only >= 0 && line[run[si]] !== only) continue;
          const px = x - ax[si], pz = z - az[si], t = Math.max(0, Math.min(sl[si], px * dx[si] + pz * dz[si]));
          const d = Math.hypot(px - dx[si] * t, pz - dz[si] * t);
          // (of two as near, the earlier: a point on the line between two runs' grounds is always given to the same one)
          if (d < bd - 1e-9) { bd = d; best = si; }
        }
      }
      return best < 0 ? -1 : run[best];
    },
    /** metres along the run's line and behind it (no run: 0 and -100) */
    at: (l: number, x: number, z: number): [number, number] => {
      if (l < 0) return [0, -100];
      const px = x - rx[l], pz = z - rz[l];
      return [ru[l] + px * rdx[l] + pz * rdz[l], rs[l] * (px * rdz[l] - pz * rdx[l])];
    },
    /** the line of kerb a run is of */
    line: (l: number) => (l < 0 ? -1 : line[l]),
    /** which side of the joint between a run and the next of its line a point lies on: under 0 the run's, over 0 the next's */
    side: (l: number, x: number, z: number) => {
      const j = l + 1;
      // (the joint runs along the sum of the two runs' ways into the pavement; across it, the way the kerb goes)
      let tx = rs[l] * rdx[l] + rs[j] * rdx[j], tz = rs[l] * rdz[l] + rs[j] * rdz[j];
      if (Math.hypot(tx, tz) < 0.05) { tx = rdx[l]; tz = rdz[l]; } else if (tx * (rdx[l] + rdx[j]) + tz * (rdz[l] + rdz[j]) < 0) { tx = -tx; tz = -tz; }
      return (x - rx[j]) * tx + (z - rz[j]) * tz;
    },
    /** is the run in the old city, where pavements are stone */
    stone: (l: number) => l >= 0 && stone[l],
    runs: () => rx.length,
  };
}

/** tramLines: track centre polylines in metres [x0, z0, x1, z1, ...]; crossings: the zebra ends (RoadMarks.crossings) */
/**
 * `streets`: the whole map's asphalt, where the build holds only some of it (a tile's): each sidewalk is cut against
 * the streets it overlaps as the whole map holds them, so that its pavement comes out the same in every build
 */
export function buildPavement(f: CityFile, tramLines: number[][], crossings: number[] = [], sw: Partial<PaveSwitches> = {}, whole?: Surface, streets?: { coords: number[]; rings: number[] }): Pavement {
  const C = ClipperLib;
  // ---- tram corridors as polygons (1.5 m each side of every track)
  const corridors: Pt[][] = [];
  {
    const co = new C.ClipperOffset(2, 2.5);
    for (const l of tramLines) {
      const p: Pt[] = [];
      for (let k = 0; k + 1 < l.length; k += 2) p.push({ X: Math.round(l[k] * 10), Y: Math.round(l[k + 1] * 10) });
      if (p.length > 1) co.AddPath(p, C.JoinType.jtRound, C.EndType.etOpenButt);
    }
    const out = new C.Paths();
    co.Execute(out, 15);
    for (const p of out) corridors.push(p);
  }
  // the tracks' pieces, hashed, for "does this kerb edge lie on a tram bed": a kerb is left out only where its edge
  // comes within the bed's half-width of a track (the track crosses it, or the bed runs over it); a kerb running
  // beside a bed stands (left out within 2 to 3 m of any track, it bared the ground's flat kerb strip along the bed)
  const trackCells = new Map<number, number[]>();
  const cellOf = (x: number, z: number) => (Math.floor(x / 4) + 8192) * 16384 + (Math.floor(z / 4) + 8192);
  const tseg: number[] = [];
  for (const l of tramLines) for (let k = 0; k + 3 < l.length; k += 2) {
    const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3], si = tseg.length / 4;
    tseg.push(ax, az, bx, bz);
    const seen = new Set<number>();
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let t = 0; t <= n; t++) {
      const key = cellOf(ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n);
      if (seen.has(key)) continue;
      seen.add(key);
      let c = trackCells.get(key);
      if (!c) trackCells.set(key, (c = []));
      c.push(si);
    }
  }
  /** the nearest a segment comes to a track (m), for segments up to a few metres long */
  const onTrack = (ax: number, az: number, bx: number, bz: number) => {
    const pt = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => { const vx = rx - qx, vz = rz - qz, t = Math.max(0, Math.min(1, ((px - qx) * vx + (pz - qz) * vz) / (vx * vx + vz * vz || 1))); return Math.hypot(qx + vx * t - px, qz + vz * t - pz); };
    const seen = new Set<number>();
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let t = 0; t <= n; t++) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const si of trackCells.get(cellOf(ax + ((bx - ax) * t) / n + i * 4, az + ((bz - az) * t) / n + j * 4)) ?? []) {
      if (seen.has(si)) continue;
      seen.add(si);
      const cx = tseg[si * 4], cz = tseg[si * 4 + 1], dx = tseg[si * 4 + 2], dz = tseg[si * 4 + 3];
      const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
      const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
      if (Math.min(pt(ax, az, cx, cz, dx, dz), pt(bx, bz, cx, cz, dx, dz), pt(cx, cz, ax, az, bx, bz), pt(dx, dz, ax, az, bx, bz)) < BED_HW + 0.05) return true;
    }
    return false;
  };

  // (each end measured along its own kerb line, so a drop beside a rounded corner follows the stone round it)
  const field = dropField(crossings, crossings.length ? kerbLines(crossings, f.asphalt, 3.2) : []);
  const heightAt = (x: number, z: number) => KERB_H - (KERB_H - KERB_LOW) * field.drop(x, z);

  // ---- pavement: sidewalk − roadway − corridors
  const outlines = outlineRings(f.asphalt);
  const pave = new Mesh();
  {
    // Each sidewalk on its own, less the streets and tram corridors it overlaps: one cut over everything the build
    // holds rounds a corner where two edges cross by where every other corner in the pass lies, so a tile's build and
    // the whole map's put the same corner 10 cm apart, and two neighbouring tiles' pavements no longer meet at their
    // border. (Into rings, each hole then given to its outer: built as a tree over the whole city, the cut spent most
    // of its time keeping every ring's parent up to date as rings were joined, a cost that grows with the square.)
    const roads = polygonsOf((streets ?? f.asphalt).coords, (streets ?? f.asphalt).rings);
    const tracks = corridors.map((r) => ({ rings: [r], box: ptBox(r) }));
    const ex: ExPoly[] = [];
    for (const side of polygonsOf(f.sidewalk.coords, f.sidewalk.rings)) {
      const c1 = new C.Clipper();
      c1.AddPaths(side.rings, C.PolyType.ptSubject, true);
      for (const r of roads) if (boxesMeet(r.box, side.box)) c1.AddPaths(r.rings, C.PolyType.ptClip, true);
      const r1 = new C.Paths();
      c1.Execute(C.ClipType.ctDifference, r1, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd);
      if (!r1.length) continue;
      const c2 = new C.Clipper();
      c2.AddPaths(r1, C.PolyType.ptSubject, true);
      for (const t of tracks) if (boxesMeet(t.box, side.box)) c2.AddPaths(t.rings, C.PolyType.ptClip, true);
      const rings = new C.Paths();
      c2.Execute(C.ClipType.ctDifference, rings, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftNonZero);
      for (const e of exPolygons(rings)) ex.push(e);
    }
    // the tops: level everywhere but in the ramps, which are cut out and meshed finely enough to carry the slope
    const frame = streetFrame(outlines);
    const top = (poly: ExPoly, ramp: boolean) => {
      const flat: number[] = [], holes: number[] = [];
      const ringsOf = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < ringsOf.length; ri++) {
        if (ri > 0) holes.push(flat.length / 2);
        for (const p of ringsOf[ri]) flat.push(p.X / 10, p.Y / 10);
      }
      if (flat.length < 6) return;
      let tri: number[] = earcut(flat, holes, 2);
      tri = squarer(flat, tri);
      if (ramp) tri = refine(flat, tri, RAMP_STEP, field.plane, 2.4);
      // ---- the street frame: each point's run of kerb
      const lab: number[] = [];
      const labOf = (p: number) => lab[p] ?? (lab[p] = frame.runAt(flat[p * 2], flat[p * 2 + 1]));
      const lineOf = (p: number) => frame.line(labOf(p));
      // a point is written once for each run whose ground it stands on (kind 6: stone, in the old city)
      const runs = frame.runs() + 1, written = new Map<number, number>();
      const vert = (p: number, l: number) => {
        const key = p * runs + l + 1;
        let i = written.get(key);
        if (i === undefined) {
          const x = flat[p * 2], z = flat[p * 2 + 1], [u, w] = frame.at(l, x, z);
          written.set(key, i = pave.v(x, ramp ? heightAt(x, z) : KERB_H, z, 0, 1, 0, u, w, frame.stone(l) ? 6 : 0));
        }
        return i;
      };
      const emit = (t0: number, t1: number, t2: number, l: number) => {
        const e1x = flat[t1 * 2] - flat[t0 * 2], e1z = flat[t1 * 2 + 1] - flat[t0 * 2 + 1];
        const e2x = flat[t2 * 2] - flat[t0 * 2], e2z = flat[t2 * 2 + 1] - flat[t0 * 2 + 1];
        const cross = e1z * e2x - e1x * e2z;
        // (a sliver under 2 mm across or a square centimetre has nothing to show, and its rounding can turn it over)
        if (Math.abs(cross) < 2e-4 || cross * cross < 4e-6 * Math.max(e1x * e1x + e1z * e1z, e2x * e2x + e2z * e2z, (e2x - e1x) ** 2 + (e2z - e1z) ** 2)) return;
        if (cross > 0) pave.idx.p3(vert(t0, l), vert(t1, l), vert(t2, l)); else pave.idx.p3(vert(t0, l), vert(t2, l), vert(t1, l));
      };
      // A triangle on one line of kerb's ground is cut along the joints between that line's runs, in order: each
      // piece is laid out against its own run. (A point where an edge meets a joint is found from the edge's lower
      // point, so the triangle on the edge's other side finds the very same place and no gap opens.)
      const along = (a: number, b: number, c: number, ln: number) => {
        if (ln < 0) return emit(a, b, c, -1);
        const of = (p: number) => { const l = labOf(p); return frame.line(l) === ln ? l : frame.runAt(flat[p * 2], flat[p * 2 + 1], ln); };
        const ls = [of(a), of(b), of(c)].filter((l) => l >= 0);
        if (!ls.length) return emit(a, b, c, -1);
        const lo = Math.min(...ls), hi = Math.max(...ls);
        let poly = [a, b, c];
        for (let k = lo; k < hi && poly.length >= 3; k++) {
          const sd = poly.map((p) => frame.side(k, flat[p * 2], flat[p * 2 + 1]));
          const near: number[] = [], far: number[] = [];
          for (let i = 0; i < poly.length; i++) {
            const j = (i + 1) % poly.length, p = poly[i], q = poly[j];
            (sd[i] < 0 ? near : far).push(p);
            if (sd[i] < 0 === sd[j] < 0) continue;
            const [g, h, sg, sh] = p < q ? [p, q, sd[i], sd[j]] : [q, p, sd[j], sd[i]], t = sg / (sg - sh), m = flat.length / 2;
            flat.push(flat[g * 2] + (flat[h * 2] - flat[g * 2]) * t, flat[g * 2 + 1] + (flat[h * 2 + 1] - flat[g * 2 + 1]) * t);
            near.push(m); far.push(m);
          }
          for (let i = 1; i + 1 < near.length; i++) emit(near[0], near[i], near[i + 1], k);
          poly = far;
        }
        for (let i = 1; i + 1 < poly.length; i++) emit(poly[0], poly[i], poly[i + 1], hi);
      };
      // where two lines of kerb's grounds meet (a street corner cut square, the middle of an island), the triangles
      // are cut along the line between them: the paving of one street butts against the next's along a straight joint
      const cutAt = new Map<number, number>();
      const cutOf = (p: number, q: number) => {
        // (from the edge's lower point, so both triangles on the edge find the same place)
        const a = Math.min(p, q), b = Math.max(p, q), key = a * 4194304 + b;
        let m = cutAt.get(key);
        if (m !== undefined) return m;
        const la = lineOf(a);
        let x0 = flat[a * 2], z0 = flat[a * 2 + 1], x1 = flat[b * 2], z1 = flat[b * 2 + 1];
        for (let it = 0; it < 16 && (x1 - x0) ** 2 + (z1 - z0) ** 2 > 1e-4; it++) {
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          if (frame.line(frame.runAt(mx, mz)) === la) { x0 = mx; z0 = mz; } else { x1 = mx; z1 = mz; }
        }
        m = flat.length / 2;
        flat.push((x0 + x1) / 2, (z0 + z1) / 2);
        cutAt.set(key, m);
        return m;
      };
      const lay = (a: number, b: number, c: number, depth: number) => {
        const la = lineOf(a), lb = lineOf(b), lc = lineOf(c);
        if (la === lb && lb === lc) return along(a, b, c, la);
        if (la !== lb && lb !== lc && la !== lc) {
          // (three lines' grounds meet in it: parted at its middle, twice at most)
          if (depth >= 2) return along(a, b, c, la);
          const g = flat.length / 2;
          flat.push((flat[a * 2] + flat[b * 2] + flat[c * 2]) / 3, (flat[a * 2 + 1] + flat[b * 2 + 1] + flat[c * 2 + 1]) / 3);
          lay(a, b, g, depth + 1); lay(b, c, g, depth + 1); lay(c, a, g, depth + 1);
          return;
        }
        // (turned so that a and b stand on one line's ground and c on the other's)
        if (lb === lc) [a, b, c] = [b, c, a]; else if (la === lc) [a, b, c] = [c, a, b];
        const l1 = lineOf(a), l2 = lineOf(c), pbc = cutOf(b, c), pac = cutOf(a, c);
        along(a, b, pbc, l1); along(a, pbc, pac, l1); along(pac, pbc, c, l2);
      };
      for (let k = 0; k < tri.length; k += 3) lay(tri[k], tri[k + 1], tri[k + 2], 0);
    };
    const zones = field.zones();
    if (zones.length) {
      // Each pavement is cut by the ramps that lie over it and by no others; most have none and go straight to
      // their top. (Cutting the whole city's pavement against every ramp at once, twice, was 4.5 s of the build.)
      const CELL = 500, at = new Map<number, number[]>();
      const key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
      const box = (r: Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { if (p.X < x0) x0 = p.X; if (p.X > x1) x1 = p.X; if (p.Y < y0) y0 = p.Y; if (p.Y > y1) y1 = p.Y; } return [x0, y0, x1, y1]; };
      const boxes = zones.map(box);
      boxes.forEach(([x0, y0, x1, y1], zi) => {
        for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
          const k = key(i, j);
          let l = at.get(k);
          if (!l) at.set(k, l = []);
          l.push(zi);
        }
      });
      for (const poly of ex) {
        const [x0, y0, x1, y1] = box(poly.outer);
        const over = new Set<number>();
        for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
          for (const zi of at.get(key(i, j)) ?? []) { const z = boxes[zi]; if (z[0] <= x1 && z[2] >= x0 && z[1] <= y1 && z[3] >= y0) over.add(zi); }
        }
        if (!over.size) { top(poly, false); continue; }
        const near = [...over].map((zi) => zones[zi]);
        for (const [type, ramp] of [[C.ClipType.ctDifference, false], [C.ClipType.ctIntersection, true]] as const) {
          const c3 = new C.Clipper();
          c3.AddPaths([poly.outer, ...poly.holes], C.PolyType.ptSubject, true);
          c3.AddPaths(near, C.PolyType.ptClip, true);
          const t3 = new C.PolyTree();
          c3.Execute(type, t3, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftNonZero);
          for (const part of C.JS.PolyTreeToExPolygons(t3) as ExPoly[]) top(part, ramp);
        }
      }
    } else for (const poly of ex) top(poly, false);
    // tactile paving over each ramp (kind 4: drawn as the kerb's granite until the material gives it its pattern),
    // 4 mm over the ramp it lies on, its lengths jointed every 40 cm (`puv.x` in lengths along)
    if (crossings.length) field.tactile((q, u0, u1) => {
      const i = [0, 1, 2, 3].map((c) => pave.v(q[c * 2], heightAt(q[c * 2], q[c * 2 + 1]) + 0.004, q[c * 2 + 1], 0, 1, 0, (c === 0 || c === 3 ? u0 : u1) / 0.4 + 40, c < 2 ? 0 : 0.6, 4));
      // (wound as the tops are: e1 z e2 x - e1 x e2 z > 0 keeps the order; a length folded round a tight corner is left out)
      const turn = (a: number, b: number, c: number) => (q[b * 2 + 1] - q[a * 2 + 1]) * (q[c * 2] - q[a * 2]) - (q[b * 2] - q[a * 2]) * (q[c * 2 + 1] - q[a * 2 + 1]);
      const c1 = turn(0, 1, 2), c2 = turn(0, 2, 3), c3 = turn(0, 1, 3), c4 = turn(1, 2, 3);
      if (c1 > 0 && c2 > 0 && c3 > 0 && c4 > 0) pave.idx.quad(i[0], i[1], i[2], i[3]);
      else if (c1 < 0 && c2 < 0 && c3 < 0 && c4 < 0) pave.idx.quad(i[0], i[3], i[2], i[1]);
    });
    // a face on every edge, down to the street
    for (const poly of ex) {
      const ringsOf = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < ringsOf.length; ri++) {
        const r: Ring = { x: ringsOf[ri].map((p) => p.X / 10), z: ringsOf[ri].map((p) => p.Y / 10) };
        let sign = signedArea(r) > 0 ? 1 : -1;
        if (ri > 0) sign = -sign;
        for (let k = 0, n = r.x.length; k < n; k++) {
          const j = (k + 1) % n;
          const dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], len = Math.hypot(dx, dz);
          if (len < 0.02) continue;
          const nx = (sign * dz) / len, nz = (-sign * dx) / len;
          const ts = field.cuts(r.x[k], r.z[k], r.x[j], r.z[j]);
          for (let t = 0, ta = 0; t < ts.length; ta = ts[t++]) {
            const tb = ts[t];
            const ax = r.x[k] + dx * ta, az = r.z[k] + dz * ta, bx = r.x[k] + dx * tb, bz = r.z[k] + dz * tb;
            const ha = ts.length > 1 ? heightAt(ax, az) : KERB_H, hb = ts.length > 1 ? heightAt(bx, bz) : KERB_H;
            // (metres along the edge from where it lies, so a face is laid alike whichever build cuts the pavement:
            // a tile's or the whole map's, ./mapTiles.ts)
            const at0 = (r.x[k] * dx + r.z[k] * dz) / len, u0 = at0 + len * ta, u1 = at0 + len * tb;
            const i0 = pave.v(ax, 0, az, nx, 0, nz, u0, 0, 1), i1 = pave.v(bx, 0, bz, nx, 0, nz, u1, 0, 1);
            const i2 = pave.v(bx, hb, bz, nx, 0, nz, u1, hb, 1), i3 = pave.v(ax, ha, az, nx, 0, nz, u0, ha, 1);
            // (a, b, b-up) faces the direction m when dx * mz - dz * mx > 0
            if (dx * nz - dz * nx > 0) pave.idx.quad(i0, i1, i2, i3); else pave.idx.quad(i0, i3, i2, i1);
          }
        }
      }
    }
  }

  // ---- kerb stones and gutters along the roadway outline. A stone in section: a face that leans back a
  // centimetre, an arris rounded over three, a level top 30 cm deep. Along a curve the stones turn smoothly (the
  // normals are shared from one length to the next); at a crossing the whole stone sinks to 4 cm.
  const kerb = new Mesh();
  let kerbSpikes = 0;
  const gp = new F32(), ga = new U8(), gi = new U32();
  {
    // (winding by the face's own geometry: a triangle a, b, c must look along `want`)
    const P = kerb.p;
    const quadTo = (i0: number, i1: number, i2: number, i3: number, wx: number, wy: number, wz: number) => {
      const a = P.a, o = [i0 * 3, i1 * 3, i2 * 3, i3 * 3], ix = [i0, i1, i2, i3];
      const side = (p: number, q: number, r: number) => {
        const ux = a[q] - a[p], uy = a[q + 1] - a[p + 1], uz = a[q + 2] - a[p + 2], vx = a[r] - a[p], vy = a[r + 1] - a[p + 1], vz = a[r + 2] - a[p + 2];
        return (uy * vz - uz * vy) * wx + (uz * vx - ux * vz) * wy + (ux * vy - uy * vx) * wz;
      };
      const same = (p: number, q: number) => a[p] === a[q] && a[p + 1] === a[q + 1] && a[p + 2] === a[q + 2];
      // (cut from 0 to 2 unless that turns one half over and the cut from 1 to 3 does not: a quad bent inward at
      // a corner. The two halves together say which way round: sound even where a side has closed to a point.)
      const a1 = side(o[0], o[1], o[2]), a2 = side(o[0], o[2], o[3]), b1 = side(o[0], o[1], o[3]), b2 = side(o[1], o[2], o[3]);
      const other = a1 * a2 < 0 && b1 * b2 >= 0;
      const up = other ? b1 + b2 > 0 : a1 + a2 > 0;
      for (const [p, q, r] of other ? [[0, 1, 3], [1, 2, 3]] : [[0, 1, 2], [0, 2, 3]]) {
        // (a half without area is not written, nor one that three points on a line leave turned over by their rounding,
        // nor a top with no area in plan: in a ramp such a one would stand on edge)
        if (same(o[p], o[q]) || same(o[q], o[r]) || same(o[r], o[p])) continue;
        const s = side(o[p], o[q], o[r]);
        if ((s > 0 !== up && Math.abs(s) < 1e-4) || (wy === 1 && wx === 0 && wz === 0 && Math.abs(s) < 1e-6)) continue;
        if (up) kerb.idx.p3(ix[p], ix[q], ix[r]); else kerb.idx.p3(ix[p], ix[r], ix[q]);
      }
    };
    // An offset line passes itself on a length shorter than the offset's reach round a tight inside turn: the
    // strip between it and the line in front of it (`f`) is then folded over that length, one half face down.
    // Such a length's two offset points are brought together, and their neighbours after them while any strip is
    // still folded, so the strip closes to a point there. `sign`: the ring's turn, as the offsets take it.
    const unfold = (f: Ring, o: Ring, sign: number) => {
      const n = f.x.length, g = new Int32Array(n).map((_, i) => i), pin = new Uint8Array(n);
      const root = (i: number) => { while (g[i] !== i) i = g[i] = g[g[i]]; return i; };
      const turn = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) * -sign;
      for (let pass = 0; pass < 12; pass++) {
        let moved = false;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n, rk = root(k), rj = root(j);
          if (rk === rj || (pin[k] && pin[j])) continue;
          // (sound if one of its two cuts leaves both halves the right way up)
          const s1 = turn(f.x[k], f.z[k], f.x[j], f.z[j], o.x[j], o.z[j]), s2 = turn(f.x[k], f.z[k], o.x[j], o.z[j], o.x[k], o.z[k]);
          const s3 = turn(f.x[k], f.z[k], f.x[j], f.z[j], o.x[k], o.z[k]), s4 = turn(f.x[j], f.z[j], o.x[j], o.z[j], o.x[k], o.z[k]);
          const E = -1e-9;
          if ((s1 >= E && s2 >= E) || (s3 >= E && s4 >= E)) continue;
          moved = true;
          const x = (o.x[k] + o.x[j]) / 2, z = (o.z[k] + o.z[j]) / 2;
          // (where gathering would carry a point far from its own place, the strip is closed onto the line in front instead)
          let far = pin[rk] === 1 || pin[rj] === 1;
          for (let q = 0; q < n && !far; q++) { const r = root(q); if ((r === rk || r === rj) && Math.hypot(x - f.x[q], z - f.z[q]) > 1) far = true; }
          if (far) {
            for (let q = 0; q < n; q++) { const r = root(q); if (r === rk || r === rj) { o.x[q] = f.x[q]; o.z[q] = f.z[q]; g[q] = q; pin[q] = 1; } }
            continue;
          }
          g[rj] = rk;
          for (let q = 0; q < n; q++) if (root(q) === rk) { o.x[q] = x; o.z[q] = z; }
        }
        if (!moved) break;
      }
      return o;
    };
    for (const { r, li, seam } of outlines) {
      {
        const len1 = r.x.length;
        let sign = signedArea(r) > 0 ? 1 : -1;
        if (li > 0) sign = -sign;
        // the outline with points added where the kerb sinks (on its own segments, never off them)
        const d: Ring = { x: [], z: [] };
        const skip: boolean[] = [];
        for (let k = 0; k < len1; k++) {
          const j = (k + 1) % len1;
          const dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], len = Math.hypot(dx, dz);
          if (len < 0.02) continue;
          const off = seam(k, j) || onTrack(r.x[k], r.z[k], r.x[j], r.z[j]);
          const ts = off ? [1] : field.cuts(r.x[k], r.z[k], r.x[j], r.z[j]);
          for (let t = 0, ta = 0; t < ts.length; ta = ts[t++]) { d.x.push(r.x[k] + dx * ta); d.z.push(r.z[k] + dz * ta); skip.push(off); }
        }
        const n = d.x.length;
        if (n < 3) continue;
        const rawBack = offsetRing(d, sign, KERB_W);
        // (at a sharp turn of the outline the mitre carried the stone's back up to 0.86 m into the pavement: a pale
        // bar lying on the paving at a kink, like a post fallen over. The back keeps within a stone's depth and a third.)
        let spikes = 0;
        for (let q = 0; q < n; q++) {
          const bx = rawBack.x[q] - d.x[q], bz = rawBack.z[q] - d.z[q], bl = Math.hypot(bx, bz);
          if (bl > KERB_W * 1.34) { rawBack.x[q] = d.x[q] + (bx / bl) * KERB_W * 1.34; rawBack.z[q] = d.z[q] + (bz / bl) * KERB_W * 1.34; spikes++; }
        }
        kerbSpikes += spikes;
        const lean = unfold(d, offsetRing(d, sign, KERB_LEAN), sign), arris = unfold(lean, offsetRing(d, sign, KERB_ARRIS), sign), back = unfold(arris, rawBack, sign), inner = offsetRing(d, sign, -0.5), gut = sw.gutter ? unfold(d, offsetRing(d, sign, -GUTTER_W), -sign) : null;
        // each length's normal toward the pavement, and at each point the one it shares with its neighbour on a curve
        const ex = new Float32Array(n), ez = new Float32Array(n), el = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n, dx = d.x[j] - d.x[k], dz = d.z[j] - d.z[k], len = Math.hypot(dx, dz) || 1;
          ex[k] = (sign * dz) / len; ez[k] = (-sign * dx) / len; el[k] = len;
        }
        const shared = (a: number, b: number): [number, number] => {
          if (ex[a] * ex[b] + ez[a] * ez[b] < 0.72) return [ex[a], ez[a]];
          const x = ex[a] + ex[b], z = ez[a] + ez[b], l = Math.hypot(x, z) || 1;
          return [x / l, z / l];
        };
        let along = 0;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n, len = el[k];
          const u0 = along, u1 = along + len;
          along = u1;
          if (skip[k]) continue;
          const [nkx, nkz] = shared(k, (k + n - 1) % n), [njx, njz] = shared(k, j);
          const hk = heightAt(d.x[k], d.z[k]), hj = heightAt(d.x[j], d.z[j]);
          // one end of a stone's section: foot, top of the face, front of the top, back of the top
          const end = (q: number, u: number, h: number, nx: number, nz: number) => {
            const r = Math.min(KERB_ROUND, h * 0.5);
            return [
              kerb.v(d.x[q], 0, d.z[q], -nx, 0.05, -nz, u, 0, 2),
              kerb.v(lean.x[q], h - r, lean.z[q], -nx * 0.93, 0.37, -nz * 0.93, u, h - r, 2),
              kerb.v(arris.x[q], h, arris.z[q], 0, 1, 0, u, 0, 3),
              kerb.v(back.x[q], h, back.z[q], 0, 1, 0, u, KERB_W, 3),
            ];
          };
          const a = end(k, u0, hk, nkx, nkz), b = end(j, u1, hj, njx, njz);
          quadTo(a[0], b[0], b[1], a[1], -ex[k], 0, -ez[k]);
          quadTo(a[1], b[1], b[2], a[2], -ex[k], 1, -ez[k]);
          quadTo(a[2], b[2], b[3], a[3], 0, 1, 0);
          // the back (hidden wherever a pavement stands behind it)
          {
            const i0 = kerb.v(back.x[k], 0, back.z[k], nkx, 0, nkz, u0, 0, 2), i1 = kerb.v(back.x[j], 0, back.z[j], njx, 0, njz, u1, 0, 2);
            const i2 = kerb.v(back.x[j], hj, back.z[j], njx, 0, njz, u1, hj, 2), i3 = kerb.v(back.x[k], hk, back.z[k], nkx, 0, nkz, u0, hk, 2);
            quadTo(i0, i1, i2, i3, ex[k], 0, ez[k]);
          }
          // the gutter as built: a row of granite blocks 30 cm wide at the stone's foot, laid in 40 cm courses (the
          // tram bed's blocks: kind 5, its across coordinate chosen so the block's joints across fall on the row's edges)
          if (gut) {
            const up = (x: number, z: number, u: number, w: number) => kerb.v(x, 0.004, z, 0, 1, 0, u, w, 5);
            const i0 = up(d.x[k], d.z[k], u0, GUTTER_V), i1 = up(d.x[j], d.z[j], u1, GUTTER_V);
            const i2 = up(gut.x[j], gut.z[j], u1, GUTTER_V + GUTTER_W), i3 = up(gut.x[k], gut.z[k], u0, GUTTER_V + GUTTER_W);
            quadTo(i0, i1, i2, i3, 0, 1, 0);
          }
          // gutter: dark at the kerb's foot, gone half a metre out
          {
            const g = gp.n / 3;
            gp.p3(d.x[k], 0.006, d.z[k]); ga.p4(0, 0, 0, 96);
            gp.p3(d.x[j], 0.006, d.z[j]); ga.p4(0, 0, 0, 96);
            gp.p3(inner.x[j], 0.006, inner.z[j]); ga.p4(0, 0, 0, 0);
            gp.p3(inner.x[k], 0.006, inner.z[k]); ga.p4(0, 0, 0, 0);
            gi.quad(g, g + 1, g + 2, g + 3);
          }
        }
      }
    }
  }
  const pv = pave.out(), kb = kerb.out();
  // (the tram beds are the whole map's tracks: worked out once for every tile's build of the same map, ./mapTiles.ts;
  // the squares' bands are then added to a copy)
  let tb = bedCache.get(f.trams);
  if (!tb) { tb = trackBed(tramLines); bedCache.set(f.trams, tb); }
  const flat = copyMesh(tb.mesh);
  squareBands(f, flat, onTrack, whole, streets);
  return { pave: pv, kerb: kb, bed: flat.out(), bedDepth: tb.depth.out(), bedApron: tb.apron.out(), gutter: { position: gp.out(), alpha: ga.out(), index: gi.out() }, stats: { paveTris: pv.index.length / 3, kerbTris: kb.index.length / 3, kerbSpikes } };
}

/** a square's stone band: its width (m), and how near the roadway an edge may run and still take one (there the kerb is) */
const BAND_W = 0.25, BAND_ROAD = 0.6;

/**
 * Where a square's paving meets other ground (a footway, a lawn, the plain ground), a band of granite 25 cm wide
 * laid flat along the paving's edge, as Milan's piazzas change paving at a stone band and not at a bare seam: without
 * it each patch of paving read as a decal laid on the ground. The paving as seen is the squares less what the ground
 * paints over them (footways, parks, water, pitches, gardens, the roadway and the pavements); along the roadway the
 * kerb is the edge, and on a tram bed the bed's stone is, and no band is laid. Each piece of the band carries the metres along its edge, so the shading joints
 * the stones every metre (kind 3, a kerb's top). Laid into `mesh` (the flat layer that also carries the tram bed).
 */
function squareBands(f: CityFile, mesh: Mesh, onBed: (ax: number, az: number, bx: number, bz: number) => boolean, whole?: Surface, streets?: { coords: number[]; rings: number[] }) {
  const C = ClipperLib;
  const A = f.areas;
  const less = (subj: Pt[][], clip: Pt[][]) => {
    if (!subj.length || !clip.length) return subj;
    const c = new C.Clipper();
    c.AddPaths(subj, C.PolyType.ptSubject, true);
    c.AddPaths(clip, C.PolyType.ptClip, true);
    const out = new C.Paths();
    c.Execute(C.ClipType.ctDifference, out, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd);
    return out as Pt[][];
  };
  // (each layer the ground paints after the squares, taken away in turn: under one even-odd fill two that overlap
  // would cancel. Each square on its own, less what of each layer meets it: one pass over all of them rounded a corner
  // by every other corner in the pass, so a tile's build and its neighbour's laid a band 10 cm apart, ./mapTiles.ts)
  const polysOf = (kinds: number[]) => { const all = polygonsOf(A.coords, A.rings); return all.filter((_, k) => kinds.includes(A.kind[k])); };
  const covers = [polysOf([4]), polysOf([1]), polysOf([5]), polysOf([2]), f.footways ? polygonsOf(f.footways.coords, f.footways.rings) : [], polygonsOf(f.sidewalk.coords, f.sidewalk.rings), polygonsOf((streets ?? f.asphalt).coords, (streets ?? f.asphalt).rings)];
  // (squares whose boxes meet go together, as the one even-odd pass had them: where two overlap, the overlap is cut
  // out as it was)
  const squares = polysOf([0]).filter((q) => q.rings[0].length >= 3);
  const group = squares.map((_, k) => k), top = (k: number): number => (group[k] === k ? k : (group[k] = top(group[k])));
  for (let a = 0; a < squares.length; a++) for (let b = a + 1; b < squares.length; b++) if (boxesMeet(squares[a].box, squares[b].box)) group[top(a)] = top(b);
  const groups = new Map<number, number[]>();
  squares.forEach((_, k) => { const g = top(k); let l = groups.get(g); if (!l) groups.set(g, (l = [])); l.push(k); });
  const seen: Pt[][] = [];
  for (const ks of groups.values()) {
    let left: Pt[][] = ks.flatMap((k) => squares[k].rings);
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const k of ks) { const b = squares[k].box; box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]); box[2] = Math.max(box[2], b[2]); box[3] = Math.max(box[3], b[3]); }
    for (const cover of covers) {
      const near: Pt[][] = [];
      for (const c of cover) if (boxesMeet(c.box, box)) for (const r of c.rings) near.push(r);
      left = less(left, near);
      if (!left.length) break;
    }
    for (const r of left) seen.push(r);
  }
  // (a tile's build is handed the whole map's surface, ./mapTiles.ts)
  const road = whole ?? new Surface({ coords: f.asphalt.coords, rings: f.asphalt.rings });
  for (const ring of seen) {
    const n = ring.length;
    if (n < 3 || Math.abs(C.Clipper.Area(ring)) < 400) continue; // (under 4 m2: a sliver)
    // the band lies on the paving's side of each edge: to the left of every edge, an outer ring wound one way and a
    // hole the other
    const inward = 1;

    for (let k = 0; k < n; k++) {
      const a = ring[k], b = ring[(k + 1) % n];
      const ax = a.X / 10, az = a.Y / 10, bx = b.X / 10, bz = b.Y / 10, len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = (-(bz - az) / len) * inward, nz = ((bx - ax) / len) * inward;
      // (not along the roadway: just beyond the edge, away from the paving, it starts)
      const mx = (ax + bx) / 2 - nx * BAND_ROAD, mz = (az + bz) / 2 - nz * BAND_ROAD;
      if (!road.isRoad(mx, mz) && !onBed(ax, az, bx, bz)) {
        const q = [[ax, az], [bx, bz], [bx + nx * BAND_W, bz + nz * BAND_W], [ax + nx * BAND_W, az + nz * BAND_W]].map((p) => p.map(Math.fround));
        // (metres along the edge from where it lies: the same band whichever build unites the paving, ./mapTiles.ts)
        const at0 = (ax * (bx - ax) + az * (bz - az)) / len;
        const uv = [[at0, 0], [at0 + len, 0], [at0 + len, BAND_W], [at0, BAND_W]];
        const i = q.map((p, m) => mesh.v(p[0], 0.0045, p[1], 0, 1, 0, uv[m][0], uv[m][1], 3));
        for (const [t0, t1, t2] of [[0, 1, 2], [0, 2, 3]]) {
          const cross = (q[t1][1] - q[t0][1]) * (q[t2][0] - q[t0][0]) - (q[t1][0] - q[t0][0]) * (q[t2][1] - q[t0][1]);
          if (Math.abs(cross) < 1e-5) continue;
          if (cross > 0) mesh.idx.p3(i[t0], i[t1], i[t2]); else mesh.idx.p3(i[t0], i[t2], i[t1]);
        }
      }
    }
  }
}

/** the tram bed's half-width; half the widest gap between two beds that is paved over; the band left open for a rail,
 *  its groove and its head as the ground draws them (0.67 to 0.7775 m from the track's centre, src/city/build.worker.ts:
 *  a wider band bared the ground's own paving beside every rail, and twice over where two rails cross) */
const BED_HW = 1.5, BED_CLOSE = 1.0, RAIL_OFF = 0.7238, RAIL_HW = 0.0558;
/** the apron round a tram bed's edge in the depth: its width, and how far under the street its outer edge lies (m) */
const APRON_W = 0.6, APRON_Y = -0.03;

/**
 * One track as one line: the map draws a track in pieces that end where another begins (a way per block). Where
 * exactly two ends meet and the track runs on through them (turning less than 36 degrees), the pieces are joined,
 * so the bed is laid round the joint as round any other bend. Where three or more ends meet (a switch) they stay apart.
 */
export function joinTracks(lines: number[][]): number[][] {
  type End = { li: number; atStart: boolean; x: number; z: number; ox: number; oz: number };
  const ends: End[] = [];
  const pts = lines.map((l) => {
    const p: number[] = [];
    for (let k = 0; k + 1 < l.length; k += 2) if (!p.length || Math.hypot(l[k] - p[p.length - 2], l[k + 1] - p[p.length - 1]) > 0.01) p.push(l[k], l[k + 1]);
    return p;
  });
  pts.forEach((p, li) => {
    const n = p.length;
    if (n < 4) return;
    const sx = p[0] - p[2], sz = p[1] - p[3], sl = Math.hypot(sx, sz), ex = p[n - 2] - p[n - 4], ez = p[n - 1] - p[n - 3], el = Math.hypot(ex, ez);
    ends.push({ li, atStart: true, x: p[0], z: p[1], ox: sx / sl, oz: sz / sl }, { li, atStart: false, x: p[n - 2], z: p[n - 1], ox: ex / el, oz: ez / el });
  });
  // ends by place (within 5 cm)
  const cells = new Map<string, number[]>();
  ends.forEach((e, i) => { const k = `${Math.round(e.x * 10)},${Math.round(e.z * 10)}`; let c = cells.get(k); if (!c) cells.set(k, (c = [])); c.push(i); });
  const at = (e: End) => {
    const out: number[] = [];
    const cx = Math.round(e.x * 10), cz = Math.round(e.z * 10);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of cells.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(ends[o].x - e.x, ends[o].z - e.z) < 0.05) out.push(o);
    return out;
  };
  /** the end each end continues into, or -1 */
  const next = new Int32Array(ends.length).fill(-1);
  ends.forEach((e, i) => {
    const here = at(e);
    if (here.length !== 2) return;
    const o = here[0] === i ? here[1] : here[0], f = ends[o];
    if (f.li !== e.li && e.ox * f.ox + e.oz * f.oz < -0.805) next[i] = o;
  });
  const startEnd = new Int32Array(lines.length).fill(-1), finishEnd = new Int32Array(lines.length).fill(-1);
  ends.forEach((e, i) => { if (e.atStart) startEnd[e.li] = i; else finishEnd[e.li] = i; });
  const used = new Uint8Array(lines.length);
  const out: number[][] = [];
  const walk = (li: number) => {
    // back to the first piece of the chain (a ring is entered where it is met)
    let first = li, firstFwd = true;
    for (let guard = 0; guard < lines.length; guard++) {
      const e: number = firstFwd ? startEnd[first] : finishEnd[first];
      if (e < 0 || next[e] < 0) break;
      const f: End = ends[next[e]];
      if (f.li === li) break;
      first = f.li; firstFwd = !f.atStart;
    }
    // then forward, piece after piece
    const chain: number[] = [];
    let cur = first, fwd = firstFwd;
    for (let guard = 0; guard <= lines.length && !used[cur]; guard++) {
      used[cur] = 1;
      const p = pts[cur], seq: number[] = [];
      if (fwd) seq.push(...p); else for (let k = p.length - 2; k >= 0; k -= 2) seq.push(p[k], p[k + 1]);
      chain.push(...(chain.length ? seq.slice(2) : seq));
      const e: number = fwd ? finishEnd[cur] : startEnd[cur];
      if (e < 0 || next[e] < 0) break;
      const f: End = ends[next[e]];
      cur = f.li; fwd = f.atStart;
    }
    out.push(chain);
  };
  for (let li = 0; li < lines.length; li++) if (!used[li]) { if (pts[li].length < 4) { used[li] = 1; continue; } walk(li); }
  return out;
}

/**
 * The tram bed: granite blocks (masselli) laid across the track, one continuous surface over every track, as Milan
 * paves its crossings and switches. Each piece of track owns a quad joined to its neighbours by mitres; where tracks
 * overlap (crossings, switches, one line drawn over another) the longer line owns the ground and the others give way,
 * so no two pieces lie on each other. The gaps narrower than 2 * BED_CLOSE between beds (the vee of a switch, a
 * double track drawn apart, the outside of a sharp bend) are paved too, each by the nearest longer line's blocks
 * carried on. Every rail's groove is cut out of whatever piece it runs through, so the rails of every track show at
 * a crossing. A coordinate along the track and one across it (metres) let the blocks follow each curve; the stone's
 * shading reads them as before. Built in 50 m tiles, so each cut is local.
 */
export function trackBed(pieces: number[][]) {
  const C = ClipperLib, S = 1000; // (millimetres)
  const lines = joinTracks(pieces);
  const bed = new Mesh();
  const stats = { lines: lines.length, segments: 0, paired: 0, cut: 0, busy: 0, pieces: 0, fillM2: 0, bedM2: 0 };
  // ---- the pieces of track, longest lines first, each with its mitres
  type Seg = {
    ax: number; az: number; bx: number; bz: number; ux: number; uz: number; len: number; ma: [number, number]; mb: [number, number];
    along: number; first: boolean; last: boolean; line: number; k: number; sharp: boolean;
    /** the line laid alongside on the − and the + side, that this piece paves to the midline between them (or -1) */
    pair: [number, number];
  };
  const segs: Seg[] = [];
  /** each line's pieces, in order */
  const lineSegs: number[][] = lines.map(() => []);
  const order = lines.map((l, i) => {
    let len = 0;
    for (let k = 0; k + 3 < l.length; k += 2) len += Math.hypot(l[k + 2] - l[k], l[k + 3] - l[k + 1]);
    return { i, len };
  }).sort((a, b) => b.len - a.len || a.i - b.i);
  for (const { i } of order) {
    const l = lines[i], px: number[] = [], pz: number[] = [];
    for (let k = 0; k + 1 < l.length; k += 2) if (!px.length || Math.hypot(l[k] - px[px.length - 1], l[k + 1] - pz[pz.length - 1]) > 0.01) { px.push(l[k]); pz.push(l[k + 1]); }
    const n = px.length;
    if (n < 2) continue;
    const ux: number[] = [], uz: number[] = [], len: number[] = [];
    for (let k = 0; k + 1 < n; k++) { const d = Math.hypot(px[k + 1] - px[k], pz[k + 1] - pz[k]); len.push(d); ux.push((px[k + 1] - px[k]) / d); uz.push((pz[k + 1] - pz[k]) / d); }
    // the offset direction at each point (a point o across lies at p + m * o): the mitre where two pieces meet at a
    // bend under 37 degrees, each piece's own normal elsewhere (the outside of a sharper turn is paved by the fill)
    const mitre = (k: number, seg: number): [number, number] => {
      const own: [number, number] = [-uz[seg], ux[seg]];
      if (k === 0 || k === n - 1) return own;
      const ax = -uz[k - 1] - uz[k], az = ux[k - 1] + ux[k], al = Math.hypot(ax, az);
      if (al < 1e-6) return own;
      const cos = (ax / al) * -uz[k] + (az / al) * ux[k];
      return cos < 0.95 ? own : [ax / al / cos, az / al / cos];
    };
    // (a joint left unmitred, the turn sharper than the mitre's limit: the outside of the bend is the fill's)
    const bent = (j: number) => j > 0 && j < n - 1 && ux[j - 1] * ux[j] + uz[j - 1] * uz[j] < 0.805;
    let along = 0;
    for (let k = 0; k + 1 < n; k++) {
      lineSegs[i].push(segs.length);
      segs.push({ ax: px[k], az: pz[k], bx: px[k + 1], bz: pz[k + 1], ux: ux[k], uz: uz[k], len: len[k], ma: mitre(k, k), mb: mitre(k + 1, k), along, first: k === 0, last: k === n - 2, line: i, k, sharp: bent(k) || bent(k + 1), pair: [-1, -1] });
      along += len[k];
    }
  }
  stats.segments = segs.length;
  // ---- the pieces near each place
  const NEAR = 2 * BED_HW + 2 * BED_CLOSE;
  const grid = new Map<number, number[]>();
  const gk = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  segs.forEach((s, si) => {
    for (let i = Math.floor((Math.min(s.ax, s.bx) - NEAR) / 20); i <= Math.floor((Math.max(s.ax, s.bx) + NEAR) / 20); i++)
      for (let j = Math.floor((Math.min(s.az, s.bz) - NEAR) / 20); j <= Math.floor((Math.max(s.az, s.bz) + NEAR) / 20); j++) {
        const k = gk(i, j);
        let l = grid.get(k);
        if (!l) grid.set(k, (l = []));
        l.push(si);
      }
  });
  const nearby = (x: number, z: number) => grid.get(gk(Math.floor(x / 20), Math.floor(z / 20))) ?? [];
  // ---- double track: two lines laid alongside each other (within 11 degrees, 2.4 to 5 m apart) are paved between
  // them by both, each to the midline. The midline is found by casting a ray across from the track at each point to
  // the other line, and the halfway point is taken (both lines find the same line, to a few millimetres; on a curve
  // the edge is sampled every metre, so the chords of the two sides keep as close).
  const PAIR_MIN = 2.4, PAIR_MAX = NEAR;
  /** the other line alongside, cast across from (x, z) toward (dx, dz) (unit), heading (hx, hz): [line, distance] */
  const across = (x: number, z: number, dx: number, dz: number, hx: number, hz: number, own: number): [number, number] => {
    let best = PAIR_MAX + 0.4, line = -1;
    for (const o of nearby(x, z)) {
      const t = segs[o];
      if (t.line === own || Math.abs(t.ux * hx + t.uz * hz) < 0.98) continue;
      // ray (x, z) + r (dx, dz) against the piece a + q (b - a)
      const ex = t.bx - t.ax, ez = t.bz - t.az, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = t.ax - x, wz = t.az - z, r = (wx * ez - wz * ex) / den, q = (wx * dz - wz * dx) / den;
      if (r > 0 && r < best && q >= -1e-6 && q <= 1 + 1e-6) { best = r; line = t.line; }
    }
    return [line, best];
  };
  /** at each point of each line, the line alongside on either side and the offset to it (o: along the mitre) */
  const hitAt = (s: Seg, u: number, side: number): [number, number] => {
    const m = [s.ma[0] + (s.mb[0] - s.ma[0]) * u, s.ma[1] + (s.mb[1] - s.ma[1]) * u], ml = Math.hypot(m[0], m[1]);
    const [line, r] = across(s.ax + (s.bx - s.ax) * u, s.az + (s.bz - s.az) * u, (side * m[0]) / ml, (side * m[1]) / ml, s.ux, s.uz, s.line);
    return [line, r / ml];
  };
  const ends = segs.map((s) => [[hitAt(s, 0, -1), hitAt(s, 1, -1)], [hitAt(s, 0, 1), hitAt(s, 1, 1)]]);
  segs.forEach((s, si) => {
    for (const sd of [0, 1]) {
      const [a, b] = ends[si][sd];
      if (a[0] >= 0 && a[0] === b[0] && a[1] >= PAIR_MIN && a[1] <= PAIR_MAX && b[1] >= PAIR_MIN && b[1] <= PAIR_MAX) s.pair[sd] = a[0];
    }
  });
  /** which side of piece s the point lies on (0: −, 1: +) */
  const sideOf = (s: Seg, x: number, z: number) => ((x - s.ax) * -s.uz + (z - s.az) * s.ux >= 0 ? 1 : 0);
  /** the edge of the piece on one side: offsets (o) at parameters along it, sampled every metre on a curve where paired */
  const edgeOf = (si: number, sd: number): [number, number][] => {
    const s = segs[si];
    if (s.pair[sd] < 0) return [[0, BED_HW], [1, BED_HW]];
    const curved = Math.abs(s.ma[0] * s.mb[1] - s.ma[1] * s.mb[0]) > 0.005;
    const n = curved ? Math.max(1, Math.ceil(s.len / 1.0)) : 1, out: [number, number][] = [];
    for (let j = 0; j <= n; j++) {
      const u = j / n, h = j === 0 ? ends[si][sd][0] : j === n ? ends[si][sd][1] : hitAt(s, u, sd ? 1 : -1);
      out.push([u, h[0] === s.pair[sd] ? h[1] / 2 : BED_HW]);
    }
    return out;
  };
  // ---- which pieces meet anything their own strips cannot settle: another line's piece across them or near them
  // (not one alongside that both pave to the midline), a piece of their own line where it folds back, a sharp bend
  function gap(a: Seg, b: Seg) {
    const pt = (px: number, pz: number, s: Seg) => { const t = Math.max(0, Math.min(1, ((px - s.ax) * s.ux + (pz - s.az) * s.uz) / s.len)); return Math.hypot(s.ax + s.ux * s.len * t - px, s.az + s.uz * s.len * t - pz); };
    const d1 = (a.bx - a.ax) * (b.az - a.az) - (a.bz - a.az) * (b.ax - a.ax), d2 = (a.bx - a.ax) * (b.bz - a.az) - (a.bz - a.az) * (b.bx - a.ax);
    const d3 = (b.bx - b.ax) * (a.az - b.az) - (b.bz - b.az) * (a.ax - b.ax), d4 = (b.bx - b.ax) * (a.bz - b.az) - (b.bz - b.az) * (a.bx - b.ax);
    if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
    return Math.min(pt(b.ax, b.az, a), pt(b.bx, b.bz, a), pt(a.ax, a.az, b), pt(a.bx, a.bz, b));
  }
  /** (a short piece on a tight curve whose mitred edge runs backwards somewhere across the bed: twisted) */
  const twisted = (s: Seg) => [-BED_HW, BED_HW].some((o) => (s.bx + s.mb[0] * o - s.ax - s.ma[0] * o) * s.ux + (s.bz + s.mb[1] * o - s.az - s.ma[1] * o) * s.uz < 0.02);
  // (busy: a gap beside it to pave, or something to cut it; cut: another piece lies on it, or a rail runs through it)
  const cut = new Uint8Array(segs.length);
  const busy = segs.map((s, si) => {
    if (s.sharp || twisted(s)) { cut[si] = 1; return true; }
    let near = false;
    const seen = new Set<number>();
    for (let i = Math.floor(Math.min(s.ax, s.bx) / 20); i <= Math.floor(Math.max(s.ax, s.bx) / 20); i++)
      for (let j = Math.floor(Math.min(s.az, s.bz) / 20); j <= Math.floor(Math.max(s.az, s.bz) / 20); j++)
        for (const o of grid.get(gk(i, j)) ?? []) {
          if (o === si || seen.has(o)) continue;
          seen.add(o);
          const t = segs[o];
          if (t.line === s.line && Math.abs(t.k - s.k) <= 1) continue;
          const d = gap(s, t);
          if (d >= NEAR) continue;
          // (a piece further along its own line only meets this one where the line folds back on itself: nearer in
          // the plan than four fifths of the way along the line between them)
          if (t.line === s.line && d >= 0.8 * (t.k > s.k ? t.along - s.along - s.len : s.along - t.along - t.len)) continue;
          // (alongside, and both pave to the midline between them)
          const ts = sideOf(s, (t.ax + t.bx) / 2, (t.az + t.bz) / 2), st = sideOf(t, (s.ax + s.bx) / 2, (s.az + s.bz) / 2);
          if (s.pair[ts] === t.line && t.pair[st] === s.line) continue;
          if (d < 2 * BED_HW - 0.05) { cut[si] = 1; return true; }
          near = true;
        }
    return near;
  });
  for (let si = 0; si < segs.length; si++) { stats.cut += cut[si]; stats.busy += busy[si] ? 1 : 0; stats.paired += segs[si].pair[0] >= 0 || segs[si].pair[1] >= 0 ? 1 : 0; }
  /** a point o across at parameter u of a piece */
  const at = (s: Seg, u: number, o: number): [number, number] => [s.ax + (s.bx - s.ax) * u + (s.ma[0] + (s.mb[0] - s.ma[0]) * u) * o, s.az + (s.bz - s.az) * u + (s.ma[1] + (s.mb[1] - s.ma[1]) * u) * o];
  /** a band of the bed between two edges given as (u, o) lists, triangulated as a strip, each triangle facing up */
  const band = (s: Seg, inner: [number, number][], outer: [number, number][]) => {
    const vi = inner.map(([u, o]) => { const [x, z] = at(s, u, o); return [Math.fround(x), Math.fround(z), s.along + u * s.len, o]; });
    const vo = outer.map(([u, o]) => { const [x, z] = at(s, u, o); return [Math.fround(x), Math.fround(z), s.along + u * s.len, o]; });
    const ii = vi.map((v) => bed.v(v[0], 0.004, v[1], 0, 1, 0, v[2], v[3], 5)), io = vo.map((v) => bed.v(v[0], 0.004, v[1], 0, 1, 0, v[2], v[3], 5));
    const tri = (a: number[], b: number[], c: number[], ia: number, ib: number, ic: number) => {
      const cross = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      if (Math.abs(cross) < 1e-5) return;
      if (cross > 0) bed.idx.p3(ia, ib, ic); else bed.idx.p3(ia, ic, ib);
    };
    // (walk both edges by their parameter: each step adds the triangle that advances the edge that is behind)
    let p = 0, q = 0;
    while (p < vi.length - 1 || q < vo.length - 1) {
      const advI = q >= vo.length - 1 || (p < vi.length - 1 && inner[p + 1][0] <= outer[q + 1][0]);
      if (advI) { tri(vi[p], vi[p + 1], vo[q], ii[p], ii[p + 1], io[q]); p++; } else { tri(vi[p], vo[q + 1], vo[q], ii[p], io[q + 1], io[q]); q++; }
    }
  };
  /** the whole outline of a piece's bed in mm (its paired edges as sampled), counter-clockwise */
  const outlineOf = (si: number): Pt[] => {
    const s = segs[si], lo = edgeOf(si, 0), hi = edgeOf(si, 1), pts: Pt[] = [];
    for (const [u, o] of lo) { const [x, z] = at(s, u, -o); pts.push({ X: Math.round(x * S), Y: Math.round(z * S) }); }
    for (let j = hi.length - 1; j >= 0; j--) { const [x, z] = at(s, hi[j][0], hi[j][1]); pts.push({ X: Math.round(x * S), Y: Math.round(z * S) }); }
    return ccw(pts);
  };
  // ---- the pieces that meet nothing they cannot settle are laid straight away: the middle between the rails, and
  // on either side the band from the rail's groove to the bed's edge (or to the midline with the line alongside)
  segs.forEach((s, si) => {
    if (cut[si]) return;
    const g0 = RAIL_OFF - RAIL_HW, g1 = RAIL_OFF + RAIL_HW;
    band(s, [[0, -g0], [1, -g0]], [[0, g0], [1, g0]]);
    for (const sd of [0, 1]) {
      const e = edgeOf(si, sd), sign = sd ? 1 : -1;
      band(s, [[0, sign * g1], [1, sign * g1]], e.map(([u, o]) => [u, sign * o]));
      stats.bedM2 += s.len * (e.reduce((a, [, o]) => a + o, 0) / e.length - g1);
    }
    stats.bedM2 += s.len * 2 * g0;
  });
  /** a piece's corners o metres either side of its track, in mm (ext: carried on past the line's own ends), in a
   *  fixed order: -o at the start, -o at the end, +o at the end, +o at the start */
  const cornersOf = (s: Seg, o: number, ext = 0): Pt[] => {
    const a0 = s.first ? ext : 0, b0 = s.last ? ext : 0;
    const ax = s.ax - s.ux * a0, az = s.az - s.uz * a0, bx = s.bx + s.ux * b0, bz = s.bz + s.uz * b0;
    const pt = (x: number, z: number, m: [number, number], d: number): Pt => ({ X: Math.round((x + m[0] * d) * S), Y: Math.round((z + m[1] * d) * S) });
    return [pt(ax, az, s.ma, -o), pt(bx, bz, s.mb, -o), pt(bx, bz, s.mb, o), pt(ax, az, s.ma, o)];
  };
  /** (every polygon is cut with one winding: under the non-zero rule two that overlap with opposite windings cancel) */
  function ccw(p: Pt[]) { return C.Clipper.Area(p) < 0 ? p.slice().reverse() : p; }
  /** (along, across) at a point near the piece: its bilinear map (point = a + (b − a) u + m(u) d), inverted */
  const uvOf = (s: Seg, ext: number, x: number, z: number): [number, number] => {
    const a0 = s.first ? ext : 0, b0 = s.last ? ext : 0;
    const ax = s.ax - s.ux * a0, az = s.az - s.uz * a0, bx = s.bx + s.ux * b0, bz = s.bz + s.uz * b0;
    const f = (u: number, d: number) => {
      const mx = s.ma[0] + (s.mb[0] - s.ma[0]) * u, mz = s.ma[1] + (s.mb[1] - s.ma[1]) * u;
      return [ax + (bx - ax) * u + mx * d, az + (bz - az) * u + mz * d];
    };
    const L = s.len + a0 + b0;
    let u = ((x - ax) * s.ux + (z - az) * s.uz) / L, d = (x - ax) * -s.uz + (z - az) * s.ux;
    for (let it = 0; it < 4; it++) {
      const [fx, fz] = f(u, d), h = 1e-4;
      const [ux1, uz1] = f(u + h, d), [dx1, dz1] = f(u, d + h);
      const j11 = (ux1 - fx) / h, j21 = (uz1 - fz) / h, j12 = (dx1 - fx) / h, j22 = (dz1 - fz) / h, det = j11 * j22 - j12 * j21;
      if (Math.abs(det) < 1e-9) break;
      const ex = x - fx, ez = z - fz;
      u += (j22 * ex - j12 * ez) / det; d += (-j21 * ex + j11 * ez) / det;
    }
    return [s.along - a0 + u * L, d];
  };
  // ---- the rest is cut, each piece by what lies near it
  const bbox = (p: Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of p) { if (q.X < x0) x0 = q.X; if (q.X > x1) x1 = q.X; if (q.Y < y0) y0 = q.Y; if (q.Y > y1) y1 = q.Y; } return [x0, y0, x1, y1]; };
  const meets = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
  /** a cut: into paths, or straight into a tree of strictly simple polygons (no ring touching itself or another at
   *  a point, which the triangulation would bridge) */
  const run = (type: number, subj: Pt[][], clip: Pt[][], tree?: any) => {
    const c = new C.Clipper();
    if (tree) c.StrictlySimple = true;
    c.AddPaths(subj, C.PolyType.ptSubject, true);
    if (clip.length) c.AddPaths(clip, C.PolyType.ptClip, true);
    const out = tree ?? new C.Paths();
    c.Execute(type, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    return out;
  };
  /** lays polygons (a tree of them): triangulated, each vertex given the owning piece's coordinates */
  const lay = (tree: any, s: Seg, ext: number) => {
    let area = 0;
    for (const poly of C.JS.PolyTreeToExPolygons(tree) as ExPoly[]) {
      if (Math.abs(C.Clipper.Area(poly.outer)) < 2000) continue; // (under 20 cm2: a sliver)
      const flat: number[] = [], holes: number[] = [];
      // (as the buffer will hold them: a sliver's turn is decided on the same numbers the card draws)
      [poly.outer, ...poly.holes].forEach((r, ri) => { if (ri > 0) holes.push(flat.length / 2); for (const p of r) flat.push(Math.fround(p.X / S), Math.fround(p.Y / S)); });
      const tri = earcut(flat, holes, 2);
      const base = bed.p.n / 3;
      for (let k = 0; k < flat.length; k += 2) { const [u, w] = uvOf(s, ext, flat[k], flat[k + 1]); bed.v(flat[k], 0.004, flat[k + 1], 0, 1, 0, u, w, 5); }
      const inPoly = (x: number, z: number) => {
        const p = { X: Math.round(x * S), Y: Math.round(z * S) };
        return C.Clipper.PointInPolygon(p, poly.outer) === 1 && poly.holes.every((h) => C.Clipper.PointInPolygon(p, h) !== 1);
      };
      for (let k = 0; k < tri.length; k += 3) {
        const t0 = tri[k], t1 = tri[k + 1], t2 = tri[k + 2];
        const cross = (flat[t1 * 2 + 1] - flat[t0 * 2 + 1]) * (flat[t2 * 2] - flat[t0 * 2]) - (flat[t1 * 2] - flat[t0 * 2]) * (flat[t2 * 2 + 1] - flat[t0 * 2 + 1]);
        if (Math.abs(cross) < 1e-5) continue;
        // (a triangle the triangulation laid outside its polygon is dropped)
        if (!inPoly((flat[t0 * 2] + flat[t1 * 2] + flat[t2 * 2]) / 3, (flat[t0 * 2 + 1] + flat[t1 * 2 + 1] + flat[t2 * 2 + 1]) / 3)) continue;
        if (cross > 0) bed.idx.p3(base + t0, base + t1, base + t2); else bed.idx.p3(base + t0, base + t2, base + t1);
      }
      area += C.Clipper.Area(poly.outer) + poly.holes.reduce((a, h) => a + C.Clipper.Area(h), 0);
      stats.pieces++;
    }
    return area / (S * S);
  };
  const outlines: ({ p: Pt[]; b: number[] } | undefined)[] = [];
  const outline = (si: number) => outlines[si] ?? (outlines[si] = (() => { const p = outlineOf(si); return { p, b: bbox(p) }; })());
  /** every piece whose outline meets the box (mm), from the grid */
  const around = (b: number[]) => {
    const out = new Set<number>();
    for (let i = Math.floor(b[0] / S / 20); i <= Math.floor(b[2] / S / 20); i++) for (let j = Math.floor(b[1] / S / 20); j <= Math.floor(b[3] / S / 20); j++)
      for (const o of grid.get(gk(i, j)) ?? []) if (meets(outline(o).b, b)) out.add(o);
    return [...out];
  };
  /** a rail's groove band, carried 5 cm past both ends of its piece so that it cuts a piece through (a band ending on
   *  a piece's own end leaves a ring that touches itself) */
  const railBands = (si: number) => [-1, 1].map((side) => {
    const s = { ...segs[si], first: true, last: true };
    const inner = cornersOf(s, side * (RAIL_OFF - RAIL_HW), 0.05), outer = cornersOf(s, side * (RAIL_OFF + RAIL_HW), 0.05);
    return ccw([inner[0], inner[1], outer[1], outer[0]]);
  });
  // 1) each cut piece's own bed, less what longer lines (and earlier pieces of its own) have laid, less every piece
  // laid whole as its strips whatever its rank (those are down already), less every rail near it
  for (let si = 0; si < segs.length; si++) {
    if (!cut[si]) continue;
    const { p: q, b } = outline(si), s = segs[si];
    // (the next piece of its own line and the one before meet it on a shared mitre, and add nothing, unless the bend
    // between them is too sharp to mitre)
    const near = around(b).filter((o) => o !== si && !(segs[o].line === s.line && Math.abs(segs[o].k - s.k) === 1 && !s.sharp && !segs[o].sharp));
    const clip = near.filter((o) => o < si || !cut[o]).map((o) => outline(o).p);
    for (const o of [si, ...near]) for (const r of railBands(o)) if (meets(bbox(r), b)) clip.push(r);
    stats.bedM2 += lay(run(C.ClipType.ctDifference, [q], clip, new C.PolyTree()), segs[si], 0);
  }
  // 2) the gaps narrower than 2 * BED_CLOSE between beds round the busy pieces, closed over once for each cluster of
  // busy pieces (those within NEAR of each other), and each piece of that fill given whole to the busy piece whose
  // track passes nearest it, its blocks carried on
  const root = new Int32Array(segs.length).map((_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
  for (let si = 0; si < segs.length; si++) {
    if (!busy[si]) continue;
    const s = segs[si];
    for (const o of nearby((s.ax + s.bx) / 2, (s.az + s.bz) / 2)) if (o !== si && busy[o] && gap(s, segs[o]) < NEAR) root[find(o)] = find(si);
  }
  const clusters = new Map<number, number[]>();
  for (let si = 0; si < segs.length; si++) if (busy[si]) { const r = find(si); let l = clusters.get(r); if (!l) clusters.set(r, (l = [])); l.push(si); }
  const R = BED_HW + BED_CLOSE;
  for (const members of clusters.values()) {
    const cb = members.map((si) => outline(si).b).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    const pad = (2 * BED_CLOSE + 0.5) * S;
    const all = run(C.ClipType.ctUnion, around([cb[0] - pad, cb[1] - pad, cb[2] + pad, cb[3] + pad]).map((o) => outline(o).p), []);
    const co = new C.ClipperOffset(2, 0.25 * S);
    co.AddPaths(all, C.JoinType.jtRound, C.EndType.etClosedPolygon);
    const grown = new C.Paths();
    co.Execute(grown, BED_CLOSE * S);
    const co2 = new C.ClipperOffset(2, 0.25 * S);
    co2.AddPaths(grown, C.JoinType.jtRound, C.EndType.etClosedPolygon);
    const closed = new C.Paths();
    co2.Execute(closed, -BED_CLOSE * S);
    // (what this cluster may pave: within BED_HW + BED_CLOSE of its own busy tracks, carried on past a line's end;
    // two clusters lie at least NEAR apart, so what they pave never meets)
    const region = members.map((si) => ccw(cornersOf(segs[si], R, BED_CLOSE)));
    const tree = run(C.ClipType.ctDifference, run(C.ClipType.ctIntersection, closed, region), all, new C.PolyTree());
    for (const poly of C.JS.PolyTreeToExPolygons(tree) as ExPoly[]) {
      if (Math.abs(C.Clipper.Area(poly.outer)) < 2000) continue;
      let cx = 0, cz = 0;
      for (const p of poly.outer) { cx += p.X; cz += p.Y; }
      cx /= poly.outer.length * S; cz /= poly.outer.length * S;
      let best = Infinity, owner = -1;
      for (const si of members) {
        const s = segs[si], q = Math.max(0, Math.min(s.len, (cx - s.ax) * s.ux + (cz - s.az) * s.uz));
        const d = Math.hypot(s.ax + s.ux * q - cx, s.az + s.uz * q - cz);
        if (d < best) { best = d; owner = si; }
      }
      const one = new C.PolyTree(), c = new C.Clipper();
      c.StrictlySimple = true;
      c.AddPaths([poly.outer, ...poly.holes], C.PolyType.ptSubject, true);
      c.Execute(C.ClipType.ctUnion, one, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
      stats.fillM2 += lay(one, segs[owner], BED_CLOSE);
    }
  }
  // ---- the bed's depth where the bed itself leaves the ground's (for the depth alone: src/render/cityNext.ts,
  // `pavements`). The ground writes its depth 2 cm under the street (cityNext.ts, `groundDepth`) and the bed 4 mm over
  // it, so every rail's groove, cut out of the bed for the street's rails to show, was a slot a few centimetres deep
  // and a pixel wide, and every edge of the bed a step as deep: the ambient occlusion shaded each a little differently
  // from one frame to the next, and seen from above the rails and the bed's edges crawled. So each piece's two grooves
  // are laid at the bed's height, mitre to mitre as the bed's own strips (`depth`, drawn as the bed is, pulled toward
  // the eye by as much), and from each of its edges an apron runs down from the bed's height to under the ground's
  // depth (`apron`), so the occlusion meets a slope of three centimetres over 60 cm
  const depth = new Mesh(), apron = new Mesh();
  /** a strip between two edges given as (u, o, y) lists of the same length */
  const strip = (into: Mesh, s: Seg, a: [number, number, number][], b: [number, number, number][]) => {
    const ia = a.map(([u, o, y]) => { const [x, z] = at(s, u, o); return into.v(Math.fround(x), y, Math.fround(z), 0, 1, 0, 0, 0, 5); });
    const ib = b.map(([u, o, y]) => { const [x, z] = at(s, u, o); return into.v(Math.fround(x), y, Math.fround(z), 0, 1, 0, 0, 0, 5); });
    for (let k = 0; k + 1 < a.length; k++) { into.idx.p3(ia[k], ia[k + 1], ib[k + 1]); into.idx.p3(ia[k], ib[k + 1], ib[k]); }
  };
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    for (const side of [-1, 1]) {
      const g0 = side * (RAIL_OFF - RAIL_HW), g1 = side * (RAIL_OFF + RAIL_HW);
      strip(depth, s, [[0, g0, 0.004], [1, g0, 0.004]], [[0, g1, 0.004], [1, g1, 0.004]]);
      const e = edgeOf(si, side > 0 ? 1 : 0);
      strip(apron, s, e.map(([u, o]) => [u, side * o, 0.004]), e.map(([u, o]) => [u, side * (o + APRON_W), APRON_Y]));
    }
  }
  return { mesh: bed, depth, apron, stats };
}
