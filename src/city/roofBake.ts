// The ridged roofs, worked out once for a map and kept in a file beside it (public/data/roofs.bin, written by
// tools/world/bake-roofs.ts, not tracked): the page's worker takes them from it where its key is this map's and this
// roof builder's, and works out any roof it does not find. Without the file every roof is worked out in the page,
// which costs its build some seconds.
//
// The file, in little-endian words: 'CORF', the key, the count of roofs; then for each roof its building's index, the
// counts of triangles, walls and ridges, its highest rise (cm), whether it has gables, its pitch (in 1/10000) and its level top (in 1/100 m2), each a 32-bit integer
// (triangles -1: the house keeps a flat roof); then its numbers as 16-bit integers, in centimetres from the roof's
// own origin (normals in 1/16384), padded to a whole word.
import type { CityFile } from './data';
import type { HipRoof } from './roofs';
import { USE_STRIDE } from './facadeTypes';

/** raised by hand whenever the roofs' rules change (src/city/roofs.ts, the roof's part of buildingsNext.ts) */
export const ROOF_REV = 5;
const MAGIC = 0x46524f43;

/** the key of a map's roofs: its buildings as the roofs read them (what each is used for with them, where the uses
 *  are attached: a type decides between tiles and a flat top), the roofs' own measures and their revision */
export function roofKey(f: CityFile, measures: number[]): number {
  // (a city file put together from the map's tiles carries the whole map's keys, by the uses attached to it:
  // src/city/mapTiles.ts, tools/world/split-map.ts)
  const whole = (f as CityFile & { keys?: { roofs: Record<string, number> }; usesName?: string });
  if (whole.keys) return whole.keys.roofs[f.buildings.use ? whole.usesName ?? 'uses.json' : 'none'] ?? 0;
  let h = 0x811c9dc5;
  const B = f.buildings;
  // (the types alone: the shops' share and the measured look change no roof)
  const types = B.use ? B.use.filter((_v, i) => i % USE_STRIDE === 0) : [];
  for (const a of [B.coords, B.rings, B.height, B.minHeight, B.kind, types, measures.map((v) => Math.round(v * 1000)), [ROOF_REV]]) {
    for (let i = 0; i < a.length; i++) { h ^= a[i] & 0xffff; h = Math.imul(h, 0x01000193); h ^= (a[i] >> 16) & 0xffff; h = Math.imul(h, 0x01000193); }
  }
  return h >>> 0;
}

/** null where a number does not fit (a roof further than 327 m across: it is then worked out in the page) */
function words(r: HipRoof): Int16Array | null {
  const out = new Int16Array(r.tri.length + r.walls.length + r.ridges.length);
  let n = 0, fits = true;
  const cm = (v: number) => { const q = Math.round(v * 100); if (q < -32768 || q > 32767) fits = false; out[n++] = q; };
  const unit = (v: number) => { out[n++] = Math.round(v * 16384); };
  for (const v of r.tri) cm(v);
  for (let k = 0; k < r.walls.length; k += 8) { for (let i = 0; i < 6; i++) cm(r.walls[k + i]); unit(r.walls[k + 6]); unit(r.walls[k + 7]); }
  for (let k = 0; k < r.ridges.length; k += 9) { for (let i = 0; i < 6; i++) cm(r.ridges[k + i]); for (let i = 6; i < 9; i++) unit(r.ridges[k + i]); }
  return fits ? out : null;
}

export function packRoofs(key: number, roofs: Map<number, HipRoof | null>): ArrayBuffer {
  const parts: { head: number[]; w: Int16Array | null }[] = [];
  let bytes = 12;
  for (const [bi, r] of roofs) {
    const w = r ? words(r) : null;
    if (r && !w) continue;
    parts.push({ head: r ? [bi, r.tri.length / 9, r.walls.length / 8, r.ridges.length / 9, Math.round(r.top * 100), r.gabled ? 1 : 0, Math.round(r.pitch * 10000), Math.round(r.terrace * 100)] : [bi, -1, 0, 0, 0, 0, 0, 0], w });
    bytes += 32 + (w ? Math.ceil(w.length / 2) * 4 : 0);
  }
  const buf = new ArrayBuffer(bytes), d = new DataView(buf);
  d.setUint32(0, MAGIC, true); d.setUint32(4, key, true); d.setUint32(8, parts.length, true);
  let at = 12;
  for (const p of parts) {
    for (const v of p.head) { d.setInt32(at, v, true); at += 4; }
    if (p.w) { new Int16Array(buf, at, p.w.length).set(p.w); at += Math.ceil(p.w.length / 2) * 4; }
  }
  return buf;
}

/** the roofs of a file, by building (null: that house keeps a flat roof); null where the file is not this key's */
export function unpackRoofs(buf: ArrayBuffer, key: number): Map<number, HipRoof | null> | null {
  if (buf.byteLength < 12) return null;
  const d = new DataView(buf);
  if (d.getUint32(0, true) !== MAGIC || d.getUint32(4, true) !== key) return null;
  const out = new Map<number, HipRoof | null>();
  let at = 12;
  for (let i = 0, n = d.getUint32(8, true); i < n; i++) {
    const bi = d.getInt32(at, true), nt = d.getInt32(at + 4, true), nw = d.getInt32(at + 8, true), nr = d.getInt32(at + 12, true), top = d.getInt32(at + 16, true) / 100, gabled = d.getInt32(at + 20, true) === 1, pitch = d.getInt32(at + 24, true) / 10000, terrace = d.getInt32(at + 28, true) / 100;
    at += 32;
    if (nt < 0) { out.set(bi, null); continue; }
    const len = nt * 9 + nw * 8 + nr * 9, w = new Int16Array(buf, at, len);
    at += Math.ceil(len / 2) * 4;
    const tri: number[] = new Array(nt * 9), walls: number[] = new Array(nw * 8), ridges: number[] = new Array(nr * 9);
    let k = 0;
    for (let q = 0; q < tri.length; q++) tri[q] = w[k++] / 100;
    for (let q = 0; q < walls.length; q++) walls[q] = q % 8 < 6 ? w[k++] / 100 : w[k++] / 16384;
    for (let q = 0; q < ridges.length; q++) ridges[q] = q % 9 < 6 ? w[k++] / 100 : w[k++] / 16384;
    out.set(bi, { tri, walls, ridges, top, gabled, planes: [], pitch, terrace });
  }
  return out;
}
