// @ts-nocheck
// Lane jogs: where a nearly straight way through a node changes lane offset (a two-way street meeting a one-way
// carriageway, a width change), the lane line steps sideways in a few metres. Finds the worst, measures how sharply
// the line turns there, and writes a page of top-down maps (asphalt, street lines, the lane line, crashes from a
// drives run).   AT=x,y (a spot to show first) N=4 RUN=tracks OUT=review/lane-jogs.html
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { Route, laneOffset } from '../../src/sim/route';

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const st = w.streets, S = w.surface;
const name = (rd) => city.names[st.roadName[rd]] ?? '(unnamed)';
const laneOf = (a, b) => {
  const rd = st.roadBetween(a, b), m = st.tramLaneOf(a, b);
  return Number.isNaN(m) ? laneOffset(st.roadWidth[rd], st.roadTwoWay[rd] || st.keepsRight(a, b)) : m;
};
// the straight continuation: the out-edge of b closest in direction to a->b (within 25 degrees), not back to a
const ahead = (a, b) => {
  const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], l = Math.hypot(ux, uy) || 1;
  let best = -1, bc = Math.cos(25 / 57.3);
  for (let e = st.off[b]; e < st.off[b + 1]; e++) {
    const c = st.adj[e];
    if (c === a) continue;
    const vx = st.x[c] - st.x[b], vy = st.y[c] - st.y[b], m = Math.hypot(vx, vy) || 1, cs = (ux * vx + uy * vy) / (l * m);
    if (cs > bc) { bc = cs; best = c; }
  }
  return best;
};

// the in-edge into a most in line with a->b (reverse adjacency, built once)
const into: number[][] = Array.from({ length: st.count }, () => []);
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) into[st.adj[e]].push(a);
const behind = (a, b) => {
  const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], l = Math.hypot(ux, uy) || 1;
  let best = -1, bc = Math.cos(25 / 57.3);
  for (const p of into[a]) {
    if (p === b) continue;
    const vx = st.x[a] - st.x[p], vy = st.y[a] - st.y[p], m = Math.hypot(vx, vy) || 1, cs = (ux * vx + uy * vy) / (l * m);
    if (cs > bc) { bc = cs; best = p; }
  }
  return best;
};
const cands = [];
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const b = st.adj[e], c = ahead(a, b);
  if (c < 0) continue;
  const d = Math.abs(laneOf(a, b) - laneOf(b, c));
  if (d < 1.2) continue;
  const nodes = [a, b, c];
  for (let k = 0; k < 8; k++) { const n = ahead(nodes[nodes.length - 2], nodes[nodes.length - 1]); if (n < 0 || nodes.includes(n)) break; nodes.push(n); }
  for (let k = 0; k < 8; k++) { const p = behind(nodes[0], nodes[1]); if (p < 0 || nodes.includes(p)) break; nodes.unshift(p); }
  if (nodes.length < 4) continue;
  let r;
  try { r = new Route(st, nodes, city.names); } catch { continue; }
  // how sharply the lane line turns: the largest heading change over 4 m chords, away from the ends
  let swing = 0, at = 0;
  for (let q = 3; q + 3 < r.size; q++) {
    const ax = r.x[q] - r.x[q - 2], ay = r.y[q] - r.y[q - 2], bx = r.x[q + 2] - r.x[q], by = r.y[q + 2] - r.y[q];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 0.5 || lb < 0.5) continue;
    const ang = Math.abs(Math.atan2((ax * by - ay * bx) / (la * lb), (ax * bx + ay * by) / (la * lb)));
    if (ang > swing) { swing = ang; at = q; }
  }
  if (swing < 0.3) continue;
  // (not where a route ends: the last few metres of a lane line are laid differently)
  if (r.s[at] < 20 || r.length - r.s[at] < 20) continue;
  const r1 = st.roadBetween(a, b), r2 = st.roadBetween(b, c);
  cands.push({ nodes, step: d, swing, x: r.x[at], y: r.y[at], from: name(r1), to: name(r2), wFrom: st.roadWidth[r1], wTo: st.roadWidth[r2], twoFrom: st.roadTwoWay[r1], twoTo: st.roadTwoWay[r2], r });
}
cands.sort((p, q) => q.swing - p.swing);
const picked = [];
for (const k of cands) if (!picked.some((p) => Math.hypot(p.x - k.x, p.y - k.y) < 30)) picked.push(k);
console.log(`${cands.length} jogs (a lane step over 1.2 m through a straight node, the line turning over 17 deg in 4 m) at ${picked.length} places`);
for (const k of picked.slice(0, 12)) console.log(`  @${k.x.toFixed(0)},${k.y.toFixed(0)} turns ${(k.swing * 57.3).toFixed(0)} deg, steps ${k.step.toFixed(1)} m: ${k.from} ${k.wFrom}m ${k.twoFrom ? '2way' : '1way'} -> ${k.to} ${k.wTo}m ${k.twoTo ? '2way' : '1way'}`);

// crashes from a drives run
const RUN = process.env.RUN ?? 'tracks', dir = `data-raw/drives/${RUN}`;
const crashes = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).incidents) : [];
const N = Number(process.env.N ?? 4);
let show = picked.slice(0, N);
if (process.env.AT) {
  const [fx, fy] = process.env.AT.split(',').map(Number);
  const near = picked.filter((k) => Math.hypot(k.x - fx, k.y - fy) < 40).slice(0, 1);
  show = [...near, ...picked.filter((k) => !near.includes(k))].slice(0, N);
}

