// The rules every placer obeys: what stands in the city (trees, poles, lamps, signs, kiosks, parked cars) is put
// where it can stand, by construction, and the map checker (tools/world/check-map.ts) and the page's audit
// (`__milano.audit()`) test the finished set against the same rules.
//
//  1. A foot stands outside every ground-standing footprint: a building whose underside is lower than
//     GROUND_CLEAR stands on the ground (platform canopies, bridges between blocks and arcades higher up do not).
//     The foot test is folded into the placement raster (`withFootprints`), so `offRoad` and `settle`
//     (streetRules.ts) keep a disc off the roadway and out of the houses in one test, for every placer at once.
//  2. A crown, an arm or a span that reaches sideways is clear of every building whose walls stand at its height:
//     a tree's crown is nudged away from the wall first (the foot still clear), then shrunk to fit down to a floor
//     (CROWN_FLOOR), and dropped where neither fits; a span or an arm ends at the facade where one is in its way
//     (a wall-mounted fixture is on the facade, not inside it).
//  3. Nothing stands where a car drives: the roadway raster is the drivable surface and everything that reads as
//     roadway, and the lane lines the cars follow stay on it (checked lane by lane by the map checker).
//  4. A house stands on ground, never on the carriageway: a kiosk the map's roadway was paved round (the asphalt keeps
//     only a hole its own size there) stands on that hole drawn as an island at a kerb's height (`pavedKiosks`).
import type { Raster } from './streetRules';
import type { CityFile } from './data';
import { signedArea, type Ring } from './geomUtil';
import { openingFloors, passageShape, PASSAGE_MIN_H } from './passages';

/** a building whose underside is below this (m) stands on the ground */
export const GROUND_CLEAR = 4.5;
/** room kept between a crown and a wall (m): cornices and eaves stand out that far */
export const EAVE = 0.4;
/** the smallest a tree is grown to fit its room (its instance scale) */
export const CROWN_FLOOR = 0.6;

/** the city file's buildings (decimetres); `kind`'s low three bits 5: a platform canopy, a slab 0.3 m deep at its top;
 *  `openings`: the passages through the houses, as the map gives them (src/city/passages.ts) */
export interface BuildingLayer { coords: ArrayLike<number>; rings: ArrayLike<number>; height: ArrayLike<number>; minHeight: ArrayLike<number>; kind?: ArrayLike<number>; openings?: ArrayLike<number> }

/**
 * Every building's footprint (outer ring and courtyards) with its heights, indexed for the placement tests.
 * Coordinates in metres, x east, z south (the city file's y).
 * A house a street passes through (its `openings`) is open over the passage's floor up to PASSAGE_MIN_H, the lowest
 * any passage is drawn: there its walls are the passage's own, and the stretches of its outline that are the passage's
 * mouths stand only from that height up. (Taken whole, it pushed the car you drive out of Via Agnello's passage at
 * its mouth.)
 */
export class Footprints {
  readonly count: number;
  /** per building: underside and top of its walls (m) */
  readonly bottom: Float32Array;
  readonly top: Float32Array;
  /** wall segments ax, az, bx, bz, the building of each, and the heights it stands between (m) */
  private S: Float32Array;
  private SB: Int32Array;
  private SH: Float32Array;
  /** per house open over a passage: the passage's floors (as its walls are built round them) and its mouths (ax, az,
   *  bx, bz along the outline) */
  private open = new Map<number, { floors: Ring[]; mouths: number[] }>();
  /** per building: its rings as [start segment, count] runs, and its box */
  private ringRuns: Int32Array[] = [];
  private box: Float32Array;
  /** cells of CELL m: the segments in each (for distances) and the buildings whose box touches it (for insides) */
  private segCells = new Map<number, number[]>();
  private bldCells = new Map<number, number[]>();
  private static CELL = 8;

