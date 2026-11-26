// @ts-nocheck — debug: the first steps of an Evolve generation that crashes at once
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 3, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
w.setMode('evolve'); w.startEvolution(false);
while (w.generation < 4) w.step(STEP);
const a = w.population[0];
console.log(`gen ${w.generation} ghost 0 at (${a.x.toFixed(1)},${a.y.toFixed(1)}) progress ${a.progress.toFixed(1)} fate ${a.fate} v ${a.v.toFixed(2)}`);
w.obstacles.near(a.x, a.y, 10, (b) => console.log(`  body ${b.id} at (${b.x.toFixed(1)},${b.y.toFixed(1)}) d ${Math.hypot(b.x - a.x, b.y - a.y).toFixed(1)} v ${(b.v ?? 0).toFixed(1)}${b.ghost ? ' ghost' : ''}`));
for (let k = 0; k < 3; k++) { w.step(STEP); console.log(`step ${k}: gen ${w.generation} ghost0 fate ${a.fate} at (${a.x.toFixed(1)},${a.y.toFixed(1)}) still ${a.still.toFixed(2)} hit ${w.obstacles.overlapping(a.x, a.y, a.h, a.id)}`); }
