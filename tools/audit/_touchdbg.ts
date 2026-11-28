// @ts-nocheck — debug: around a touch, step by step: the network car's fate and what its own overlap test says
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const [BR, seed, T] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
setupLikeApp(w, c.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
w.on((e) => { if (e.type === 'crashed') console.log(`  t ${w.time.toFixed(2)} CRASH ${e.reason}`); });
for (let k = 0; k < Math.round((T + 1) / STEP); k++) {
  w.step(STEP);
  if (w.time < T - 1) continue;
  const h = w.hero;
  w.obstacles.level = !!h.under;
  const o = w.obstacles.overlapping(h.x, h.y, h.h, h.id);
  w.obstacles.level = null;
  console.log(`t ${w.time.toFixed(2)} hero v ${h.v.toFixed(2)} fate ${h.fate} hitBy ${h.hitBy} overlap ${o} id ${h.id}`);
}
