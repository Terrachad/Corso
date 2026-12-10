// Scores networks on the 48 validation trips with the classic score (a trip ends at its first failure), the one
// the curriculum's first, empty-street levels use, so a new network can be set beside the early ones.
//   npx tsx tools/val-classic.ts brain.json [brain2.json ...]
import { readFileSync } from 'node:fs';
import { Brain } from '../src/sim/brain';
import { makeRunner, validationSet } from './train-world';
const { scoreClassic } = makeRunner();
const { routes, seeds } = validationSet();
for (const f of process.argv.slice(2)) {
  const b = Brain.fromJSON(JSON.parse(readFileSync(f, 'utf8')).brain)!;
  const r = scoreClassic(b, routes, seeds);
  console.log(`${f}: classic validation ${r.arrived}/48, score ${r.f.toFixed(0)}, crashes ${r.crashed}, red ${r.red}`);
}
