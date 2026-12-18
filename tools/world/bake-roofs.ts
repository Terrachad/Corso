// Works out the ridged roofs of the map once and keeps them beside it (public/data/roofs.bin, src/city/roofBake.ts),
// so the page's worker need not: run after every map build and before a production build.
//   node node_modules/tsx/dist/cli.mjs tools/world/bake-roofs.ts      (MAP_FILE=<city file> for another build)
import './pageEnv';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
const out = join(dirname(file), 'roofs.bin');
writeFileSync(out, new Uint8Array(buf));
// (read back and built from: the same houses must come of it)
const baked = unpackRoofs(readFileSync(out).buffer as ArrayBuffer, key);
if (!baked) throw new Error('the file written does not read back');
t0 = performance.now();
const kept = buildBuildingsNext(f, new F32(), 400, { roofs: true, baked });
const keptMs = performance.now() - t0;
if (kept.tris !== live.tris || kept.pitched !== live.pitched) throw new Error(`built from the file the houses differ: ${kept.tris} triangles and ${kept.pitched} pitched roofs against ${live.tris} and ${live.pitched}`);
console.log(`${out}: ${baked.size} roofs of ${collect.size} (${[...baked.values()].filter((r) => !r).length} left flat), ${(buf.byteLength / 1048576).toFixed(1)} MB, key ${key.toString(16)}`);
console.log(`the houses' build: ${Math.round(liveMs)} ms worked out, ${Math.round(keptMs)} ms from the file; ${live.tris} triangles, ${live.pitched} pitched`);
