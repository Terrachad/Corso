// @ts-nocheck — what holds up the traffic around the network's car in the app world, at the root: every standing car
// within 150 m is followed along its chain of "waiting on" to the car at the head of its queue, and the head says why
// the queue stands (a red light or stop line, giving way on a ring, a predicted crossing, a tram, the network's car, a
// loop of cars all waiting on each other, keeping a junction clear, or a head that is in fact moving off).
//   npx tsx tools/audit/jamroot.ts [brain.json] [minutes] [seeds]       (CARS=130 by default, as the app)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
const BRAIN = process.argv[2] ?? 'public/brains/milano.json', MIN = Number(process.argv[3] ?? 15), SEEDS = (process.argv[4] ?? '21,22,23').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
let carT = 0, standT = 0, dist = 0, heroT = 0, heroStand = 0, heroDist = 0, incidents = 0;
const root = {}, spots = {};
const add = (k, x, y) => {
  root[k] = (root[k] ?? 0) + STEP;
  if (x !== undefined) { const key = `${k} @ ${Math.round(x / 20) * 20},${Math.round(y / 20) * 20}`; spots[key] = (spots[key] ?? 0) + STEP; }
};
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  // START=seed: the drive test's start (a landmark and a first stop over 500 m away, by the seed), else Castello
  if (process.env.START === 'seed') {
    let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
    for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
    w.begin(a, b);
  } else w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const byId = w.traffic.byId;
  w.on((e) => { if (e.type === 'crashed' && e.reason !== 'stalled') incidents++; });
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    if (k < 600) continue;
    const h = w.hero;
    heroT += STEP; heroDist += h.v * STEP; if (h.v < 0.3) heroStand += STEP;
    for (const c of w.traffic.cars) {
      if (!c.active || Math.hypot(c.x - h.x, c.y - h.y) > 150) continue;
      carT += STEP; dist += c.v * STEP;
      if (c.v >= 0.3) continue;
      standT += STEP;
      // follow the chain to its head
      let x = c, seen = new Set([c.id]), why = '';
      for (let n = 0; n < 40; n++) {
        const b = x.blocker;
        if (!b) {
          why = x.atLine ? 'red light / stop line' : x.v >= 0.3 ? 'head moving' : x.route.length - x.progress < 4 ? 'standing at its trip end (no way on planned)' : x.gap < 30 ? 'keep junction clear' : 'no reason (gap open)';
          break;
        }
        if (b < 1_000_000) { why = 'the network car'; break; }
        if (b >= 16_000_000) {
          // what the tram itself waits on
          const t = w.trams?.trams.find((t) => t.bodies.some((q) => q.id === b));
          const wo = t?.waitOn ?? 0;
          why = !t ? 'tram' : t.v > 0.3 ? 'tram (moving)' : t.dwell > 0 ? 'tram (at a stop)' : !wo ? 'tram (standing, waiting on nothing)' : wo < 1_000_000 ? 'tram (waiting on the network car)' : wo >= 16_000_000 ? 'tram (waiting on a tram)' : wo >= PARKED_IDS ? 'tram (waiting on a parked car)' : wo === x.id || seen.has(wo) ? 'tram (waiting on this queue: deadlock)' : 'tram (waiting on another car)';
          if (t) { x = { x: t.bodies[0].x, y: t.bodies[0].y }; }
          break;
        }
        if (b >= PARKED_IDS) { why = 'parked car'; break; }
        const o = byId.get(b);
        if (!o || !o.active) { why = 'gone car'; break; }
        if (seen.has(o.id)) { why = 'loop of cars'; break; }
        seen.add(o.id);
        // what kind of wait links x to o
        if (x.soft && x.blocker === x.cBlocker) { if (o.v >= 0.3) { why = 'predicted crossing (other moving)'; break; } }
        if (o.v >= 0.3) { why = 'head moving (queue closing up)'; break; }
        x = o;
      }
      add(why, x.x, x.y);
    }
  }
}
console.log(`${BRAIN}: ${MIN} min x ${SEEDS.length} seeds, CARS ${process.env.CARS ?? 130}`);
console.log(`traffic within 150 m: standing ${(100 * standT / carT).toFixed(0)}% of car-time; average ${(3.6 * dist / carT).toFixed(1)} km/h`);
console.log(`the network's car: ${(3.6 * heroDist / heroT).toFixed(1)} km/h, standing ${(100 * heroStand / heroT).toFixed(0)}%, ${incidents} incidents`);
console.log('standing car-time by the head of its queue:');
for (const [k, v] of Object.entries(root).sort((a, b) => b[1] - a[1])) console.log(`  ${(100 * v / carT).toFixed(1).padStart(5)}%  ${k}`);
console.log('worst spots (car-seconds):');
for (const [k, v] of Object.entries(spots).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${v.toFixed(0).padStart(6)}  ${k}`);
