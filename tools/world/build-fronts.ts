// Works out which business opens from which building of a map and writes it beside the map
// (public/data/fronts.json, src/city/shopfronts.ts): per business on the ground floor its building, where the map
// has it, the kind of front it gets and the word over it.
//
//   node node_modules/tsx/dist/cli.mjs tools/world/build-fronts.ts
//     MAP_FILE=<city file>   another map (default public/data/milano.json); the file is written beside it
//
// Source: the businesses mapped in and beside the buildings (data-raw/uses.json, tools/fetch-uses.mjs). A point is
// the building it lies in, or the nearest building within 6 m of it (a shop is often mapped at its door, on the
// pavement). What lies on another floor (OSM's `level` without a 0), and what lies in a roof on posts, is left out.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { usesKey } from '../../src/city/facadeTypes';
import { FRONT_KINDS, FRONT_SIGNS, FRONT_STRIDE, frontOf, onGround, type FrontsFile } from '../../src/city/shopfronts';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
const usesRaw = JSON.parse(readFileSync('data-raw/uses.json', 'utf8')) as { fetched?: string; uses: { id: string; lat: number; lon: number; tags: Record<string, string> }[] };

// ---- the map's projection (tools/build-map.mjs): decimetres east and south of the origin
const LAT0 = 45.47, LON0 = 9.19, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat: number, lon: number): [number, number] => [(lon - LON0) * K * COS0 * R * 10, -(lat - LAT0) * K * R * 10];

type Ring = number[]; // x, y, x, y ... (dm)
const inRing = (r: Ring, x: number, y: number) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
};
const edgeDist = (r: Ring, x: number, y: number) => {
  let best = 1e9;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j], ay = r[j + 1], dx = r[i] - ax, dy = r[i + 1] - ay, L = dx * dx + dy * dy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
};
const ringArea = (r: Ring) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };

// ---- the map's buildings that stand on the ground (a raised part, a roof on posts, a station's hall opens on no pavement)
interface House { bi: number; ring: Ring; area: number }
const houses: House[] = [];
{
  const B = f.buildings;
  let bi = 0;
  for (let i = 0; i < B.rings.length; ) {
    const start = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2];
    const kind = B.kind[bi] & 7;
    if (B.minHeight[bi] === 0 && kind !== 5 && kind !== 2 && kind !== 1) houses.push({ bi, ring: B.coords.slice(start * 2, (start + len) * 2), area: 0 });
    i += 3 + hc; bi++;
  }
  for (const h of houses) h.area = ringArea(h.ring);
}
const CELL = 500; // dm
const grid = new Map<number, House[]>();
const cellKey = (x: number, y: number) => Math.floor(x / CELL) * 100003 + Math.floor(y / CELL);
for (const h of houses) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < h.ring.length; i += 2) { x0 = Math.min(x0, h.ring[i]); x1 = Math.max(x1, h.ring[i]); y0 = Math.min(y0, h.ring[i + 1]); y1 = Math.max(y1, h.ring[i + 1]); }
  for (let gx = Math.floor(x0 / CELL) - 1; gx <= Math.floor(x1 / CELL) + 1; gx++) for (let gy = Math.floor(y0 / CELL) - 1; gy <= Math.floor(y1 / CELL) + 1; gy++) {
    const k = gx * 100003 + gy;
    let a = grid.get(k); if (!a) grid.set(k, (a = []));
    a.push(h);
  }
}
/** the house a point lies in (the smallest that holds it), or the nearest within `reach` dm of its wall */
function houseAt(x: number, y: number, reach: number): House | null {
  const near = grid.get(cellKey(x, y)) ?? [];
  let best: House | null = null, bestA = 1e18;
  for (const h of near) if (inRing(h.ring, x, y) && h.area < bestA) { best = h; bestA = h.area; }
  if (best) return best;
  let d = reach;
  for (const h of near) { const e = edgeDist(h.ring, x, y); if (e < d) { d = e; best = h; } }
  return best;
}

const out: number[] = [];
const census = new Array(FRONT_KINDS.length).fill(0), words: Record<string, number> = {};
let upper = 0, none = 0, n = 0;
for (const u of usesRaw.uses) {
  const t = u.tags;
  const fr = frontOf(t, n++);
  if (!fr) continue;
  if (!onGround(t)) { upper++; continue; }
  const [x, y] = project(u.lat, u.lon);
  const h = houseAt(x, y, 60);
  if (!h) { none++; continue; }
  out.push(h.bi, Math.round(x), Math.round(y), fr.kind, fr.sign);
  census[fr.kind]++;
  const w = `${FRONT_KINDS[fr.kind]} ${FRONT_SIGNS[FRONT_KINDS[fr.kind]][fr.sign]}`;
  words[w] = (words[w] ?? 0) + 1;
}
const result: FrontsFile = { key: usesKey(f), source: `OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0), fetched ${usesRaw.fetched ?? '?'}`, kinds: [...FRONT_KINDS], fronts: out };
const dest = join(dirname(file), 'fronts.json');
writeFileSync(dest, JSON.stringify(result));
const total = out.length / FRONT_STRIDE;
console.log(`${dest}: ${total} businesses on the ground floor matched to a building (${upper} on other floors, ${none} with no building within 6 m)`);
for (let k = 0; k < FRONT_KINDS.length; k++) console.log(`  ${FRONT_KINDS[k].padEnd(11)} ${String(census[k]).padStart(5)}  ${((100 * census[k]) / total).toFixed(1)}%`);
for (const [w, c] of Object.entries(words).sort((a, b) => b[1] - a[1])) console.log(`    ${w.padEnd(30)} ${c}`);
