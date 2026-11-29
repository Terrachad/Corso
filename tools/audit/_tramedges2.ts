// @ts-nocheck
// the tram-lane marks along a chain of nodes, in the world as the app sets it up: node ids as args
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { laneOffset } from '../../src/sim/route';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const st = w.streets, ids = process.argv.slice(2).map(Number);
for (let k = 0; k + 1 < ids.length; k++) {
  const a = ids[k], b = ids[k + 1], rd = st.roadBetween(a, b);
  const len = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
  const kr = st.keepsRight(a, b);
  console.log(`${a}->${b} len ${len.toFixed(1)} w ${st.roadWidth[rd]} twoWay ${st.roadTwoWay[rd]} keepsRight ${kr} lane ${laneOffset(st.roadWidth[rd], st.roadTwoWay[rd] || kr).toFixed(2)} ${city.names[st.roadName[rd]]}`);
}
