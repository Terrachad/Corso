// Checks the businesses' fronts as the city's worker places them (src/city/buildingsNext.ts `frontPlan`): how many find
// a bay, why the others do not, and that no front reaches past its own bay or stands where the relief still builds
// the bay's own sign and awning.
//   node node_modules/tsx/dist/cli.mjs tools/world/check-fronts.ts [--list]
//     MAP_FILE=<city file>   another map (default public/data/milano.json; its uses and fronts beside it)
//     --list                 every front placed, one a line
import './pageEnv';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { frontPlan } from '../../src/city/buildingsNext';
import { USE_STRIDE, usesKey, type UsesFile } from '../../src/city/facadeTypes';
import { FRONT_KINDS, FRONT_SIGNS, PLACE_STRIDE, PL, type FrontsFile } from '../../src/city/shopfronts';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
const u = JSON.parse(readFileSync(join(dirname(file), 'uses.json'), 'utf8')) as UsesFile;
if (u.key !== usesKey(f) || u.use.length !== f.buildings.height.length * USE_STRIDE) throw new Error('uses.json is not this map\'s (npm run uses first)');
f.buildings.use = u.use;
const fr = JSON.parse(readFileSync(join(dirname(file), 'fronts.json'), 'utf8')) as FrontsFile;
if (fr.key !== usesKey(f)) throw new Error('fronts.json is not this map\'s (tools/world/build-fronts.ts first)');
f.buildings.fronts = fr.fronts;

const t0 = performance.now();
const plan = frontPlan(f);
const ms = performance.now() - t0;
const P = plan.place, n = P.length / PLACE_STRIDE;
console.log(`${plan.stats.placed} of ${plan.stats.asked} businesses placed in ${ms.toFixed(0)} ms: ${plan.stats.noBay} with no free bay within reach, ${plan.stats.skipped} in buildings that take none (stations, churches, halls, raised parts, plain or glass fronts), ${plan.stats.fallback} in a bay with a barred window`);
const byKind = new Array(FRONT_KINDS.length).fill(0);
let bad = 0, narrow = 0, low = 0, minW = 1e9, maxW = 0, minH = 1e9, maxH = 0;
const seen = new Set<string>();
for (let i = 0; i < P.length; i += PLACE_STRIDE) {
  const k = P[i + PL.KIND], w = P[i + PL.W], h = P[i + PL.H], room = P[i + PL.ROOM];
  byKind[k]++;
  minW = Math.min(minW, w); maxW = Math.max(maxW, w); minH = Math.min(minH, h); maxH = Math.max(maxH, h);
  if (w < 1.6) narrow++;
  if (h < 2.6) low++;
  // (one front to a bay: two fronts on the same spot are a fault)
  const key = `${P[i + PL.X].toFixed(2)},${P[i + PL.Z].toFixed(2)}`;
  if (seen.has(key)) bad++;
  seen.add(key);
  if (room < 0.39) bad++;
  if (process.argv.includes('--list')) console.log(`${FRONT_KINDS[k].padEnd(11)} ${FRONT_SIGNS[FRONT_KINDS[k]][P[i + PL.SIGN]].padEnd(16)} x ${P[i + PL.X].toFixed(1)} z ${P[i + PL.Z].toFixed(1)} opening ${w.toFixed(2)} x ${h.toFixed(2)} m`);
}
for (let k = 0; k < FRONT_KINDS.length; k++) console.log(`  ${FRONT_KINDS[k].padEnd(11)} ${byKind[k]}`);
console.log(`openings ${minW.toFixed(2)}..${maxW.toFixed(2)} m wide, tops ${minH.toFixed(2)}..${maxH.toFixed(2)} m; ${narrow} under 1.6 m wide, ${low} under the 2.6 m door zone (their door zone is squeezed)`);
console.log(`claimed bays: ${[...plan.claims.values()].reduce((a, s) => a + s.size, 0)} in ${plan.claims.size} buildings; first bays (downpipe left out): ${plan.firstBay.size}`);
if (bad) { console.error(`${bad} faults (two fronts on one bay, or a bay with no room for the jambs)`); process.exit(1); }
console.log(n ? 'OK' : 'nothing placed');
