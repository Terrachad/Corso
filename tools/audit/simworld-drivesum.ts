// The driven trips (simworld-drive.ts outputs) added up per driver: review/simworld/drive-<tag>-gen-<offset>.json for
// each tag given, all its chunks together. Failures by kind and where they happen, restarts, the trip budget lost, the
// starts, the trams and traffic round the car, the waits at red lines.
//   node node_modules/tsx/dist/cli.mjs tools/audit/simworld-drivesum.ts main-cand3 main-ref fixed-cand3   (OUT_DIR: SIMWORLD_OUT)
import { readdirSync, readFileSync } from 'node:fs';

const DIR = process.env.SIMWORLD_OUT ?? 'review/simworld';
const tags = process.argv.slice(2);
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
for (const tag of tags) {
  const files = readdirSync(DIR).filter((f) => f.startsWith(`drive-${tag}-gen-`) && f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')));
  if (!files.length) { console.log(`${tag}: no outputs`); continue; }
  const T: Record<string, number> = {};
  for (const f of files) for (const [k, v] of Object.entries(f.totals)) if (typeof v === 'number') T[k] = (T[k] ?? 0) + v;
  const km = files.reduce((a, f) => a + Number(f.totals.km), 0);
  const fails: any[] = files.flatMap((f) => f.fails);
  const kinds: Record<string, number> = {};
  for (const f of fails) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1;
  const n = (fn: (f: any) => boolean, l = fails) => l.filter(fn).length;
  const where = (l: any[]) => `box ${n((f) => f.box >= 0, l)}, lit box ${n((f) => f.lit, l)}, by a light with crossing ways green together ${n((f) => f.strong, l)}, on a track ${n((f) => f.track, l)}, first 10 s ${n((f) => f.sinceStart <= 10 && f.sinceRestart < 0, l)}, within 5 s of a restart ${n((f) => f.sinceRestart >= 0 && f.sinceRestart < 5, l)}`;
  const reds = files.map((f) => f.redWaits).filter(Boolean);
  console.log(`\n== ${tag} (${files[0].driver}): ${T.trips} trips, ${km.toFixed(1)} km, ${T.arrived} arrived`);
  console.log(`failures ${fails.length} (${(fails.length / km).toFixed(2)} a km): ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  where: ${where(fails)}`);
  for (const k of Object.keys(kinds).sort((a, b) => kinds[b] - kinds[a])) console.log(`  ${k}: ${where(fails.filter((f) => f.kind === k))}`);
  console.log(`budget: ${Math.round(T.budgetSec)} s; held ${Math.round(T.holdSec)} s (${pct(T.holdSec, T.budgetSec)}); dead trips ${T.deadTrips} (${pct(T.deadTrips, T.trips)}), ${Math.round(T.deadSec)} s lost (${pct(T.deadSec, T.budgetSec)}); failures never put back ${T.deadTrips} of ${fails.length}`);
  console.log(`restarts ${T.restarts}: in a box ${T.restartInBox}, on a track ${T.restartOnTrack}, off the road ${T.restartOffRoad}; a failure within 5 s after ${T.failAfterRestart5s}`);
  console.log(`starts: ${T.tripsStartBlocked} trips (${pct(T.tripsStartBlocked, T.trips)}) begin with something waiting on the car (${T.startCarsWaiting} cars, ${T.startTramsWaiting} trams)`);
  console.log(`trams: standing in a junction box by the way ahead ${T.tramStopsNearSec} s, ${T.dwellInBoxNearSec} of them dwelling; appearing ${T.tramAppear}, within 100 m ${T.tramAppearWithin100m}, on the way ahead ${T.tramAppearOnWayAhead}`);
  console.log(`traffic standing at its trip's end in the lane ahead: ${T.trafficDeadAheadSec} s; held at a line over 60 s: ${T.trafficAtLineOver60Sec} car-seconds`);
  if (reds.length) console.log(`red waits: ${reds.reduce((a, r) => a + r.n, 0)}, over 45 s ${reds.reduce((a, r) => a + r.over45s, 0)}, over 60 s ${reds.reduce((a, r) => a + r.over60s, 0)}, longest ${Math.max(...reds.map((r) => r.max))} s`);
  console.log(`road rules: ${(T.speeding / km).toFixed(1)} m a km over the limit, ${T.row} right-of-way breaks (${(T.row / km).toFixed(2)} a km)`);
}
