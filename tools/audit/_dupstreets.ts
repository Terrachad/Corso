// @ts-nocheck — debug: two-way edges with a parallel same-name two-way edge within 4.5 m (one street drawn twice)
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph);
const E = [];
for (let a = 0; a < st.count; a++) for (let k = st.off[a]; k < st.off[a + 1]; k++) { const b = st.adj[k]; if (a < b && st.roadTwoWay[st.edgeRoad[k]]) E.push([a, b, st.edgeRoad[k]]); }
let n = 0, len = 0; const names = {};
for (const [a, b, r] of E) {
  const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], l = Math.hypot(ux, uy); if (l < 2) continue;
  const mx = (st.x[a] + st.x[b]) / 2, my = (st.y[a] + st.y[b]) / 2;
  for (const [c, d, q] of E) {
    if (q === r && c === a && d === b) continue;
    if (st.roadName[q] !== st.roadName[r] || c === a || c === b || d === a || d === b) continue;
    const vx = st.x[d] - st.x[c], vy = st.y[d] - st.y[c], m = Math.hypot(vx, vy); if (m < 2) continue;
    if (Math.abs(mx - (st.x[c] + st.x[d]) / 2) > 60 || Math.abs(my - (st.y[c] + st.y[d]) / 2) > 60) continue;
    if (Math.abs((ux * vx + uy * vy) / (l * m)) < 0.95) continue;
    const t = Math.max(0, Math.min(1, ((mx - st.x[c]) * vx + (my - st.y[c]) * vy) / (m * m)));
    const dist = Math.hypot(st.x[c] + vx * t - mx, st.y[c] + vy * t - my);
    if (dist < 4.5) { n++; len += l; const nm = city.names[st.roadName[r]]; names[nm] = (names[nm] ?? 0) + 1; break; }
  }
}
console.log('two-way edges', E.length, 'with a twin within 4.5 m', n, 'metres', len.toFixed(0));
console.log(Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${k} ${v}`).join(' | '));
