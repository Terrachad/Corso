import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt);
for (let i = 0; i < st.segA.length; i++) {
  const a = st.segA[i], b = st.segB[i];
  const mx = (st.x[a] + st.x[b]) / 2, my = (st.y[a] + st.y[b]) / 2;
  if (Math.hypot(mx + 1333, my - 205) > 25) continue;
  const r = st.segRoad[i];
  let on = 0, tot = 0;
  for (let t = 0; t <= 1; t += 0.1) { tot++; if (sf.isRoad(st.x[a] + (st.x[b] - st.x[a]) * t, st.y[a] + (st.y[b] - st.y[a]) * t)) on++; }
  console.log(`seg ${a}->${b} (${st.x[a].toFixed(0)},${st.y[a].toFixed(0)})->(${st.x[b].toFixed(0)},${st.y[b].toFixed(0)}) ${city.names[st.roadName[r]] ?? '-'} w=${st.roadWidth[r]} cls=${st.roadClass[r]} twoWay=${st.roadTwoWay[r]} centreOnRoad=${on}/${tot}`);
}
