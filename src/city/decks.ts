// Raised roads (tools/build-map.mjs, "raised roads"): a bridge, an embankment, a ramp, a deck over a rail yard or a
// street. The map gives each deck road flag DECK_FLAG, each of its nodes a height (`graph.lift`, decimetres), the
// decks' carriageway (`asphalt.deck`, driven) and what lies on them beside it (`asphalt.deckSide`: a car park, its
// aisles, footways and cycleways; drawn, not driven). This module answers the height of a deck anywhere on it, and
// builds what is drawn: the deck's top (in squares small enough that the height follows the road), its edge and
// underside, the walls of an embankment where it is low, piers where it stands over open ground, a kerb and a railing
// along its outer edge (concrete kerb, posts, rails, wavy vertical bars and a mesh behind, as on the Cavalcavia Bussa in
// the owner's street view of 2026-12-10), and a kerb where the carriageway meets the pavement beside it.
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';
import { DECK_MOUTH } from '../sim/decks';

export const DECK_FLAG = 2048;
/** the deck's depth under its top (m), and below what height it is an embankment, walled to the ground */
export const DECK_DEPTH = 1.0, EMBANKMENT = 2.2;
/** where a deck is on both levels, and where it is its street's ground too (src/sim/decks.ts; tools/build-map.mjs
 *  cuts the street's surface under a deck from DECK_MOUTH up to where a car fits under it) */
export { LOW_DECK, DECK_MOUTH } from '../sim/decks';

export interface DeckGraph { nodes: ArrayLike<number>; roads: ArrayLike<number>; lift?: ArrayLike<number> }
export interface PolySet { coords: ArrayLike<number>; rings: ArrayLike<number> }

/** The decks' centre lines with their heights, indexed for `heightAt`. */
export class Decks {
  /** per graph node: its height (m), 0 for the street */
  readonly lift: Float32Array;
  /** per road (the city file's order): 1 for a deck */
  readonly roadDeck: Uint8Array;
  /** deck segments: ax, az, bx, bz, height at a, height at b, half width */
  private S: number[] = [];
  private grid = new Map<number, number[]>();
  private static CELL = 16;
  /** how far from a centre line a point still finds its deck (m): the car park beside the Bussa reaches ~35 m */
  static REACH = 40;

  constructor(g: DeckGraph) {
    const n = g.nodes.length / 2;
    this.lift = new Float32Array(n);
    const L = g.lift ?? [];
    for (let i = 0; i + 1 < L.length; i += 2) this.lift[L[i]] = L[i + 1] / 10;
    const R = g.roads, deck: number[] = [], P = Decks.REACH;
    for (let i = 0; i < R.length; ) {
      const w = R[i + 1] / 10, f = R[i + 2], k = R[i + 4];
      deck.push(f & DECK_FLAG ? 1 : 0);
      if (f & DECK_FLAG) for (let j = 0; j + 1 < k; j++) {
        const a = R[i + 5 + j], b = R[i + 6 + j];
        const s = this.S.length / 7;
        this.S.push(g.nodes[a * 2] / 10, g.nodes[a * 2 + 1] / 10, g.nodes[b * 2] / 10, g.nodes[b * 2 + 1] / 10, this.lift[a], this.lift[b], Math.max(w, 4.4) / 2);
        const x0 = Math.min(g.nodes[a * 2], g.nodes[b * 2]) / 10 - P, x1 = Math.max(g.nodes[a * 2], g.nodes[b * 2]) / 10 + P;
        const z0 = Math.min(g.nodes[a * 2 + 1], g.nodes[b * 2 + 1]) / 10 - P, z1 = Math.max(g.nodes[a * 2 + 1], g.nodes[b * 2 + 1]) / 10 + P;
        for (let cx = Math.floor(x0 / Decks.CELL); cx <= Math.floor(x1 / Decks.CELL); cx++) for (let cz = Math.floor(z0 / Decks.CELL); cz <= Math.floor(z1 / Decks.CELL); cz++) {
          const key = cx * 65536 + cz;
          let l = this.grid.get(key); if (!l) this.grid.set(key, (l = [])); l.push(s);
        }
      }
      i += 5 + k;
    }
    this.roadDeck = Uint8Array.from(deck);
  }

