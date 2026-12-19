// A tile's share of a build made from the tile and the ground round it (./mapTiles.ts): only what falls in the tile is
// kept, so the tiles' builds put together are the whole city's, each part once. Runs in the build worker.
import type { Tiles } from './tiles';

/** a box in metres: x0, z0, x1, z1 */
export type BoxM = [number, number, number, number];
const inBox = (b: BoxM, x: number, z: number) => x >= b[0] && x < b[2] && z >= b[1] && z < b[3];

/**
 * A mesh's triangles of one tile (column i, row j of `tiles`), with the vertices they use and nothing else; `lead`
 * triangles before the split (the ground's base slab) kept in front when asked. Every per-vertex array of the mesh
 * is cut alike (its item size read from its length against the positions'). The new mesh carries its own split: the
 * one tile, from after the lead.
 */
export function cutMesh<M extends { position: Float32Array; index: Uint32Array }>(mesh: M, tiles: Tiles, mine: (i: number, j: number) => boolean, keepLead: boolean): { mesh: M; tiles: Tiles } {
  const nv = mesh.position.length / 3;
  // (the tile's own split tiles: one, or at the map's edge also those past it, in their order)
  const ns: number[] = [];
  for (let t = 0; t < tiles.keys.length / 2; t++) if (mine(tiles.keys[t * 2], tiles.keys[t * 2 + 1])) ns.push(t);
  const lead = keepLead ? mesh.index.subarray(0, tiles.from) : new Uint32Array(0);
  const parts = ns.map((n) => tiles.index.subarray(tiles.start[n], tiles.start[n + 1]));
  const run = new Uint32Array(parts.reduce((a, p) => a + p.length, 0));
  { let o = 0; for (const p of parts) { run.set(p, o); o += p.length; } }
  const map = new Int32Array(nv).fill(-1);
  let used = 0;
  const index = new Uint32Array(lead.length + run.length);
  let o = 0;
  for (const src of [lead, run]) for (let k = 0; k < src.length; k++) {
    const v = src[k];
    if (map[v] < 0) map[v] = used++;
    index[o++] = map[v];
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(mesh)) {
    if (key === 'index') continue;
    if (!ArrayBuffer.isView(val) || (val as unknown as ArrayLike<number>).length % nv !== 0) { out[key] = val; continue; }
    const a = val as unknown as Float32Array, size = a.length / nv;
    const b = new (a.constructor as Float32ArrayConstructor)(used * size);
    for (let v = 0; v < nv; v++) { const m = map[v]; if (m >= 0) for (let c = 0; c < size; c++) b[m * size + c] = a[v * size + c]; }
    out[key] = b;
  }
  out.index = index;
  const cut = out as M;
  const box = tiles.box ? Float64Array.from(ns.flatMap((n) => Array.from(tiles.box!.subarray(n * 6, n * 6 + 6)))) : null;
  const start = new Uint32Array(ns.length + 1);
  ns.forEach((_n, q) => { start[q + 1] = start[q] + parts[q].length; });
  return {
    mesh: cut,
    tiles: { size: tiles.size, from: lead.length, keys: Int32Array.from(ns.flatMap((n) => [tiles.keys[n * 2], tiles.keys[n * 2 + 1]])), start, index: index.subarray(lead.length), box },
  };
}

/** the records of `stride` numbers whose point (at `x`, `z` within the record) lies in the box */
export function cutPoints(a: Float32Array, stride: number, box: BoxM, x = 0, z = 1): Float32Array {
  const out: number[] = [];
  for (let k = 0; k + stride <= a.length; k += stride) if (inBox(box, a[k + x], a[k + z])) for (let c = 0; c < stride; c++) out.push(a[k + c]);
  return Float32Array.from(out);
}
/** the segments (ax, az, bx, bz first in a record of `stride`) whose middle lies in the box */
export function cutSegments(a: Float32Array, stride: number, box: BoxM): Float32Array {
  const out: number[] = [];
  for (let k = 0; k + stride <= a.length; k += stride) if (inBox(box, (a[k] + a[k + 2]) / 2, (a[k + 1] + a[k + 3]) / 2)) for (let c = 0; c < stride; c++) out.push(a[k + c]);
  return Float32Array.from(out);
}
/** the passages' rooms ([height, n, x0, z0, ...] each) whose first corner lies in the box */
export function cutRooms(a: Float32Array, box: BoxM): Float32Array {
  const out: number[] = [];
  for (let k = 0; k + 1 < a.length; ) {
    const n = a[k + 1], len = 2 + n * 2;
    if (n > 0 && inBox(box, a[k + 2], a[k + 3])) for (let c = 0; c < len; c++) out.push(a[k + c]);
    k += len;
  }
  return Float32Array.from(out);
}
export { inBox };
