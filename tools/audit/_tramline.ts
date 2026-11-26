// @ts-nocheck — debug: tram track pieces near a point, with the way trams run on them
import { readFileSync } from 'node:fs';
import { Trams } from '../../src/sim/trams';
import { tramLines } from '../../src/sim/appSetup';
const [X, Y, R] = (process.argv[2] ?? '-1101,449,25').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const t = new Trams(tramLines(city.trams), 1, 0);
t.lines.forEach((l, i) => {
  for (let k = 0; k < l.x.length - 1; k++) {
    const mx = (l.x[k] + l.x[k + 1]) / 2, my = (l.y[k] + l.y[k + 1]) / 2;
    if (Math.hypot(mx - X, my - Y) > R) continue;
    console.log(`line ${i} seg ${k} (${l.x[k].toFixed(1)},${l.y[k].toFixed(1)})->(${l.x[k + 1].toFixed(1)},${l.y[k + 1].toFixed(1)}) h${(Math.atan2(l.y[k + 1] - l.y[k], l.x[k + 1] - l.x[k]) * 57.3).toFixed(0)} way ${t.way[i]} len ${l.len.toFixed(0)}`);
  }
});