  get any() { return this.S.length > 0; }

  /** the deck's centre-line segments: ax, az, bx, bz, height at a, height at b, half width */
  segments() {
    const out: number[][] = [];
    for (let o = 0; o < this.S.length; o += 7) out.push(this.S.slice(o, o + 7));
    return out;
  }

  private near: number[] = [];
  /**
   * The height of the deck over (x, z), -1 off every deck (no centre line within `max` m). On a carriageway: its own
   * centre line's, between its two nodes' heights (what the car on it is drawn at, Route.zAt). Beside one (a pavement,
   * a car park, the gap between two carriageways): the heights of the centre lines within 6 m of the nearest, weighted
   * by their nearness, so two carriageways at different heights side by side are joined by a slope, not a tear.
   */
  heightAt(x: number, z: number, max = 12) {
    const l = this.grid.get(Math.floor(x / Decks.CELL) * 65536 + Math.floor(z / Decks.CELL));
    if (!l) return -1;
    const S = this.S, near = this.near;
    near.length = 0;
    let best = max, bh = -1, bw = 0;
    for (const s of l) {
      const o = s * 7, ax = S[o], az = S[o + 1], dx = S[o + 2] - ax, dz = S[o + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d > max) continue;
      const h = S[o + 4] + (S[o + 5] - S[o + 4]) * t;
      near.push(d, h);
      if (d < best) { best = d; bh = h; bw = S[o + 6]; }
    }
    if (bh < 0 || best <= bw + 0.5) return bh;
    let sw = 0, sh = 0;
    for (let k = 0; k < near.length; k += 2) {
      if (near[k] > best + 6) continue;
      const w = 1 / (near[k] * near[k] + 1);
      sw += w; sh += w * near[k + 1];
    }
    return sh / sw;
  }
}

/**
 * The decks as solids for the placement rules (src/city/placement.ts), as a BuildingLayer after `b`: each triangle of
 * their top (deckTop) as a slab from its underside to above its railing (1.6 m over the top), or from the ground where
 * it is an embankment. So no foot stands in an embankment, no crown grows through a deck and no lamp stands under one,
 * while what passes under a deck's underside (a tram's wire, a bin on the pavement below) is clear of it.
 */
export function withDecks(b: { coords: ArrayLike<number>; rings: ArrayLike<number>; height: ArrayLike<number>; minHeight: ArrayLike<number>; kind?: ArrayLike<number> }, deck: PolySet | undefined, decks: Decks, side?: PolySet, built?: { position: ArrayLike<number>; index: ArrayLike<number> }) {
  if (!deck || !deck.rings.length) return b;
  const coords = Array.from(b.coords), rings = Array.from(b.rings), height = Array.from(b.height), minHeight = Array.from(b.minHeight), kind = Array.from(b.kind ?? new Array(b.height.length).fill(0));
  // (the top as the worker built it, where it is at hand)
  const top = built ?? deckTop(deck, decks, side), P = top.position, I = top.index;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, c = I[t + 1] * 3, d = I[t + 2] * 3;
    const lo = Math.min(P[a + 1], P[c + 1], P[d + 1]), hi = Math.max(P[a + 1], P[c + 1], P[d + 1]);
    rings.push(coords.length / 2, 3, 0);
    for (const v of [a, c, d]) coords.push(Math.round(P[v] * 10), Math.round(P[v + 2] * 10));
    height.push(Math.round((hi + 1.6) * 10)); minHeight.push(lo < EMBANKMENT ? 0 : Math.round((lo - DECK_DEPTH) * 10)); kind.push(0);
  }
  return { coords, rings, height, minHeight, kind };
}

/**
 * A surface built from the map (src/sim/surface.ts) learns where its decks are low: their mouths, where they come down
 * to the street, are the street's ground too. Every world that drives the map calls it (the app's, the trainers').
 */
export function deckMouths(surface: { setDeckHeights(h: (x: number, y: number) => number, low: number): void }, graph: DeckGraph) {
  const decks = new Decks(graph);
  if (decks.any) surface.setDeckHeights((x, y) => decks.heightAt(x, y), DECK_MOUTH);
}

