// The tiled build against the whole map's, headless: every tile's build (src/city/mapTiles.ts, the worker's
// `region`) is compared, buffer by buffer, with the whole city's build cut to the same tile. A tile's build reads
// the tile and MARGIN round it; where that is enough, the two are the same, byte for byte.
//
//   npx tsx tools/perf/tiles-build.ts [share ...] [--tiles=i_j,i_j] [--time]
//     share: buildings, ground, pavement, trees (all four by default)
// The pavement's layers (kerbs, pavement tops, tram beds and the squares' bands, gutters) are also compared by their
// triangles' corners, to the centimetre, whatever their order: a kerb's top and its foot share a spot, so a check that
// pairs one build's corners with the other's by order or by nearest spot sees a 15 cm step that is not there.
// It needs public/data/map/ (npm run split) and public/data/roofs.bin (npm run roofs).
import { readFileSync, existsSync } from 'node:fs';
import type { CityFile } from '../../src/city/data';
import type { CoreFile, TileFile } from '../../src/city/mapTiles';
import type { HipRoof } from '../../src/city/roofs';

(globalThis as any).location ??= { search: '?v=next', href: 'http://localhost/' };
(globalThis as any).self = { postMessage: () => {} };
const W = await import('../../src/city/build.worker');
const { TileStore, tileRange, tileBoxM } = await import('../../src/city/mapTiles');
const { attachUses } = await import('../../src/city/facadeTypes');
const { unpackRoofs } = await import('../../src/city/roofBake');

const args = process.argv.slice(2);
const shares = (args.filter((a) => !a.startsWith('--')) as ('buildings' | 'ground' | 'pavement' | 'trees')[]);
if (!shares.length) shares.push('buildings', 'ground', 'pavement', 'trees');
const only = args.find((a) => a.startsWith('--tiles='))?.slice(8).split(',');
const dir = 'public/data/map/';
const core: CoreFile = JSON.parse(readFileSync(dir + 'core.json', 'utf8'));
const tiles: TileFile[] = core.tiles.map(([i, j]) => JSON.parse(readFileSync(`${dir}${i}_${j}.json`, 'utf8')));
const req = { url: 'http://localhost/data/milano.json', next: true, chunk: 500, tile: 500, roofs: true, uses: 'uses.json', world: [] as string[] };
const usesText = readFileSync('public/data/uses.json', 'utf8');
(globalThis as any).fetch = async (u: string) => ({ ok: true, json: async () => JSON.parse(/uses/.test(String(u)) ? usesText : readFileSync('public/data/milano.json', 'utf8')) });

const fnv = (u: Uint8Array, h = 0x811c9dc5) => { for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); return h >>> 0; };
const text = new TextEncoder();
function hashes(build: unknown) {
  const out = new Map<string, string>();
  const walk = (v: unknown, path: string) => {
    if (v === undefined || /\.stats$|\.tiles\.[a-zA-Z]+\.box$/.test(path)) return;
    if (ArrayBuffer.isView(v)) out.set(path, `${fnv(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)).toString(16)} ${v.byteLength}`);
    else if (Array.isArray(v) && (v.length === 0 || typeof v[0] !== 'object')) out.set(path, `${fnv(text.encode(JSON.stringify(v))).toString(16)} [${v.length}]`);
    else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) walk((v as Record<string, unknown>)[k], `${path}.${k}`);
    else out.set(path, String(v));
  };
  walk(build, 'b');
  return out;
}

// the whole map, as the classic worker builds it, with the chunks keyed as a tile's build keys them
const full: CityFile = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
await attachUses(full, req.url, req.uses);
const roofsBin = existsSync('public/data/roofs.bin') ? readFileSync('public/data/roofs.bin') : null;
const roofBuf = roofsBin ? roofsBin.buffer.slice(roofsBin.byteOffset, roofsBin.byteOffset + roofsBin.byteLength) : null;

