// @ts-nocheck — debug: one validation pass of a network as training scores it, timed (env as train-par)
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { makeRunner, validationSet } from '../train-world';
const b = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'data-raw/champions/full-start-1126-2323.json', 'utf8')).brain);
const { score } = makeRunner(); const { routes, seeds } = validationSet();
const t0 = Date.now(); const r = score(b, routes, seeds);
console.log(`ALL_TRAFFIC=${process.env.ALL_TRAFFIC ?? ''} WARMUP=${process.env.WARMUP ?? 0}: f ${r.f.toFixed(0)} arrived ${r.arrived}/48 crashed ${r.crashed} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