type Pt = { X: number; Y: number };
const CM = 100;

/** the rings of a PolySet (decimetres) as Clipper paths in centimetres */
function paths(P: PolySet | undefined): Pt[][] {
  const out: Pt[][] = [];
  if (!P) return out;
  for (let i = 0; i < P.rings.length; ) {
    let st = P.rings[i];
    const lens = [P.rings[i + 1]];
    for (let h = 0; h < P.rings[i + 2]; h++) lens.push(P.rings[i + 3 + h]);
    i += 3 + P.rings[i + 2];
    for (const len of lens) {
      const p: Pt[] = [];
      for (let k = 0; k < len; k++) p.push({ X: P.coords[(st + k) * 2] * 10, Y: P.coords[(st + k) * 2 + 1] * 10 });
      out.push(p);
      st += len;
    }
  }
  return out;
}

/** a point-in-area test over a set of rings (even-odd), with a grid of their boxes */
function areaTest(rings: Pt[][]) {
  const boxes = rings.map((r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const q of r) { a = Math.min(a, q.X); c = Math.max(c, q.X); b = Math.min(b, q.Y); d = Math.max(d, q.Y); } return [a, b, c, d]; });
  const q = { X: 0, Y: 0 };
  return (x: number, z: number) => {
    q.X = Math.round(x * CM); q.Y = Math.round(z * CM);
    let n = 0;
    for (let k = 0; k < rings.length; k++) {
      const b = boxes[k];
      if (q.X < b[0] || q.X > b[2] || q.Y < b[1] || q.Y > b[3]) continue;
      if (ClipperLib.Clipper.PointInPolygon(q, rings[k]) !== 0) n++;
    }
    return (n & 1) === 1;
  };
}

