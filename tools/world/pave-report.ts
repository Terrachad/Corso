// The pavements' build (src/city/pavement.ts): its time, its triangles, and a hash of each mesh.
//   node node_modules/tsx/dist/cli.mjs tools/world/pave-report.ts      (MAP_FILE=<city file> for another build)
import './pageEnv';
import { readFileSync } from 'node:fs';
import type { CityFile } from '../../src/city/data';
import { tramLines as tramLinesOf } from '../../src/sim/appSetup';
import { buildPavement } from '../../src/city/pavement';

const fnv = (b: ArrayBufferView) => {
  const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
};
const f: CityFile = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8'));
const lines = tramLinesOf(f.trams);
const t0 = performance.now();
const p = buildPavement(f, lines);
console.log(`${Math.round(performance.now() - t0)} ms`, p.stats, `pavement vertices ${p.pave.position.length / 3}`);
console.log('kerb', fnv(p.kerb.position), fnv(p.kerb.uv), fnv(p.kerb.index), 'pavement', fnv(p.pave.position), fnv(p.pave.uv), fnv(p.pave.index));
