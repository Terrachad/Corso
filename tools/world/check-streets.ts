// The streets' shape on a map, in numbers:
// - the kerbs' outline, junctions and all: every ring of the asphalt simplified to 0.15 m, then how often it turns
//   one way and then the other (a turn counts from 8 degrees; a reversal is a lump, a notch or an S), per km of kerb,
//   and how much of the outline runs straight (pieces of 12 m or more that leave their chord by under 0.2 m);
// - the road ends: every node only one drivable way reaches, by what stands there (the map's edge, a footway or a
//   square running on, a facade ahead, open ground) and by how its asphalt ends (a round cap, square, or run on).
//   MAP_FILE (default public/data/milano.json), OUT (a json of the lists, optional), AT=x,y,r or BOX=x0,y0,x1,y1 (m)
import { readFileSync, writeFileSync } from 'node:fs';
import { Surface, ON_STREET } from '../../src/sim/surface';
import { Footprints } from '../../src/city/placement';

const m = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8'));
const [ax0, ay0, ar] = (process.env.AT ?? '').split(',').map(Number);
const box = (process.env.BOX ?? '').split(',').map(Number);
const inAt = (x: number, y: number) => (!process.env.AT || Math.hypot(x - ax0, y - ay0) <= ar) && (!process.env.BOX || (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]));

type P2 = [number, number];
function ringsOf(coords: number[], rings: number[]) {
  const out: P2[][] = [];
  for (let i = 0; i < rings.length; ) {
    let st = rings[i];
    const lens = [rings[i + 1], ...rings.slice(i + 3, i + 3 + rings[i + 2])];
    i += 3 + rings[i + 2];
    for (const len of lens) { const p: P2[] = []; for (let k = 0; k < len; k++) p.push([coords[(st + k) * 2] / 10, coords[(st + k) * 2 + 1] / 10]); out.push(p); st += len; }
  }
  return out;
}
// (Douglas-Peucker on an open line)
const dp = (p: P2[], tol: number): P2[] => {
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  const st: [number, number][] = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    const ux = p[b][0] - p[a][0], uy = p[b][1] - p[a][1], L = Math.hypot(ux, uy) || 1;
    let far = 0, at = -1;
    for (let k = a + 1; k < b; k++) { const d = Math.abs((p[k][0] - p[a][0]) * uy - (p[k][1] - p[a][1]) * ux) / L; if (d > far) { far = d; at = k; } }
    if (far > tol) { keep[at] = 1; st.push([a, at], [at, b]); }
  }
  return p.filter((_, k) => keep[k]);
};

