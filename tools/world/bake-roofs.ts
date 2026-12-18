// Works out the ridged roofs of the map once and keeps them beside it (public/data/roofs.bin, src/city/roofBake.ts),
// so the page's worker need not. The map build runs this as its last step (tools/build-map.mjs); by hand after a
// change to the roofs' rules (ROOF_REV raised) or to the uses (tools/world/build-uses.ts).
// `npm run dev` and `npm run build` run it first with --if-stale: it then leaves a file whose key is this map's, these
// uses' and these rules' as it is, and bakes a missing or older one. Without the file the page works every roof out
// itself, which held a desktop's first frame back by about thirty seconds.
//   node node_modules/tsx/dist/cli.mjs tools/world/bake-roofs.ts      (MAP_FILE=<city file> for another build)
//   node node_modules/tsx/dist/cli.mjs tools/world/bake-roofs.ts --if-stale
//     USES_FILE=<name>   the uses the page will read beside the map (default uses.json, as the page's; `none`: the
//                        roofs of a page without the types, ?lw=-types)
// A roof follows what its house is (a glass block and an office of seven storeys are flat, every other typed building
// tiled), so the roofs are worked out with the uses attached exactly as the page attaches them, and the file's key
// holds them: beside other uses, or none, the page finds the key is not its own and works its roofs out itself.
import './pageEnv';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { F32 } from '../../src/city/geomUtil';
import { buildBuildingsNext, ROOF_MEASURES } from '../../src/city/buildingsNext';
import type { HipRoof } from '../../src/city/roofs';
import { packRoofs, roofKey, unpackRoofs } from '../../src/city/roofBake';
import { usesKey, USE_STRIDE, type UsesFile } from '../../src/city/facadeTypes';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
// (as attachUses, src/city/facadeTypes.ts: the file beside the map, taken only where its key is this map's)
const usesName = process.env.USES_FILE ?? 'uses.json';
if (usesName !== 'none') {
  const usesPath = join(dirname(file), usesName);
  if (!existsSync(usesPath)) console.warn(`no ${usesPath}: the roofs are baked without the types, and a page that reads uses will work its roofs out itself (npm run uses first)`);
  else {
    const u = JSON.parse(readFileSync(usesPath, 'utf8')) as UsesFile;
    if (u.key === usesKey(f) && u.use.length === f.buildings.height.length * USE_STRIDE) f.buildings.use = u.use;
    else console.warn(`${usesPath} is not this map's: the roofs are baked without the types (npm run uses first)`);
  }
}
const key = roofKey(f, ROOF_MEASURES), collect = new Map<number, HipRoof | null>();
// (the page reads roofs.bin beside milano.json; a map under another name keeps its roofs under that name, so two maps
// in one folder never write over each other's)
const out = join(dirname(file), basename(file) === 'milano.json' ? 'roofs.bin' : `${basename(file, '.json')}.roofs.bin`);
// (--if-stale: the key holds the map, the uses' types as attached above and ROOF_REV; a file with this key is kept)
if (process.argv.includes('--if-stale')) {
  let fresh = false;
  if (existsSync(out)) {
    try { const b = readFileSync(out); fresh = !!unpackRoofs(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, key); } catch { fresh = false; }
    if (!fresh) console.log(`${out}: for another map, other uses or older roof rules, baked again`);
  } else console.log(`${out}: missing, baked now (about half a minute)`);
  if (fresh) { console.log(`${out}: fresh (key ${key.toString(16)})`); process.exit(0); }
}
let t0 = performance.now();
const live = buildBuildingsNext(f, new F32(), 400, { roofs: true, collect });
const liveMs = performance.now() - t0;
const buf = packRoofs(key, collect);
writeFileSync(out, new Uint8Array(buf));
// (read back and built from: the same houses must come of it)
const baked = unpackRoofs(readFileSync(out).buffer as ArrayBuffer, key);
if (!baked) throw new Error('the file written does not read back');
t0 = performance.now();
const kept = buildBuildingsNext(f, new F32(), 400, { roofs: true, baked });
const keptMs = performance.now() - t0;
// (and corner for corner the same mesh, to the file's centimetre: the roofs are counted as worked out,
// tools/world/check-roofs.ts, and the page draws the file's)
let far = 0;
if (kept.chunks.length !== live.chunks.length) throw new Error('built from the file the houses come in other pieces');
for (let c = 0; c < live.chunks.length; c++) {
  const a = live.chunks[c].position, b = kept.chunks[c].position;
  if (a.length !== b.length) throw new Error(`built from the file a piece of the houses differs: ${b.length / 3} corners against ${a.length / 3}`);
  for (let i = 0; i < a.length; i++) far = Math.max(far, Math.abs(a[i] - b[i]));
}
if (far > 0.011) throw new Error(`built from the file a corner stands ${far.toFixed(3)} m from where it was worked out`);
if (kept.tris !== live.tris || kept.pitched !== live.pitched) throw new Error(`built from the file the houses differ: ${kept.tris} triangles and ${kept.pitched} pitched roofs against ${live.tris} and ${live.pitched}`);
console.log(f.buildings.use ? `with the uses of ${usesName}` : 'without the uses');
console.log(`${out}: ${baked.size} roofs of ${collect.size} (${[...baked.values()].filter((r) => !r).length} left flat), ${(buf.byteLength / 1048576).toFixed(1)} MB, key ${key.toString(16)}`);
console.log(`corner for corner the same houses, the furthest ${(far * 1000).toFixed(1)} mm apart`);
console.log(`the houses' build: ${Math.round(liveMs)} ms worked out, ${Math.round(keptMs)} ms from the file; ${live.tris} triangles, ${live.pitched} pitched`);
