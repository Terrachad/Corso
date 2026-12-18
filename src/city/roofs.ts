// Pitched roofs over any outline: every free edge of the house carries one slope up from its eave, the slopes meet
// in ridges, hips and valleys, and an edge that stands against a neighbour ends its roof in a gable.
//
// The roof is the lowest of its eaves' planes. Each free edge has one plane, rising from the edge at the pitch, and
// that plane holds over the ground square in from the edge (carried on to the corner's bisector where the outline
// turns inward, so the two planes there meet in a valley). At
// every point the roof is the lowest plane that holds there; further than the longest run from every eave it is
// level. So each face of the roof is a piece of one plane, cut out of the plan by the planes that lie under it: no
// face is fitted or blended, and none can leave the outline it was cut from.
//
// A gable is made by building the roof of a wider outline and cutting it back to the house: past a run of gable
// walls the eaves either side are carried straight on, so their slopes run through the gable's wall unbroken. Every
// roof is looked over before it is kept (the faces cover the plan once, no two meet at different heights); one with
// gables that fails is built again with every edge an eave, and one that fails so keeps a flat roof.
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';

const C = ClipperLib;
/** clipper's whole numbers: millimetres, from an origin near the house */
export const RS = 1000;
export type Pt = { X: number; Y: number };
export type Path = Pt[];
type Ex = { outer: Path; holes: Path[] };

const EVEN = C.PolyFillType.pftEvenOdd, NONZERO = C.PolyFillType.pftNonZero;
const areaOf = (p: Path) => { let a = 0; for (let k = 0, n = p.length; k < n; k++) { const q = p[(k + 1) % n]; a += p[k].X * q.Y - q.X * p[k].Y; } return a / 2; };
const turnedLeft = (p: Path) => (areaOf(p) >= 0 ? p : p.slice().reverse());
const turnedRight = (p: Path) => (areaOf(p) < 0 ? p : p.slice().reverse());

function exOf(type: number, a: Path[], b: Path[] | null, bFill = EVEN, aFill = EVEN): Ex[] {
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b && b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(type, tree, aFill, bFill);
  return C.JS.PolyTreeToExPolygons(tree) as Ex[];
}
function clip(type: number, a: Path[], b: Path[], aFill = EVEN, bFill = EVEN): Path[] {
  const c = new C.Clipper(), out: Path[] = [];
  c.AddPaths(a, C.PolyType.ptSubject, true);
  c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(type, out, aFill, bFill);
  return out;
}

/**
 * The plan a house's roof may cover: its own outline (`own`, holes after the outer ring), less every neighbour that
 * stands through it (`through`: outlines that overlap this one in the map and are the taller), with the eave's
 * overhang (`eave`: the outer ring carried out where an edge has one) where no neighbour at all stands under it
 * (`all`: their outlines, and the eaves of those that come first). Jogs under 1.5 cm are taken out; a piece under half a square metre is dropped.
 */
export function roofRegion(own: Path[], eave: Path | Path[] | null, through: Path[][], all: Path[][]): Path[] {
  // (each neighbour's rings turned so that several may be taken at once: its ground counts once, its courtyards for nothing)
  const turned = (list: Path[][]) => { const o: Path[] = []; for (const b of list) b.forEach((r, ri) => o.push(ri ? turnedRight(r) : turnedLeft(r))); return o; };
  let region = own;
  if (through.length) region = clip(C.ClipType.ctDifference, region, turned(through), EVEN, NONZERO);
  if (eave) {
    // (at a sharp corner the eave's own corner is cut off a metre out)
    let strip: Path[];
    if (Array.isArray(eave[0])) strip = clip(C.ClipType.ctDifference, eave as Path[], own); // (every ring's eave, a courtyard's too, as it is)
    else {
      const off = new C.ClipperOffset(2, 0.25), most: Path[] = [];
      off.AddPath(own[0], C.JoinType.jtMiter, C.EndType.etClosedPolygon);
      off.Execute(most, 500);
      strip = clip(C.ClipType.ctDifference, clip(C.ClipType.ctIntersection, [eave as Path], most), [own[0]]);
    }
    if (all.length && strip.length) strip = clip(C.ClipType.ctDifference, strip, turned(all), EVEN, NONZERO);
    if (strip.length) region = clip(C.ClipType.ctUnion, region, strip, NONZERO, NONZERO);
  }
  if (through.length || eave) region = C.Clipper.SimplifyPolygons(C.Clipper.CleanPolygons(region, 15) as Path[], EVEN) as Path[];
  return region.filter((p) => p.length >= 3 && Math.abs(areaOf(p)) > 0.5 * RS * RS);
}

/** the region's pieces as triangles (a flat roof's): each piece's corners (x, y pairs, clipper's units) and the corners of its triangles */
export function regionPieces(region: Path[]): { flat: number[]; tri: number[] }[] {
  return exOf(C.ClipType.ctUnion, region, null).map((e) => {
    const flat: number[] = [], holes: number[] = [];
    for (const q of e.outer) flat.push(q.X, q.Y);
    for (const h of e.holes) { holes.push(flat.length / 2); for (const q of h) flat.push(q.X, q.Y); }
    return { flat, tri: earcut(flat, holes, 2) };
  });
}

export interface HipRoof {
  /** the roof's triangles: x, rise above the eave, z for each of three corners (metres from the origin) */
  tri: number[];
  /** the walls under the roof's edge where it ends above the eave (a gable): x, rise, z at one end, x, rise, z at the other, and the way out of the house (x, z) */
  walls: number[];
  /** the ridges and hips, where two slopes meet and fall away from each other: x, rise, z at each end and the mean of the two slopes' normals */
  ridges: number[];
  /** the highest rise (m) */
  top: number;
  /** built with gables, or with every edge an eave */
  gabled: boolean;
  /** the pitch it was built to (rise per metre of run), and the level top left in its middle (m2) */
  pitch: number;
  terrace: number;
  /** the planes the slopes lie in: the way in from the eave (x, z), where it stands (the plane rises from the line
   *  n . p = c, metres), and what it rises from: 0 an edge of the house, 1 an eave carried on past a gable, 2 the turn
   *  of an inward corner; 0 as well for an edge of the calmer outline that lies along the house's own */
  planes: number[];
}

type Feature = { nx: number; ny: number; c: number; dom: number[]; x0: number; x1: number; y0: number; y1: number; from: number };

/** a convex outline (x, y pairs) cut to the side of a line where a * x + b * y < c (no corner twice running: a side
 *  of no length has no inside) */
