// @ts-nocheck — debug: a drive test seed at time t: the traffic cars standing near a point and why
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const [BR, seed, T, X, Y] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), Number(process.argv[6])];
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
setupLikeApp(w, c.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
for (let k = 0; k < Math.round(T / STEP); k++) w.step(STEP);
for (const t of w.traffic.cars) {
  if (!t.active || Math.hypot(t.x - X, t.y - Y) > 12) continue;
  const r = t.route;
  console.log(`car ${t.id} (${t.x.toFixed(1)},${t.y.toFixed(1)}) h ${(t.h * 57.3).toFixed(0)} v ${t.v.toFixed(1)} stuck ${t.stuck.toFixed(0)} blocker ${t.blocker} atLine ${t.atLine} gap ${t.gap.toFixed(1)} v0 ${t.v0.toFixed(1)} acc ${t.acc.toFixed(1)} under ${t.under} toEnd ${(r.length - t.progress).toFixed(1)} cGap ${t.cGap.toFixed(1)} cBlocker ${t.cBlocker} isUnder(here) ${w.surface.isUnder(t.x, t.y)} road ${w.surface.isRoad(t.x, t.y)}`);
}
// the parked bodies near the point, measured across the lanes of the cars there
const pp = { s: 0, lat: 0, i: 0 };
w.obstacles.near(X, Y, 15, (o) => {
  if (o.id < 8e6 || o.id >= 16e6) return;
  let s = `parked ${o.id} (${o.x.toFixed(1)},${o.y.toFixed(1)}) h ${(o.h * 57.3).toFixed(0)}`;
  for (const t of w.traffic.cars) if (t.active && Math.hypot(t.x - X, t.y - Y) <= 12) { t.route.project(o.x, o.y, t.idx, pp); s += ` | from car ${t.id}'s lane: along ${(pp.s - t.progress).toFixed(1)} lat ${pp.lat.toFixed(2)}`; }
  console.log(s);
});
for (const t of w.traffic.cars) if (t.active && Math.hypot(t.x - X, t.y - Y) <= 12) {
  const r = t.route, k = Math.max(0, r.nodeAhead(t.progress, 0) - 1), rd = w.streets.roadBetween(r.nodes[k], r.nodes[k + 1]);
  console.log(`car ${t.id} street ${c.names[w.streets.roadName[rd]]} w ${w.streets.roadWidth[rd]} two-way ${w.streets.roadTwoWay[rd]} tunnel ${w.streets.roadTunnel[rd]} keepsRight ${w.streets.keepsRight(r.nodes[k], r.nodes[k + 1])}`);
}