  constructor(b: BuildingLayer) {
    const R = b.rings, C = b.coords;
    const n = b.height.length;
    this.count = n;
    this.bottom = new Float32Array(n);
    this.top = new Float32Array(n);
    this.box = new Float32Array(n * 4);
    const segs: number[] = [], owner: number[] = [], band: number[] = [];
    const floors = b.openings ? openingFloors(b.openings) : null;
    let bi = 0;
    for (let i = 0; i < R.length; bi++) {
      const start = R[i], outerLen = R[i + 1], hc = R[i + 2];
      const lens = [outerLen];
      for (let h = 0; h < hc; h++) lens.push(R[i + 3 + h]);
      i += 3 + hc;
      this.top[bi] = b.height[bi] / 10;
      this.bottom[bi] = b.minHeight[bi] / 10;
      // (a canopy is drawn as a slab 0.3 m deep under its top, open below: src/city/build.worker.ts, buildingsNext.ts.
      // It never stands on the ground, as the map pipeline has it: a low one is taken as if no lower than GROUND_CLEAR)
      if (b.kind && (b.kind[bi] & 7) === 5) { this.bottom[bi] = Math.max(this.bottom[bi], this.top[bi] - 0.3, GROUND_CLEAR); this.top[bi] = Math.max(this.top[bi], this.bottom[bi] + 0.3); }
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      const runs: number[] = [], lo = this.bottom[bi], hi = this.top[bi];
      // (a house open over a passage: its outline's stretches along the mouths stand from the passage's top, and the
      // passage's own walls from the ground to it; its rings stay whole for `contains`)
      const fl = outerLen >= 3 ? floors?.get(bi) : undefined;
      const rings: Ring[] = [];
      if (fl) { let s = start; for (const len of lens) { const r: Ring = { x: [], z: [] }; for (let k = 0; k < len; k++) { r.x.push(C[(s + k) * 2] / 10); r.z.push(C[(s + k) * 2 + 1] / 10); } rings.push(r); s += len; } }
      const shape = fl && lo < PASSAGE_MIN_H && hi > PASSAGE_MIN_H ? passageShape(fl, rings) : null;
      let s = start;
      for (let ri = 0; ri < lens.length; ri++) {
        const len = lens[ri], first = segs.length / 4;
        for (let k = 0; k < len; k++) {
          const a = (s + k) * 2, c = (s + ((k + 1) % len)) * 2;
          const ax = C[a] / 10, az = C[a + 1] / 10, bx = C[c] / 10, bz = C[c + 1] / 10;
          const mouths = shape?.mouths.get(`${ri},${k}`);
          if (!mouths) { segs.push(ax, az, bx, bz); owner.push(bi); band.push(lo, hi); }
          else {
            const L = Math.hypot(bx - ax, bz - az);
            for (const [s0, s1, isOpen] of tile(L, mouths)) {
              segs.push(ax + ((bx - ax) * s0) / L, az + ((bz - az) * s0) / L, ax + ((bx - ax) * s1) / L, az + ((bz - az) * s1) / L);
              owner.push(bi); band.push(isOpen ? PASSAGE_MIN_H : lo, hi);
            }
          }
          if (ax < x0) x0 = ax; if (ax > x1) x1 = ax; if (az < z0) z0 = az; if (az > z1) z1 = az;
        }
        runs.push(first, segs.length / 4 - first);
        s += len;
      }
      this.ringRuns.push(Int32Array.from(runs));
      if (shape) {
        for (const w of shape.walls) { segs.push(w.ax, w.az, w.bx, w.bz); owner.push(bi); band.push(lo, PASSAGE_MIN_H); }
        this.open.set(bi, { floors: shape.ceilings, mouths: shape.portals.flatMap((p) => [p.ax, p.az, p.bx, p.bz]) });
      }
      this.box[bi * 4] = x0; this.box[bi * 4 + 1] = z0; this.box[bi * 4 + 2] = x1; this.box[bi * 4 + 3] = z1;
    }
    this.S = Float32Array.from(segs);
    this.SB = Int32Array.from(owner);
    this.SH = Float32Array.from(band);
    const CELL = Footprints.CELL;
    const put = (m: Map<number, number[]>, x0: number, z0: number, x1: number, z1: number, v: number) => {
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = key(cx, cz);
        let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(v);
      }
    };
    for (let s = 0; s < this.S.length; s += 4) {
      const S = this.S;
      put(this.segCells, Math.min(S[s], S[s + 2]), Math.min(S[s + 1], S[s + 3]), Math.max(S[s], S[s + 2]), Math.max(S[s + 1], S[s + 3]), s);
    }
    for (let k = 0; k < n; k++) if (this.box[k * 4] <= this.box[k * 4 + 2]) put(this.bldCells, this.box[k * 4], this.box[k * 4 + 1], this.box[k * 4 + 2], this.box[k * 4 + 3], k);
  }

  /** building k's box: x0, z0, x1, z1 */
  boxOf(k: number) { return [this.box[k * 4], this.box[k * 4 + 1], this.box[k * 4 + 2], this.box[k * 4 + 3]]; }

  /** does building k stand anywhere in the height band [from, to] (m)? */
  spans(k: number, from: number, to: number) { return this.bottom[k] < to && this.top[k] > from; }

  /** inside building k's footprint (its courtyards are outside) */
  contains(k: number, x: number, z: number) {
    const B = this.box;
    if (x < B[k * 4] || x > B[k * 4 + 2] || z < B[k * 4 + 1] || z > B[k * 4 + 3]) return false;
    const S = this.S, runs = this.ringRuns[k];
    let c = false;
    for (let r = 0; r < runs.length; r += 2) {
      for (let s = runs[r] * 4, e = (runs[r] + runs[r + 1]) * 4; s < e; s += 4) {
        const az = S[s + 1], bz = S[s + 3];
        if ((az > z) !== (bz > z) && x < S[s] + ((S[s + 2] - S[s]) * (z - az)) / (bz - az)) c = !c;
      }
    }
    return c;
  }

  /** per wall segment, which side its building lies (+1 left of a to b, -1 right; 0 not yet known) */
  private side: Int8Array | null = null;
  private seen: Uint32Array | null = null;
  private stamp = 0;
  /**
   * Each wall segment standing in [from, to] within about `r` of (x, z), once: its ends and its unit normal pointing out
   * of its building. For the car you drive (src/sim/handling.ts), which meets the walls as solids, corners included.
   */
  segmentsNear(x: number, z: number, r: number, from: number, to: number, fn: (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => void) {
    const CELL = Footprints.CELL, S = this.S, ns = S.length / 4;
    const side = (this.side ??= new Int8Array(ns)), seen = (this.seen ??= new Uint32Array(ns));
    const stamp = ++this.stamp;
    const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.segCells.get(key(i, j));
      if (!l) continue;
      for (const s of l) {
        const q = s / 4;
        if (seen[q] === stamp) continue;
        seen[q] = stamp;
        if (!this.segSpans(s, from, to)) continue;
        const ax = S[s], az = S[s + 1], bx = S[s + 2], bz = S[s + 3], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
        if (L < 1e-3) continue;
        // (which side the house is: a point a few centimetres off the middle, to the left of a to b, inside it or not)
        if (!side[q]) {
          // (over a passage's floor is street: a passage's own walls have the house on one side only)
          const k = this.SB[q], px = (ax + bx) / 2 - (dz / L) * 0.03, pz = (az + bz) / 2 + (dx / L) * 0.03;
          side[q] = this.contains(k, px, pz) && !this.overPassage(k, px, pz) ? 1 : -1;
        }
        const sg = side[q];
        fn(ax, az, bx, bz, (sg * dz) / L, (-sg * dx) / L);
      }
    }
  }

  /** the building whose footprint holds (x, z) and which stands in [from, to] (default: on the ground), or -1 */
  at(x: number, z: number, from = 0, to = GROUND_CLEAR) {
    const l = this.bldCells.get(key(Math.floor(x / Footprints.CELL), Math.floor(z / Footprints.CELL)));
    if (!l) return -1;
    for (const k of l) {
      if (!this.spans(k, from, to) || !this.contains(k, x, z)) continue;
      // (over a passage's floor the house stands from the passage's top; and on its mouths' line, where the floor's edge
      // and the house's outline part by a few centimetres where the outline bends)
      if (to <= PASSAGE_MIN_H && this.overPassage(k, x, z)) continue;
      return k;
    }
    return -1;
  }

  private overPassage(k: number, x: number, z: number) {
    const o = this.open.get(k);
    if (!o) return false;
    if (o.floors.some((r) => inRing(r, x, z))) return true;
    const M = o.mouths;
    for (let i = 0; i < M.length; i += 4) {
      const dx = M[i + 2] - M[i], dz = M[i + 3] - M[i + 1], t = Math.max(0, Math.min(1, ((x - M[i]) * dx + (z - M[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(M[i] + dx * t - x, M[i + 1] + dz * t - z) <= ON_MOUTH) return true;
    }
    return false;
  }

  /** does wall segment s (its index in S) stand anywhere in the height band [from, to]? */
  private segSpans(s: number, from: number, to: number) { const i = s / 2; return this.SH[i] < to && this.SH[i + 1] > from; }

  /**
   * Distance from (x, z) to the nearest wall of a building standing in [from, to], up to `max`; negative (minus the
   * distance to its nearest wall) when the point is inside one. `out`, if given, receives the direction away from
   * that wall (unit, pointing out of the building) and the building's index.
   */
  wallDist(x: number, z: number, max: number, from = 0, to = GROUND_CLEAR, out?: { dx: number; dz: number; k: number }) {
    const CELL = Footprints.CELL, S = this.S;
    let best = max, bx = 0, bz = 0, bk = -1;
    const i0 = Math.floor((x - max) / CELL), i1 = Math.floor((x + max) / CELL), j0 = Math.floor((z - max) / CELL), j1 = Math.floor((z + max) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.segCells.get(key(i, j));
      if (!l) continue;
      for (const s of l) {
        const k = this.SB[s / 4];
        if (!this.segSpans(s, from, to)) continue;
        const ax = S[s], az = S[s + 1], dx = S[s + 2] - ax, dz = S[s + 3] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d < best) { best = d; bx = px; bz = pz; bk = k; }
      }
    }
    const inside = this.at(x, z, from, to);
    if (out) {
      const d = Math.hypot(x - bx, z - bz) || 1;
      // (inside: out of the building is toward the nearest wall)
      const sgn = inside >= 0 ? -1 : 1;
      out.dx = bk < 0 ? 0 : (sgn * (x - bx)) / d; out.dz = bk < 0 ? 0 : (sgn * (z - bz)) / d; out.k = inside >= 0 ? inside : bk;
    }
    return inside >= 0 ? -best : best;
  }

  /**
   * The room round an ellipse at (x, z) reaching `rx` along its axis (turned `turn`: (cos, -sin) in x, z) and `rz`
   * across it, against the walls of the buildings standing in [from, to]: the distance to the nearest wall measured
   * in the ellipse's own units along its axis (so it is `rx` or more when the ellipse is clear), negative when its
   * centre stands in such a building. `out` as for wallDist.
   */
  ellipseRoom(x: number, z: number, rx: number, rz: number, turn: number, from = 0, to = GROUND_CLEAR, out?: { dx: number; dz: number; k: number }) {
    const CELL = Footprints.CELL, S = this.S, max = Math.max(rx, rz) + 0.01;
    const c = Math.cos(turn), s = Math.sin(turn), k = rx / rz;
    // (into the ellipse's frame, stretched across so it is a circle of radius rx)
    const lx = (dx: number, dz: number) => dx * c - dz * s, lz = (dx: number, dz: number) => (dx * s + dz * c) * k;
    let best = Infinity, bx = 0, bz = 0, bk = -1;
    const i0 = Math.floor((x - max) / CELL), i1 = Math.floor((x + max) / CELL), j0 = Math.floor((z - max) / CELL), j1 = Math.floor((z + max) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.segCells.get(key(i, j));
      if (!l) continue;
      for (const sg of l) {
        const b = this.SB[sg / 4];
        if (!this.segSpans(sg, from, to)) continue;
        const ax = lx(S[sg] - x, S[sg + 1] - z), az = lz(S[sg] - x, S[sg + 1] - z);
        const ex = lx(S[sg + 2] - x, S[sg + 3] - z) - ax, ez = lz(S[sg + 2] - x, S[sg + 3] - z) - az;
        const t = Math.max(0, Math.min(1, -(ax * ex + az * ez) / (ex * ex + ez * ez || 1)));
        const d = Math.hypot(ax + ex * t, az + ez * t);
        if (d < best) { best = d; bk = b; bx = S[sg] + (S[sg + 2] - S[sg]) * t; bz = S[sg + 1] + (S[sg + 3] - S[sg + 1]) * t; }
      }
    }
    const inside = this.at(x, z, from, to);
    if (out) {
      const d = Math.hypot(x - bx, z - bz) || 1, sgn = inside >= 0 ? -1 : 1;
      out.dx = bk < 0 ? 0 : (sgn * (x - bx)) / d; out.dz = bk < 0 ? 0 : (sgn * (z - bz)) / d; out.k = inside >= 0 ? inside : bk;
    }
    return inside >= 0 ? -best : Math.min(best, max);
  }

  /** Is a disc of radius r at (x, z) clear of every building standing in [from, to]? */
  clear(x: number, z: number, r: number, from = 0, to = GROUND_CLEAR) {
    return this.wallDist(x, z, r, from, to) >= r;
  }

  /**
   * Where a line from (ax, az) to (bx, bz), anywhere between the heights `from` and `to` (a level line when `to` is
   * left out), first meets a building standing at those heights: the fraction along the line (0 when it starts
   * inside one), or -1 when it is clear.
   */
  firstWall(ax: number, az: number, bx: number, bz: number, from: number, to = from + 0.01) {
    if (this.at(ax, az, from, to) >= 0) return 0;
    const CELL = Footprints.CELL, S = this.S;
    const dx = bx - ax, dz = bz - az;
    let best = 2;
    const i0 = Math.floor(Math.min(ax, bx) / CELL), i1 = Math.floor(Math.max(ax, bx) / CELL), j0 = Math.floor(Math.min(az, bz) / CELL), j1 = Math.floor(Math.max(az, bz) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.segCells.get(key(i, j));
      if (!l) continue;
      for (const s of l) {
        if (!this.segSpans(s, from, to)) continue;
        const cx = S[s], cz = S[s + 1], ux = S[s + 2] - cx, uz = S[s + 3] - cz;
        const den = dx * uz - dz * ux;
        if (Math.abs(den) < 1e-9) continue;
        const wx = cx - ax, wz = cz - az;
        const t = (wx * uz - wz * ux) / den, u = (wx * dz - wz * dx) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && t < best) best = t;
      }
    }
    return best <= 1 ? best : -1;
  }
}

const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);
/** an edge of length L in its stretches, the mouths' and the rest, end to end with no gap: `contains` walks them
 *  (wallRuns, which the drawing uses, leaves out a stretch under 2 cm, and the outline it gave had gaps); a stretch of
 *  wall under 5 cm beside a mouth is the mouth's (the floor's edge and the outline part by a centimetre or two, and a
 *  stub of wall that thin, kept, stood in Via Monte Asolone's mouth 0.2 m from the car's way) */
