// One lane the map checker flags (tools/world/check-map.ts, lane.offAsphalt or lane.building), drawn as text round the
// place it fails: the street's asphalt (#), the tunnels' and passages' surface where it is not the street's (u),
// houses standing on the ground (H, the asphalt's margin round them h), the street's centre lines (+), the lane line (o)
// and where the car's body leaves the road on it (X). With the street pieces it runs on: width, flags, the asphalt's
// width across the lane line and the room to the nearest house either side.
//   LANE=449>450>451 node node_modules/tsx/dist/cli.mjs tools/audit/simworld-lanespot.ts   (R=18: half the window, m)
import { city, surface } from '../train-world';
import { Route } from '../../src/sim/route';
import { bodyOnRoad } from '../../src/sim/vehicle';
import { Footprints, GROUND_CLEAR } from '../../src/city/placement';
import { ON_STREET } from '../../src/sim/surface';
import { st, names, roadName } from './simworld-lib';

const LANE = (process.env.LANE ?? '').split(/[>|]/).filter(Boolean).map(Number);
const R = Number(process.env.R ?? 18), RES = 0.5;
const fp = new Footprints(city.buildings);
const ins: number[][] = Array.from({ length: st.count }, () => []);
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) ins[st.adj[e]].push(a);
const outs = (v: number) => { const o: number[] = []; for (let e = st.off[v]; e < st.off[v + 1]; e++) o.push(st.adj[e]); return o; };
const cos = (a: number, b: number, c: number) => { const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], vx = st.x[c] - st.x[b], vy = st.y[c] - st.y[b]; return (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1); };
// the route as the checker builds it: one more node of the most straight-on street before and after
const [a, v, b] = LANE;
let pre = -1, bc = -2; for (const p of ins[a]) { if (p === v) continue; const c = cos(p, a, v); if (c > bc) { bc = c; pre = p; } }
let post = -1, pc = -2; if (b !== undefined) for (const n of outs(b)) { if (n === v) continue; const c = cos(v, b, n); if (c > pc) { pc = c; post = n; } }
const nodes = [...(pre >= 0 ? [pre] : []), a, v, ...(b !== undefined ? [b] : []), ...(post >= 0 && b !== undefined ? [post] : [])];
const r = new Route(st, nodes, names);
// where the body leaves the road along the lane (every 0.25 m), and the middle of it
const offs: [number, number][] = [];
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
for (let s = 0; s <= r.length; s += 0.25) if (!r.bodyAt(s)) { r.at(s, p); offs.push([p.x, p.y]); }
const cx = offs.length ? offs[Math.floor(offs.length / 2)][0] : st.x[v], cy = offs.length ? offs[Math.floor(offs.length / 2)][1] : st.y[v];
console.log(`lane ${LANE.join('>')}: route ${nodes.join('>')}, ${r.length.toFixed(1)} m, min radius ${r.minRadius.toFixed(2)}, body off the road at ${offs.length} quarter-metre steps, centred ${cx.toFixed(1)},${cy.toFixed(1)}`);
for (let k = 0; k + 1 < nodes.length; k++) {
  const rd = st.roadBetween(nodes[k], nodes[k + 1]);
  const L = Math.hypot(st.x[nodes[k + 1]] - st.x[nodes[k]], st.y[nodes[k + 1]] - st.y[nodes[k]]);
  console.log(`  ${nodes[k]}>${nodes[k + 1]}: ${roadName(rd)}, ${L.toFixed(1)} m, width ${st.roadWidth[rd]} m, class ${st.roadClass[rd]}, ${st.roadTwoWay[rd] ? 'two-way' : 'one-way'}${st.roadTunnel[rd] ? ', tunnel/passage' : ''}${st.roadAccess[rd] ? `, access ${st.roadAccess[rd]}` : ''}`);
}
// the asphalt across the lane line at its failing places, and the houses either side
for (const [x, y] of offs.filter((_, i) => i % 4 === 0).slice(0, 6)) {
  const i = r.nearestSample(x, y), j = Math.min(r.size - 1, i + 1), i0 = Math.max(0, j - 1);
  const hx = r.x[j] - r.x[i0], hy = r.y[j] - r.y[i0], hl = Math.hypot(hx, hy) || 1, nx = -hy / hl, ny = hx / hl;
  const right = surface.ray(x, y, nx, ny, 20), left = surface.ray(x, y, -nx, -ny, 20);
  const house = (sx: number) => { for (let d = 0; d <= 15; d += 0.25) if (fp.at(x + nx * sx * d, y + ny * sx * d, 0, GROUND_CLEAR) >= 0) return d; return Infinity; };
  console.log(`  at ${x.toFixed(1)},${y.toFixed(1)}: asphalt ${left.toFixed(2)} m left, ${right.toFixed(2)} m right; house ${house(-1)} m left, ${house(1)} m right; under-surface here ${surface.isUnder(x, y) ? 'yes' : 'no'}`);
}
// the picture
const W = Math.round((2 * R) / RES);
const rows: string[] = [];
const lane = new Set<number>(), bad = new Set<number>(), line = new Set<number>();
const cell = (x: number, y: number) => { const c = Math.floor((x - (cx - R)) / RES), w = Math.floor((y - (cy - R)) / RES); return c < 0 || w < 0 || c >= W || w >= W ? -1 : w * W + c; };
for (let s = 0; s <= r.length; s += 0.2) { r.at(s, p); const c = cell(p.x, p.y); if (c >= 0) lane.add(c); }
for (const [x, y] of offs) { const c = cell(x, y); if (c >= 0) bad.add(c); }
for (let i = 0; i < st.segA.length; i++) {
  const sa = st.segA[i], sb = st.segB[i], L = Math.hypot(st.x[sb] - st.x[sa], st.y[sb] - st.y[sa]);
  for (let d = 0; d <= L; d += 0.25) { const c = cell(st.x[sa] + ((st.x[sb] - st.x[sa]) * d) / (L || 1), st.y[sa] + ((st.y[sb] - st.y[sa]) * d) / (L || 1)); if (c >= 0) line.add(c); }
}
for (let w = 0; w < W; w++) {
  let row = '';
  for (let c = 0; c < W; c++) {
    const x = cx - R + (c + 0.5) * RES, y = cy - R + (w + 0.5) * RES, id = w * W + c;
    const road = surface.isRoadOn(x, y, ON_STREET), under = surface.isUnder(x, y), house = fp.at(x, y, 0, GROUND_CLEAR) >= 0;
    let ch = road ? (under ? 'u' : '#') : house ? 'H' : fp.wallDist(x, y, 1) < 1 ? 'h' : '.';
    if (line.has(id)) ch = '+';
    if (lane.has(id)) ch = 'o';
    if (bad.has(id)) ch = 'X';
    row += ch;
  }
  rows.push(row);
}
console.log(`  (${W} x ${W} cells of ${RES} m, x east, y south, from ${(cx - R).toFixed(0)},${(cy - R).toFixed(0)})`);
for (const row of rows) console.log('  ' + row);
void q; void bodyOnRoad;