// ---------- the kerbs' outline ----------
// (the asphalt is stored in tiles: an edge along a tile's side is a seam, not a kerb. The tiles' sides lie on
// multiples of the tile, found as the commonest coordinates of axis-parallel edges; simpler and as good: an edge whose
// two ends have asphalt on both sides of it is no kerb)
const S = new Surface(m.asphalt);
const isKerb = (a: P2, b: P2) => {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
  return !(S.isRoadOn(mx + nx * 0.3, my + ny * 0.3, ON_STREET) && S.isRoadOn(mx - nx * 0.3, my - ny * 0.3, ON_STREET));
};
let kerbM = 0, straightM = 0, reversals = 0;
const lumps: { at: number[] }[] = [];
for (const ring of ringsOf(m.asphalt.coords, m.asphalt.rings)) {
  // the ring's runs of kerb, between its seams
  const n = ring.length, kerb = ring.map((p, k) => isKerb(p, ring[(k + 1) % n]));
  let start = kerb.findIndex((v, k) => v && !kerb[(k + n - 1) % n]);
  const runs: P2[][] = [];
  if (start < 0) { if (kerb[0]) runs.push([...ring, ring[0]]); } else {
    for (let c = 0, k = start; c < n; ) {
      if (!kerb[k]) { k = (k + 1) % n; c++; continue; }
      const run: P2[] = [ring[k]];
      while (c < n && kerb[k]) { k = (k + 1) % n; c++; run.push(ring[k]); }
      runs.push(run);
    }
  }
  for (const run0 of runs) {
    // (a whole ring is simplified in two halves, from its first point to the farthest from it and back)
    let run = dp(run0, 0.15);
    if (run0.length > 3 && Math.hypot(run0[0][0] - run0[run0.length - 1][0], run0[0][1] - run0[run0.length - 1][1]) < 0.01) {
      let far = 0, fd = -1;
      run0.forEach((q, k) => { const e = Math.hypot(q[0] - run0[0][0], q[1] - run0[0][1]); if (e > fd) { fd = e; far = k; } });
      run = [...dp(run0.slice(0, far + 1), 0.15), ...dp(run0.slice(far), 0.15).slice(1)];
    }
    const mid = run[run.length >> 1];
    if (!inAt(mid[0], mid[1])) continue;
    // turns at each vertex; groups of one sign, counted when they add to 8 degrees or more
    let last = 0, sum = 0;
    const close = (at: P2) => { if (Math.abs(sum) >= 8) { const s = Math.sign(sum); if (last && s !== last) { reversals++; lumps.push({ at: [Math.round(at[0]), Math.round(at[1])] }); } last = s; } sum = 0; };
    for (let k = 0; k + 1 < run.length; k++) {
      const a = run[k], b = run[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      kerbM += L;
      if (L >= 12) straightM += L;
      if (k === 0) continue;
      const p = run[k - 1], t = (Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(a[1] - p[1], a[0] - p[0])) * 180 / Math.PI, turn = ((t + 540) % 360) - 180;
      if (Math.abs(turn) < 1) continue;
      if (sum && Math.sign(turn) !== Math.sign(sum)) close(a);
      sum += turn;
    }
    close(run[run.length - 1]);
  }
}

// ---------- the road ends ----------
const N = m.graph.nodes, R = m.graph.roads;
const roads: { w: number; f: number; n: number; ids: number[] }[] = [];
for (let o = 0; o < R.length; ) { const c2 = R[o + 4]; roads.push({ w: R[o + 1], f: R[o + 2], n: R[o + 3], ids: R.slice(o + 5, o + 5 + c2) }); o += 5 + c2; }
const uses = new Map<number, number>();
for (const r of roads) for (const id of r.ids) uses.set(id, (uses.get(id) ?? 0) + 1);
const fp = new Footprints(m.buildings);
const foot = m.footways ? new Surface(m.footways) : null;
const plaza = ringsOf(m.areas.coords, m.areas.rings); // (outer rings and holes alike; kinds by ring are not kept here)
const inRing = (x: number, y: number, r: P2[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const B = m.bounds.map((v: number) => v / 10);
const ends: { at: number[]; street: string; what: string; cap: string; w: number }[] = [];
for (const r of roads) {
  if (r.f & (32 | 2048)) continue;
  for (const [e, o] of [[0, 1], [r.ids.length - 1, r.ids.length - 2]]) {
    const id = r.ids[e];
    if ((uses.get(id) ?? 0) > 1) continue;
    const x = N[id * 2] / 10, y = N[id * 2 + 1] / 10, px = N[r.ids[o] * 2] / 10, py = N[r.ids[o] * 2 + 1] / 10;
    if (!inAt(x, y)) continue;
    const L = Math.hypot(x - px, y - py) || 1, ux = (x - px) / L, uy = (y - py) / L, hw = Math.max(r.w / 10, 4.4) / 2;
    let what = 'open';
    if (x < B[0] + 15 || y < B[1] + 15 || x > B[2] - 15 || y > B[3] - 15) what = 'edge';
    else {
      let wall = Infinity;
      for (let d = 0; d <= 8 && wall === Infinity; d += 0.25) if (fp.at(x + ux * d, y + uy * d) >= 0) wall = d;
      let walk = false;
      for (let d = 1; d <= 4 && !walk; d += 0.5) for (const s of [-1, 0, 1]) if (foot?.isRoad(x + ux * (hw + d) - uy * s * hw, y + uy * (hw + d) + ux * s * hw)) walk = true;
      if (wall < Infinity) what = 'facade';
      else if (walk) what = 'walk';
      else if (plaza.some((p) => inRing(x + ux * (hw + 2), y + uy * (hw + 2), p))) what = 'square';
    }
    // how the asphalt ends: its reach past the node on the line and 0.7 of the half width to either side
    const reach = (s: number) => { let d = 0; while (d < hw + 6 && S.isRoadOn(x + ux * (d + 0.1) - uy * s, y + uy * (d + 0.1) + ux * s, ON_STREET)) d += 0.1; return d; };
    const c = reach(0), l = reach(0.7 * hw), rr = reach(-0.7 * hw), side = Math.max(l, rr);
    const cap = c >= hw + 6 ? 'runs on' : c > 0.45 * hw && side < 0.85 * c ? 'round' : 'square';
    ends.push({ at: [Math.round(x), Math.round(y)], street: m.names[r.n] ?? '', what, cap, w: r.w / 10 });
  }
}
const tally: Record<string, number> = {};
for (const e of ends) { tally[`${e.what}/${e.cap}`] = (tally[`${e.what}/${e.cap}`] ?? 0) + 1; }
const out = {
  kerbKm: Math.round(kerbM / 100) / 10, straightShare: Math.round((straightM / Math.max(1, kerbM)) * 1000) / 1000,
  reversals, reversalsPerKm: Math.round((reversals / Math.max(0.001, kerbM / 1000)) * 10) / 10,
  ends: ends.length, roundCaps: ends.filter((e) => e.cap === 'round').length, endsBy: Object.fromEntries(Object.entries(tally).sort()),
};
console.log(JSON.stringify(out));
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ ...out, lumps, endsList: ends }));
