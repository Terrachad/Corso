// @ts-nocheck — debug: a tram on a given line, its pose vs the line's direction
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const LINE = Number(process.argv[2] ?? 921);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 3, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
let shown = 0;
for (let k = 0; k < 30 * 60 / STEP && shown < 3; k++) { w.step(STEP); if (k % 60) continue;
  for (const t of w.trams.trams) { if (!t.active || t.line !== LINE) continue; const l = w.trams.lines[t.line];
    const f = t.bodies[0]; const p = { x: 0, y: 0, hx: 0, hy: 0 }; w.trams.point(l, t.s, p);
    const tr = t.trail.slice(-12).map((v) => v.toFixed(1)); console.log(`   trail tail ${tr.join(" ")} | b0 (${t.bodies[0].x.toFixed(1)},${t.bodies[0].y.toFixed(1)}) b1 (${t.bodies[1].x.toFixed(1)},${t.bodies[1].y.toFixed(1)}) mod0 h ${(t.modules[0].h * 57.3).toFixed(0)}`);
    console.log(`t ${w.time.toFixed(0)} s ${t.s.toFixed(1)}/${l.len.toFixed(0)} dir ${t.dir} v ${t.v.toFixed(1)} front (${f.x.toFixed(1)},${f.y.toFixed(1)}) point (${p.x.toFixed(1)},${p.y.toFixed(1)}) bodyH ${(f.h * 57.3).toFixed(0)} lineH ${(Math.atan2(p.hy, p.hx) * 57.3).toFixed(0)} trail0 (${t.trail[t.trail.length - 2].toFixed(1)},${t.trail[t.trail.length - 1].toFixed(1)})`); shown++; }
}
