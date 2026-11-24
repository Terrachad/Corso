// @ts-nocheck — re-plans like a user clicking streets: tightest bend per planned route
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brain = Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain)!;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
let tight = 0, total = 0; const rs = [];
for (const seed of [1, 2, 3]) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, seed, city.bounds.map((v) => v / 10));
  w.begin(landmarks[0], landmarks[1]);
  let rng = seed * 9973;
  const rnd = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 8 * 60; t += 0.0) {
    for (let k = 0; k < Math.round(12 / STEP); k++) w.step(STEP);
    t += 12;
    const h = w.hero;
    const a = rnd() * Math.PI * 2, d = 60 + rnd() * 300;
    if (w.goTo({ label: 'x', x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d })) {
      total++; const r = w.hero.route; rs.push(r.minRadius); if (r.minRadius < 3.5) { tight++;
        let q0 = 0, mr = 1e9; for (let q = 2; q + 2 < r.size; q++) { const ax = r.x[q-2], ay = r.y[q-2], bx = r.x[q], by = r.y[q], cx = r.x[q+2], cy = r.y[q+2]; const A = Math.abs((bx-ax)*(cy-ay)-(by-ay)*(cx-ax)); if (A < 1e-6) continue; const R = Math.hypot(bx-ax,by-ay)*Math.hypot(cx-bx,cy-by)*Math.hypot(ax-cx,ay-cy)/(2*A); if (R < mr) { mr = R; q0 = q; } }
        const ang = (Math.atan2(r.y[Math.min(r.size-1,q0+4)]-r.y[q0], r.x[Math.min(r.size-1,q0+4)]-r.x[q0]) - Math.atan2(r.y[q0]-r.y[Math.max(0,q0-4)], r.x[q0]-r.x[Math.max(0,q0-4)])) * 57.3;
        console.log(`  tight R ${mr.toFixed(1)} at s=${r.s[q0].toFixed(0)}/${r.length.toFixed(0)} (${r.x[q0].toFixed(0)},${r.y[q0].toFixed(0)}) turn ${(((ang + 540) % 360) - 180).toFixed(0)}° hero progress ${w.hero.progress.toFixed(0)}`); }
    }
  }
}
rs.sort((a, b) => a - b);
console.log(`routes ${total}, tighter than 3.5 m: ${tight} (${((100 * tight) / total).toFixed(1)}%), p10 radius ${rs[Math.floor(rs.length * 0.1)].toFixed(1)}`);
