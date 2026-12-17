// The railway's stations as the city's survey and OpenStreetMap give them (tools/build-map.mjs, "the stations' sites";
// data-raw/stations): their platforms, raised over the track bed with a white edge and the yellow line, and the
// buildings drawn in exposed brick (the Triennale's Palazzo dell'Arte).
//
// The platforms' heights: `top`, the platform's top over the track bed (the survey's where it resolves one, else the
// national standard's 0.55 m); `bed`, the survey's track bed by it, and `datum`, the survey's ground round its yard (the
// streets' level, the map's zero there), both in metres above sea level (Porta Garibaldi's bed 120.50 m under streets at
// 123.48 m; Cadorna's 120.55 m, 121.26 m). The map lays its yards at grade, so a platform stands on the street's
// ground: `yardGround` is where a yard sunk to its surveyed height joins in, and the platforms, their roofs and the
// columns under them follow it.
import type { CityFile } from './data';
import type { Ring } from './geomUtil';

/** the bands of a platform's top: 0 its outline (for its sides), 1 the paving, 2 the white edge, 3 the yellow line */
export const enum Band { Outline, Paving, Edge, Line }
export interface Platform {
  /** its outline (m) */
  ring: Ring;
  /** per band (Band), its polygons: each an outer ring and its holes (m) */
  bands: Ring[][][];
  top: number; bed: number; datum: number; box: [number, number, number, number];
}

const platformCache = new WeakMap<CityFile, Platform[]>();
/** the stations' platforms (m), from the city file: per platform its top over its bed, its bed and its yard's ground
 *  above sea level (cm), its bands' count, and per band
 *  its kind, its polygons' count and per polygon its rings' count and per ring its length and its points (cm) */
export function platformsOf(f: CityFile): Platform[] {
  let out = platformCache.get(f);
  if (out) return out;
  out = [];
  const P = f.stationSites?.platforms ?? [];
  for (let i = 0; i < P.length; ) {
    const top = P[i] / 100, bed = P[i + 1] / 100, datum = P[i + 2] / 100, nb = P[i + 3];
    i += 4;
    const bands: Ring[][][] = [[], [], [], []];
    for (let b = 0; b < nb; b++) {
      const kind = P[i], np = P[i + 1];
      i += 2;
      for (let q = 0; q < np; q++) {
        const nr = P[i++];
        const poly: Ring[] = [];
        for (let r = 0; r < nr; r++) {
          const len = P[i++];
          const ring: Ring = { x: [], z: [] };
          for (let k = 0; k < len; k++) { ring.x.push(P[i + k * 2] / 100); ring.z.push(P[i + k * 2 + 1] / 100); }
          i += len * 2;
          poly.push(ring);
        }
        bands[kind]?.push(poly);
      }
    }
    const ring = bands[Band.Outline][0]?.[0];
    if (!ring) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < ring.x.length; k++) { x0 = Math.min(x0, ring.x[k]); x1 = Math.max(x1, ring.x[k]); z0 = Math.min(z0, ring.z[k]); z1 = Math.max(z1, ring.z[k]); }
    out.push({ ring, bands, top, bed, datum, box: [x0, z0, x1, z1] });
  }
  platformCache.set(f, out);
  return out;
}

/**
 * The ground of a station's yard at (x, z) (m over the street's): 0, the map's yards lying at grade. Where a yard is
 * sunk to its surveyed track bed this is that height (a platform's `bed` less its `datum`: Porta Garibaldi's -2.98 m),
 * and the platforms, their roofs and the columns on them follow it.
 */
export function yardGround(_f: CityFile, _x: number, _z: number) {
  return 0;
}

const inRing = (r: Ring, x: number, z: number) => {
  let c = false;
  for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) if ((r.z[i] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[i]) * (z - r.z[i])) / (r.z[j] - r.z[i]) + r.x[i]) c = !c;
  return c;
};

/** the platform at (x, z), or null */
export function platformAt(f: CityFile, x: number, z: number) {
  for (const p of platformsOf(f)) if (x >= p.box[0] && x <= p.box[2] && z >= p.box[1] && z <= p.box[3] && inRing(p.ring, x, z)) return p;
  return null;
}

/** what a foot at (x, z) stands on (m): a platform's top, or the ground */
export function platformTopAt(f: CityFile, x: number, z: number) {
  const p = platformAt(f, x, z);
  return yardGround(f, x, z) + (p ? p.top : 0);
}

/** the buildings drawn in exposed brick, with tall windows and a flat roof (the Triennale's pieces) */
export const brickHalls = (f: CityFile) => new Set(f.stationSites?.brick ?? []);
/** the buildings drawn as plain dressed stone (the Triennale's loggia) */
export const stoneHalls = (f: CityFile) => new Set(f.stationSites?.stone ?? []);
const profileCache = new WeakMap<CityFile, Map<number, number>>();
/** the roofs on posts given a shape, by building (src/city/canopies.ts Profile) */
export function canopyProfiles(f: CityFile) {
  let m = profileCache.get(f);
  if (m) return m;
  m = new Map();
  const P = f.stationSites?.profiles ?? [];
  for (let i = 0; i + 1 < P.length; i += 2) m.set(P[i], P[i + 1]);
  profileCache.set(f, m);
  return m;
}
