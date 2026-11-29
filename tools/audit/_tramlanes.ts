// @ts-nocheck
// how many street pieces have their car lane moved off an oncoming track (Streets.markTramLanes), and by how much
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { laneOffset } from '../../src/sim/route';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const st = w.streets;
let n = 0, sum = 0; const show = [];
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const v = st.tramLane[e]; if (Number.isNaN(v)) continue;
  const b = st.adj[e], r = st.edgeRoad[e], was = laneOffset(st.roadWidth[r], st.roadTwoWay[r] || st.keepsRight(a, b));
  n++; sum += Math.abs(v - was);
  if (process.argv.includes(String(a)) || show.length < 6) show.push(`${a}->${b} ${city.names[st.roadName[r]]} w${st.roadWidth[r].toFixed(1)} lane ${was.toFixed(2)} -> ${v.toFixed(2)}`);
}
console.log(`${n} pieces moved, mean move ${(sum / n).toFixed(2)} m`);
for (const s of show) console.log('  ' + s);
