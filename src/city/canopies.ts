// What holds up the city's slabs: the roofs on posts (building=roof, kind 5: platform canopies, a station's canopy over
// its square, a petrol station's) and the buildings raised off the ground (a part with a min_height: a bridge between
// blocks, an upper floor over a portico). The map gives a roof on posts its outline and its height, never its posts, and
// it was drawn as a slab 0.3 m deep with nothing under it: Cadorna's canopy over Piazzale Cadorna ran on past the
// station as a lid in the air, the platform roofs were plain grey sheets over brown ground (the owner's frames of
// 2026-12-16).
//
// The rule, one for the builders (src/city/buildingsNext.ts, the older src/city/build.worker.ts) and the count
// (tools/world/slab-report.ts):
//  - a slab is carried by the walls it stands against (a house whose walls reach its underside, within EDGE of its
//    outline) and by what stands under it (a house standing under it, a part stacked on another);
//  - a part of it further than CANTILEVER from any of those is carried on columns: one row down the middle of a long
//    narrow roof (a platform's: under 16 m across and two and a half times as long), two rows past 11 m across, a grid
//    for any other; SPAN apart along the rows, beams across each column and along each row under the slab;
//  - a column never stands on the roadway (it is moved across the slab to the kerb where it can, else left out) nor
//    in a house; it stands on a station's platform where there is one under it (src/city/stationSites.ts);
//  - a slab with a part further than CANTILEVER from every support is floating (`holdOf`).
import type { CityFile } from './data';
import type { Ring } from './geomUtil';
import { platformTopAt, canopyProfiles } from './stationSites';

/** m a slab reaches past its last support unaided: a concrete cantilever's, a platform roof's half width */
export const CANTILEVER = 4.5;
/** m a roof on posts reaches past its columns: CANTILEVER, more for a high one, a deep slab (Porta Garibaldi's canopy
 *  over its drop-off, 12 m up, reaches 7.8 m over the lane beside its columns), at most 8 m */
export const reachOf = (canopy: boolean, under: number) => (canopy ? Math.min(8, Math.max(CANTILEVER, under / 1.5)) : OVERHANG);
/** m a raised building's floors reach past what stands under them: the Torre Velasca's top over its shaft, 4 to 6 m */
export const OVERHANG = 6.5;
/** m2 of a slab out of reach of every support that makes it floating (tools/world/slab-report.ts) */
export const FLOAT = 4;
/** m: the longest column a slab is stood on */
export const COLUMN_MAX = 15;
/** m between columns along a row, as platform roofs and porticoes stand */
export const SPAN = 10;
/** m: within this of the slab's outline a wall carries it */
const EDGE = 1.2;
/** a column's half width (m) */
export const COL_R = 0.2;
/** the slab's depth (m) under its top, its fascia's, and a beam's under the slab */
export const SLAB = 0.32, BEAM = 0.38;

export interface Structure {
  /** the long axis (unit) and the frame's extents along it (a) and across it (b) */
  ux: number; uz: number; a0: number; a1: number; b0: number; b1: number;
  /** columns: x, z, foot (m) */
  cols: number[];
  /** beams under the slab: ax, az, bx, bz */
  beams: number[];
  /** what carries it: 'columns', 'walls' (a cantilever off the walls it stands against), 'under' (stacked), 'none' */
  by: 'columns' | 'walls' | 'under' | 'none';
  /** nothing can stand under it and nothing carries it (a roof over the roadway from kerb to kerb): not drawn */
  drop?: boolean;
}

interface Bld { x: number[]; z: number[]; holes: Ring[]; bottom: number; top: number; canopy: boolean; box: [number, number, number, number] }