const tile = (L: number, mouths: [number, number][]) => {
  const out: [number, number, boolean][] = [];
  let at = 0;
  for (const [a, b] of mouths) {
    const s0 = a - at < 0.05 ? at : a, s1 = L - b < 0.05 ? L : Math.min(b, L);
    if (s0 > at) out.push([at, s0, false]);
    if (s1 > Math.max(at, s0)) out.push([Math.max(at, s0), s1, true]);
    at = Math.max(at, s1);
  }
  if (L > at) out.push([at, L, false]);
  return out;
};
/** (m: a point this near a passage's mouth, on plan, is in the passage) */
const ON_MOUTH = 0.15;
const inRing = (r: Ring, x: number, z: number) => {
  let c = false;
  for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) if ((r.z[i] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[i]) * (z - r.z[i])) / (r.z[j] - r.z[i]) + r.x[i]) c = !c;
  return c;
};

/**
 * The placement raster with the houses in it: `isRoad` stays the roadway (kerbs are still measured on it), and
 * `occupied` says where a ground-standing building stands, so `offRoad` and `settle` keep every foot out of both.
 */
export function withFootprints(ground: Raster, fp: Footprints): Raster {
  return { isRoad: (x, y) => ground.isRoad(x, y), occupied: (x, y) => fp.at(x, y) >= 0 };
}
/** the page's placement raster: the drive mask and everything that reads as roadway (`ground`), with the houses */
export const placementRaster = (ground: Raster, fp: Footprints) => withFootprints(ground, fp);

