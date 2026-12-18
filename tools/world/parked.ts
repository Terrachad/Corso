// The parked cars a city file gives, as the app lays them (src/sim/parking.ts), counted by street.
//   node node_modules/tsx/dist/cli.mjs tools/world/parked.ts [street name ...]   (MAP_FILE=<city file>, OUT=<file>: every
//   car as x, y in dm, for the map build's parking rule: tools/lib/streets.mjs)
import './pageEnv';
import { readFileSync, writeFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';

const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const city = JSON.parse(readFileSync(MAP, 'utf8'));
const lm = city.landmarks.map(([label, x, y]: [string, number, number]) => ({ label, x: x / 10, y: y / 10 }));
const world = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain)!, lm, 1, city.bounds.map((v: number) => v / 10));
setupLikeApp(world, city.trams);
const st = world.streets, spots = (world.parked?.spots ?? []).filter((s) => !s.park);
const by = new Map<string, number>();
for (const s of spots) {
  const n = st.nearest(s.x, s.z, 30);
  let best = -1, bd = Infinity;
  if (n >= 0) for (let e = st.off[n]; e < st.off[n + 1]; e++) {
    const m = st.adj[e], ux = st.x[m] - st.x[n], uy = st.y[m] - st.y[n], l2 = ux * ux + uy * uy || 1, t = Math.max(0, Math.min(1, ((s.x - st.x[n]) * ux + (s.z - st.y[n]) * uy) / l2));
    const d = Math.hypot(s.x - st.x[n] - ux * t, s.z - st.y[n] - uy * t);
    if (d < bd) { bd = d; best = st.edgeRoad[e]; }
  }
  const name = best >= 0 && st.roadName[best] >= 0 ? city.names[st.roadName[best]] : '(no name)';
  by.set(name, (by.get(name) ?? 0) + 1);
}
console.log(`${MAP}: ${spots.length} parked cars at the kerbs, ${by.size} streets`);
for (const want of process.argv.slice(2)) console.log(`  ${want}: ${by.get(want) ?? 0}`);
if (process.env.OUT) {
  const flat: number[] = [];
  for (const s of spots) flat.push(Math.round(s.x * 10), Math.round(s.z * 10));
  writeFileSync(process.env.OUT, JSON.stringify({ note: 'kerb-side parked cars, x, y in dm', from: process.env.FROM ?? MAP, cars: flat, byStreet: Object.fromEntries([...by].sort((a, b) => b[1] - a[1])) }));
}
