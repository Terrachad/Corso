// @ts-nocheck
// how many one-way edges markTramEdges marks, against a dense check (every track segment indexed along its length)
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph);
const lines = tramLines(city.trams);
st.markTramEdges(lines);
let marked = 0; for (const v of st.tramEdge) marked += v;
// dense
const CELL = 10, grid = new Map();
const key = (x, y) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
lines.forEach((p, li) => { for (let k = 0; k + 3 < p.length; k += 2) { const l = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); for (let d = 0; d <= l; d += 4) { const t = l ? d / l : 0, kk = key(p[k] + (p[k + 2] - p[k]) * t, p[k + 1] + (p[k + 3] - p[k + 1]) * t); let list = grid.get(kk); if (!list) grid.set(kk, (list = [])); if (list[list.length - 2] !== li || list[list.length - 1] !== k) list.push(li, k); } } });
let dense = 0, missed = 0;
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const r = st.edgeRoad[e]; if (st.roadTwoWay[r]) continue;
  const b = st.adj[e], ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], l = Math.hypot(ux, uy); if (l < 4) continue;
  let hits = 0;
  for (const t of [0.25, 0.5, 0.75]) {
    const px = st.x[a] + ux * t, py = st.y[a] + uy * t; let found = false;
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    for (let gx = cx - 1; gx <= cx + 1 && !found; gx++) for (let gy = cy - 1; gy <= cy + 1 && !found; gy++) {
      const list = grid.get((gx + 5000) * 10000 + gy + 5000); if (!list) continue;
      for (let n = 0; n < list.length && !found; n += 2) { const p = lines[list[n]], k = list[n + 1]; const vx = p[k + 2] - p[k], vy = p[k + 3] - p[k + 1], m = Math.hypot(vx, vy); if (m < 0.5 || Math.abs((ux * vx + uy * vy) / (l * m)) < 0.9) continue; const tt = Math.max(0, Math.min(1, ((px - p[k]) * vx + (py - p[k + 1]) * vy) / (m * m))); if (Math.hypot(p[k] + vx * tt - px, p[k + 1] + vy * tt - py) < st.roadWidth[r] / 2 + 0.5) found = true; }
    }
    if (found) hits++;
  }
  if (hits >= 2) { dense++; if (!st.tramEdge[e]) missed++; }
}
console.log(`marked ${marked}, dense check ${dense}, missed by the marks ${missed}`);
