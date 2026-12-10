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
/** cells to a tile's side, as a shift (32), and what masks a cell within its tile */
const TILE = 5, SIDE_1 = (1 << TILE) - 1, AREA = 1 << (2 * TILE);

export class GroundMap {
  // (the triangles under each 8 m cell, in painting order, in typed arrays: the cells are grouped in tiles of 32 x 32,
  // a tile is given its counts only where a triangle lies; a cell's triangles are the run `tris[start[s]..start[s + 1]]`.
  // The lists are the ones a map of arrays held, built in passes over the mesh without an array per cell)
  private tileOf: Int32Array;
  private ti0 = 0;
  private tj0 = 0;
  private tw = 0;
  private th = 0;
  private start: Uint32Array;
  private tris: Uint32Array;
  constructor(private g: GroundBuffers) {
    const P = g.position, I = g.index, nt = I.length / 3;
    // each triangle's cells (i0, i1, j0, j1), none for the base slab and other huge triangles: background, a point
    // no other triangle covers is 'ground'
    const r = new Int32Array(nt * 4);
    let ti0 = 1 << 30, ti1 = -(1 << 30), tj0 = 1 << 30, tj1 = -(1 << 30);
    for (let k = 0; k < nt; k++) {
      const a = I[k * 3] * 3, b = I[k * 3 + 1] * 3, c = I[k * 3 + 2] * 3;
      const x0 = Math.min(P[a], P[b], P[c]), x1 = Math.max(P[a], P[b], P[c]);
      const z0 = Math.min(P[a + 2], P[b + 2], P[c + 2]), z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]);
      if (x1 - x0 > 400 || z1 - z0 > 400) { r[k * 4] = 1; r[k * 4 + 1] = 0; continue; }
      const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL), j0 = Math.floor(z0 / CELL), j1 = Math.floor(z1 / CELL);
      r[k * 4] = i0; r[k * 4 + 1] = i1; r[k * 4 + 2] = j0; r[k * 4 + 3] = j1;
      if (i0 >> TILE < ti0) ti0 = i0 >> TILE;
      if (i1 >> TILE > ti1) ti1 = i1 >> TILE;
      if (j0 >> TILE < tj0) tj0 = j0 >> TILE;
      if (j1 >> TILE > tj1) tj1 = j1 >> TILE;
    }
    const tw = Math.max(0, ti1 - ti0 + 1), th = Math.max(0, tj1 - tj0 + 1);
    const tileOf = new Int32Array(tw * th).fill(-1);
    let tiles = 0;
    for (let k = 0; k < nt; k++) {
      for (let ti = r[k * 4] >> TILE; ti <= r[k * 4 + 1] >> TILE; ti++) {
        for (let tj = r[k * 4 + 2] >> TILE; tj <= r[k * 4 + 3] >> TILE; tj++) {
          const q = (ti - ti0) * th + (tj - tj0);
          if (tileOf[q] < 0) tileOf[q] = tiles++;
        }
      }
    }
    // counts, then where each cell's run begins, then the runs, each in the order the triangles are painted
    const start = new Uint32Array(tiles * AREA + 1);
    // (a cell's place: its tile's counts, then its row and column within the tile)
    for (let k = 0; k < nt; k++) {
      const i1 = r[k * 4 + 1], j0 = r[k * 4 + 2], j1 = r[k * 4 + 3];
      for (let i = r[k * 4]; i <= i1; i++) {
        const row = ((i >> TILE) - ti0) * th - tj0, ci = ((i & SIDE_1) << TILE) + 1;
        for (let j = j0; j <= j1; j++) start[tileOf[row + (j >> TILE)] * AREA + ci + (j & SIDE_1)]++;
      }
    }
    for (let s = 1; s < start.length; s++) start[s] += start[s - 1];
    const fill = start.slice(), tris = new Uint32Array(start[start.length - 1]);
    for (let k = 0; k < nt; k++) {
      const i1 = r[k * 4 + 1], j0 = r[k * 4 + 2], j1 = r[k * 4 + 3], t = k * 3;
      for (let i = r[k * 4]; i <= i1; i++) {
        const row = ((i >> TILE) - ti0) * th - tj0, ci = (i & SIDE_1) << TILE;
        for (let j = j0; j <= j1; j++) tris[fill[tileOf[row + (j >> TILE)] * AREA + ci + (j & SIDE_1)]++] = t;
      }
    }
    this.tileOf = tileOf; this.ti0 = ti0; this.tj0 = tj0; this.tw = tw; this.th = th; this.start = start; this.tris = tris;
  }

  /** the cell at column i, row j (an index into `start`), or -1 if no triangle lies in its tile */
  private cell(i: number, j: number) {
    const ti = (i >> TILE) - this.ti0, tj = (j >> TILE) - this.tj0;
    if (ti < 0 || tj < 0 || ti >= this.tw || tj >= this.th) return -1;
    const tile = this.tileOf[ti * this.th + tj];
    return tile < 0 ? -1 : tile * AREA + (((i & SIDE_1) << TILE) | (j & SIDE_1));
  }

  /** index of the top triangle at (x, z), or -1 */
  top(x: number, z: number) {
    const s = this.cell(Math.floor(x / CELL), Math.floor(z / CELL));
    if (s < 0) return -1;
    const P = this.g.position, I = this.g.index, T = this.tris;
    for (let n = this.start[s + 1] - 1; n >= this.start[s]; n--) {
      const t = T[n];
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
