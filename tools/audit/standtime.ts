// @ts-nocheck — how much of the time the network's car stands, and how long its long waits last (app setup)
//   npx tsx tools/audit/standtime.ts [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const MIN = Number(process.argv[2] ?? 30), SEEDS = (process.argv[3] ?? '21,22,23').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
let total = 0, standing = 0, km = 0, latSum = 0, moving = 0, hesitate = 0; const waits = [], long = [];
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  let cur = 0, at = '';
  for (let k = 0; k < MIN * 60 / STEP; k++) { w.step(STEP); const h = w.hero; total += STEP; km += h.v * STEP / 1000; latSum += Math.abs(h.lateral) * h.v * STEP; if (h.v >= 0.3) moving += STEP; else if (!h.blocked) hesitate += STEP;
    if (h.v < 0.3) { standing += STEP; if (!cur) at = `seed ${seed} t ${w.time.toFixed(0)} (${h.x.toFixed(0)},${h.y.toFixed(0)})`; cur += STEP; } else { if (cur > 60) long.push(`${cur.toFixed(0)} s from ${at}`); if (cur > 20) waits.push(cur); cur = 0; } }
  if (cur > 20) waits.push(cur); if (cur > 60) long.push(`${cur.toFixed(0)} s from ${at} (to the end)`);
}
waits.sort((a, b) => b - a);
console.log(`${(total / 60).toFixed(0)} min, ${km.toFixed(1)} km: standing ${(100 * standing / total).toFixed(0)}% of the time; waits over 20 s: ${waits.length} (over 60 s: ${waits.filter((x) => x > 60).length}, over 90 s: ${waits.filter((x) => x > 90).length}); longest ${waits.slice(0, 5).map((x) => x.toFixed(0)).join(', ')} s`);
console.log(`average ${(km / (total / 3600)).toFixed(1)} km/h overall, ${(km / (moving / 3600)).toFixed(1)} km/h while moving; standing with nothing in the way ${(100 * hesitate / total).toFixed(0)}% of the time; off the lane line ${(latSum / (km * 1000)).toFixed(2)} m on average`);
console.log(long.join(' | '));
