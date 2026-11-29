// @ts-nocheck
// tunnel mouths: nodes where a tunnel road meets a road in the open, and the nearest to a point (X Y)
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
const st = w.streets, n = st.x.length;
const tun = new Uint8Array(n), open = new Uint8Array(n);
for (let a = 0; a < n; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) { const b = st.adj[e], t = st.roadTunnel[st.edgeRoad[e]]; if (t) { tun[a] = tun[b] = 1; } else { open[a] = open[b] = 1; } }
const portals = []; for (let a = 0; a < n; a++) if (tun[a] && open[a]) portals.push(a);
console.log('tunnel nodes', tun.reduce((p, v) => p + v, 0), 'portals', portals.length);
const X = Number(process.argv[2]), Y = Number(process.argv[3]);
const near = portals.map((a) => [Math.hypot(st.x[a] - X, st.y[a] - Y), a]).sort((p, q) => p[0] - q[0]).slice(0, 4);
for (const [d, a] of near) console.log(`portal ${a} @${st.x[a].toFixed(0)},${st.y[a].toFixed(0)} ${d.toFixed(0)} m away`);
// the tunnel's own nodes near the point
for (let a = 0; a < n; a++) if (tun[a] && Math.hypot(st.x[a] - X, st.y[a] - Y) < 60) console.log(`tunnel node ${a} @${st.x[a].toFixed(0)},${st.y[a].toFixed(0)} under ${w.surface.isUnder(st.x[a], st.y[a])} portal ${!!open[a]}`);
