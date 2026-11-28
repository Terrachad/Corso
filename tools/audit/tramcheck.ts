// @ts-nocheck — trams as the app runs them: cars overlapping trams (by angle, in view or not), and tram jumps.
//   npx tsx tools/audit/tramcheck.ts [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const MIN = Number(process.argv[2] ?? 10), SEEDS = (process.argv[3] ?? '1,2').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const kinds = {}, examples = []; let contacts = 0, inView = 0, jumps = 0, tramSeconds = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const touching = new Set(), lastFront = new Map();
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero;
    for (const t of w.trams.trams) {
      const f = t.bodies[0];
      if (!t.active) { lastFront.delete(t); continue; }
      tramSeconds += STEP;
      const lf = lastFront.get(t);
      if (lf && Math.hypot(f.x - lf[0], f.y - lf[1]) > 3) { jumps++; if (examples.length < 30) examples.push(`JUMP seed ${seed} t ${w.time.toFixed(0)} tram ${f.id} ${Math.hypot(f.x - lf[0], f.y - lf[1]).toFixed(1)} m at (${f.x.toFixed(0)},${f.y.toFixed(0)}) d-hero ${Math.hypot(f.x - h.x, f.y - h.y).toFixed(0)}`); }
      lastFront.set(t, [f.x, f.y]);
      const now = new Set();
      for (const b of t.bodies) {
        for (const c of w.traffic.cars) {
          if (!c.active || Math.hypot(c.x - b.x, c.y - b.y) > 4.2) continue;
          // car rectangle vs body circle pair: same test as Obstacles (two circles R 1.05, ±1.15 m)
          let hit = false;
          for (const s of [-1, 1]) for (const u of [-1, 1]) {
            const dx = c.x + Math.cos(c.h) * 1.15 * s - (b.x + Math.cos(b.h) * 1.15 * u), dy = c.y + Math.sin(c.h) * 1.15 * s - (b.y + Math.sin(b.h) * 1.15 * u);
            if (dx * dx + dy * dy < 4 * 1.05 * 1.05 * 0.81) hit = true;
          }
          const key = `${t.bodies[0].id}:${c.id}`;
          if (!hit) continue;
          now.add(key);
          if (touching.has(key)) continue;
          touching.add(key); contacts++;
          const dh = Math.abs(Math.cos(c.h - b.h));
          const kind = dh > 0.85 ? (Math.cos(c.h - b.h) > 0 ? 'same way' : 'head-on') : 'crossing';
          const view = Math.hypot(c.x - h.x, c.y - h.y) < 150; if (view) inView++;
          const k2 = `${kind}${view ? ' (in view)' : ''} | car v ${c.v > 0.3 ? 'moving' : 'still'} | tram ${t.v > 0.3 ? 'moving' : 'still'} | body ${t.bodies.indexOf(b) === 0 ? 'front' : 'side/rear'}`;
          kinds[k2] = (kinds[k2] ?? 0) + 1;
          if (examples.length < 30 && (!process.env.ONLY || k2.startsWith(process.env.ONLY)) && (!process.env.VIEW || view)) { const dx = c.x - t.bodies[0].x, dy = c.y - t.bodies[0].y, th = t.bodies[0].h; examples.push(`seed ${seed} t ${w.time.toFixed(0)} ${k2} car ${c.id} v${c.v.toFixed(1)} acc ${c.acc?.toFixed(1)} bl ${c.blocker} gap ${c.gap?.toFixed(1)} aside ${c.aside.toFixed(2)} | tram v${t.v.toFixed(1)} waitOn ${t.waitOn} | car from tram front: along ${(dx * Math.cos(th) + dy * Math.sin(th)).toFixed(1)} side ${(dy * Math.cos(th) - dx * Math.sin(th)).toFixed(1)} | street ${c.route.names ? '' : ''}`); }
        }
      }
      // forget pairs no longer touching
      // (by the same overlap test: a distance rule let a pair standing 3.24 m apart, still overlapping, count every frame)
      for (const key of [...touching]) { const [tid] = key.split(':').map(Number); if (tid === t.bodies[0].id && !now.has(key)) touching.delete(key); }
    }
  }
}
console.log(`tram-hours ${(tramSeconds / 3600).toFixed(1)}: car-tram contacts ${contacts} (${inView} in view), tram jumps > 3 m ${jumps}`);
console.log(Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${String(v).padStart(4)}  ${k}`).join('\n'));
console.log(examples.join('\n'));
