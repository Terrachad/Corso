// How a network drives on the 48 validation trips, beyond arriving: average speed of the trips it finishes,
// how much of the time it stands (and stands with nothing close ahead: hesitating), how far it keeps from its lane
// line, and close calls. Scored in the training world (tools/train-world.ts; pass the run's env).
//   TRAFFIC=45 TRAMS_TRAIN=6 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 npx tsx tools/audit/quality.ts brain.json [brain2.json ...]
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Fate } from '../../src/sim/agent';
import { DT, makeRunner, validationSet } from '../train-world';

const { run } = makeRunner();
const { routes, seeds } = validationSet();
const pct = (x: number) => `${(100 * x).toFixed(0)}%`;
for (const file of process.argv.slice(2)) {
  const brain = Brain.fromJSON(JSON.parse(readFileSync(file, 'utf8')).brain)!;
  const g = { traffic: { n: 0, arr: 0, len: 0, time: 0, stand: 0, hes: 0, t: 0, lat: 0, dist: 0, risk: 0, crash: 0, stall: 0 }, empty: { n: 0, arr: 0, len: 0, time: 0, stand: 0, hes: 0, t: 0, lat: 0, dist: 0, risk: 0, crash: 0, stall: 0 } };
  let score = 0;
  routes.forEach((r, k) => {
    const s = seeds[k] ? g.traffic : g.empty;
    s.n++;
    run(brain, r, seeds[k], ({ a }) => {
      if (a.fate === Fate.Arrived) { s.arr++; s.len += r.length; s.time += a.time; }
      if (a.fate === Fate.Crashed) s.crash++;
      if (a.fate === Fate.Stalled) s.stall++;
      s.risk += a.risk;
      score += a.fitness() / routes.length;
    }, (a) => {
      s.t += DT;
      if (a.v < 0.3) { s.stand += DT; if (!a.blocked) s.hes += DT; }
      s.lat += Math.abs(a.lateral) * a.v * DT; s.dist += a.v * DT;
    });
  });
  console.log(`== ${file}: training score ${score.toFixed(1)} (mean fitness over the 48 trips, as validation ranks it)`);
  for (const [name, s] of Object.entries(g)) {
    console.log(`  ${name.padEnd(7)} arrived ${s.arr}/${s.n}, crashed ${s.crash}, stalled ${s.stall} | finished trips at ${(3.6 * s.len / Math.max(1, s.time)).toFixed(1)} km/h on average | standing ${pct(s.stand / s.t)} of the time (${pct(s.hes / s.t)} with nothing in the way) | off the lane line ${(s.lat / Math.max(1, s.dist)).toFixed(2)} m on average | close calls ${s.risk.toFixed(0)} s`);
  }
}