/** the slabs of the city file and what stands round them, indexed by 16 m cells */
export class SlabIndex {
  readonly blds: Bld[] = [];
  private cells = new Map<number, number[]>();
  private asphalt: { r: Ring[]; box: [number, number, number, number] }[] = [];
  private aCells = new Map<number, number[]>();
  private static C = 16;
  constructor(readonly f: CityFile) {
    const B = f.buildings, C = B.coords;
    let bi = 0;
    for (let i = 0; i < B.rings.length; bi++) {
      const start = B.rings[i], ol = B.rings[i + 1], hc = B.rings[i + 2];
      const lens = B.rings.slice(i + 3, i + 3 + hc);
      i += 3 + hc;
      const x: number[] = [], z: number[] = [];
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let k = 0; k < ol; k++) {
        const px = C[(start + k) * 2] / 10, pz = C[(start + k) * 2 + 1] / 10;
        x.push(px); z.push(pz);
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
      }
      const holes: Ring[] = [];
      let s = start + ol;
      for (const len of lens) {
        const r: Ring = { x: [], z: [] };
        for (let k = 0; k < len; k++) { r.x.push(C[(s + k) * 2] / 10); r.z.push(C[(s + k) * 2 + 1] / 10); }
        holes.push(r); s += len;
      }
      this.blds.push({ x, z, holes, bottom: B.minHeight[bi] / 10, top: B.height[bi] / 10, canopy: (B.kind[bi] & 7) === 5, box: [x0, z0, x1, z1] });
      this.put(this.cells, x0, z0, x1, z1, bi);
    }
    const A = f.asphalt;
    let ai = 0;
    for (let i = 0; i < A.rings.length; ai++) {
      const start = A.rings[i], ol = A.rings[i + 1], hc = A.rings[i + 2];
      const lens = [ol, ...A.rings.slice(i + 3, i + 3 + hc)];
      i += 3 + hc;
      const rs: Ring[] = [];
      let s = start, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const len of lens) {
        const r: Ring = { x: [], z: [] };
        for (let k = 0; k < len; k++) {
          const px = A.coords[(s + k) * 2] / 10, pz = A.coords[(s + k) * 2 + 1] / 10;
          r.x.push(px); r.z.push(pz);
          x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
        }
        rs.push(r); s += len;
      }
      this.asphalt.push({ r: rs, box: [x0, z0, x1, z1] });
      this.put(this.aCells, x0, z0, x1, z1, ai);
    }
  }
  private put(m: Map<number, number[]>, x0: number, z0: number, x1: number, z1: number, v: number) {
    const C = SlabIndex.C;
    for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) for (let cz = Math.floor(z0 / C); cz <= Math.floor(z1 / C); cz++) {
      const k = (cx + 4096) * 8192 + (cz + 4096);
      let l = m.get(k);
      if (!l) m.set(k, (l = []));
      l.push(v);
    }
  }
  private near(m: Map<number, number[]>, x: number, z: number, d: number) {
    const C = SlabIndex.C, out = new Set<number>();
    for (let cx = Math.floor((x - d) / C); cx <= Math.floor((x + d) / C); cx++) for (let cz = Math.floor((z - d) / C); cz <= Math.floor((z + d) / C); cz++) for (const v of m.get((cx + 4096) * 8192 + (cz + 4096)) ?? []) out.add(v);
    return out;
  }
  /** a point on the drawn roadway */
  onRoad(x: number, z: number) {
    for (const ai of this.near(this.aCells, x, z, 0)) {
      const a = this.asphalt[ai];
      if (x < a.box[0] || x > a.box[2] || z < a.box[1] || z > a.box[3]) continue;
      if (inRing(a.r[0], x, z) && !a.r.slice(1).some((h) => inRing(h, x, z))) return true;
    }
    return false;
  }
  /** a building other than `self` that stands in the band [from, to] (m) and holds (x, z) in its footprint */
  standsAt(x: number, z: number, from: number, to: number, self: number) {
    for (const k of this.near(this.cells, x, z, 0)) {
      const b = this.blds[k];
      if (k === self || b.canopy || !(b.bottom < to && b.top > from)) continue;
      if (x < b.box[0] || x > b.box[2] || z < b.box[1] || z > b.box[3]) continue;
      if (inRing(b, x, z) && !b.holes.some((h) => inRing(h, x, z))) return k;
    }
    return -1;
  }
  /** the distance from (x, z) to the nearest wall of a building other than `self` that reaches from the ground (under
   *  GROUND_CLEAR) up to `level`, up to `max` */
  wallDist(x: number, z: number, level: number, max: number, self: number) {
    let best = max;
    for (const k of this.near(this.cells, x, z, max)) {
      const b = this.blds[k];
      if (k === self || b.canopy || b.top < level - 0.6 || b.bottom > Math.max(0.5, level - 2.5)) continue;
      if (x < b.box[0] - max || x > b.box[2] + max || z < b.box[1] - max || z > b.box[3] + max) continue;
      for (const r of [b, ...b.holes]) {
        const n = r.x.length;
        for (let i = 0, j = n - 1; i < n; j = i++) best = Math.min(best, segDist(x, z, r.x[j], r.z[j], r.x[i], r.z[i]));
      }
    }
    return best;
  }
}

const inRing = (r: Ring, x: number, z: number) => {
  let c = false;
  for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) if ((r.z[i] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[i]) * (z - r.z[i])) / (r.z[j] - r.z[i]) + r.x[i]) c = !c;
  return c;
};
const segDist = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
};
/** inside the outer ring and out of its courtyards */
const inSlab = (rings: Ring[], x: number, z: number) => inRing(rings[0], x, z) && !rings.slice(1).some((h) => inRing(h, x, z));
/** the distance to the slab's outline */
const edgeDist = (rings: Ring[], x: number, z: number) => {
  let best = Infinity;
  for (const r of rings) for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) best = Math.min(best, segDist(x, z, r.x[j], r.z[j], r.x[i], r.z[i]));
  return best;
};

/** the outline's least oriented rectangle, its long side along (ux, uz) */
export function frameOf(r: Ring) {
  const n = r.x.length;
  let best = { ux: 1, uz: 0, a0: 0, a1: 0, b0: 0, b1: 0 }, ba = Infinity;
  for (let k = 0; k < n; k++) {
    const dx = r.x[(k + 1) % n] - r.x[k], dz = r.z[(k + 1) % n] - r.z[k], l = Math.hypot(dx, dz);
    if (l < 0.5) continue;
    const ux = dx / l, uz = dz / l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let j = 0; j < n; j++) { const a = r.x[j] * ux + r.z[j] * uz, b = -r.x[j] * uz + r.z[j] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    if ((a1 - a0) * (b1 - b0) < ba) { ba = (a1 - a0) * (b1 - b0); best = { ux, uz, a0, a1, b0, b1 }; }
  }
  // (the long side along the first axis)
  if (best.b1 - best.b0 > best.a1 - best.a0) best = { ux: -best.uz, uz: best.ux, a0: best.b0, a1: best.b1, b0: -best.a1, b1: -best.a0 };
  return best;
}

/** where the line `a` along the frame crosses the slab: its intervals across (b0, b1), widest first */
function across(rings: Ring[], ux: number, uz: number, a: number) {
  const bs: number[] = [];
  for (const r of rings) for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) {
    const aa = r.x[j] * ux + r.z[j] * uz, ab = r.x[i] * ux + r.z[i] * uz;
    if ((aa > a) === (ab > a)) continue;
    const t = (a - aa) / (ab - aa);
    bs.push(-(r.x[j] + (r.x[i] - r.x[j]) * t) * uz + (r.z[j] + (r.z[i] - r.z[j]) * t) * ux);
  }
  bs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < bs.length; k += 2) out.push([bs[k], bs[k + 1]]);
  return out.sort((p, q) => q[1] - q[0] - (p[1] - p[0]));
}

