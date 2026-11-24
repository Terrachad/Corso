// @ts-nocheck — hero trace before an incident: npx tsx tools/audit/trace-hero.ts seed t
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const [seed, T] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain)!;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, seed, city.bounds.map((v) => v / 10));
w.begin(landmarks.find((l) => l.label.includes('Castello')), landmarks.find((l) => l.label.includes('Duomo')));
const p = { x: 0, y: 0 }, proj = { s: 0, lat: 0, i: 0 };
let last = 0;
while (w.time < T + 1) {
  w.step(STEP);
  const h = w.hero;
  if (w.time > T - 9 && w.time - last >= 0.5) {
    last = w.time;
    const r = h.route;
    r.project(h.x, h.y, 0, proj);
    console.log(`t=${w.time.toFixed(1)} (${h.x.toFixed(1)},${h.y.toFixed(1)}) h=${(h.h * 57.3).toFixed(0)} v=${h.v.toFixed(1)} lat=${h.lateral.toFixed(2)} s=${h.progress.toFixed(0)} stop=${h.stopDist.toFixed(1)} rays=${h.rays.map(r=>r.toFixed(0)).join('/')} fate=${h.fate} onRoad=${h.onRoad(w.surface)} steer=${h.car.steerCmd.toFixed(2)} thr=${h.car.throttle.toFixed(2)} minR=${r.minRadius.toFixed(1)}`);
  }
}
const r = w.hero.route; const S = w.hero.progress;
for (let d = -16; d <= 24; d += 2) { r.at(S + d, p, 0); console.log(`  lane s=${(S + d).toFixed(0)} (${p.x.toFixed(1)},${p.y.toFixed(1)}) road=${w.surface.isRoad(p.x, p.y) ? 1 : 0}`); }
