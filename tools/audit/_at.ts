// @ts-nocheck
// The app's world at a moment, to check a replay in the page (?seed=N&plans=0): the network's car and the cars within
// R m of (X, Y) at T s.   npx tsx tools/audit/_at.ts <seed> <T> <X> <Y> [R]   (env AT=x,y[,dx,dy] and AT_T as in
// tools/audit/overlaps-traffic.ts)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const [seed, T, X, Y, R = 12] = process.argv.slice(2).map(Number);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
// (START=spread: the start and first stop by seed, as tools/audit/jam-probe.ts and viewer.ts drive)
let a = lm.find((l) => l.label.includes('Castello')), b = lm.find((l) => l.label.includes('Duomo'));
if (process.env.START === 'spread') { a = lm[seed % lm.length]; b = lm[(seed * 7 + 3) % lm.length]; for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length]; }
w.begin(a, b);
const atT = Number(process.env.AT_T ?? 0);
let placed = !process.env.AT;
while (w.time < T - 1e-6) {
  if (!placed && w.time >= atT - 1e-6) { const [x, y, dx = 1, dy = 0] = process.env.AT.split(',').map(Number); w.placeHero(x, y, dx, dy); w.traffic.scatter(w.hero.x, w.hero.y, w.obstacles); if (process.env.GOTO) { const [gx, gy] = process.env.GOTO.split(',').map(Number); w.goTo({ x: gx, y: gy, label: 'goal' }); } placed = true; }
  w.step(STEP);
}
console.log(`t ${w.time.toFixed(3)} hero ${w.hero.x.toFixed(2)},${w.hero.y.toFixed(2)} h ${(w.hero.h * 57.3).toFixed(1)} crashes ${w.stats.crashes}`);
const st = w.streets;
const roadOf = (r, s) => { const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(s, 0) - 1)); const rd = st.roadBetween(r.nodes[k], r.nodes[k + 1]); return rd >= 0 ? `${city.names[st.roadName[rd]] ?? 'unnamed'} w${st.roadWidth[rd].toFixed(1)}${st.roadTwoWay[rd] ? '' : ' 1way'}` : '?'; };
for (const c of w.traffic.cars) if (c.active && Math.hypot(c.x - X, c.y - Y) < R) console.log(`  ${c.id} ${c.x.toFixed(2)},${c.y.toFixed(2)} h ${(c.h * 57.3).toFixed(1)} v ${c.car.v.toFixed(2)} waits ${c.blocker}${c.soft ? ' (soft)' : ''} gap ${c.gap.toFixed(1)} cGap ${Math.min(99, c.cGap).toFixed(1)} stuck ${c.stuck.toFixed(0)} pressed ${(c.pressed ?? 0).toFixed(1)} ignore ${c.ignore} aside ${c.aside.toFixed(2)} atLine ${c.atLine} | ${roadOf(c.route, c.progress)}`);
const hd = Math.hypot(w.hero.x - X, w.hero.y - Y);
if (hd < R) console.log(`  HERO ${w.hero.x.toFixed(2)},${w.hero.y.toFixed(2)} h ${(w.hero.h * 57.3).toFixed(1)} v ${w.hero.v.toFixed(2)} lead ${w.traffic.heroLead}`);
if (w.trams) for (const t of w.trams.trams) if (t.active) for (const b of t.bodies) if (Math.hypot(b.x - X, b.y - Y) < R) { console.log(`  TRAM ${t.bodies[0].id} body ${b.id} ${b.x.toFixed(1)},${b.y.toFixed(1)} h ${(b.h * 57.3).toFixed(0)} v ${t.v.toFixed(2)} waitOn ${t.waitOn} for ${t.waitFor.toFixed(0)}`); break; }