/** a part of the city a slab rests on: within EDGE of its outline, a wall that reaches its underside; or a building
 *  standing under it whose top is within 1.5 m under its underside */
function supportsOf(S: SlabIndex, bi: number, rings: Ring[], under: number) {
  const pts: [number, number][] = [];
  let edge = 0, held = 0;
  for (const r of rings) for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) {
    const l = Math.hypot(r.x[i] - r.x[j], r.z[i] - r.z[j]), m = Math.max(1, Math.ceil(l / 1.5));
    for (let q = 0; q < m; q++) {
      const x = r.x[j] + ((r.x[i] - r.x[j]) * (q + 0.5)) / m, z = r.z[j] + ((r.z[i] - r.z[j]) * (q + 0.5)) / m;
      edge += l / m;
      if (S.wallDist(x, z, under, EDGE, bi) < EDGE || S.standsAt(x, z, under - 1.5, under + 0.2, bi) >= 0) { pts.push([x, z]); held += l / m; }
    }
  }
  return { pts, ring: held / Math.max(edge, 1e-6) };
}
/** a roof held round this much of its outline by walls spans between them (a courtyard's glass roof, the canopy over
 *  Palazzo Lombardia's piazza): it needs no columns */
const SPANNED = 0.6;
/** m a point of a slab may lie from a beam under it: half the span between two */
const BEAM_REACH = SPAN / 2 + 0.6;

/**
 * The structure under slab `bi` (rings in metres, the outer first), whose underside is at `under` (m): its frame, its
 * columns and beams, and what carries it.
 */
