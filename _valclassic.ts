import { readFileSync } from 'node:fs';
import { Brain } from './src/sim/brain';
import { makeRunner, validationSet } from './tools/train-world';
const { scoreClassic } = makeRunner();
const { routes, seeds } = validationSet();
for (const f of process.argv.slice(2)) {
  const b = Brain.fromJSON(JSON.parse(readFileSync(f, 'utf8')).brain)!;
  const r = scoreClassic(b, routes, seeds);
  console.log(`${f}: classic validation ${r.arrived}/48, score ${r.f.toFixed(0)}, crashes ${r.crashed}, red ${r.red}`);
}
