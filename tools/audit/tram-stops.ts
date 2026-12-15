// @ts-nocheck — Where trams stand: the app's world (setupLikeApp, the trams 180 m apart) run for MIN minutes a seed with
// the network's car cruising, and every time a tram begins to dwell at a stop, or comes to stand at a red light, whether
// its body (its track from the front back 35 m, every 2.5 m) lies in a junction's box (the junctions' boxes as the trams
// keep clear of them, src/sim/trams.ts): at a red, a box of a junction other than the one its light governs.
// TRAM_KEEP_CLEAR=0 shows them as they were.
//   npx tsx tools/audit/tram-stops.ts [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { setPriority, constants } from 'node:os';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';

try { setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed */ }
const MIN = Number(process.argv[2] ?? 5);
const SEEDS = (process.argv[3] ?? '1,2,3').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const out = { dwells: 0, dwellInBox: 0, reds: 0, redTailInBox: 0, places: {} };
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  const tr = w.trams;
  tr.headway = 180;
  w.traffic.planBudget = 2;
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const was = new Map();
  const p = { x: 0, y: 0, hx: 0, hy: 0 };
  // the boxes the tram's body lies in (their indices), from its front back 35 m
  const boxesUnder = (t) => {
    const l = tr.lines[t.line], hit = new Set();
    for (let b = 0; b <= 35; b += 2.5) {
      const at = t.s - b * t.dir;
      if (at >= 0 && at <= l.len) { tr.point(l, at, p); const i = tr.inBox(p.x, p.y); if (i >= 0) hit.add(i); }
    }
    return hit;
  };
  for (let k = 0; k < Math.round((MIN * 60) / STEP); k++) {
    w.step(STEP);
    for (const t of tr.trams) {
      if (!t.active) { was.delete(t); continue; }
      const prev = was.get(t) ?? { dwell: 0, red: false };
      const red = t.v < 0.2 && t.dwell <= 0 && tr.lightAhead(t) < 3;
      if (t.dwell > 0 && prev.dwell <= 0) {
        out.dwells++;
        if (boxesUnder(t).size) { out.dwellInBox++; const key = `dwell ${Math.round(t.bodies[0].x / 10) * 10},${Math.round(t.bodies[0].y / 10) * 10}`; out.places[key] = (out.places[key] ?? 0) + 1; }
      }
      if (red && !prev.red) {
        out.reds++;
        // (a box of a junction its light does not govern)
        const own = new Set();
        for (const c of tr.lights?.[t.line] ?? []) own.add(c.ctrl);
        const B = tr.boxes, under = boxesUnder(t);
        if ([...under].some((i) => !own.has(B.ctrl[i]))) { out.redTailInBox++; const key = `red ${Math.round(t.bodies[0].x / 10) * 10},${Math.round(t.bodies[0].y / 10) * 10}`; out.places[key] = (out.places[key] ?? 0) + 1; }
      }
      was.set(t, { dwell: t.dwell, red });
    }
  }
}
const top = Object.entries(out.places).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log(JSON.stringify({ seeds: SEEDS, min: MIN, dwells: out.dwells, dwellInBox: out.dwellInBox, reds: out.reds, redTailInBox: out.redTailInBox, top }));