const panel = (k, idx) => {
  const R = 25, cx = k.x, cy = k.y, px = 10, size = 2 * R * px, res = 0.25;
  const X = (x) => ((x - cx + R) * px).toFixed(1), Y = (y) => ((y - cy + R) * px).toFixed(1);
  let cells = '';
  for (let y = cy - R; y < cy + R; y += res) for (let x = cx - R; x < cx + R; x += res) if (S.isRoad(x + res / 2, y + res / 2)) cells += `<rect x="${X(x)}" y="${Y(y)}" width="${(res * px + 0.6).toFixed(1)}" height="${(res * px + 0.6).toFixed(1)}"/>`;
  let streets = '';
  for (let a = 0; a < st.count; a++) {
    if (Math.abs(st.x[a] - cx) > R + 60 || Math.abs(st.y[a] - cy) > R + 60) continue;
    for (let e = st.off[a]; e < st.off[a + 1]; e++) {
      const b = st.adj[e];
      streets += `<line x1="${X(st.x[a])}" y1="${Y(st.y[a])}" x2="${X(st.x[b])}" y2="${Y(st.y[b])}"/>`;
    }
  }
  const r = k.r;
  let lane = '';
  for (let q = 0; q < r.size; q++) lane += `${q ? ' ' : ''}${X(r.x[q])},${Y(r.y[q])}`;
  const near = crashes.filter((c) => Math.abs(c.x - cx) < R && Math.abs(c.y - cy) < R && /kerb|traffic|tram|parked/.test(c.kind));
  const marks = near.map((c) => { const x = +X(c.x), y = +Y(c.y); return `<line x1="${x - 7}" y1="${y - 7}" x2="${x + 7}" y2="${y + 7}"/><line x1="${x - 7}" y1="${y + 7}" x2="${x + 7}" y2="${y - 7}"/>`; }).join('');
  const kerb = near.filter((c) => /kerb/.test(c.kind)).length;
  return `<figure><svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Top-down map of ${k.from} at ${k.x.toFixed(0)}, ${k.y.toFixed(0)}">
<rect width="${size}" height="${size}" class="ground"/><g class="asphalt">${cells}</g><g class="street">${streets}</g>
<polyline class="lane" points="${lane}"/><g class="crash">${marks}</g>
<circle class="jog" cx="${X(k.x)}" cy="${Y(k.y)}" r="44"/>
<g class="scale"><line x1="20" y1="${size - 20}" x2="${20 + 10 * px}" y2="${size - 20}"/><text x="20" y="${size - 28}">10 m</text></g></svg>
<figcaption><b>${idx + 1}. ${k.from}${k.to !== k.from ? ' → ' + k.to : ''}</b> (${k.x.toFixed(0)}, ${k.y.toFixed(0)}): ${k.wFrom.toFixed(1)} m ${k.twoFrom ? 'two-way' : 'one-way'} → ${k.wTo.toFixed(1)} m ${k.twoTo ? 'two-way' : 'one-way'}. The lane line steps ${k.step.toFixed(1)} m sideways and turns ${(k.swing * 57.3).toFixed(0)}° within 4 m. ${near.length ? `${near.length} crash${near.length > 1 ? 'es' : ''} within the map in the last 48 test drives${kerb ? `, ${kerb} into the kerb` : ''} (red ×).` : 'No crashes within the map in the last 48 test drives.'}</figcaption></figure>`;
};

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lane jogs</title>
<style>
:root{--bg:#f4f1ea;--ink:#1d1d1b;--muted:#6b675f;--ground:#e6e1d4;--asphalt:#8f8d88;--street:#fffdf8;--lane:#e8590c;--crash:#c1121f;--jog:#1f6feb}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 Georgia,serif;padding:20px 16px}
h1{font:600 22px/1.2 Georgia,serif;margin:0 0 6px}p.lede{color:var(--muted);margin:0 0 12px;max-width:900px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:18px}
figure{margin:0;background:#fff;border:1px solid #ddd6c6;border-radius:6px;padding:10px}svg{width:100%;height:auto;display:block}
figcaption{font-size:13.5px;margin-top:8px;color:#333}
.ground{fill:var(--ground)}.asphalt{shape-rendering:crispEdges}.asphalt rect{fill:var(--asphalt)}.street line{stroke:var(--street);stroke-width:1.6;stroke-dasharray:6 5}
.lane{fill:none;stroke:var(--lane);stroke-width:5;stroke-linejoin:round}.crash line{stroke:var(--crash);stroke-width:3.5}
.jog{fill:none;stroke:var(--jog);stroke-width:2.5;stroke-dasharray:4 4}.scale line{stroke:var(--ink);stroke-width:2}.scale text{font:12px Georgia;fill:var(--ink)}
.key{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--muted);margin:0 0 14px}.key i{display:inline-block;width:18px;height:4px;margin-right:6px;vertical-align:middle}
</style></head><body><h1>Lane jogs</h1>
<p class="lede">Top-down, north up, 50 m across. Grey is asphalt, dashed white the mapped street lines, orange the line a car follows. Where a two-way street meets a one-way carriageway, or the width changes, the lane line steps sideways within a few metres (blue circle).</p>
<div class="key"><span><i style="background:var(--lane)"></i>lane line</span><span><i style="background:var(--asphalt)"></i>asphalt</span><span><i style="background:var(--crash)"></i>crash (last 48 drives)</span><span><i style="background:var(--jog)"></i>the jog</span></div>
<div class="grid">${show.map(panel).join('')}</div></body></html>`;
const OUT = process.env.OUT ?? 'review/lane-jogs.html';
writeFileSync(OUT, html);
console.log('written', OUT);
