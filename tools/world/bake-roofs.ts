// Works out the ridged roofs of the map once and keeps them beside it (public/data/roofs.bin, src/city/roofBake.ts),
// so the page's worker need not. The map build runs this as its last step (tools/build-map.mjs); by hand after a
// change to the roofs' rules (ROOF_REV raised).
//   node node_modules/tsx/dist/cli.mjs tools/world/bake-roofs.ts      (MAP_FILE=<city file> for another build)
import './pageEnv';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { F32 } from '../../src/city/geomUtil';
import { buildBuildingsNext, ROOF_MEASURES } from '../../src/city/buildingsNext';
import type { HipRoof } from '../../src/city/roofs';
import { packRoofs, roofKey, unpackRoofs } from '../../src/city/roofBake';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
const key = roofKey(f, ROOF_MEASURES), collect = new Map<number, HipRoof | null>();
let t0 = performance.now();
const live = buildBuildingsNext(f, new F32(), 400, { roofs: true, collect });
const liveMs = performance.now() - t0;
const buf = packRoofs(key, collect);
// (the page reads roofs.bin beside milano.json; a map under another name keeps its roofs under that name, so two maps
// in one folder never write over each other's)
const out = join(dirname(file), basename(file) === 'milano.json' ? 'roofs.bin' : `${basename(file, '.json')}.roofs.bin`);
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
console.log(`${out}: ${baked.size} roofs of ${collect.size} (${[...baked.values()].filter((r) => !r).length} left flat), ${(buf.byteLength / 1048576).toFixed(1)} MB, key ${key.toString(16)}`);
console.log(`corner for corner the same houses, the furthest ${(far * 1000).toFixed(1)} mm apart`);
console.log(`the houses' build: ${Math.round(liveMs)} ms worked out, ${Math.round(keptMs)} ms from the file; ${live.tris} triangles, ${live.pitched} pitched`);
