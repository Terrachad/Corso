// @ts-nocheck
// why the network's car is never put back: what stands within 8 m of every spot the respawn tries
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 38);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
let crashedAt = -1;
w.on((e) => { if (e.type === 'crashed' && crashedAt < 0) crashedAt = w.clock; });
for (let k = 0; k < Math.round(40 / STEP); k++) {
  w.step(STEP);
  if (crashedAt >= 0 && w.clock > crashedAt + 3) break;
}
const h = w.hero, r = h.route;
console.log(`crash at ${crashedAt.toFixed(1)} s, progress ${h.progress.toFixed(1)} of ${r.length.toFixed(0)}, hold ${w.hold}, @${h.x.toFixed(1)},${h.y.toFixed(1)} lastFail ${JSON.stringify(w.lastFail)}`);
const p = { x: 0, y: 0 };
for (let at = 0; at < 140; at += 8) {
  r.at(at, p, 0);
  const near = [];
  w.obstacles.near(p.x, p.y, 10, (o) => { if (o.id !== h.id && Math.hypot(o.x - p.x, o.y - p.y) < 8) near.push(`${o.id >= 16_000_000 ? 'tram' : o.id >= 8_000_000 ? 'parked' : o.id >= 1_000_000 ? 'car' : 'hero?'} ${Math.hypot(o.x - p.x, o.y - p.y).toFixed(1)}m v${o.v.toFixed(1)}`); });
  console.log(`  at ${at}: ${near.join(', ') || 'FREE'}`);
}