export function structureOf(S: SlabIndex, bi: number, rings: Ring[], under: number, profile: Profile = 0): Structure {
  const fr = frameOf(rings[0]);
  const { ux, uz, a0, a1, b0, b1 } = fr;
  const L = a1 - a0, W = b1 - b0;
  const at = (a: number, b: number): [number, number] => [ux * a - uz * b, uz * a + ux * b];
  const out: Structure = { ...fr, cols: [], beams: [], by: 'none' };
  const sup = supportsOf(S, bi, rings, under);
  const step = Math.max(0.75, Math.min(2.5, Math.sqrt((L * W) / 400)));
  const samples: [number, number][] = [];
  for (let a = a0 + step / 2; a < a1; a += step) for (let b = b0 + step / 2; b < b1; b += step) {
    const [x, z] = at(a, b);
    if (inSlab(rings, x, z)) samples.push([x, z]);
  }
  const under0 = samples.filter(([x, z]) => S.standsAt(x, z, under - 1.5, under + 0.2, bi) >= 0);
  const pts = [...sup.pts, ...under0];
  const near = (x: number, z: number, list: [number, number][], d: number) => list.some(([px, pz]) => Math.abs(px - x) < d && Math.abs(pz - z) < d && Math.hypot(px - x, pz - z) < d);
  const reach = reachOf(S.blds[bi].canopy, under), CANT = S.blds[bi].canopy ? reach : CANTILEVER;
  const free = sup.ring >= SPANNED ? [] : samples.filter(([x, z]) => !near(x, z, pts, reach));
  if (!free.length) { out.by = under0.length && sup.ring < SPANNED ? 'under' : pts.length ? 'walls' : 'none'; return out; }
  // what a column at (x, z) stands on: the top of a building under the slab, or a platform, or the ground; none where a
  // building there reaches the slab (it carries it) or the roadway runs
  const footAt = (x: number, z: number) => {
    if (!inSlab(rings, x, z) || S.onRoad(x, z) || S.standsAt(x, z, under - 1.5, under + 50, bi) >= 0) return NaN;
    let foot = platformTopAt(S.f, x, z);
    const k = S.standsAt(x, z, 0, under - 1.5, bi);
    if (k >= 0) foot = Math.max(foot, S.blds[k].top);
    // (no column longer than COLUMN_MAX: a tower's overhang, a roof over a court high up is not stood on the ground)
    return under - foot >= 1 && under - foot <= COLUMN_MAX ? foot : NaN;
  };
  // columns: the rows' places across, and along them every SPAN or less
  const spine = W < 16 && L >= 2.5 * W;
  const rowsB = spine ? (W > 11 ? [0.27, 0.73] : [0.5]) : [];
  const na = Math.max(1, Math.round((L - 2) / SPAN)), sa = (L - 2) / na;
  // (a glazed canopy's columns stand under its gutters, between its bays, and at its edges)
  const bays = profile === 3 && !spine ? Math.max(1, Math.round(W / BAY)) : 0;
  const nb = spine ? rowsB.length - 1 : bays ? bays : Math.max(1, Math.round((W - 2) / SPAN)), sb = bays ? W / bays : (W - 2) / Math.max(1, nb);
  const placed: { x: number; z: number; foot: number; ia: number; ib: number }[] = [];
  for (let ia = 0; ia <= na; ia++) {
    const a = a0 + 1 + ia * sa;
    // (down the middle of the slab's own cross-section there: a platform's roof bends with its platform)
    const iv = spine ? across(rings, ux, uz, Math.min(a1 - 0.3, Math.max(a0 + 0.3, a)))[0] : null;
    if (spine && (!iv || iv[1] - iv[0] < 1.2)) continue;
    for (let ib = 0; ib <= nb; ib++) {
      const [wx, wz] = spine ? at(a, iv![0] + (iv![1] - iv![0]) * rowsB[ib]) : bays ? at(a, Math.min(b1 - 0.4, Math.max(b0 + 0.4, b0 + ib * sb))) : at(a, b0 + 1 + ib * sb);
      // (moved across the slab off the roadway, up to 6 m)
      for (const d of [0, 0.75, -0.75, 1.5, -1.5, 2.5, -2.5, 4, -4, 6, -6]) {
        const x = wx - uz * d, z = wz + ux * d, foot = footAt(x, z);
        if (Number.isNaN(foot) || edgeDist(rings, x, z) < 0.35) continue;
        // (only where the slab needs it: within reach of a part nothing else carries)
        if (near(x, z, free, CANT + SPAN / 2)) placed.push({ x, z, foot, ia, ib });
        break;
      }
    }
  }
  // a slab whose rows all fell on the roadway (a roof over a forecourt or a taxi rank): columns round its edge, 0.35 m
  // in, where they stand off the roadway, SPAN apart
  if (!placed.length) {
    const ring = inset0(rings[0], 0.35);
    let last: [number, number] | null = null, run = SPAN;
    for (let i = 0, n = ring.x.length; i <= n; i++) {
      const j = (i + 1) % n, l = Math.hypot(ring.x[j] - ring.x[i % n], ring.z[j] - ring.z[i % n]), m = Math.max(1, Math.ceil(l));
      for (let q = 0; q < m; q++) {
        const x = ring.x[i % n] + ((ring.x[j] - ring.x[i % n]) * q) / m, z = ring.z[i % n] + ((ring.z[j] - ring.z[i % n]) * q) / m;
        run += l / m;
        if (run < SPAN * 0.8) continue;
        const foot = footAt(x, z);
        if (Number.isNaN(foot) || (last && Math.hypot(x - last[0], z - last[1]) < SPAN * 0.6)) continue;
        placed.push({ x, z, foot, ia: placed.length, ib: -1 }); last = [x, z]; run = 0;
      }
    }
  }
  for (const p of placed) out.cols.push(p.x, p.z, p.foot);
  // a part the rows leave further than CANTILEVER from every column (the rows' places fell on the roadway, or in a
  // corner of an odd outline): a post at the slab's edge nearest it, 0.35 m in, where one can stand
  const rowReach = (x: number, z: number) => placed.some((p) => Math.hypot(p.x - x, p.z - z) < CANT + (spine ? W / 2 : SPAN / 2));
  const left = free.filter(([x, z]) => !rowReach(x, z));
  if (left.length && placed.length) {
    const edge: [number, number][] = [];
    for (const r of rings.slice(0, 1).map((q) => inset0(q, 0.35))) for (let i = 0, n = r.x.length; i < n; i++) {
      const j = (i + 1) % n, l = Math.hypot(r.x[j] - r.x[i], r.z[j] - r.z[i]), m = Math.max(1, Math.ceil(l));
      for (let q = 0; q < m; q++) edge.push([r.x[i] + ((r.x[j] - r.x[i]) * q) / m, r.z[i] + ((r.z[j] - r.z[i]) * q) / m]);
    }
    const posts: [number, number][] = [];
    for (const [x, z] of left) {
      if (posts.some(([px, pz]) => Math.hypot(px - x, pz - z) < CANT)) continue;
      let best: [number, number, number] | null = null, bd = CANT;
      for (const [ex, ez] of edge) {
        const d = Math.hypot(ex - x, ez - z);
        if (d >= bd || posts.some(([px, pz]) => Math.hypot(px - ex, pz - ez) < 4)) continue;
        const foot = footAt(ex, ez);
        if (Number.isNaN(foot)) continue;
        bd = d; best = [ex, ez, foot];
      }
      if (best) { posts.push([best[0], best[1]]); out.cols.push(best[0], best[1], best[2]); }
    }
  }
  // beams: across the slab at each column of a spine, and between neighbouring columns along and across the grid
  if (spine) for (const p of placed) {
    const a = p.x * ux + p.z * uz, iv = across(rings, ux, uz, a)[0];
    if (!iv) continue;
    const [ax, az] = at(a, iv[0] + 0.25), [bx, bz] = at(a, iv[1] - 0.25);
    out.beams.push(ax, az, bx, bz);
  }
  const key = new Map(placed.map((p) => [`${p.ia},${p.ib}`, p]));
  const runs = (p: { x: number; z: number }, q: { x: number; z: number }) => {
    for (let t = 0.2; t < 1; t += 0.2) if (!inSlab(rings, p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t)) return false;
    return Math.hypot(q.x - p.x, q.z - p.z) < SPAN * 1.8;
  };
  for (const p of placed) {
    if (p.ib < 0) continue;
    for (const q of [key.get(`${p.ia + 1},${p.ib}`), spine ? undefined : key.get(`${p.ia},${p.ib + 1}`)]) if (q && runs(p, q)) out.beams.push(p.x, p.z, q.x, q.z);
  }
  // and what is still out of reach of every column and beam (an odd corner, a wing of the outline): a post under it,
  // where one can stand, no nearer than 5 m to another
  {
    const colPts = (): [number, number][] => { const o: [number, number][] = []; for (let k = 0; k < out.cols.length; k += 3) o.push([out.cols[k], out.cols[k + 1]]); return o; };
    const beamPts: [number, number][] = [];
    for (let k = 0; k < out.beams.length; k += 4) for (let q = 0; q <= 8; q++) beamPts.push([out.beams[k] + ((out.beams[k + 2] - out.beams[k]) * q) / 8, out.beams[k + 1] + ((out.beams[k + 3] - out.beams[k + 1]) * q) / 8]);
    let cols = colPts();
    for (const [x, z] of free) {
      if (near(x, z, cols, CANT) || near(x, z, beamPts, BEAM_REACH)) continue;
      const foot = footAt(x, z);
      if (Number.isNaN(foot) || edgeDist(rings, x, z) < 0.35 || near(x, z, cols, 5)) continue;
      out.cols.push(x, z, foot);
      cols = colPts();
    }
  }
  // what is left over the roadway is spanned: two posts at the slab's edge, 0.35 m in, either side of it where they can
  // stand, up to 16 m apart, and a beam between them under the slab (the Centrale's taxi rank, Porta Garibaldi's drop-off)
  {
    const held = () => {
      const cp: [number, number][] = [...pts];
      for (let k = 0; k < out.cols.length; k += 3) cp.push([out.cols[k], out.cols[k + 1]]);
      const bp: [number, number][] = [];
      for (let k = 0; k < out.beams.length; k += 4) for (let q = 0; q <= 8; q++) bp.push([out.beams[k] + ((out.beams[k + 2] - out.beams[k]) * q) / 8, out.beams[k + 1] + ((out.beams[k + 3] - out.beams[k + 1]) * q) / 8]);
      return (x: number, z: number) => near(x, z, cp, CANT) || near(x, z, bp, BEAM_REACH);
    };
    let isHeld = held();
    const rest = free.filter(([x, z]) => !isHeld(x, z));
    if (rest.length) {
      const edge: [number, number, number][] = [];
      const r = inset0(rings[0], 0.35);
      for (let i = 0, n = r.x.length; i < n; i++) {
        const j = (i + 1) % n, l = Math.hypot(r.x[j] - r.x[i], r.z[j] - r.z[i]), m = Math.max(1, Math.ceil(l));
        for (let q = 0; q < m; q++) { const x = r.x[i] + ((r.x[j] - r.x[i]) * q) / m, z = r.z[i] + ((r.z[j] - r.z[i]) * q) / m, foot = footAt(x, z); if (!Number.isNaN(foot)) edge.push([x, z, foot]); }
      }
      for (const [x, z] of rest) {
        if (isHeld(x, z)) continue;
        let best: [number, number, number, number, number, number] | null = null, bl = 16;
        for (const p of edge) for (const q of edge) {
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (l >= bl || l < 3) continue;
          const t = Math.max(0, Math.min(1, ((x - p[0]) * (q[0] - p[0]) + (z - p[1]) * (q[1] - p[1])) / (l * l)));
          if (Math.hypot(p[0] + (q[0] - p[0]) * t - x, p[1] + (q[1] - p[1]) * t - z) > 2) continue;
          let inside = true;
          for (let u = 0.1; u < 1; u += 0.1) if (!inSlab(rings, p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u)) { inside = false; break; }
          if (inside) { bl = l; best = [p[0], p[1], p[2], q[0], q[1], q[2]]; }
        }
        if (!best) continue;
        out.cols.push(best[0], best[1], best[2], best[3], best[4], best[5]);
        out.beams.push(best[0], best[1], best[3], best[4]);
        isHeld = held();
      }
    }
  }
  out.by = out.cols.length ? 'columns' : pts.length ? 'walls' : 'none';
  // (a slab nothing can be stood under, still floating, is not drawn: it cannot be where the map puts it)
  if (!out.cols.length && holdOf(S, bi, rings, under, out).free >= FLOAT) out.drop = true;
  return out;
}

