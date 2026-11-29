// @ts-nocheck
// the network's car second by second (diagnostic): driving, standing, or held by the world (waiting to be put back)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
for (const seed of (process.env.SEEDS ?? '30').split(',').map(Number)) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync(process.env.BRAIN ?? 'data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  const ev = [];
  w.on((e) => { if (e.type === 'crashed' || e.type === 'arrived') ev.push(e.type === 'crashed' ? e.reason : 'arrived'); });
  let drive = 0, standQueue = 0, standClear = 0, held = 0;
  for (let k = 0; k < Math.round(Number(process.env.MIN ?? 10) * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero;
    const isHeld = w.hold > 0 || h.fate !== 0;
    if (isHeld) held += STEP; else if (h.v >= 0.3) drive += STEP; else if (h.leadGap < 30 || h.stopDist < 30 || h.blocked) standQueue += STEP; else standClear += STEP;
    if (k % Math.round(20 / STEP) === 0) console.log(`t ${(k * STEP).toFixed(0)} @${h.x.toFixed(0)},${h.y.toFixed(0)} v ${h.v.toFixed(1)} fate ${h.fate} hold ${w.hold.toFixed(1)} still ${h.still.toFixed(0)} idle ${h.idle.toFixed(0)} lead ${h.leadGap.toFixed(1)} stop ${h.stopDist.toFixed(0)} events ${ev.splice(0).join(',')}`);
  }
  console.log(`seed ${seed}: driving ${drive.toFixed(0)} s, standing behind traffic or a line ${standQueue.toFixed(0)} s, standing with a clear way ${standClear.toFixed(0)} s, held by the world (waiting to be put back) ${held.toFixed(0)} s`);
}
