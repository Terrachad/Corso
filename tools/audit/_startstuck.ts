// @ts-nocheck — debug: the app drive test's start for one seed: where the car stands and what is in front of it
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const seed = Number(process.argv[2] ?? 26), BR = process.argv[3] ?? 'data-raw/champions/full-start-1126-2323.json';
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
setupLikeApp(w, c.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
console.log(`start ${a.label} -> ${b.label}; route ${w.hero.route ? w.hero.route.length.toFixed(0) + ' m' : 'NONE'}`);
w.on((e) => { if (e.type !== 'route') console.log(`  t ${w.time.toFixed(0)} event ${e.type} ${e.reason ?? e.label ?? ''}`); });
const kind = (id) => (id < 1e6 ? 'NET' : id >= 16e6 ? 'tram' : id >= PARKED_IDS ? 'parked' : 'car');
for (let k = 0; k < Math.round(240 / STEP); k++) {
  w.step(STEP);
  if (k % 300) continue;
  const h = w.hero, fx = Math.cos(h.h), fy = Math.sin(h.h);
  let best = 30, bb = null;
  w.obstacles.near(h.x, h.y, 30, (o) => { if (o.id === h.id) return; const al = (o.x - h.x) * fx + (o.y - h.y) * fy, sd = Math.abs(-(o.x - h.x) * fy + (o.y - h.y) * fx); if (al > 0 && sd < 3 && al < best) { best = al; bb = o; } });
  const t = bb && bb.id >= 1e6 && bb.id < PARKED_IDS ? w.traffic.byId.get(bb.id) : null;
  const rd = t ? (() => { const r = t.route, k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(t.progress, 0) - 1)); const q = w.streets.roadBetween(r.nodes[k], r.nodes[k + 1]); return q >= 0 ? `road w ${w.streets.roadWidth[q]} two ${w.streets.roadTwoWay[q]}` : "no road"; })() : "";
  const rel = bb ? `${rd} rel h ${(((bb.h - h.h) * 57.3 + 540) % 360 - 180).toFixed(0)} side ${(-(bb.x - h.x) * fy + (bb.y - h.y) * fx).toFixed(1)} aside ${t?.aside?.toFixed(1)} soft ${t?.soft} cBlocker ${t ? kind(t.cBlocker) : ""} contFail ${JSON.stringify(w.traffic.contFail)}` : "";
  console.log(rel); console.log(`t ${w.time.toFixed(0)} hero (${h.x.toFixed(0)},${h.y.toFixed(0)}) v ${h.v.toFixed(1)} fate ${h.fate} prog ${h.progress.toFixed(0)}/${h.route?.length.toFixed(0)} stopDist ${h.stopDist.toFixed(0)} blocked ${h.blocked} still ${h.still.toFixed(0)} ahead: ${bb ? `${kind(bb.id)} ${best.toFixed(1)} m v ${bb.v.toFixed(1)}${t ? ` stuck ${t.stuck.toFixed(0)} atEnd ${t.route.length - t.progress < 4} blocker ${kind(t.blocker)} gap ${t.gap.toFixed(1)} atLine ${t.atLine}` : ''}` : 'nothing'}`);
}
// the cars standing at their trip's end near the car: their last node, its degree, and what failed
{
  const h = w.hero;
  for (const c of w.traffic.cars) {
    if (!c.active || c.route.length - c.progress >= 4 || Math.hypot(c.x - h.x, c.y - h.y) > 40) continue;
    const n = c.route.nodes[c.route.nodes.length - 1], p = c.route.nodes[c.route.nodes.length - 2];
    const nb = []; for (let e = w.streets.off[n]; e < w.streets.off[n + 1]; e++) nb.push(w.streets.adj[e]);
    console.log(`car ${c.id} at its end: node ${n} degree ${w.signals.degree[n]}, drivable out ${nb.join(',')} (came from ${p}), stuck ${c.stuck.toFixed(0)}`);
  }
}
