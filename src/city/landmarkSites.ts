// Landmarks modelled by people (Sketchfab, CC-BY: see models/CREDITS.md and the About panel) that stand in
// for the plain extruded OSM blocks at their real spots. Positions are metres: x east, z south.
// Shared by the build worker (which leaves the replaced blocks out) and the renderer (which places the models).
import type { CityFile } from './data';

export interface LandmarkSite {
  name: string;
  /** file under public/models/landmarks/ (tools/blender/landmarks.py) */
  file: string;
  x: number;
  z: number;
  /** turn about the vertical (rad), applied to the model's own x/z */
  rotY: number;
  scale: number;
  /** multiplies the model's own colours, to sit in the city's palette (optional) */
  tint?: number;
  /** the model is fetched once the view's centre comes this near (m; NEAR_DEFAULT unless given): a tower on the
   *  skyline from far, a building of the street only round the corner */
  near?: number;
  /** OSM blocks to leave out: centroid within `r` m of (x, z) and at least `minHeight` m tall */
  replace: { r: number; minHeight: number };
  credit: { title: string; author: string; url: string };
}

/** how near the view's centre comes before a modelled building is fetched, where its site names no distance (m) */
export const NEAR_DEFAULT = 1200;

export const LANDMARK_SITES: LandmarkSite[] = [
  {
    name: 'Torre Velasca',
    file: 'torre_velasca.glb',
    x: 54.4, z: 1125.2, rotY: 0.806, scale: 1, tint: 0xeedfd2, // the real tower is a warm rosy concrete
    // (106 m: on the skyline from the start, 2.4 km off)
    near: 3500,
    replace: { r: 32, minHeight: 30 },
    credit: { title: 'Torre Velasca', author: 'fox_emperor', url: 'https://sketchfab.com/3d-models/torre-velasca-be109e894acc462caa901ea35d8c9d23' },
  },
];

/** Indices of the OSM buildings a modelled landmark replaces. */
export function replacedBuildings(f: CityFile): Set<number> {
  const out = new Set<number>();
  const B = f.buildings, C = B.coords;
  let bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    i += 3 + hc;
    if (outerLen < 3) continue;
    let cx = 0, cz = 0;
    for (let k = 0; k < outerLen; k++) { cx += C[(start + k) * 2]; cz += C[(start + k) * 2 + 1]; }
    cx /= outerLen * 10; cz /= outerLen * 10;
    for (const s of LANDMARK_SITES) {
      if (Math.hypot(cx - s.x, cz - s.z) < s.replace.r && B.height[bi] / 10 >= s.replace.minHeight) out.add(bi);
    }
  }
  return out;
}

/** Porta Sempione's buildings (sempioneSites) */
export type Sempione = { kind: 'arch'; cx: number; cz: number; tx: number; tz: number; nx: number; nz: number; W: number; D: number } | { kind: 'statue' | 'plinth' | 'pavilion' };
/** a toll house's pavilion: its walls stop this far under the part's height, the copper pyramid the height includes */
export const PAVILION_ROOF = 4;

const sempioneOf = new WeakMap<CityFile, Map<number, Sempione>>();
/**
 * Porta Sempione: the Arco della Pace (the historic building whose outline holds the landmark of that name) and the
 * two toll houses beside it (within 150 m of the arch, a building holding a part of its own, and that part). The house
 * builder drew the arch as a block of flats, the statues on its roof as thin posts from the ground, and the toll
 * houses as apartment towers on white blocks 4.5 m high (src/city/buildingsNext.ts draws them now).
 *  - the arch: in the frame of its outline's oriented rectangle, across (tx, tz) and along its passages (nx, nz), the
 *    passages' front toward the city's centre; its half width and half depth.
 *  - a statue part standing on it: left out (the sculpture is the arch's own).
 *  - a toll house: the part in its outline a pavilion, the pavilion itself (12 m square) on a podium of two steps; the
 *    outline round it (24 m square, one corner rounded) is its ground, not drawn. The map gives the outline a storey,
 *    but its one part is the pavilion: drawn a storey high, or as a plinth over the whole outline, it stood as a white
 *    platform.
 */
