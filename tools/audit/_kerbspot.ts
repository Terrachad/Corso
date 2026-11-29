// @ts-nocheck
// a kerb crash spot: replay a drive to just before the crash, then show the car's lane line round the spot against the
// asphalt (how much room the car's body has each side) and the car's last seconds. SEEDS=26 AT=157
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { CAR } from '../../src/sim/vehicle';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 26), AT = Number(process.env.AT ?? 157);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
const S = w.surface, st = w.streets;
let crashed = false;
w.on((e) => { if (e.type === 'crashed' && w.time > AT - 15) { crashed = true; console.log(`t ${w.time.toFixed(1)} CRASH ${e.reason} @${w.hero.x.toFixed(1)},${w.hero.y.toFixed(1)} h ${(w.hero.h * 57.3).toFixed(0)} v ${w.hero.v.toFixed(1)} lateral ${w.hero.lateral.toFixed(2)}`); } });
const trail = [];
while (w.time < AT + 3 && !crashed) {
  w.step(STEP);
  const h = w.hero;
  if (w.time > AT - 8 && Math.round(w.time * 2) !== Math.round((w.time - STEP) * 2)) trail.push(`  t ${w.time.toFixed(1)} @${h.x.toFixed(1)},${h.y.toFixed(1)} h ${(h.h * 57.3).toFixed(0)} v ${h.v.toFixed(1)} lat ${h.lateral.toFixed(2)} steer ${h.brain.act[h.brain.act.length - 1][0].toFixed(2)} thr ${h.brain.act[h.brain.act.length - 1][1].toFixed(2)}`);
}
console.log(trail.slice(-16).join('\n'));
const h = w.hero, r = h.route;
// room each side of the lane line: metres to the asphalt edge, left and right, every 2 m from 30 m back to 30 m on
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
const room = (x, y, nx, ny) => { for (let d = 0; d < 8; d += 0.1) if (!S.isRoad(x + nx * d, y + ny * d)) return d; return 8; };
console.log(`route round the spot (progress ${h.progress.toFixed(0)}):`);
for (let s = h.progress - 30; s <= h.progress + 30; s += 2) {
  if (s < 0 || s > r.length) continue;
  r.at(s, p, 0); r.at(Math.min(r.length, s + 0.5), q, 0);
  const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; // right normal (y south)
  const right = room(p.x, p.y, nx, ny), left = room(p.x, p.y, -nx, -ny);
  const k = r.nodeAhead(s, 0) - 1, rd = st.roadBetween(r.nodes[Math.max(0, k)], r.nodes[Math.max(1, k + 1)]);
  console.log(`  s ${s.toFixed(0)} @${p.x.toFixed(1)},${p.y.toFixed(1)} asphalt left ${left.toFixed(1)} right ${right.toFixed(1)}${Math.min(left, right) < CAR.width / 2 + 0.1 ? '  <-- TIGHT' : ''} | ${city.names[st.roadName[rd]] ?? '?'} w${st.roadWidth[rd]?.toFixed(1)} ${st.roadTwoWay[rd] ? '2way' : '1way'}`);
}
