// @ts-nocheck — a few σ-mutants of a network, for the rank test (tools/audit/rank.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Rng } from '../../src/sim/rng';
const [src, out, n, sigma] = [process.argv[2], process.argv[3], Number(process.argv[4] ?? 3), Number(process.argv[5] ?? 0.035)];
const j = JSON.parse(readFileSync(src, 'utf8'));
const b = Brain.fromJSON(j.brain);
const rng = new Rng(Number(process.env.MSEED ?? 777));
for (let k = 1; k <= n; k++) {
  const m = b.clone().mutate(rng, sigma, 0.2);
  writeFileSync(`${out}-m${k}.json`, JSON.stringify({ ...j, brain: m.toJSON() }));
}
