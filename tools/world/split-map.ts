// Cuts the city file (public/data/milano.json) into what the page loads first and what it loads as it needs it:
//   public/data/map/core.json         the simulation's whole map (the street graph, the asphalt, the furniture, the tram
//                                     lines), the names and landmarks, every building's measures without its outline,
//                                     the stations' sites, and the list of tiles
//   public/data/map/<i>_<j>.json      one 500 m tile each: the outlines of the buildings, the areas, the pavements, the
//                                     footways, the stone surfaces, the paths and the trees that touch it
// A feature that crosses a tile's edge is written in every tile it touches, under its index in the city file, so the
// page puts a feature together once whichever tile brings it (src/city/mapTiles.ts). The asphalt stays whole in the
// core: the simulation's world (routes, lanes, signals, parking) reads all of it from the first second.
// The page's build reads the keys of the uses and of the baked roofs from the core, worked out here over the whole map.
//   node node_modules/tsx/dist/cli.mjs tools/world/split-map.ts            (MAP_FILE=<city file> for another map)
//   node node_modules/tsx/dist/cli.mjs tools/world/split-map.ts --if-stale
// `npm run dev` and `npm run build` run it first with --if-stale.
import './pageEnv';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { usesKey, USE_STRIDE, type UsesFile } from '../../src/city/facadeTypes';
import { roofKey, ROOF_REV } from '../../src/city/roofBake';
import { ROOF_MEASURES } from '../../src/city/buildingsNext';
import { TILE_M, TILE_REV, tileOf, type CoreFile, type TileFile, type TileIndex } from '../../src/city/mapTiles';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const outDir = join(dirname(file), 'map');
const stamp = join(outDir, 'stamp.json');
const usesPath = join(dirname(file), 'uses.json');
const srcStat = (p: string) => (existsSync(p) ? `${statSync(p).size}:${Math.round(statSync(p).mtimeMs)}` : 'none');
const want = { rev: TILE_REV, roofs: ROOF_REV, map: srcStat(file), uses: srcStat(usesPath), baked: srcStat(join(dirname(file), 'roofs.bin')) };
if (process.argv.includes('--if-stale') && existsSync(stamp)) {
  try {
    const had = JSON.parse(readFileSync(stamp, 'utf8'));
    if (had.rev === want.rev && had.roofs === want.roofs && had.map === want.map && had.uses === want.uses && had.baked === want.baked) process.exit(0);
  } catch { /* written again */ }
}

const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
const t0 = Date.now();

// ------------------------------------------------------------------ the keys, over the whole map
// (as the worker attaches the uses, src/city/facadeTypes.ts attachUses, and keys the roofs, src/city/roofBake.ts)
const keys: CoreFile['keys'] = { uses: usesKey(f), roofs: {} };
keys.roofs.none = roofKey(f, ROOF_MEASURES);
if (existsSync(usesPath)) {
  const u = JSON.parse(readFileSync(usesPath, 'utf8')) as UsesFile;
  if (u.key === keys.uses && u.use.length === f.buildings.height.length * USE_STRIDE) {
    f.buildings.use = u.use;
    keys.roofs['uses.json'] = roofKey(f, ROOF_MEASURES);
    delete f.buildings.use;
  }
}