/** the foot of each street part (m), for the checks: poles, posts, kiosks, the kit's parts by name */
export const PART_FOOT: Record<string, number> = {
  tram_pole: 0.3, lampione: 0.25, signal: 0.25, edicola: 1.6, bollard: 0.12, panettone: 0.42, bin: 0.3, rack: 1.0,
  sign_stop: 0.12, sign_precedenza: 0.12, sign_sosta: 0.12, sign_pedoni: 0.12, sign_trenta: 0.12, sign_dritto: 0.12,
};

// ---------------------------------------------------------------- trees

/**
 * A crown, at instance scale 1: an ellipse round a centre `c` metres along the tree's own +x, reaching `r` along that
 * axis and `rz` across it (a disc when `rz` is left out), from `base` to `top` (m).
 */
export interface Crown { c: number; r: number; rz?: number; base: number; top: number }

/**
 * The crowns the city's single trees are drawn with (src/render/props.ts Forest), per kind (species x variant):
 * the leaf cards' (src/render/cardTrees.ts crownExtent) and, for the planes and limes near the camera, the grown
 * trees' (public/models/trees-next/trees.json: plane_young, plane_free_b brought to plane_young's height, lime_a,
 * lime_b). The map checker recomputes both from their sources and fails if this table has drifted.
 */
