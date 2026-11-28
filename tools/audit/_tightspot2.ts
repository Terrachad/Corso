// @ts-nocheck — debug: the same plan's lane line built without the road surface (no arc shrinking, no nudges)
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { Route, setRouteSurface } from '../../src/sim/route';
import { Surface } from '../../src/sim/surface';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
const [A, B, X, Y] = [process.argv[2], process.argv[3], Number(process.argv[4]), Number(process.argv[5])];
const a = lm.find((l) => l.label.includes(A)), b = lm.find((l) => l.label.includes(B));
const r = w.plan(w.streets.nearest(a.x, a.y, 300), b.x, b.y);
const show = (rr, tag) => { console.log(tag, 'minR', rr.minRadius.toFixed(2)); for (let q = 0; q < rr.size; q++) if (Math.hypot(rr.x[q] - X, rr.y[q] - Y) < 10) console.log(`  (${rr.x[q].toFixed(1)},${rr.y[q].toFixed(1)}) ${w.surface.isRoad(rr.x[q], rr.y[q]) ? '' : 'OFF'}`); };
setRouteSurface(null); show(new Route(w.streets, r.nodes, city.names), 'no surface');
setRouteSurface(w.surface); show(new Route(w.streets, r.nodes, city.names), 'surface');
const s = w.surface; let out = '';
for (let y = -1792; y >= -1812; y -= 1) { let row = String(y).padStart(6) + ' '; for (let x = 984; x <= 1010; x += 1) row += s.isRoad(x, y) ? '#' : '.'; out += row + '\n'; }
console.log('asphalt x 984..1010'); console.log(out);
