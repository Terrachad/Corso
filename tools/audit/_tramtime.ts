// @ts-nocheck — debug: cost of setting up trams (constructor + orient)
import { readFileSync } from 'node:fs';
import { Trams } from '../../src/sim/trams';
import { Streets } from '../../src/sim/streets';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), L = tramLines(city.trams);
for (let k = 0; k < 3; k++) { const t0 = performance.now(); const t = new Trams(L, k, 6); const t1 = performance.now(); t.orient(st); console.log('ctor', (t1 - t0).toFixed(0), 'ms, orient', (performance.now() - t1).toFixed(0), 'ms'); }
