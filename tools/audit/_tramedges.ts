// @ts-nocheck — how many one-way edges carry tram tracks
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph); st.markTramEdges(tramLines(city.trams));
let n = 0, ow = 0; const names = {};
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) { if (st.roadTwoWay[st.edgeRoad[e]]) continue; ow++; if (st.tramEdge[e]) { n++; const nm = city.names[st.roadName[st.edgeRoad[e]]]; names[nm] = (names[nm] ?? 0) + 1; } }
console.log('one-way edges', ow, 'with tram tracks', n); console.log(Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${k} ${v}`).join(' | '));
