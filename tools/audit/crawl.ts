// @ts-nocheck — where does the network's car crawl (0.3–2 m/s) and why? npx tsx tools/audit/crawl.ts [min] [seeds] [brain]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const MIN = Number(process.argv[2] ?? 15), SEEDS = (process.argv[3] ?? '1,2,3').split(',').map(Number), BRAIN = process.argv[4] ?? 'public/brains/milano.json';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const secs = {}, spots = {};
const add = (k, x, y) => { secs[k] = (secs[k] ?? 0) + STEP; if (k.startsWith('?')) { const key = `${Math.round(x / 20) * 20},${Math.round(y / 20) * 20}`; spots[key] = (spots[key] ?? 0) + STEP; } };
let total = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), landmarks, seed, city.bounds.map((v) => v / 10));
  w.begin(landmarks.find((l) => l.label.includes('Castello')), landmarks.find((l) => l.label.includes('Duomo')));
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP); total += STEP;
    const h = w.hero; if (h.fate !== 0) continue;
    const v = h.v, inp = h.brain.act[0];
    const stop = h.stopDist, lead = inp[14] > 0 ? (1 - inp[14]) * 30 : Infinity; // lead range ~30 m
    const bend = Math.max(Math.abs(inp[8]), Math.abs(inp[9]));
    if (v >= 2) add('moving', h.x, h.y);
    else if (v < 0.3) add(stop < 40 ? 'stopped: stop line' : lead < 15 ? 'stopped: car ahead' : '?stopped: no reason', h.x, h.y);
    else add(stop < 40 ? 'crawl: approaching stop line' : lead < 20 ? 'crawl: car ahead' : bend > 0.45 ? 'crawl: sharp bend' : Math.min(...h.rays.slice(2, 5)) < 8 ? 'crawl: something close ahead' : '?crawl: no reason', h.x, h.y);
  }
}
console.log(`total ${total.toFixed(0)} s`);
for (const [k, s] of Object.entries(secs).sort((a, b) => b[1] - a[1])) console.log(`${k.padEnd(32)} ${s.toFixed(0).padStart(5)} s  ${(100 * s / total).toFixed(1)}%`);
console.log('unexplained by spot:', Object.entries(spots).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, s]) => `${k}:${s.toFixed(0)}s`).join('  '));