const CARD: Record<string, Crown> = {
  plane: { c: 0, r: 5.425, base: 2.875, top: 12.325 },
  lime: { c: 0, r: 4.145, base: 2.055, top: 11.145 },
  poplar: { c: 0, r: 2.265, base: 1.435, top: 15.365 },
  ornamental: { c: 0, r: 2.775, base: 1.325, top: 6.275 },
  pine: { c: 0, r: 4.99, base: 6.11, top: 11.09 },
};
const GROWN: Crown[] = [
  { c: 0.145, r: 4.365, rz: 4.38, base: 4.52, top: 13.24 },
  { c: 1.301, r: 5.163, rz: 5.07, base: 3.746, top: 13.161 },
  { c: 0.57, r: 4.21, rz: 4.31, base: 4.25, top: 14.86 },
  { c: 0.295, r: 3.975, rz: 4.15, base: 4.07, top: 13.3 },
];
/** the lighter tier's trees (public/models/trees.glb, the near models' furthest reach from the stem), per kind; their
 *  lowest leaves taken as the cards' */
const CLASSIC = [6.4, 6.4, 3.7, 4.3, 2.3, 2.8, 2.9, 2.9, 3.9, 3.9];
export const FOREST_SPECIES = ['plane', 'lime', 'poplar', 'ornamental', 'pine'] as const;
/** per Forest kind (species index x 2 + variant): its crowns, on either tier */
export const FOREST_CROWNS: Crown[][] = FOREST_SPECIES.flatMap((sp, k) => [0, 1].map((v) => {
  const kind = k * 2 + v, list = [CARD[sp]];
  if (kind < GROWN.length) list.push(GROWN[kind]);
  list.push({ c: 0, r: CLASSIC[kind], base: CARD[sp].base, top: CARD[sp].top });
  return list;
}));
/** the lighter tier's reach per kind, for the map checker's comparison with the models */
export const CLASSIC_REACH = CLASSIC;
/** the stem's foot at scale 1 (the card trunk's 0.32 m and a little air) */
export const TREE_FOOT = 0.45;