/** a ring moved inward by d (m), whichever way it winds */
const inset0 = (r: Ring, d: number): Ring => {
  let a = 0;
  for (let i = 0, n = r.x.length; i < n; i++) { const j = (i + 1) % n; a += r.x[i] * r.z[j] - r.x[j] * r.z[i]; }
  const s = a > 0 ? -1 : 1, n = r.x.length, x: number[] = [], z: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const l1 = Math.hypot(r.x[i] - r.x[p], r.z[i] - r.z[p]) || 1, l2 = Math.hypot(r.x[q] - r.x[i], r.z[q] - r.z[i]) || 1;
    const n1x = (s * (r.z[i] - r.z[p])) / l1, n1z = (-s * (r.x[i] - r.x[p])) / l1, n2x = (s * (r.z[q] - r.z[i])) / l2, n2z = (-s * (r.x[q] - r.x[i])) / l2;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = Math.max(0.35, mx * n1x + mz * n1z);
    x.push(r.x[i] - (mx * d) / cos); z.push(r.z[i] - (mz * d) / cos);
  }
  return { x, z };
};

/**
 * How well slab `bi` is held: its area (m2, by samples) and the part of it further than CANTILEVER from every
 * support (the walls round it, a house under it, its columns) and further than BEAM_REACH from its beams. A roof held
 * round SPANNED of its outline spans between its walls. `st`: its structure (null: the slab as it was, no columns).
 */
export function holdOf(S: SlabIndex, bi: number, rings: Ring[], under: number, st: Structure | null) {
  const fr = frameOf(rings[0]);
  const { ux, uz, a0, a1, b0, b1 } = fr;
  const L = a1 - a0, W = b1 - b0;
  const step = Math.max(0.75, Math.min(2.5, Math.sqrt((L * W) / 400)));
  const sup = supportsOf(S, bi, rings, under);
  const pts = sup.pts.slice();
  const cols = st?.cols ?? [];
  for (let k = 0; k < cols.length; k += 3) pts.push([cols[k], cols[k + 1]]);
  const beamPts: [number, number][] = [];
  const beams = st?.beams ?? [];
  for (let k = 0; k < beams.length; k += 4) {
    const l = Math.hypot(beams[k + 2] - beams[k], beams[k + 3] - beams[k + 1]), m = Math.max(1, Math.ceil(l / 1.5));
    for (let q = 0; q <= m; q++) beamPts.push([beams[k] + ((beams[k + 2] - beams[k]) * q) / m, beams[k + 1] + ((beams[k + 3] - beams[k + 1]) * q) / m]);
  }
  const near = (x: number, z: number, list: [number, number][], d: number) => list.some(([px, pz]) => Math.abs(px - x) < d && Math.abs(pz - z) < d && Math.hypot(px - x, pz - z) < d);
  // (what stands under it carries it too, and what reaches out past that as far as a cantilever does)
  const samples: [number, number][] = [];
  for (let a = a0 + step / 2; a < a1; a += step) for (let b = b0 + step / 2; b < b1; b += step) {
    const x = ux * a - uz * b, z = uz * a + ux * b;
    if (!inSlab(rings, x, z)) continue;
    if (S.standsAt(x, z, under - 1.5, under + 0.2, bi) >= 0) pts.push([x, z]); else samples.push([x, z]);
  }
  const area = (samples.length + pts.length - sup.pts.length - cols.length / 3) * step * step;
  let free = 0;
  for (const [x, z] of samples) {
    if (sup.ring >= SPANNED) continue;
    if (!near(x, z, pts, reachOf(S.blds[bi].canopy, under)) && !near(x, z, beamPts, BEAM_REACH)) free += step * step;
  }
  return { area, free, ring: sup.ring };
}

