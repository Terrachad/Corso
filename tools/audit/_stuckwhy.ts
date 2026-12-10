// @ts-nocheck
// Cars of traffic standing over 60 s round the network's car, and why: what they wait on, how it lies to them, and
// whether it stands in their lane outline (Traffic.inWay).   npx tsx tools/audit/_stuckwhy.ts <seed> <T> [R]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { carOverlap } from '../../src/sim/outline';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const [seed, T, R = 150] = process.argv.slice(2).map(Number);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
// (START=spread: the start and first stop by seed, as tools/audit/jam-probe.ts drives)
let a0 = lm.find((l) => l.label.includes('Castello')), b0 = lm.find((l) => l.label.includes('Duomo'));
if (process.env.START === 'spread') { a0 = lm[seed % lm.length]; b0 = lm[(seed * 7 + 3) % lm.length]; for (let k = 1; Math.hypot(a0.x - b0.x, a0.y - b0.y) < 500 && k < lm.length; k++) b0 = lm[(seed * 7 + 3 + k) % lm.length]; }
w.begin(a0, b0);
while (w.time < T) w.step(STEP);
const st = w.streets, T_ = w.traffic, byId = new Map(T_.cars.map((c) => [c.id, c]));
const roadOf = (r, s) => { const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(s, 0) - 1)); const rd = st.roadBetween(r.nodes[k], r.nodes[k + 1]); return rd >= 0 ? `${city.names[st.roadName[rd]] ?? 'unnamed'}` : '?'; };
const kinds = {};
for (const c of T_.cars) {
  if (!c.active || c.stuck < Number(process.env.STUCK ?? 60) || Math.hypot(c.x - w.hero.x, c.y - w.hero.y) > R) continue;
  const b = c.blocker;
  const o = byId.get(b);
  let rel = '';
  let way = null;
  if (T_.inWay) { w.obstacles.level = c.lvl ?? 0; const r = T_.inWay(c, w.obstacles); way = { id: r.id, gap: r.gap }; w.obstacles.level = null; }
  const bb = b >= 16e6 ? (w.trams.trams.flatMap((t) => t.bodies).find((x) => x.id === b)) : b < 1e6 ? w.hero : o;
  if (bb) { const dx = bb.x - c.x, dy = bb.y - c.y, hx = Math.cos(c.h), hy = Math.sin(c.h); rel = `ahead ${(dx * hx + dy * hy).toFixed(1)} side ${(-dx * hy + dy * hx).toFixed(1)} dh ${(((bb.h - c.h) * 57.3 + 540) % 360 - 180).toFixed(0)} depthNow ${carOverlap(c.x, c.y, c.h, bb).toFixed(2)}`; }
  const how = !b ? (c.atLine ? 'line' : 'none') : way && way.id === b ? 'inWay' : b === c.cBlocker ? 'pred' : c.soft ? 'soft' : 'lead';
  kinds[how] = (kinds[how] ?? 0) + 1;
  console.log(`${c.id} @${c.x.toFixed(1)},${c.y.toFixed(1)} h${(c.h * 57.3).toFixed(0)} stuck ${c.stuck.toFixed(0)} waits ${b} by ${how}${way?.id ? ` (inWay ${way.id} gap ${way.gap.toFixed(1)})` : ''} ${rel} | ${roadOf(c.route, c.progress)}${o ? ` -> ${o.id} waits ${o.blocker} stuck ${o.stuck.toFixed(0)}` : ''}`);
}
console.log(JSON.stringify(kinds));
