// The kerbs' shape on a map, in numbers:
// - the islands the asphalt leaves (its holes with no house in them, 0.5 m2 or more): how many, how many under 6 m2 or
//   under 1.2 m at their widest, and how lobed their outline is (its length over its convex hull's);
// - how much each carriageway's edge wanders along its way: the asphalt's half width each side, sampled every 2 m
//   away from the junctions, its spread (90th less 10th percentile) per side of each way.
//   MAP_FILE (default public/data/milano.json), OUT (a json of the lists, optional), AT=x,y,r (only that circle)
import { readFileSync, writeFileSync } from 'node:fs';
import ClipperLib from 'clipper-lib';
import { Surface, ON_STREET } from '../../src/sim/surface';

type Pt = { X: number; Y: number };
const C = ClipperLib as any;
const m = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8'));
const [ax0, ay0, ar] = (process.env.AT ?? '').split(',').map(Number);
const inAt = (x: number, y: number) => !process.env.AT || Math.hypot(x - ax0, y - ay0) <= ar;

// the packed polygons (dm): outer rings and their holes
function polys(coords: number[], rings: number[]) {
  const out: { outer: Pt[]; holes: Pt[][] }[] = [];
  for (let i = 0; i < rings.length; ) {
    let st = rings[i];
    const lens = [rings[i + 1], ...rings.slice(i + 3, i + 3 + rings[i + 2])];
    i += 3 + rings[i + 2];
    const ps: Pt[][] = [];
    for (const len of lens) {
      const p: Pt[] = [];
      for (let k = 0; k < len; k++) p.push({ X: coords[(st + k) * 2], Y: coords[(st + k) * 2 + 1] });
      ps.push(p);
      st += len;
    }
    out.push({ outer: ps[0], holes: ps.slice(1) });
  }
  return out;
}
const orient = (p: Pt[], outer: boolean) => (C.Clipper.Orientation(p) === outer ? p : p.slice().reverse());
const area = (p: Pt[]) => Math.abs(C.Clipper.Area(p)) / 100; // m2
const len = (p: Pt[]) => { let s = 0; for (let k = 0; k < p.length; k++) { const a = p[k], b = p[(k + 1) % p.length]; s += Math.hypot(b.X - a.X, b.Y - a.Y); } return s / 10; };
const hull = (p: Pt[]) => {
  const s = p.slice().sort((a, b) => a.X - b.X || a.Y - b.Y), cr = (o: Pt, a: Pt, b: Pt) => (a.X - o.X) * (b.Y - o.Y) - (a.Y - o.Y) * (b.X - o.X);
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of s.reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
};
// (the widest the shape is: twice the largest inset that leaves something, to 5 cm)
const widest = (p: Pt[]) => {
  let lo = 0, hi = 60; // dm
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2, co = new C.ClipperOffset(2, 2), out: Pt[][] = [];
    co.AddPath(orient(p, true), C.JoinType.jtRound, C.EndType.etClosedPolygon);
    co.Execute(out, -mid);
    if (out.length) lo = mid; else hi = mid;
  }
  return (2 * lo) / 10; // m
};

// the asphalt as one shape: its holes
const A = polys(m.asphalt.coords, m.asphalt.rings);
const c = new C.Clipper();
for (const a of A) { c.AddPath(orient(a.outer, true), C.PolyType.ptSubject, true); for (const h of a.holes) c.AddPath(orient(h, false), C.PolyType.ptSubject, true); }
const tree = new C.PolyTree();
c.Execute(C.ClipType.ctUnion, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
const holes: Pt[][] = [];
const walk = (n: any) => { for (const ch of n.Childs()) { if (ch.IsHole()) holes.push(ch.Contour()); walk(ch); } };
walk(tree);
// (a hole with a house in it is the house's: a point of each house tested against the holes' boxes, then the hole)
const B = polys(m.buildings.coords, m.buildings.rings);
const boxOf = (p: Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of p) { x0 = Math.min(x0, q.X); y0 = Math.min(y0, q.Y); x1 = Math.max(x1, q.X); y1 = Math.max(y1, q.Y); } return [x0, y0, x1, y1]; };
const hb = holes.map(boxOf), housed = new Uint8Array(holes.length);
for (const b of B) {
  const p = b.outer[0];
  holes.forEach((h, i) => { if (!housed[i] && p.X >= hb[i][0] && p.X <= hb[i][2] && p.Y >= hb[i][1] && p.Y <= hb[i][3] && C.Clipper.PointInPolygon(p, h) !== 0) housed[i] = 1; });
}
// (holes under 0.5 m2 are seams between the asphalt's tiles, counted apart)
const seams = holes.filter((h, i) => !housed[i] && area(h) < 0.5).length;
const islands = holes.map((h, i) => ({ h, i })).filter(({ h, i }) => !housed[i] && area(h) >= 0.5).map(({ h }) => {
  const b = boxOf(h), cx = (b[0] + b[2]) / 20, cy = (b[1] + b[3]) / 20;
  return { at: [Math.round(cx), Math.round(cy)], area: Math.round(area(h) * 10) / 10, wide: Math.round(widest(h) * 100) / 100, lobed: Math.round((len(h) / Math.max(0.1, len(hull(h)))) * 100) / 100 };
}).filter((s) => inAt(s.at[0], s.at[1]));

