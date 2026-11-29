// @ts-nocheck
// directed street pieces whose car lane line runs within 2.2 m of a track carrying trams the other way (or both ways)
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { laneOffset } from '../../src/sim/route';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const st = w.streets, T = w.trams, L = T.lines, way = T.way;
const CELL = 10, grid = new Map(), key = (x, y) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
L.forEach((l, li) => { for (let k = 0; k + 1 < l.x.length; k++) { const len = Math.hypot(l.x[k + 1] - l.x[k], l.y[k + 1] - l.y[k]); for (let d = 0; d <= len; d += 4) { const t = len ? d / len : 0, kk = key(l.x[k] + (l.x[k + 1] - l.x[k]) * t, l.y[k] + (l.y[k + 1] - l.y[k]) * t); let g = grid.get(kk); if (!g) grid.set(kk, (g = [])); g.push(li, k); } } });
const out = { both: 0, against: 0, sameOnly: 0 }, list = [];
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const b = st.adj[e], r = st.edgeRoad[e], W = st.roadWidth[r], two = st.roadTwoWay[r] || st.keepsRight(a, b);
  const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], l = Math.hypot(ux, uy); if (l < 4) continue;
  const hx = ux / l, hy = uy / l, nx = -hy, ny = hx, lane = laneOffset(W, two);
  let hits = 0, worst = 9, kind = '';
  for (const t of [0.25, 0.5, 0.75]) {
    const px = st.x[a] + ux * t + nx * lane, py = st.y[a] + uy * t + ny * lane;
    let best = 9, bk = '';
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
      const g = grid.get((gx + 5000) * 10000 + gy + 5000); if (!g) continue;
      for (let n = 0; n < g.length; n += 2) {
        const ln = L[g[n]], k = g[n + 1], vx = ln.x[k + 1] - ln.x[k], vy = ln.y[k + 1] - ln.y[k], m = Math.hypot(vx, vy);
        if (m < 0.5) continue; const cos = (vx * hx + vy * hy) / m; if (Math.abs(cos) < 0.9) continue;
        const wy = way[g[n]], oncoming = wy === 0 || wy * Math.sign(cos) < 0; if (!oncoming) continue;
        const tt = Math.max(0, Math.min(1, ((px - ln.x[k]) * vx + (py - ln.y[k]) * vy) / (m * m)));
        const qx = ln.x[k] + vx * tt, qy = ln.y[k] + vy * tt, along = (qx - px) * hx + (qy - py) * hy;
        if (Math.abs(along) > 1) continue;
        const d = Math.abs((qx - px) * nx + (qy - py) * ny);
        if (d < best) { best = d; bk = wy === 0 ? 'both' : 'against'; }
      }
    }
    if (best < 2.2) { hits++; worst = Math.min(worst, best); kind = bk; }
  }
  if (hits >= 2) { out[kind]++; list.push([worst, a, b, W, two, kind, city.names[st.roadName[r]]]); }
}
console.log(JSON.stringify(out), 'edges total', st.adj.length);
list.sort((p, q) => p[0] - q[0]);
for (const x of list.slice(0, 15)) console.log(`  ${x[1]}->${x[2]} track ${x[0].toFixed(1)} m from the lane, width ${x[3]}, ${x[4] ? 'keeps right/2way' : 'one-way centre'}, trams ${x[5]}, ${x[6]}`);
const byName = {}; for (const x of list) byName[x[6]] = (byName[x[6]] ?? 0) + 1;
console.log(Object.entries(byName).sort((p, q) => q[1] - p[1]).slice(0, 20).map(([k, v]) => `${k} ${v}`).join(' | '));
