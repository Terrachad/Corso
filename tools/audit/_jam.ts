// @ts-nocheck
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const [seed, T0] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
while (w.time < T0) w.step(STEP);
const h = w.hero;
const p = { s: 0, lat: 0, i: 0 };
console.log(`hero (${h.x.toFixed(0)},${h.y.toFixed(0)}) v ${h.v.toFixed(1)} still ${h.still.toFixed(0)} blocked ${h.blocked} stop ${h.stopDist.toFixed(1)} lead ${h.brain.act[0][14].toFixed(2)}`);
for (const c of w.traffic.cars) {
  if (!c.active || Math.hypot(c.x - h.x, c.y - h.y) > 40) continue;
  c.route.project(c.x, c.y, 0, p);
  console.log(`  #${c.id} (${(c.x - h.x).toFixed(0)},${(c.y - h.y).toFixed(0)}) v ${c.car.v.toFixed(1)} stuck ${c.stuck.toFixed(0)} left ${(c.route.length - c.progress).toFixed(0)} lat ${p.lat.toFixed(1)} blocker ${c.blocker} aside ${c.aside.toFixed(1)}`);
}
