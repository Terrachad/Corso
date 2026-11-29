// How noisy is training's selection? One network's score on each of the 48 validation trips, as training scores it
// (env as train-par), written to data-raw/noise/<name>.trips.json; tools/audit/noise-report.ts then asks how often a
// few trips rank networks the way all 48 do.
//   <train env> npx tsx tools/audit/noise.ts brain.json
import { readFileSync, writeFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Fate } from '../../src/sim/agent';
import { makeRunner, validationSet } from '../train-world';
const file = process.argv[2];
const b = Brain.fromJSON(JSON.parse(readFileSync(file, 'utf8')).brain)!;
const { run, drive } = makeRunner();
const { routes, seeds } = validationSet();
// GRADED=0: the old score (a trip ends at the first failure); else the graded one (tools/train-world.ts GRADED)
const old = process.env.GRADED === '0';
const trips = routes.map((r, k) => {
  if (old) { const a = run(b, r, seeds[k]); return { f: a.fitness(), arrived: a.fate === Fate.Arrived, crashed: a.fate === Fate.Crashed }; }
  const d = drive(b, r, seeds[k]); return { f: d.score, arrived: d.arrived, crashed: d.crashes > 0, driven: d.driven, time: d.time, crashes: d.crashes, stalls: d.stalls, red: d.red };
});
const dir = process.env.NOISE_DIR ?? 'data-raw/noise';
writeFileSync(`${dir}/${file.replace(/^.*[\/]/, '').replace(/\.json$/, '')}.trips.json`, JSON.stringify(trips));
