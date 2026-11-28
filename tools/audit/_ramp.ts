// @ts-nocheck — debug: the street nodes near a point: tunnel or not, and whether a car can leave them without a U-turn
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8')); const st = new Streets(c.graph);
const [X, Y, R] = process.argv.slice(2).map(Number);
const through = (st as any).throughNodes();
for (let k = 0; k < st.segA.length; k++) {
  const a = st.segA[k], b = st.segB[k];
  if (Math.hypot(st.x[a] - X, st.y[a] - Y) > R) continue;
  const r = st.segRoad[k];
  console.log(`seg ${a}->${b} (${st.x[a].toFixed(0)},${st.y[a].toFixed(0)})->(${st.x[b].toFixed(0)},${st.y[b].toFixed(0)}) road ${r} ${c.names[st.roadName[r]] ?? ''} w ${st.roadWidth[r].toFixed(1)} tunnel ${st.roadTunnel[r]} two-way ${st.roadTwoWay[r]} through ${through[a] ? 1 : 0}${through[b] ? 1 : 0}`);
}
