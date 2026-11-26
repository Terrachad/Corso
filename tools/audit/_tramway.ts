// @ts-nocheck — debug: how many tram tracks got a direction
import { readFileSync } from 'node:fs';
import { Trams } from '../../src/sim/trams';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const t = new Trams(tramLines(city.trams), 1, 0);
const w = t.way, L = t.lines;
let n = [0, 0, 0], len = [0, 0, 0];
for (let i = 0; i < w.length; i++) { const k = w[i] + 1; n[k]++; len[k] += L[i].len; }
console.log('dropped duplicates', t.dropped, 'lines', w.length, 'against', n[0], 'either', n[1], 'along', n[2], 'km', len.map((v) => (v / 1000).toFixed(1)));
import { Streets } from '../../src/sim/streets';
const set = t.orient(new Streets(city.graph));
const n2 = [0, 0, 0]; for (let i = 0; i < t.way.length; i++) n2[t.way[i] + 1]++;
console.log('after streets: newly set', set, 'against', n2[0], 'either', n2[1], 'along', n2[2]);
