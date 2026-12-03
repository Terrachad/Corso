// What the ground looks like at a point: the top-most painted triangle of the city's ground mesh (it is painted
// in order, later triangles cover earlier ones). The road mask the car drives on is only the asphalt polygons;
// this also knows about stone streets, tram beds, water and parking, so street furniture, trees and props can
// be kept off anything that reads as roadway.
import type { GroundBuffers } from './build.worker';
import type { Raster } from './streetRules';

const CELL = 8;
/** surface ids that read as roadway: asphalt, water, porphyry setts / tram band, cobbles, slabs / tram bed */
const ROADLIKE = new Set([1, 4, 6, 7, 8]);
const PARKING = [0x8f, 0x8a, 0x82];

export class GroundMap {
  private cells = new Map<number, number[]>();
  constructor(private g: GroundBuffers) {
    const P = g.position, I = g.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const x0 = Math.min(P[a], P[b], P[c]), x1 = Math.max(P[a], P[b], P[c]);
      const z0 = Math.min(P[a + 2], P[b + 2], P[c + 2]), z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]);
      // the base slab and other huge triangles are background: a point no other triangle covers is 'ground'
      if (x1 - x0 > 400 || z1 - z0 > 400) continue;
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const k = (i + 30000) * 60000 + (j + 30000);
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(t);
        }
      }
    }
  }

  /** index of the top triangle at (x, z), or -1 */
  top(x: number, z: number) {
    const list = this.cells.get((Math.floor(x / CELL) + 30000) * 60000 + (Math.floor(z / CELL) + 30000));
    if (!list) return -1;
    const P = this.g.position, I = this.g.index;
    for (let n = list.length - 1; n >= 0; n--) {
      const t = list[n];
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const d1 = (x - P[b]) * (P[a + 2] - P[b + 2]) - (P[a] - P[b]) * (z - P[b + 2]);
      const d2 = (x - P[c]) * (P[b + 2] - P[c + 2]) - (P[b] - P[c]) * (z - P[c + 2]);
      const d3 = (x - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (z - P[a + 2]);
      const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(neg && pos)) return t;
    }
    return -1;
  }

  surfAt(x: number, z: number) {
    const t = this.top(x, z);
    return t < 0 ? 0 : this.g.surf[this.g.index[t]];
  }

  /** true where the ground reads as roadway (asphalt, stone street, tram bed, parking) or water */
  roadLike(x: number, z: number) {
    const t = this.top(x, z);
    if (t < 0) return false;
    const v = this.g.index[t];
    const s = this.g.surf[v];
    if (ROADLIKE.has(s)) return true;
    const C = this.g.color;
    if (s === 3 && C[v * 3] === PARKING[0] && C[v * 3 + 1] === PARKING[1] && C[v * 3 + 2] === PARKING[2]) return true;
    // dark paint with no surface of its own (rail grooves) is part of a track
    return s === 0 && C[v * 3] < 0x40 && C[v * 3 + 1] < 0x40;
  }

  /** a raster for the placement rules: the drive mask, plus everything that looks like road */
  raster(drive: Raster): Raster {
    return { isRoad: (x, y) => drive.isRoad(x, y) || this.roadLike(x, y) };
  }
}
