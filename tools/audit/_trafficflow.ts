// @ts-nocheck — how the traffic around the network's car flows in the app world: share of car-time standing within
// 150 m of it, average speed, and what standing cars wait on (their blocker kind, stuck time). FLOW_SEEDS=21,22,23 the
// seeds, FLOW_JSON=1 also prints the raw car-times (to add up runs)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
let carT = 0, standT = 0, dist = 0, long = 0; const on = {};
for (const seed of (process.env.FLOW_SEEDS ?? '21,22,23').split(',').map(Number)) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  // START=next: as the app opens at ?v=next (src/main.ts): trams 180 m apart, two route searches a step, and after the
  // first trip is set the car put on the bastione (HERO_START), 1.1 km from the Castello (tools/audit/start-knots.ts)
  if (process.env.START === 'next') { if (w.trams) w.trams.headway = 180; w.traffic.planBudget = 2; }
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  if (process.env.START === 'next') w.placeHero(-634, -1160, -0.23, 0.97);
  for (let k = 0; k < Math.round(15 * 60 / STEP); k++) {
    w.step(STEP);
    if (k < 600) continue; // let it settle
    const h = w.hero;
    for (const c of w.traffic.cars) {
      if (!c.active || Math.hypot(c.x - h.x, c.y - h.y) > 150) continue;
      carT += STEP; dist += c.v * STEP;
      if (c.v < 0.3) {
        standT += STEP; if (c.stuck > 60) long += STEP;
        const b = c.blocker, kind = !b ? (c.gap > 30 ? 'no blocker (light / stop line / yielding)' : 'no blocker') : b >= 16e6 ? 'tram' : b >= 8e6 ? 'parked car' : b >= 1e6 ? 'car' : 'the network';
        on[kind] = (on[kind] ?? 0) + STEP;
      }
    }
  }
}
if (process.env.FLOW_JSON === '1') console.log(JSON.stringify({ carT, standT, long, dist, on }));
console.log(`traffic within 150 m: standing ${(100 * standT / carT).toFixed(0)}% of car-time, ${(100 * long / carT).toFixed(0)}% stuck over 60 s; average ${(3.6 * dist / carT).toFixed(1)} km/h`);
for (const [k, v] of Object.entries(on).sort((a, b) => b[1] - a[1])) console.log(`  ${(100 * v / carT).toFixed(1).padStart(5)}%  waiting on ${k}`);
