// The street's shared pieces (the pool's lamps, shutters, balconies, bollards...), sorted off the page
// (./pieceField.ts is the page's side). The worker holds every tile's copies, sorted into cells of CELL m; asked with
// the eye, where it looks and where the car stands, it picks the copies each piece draws, split by distance into
// near, mid and far, and sends them back as one buffer of matrices the page only uploads.
//
// A copy is left out past its piece's distance, well behind the eye, and behind the house fronts: the horizon
// (./horizon.ts, as the page's view takes it) is taken at the eye, and a cell is left out when not even its tallest
// copy rises into sight. Not within KEEP m of the eye, nor where a piece's near copies throw shadows (a shadow can fall
// from behind a corner into the street): only the copies further off, which cast none, are left out by sight.
import { Horizon } from './horizon';
import { TILE_M } from '../city/mapTiles';

/** the cells a tile's copies are sorted into (m) */
const CELL = 25;
const SIDE = Math.round(TILE_M / CELL);
/** within this of the eye nothing is left out by sight (m) */
const KEEP = 40;
/** the heights a cell is tested at (m): a cell is tested at the first that its tallest copy stands under */
const TOPS = [2.5, 6, 12, 24, 60];
/** the eye is taken this much higher than it stands (m), and asked again when it has risen or fallen this much */
const RISE = 0.4;
/** the corridor the cutaway keeps open to the car is taken this much longer and wider (m): the car moves on too */
const PAD = 2.5;

interface Model { near: number; mid: number; far: number; shadows: boolean; height: number; lods: number }
/** a tile's copies of one piece: cell c's are from start[c] to start[c + 1]; cls[c]: the TOPS class of its tallest */
interface TileCopies { i: number; j: number; mats: Float32Array; pos: Float32Array; start: Int32Array; cls: Uint8Array }
export interface Ask { id: number; x: number; y: number; z: number; lx: number; lz: number; cut: { x: number; y: number; z: number } | null; sight: boolean; move: number }

let models: Model[] = [];
let tiles: Map<string, TileCopies>[] = [];
const horizon = new Horizon(new Float32Array(0));
let walls = 0;
let next: Ask | null = null, asked = false;
const later = () => { if (asked) return; asked = true; setTimeout(() => { asked = false; work(); }, 0); };

self.onmessage = (e: MessageEvent) => {
  const d = e.data;
  if (d.models) { models = d.models; tiles = models.map(() => new Map()); }
  if (d.walls) { horizon.addWalls(d.walls as Float32Array); walls += (d.walls as Float32Array).length / 5; }
  if (d.tile) addTile(d.tile.k, d.tile.i, d.tile.j, d.tile.copies);
  if (d.drop) for (const t of tiles) t.delete(`${d.drop.i},${d.drop.j}`);
  if (d.ask) { next = d.ask; later(); }
};

function addTile(k: number, i: number, j: number, copies: Float32Array) {
  const n = copies.length / 5, mats = new Float32Array(n * 16), pos = new Float32Array(n * 2), h = models[k].height;
  const cellOf = (c: number) => {
    const a = Math.min(SIDE - 1, Math.max(0, Math.floor((copies[c * 5] - i * TILE_M) / CELL)));
    const b = Math.min(SIDE - 1, Math.max(0, Math.floor((copies[c * 5 + 1] - j * TILE_M) / CELL)));
    return a + b * SIDE;
  };
  const start = new Int32Array(SIDE * SIDE + 1), cells = new Int32Array(n), tall = new Float32Array(SIDE * SIDE);
  for (let c = 0; c < n; c++) { cells[c] = cellOf(c); start[cells[c] + 1]++; tall[cells[c]] = Math.max(tall[cells[c]], copies[c * 5 + 2] + h * copies[c * 5 + 4]); }
  for (let c = 0; c < SIDE * SIDE; c++) start[c + 1] += start[c];
  const at = start.slice(0, SIDE * SIDE);
  for (let c = 0; c < n; c++) {
    const x = copies[c * 5], z = copies[c * 5 + 1], y = copies[c * 5 + 2], turn = copies[c * 5 + 3], s = copies[c * 5 + 4];
    // (turned about the vertical, scaled, moved: the matrix three.js composes for the same, column by column)
    const co = Math.cos(turn) * s, si = Math.sin(turn) * s, w = at[cells[c]]++ * 16;
    mats[w] = co; mats[w + 2] = -si; mats[w + 5] = s; mats[w + 8] = si; mats[w + 10] = co;
    mats[w + 12] = x; mats[w + 13] = y; mats[w + 14] = z; mats[w + 15] = 1;
    pos[(w / 16) * 2] = x; pos[(w / 16) * 2 + 1] = z;
  }
  const cls = new Uint8Array(SIDE * SIDE);
  for (let c = 0; c < SIDE * SIDE; c++) { let q = 0; while (q < TOPS.length && tall[c] > TOPS[q]) q++; cls[c] = q; }
  tiles[k].set(`${i},${j}`, { i, j, mats, pos, start, cls });
}

/** what each cell is known to show this take: per cell, the lowest class known in sight and the highest known hidden */
const known = new Map<number, number>();
function inSight(bx: number, bz: number, cls: number) {
  // (taller than every test height: in sight)
  if (cls >= TOPS.length) return true;
  const key = (Math.round(bx / CELL) + 32768) * 65536 + Math.round(bz / CELL) + 32768;
  const k = known.get(key) ?? (TOPS.length << 4);
  const from = k >> 4, upTo = (k & 15) - 1;
  if (cls >= from) return true;
  if (cls <= upTo) return false;
  const seen = horizon.box(bx, bz, bx + CELL, bz + CELL, TOPS[cls]);
  known.set(key, seen ? (cls << 4) | (upTo + 1) : (from << 4) | (cls + 1));
  return seen;
}

