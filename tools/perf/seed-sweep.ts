// Does the simulation's start ever fail to return? The app seeds its world from the clock (65,536 seeds); this
// builds the world as the app does for a range of seeds, runs the first seconds and prints the time each took.
// A seed that never prints its time is a hang: the line before it names the seed.
//
//   npx tsx tools/perf/seed-sweep.ts <from> <to> [seconds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';

const [from, to, seconds] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? 100), Number(process.argv[4] ?? 8)];
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brainFile = JSON.parse(readFileSync('public/brains/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]: [string, number, number]) => ({ label, x: x / 10, y: y / 10 }));
const byName = (n: string) => lm.find((l: any) => l.label.includes(n));
const START = (process.env.START ?? '').split(',').map(Number);
let worst = 0, worstSeed = -1;
for (let seed = from; seed < to; seed++) {
  process.stdout.write(`seed ${seed} `);
  const t0 = performance.now();
  const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(brainFile.brain)!, lm, seed, c.bounds.map((v: number) => v / 10));
  setupLikeApp(w, c.trams);
  w.begin(byName('Castello'), byName('Duomo'));
  if (START.length >= 4 && START.every(Number.isFinite)) w.placeHero(START[0], START[1], START[2], START[3]);
  const t1 = performance.now();
  let stepMax = 0;
  for (let k = 0; k < Math.round(seconds / STEP); k++) { const s = performance.now(); w.step(STEP); stepMax = Math.max(stepMax, performance.now() - s); }
  const t2 = performance.now();
  if (t2 - t0 > worst) { worst = t2 - t0; worstSeed = seed; }
  process.stdout.write(`setup ${(t1 - t0).toFixed(0)} ms, ${seconds} s of steps ${(t2 - t1).toFixed(0)} ms, longest step ${stepMax.toFixed(1)} ms\n`);
}
console.log(`slowest: seed ${worstSeed}, ${worst.toFixed(0)} ms`);
