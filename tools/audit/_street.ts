// @ts-nocheck
// the street pieces near a point: width, two-way, name (X Y)
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
const X = Number(process.argv[2]), Y = Number(process.argv[3]);
const st = w.streets;
const seen = new Set();
for (let a = 0; a < st.x.length; a++) {
  for (let e = st.off[a]; e < st.off[a + 1]; e++) {
    const b = st.adj[e], rd = st.edgeRoad[e]; if (rd < 0 || seen.has(rd + ':' + Math.min(a, b))) continue;
    const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], ll = ux * ux + uy * uy || 1;
    const t = Math.max(0, Math.min(1, ((X - st.x[a]) * ux + (Y - st.y[a]) * uy) / ll));
    const d = Math.hypot(st.x[a] + ux * t - X, st.y[a] + uy * t - Y);
    if (d < 12) { seen.add(rd + ':' + Math.min(a, b)); console.log(`${a}->${b} d ${d.toFixed(1)} width ${st.roadWidth[rd]} twoWay ${st.roadTwoWay[rd]} keepsRight ${st.keepsRight(a, b)} name ${city.names[st.roadName[rd]] ?? st.roadName[rd]} class ${st.roadClass[rd]}`); }
  }
}
