// @ts-nocheck — debug: is a validation trip's lane line on asphalt? prints every off-road stretch of the lane line
import { Surface } from '../../src/sim/surface';
import { city, validationSet } from '../train-world';
const sf = new Surface(city.asphalt);
const { routes } = validationSet();
for (const k of (process.env.ONLY ?? '8,10').split(',').map(Number)) {
  const r = routes[k];
  let off = -1;
  for (let i = 0; i < r.size; i++) {
    const road = sf.isRoad(r.x[i], r.y[i]);
    if (!road && off < 0) off = i;
    if ((road || i === r.size - 1) && off >= 0) { console.log(`#${k}: lane line off the asphalt from ${r.s[off].toFixed(0)} m to ${r.s[i].toFixed(0)} m, at ${r.x[off].toFixed(0)},${r.y[off].toFixed(0)}`); off = -1; }
  }
  // how much room the car has each side of the lane line there (asphalt half widths), near the crash point
  for (let i = 0; i < r.size; i++) if (Math.hypot(r.x[i] + 483, r.y[i] - 1615) < 8) {
    const hx = r.x[Math.min(r.size - 1, i + 1)] - r.x[i], hy = r.y[Math.min(r.size - 1, i + 1)] - r.y[i], L = Math.hypot(hx, hy) || 1, nx = -hy / L, ny = hx / L;
    let lft = 0, rgt = 0; while (lft < 8 && sf.isRoad(r.x[i] + nx * lft, r.y[i] + ny * lft)) lft += 0.1; while (rgt < 8 && sf.isRoad(r.x[i] - nx * rgt, r.y[i] - ny * rgt)) rgt += 0.1;
    console.log(`  #${k} at ${r.s[i].toFixed(0)} m (${r.x[i].toFixed(1)},${r.y[i].toFixed(1)}): asphalt ${lft.toFixed(1)} m left, ${rgt.toFixed(1)} m right of the lane line`);
  }
}
