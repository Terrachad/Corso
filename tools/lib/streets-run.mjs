// The streets' redrawing run alone on what a map build dumped (STREETS_DUMP), to try a rule in seconds:
//   node tools/lib/streets-run.mjs <dump.json> <out.json> [x z half out.png]   (a plan of one spot: old kerb red, new asphalt grey)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import Clipper from 'clipper-lib';
import { redrawStreets } from './streets.mjs';

const [dumpFile, outFile, ...spot] = process.argv.slice(2);
const d = JSON.parse(readFileSync(dumpFile, 'utf8'));
// the first facade along a ray (dm), as the map build's
const CELLW = 200, grid = new Map(), segs = [], key = (cx, cy) => cx * 100000 + cy;
for (const r of d.facades) for (let k = 0; k < r.length; k++) {
  const a = r[k], c = r[(k + 1) % r.length], si = segs.length; segs.push(a[0], a[1], c[0], c[1]);
  for (let cx = Math.floor(Math.min(a[0], c[0]) / CELLW); cx <= Math.floor(Math.max(a[0], c[0]) / CELLW); cx++) for (let cy = Math.floor(Math.min(a[1], c[1]) / CELLW); cy <= Math.floor(Math.max(a[1], c[1]) / CELLW); cy++) { const kk = key(cx, cy); let l = grid.get(kk); if (!l) grid.set(kk, (l = [])); l.push(si); }
}
const facadeRay = (x, y, dx, dy, max) => {
  let best = Infinity; const seen = new Set();
  for (let t = 0; t <= max + CELLW; t += CELLW / 2) {
    const l = grid.get(key(Math.floor((x + dx * t) / CELLW), Math.floor((y + dy * t) / CELLW)));
    if (l) for (const si of l) { if (seen.has(si)) continue; seen.add(si); const ax = segs[si], ay = segs[si + 1], ux = segs[si + 2] - ax, uy = segs[si + 3] - ay, den = dx * uy - dy * ux; if (Math.abs(den) < 1e-9) continue; const wx = ax - x, wy = ay - y, tt = (wx * uy - wy * ux) / den, u = (wx * dy - wy * dx) / den; if (u >= 0 && u <= 1 && tt > 0 && tt < best) best = tt; }
    if (best < t) break;
  }
  return best <= max ? best : Infinity;
};
const segOf = new Map();
d.roads.forEach(([, , , , ids], i) => ids.slice(1).forEach((b, k) => { segOf.set(`${i}:${ids[k]}>${b}`, d.offs[i][k][0]); segOf.set(`${i}:${b}>${ids[k]}`, d.offs[i][k][1]); }));
const roadOf = new Map();
d.roads.forEach((r, i) => roadOf.set(r, i));
// (offOn is asked by a way's width and flags and two nodes: found again by the nodes, among the ways with that width and flags)
const byPair = new Map();
d.roads.forEach(([, w, f, , ids], i) => ids.slice(1).forEach((b, k) => { byPair.set(`${w}:${f}:${ids[k]}>${b}`, d.offs[i][k][0]); byPair.set(`${w}:${f}:${b}>${ids[k]}`, d.offs[i][k][1]); }));
const offOn = (w, f, a, b) => byPair.get(`${w}:${f}:${a}>${b}`) ?? 0;
// CROP=x,z,half (m): only that square, for a quick try
if (process.env.CROP) {
  const [cx, cz, ch] = process.env.CROP.split(',').map(Number), B = [(cx - ch) * 100, (cz - ch) * 100, (cx + ch) * 100, (cz + ch) * 100];
  const rect = [[{ X: B[0], Y: B[1] }, { X: B[2], Y: B[1] }, { X: B[2], Y: B[3] }, { X: B[0], Y: B[3] }]];
  const cut = (a) => { const k = new Clipper.Clipper(); k.AddPaths(a, Clipper.PolyType.ptSubject, true); k.AddPaths(rect, Clipper.PolyType.ptClip, true); const r = new Clipper.Paths(); k.Execute(Clipper.ClipType.ctIntersection, r, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return r; };
  const inB = (q) => q.X > B[0] && q.X < B[2] && q.Y > B[1] && q.Y < B[3];
  d.A0 = cut(d.A0); d.houseCut = cut(d.houseCut.filter((p) => p.some(inB))); if (d.facadeZone) d.facadeZone = cut(d.facadeZone.filter((p) => p.some(inB)));
  d.turns = d.turns.filter((p) => p.some(inB)); d.fans = d.fans.filter((p) => p.some(inB));
  d.trams = d.trams.filter((l) => { for (let k = 0; k + 1 < l.length; k += 2) if (inB({ X: l[k] * 10, Y: l[k + 1] * 10 })) return true; return false; });
  d.roads = d.roads.map((r) => (r[4].some((v) => inB({ X: d.gNodes[v * 2] * 10, Y: d.gNodes[v * 2 + 1] * 10 })) ? r : [r[0], r[1], r[2], r[3], []]));
}
d.bounds ??= [-19495, -20015, 19495, 20015];
// (a dump from before the mapped trees were given: TREES_FROM=<city file> for its trees)
if (!d.trees && process.env.TREES_FROM) d.trees = JSON.parse(readFileSync(process.env.TREES_FROM, 'utf8')).trees;
const rowsFile = process.env.ROWS_REF ?? 'tools/lib/trees-before.json';
d.rowTrees ??= rowsFile && existsSync(rowsFile) ? JSON.parse(readFileSync(rowsFile, 'utf8')).rows : null;
// (a dump from before the bus stops were given: the patched city file's)
if (!d.busStops && process.env.PATCH) d.busStops = JSON.parse(readFileSync(process.env.PATCH, 'utf8')).furniture.busStops;
// (PARK_REF=<file>: where the cars stood, tools/world/parked.ts; '' for the rule without it)
const refFile = process.env.PARK_REF ?? 'tools/lib/parked-before.json', parkedRef = refFile && existsSync(refFile) ? JSON.parse(readFileSync(refFile, 'utf8')).cars : null;
const keepFile = process.env.STREETS_KEEP ?? 'tools/lib/streets-keep.json', keepSpots = keepFile && existsSync(keepFile) ? JSON.parse(readFileSync(keepFile, 'utf8')).spots : [];
const log = { turningCircles: 0, endsToWall: 0, endsSquare: 0, endsAtEdge: 0, lanesKept: 0, parkHad: 0, parkGiven: 0, parkNoRoom: 0 };
const t0 = Date.now();
const re = redrawStreets(Clipper, { ...d, passageRoad: Uint8Array.from(d.passageRoad), turning: new Set(d.turning), rowsOf: (i) => (process.env.PARK_ROWS === '0' ? 0 : d.rows[i]), rowsTag: d.rowsTag ? (i) => d.rowsTag[i] : null, parkedRef, keepSpots, offOn, facadeRay, log });
console.log('streets redrawn:', log, ((Date.now() - t0) / 1000).toFixed(1), 's');
// the kerb's reversals (tools/world/check-streets.ts), for the plans
const lumps = [];
for (const [what, paths, keep] of [['old', d.A0, false], ['new', re.asphalt, true]]) {
  const dp = (p, tol) => { const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]]; while (st.length) { const [a, b] = st.pop(); const ux = p[b].X - p[a].X, uy = p[b].Y - p[a].Y, L = Math.hypot(ux, uy) || 1; let far = 0, at = -1; for (let k = a + 1; k < b; k++) { const q = Math.abs((p[k].X - p[a].X) * uy - (p[k].Y - p[a].Y) * ux) / L; if (q > far) { far = q; at = k; } } if (far > tol) { keep[at] = 1; st.push([a, at], [at, b]); } } return p.filter((_, k) => keep[k]); };
  let len = 0, n = 0;
  for (const ring of paths) {
    let far = 0, fd = -1; ring.forEach((q, k) => { const e = Math.hypot(q.X - ring[0].X, q.Y - ring[0].Y); if (e > fd) { fd = e; far = k; } });
    if (far < 1) continue;
    const run = [...dp(ring.slice(0, far + 1), 15), ...dp([...ring.slice(far), ring[0]], 15).slice(1)];
    let last = 0, sum = 0;
    const close = (at) => { if (Math.abs(sum) >= 8) { const sg = Math.sign(sum); if (last && sg !== last) { n++; if (keep) lumps.push(at); } last = sg; } sum = 0; };
    for (let k = 0; k + 1 < run.length; k++) {
      const a = run[k], b = run[k + 1]; len += Math.hypot(b.X - a.X, b.Y - a.Y);
      if (k === 0) continue;
      const p = run[k - 1], t = (Math.atan2(b.Y - a.Y, b.X - a.X) - Math.atan2(a.Y - p.Y, a.X - p.X)) * 180 / Math.PI, turn = ((t + 540) % 360) - 180;
      if (Math.abs(turn) < 1) continue;
      if (sum && Math.sign(turn) !== Math.sign(sum)) close(a);
      sum += turn;
    }
    close(run[run.length - 1]);
  }
  console.log(what, 'reversals', n, 'kerb km', (len / 1e5).toFixed(1), 'per km', (n / (len / 1e5)).toFixed(1));
}
if (outFile && outFile !== '-') writeFileSync(outFile, JSON.stringify({ asphalt: re.asphalt }));
// PATCH=<city file> PATCH_OUT=<file>: that city file with the redrawn asphalt in place of its own, cut and packed as the
// map build's (the pavement and all else as they were): the lanes' check in a minute, without a map build
//   MAP_FILE=<PATCH_OUT> node node_modules/tsx/dist/cli.mjs tools/world/check-map.ts
if (process.env.PATCH && process.env.PATCH_OUT) {
  const city = JSON.parse(readFileSync(process.env.PATCH, 'utf8')), T = 25000, polys = [];
  const boxes = re.asphalt.map((p) => { let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (const q of p) { if (q.X < a) a = q.X; if (q.X > c) c = q.X; if (q.Y < b) b = q.Y; if (q.Y > e) e = q.Y; } return [a, b, c, e]; });
  const x0 = Math.min(...boxes.map((b) => b[0])), y0 = Math.min(...boxes.map((b) => b[1])), x1 = Math.max(...boxes.map((b) => b[2])), y1 = Math.max(...boxes.map((b) => b[3]));
  for (let x = Math.floor(x0 / T) * T; x < x1; x += T) for (let y = Math.floor(y0 / T) * T; y < y1; y += T) {
    const near = re.asphalt.filter((_, i) => boxes[i][0] <= x + T && boxes[i][2] >= x && boxes[i][1] <= y + T && boxes[i][3] >= y);
    if (!near.length) continue;
    const k = new Clipper.Clipper(); k.AddPaths(near, Clipper.PolyType.ptSubject, true); k.AddPath([{ X: x, Y: y }, { X: x + T, Y: y }, { X: x + T, Y: y + T }, { X: x, Y: y + T }], Clipper.PolyType.ptClip, true);
    const tree = new Clipper.PolyTree(); k.Execute(Clipper.ClipType.ctIntersection, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const ring = (pts) => pts.map((q) => [Math.round(q.X / 10), Math.round(q.Y / 10)]);
    const walk = (nd) => { for (const ch of nd.Childs()) if (!ch.IsHole()) { const outer = ring(ch.Contour()), holes = ch.Childs().map((h) => ring(h.Contour())).filter((h) => h.length >= 3); if (outer.length >= 3) polys.push({ outer, holes }); for (const h of ch.Childs()) walk(h); } };
    walk(tree);
  }
  const coords = [], rings = [];
  for (const { outer, holes } of polys) { const start = coords.length / 2; coords.push(...outer.flat()); for (const h of holes) coords.push(...h.flat()); rings.push(start, outer.length, holes.length, ...holes.map((h) => h.length)); }
  city.asphalt.coords = coords; city.asphalt.rings = rings;
  if (re.narrowed) city.graph.narrowed = re.narrowed;
  writeFileSync(process.env.PATCH_OUT, JSON.stringify(city));
  console.log('patched', process.env.PATCH_OUT, polys.length, 'polygons');
}
// plans: x z half out.png, repeated
for (let s = 0; s + 3 < spot.length; s += 4) {
  const [X, Z, HALF] = spot.slice(s, s + 3).map(Number), out = spot[s + 3], PX = Number(process.env.PX ?? 0.125), W = Math.round((HALF * 2) / PX);
  const img = new Uint8Array(W * W * 3).fill(236);
  const fill = (paths, col, edgeOnly) => {
    const rows = Array.from({ length: W }, () => []);
    for (const p of paths) for (let k = 0; k < p.length; k++) {
      const a = p[k], b = p[(k + 1) % p.length], ay = (a.Y / 100 - (Z - HALF)) / PX, by = (b.Y / 100 - (Z - HALF)) / PX, ax = (a.X / 100 - (X - HALF)) / PX, bx = (b.X / 100 - (X - HALF)) / PX;
      if (edgeOnly) { const n = Math.ceil(Math.hypot(bx - ax, by - ay)) + 1; for (let q = 0; q <= n; q++) { const i = Math.round(ax + ((bx - ax) * q) / n), j = Math.round(ay + ((by - ay) * q) / n); if (i >= 0 && j >= 0 && i < W && j < W) img.set(col, (j * W + i) * 3); } continue; }
      if (ay === by) continue;
      const [lo, hi, lx, hx] = ay < by ? [ay, by, ax, bx] : [by, ay, bx, ax];
      for (let j = Math.max(0, Math.ceil(lo - 0.5)); j <= Math.min(W - 1, Math.ceil(hi - 0.5) - 1); j++) rows[j].push(lx + ((hx - lx) * (j + 0.5 - lo)) / (hi - lo));
    }
    if (!edgeOnly) for (let j = 0; j < W; j++) { const r = rows[j].sort((p, q) => p - q); for (let k = 0; k + 1 < r.length; k += 2) for (let i = Math.max(0, Math.ceil(r[k] - 0.5)); i <= Math.min(W - 1, Math.ceil(r[k + 1] - 0.5) - 1); i++) img.set(col, (j * W + i) * 3); }
  };
  const B = [(X - HALF - 30) * 100, (Z - HALF - 30) * 100, (X + HALF + 30) * 100, (Z + HALF + 30) * 100], nearBox = (p) => p.some((q) => q.X > B[0] && q.X < B[2] && q.Y > B[1] && q.Y < B[3]);
  fill(re.asphalt.filter(nearBox), [172, 174, 180]);
  fill(d.facades.map((r) => r.map(([x, y]) => ({ X: x * 10, Y: y * 10 }))).filter(nearBox), [112, 106, 100]);
  fill(d.A0.filter(nearBox), [215, 50, 40], true);
  // (PARTS=1: the corners' fillets orange, what the cars need beyond them magenta, the turning cars' room cyan)
  if (process.env.PARTS) { fill(re.parts.turnNeed.filter(nearBox), [0, 170, 190], true); fill(re.parts.corners.filter(nearBox), [240, 140, 0], true); fill(re.parts.lack.filter(nearBox), [220, 0, 200], true); }
  fill(d.roads.map((r) => r[4].map((v) => ({ X: d.gNodes[v * 2] * 10, Y: d.gNodes[v * 2 + 1] * 10 }))).filter(nearBox).map((p) => [...p, ...p.slice(1, -1).reverse()]), [40, 60, 200], true);
  for (const q of lumps) { const i = Math.round((q.X / 100 - (X - HALF)) / PX), j = Math.round((q.Y / 100 - (Z - HALF)) / PX); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (i + a >= 0 && j + b >= 0 && i + a < W && j + b < W && Math.abs(a) + Math.abs(b) < 5) img.set([20, 160, 40], ((j + b) * W + i + a) * 3); }
  // png
  const raw = Buffer.alloc((W * 3 + 1) * W); for (let j = 0; j < W; j++) { raw[j * (W * 3 + 1)] = 0; Buffer.from(img.buffer, j * W * 3, W * 3).copy(raw, j * (W * 3 + 1) + 1); }
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(t, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(W, 4); ih[8] = 8; ih[9] = 2;
  writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  console.log('wrote', out);
}
