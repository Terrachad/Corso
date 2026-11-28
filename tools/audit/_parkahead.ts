// @ts-nocheck — debug: a drive test seed up to time t; the parked cars near the network's car, measured across its
// lane line (route lateral), and the car's own sensor inputs
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
const BR = process.argv[2], seed = Number(process.argv[3]), T = Number(process.argv[4]);
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
setupLikeApp(w, c.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
for (let k = 0; k < Math.round(T / STEP); k++) w.step(STEP);
const h = w.hero, r = h.route, p = { s: 0, lat: 0, i: 0 };
console.log(`hero (${h.x.toFixed(1)},${h.y.toFixed(1)}) v ${h.v.toFixed(1)} lateral ${h.lateral.toFixed(2)} still ${h.still.toFixed(0)} progress ${h.progress.toFixed(0)}/${r.length.toFixed(0)}`);
w.obstacles.near(h.x, h.y, 25, (o) => {
  if (o.id === h.id) return;
  r.project(o.x, o.y, h.idx, p);
  console.log(`  ${o.id >= 16e6 ? 'tram' : o.id >= PARKED_IDS ? 'parked' : o.id >= 1e6 ? 'car' : 'net'} (${o.x.toFixed(1)},${o.y.toFixed(1)}) v ${o.v.toFixed(1)} along ${(p.s - h.progress).toFixed(1)} m, lateral ${p.lat.toFixed(2)} m from the lane line, rel heading ${(((o.h - h.h) * 57.3 + 540) % 360 - 180).toFixed(0)}`);
});
const inp = h.brain.act[0];
console.log('inputs', Array.from(inp).map((v) => v.toFixed(2)).join(' '));
const rd = w.streets.roadBetween(r.nodes[Math.max(0, r.nodeAhead(h.progress, 0) - 1)], r.nodes[r.nodeAhead(h.progress, 0)]);
console.log('street', rd, 'w', w.streets.roadWidth[rd], 'two-way', w.streets.roadTwoWay[rd], c.names[w.streets.roadName[rd]]);