/** per piece and level, the copies picked (grown as needed, kept between asks) */
let out: Float32Array[] = [];
function work() {
  const a = next;
  if (!a || !models.length) return;
  next = null;
  const t0 = performance.now();
  const sight = a.sight && walls > 0;
  if (sight) { horizon.move = a.move; horizon.update({ x: a.x, y: a.y + RISE, z: a.z }, a.cut, true, true, PAD); known.clear(); }
  const x = a.x, z = a.z, look = a.lx !== 0 || a.lz !== 0, lx = a.lx, lz = a.lz;
  const counts = new Int32Array(models.length * 3);
  let hidden = 0;
  if (out.length !== models.length * 3) out = Array.from({ length: models.length * 3 }, () => new Float32Array(16 * 64));
  models.forEach((m, k) => {
    const f2 = m.far * m.far, n2 = m.near * m.near, m2 = m.mid * m.mid, bands = [m.near, m.mid, m.far], top = m.lods - 1;
    // (where sight may leave a cell out: past KEEP, and past where its near copies throw shadows)
    const free = Math.max(KEEP, m.shadows ? m.near : 0);
    const need = (l: number, add: number) => {
      const o = out[k * 3 + l], want = (counts[k * 3 + l] + add) * 16;
      if (want <= o.length) return o;
      const g = new Float32Array(Math.ceil(want * 1.5)); g.set(o.subarray(0, counts[k * 3 + l] * 16));
      return (out[k * 3 + l] = g);
    };
    for (const t of tiles[k].values()) {
      const dx0 = Math.max(t.i * TILE_M - x, 0, x - (t.i + 1) * TILE_M), dz0 = Math.max(t.j * TILE_M - z, 0, z - (t.j + 1) * TILE_M);
      if (dx0 * dx0 + dz0 * dz0 > f2) continue;
      // (a tile wholly behind the eye: its centre's direction against the heading, with the tile's half-diagonal)
      if (look) { const cx = (t.i + 0.5) * TILE_M - x, cz = (t.j + 0.5) * TILE_M - z, cd = Math.hypot(cx, cz); if (cd > TILE_M * 0.75 && (cx * lx + cz * lz) / cd < -0.2 - (TILE_M * 0.75) / cd) continue; }
      const P = t.pos, M = t.mats, S = t.start;
      for (let cell = 0; cell < SIDE * SIDE; cell++) {
        const c0 = S[cell], c1 = S[cell + 1];
        if (c0 === c1) continue;
        // (the cell's nearest and furthest points from the eye)
        const bx0 = t.i * TILE_M + (cell % SIDE) * CELL, bz0 = t.j * TILE_M + Math.floor(cell / SIDE) * CELL;
        const nx = Math.max(bx0 - x, 0, x - bx0 - CELL), nz = Math.max(bz0 - z, 0, z - bz0 - CELL);
        const lo = Math.hypot(nx, nz);
        if (lo > m.far) continue;
        // (a cell wholly behind the eye, past 40 m: left out)
        if (look && lo > 40) { const cx = bx0 + CELL / 2 - x, cz = bz0 + CELL / 2 - z, cd = Math.hypot(cx, cz); if ((cx * lx + cz * lz) / cd < -0.35 - CELL * 0.71 / cd) continue; }
        // (behind the house fronts up to its tallest copy)
        if (sight && lo > free && !inSight(bx0, bz0, t.cls[cell])) { hidden += c1 - c0; continue; }
        const fx = Math.max(Math.abs(bx0 - x), Math.abs(bx0 + CELL - x)), fz = Math.max(Math.abs(bz0 - z), Math.abs(bz0 + CELL - z));
        const hi = Math.hypot(fx, fz);
        // (wholly within one level: copied in one go)
        let whole = -1;
        for (let l = 0; l < 3; l++) if (hi < bands[l] && (l === 0 || lo >= bands[l - 1])) { whole = l; break; }
        if (whole >= 0) {
          const l = Math.min(top, whole), o = need(l, c1 - c0);
          o.set(M.subarray(c0 * 16, c1 * 16), counts[k * 3 + l] * 16);
          counts[k * 3 + l] += c1 - c0;
          continue;
        }
        for (let c = c0; c < c1; c++) {
          const dx = P[c * 2] - x, dz = P[c * 2 + 1] - z, d2 = dx * dx + dz * dz;
          if (d2 > f2) continue;
          // (well behind the eye: left out; within 40 m kept, for the shadows and the mirrors)
          if (look && d2 > 1600 && dx * lx + dz * lz < -0.35 * Math.sqrt(d2)) continue;
          const l = Math.min(top, d2 < n2 ? 0 : d2 < m2 ? 1 : 2), o = need(l, 1), w = counts[k * 3 + l] * 16, from = c * 16;
          for (let e = 0; e < 16; e++) o[w + e] = M[from + e];
          counts[k * 3 + l]++;
        }
      }
    }
  });
  let total = 0;
  for (let q = 0; q < counts.length; q++) total += counts[q];
  const mats = new Float32Array(total * 16);
  for (let q = 0, at = 0; q < counts.length; q++) { mats.set(out[q].subarray(0, counts[q] * 16), at); at += counts[q] * 16; }
  (self as unknown as Worker).postMessage({ id: a.id, x: a.x, y: a.y, z: a.z, sight, asked: a.sight, counts, mats, hidden, ms: performance.now() - t0 }, [counts.buffer, mats.buffer]);
  later();
}
