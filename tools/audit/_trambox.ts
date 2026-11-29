// @ts-nocheck
// the trams round a point, second by second: where each stands, what it waits on, its light and box: SEEDS=37 X Y FROM TO
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 37);
const [X, Y, FROM, TO] = process.argv.slice(2).map(Number);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
const T = w.trams;
for (let k = 0; w.time < TO; k++) {
  w.step(STEP);
  if (w.time < FROM || k % Math.round(5 / STEP)) continue;
  const rows = [];
  for (const t of T.trams) {
    if (!t.active) continue;
    const f = t.bodies[0];
    if (Math.hypot(f.x - X, f.y - Y) > 45) continue;
    const wo = t.waitOn, wc = wo && wo < 16_000_000 ? w.traffic.byId.get(wo) : null;
    rows.push(`tram ${f.id} @${f.x.toFixed(0)},${f.y.toFixed(0)} h ${(f.h * 57.3).toFixed(0)} v ${t.v.toFixed(1)} line ${t.line} dir ${t.dir} waitOn ${wo}${wc ? `(car @${wc.x.toFixed(0)},${wc.y.toFixed(0)} h ${(wc.car.h * 57.3).toFixed(0)} blk ${wc.blocker} st ${wc.stuck.toFixed(0)})` : ''} for ${t.waitFor.toFixed(0)} red ${T.lightAhead(t).toFixed(0)}`);
  }
  console.log(`t ${w.time.toFixed(0)}\n  ` + rows.join('\n  '));
}
