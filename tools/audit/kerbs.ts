// @ts-nocheck — free road either side of the street centreline near a spot
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
const [X, Y, RR = 20] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt);
const free = (x, y, dx, dy) => { let d = 0; while (d < 15 && sf.isRoad(x + dx * d, y + dy * d)) d += 0.1; return d; };
for (let i = 0; i < st.segA.length; i++) {
  const a = st.segA[i], b = st.segB[i];
  const mx = (st.x[a] + st.x[b]) / 2, my = (st.y[a] + st.y[b]) / 2;
  if (Math.hypot(mx - X, my - Y) > RR) continue;
  let dx = st.x[b] - st.x[a], dy = st.y[b] - st.y[a]; const l = Math.hypot(dx, dy); dx /= l; dy /= l;
  const r = st.segRoad[i];
  console.log(`(${mx.toFixed(1)},${my.toFixed(1)}) ${city.names[st.roadName[r]] ?? '-'} w=${st.roadWidth[r].toFixed(1)} oneway=${!st.roadTwoWay[r]} right ${free(mx, my, -dy, dx).toFixed(1)} left ${free(mx, my, dy, -dx).toFixed(1)}`);
}
