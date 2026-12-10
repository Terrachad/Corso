// Builds the far city (src/render/world/farCityBuild.ts) from the map under node and checks the buffers:
// counts, size, nothing not finite, no index out of range, roofs and ground facing up (slivers under 100 cm2 aside).
//   node node_modules/tsx/dist/cli.mjs tools/world/check-far.ts
import { readFileSync } from 'node:fs';
import { buildFarCity } from '../../src/render/world/farCityBuild';

const f = JSON.parse(readFileSync(new URL('../../public/data/milano.json', import.meta.url), 'utf8'));
const t = performance.now();
const r = buildFarCity(f);
const ms = Math.round(performance.now() - t);
let bad = 0;
for (const v of r.position) if (!Number.isFinite(v)) bad++;
let max = 0;
for (const v of r.index) if (v > max) max = v;
// roofs and the ground must face up
let down = 0;
const kinds: Record<number, number> = {};
const P = r.position, N = r.normal;
for (let i = 0; i < r.index.length; i += 3) {
  const a = r.index[i], b = r.index[i + 1], c = r.index[i + 2];
  if (N[a * 4 + 1] < 100) continue;
  const gy = (P[b * 3 + 2] - P[a * 3 + 2]) * (P[c * 3] - P[a * 3]) - (P[b * 3] - P[a * 3]) * (P[c * 3 + 2] - P[a * 3 + 2]);
  if (gy < -0.02) { down++; kinds[r.color[a * 4 + 3]] = (kinds[r.color[a * 4 + 3]] ?? 0) + 1; }
}
const mb = (r.position.byteLength + r.color.byteLength + r.normal.byteLength + r.index.byteLength) / 1e6;
console.log(JSON.stringify({ ...r.counts, vertices: P.length / 3, megabytes: +mb.toFixed(1), buildMs: ms, notFinite: bad, indexInRange: max < P.length / 3, flatFacingDown: down, kinds }));
if (bad || max >= P.length / 3 || down) process.exit(1);