/** The Forest's kind for a tree (the modelled kinds: species x 2 variants), from its tint `t` and where it stands. */
export function forestKind(inPark: boolean, t: number) {
  const sp = inPark ? (t < 0.3 ? 0 : t < 0.5 ? 1 : t < 0.65 ? 2 : t < 0.77 ? 3 : 4) : (t < 0.58 ? 0 : t < 0.88 ? 1 : 3);
  return sp * 2 + (((t * 13.7) % 1) > 0.5 ? 1 : 0);
}
/** the Forest's turn and vertical stretch of a tree, from its tint (props.ts) */
export const forestTurn = (t: number) => t * 6.283;
export const forestStretch = (t: number) => 0.9 + ((t * 7.1) % 1) * 0.2;

/** a crown in the world: centre, reach along the tree's axis and across it, the axis's turn, and its height band */
export function crownDisc(cr: Crown, x: number, z: number, scale: number, turn: number, stretch: number) {
  // (a turn about the up axis takes the model's +x to (cos, -sin) in x, z)
  return { x: x + cr.c * scale * Math.cos(turn), z: z - cr.c * scale * Math.sin(turn), r: cr.r * scale, rz: (cr.rz ?? cr.r) * scale, turn, from: cr.base * scale * stretch, to: cr.top * scale * stretch };
}

