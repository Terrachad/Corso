// A flat layer's triangles split into square tiles, in the worker, as the page used to split them at the start (the
// ground in src/render/city.ts, its skirts, and `tiled` in src/render/cityNext.ts for pavements, kerbs, gutters and
// the road layer). The page then makes a mesh a tile from these runs instead of building a list a tile itself.
// The order is the page's: tiles in the order a triangle first reaches them, triangles in their order in the layer.
import type { CityBuild } from './build.worker';

export interface Tiles {
  /** the tile's side (m) */
  size: number;
  /** the first triangle split (an offset into the index): those before it are not tiled */
  from: number;
  /** each tile's column and row */
  keys: Int32Array;
  /** where each tile's run of indices begins in `index` (one more entry than tiles) */
  start: Uint32Array;
  index: Uint32Array;
  /** each tile's bounds from its own vertices (min x, y, z, max x, y, z), or null */
  box: Float64Array | null;
}

/** an id for the tile at column i, row j, for the map from tiles to their place */
const id = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Each triangle to the tile of its centre (by the mean of its corners). `boxes`: each tile's bounds too. */
export function byCentroid(P: Float32Array, I: Uint32Array, size: number, boxes: boolean): Tiles {
  const place = new Map<number, number>(), keys: number[] = [], count: number[] = [];
  const nt = I.length / 3, at = new Int32Array(nt);
  for (let k = 0; k < nt; k++) {
    const a = I[k * 3] * 3, b = I[k * 3 + 1] * 3, c = I[k * 3 + 2] * 3;
    const i = Math.floor((P[a] + P[b] + P[c]) / 3 / size), j = Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) / 3 / size);
    let n = place.get(id(i, j));
    if (n === undefined) { n = count.length; place.set(id(i, j), n); keys.push(i, j); count.push(0); }
    at[k] = n;
    count[n]++;
  }
  const start = new Uint32Array(count.length + 1);
  for (let n = 0; n < count.length; n++) start[n + 1] = start[n] + count[n] * 3;
  const fill = start.slice(0, count.length), index = new Uint32Array(I.length);
  for (let k = 0; k < nt; k++) {
    const o = fill[at[k]];
    index[o] = I[k * 3]; index[o + 1] = I[k * 3 + 1]; index[o + 2] = I[k * 3 + 2];
    fill[at[k]] = o + 3;
  }
  return { size, from: 0, keys: Int32Array.from(keys), start, index, box: boxes ? boundsOf(P, start, index) : null };
}

/**
 * Each triangle, from triangle `from` on, to every tile its bounds touch (the ground: the shader clips a tile to its
 * own square, so a triangle across an edge is drawn in each).
 */
export function byOverlap(P: Float32Array, I: Uint32Array, size: number, from: number, limit?: readonly [number, number, number, number]): Tiles {
  const place = new Map<number, number>(), keys: number[] = [], count: number[] = [];
  const nt = I.length / 3, k0 = from / 3;
  const range = new Int32Array(nt * 4);
  for (let k = k0; k < nt; k++) {
    const a = I[k * 3] * 3, b = I[k * 3 + 1] * 3, c = I[k * 3 + 2] * 3;
    let x0 = Math.floor(Math.min(P[a], P[b], P[c]) / size), x1 = Math.floor(Math.max(P[a], P[b], P[c]) / size);
    let z0 = Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) / size), z1 = Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) / size);
    // (`limit`, the map's tiles: what lies past them is the edge tile's, one tile however far it reaches)
    if (limit) { x0 = Math.min(limit[2], Math.max(limit[0], x0)); x1 = Math.min(limit[2], Math.max(limit[0], x1)); z0 = Math.min(limit[3], Math.max(limit[1], z0)); z1 = Math.min(limit[3], Math.max(limit[1], z1)); }
    range[k * 4] = x0; range[k * 4 + 1] = x1; range[k * 4 + 2] = z0; range[k * 4 + 3] = z1;
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      let n = place.get(id(i, j));
      if (n === undefined) { n = count.length; place.set(id(i, j), n); keys.push(i, j); count.push(0); }
      count[n]++;
    }
  }
  const start = new Uint32Array(count.length + 1);
  for (let n = 0; n < count.length; n++) start[n + 1] = start[n] + count[n] * 3;
  const fill = start.slice(0, count.length), index = new Uint32Array(start[count.length]);
  for (let k = k0; k < nt; k++) {
    for (let i = range[k * 4]; i <= range[k * 4 + 1]; i++) for (let j = range[k * 4 + 2]; j <= range[k * 4 + 3]; j++) {
      const n = place.get(id(i, j))!, o = fill[n];
      index[o] = I[k * 3]; index[o + 1] = I[k * 3 + 1]; index[o + 2] = I[k * 3 + 2];
      fill[n] = o + 3;
    }
  }
  return { size, from, keys: Int32Array.from(keys), start, index, box: null };
}

/** each tile's bounds from the vertices its indices name, as a box grown point by point would hold them */
function boundsOf(P: Float32Array, start: Uint32Array, index: Uint32Array) {
  const n = start.length - 1, box = new Float64Array(n * 6);
  for (let t = 0; t < n; t++) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let q = start[t]; q < start[t + 1]; q++) {
      const v = index[q] * 3, x = P[v], y = P[v + 1], z = P[v + 2];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
    }
    box.set([x0, y0, z0, x1, y1, z1], t * 6);
  }
  return box;
}

/** the ground's leading triangles, kilometres wide (the base slab under everything): not tiled, one mesh of their own */
export function slabEnd(P: Float32Array, I: Uint32Array) {
  let lead = 0;
  for (; lead < I.length; lead += 3) {
    const a = I[lead] * 3, b = I[lead + 1] * 3, c = I[lead + 2] * 3;
    if (Math.max(P[a], P[b], P[c]) - Math.min(P[a], P[b], P[c]) < 2000 && Math.max(P[a + 2], P[b + 2], P[c + 2]) - Math.min(P[a + 2], P[b + 2], P[c + 2]) < 2000) break;
  }
  return lead;
}

// ---- the page: the tiles the workers sent, found by the index they split
const sent = new WeakMap<Uint32Array, Tiles>();
/** keeps `tiles` as the split of `index` */
export function keepTiles(index: Uint32Array | undefined, tiles: Tiles | undefined) { if (index && tiles) sent.set(index, tiles); }
/** the worker's split of `index` into tiles of `size` from triangle `from`, if it sent one */
export function tilesFor(index: Uint32Array, size: number, from = 0): Tiles | undefined {
  const t = sent.get(index);
  return t && t.size === size && t.from === from ? t : undefined;
}
/** a tile's run of indices */
export const runOf = (t: Tiles, n: number) => t.index.subarray(t.start[n], t.start[n + 1]);

/** keeps every split a build carries, by the index each split */
export function keepBuildTiles(build: CityBuild) {
  const T = build.tiles;
  if (!T) return;
  keepTiles(build.ground.index, T.ground);
  keepTiles(build.skirt.index, T.skirt);
  keepTiles(build.roadMarks?.strip.index, T.strip);
  keepTiles(build.roadMarks?.paint.index, T.paint);
  for (const name of ['pave', 'kerb', 'bed', 'bedDepth', 'bedApron', 'gutter'] as const) keepTiles(build.pavement?.[name]?.index, T[name]);
}
