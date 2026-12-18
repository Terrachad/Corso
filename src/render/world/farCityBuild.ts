import earcut from 'earcut';
import type { CityFile } from '../../city/data';
import { rand, F32, U8, U32 } from '../../city/geomUtil';
import { replacedBuildings, sempioneSites, PAVILION_ROOF } from '../../city/landmarkSites';
import { passageFloors, inPassage, type PassageFloor } from '../../city/passages';
import { FT, typeOf, lookOf, lookFamily, typeWall, churchWall, brickTone } from '../../city/facadeTypes';
import { TYPE_RULES, flatByType } from '../../city/facadeRules';

// The far city (?v=next): what stands where the detailed city is not held, in one buffer.
//  - Every mapped building again as a plain prism in its own wall and roof colour, drawn a little inside the
//    real one: where the real block is on the card it covers its prism, and where it is not (past the reach of
//    the stream) the prism stands for it. The skyline's towers are among them at their mapped heights.
//  - Beyond the map: 1.3 km of city that was never mapped, laid out by rule. Districts some 640 m across, each
//    with its own grid turned roughly to face the centre, its own size of lot and its own kind: old blocks of
//    houses round a court (each house its own height, wall and roof), slabs and towers in green, sheds, parks.
//    Avenues run between the districts, most of them under two rows of plane trees. Every roof and crown lays
//    a shadow on the ground, which the material turns to the sun.
//  - The ground under all that and on to the edge of sight. The material paints the same districts, streets and
//    lots on it (./farCity.ts), so the city goes on as roofs and streets, then as fields.
// Plain functions: run in a worker (./farCity.worker.ts) or under node.

/** how far inside the real building a prism's walls stand, and how far under its eaves its top (m) */
const INSET = 0.7, DROP = 1.1;
/** the unmapped city: a district's size (m) and how far its seed strays, the width of an avenue and of a street (m), how wide the ring of built blocks is and how far the ground reaches (m) */
// (ring 0: no blocks are laid out by rule round the map any more. Greater Milan's own ground is painted there,
// ./farCity.ts; the districts go on as paint past its sides)
export const FAR = { district: 640, jitter: 0.7, avenue: 30, street: 14, ring: 0, reach: 29000 };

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

type P2 = [number, number];
/** what a vertex belongs to (the colour's fourth byte): the material shades each its own way */
export const KIND = { mapped: 0, shadow: 96, ground: 128, tree: 200, block: 255 };
const SHADE = [0, 0, 0];
const area2 = (q: P2[]) => { let a = 0; for (let k = 0; k < q.length; k++) { const j = (k + 1) % q.length; a += q[k][0] * q[j][1] - q[j][0] * q[k][1]; } return a / 2; };
/** the part of a convex outline where nx x + nz z >= c; `labs`: a mark for each side, the new side takes `lab` */
function clip(q: P2[], labs: number[], nx: number, nz: number, c: number, lab: number): [P2[], number[]] {
  const out: P2[] = [], ol: number[] = [];
  for (let k = 0; k < q.length; k++) {
    const a = q[k], b = q[(k + 1) % q.length], da = nx * a[0] + nz * a[1] - c, db = nx * b[0] + nz * b[1] - c;
    if (da >= 0) { out.push(a); ol.push(labs[k]); }
    if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); ol.push(da >= 0 ? lab : labs[k]); }
  }
  return [out, ol];
}
/** ... without the sides too short to build on */
function tidy(q: P2[], labs: number[]): [P2[], number[]] {
  const out: P2[] = [], ol: number[] = [];
  for (let k = 0; k < q.length; k++) { const b = q[(k + 1) % q.length]; if (Math.hypot(b[0] - q[k][0], b[1] - q[k][1]) > 0.5) { out.push(q[k]); ol.push(labs[k]); } }
  return [out, ol];
}
/** a convex outline (running with its inside on the left) moved in by d on every side; null where a side would vanish */
function inset(q: P2[], d: number): P2[] | null {
  const n = q.length, out: P2[] = [];
  if (n < 3) return null;
  for (let k = 0; k < n; k++) {
    const p = q[(k + n - 1) % n], a = q[k], b = q[(k + 1) % n];
    let e0x = a[0] - p[0], e0z = a[1] - p[1], e1x = b[0] - a[0], e1z = b[1] - a[1];
    const l0 = Math.hypot(e0x, e0z) || 1, l1 = Math.hypot(e1x, e1z) || 1;
    e0x /= l0; e0z /= l0; e1x /= l1; e1z /= l1;
    // (the two sides moved in, and where they meet)
    const ax = p[0] - e0z * d, az = p[1] + e0x * d, bx = a[0] - e1z * d, bz = a[1] + e1x * d;
    const den = e0x * e1z - e0z * e1x;
    if (Math.abs(den) < 1e-4) out.push([bx, bz]);
    else { const t = ((bx - ax) * e1z - (bz - az) * e1x) / den; out.push([ax + e0x * t, az + e0z * t]); }
  }
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    if ((out[j][0] - out[k][0]) * (q[j][0] - q[k][0]) + (out[j][1] - out[k][1]) * (q[j][1] - q[k][1]) < 2 * Math.hypot(q[j][0] - q[k][0], q[j][1] - q[k][1])) return null;
  }
  return out;
}
/** the same for an outline whose short sides may vanish: each side's own mark stays with it */
function shrink(q: P2[], labs: number[], d: number): [P2[], number[]] {
  let out = q, ol = labs;
  for (let k = 0; k < q.length && out.length >= 3; k++) {
    const a = q[k], b = q[(k + 1) % q.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    [out, ol] = clip(out, ol, nx, nz, nx * a[0] + nz * a[1] + d, labs[k]);
  }
  return tidy(out, ol);
}
const WHOLE: [number, number, boolean][] = [[0, 1, false]];
/** a wall from a to b in its stretches, [from, to, over a passage] (fractions of its length) */
function acrossPassage(floors: PassageFloor[], ax: number, az: number, bx: number, bz: number): [number, number, boolean][] {
  const ts = [0, 1], dx = bx - ax, dz = bz - az;
  for (const { ring: r } of floors) for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) {
    const ex = r.x[i] - r.x[j], ez = r.z[i] - r.z[j], den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const wx = r.x[j] - ax, wz = r.z[j] - az, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((p, q) => p - q);
  const out: [number, number, boolean][] = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    if (ts[k + 1] - ts[k] < 1e-6) continue;
    const t = (ts[k] + ts[k + 1]) / 2, over = inPassage(floors, ax + dx * t, az + dz * t, 0);
    const last = out[out.length - 1];
    if (last && last[2] === over) last[1] = ts[k + 1]; else out.push([ts[k], ts[k + 1], over]);
  }
  return out;
}
const inPoly = (q: P2[], x: number, z: number) => {
  for (let k = 0; k < q.length; k++) { const a = q[k], b = q[(k + 1) % q.length]; if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; }
  return true;
};
// plane trees in a dry summer, from far off
const TREES = [0x5d6b2f, 0x6b7434, 0x55632b, 0x748040, 0x66702f].map(hex);
// the far city's roofs: tiles from new to weathered, and the flat roofs of the last seventy years
const TILES = [0xb4603f, 0xa85a3c, 0xbd6c48, 0x9e5540, 0xae6a4e, 0x93574a, 0xb87a5c, 0x8f6152, 0x8a6a58, 0x7d6558, 0x9a735e].map(hex);
const FAR_FLAT = [0x8f8a82, 0x9b968d, 0x86827c, 0xa39d92, 0x6e6b66, 0xb5b0a4, 0x7a776f].map(hex);
const MODERN_WALLS = [0xd9d2c4, 0xcfc6b4, 0xbcb1a0, 0xe2d9c8, 0xc9b79a, 0xb9aa98, 0xd6c2a0].map(hex);
const roofOf = (seed: number, flatShare: number) => (rand(seed) < flatShare ? FAR_FLAT[Math.floor(rand(seed + 1) * FAR_FLAT.length)] : TILES[Math.floor(rand(seed + 1) * TILES.length)]);