/** How far into the walls standing at its height a crown reaches (m, 0 when clear), and the way out. */
export function crownClash(fp: Footprints, crowns: Crown[], x: number, z: number, scale: number, turn: number, stretch: number, out?: { dx: number; dz: number; k: number }) {
  let worst = 0;
  const o = { dx: 0, dz: 0, k: -1 };
  for (const cr of crowns) {
    const d = crownDisc(cr, x, z, scale, turn, stretch);
    const room = Math.abs(d.rz - d.r) < 0.01 ? fp.wallDist(d.x, d.z, d.r + EAVE + 0.01, d.from, d.to, o) : fp.ellipseRoom(d.x, d.z, d.r + EAVE, d.rz + EAVE, d.turn, d.from, d.to, o);
    const need = d.r + EAVE - room;
    if (need > worst) { worst = need; if (out) { out.dx = o.dx; out.dz = o.dz; out.k = o.k; } }
  }
  return worst;
}

/**
 * Rule 2 for a tree: where its crown clears the walls standing at its height. Nudged away from the wall first,
 * up to `maxShift` metres, with the foot still clear (`footOk`); then shrunk down to CROWN_FLOOR where it stands;
 * null when neither fits.
 */
export function fitTree(fp: Footprints, crowns: Crown[], x: number, z: number, scale: number, turn: number, stretch: number, footOk: (x: number, z: number, scale: number) => boolean, maxShift = 2.5): { x: number; z: number; scale: number; moved: number; shrunk: boolean } | null {
  const way = { dx: 0, dz: 0, k: -1 };
  let need = crownClash(fp, crowns, x, z, scale, turn, stretch, way);
  if (need <= 0) return { x, z, scale, moved: 0, shrunk: false };
  // nudge: step away from the wall in the way, re-measuring as the crown comes clear of one wall and nears another
  let px = x, pz = z;
  for (let step = 0; step < 12 && Math.hypot(px - x, pz - z) < maxShift; step++) {
    const d = Math.min(Math.max(0.25, need), maxShift - Math.hypot(px - x, pz - z));
    const qx = px + way.dx * d, qz = pz + way.dz * d;
    if (!(way.dx || way.dz) || !footOk(qx, qz, scale)) break;
    px = qx; pz = qz;
    need = crownClash(fp, crowns, px, pz, scale, turn, stretch, way);
    if (need <= 0) return { x: px, z: pz, scale, moved: Math.hypot(px - x, pz - z), shrunk: false };
  }
  // shrink where it stands (the original spot: a part-way nudge is not kept)
  for (let s = scale * 0.94; s >= CROWN_FLOOR - 1e-6; s *= 0.94) {
    if (crownClash(fp, crowns, x, z, s, turn, stretch) <= 0 && footOk(x, z, s)) return { x, z, scale: s, moved: 0, shrunk: true };
  }
  return null;
}

