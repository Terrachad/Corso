// A quick look at networks on training trips in the current world, with the session's settings: crashes, red lights,
// speeding (m a km) and right-of-way breaks, lag. npx tsx tools/audit/_rules-trips.ts <trips> name=brain.json [...]
// (single thread; for a few dozen trips, not a review)
import { readFileSync } from 'node:fs';
// @ts-expect-error (a plain .mjs module)
import { SESSIONS } from '../session-env.mjs';

for (const [k, v] of Object.entries(SESSIONS.session2)) if (process.env[k] === undefined) process.env[k] = String(v);
process.env.SCORE ??= 'costkm';
const N = Number(process.argv[2] ?? 24);
const nets = process.argv.slice(3).map((a) => { const [name, file] = a.split('='); const raw = JSON.parse(readFileSync(file, 'utf8')); return { name, b: raw.brain ?? raw }; });
const tw = await import('../train-world');
const { Brain } = await import('../../src/sim/brain');
const { drive } = tw.makeRunner();
const set = tw.freshSet(5151, N);
for (const n of nets) {
  const brain = Brain.fromJSON(n.b)!;
  const t0 = Date.now();
  const s = { km: 0, crashes: 0, red: 0, stalls: 0, lag: 0, speeding: 0, row: 0, arrived: 0 };
  set.routes.forEach((r, k) => {
    const d = drive(brain, r, set.seeds[k], tw.worldFor(set.seeds[k], tw.FULL));
    s.km += d.km; s.crashes += d.crashes; s.red += d.red; s.stalls += d.stalls; s.lag += d.lag; s.speeding += d.speeding; s.row += d.row; s.arrived += d.arrived ? 1 : 0;
  });
  console.log(JSON.stringify({ net: n.name, trips: N, arrived: s.arrived, crashesPerTrip: +(s.crashes / N).toFixed(3), redPerTrip: +(s.red / N).toFixed(3), stallsPerTrip: +(s.stalls / N).toFixed(3),
    rowPerTrip: +(s.row / N).toFixed(3), speedingMPerKm: +(s.speeding / s.km).toFixed(1), lagPerKm: Math.round(s.lag / s.km), km: +s.km.toFixed(1), wallS: Math.round((Date.now() - t0) / 1000) }));
}
