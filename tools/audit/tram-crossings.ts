// @ts-nocheck — Every place a tram crosses a street, map-wide, and what governs it, as the app builds the world
// (setupLikeApp): a junction (three or more streets) whose box a tram line passes through (the box: the farthest of
// its mouths from the node, Signals.mouthOf), where some street comes in across the tram's way. Each pass is told by
// what governs it:
//   both lit, apart     the junction's lights and the tram's, the tram in a group of its own or with the cars along it
//   both lit, together  the tram green with a car approach that crosses its tracks
//   cars' light only    the junction is lit, the tram has no light there (its tracks pass its nodes too far off)
//   tram's light only   the tram has a light there, the junction itself is not lit
//   a sign / nothing
// Also the tram's stop line at each of its lights: whether it lies inside the box of the junction it governs.
//   npx tsx tools/audit/tram-crossings.ts          env: SHOW=1 lists the worst places by kind
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { neighbours } from '../../src/city/streetRules';

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, new Brain(), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const sig = w.signals, S = w.streets, tr = w.trams as any;
const nb = neighbours(S);
const radius = new Float64Array(S.count);
const junctions: number[] = [];
for (let j = 0; j < S.count; j++) {
  if (sig.degree[j] < 3) continue;
  junctions.push(j);
  let r = 3;
  for (const m of nb[j]) r = Math.max(r, sig.mouthOf(m, j).t);
  radius[j] = r;
}
const grid = new Map<number, number[]>();
const gk = (x, y) => (Math.floor(x / 20) + 4096) * 8192 + Math.floor(y / 20) + 4096;
for (const j of junctions) { const k = gk(S.x[j], S.y[j]); (grid.get(k) ?? grid.set(k, []).get(k)).push(j); }
const signed = new Set([...sig.stopApproaches.keys(), ...sig.giveWayKeys].map((k) => Number(k.split('>')[1])));
const ins = (j) => sig.approaches.filter((a) => a.j === j);
const p = { x: 0, y: 0, hx: 0, hy: 0 };
const kinds = {}, where = {};
let stopsIn = 0, stops = 0;
tr.lines.forEach((l, li) => {
  const lights = tr.lights?.[li] ?? [];
  // the passes: runs of the line within a junction's box
  const passes = new Map<number, { s0: number; s1: number }>();
  for (let s = 0; s <= l.len; s += 1) {
    tr.point(l, s, p);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const j of grid.get(gk(p.x + i * 20, p.y + k * 20)) ?? []) {
      if (Math.hypot(S.x[j] - p.x, S.y[j] - p.y) > radius[j]) continue;
      const q = passes.get(j);
      if (q) q.s1 = s; else passes.set(j, { s0: s, s1: s });
    }
  }
  for (const [j, q] of passes) {
    tr.point(l, (q.s0 + q.s1) / 2, p);
    const b = Math.atan2(p.hy, p.hx);
    // a street coming in across the tram's way (cars on lit approaches, or any street in)
    const across = nb[j].some((m) => { const dx = S.x[j] - S.x[m], dy = S.y[j] - S.y[m]; return Math.abs(Math.cos(Math.atan2(dy, dx) - b)) < 0.82; });
    if (!across) continue;
    const ctrl = sig.junctionCtrl.get(j);
    const tl = lights.find((c) => (ctrl !== undefined ? c.ctrl === ctrl : true) && c.sMax >= q.s0 - 20 && c.sMin <= q.s1 + 20);
    let kind;
    if (ctrl !== undefined && tl && tl.ctrl === ctrl) {
      const clash = sig.approaches.some((a) => a.ctrl === ctrl && a.group === tl.group && Math.abs(Math.cos(Math.atan2(a.dy, a.dx) - b)) < 0.82);
      kind = clash ? 'both lit, together' : 'both lit, apart';
    } else if (ctrl !== undefined) kind = "cars' light only";
    else if (tl) kind = "tram's light only";
    else kind = signed.has(j) ? 'a sign' : 'nothing';
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    const key = `${Math.round(S.x[j] / 10) * 10},${Math.round(S.y[j] / 10) * 10}`;
    (where[kind] ??= {})[key] = (where[kind][key] ?? 0) + 1;
  }
  // the tram's stop lines at its lights: inside the box of a node of the controller it waits for?
  for (const c of lights) for (const dir of [1, -1]) {
    const line = dir > 0 ? c.sMin - 9 : c.sMax + 9;
    if (line < 0 || line > l.len) continue;
    stops++;
    tr.point(l, line, p);
    let inside = false;
    for (const [v, cc] of sig.junctionCtrl) if (cc === c.ctrl && Math.hypot(S.x[v] - p.x, S.y[v] - p.y) < radius[v]) inside = true;
    if (inside) stopsIn++;
  }
});
const total = Object.values(kinds).reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ passes: total, kinds, share: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, Math.round((1000 * v) / total) / 10])), tramStopLines: stops, insideTheirBox: stopsIn }));
if (process.env.SHOW === '1') for (const [k, m] of Object.entries(where)) console.log(k, JSON.stringify(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 8)));
