// @ts-nocheck — debug: walk the drivable graph forward from a node (arrived from prev), and try routing on from it
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8')); const st = new Streets(c.graph);
const out = (n) => { const a = []; for (let e = st.off[n]; e < st.off[n + 1]; e++) a.push(st.adj[e]); return a; };
let n = Number(process.argv[2]), prev = Number(process.argv[3]);
const n0 = n, p0 = prev;
for (let k = 0; k < 14; k++) {
  const o = out(n).filter((v) => v !== prev);
  console.log(n, `(${st.x[n].toFixed(0)},${st.y[n].toFixed(0)})`, 'out', out(n).join(','), 'road', st.roadBetween(prev, n), 'w', st.roadWidth[st.roadBetween(prev, n)]);
  if (!o.length) { console.log('dead end (only back)'); break; }
  prev = n; n = o[0];
}
for (const [gx, gy] of [[500, -1200], [-500, -1500], [0, -1000]]) { const g = st.nearest(gx, gy, 300, true); console.log('route to', gx, gy, ':', st.route(n0, g, p0, 4)?.length ?? null, '| any first move:', st.route(n0, g, -1, 4)?.length ?? null); }
