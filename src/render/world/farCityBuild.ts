import earcut from 'earcut';
import type { CityFile } from '../../city/data';
import { rand, F32, U8, U32 } from '../../city/geomUtil';
import { replacedBuildings } from '../../city/landmarkSites';

// The far city (?v=next): what stands where the detailed city is not held, in one buffer.
//  - Every mapped building again as a plain prism in its own wall and roof colour, drawn a little inside the
//    real one: where the real block is on the card it covers its prism, and where it is not (past the reach of
//    the stream) the prism stands for it. The skyline's towers are among them at their mapped heights.
//  - Beyond the map: 1.3 km of blocks that were never mapped, laid out by rule on a bent grid: perimeter blocks
//    with a court and a tiled roof, slabs, sheds, a park now and then.
//  - The ground under those blocks and on to the edge of sight. The material paints the same grid on it
//    further out (./farCity.ts), so the city goes on as roofs and streets, then as fields.
// Plain functions: run in a worker (./farCity.worker.ts) or under node.

/** how far inside the real building a prism's walls stand, and how far under its eaves its top (m) */
const INSET = 0.7, DROP = 1.1;
/** the bent grid of the unmapped blocks: cell (m), street width (m), and how wide the ring of built blocks is (m) */
export const GRID = { cx: 104, cz: 82, street: 15, turn: 0.3, ring: 1300, reach: 30000 };

const hex = (h: number): [number, number, number] => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
// (the city's own palette: src/city/build.worker.ts)
const WALLS = [0xd8b26a, 0xe1c287, 0xcf9f68, 0xe6d7ba, 0xdcc49c, 0xd39c7e, 0xc88a66, 0xe2cfae, 0xbcb1a0, 0xe9e1d1, 0xd5b48a, 0xc9a27a, 0xb98f6e, 0xdfc8a8].map(hex);
const MODERN = [0xc9cdcf, 0xb8bec2, 0xd6d4ce, 0xa9b1b8, 0xcfc9bf].map(hex);
// (the unmapped blocks' own greys: quieter, they are never the subject)
const PLAIN = [0xa7a59d, 0x9a9890, 0xb3ada0, 0x8e8f8c].map(hex);
const TERRACOTTA = [0xb4603f, 0xa85a3c, 0xbd6c48, 0x9e5540, 0xae6a4e, 0x93574a, 0xb87a5c, 0xa04a32, 0x8f6152, 0xc27a55].map(hex);
const BRICK = [0xa65c42, 0x9b5440, 0xb0664a].map(hex);
const FLAT_ROOFS = [0x8f8a82, 0x9b968d, 0x86827c, 0xa39d92].map(hex);
const LANDMARK_WALL = hex(0xeee7da);

/** The grid's bend, shared with the material: a point of the plan to a point of the straight grid. */
export function bend(x: number, z: number): [number, number] {
  const c = Math.cos(GRID.turn), s = Math.sin(GRID.turn);
  const wx = x + 80 * (Math.sin(z / 410 + 1.3) + 0.5 * Math.sin(x / 230)) + 260 * Math.sin(z / 1700 + 0.4), wz = z + 80 * (Math.sin(x / 370 + 0.7) + 0.5 * Math.sin(z / 190)) + 260 * Math.sin(x / 1500 + 2.1);
  return [c * wx + s * wz, -s * wx + c * wz];
}
/** ... and back (the bend is gentle: a few rounds settle it) */
function unbend(gx: number, gz: number): [number, number] {
  const c = Math.cos(GRID.turn), s = Math.sin(GRID.turn);
  const wx = c * gx - s * gz, wz = s * gx + c * gz;
  let x = wx, z = wz;
  for (let i = 0; i < 24; i++) {
    const nx = wx - 80 * (Math.sin(z / 410 + 1.3) + 0.5 * Math.sin(x / 230)) + 260 * Math.sin(z / 1700 + 0.4), nz = wz - 80 * (Math.sin(x / 370 + 0.7) + 0.5 * Math.sin(z / 190)) + 260 * Math.sin(x / 1500 + 2.1);
    x = nx; z = nz;
  }
  return [x, z];
}

