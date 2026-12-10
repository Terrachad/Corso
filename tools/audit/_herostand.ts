// @ts-nocheck
// When the network's car stands long in the app's world (Castello start): every standing of over 30 s, where, and
// what it stands behind.   npx tsx tools/audit/_herostand.ts <min> <seeds>
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const MIN = Number(process.argv[2] ?? 10), SEEDS = (process.argv[3] ?? '1,2,3').split(',').map(Number);
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  let still = 0, reported = 0;
  w.on((e) => { if (e.type === 'crashed') console.log(`seed ${seed} t ${w.time.toFixed(1)} ${e.reason} @${w.hero.x.toFixed(0)},${w.hero.y.toFixed(0)}`); });
  while (w.time < MIN * 60) {
    w.step(STEP);
    still = w.hero.v < 0.3 ? still + STEP : 0;
    if (still > 30 && w.time - reported > 30) {
      reported = w.time;
      const lead = w.traffic.heroLead, c = w.traffic.cars.find((x) => x.id === lead);
      console.log(`seed ${seed} t ${w.time.toFixed(0)} hero still ${still.toFixed(0)} s @${w.hero.x.toFixed(1)},${w.hero.y.toFixed(1)} stopDist ${w.hero.stopDist?.toFixed(1)} lead ${lead}${c ? ` (${c.x.toFixed(1)},${c.y.toFixed(1)} v ${c.car.v.toFixed(1)} waits ${c.blocker} stuck ${c.stuck.toFixed(0)})` : ''}`);
    }
  }
}
