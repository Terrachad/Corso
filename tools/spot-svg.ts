// Debug view of one spot: drivable raster, the hero's lane line and its driven path (first incident of a soak).
import { readFileSync, writeFileSync } from 'node:fs';
import { World, STEP } from '../src/sim/world';
import { Brain } from '../src/sim/brain';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain)!;
const lm = city.landmarks.map(([label, x, y]: [string, number, number]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain, lm, Number(process.argv[3] ?? 2));
let hit: { x: number; y: number } | null = null;
w.on((e) => { if (e.type === 'crashed' && !hit) hit = { x: w.hero.x, y: w.hero.y }; });
w.begin(lm.find((l: any) => l.label.includes('Castello')), lm.find((l: any) => l.label.includes('Duomo')));
const trail: number[] = [];
for (let i = 0; i < 4000 && !hit; i++) { w.step(STEP); trail.push(w.hero.x, w.hero.y); }
if (!hit) { console.log('no incident'); process.exit(0); }
const { x: cx, y: cy } = hit as any;
const S = 40;
let px = '';
for (let gx = -S; gx < S; gx += 0.5) for (let gy = -S; gy < S; gy += 0.5) if (w.surface.isRoad(cx + gx, cy + gy)) px += `M${(gx + S).toFixed(1)} ${(gy + S).toFixed(1)}h0.5v0.5h-0.5z`;
const r = w.hero.route;
let lane = '';
for (let k = 0; k < r.size; k++) if (Math.abs(r.x[k] - cx) < S && Math.abs(r.y[k] - cy) < S) lane += `${lane ? 'L' : 'M'}${(r.x[k] - cx + S).toFixed(1)} ${(r.y[k] - cy + S).toFixed(1)}`;
let tr = '';
for (let k = 0; k < trail.length; k += 2) if (Math.abs(trail[k] - cx) < S && Math.abs(trail[k + 1] - cy) < S) tr += `${tr ? 'L' : 'M'}${(trail[k] - cx + S).toFixed(1)} ${(trail[k + 1] - cy + S).toFixed(1)}`;
writeFileSync('public/debug-spot.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="800" height="800"><rect width="80" height="80" fill="#eee"/><path d="${px}" fill="#9aa"/><path d="${lane}" stroke="orange" fill="none" stroke-width="0.35"/><path d="${tr}" stroke="red" fill="none" stroke-width="0.3"/><circle cx="40" cy="40" r="1" fill="none" stroke="black" stroke-width="0.2"/></svg>`);
console.log('incident at', cx.toFixed(1), cy.toFixed(1), 'v', (w.hero.v * 3.6).toFixed(0));