// the carriageways' edges along their ways
const S = new Surface(m.asphalt), N = m.graph.nodes, R = m.graph.roads;
const uses = new Map<number, number>();
const roads: { w: number; f: number; n: number; ids: number[] }[] = [];
for (let o = 0; o < R.length; ) { const c2 = R[o + 4], ids = R.slice(o + 5, o + 5 + c2); roads.push({ w: R[o + 1], f: R[o + 2], n: R[o + 3], ids }); o += 5 + c2; }
for (const r of roads) for (const id of r.ids) uses.set(id, (uses.get(id) ?? 0) + 1);
const sides: { at: number[]; street: string; side: string; samples: number; spread: number }[] = [];
for (const r of roads) {
  if (r.f & (32 | 2048)) continue;
  const reach = r.w / 20 + 4;
  const P = r.ids.map((id) => [N[id * 2] / 10, N[id * 2 + 1] / 10]);
  const end = r.ids.map((id, k) => k === 0 || k === r.ids.length - 1 || (uses.get(id) ?? 0) > 1);
  const half: number[][] = [[], []];
  let mid: number[] | null = null;
  for (let k = 0; k + 1 < P.length; k++) {
    const [ax, ay] = P[k], [bx, by] = P[k + 1], L = Math.hypot(bx - ax, by - ay);
    if (L < 1) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy, ny = ux;
    for (let d = 1; d < L; d += 2) {
      if ((end[k] && d < 8) || (end[k + 1] && L - d < 8)) continue;
      const x = ax + ux * d, y = ay + uy * d;
      if (!S.isRoadOn(x, y, ON_STREET)) continue;
      mid ??= [Math.round(x), Math.round(y)];
      for (const [si, sg] of [[0, 1], [1, -1]]) {
        let h = 0;
        while (h < reach && S.isRoadOn(x + nx * sg * (h + 0.1), y + ny * sg * (h + 0.1), ON_STREET)) h += 0.1;
        if (h < reach) half[si].push(h);
      }
    }
  }
  if (!mid || !inAt(mid[0], mid[1])) continue;
  for (const [si, name] of [[0, 'right'], [1, 'left']] as const) {
    const v = half[si].sort((a, b) => a - b);
    if (v.length < 5) continue;
    const q = (t: number) => v[Math.min(v.length - 1, Math.floor(t * v.length))];
    sides.push({ at: mid, street: m.names[r.n] ?? '-', side: name, samples: v.length, spread: Math.round((q(0.9) - q(0.1)) * 100) / 100 });
  }
}
const km = (list: typeof sides) => Math.round(list.reduce((s, x) => s + x.samples * 2, 0) / 100) / 10;
const out = {
  islands: islands.length,
  seams,
  islandsSmall: islands.filter((s) => s.area < 6).length,
  islandsThin: islands.filter((s) => s.wide < 1.2).length,
  islandsLobed: islands.filter((s) => s.lobed > 1.15).length,
  kerbKm: km(sides),
  wanderOver05Km: km(sides.filter((s) => s.spread > 0.5)),
  wanderOver1Km: km(sides.filter((s) => s.spread > 1)),
};
console.log(JSON.stringify(out));
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ ...out, islandList: islands, sideList: sides }, null, 1));