function cut(p: number[], a: number, b: number, c: number): number[] {
  const out: number[] = [];
  let m = 0;
  for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n, xi = p[i * 2], yi = p[i * 2 + 1], d0 = a * xi + b * yi - c, d1 = a * p[j * 2] + b * p[j * 2 + 1] - c;
    if (d0 < 0 && (m < 2 || Math.abs(out[m - 2] - xi) > 1e-3 || Math.abs(out[m - 1] - yi) > 1e-3)) { out.push(xi, yi); m += 2; }
    if ((d0 < 0) !== (d1 < 0)) {
      const t = d0 / (d0 - d1), x = xi + (p[j * 2] - xi) * t, y = yi + (p[j * 2 + 1] - yi) * t;
      if (m < 2 || Math.abs(out[m - 2] - x) > 1e-3 || Math.abs(out[m - 1] - y) > 1e-3) { out.push(x, y); m += 2; }
    }
  }
  while (m >= 4 && Math.abs(out[0] - out[m - 2]) < 1e-3 && Math.abs(out[1] - out[m - 1]) < 1e-3) { out.length -= 2; m -= 2; }
  return out;
}
/** a ring cut to a box, side by side: inside the box it turns round every point as often as it did (the pieces a
 *  hollow ring leaves along the box's sides lie on each other and enclose nothing) */
function boxed(p: Path, x0: number, y0: number, x1: number, y1: number): Path {
  let cur = p;
  for (let side = 0; side < 4 && cur.length; side++) {
    const out: Path = [], lim = side === 0 ? x0 : side === 1 ? x1 : side === 2 ? y0 : y1, onX = side < 2, low = side % 2 === 0;
    for (let i = 0, n = cur.length; i < n; i++) {
      const a = cur[i], b = cur[(i + 1) % n], va = onX ? a.X : a.Y, vb = onX ? b.X : b.Y;
      const ia = low ? va >= lim : va <= lim, ib = low ? vb >= lim : vb <= lim;
      if (ia) out.push(a);
      if (ia !== ib) { const t = (lim - va) / (vb - va); out.push(onX ? { X: lim, Y: Math.round(a.Y + (b.Y - a.Y) * t) } : { X: Math.round(a.X + (b.X - a.X) * t), Y: lim }); }
    }
    cur = out;
  }
  return cur;
}
const toPath = (p: number[]): Path => { const o: Path = []; for (let i = 0; i < p.length; i += 2) o.push({ X: Math.round(p[i]), Y: Math.round(p[i + 1]) }); return o; };

/**
 * The roof over `region` (clipper paths, even-odd). `gable(ax, ay, bx, by, nx, ny)`: the edge from a to b, whose way
 * into the house is (nx, ny), stands against a neighbour and carries no slope (not asked where `hipped`).
 * `pitch`: rise per metre of run; `maxRun`: no slope runs further in than this (the rest is level).
 * Null where no sound roof comes of it: the house then keeps a flat one.
 */
