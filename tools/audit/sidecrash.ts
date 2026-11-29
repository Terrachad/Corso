// @ts-nocheck — could the network see what it hit? For every collision of the network's car (app drive test starts),
// the other car's position over the 3 s before, measured as the car's sensors would: inside the 7-ray fan (±75°,
// 28 m from the bonnet) with no kerb in between, in the corridor straight ahead (±1.95 m, 30 m), or on its route
// ahead (the lead radar, 40 m). Prints how early each kind of sensor could first have seen it.
//   npx tsx tools/audit/sidecrash.ts [brain] [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { Fate } from '../../src/sim/agent';
import { setupLikeApp } from '../../src/sim/appSetup';
const BR = process.argv[2] ?? 'public/brains/milano.json', MIN = Number(process.argv[3] ?? 15), SEEDS = (process.argv[4] ?? '21,22,23,24').split(',').map(Number);
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const H = 90; // 3 s of history
const pp = { s: 0, lat: 0, i: 0 };
for (const seed of SEEDS) {
  const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
  setupLikeApp(w, c.trams);
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  const hist = []; // per step: hero pose, and a map id -> {x,y,h}
  let prevFate = Fate.Driving;
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero;
    const snap = new Map();
    for (const t of w.traffic.cars) if (t.active && Math.hypot(t.x - h.x, t.y - h.y) < 60) snap.set(t.id, { x: t.x, y: t.y, h: t.h, v: t.v });
    if (w.trams) for (const tr of w.trams.trams) if (tr.active) for (const q of tr.bodies) if (Math.hypot(q.x - h.x, q.y - h.y) < 60) snap.set(q.id, { x: q.x, y: q.y, h: q.h, v: q.v });
    hist.push({ x: h.x, y: h.y, h: h.h, v: h.v, route: h.route, idx: h.idx, progress: h.progress, cars: snap });
    if (hist.length > H) hist.shift();
    if (h.fate === Fate.Crashed && prevFate === Fate.Driving) {
      w.obstacles.level = !!h.under;
      const other = w.obstacles.overlapping(h.x, h.y, h.h, h.id);
      w.obstacles.level = null;
      if (other) {
        let ray = -1, corr = -1, lead = -1;
        for (let j = 0; j < hist.length; j++) {
          const s = hist[j], o = s.cars.get(other);
          if (!o) continue;
          const tBefore = (hist.length - 1 - j) * STEP;
          const fx = s.x + Math.cos(s.h) * 1.9, fy = s.y + Math.sin(s.h) * 1.9;
          const dx = o.x - fx, dy = o.y - fy, d = Math.hypot(dx, dy);
          let rel = Math.atan2(dy, dx) - s.h; while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
          // a ray at that bearing (the fan is 7 rays: count it seen if within ±10° of one and not behind a kerb)
          const near = [-75, -45, -20, 0, 20, 45, 75].some((g) => Math.abs(rel - (g * Math.PI) / 180) < (10 * Math.PI) / 180);
          if (ray < 0 && near && d - 2 < 28 && w.surface.ray(fx, fy, Math.cos(s.h + rel), Math.sin(s.h + rel), 28) >= d - 2.5) ray = tBefore;
          const along = (o.x - s.x) * Math.cos(s.h) + (o.y - s.y) * Math.sin(s.h), side = -(o.x - s.x) * Math.sin(s.h) + (o.y - s.y) * Math.cos(s.h);
          if (corr < 0 && along > 0 && along < 34 && Math.abs(side) < 1.95) corr = tBefore;
          if (lead < 0 && s.route) { s.route.project(o.x, o.y, s.idx, pp); if (Math.abs(pp.lat) < 1.9 && pp.s - s.progress > 0 && pp.s - s.progress < 44) lead = tBefore; }
        }
        const o = hist[hist.length - 1].cars.get(other) ?? { h: 0, v: 0 };
        let relh = o.h - h.h; while (relh > Math.PI) relh -= 2 * Math.PI; while (relh < -Math.PI) relh += 2 * Math.PI;
        const f = (t) => (t < 0 ? 'never' : `${t.toFixed(1)} s`);
        console.log(`seed ${seed} t ${w.time.toFixed(0)} hit ${other >= 16e6 ? 'tram' : other >= 8e6 ? 'parked' : 'car'} (its heading ${(relh * 57.3).toFixed(0)}°, v ${o.v.toFixed(1)}; mine ${h.v.toFixed(1)}): first seen by rays ${f(ray)}, corridor ${f(corr)}, lead radar ${f(lead)} before`);
      }
    }
    prevFate = h.fate;
  }
}
