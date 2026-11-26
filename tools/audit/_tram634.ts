// @ts-nocheck — debug: trams standing face to face near a point at time T (seed): waits, ways, reverse attempt
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const [SEED, T] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
while (w.time < T) w.step(STEP);
for (const t of w.trams.trams) { if (!t.active) continue; const f = t.bodies[0]; if (Math.hypot(f.x + 675, f.y - 246) > 60) continue;
  console.log(`tram ${w.trams.trams.indexOf(t)} line ${t.line} (len ${w.trams.lines[t.line].len.toFixed(0)}) s ${t.s.toFixed(1)} dir ${t.dir} way ${w.trams.way[t.line]} front (${f.x.toFixed(1)},${f.y.toFixed(1)}) h${(f.h * 57.3).toFixed(0)} v${t.v.toFixed(1)} dwell ${t.dwell.toFixed(1)} waitOn ${t.waitOn} for ${t.waitFor.toFixed(0)} rear (${t.trail[0].toFixed(1)},${t.trail[1].toFixed(1)})`); }
