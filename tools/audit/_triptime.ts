// @ts-nocheck — debug: wall time of each validation trip as training runs it (env as train-par), slowest first
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { makeRunner, validationSet } from '../train-world';
const b = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain);
const { run } = makeRunner(); const { routes, seeds } = validationSet();
const out = []; const n = Number(process.env.N ?? 16); let tot = 0;
for (let k = 0; k < n; k++) { const t0 = performance.now(); const a = run(b, routes[k], seeds[k]); const ms = performance.now() - t0; tot += ms; out.push({ k, ms, sim: a.time, fate: a.fate, len: routes[k].length }); }
out.sort((p, q) => q.ms - p.ms);
console.log(`${process.env.CITY_FILE ?? 'new map'}: ${n} trips ${(tot / 1000).toFixed(1)} s`);
for (const o of out.slice(0, 5)) console.log(`  trip ${o.k}: ${(o.ms / 1000).toFixed(1)} s wall for ${o.sim.toFixed(0)} s sim (${(o.sim / (o.ms / 1000)).toFixed(0)}x), ${o.len.toFixed(0)} m, fate ${o.fate}`);
{ const m = process.memoryUsage(); console.log('rss MB', (m.rss / 1e6).toFixed(0), 'heap MB', (m.heapUsed / 1e6).toFixed(0)); }
