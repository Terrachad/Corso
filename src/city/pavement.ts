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

export const KERB_H = 0.15;
const KERB_W = 0.3;
/** a dropped kerb's upstand at a crossing, the lean of a stone's face, where its top begins, and the round of its arris (m) */
const KERB_LOW = 0.04, KERB_LEAN = 0.01, KERB_ARRIS = 0.035, KERB_ROUND = 0.028;

export interface PaveBuffers { position: Float32Array; normal: Float32Array; uv: Float32Array; kind: Uint8Array; index: Uint32Array }
export interface GutterBuffers { position: Float32Array; alpha: Uint8Array; index: Uint32Array }
export interface Pavement { pave: PaveBuffers; kerb: PaveBuffers; bed: PaveBuffers; gutter: GutterBuffers; stats: { paveTris: number; kerbTris: number } }

type Pt = { X: number; Y: number };

function paths(coords: number[], rings: number[]): Pt[][] {
  const out: Pt[][] = [];
  for (let i = 0; i < rings.length; ) {
    let st = rings[i];
    const lens = [rings[i + 1], ...rings.slice(i + 3, i + 3 + rings[i + 2])];
    i += 3 + rings[i + 2];
    for (const len of lens) {
      const p: Pt[] = [];
      for (let k = 0; k < len; k++) p.push({ X: coords[(st + k) * 2], Y: coords[(st + k) * 2 + 1] });
      out.push(p);
      st += len;
    }
  }
  return out;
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

type ExPoly = { outer: Pt[]; holes: Pt[][] };

/**
 * Where the pavement comes down to the road. At each end of a zebra the kerb sinks over a metre of flare each
 * side to 4 cm for the width of the crossing, and the pavement behind it ramps up to its full height over a
 * metre and a half. One function of the plan gives the share of the drop at any point, and every mesh (kerb
 * stones, pavement top, edge faces) reads its heights from it, so they meet whatever their own vertices are.
 * `ends`: x, z, the kerb's direction (x, z) and the side the pavement lies on, five numbers each.
 */
function dropField(ends: number[]) {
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
  const drop = (x: number, z: number) => {
    let best = 0;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get(key(cx + i, cz + j));
      if (!l) continue;
      for (const e of l) {
        const px = x - ends[e], pz = z - ends[e + 1], tx = ends[e + 2], tz = ends[e + 3], s = ends[e + 4];
        const u = px * tx + pz * tz, v = (px * -tz + pz * tx) * s;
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
        if (Math.hypot(ax + dx * t - ends[e], az + dz * t - ends[e + 1]) < 3.1) return true;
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
    for (let e = 0; e < ends.length; e += 5) {
      const tx = ends[e + 2], tz = ends[e + 3], s = ends[e + 4], nx = -tz * s, nz = tx * s;
      const at = (u: number, v: number) => ({ X: Math.round((ends[e] + tx * u + nx * v) * 10), Y: Math.round((ends[e + 1] + tz * u + nz * v) * 10) });
      const U = HALF + FLARE + 0.2;
      out.push([at(-U, -1), at(U, -1), at(U, DEPTH + 0.2), at(-U, DEPTH + 0.2)]);
    }
    return out;
  };
  return { drop, near, cuts, plane, zones };
}

/**
 * Splits at its middle every edge longer than `max` along which the height is not a plane (and any edge over
 * 2.4 m), the same on both sides of it, so the mesh stays closed.
 */
function refine(flat: number[], tri: number[], max: number, plane: (ax: number, az: number, bx: number, bz: number) => boolean) {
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
    const needs = (p: number, q: number, l2: number) => l2 > max * max && (l2 > 5.76 || !plane(flat[p * 2], flat[p * 2 + 1], flat[q * 2], flat[q * 2 + 1]));
    const nab = needs(a, b, ab) ? ab : 0, nbc = needs(b, c, bc) ? bc : 0, nca = needs(c, a, ca) ? ca : 0, m = Math.max(nab, nbc, nca);
    if (m === 0 || flat.length > limit) { out.push(a, b, c); continue; }
    if (m === nab) { const p = mid(a, b); todo.push(a, p, c, p, b, c); }
    else if (m === nbc) { const p = mid(b, c); todo.push(a, b, p, a, p, c); }
    else { const p = mid(c, a); todo.push(a, b, p, p, b, c); }
  }
  return out;
}

/** tramLines: track centre polylines in metres [x0, z0, x1, z1, ...]; crossings: the zebra ends (RoadMarks.crossings) */
export function buildPavement(f: CityFile, tramLines: number[][], crossings: number[] = []): Pavement {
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
  // points along the tracks, hashed, for "is this kerb edge on a track"
  const trackCells = new Set<number>();
  const cellOf = (x: number, z: number) => (Math.floor(x / 2) + 8192) * 16384 + (Math.floor(z / 2) + 8192);
  for (const l of tramLines) for (let k = 0; k + 3 < l.length; k += 2) {
    const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    for (let t = 0; t <= n; t++) trackCells.add(cellOf(ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n));
  }
  const onTrack = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (trackCells.has(cellOf(x + i * 1.2, z + j * 1.2))) return true;
    return false;
  };

  const field = dropField(crossings);
  const heightAt = (x: number, z: number) => KERB_H - (KERB_H - KERB_LOW) * field.drop(x, z);

  // ---- pavement: sidewalk − roadway − corridors
  const pave = new Mesh();
  {
    const c1 = new C.Clipper();
    c1.AddPaths(paths(f.sidewalk.coords, f.sidewalk.rings), C.PolyType.ptSubject, true);
    c1.AddPaths(paths(f.asphalt.coords, f.asphalt.rings), C.PolyType.ptClip, true);
    const r1 = new C.Paths();
    c1.Execute(C.ClipType.ctDifference, r1, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd);
    const c2 = new C.Clipper();
    c2.AddPaths(r1, C.PolyType.ptSubject, true);
    c2.AddPaths(corridors, C.PolyType.ptClip, true);
    const tree = new C.PolyTree();
    c2.Execute(C.ClipType.ctDifference, tree, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftNonZero);
    const ex: ExPoly[] = C.JS.PolyTreeToExPolygons(tree);
    // the tops: level everywhere but in the ramps, which are cut out and meshed finely enough to carry the slope
    const top = (poly: ExPoly, ramp: boolean) => {
      const flat: number[] = [], holes: number[] = [];
      const ringsOf = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < ringsOf.length; ri++) {
        if (ri > 0) holes.push(flat.length / 2);
        for (const p of ringsOf[ri]) flat.push(p.X / 10, p.Y / 10);
      }
      if (flat.length < 6) return;
      let tri: number[] = earcut(flat, holes, 2);
      if (ramp) tri = refine(flat, tri, 0.5, field.plane);
      const base = pave.p.n / 3;
      for (let k = 0; k < flat.length; k += 2) pave.v(flat[k], ramp ? heightAt(flat[k], flat[k + 1]) : KERB_H, flat[k + 1], 0, 1, 0, flat[k], flat[k + 1], 0);
      for (let k = 0; k < tri.length; k += 3) {
        const t0 = tri[k], t1 = tri[k + 1], t2 = tri[k + 2];
        const e1x = flat[t1 * 2] - flat[t0 * 2], e1z = flat[t1 * 2 + 1] - flat[t0 * 2 + 1];
        const e2x = flat[t2 * 2] - flat[t0 * 2], e2z = flat[t2 * 2 + 1] - flat[t0 * 2 + 1];
        const cross = e1z * e2x - e1x * e2z;
        if (Math.abs(cross) < 1e-7) continue;
        if (cross > 0) pave.idx.p3(base + t0, base + t1, base + t2); else pave.idx.p3(base + t0, base + t2, base + t1);
      }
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
    // a face on every edge, down to the street
    for (const poly of ex) {
      const ringsOf = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < ringsOf.length; ri++) {
        const r: Ring = { x: ringsOf[ri].map((p) => p.X / 10), z: ringsOf[ri].map((p) => p.Y / 10) };
        let sign = signedArea(r) > 0 ? 1 : -1;
        if (ri > 0) sign = -sign;
        let along = 0;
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
            const u0 = along + len * ta, u1 = along + len * tb;
            const i0 = pave.v(ax, 0, az, nx, 0, nz, u0, 0, 1), i1 = pave.v(bx, 0, bz, nx, 0, nz, u1, 0, 1);
            const i2 = pave.v(bx, hb, bz, nx, 0, nz, u1, hb, 1), i3 = pave.v(ax, ha, az, nx, 0, nz, u0, ha, 1);
            // (a, b, b-up) faces the direction m when dx * mz - dz * mx > 0
            if (dx * nz - dz * nx > 0) pave.idx.quad(i0, i1, i2, i3); else pave.idx.quad(i0, i3, i2, i1);
          }
          along += len;
        }
      }
    }
  }

  // ---- kerb stones and gutters along the roadway outline. A stone in section: a face that leans back a
  // centimetre, an arris rounded over three, a level top 30 cm deep. Along a curve the stones turn smoothly (the
  // normals are shared from one length to the next); at a crossing the whole stone sinks to 4 cm.
  const kerb = new Mesh();
  const gp = new F32(), ga = new U8(), gi = new U32();
  {
    const A = f.asphalt, Cc = A.coords;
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
    for (let i = 0; i < A.rings.length; ) {
      let st = A.rings[i];
      const lens = [A.rings[i + 1], ...A.rings.slice(i + 3, i + 3 + A.rings[i + 2])];
      i += 3 + A.rings[i + 2];
      for (let li = 0; li < lens.length; li++) {
        const len0 = lens[li];
        const r: Ring = { x: [], z: [] };
        // (which point of the outline each of the kerb's is)
        const oi: number[] = [];
        for (let k = 0; k < len0; k++) { r.x.push(Cc[(st + k) * 2] / 10); r.z.push(Cc[(st + k) * 2 + 1] / 10); oi.push(k); }
        const seam = (k: number, j: number) => {
          const a = (st + oi[k]) * 2, b = (st + oi[j]) * 2;
          return (Cc[a] === Cc[b] && Cc[a] % 2500 === 0) || (Cc[a + 1] === Cc[b + 1] && Cc[a + 1] % 2500 === 0);
        };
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
          const off = seam(k, j) || onTrack((r.x[k] + r.x[j]) / 2, (r.z[k] + r.z[j]) / 2);
          const ts = off ? [1] : field.cuts(r.x[k], r.z[k], r.x[j], r.z[j]);
          for (let t = 0, ta = 0; t < ts.length; ta = ts[t++]) { d.x.push(r.x[k] + dx * ta); d.z.push(r.z[k] + dz * ta); skip.push(off); }
        }
        const n = d.x.length;
        if (n < 3) { st += len0; continue; }
        const lean = unfold(d, offsetRing(d, sign, KERB_LEAN), sign), arris = unfold(lean, offsetRing(d, sign, KERB_ARRIS), sign), back = unfold(arris, offsetRing(d, sign, KERB_W), sign), inner = offsetRing(d, sign, -0.5);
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
        st += len0;
      }
    }
  }
  // ---- the tram bed: granite blocks (masselli) laid across the track, in three strips that leave the rails and
  // their grooves showing. A coordinate along the track and one across it let the blocks follow every curve.
  const bed = new Mesh();
  for (const l of tramLines) {
    let along = 0;
    for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const px = -(bz - az) / len, pz = (bx - ax) / len;
      for (const [o0, o1] of [[-1.5, -0.8], [-0.645, 0.645], [0.8, 1.5]]) {
        const Y = 0.004;
        const i0 = bed.v(ax + px * o0, Y, az + pz * o0, 0, 1, 0, along, o0, 5), i1 = bed.v(bx + px * o0, Y, bz + pz * o0, 0, 1, 0, along + len, o0, 5);
        const i2 = bed.v(bx + px * o1, Y, bz + pz * o1, 0, 1, 0, along + len, o1, 5), i3 = bed.v(ax + px * o1, Y, az + pz * o1, 0, 1, 0, along, o1, 5);
        const e1x = bx - ax, e1z = bz - az, e2x = bx + px * o1 - ax - px * o0, e2z = bz + pz * o1 - az - pz * o0;
        if (e1z * e2x - e1x * e2z > 0) bed.idx.quad(i0, i1, i2, i3); else bed.idx.quad(i0, i3, i2, i1);
      }
      along += len;
    }
  }
  const pv = pave.out(), kb = kerb.out();
  return { pave: pv, kerb: kb, bed: bed.out(), gutter: { position: gp.out(), alpha: ga.out(), index: gi.out() }, stats: { paveTris: pv.index.length / 3, kerbTris: kb.index.length / 3 } };
}
