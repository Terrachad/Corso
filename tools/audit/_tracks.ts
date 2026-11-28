// @ts-nocheck — debug: the tram track lines near a point, their direction and sideways offset from a heading
import { tramLines } from '../../src/sim/appSetup';
import { city, streets } from '../train-world';
const [x, y, hdeg] = process.argv.slice(2).map(Number);
const polys = tramLines(city.trams);
const h = (hdeg * Math.PI) / 180, fx = Math.cos(h), fy = Math.sin(h);
polys.forEach((p, li) => {
  let best = 1e9, bi = -1, bt = 0;
  for (let k = 0; k + 3 < p.length; k += 2) { const ax = p[k], ay = p[k + 1], bx = p[k + 2], by = p[k + 3]; const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)); const d = Math.hypot(ax + t * dx - x, ay + t * dy - y); if (d < best) { best = d; bi = k; bt = t; } }
  if (best > 8) return;
  const ax = p[bi], ay = p[bi + 1], bx = p[bi + 2], by = p[bi + 3];
  const px = ax + bt * (bx - ax), py = ay + bt * (by - ay);
  const side = -(px - x) * fy + (py - y) * fx;
  const along = Math.cos(Math.atan2(by - ay, bx - ax) - h);
  console.log(`line ${li}: ${best.toFixed(2)} m away, ${side > 0 ? 'left' : 'right'} ${Math.abs(side).toFixed(2)} m, drawn ${along > 0 ? 'our way' : 'against us'} (${along.toFixed(2)}), ${p.length / 2} points`);
});
// the street here: nearest street segment, its width and whether it is two-way
let best = 1e9, seg = -1;
for (let i = 0; i < streets.segA.length; i++) { const a = streets.segA[i], b = streets.segB[i]; const ax = streets.x[a], ay = streets.y[a], dx = streets.x[b] - ax, dy = streets.y[b] - ay, L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)); const d = Math.hypot(ax + t * dx - x, ay + t * dy - y); if (d < best) { best = d; seg = i; } }
console.log(`street segment ${seg}: ${best.toFixed(2)} m away; fields:`, Object.keys(streets).filter((k) => ArrayBuffer.isView(streets[k]) && streets[k].length === streets.segA.length).map((k) => `${k}=${streets[k][seg]}`).join(' '));
