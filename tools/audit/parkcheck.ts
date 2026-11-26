// @ts-nocheck — parked cars vs lanes: (1) lane lines of random routes passing a parked car closer than the two
// half widths, (2) traffic and hero bodies touching a parked car in a simulated run.  npx tsx tools/audit/parkcheck.ts
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { Route } from '../../src/sim/route';
import { randomTrip } from '../../src/sim/trips';
import { Rng } from '../../src/sim/rng';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const spots = w.parked.spots;
const grid = new Map(); const key = (x, y) => (Math.floor(x / 10) + 5000) * 10000 + Math.floor(y / 10) + 5000;
spots.forEach((s, i) => { const k = key(s.x, s.z); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); });
const nearSpot = (x, y, r) => { let best = 1e9, bi = -1; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of grid.get(key(x + i * 10, y + j * 10)) ?? []) { const s = spots[k]; const d = Math.hypot(s.x - x, s.z - y); if (d < best) { best = d; bi = k; } } return best < r ? bi : -1; };
// (1) lane lines: the lane point closer than 1.78 m to a parked car's centre line (both half widths) is a hit
const rng = new Rng(5); const B = city.bounds.map((v) => v / 10); const hit = new Set(); let samples = 0; const ex = [];
for (let n = 0; n < 3000; n++) {
  const t = randomTrip(w.streets, rng, city.names, { min: 200, max: 1500, radius: 2500, bounds: B }); if (!t) continue;
  const r = t; for (let i = 0; i < r.size; i += 2) { samples++;
    const x = r.x[i], y = r.y[i];
    const k = nearSpot(x, y, 3); if (k < 0) continue;
    const s = spots[k]; const dx = x - s.x, dy = y - s.z; const lat = Math.abs(dy * Math.cos(s.h) - dx * Math.sin(s.h)), lon = Math.abs(dx * Math.cos(s.h) + dy * Math.sin(s.h));
    if (lat < 1.78 && lon < 3.66) { if (!hit.has(k) && ex.length < 8) ex.push(`spot ${k} (${s.x.toFixed(0)},${s.z.toFixed(0)}) lane ${lat.toFixed(2)} m off its axis`); hit.add(k); }
  }
}
console.log(`parked spots ${spots.length}; lane samples ${samples}; spots a lane runs through: ${hit.size}`);
console.log(ex.join('\n'));
// (2) a run: traffic and the hero touching parked cars
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
const touched = new Set(); let heroHits = 0;
w.on((e) => { if (e.type === 'crashed') { const k = nearSpot(w.hero.x, w.hero.y, 4); if (k >= 0) heroHits++; } });
for (let k = 0; k < 10 * 60 / STEP; k++) { w.step(STEP); if (k % 3) continue;
  for (const c of w.traffic.cars) { if (!c.active) continue; const s = nearSpot(c.x, c.y, 3.2); if (s < 0) continue; const sp = spots[s];
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const dx = c.x + Math.cos(c.h) * 1.15 * a - (sp.x + Math.cos(sp.h) * 1.15 * b), dy = c.y + Math.sin(c.h) * 1.15 * a - (sp.z + Math.sin(sp.h) * 1.15 * b); if (dx * dx + dy * dy < 1.89 * 1.89) touched.add(`${c.id}:${s}`); } } }
console.log(`10 min run: traffic cars touching a parked car (pairs) ${touched.size}; hero crashes next to a parked car ${heroHits}`);