type RGB = [number, number, number];
/** a builder's vertex (position, normal, colour, the facade attribute's four numbers), returning its index */
export type Vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, fx: number, fy: number, fz: number, fw: number) => number;
/** a builder's flat polygon: rings (m, the outer first) at the height `y` gives each point, facing up or down */
export type Cap = (rings: Ring[], y: (x: number, z: number) => number, up: boolean, c: RGB, fw: number, fc: (x: number, z: number) => [number, number, number]) => number;
/** the depth of a slab's edge (m): its fascia hangs below the slab's underside */
export const FASCIA = 0.55;
/** what a slab and its frame are drawn in: colours and the facade styles of its top, its underside and its frame;
 *  `cols`, its columns' colour where it is not the frame's */
export interface SlabLook { top: RGB; soffit: RGB; frame: RGB; fwTop: number; fwSoffit: number; fwFrame: number; cols?: RGB }
/**
 * A roof's shape across its frame: 0 flat; 1 a butterfly, its two halves falling 0.7 m from its long edges to a gutter
 * down its middle (Porta Garibaldi's platform roofs of 1963); 2 flat, its fascia deep (Cadorna's platform roofs); 3
 * glazed ridges, bays about 6.5 m wide across it each rising 1.1 m to a ridge along it (Cadorna's canopy over its
 * square, Gae Aulenti's, on red columns)
 */
export type Profile = 0 | 1 | 2 | 3;
export const BUTTERFLY = 0.7, RIDGE = 1.1, BAY = 6.5;
const GUTTER: RGB = [74, 72, 68];

/** the part of ring `r` where (x, z) . (nx, nz) <= c (Sutherland-Hodgman; a concave ring may keep zero-width seams) */
function clipHalf(r: Ring, nx: number, nz: number, c: number): Ring {
  const out: Ring = { x: [], z: [] }, n = r.x.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ai = r.x[i] * nx + r.z[i] * nz - c, aj = r.x[j] * nx + r.z[j] * nz - c;
    if (ai <= 0) { out.x.push(r.x[i]); out.z.push(r.z[i]); }
    if ((ai <= 0) !== (aj <= 0)) { const t = ai / (ai - aj); out.x.push(r.x[i] + (r.x[j] - r.x[i]) * t); out.z.push(r.z[i] + (r.z[j] - r.z[i]) * t); }
  }
  return out;
}
/** ring `r` with a vertex added wherever an edge crosses one of the lines b = `cuts` across the frame */
function splitAt(r: Ring, vx: number, vz: number, cuts: number[]): Ring {
  const out: Ring = { x: [], z: [] }, n = r.x.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, bi = r.x[i] * vx + r.z[i] * vz, bj = r.x[j] * vx + r.z[j] * vz;
    out.x.push(r.x[i]); out.z.push(r.z[i]);
    const ts = cuts.filter((c) => (bi < c) !== (bj < c)).map((c) => (c - bi) / (bj - bi)).sort((p, q) => p - q);
    for (const t of ts) if (t > 1e-3 && t < 1 - 1e-3) { out.x.push(r.x[i] + (r.x[j] - r.x[i]) * t); out.z.push(r.z[i] + (r.z[j] - r.z[i]) * t); }
  }
  return out;
}

/** a roof's shape: its breaks across its frame (b) and its top's height at a point (m) */
export function profileOf(profile: Profile, fr: { ux: number; uz: number; b0: number; b1: number }, top: number) {
  const vx = -fr.uz, vz = fr.ux, W = fr.b1 - fr.b0, bc = (fr.b0 + fr.b1) / 2;
  const bOf = (x: number, z: number) => x * vx + z * vz;
  if (profile === 1) return { breaks: [bc], at: (x: number, z: number) => top - BUTTERFLY * (1 - Math.min(1, Math.abs(bOf(x, z) - bc) / (W / 2))) };
  if (profile === 3) {
    const nb = Math.max(1, Math.round(W / BAY)), w = W / nb, breaks: number[] = [];
    for (let k = 0; k <= nb; k++) breaks.push(fr.b0 + k * w);
    for (let k = 0; k < nb; k++) breaks.push(fr.b0 + (k + 0.5) * w);
    breaks.sort((p, q) => p - q);
    return { breaks, at: (x: number, z: number) => { const b = bOf(x, z) - fr.b0, k = Math.min(nb - 1, Math.max(0, Math.floor(b / w))), m = (k + 0.5) * w; return top + RIDGE * (1 - Math.min(1, Math.abs(b - m) / (w / 2))); } };
  }
  return { breaks: [] as number[], at: () => top };
}

