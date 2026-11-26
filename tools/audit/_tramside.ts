// @ts-nocheck — debug: which side of the street centre line trams and traffic cars run on (same convention for both)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 3, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
const st = w.streets;
const side = (x, y, h) => { // signed offset from the nearest parallel two-way street centre, + = right of travel (route convention)
  let best = 8, off = null; const hx = Math.cos(h), hy = Math.sin(h);
  for (let i = 0; i < st.segA.length; i++) {
    if (!st.roadTwoWay[st.segRoad[i]]) continue;
    const a = st.segA[i], b = st.segB[i]; const vx = st.x[b] - st.x[a], vy = st.y[b] - st.y[a], m = Math.hypot(vx, vy);
    if (m < 2 || Math.abs((hx * vx + hy * vy) / m) < 0.9) continue;
    const t = Math.max(0, Math.min(m, ((x - st.x[a]) * vx + (y - st.y[a]) * vy) / m)); const qx = st.x[a] + vx / m * t, qy = st.y[a] + vy / m * t;
    const d = Math.hypot(x - qx, y - qy); if (d < best) { best = d; off = (x - qx) * -hy + (y - qy) * hx; }
  }
  return off;
};
const tally = { tramRight: 0, tramLeft: 0, carRight: 0, carLeft: 0, leftFollowsWay: 0, leftAgainstWay: 0, leftWayless: 0 }; const ex = [];
for (let k = 0; k < 20 * 60 / STEP; k++) { w.step(STEP); if (k % 300) continue;
  for (const t of w.trams.trams) if (t.active && t.v > 1) { const f = t.bodies[2]; const o = side(f.x, f.y, f.h); if (o == null || Math.abs(o) < 0.5) continue; if (o > 0) tally.tramRight++; else { tally.tramLeft++; const wv = w.trams.way[t.line]; if (!wv) tally.leftWayless++; else if (wv === t.dir) tally.leftFollowsWay++; else tally.leftAgainstWay++; if (ex.length < 8) ex.push(`(${f.x.toFixed(0)},${f.y.toFixed(0)}) line ${t.line} way ${wv} dir ${t.dir} off ${o.toFixed(1)}`); } }
  for (const c of w.traffic.cars) if (c.active && c.v > 2) { const o = side(c.x, c.y, c.h); if (o == null || Math.abs(o) < 0.5) continue; o > 0 ? tally.carRight++ : tally.carLeft++; }
}
console.log(tally); console.log(ex.join(' | '));
