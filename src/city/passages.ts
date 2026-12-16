// The houses opened over a passage (tools/build-map.mjs, "the houses open over the passages"): a street that runs
// through a house at street level, under its upper storeys, as Milan's voltoni and androni do. The map keeps the house
// whole and gives, per opening, the passage's floor within it; the city draws the house's walls with the passage's
// mouths cut out of them up to the passage's height, and the passage's own walls and its ceiling inside.
import type { Ring } from './geomUtil';
import type { CityFile } from './data';

/** an opening's floor: a ring of points (m), and the clearance OSM tags for it (m, 0 none) */
export interface PassageFloor { ring: Ring; clear: number }

const cache = new WeakMap<object, Map<number, PassageFloor[]>>();

/** The openings of the city's houses, by house index. */
export function passageFloors(f: CityFile): Map<number, PassageFloor[]> {
  let m = cache.get(f.buildings);
  if (m) return m;
  m = new Map();
  const O = f.buildings.openings ?? [];
  for (let i = 0; i < O.length; ) {
    const bi = O[i], clear = O[i + 1] / 10, n = O[i + 2];
    const ring: Ring = { x: [], z: [] };
    for (let k = 0; k < n; k++) { ring.x.push(O[i + 3 + k * 2] / 10); ring.z.push(O[i + 4 + k * 2] / 10); }
    i += 3 + n * 2;
    let l = m.get(bi);
    if (!l) m.set(bi, (l = []));
    l.push({ ring, clear });
  }
  cache.set(f.buildings, m);
  return m;
}

/** (x, z) lies on the floor of one of a house's openings, or within `tol` m of it (the map's points are whole
 *  decimetres, the house's outline and the floor's edge along it a few centimetres apart): in the passage, not in the
 *  house */
export const inPassage = (floors: PassageFloor[] | undefined, x: number, z: number, tol = 0.15) => !!floors?.some(({ ring: r }) => {
  if (inRing(r, x, z)) return true;
  for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) {
    const ex = r.x[i] - r.x[j], ez = r.z[i] - r.z[j], t = Math.max(0, Math.min(1, ((x - r.x[j]) * ex + (z - r.z[j]) * ez) / (ex * ex + ez * ez || 1)));
    if (Math.hypot(r.x[j] + ex * t - x, r.z[j] + ez * t - z) <= tol) return true;
  }
  return false;
});

/** a wall of the passage inside the house, from a to b, facing (nx, nz) into the passage */
export interface PassageWall { ax: number; az: number; bx: number; bz: number; nx: number; nz: number }

/** What a house's opening is built of: per wall of the house (`ring,edge`), the stretches (m from the edge's first
 *  point) that are the passage's mouth; the passage's own walls; its ceiling's outlines. */
export interface PassageShape { mouths: Map<string, [number, number][]>; walls: PassageWall[]; ceilings: Ring[] }

/** (a floor point this close to a wall of the house lies on it: the map's points are whole decimetres) */
const ON_WALL = 0.15;
/** (a floor edge moved onto a wall runs along it to within this: the points of the house a floor edge passes over
 *  were dropped by the map as in line, a centimetre or so off it) */
const ALONG = 0.03;

const inRing = (r: Ring, x: number, z: number) => {
  let c = false;
  for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) if ((r.z[i] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[i]) * (z - r.z[i])) / (r.z[j] - r.z[i]) + r.x[i]) c = !c;
  return c;
};

