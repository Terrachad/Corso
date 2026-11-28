// @ts-nocheck — debug: every traffic car that runs into the network's car (the app removes it): how they met
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const BR = process.argv[2] ?? 'public/brains/milano.json', MIN = Number(process.argv[3] ?? 15), SEEDS = (process.argv[4] ?? '21,22,23,24,25,26').split(',').map(Number);
let n = 0;
for (const seed of SEEDS) {
  const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
  setupLikeApp(w, c.trams);
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  if (process.env.START === 'castello') { a = lm.find((l) => l.label.includes('Castello')); b = lm.find((l) => l.label.includes('Duomo')); }
  w.begin(a, b);
  // a touch: a traffic car overlapping the network's car, counted once per contact
  let touching = 0;
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero;
    w.obstacles.level = w.obstacles.underAt ? !!h.under : null; // (on its own level, as the car itself sees)
    const o = w.obstacles.overlapping(h.x, h.y, h.h, h.id);
    w.obstacles.level = null;
    if (o && o >= 1e6 && o < 8e6 && o !== touching) {
      const car = w.traffic.byId.get(o), dx = car.x - h.x, dy = car.y - h.y, fx = Math.cos(h.h), fy = Math.sin(h.h);
      n++;
      console.log(`seed ${seed} t ${w.time.toFixed(0)} at (${h.x.toFixed(0)},${h.y.toFixed(0)}): car ${(dx * fx + dy * fy).toFixed(1)} m along / ${(-dx * fy + dy * fx).toFixed(1)} m side, rel heading ${(((car.h - h.h) * 57.3 + 540) % 360 - 180).toFixed(0)}; hero v ${h.v.toFixed(1)}; car v ${car.v.toFixed(1)} cHero ${car.cHero} goFirst ${car.goFirst.toFixed(1)} gap ${car.gap.toFixed(1)}`);
    }
    touching = o && o >= 1e6 && o < 8e6 ? o : 0;
  }

}
console.log(`${n} traffic cars touched the network car in ${SEEDS.length * MIN} min`);
