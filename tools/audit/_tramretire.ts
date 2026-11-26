// @ts-nocheck — debug: every 'in a tram way' removal with the distances involved
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
const o = w.trams.onBlocked;
w.trams.onBlocked = (id) => { const c = w.traffic.byId.get(id); const h = w.hero; const t = w.trams.trams.find((t) => t.waitOn === id); console.log(`t ${w.time.toFixed(0)} car ${id} d-hero ${c ? Math.hypot(c.x - h.x, c.y - h.y).toFixed(0) : '?'} tramFront d-hero ${t ? Math.hypot(t.bodies[0].x - h.x, t.bodies[0].y - h.y).toFixed(0) : '?'} hero (${h.x.toFixed(0)},${h.y.toFixed(0)}) traffic.fx d ${Math.hypot(w.traffic.fx - h.x, w.traffic.fy - h.y).toFixed(0)}`); o(id); };
for (let k = 0; k < 30 * 60 / STEP; k++) w.step(STEP);
