// The houses opened over a passage (tools/build-map.mjs, "the houses open over the passages"): a street that runs
// through a house at street level, under its upper storeys, as Milan's voltoni and androni do. The map keeps the house
// whole and gives, per opening, the passage's floor within it; the city draws the house's walls with the passage's
// mouths cut out of them up to the passage's height, and the passage's own walls and its ceiling inside.
import earcut from 'earcut';
import type { Ring } from './geomUtil';
import type { CityFile } from './data';

/** an opening's floor: a ring of points (m), and the clearance OSM tags for it (m, 0 none) */
export interface PassageFloor { ring: Ring; clear: number }

const cache = new WeakMap<object, Map<number, PassageFloor[]>>();

/** The openings of the city's houses, by house index. */
export function passageFloors(f: CityFile): Map<number, PassageFloor[]> {
  let m = cache.get(f.buildings);
  if (m) return m;
  m = openingFloors(f.buildings.openings ?? []);
  cache.set(f.buildings, m);
  return m;
}

/** The same from the map's `openings` as they stand (bi, clear dm, n, then n points in dm). */
export function openingFloors(O: ArrayLike<number>): Map<number, PassageFloor[]> {
  const m = new Map<number, PassageFloor[]>();
  for (let i = 0; i < O.length; ) {
    const bi = O[i], clear = O[i + 1] / 10, n = O[i + 2];
    const ring: Ring = { x: [], z: [] };
    for (let k = 0; k < n; k++) { ring.x.push(O[i + 3 + k * 2] / 10); ring.z.push(O[i + 4 + k * 2] / 10); }
    i += 3 + n * 2;
    let l = m.get(bi);
    if (!l) m.set(bi, (l = []));
    l.push({ ring, clear });
  }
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
export interface PassageShape { mouths: Map<string, [number, number][]>; walls: PassageWall[]; ceilings: Ring[]; portals: PassagePortal[] }

/** a mouth in a wall of the house, from a to b along the wall, the wall facing (nx, nz) out of the house */
export interface PassagePortal { ax: number; az: number; bx: number; bz: number; nx: number; nz: number }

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
  const open = new Map<string, [number, number][]>();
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
    open.set(e.key, out);
  }
  // (a stretch under 0.3 m is no mouth, unless it runs on round a corner from a mouth of the wall before or after it:
  // Porta Ticinese's front turns through a 0.2 m wall between two walls of its mouth, and that 0.2 m stood in the
  // middle of the opening as a pier, framed on both sides)
  const at = (x: number, z: number) => `${x},${z}`, from = new Set<string>(), to = new Set<string>();
  const keep = (e: (typeof edges)[number], [s0, s1]: [number, number]) => s1 - s0 >= 0.3 || (s0 <= 0.05 && to.has(at(e.ax, e.az))) || (s1 >= e.len - 0.05 && from.has(at(e.bx, e.bz)));
  for (let pass = 0, grew = true; grew && pass < 4; pass++) {
    grew = false;
    for (const e of edges) for (const m of open.get(e.key)!) {
      if (!keep(e, m)) continue;
      if (m[0] <= 0.05 && !from.has(at(e.ax, e.az))) { from.add(at(e.ax, e.az)); grew = true; }
      if (m[1] >= e.len - 0.05 && !to.has(at(e.bx, e.bz))) { to.add(at(e.bx, e.bz)); grew = true; }
    }
  }
  for (const e of edges) {
    const kept = open.get(e.key)!.filter((m) => keep(e, m));
    if (kept.length) mouths.set(e.key, kept);
  }
  // (each mouth along its wall, the wall's face outward as the house's walls are built: an outline's sign by its area,
  // a courtyard's the other way)
  const portals: PassagePortal[] = [];
  const signs = rings.map((r, ri) => { let a = 0; for (let k = 0; k < r.x.length; k++) { const j = (k + 1) % r.x.length; a += r.x[k] * r.z[j] - r.x[j] * r.z[k]; } return (a > 0 ? 1 : -1) * (ri > 0 ? -1 : 1); });
  for (const e of edges) {
    const l = mouths.get(e.key);
    if (!l) continue;
    const sign = signs[Number(e.key.split(',')[0])], ux = (e.bx - e.ax) / e.len, uz = (e.bz - e.az) / e.len;
    for (const [s0, s1] of l) portals.push({ ax: e.ax + ux * s0, az: e.az + uz * s0, bx: e.ax + ux * s1, bz: e.az + uz * s1, nx: sign * uz, nz: -sign * ux });
  }
  return { mouths, walls, ceilings, portals };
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
/** the lowest a passage is drawn (m): under this every passage is open, whatever the look */
export const PASSAGE_MIN_H = 2.6;
/** how much of the house's own colour a passage's sides keep (the light it leaves them falls off further: passagePieces) */
export const PASSAGE_SHADE = 0.85;
export function passageHeight(plan: { groundH: number; floors: number; floorH: number }, wallTop: number, clear: number) {
  const need = Math.max(clear, 3);
  let H: number;
  if (plan.groundH > 0) {
    H = plan.groundH;
    for (let s = 0; s < plan.floors && H < need; s++) H += plan.floorH;
  } else if (plan.floors > 0 && plan.floorH > 0) H = plan.floorH * Math.max(1, Math.ceil((Math.max(need, PASSAGE_H) - 0.01) / plan.floorH));
  else H = Math.max(need, PASSAGE_H);
  return Math.max(PASSAGE_MIN_H, Math.min(H, wallTop - 1));
}


