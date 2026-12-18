// Pitched roofs over any outline: every free edge of the house carries a slope up from its eave, the slopes meet
// in ridges, hips and valleys, and an edge that stands against a neighbour ends its roof in a gable.
//
// The roof's surface is the distance to the nearest free edge times the pitch. It is not solved as a skeleton:
// the outline is drawn in step by step (mitred, so each step is the eaves moved up the slope), and the roof is
// laid as bands between the steps that are kept. A step is kept only just before a wing closes into its ridge (the
// length of the outline falls there by twice the wing's, where a corner running out changes it by nothing), and at
// the top. Between kept steps every slope is one plane, whatever corners ran out on the way, so few bands are
// needed: the eave to the first ridge, that ridge to the next. A ridge is left level for at most 0.75 m across
// (0.4 m at the top). A gable is made by carrying the outline far out across that edge before it is drawn in, and
// cutting each step back to the house: nothing rises from that edge.
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';
import type { Ring } from './geomUtil';

const C = ClipperLib;
/** clipper's whole numbers: centimetres */
const S = 100;
type Pt = { X: number; Y: number };
type Path = Pt[];
type Ex = { outer: Path; holes: Path[] };

function exPolygons(type: number, a: Path[], b: Path[] | null): Ex[] {
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b) c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(type, tree, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd);
  return C.JS.PolyTreeToExPolygons(tree) as Ex[];
}
function clip(type: number, a: Path[], b: Path[], bFill = C.PolyFillType.pftEvenOdd): Path[] {
  const c = new C.Clipper(), out: Path[] = [];
  c.AddPaths(a, C.PolyType.ptSubject, true);
  c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(type, out, C.PolyFillType.pftEvenOdd, bFill);
  return out;
}
const areaOf = (p: Path) => { let a = 0; for (let k = 0, n = p.length; k < n; k++) { const q = p[(k + 1) % n]; a += p[k].X * q.Y - q.X * p[k].Y; } return a / 2; };

/** the outline's length (m), and what it comes to `s` metres further in if nothing closes on the way */
function lengthOf(paths: Path[], s: number): [number, number] {
  let len = 0, turn = 0, area = 0;
  for (const p of paths) {
    area += areaOf(p);
    for (let k = 0, n = p.length; k < n; k++) {
      const a = p[(k + n - 1) % n], b = p[k], c = p[(k + 1) % n];
      const e1x = b.X - a.X, e1y = b.Y - a.Y, e2x = c.X - b.X, e2y = c.Y - b.Y;
      len += Math.hypot(e2x, e2y);
      const phi = Math.atan2(e1x * e2y - e1y * e2x, e1x * e2x + e1y * e2y);
      // (a corner past the mitre's limit is cut square: it gives up less than its tangent)
      turn += Math.tan(Math.max(-1.4, Math.min(1.4, phi / 2)));
    }
  }
  return [len / S, len / S - 2 * s * Math.sign(area) * turn];
}

/** squared distance (clipper units) from a point to the nearest edge of `paths` */
function near2(paths: Path[], x: number, y: number) {
  let best = Infinity;
  for (const p of paths) for (let k = 0, n = p.length; k < n; k++) {
    const a = p[k], b = p[(k + 1) % n], ex = b.X - a.X, ey = b.Y - a.Y, l2 = ex * ex + ey * ey;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.X) * ex + (y - a.Y) * ey) / l2)) : 0;
    const dx = x - a.X - ex * t, dy = y - a.Y - ey * t, d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return best;
}

export interface HipRoof {
  /** the roof's triangles: x, rise above the eave, z for each of three corners (metres) */
  tri: number[];
  /** the gables' walls, one piece each: x, rise, z at one end, x, rise, z at the other, and the way out of the house (x, z) */
  walls: number[];
  /** the ridges and hips, where two slopes meet and fall away from each other: x, rise, z at each end and the mean of the two slopes' normals */
  ridges: number[];
  /** the highest rise (m) */
  top: number;
}

