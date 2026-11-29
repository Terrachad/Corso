// @ts-nocheck
// everything round the network's car at a moment of a drive: SEEDS=40 AT=657 R=25
// cars: position relative to the car (fwd, left), heading, speed, what they wait on, their road and level; trams too
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 40), AT = Number(process.env.AT ?? 657), R = Number(process.env.R ?? 25);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
w.on((e) => { if (e.type === 'crashed' && w.clock > AT - 120) console.log(`t ${w.clock.toFixed(1)} crashed ${e.reason} @${w.hero.x.toFixed(1)},${w.hero.y.toFixed(1)}`); });
while (w.clock < AT) w.step(STEP);
const st = w.streets, h = w.hero;
const roadOf = (r, s) => {
  if (!r) return '-';
  const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(s, 0) - 1));
  const a = r.nodes[k], b = r.nodes[k + 1];
  for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.adj[e] === b) { const rd = st.edgeRoad[e]; return `${city.names[st.roadName[rd]] ?? '?'} w${st.roadWidth[rd].toFixed(1)} ${st.roadTwoWay[rd] ? '2way' : '1way'}${st.roadTunnel[rd] ? ' TUNNEL' : ''} (${a}->${b})`; }
  return `(${a}->${b})`;
};
const hx = Math.cos(h.h), hy = Math.sin(h.h);
const rel = (x, y) => `fwd ${((x - h.x) * hx + (y - h.y) * hy).toFixed(1)} left ${(-(x - h.x) * hy + (y - h.y) * hx).toFixed(1)}`;
console.log(`t ${w.clock.toFixed(0)} HERO @${h.x.toFixed(1)},${h.y.toFixed(1)} h ${(h.h * 57.3).toFixed(0)} v ${h.v.toFixed(2)} under ${h.under} lead ${h.leadGap.toFixed(1)} corr ${h.corrGap.toFixed(1)} stop ${h.stopDist.toFixed(1)} still ${h.still.toFixed(0)} | ${roadOf(h.route, h.progress)} | trafficLead ${w.traffic.heroLead}`);
w.obstacles.near(h.x, h.y, R, (o) => {
  if (o.id === h.id || Math.hypot(o.x - h.x, o.y - h.y) > R) return;
  if (o.id >= 8_000_000 && o.id < 16_000_000) { if (Math.hypot(o.x - h.x, o.y - h.y) < 6) console.log(`  parked ${o.id} ${rel(o.x, o.y)}`); return; }
  const c = w.traffic.byId.get(o.id);
  if (c) { console.log(`  car ${o.id} ${rel(o.x, o.y)} h ${(c.car.h * 57.3).toFixed(0)} v ${c.car.v.toFixed(1)} under ${o.under} blocker ${c.blocker} soft ${c.soft} atLine ${c.atLine} gap ${c.gap.toFixed(1)} stuck ${c.stuck.toFixed(0)} ignore ${c.ignore} ghost ${c.ghostFor.toFixed(1)} aside ${c.aside.toFixed(2)} face ${c.faceHero.toFixed(0)} | ${roadOf(c.route, c.progress)}`); return; }
  if (o.id >= 16_000_000 && o.id % 16 === 0) {
    const T = w.trams, t = T.trams[Math.floor(o.id / 16) - 1_000_000];
    console.log(`  TRAM ${o.id} front ${rel(t.bodies[0].x, t.bodies[0].y)} h ${(t.bodies[0].h * 57.3).toFixed(0)} v ${t.v.toFixed(1)} line ${t.line} dir ${t.dir} dwell ${t.dwell.toFixed(0)} waitOn ${t.waitOn} for ${t.waitFor.toFixed(0)} light ${T.lightAhead(t).toFixed(1)} endWait ${t.endWait.toFixed(0)}`);
  }
});
if (process.env.ROUTE === '1') {
  const r = h.route, k = r.nodeAhead(h.progress, 0);
  for (let j = Math.max(0, k - 3); j < Math.min(r.nodes.length, k + 4); j++) {
    const n = r.nodes[j];
    console.log(`  route node ${n} @${st.x[n].toFixed(1)},${st.y[n].toFixed(1)} s ${r.s[r.nodeSample[j]].toFixed(0)}${j === k ? '  <- next' : ''}`);
  }
  const p = { x: 0, y: 0 }; r.at(h.progress, p, h.idx);
  console.log(`  lane line point @${p.x.toFixed(1)},${p.y.toFixed(1)}: the car is ${Math.hypot(p.x - h.x, p.y - h.y).toFixed(2)} m off it; progress ${h.progress.toFixed(0)}`);
}