/** how often a roof failed its look-over, by what failed (a roof with gables is then built hipped, a hipped one left flat) */
export const roofFallbacks: Record<string, number> = {};
export function planeRoof(region: Path[], gable: (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => boolean, pitch: number, maxRun: number, hipped = false, smooth = 0): HipRoof | null {
  const R = maxRun * RS;
  const whole = exOf(C.ClipType.ctUnion, region, null);
  if (!whole.length) return null;
  let regionArea = 0, anyGable = false;
  for (const e of whole) { regionArea += Math.abs(areaOf(e.outer)); for (const h of e.holes) regionArea -= Math.abs(areaOf(h)); }
  // ---- the outline the roof is built to: the house's own with its jogs taken out (`smooth`: half the width of what
  // goes). A bump or a wing narrower than that is left off and keeps a level ledge at the eave; a notch as narrow is
  // roofed across, the roof's edge standing above it on its own wall. Each jog was a hip, a valley or a gablet of
  // its own, and from above a block of the old city was all of them
  let ex = whole, outline = whole, ledges: Ex[] = [];
  if (smooth > 0) {
    const turned: Path[] = [];
    for (const e of whole) { turned.push(turnedLeft(e.outer)); for (const h of e.holes) turned.push(turnedRight(h)); }
    const moved = (p: Path[], by: number) => { const off = new C.ClipperOffset(4, 0.25), out: Path[] = []; off.AddPaths(p, C.JoinType.jtMiter, C.EndType.etClosedPolygon); off.Execute(out, by); return out; };
    const drawnIn = moved(turned, -smooth * RS);
    // (3 mm proud of the walls it follows, so the house's own edge is the roof's wherever nothing was taken out)
    const calm = drawnIn.length ? moved(moved(drawnIn, 2 * smooth * RS), -smooth * RS + 3) : [];
    if (calm.length) {
      const core = exOf(C.ClipType.ctIntersection, turned, calm, NONZERO, NONZERO);
      let coreArea = 0;
      for (const e of core) { coreArea += Math.abs(areaOf(e.outer)); for (const h of e.holes) coreArea -= Math.abs(areaOf(h)); }
      if (coreArea > 0.6 * regionArea) {
        ex = core;
        outline = exOf(C.ClipType.ctUnion, calm, null, EVEN, NONZERO);
        const corePaths: Path[] = [];
        for (const e of core) { corePaths.push(turnedLeft(e.outer)); for (const h of e.holes) corePaths.push(turnedRight(h)); }
        ledges = exOf(C.ClipType.ctDifference, turned, corePaths, NONZERO, NONZERO).filter((e) => Math.abs(areaOf(e.outer)) > 400);
      }
    }
  }
  // ---- the gables. A roof with gables is the roof of a wider outline, cut back to the house: past each run of
  // gable walls the eaves either side of it are carried straight on, so their slopes run through the gable unbroken
  let src = outline;
  if (!hipped) {
    const D = R + RS, more: Path[] = [];
    let free = 0;
    for (const e of outline) [e.outer, ...e.holes].forEach((p, ri) => {
      const n = p.length, s = (areaOf(p) >= 0 ? 1 : -1) * (ri ? -1 : 1);
      const ux: number[] = [], uy: number[] = [], nx: number[] = [], ny: number[] = [], len: number[] = [], is: boolean[] = [];
      for (let k = 0; k < n; k++) {
        const a = p[k], b = p[(k + 1) % n], dx = b.X - a.X, dy = b.Y - a.Y, l = Math.hypot(dx, dy) || 1;
        ux.push(dx / l); uy.push(dy / l); nx.push((-s * dy) / l); ny.push((s * dx) / l); len.push(l);
        is.push(l >= 600 && gable(a.X, a.Y, b.X, b.Y, nx[k], ny[k]));
      }
      // (a jog under 0.6 m is of a kind with the longer wall beside it)
      const short = is.slice();
      for (let k = 0; k < n; k++) if (len[k] < 600) {
        let q = (k + n - 1) % n, j = (k + 1) % n, c = 0;
        while (len[q] < 600 && c++ < n) q = (q + n - 1) % n;
        for (c = 0; len[j] < 600 && c++ < n;) j = (j + 1) % n;
        short[k] = len[q] >= len[j] ? is[q] : is[j];
      }
      const g = short;
      for (let k = 0; k < n; k++) if (!g[k]) free += len[k];
      if (!g.some(Boolean)) return;
      anyGable = true;
      const eaves = g.filter((v) => !v).length;
      if (eaves === 0) return;
      for (let k = 0; k < n; k++) {
        // (a run of gables begins after an eave)
        if (g[k] || !g[(k + 1) % n]) continue;
        const chain: Pt[] = [p[(k + 1) % n]];
        let m = (k + 1) % n;
        while (g[m]) { m = (m + 1) % n; chain.push(p[m]); }
        // (k: the eave before the run, m: the eave after it)
        if (eaves > 1) {
          const b = chain[0], a = chain[chain.length - 1];
          chain.push({ X: Math.round(a.X - ux[m] * D), Y: Math.round(a.Y - uy[m] * D) }, { X: Math.round(b.X + ux[k] * D), Y: Math.round(b.Y + uy[k] * D) });
          more.push(chain);
        } else {
          // (one eave only: each gable's wall is carried straight out, with the corner between two of them)
          for (let q = (k + 1) % n; q !== m; q = (q + 1) % n) {
            const a = p[q], b = p[(q + 1) % n], j = (q + 1) % n;
            more.push([a, b, { X: Math.round(b.X - nx[q] * D), Y: Math.round(b.Y - ny[q] * D) }, { X: Math.round(a.X - nx[q] * D), Y: Math.round(a.Y - ny[q] * D) }]);
            if (j !== m) more.push([b, { X: Math.round(b.X - nx[q] * D), Y: Math.round(b.Y - ny[q] * D) }, { X: Math.round(b.X - (nx[q] + nx[j]) * D), Y: Math.round(b.Y - (ny[q] + ny[j]) * D) }, { X: Math.round(b.X - nx[j] * D), Y: Math.round(b.Y - ny[j] * D) }]);
          }
        }
      }
    });
    // (a house walled in on every side has no eave to rise from)
    if (free < 2 * RS) return null;
    if (more.length) {
      const own: Path[] = [];
      for (const e of outline) { own.push(turnedLeft(e.outer)); for (const h of e.holes) own.push(turnedRight(h)); }
      const wide = (C.Clipper.SimplifyPolygons(more, NONZERO) as Path[]).map(turnedLeft);
      const c = new C.Clipper(), tree = new C.PolyTree();
      c.AddPaths(own, C.PolyType.ptSubject, true);
      c.AddPaths(wide, C.PolyType.ptClip, true);
      c.Execute(C.ClipType.ctUnion, tree, NONZERO, NONZERO);
      src = C.JS.PolyTreeToExPolygons(tree) as Ex[];
    }
  }
  const edgesOf: number[] = [], allRings: Path[] = [];
  for (const e of ex) for (const r of [e.outer, ...e.holes]) {
    allRings.push(r);
    for (let k = 0, n = r.length; k < n; k++) { const q = r[(k + 1) % n]; edgesOf.push(r[k].X, r[k].Y, q.X, q.Y); }
  }
  // (the house's own walls, whatever the roof's outline left off)
  const wallsOf: number[] = [];
  for (const e of whole) for (const r of [e.outer, ...e.holes]) for (let k = 0, n = r.length; k < n; k++) { const q = r[(k + 1) % n]; wallsOf.push(r[k].X, r[k].Y, q.X, q.Y); }
  // ---- the eaves' planes and the ground each holds over
  const feats: Feature[] = [];
  const feature = (nx: number, ny: number, ax: number, ay: number, dom: number[], from: number) => {
    if (dom.length < 6) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < dom.length; i += 2) { x0 = Math.min(x0, dom[i]); x1 = Math.max(x1, dom[i]); y0 = Math.min(y0, dom[i + 1]); y1 = Math.max(y1, dom[i + 1]); }
    feats.push({ nx, ny, c: nx * ax + ny * ay, dom, x0, x1, y0, y1, from });
  };
  // (the house's own box: a plane whose ground lies clear of it is not kept)
  let hx0 = Infinity, hx1 = -Infinity, hy0 = Infinity, hy1 = -Infinity;
  for (const e of ex) for (const q of e.outer) { hx0 = Math.min(hx0, q.X); hx1 = Math.max(hx1, q.X); hy0 = Math.min(hy0, q.Y); hy1 = Math.max(hy1, q.Y); }
  for (const e of src) {
    [e.outer, ...e.holes].forEach((p, ri) => {
      const n = p.length, s = (areaOf(p) >= 0 ? 1 : -1) * (ri ? -1 : 1);
      // (each edge: its direction and its way into the house)
      const ux: number[] = [], uy: number[] = [], nx: number[] = [], ny: number[] = [];
      for (let k = 0; k < n; k++) {
        const a = p[k], b = p[(k + 1) % n], dx = b.X - a.X, dy = b.Y - a.Y, l = Math.hypot(dx, dy) || 1;
        ux.push(dx / l); uy.push(dy / l); nx.push((-s * dy) / l); ny.push((s * dx) / l);
      }
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, q = (k + n - 1) % n, a = p[k], b = p[j];
        // (the ground this plane may hold over: in from the edge as far as a slope runs, cut at each end)
        const L = 4 * R;
        let dom = [a.X - ux[k] * L, a.Y - uy[k] * L, b.X + ux[k] * L, b.Y + uy[k] * L, b.X + ux[k] * L + nx[k] * R, b.Y + uy[k] * L + ny[k] * R, a.X - ux[k] * L + nx[k] * R, a.Y - uy[k] * L + ny[k] * R];
        /** cut by the line through `v` along (wx, wy), keeping the edge's own side */
        const end = (v: Pt, wx: number, wy: number, keepX: number, keepY: number) => {
          let ca = -wy, cb = wx;
          if (ca * (keepX - v.X) + cb * (keepY - v.Y) > 0) { ca = -ca; cb = -cb; }
          dom = cut(dom, ca, cb, ca * v.X + cb * v.Y);
        };
        // -- the end at b, against the next edge
        if (s * (ux[k] * uy[j] - uy[k] * ux[j]) >= -1e-6) end(b, nx[k], ny[k], a.X, a.Y);
        else {
          // (the outline turns inward: the two planes meet in a valley along the bisector; a turn past 100 degrees
          // is taken in two or three, with a plane of its own for each step between)
          const phi = Math.acos(Math.max(-1, Math.min(1, nx[k] * nx[j] + ny[k] * ny[j]))), m = Math.max(1, Math.ceil(phi / 1.75)), dl = phi / m;
          const way = nx[k] * ny[j] - ny[k] * nx[j] >= 0 ? 1 : -1;
          const rot = (t: number): [number, number] => { const co = Math.cos(way * t), si = Math.sin(way * t); return [nx[k] * co - ny[k] * si, nx[k] * si + ny[k] * co]; };
          const w0 = rot(dl / 2);
          end(b, w0[0], w0[1], a.X, a.Y);
          for (let i = 1; i < m; i++) {
            const u = rot(i * dl), wa = rot((i - 0.5) * dl), wb = rot((i + 0.5) * dl), far = (2 * R) / Math.cos(dl / 2);
            let wedge = [b.X, b.Y, b.X + wa[0] * far, b.Y + wa[1] * far, b.X + wb[0] * far, b.Y + wb[1] * far];
            wedge = cut(wedge, u[0], u[1], u[0] * b.X + u[1] * b.Y + R);
            feature(u[0], u[1], b.X, b.Y, wedge, 2);
          }
        }
        // -- the end at a, against the edge before
        if (s * (ux[q] * uy[k] - uy[q] * ux[k]) >= -1e-6) end(a, nx[k], ny[k], b.X, b.Y);
        else {
          const phi = Math.acos(Math.max(-1, Math.min(1, nx[k] * nx[q] + ny[k] * ny[q]))), m = Math.max(1, Math.ceil(phi / 1.75)), dl = phi / m;
          const way = nx[k] * ny[q] - ny[k] * nx[q] >= 0 ? 1 : -1, co = Math.cos((way * dl) / 2), si = Math.sin((way * dl) / 2);
          end(a, nx[k] * co - ny[k] * si, nx[k] * si + ny[k] * co, b.X, b.Y);
        }
        // (an edge of the house itself, or one the wider outline added)
        let from = src === whole ? 0 : 1 as number;
        if (from) {
          const mx = (a.X + b.X) / 2, my = (a.Y + b.Y) / 2;
          for (let i = 0; i < wallsOf.length && from; i += 4) {
            const edgesOf = wallsOf, ex2 = edgesOf[i + 2] - edgesOf[i], ey2 = edgesOf[i + 3] - edgesOf[i + 1], l = Math.hypot(ex2, ey2) || 1;
            // (the house's edge lies along this one: both its ends within 2 cm of this one's line, and they overlap)
            if (Math.abs((edgesOf[i] - a.X) * nx[k] + (edgesOf[i + 1] - a.Y) * ny[k]) > 12 || Math.abs((edgesOf[i + 2] - a.X) * nx[k] + (edgesOf[i + 3] - a.Y) * ny[k]) > 12) continue;
            const u = ((mx - edgesOf[i]) * ex2 + (my - edgesOf[i + 1]) * ey2) / (l * l);
            if (u > -0.001 && u < 1.001) from = 0;
          }
        }
        feature(nx[k], ny[k], a.X, a.Y, dom, from);
      }
    });
  }
  for (let k = feats.length - 1; k >= 0; k--) { const f = feats[k]; if (f.x0 > hx1 || f.x1 < hx0 || f.y0 > hy1 || f.y1 < hy0) feats.splice(k, 1); }
  if (!feats.length) return null;
  // ---- each plane's face: its ground, less wherever another plane lies under it, less the house's outside. The
  // ground is convex and so is each piece taken from it, so the face is kept as convex pieces, cut in floating
  // point; only a piece the house's outline runs through goes to the clipper
  const inHouse = (x: number, y: number) => {
    let inside = false;
    for (let k = 0; k < edgesOf.length; k += 4) {
      const ay = edgesOf[k + 1], by = edgesOf[k + 3];
      if ((ay > y) !== (by > y) && x < ((edgesOf[k + 2] - edgesOf[k]) * (y - ay)) / (by - ay) + edgesOf[k]) inside = !inside;
    }
    return inside;
  };
  /** twice the area of a convex piece, turned to the left as it is */
  const area2 = (p: number[]) => { let a = 0; for (let i = 0, n = p.length / 2; i < n; i++) { const j = (i + 1) % n; a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; } return a; };
  const leftward = (p: number[]) => {
    if (area2(p) >= 0) return p;
    const o: number[] = [];
    for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]);
    return o;
  };
  // (every face's rings, each a list of corners: x, y pairs; the face lies to the left of its rings)
  type Group = { f: Feature | null; rings: number[][] };
  const groups: Group[] = [];
  for (let k = 0; k < feats.length; k++) {
    const f = feats[k];
    let pieces: number[][] = [leftward(f.dom)];
    for (let j = 0; j < feats.length && pieces.length; j++) {
      if (j === k) continue;
      const o = feats[j];
      if (o.x0 > f.x1 || o.x1 < f.x0 || o.y0 > f.y1 || o.y1 < f.y0) continue;
      const a = o.nx - f.nx, b = o.ny - f.ny, c = o.c - f.c;
      let under: number[];
      if (Math.abs(a) + Math.abs(b) < 1e-7) {
        // (the same way up: one lies under the other everywhere, or they are one plane and the first keeps the ground)
        if (!(c > 0.5 || (c >= -0.5 && j < k))) continue;
        under = o.dom;
      } else under = cut(o.dom, a, b, c); // (o under f where o's rise is the less: n_o . x - c_o < n_f . x - c_f)
      if (under.length < 6) continue;
      under = leftward(under);
      if (area2(under) < 8) continue;
      let ux0 = Infinity, ux1 = -Infinity, uy0 = Infinity, uy1 = -Infinity;
      for (let i = 0; i < under.length; i += 2) { ux0 = Math.min(ux0, under[i]); ux1 = Math.max(ux1, under[i]); uy0 = Math.min(uy0, under[i + 1]); uy1 = Math.max(uy1, under[i + 1]); }
      const next: number[][] = [];
      for (const piece of pieces) {
        let px0 = Infinity, px1 = -Infinity, py0 = Infinity, py1 = -Infinity;
        for (let i = 0; i < piece.length; i += 2) { px0 = Math.min(px0, piece[i]); px1 = Math.max(px1, piece[i]); py0 = Math.min(py0, piece[i + 1]); py1 = Math.max(py1, piece[i + 1]); }
        if (px0 >= ux1 || px1 <= ux0 || py0 >= uy1 || py1 <= uy0) { next.push(piece); continue; }
        // (what of the piece lies outside each side of `under` in turn; what is left inside them all is taken)
        let rem = piece;
        for (let i = 0, n = under.length / 2; i < n && rem.length >= 6; i++) {
          const m = (i + 1) % n, ex2 = under[m * 2] - under[i * 2], ey2 = under[m * 2 + 1] - under[i * 2 + 1];
          // (a side of no length has no inside)
          if (ex2 * ex2 + ey2 * ey2 < 1e-4) continue;
          // (inside lies to the left: -ey * x + ex * y > the same at the side's start)
          const ca = ey2, cb = -ex2, cc = ey2 * under[i * 2] - ex2 * under[i * 2 + 1];
          const out = cut(rem, -ca, -cb, -cc);
          if (out.length >= 6 && area2(out) > 8) next.push(out);
          rem = cut(rem, ca, cb, cc);
        }
      }
      pieces = next;
    }
    if (!pieces.length) continue;
    // (the outline's edges about this plane's ground)
    const near: number[] = [];
    for (let i = 0; i < edgesOf.length; i += 4) {
      if (Math.max(edgesOf[i], edgesOf[i + 2]) < f.x0 || Math.min(edgesOf[i], edgesOf[i + 2]) > f.x1 || Math.max(edgesOf[i + 1], edgesOf[i + 3]) < f.y0 || Math.min(edgesOf[i + 1], edgesOf[i + 3]) > f.y1) continue;
      near.push(edgesOf[i], edgesOf[i + 1], edgesOf[i + 2], edgesOf[i + 3]);
    }
    const g: Group = { f, rings: [] };
    const crossed: Path[] = [];
    for (const piece of pieces) {
      // (does an edge of the outline run through the piece, more than 2 mm inside it)
      let through = false;
      const n = piece.length / 2;
      for (let i = 0; i < near.length && !through; i += 4) {
        const ax = near[i], ay = near[i + 1], dx = near[i + 2] - ax, dy = near[i + 3] - ay;
        let t0 = 0, t1 = 1;
        for (let q = 0; q < n && t0 < t1; q++) {
          const m = (q + 1) % n, ex2 = piece[m * 2] - piece[q * 2], ey2 = piece[m * 2 + 1] - piece[q * 2 + 1], el = Math.hypot(ex2, ey2) || 1;
          // (how far inside this side: to the left of it, less 2 mm)
          const d0 = (ex2 * (ay - piece[q * 2 + 1]) - ey2 * (ax - piece[q * 2])) / el - 2, dd = (ex2 * dy - ey2 * dx) / el;
          if (Math.abs(dd) < 1e-12) { if (d0 < 0) t1 = -1; continue; }
          const t = -d0 / dd;
          if (dd > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
        }
        if (t1 - t0 > 0 && (t1 - t0) * Math.hypot(dx, dy) > 2) through = true;
      }
      if (!through) {
        let cx = 0, cy = 0;
        for (let i = 0; i < n; i++) { cx += piece[i * 2]; cy += piece[i * 2 + 1]; }
        if (inHouse(cx / n, cy / n)) g.rings.push(piece);
        continue;
      }
      crossed.push(toPath(piece));
    }
    // (the pieces the outline runs through, cut to the house: each alone, lest two that touch be joined across a hair's gap)
    if (crossed.length) {
      const wx0 = Math.floor(f.x0) - 20, wy0 = Math.floor(f.y0) - 20, wx1 = Math.ceil(f.x1) + 20, wy1 = Math.ceil(f.y1) + 20, boxedRings: Path[] = [];
      for (const r of allRings) { const q = boxed(r, wx0, wy0, wx1, wy1); if (q.length >= 3) boxedRings.push(q); }
      for (const e of exOf(C.ClipType.ctIntersection, crossed, boxedRings, EVEN, NONZERO)) {
        for (const r of [turnedLeft(e.outer), ...e.holes.map(turnedRight)]) { const o: number[] = []; for (const q of r) o.push(q.X, q.Y); g.rings.push(o); }
      }
    }
    if (g.rings.length) groups.push(g);
  }
  // ---- the level top: what no plane's ground reaches (none where the outline drawn in by the longest run is nothing)
  {
    // (no circle of that radius fits a plan narrower than twice it, measured across its longest walls' directions,
    // or of less than the circle's area)
    let room = regionArea > Math.PI * (R - 50) * (R - 50);
    if (room) {
      let long: [number, number, number][] = [];
      for (let i = 0; i < edgesOf.length; i += 4) { const dx = edgesOf[i + 2] - edgesOf[i], dy = edgesOf[i + 3] - edgesOf[i + 1], l = Math.hypot(dx, dy); if (l > 0) long.push([l, -dy / l, dx / l]); }
      long = long.sort((p, q) => q[0] - p[0]).slice(0, 6);
      for (const [, wx, wy] of [...long, [0, 1, 0], [0, 0, 1]] as [number, number, number][]) {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < edgesOf.length; i += 4) { const d = edgesOf[i] * wx + edgesOf[i + 1] * wy; if (d < lo) lo = d; if (d > hi) hi = d; }
        if (hi - lo < 2 * (R - 50)) { room = false; break; }
      }
    }
    const off = new C.ClipperOffset(2, 20), deep: Path[] = [];
    if (room) {
      // (drawn in round its corners: no further from the walls than any plane's ground reaches)
      for (const e of src) { off.AddPath(e.outer, C.JoinType.jtRound, C.EndType.etClosedPolygon); for (const h of e.holes) off.AddPath(h, C.JoinType.jtRound, C.EndType.etClosedPolygon); }
      off.Execute(deep, -(R - 50));
    }
    if (deep.length) {
      const g: Group = { f: null, rings: [] };
      // (only about where the outline drawn in is left: the rest of the plan and the planes clear of it stay out)
      let dx0 = Infinity, dx1 = -Infinity, dy0 = Infinity, dy1 = -Infinity;
      for (const p of deep) for (const q of p) { dx0 = Math.min(dx0, q.X); dx1 = Math.max(dx1, q.X); dy0 = Math.min(dy0, q.Y); dy1 = Math.max(dy1, q.Y); }
      dx0 -= 400; dy0 -= 400; dx1 += 400; dy1 += 400;
      const part: Path[] = [];
      for (const r of allRings) { const q = boxed(r, dx0, dy0, dx1, dy1); if (q.length >= 3) part.push(q); }
      const over = feats.filter((f) => f.x1 > dx0 && f.x0 < dx1 && f.y1 > dy0 && f.y0 < dy1).map((f) => turnedLeft(toPath(f.dom)));
      for (const e of exOf(C.ClipType.ctDifference, part, over, NONZERO)) {
        for (const r of [turnedLeft(e.outer), ...e.holes.map(turnedRight)]) { const o: number[] = []; for (const q of r) o.push(q.X, q.Y); g.rings.push(o); }
      }
      if (g.rings.length) groups.push(g);
    }
  }

  // ---- the ledges: what of the house the calmer outline left off, level at the eave
  const LEDGE: Feature = { nx: 0, ny: 0, c: 0, dom: [], x0: 0, x1: 0, y0: 0, y1: 0, from: 3 };
  if (ledges.length) {
    const g: Group = { f: LEDGE, rings: [] };
    for (const e of ledges) for (const r of [turnedLeft(e.outer), ...e.holes.map(turnedRight)]) { const o: number[] = []; for (const q of r) o.push(q.X, q.Y); g.rings.push(o); }
    groups.push(g);
  }
  // ---- one corner for every place: corners within 3 mm are one, and a corner lying on another face's edge is put into it
  const vx: number[] = [], vy: number[] = [], cells = new Map<number, number[]>();
  const CELL = 64;
  const corner = (x: number, y: number) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), fx = x - cx * CELL, fy = y - cy * CELL;
    // (the next cell over only from within 3 mm of it)
    for (let ix = fx < 3 ? cx - 1 : cx, ix1 = fx > CELL - 3 ? cx + 1 : cx; ix <= ix1; ix++) for (let iy = fy < 3 ? cy - 1 : cy, iy1 = fy > CELL - 3 ? cy + 1 : cy; iy <= iy1; iy++) {
      const l = cells.get(ix * 2097152 + iy);
      if (l) for (const i of l) if (Math.abs(vx[i] - x) <= 3 && Math.abs(vy[i] - y) <= 3) return i;
    }
    const key = cx * 2097152 + cy;
    let l = cells.get(key);
    if (!l) cells.set(key, (l = []));
    vx.push(x); vy.push(y);
    l.push(vx.length - 1);
    return vx.length - 1;
  };
  const ringed = groups.map((g) => ({ f: g.f, ids: g.rings.map((r) => { const ids: number[] = []; for (let i = 0; i < r.length; i += 2) ids.push(corner(r[i], r[i + 1])); return ids; }) }));
  // (corners by 1 m cell, to find those that lie on an edge)
  const BIG = 1000, big = new Map<number, number[]>();
  for (let i = 0; i < vx.length; i++) {
    const key = Math.floor(vx[i] / BIG) * 2097152 + Math.floor(vy[i] / BIG);
    let l = big.get(key);
    if (!l) big.set(key, (l = []));
    l.push(i);
  }
  const topRise = maxRun * pitch;
  const riseOf = (f: Feature | null, i: number) => (f ? Math.max(0, ((f.nx * vx[i] + f.ny * vy[i] - f.c) / RS) * pitch) : topRise);
  const rise = new Float64Array(vx.length).fill(Infinity);
  type Side = { a: number; b: number; f: Feature | null; lx: number; ly: number };
  const edges = new Map<number, Side[]>();
  const tri: number[] = [];
  let laid = 0, top = 0, terrace = 0, filledTwice = false;
  const loops: { f: Feature | null; rings: number[][] }[] = [];
  for (const r of ringed) {
    // -- the face's own edges, each with the face on its left; an edge two of its pieces share is no edge of the face
    const own = new Map<number, number>();
    for (const ids0 of r.ids) {
      const out: number[] = [];
      for (let k = 0, n = ids0.length; k < n; k++) {
        const a = ids0[k], b = ids0[(k + 1) % n];
        if (a === b) continue;
        out.push(a);
        const ax = vx[a], ay = vy[a], dx = vx[b] - ax, dy = vy[b] - ay, l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
        const on: [number, number][] = [];
        for (let cx = Math.floor((Math.min(ax, ax + dx) - 3) / BIG), cx1 = Math.floor((Math.max(ax, ax + dx) + 3) / BIG); cx <= cx1; cx++) {
          // (the cells of this column the edge passes through, no others)
          let ta = 0, tb = 1;
          if (Math.abs(dx) > 1e-9) { const u0 = (cx * BIG - 3 - ax) / dx, u1 = ((cx + 1) * BIG + 3 - ax) / dx; ta = Math.max(0, Math.min(u0, u1)); tb = Math.min(1, Math.max(u0, u1)); }
          if (ta > tb) continue;
          const ya = ay + dy * ta, yb = ay + dy * tb;
          for (let cy = Math.floor((Math.min(ya, yb) - 3) / BIG), cy1 = Math.floor((Math.max(ya, yb) + 3) / BIG); cy <= cy1; cy++) {
            const cl = big.get(cx * 2097152 + cy);
            if (!cl) continue;
            for (const i of cl) {
              if (i === a || i === b) continue;
              const t = ((vx[i] - ax) * dx + (vy[i] - ay) * dy) / l2;
              if (t <= 0 || t >= 1 || Math.abs((vx[i] - ax) * dy - (vy[i] - ay) * dx) / l > 2.5) continue;
              on.push([t, i]);
            }
          }
        }
        on.sort((p, q) => p[0] - q[0]);
        for (const [, i] of on) if (out[out.length - 1] !== i) out.push(i);
      }
      while (out.length > 1 && out[0] === out[out.length - 1]) out.pop();
      for (let k = 0, n = out.length; k < n && n >= 2; k++) {
        const a = out[k], b = out[(k + 1) % n];
        if (a === b) continue;
        const back = b * 4194304 + a;
        if (own.get(back)) { const c = own.get(back)! - 1; if (c) own.set(back, c); else own.delete(back); } else own.set(a * 4194304 + b, (own.get(a * 4194304 + b) ?? 0) + 1);
      }
    }
    // -- the edges left, followed round into rings
    const from = new Map<number, number[]>();
    for (const key of own.keys()) { const a = Math.floor(key / 4194304), b = key % 4194304; let l = from.get(a); if (!l) from.set(a, (l = [])); l.push(b); }
    const rings: number[][] = [];
    for (const [start, l0] of from) {
      while (l0.length) {
        const ring = [start];
        let at = l0.pop()!, prev = start;
        for (let guard = 0; at !== start && guard < 100000; guard++) {
          ring.push(at);
          const l = from.get(at);
          if (!l || !l.length) { ring.length = 0; break; }
          // (where the face touches itself at a corner, the edge that turns furthest to the left: the face lies to
          // the left, so each part of it is walked round on its own and no ring crosses itself)
          let pick = l.length - 1;
          if (l.length > 1) {
            const ix = vx[at] - vx[prev], iy = vy[at] - vy[prev];
            let best = -Infinity;
            for (let q = 0; q < l.length; q++) { const ox2 = vx[l[q]] - vx[at], oy2 = vy[l[q]] - vy[at], turn = Math.atan2(ix * oy2 - iy * ox2, ix * ox2 + iy * oy2); if (turn > best) { best = turn; pick = q; } }
          }
          prev = at;
          at = l.splice(pick, 1)[0];
        }
        if (ring.length >= 3) rings.push(ring);
      }
    }
    if (rings.length) loops.push({ f: r.f, rings });
  }
  // (a corner that lies on a straight edge in every face it belongs to is no corner: left in, each cost a triangle or two)
  const turns = new Uint8Array(vx.length);
  for (const r of loops) for (const ring of r.rings) for (let k = 0, n = ring.length; k < n; k++) {
    const p = ring[(k + n - 1) % n], v = ring[k], q = ring[(k + 1) % n];
    const ax = vx[v] - vx[p], ay = vy[v] - vy[p], bx = vx[q] - vx[v], by = vy[q] - vy[v], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (ax * bx + ay * by <= 0 || Math.abs(ax * by - ay * bx) > Math.max(2e-3 * la * lb, 2.5 * Math.min(la, lb))) turns[v] = 1;
  }
  for (const r of loops) {
    r.rings = r.rings.map((ring) => ring.filter((i) => turns[i])).filter((ring) => ring.length >= 3);
    // (a ledge lies under the faces it meets, not in them: it takes no part in their corners' heights)
    if (r.f !== LEDGE) for (const ring of r.rings) for (const i of ring) rise[i] = Math.min(rise[i], riseOf(r.f, i));
  }
  for (const r of loops) {
    const areas = r.rings.map((ring) => { let a = 0; for (let k = 0, n = ring.length; k < n; k++) { const j = (k + 1) % n; a += vx[ring[k]] * vy[ring[j]] - vx[ring[j]] * vy[ring[k]]; } return a; });
    const outers = r.rings.map((_, i) => i).filter((i) => areas[i] > 0), holesOf = new Map<number, number[]>();
    for (let i = 0; i < r.rings.length; i++) {
      if (areas[i] > 0) continue;
      // (a hole belongs to the smallest outer ring round its first corner)
      let best = -1;
      const x = vx[r.rings[i][0]], y = vy[r.rings[i][0]];
      for (const o of outers) {
        if (best >= 0 && areas[o] >= areas[best]) continue;
        const ring = r.rings[o];
        let inside = false;
        for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
          const ay = vy[ring[k]], by = vy[ring[j]];
          if ((ay > y) !== (by > y) && x < ((vx[ring[j]] - vx[ring[k]]) * (y - ay)) / (by - ay) + vx[ring[k]]) inside = !inside;
        }
        if (inside) best = o;
      }
      if (best < 0 && outers.length) best = outers[0];
      if (best >= 0) { let l = holesOf.get(best); if (!l) holesOf.set(best, (l = [])); l.push(i); }
    }
    const lay: { coords: number[]; holes: number[]; id: number[]; want: number }[] = [];
    for (const o of outers) {
      const coords: number[] = [], holes: number[] = [], id: number[] = [];
      [o, ...(holesOf.get(o) ?? [])].forEach((ri, n) => {
        if (n) holes.push(id.length);
        const ring = r.rings[ri];
        for (let k = 0, m = ring.length; k < m; k++) {
          const a = ring[k], b = ring[(k + 1) % m];
          id.push(a); coords.push(vx[a], vy[a]);
          const key = a < b ? a * 4194304 + b : b * 4194304 + a;
          let l = edges.get(key);
          if (!l) edges.set(key, (l = []));
          // (the face lies to the left of each of its edges)
          l.push({ a, b, f: r.f, lx: -(vy[b] - vy[a]), ly: vx[b] - vx[a] });
        }
      });
      lay.push({ coords, holes, id, want: (areas[o] + (holesOf.get(o) ?? []).reduce((n, i) => n + areas[i], 0)) / 2 });
    }
    // (the triangles of each ring: they must come to the ring's own area. A ring that touches itself can be filled
    // twice over; the roof is then not kept)
    const put = (coords: number[], holes: number[], id: number[], out: number[]) => {
      const idx = earcut(coords, holes, 2);
      let sum = 0;
      for (let k = 0; k < idx.length; k += 3) {
        const a = id[idx[k]], b = id[idx[k + 1]], c = id[idx[k + 2]];
        const a2 = Math.abs((vx[b] - vx[a]) * (vy[c] - vy[a]) - (vy[b] - vy[a]) * (vx[c] - vx[a]));
        sum += a2 / 2;
        if (a2 >= 40) out.push(a, b, c);
      }
      return sum;
    };
    let got: number[] = [], sound = true;
    for (const l of lay) { const sum = put(l.coords, l.holes, l.id, got); if (Math.abs(sum - l.want) > Math.max(200, 1e-4 * l.want)) sound = false; }
    if (!sound) filledTwice = true;
    for (let k = 0; k < got.length; k += 3) {
      const a = got[k], b = got[k + 1], c = got[k + 2];
      const a2 = Math.abs((vx[b] - vx[a]) * (vy[c] - vy[a]) - (vy[b] - vy[a]) * (vx[c] - vx[a]));
      laid += a2 / 2;
      if (!r.f) terrace += a2 / 2;
      if (r.f === LEDGE) { tri.push(vx[a] / RS, 0, vy[a] / RS, vx[b] / RS, 0, vy[b] / RS, vx[c] / RS, 0, vy[c] / RS); continue; }
      tri.push(vx[a] / RS, rise[a], vy[a] / RS, vx[b] / RS, rise[b], vy[b] / RS, vx[c] / RS, rise[c], vy[c] / RS);
      top = Math.max(top, rise[a], rise[b], rise[c]);
    }
  }
  // ---- looked over: the faces cover the plan once, and no two meet at different heights
  // (a roof that fails with gables is built again with every edge an eave; one that fails so on the calmer outline
  // is built on the house's own; why, counted for tools/world/roof-report.ts)
  const again = (why = 'the plan not covered once') => {
    const k = (hipped ? 'hipped, ' : 'gabled, ') + (smooth ? '' : 'on its own outline, ') + why;
    roofFallbacks[k] = (roofFallbacks[k] ?? 0) + 1;
    if (anyGable && !hipped) return planeRoof(region, gable, pitch, maxRun, true, smooth);
    return smooth ? planeRoof(region, gable, pitch, maxRun, false, 0) : null;
  };
  if (filledTwice) return again('a face filled twice');
  if (!tri.length || Math.abs(laid - regionArea) > 0.003 * regionArea + 0.03 * RS * RS) return again();
  const walls: number[] = [], ridges: number[] = [];
  const onEdge = new Set<number>();
  const pl = Math.hypot(1, pitch);
  for (const l of edges.values()) {
    const { a, b } = l[0];
    if (l.length === 1) {
      onEdge.add(a); onEdge.add(b);
      const ra = riseOf(l[0].f, a), rb = riseOf(l[0].f, b);
      if (Math.max(ra, rb) < 0.03) continue;
      const ll = Math.hypot(l[0].lx, l[0].ly) || 1;
      walls.push(vx[a] / RS, ra, vy[a] / RS, vx[b] / RS, rb, vy[b] / RS, -l[0].lx / ll, -l[0].ly / ll);
      continue;
    }
    if (l.length !== 2) return again('an edge of ' + l.length + ' faces');
    const [p, q] = l;
    if (p.f === q.f) continue;
    if (p.f === LEDGE || q.f === LEDGE) {
      // (a ledge under a face that stands above the eave there: the roof's edge on its own wall)
      const up = p.f === LEDGE ? q : p, ra = riseOf(up.f, a), rb = riseOf(up.f, b), ll = Math.hypot(up.lx, up.ly) || 1;
      if (Math.max(ra, rb) > 0.03) walls.push(vx[a] / RS, ra, vy[a] / RS, vx[b] / RS, rb, vy[b] / RS, -up.lx / ll, -up.ly / ll);
      continue;
    }
    if (Math.abs(riseOf(p.f, a) - riseOf(q.f, a)) > 0.03 || Math.abs(riseOf(p.f, b) - riseOf(q.f, b)) > 0.03) return again('a step between faces');
    // (a ridge or a hip: the two slopes part by 50 degrees and more in plan, and each is the lower on its own side)
    const pnx = p.f ? p.f.nx : 0, pny = p.f ? p.f.ny : 0, qnx = q.f ? q.f.nx : 0, qny = q.f ? q.f.ny : 0;
    const P3 = p.f ? [(-pitch * pnx) / pl, 1 / pl, (-pitch * pny) / pl] : [0, 1, 0], Q3 = q.f ? [(-pitch * qnx) / pl, 1 / pl, (-pitch * qny) / pl] : [0, 1, 0];
    if (P3[0] * Q3[0] + P3[1] * Q3[1] + P3[2] * Q3[2] > 0.93) continue;
    // (toward p's side its own plane must rise the slower: else this is a valley)
    if ((pnx - qnx) * p.lx + (pny - qny) * p.ly > 0) continue;
    if (Math.hypot(vx[b] - vx[a], vy[b] - vy[a]) < 300) continue;
    const mx = P3[0] + Q3[0], my = P3[1] + Q3[1], mz = P3[2] + Q3[2], ml = Math.hypot(mx, my, mz) || 1;
    ridges.push(a, b, mx / ml, my / ml, mz / ml);
  }
  // (a ridge's tiles stop a hand short of the roof's edge: laid to the corner they stood out past it)
  const caps: number[] = [];
  for (let k = 0; k < ridges.length; k += 5) {
    const a = ridges[k], b = ridges[k + 1];
    let ax = vx[a] / RS, ay = rise[a], az = vy[a] / RS, bx = vx[b] / RS, by = rise[b], bz = vy[b] / RS;
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dz), t = Math.min(0.4, 0.24 / l);
    if (onEdge.has(a)) { ax += dx * t; ay += dy * t; az += dz * t; }
    if (onEdge.has(b)) { bx -= dx * t; by -= dy * t; bz -= dz * t; }
    // (and no nearer the roof's edge than their own width anywhere along: a hip that runs out beside a wall)
    const clear = (x: number, z: number) => {
      const X = x * RS, Y = z * RS;
      for (let i = 0; i < edgesOf.length; i += 4) {
        const ex2 = edgesOf[i + 2] - edgesOf[i], ey2 = edgesOf[i + 3] - edgesOf[i + 1], l2 = ex2 * ex2 + ey2 * ey2;
        const u = l2 > 0 ? Math.min(1, Math.max(0, ((X - edgesOf[i]) * ex2 + (Y - edgesOf[i + 1]) * ey2) / l2)) : 0;
        if (Math.hypot(X - edgesOf[i] - ex2 * u, Y - edgesOf[i + 1] - ey2 * u) < 240) return false;
      }
      return true;
    };
    let u0 = 0, u1 = 1;
    const ll = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(ll / 0.2));
    while (u0 < 1 && !clear(ax + (bx - ax) * u0, az + (bz - az) * u0)) u0 += 1 / steps;
    while (u1 > u0 && !clear(ax + (bx - ax) * u1, az + (bz - az) * u1)) u1 -= 1 / steps;
    if ((u1 - u0) * ll < 0.5) continue;
    // (the middle too: a ridge may dip toward a notch in the wall)
    let mid = true;
    for (let q = 1; q < steps && mid; q++) { const u = u0 + ((u1 - u0) * q) / steps; mid = clear(ax + (bx - ax) * u, az + (bz - az) * u); }
    if (!mid) continue;
    const cx = ax + (bx - ax) * u0, cy = ay + (by - ay) * u0, cz = az + (bz - az) * u0;
    bx = ax + (bx - ax) * u1; by = ay + (by - ay) * u1; bz = az + (bz - az) * u1;
    caps.push(cx, cy, cz, bx, by, bz, ridges[k + 2], ridges[k + 3], ridges[k + 4]);
  }
  const planes: number[] = [];
  for (const r of loops) if (r.f && r.f !== LEDGE) planes.push(r.f.nx, r.f.ny, r.f.c / RS, r.f.from);
  return { tri, walls, ridges: caps, top, gabled: anyGable && !hipped, planes, pitch, terrace: terrace / (RS * RS) };
}
