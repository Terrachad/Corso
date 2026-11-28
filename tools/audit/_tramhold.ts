// @ts-nocheck — debug: a drive test seed; every 10 s from t0, the trams within 60 m of a point: state and what they wait on
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
const [BR, seed, t0, t1, X, Y] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), Number(process.argv[6]), Number(process.argv[7])];
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
setupLikeApp(w, c.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
const kind = (id) => (id < 1e6 ? 'NET' : id >= 16e6 ? 'tram' : id >= PARKED_IDS ? 'parked' : 'car');
for (let k = 0; k < Math.round(t1 / STEP); k++) {
  w.step(STEP);
  if (w.time < t0 || k % 300) continue;
  for (const t of w.trams.trams) {
    const f = t.bodies[0];
    if (!t.active || Math.hypot(f.x - X, f.y - Y) > 60) continue;
    const wo = t.waitOn, o = wo && wo >= 1e6 && wo < PARKED_IDS ? w.traffic.byId.get(wo) : null;
    let s = `t ${w.time.toFixed(0)} tram ${f.id} (${f.x.toFixed(0)},${f.y.toFixed(0)}) h ${(f.h * 57.3).toFixed(0)} v ${t.v.toFixed(1)} dwell ${t.dwell.toFixed(0)} nextStop ${t.nextStop.toFixed(0)} endWait ${t.endWait} waitOn ${kind(wo)} for ${t.waitFor.toFixed(0)}`;
    if (o) s += ` | that car (${o.x.toFixed(0)},${o.y.toFixed(0)}) h ${(o.h * 57.3).toFixed(0)} v ${o.v.toFixed(1)} stuck ${o.stuck.toFixed(0)} blocker ${kind(o.blocker)} atLine ${o.atLine} aside ${o.aside.toFixed(1)}`;
    if (wo && wo < 1e6) s += ` | NET at (${w.hero.x.toFixed(0)},${w.hero.y.toFixed(0)})`;
    console.log(s);
  }
}
// at the end: the waited-on car's offset from the tram's path ahead (Trams.pathAhead) and from the tram's axis
for (const t of w.trams.trams) {
  const f = t.bodies[0];
  if (!t.active || Math.hypot(f.x - X, f.y - Y) > 60 || !t.waitOn || t.waitOn >= 16e6) continue;
  const o = w.traffic.byId.get(t.waitOn); if (!o) continue;
  const buf = new Float64Array(26); const n = f.pathAhead(buf, 2);
  let best = 1e9; for (let k = 0; k < n; k++) best = Math.min(best, Math.hypot(buf[k * 2] - o.x, buf[k * 2 + 1] - o.y));
  const hx = Math.cos(f.h), hy = Math.sin(f.h), ox = o.x - f.x, oy = o.y - f.y;
  console.log(`END tram ${f.id}: car ${o.id} along ${(ox * hx + oy * hy).toFixed(1)} side ${(-ox * hy + oy * hx).toFixed(2)} m from the tram's axis; nearest to its path ${best.toFixed(2)} m; car lateral on its lane ${o.route ? '' : ''}aside ${o.aside.toFixed(2)}`);
}
