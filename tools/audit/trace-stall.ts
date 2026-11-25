// @ts-nocheck — hero state around a stall: npx tsx tools/audit/trace-stall.ts seed tFrom tTo [every]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const [seed, T0, T1, EV] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain)!;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, seed, city.bounds.map((v) => v / 10));
w.on((e) => { if (e.type !== 'step') console.log(`  EVENT t=${w.time.toFixed(1)} ${JSON.stringify(e).slice(0, 160)}`); });
w.begin(landmarks.find((l) => l.label.includes('Castello')), landmarks.find((l) => l.label.includes('Duomo')));
let last = 0;
while (w.time < T1) {
  w.step(STEP);
  const h = w.hero;
  if (w.time > T0 && w.time - last >= (EV || 1)) {
    last = w.time;
    const inp = h.brain.act[0], out = h.brain.act[h.brain.act.length - 1];
    const cars = [];
    for (const c of w.traffic.cars) { const d = Math.hypot(c.x - h.x, c.y - h.y); if (d < 25) cars.push(`#${c.id}(${(c.x - h.x).toFixed(0)},${(c.y - h.y).toFixed(0)} v${c.v.toFixed(1)} st${(c.stuck ?? 0).toFixed(0)})`); }
    console.log(`t=${w.time.toFixed(1)} (${h.x.toFixed(1)},${h.y.toFixed(1)}) h=${(h.h * 57.3).toFixed(0)} v=${h.v.toFixed(2)} lat=${h.lateral.toFixed(2)} s=${h.progress.toFixed(0)}/${h.route.length.toFixed(0)} idle=${h.idle.toFixed(1)} still=${h.still.toFixed(0)} blk=${h.blocked} stop=${h.stopDist.toFixed(1)} in=${Array.from(inp).map((v) => v.toFixed(2)).join(' ')} out=${Array.from(out).map((v) => v.toFixed(2)).join(' ')} fate=${h.fate}`);
    if (cars.length) console.log('    cars ' + cars.join(' '));
  }
}
