// Soak test of the full World as the browser runs it: cruise between landmarks with traffic.
//   npx tsx tools/soak.ts [simMinutes] [seed] [brain.json]
// Reports trips, incidents by reason, repeat failures at the same spot and time spent crawling.
import { readFileSync } from 'node:fs';
import { World, STEP } from '../src/sim/world';
import { Brain } from '../src/sim/brain';
import { Fate } from '../src/sim/agent';
import type { CityFile } from '../src/city/data';
import { setupLikeApp } from '../src/sim/appSetup';

const MINUTES = Number(process.argv[2] ?? 30);
const SEED = Number(process.argv[3] ?? 1);
const BRAIN = process.argv[4] ?? 'public/brains/milano.json';
const city: CityFile = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8')); // MAP_FILE: another city file
const brain = Brain.fromJSON(JSON.parse(readFileSync(BRAIN, 'utf8')).brain)!;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const world = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, SEED, city.bounds.map((v: number) => v / 10) as [number, number, number, number]);
if (process.env.BARE !== '1') setupLikeApp(world, city.trams); // as the app runs it (BARE=1: the old 70 cars, no trams)

const incidents: { reason: string; x: number; y: number; t: number; kmh: number; ctx: string }[] = [];
let arrivals = 0;
world.on((e) => {
  if (e.type === 'crashed') {
    const h = world.hero, r = h.route, st = world.streets;
    const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(h.progress, 0) - 1));
    const road = st.roadBetween(r.nodes[k], r.nodes[k + 1]);
    const near = world.signals.degree[r.nodes[k + 1]] >= 3 || world.signals.degree[r.nodes[k]] >= 3;
    incidents.push({ reason: e.reason, x: h.x, y: h.y, t: world.time, kmh: Math.round(h.v * 3.6), ctx: `w=${road >= 0 ? st.roadWidth[road].toFixed(1) : '?'} ${near ? 'junction' : 'street'}` });
  }
  if (e.type === 'arrived') arrivals++;
});
const start = landmarks.find((l) => l.label.includes('Castello'))!;
const first = landmarks.find((l) => l.label.includes('Duomo'))!;
world.begin(start, first);

let crawl = 0, moving = 0, still = 0, longestStill = 0;
const t0 = Date.now();
const steps = Math.round((MINUTES * 60) / STEP);
for (let i = 0; i < steps; i++) {
  world.step(STEP);
  if (world.hero.fate === Fate.Driving) {
    if (world.hero.v < 0.3) { crawl += STEP; still += STEP; longestStill = Math.max(longestStill, still); } else { moving += STEP; still = 0; }
  }
}
const byReason: Record<string, number> = {};
for (const c of incidents) byReason[c.reason] = (byReason[c.reason] ?? 0) + 1;
let repeats = 0;
for (let i = 0; i < incidents.length; i++) for (let j = 0; j < i; j++) {
  if (Math.hypot(incidents[i].x - incidents[j].x, incidents[i].y - incidents[j].y) < 15) { repeats++; break; }
}
const km = world.stats.metres / 1000;
console.log(JSON.stringify({
  simMinutes: MINUTES, seed: SEED, wallSeconds: Math.round((Date.now() - t0) / 1000),
  trips: arrivals, km: +km.toFixed(2), incidents: incidents.length, perKm: +(incidents.length / Math.max(km, 0.01)).toFixed(2),
  byReason, repeatSpots: repeats, crawlSeconds: Math.round(crawl), longestStandstill: Math.round(longestStill), movingSeconds: Math.round(moving),
}));
for (const c of incidents.slice(0, 14)) console.log(`  ${c.reason.padEnd(9)} t=${c.t.toFixed(0)}s at (${c.x.toFixed(0)}, ${c.y.toFixed(0)}) ${c.kmh} km/h ${c.ctx}`);
