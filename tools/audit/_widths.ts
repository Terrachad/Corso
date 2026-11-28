// @ts-nocheck — street widths in the graph: how many two-way streets are too narrow for two cars to pass
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8')); const st = new Streets(c.graph);
let two = 0, narrow = 0, narrowLen = 0, twoLen = 0; const h = {};
// length per road from its segments
const len = new Float64Array(st.roadWidth.length);
for (let k = 0; k < st.segA.length; k++) { const a = st.segA[k], b = st.segB[k]; len[st.segRoad[k]] += Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]); }
for (let r = 0; r < st.roadWidth.length; r++) {
  const w = Math.round(st.roadWidth[r] * 10) / 10;
  if (!st.roadTwoWay[r]) continue;
  two++; twoLen += len[r]; h[w] = (h[w] ?? 0) + len[r];
  if (st.roadWidth[r] < 4.5) { narrow++; narrowLen += len[r]; }
}
console.log('road 1972:', st.roadWidth[1972], 'two-way', st.roadTwoWay[1972]);
console.log(`two-way streets: ${two} (${(twoLen / 1000).toFixed(0)} km); under 4.5 m wide: ${narrow} (${(narrowLen / 1000).toFixed(1)} km)`);
console.log('two-way km by width:', Object.entries(h).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([w, l]) => `${w} m ${(l / 1000).toFixed(1)}`).join(', '));
