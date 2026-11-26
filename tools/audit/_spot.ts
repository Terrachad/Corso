// @ts-nocheck — debug: replay seed 2 to the Sant'Ambrogio side hit and print the cars around the hero
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const SEED = Number(process.argv[2] ?? 2), T = Number(process.argv[3] ?? 195);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
let done = false;
w.on((e) => { if (e.type === 'crashed') { console.log('CRASH', e.reason, 't', w.time.toFixed(1)); done = true; } });
const nm = (c) => { try { return city.names[c.route.names?.[c.idx]] ?? ''; } catch { return ''; } };
for (let k = 0; !done && w.time < T + 15; k++) {
  w.step(STEP);
  const h = w.hero;
  if (w.time > T - 6 && k % 6 === 0 || done) {
    const near = w.traffic.cars.filter((c) => c.active && Math.hypot(c.x - h.x, c.y - h.y) < 22)
      .map((c) => `#${c.id} (${(c.x - h.x).toFixed(1)},${(c.y - h.y).toFixed(1)}) h${(c.h * 57.3).toFixed(0)} v${c.v.toFixed(1)} st${c.stuck?.toFixed?.(0)} bl${c.blocker} ig${c.ignore}`);
    const tr = w.trams ? w.trams.trams.filter((t) => t.active).flatMap((t) => t.bodies.filter((b) => Math.hypot(b.x - h.x, b.y - h.y) < 15).slice(0, 1).map((b) => `TRAM ${b.id} (${(b.x - h.x).toFixed(1)},${(b.y - h.y).toFixed(1)}) h${(b.h * 57.3).toFixed(0)} v${t.v.toFixed(1)} wait ${t.waitOn}`)) : [];
    near.push(...tr);
    console.log(`t ${w.time.toFixed(1)} hero (${h.x.toFixed(1)},${h.y.toFixed(1)}) h${(h.h * 57.3).toFixed(0)} v${h.v.toFixed(1)} stop ${h.stopDist.toFixed(1)} | ${near.join(' | ')}`);
  }
}
