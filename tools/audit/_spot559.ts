// @ts-nocheck — debug: one parked spot and the traffic lane past it
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { Route } from '../../src/sim/route';
const ID = Number(process.argv[2] ?? 559);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), [], 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const s = w.parked.spots[ID]; console.log(`spot ${ID} at (${s.x.toFixed(1)},${s.z.toFixed(1)}) h${(s.h * 57.3).toFixed(0)}`);
for (const nodes of [[322, 323, 1274, 1275], [323, 1274, 1275], [1274, 1275]]) {
  const r = new Route(w.streets, nodes);
  let best = 1e9, at = null; for (let i = 0; i < r.size; i++) { const d = Math.hypot(r.x[i] - s.x, r.y[i] - s.z); if (d < best) { best = d; at = [r.x[i], r.y[i]]; } }
  console.log(`route ${nodes.join('>')} passes ${best.toFixed(2)} m from the spot centre at (${at[0].toFixed(1)},${at[1].toFixed(1)})`);
}
console.log('node 1274 degree', w.signals.degree[1274], 'node 323 degree', w.signals.degree[323], 'dist spot-1274', Math.hypot(s.x - w.streets.x[1274], s.z - w.streets.y[1274]).toFixed(1), 'dist spot-323', Math.hypot(s.x - w.streets.x[323], s.z - w.streets.y[323]).toFixed(1));
