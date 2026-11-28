// @ts-nocheck — how far apart parallel tram tracks run: metres of track by the distance to the nearest other track
// running alongside (parallel either way), sampled every 2 m
import { readFileSync } from 'node:fs';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync(process.argv[2] ?? 'public/data/milano.json', 'utf8'));
const L = tramLines(city.trams);
const segs = [];
L.forEach((p, li) => { for (let k = 0; k + 3 < p.length; k += 2) segs.push([li, p[k], p[k + 1], p[k + 2], p[k + 3]]); });
const bins = {}; const spots = [];
L.forEach((p, li) => {
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], ay = p[k + 1], bx = p[k + 2], by = p[k + 3], len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    for (let d = 0; d < len; d += 2) {
      const x = ax + ux * d, y = ay + uy * d;
      let best = 99;
      for (const [lj, cx, cy, ex, ey] of segs) {
        if (lj === li) continue;
        if (Math.abs(cx - x) > 8 && Math.abs(ex - x) > 8) continue;
        const vx = ex - cx, vy = ey - cy, vl = Math.hypot(vx, vy) || 1;
        if (Math.abs((vx * ux + vy * uy) / vl) < 0.94) continue;
        const t = Math.max(0, Math.min(1, ((x - cx) * vx + (y - cy) * vy) / (vl * vl)));
        const q = Math.hypot(cx + vx * t - x, cy + vy * t - y);
        if (q < best) best = q;
      }
      const b = best < 0.5 ? '<0.5 (same / joining)' : best < 1.5 ? '0.5-1.5' : best < 2.0 ? '1.5-2.0' : best < 2.5 ? '2.0-2.5' : best < 2.8 ? '2.5-2.8' : best < 3.2 ? '2.8-3.2' : best < 4 ? '3.2-4' : '>4 / none';
      bins[b] = (bins[b] ?? 0) + 2;
      if (best >= 0.5 && best < 2.7) spots.push(`${x.toFixed(0)},${y.toFixed(0)} ${best.toFixed(2)}`);
    }
  }
});
for (const k of Object.keys(bins).sort()) console.log(`${k.padEnd(24)} ${bins[k]} m`);
const cells = {}; for (const s of spots) { const [x, y] = s.split(' ')[0].split(',').map(Number); const c = `${Math.round(x / 50) * 50},${Math.round(y / 50) * 50}`; cells[c] = (cells[c] ?? 0) + 2; }
console.log('close stretches by 50 m cell:', Object.entries(cells).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([c, m]) => `${c}:${m}m`).join('  '));