// ------------------------------------------------------------------ the tiles
type Bucket = TileFile;
const buckets = new Map<string, Bucket>();
const empty = (i: number, j: number): Bucket => ({ v: TILE_REV, i, j, buildings: { ids: [], coords: [], rings: [] }, areas: { ids: [], kind: [], coords: [], rings: [] }, sidewalk: { ids: [], coords: [], rings: [] }, footways: { ids: [], coords: [], rings: [] }, surfaces: { ids: [], kind: [], coords: [], rings: [] }, paths: { ids: [], data: [] }, trees: { ids: [], xy: [], scale: [] } });
const bucket = (i: number, j: number): Bucket => {
  const k = `${i}_${j}`;
  let b = buckets.get(k);
  if (!b) buckets.set(k, (b = empty(i, j)));
  return b;
};
/** what every tile's build reads whole (src/city/mapTiles.ts CoreFile.always) */
const always = empty(NaN, NaN);
const stationIds = new Set((f.buildings.stations ?? []).map((s) => s.b));
/** a feature wider than this (dm) is read whole by every build, from the core */
const WIDE = 10000;
// (the tiles are those of the map's own box: a feature reaching past it is written in the tiles it touches inside it)
// (the trees too: one standing past the box is in the edge's tile)
const [mi0, mj0] = tileOf(f.bounds[0], f.bounds[1]), [mi1, mj1] = tileOf(f.bounds[2], f.bounds[3]);
/** every tile a box (dm) touches, inside the map's box */
const touched = (x0: number, y0: number, x1: number, y1: number, fn: (b: Bucket) => void) => {
  // (a box that ends exactly on a tile's edge stays out of the next tile: the pavements and footways are cut on the 250 m
  // lines, which the tiles' edges are among)
  const [i0, j0] = tileOf(x0, y0), i1 = Math.max(i0, Math.ceil(x1 / (TILE_M * 10)) - 1), j1 = Math.max(j0, Math.ceil(y1 / (TILE_M * 10)) - 1);
  // (one wholly outside the box goes to the tile at the box's edge nearest it)
  const ci = (v: number) => Math.min(mi1, Math.max(mi0, v)), cj = (v: number) => Math.min(mj1, Math.max(mj0, v));
  for (let i = ci(i0); i <= ci(i1); i++) for (let j = cj(j0); j <= cj(j1); j++) fn(bucket(i, j));
};
type Poly = { coords: number[]; rings: number[] };
type PolyOut = { ids: number[]; coords: number[]; rings: number[]; kind?: number[] };
/** each polygon of a {coords, rings} block into every tile its outline's box touches, with its index and its own rings */
function splitPolys(P: Poly | undefined, pick: (b: Bucket) => PolyOut | undefined, kind?: number[], whole?: (id: number, w: number) => boolean) {
  if (!P) return 0;
  const C = P.coords, R = P.rings;
  let idx = 0;
  for (let i = 0; i < R.length; idx++) {
    const st = R[i], ol = R[i + 1], hc = R[i + 2];
    const holes = R.slice(i + 3, i + 3 + hc);
    i += 3 + hc;
    let total = ol;
    for (const h of holes) total += h;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < ol; k++) {
      const x = C[(st + k) * 2], y = C[(st + k) * 2 + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (!ol) continue;
    const pts = C.slice(st * 2, (st + total) * 2), id = idx;
    const put = (b: Bucket) => {
      const o = pick(b)!;
      o.ids.push(id);
      o.rings.push(o.coords.length / 2, ol, hc, ...holes);
      for (let k = 0; k < pts.length; k++) o.coords.push(pts[k]);
      if (kind && o.kind) o.kind.push(kind[id]);
    };
    if (whole?.(id, Math.max(x1 - x0, y1 - y0))) put(always);
    // (a station's building is in its tiles too: the tile that keeps it draws it)
    if (!whole?.(id, Math.max(x1 - x0, y1 - y0)) || pick === pickBuildings) touched(x0, y0, x1, y1, put);
  }
  return idx;
}
const pickBuildings = (b: Bucket) => b.buildings;
const counts: CoreFile['counts'] = {
  buildings: splitPolys(f.buildings, pickBuildings, undefined, (id) => stationIds.has(id)),
  areas: splitPolys(f.areas, (b) => b.areas, f.areas.kind, (_id, w) => w > WIDE),
  sidewalk: splitPolys(f.sidewalk, (b) => b.sidewalk),
  footways: splitPolys(f.footways, (b) => b.footways),
  surfaces: splitPolys(f.surfaces, (b) => b.surfaces, f.surfaces?.kind),
  paths: 0,
  trees: f.trees.length / 2,
};
// the paths: [width, n, x0, y0, ...] each, into every tile the line's box touches
{
  const P = f.paths;
  let id = 0;
  for (let i = 0; i < P.length; id++) {
    const n = P[i + 1], rec = P.slice(i, i + 2 + n * 2);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < n; k++) { const x = P[i + 2 + k * 2], y = P[i + 3 + k * 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    i += 2 + n * 2;
    const at = id;
    touched(x0, y0, x1, y1, (b) => { b.paths.ids.push(at); for (const v of rec) b.paths.data.push(v); });
  }
  counts.paths = id;
}
// the trees: each in the one tile it stands in
for (let k = 0; k < f.trees.length / 2; k++) {
  const x = f.trees[k * 2], y = f.trees[k * 2 + 1], [ti, tj] = tileOf(x, y), b = bucket(Math.min(mi1, Math.max(mi0, ti)), Math.min(mj1, Math.max(mj0, tj)));
  b.trees.ids.push(k); b.trees.xy.push(x, y); b.trees.scale.push(f.treeScale?.[k] ?? 0);
}

// ------------------------------------------------------------------ the core
const { coords: _bc, rings: _br, ...measures } = f.buildings;
void _bc; void _br;
const core: CoreFile = {
  v: f.v, tileRev: TILE_REV, attribution: f.attribution, extracted: f.extracted, origin: f.origin, bounds: f.bounds, names: f.names,
  graph: f.graph, asphalt: f.asphalt, furniture: f.furniture, trams: f.trams, landmarks: f.landmarks, stationSites: f.stationSites,
  buildings: measures, hasTreeScale: !!f.treeScale, hasFootways: !!f.footways, hasSurfaces: !!f.surfaces,
  counts, keys, always, tile: TILE_M, tiles: [],
};

if (existsSync(outDir)) for (const n of readdirSync(outDir)) if (/^(-?\d+_-?\d+|core|stamp|index)\.json$|^(-?\d+_-?\d+|always)\.roofs\.bin$/.test(n)) rmSync(join(outDir, n));
mkdirSync(outDir, { recursive: true });
let bytes = 0;
for (const [k, b] of [...buckets].sort()) {
  if (!f.footways) delete (b as Partial<Bucket>).footways;
  if (!f.surfaces) delete (b as Partial<Bucket>).surfaces;
  const text = JSON.stringify(b);
  writeFileSync(join(outDir, `${k}.json`), text);
  core.tiles.push([b.i, b.j, text.length]);
  bytes += text.length;
}
// the baked roofs (src/city/roofBake.ts), cut alike: each tile's file holds the roofs of the buildings in it, records
// copied byte for byte under the same key, so the page reads only the roofs of the tiles it has
const roofsPath = join(dirname(file), 'roofs.bin');
let roofBytes = 0;
if (existsSync(roofsPath)) {
  const buf = readFileSync(roofsPath), d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const key = d.getUint32(4, true), known = Object.values(keys.roofs).includes(key);
  if (!known) console.warn(`${roofsPath} is not this map's: the tiles are written without roofs (npm run roofs first)`);
  else {
    const rec = new Map<number, Buffer>();
    for (let i = 0, at = 12, n = d.getUint32(8, true); i < n; i++) {
      const bi = d.getInt32(at, true), nt = d.getInt32(at + 4, true), nw = d.getInt32(at + 8, true), nr = d.getInt32(at + 12, true);
      const len = 32 + (nt < 0 ? 0 : Math.ceil((nt * 9 + nw * 8 + nr * 9) / 2) * 4);
      rec.set(bi, buf.subarray(at, at + len));
      at += len;
    }
    for (const b of [...buckets.values(), always]) {
      const mine = b.buildings.ids.filter((id) => rec.has(id)).sort((x, y) => x - y);
      const head = Buffer.alloc(12);
      head.writeUInt32LE(d.getUint32(0, true), 0); head.writeUInt32LE(key, 4); head.writeUInt32LE(mine.length, 8);
      const out = Buffer.concat([head, ...mine.map((id) => rec.get(id)!)]);
      const name = b === always ? 'always.roofs.bin' : `${b.i}_${b.j}.roofs.bin`;
      writeFileSync(join(outDir, name), out);
      roofBytes += out.length;
    }
    core.roofs = true;
  }
}
const coreText = JSON.stringify(core);
writeFileSync(join(outDir, 'core.json'), coreText);
// (what the page reads first, to know what to fetch: src/loadEarly.ts)
const index: TileIndex = { rev: TILE_REV, tile: TILE_M, bounds: f.bounds, roofs: !!core.roofs, core: coreText.length, tiles: core.tiles };
writeFileSync(join(outDir, 'index.json'), JSON.stringify(index));
writeFileSync(stamp, JSON.stringify(want));
console.log(`map split: core ${(coreText.length / 1e6).toFixed(2)} MB, ${core.tiles.length} tiles of ${TILE_M} m, ${(bytes / 1e6).toFixed(2)} MB in all (the map ${(statSync(file).size / 1e6).toFixed(2)} MB), their roofs ${(roofBytes / 1e6).toFixed(2)} MB, ${Date.now() - t0} ms`);
