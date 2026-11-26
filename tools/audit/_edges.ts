// @ts-nocheck — debug: the street graph around a point: segments, road name, width, one/two-way, ring
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const [X, Y, R] = (process.argv[2] ?? '-1028,138,70').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph);
const seen = new Set();
for (let a = 0; a < st.count; a++) for (let k = st.off[a]; k < st.off[a + 1]; k++) {
  const b = st.adj[k];
  const vx = st.x[b] - st.x[a], vy = st.y[b] - st.y[a], m2 = vx * vx + vy * vy || 1;
  const tt = Math.max(0, Math.min(1, ((X - st.x[a]) * vx + (Y - st.y[a]) * vy) / m2));
  if (Math.hypot(st.x[a] + vx * tt - X, st.y[a] + vy * tt - Y) > R) continue;
  const road = st.edgeRoad[k];
  const back = (() => { for (let q = st.off[b]; q < st.off[b + 1]; q++) if (st.adj[q] === a) return true; return false; })();
  const key = Math.min(a, b) + ':' + Math.max(a, b);
  console.log(`${a}->${b} (${st.x[a].toFixed(0)},${st.y[a].toFixed(0)})->(${st.x[b].toFixed(0)},${st.y[b].toFixed(0)}) h${(Math.atan2(st.y[b] - st.y[a], st.x[b] - st.x[a]) * 57.3).toFixed(0)} ${city.names[st.roadName[road]] ?? '?'} w${st.roadWidth[road]} ${st.roadTwoWay[road] ? 'two' : 'one'}-way${back ? ' (reverse edge exists)' : ''} ring${st.ringEdge[k]} class${st.roadClass[road]}`);
}