export interface FarCity {
  /** metres */
  position: Float32Array;
  /** rgb, and what the vertex belongs to: 0 a mapped building, 255 an unmapped block, 128 the ground */
  color: Uint8Array;
  normal: Int8Array;
  index: Uint32Array;
  counts: { mapped: number; blocks: number; triangles: number };
}

export function buildFarCity(f: CityFile): FarCity {
  const P = new F32(), C = new U8(), N = new U8(), I = new U32();
  let nv = 0;
  const vert = (x: number, y: number, z: number, c: ArrayLike<number>, shade: number, kind: number, nx: number, ny: number, nz: number) => {
    P.p3(x, y, z); C.p4(c[0] * shade, c[1] * shade, c[2] * shade, kind);
    N.p4(Math.round(nx * 127) & 255, Math.round(ny * 127) & 255, Math.round(nz * 127) & 255, 0);
    return nv++;
  };
  /** a wall from (ax, az) to (bx, bz), darker toward the street it stands in */
  const wall = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, c: ArrayLike<number>, kind: number, out: 1 | -1) => {
    let nx = (bz - az) * out, nz = -(bx - ax) * out;
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const lo = y1 - y0 > 9 ? 0.62 : 0.8;
    const a = vert(ax, y0, az, c, lo, kind, nx, 0, nz), b = vert(bx, y0, bz, c, lo, kind, nx, 0, nz);
    const d = vert(bx, y1, bz, c, 1, kind, nx, 0, nz), e = vert(ax, y1, az, c, 1, kind, nx, 0, nz);
    if (out > 0) { I.p1(a); I.p1(d); I.p1(b); I.p1(a); I.p1(e); I.p1(d); } else { I.p1(a); I.p1(b); I.p1(d); I.p1(a); I.p1(d); I.p1(e); }
  };

  // ---- the mapped buildings
  const B = f.buildings, K = B.coords;
  const replaced = replacedBuildings(f);
  const [bx0, bz0, bx1, bz1] = f.bounds.map((v) => v / 10);
  // (where they stand, coarsely: no unmapped block is laid over one that reaches past the map's edge)
  const CELL = 12, taken = new Set<number>();
  const cellKey = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
  let mapped = 0, bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    const lens = [outerLen, ...B.rings.slice(i + 3, i + 3 + hc)];
    i += 3 + hc;
    const h = B.height[bi] / 10, mh = B.minHeight[bi] / 10;
    for (let k = 0; k < outerLen; k++) {
      // (its outline, a point every few metres)
      const j = (k + 1) % outerLen, ax = K[(start + k) * 2] / 10, az = K[(start + k) * 2 + 1] / 10, bx = K[(start + j) * 2] / 10, bz = K[(start + j) * 2 + 1] / 10;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 6));
      for (let t = 0; t < n; t++) taken.add(cellKey(ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n));
    }
    if (replaced.has(bi) || h - mh < 4) continue;
    const kind = B.kind[bi] & 7, r = rand(bi * 7919 + 13);
    const tall = kind !== 4 && kind !== 1 && (kind === 3 || h > 45);
    const wc = B.wall[bi] === 0xece6dc ? LANDMARK_WALL : kind === 4 ? BRICK[Math.floor(r * BRICK.length)] : B.wall[bi] >= 0 ? hex(B.wall[bi])
      : tall ? MODERN[Math.floor(r * MODERN.length)] : kind === 1 ? LANDMARK_WALL : WALLS[Math.floor(r * WALLS.length)];
    const rc = B.roof[bi] >= 0 ? hex(B.roof[bi]) : tall ? FLAT_ROOFS[Math.floor(rand(bi + 9) * FLAT_ROOFS.length)] : TERRACOTTA[Math.floor(rand(bi * 5 + 3) * TERRACOTTA.length)];
    const top = h - DROP, base = mh > 0 ? mh + 0.3 : 0;
    const flat: number[] = [], holes: number[] = [];
    let at = start, ok = true;
    for (let ri = 0; ri < lens.length && ok; ri++) {
      const n = lens[ri];
      // the ring, without points that repeat
      const ring: number[] = [];
      for (let k = 0; k < n; k++) {
        const x = K[(at + k) * 2] / 10, z = K[(at + k) * 2 + 1] / 10, m = ring.length;
        if (m && Math.hypot(ring[m - 2] - x, ring[m - 1] - z) < 0.05) continue;
        ring.push(x, z);
      }
      at += n;
      let m = ring.length / 2;
      if (m > 1 && Math.hypot(ring[0] - ring[m * 2 - 2], ring[1] - ring[m * 2 - 1]) < 0.05) { ring.length -= 2; m--; }
      if (m < 3) { if (ri === 0) ok = false; continue; }
      let area = 0;
      for (let k = 0; k < m; k++) { const j = (k + 1) % m; area += ring[k * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[k * 2 + 1]; }
      if (ri === 0 && Math.abs(area) / 2 < 40) { ok = false; break; }
      // toward the solid: inward for the outline, outward for a court
      const side = (area > 0 ? 1 : -1) * (ri === 0 ? 1 : -1);
      const inset: number[] = [];
      for (let k = 0; k < m; k++) {
        const a = (k + m - 1) % m, b = (k + 1) % m;
        let e0x = ring[k * 2] - ring[a * 2], e0z = ring[k * 2 + 1] - ring[a * 2 + 1], e1x = ring[b * 2] - ring[k * 2], e1z = ring[b * 2 + 1] - ring[k * 2 + 1];
        const l0 = Math.hypot(e0x, e0z), l1 = Math.hypot(e1x, e1z);
        e0x /= l0; e0z /= l0; e1x /= l1; e1z /= l1;
        const n0x = -e0z * side, n0z = e0x * side, n1x = -e1z * side, n1z = e1x * side;
        let mx = n0x + n1x, mz = n0z + n1z;
        const ml = Math.hypot(mx, mz);
        if (ml < 1e-3) { mx = n0x; mz = n0z; } else { mx /= ml; mz /= ml; }
        const s = INSET / Math.max(mx * n0x + mz * n0z, 0.45);
        inset.push(ring[k * 2] + mx * s, ring[k * 2 + 1] + mz * s);
      }
      if (ri > 0) holes.push(flat.length / 2);
      for (const v of inset) flat.push(v);
      // (the outside of the solid is to the right of an outline that runs with `side` positive)
      for (let k = 0; k < m; k++) { const j = (k + 1) % m; wall(inset[k * 2], inset[k * 2 + 1], inset[j * 2], inset[j * 2 + 1], base, top, wc, 0, side > 0 ? 1 : -1); }
    }
    if (!ok) continue;
    const tri = earcut(flat, holes, 2), v0 = nv;
    for (let k = 0; k < flat.length; k += 2) vert(flat[k], top, flat[k + 1], rc, 1, 0, 0, 1, 0);
    for (let k = 0; k < tri.length; k += 3) {
      const a = tri[k], b = tri[k + 1], c = tri[k + 2];
      const up = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1]) < 0;
      I.p1(v0 + a); if (up) { I.p1(v0 + b); I.p1(v0 + c); } else { I.p1(v0 + c); I.p1(v0 + b); }
    }
    mapped++;
  }

  // ---- the unmapped blocks, on the bent grid
  const edge = (x: number, z: number) => Math.max(bx0 - x, x - bx1, bz0 - z, z - bz1);
  const R = Math.hypot(bx1 - bx0, bz1 - bz0) / 2 + GRID.ring + 200;
  const mx = (bx0 + bx1) / 2, mz = (bz0 + bz1) / 2;
  const n0 = Math.ceil(R / Math.min(GRID.cx, GRID.cz)) + 2;
  let blocks = 0;
  /** four points at one height to four at another, as walls or as roof slopes; `face`: 1 away from (ox, oz), -1 toward it, 0 upward */
  const loop = (a: number[][], ya: number, b: number[][], yb: number, c: ArrayLike<number>, shadeA: number, shadeB: number, face: number, ox: number, oz: number) => {
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      const ux = a[j][0] - a[k][0], uz = a[j][1] - a[k][1], vx = b[j][0] - a[k][0], vy = yb - ya, vz = b[j][1] - a[k][1];
      // (the normal of the corners in the order p, q, s)
      let nx = -uz * vy, ny = uz * vx - ux * vz, nz = ux * vy;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const as = face === 0 ? ny > 0 : (nx * (a[k][0] - ox) + nz * (a[k][1] - oz)) * face > 0;
      if (!as) { nx = -nx; ny = -ny; nz = -nz; }
      const p = vert(a[k][0], ya, a[k][1], c, shadeA, 255, nx, ny, nz), q = vert(a[j][0], ya, a[j][1], c, shadeA, 255, nx, ny, nz);
      const s = vert(b[j][0], yb, b[j][1], c, shadeB, 255, nx, ny, nz), t = vert(b[k][0], yb, b[k][1], c, shadeB, 255, nx, ny, nz);
      if (as) { I.p1(p); I.p1(q); I.p1(s); I.p1(p); I.p1(s); I.p1(t); } else { I.p1(p); I.p1(s); I.p1(q); I.p1(p); I.p1(t); I.p1(s); }
    }
  };
  /** four points as a level lid, facing up whichever way they run */
  const cap = (q: number[][], y: number, c: ArrayLike<number>) => {
    const v = q.map(([x, z]) => vert(x, y, z, c, 1, 255, 0, 1, 0));
    for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) {
      const up = (q[j][1] - q[i][1]) * (q[k][0] - q[i][0]) - (q[j][0] - q[i][0]) * (q[k][1] - q[i][1]) > 0;
      I.p1(v[i]); if (up) { I.p1(v[j]); I.p1(v[k]); } else { I.p1(v[k]); I.p1(v[j]); }
    }
  };
  const [gmx, gmz] = bend(mx, mz);
  const i0 = Math.round(gmx / GRID.cx), j0 = Math.round(gmz / GRID.cz);
  for (let gi = i0 - n0; gi <= i0 + n0; gi++) for (let gj = j0 - n0; gj <= j0 + n0; gj++) {
    const seed = gi * 7349 + gj * 3571;
    // the lot inside its streets, in the straight grid, then bent into place
    const x0 = gi * GRID.cx + GRID.street / 2, x1 = (gi + 1) * GRID.cx - GRID.street / 2, z0 = gj * GRID.cz + GRID.street / 2, z1 = (gj + 1) * GRID.cz - GRID.street / 2;
    const lot = [unbend(x0, z0), unbend(x1, z0), unbend(x1, z1), unbend(x0, z1)];
    // (a lot that reaches over the map's edge is cut back to it: the mapped city has that ground)
    let inside = 0;
    for (const c of lot) {
      const dx = Math.min(c[0] - bx0, bx1 - c[0]), dz = Math.min(c[1] - bz0, bz1 - c[1]);
      if (dx < -3 || dz < -3) continue;
      inside++;
      if (dx < dz) c[0] = c[0] - bx0 < bx1 - c[0] ? bx0 - 3 : bx1 + 3; else c[1] = c[1] - bz0 < bz1 - c[1] ? bz0 - 3 : bz1 + 3;
    }
    if (inside === 4) continue;
    let far = -Infinity, side = Infinity, hit = false;
    for (let k = 0; k < 4; k++) { far = Math.max(far, edge(lot[k][0], lot[k][1])); side = Math.min(side, Math.hypot(lot[(k + 1) % 4][0] - lot[k][0], lot[(k + 1) % 4][1] - lot[k][1])); }
    if (far > GRID.ring || side < 24) continue;
    // (cut back, a lot may fold over itself: then it is left empty)
    let turn = 0, folded = false;
    for (let k = 0; k < 4; k++) {
      const p = lot[k], q = lot[(k + 1) % 4], r = lot[(k + 2) % 4];
      const c = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
      // (or come out too far from square for a block)
      if (Math.abs(c) < 0.8 * Math.hypot(q[0] - p[0], q[1] - p[1]) * Math.hypot(r[0] - q[0], r[1] - q[1]) || (turn && Math.sign(c) !== turn)) folded = true;
      turn = Math.sign(c);
    }
    if (folded) continue;
    // (no mapped building on the lot)
    for (let a = 0; a <= 8 && !hit; a++) for (let b = 0; b <= 7 && !hit; b++) {
      const u = a / 8, v = b / 7;
      const x = (lot[0][0] * (1 - u) + lot[1][0] * u) * (1 - v) + (lot[3][0] * (1 - u) + lot[2][0] * u) * v;
      const z = (lot[0][1] * (1 - u) + lot[1][1] * u) * (1 - v) + (lot[3][1] * (1 - u) + lot[2][1] * u) * v;
      if (taken.has(cellKey(x, z))) hit = true;
    }
    if (hit) continue;
    const cxm = (lot[0][0] + lot[1][0] + lot[2][0] + lot[3][0]) / 4, czm = (lot[0][1] + lot[1][1] + lot[2][1] + lot[3][1]) / 4;
    const what = rand(seed + 1);
    if (what < 0.07) continue;   // a park or a square: the ground's own paint
    // lower toward the ring's outer edge, where the painted roofs take over
    const fall = 1 - 0.35 * Math.min(1, Math.max(0, (far - GRID.ring * 0.6) / (GRID.ring * 0.4)));
    const shrink = (q: number[][], d: number) => {
      // (the lot is close to a rectangle: each corner moves toward the middle along both sides)
      return q.map(([x, z], k) => {
        const a = q[(k + 3) % 4], b = q[(k + 1) % 4];
        let ux = a[0] - x, uz = a[1] - z, vx = b[0] - x, vz = b[1] - z;
        const ul = Math.hypot(ux, uz), vl = Math.hypot(vx, vz);
        ux /= ul; uz /= ul; vx /= vl; vz /= vl;
        return [x + (ux + vx) * d, z + (uz + vz) * d];
      });
    };
    if (what < 0.13) {
      // a shed or a modern slab: flat grey roof
      const h = (what < 0.1 ? 7 + rand(seed + 2) * 5 : 22 + rand(seed + 2) * 22) * fall;
      const body = shrink(lot, Math.min(what < 0.1 ? 4 : 14, side * 0.3));
      const wc = PLAIN[Math.floor(rand(seed + 3) * PLAIN.length)], rc = FLAT_ROOFS[Math.floor(rand(seed + 4) * FLAT_ROOFS.length)];
      loop(body, 0, body, h, wc, 0.62, 1, 1, cxm, czm);
      cap(body, h, rc);
    } else {
      // a perimeter block: houses round a court under one tiled roof
      const h = (13 + rand(seed + 2) * 11) * fall, depth = 11 + rand(seed + 5) * 3, rise = depth * 0.24;
      const wc = WALLS[Math.floor(rand(seed + 3) * WALLS.length)], rc = TERRACOTTA[Math.floor(rand(seed + 4) * TERRACOTTA.length)];
      const outer = shrink(lot, 1.5);
      loop(outer, 0, outer, h, wc, 0.62, 1, 1, cxm, czm);
      if (side < 42) {
        // (too narrow for a court: one house under a hipped roof)
        const ridge = shrink(lot, 1.5 + side * 0.36);
        loop(outer, h, ridge, h + side * 0.09, rc, 1, 1, 0, cxm, czm);
        cap(ridge, h + side * 0.09, rc);
      } else {
        const mid = shrink(lot, 1.5 + depth / 2), inner = shrink(lot, 1.5 + depth);
        loop(outer, h, mid, h + rise, rc, 1, 1, 0, cxm, czm);
        loop(mid, h + rise, inner, h, rc, 0.92, 0.92, 0, cxm, czm);
        loop(inner, 0, inner, h, wc, 0.5, 0.8, -1, cxm, czm);
      }
    }
    blocks++;
  }

  // ---- the ground from the map's edge to the edge of sight
  {
    const g = [128, 128, 128], Rr = GRID.reach;
    const inner = [[bx0, bz0], [bx1, bz0], [bx1, bz1], [bx0, bz1]];
    const outer = [[mx - Rr, mz - Rr], [mx + Rr, mz - Rr], [mx + Rr, mz + Rr], [mx - Rr, mz + Rr]];
    const a = inner.map(([x, z]) => vert(x, 0, z, g, 1, 128, 0, 1, 0)), b = outer.map(([x, z]) => vert(x, 0, z, g, 1, 128, 0, 1, 0));
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; I.p1(a[k]); I.p1(b[j]); I.p1(b[k]); I.p1(a[k]); I.p1(a[j]); I.p1(b[j]); }
  }
  const index = I.a.slice(0, I.n);
  return { position: P.out(), color: C.out(), normal: new Int8Array(N.out().buffer), index, counts: { mapped, blocks, triangles: index.length / 3 } };
}
