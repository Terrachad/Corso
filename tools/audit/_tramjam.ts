// @ts-nocheck — debug: trams near a spot over time (app setup), and what each waits for
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const SEED = Number(process.argv[2] ?? 4), [X, Y] = (process.argv[3] ?? '-1120,450').split(',').map(Number), T0 = Number(process.argv[4] ?? 250), T1 = Number(process.argv[5] ?? 450);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
let next = T0;
while (w.time < T1) {
  w.step(STEP);
  if (w.time < next) continue;
  next += 15;
  const h = w.hero;
  const lines = [];
  for (const t of w.trams.trams) {
    if (!t.active) continue;
    const f = t.bodies[0];
    if (Math.hypot(f.x - X, f.y - Y) > 120) continue;
    const o = w.traffic.byId.get(t.waitOn);
    const who = o ? `car ${o.id} at (${o.x.toFixed(0)},${o.y.toFixed(0)}) h${(o.h * 57.3).toFixed(0)} v${o.v.toFixed(1)} stuck ${o.stuck.toFixed(0)} aside ${o.aside.toFixed(2)} ig ${o.ignore} bl ${o.blocker} ${t.bodies.some((b) => b.id === o.blocker) ? '(THIS TRAM)' : ''} side ${(((o.y - f.y) * Math.cos(f.h) - (o.x - f.x) * Math.sin(f.h))).toFixed(1)} along ${(((o.x - f.x) * Math.cos(f.h) + (o.y - f.y) * Math.sin(f.h))).toFixed(1)}` : t.waitOn === h.id ? `HERO v${h.v.toFixed(1)}` : t.waitOn ? `body ${t.waitOn}` : '';
    lines.push(`  tram ${f.id} front (${f.x.toFixed(0)},${f.y.toFixed(0)}) h${(f.h * 57.3).toFixed(0)} v${t.v.toFixed(1)} dwell ${t.dwell.toFixed(0)} next ${t.nextStop.toFixed(0)} waitFor ${t.waitFor.toFixed(0)} ${who}`);
  }
  console.log(`t ${w.time.toFixed(0)} hero (${h.x.toFixed(0)},${h.y.toFixed(0)}) v${h.v.toFixed(1)}\n${lines.join('\n')}`);
}
