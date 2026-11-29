// @ts-nocheck
// the training world loads with the current code and runs a few trips (smoke test before resuming training)
import { readFileSync } from 'node:fs';
import * as TW from '../train-world';
import { Brain } from '../../src/sim/brain';
const brain = Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain);
const lanes = Array.from(TW.streets.tramLane).filter((v) => !Number.isNaN(v)).length;
console.log('training world loaded; lanes moved off oncoming tracks:', lanes);
const runner = TW.makeRunner();
console.log('runner keys:', Object.keys(runner).join(', '));
const { routes, seeds } = TW.validationSet();
for (let k = 0; k < 4; k++) {
  const t0 = Date.now();
  const r = runner.run(brain, routes[k], seeds[k]);
  console.log(`trip ${k}: ${JSON.stringify(r).slice(0, 160)} (${Date.now() - t0} ms)`);
}
