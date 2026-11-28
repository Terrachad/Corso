// Is a network's validation score repeatable? Scores the same network on the 48 validation trips several times in
// one process (as a training worker does, after other trips have run) and prints how each trip ended each time.
//   TRAFFIC=45 TRAMS_TRAIN=6 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 npx tsx tools/audit/determinism.ts [brain.json] [times]
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Fate } from '../../src/sim/agent';
import { makeRunner, validationSet } from '../train-world';

const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain)!;
const times = Number(process.argv[3] ?? 3);
const { run } = makeRunner();
const { routes, seeds } = validationSet();
const F = ['.', 'A', 'X', 'S', 'O', 'R'];
const rows: string[] = [];
for (let t = 0; t < times; t++) {
  let s = '', arrived = 0;
  routes.forEach((r, k) => { const a = run(brain, r, seeds[k]); s += F[a.fate] ?? '?'; if (a.fate === Fate.Arrived) arrived++; });
  rows.push(s);
  console.log(`pass ${t + 1}: ${s}  arrived ${arrived}/48`);
}
const diff = routes.map((_, k) => rows.some((r) => r[k] !== rows[0][k]) ? k : -1).filter((k) => k >= 0);
console.log(`trips that end differently between passes: ${diff.length} (${diff.join(', ')}); ${diff.filter((k) => seeds[k]).length} of them with traffic`);
