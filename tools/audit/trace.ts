// @ts-nocheck — ad-hoc trace: npx tsx tools/audit/trace.ts seed t x y
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { CAR } from '../../src/sim/vehicle';
const [seed, T, X, Y] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brain = Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain)!;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const world = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, seed, city.bounds.map((v) => v / 10));
world.begin(landmarks.find((l) => l.label.includes('Castello')), landmarks.find((l) => l.label.includes('Duomo')));
const hist = new Map();
const proj = { s: 0, lat: 0, i: 0 };
const HL = CAR.length / 2 - 0.15, HW = CAR.width / 2 - 0.1;
while (world.time < T + 0.01) {
  world.step(STEP);
  for (const c of world.traffic.cars) {
    if (!c.active) continue;
    let h = hist.get(c); if (!h) hist.set(c, (h = []));
    c.route.project(c.x, c.y, c.idx, proj);
    let off = 0;
    for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]]) {
      const cx = Math.cos(c.h), cy = Math.sin(c.h);
      if (!world.surface.isRoad(c.x + cx * HL * l - cy * HW * w, c.y + cy * HL * l + cx * HW * w)) off++;
    }
    h.push({ t: world.time, x: c.x, y: c.y, h: c.h, v: c.v, s: proj.s, lat: proj.lat, wheel: c.car.wheel, off, rl: c.route.length, route: c.route });
    if (h.length > 900) h.shift();
  }
}
let best = null, bd = 1e9;
for (const [c, h] of hist) { const l = h[h.length - 1]; const d = Math.hypot(l.x - X, l.y - Y); if (d < bd) { bd = d; best = h; } }
console.log('closest car at', bd.toFixed(1), 'm');
const r = best[best.length - 1].route;
const p = { x: 0, y: 0 };
for (let i = 0; i < best.length; i += 6) {
  const e = best[i];
  if (e.route !== r) continue;
  r.at(e.s, p, 0);
  console.log(`t=${e.t.toFixed(1)} pos(${e.x.toFixed(1)},${e.y.toFixed(1)}) h=${(e.h * 57.3).toFixed(0)} v=${e.v.toFixed(1)} s=${e.s.toFixed(1)}/${e.rl.toFixed(0)} lat=${e.lat.toFixed(2)} wheel=${(e.wheel * 57.3).toFixed(0)} off=${e.off} lane(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
}
// route geometry around the last s
const s0 = best[best.length - 1].s;
for (let d = -10; d <= 30; d += 2) { const i = r.at(s0 + d, p, 0); console.log(`  route s=${(s0 + d).toFixed(0)} (${p.x.toFixed(1)},${p.y.toFixed(1)}) road=${world.surface.isRoad(p.x, p.y) ? 1 : 0}`); }
