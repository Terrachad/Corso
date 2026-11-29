// @ts-nocheck
// one traffic car's whole state at a moment of a drive: SEEDS=44 AT=60 CAR=1000100
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 44), AT = Number(process.env.AT ?? 60), ID = Number(process.env.CAR ?? 1000100);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
w.on((e) => { if (e.type === 'crashed') console.log(`t ${w.clock.toFixed(1)} crashed ${e.reason} @${w.hero.x.toFixed(1)},${w.hero.y.toFixed(1)}`); });
for (let k = 0; k < Math.round(AT / STEP); k++) {
  w.step(STEP);
  const t = w.clock;
  if (process.env.EVERY && Math.abs(t / Number(process.env.EVERY) - Math.round(t / Number(process.env.EVERY))) < STEP / 2 / Number(process.env.EVERY)) {
    const c = w.traffic.byId.get(ID), h = w.hero;
    if (c) console.log(`t ${t.toFixed(1)} car @${c.x.toFixed(1)},${c.y.toFixed(1)} v ${c.car.v.toFixed(2)} blocker ${c.blocker} soft ${c.soft} gap ${c.gap.toFixed(1)} cGap ${c.cGap?.toFixed?.(1)} cHero ${c.cHero} cB ${c.cBlocker} stuck ${c.stuck.toFixed(0)} | hero @${h.x.toFixed(1)},${h.y.toFixed(1)} v ${h.v.toFixed(2)} fate ${h.fate}`);
  }
}
const c = w.traffic.byId.get(ID), h = w.hero;
const plain = {};
for (const [k, v] of Object.entries(c)) if (typeof v !== 'object' || v === null) plain[k] = typeof v === 'number' ? +v.toFixed(2) : v;
console.log(JSON.stringify(plain));
console.log(`car h ${(c.car.h * 57.3).toFixed(0)} v ${c.car.v.toFixed(2)} | hero @${h.x.toFixed(1)},${h.y.toFixed(1)} h ${(h.h * 57.3).toFixed(0)} v ${h.v.toFixed(2)} progress ${h.progress.toFixed(1)} dist ${Math.hypot(c.x - h.x, c.y - h.y).toFixed(2)}`);
