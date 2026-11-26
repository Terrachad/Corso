// @ts-nocheck — time the parking layout
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { setRouteSurface } from '../../src/sim/route';
import { parkingSpots } from '../../src/sim/parking';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt); setRouteSurface(sf);
const cross = []; for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(st.x[n], st.y[n]); }
const t0 = performance.now(); const s = parkingSpots(st, sf, tramLines(city.trams).flat(), cross); console.log('spots', s.length, 'ms', (performance.now() - t0).toFixed(0));
