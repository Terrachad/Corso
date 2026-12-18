// The roofs' cost and what they come to (src/city/roofs.ts): the house blocks built with the slope round a level top
// and with roofs that meet in ridges, hips and gables; the time each takes and its triangles.
//   node node_modules/tsx/dist/cli.mjs tools/world/roof-report.ts      (MAP_FILE=<city file> for another build)
import './pageEnv';
import { readFileSync } from 'node:fs';
import type { CityFile } from '../../src/city/data';
import { F32 } from '../../src/city/geomUtil';
import { buildBuildingsNext } from '../../src/city/buildingsNext';
import { roofFallbacks } from '../../src/city/roofs';

const f: CityFile = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8'));
for (const roofs of [false, true]) {
  const t0 = performance.now();
  const b = buildBuildingsNext(f, new F32(), 400, { roofs });
  console.log(roofs ? 'ridged roofs' : 'level tops  ', `${Math.round(performance.now() - t0)} ms`, `${b.tris} triangles`, `${b.pitched} pitched`);
}
console.log(roofFallbacks);
