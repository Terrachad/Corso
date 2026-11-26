// @ts-nocheck — debug: list the rings the street graph finds
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const t0 = Date.now();
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(c.graph);
const names = new Map();
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.ringEdge[e]) {
  const nm = c.names[st.roadName[st.edgeRoad[e]]] ?? '?'; names.set(nm, (names.get(nm) ?? 0) + 1);
}
console.log(Date.now() - t0, 'ms', [...names].sort((a, b) => b[1] - a[1]).slice(0, 40));
