// One network over N trips of the training world, raw sums per trip, as tools/race.ts's workers count them.
//   <session env> BRAIN=path TRIPS=96 TRIP_SEED=777000 OUT=file.json npx tsx tools/audit/score-trips.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { Rng } from '../../src/sim/rng';
import { Brain } from '../../src/sim/brain';
import { trip, makeRunner, worldFor, FULL } from '../train-world';

const env = process.env;
const j = JSON.parse(readFileSync(env.BRAIN!, 'utf8'));
const brain = Brain.fromJSON(j.brain ?? j)!;
const MASK = (env.MASK_INPUTS ?? '17-26').split(',').filter(Boolean).flatMap((p) => { const [a, b] = p.split('-').map(Number); return Array.from({ length: (b ?? a) - a + 1 }, (_, k) => a + k); });
{ const [ni, nh] = brain.layout; for (let h = 0; h < nh; h++) for (const i of MASK) brain.w[h * (ni + 1) + i] = 0; }
const N = Number(env.TRIPS ?? 96), r = new Rng(Number(env.TRIP_SEED ?? 777000));
const { drive } = makeRunner();
const out = [];
for (let k = 0; k < N; k++) {
  const route = trip(r, 500, 1400, k % 2 === 0), seed = 1 + r.int(1e9);
  const d = drive(new Brain(brain.w, brain.layout), route, seed, worldFor(seed, FULL));
  out.push({ n: 1, km: d.km, lag: d.lag, crashes: d.crashes, stalls: d.stalls, red: d.red, steer: d.steer, pedal: d.pedal, sRev: d.steerRev, pRev: d.pedalRev, arrived: d.arrived ? 1 : 0, risk: d.risk });
}
writeFileSync(env.OUT!, JSON.stringify(out));
console.log(`${env.BRAIN}: ${N} trips done`);
