// @ts-nocheck — where do the tight bends come from?
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { setRouteSurface } from '../../src/sim/route';
import { randomTrip } from '../../src/sim/trips';
import { Rng } from '../../src/sim/rng';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph); setRouteSurface(new Surface(city.asphalt));
const rng = new Rng(7); const b = city.bounds.map((v) => v / 10);
let shown = 0;
const turnHist = {};
for (let i = 0; i < 400 && shown < 12; i++) {
  const r = randomTrip(st, rng, city.names, { min: 250, max: 900, radius: 1500, bounds: b });
  if (!r || r.minRadius >= 3) continue;
  // find the sample and the nearest node
  let q0 = -1, mr = Infinity;
  for (let q = 2; q + 2 < r.size; q++) {
    const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)); if (area2 < 1e-6) continue;
    const R = (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy)) / (2 * area2);
    if (R < mr) { mr = R; q0 = q; }
  }
  let k = 0, kd = Infinity;
  for (let j = 0; j < r.nodes.length; j++) { const d = Math.hypot(st.x[r.nodes[j]] - r.x[q0], st.y[r.nodes[j]] - r.y[q0]); if (d < kd) { kd = d; k = j; } }
  const seg = [];
  for (let j = Math.max(1, k - 2); j <= Math.min(r.nodes.length - 2, k + 2); j++) {
    const a = r.nodes[j - 1], c = r.nodes[j], d = r.nodes[j + 1];
    const h1 = Math.atan2(st.y[c] - st.y[a], st.x[c] - st.x[a]), h2 = Math.atan2(st.y[d] - st.y[c], st.x[d] - st.x[c]);
    let t = (h2 - h1) * 57.3; while (t > 180) t -= 360; while (t < -180) t += 360;
    seg.push(`n${j}: in ${Math.hypot(st.x[c] - st.x[a], st.y[c] - st.y[a]).toFixed(1)}m turn ${t.toFixed(0)}° deg${st.degree ? st.degree(c) : ''}`);
  }
  console.log(`R ${mr.toFixed(2)} at (${r.x[q0].toFixed(0)},${r.y[q0].toFixed(0)}) node ${k}/${r.nodes.length} dist ${kd.toFixed(1)} | ${seg.join(' | ')}`);
  shown++;
}
