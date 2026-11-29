// Why training ranks networks the way it does: each network drives the 48 validation trips with training's graded
// score (env as train-full), and the score is split into what earned and what cost it, next to what a viewer sees
// (crashes a trip, weaving, hanging back). If the score ranks a weaving, crashing or timid network level with a good
// driver, it can't see what the viewer sees.
//
//   <train-full env> npx tsx tools/audit/score-why.ts a.json b.json        (N=48 trips)
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { FITNESS } from '../../src/sim/agent';
import { makeRunner, validationSet, GRADED } from '../train-world';

const { drive } = makeRunner();
const { routes, seeds } = validationSet();
const N = Number(process.env.N ?? routes.length);

for (const file of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const b = Brain.fromJSON(raw.brain ?? raw)!;
  const t = { score: 0, driven: 0, arrived: 0, pace: 0, crashes: 0, stalls: 0, red: 0, time: 0, steer: 0, lag: 0, pedal: 0, metres: 0 };
  for (let k = 0; k < N; k++) {
    const r = routes[k];
    let metres = 0;
    const d = drive(b, r, seeds[k], undefined, (a) => { metres += a.v / 30; });
    t.score += d.score; t.driven += d.driven; t.crashes += d.crashes; t.stalls += d.stalls; t.red += d.red;
    t.steer += d.steer; t.lag += d.lag; t.pedal += d.pedal; t.metres += metres;
    if (d.arrived) { t.arrived++; t.time += d.time; t.pace += GRADED.arrive + (r.length / 3 + 70 - d.time) * GRADED.paceTime; }
  }
  const f = (x: number) => (x / N).toFixed(0);
  const costs = { crashes: t.crashes * GRADED.crash, stalls: t.stalls * GRADED.stall, red: t.red * GRADED.red, steering: t.steer * FITNESS.smooth, lag: t.lag * FITNESS.lag, pedal: t.pedal * FITNESS.pedal };
  const other = t.driven + t.pace - Object.values(costs).reduce((p, q) => p + q, 0) - t.score;
  console.log(`${file}: score ${f(t.score)} a trip = driven ${f(t.driven)} + arrival and pace ${f(t.pace)} - crashes ${f(costs.crashes)} - stalls ${f(costs.stalls)} - red ${f(costs.red)} - steering ${f(costs.steering)} - hanging back ${f(costs.lag)} - stop-go ${f(costs.pedal)} - lane/far/close calls ${f(other)}`);
  const km = t.metres / 1000;
  console.log(`   arrived ${t.arrived}/${N}, crashes ${(t.crashes / N).toFixed(2)} a trip, stalls ${(t.stalls / N).toFixed(2)}, red ${(t.red / N).toFixed(2)}, mean arrival time ${(t.time / Math.max(1, t.arrived)).toFixed(0)} s, steering work ${(t.steer / km).toFixed(0)} a km, ${(t.lag / km).toFixed(0)} m behind a good driver a km, pedal ${(t.pedal / km).toFixed(0)} a km`);
}