/**
 * A slab on its structure (its top and underside at `top` and `under`, m, shaped across its frame by `profile`): its
 * top, its underside (the facade attribute: metres along and across its frame, and its width, for the soffit's lamps),
 * its fascia round its outline hanging FASCIA under its top, or down to `skirt` (a raised roof's edge down to its base:
 * Palazzo Lombardia's glass roof over its piazza) (outer face, underside, inner face), its columns from their feet to
 * the beams and the beams under the slab. `slab` false: only the columns and beams (under a raised building, which
 * draws itself). Returns the triangles added.
 */
export function emitSlab(v: Vert, tri: (a: number, b: number, c: number) => void, cap: Cap, inset: (r: Ring, sign: number, d: number) => Ring,
  rings0: Ring[], signs: number[], top: number, under: number, st: Structure | null, look: SlabLook, slab = true, skirt?: number, profile: Profile = 0): number {
  let tris = 0;
  const quad = (p: number[][], n: [number, number, number], c: RGB, fw: number) => {
    const ids = p.map((q) => v(q[0], q[1], q[2], n[0], n[1], n[2], c, 0, 0, 0, fw));
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] >= 0) { tri(ids[0], ids[1], ids[2]); tri(ids[0], ids[2], ids[3]); } else { tri(ids[0], ids[2], ids[1]); tri(ids[0], ids[3], ids[2]); }
    tris += 2;
  };
  const fr = st ?? frameOf(rings0[0]);
  const vx = -fr.uz, vz = fr.ux;
  const shape = profileOf(profile, fr, top);
  // (the outline with a vertex at every break of its shape, so its fascia follows the roof)
  const rings = shape.breaks.length ? rings0.map((r) => splitAt(r, vx, vz, shape.breaks)) : rings0;
  const depth = profile === 3 ? 0.12 : SLAB, fascia = profile === 2 ? FASCIA + 0.35 : profile === 3 ? 0.35 : FASCIA;
  const hTop = shape.at, hUnder = (x: number, z: number) => (profile === 0 || profile === 2 ? under : shape.at(x, z) - depth);
  if (slab) {
    const W = fr.b1 - fr.b0;
    const along = (x: number, z: number): [number, number, number] => [x * fr.ux + z * fr.uz - fr.a0, x * vx + z * vz - fr.b0, W];
    // (its top and underside in strips between its breaks, each a plane)
    const cuts = [-Infinity, ...shape.breaks, Infinity];
    const inner = rings.map((r, i) => inset(r, signs[i], -0.2));
    for (let k = 0; k + 1 < cuts.length; k++) {
      const strip = (rs: Ring[]) => rs.map((r) => {
        let q = r;
        if (cuts[k] > -Infinity) q = clipHalf(q, -vx, -vz, -cuts[k]);
        if (cuts[k + 1] < Infinity) q = clipHalf(q, vx, vz, cuts[k + 1]);
        return q;
      }).filter((q, i) => i === 0 ? q.x.length >= 3 : q.x.length >= 3);
      const outer = strip(rings), soffit = strip(inner);
      if (outer.length && outer[0].x.length >= 3) tris += cap(outer, hTop, true, look.top, look.fwTop, profile === 3 ? along : (x, z) => [x, z, 0]);
      if (soffit.length && soffit[0].x.length >= 3) tris += cap(soffit, hUnder, false, look.soffit, look.fwSoffit, along);
    }
    // (a butterfly's gutter down its middle, 0.4 m wide, dark with what runs off)
    if (profile === 1) {
      const bc = shape.breaks[0], gut = rings.map((r) => clipHalf(clipHalf(r, -vx, -vz, -(bc - 0.2)), vx, vz, bc + 0.2)).filter((q) => q.x.length >= 3);
      if (gut.length && rings[0]) tris += cap([gut[0]], (x, z) => hTop(x, z) + 0.02, true, GUTTER, look.fwTop, (x, z) => [x, z, 0]);
    }
    // (the fascia: 0.2 m thick round the outline, its face following the roof's edge)
    for (let ri = 0; ri < rings.length; ri++) {
      const r = rings[ri], q = inner[ri], n = r.x.length;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], l = Math.hypot(dx, dz);
        if (l < 0.05) continue;
        const nx = (signs[ri] * dz) / l, nz = (-signs[ri] * dx) / l;
        const tk = hTop(r.x[k], r.z[k]), tj = hTop(r.x[j], r.z[j]);
        const lk = skirt ?? Math.min(tk - fascia, hUnder(r.x[k], r.z[k]) - 0.15), lj = skirt ?? Math.min(tj - fascia, hUnder(r.x[j], r.z[j]) - 0.15);
        quad([[r.x[k], lk, r.z[k]], [r.x[j], lj, r.z[j]], [r.x[j], tj, r.z[j]], [r.x[k], tk, r.z[k]]], [nx, 0, nz], look.frame, look.fwFrame);
        quad([[r.x[k], lk, r.z[k]], [r.x[j], lj, r.z[j]], [q.x[j], lj, q.z[j]], [q.x[k], lk, q.z[k]]], [0, -1, 0], look.frame, look.fwFrame);
        quad([[q.x[k], lk, q.z[k]], [q.x[j], lj, q.z[j]], [q.x[j], hUnder(q.x[j], q.z[j]), q.z[j]], [q.x[k], hUnder(q.x[k], q.z[k]), q.z[k]]], [-nx, 0, -nz], look.frame, look.fwFrame);
      }
    }
  }
  if (!st) return tris;
  // (a box along (ax, az) -> (bx, bz), w wide, from ya0..ya1 at its start to yb0..yb1 at its end: its sides, its
  // underside and its ends)
  const beam = (ax: number, az: number, bx: number, bz: number, w: number, ya0: number, ya1: number, yb0: number, yb1: number, ends: boolean, bottom: boolean, c: RGB) => {
    const l = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / l, tz = (bz - az) / l, nx = -tz * w / 2, nz = tx * w / 2;
    const P = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
    quad([[P[0][0], ya0, P[0][1]], [P[1][0], yb0, P[1][1]], [P[1][0], yb1, P[1][1]], [P[0][0], ya1, P[0][1]]], [-tz, 0, tx], c, look.fwFrame);
    quad([[P[3][0], ya0, P[3][1]], [P[2][0], yb0, P[2][1]], [P[2][0], yb1, P[2][1]], [P[3][0], ya1, P[3][1]]], [tz, 0, -tx], c, look.fwFrame);
    if (bottom) quad([[P[0][0], ya0, P[0][1]], [P[1][0], yb0, P[1][1]], [P[2][0], yb0, P[2][1]], [P[3][0], ya0, P[3][1]]], [0, -1, 0], c, look.fwFrame);
    if (ends) {
      quad([[P[0][0], ya0, P[0][1]], [P[3][0], ya0, P[3][1]], [P[3][0], ya1, P[3][1]], [P[0][0], ya1, P[0][1]]], [-tx, 0, -tz], c, look.fwFrame);
      quad([[P[1][0], yb0, P[1][1]], [P[2][0], yb0, P[2][1]], [P[2][0], yb1, P[2][1]], [P[1][0], yb1, P[1][1]]], [tx, 0, tz], c, look.fwFrame);
    }
  };
  // beams under the slab, following its underside (a butterfly's cross beams fall to its gutter, in two pieces)
  for (let k = 0; k < st.beams.length; k += 4) {
    const ax = st.beams[k], az = st.beams[k + 1], bx = st.beams[k + 2], bz = st.beams[k + 3];
    const ba = ax * vx + az * vz, bb = bx * vx + bz * vz, mid = shape.breaks.length === 1 ? shape.breaks[0] : NaN;
    if (Number.isFinite(mid) && (ba - mid) * (bb - mid) < 0) {
      const t = (mid - ba) / (bb - ba), mx = ax + (bx - ax) * t, mz = az + (bz - az) * t;
      for (const [px, pz, qx, qz] of [[ax, az, mx, mz], [mx, mz, bx, bz]]) beam(px, pz, qx, qz, 0.3, hUnder(px, pz) - BEAM, hUnder(px, pz), hUnder(qx, qz) - BEAM, hUnder(qx, qz), true, true, look.frame);
    } else {
      const ya = profile === 3 ? top : hUnder(ax, az), yb = profile === 3 ? top : hUnder(bx, bz);
      beam(ax, az, bx, bz, 0.3, ya - BEAM, ya, yb - BEAM, yb, true, true, look.frame);
    }
  }
  for (let k = 0; k < st.cols.length; k += 3) {
    const x = st.cols[k], z = st.cols[k + 1], foot = st.cols[k + 2], hu = profile === 3 ? top : hUnder(x, z), head = st.beams.length ? hu - BEAM : hu;
    if (head - foot < 0.5) continue;
    const r = profile === 3 ? 0.14 : COL_R;
    beam(x - st.ux * r, z - st.uz * r, x + st.ux * r, z + st.uz * r, r * 2, foot, head, foot, head, true, false, look.cols ?? look.frame);
  }
  return tris;
}

