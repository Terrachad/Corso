// @ts-nocheck — Evolve mode headless, from the trained network (or FROM=scratch): per generation, how the population
// ends and why.   npx tsx tools/audit/evolve.ts [sim minutes] [seed]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const MIN = Number(process.argv[2] ?? 15), SEED = Number(process.argv[3] ?? 3);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
w.setMode('evolve'); w.startEvolution(process.env.FROM === 'scratch');
const names = ['drive', 'arrived', 'crashed', 'stalled', 'offroute', 'red'];
const o = w.endGeneration.bind(w);
w.endGeneration = () => {
  const f = {}, why = {};
  for (const a of w.population) {
    f[names[a.fate]] = (f[names[a.fate]] ?? 0) + 1;
    if (a.fate === 2) { const hit = w.obstacles.overlapping(a.x, a.y, a.h, a.id); const k = !hit ? 'off-road' : hit >= 16000000 ? 'tram' : hit >= 8000000 ? 'parked' : 'car'; why[k] = (why[k] ?? 0) + 1; }
  }
  console.log(`gen ${String(w.generation).padStart(3)} trip ${Math.round(w.evoTrip.length)} m: ${Object.entries(f).map(([k, v]) => `${k} ${v}`).join(', ')}${Object.keys(why).length ? ` | crashes: ${Object.entries(why).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}`);
  o();
};
const t0 = performance.now();
for (let k = 0; k < MIN * 60 / STEP; k++) w.step(STEP);
console.log(`${MIN} sim min in ${((performance.now() - t0) / 1000).toFixed(0)} s (${(MIN * 60 / ((performance.now() - t0) / 1000)).toFixed(1)}x real time)`);