/** the union of the carriageway and what lies beside it, as Clipper rings */
function outline(deck: PolySet, side?: PolySet): Pt[][] {
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths(deck), ClipperLib.PolyType.ptSubject, true);
  const s = paths(side);
  if (s.length) c.AddPaths(s, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

export interface DeckTop { position: Float32Array; index: Uint32Array; side: Uint8Array }
export interface DeckStructure { position: Float32Array; normal: Float32Array; color: Uint8Array; index: Uint32Array }

/**
 * The deck's top: the carriageway and what lies beside it, cut into TILE m squares (each square's polygon triangulated
 * on its own, so no triangle spans the road's rise), every vertex at the deck's height there; `side` 1 for a vertex of
 * the pavement or car park beside the carriageway. x, y, z in metres.
 */
export function deckTop(deck: PolySet, decks: Decks, side?: PolySet, TILE = 4): DeckTop {
  const P: number[] = [], I: number[] = [], Side: number[] = [];
  for (const [set, isSide] of [[deck, 0], [side, 1]] as [PolySet | undefined, number][]) {
    const all = paths(set);
    if (!all.length) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of all) for (const q of p) { if (q.X < x0) x0 = q.X; if (q.X > x1) x1 = q.X; if (q.Y < y0) y0 = q.Y; if (q.Y > y1) y1 = q.Y; }
    const T = TILE * CM;
    // (one band at a time: a band's rings first, then its squares)
    for (let y = Math.floor(y0 / T) * T; y < y1; y += T) {
      const band = new ClipperLib.Clipper();
      band.AddPaths(all, ClipperLib.PolyType.ptSubject, true);
      band.AddPath([{ X: x0 - 1, Y: y }, { X: x1 + 1, Y: y }, { X: x1 + 1, Y: y + T }, { X: x0 - 1, Y: y + T }], ClipperLib.PolyType.ptClip, true);
      const row = new ClipperLib.Paths();
      band.Execute(ClipperLib.ClipType.ctIntersection, row, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
      if (!row.length) continue;
      for (let x = Math.floor(x0 / T) * T; x < x1; x += T) {
        const c = new ClipperLib.Clipper();
        c.AddPaths(row, ClipperLib.PolyType.ptSubject, true);
        c.AddPath([{ X: x, Y: y }, { X: x + T, Y: y }, { X: x + T, Y: y + T }, { X: x, Y: y + T }], ClipperLib.PolyType.ptClip, true);
        const tree = new ClipperLib.PolyTree();
        c.Execute(ClipperLib.ClipType.ctIntersection, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
        for (const node of tree.Childs()) {
          if (node.IsHole()) continue;
          const rings = [node.Contour(), ...node.Childs().map((h: any) => h.Contour())];
          const flat: number[] = [], holes: number[] = [];
          for (let r = 0; r < rings.length; r++) { if (r) holes.push(flat.length / 2); for (const q of rings[r]) flat.push(q.X / CM, q.Y / CM); }
          const tri = earcut(flat, holes, 2);
          const base = P.length / 3;
          for (let k = 0; k < flat.length; k += 2) { P.push(flat[k], Math.max(0, decks.heightAt(flat[k], flat[k + 1], Decks.REACH)), flat[k + 1]); Side.push(isSide); }
          for (const t of tri) I.push(base + t);
        }
      }
    }
  }
  return { position: Float32Array.from(P), index: Uint32Array.from(I), side: Uint8Array.from(Side) };
}

/** warm tones: the deck's concrete in sun, its shaded underside, the kerb, the railing's galvanised steel, its mesh */
const CONCRETE: [number, number, number] = [190, 176, 156], SOFFIT: [number, number, number] = [132, 120, 104];
const KERB: [number, number, number] = [205, 194, 176], STEEL: [number, number, number] = [158, 154, 144], MESH: [number, number, number] = [124, 120, 112];

/** what the structure is made of, for the stats */
export interface DeckStats { edges: number; railing: number; kerbs: number; piers: number; abutments: number; steep: number; lamps: number }

/**
 * What is drawn round the deck's top. Along the outer edge of the whole deck (carriageway and what lies beside it),
 * where it stands above the ground: a fascia DECK_DEPTH deep (down to the ground where it is an embankment, under
 * EMBANKMENT), a concrete kerb 0.45 m wide and 0.15 m high, and a railing (posts every 2.4 m, a top and a bottom rail,
 * vertical bars every 0.15 m with a wave in their width, a mesh of thin wires behind on taller posts); the underside; where the
 * carriageway meets a pavement or a car park beside it, a kerb; piers every 24 m under the centre lines where the deck
 * stands over open ground (`clear`). The outward side of each edge is probed (a point 0.3 m out is off the deck), not
 * read from the rings' winding.
 */
export function deckStructure(deck: PolySet, decks: Decks, top: DeckTop, clear: (x: number, z: number) => boolean, side?: PolySet): DeckStructure & { lamps: Float32Array; stats: DeckStats } {
  const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [];
  const stats: DeckStats = { edges: 0, railing: 0, kerbs: 0, piers: 0, abutments: 0, steep: 0, lamps: 0 };
  const quad = (a: number[], b: number[], c: number[], d: number[], col: [number, number, number]) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const base = P.length / 3;
    for (const v of [a, b, c, d]) { P.push(v[0], v[1], v[2]); N.push(nx, ny, nz); C.push(col[0], col[1], col[2]); }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // a box from its two ends along the ground (x, z), its height range at each end, `half` thick across
  const box = (ax: number, az: number, bx: number, bz: number, ya0: number, ya1: number, yb0: number, yb1: number, half: number, col: [number, number, number]) => {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, ox = (-dz / l) * half, oz = (dx / l) * half;
    const c = [[ax - ox, az - oz, ya0, ya1], [bx - ox, bz - oz, yb0, yb1], [bx + ox, bz + oz, yb0, yb1], [ax + ox, az + oz, ya0, ya1]];
    for (let k = 0; k < 4; k++) { const p = c[k], q = c[(k + 1) % 4]; quad([p[0], p[2], p[1]], [q[0], q[2], q[1]], [q[0], q[3], q[1]], [p[0], p[3], p[1]], col); }
    quad([c[0][0], c[0][3], c[0][1]], [c[1][0], c[1][3], c[1][1]], [c[2][0], c[2][3], c[2][1]], [c[3][0], c[3][3], c[3][1]], col);
  };
  // a rail: a strip `tall` high from y0 (at a) to y1 (at b), and a top `deep` wide across (outward n) where deep > 0
  const rail = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, tall: number, nx: number, nz: number, deep: number, col: [number, number, number]) => {
    quad([ax, y0, az], [bx, y1, bz], [bx, y1 + tall, bz], [ax, y0 + tall, az], col);
    if (deep > 0) quad([ax - nx * deep / 2, y0 + tall, az - nz * deep / 2], [bx - nx * deep / 2, y1 + tall, bz - nz * deep / 2], [bx + nx * deep / 2, y1 + tall, bz + nz * deep / 2], [ax + nx * deep / 2, y0 + tall, az + nz * deep / 2], col);
  };
  const H = (x: number, z: number) => Math.max(0, decks.heightAt(x, z, Decks.REACH));
  // the underside: the top's triangles, DECK_DEPTH down, facing down (not over an embankment, which is solid)
  {
    const T = top.position, base = P.length / 3;
    for (let k = 0; k < T.length; k += 3) { P.push(T[k], Math.max(0, T[k + 1] - DECK_DEPTH), T[k + 2]); N.push(0, -1, 0); C.push(...SOFFIT); }
    for (let k = 0; k < top.index.length; k += 3) {
      const a = top.index[k], b = top.index[k + 1], c = top.index[k + 2];
      // (a triangle of the top steeper than 15 %: a tear between two heights, counted)
      const ya = T[a * 3 + 1], yb = T[b * 3 + 1], yc = T[c * 3 + 1];
      const run = Math.max(Math.hypot(T[a * 3] - T[b * 3], T[a * 3 + 2] - T[b * 3 + 2]), Math.hypot(T[b * 3] - T[c * 3], T[b * 3 + 2] - T[c * 3 + 2]), Math.hypot(T[a * 3] - T[c * 3], T[a * 3 + 2] - T[c * 3 + 2]));
      if ((Math.max(ya, yb, yc) - Math.min(ya, yb, yc)) / (run || 1) > 0.15 && run > 0.2) stats.steep++;
      if (ya < EMBANKMENT && yb < EMBANKMENT && yc < EMBANKMENT) continue;
      I.push(base + a, base + c, base + b);
    }
  }
  const whole = outline(deck, side);
  const onDeck = areaTest(whole);
  const onSide = side && side.rings.length ? areaTest(paths(side)) : null;
  // the outer edge, in pieces of at most 2 m
  for (const ring of whole) {
    const pts: [number, number][] = ring.map((q) => [q.X / CM, q.Y / CM]);
    for (let k = 0; k < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      // (outward: the side a point 0.3 m off the middle of the edge is off the deck)
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const out = onDeck(mx - uz * 0.3, mz + ux * 0.3) ? -1 : 1;
      const nx = -uz * out, nz = ux * out;
      const n = Math.max(1, Math.ceil(L / 2));
      stats.edges++;
      for (let q = 0; q < n; q++) {
        const x0 = ax + ((bx - ax) * q) / n, z0 = az + ((bz - az) * q) / n, x1 = ax + ((bx - ax) * (q + 1)) / n, z1 = az + ((bz - az) * (q + 1)) / n;
        const y0 = H(x0 - nx * 0.3, z0 - nz * 0.3), y1 = H(x1 - nx * 0.3, z1 - nz * 0.3);
        if (y0 < 0.3 && y1 < 0.3) continue; // (where the deck comes down to the street: no edge)
        // the fascia: DECK_DEPTH deep, or to the ground where the deck is an embankment
        const b0 = y0 < EMBANKMENT ? 0 : y0 - DECK_DEPTH, b1 = y1 < EMBANKMENT ? 0 : y1 - DECK_DEPTH;
        quad([x0, b0, z0], [x1, b1, z1], [x1, y1, z1], [x0, y0, z0], CONCRETE);
        if (y0 < 0.6 && y1 < 0.6) continue;
        // the kerb along the edge, 0.45 m in and 0.15 m up, with its face
        const ix0 = x0 - nx * 0.45, iz0 = z0 - nz * 0.45, ix1 = x1 - nx * 0.45, iz1 = z1 - nz * 0.45;
        quad([x0, y0 + 0.15, z0], [x1, y1 + 0.15, z1], [ix1, y1 + 0.15, iz1], [ix0, y0 + 0.15, iz0], KERB);
        quad([ix0, y0, iz0], [ix1, y1, iz1], [ix1, y1 + 0.15, iz1], [ix0, y0 + 0.15, iz0], KERB);
        quad([x0, y0, z0], [x1, y1, z1], [x1, y1 + 0.15, z1], [x0, y0 + 0.15, z0], CONCRETE);
        // the railing, 0.15 m in from the edge: rails at 1.1 m and 0.2 m, wavy bars between, a mesh behind to 1.45 m
        const rx0 = x0 - nx * 0.15, rz0 = z0 - nz * 0.15, rx1 = x1 - nx * 0.15, rz1 = z1 - nz * 0.15;
        const g0 = y0 + 0.15, g1 = y1 + 0.15;
        // (thin parts as strips, drawn from both sides: a face and, for the top rail, its top)
        rail(rx0, rz0, rx1, rz1, g0 + 1.05, g1 + 1.05, 0.07, nx, nz, 0.08, STEEL);
        rail(rx0, rz0, rx1, rz1, g0 + 0.18, g1 + 0.18, 0.06, nx, nz, 0, STEEL);
        const seg = Math.hypot(rx1 - rx0, rz1 - rz0);
        for (let d = 0.075; d < seg; d += 0.15) {
          const t = d / seg, bx2 = rx0 + (rx1 - rx0) * t, bz2 = rz0 + (rz1 - rz0) * t, gy = g0 + (g1 - g0) * t;
          // (a bar: a thin strip along the edge, one quad, narrow at its foot and wide at its head and the next the other
          // way round: the pressed wave of the Bussa's bars, seen from the road)
          const flip = Math.round(d / 0.15) % 2, w0 = flip ? 0.024 : 0.012, w1 = flip ? 0.012 : 0.024;
          quad([bx2 - ux * w0, gy + 0.24, bz2 - uz * w0], [bx2 + ux * w0, gy + 0.24, bz2 + uz * w0], [bx2 + ux * w1, gy + 1.05, bz2 + uz * w1], [bx2 - ux * w1, gy + 1.05, bz2 - uz * w1], STEEL);
        }
        // the mesh on its frame, 0.08 m behind the bars, to 1.45 m: its wires as thin strips, so it is seen through as
        // the street view's is (a solid panel read as a wall from the street below)
        for (const y of [0.55, 0.85, 1.15]) rail(rx0 + nx * 0.08, rz0 + nz * 0.08, rx1 + nx * 0.08, rz1 + nz * 0.08, g0 + y, g1 + y, 0.012, nx, nz, 0, MESH);
        rail(rx0 + nx * 0.08, rz0 + nz * 0.08, rx1 + nx * 0.08, rz1 + nz * 0.08, g0 + 1.42, g1 + 1.42, 0.06, nx, nz, 0.05, STEEL);
        stats.railing += seg;
      }
    }
  }
  // posts every 2.4 m along the railing (their own walk, so they do not crowd at short edges)
  for (const ring of whole) {
    const pts: [number, number][] = ring.map((q) => [q.X / CM, q.Y / CM]);
    let carry = 0;
    for (let k = 0; k < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const out = onDeck(mx - uz * 0.3, mz + ux * 0.3) ? -1 : 1, nx = -uz * out, nz = ux * out;
      let d = carry;
      for (; d < L; d += 2.4) {
        const x = ax + ux * d - nx * 0.1, z = az + uz * d - nz * 0.1, y = H(x - nx * 0.2, z - nz * 0.2);
        if (y < 0.6) continue;
        box(x - ux * 0.04, z - uz * 0.04, x + ux * 0.04, z + uz * 0.04, y + 0.15, y + 1.5, y + 0.15, y + 1.5, 0.04, STEEL);
      }
      carry = d - L;
    }
  }
  // the kerb where the carriageway meets the pavement or car park beside it
  if (onSide) for (const ring of paths(deck)) {
    const pts: [number, number][] = ring.map((q) => [q.X / CM, q.Y / CM]);
    for (let k = 0; k < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      // (an edge with the pavement on its other side)
      const l = onSide(mx - uz * 0.3, mz + ux * 0.3), r = onSide(mx + uz * 0.3, mz - ux * 0.3);
      if (l === r) continue;
      const s = l ? 1 : -1, nx = -uz * s, nz = ux * s; // toward the pavement
      const n = Math.max(1, Math.ceil(L / 2));
      for (let q = 0; q < n; q++) {
        const x0 = ax + ((bx - ax) * q) / n, z0 = az + ((bz - az) * q) / n, x1 = ax + ((bx - ax) * (q + 1)) / n, z1 = az + ((bz - az) * (q + 1)) / n;
        const y0 = H(x0, z0), y1 = H(x1, z1);
        if (y0 < 0.3 && y1 < 0.3) continue;
        box(x0 + nx * 0.15, z0 + nz * 0.15, x1 + nx * 0.15, z1 + nz * 0.15, y0, y0 + 0.15, y1, y1 + 0.15, 0.15, KERB);
        stats.kerbs += L / n;
      }
    }
  }
  // piers: under the centre lines, every 24 m along each road (its segments are a few metres long), where the deck
  // stands over open ground
  let next = 12, px = NaN, pz = NaN;
  for (const s of decks.segments()) {
    const [ax, az, bx, bz, ha, hb, half] = s;
    if (Math.hypot(ax - px, az - pz) > 0.01) next = 12; // (a new road)
    px = bx; pz = bz;
    const L = Math.hypot(bx - ax, bz - az);
    // the abutment: where the deck rises off its embankment, a wall across it closes the embankment's end
    if ((ha - EMBANKMENT) * (hb - EMBANKMENT) < 0 && L > 0.01) {
      const t = (EMBANKMENT - ha) / (hb - ha), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const ux = (bx - ax) / L, uz = (bz - az) / L, w = half + 0.6;
      box(x - uz * w, z + ux * w, x + uz * w, z - ux * w, 0, EMBANKMENT - DECK_DEPTH + 0.3, 0, EMBANKMENT - DECK_DEPTH + 0.3, 0.4, CONCRETE);
      stats.abutments++;
    }
    for (; next < L; next += 24) {
      const t = next / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t, h = ha + (hb - ha) * t;
      if (h < EMBANKMENT + 0.5 || !clear(x, z)) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      box(x - ux * 0.6, z - uz * 0.6, x + ux * 0.6, z + uz * 0.6, 0, h - DECK_DEPTH, 0, h - DECK_DEPTH, Math.min(half * 0.55, 3), CONCRETE);
      stats.piers++;
    }
    next -= L;
  }
  // lamp posts along the outer edge of the slab beside the carriageway (more than 6 m from any centre line: the
  // carriageway's own lamps light the rest), every 30 m, 0.6 m in, their necks reaching over the slab: x, z, y, heading
  const lamps: number[] = [];
  const segs = decks.segments();
  const fromLine = (x: number, z: number) => {
    let best = Infinity;
    for (const [ax, az, bx, bz] of segs) {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  };
  for (const ring of whole) {
    const pts: [number, number][] = ring.map((q) => [q.X / CM, q.Y / CM]);
    let carry = 15;
    for (let k = 0; k < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const out = onDeck(mx - uz * 0.3, mz + ux * 0.3) ? -1 : 1, nx = -uz * out, nz = ux * out;
      let d = carry;
      for (; d < L; d += 30) {
        const x = ax + ux * d - nx * 0.6, z = az + uz * d - nz * 0.6, y = H(x, z);
        if (y < 2.5 || fromLine(x, z) < 6) continue;
        lamps.push(x, z, y, Math.atan2(-nz, -nx));
      }
      carry = d - L;
    }
  }
  stats.railing = Math.round(stats.railing); stats.kerbs = Math.round(stats.kerbs); stats.lamps = lamps.length / 4;
  return { position: Float32Array.from(P), normal: Float32Array.from(N), color: Uint8Array.from(C), index: Uint32Array.from(I), lamps: Float32Array.from(lamps), stats };
}