/** a building's rings (m), the outer first */
export function ringsOf(f: CityFile, bi: number, start: number, outerLen: number, holeLens: number[]): Ring[] {
  const C = f.buildings.coords, out: Ring[] = [];
  let s = start;
  for (const len of [outerLen, ...holeLens]) {
    const r: Ring = { x: [], z: [] };
    for (let k = 0; k < len; k++) { r.x.push(C[(s + k) * 2] / 10); r.z.push(C[(s + k) * 2 + 1] / 10); }
    out.push(r); s += len;
  }
  void bi;
  return out;
}

/** where slab `bi` is carried (m): a roof on posts at its underside, SLAB under its top, or at its base where the map
 *  raises it (a glass roof over a court, 29.5 to 34.5 m: it stands on the walls round it at its base); a raised
 *  building at its underside */
export function slabUnder(f: CityFile, bi: number) {
  const h = f.buildings.height[bi] / 10, mh = f.buildings.minHeight[bi] / 10;
  return (f.buildings.kind[bi] & 7) === 5 ? (mh >= RAISED ? mh : h - SLAB) : mh;
}
/** a raised building (not a roof on posts) with its underside this high (m) or more is a slab to hold up */
export const RAISED = 1;
const structCache = new WeakMap<CityFile, { index: SlabIndex; map: Map<number, Structure> }>();
/**
 * Every slab of the city file, by building: the roofs on posts (their underside SLAB under their top) and the
 * raised buildings (their underside at their min height, RAISED and more), each with its structure.
 */
export function slabStructures(f: CityFile) {
  let c = structCache.get(f);
  if (c) return c;
  const index = new SlabIndex(f), map = new Map<number, Structure>(), profiles = canopyProfiles(f);
  const B = f.buildings;
  let bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], ol = B.rings[i + 1], hc = B.rings[i + 2];
    const holeLens = B.rings.slice(i + 3, i + 3 + hc);
    i += 3 + hc;
    const canopy = (B.kind[bi] & 7) === 5, mh = B.minHeight[bi] / 10, h = B.height[bi] / 10;
    if ((!canopy && !(mh >= RAISED)) || ol < 3) continue;
    map.set(bi, structureOf(index, bi, ringsOf(f, bi, start, ol, holeLens), slabUnder(f, bi), (profiles.get(bi) ?? 0) as Profile));
    void h;
  }
  c = { index, map };
  structCache.set(f, c);
  return c;
}
