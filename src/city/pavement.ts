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

/** tramLines: track centre polylines in metres [x0, z0, x1, z1, ...] */
export function buildPavement(f: CityFile, tramLines: number[][]): Pavement {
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
    const ex: { outer: Pt[]; holes: Pt[][] }[] = C.JS.PolyTreeToExPolygons(tree);
    for (const poly of ex) {
      const flat: number[] = [], holes: number[] = [];
      const ringsOf = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < ringsOf.length; ri++) {
        if (ri > 0) holes.push(flat.length / 2);
        for (const p of ringsOf[ri]) flat.push(p.X / 10, p.Y / 10);
      }
      if (flat.length < 6) continue;
      const tri = earcut(flat, holes, 2);
      const base = pave.p.n / 3;
      for (let k = 0; k < flat.length; k += 2) pave.v(flat[k], KERB_H, flat[k + 1], 0, 1, 0, flat[k], flat[k + 1], 0);
      for (let k = 0; k < tri.length; k += 3) {
        const t0 = tri[k], t1 = tri[k + 1], t2 = tri[k + 2];
        const e1x = flat[t1 * 2] - flat[t0 * 2], e1z = flat[t1 * 2 + 1] - flat[t0 * 2 + 1];
        const e2x = flat[t2 * 2] - flat[t0 * 2], e2z = flat[t2 * 2 + 1] - flat[t0 * 2 + 1];
        if (e1z * e2x - e1x * e2z > 0) pave.idx.p3(base + t0, base + t1, base + t2); else pave.idx.p3(base + t0, base + t2, base + t1);
      }
      // a face on every edge, down to the street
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
          const i0 = pave.v(r.x[k], 0, r.z[k], nx, 0, nz, along, 0, 1), i1 = pave.v(r.x[j], 0, r.z[j], nx, 0, nz, along + len, 0, 1);
          const i2 = pave.v(r.x[j], KERB_H, r.z[j], nx, 0, nz, along + len, KERB_H, 1), i3 = pave.v(r.x[k], KERB_H, r.z[k], nx, 0, nz, along, KERB_H, 1);
          // (a, b, b-up) faces the direction m when dx * mz - dz * mx > 0
          if (dx * nz - dz * nx > 0) pave.idx.quad(i0, i1, i2, i3); else pave.idx.quad(i0, i3, i2, i1);
          along += len;
        }
      }
    }
  }

  // ---- kerb prisms and gutters along the roadway outline
  const kerb = new Mesh();
  const gp = new F32(), ga = new U8(), gi = new U32();
  {
    const A = f.asphalt, Cc = A.coords;
    for (let i = 0; i < A.rings.length; ) {
      let st = A.rings[i];
      const lens = [A.rings[i + 1], ...A.rings.slice(i + 3, i + 3 + A.rings[i + 2])];
      i += 3 + A.rings[i + 2];
      for (let li = 0; li < lens.length; li++) {
        const len0 = lens[li];
        const r: Ring = { x: [], z: [] };
        for (let k = 0; k < len0; k++) { r.x.push(Cc[(st + k) * 2] / 10); r.z.push(Cc[(st + k) * 2 + 1] / 10); }
        const seam = (k: number, j: number) => {
          const a = (st + k) * 2, b = (st + j) * 2;
          return (Cc[a] === Cc[b] && Cc[a] % 2500 === 0) || (Cc[a + 1] === Cc[b + 1] && Cc[a + 1] % 2500 === 0);
        };
        let sign = signedArea(r) > 0 ? 1 : -1;
        if (li > 0) sign = -sign;
        const back = offsetRing(r, sign, KERB_W), inner = offsetRing(r, sign, -0.5);
        let along = 0;
        for (let k = 0; k < len0; k++) {
          const j = (k + 1) % len0;
          const dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], len = Math.hypot(dx, dz);
          if (len < 0.02) continue;
          const u0 = along, u1 = along + len;
          along = u1;
          if (seam(k, j) || onTrack((r.x[k] + r.x[j]) / 2, (r.z[k] + r.z[j]) / 2)) continue;
          const nx = (sign * dz) / len, nz = (-sign * dx) / len;
          const H = KERB_H;
          // the face toward the roadway
          {
            const i0 = kerb.v(r.x[k], 0, r.z[k], -nx, 0, -nz, u0, 0, 2), i1 = kerb.v(r.x[j], 0, r.z[j], -nx, 0, -nz, u1, 0, 2);
            const i2 = kerb.v(r.x[j], H, r.z[j], -nx, 0, -nz, u1, H, 2), i3 = kerb.v(r.x[k], H, r.z[k], -nx, 0, -nz, u0, H, 2);
            if (dz * nx - dx * nz > 0) kerb.idx.quad(i0, i1, i2, i3); else kerb.idx.quad(i0, i3, i2, i1);
          }
          // the top
          {
            const i0 = kerb.v(r.x[k], H, r.z[k], 0, 1, 0, u0, 0, 3), i1 = kerb.v(r.x[j], H, r.z[j], 0, 1, 0, u1, 0, 3);
            const i2 = kerb.v(back.x[j], H, back.z[j], 0, 1, 0, u1, KERB_W, 3), i3 = kerb.v(back.x[k], H, back.z[k], 0, 1, 0, u0, KERB_W, 3);
            const e1x = r.x[j] - r.x[k], e1z = r.z[j] - r.z[k], e2x = back.x[j] - r.x[k], e2z = back.z[j] - r.z[k];
            if (e1z * e2x - e1x * e2z > 0) kerb.idx.quad(i0, i1, i2, i3); else kerb.idx.quad(i0, i3, i2, i1);
          }
          // the back (hidden wherever a pavement stands behind it)
          {
            const i0 = kerb.v(back.x[k], 0, back.z[k], nx, 0, nz, u0, 0, 2), i1 = kerb.v(back.x[j], 0, back.z[j], nx, 0, nz, u1, 0, 2);
            const i2 = kerb.v(back.x[j], H, back.z[j], nx, 0, nz, u1, H, 2), i3 = kerb.v(back.x[k], H, back.z[k], nx, 0, nz, u0, H, 2);
            const ex = back.x[j] - back.x[k], ez = back.z[j] - back.z[k];
            if (ex * nz - ez * nx > 0) kerb.idx.quad(i0, i1, i2, i3); else kerb.idx.quad(i0, i3, i2, i1);
          }
          // gutter: dark at the kerb's foot, gone half a metre out
          {
            const b = gp.n / 3;
            gp.p3(r.x[k], 0.006, r.z[k]); ga.p4(0, 0, 0, 96);
            gp.p3(r.x[j], 0.006, r.z[j]); ga.p4(0, 0, 0, 96);
            gp.p3(inner.x[j], 0.006, inner.z[j]); ga.p4(0, 0, 0, 0);
            gp.p3(inner.x[k], 0.006, inner.z[k]); ga.p4(0, 0, 0, 0);
            gi.quad(b, b + 1, b + 2, b + 3);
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
