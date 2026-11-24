// @ts-nocheck — buildings whose footprints overlap (z-fighting candidates). npx tsx tools/audit/overlaps.ts [x y r | all]
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const B = city.buildings, C = B.coords;
const polys = [];
for (let i = 0, bi = 0; i < B.rings.length; bi++) {
  const start = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2];
  i += 3 + hc;
  const xs = [], ys = [];
  for (let k = 0; k < len; k++) { xs.push(C[(start + k) * 2] / 10); ys.push(C[(start + k) * 2 + 1] / 10); }
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (let k = 0; k < len; k++) { minx = Math.min(minx, xs[k]); maxx = Math.max(maxx, xs[k]); miny = Math.min(miny, ys[k]); maxy = Math.max(maxy, ys[k]); }
  polys.push({ bi, xs, ys, minx, miny, maxx, maxy, h: B.height[bi] / 10, mh: B.minHeight[bi] / 10, kind: B.kind[bi], roof: B.roof?.[bi] });
}
const inside = (p, x, y) => { let c = false; for (let k = 0, j = p.xs.length - 1; k < p.xs.length; j = k++) { if ((p.ys[k] > y) !== (p.ys[j] > y) && x < ((p.xs[j] - p.xs[k]) * (y - p.ys[k])) / (p.ys[j] - p.ys[k]) + p.xs[k]) c = !c; } return c; };
const area = (p) => { let a = 0; for (let k = 0, j = p.xs.length - 1; k < p.xs.length; j = k++) a += p.xs[j] * p.ys[k] - p.xs[k] * p.ys[j]; return Math.abs(a) / 2; };
let sel = polys;
if (process.argv[2] && process.argv[2] !== 'all') {
  const [X, Y, R] = process.argv.slice(2).map(Number);
  sel = polys.filter((p) => (p.minx + p.maxx) / 2 > X - R && (p.minx + p.maxx) / 2 < X + R && (p.miny + p.maxy) / 2 > Y - R && (p.miny + p.maxy) / 2 < Y + R);
}
// grid buckets
const cell = 60, grid = new Map();
for (const p of sel) for (let gx = Math.floor(p.minx / cell); gx <= Math.floor(p.maxx / cell); gx++) for (let gy = Math.floor(p.miny / cell); gy <= Math.floor(p.maxy / cell); gy++) { const k = gx * 100000 + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
const pairs = new Set(), out = [];
for (const list of grid.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
  const p = list[a], q = list[b];
  const key = p.bi < q.bi ? `${p.bi}-${q.bi}` : `${q.bi}-${p.bi}`;
  if (pairs.has(key)) continue; pairs.add(key);
  const x0 = Math.max(p.minx, q.minx), x1 = Math.min(p.maxx, q.maxx), y0 = Math.max(p.miny, q.miny), y1 = Math.min(p.maxy, q.maxy);
  if (x1 - x0 < 1 || y1 - y0 < 1) continue;
  let n = 0, both = 0;
  for (let x = x0 + 0.5; x < x1; x += 1) for (let y = y0 + 0.5; y < y1; y += 1) { const ip = inside(p, x, y), iq = inside(q, x, y); if (ip && iq) both++; }
  if (both < 4) continue;
  const small = Math.min(area(p), area(q));
  // vertical overlap of the two volumes
  const vo = Math.min(p.h, q.h) - Math.max(p.mh, q.mh);
  if (vo <= 0) continue;
  out.push({ a: p.bi, b: q.bi, both, frac: +(both / small).toFixed(2), ha: p.h, hb: q.h, mha: p.mh, mhb: q.mh, ka: p.kind, kb: q.kind, at: [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)] });
}
out.sort((u, v) => v.both - u.both);
console.log(`overlapping building pairs: ${out.length}`);
for (const o of out.slice(0, 15)) console.log(JSON.stringify(o));