/** The opening's parts on a house drawn with `rings` (its outline and courtyards, m). */
export function passageShape(floors: PassageFloor[], rings: Ring[]): PassageShape {
  const mouths = new Map<string, [number, number][]>(), walls: PassageWall[] = [], ceilings: Ring[] = [];
  // (the house's walls: ring, edge, ends, length)
  const edges: { key: string; ax: number; az: number; bx: number; bz: number; len: number }[] = [];
  rings.forEach((r, ri) => {
    for (let k = 0; k < r.x.length; k++) {
      const j = (k + 1) % r.x.length, len = Math.hypot(r.x[j] - r.x[k], r.z[j] - r.z[k]);
      if (len >= 0.05) edges.push({ key: `${ri},${k}`, ax: r.x[k], az: r.z[k], bx: r.x[j], bz: r.z[j], len });
    }
  });
  // (where a point lies along a wall, and how far off it)
  const onEdge = (e: (typeof edges)[number], x: number, z: number) => {
    const ux = (e.bx - e.ax) / e.len, uz = (e.bz - e.az) / e.len, s = (x - e.ax) * ux + (z - e.az) * uz;
    return { s, off: Math.abs((x - e.ax) * uz - (z - e.az) * ux) };
  };
  /** within ON_WALL of a wall of the house */
  const onHouse = (x: number, z: number) => edges.some((e) => { const { s, off } = onEdge(e, x, z); return off < ON_WALL && s > -ON_WALL && s < e.len + ON_WALL; });
  for (const { ring } of floors) {
    const n = ring.x.length;
    // the floor's points on the house's walls, moved onto them (so the passage's walls meet the facade exactly)
    const R: Ring = { x: ring.x.slice(), z: ring.z.slice() };
    for (let k = 0; k < n; k++) {
      let best: (typeof edges)[number] | null = null, bo = ON_WALL;
      for (const e of edges) { const { s, off } = onEdge(e, R.x[k], R.z[k]); if (s > -ON_WALL && s < e.len + ON_WALL && off < bo) { bo = off; best = e; } }
      if (best) {
        const { s } = onEdge(best, R.x[k], R.z[k]), t = Math.max(0, Math.min(best.len, s)) / best.len;
        R.x[k] = best.ax + (best.bx - best.ax) * t; R.z[k] = best.az + (best.bz - best.az) * t;
      }
    }
    ceilings.push(R);
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, ax = R.x[k], az = R.z[k], bx = R.x[j], bz = R.z[j], len = Math.hypot(bx - ax, bz - az);
      // (an edge along the house's walls is a mouth, found below, wall by wall: it may run along several of them; any
      // other is a wall of the passage)
      if (len < 0.05 || (onHouse(ax, az) && onHouse(bx, bz) && onHouse((ax + bx) / 2, (az + bz) / 2))) continue;
      let nx = -(bz - az) / len, nz = (bx - ax) / len;
      if (!inRing(R, (ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
      walls.push({ ax, az, bx, bz, nx, nz });
    }
  }
  // the mouths: each wall of the house where it runs through a passage's floor or along its edge (cut where the
  // floor's edges cross it, each stretch taken by its middle)
  for (const e of edges) {
    const ux = e.bx - e.ax, uz = e.bz - e.az, ts = [0, 1];
    for (const R of ceilings) for (let k = 0, n = R.x.length; k < n; k++) {
      const j = (k + 1) % n, vx = R.x[j] - R.x[k], vz = R.z[j] - R.z[k], den = ux * vz - uz * vx;
      if (Math.abs(den) < 1e-9) continue;
      const wx = R.x[k] - e.ax, wz = R.z[k] - e.az, t = (wx * vz - wz * vx) / den, u = (wx * uz - wz * ux) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
    // (and at the floor's corners on it: an edge of the floor that ends on the wall crosses it only to within rounding)
    for (const R of ceilings) for (let k = 0; k < R.x.length; k++) { const { s: at, off } = onEdge(e, R.x[k], R.z[k]); if (off < ALONG && at > 0 && at < e.len) ts.push(at / e.len); }
    ts.sort((p, q) => p - q);
    const out: [number, number][] = [];
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k], t1 = ts[k + 1];
      if ((t1 - t0) * e.len < 0.05) continue;
      const t = (t0 + t1) / 2;
      if (!inPassage(ceilings.map((ring) => ({ ring, clear: 0 })), e.ax + ux * t, e.az + uz * t, ALONG)) continue;
      const last = out[out.length - 1];
      if (last && t0 * e.len <= last[1] + 0.05) last[1] = t1 * e.len; else out.push([t0 * e.len, t1 * e.len]);
    }
    const kept = out.filter(([s0, s1]) => s1 - s0 >= 0.3);
    if (kept.length) mouths.set(e.key, kept);
  }
  return { mouths, walls, ceilings };
}

/** A wall of `len` m with mouths: its stretches in order, [from, to, open] (open: a mouth, walled only above it). */
export function wallRuns(len: number, mouths: [number, number][] | undefined): [number, number, boolean][] {
  if (!mouths?.length) return [[0, len, false]];
  const out: [number, number, boolean][] = [];
  let at = 0;
  for (const [s0, s1] of mouths) {
    if (s0 > at + 0.02) out.push([at, s0, false]);
    out.push([Math.max(at, s0), s1, true]);
    at = s1;
  }
  if (len > at + 0.02) out.push([at, len, false]);
  return out;
}

/**
 * The passage's height (m over the street): the top of the house's ground storey, where its facade has one (so the
 * storeys over the passage keep their rows), or of the storey that clears what OSM tags; without storeys, the tagged
 * clearance or PASSAGE_H. Never within a metre of the wall's top.
 */
export const PASSAGE_H = 4.2;
/** how much of the house's own colour a passage's walls keep (they stand in its shade) */
export const PASSAGE_SHADE = 0.6;
export function passageHeight(plan: { groundH: number; floors: number; floorH: number }, wallTop: number, clear: number) {
  const need = Math.max(clear, 3);
  let H: number;
  if (plan.groundH > 0) {
    H = plan.groundH;
    for (let s = 0; s < plan.floors && H < need; s++) H += plan.floorH;
  } else if (plan.floors > 0 && plan.floorH > 0) H = plan.floorH * Math.max(1, Math.ceil((Math.max(need, PASSAGE_H) - 0.01) / plan.floorH));
  else H = Math.max(need, PASSAGE_H);
  return Math.max(2.6, Math.min(H, wallTop - 1));
}

/** Triangles of an earcut fill, wound to face down (the passage's ceiling). */
export function pushDown(idx: { p3(a: number, b: number, c: number): void }, tri: number[], flat: ArrayLike<number>, base: number) {
  for (let k = 0; k < tri.length; k += 3) {
    const t0 = tri[k], t1 = tri[k + 1], t2 = tri[k + 2];
    const e1x = flat[t1 * 2] - flat[t0 * 2], e1z = flat[t1 * 2 + 1] - flat[t0 * 2 + 1];
    const e2x = flat[t2 * 2] - flat[t0 * 2], e2z = flat[t2 * 2 + 1] - flat[t0 * 2 + 1];
    if (e1z * e2x - e1x * e2z > 0) idx.p3(base + t0, base + t2, base + t1);
    else idx.p3(base + t0, base + t1, base + t2);
  }
}