// the tiles in hand: all of them, with their roofs
const store = new TileStore(core);
const baked = new Map<number, HipRoof | null>();
const roofKey = core.keys.roofs['uses.json'] ?? core.keys.roofs.none;
for (const t of tiles) {
  store.add(t);
  const p = `${dir}${t.i}_${t.j}.roofs.bin`;
  if (existsSync(p)) { const b = readFileSync(p); const got = unpackRoofs(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), roofKey); if (got) for (const [k, v] of got) baked.set(k, v); }
}
{ const p = `${dir}always.roofs.bin`; if (existsSync(p)) { const b = readFileSync(p); const got = unpackRoofs(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), roofKey); if (got) for (const [k, v] of got) baked.set(k, v); } }
const usesFile = JSON.parse(usesText);
const withUses = (f: CityFile) => { if (usesFile.key === core.keys.uses) { f.buildings.use = usesFile.use; (f as any).usesName = 'uses.json'; } return f; };

// (the file put together from every tile and the core is the city file again)
{
  const again = withUses(store.cityFor([-Infinity, -Infinity, Infinity, Infinity]));
  const keys = ['buildings', 'areas', 'sidewalk', 'footways', 'surfaces', 'paths', 'trees', 'treeScale', 'asphalt', 'graph'] as const;
  const same = (a: any, b: any): boolean => (a && typeof a === 'object' && !Array.isArray(a) ? Object.keys(b).filter((k) => k !== 'use').every((k) => same(a[k], b[k])) : JSON.stringify(a) === JSON.stringify(b));
  const off = keys.filter((k) => !same((again as any)[k], (full as any)[k]));
  console.log(`the tiles put together: ${off.length ? 'differ in ' + off.join(', ') : 'the city file, every list the same'}`);
}