/**
 * The roof over `eaves` (the outline at the eave, holes after the outer ring). `against(ax, az, bx, bz, nx, nz)`:
 * the edge from a to b, whose way out of the house is (nx, nz), stands against a neighbour and ends in a gable.
 * `pitch`: rise per metre of run; `maxRun`: no slope runs further in than this (the rest is level).
 */
export function hipRoof(eaves: Ring[], against: (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => boolean, pitch: number, maxRun: number, step = 1.5): HipRoof | null {
  // (the eave's line without its jogs of a hand's width: each would be a corner for every band to carry)
  let house: Path[] = eaves.map((r) => r.x.map((x, k) => ({ X: Math.round(x * S), Y: Math.round(r.z[k] * S) })));
  house = C.Clipper.CleanPolygons(C.Clipper.SimplifyPolygons(house, C.PolyFillType.pftEvenOdd), 12) as Path[];
  house = house.filter((p) => p.length >= 3);
  if (!house.length) return null;
  // ---- the gables, and the outline carried out across them
  let front = house;
  const out = (maxRun + 3) * S, quads: Path[] = [], gables: number[] = [];
  let free = 0, turned = 0;
  for (const p of house) turned += areaOf(p);
  const side = turned >= 0 ? 1 : -1;
  for (const p of house) {
    // (the way out of the house across an edge: to the right of an outer ring's edges where the rings turn to the
    // left, and of a hole's, which runs the other way)
    const n = p.length, nrm: [number, number][] = [], is: boolean[] = [];
    for (let k = 0; k < n; k++) {
      const a = p[k], b = p[(k + 1) % n], ex = b.X - a.X, ey = b.Y - a.Y, l = Math.hypot(ex, ey) || 1;
      nrm.push([(side * ey) / l, (-side * ex) / l]);
      is.push(l > 30 && against(a.X / S, a.Y / S, b.X / S, b.Y / S, nrm[k][0], nrm[k][1]));
      if (!is[k]) free += l;
    }
    for (let k = 0; k < n; k++) {
      if (!is[k]) continue;
      const j = (k + 1) % n, a = p[k], b = p[j], [nx, ny] = nrm[k];
      gables.push(a.X, a.Y, b.X, b.Y, nx, ny);
      quads.push([a, b, { X: Math.round(b.X + nx * out), Y: Math.round(b.Y + ny * out) }, { X: Math.round(a.X + nx * out), Y: Math.round(a.Y + ny * out) }]);
      // (and the wedge left open where two gables meet at an outer corner)
      if (is[j]) {
        const [mx, my] = nrm[j];
        quads.push([b, { X: Math.round(b.X + nx * out), Y: Math.round(b.Y + ny * out) }, { X: Math.round(b.X + (nx + mx) * out), Y: Math.round(b.Y + (ny + my) * out) }, { X: Math.round(b.X + mx * out), Y: Math.round(b.Y + my * out) }]);
      }
    }
  }
  // (a house walled in on every side has no eave to rise from)
  if (free < 200) return null;
  if (quads.length) front = clip(C.ClipType.ctUnion, house, quads, C.PolyFillType.pftNonZero);
  const off = new C.ClipperOffset(6, 0.25);
  off.AddPaths(front, C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  type Step = { d: number; wave: Path[]; len: number; paths: Path[]; area: number };
  const areaIn = (paths: Path[]) => { let a = 0; for (const p of paths) a += areaOf(p); return Math.abs(a) / (S * S); };
  const stepAt = (d: number): Step => {
    const wave: Path[] = [];
    off.Execute(wave, -d * S);
    // (cut back to the house, where a gable carried the outline out)
    const paths = wave.length && quads.length ? clip(C.ClipType.ctIntersection, wave, house) : wave;
    return { d, wave, len: wave.length ? lengthOf(wave, 0)[0] : 0, paths, area: areaIn(paths) };
  };
  /** a wing closed between `a` and `b`: the outline is shorter at b than a's corners alone make it */
  const closed = (a: Step, b: Step) => b.len < lengthOf(a.wave, b.d - a.d)[1] - Math.max(3, 0.05 * a.len);
  // ---- the steps kept: the last before each wing closes, and the top. Each stride is most of what is left of the
  // roof's run, reckoned from its plan: the area still to cover over the length of eave it is covered from
  const first: Step = { d: 0, wave: front, len: lengthOf(front, 0)[0], paths: house, area: areaIn(house) };
  const kept: Step[] = [first];
  const keep = (s: Step) => { if (s.paths.length && kept[kept.length - 1].d < s.d - 1e-6) kept.push(s); };
  let cur = first, eave = free / S;
  for (let n = 0; n < 12; n++) {
    const left = cur.area / Math.max(eave, 0.5);
    if (cur.d >= maxRun - 1e-6 || left < 0.3) { keep(cur); break; }
    const stride = Math.min(maxRun - cur.d, Math.max(0.6, Math.min(3.5, 0.85 * left)));
    let now = stepAt(cur.d + stride);
    if (!now.paths.length) {
      // (the roof closes within this stride: the last of it, to a quarter of the stride)
      const half = stepAt(cur.d + stride / 2);
      if (half.paths.length) {
        if (closed(cur, half)) keep(cur);
        const more = stepAt(cur.d + stride * 0.75);
        keep(more.paths.length ? more : half);
      } else {
        const less = stepAt(cur.d + stride / 4);
        keep(less.paths.length ? less : cur);
      }
      break;
    }
    if (closed(cur, now)) {
      const mid = stepAt(cur.d + stride / 2);
      keep(mid.paths.length && !closed(cur, mid) ? mid : cur);
      if (mid.paths.length && closed(mid, now) && closed(cur, mid)) keep(mid);
    }
    // (the eave's length now, from the plan it took off over this stride)
    eave = Math.max((cur.area - now.area) / stride, 0.5);
    cur = now;
  }
  // ---- the bands between the kept steps, the top
  const layers = kept.map((k) => ({ d: k.d, paths: k.paths }));
  const tri: number[] = [];
  const lay = (ex: Ex[], upper: Path[] | null, zLow: number, zHigh: number) => {
    for (const e of ex) {
      const coords: number[] = [], holes: number[] = [], rise: number[] = [];
      const add = (p: Path) => { for (const q of p) { coords.push(q.X, q.Y); rise.push(!upper || near2(upper, q.X, q.Y) > 9 ? zLow : zHigh); } };
      add(e.outer);
      for (const h of e.holes) { holes.push(coords.length / 2); add(h); }
      const idx = earcut(coords, holes, 2);
      for (let k = 0; k < idx.length; k += 3) {
        const a = idx[k], b = idx[k + 1], c = idx[k + 2];
        const ax = coords[a * 2] / S, az = coords[a * 2 + 1] / S, bx = coords[b * 2] / S, bz = coords[b * 2 + 1] / S, cx = coords[c * 2] / S, cz = coords[c * 2 + 1] / S;
        if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 2e-4) continue;
        tri.push(ax, rise[a], az, bx, rise[b], bz, cx, rise[c], cz);
      }
    }
  };
  for (let i = 0; i + 1 < layers.length; i++) lay(exPolygons(C.ClipType.ctDifference, layers[i].paths, layers[i + 1].paths), layers[i + 1].paths, layers[i].d * pitch, layers[i + 1].d * pitch);
  const topLayer = layers[layers.length - 1];
  lay(exPolygons(C.ClipType.ctUnion, topLayer.paths, null), null, topLayer.d * pitch, topLayer.d * pitch);
  if (!tri.length) return null;
  // ---- the gables' walls: under the roof's own edge along each, corner to corner of the triangles that end there
  const walls: number[] = [];
  for (let g = 0; g < gables.length; g += 6) {
    const ax = gables[g] / S, az = gables[g + 1] / S, ex = gables[g + 2] / S - ax, ez = gables[g + 3] / S - az, l2 = ex * ex + ez * ez, nx = gables[g + 4], nz = gables[g + 5];
    const pts: [number, number][] = [];
    for (let k = 0; k < tri.length; k += 3) {
      const px = tri[k] - ax, pz = tri[k + 2] - az;
      if (Math.abs(px * nx + pz * nz) > 0.04) continue;
      const t = (px * ex + pz * ez) / l2;
      if (t > -0.005 && t < 1.005) pts.push([t, tri[k + 1]]);
    }
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (let k = 0; k + 1 < pts.length; k++) {
      const [t0, r0] = pts[k], [t1, r1] = pts[k + 1];
      if (t1 - t0 < 1e-4 || r0 + r1 < 0.05) continue;
      walls.push(ax + ex * t0, r0, az + ez * t0, ax + ex * t1, r1, az + ez * t1, nx, nz);
    }
  }
  // ---- the ridges and hips: an edge two triangles share, whose slopes turn away from each other
  const ridges: number[] = [];
  {
    // (a corner's number: its place to 2 cm, in 45 bits; an edge waits under its lower corner for its other triangle)
    const nrm: number[] = [], edges = new Map<number, number[]>();
    const id = (k: number) => ((Math.round(tri[k] * 50) + 131072) * 262144 + Math.round(tri[k + 2] * 50) + 131072) * 512 + Math.round(tri[k + 1] * 50);
    for (let t = 0; t < tri.length; t += 9) {
      const e1x = tri[t + 3] - tri[t], e1y = tri[t + 4] - tri[t + 1], e1z = tri[t + 5] - tri[t + 2], e2x = tri[t + 6] - tri[t], e2y = tri[t + 7] - tri[t + 1], e2z = tri[t + 8] - tri[t + 2];
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const l = (Math.hypot(nx, ny, nz) || 1) * (ny < 0 ? -1 : 1);
      nx /= l; ny /= l; nz /= l;
      nrm.push(nx, ny, nz);
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3, c = (a + 2) % 3, ka = id(t + a * 3), kb = id(t + b * 3), lo = Math.min(ka, kb), hi = Math.max(ka, kb);
        let list = edges.get(lo);
        if (!list) edges.set(lo, (list = []));
        const at = list.indexOf(hi);
        if (at < 0 || at % 2) { list.push(hi, t); continue; }
        const ot = list[at + 1], o = (ot / 9) * 3, m = (t / 9) * 3;
        list[at] = -1;
        // (two slopes that part by 50 degrees and more in plan: a ridge or a hip, not the facets of one slope)
        if (nrm[o] * nrm[m] + nrm[o + 1] * nrm[m + 1] + nrm[o + 2] * nrm[m + 2] > 0.93) continue;
        // (this triangle's far corner lies under the other's plane: the two fall away from the edge)
        const pa = t + a * 3, pc = t + c * 3;
        if ((tri[pc] - tri[pa]) * nrm[o] + (tri[pc + 1] - tri[pa + 1]) * nrm[o + 1] + (tri[pc + 2] - tri[pa + 2]) * nrm[o + 2] > -0.02) continue;
        const pb = t + b * 3, mx = nrm[o] + nrm[m], my = nrm[o + 1] + nrm[m + 1], mz = nrm[o + 2] + nrm[m + 2], ml = Math.hypot(mx, my, mz) || 1;
        if (Math.hypot(tri[pb] - tri[pa], tri[pb + 1] - tri[pa + 1], tri[pb + 2] - tri[pa + 2]) < 1) continue;
        ridges.push(tri[pa], tri[pa + 1], tri[pa + 2], tri[pb], tri[pb + 1], tri[pb + 2], mx / ml, my / ml, mz / ml);
      }
    }
  }
  return { tri, walls, ridges, top: topLayer.d * pitch };
}
