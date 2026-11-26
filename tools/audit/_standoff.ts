// @ts-nocheck — debug: geometry of a tram and the car it waits for (seed, time)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const SEED = Number(process.argv[2] ?? 4), T = Number(process.argv[3] ?? 530);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
while (w.time < T) w.step(STEP);
for (const t of w.trams.trams) {
  if (!t.active || !t.waitOn || t.v > 0.2) continue;
  const c = w.traffic.byId.get(t.waitOn); if (!c) continue;
  const f = t.bodies[0], th = Math.atan2(Math.sin(f.h), Math.cos(f.h));
  const rel = (b) => { const dx = b.x - c.x, dy = b.y - c.y; return `ahead ${(dx * Math.cos(c.h) + dy * Math.sin(c.h)).toFixed(1)} side ${(dy * Math.cos(c.h) - dx * Math.sin(c.h)).toFixed(1)} same ${Math.cos(b.h - c.h).toFixed(2)}`; };
  const cb = w.traffic.byId.get(c.blocker); console.log(`tram ${f.id} waits ${t.waitFor.toFixed(0)} s on car ${c.id}: car (${c.x.toFixed(1)},${c.y.toFixed(1)}) h${(c.h * 57.3).toFixed(0)} v${c.v.toFixed(1)} stuck ${c.stuck.toFixed(0)} bl ${c.blocker} cB ${c.cBlocker} atLine ${c.atLine} gap ${c.gap.toFixed(1)} mergeYield? aside ${c.aside.toFixed(2)} | tram h${(th * 57.3).toFixed(0)}${cb ? ` | car's blocker ${cb.id} at (${cb.x.toFixed(0)},${cb.y.toFixed(0)}) v${cb.v.toFixed(1)} bl ${cb.blocker} atLine ${cb.atLine}` : ''}`);
  t.bodies.forEach((b, k) => console.log(`   body ${k} (${b.x.toFixed(1)},${b.y.toFixed(1)}) seen from the car: ${rel(b)}  waitingFor ${b.waitingFor}`));
  const dx = c.x - f.x, dy = c.y - f.y; console.log(`   car seen from the tram front: along ${(dx * Math.cos(f.h) + dy * Math.sin(f.h)).toFixed(1)} side ${(dy * Math.cos(f.h) - dx * Math.sin(f.h)).toFixed(1)}`);
}
