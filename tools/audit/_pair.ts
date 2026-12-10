// @ts-nocheck
// Two cars of traffic step by step in the app's world (Castello start): overlap of their outlines, pose, what they wait
// on.   EVERY=n npx tsx tools/audit/_pair.ts <seed> <T0> <T1> <car A> <car B>
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { carOverlap } from '../../src/sim/outline';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const [seed, T0, T1, A, B] = process.argv.slice(2).map(Number);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
const a = w.traffic.cars.find((c) => c.id === A), b = w.traffic.cars.find((c) => c.id === B);
const f = (c) => `${c.id} ${c.x.toFixed(2)},${c.y.toFixed(2)} h${(c.h * 57.3).toFixed(0)} v${c.car.v.toFixed(2)} bl ${c.blocker} gap ${c.gap.toFixed(1)} ign ${c.ignore} gh ${c.ghostFor.toFixed(1)} as ${c.aside.toFixed(2)} st ${c.stuck.toFixed(1)} end ${(c.route.length - c.progress).toFixed(1)}`;
let k = 0;
while (w.time < T1) { w.step(STEP); if (w.time >= T0 && (k++ % Number(process.env.EVERY ?? 1) === 0)) console.log(w.time.toFixed(2), carOverlap(a.x, a.y, a.h, b).toFixed(3), '|', f(a), '|', f(b)); }
