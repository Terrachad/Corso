// @ts-nocheck — debug: one landmark plan's lane line near a point: samples, radius, asphalt, route nodes and roads
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const [A, B, X, Y] = [process.argv[2], process.argv[3], Number(process.argv[4]), Number(process.argv[5])];
const a = lm.find((l) => l.label.includes(A)), b = lm.find((l) => l.label.includes(B));
const r = w.plan(w.streets.nearest(a.x, a.y, 300), b.x, b.y);
const st = w.streets;
console.log('minR', r.minRadius.toFixed(2));
for (let k = 0; k < r.nodes.length; k++) {
  const n = r.nodes[k]; if (Math.hypot(st.x[n] - X, st.y[n] - Y) > 25) continue;
  const rd = k + 1 < r.nodes.length ? st.roadBetween(n, r.nodes[k + 1]) : -1;
  console.log(`node ${n} (${st.x[n].toFixed(1)},${st.y[n].toFixed(1)}) deg ${w.signals.degree[n]} -> road ${rd} w ${rd >= 0 ? st.roadWidth[rd] : '-'} twoWay ${rd >= 0 ? st.roadTwoWay[rd] : '-'} name ${rd >= 0 && st.roadName[rd] >= 0 ? city.names[st.roadName[rd]] : ''}`);
}
for (let q = 2; q + 2 < r.size; q++) {
  if (Math.hypot(r.x[q] - X, r.y[q] - Y) > 15) continue;
  const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
  const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const R = area2 < 1e-6 ? Infinity : (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy)) / (2 * area2);
  console.log(`  s ${r.s[q].toFixed(0)} (${r.x[q].toFixed(1)},${r.y[q].toFixed(1)}) R ${R.toFixed(1)} road ${w.surface.isRoad(r.x[q], r.y[q]) ? 'yes' : 'NO'}`);
}
