// @ts-nocheck — debug: the drivable mask across a street: rows = along the edge a->b, columns = lateral -6..+6 m
// (+ = right of travel, route convention)
import { readFileSync } from 'node:fs';
import { Surface } from '../../src/sim/surface';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const sf = new Surface(city.asphalt);
const [ax, ay, bx, by] = process.argv[2].split(',').map(Number);
const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L, rx = -uy, ry = ux;
console.log('      ' + Array.from({ length: 25 }, (_, k) => (k % 4 === 0 ? String((k - 12) / 2).padEnd(4) : '')).join(''));
for (let d = -6; d <= Math.min(L, 30); d += 2) {
  let row = '';
  for (let k = 0; k <= 24; k++) { const off = (k - 12) / 2; row += sf.isRoad(ax + ux * d + rx * off, ay + uy * d + ry * off) ? '#' : '.'; }
  console.log(String(d).padStart(4) + '  ' + row);
}
