// @ts-nocheck — debug: the drivable mask along a line (holes in the road)
import { readFileSync } from 'node:fs';
import { Surface } from '../../src/sim/surface';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const sf = new Surface(city.asphalt);
const [ax, ay, bx, by] = (process.argv[2] ?? '-1095,327,-1060,365').split(',').map(Number);
const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
for (const off of [-2, -1, 0, 1, 2]) {
  let row = '';
  for (let d = 0; d <= L; d += 1) { const x = ax + ux * d - uy * off, y = ay + uy * d + ux * off; row += sf.isRoad(x, y) ? '#' : '.'; }
  console.log(String(off).padStart(3), row);
}