export function sempioneSites(f: CityFile): Map<number, Sempione> {
  const had = sempioneOf.get(f);
  if (had) return had;
  const out = new Map<number, Sempione>();
  sempioneOf.set(f, out);
  const arch = f.landmarks.find(([name]) => /^Arco della Pace/.test(name));
  if (!arch) return out;
  const B = f.buildings, C = B.coords, lx = arch[1] / 10, lz = arch[2] / 10;
  type R = { bi: number; x: number[]; z: number[] };
  const near: R[] = [];
  let bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2];
    i += 3 + hc;
    if (len < 3) continue;
    const x0 = C[start * 2] / 10, z0 = C[start * 2 + 1] / 10;
    if (Math.hypot(x0 - lx, z0 - lz) > 150) continue;
    const r: R = { bi, x: [], z: [] };
    for (let k = 0; k < len; k++) { r.x.push(C[(start + k) * 2] / 10); r.z.push(C[(start + k) * 2 + 1] / 10); }
    near.push(r);
  }
  const within = (r: R, x: number, z: number, d: number) => {
    let inside = false;
    for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) {
      if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) inside = !inside;
      const ex = r.x[k] - r.x[j], ez = r.z[k] - r.z[j], t = Math.min(1, Math.max(0, ((x - r.x[j]) * ex + (z - r.z[j]) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(x - r.x[j] - ex * t, z - r.z[j] - ez * t) < d) return true;
    }
    return inside;
  };
  const part = (r: R) => (B.kind[r.bi] & 16) !== 0;
  const host = near.find((r) => (B.kind[r.bi] & 7) === 4 && !part(r) && within(r, lx, lz, 0));
  if (!host) return out;
  const n = host.x.length;
  let best = { ar: Infinity, ux: 1, uz: 0, a0: 0, a1: 0, b0: 0, b1: 0 };
  for (let k = 0; k < n; k++) {
    const dx = host.x[(k + 1) % n] - host.x[k], dz = host.z[(k + 1) % n] - host.z[k], l = Math.hypot(dx, dz);
    if (l < 1) continue;
    const ux = dx / l, uz = dz / l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let j = 0; j < n; j++) { const a = host.x[j] * ux + host.z[j] * uz, b = -host.x[j] * uz + host.z[j] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    if ((a1 - a0) * (b1 - b0) < best.ar) best = { ar: (a1 - a0) * (b1 - b0), ux, uz, a0, a1, b0, b1 };
  }
  // (across: the long side; its passages run along the short one)
  let { ux, uz, a0, a1, b0, b1 } = best;
  if (a1 - a0 < b1 - b0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; }
  let nx = -uz, nz = ux;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, cx = ux * ca + nx * cb, cz = uz * ca + nz * cb;
  // (its front toward the city's centre, where the Castello and the Duomo stand)
  if (nx * -cx + nz * -cz < 0) { nx = -nx; nz = -nz; }
  out.set(host.bi, { kind: 'arch', cx, cz, tx: ux, tz: uz, nx, nz, W: (a1 - a0) / 2, D: (b1 - b0) / 2 });
  for (const r of near) if (r !== host && part(r) && within(host, r.x[0], r.z[0], 2)) out.set(r.bi, { kind: 'statue' });
  // the toll houses: a building holding a part of its own taller than itself, and that part
  for (const r of near) {
    if (r === host || part(r) || out.has(r.bi)) continue;
    const p = near.find((o) => o !== r && part(o) && within(r, o.x[0], o.z[0], 0) && B.height[o.bi] > B.height[r.bi]);
    if (!p) continue;
    out.set(r.bi, { kind: 'plinth' });
    out.set(p.bi, { kind: 'pavilion' });
  }
  return out;
}