/** how far a point lies from the nearest of the passage's mouths (m) */
const toMouth = (portals: PassagePortal[], x: number, z: number) => {
  let d = Infinity;
  for (const q of portals) {
    const ex = q.bx - q.ax, ez = q.bz - q.az, t = Math.max(0, Math.min(1, ((x - q.ax) * ex + (z - q.az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(q.ax + ex * t - x, q.az + ez * t - z));
  }
  return d;
};
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A piece of a passage, for a city's builder to draw in its own materials: `wall` the passage's sides, in the house's
 * own render; `ceiling`; `stone` the mouth's surround, its jambs and lintel on the facade and its reveal (the first
 * stretch of the sides and of the ceiling inside the mouth). Three or four points (m), the face's normal, per point the
 * light the passage leaves it (1 at a mouth, less toward its middle and its ceiling: `occ`), and per point the facade
 * coordinates of a plain wall (metres along, up, the wall's top).
 */
export interface PassagePiece { part: 'wall' | 'ceiling' | 'stone'; p: [number, number, number][]; n: [number, number, number]; occ: number[]; fc: [number, number, number][] }

/** the surround: a jamb's width beside the mouth, how far it and the lintel stand proud, the lintel's height, the reveal's depth (m) */
export const SURROUND = { jamb: 0.32, proud: 0.07, lintel: 0.42, reveal: 0.35 };

/**
 * The pieces of a house's passage, its height `H`, the house's wall's top `top` (the lintel stays under it), and
 * whether the mouths get a stone surround (`frame`).
 */
export function passagePieces(shape: PassageShape, H: number, top: number, frame: boolean): PassagePiece[] {
  const out: PassagePiece[] = [], P = shape.portals;
  // the light inside: down to half by 5 m from a mouth, a fifth less under the ceiling
  const occ = (x: number, z: number, y: number) => Math.max(0.3, (1 - 0.5 * smooth(0, 5, toMouth(P, x, z))) * (1 - 0.2 * (y / H)));
  const R = frame ? SURROUND.reveal : 0;
  // ---- the sides: their first stretch at a mouth in the surround's stone, the rest in render, in pieces of 1.5 m and two rows
  for (const w of shape.walls) {
    const L = Math.hypot(w.bx - w.ax, w.bz - w.az);
    if (L < 0.05) continue;
    const ux = (w.bx - w.ax) / L, uz = (w.bz - w.az) / L;
    const rA = toMouth(P, w.ax, w.az) < 0.25 ? Math.min(R, L / 3) : 0, rB = toMouth(P, w.bx, w.bz) < 0.25 ? Math.min(R, L / 3) : 0;
    const at = (s: number, y: number): [number, number, number] => [w.ax + ux * s, y, w.az + uz * s];
    const piece = (part: PassagePiece['part'], s0: number, s1: number, y0: number, y1: number) => {
      const p = [at(s0, y0), at(s1, y0), at(s1, y1), at(s0, y1)];
      out.push({ part, p, n: [w.nx, 0, w.nz], occ: part === 'stone' ? [1, 1, 1, 1] : p.map((q) => occ(q[0], q[2], q[1])), fc: [[s0, y0, H], [s1, y0, H], [s1, y1, H], [s0, y1, H]] });
    };
    if (rA > 0) piece('stone', 0, rA, 0, H);
    if (rB > 0) piece('stone', L - rB, L, 0, H);
    const s0 = rA, s1 = L - rB, n = Math.max(1, Math.ceil((s1 - s0) / 1.5)), ym = H * 0.55;
    for (let k = 0; k < n; k++) { const a = s0 + ((s1 - s0) * k) / n, b = s0 + ((s1 - s0) * (k + 1)) / n; piece('wall', a, b, 0, ym); piece('wall', a, b, ym, H); }
  }
  // ---- the ceiling, each triangle cut in sixteen, so its light can fall off inward
  for (const c of shape.ceilings) {
    const flat: number[] = [];
    for (let k = 0; k < c.x.length; k++) flat.push(c.x[k], c.z[k]);
    const tri = earcut(flat, [], 2);
    const split = (a: number[], b: number[], d: number[], depth: number) => {
      if (depth === 0) {
        const p = [a, b, d].map(([x, z]) => [x, H, z] as [number, number, number]);
        out.push({ part: 'ceiling', p, n: [0, -1, 0], occ: p.map((q) => occ(q[0], q[2], H) * 0.9), fc: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] });
        return;
      }
      const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bd = [(b[0] + d[0]) / 2, (b[1] + d[1]) / 2], da = [(d[0] + a[0]) / 2, (d[1] + a[1]) / 2];
      split(a, ab, da, depth - 1); split(ab, b, bd, depth - 1); split(da, bd, d, depth - 1); split(ab, bd, da, depth - 1);
    };
    for (let k = 0; k < tri.length; k += 3) split([flat[tri[k] * 2], flat[tri[k] * 2 + 1]], [flat[tri[k + 1] * 2], flat[tri[k + 1] * 2 + 1]], [flat[tri[k + 2] * 2], flat[tri[k + 2] * 2 + 1]], 2);
  }
  if (!frame) return out;
  // ---- each mouth's surround: the lintel's underside into the reveal (a centimetre under the ceiling), the jambs and
  // the lintel on the facade, standing proud of it
  const { jamb: J, proud: D, lintel: Lh } = SURROUND, Ht = Math.min(H + Lh, top - 0.05);
  // (a mouth across a corner of the facade is two stretches end to end: a jamb only at the run's own ends)
  const joined = (x: number, z: number, self: PassagePortal) => P.some((o) => o !== self && (Math.hypot(o.ax - x, o.az - z) < 0.05 || Math.hypot(o.bx - x, o.bz - z) < 0.05));
  for (const q of P) {
    const len = Math.hypot(q.bx - q.ax, q.bz - q.az);
    if (len < 0.5) continue;
    const openA = joined(q.ax, q.az, q), openB = joined(q.bx, q.bz, q);
    const tx = (q.bx - q.ax) / len, tz = (q.bz - q.az) / len, nx = q.nx, nz = q.nz;
    // (u along the wall from the mouth's first end, o out from the facade)
    const at = (u: number, y: number, o: number): [number, number, number] => [q.ax + tx * u + nx * o, y, q.az + tz * u + nz * o];
    const face = (p: [number, number, number][], n: [number, number, number], fc: [number, number, number][]) => out.push({ part: 'stone', p, n, occ: p.map(() => 1), fc });
    const yl = H - 0.01;
    face([at(0, yl, 0), at(len, yl, 0), at(len, yl, -R), at(0, yl, -R)], [0, -1, 0], [[0, 0, 0], [len, 0, 0], [len, R, 0], [0, R, 0]]);
    for (const [u0, u1] of [...(openA ? [] : [[-J, 0]]), ...(openB ? [] : [[len, len + J]])]) {
      face([at(u0, 0, D), at(u1, 0, D), at(u1, H, D), at(u0, H, D)], [nx, 0, nz], [[u0, 0, H], [u1, 0, H], [u1, H, H], [u0, H, H]]);
      face([at(u0, 0, 0), at(u0, 0, D), at(u0, H, D), at(u0, H, 0)], [-tx, 0, -tz], [[0, 0, H], [D, 0, H], [D, H, H], [0, H, H]]);
      face([at(u1, 0, D), at(u1, 0, 0), at(u1, H, 0), at(u1, H, D)], [tx, 0, tz], [[0, 0, H], [D, 0, H], [D, H, H], [0, H, H]]);
    }
    if (Ht - H < 0.1) continue;
    const l0 = openA ? 0 : -J, l1 = openB ? len : len + J;
    face([at(l0, H, D), at(l1, H, D), at(l1, Ht, D), at(l0, Ht, D)], [nx, 0, nz], [[l0, H, Ht], [l1, H, Ht], [l1, Ht, Ht], [l0, Ht, Ht]]);
    face([at(l0, H, 0), at(l1, H, 0), at(l1, H, D), at(l0, H, D)], [0, -1, 0], [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    face([at(l0, Ht, 0), at(l0, Ht, D), at(l1, Ht, D), at(l1, Ht, 0)], [0, 1, 0], [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    if (!openA) face([at(l0, H, 0), at(l0, H, D), at(l0, Ht, D), at(l0, Ht, 0)], [-tx, 0, -tz], [[0, H, Ht], [D, H, Ht], [D, Ht, Ht], [0, Ht, Ht]]);
    if (!openB) face([at(l1, H, D), at(l1, H, 0), at(l1, Ht, 0), at(l1, Ht, D)], [tx, 0, tz], [[0, H, Ht], [D, H, Ht], [D, Ht, Ht], [0, Ht, Ht]]);
  }
  return out;
}