export interface FarCity {
  /** metres */
  position: Float32Array;
  /** rgb, and what the vertex belongs to (KIND) */
  color: Uint8Array;
  normal: Int8Array;
  index: Uint32Array;
  counts: { mapped: number; blocks: number; trees: number; triangles: number };
}

/** (x, z) inside the outline of `len` points from `start` in the coordinates (decimetres) */
function inside(K: ArrayLike<number>, start: number, len: number, x: number, z: number) {
  let r = false;
  for (let k = 0, j = len - 1; k < len; j = k++) {
    const xk = K[(start + k) * 2] / 10, zk = K[(start + k) * 2 + 1] / 10, xj = K[(start + j) * 2] / 10, zj = K[(start + j) * 2 + 1] / 10;
    if ((zk > z) !== (zj > z) && x < ((xj - xk) * (z - zk)) / (zj - zk) + xk) r = !r;
  }
  return r;
}

export function buildFarCity(f: CityFile, rim?: ArrayBuffer): FarCity {
  const P = new F32(), C = new U8(), N = new U8(), I = new U32();
  let nv = 0;
  const vert = (x: number, y: number, z: number, c: ArrayLike<number>, shade: number, kind: number, nx: number, ny: number, nz: number) => {
    P.p3(x, y, z); C.p4(c[0] * shade, c[1] * shade, c[2] * shade, kind);
    N.p4(Math.round(nx * 127) & 255, Math.round(ny * 127) & 255, Math.round(nz * 127) & 255, 0);
    return nv++;
  };
  /** a wall from (ax, az) to (bx, bz), darker toward the street it stands in */
  const wall = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, c: ArrayLike<number>, kind: number, out: 1 | -1, glass = false) => {
    let nx = (bz - az) * out, nz = -(bx - ax) * out;
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const lo = glass ? 1 : y1 - y0 > 9 ? 0.62 : 0.8;
    const a = vert(ax, y0, az, c, lo, kind, nx, 0, nz), b = vert(bx, y0, bz, c, lo, kind, nx, 0, nz);
    const d = vert(bx, y1, bz, c, 1, kind, nx, 0, nz), e = vert(ax, y1, az, c, 1, kind, nx, 0, nz);
    if (out > 0) { I.p1(a); I.p1(d); I.p1(b); I.p1(a); I.p1(e); I.p1(d); } else { I.p1(a); I.p1(b); I.p1(d); I.p1(a); I.p1(d); I.p1(e); }
  };

  // ---- the mapped buildings
  const B = f.buildings, K = B.coords;
  const replaced = replacedBuildings(f);
  const passages = passageFloors(f);
  // (Porta Sempione's arch stands open through its passages, and its statues on it: their prisms, in the fortress's
  // brick, filled the passages; a toll house's pavilion's prism stood over its copper pyramid as a flat block)
  const sempione = sempioneSites(f);
  const [bx0, bz0, bx1, bz1] = f.bounds.map((v) => v / 10);
  // (where they stand, coarsely: no unmapped block is laid over one that reaches past the map's edge)
  const CELL = 12, taken = new Set<number>();
  const cellKey = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
  let mapped = 0, bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    const lens = [outerLen, ...B.rings.slice(i + 3, i + 3 + hc)];
    i += 3 + hc;
    let h = B.height[bi] / 10;
    const mh = B.minHeight[bi] / 10;
    // (the Duomo's outline is its outer aisles, 26 m: the nave and the inner aisles stand over it only in the city's
    // own mesh, src/city/buildingsNext.ts, CATH_H. At the map's 45 m its prism stood above them as a white block)
    const sem = sempione.get(bi);
    if (sem?.kind === 'pavilion') h -= PAVILION_ROOF;
    if (B.wall[bi] === 0xece6dc && h > 26 && f.landmarks.some(([name, lx, lz]) => name.startsWith('Duomo') && inside(K, start, outerLen, lx / 10, lz / 10))) h = 26;
    for (let k = 0; k < outerLen; k++) {
      // (its outline, a point every few metres)
      const j = (k + 1) % outerLen, ax = K[(start + k) * 2] / 10, az = K[(start + k) * 2 + 1] / 10, bx = K[(start + j) * 2] / 10, bz = K[(start + j) * 2 + 1] / 10;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 6));
      for (let t = 0; t < n; t++) taken.add(cellKey(ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n));
    }
    // (a thin deck far above the ground: alone against the sky it reads as a line; a roof on posts, a station's or a
    // platform's canopy, has no walls: as a prism it stood as a solid block under its own thin roof)
    if (replaced.has(bi) || sem?.kind === 'arch' || sem?.kind === 'statue' || sem?.kind === 'plinth' || (B.kind[bi] & 7) === 5 || h - mh < 4 || (mh > 20 && h - mh < 8)) continue;
    const kind = B.kind[bi] & 7, r = rand(bi * 7919 + 13);
    // (what the house is used for, as the city's worker reads it: src/city/buildingsNext.ts `prep`, facadeTypes.ts)
    const use = typeOf(f, bi);
    const tall = kind !== 4 && kind !== 1 && (kind === 3 || h > 45 || (B.kind[bi] & 128) !== 0 || (use === FT.Glass && h - mh >= 9));
    const typed = (kind !== 4 || use === FT.Modern) && kind !== 1 && !tall && B.wall[bi] !== 0xece6dc ? typeWall(use, r, lookOf(f, bi)) : null;
    const wc = typed && (B.wall[bi] < 0 || (TYPE_RULES[use]?.body ?? 0) > 0) ? typed : use === FT.Church && B.wall[bi] !== 0xece6dc && !tall && !(kind === 4 && h > 30) && (lookFamily(lookOf(f, bi)) === 3 || B.wall[bi] < 0 || brickTone(hex(B.wall[bi]))) ? churchWall(lookOf(f, bi), lookFamily(lookOf(f, bi)) === 3 || (B.wall[bi] >= 0 && brickTone(hex(B.wall[bi])))) : B.wall[bi] === 0xece6dc ? LANDMARK_WALL : kind === 4 ? BRICK[Math.floor(r * BRICK.length)] : B.wall[bi] >= 0 ? hex(B.wall[bi])
      : tall ? MODERN[Math.floor(r * MODERN.length)].map((v) => Math.min(255, v * 1.12)) : kind === 1 ? LANDMARK_WALL : WALLS[Math.floor(r * WALLS.length)];
    // (the roof as the city's worker colours it, which never reads the map's roof colour: tiles, but gravel or metal
    // on towers, parts, post-war fronts and the tall sacred ones. A prism in the map's own pale roof stood white
    // until its cell arrived and then turned to tiles)
    const sacred = kind === 1 || B.wall[bi] === 0xece6dc, postwar = !sacred && kind !== 4 && !tall && rand(bi + 77) < 0.16;
    // (and by what the house is, as the worker roofs it: an office block of seven storeys and more, a modern block and
    // a stadium are flat, every other typed building tiled)
    let foot = 0;
    for (let k = 0; k < outerLen; k++) { const j = (k + 1) % outerLen; foot += K[(start + k) * 2] * K[(start + j) * 2 + 1] - K[(start + j) * 2] * K[(start + k) * 2 + 1]; }
    const flatOffice = (kind !== 4 || use === FT.Modern) && mh === 0 && flatByType(use, h - mh, Math.abs(foot) / 200);
    const typedTiles = !!TYPE_RULES[use] && kind !== 4 && !flatOffice;
    const rc = tall || mh > 0 || (postwar && !typedTiles) || flatOffice || (sacred && h > 30) ? FLAT_ROOFS[Math.floor(rand(bi + 9) * FLAT_ROOFS.length)] : TERRACOTTA[Math.floor(rand(bi * 5 + 3) * TERRACOTTA.length)];
    const top = h - DROP, base = mh > 0 ? mh + 0.3 : 0;
    // (a house a street runs through: over the passage its prism stands no lower than the passage's top can be, its
    // ground storey or the storey that clears what is tagged, src/city/passages.ts passageHeight)
    const floors = mh === 0 ? passages.get(bi) : undefined;
    const passTop = floors ? Math.min(top - 0.5, Math.max(4.6, ...floors.map((q) => q.clear)) + 3.6) : 0;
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
      // (the outside of the solid is to the right of an outline that runs with `side` positive; over a passage through
      // the house its walls stand only above it, src/city/passages.ts: the house's own passage is drawn round it)
      for (let k = 0; k < m; k++) {
        const j = (k + 1) % m, ax = inset[k * 2], az = inset[k * 2 + 1], bx = inset[j * 2], bz = inset[j * 2 + 1];
        for (const [t0, t1, over] of floors ? acrossPassage(floors, ax, az, bx, bz) : WHOLE) {
          if (over && passTop >= top) continue;
          wall(ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1, over ? passTop : base, top, wc, 0, side > 0 ? 1 : -1, tall && B.wall[bi] < 0);
        }
      }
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

  // ---- the unmapped city: districts, each with its own grid, avenues between them
  const edge = (x: number, z: number) => Math.max(bx0 - x, x - bx1, bz0 - z, z - bz1);
  const mx = (bx0 + bx1) / 2, mz = (bz0 + bz1) / 2;
  let blocks = 0, trees = 0;
  /** a flat or sloping face through `pts` ([x, y, z] each), turned to face along (hx, hy, hz) */
  const face = (pts: number[][], hx: number, hy: number, hz: number, c: ArrayLike<number>, kind: number, shade?: number[]) => {
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    nx /= l; ny /= l; nz /= l;
    const flip = nx * hx + ny * hy + nz * hz < 0;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const v = pts.map((q, k) => vert(q[0], q[1], q[2], c, shade ? shade[k] : 1, kind, nx, ny, nz));
    for (let k = 1; k < v.length - 1; k++) { I.p1(v[0]); if (flip) { I.p1(v[k + 1]); I.p1(v[k]); } else { I.p1(v[k]); I.p1(v[k + 1]); } }
  };
  const centre = (q: P2[]): P2 => { let x = 0, z = 0; for (const c of q) { x += c[0]; z += c[1]; } return [x / q.length, z / q.length]; };
  /** the shadow of a roof `h` above the ground: its outline at that height, which the material lays along the sun, and the sweep down to its foot */
  const shadow = (q: P2[], h: number, sweep = true) => {
    if (area2(q) < 0) q = [...q].reverse();
    const top = q.map(([x, z]) => vert(x, h, z, SHADE, 1, KIND.shadow, 0, 1, 0));
    for (let k = 1; k < top.length - 1; k++) { I.p1(top[0]); I.p1(top[k + 1]); I.p1(top[k]); }
    if (!sweep) return;
    const foot = q.map(([x, z]) => vert(x, 0, z, SHADE, 1, KIND.shadow, 0, 1, 0));
    for (let k = 0; k < q.length; k++) { const j = (k + 1) % q.length; I.p1(foot[k]); I.p1(top[j]); I.p1(foot[j]); I.p1(foot[k]); I.p1(top[k]); I.p1(top[j]); }
  };
  /** walls round a convex outline and a level lid */
  const prism = (q: P2[], y0: number, y1: number, wc: ArrayLike<number>, rc: ArrayLike<number>, lo = 0.78) => {
    const [cx, cz] = centre(q);
    for (let k = 0; k < q.length; k++) {
      const a = q[k], b = q[(k + 1) % q.length];
      face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], (a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz, wc, KIND.block, [lo, lo, 1, 1]);
    }
    face(q.map(([x, z]) => [x, y1, z]), 0, 1, 0, rc, KIND.block);
  };
  /** one crown: a plane tree's from far off */
  const crown = (x: number, z: number, r: number, H: number, seed: number) => {
    const a0 = rand(seed) * 1.57, c = TREES[Math.floor(rand(seed + 1) * TREES.length)];
    const lo: number[][] = [], up: number[][] = [];
    for (let k = 0; k < 4; k++) { const a = a0 + (k * Math.PI) / 2; lo.push([x + Math.cos(a) * r, H * 0.42, z + Math.sin(a) * r]); up.push([x + Math.cos(a) * r * 0.6, H * 0.86, z + Math.sin(a) * r * 0.6]); }
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      face([lo[k], lo[j], up[j], up[k]], (lo[k][0] + lo[j][0]) / 2 - x, 0.4 * r, (lo[k][2] + lo[j][2]) / 2 - z, c, KIND.tree, [0.55, 0.55, 0.92, 0.92]);
      face([up[k], up[j], [x, H, z]], 0, 1, 0, c, KIND.tree, [0.92, 0.92, 1.08]);
    }
    shadow(lo.map((q) => [q[0], q[2]] as P2), H * 0.7, false);
    trees++;
  };
  /** a row of crowns grown together, from a to b; its height and width at each end */
  const ribbon = (a: P2, b: P2, ha: number, hb: number, wa: number, wb: number, c: ArrayLike<number>) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
    const sec = (q: P2, h: number, w: number) => [[q[0] - nx * w, 4.5, q[1] - nz * w], [q[0] - nx * w * 0.62, h, q[1] - nz * w * 0.62], [q[0], h + 1.3, q[1]], [q[0] + nx * w * 0.62, h, q[1] + nz * w * 0.62], [q[0] + nx * w, 4.5, q[1] + nz * w]];
    const A = sec(a, ha, wa), B2 = sec(b, hb, wb);
    face([A[0], B2[0], B2[1], A[1]], -nx, 0.3, -nz, c, KIND.tree, [0.5, 0.5, 0.9, 0.9]);
    face([A[1], B2[1], B2[2], A[2]], 0, 1, 0, c, KIND.tree, [0.9, 0.9, 1.06, 1.06]);
    face([A[2], B2[2], B2[3], A[3]], 0, 1, 0, c, KIND.tree, [1.06, 1.06, 0.9, 0.9]);
    face([A[3], B2[3], B2[4], A[4]], nx, 0.3, nz, c, KIND.tree, [0.9, 0.9, 0.5, 0.5]);
    shadow([[A[0][0], A[0][2]], [B2[0][0], B2[0][2]], [B2[4][0], B2[4][2]], [A[4][0], A[4][2]]], (ha + hb) * 0.4, false);
    trees++;
  };
  const isTaken = (q: P2[]) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const c of q) { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); z0 = Math.min(z0, c[1]); z1 = Math.max(z1, c[1]); }
    for (let x = x0; x <= x1; x += 9) for (let z = z0; z <= z1; z += 9) if (inPoly(q, x, z) && taken.has(cellKey(x, z))) return true;
    return false;
  };

  /** houses round a court, each its own height, wall and roof */
  const perimeter = (lot: P2[], lh: number, floors: number, fall: number, flatShare: number) => {
    const depth = 11 + rand(lh + 5) * 3, rise = depth * 0.22;
    const mid = inset(lot, depth / 2), inner = inset(lot, depth);
    const blockRoof = roofOf(lh + 4, flatShare);
    const hOf = (fl: number) => (fl * 3.3 + 1.5) * fall;
    if (!mid || !inner || area2(inner) < 70) {
      // (too narrow for a court: one house under a hipped roof)
      const h = hOf(floors), wc = WALLS[Math.floor(rand(lh + 3) * WALLS.length)];
      const ridge = inset(lot, Math.sqrt(area2(lot)) * 0.3);
      const [cx, cz] = centre(lot);
      for (let k = 0; k < lot.length; k++) {
        const a = lot[k], b = lot[(k + 1) % lot.length];
        face([[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], h, b[1]], [a[0], h, a[1]]], (a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz, wc, KIND.block, [0.62, 0.62, 1, 1]);
        if (ridge) { const c = ridge[k], d = ridge[(k + 1) % lot.length]; face([[a[0], h, a[1]], [b[0], h, b[1]], [d[0], h + 2.6, d[1]], [c[0], h + 2.6, c[1]]], 0, 1, 0, blockRoof, KIND.block); }
      }
      face((ridge ?? lot).map(([x, z]) => [x, ridge ? h + 2.6 : h, z]), 0, 1, 0, blockRoof, KIND.block);
      shadow(lot, h + 1.3);
      return;
    }
    type House = { o0: P2; o1: P2; m0: P2; m1: P2; i0: P2; i1: P2; h: number; low: boolean; wc: ArrayLike<number>; rc: ArrayLike<number> };
    const houses: House[] = [];
    const n = lot.length;
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, parts = Math.max(1, Math.round(Math.hypot(lot[j][0] - lot[k][0], lot[j][1] - lot[k][1]) / 36));
      const at = (q: P2[], t: number): P2 => [q[k][0] + (q[j][0] - q[k][0]) * t, q[k][1] + (q[j][1] - q[k][1]) * t];
      for (let s = 0; s < parts; s++) {
        const hs = Math.imul(lh, 13) + k * 101 + s * 7, r = rand(hs + 1), t0 = s / parts, t1 = (s + 1) / parts;
        const low = parts > 1 && rand(hs + 2) < 0.07;
        const h = low ? 4.2 : hOf(floors + (r < 0.28 ? -1 : r > 0.82 ? 1 : 0));
        houses.push({ o0: at(lot, t0), o1: at(lot, t1), m0: at(mid, t0), m1: at(mid, t1), i0: at(inner, t0), i1: at(inner, t1), h, low,
          wc: WALLS[Math.floor(rand(hs + 3) * WALLS.length)], rc: rand(hs + 4) < 0.6 ? blockRoof : roofOf(hs + 5, flatShare) });
        sum += h;
      }
    }
    const [cx, cz] = centre(lot);
    houses.forEach((H, q) => {
      const { o0, o1, m0, m1, i0, i1, h } = H;
      const ox = (o0[0] + o1[0]) / 2 - cx, oz = (o0[1] + o1[1]) / 2 - cz;
      face([[o0[0], 0, o0[1]], [o1[0], 0, o1[1]], [o1[0], h, o1[1]], [o0[0], h, o0[1]]], ox, 0, oz, H.wc, KIND.block, [0.78, 0.78, 1, 1]);
      face([[i0[0], 0, i0[1]], [i1[0], 0, i1[1]], [i1[0], h, i1[1]], [i0[0], h, i0[1]]], -ox, 0, -oz, H.wc, KIND.block, [0.45, 0.45, 0.8, 0.8]);
      if (H.low) face([[o0[0], h, o0[1]], [o1[0], h, o1[1]], [i1[0], h, i1[1]], [i0[0], h, i0[1]]], 0, 1, 0, FAR_FLAT[q % FAR_FLAT.length], KIND.block);
      else {
        face([[o0[0], h, o0[1]], [o1[0], h, o1[1]], [m1[0], h + rise, m1[1]], [m0[0], h + rise, m0[1]]], 0, 1, 0, H.rc, KIND.block);
        face([[m0[0], h + rise, m0[1]], [m1[0], h + rise, m1[1]], [i1[0], h, i1[1]], [i0[0], h, i0[1]]], 0, 1, 0, H.rc, KIND.block, [0.9, 0.9, 0.9, 0.9]);
      }
      // (a gable end wherever the neighbour stands lower)
      const prev = houses[(q + houses.length - 1) % houses.length], next = houses[(q + 1) % houses.length];
      const top = H.low ? h : h + rise;
      if (prev.h < h - 0.4) face([[o0[0], 0, o0[1]], [o0[0], h, o0[1]], [m0[0], top, m0[1]], [i0[0], h, i0[1]], [i0[0], 0, i0[1]]], o0[0] - o1[0], 0, o0[1] - o1[1], H.wc, KIND.block, [0.62, 1, 1, 1, 0.62]);
      if (next.h < h - 0.4) face([[o1[0], 0, o1[1]], [o1[0], h, o1[1]], [m1[0], top, m1[1]], [i1[0], h, i1[1]], [i1[0], 0, i1[1]]], o1[0] - o0[0], 0, o1[1] - o0[1], H.wc, KIND.block, [0.62, 1, 1, 1, 0.62]);
    });
    shadow(lot, sum / houses.length + rise * 0.5);
    if (area2(inner) > 420 && rand(lh + 8) < 0.45) { const [ix, iz] = centre(inner); crown(ix, iz, 4.5 + rand(lh + 9) * 2, 11 + rand(lh + 10) * 5, lh + 11); }
  };

  const D = FAR.district, half = Math.max(bx1 - bx0, bz1 - bz0) / 2 + FAR.ring + D;
  const districtAt = (ci: number, cj: number) => {
    const h = ci * 7349 + cj * 3571;
    const x = (ci + 0.5 + FAR.jitter * (rand(h + 11) - 0.5)) * D, z = (cj + 0.5 + FAR.jitter * (rand(h + 12) - 0.5)) * D;
    const r1 = rand(h + 1), type = r1 < 0.05 ? 3 : r1 < 0.1 ? 2 : r1 < 0.36 ? 1 : 0;
    const ang = Math.atan2(z - mz, x - mx) + (rand(h + 2) - 0.5) * 0.8, k = type === 2 ? 1.5 : type === 1 ? 1.25 : 1;
    return { h, x, z, type, ca: Math.cos(ang), sa: Math.sin(ang), px: (78 + 44 * rand(h + 3)) * k, pz: (62 + 34 * rand(h + 4)) * k };
  };
  for (let ci = Math.floor((mx - half) / D); ci <= Math.floor((mx + half) / D); ci++) for (let cj = Math.floor((mz - half) / D); cj <= Math.floor((mz + half) / D); cj++) {
    const d = districtAt(ci, cj);
    // the district's ground: nearer to its seed than to any other
    let cell: P2[] = [[d.x - 1.6 * D, d.z - 1.6 * D], [d.x + 1.6 * D, d.z - 1.6 * D], [d.x + 1.6 * D, d.z + 1.6 * D], [d.x - 1.6 * D, d.z + 1.6 * D]], labs = [-1, -1, -1, -1];
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      if (!di && !dj) continue;
      const o = districtAt(ci + di, cj + dj);
      [cell, labs] = clip(cell, labs, d.x - o.x, d.z - o.z, (d.x * d.x + d.z * d.z - o.x * o.x - o.z * o.z) / 2, o.h);
    }
    [cell, labs] = tidy(cell, labs);
    if (cell.length < 3) continue;
    let near = Infinity, out = -Infinity;
    for (const c of cell) { const e = edge(c[0], c[1]); near = Math.min(near, e); out = Math.max(out, e); }
    if (near > FAR.ring || out < 0) continue;
    const toWorld = (lx: number, lz: number): P2 => [d.x + d.ca * lx - d.sa * lz, d.z + d.sa * lx + d.ca * lz];
    // ---- plane trees along the avenues that bound it
    const [rows, rowLabs] = shrink(cell, labs, 7.5);
    if (rows.length >= 3) for (let k = 0; k < rows.length; k++) {
      const lab = rowLabs[k];
      if (lab === -1 || rand((Math.imul(Math.min(d.h, lab), 31) + Math.max(d.h, lab)) | 0) >= 0.62) continue;
      const a = rows[k], b = rows[(k + 1) % rows.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 60) continue;
      const n = Math.ceil((len - 24) / 13), c = TREES[Math.floor(rand(d.h + k) * TREES.length)];
      const at = (s: number): P2 => { const t = (12 + ((len - 24) * s) / n) / len; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
      for (let s = 0; s < n; s++) {
        const p = at(s), q = at(s + 1), e = edge((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
        if (e < 6 || e > FAR.ring || taken.has(cellKey((p[0] + q[0]) / 2, (p[1] + q[1]) / 2))) continue;
        const js = Math.imul(d.h, 17) + k * 331;
        ribbon(p, q, 9 + 6 * rand(js + s), 9 + 6 * rand(js + s + 1), 3.6 + 2.2 * rand(js + s + 500), 3.6 + 2.2 * rand(js + s + 501), c);
      }
    }
    // ---- its lots
    const ground = shrink(cell, labs, FAR.avenue / 2 + 1.5)[0];
    if (ground.length < 3) continue;
    let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
    for (const c of ground) {
      const dx = c[0] - d.x, dz = c[1] - d.z, lx = d.ca * dx + d.sa * dz, lz = -d.sa * dx + d.ca * dz;
      lx0 = Math.min(lx0, lx); lx1 = Math.max(lx1, lx); lz0 = Math.min(lz0, lz); lz1 = Math.max(lz1, lz);
    }
    const S = FAR.street / 2;
    for (let j = Math.floor(lz0 / d.pz); j <= Math.floor(lz1 / d.pz); j++) for (let i = Math.floor(lx0 / d.px); i <= Math.floor(lx1 / d.px); i++) {
      const pr = i >> 1, ph = (Math.imul(d.h, 31) + pr * 9241 + j * 3571) | 0, merged = rand(ph + 5) < (d.type === 2 ? 0.5 : 0.18);
      if (merged && (i & 1)) continue;
      const i0 = merged ? pr * 2 : i, i1 = merged ? i0 + 2 : i + 1, lh = merged ? ph : (Math.imul(d.h, 31) + i * 7349 + j * 3571 + 17) | 0;
      const rx0 = i0 * d.px + S, rx1 = i1 * d.px - S, rz0 = j * d.pz + S, rz1 = (j + 1) * d.pz - S;
      let lot: P2[] = [toWorld(rx0, rz0), toWorld(rx1, rz0), toWorld(rx1, rz1), toWorld(rx0, rz1)], ll = [0, 0, 0, 0];
      for (let k = 0; k < ground.length && lot.length >= 3; k++) {
        const a = ground[k], b = ground[(k + 1) % ground.length], nx = -(b[1] - a[1]), nz = b[0] - a[0];
        [lot, ll] = clip(lot, ll, nx, nz, nx * a[0] + nz * a[1], 0);
      }
      if (lot.length < 3) continue;
      // (a lot that reaches over the map's edge is cut back to it: the mapped city has that ground)
      if (lot.some((c) => edge(c[0], c[1]) < 3)) {
        const cuts = [clip(lot, ll, -1, 0, -(bx0 - 3), 0)[0], clip(lot, ll, 1, 0, bx1 + 3, 0)[0], clip(lot, ll, 0, -1, -(bz0 - 3), 0)[0], clip(lot, ll, 0, 1, bz1 + 3, 0)[0]];
        lot = cuts.reduce((a, b) => (b.length >= 3 && (a.length < 3 || area2(b) > area2(a)) ? b : a));
        if (lot.length < 3) continue;
      }
      lot = tidy(lot, lot.map(() => 0))[0];
      const A = lot.length >= 3 ? area2(lot) : 0;
      let per = 0;
      for (let k = 0; k < lot.length; k++) per += Math.hypot(lot[(k + 1) % lot.length][0] - lot[k][0], lot[(k + 1) % lot.length][1] - lot[k][1]);
      const [cx, cz] = lot.length ? centre(lot) : [0, 0], far = edge(cx, cz);
      if (A < 420 || A / per < 5.5 || far > FAR.ring || far < 0 || isTaken(lot)) continue;
      const rl = rand(lh + 1);
      const what = d.type === 0 ? (rl < 0.06 ? 3 : rl < 0.12 ? 1 : rl < 0.16 ? 2 : 0) : d.type === 1 ? (rl < 0.12 ? 3 : rl < 0.3 ? 0 : 1) : d.type === 2 ? (rl < 0.08 ? 4 : 2) : 3;
      // lower toward the ring's outer edge, where the painted roofs take over
      const fall = 1 - 0.3 * Math.min(1, Math.max(0, (far - FAR.ring * 0.6) / (FAR.ring * 0.4)));
      const inLot = (lx: number, lz: number) => { const w = toWorld(lx, lz); return inPoly(lot, w[0], w[1]); };
      const scatter = (n: number, seed: number, clear?: (lx: number, lz: number) => boolean) => {
        for (let t = 0; t < n; t++) {
          const lx = rx0 + 4 + (rx1 - rx0 - 8) * rand(seed + t * 3), lz = rz0 + 4 + (rz1 - rz0 - 8) * rand(seed + t * 3 + 1);
          if (!inLot(lx, lz) || (clear && !clear(lx, lz))) continue;
          const w = toWorld(lx, lz);
          crown(w[0], w[1], 4 + rand(seed + t * 3 + 2) * 3.2, 11 + rand(seed + t * 3 + 2) * 8, seed + t * 7);
        }
      };
      if (what === 4) continue;
      if (what === 3) { scatter(Math.min(26, Math.max(3, Math.round(A / 300))), lh + 40); blocks++; continue; }
      const built = shrink(lot, lot.map(() => 0), 2.2)[0];
      if (built.length < 3 || area2(built) < 200) continue;
      if (what === 0) perimeter(built, lh, 4 + Math.floor(rand(lh + 2) * 4), fall, d.type === 1 ? 0.6 : 0.24);
      else if (what === 2) {
        const body = inset(built, 2.5) ?? built, h = (7 + rand(lh + 2) * 4.5) * fall;
        const wc = PLAIN[Math.floor(rand(lh + 3) * PLAIN.length)], rc = roofOf(lh + 4, 0.75);
        prism(body, 0, h, wc, rc, 0.8);
        shadow(body, h);
        const upper = rand(lh + 6) < 0.35 ? inset(body, 9 + rand(lh + 7) * 6) : null;
        if (upper && area2(upper) > 150) prism(upper, h, h + 3.6, wc, FAR_FLAT[Math.floor(rand(lh + 8) * FAR_FLAT.length)], 1);
      } else {
        // slabs set in green, or one tower
        const boxes: number[][] = [], w = rx1 - rx0 - 16, dp = rz1 - rz0 - 16;
        const wc = MODERN_WALLS[Math.floor(rand(lh + 3) * MODERN_WALLS.length)], rc = FAR_FLAT[Math.floor(rand(lh + 4) * FAR_FLAT.length)];
        if (rand(lh + 7) < 0.16 && w > 30 && dp > 30) {
          const s = 11 + rand(lh + 8) * 3, mxl = (rx0 + rx1) / 2, mzl = (rz0 + rz1) / 2;
          boxes.push([mxl - s, mzl - s, mxl + s, mzl + s, (44 + rand(lh + 9) * 34) * fall]);
        } else if (w > 24 && dp > 12) {
          const nb = dp > 66 ? 3 : dp > 36 ? 2 : 1, floors = 7 + Math.floor(rand(lh + 2) * 5);
          for (let b = 0; b < nb; b++) {
            const zc = rz0 + 8 + (dp * (b + 0.5)) / nb, len = w * (0.62 + 0.38 * rand(lh + 20 + b)), x0 = rx0 + 8 + (w - len) * rand(lh + 30 + b);
            boxes.push([x0, zc - 6.3, x0 + len, zc + 6.3, ((floors + (rand(lh + 50 + b) < 0.3 ? -2 : 0)) * 3.1 + 1) * fall]);
          }
        }
        for (const [x0, z0, x1, z1, h] of boxes) {
          if (!inLot(x0, z0) || !inLot(x1, z0) || !inLot(x1, z1) || !inLot(x0, z1)) continue;
          const q = [toWorld(x0, z0), toWorld(x1, z0), toWorld(x1, z1), toWorld(x0, z1)];
          prism(q, 0, h, wc, rc);
          shadow(q, h);
          // (the stair head and the lift's machine room)
          if (x1 - x0 > 20) { const u = x0 + (x1 - x0) * (0.3 + 0.4 * rand(lh + 60)); prism([toWorld(u - 3, z0 + 3), toWorld(u + 3, z0 + 3), toWorld(u + 3, z1 - 3), toWorld(u - 3, z1 - 3)], h, h + 2.8, wc, rc, 1); }
        }
        scatter(6, lh + 70, (lx, lz) => boxes.every(([x0, z0, x1, z1]) => lx < x0 - 5 || lx > x1 + 5 || lz < z0 - 5 || lz > z1 + 5));
      }
      blocks++;
    }
  }

  // ---- the houses that stand round the map (tools/world/bake-outskirts.py, from OpenStreetMap): each as its own
  // outline raised to its height, in the colour its roof has in the painted ground under it. A clay roof slopes up
  // from every side at 26 degrees to a level top, as the map's own roofs read from above; a grey one is level.
  if (rim && rim.byteLength > 4) {
    const dv = new DataView(rim), count = dv.getUint32(0, true);
    /** is (x, z) inside the outline? */
    const within = (q: number[], x: number, z: number) => {
      let c = false;
      for (let k = 0, j = q.length / 2 - 1; k < q.length / 2; j = k++) {
        const ax = q[k * 2], az = q[k * 2 + 1], bx = q[j * 2], bz = q[j * 2 + 1];
        if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c;
      }
      return c;
    };
    const area2f = (q: number[]) => { let a = 0; for (let k = 0, m = q.length / 2; k < m; k++) { const j = (k + 1) % m; a += q[k * 2] * q[j * 2 + 1] - q[j * 2] * q[k * 2 + 1]; } return a; };
    /** the outline moved in by d on every side; null where it would cross itself or a corner is too sharp */
    const moveIn = (q: number[], area: number, d: number): number[] | null => {
      const m = q.length / 2;
      for (const s of [1, -1]) {
        const out: number[] = [];
        let ok = true;
        for (let k = 0; k < m && ok; k++) {
          const p = (k + m - 1) % m, n = (k + 1) % m;
          let e0x = q[k * 2] - q[p * 2], e0z = q[k * 2 + 1] - q[p * 2 + 1], e1x = q[n * 2] - q[k * 2], e1z = q[n * 2 + 1] - q[k * 2 + 1];
          const l0 = Math.hypot(e0x, e0z) || 1, l1 = Math.hypot(e1x, e1z) || 1;
          e0x /= l0; e0z /= l0; e1x /= l1; e1z /= l1;
          const den = 1 + e0x * e1x + e0z * e1z;
          if (den < 0.3) { ok = false; break; }
          const x = q[k * 2] + ((-e0z - e1z) * s * d) / den, z = q[k * 2 + 1] + ((e0x + e1x) * s * d) / den;
          if (!within(q, x, z)) ok = false;
          out.push(x, z);
        }
        if (!ok) continue;
        const a = area2f(out);
        if (a > 0 !== area > 0 || Math.abs(a) > Math.abs(area) * 0.9 || Math.abs(a) < Math.abs(area) * 0.1) continue;
        return out;
      }
      return null;
    };
    let o = 4;
    for (let b = 0; b < count && o + 6 <= rim.byteLength; b++) {
      const m = dv.getUint8(o), h = dv.getUint8(o + 1), rc = [dv.getUint8(o + 2), dv.getUint8(o + 3), dv.getUint8(o + 4)], wb = dv.getUint8(o + 5), wc = WALLS[(wb & 127) % WALLS.length];
      o += 6;
      const flat: number[] = [];
      for (let k = 0; k < m; k++, o += 4) flat.push(dv.getInt16(o, true) / 4, dv.getInt16(o + 2, true) / 4);
      const area = area2f(flat);
      for (let k = 0; k < m; k++) { const j = (k + 1) % m; wall(flat[k * 2], flat[k * 2 + 1], flat[j * 2], flat[j * 2 + 1], 0, h, wc, KIND.block, area > 0 ? 1 : -1); }
      const d = Math.min(4.2, Math.sqrt(Math.abs(area) / 2) / 4.5);
      const top = wb & 128 || m > 14 ? null : moveIn(flat, area, d), lid = top ?? flat, y = top ? h + d * 0.49 : h;
      if (top) for (let k = 0; k < m; k++) {
        const j = (k + 1) % m;
        face([[flat[k * 2], h, flat[k * 2 + 1]], [flat[j * 2], h, flat[j * 2 + 1]], [top[j * 2], y, top[j * 2 + 1]], [top[k * 2], y, top[k * 2 + 1]]], 0, 1, 0, rc, KIND.block);
      }
      const tri = earcut(lid, undefined, 2), v0 = nv;
      for (let k = 0; k < lid.length; k += 2) vert(lid[k], y, lid[k + 1], rc, 1, KIND.block, 0, 1, 0);
      for (let k = 0; k < tri.length; k += 3) {
        const a = tri[k], c = tri[k + 1], e = tri[k + 2];
        const up = (lid[c * 2] - lid[a * 2]) * (lid[e * 2 + 1] - lid[a * 2 + 1]) - (lid[e * 2] - lid[a * 2]) * (lid[c * 2 + 1] - lid[a * 2 + 1]) < 0;
        I.p1(v0 + a); if (up) { I.p1(v0 + c); I.p1(v0 + e); } else { I.p1(v0 + e); I.p1(v0 + c); }
      }
      blocks++;
    }
  }

  // ---- the ground from the map's edge to the edge of sight: a disc (a square's corners lay past the far plane's
  // last depth step and came out as a line of bare ground on the horizon)
  {
    const g = [128, 128, 128], Rr = FAR.reach, N = 48;
    const inner = [[bx1, bz1], [bx0, bz1], [bx0, bz0], [bx1, bz0]].map(([x, z]) => vert(x, 0, z, g, 1, 128, 0, 1, 0));
    const outer: number[] = [];
    for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; outer.push(vert(mx + Math.cos(a) * Rr, 0, mz + Math.sin(a) * Rr, g, 1, 128, 0, 1, 0)); }
    const up = (a: number, b: number, c: number) => {
      const p = P.a, cr = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]);
      I.p1(a); if (cr > 0) { I.p1(b); I.p1(c); } else { I.p1(c); I.p1(b); }
    };
    // (each stretch of the rim to the map's corner in its quarter; at a quarter's end, the map's side as well)
    const per = N / 4;
    for (let k = 0; k < N; k++) {
      const q = Math.floor(k / per), j = (k + 1) % N;
      up(outer[k], outer[j], inner[q]);
      if ((k + 1) % per === 0) up(outer[j], inner[q], inner[(q + 1) % 4]);
    }
  }
  const index = I.a.slice(0, I.n);
  return { position: P.out(), color: C.out(), normal: new Int8Array(N.out().buffer), index, counts: { mapped, blocks, trees, triangles: index.length / 3 } };
}
