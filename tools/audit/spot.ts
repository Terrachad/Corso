// @ts-nocheck — node geometry around a spot: npx tsx tools/audit/spot.ts x y [r]
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
const [X, Y, RR = 25] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt);
for (let i = 0; i < st.segA.length; i++) {
  const a = st.segA[i], b = st.segB[i];
  const mx = (st.x[a] + st.x[b]) / 2, my = (st.y[a] + st.y[b]) / 2;
  if (Math.hypot(mx - X, my - Y) > RR) continue;
  const r = st.segRoad[i];
  console.log(`seg ${a}->${b} (${st.x[a].toFixed(1)},${st.y[a].toFixed(1)})->(${st.x[b].toFixed(1)},${st.y[b].toFixed(1)}) len ${Math.hypot(st.x[b]-st.x[a], st.y[b]-st.y[a]).toFixed(1)} ${city.names[st.roadName[r]] ?? '-'} w=${st.roadWidth[r]} twoWay=${st.roadTwoWay[r]}`);
}
// asphalt raster as ascii, 1 m cells
for (let y = Y - RR; y <= Y + RR; y += 1.5) { let row = ''; for (let x = X - RR; x <= X + RR; x += 1) row += sf.isRoad(x, y) ? '#' : '.'; console.log(row); }
