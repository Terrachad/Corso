// @ts-nocheck — tram track ends that join nothing (trams stop there and wait), away from the edge of the map
import { readFileSync } from 'node:fs';
import { tramLines } from '../../src/sim/appSetup';
import { Trams } from '../../src/sim/trams';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const b = c.bounds.map((v) => v / 10);
const T = new Trams(tramLines(c.trams), 1, 0) as any;
const out = [];
T.lines.forEach((l, i) => [0, 1].forEach((e) => {
  if (T.ends[i][e].length) return;
  const k = e ? l.x.length - 1 : 0, x = l.x[k], y = l.y[k];
  if (x < b[0] + 60 || x > b[2] - 60 || y < b[1] + 60 || y > b[3] - 60) return;
  out.push(`${x.toFixed(0)},${y.toFixed(0)}`);
}));
console.log(`TRACK_GAP=${process.env.TRACK_GAP ?? 3}: ${out.length} track ends joining nothing inside the map: ${out.join('  ')}`);
