// @ts-nocheck — Autopilot plans with a bend tighter than a car can turn (DRIVABLE 3.5 m; a car's tightest circle is
// about 3.6 m): every landmark-to-landmark plan the app can make, and where the tight bends are.
//   npx tsx tools/audit/tightplans.ts
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { ROUTE_DEBUG } from '../../src/sim/route';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let n = 0, tight = 0; const spots = {};
const tightAt = (r) => {
  let best = Infinity, at = -1;
  for (let q = 2; q + 2 < r.size; q++) {
    const ax = r.x[q - 2], ay = r.y[q - 2], bx = r.x[q], by = r.y[q], cx = r.x[q + 2], cy = r.y[q + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)); if (area2 < 1e-6) continue;
    const R = (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy)) / (2 * area2);
    if (R < best) { best = R; at = q; }
  }
  return at;
};
for (const a of lm) for (const b of lm) {
  if (a === b || Math.hypot(a.x - b.x, a.y - b.y) < 500) continue;
  const from = w.streets.nearest(a.x, a.y, 300);
  ROUTE_DEBUG.on = !!process.env.WHY; ROUTE_DEBUG.corners.length = 0;
  const r = w.plan(from, b.x, b.y);
  if (!r) continue;
  n++;
  if (r.minRadius < 3.5) {
    tight++;
    const q = tightAt(r);
    const k = `${Math.round(r.x[q] / 10) * 10},${Math.round(r.y[q] / 10) * 10}`;
    spots[k] = (spots[k] ?? 0) + 1;
    const where = r.s[q] < 30 ? 'start' : r.length - r.s[q] < 30 ? 'end' : 'middle';
    spots[k + ' ' + where] = (spots[k + ' ' + where] ?? 0) + 1;
    if (spots[k] === 1) console.log(k, where, a.label, '->', b.label);
    if (process.env.WHY && spots[k] === 1) {
      // the corners of the last plan attempt near the tight spot
      const near = ROUTE_DEBUG.corners.filter((c) => Math.hypot(c.x - r.x[q], c.y - r.y[q]) < 12);
      console.log(k, JSON.stringify(near.slice(-2), (kk, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
    }
  }
}
console.log(`${n} plans, ${tight} with a bend under 3.5 m (${(100 * tight / n).toFixed(1)}%)`);
console.log(Object.entries(spots).sort((p, q) => q[1] - p[1]).slice(0, 25).map(([k, v]) => `${k}×${v}`).join('  '));
