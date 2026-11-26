// @ts-nocheck — debug: how many one-way edges are divided-road carriageways, and the ones at Cadorna
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph);
let one = 0, tw = 0; const names = {};
for (let a = 0; a < st.count; a++) for (let k = st.off[a]; k < st.off[a + 1]; k++) { const r = st.edgeRoad[k]; if (st.roadTwoWay[r]) continue; one++; if (st.twinEdge[k]) { tw++; const n = city.names[st.roadName[r]]; names[n] = (names[n] ?? 0) + 1; } }
console.log('one-way edges', one, 'twins', tw);
console.log(Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([n, c]) => `${n} ${c}`).join(' | '));
for (const [a, b] of [[16140, 16032], [16032, 16141], [4556, 16140], [16145, 4557]]) console.log(a, b, 'twin', st.isTwin(a, b));