/** an island's top (m): a centimetre over the street's kerb round it (src/city/pavement.ts KERB_H) */
export const ISLAND_TOP = 0.16;
const kioskCache = new WeakMap<object, Map<number, Ring>>();

/**
 * Rule 4: the kiosks the roadway was paved round, by building, each with the hole the asphalt keeps for it (m), its
 * island. The carriageways, buffered by widths measured facade to facade across a square and unioned, swallow the
 * island a kiosk stands on there: a greengrocer's on Piazzale Baiamonti stood on the junction's asphalt with the lanes
 * 0.7 m from its walls, no room for a wider island round it. A ground-standing house no taller than 4.5 m and under
 * 70 m2, in a hole of the asphalt at most 2.5 times its own area (eleven in the map: newsagents', a florist's, huts).
 */
export function pavedKiosks(f: CityFile): Map<number, Ring> {
  const hit = kioskCache.get(f);
  if (hit) return hit;
  const out = new Map<number, Ring>();
  kioskCache.set(f, out);
  const ring = (C: ArrayLike<number>, st: number, len: number): Ring => {
    const x: number[] = [], z: number[] = [];
    for (let k = 0; k < len; k++) { x.push(C[(st + k) * 2] / 10); z.push(C[(st + k) * 2 + 1] / 10); }
    return { x, z };
  };
  const inside = (r: Ring, x: number, z: number) => {
    let c = false;
    for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) c = !c;
    return c;
  };
  const CELL = 20, key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  // the asphalt's holes under 175 m2 (2.5 times the largest kiosk), by the cell of their middle
  const holes: { r: Ring; a: number }[] = [], holeAt = new Map<number, number[]>();
  const A = f.asphalt;
  for (let i = 0; i < A.rings.length; ) {
    const ol = A.rings[i + 1], hc = A.rings[i + 2];
    let st = A.rings[i] + ol;
    for (let h = 0; h < hc; h++) {
      const len = A.rings[i + 3 + h], r = ring(A.coords, st, len), a = Math.abs(signedArea(r));
      st += len;
      if (a >= 175) continue;
      let cx = 0, cz = 0;
      for (let k = 0; k < len; k++) { cx += r.x[k]; cz += r.z[k]; }
      const q = key(Math.floor(cx / len / CELL), Math.floor(cz / len / CELL));
      (holeAt.get(q) ?? holeAt.set(q, []).get(q)!).push(holes.length);
      holes.push({ r, a });
    }
    i += 3 + hc;
  }
  const B = f.buildings;
  let bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const st = B.rings[i], ol = B.rings[i + 1], hc = B.rings[i + 2];
    i += 3 + hc;
    if (B.minHeight[bi] > 0 || B.height[bi] > 45 || (B.kind[bi] & 7) === 5 || ol < 3) continue;
    const foot = ring(B.coords, st, ol), a = Math.abs(signedArea(foot));
    if (a < 1 || a >= 70) continue;
    let cx = 0, cz = 0;
    for (let k = 0; k < ol; k++) { cx += foot.x[k]; cz += foot.z[k]; }
    cx /= ol; cz /= ol;
    const gi = Math.floor(cx / CELL), gj = Math.floor(cz / CELL);
    for (let di = -1; di <= 1 && !out.has(bi); di++) for (let dj = -1; dj <= 1 && !out.has(bi); dj++) {
      for (const h of holeAt.get(key(gi + di, gj + dj)) ?? []) if (holes[h].a <= a * 2.5 && inside(holes[h].r, cx, cz)) { out.set(bi, holes[h].r); break; }
    }
  }
  return out;
}
