// @ts-nocheck
// how much a route's lane line bends over 8 m round a point of a drive: SEEDS=26 AT=150 FROM=1225 TO=1250
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 26);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
while (w.time < Number(process.env.AT ?? 150)) w.step(STEP);
const r = w.hero.route;
for (let q = 2; q + 2 < r.size; q++) {
  if (r.s[q] < Number(process.env.FROM ?? 1225) || r.s[q] > Number(process.env.TO ?? 1250)) continue;
  const ax = r.x[q] - r.x[q - 2], ay = r.y[q] - r.y[q - 2], bx = r.x[q + 2] - r.x[q], by = r.y[q + 2] - r.y[q];
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  const ang = Math.atan2((ax * by - ay * bx) / (la * lb), (ax * bx + ay * by) / (la * lb));
  console.log(`s ${r.s[q].toFixed(1)} @${r.x[q].toFixed(1)},${r.y[q].toFixed(1)} bend over 8 m ${ang.toFixed(2)} rad (radius ${(8 / Math.max(1e-3, Math.abs(ang))).toFixed(1)} m), chords ${la.toFixed(1)}/${lb.toFixed(1)}`);
}