let failed = 0;
const PAVE_LAYERS = ['kerb', 'pave', 'bed', 'bedDepth', 'bedApron', 'gutter'] as const;
const paveTotal: Record<string, { tiles: number; tris: number; off: number; worst: string }> = {};
let pavedOff = false;
/** a mesh's triangles as their three corners (cm), sorted, counted */
function corners(m: any) {
  const out = new Map<string, number>();
  if (!m?.index) return out;
  const P = m.position, at = (v: number) => `${Math.round(P[v * 3] * 100)},${Math.round(P[v * 3 + 1] * 100)},${Math.round(P[v * 3 + 2] * 100)}`;
  for (let k = 0; k < m.index.length; k += 3) { const t = [at(m.index[k]), at(m.index[k + 1]), at(m.index[k + 2])].sort().join('|'); out.set(t, (out.get(t) ?? 0) + 1); }
  return out;
}
for (const share of shares) {
  let t = Date.now();
  const ref = await W.buildShare(full, req, share, () => {}, { roofFile: roofBuf ? Promise.resolve(roofBuf) : null, owns: () => true });
  console.log(`${share}: the whole map built in ${Date.now() - t} ms`);
  const cells = new Set<string>();
  let same = 0, tileMs = 0, looseTiles = 0;
  for (const tf of tiles) {
    const { i, j } = tf;
    if (only && !only.includes(`${i}_${j}`)) continue;
    const range = tileRange(core.bounds);
    const want = hashes(W.cutRegion(ref.build, [[i, j]], range, false, []));
    t = Date.now();
    const own = tileBoxM(i, j, range), owns = (x: number, z: number) => x >= own[0] && x < own[2] && z >= own[1] && z < own[3];
    const f = withUses(store.cityFor(store.reachOf(i, j, range)));
    const got = await W.buildShare(f, req, share, () => {}, { roofFile: null, baked, tiled: true, owns, decks: false, streetAll: core.asphalt, near: W.nearOf(own) });
    tileMs += Date.now() - t;
    const cut = W.cutRegion(got.build, [[i, j]], range, false, []);
    for (const c of cut.detailCells ?? []) cells.add(c);
    const have = hashes(cut);
    const keys = new Set([...want.keys(), ...have.keys()].filter((k) => !/detailCells|stationNames/.test(k)));
    let off = [...keys].filter((k) => want.get(k) !== have.get(k));
    // (the solid layers drawn with depth, whose triangles' order and split change no pixel: the same surface, each
    // point with the same attributes, is the same; the ground's, the paint's and the skirts' order is the picture's)
    const ref2 = W.cutRegion(ref.build, [[i, j]], range, false, []);
    const solid = (b: any): Record<string, any> => ({ ...(b.pavement ? { pave: b.pavement.pave, kerb: b.pavement.kerb, bed: b.pavement.bed, bedDepth: b.pavement.bedDepth, bedApron: b.pavement.bedApron } : {}) });
    const sa = solid(ref2), sb = solid(cut);
    const surface = (m: any) => {
      const nv = m.position.length / 3, per = Object.entries(m).filter(([k, v]) => k !== 'index' && ArrayBuffer.isView(v) && (v as any).length % nv === 0) as [string, any][];
      const vert = (v: number) => per.map(([, a]) => { const s = a.length / nv; return Array.from(a.slice(v * s, v * s + s), (x: number) => Math.round(x * 1000)).join(','); }).join(';');
      const tris: string[] = [];
      for (let k = 0; k < m.index.length; k += 3) { const t = [vert(m.index[k]), vert(m.index[k + 1]), vert(m.index[k + 2])]; const r = t.indexOf([...t].sort()[0]); tris.push([t[r], t[(r + 1) % 3], t[(r + 2) % 3]].join('|')); }
      return tris.sort().join('\n');
    };
    const loose: string[] = [];
    for (const name of Object.keys(sa)) {
      const mine = off.filter((k) => k.startsWith(`b.pavement.${name}.`) || k === `b.tiles.${name}.index`);
      if (!mine.length) continue;
      if (surface(sa[name]) === surface(sb[name])) { off = off.filter((k) => !mine.includes(k)); loose.push(name); }
    }
    if (loose.length) looseTiles++;
    // the pavement's layers by their triangles' corners, to the centimetre, whatever the order
    if (share === 'pavement') for (const name of PAVE_LAYERS) {
      const a = (ref2.pavement as any)?.[name], b = (cut.pavement as any)?.[name];
      if (!a?.index?.length && !b?.index?.length) continue;
      const ta = corners(a), tb = corners(b), r = (paveTotal[name] ??= { tiles: 0, tris: 0, off: 0, worst: '' });
      let off = 0;
      for (const [k, n] of ta) off += Math.abs(n - (tb.get(k) ?? 0));
      for (const [k, n] of tb) if (!ta.has(k)) off += n;
      r.tiles++; r.tris += a ? a.index.length / 3 : 0; r.off += off;
      if (off) { pavedOff = true; if (!r.worst) r.worst = `${i},${j}`; }
    }
    if (off.length) { failed++; console.log(`  tile ${i},${j}: ${off.length} of ${keys.size} differ: ${off.slice(0, 12).map((k) => `${k} ${want.get(k)} | ${have.get(k)}`).join('; ')}`); }
    else same++;
  }
  console.log(`${share}: ${same} tiles the same${looseTiles ? ` (${looseTiles} of them the same surface split into other triangles)` : ''}, tiles built in ${tileMs} ms in all`);
  if (share === 'pavement') for (const [name, r] of Object.entries(paveTotal)) console.log(`  ${name}: ${r.tris} triangles in ${r.tiles} tiles, ${r.off ? `${r.off} not alike, first in tile ${r.worst}` : 'every one with the same corners'}`);
  if (share === 'buildings' && !only) {
    const refCells = new Set(ref.build.detailCells ?? []);
    const missing = [...refCells].filter((c) => !cells.has(c)), extra = [...cells].filter((c) => !refCells.has(c));
    console.log(`  relief cells: ${refCells.size} in the whole map's build, ${missing.length} not listed by any tile, ${extra.length} listed and not in it`);
  }
}
process.exit(failed || pavedOff ? 1 : 0);
