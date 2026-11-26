// @ts-nocheck — why and where traffic cars leave the road: npx tsx tools/audit/removals.ts [minutes] [seeds]
// "in view" = within 150 m of the network's car (the chase camera's field); set TRAMS=10 to include trams.
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const MIN = Number(process.argv[2] ?? 15), SEEDS = (process.argv[3] ?? '1,2').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const tally = {};
let minutes = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  w.traffic.removals.length = 0;
  for (let k = 0; k < MIN * 60 / STEP; k++) w.step(STEP);
  minutes += MIN;
  console.log('continuations', JSON.stringify(w.traffic.contFail));
  for (const r of w.traffic.removals) {
    const t = (tally[r.reason] ??= { near: 0, far: 0 });
    if (r.d < 150) t.near++; else t.far++;
  }
}
console.log(`${minutes} sim minutes, trams ${process.env.TRAMS ?? 0}: removals per hour, in view (<150 m) / out of sight`);
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1].near - a[1].near)) console.log(`  ${k.padEnd(32)} ${(v.near * 60 / minutes).toFixed(1).padStart(6)} / ${(v.far * 60 / minutes).toFixed(1)}`);
