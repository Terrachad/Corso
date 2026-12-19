// Raised roads (tools/build-map.mjs, "raised roads"): a bridge, an embankment, a ramp, a deck over a rail yard or a
// street. The map gives each deck road flag DECK_FLAG, each of its nodes a height (`graph.lift`, decimetres), the
// decks' carriageway (`asphalt.deck`, driven) and what lies on them beside it (`asphalt.deckSide`: a car park, its
// aisles, footways and cycleways; drawn, not driven). This module answers the height of a deck anywhere on it, and
// builds what is drawn: the deck's top (in squares small enough that the height follows the road), its edge and
// underside, the walls of an embankment where it is low, piers where it stands over open ground, a kerb and a railing
// along its outer edge (concrete kerb, posts, rails, wavy vertical bars and a mesh behind, as on the Cavalcavia Bussa in
// street-level photographs of it), and a kerb where the carriageway meets the pavement beside it.
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';
import { DECK_MOUTH } from '../sim/decks';
import type { DeckGround } from '../sim/driveGround';
import type { Ground } from '../sim/ground';

export const DECK_FLAG = 2048;
/** the deck's depth under its top (m), and below what height it is an embankment, walled to the ground */
export const DECK_DEPTH = 1.0, EMBANKMENT = 2.2;
/** where a deck is on both levels, and where it is its street's ground too (src/sim/decks.ts; tools/build-map.mjs
 *  cuts the street's surface under a deck from DECK_MOUTH up to where a car fits under it) */
export { LOW_DECK, DECK_MOUTH } from '../sim/decks';

/** the map's graph as the decks read it: `liftField` the slab's surveyed heights beside the carriageways, `deckSpan`
 *  where a deck is a structure (tools/build-map.mjs, "the decks' real heights"; both absent: every deck as before) */
export interface DeckGraph { nodes: ArrayLike<number>; roads: ArrayLike<number>; lift?: ArrayLike<number>; liftField?: ArrayLike<number>; deckSpan?: PolySet }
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
  /** the slab's own heights beside the carriageways, on a grid (graph.liftField: its step in dm, then rows of
   *  iy, ix0, n and n heights in cm): the surveyed surface where it is, not the nearest carriageway's height */
  private field: Map<number, number> | null = null;
  private fstep = 2;
  /** where the deck is a structure over what it crosses (graph.deckSpan, the bridge's own outline); off it a deck is
   *  a ramp on an earth bank. Null: no outline, every deck a structure. */
  readonly span: ((x: number, z: number) => boolean) | null;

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
    const F = g.liftField;
    if (F && F.length > 1) {
      this.fstep = F[0] / 10;
      this.field = new Map();
      for (let i = 1; i + 2 < F.length; ) {
        const iy = F[i], ix0 = F[i + 1], n = F[i + 2];
        for (let k = 0; k < n; k++) this.field.set(fkey(ix0 + k, iy), F[i + 3 + k] / 100);
        i += 3 + n;
      }
    }
    this.span = g.deckSpan && g.deckSpan.rings.length ? areaTest(paths(g.deckSpan)) : null;
  }

  /** the slab's surveyed height at (x, z) from its grid, -1 where the grid has none round the point */
  private fieldAt(x: number, z: number) {
    const F = this.field!, s = this.fstep, gx = x / s, gz = z / s, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
    let sw = 0, sh = 0;
    for (const [dx, dz, w] of [[0, 0, (1 - fx) * (1 - fz)], [1, 0, fx * (1 - fz)], [0, 1, (1 - fx) * fz], [1, 1, fx * fz]]) {
      const h = F.get(fkey(ix + dx, iz + dz));
      if (h === undefined) continue;
      sw += w; sh += w * h;
    }
    return sw > 0.2 ? sh / sw : -1;
  }

  get any() { return this.S.length > 0; }

  // ---- the ground a deck rises from (src/sim/ground.ts): the decks' heights are over the street at their feet, and a
  // deck spans what lies under it (a rail yard, a street in a dip), so what is on a deck stands on its own base: the
  // ground at its feet, blended along the deck by the distance to each foot (as tools/build-map.mjs blends the
  // surveyed feet for the deck's own heights), not on the ground under it
  /** per graph node of a deck: its base (m over the datum) */
  private baseOf: Float32Array | null = null;
  private ground: Ground | null = null;
  /** sets the ground the decks rise from: every deck node's base from its feet (the deck nodes a street meets) */
  setGround(ground: Ground, g: DeckGraph) {
    this.ground = ground;
    if (!ground.any || !this.S.length) return;
    const n = g.nodes.length / 2, R = g.roads, base = (this.baseOf = new Float32Array(n));
    const street = new Uint8Array(n), adj = new Map<number, [number, number][]>();
    const nx = (i: number) => g.nodes[i * 2] / 10, nz = (i: number) => g.nodes[i * 2 + 1] / 10;
    for (let i = 0; i < R.length; ) {
      const f = R[i + 2], k = R[i + 4];
      for (let j = 0; j < k; j++) {
        const a = R[i + 5 + j];
        if (!(f & DECK_FLAG)) { if (!(f & 32)) street[a] = 1; continue; }
        if (j + 1 < k) {
          const b = R[i + 6 + j], l = Math.hypot(nx(b) - nx(a), nz(b) - nz(a));
          for (const [u, v] of [[a, b], [b, a]]) { let x = adj.get(u); if (!x) adj.set(u, (x = [])); x.push([v, l]); }
        }
      }
      i += 5 + k;
    }
    const seen = new Set<number>();
    for (const start of adj.keys()) {
      if (seen.has(start)) continue;
      const comp: number[] = [start];
      seen.add(start);
      for (let q = 0; q < comp.length; q++) for (const [v] of adj.get(comp[q]) ?? []) if (!seen.has(v)) { seen.add(v); comp.push(v); }
      const feet = comp.filter((i) => street[i]);
      if (!feet.length) { let m = 0; for (const i of comp) m += ground.at(nx(i), nz(i)); for (const i of comp) base[i] = m / comp.length; continue; }
      const sw = new Float64Array(comp.length), sh = new Float64Array(comp.length), at = new Map(comp.map((i, k) => [i, k]));
      for (const f of feet) {
        const hf = ground.at(nx(f), nz(f)), d = new Map<number, number>([[f, 0]]), queue = [f];
        while (queue.length) {
          queue.sort((p, q) => d.get(q)! - d.get(p)!);
          const u = queue.pop()!;
          for (const [v, l] of adj.get(u) ?? []) if (!d.has(v) || d.get(u)! + l < d.get(v)!) { d.set(v, d.get(u)! + l); queue.push(v); }
        }
        for (const [i, dist] of d) { const k = at.get(i)!, w = 1 / Math.max(1e-3, dist); sw[k] += w; sh[k] += w * hf; }
      }
      comp.forEach((i, k) => { base[i] = sw[k] > 0 ? sh[k] / sw[k] : ground.at(nx(i), nz(i)); });
    }
    // (each segment's bases at its ends, beside its heights)
    this.SB = [];
    for (let o = 0; o < this.S.length; o += 7) this.SB.push(0, 0);
    let s = 0;
    for (let i = 0; i < R.length; ) {
      const f = R[i + 2], k = R[i + 4];
      if (f & DECK_FLAG) for (let j = 0; j + 1 < k; j++) { this.SB[s * 2] = base[R[i + 5 + j]]; this.SB[s * 2 + 1] = base[R[i + 6 + j]]; s++; }
      i += 5 + k;
    }
  }
  private SB: number[] = [];

  /** whether a deck's centre line lies within REACH of (x, z) */
  reaches(x: number, z: number) { return this.grid.has(Math.floor(x / Decks.CELL) * 65536 + Math.floor(z / Decks.CELL)); }

  /** the base a deck's things stand on at (x, z) (m over the datum): the nearest deck centre line's, between its two
   *  nodes' bases; the ground's own height where no deck is within reach */
  baseAt(x: number, z: number) {
    const g = this.ground;
    if (!g || !g.any) return 0;
    const l = this.baseOf ? this.grid.get(Math.floor(x / Decks.CELL) * 65536 + Math.floor(z / Decks.CELL)) : undefined;
    if (!l) return g.at(x, z);
    const S = this.S;
    let best = Infinity, b = 0;
    for (const s of l) {
      const o = s * 7, ax = S[o], az = S[o + 1], dx = S[o + 2] - ax, dz = S[o + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < best) { best = d; b = this.SB[s * 2] + (this.SB[s * 2 + 1] - this.SB[s * 2]) * t; }
    }
    return best <= Decks.REACH ? b : g.at(x, z);
  }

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
    // (beside it, where the slab's own heights are known: those)
    if (this.field) { const f = this.fieldAt(x, z); if (f >= 0) return f; }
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
export function withDecks(b: { coords: ArrayLike<number>; rings: ArrayLike<number>; height: ArrayLike<number>; minHeight: ArrayLike<number>; kind?: ArrayLike<number>; openings?: ArrayLike<number> }, deck: PolySet | undefined, decks: Decks, side?: PolySet, built?: { position: ArrayLike<number>; index: ArrayLike<number> }) {
  if (!deck || !deck.rings.length) return b;
  const coords = Array.from(b.coords), rings = Array.from(b.rings), height = Array.from(b.height), minHeight = Array.from(b.minHeight), kind = Array.from(b.kind ?? new Array(b.height.length).fill(0));
  // (the top as the worker built it, where it is at hand)
  const top = built ?? deckTop(deck, decks, side), P = top.position, I = top.index;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, c = I[t + 1] * 3, d = I[t + 2] * 3;
    const lo = Math.min(P[a + 1], P[c + 1], P[d + 1]), hi = Math.max(P[a + 1], P[c + 1], P[d + 1]);
    rings.push(coords.length / 2, 3, 0);
    for (const v of [a, c, d]) coords.push(Math.round(P[v] * 10), Math.round(P[v + 2] * 10));
    // (an earth bank off the span is solid to the ground, however high)
    const bank = !!decks.span && !decks.span((P[a] + P[c] + P[d]) / 3, (P[a + 2] + P[c + 2] + P[d + 2]) / 3);
    height.push(Math.round((hi + 1.6) * 10)); minHeight.push(lo < EMBANKMENT || bank ? 0 : Math.round((lo - DECK_DEPTH) * 10)); kind.push(0);
  }
  // (the decks come after the houses, so the openings' house numbers hold)
  return { coords, rings, height, minHeight, kind, openings: b.openings };
}

/**
 * A surface built from the map (src/sim/surface.ts) learns where its decks are low: their mouths, where they come down
 * to the street, are the street's ground too. Every world that drives the map calls it (the app's, the trainers').
 */
export function deckMouths(surface: { setDeckHeights(h: (x: number, y: number) => number, low: number): void }, graph: DeckGraph) {
  const decks = new Decks(graph);
  if (decks.any) surface.setDeckHeights((x, y) => decks.heightAt(x, y), DECK_MOUTH);
}

/**
 * The decks as the ground of the car you drive (src/sim/driveGround.ts): on their top (the carriageway, the slab
 * beside it, the verges between) and its height there, from the map's surveyed heights as the top is drawn.
 */
export function deckGround(graph: DeckGraph, deck: PolySet | undefined, side?: PolySet): DeckGround | null {
  if (!deck || !deck.rings.length) return null;
  const decks = new Decks(graph), on = areaTest(outline(deck, side));
  return { on, height: (x, z) => decks.heightAt(x, z, Decks.REACH) };
}

/**
 * The decks' structure as the car you drive meets it (deckStructure's `solids`): its fascia, a bank's wall or slope (met
 * where it stands a bumper high), piers and abutments from below, the railing and the guardrail from the top. Each a
 * wall from lo to hi with its normal toward the car's side, found by cells of 8 m.
 */
export class DeckSolids {
  private grid = new Map<number, number[]>();
  constructor(private S: Float32Array) {
    for (let o = 0; o + 7 < S.length; o += 8) {
      const x0 = Math.floor(Math.min(S[o], S[o + 2]) / 8), x1 = Math.floor(Math.max(S[o], S[o + 2]) / 8), z0 = Math.floor(Math.min(S[o + 1], S[o + 3]) / 8), z1 = Math.floor(Math.max(S[o + 1], S[o + 3]) / 8);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const k = cx * 65536 + cz; let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(o); }
    }
  }
  private seen = new Set<number>();
  /** each wall within about r of (x, z) standing anywhere in [from, to] (m): its ends and its normal */
  near(x: number, z: number, r: number, from: number, to: number, fn: (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => void) {
    const S = this.S, seen = this.seen;
    seen.clear();
    for (let cx = Math.floor((x - r) / 8); cx <= Math.floor((x + r) / 8); cx++) for (let cz = Math.floor((z - r) / 8); cz <= Math.floor((z + r) / 8); cz++) {
      const l = this.grid.get(cx * 65536 + cz);
      if (l) for (const o of l) {
        if (seen.has(o)) continue;
        seen.add(o);
        if (S[o + 4] >= to || S[o + 5] <= from) continue;
        fn(S[o], S[o + 1], S[o + 2], S[o + 3], S[o + 6], S[o + 7]);
      }
    }
  }
}

type Pt = { X: number; Y: number };
const CM = 100;
const fkey = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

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
function union(deck: PolySet, side?: PolySet): Pt[][] {
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths(deck), ClipperLib.PolyType.ptSubject, true);
  const s = paths(side);
  if (s.length) c.AddPaths(s, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}
/** the widest gap between the carriageway and a footway or cycle track beside it that is a verge on one embankment (m) */
export const VERGE = 6;
/**
 * The decks' grass verges: a gap of under VERGE between the carriageway and what lies beside it (a footway, a cycle
 * track on the Bussa's ramps), the embankment's top between them at the deck's height. Drawn as a slope down from each
 * side, the two crossed under each other in a saw of grass blades; a verge is one top from one to the other.
 */
export function deckVerges(deck: PolySet, side?: PolySet): Pt[][] {
  const u = union(deck, side);
  if (!side || !side.rings.length) return [];
  const off = (p: Pt[][], d: number) => { const co = new ClipperLib.ClipperOffset(2, 10); co.AddPaths(p, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon); const o = new ClipperLib.Paths(); co.Execute(o, d); return o; };
  const closed = off(off(u, (VERGE / 2) * CM), -(VERGE / 2) * CM);
  const c = new ClipperLib.Clipper();
  c.AddPaths(closed, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(u, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  // (slivers along the outline the closing leaves where it rounds a corner are no verge)
  return out.filter((r: Pt[]) => Math.abs(ClipperLib.Clipper.Area(r)) > 4 * CM * CM);
}
/** the whole deck's outline: the carriageway, what lies beside it and the verges between */
function outline(deck: PolySet, side?: PolySet): Pt[][] {
  const v = deckVerges(deck, side);
  if (!v.length) return union(deck, side);
  const c = new ClipperLib.Clipper();
  c.AddPaths(union(deck, side), ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(v, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

export interface DeckTop { position: Float32Array; index: Uint32Array; kind: Uint8Array }
export interface DeckStructure { position: Float32Array; normal: Float32Array; color: Uint8Array; index: Uint32Array }
/** the parts of a deck's top (DeckTop.kind): its carriageway, its car park, a footway, a cycle track, a grass verge */
export const TOP = { carriageway: 0, park: 1, walk: 2, cycle: 3, verge: 4 } as const;

/** the slab beside the carriageway less its footways and cycle tracks: the car park */
function parkOf(side: PolySet, walk?: PolySet, cycle?: PolySet): Pt[][] {
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths(side), ClipperLib.PolyType.ptSubject, true);
  const cut = [...paths(walk), ...paths(cycle)];
  if (cut.length) c.AddPaths(cut, ClipperLib.PolyType.ptClip, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

/**
 * The deck's top: the carriageway and the slab beside it (its car park, its footways, its cycle track), cut into TILE
 * m squares (each square's polygon triangulated on its own, so no triangle spans the road's rise), every vertex at the
 * deck's height there; `kind` per vertex (TOP). x, y, z in metres.
 */
export function deckTop(deck: PolySet, decks: Decks, side?: PolySet, TILE = 4, walk?: PolySet, cycle?: PolySet): DeckTop {
  const P: number[] = [], I: number[] = [], Kind: number[] = [];
  const parts: [Pt[][], number][] = [[paths(deck), TOP.carriageway]];
  if (side) {
    parts.push([parkOf(side, walk, cycle), TOP.park]);
    const sidePaths = paths(side);
    // (a footway or cycle track as far as it lies on the slab)
    for (const [set, kind] of [[walk, TOP.walk], [cycle, TOP.cycle]] as [PolySet | undefined, number][]) {
      const own = paths(set);
      if (!own.length) continue;
      const c = new ClipperLib.Clipper();
      c.AddPaths(own, ClipperLib.PolyType.ptSubject, true);
      c.AddPaths(sidePaths, ClipperLib.PolyType.ptClip, true);
      const out = new ClipperLib.Paths();
      c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
      parts.push([out, kind]);
    }
    // (the grass verges between, deckVerges)
    const verges = deckVerges(deck, side);
    if (verges.length) parts.push([verges, TOP.verge]);
  }
  for (const [all, kind] of parts) {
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
          for (let k = 0; k < flat.length; k += 2) { P.push(flat[k], Math.max(0, decks.heightAt(flat[k], flat[k + 1], Decks.REACH)), flat[k + 1]); Kind.push(kind); }
          for (const t of tri) I.push(base + t);
        }
      }
    }
  }
  return { position: Float32Array.from(P), index: Uint32Array.from(I), kind: Uint8Array.from(Kind) };
}

/** the deck's weathered concrete, its shaded underside, the kerb, the railing's weathered galvanised steel, its mesh,
 *  and the car park's bay lines (the street's own warm greys: the hot look) */
const CONCRETE: [number, number, number] = [158, 148, 134], SOFFIT: [number, number, number] = [122, 112, 100];
const KERB: [number, number, number] = [168, 160, 146], STEEL: [number, number, number] = [112, 111, 106], MESH: [number, number, number] = [96, 95, 92];
const BAY: [number, number, number] = [214, 208, 194], YELLOW: [number, number, number] = [214, 176, 64];
/** an earth bank's grass (the parks' green as the ground draws it, dry) and a roadside guardrail's galvanised steel */
const GRASS: [number, number, number] = [98, 108, 60], GUARD: [number, number, number] = [168, 170, 166];

/** a slope is met by the car you drive where it stands this high over the street (m): a car's bumper; the length along a
 *  ring an earth bank's foot is evened over (m) */
const BUMPER = 0.35, BANK_EVEN = 3;

/** what the structure is made of, for the stats */
export interface DeckStats { edges: number; railing: number; kerbs: number; piers: number; abutments: number; steep: number; lamps: number; bays: number; soffit: number }

/**
 * What is drawn round the deck's top. Along the outer edge of the whole deck (carriageway and what lies beside it),
 * where it stands above the ground: a fascia DECK_DEPTH deep (down to the ground where it is an embankment, under
 * EMBANKMENT), a concrete kerb 0.45 m wide and 0.15 m high, and a railing on it (steel posts every 2.4 m, a top and a
 * bottom rail, vertical bars every 0.12 m pressed in a wave, and where the deck stands 4.5 m up or more, over the tracks
 * and the streets, a mesh screen to 2 m behind them on taller posts), as in street-level photographs of the Bussa; the
 * underside; where the carriageway meets a pavement or a car park beside it, a kerb; piers every 24 m under the centre
 * lines where the deck stands over open ground (`clear`); the car park's bay lines, the carriageway's yellow edge lines
 * and its zebra; the lights under the deck (`soffit`). Each ring's outward side is the side most of its edges' probes
 * find off the deck (a point 0.3 m out), not read from the rings' winding. Colours are sRGB (src/render/city.ts reads
 * them so).
 * Where the map gives the deck's span (Decks.span, the bridge's own outline), all that is the structure's: the fascia,
 * the parapet, the mesh, the piers, the underside, its lights and the abutments where the span begins; off it the
 * deck is a ramp on an earth bank, as the Bussa's ramps are: a grass slope from its edge down to the ground, out as
 * far as the open ground lets it (at most 1.5 m a metre of height; a wall where a street leaves it less than 0.6 m),
 * and a steel guardrail along the edge. An edge comes down with the deck: the fascia's top and the kerb fall to the
 * ground where the deck meets the street, so no block is left standing at a deck's foot. `report`: each edge piece as
 * drawn (x0, z0, x1, z1, y0, y1, kind: 1 structure, 2 bank wall, 3 grass slope, 4 an abutment across the deck).
 */
export function deckStructure(deck: PolySet, decks: Decks, top: DeckTop, clear: (x: number, z: number) => boolean, side?: PolySet, bays?: ArrayLike<number>, zebras?: ArrayLike<number>, report?: number[]): DeckStructure & { lamps: Float32Array; soffit: Float32Array; solids: Float32Array; stats: DeckStats } {
  const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [];
  const stats: DeckStats = { edges: 0, railing: 0, kerbs: 0, piers: 0, abutments: 0, steep: 0, lamps: 0, bays: 0, soffit: 0 };
  const quad = (a: number[], b: number[], c: number[], d: number[], col: [number, number, number]) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const base = P.length / 3;
    for (const v of [a, b, c, d]) { P.push(v[0], v[1], v[2]); N.push(nx, ny, nz); C.push(col[0], col[1], col[2]); }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // a box from its two ends along the ground (x, z), its height range at each end, `half` thick across
  // what the car you drive meets of the structure (DeckSolids): a wall from (ax, az) to (bx, bz) standing from lo to hi,
  // its normal (nx, nz) toward the side the car can be on; a box as its four faces
  const S: number[] = [];
  const solid = (ax: number, az: number, bx: number, bz: number, lo: number, hi: number, nx: number, nz: number) => { S.push(ax, az, bx, bz, lo, hi, nx, nz); };
  const solidBox = (ax: number, az: number, bx: number, bz: number, half: number, lo: number, hi: number) => {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, ox = -uz * half, oz = ux * half;
    const c = [[ax - ox, az - oz], [bx - ox, bz - oz], [bx + ox, bz + oz], [ax + ox, az + oz]];
    for (let q = 0; q < 4; q++) {
      const [px, pz] = c[q], [qx, qz] = c[(q + 1) % 4], el = Math.hypot(qx - px, qz - pz) || 1;
      // (out of the box: its middle behind the face)
      let nx = (qz - pz) / el, nz = -(qx - px) / el;
      if ((px - (ax + bx) / 2) * nx + (pz - (az + bz) / 2) * nz < 0) { nx = -nx; nz = -nz; }
      solid(px, pz, qx, qz, lo, hi, nx, nz);
    }
  };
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
  const span = decks.span;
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
      if (span && !span((T[a * 3] + T[b * 3] + T[c * 3]) / 3, (T[a * 3 + 2] + T[b * 3 + 2] + T[c * 3 + 2]) / 3)) continue;
      I.push(base + a, base + c, base + b);
    }
  }
  const whole = outline(deck, side);
  const onDeck = areaTest(whole);
  const onSide = side && side.rings.length ? areaTest(paths(side)) : null;
  // The outer edge, ring by ring. Its outward side is the side most of its edges' probes find off the deck (a point
  // 0.3 m out); the kerb's inner line and the railing's are the ring offset inward (0.45 and 0.15 m), mitred at the
  // corners, so the kerb, the rails and the mesh run on unbroken where the ring turns. Pieces of at most 2 m.
  for (const ring of whole) {
    const pts: [number, number][] = ring.map((q) => [q.X / CM, q.Y / CM]);
    const n = pts.length;
    if (n < 3) continue;
    let vote = 0;
    for (let k = 0; k < n; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % n], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      vote += onDeck((ax + bx) / 2 - ((bz - az) / L) * 0.3, (az + bz) / 2 + ((bx - ax) / L) * 0.3) ? -1 : 1;
    }
    const sgn = vote >= 0 ? 1 : -1;
    // each edge's outward normal; each corner's inward offset at d, mitred (held at 2.5 times d at a sharp corner)
    const nrm = pts.map((p, k) => { const [bx, bz] = pts[(k + 1) % n], L = Math.hypot(bx - p[0], bz - p[1]) || 1; return [(-(bz - p[1]) / L) * sgn, ((bx - p[0]) / L) * sgn]; });
    const inset = (d: number) => pts.map((p, k) => {
      const n0 = nrm[(k - 1 + n) % n], n1 = nrm[k], mx = n0[0] + n1[0], mz = n0[1] + n1[1], ml = Math.hypot(mx, mz);
      if (ml < 0.2) return [p[0] - n1[0] * d, p[1] - n1[1] * d];
      const ux = mx / ml, uz = mz / ml, len = Math.min(d * 2.5, d / Math.max(0.4, ux * n1[0] + uz * n1[1]));
      return [p[0] - ux * len, p[1] - uz * len];
    });
    const K = inset(0.45), R = inset(0.15), M = inset(0.04), W = inset(0.3), WP = inset(0.42);
    let walked = 0, nextPost = 0, nextBar = 0.06, nextWire = 0, nextGuard = 0;
    // (an earth bank's slope: how far out the open ground runs from (x, z), up to 1.5 m a metre of height)
    const room = (x: number, z: number, nx: number, nz: number, y: number) => {
      const want = Math.max(0.4, y * 1.5);
      for (let d = 0.5; d <= want; d += 0.5) if (!clear(x + nx * d, z + nz * d)) return d - 0.5;
      return want;
    };
    // The earth bank's foot, corner by corner: out along the corner's mitred normal (so each edge's slope stands square
    // to it and the two meet on the corner's bisector, no gap or fan of blades between them) as far as the open ground
    // lets it, the least of the corners within BANK_EVEN along the ring taken, so the foot runs on evenly instead of in
    // a saw where the room changes from one corner to the next. `foot(k)`: corner k's foot, and whether the slope fits
    // there (else a wall)
    const miter = pts.map((p, k) => {
      const n0 = nrm[(k - 1 + n) % n], n1 = nrm[k], mx = n0[0] + n1[0], mz = n0[1] + n1[1], ml = Math.hypot(mx, mz);
      if (ml < 0.2) return [n1[0], n1[1]];
      const ux = mx / ml, uz = mz / ml, s = Math.min(2.5, 1 / Math.max(0.4, ux * n1[0] + uz * n1[1]));
      return [ux * s, uz * s];
    });
    const vy = pts.map((p, k) => H(p[0] - miter[k][0] * 0.3, p[1] - miter[k][1] * 0.3));
    const vroom0 = pts.map((p, k) => room(p[0], p[1], miter[k][0], miter[k][1], vy[k]));
    const along = [0];
    for (let k = 1; k < n; k++) along.push(along[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const ringLen = along[n - 1] + Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]);
    const vroom = vroom0.map((r, k) => {
      let m = r;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(along[i] - along[k]), dd = Math.min(d, ringLen - d);
        // (a neighbour's room counts as far as its slope would reach this corner's: no lower than this corner needs)
        if (dd <= BANK_EVEN) m = Math.min(m, Math.max(vroom0[i], Math.max(0.4, vy[k] * 1.5) * 0.6));
      }
      return Math.min(r, m);
    });
    const foot = (k: number) => [pts[k][0] + miter[k][0] * vroom[k], pts[k][1] + miter[k][1] * vroom[k]];
    const fits = (k: number) => vroom[k] >= 0.6 * vy[k];
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, [ax, az] = pts[k], [bx, bz] = pts[j];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const [nx, nz] = nrm[k];
      const pieces = Math.max(1, Math.ceil(L / 2));
      stats.edges++;
      for (let q = 0; q < pieces; q++) {
        const t0 = q / pieces, t1 = (q + 1) / pieces;
        const lp = (A: number[][], t: number) => [A[k][0] + (A[j][0] - A[k][0]) * t, A[k][1] + (A[j][1] - A[k][1]) * t];
        const [x0, z0] = lp(pts as unknown as number[][], t0), [x1, z1] = lp(pts as unknown as number[][], t1);
        const y0 = H(x0 - nx * 0.3, z0 - nz * 0.3), y1 = H(x1 - nx * 0.3, z1 - nz * 0.3);
        const seg = Math.hypot(x1 - x0, z1 - z0);
        // (where the deck lies on the street, or is barely off it with the street's asphalt beside it, at its mouth:
        // no edge; the street runs on under it)
        if ((y0 < 0.02 && y1 < 0.02) || (y0 < 0.2 && y1 < 0.2 && !clear((x0 + x1) / 2 + nx * 0.5, (z0 + z1) / 2 + nz * 0.5))) { walked += seg; continue; }
        // off the span: the earth bank, its grass slope (or a wall where a street leaves no room) and a guardrail
        if (span && !span((x0 + x1) / 2 - nx * 0.3, (z0 + z1) / 2 - nz * 0.3)) {
          const Fk = foot(k), Fj = foot(j), fx0 = Fk[0] + (Fj[0] - Fk[0]) * t0, fz0 = Fk[1] + (Fj[1] - Fk[1]) * t0, fx1 = Fk[0] + (Fj[0] - Fk[0]) * t1, fz1 = Fk[1] + (Fj[1] - Fk[1]) * t1;
          if (fits(k) && fits(j)) {
            quad([x0, y0, z0], [fx0, 0, fz0], [fx1, 0, fz1], [x1, y1, z1], GRASS);
            report?.push(x0, z0, x1, z1, y0, y1, 3);
            // (for the car you drive on the street: the slope is met where it stands BUMPER high)
            if (Math.max(y0, y1) > BUMPER) {
              const s0 = Math.max(0, 1 - BUMPER / Math.max(y0, BUMPER)), s1 = Math.max(0, 1 - BUMPER / Math.max(y1, BUMPER));
              solid(x0 + (fx0 - x0) * s0, z0 + (fz0 - z0) * s0, x1 + (fx1 - x1) * s1, z1 + (fz1 - z1) * s1, 0, Math.max(y0, y1), nx, nz);
            }
          } else {
            quad([x0, 0, z0], [x1, 0, z1], [x1, y1, z1], [x0, y0, z0], CONCRETE);
            report?.push(x0, z0, x1, z1, y0, y1, 2);
            if (Math.max(y0, y1) > BUMPER) solid(x0, z0, x1, z1, 0, Math.max(y0, y1) + 0.75, nx, nz);
          }
          // the guardrail, 0.3 m in: posts every 2 m, a W-beam 0.45 to 0.75 m over the road, where the bank stands
          // 0.3 m up or more (it runs down to its foot with it); a footway's or cycle track's own bank has none
          if (Math.max(y0, y1) >= 0.3 && !onSide?.((x0 + x1) / 2 - nx * 0.3, (z0 + z1) / 2 - nz * 0.3)) {
            const [gx0, gz0] = lp(W, t0), [gx1, gz1] = lp(W, t1), [px0, pz0] = lp(WP, t0), [px1, pz1] = lp(WP, t1);
            rail(gx0, gz0, gx1, gz1, y0 + 0.45, y1 + 0.45, 0.3, nx, nz, 0.05, GUARD);
            // (for the car you drive on the deck: the guardrail, facing in)
            solid(gx0, gz0, gx1, gz1, Math.min(y0, y1), Math.max(y0, y1) + 0.78, -nx, -nz);
            const gl = Math.hypot(px1 - px0, pz1 - pz0) || 1, ux = (px1 - px0) / gl, uz = (pz1 - pz0) / gl;
            if (nextGuard < walked) nextGuard = walked;
            for (; nextGuard < walked + seg; nextGuard += 2) {
              const t = Math.max(0, Math.min(1, (nextGuard - walked) / gl)), px = px0 + (px1 - px0) * t, pz = pz0 + (pz1 - pz0) * t, gy = y0 + (y1 - y0) * t;
              box(px - ux * 0.04, pz - uz * 0.04, px + ux * 0.04, pz + uz * 0.04, gy, gy + 0.78, gy, gy + 0.78, 0.05, STEEL);
            }
            stats.railing += seg;
          }
          walked += seg;
          continue;
        }
        // the fascia: DECK_DEPTH deep, or to the ground where the deck is an embankment, up to the kerb's top (the kerb
        // no taller than the deck stands, so the fascia comes down to nothing at a foot instead of ending in a block)
        const b0 = y0 < EMBANKMENT ? 0 : y0 - DECK_DEPTH, b1 = y1 < EMBANKMENT ? 0 : y1 - DECK_DEPTH;
        const k0 = Math.min(0.15, y0), k1 = Math.min(0.15, y1);
        quad([x0, b0, z0], [x1, b1, z1], [x1, y1 + k1, z1], [x0, y0 + k0, z0], CONCRETE);
        report?.push(x0, z0, x1, z1, y0, y1, 1);
        // (for the car you drive below: the fascia, from the ground or the underside to the railing's top)
        if (Math.max(y0, y1) > BUMPER) solid(x0, z0, x1, z1, Math.min(b0, b1), Math.max(y0, y1) + (Math.min(y0, y1) < 0.6 ? 0.15 : 1.32), nx, nz);
        if (y0 < 0.6 && y1 < 0.6) {
          // (the kerb's top, low, where the deck comes down)
          const [kx0, kz0] = lp(K, t0), [kx1, kz1] = lp(K, t1);
          quad([x0, y0 + k0, z0], [x1, y1 + k1, z1], [kx1, y1 + k1, kz1], [kx0, y0 + k0, kz0], KERB);
          walked += seg; continue;
        }
        // (after a stretch with no railing, the bars, posts and wires start afresh where it starts again)
        if (nextBar < walked) nextBar = walked + 0.06;
        if (nextPost < walked) nextPost = walked;
        if (nextWire < walked) nextWire = walked;
        // the low concrete kerb: its top from the edge to its inner line, and its inner face
        const [kx0, kz0] = lp(K, t0), [kx1, kz1] = lp(K, t1);
        quad([x0, y0 + 0.15, z0], [x1, y1 + 0.15, z1], [kx1, y1 + 0.15, kz1], [kx0, y0 + 0.15, kz0], KERB);
        quad([kx0, y0, kz0], [kx1, y1, kz1], [kx1, y1 + 0.15, kz1], [kx0, y0 + 0.15, kz0], KERB);
        // the railing on the kerb, 0.15 m in: a top rail with its top, a bottom rail
        const [rx0, rz0] = lp(R, t0), [rx1, rz1] = lp(R, t1);
        const g0 = y0 + 0.15, g1 = y1 + 0.15, rl = Math.hypot(rx1 - rx0, rz1 - rz0) || 1, ux = (rx1 - rx0) / rl, uz = (rz1 - rz0) / rl;
        // (for the car you drive on the deck: the railing on its kerb, facing in)
        solid(rx0, rz0, rx1, rz1, Math.min(y0, y1), Math.max(y0, y1) + 1.32, -nx, -nz);
        rail(rx0, rz0, rx1, rz1, g0 + 1.02, g1 + 1.02, 0.08, nx, nz, 0.07, STEEL);
        rail(rx0, rz0, rx1, rz1, g0 + 0.16, g1 + 0.16, 0.06, nx, nz, 0, STEEL);
        const at = (d: number) => { const t = Math.max(0, Math.min(1, d / rl)); return [rx0 + (rx1 - rx0) * t, rz0 + (rz1 - rz0) * t, g0 + (g1 - g0) * t]; };
        // the vertical bars every 0.12 m along the whole railing, each pressed in a wave (three strips, swung along it)
        for (; nextBar < walked + seg; nextBar += 0.12) {
          const [bx2, bz2, gy] = at(nextBar - walked), W = 0.009, S = [0, 0.024, -0.024, 0], Y = [0.22, 0.49, 0.76, 1.02];
          for (let w = 0; w < 3; w++) {
            const sa = S[w], sb = S[w + 1];
            quad([bx2 + ux * (sa - W), gy + Y[w], bz2 + uz * (sa - W)], [bx2 + ux * (sa + W), gy + Y[w], bz2 + uz * (sa + W)], [bx2 + ux * (sb + W), gy + Y[w + 1], bz2 + uz * (sb + W)], [bx2 + ux * (sb - W), gy + Y[w + 1], bz2 + uz * (sb - W)], STEEL);
          }
        }
        // steel posts every 2.4 m (taller where the mesh screen stands behind: over the span, or 4.5 m up and more)
        const high = span ? true : Math.min(y0, y1) >= 4.5;
        for (; nextPost < walked + seg; nextPost += 2.4) {
          const [px, pz, gy] = at(nextPost - walked);
          box(px - ux * 0.04, pz - uz * 0.04, px + ux * 0.04, pz + uz * 0.04, gy, gy + 1.12, gy, gy + 1.12, 0.04, STEEL);
          if (high) { const [mx, mz] = [px + nx * 0.11, pz + nz * 0.11]; box(mx - ux * 0.03, mz - uz * 0.03, mx + ux * 0.03, mz + uz * 0.03, gy, gy + 2.05, gy, gy + 2.05, 0.03, STEEL); }
        }
        // over the tracks and the street (the deck 4.5 m up and more), a mesh screen behind the bars on the outer side,
        // to 2 m: its frame, its wires both ways every 0.2 m
        if (high) {
          const [mx0, mz0] = lp(M, t0), [mx1, mz1] = lp(M, t1);
          rail(mx0, mz0, mx1, mz1, g0 + 1.98, g1 + 1.98, 0.06, nx, nz, 0.05, STEEL);
          for (let h = 0.3; h < 1.95; h += 0.2) rail(mx0, mz0, mx1, mz1, g0 + h, g1 + h, 0.012, nx, nz, 0, MESH);
          const ml = Math.hypot(mx1 - mx0, mz1 - mz0) || 1;
          for (; nextWire < walked + seg; nextWire += 0.2) {
            const t = Math.max(0, Math.min(1, (nextWire - walked) / ml)), wx = mx0 + (mx1 - mx0) * t, wz = mz0 + (mz1 - mz0) * t, gy = g0 + (g1 - g0) * t;
            quad([wx - ux * 0.006, gy + 0.3, wz - uz * 0.006], [wx + ux * 0.006, gy + 0.3, wz + uz * 0.006], [wx + ux * 0.006, gy + 1.98, wz + uz * 0.006], [wx - ux * 0.006, gy + 1.98, wz - uz * 0.006], MESH);
          }
        } else nextWire = walked + seg;
        stats.railing += seg;
        walked += seg;
      }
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
    // the abutment: where the span begins, a wall across it under the deck's end closes the bank (with no span: where
    // the deck rises off its embankment, closing the embankment's end)
    if (span && L > 0.01 && span(ax, az) !== span(bx, bz)) {
      let lo = 0, hi = 1;
      for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; if (span(ax + (bx - ax) * m, az + (bz - az) * m) === span(ax, az)) lo = m; else hi = m; }
      const t = (lo + hi) / 2, x = ax + (bx - ax) * t, z = az + (bz - az) * t, h = ha + (hb - ha) * t;
      const ux = (bx - ax) / L, uz = (bz - az) / L, w = half + 0.6;
      if (h >= EMBANKMENT) {
        box(x - uz * w, z + ux * w, x + uz * w, z - ux * w, 0, h - DECK_DEPTH, 0, h - DECK_DEPTH, 0.5, CONCRETE);
        solidBox(x - uz * w, z + ux * w, x + uz * w, z - ux * w, 0.5, 0, h - DECK_DEPTH);
        report?.push(x - uz * w, z + ux * w, x + uz * w, z - ux * w, h, h, 4);
        stats.abutments++;
      }
    } else if (!span && (ha - EMBANKMENT) * (hb - EMBANKMENT) < 0 && L > 0.01) {
      const t = (EMBANKMENT - ha) / (hb - ha), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const ux = (bx - ax) / L, uz = (bz - az) / L, w = half + 0.6;
      box(x - uz * w, z + ux * w, x + uz * w, z - ux * w, 0, EMBANKMENT - DECK_DEPTH + 0.3, 0, EMBANKMENT - DECK_DEPTH + 0.3, 0.4, CONCRETE);
      solidBox(x - uz * w, z + ux * w, x + uz * w, z - ux * w, 0.4, 0, EMBANKMENT - DECK_DEPTH + 0.3);
      stats.abutments++;
    }
    for (; next < L; next += 24) {
      const t = next / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t, h = ha + (hb - ha) * t;
      if (h < EMBANKMENT + 0.5 || !clear(x, z) || (span && !span(x, z))) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      box(x - ux * 0.6, z - uz * 0.6, x + ux * 0.6, z + uz * 0.6, 0, h - DECK_DEPTH, 0, h - DECK_DEPTH, Math.min(half * 0.55, 3), CONCRETE);
      solidBox(x - ux * 0.6, z - uz * 0.6, x + ux * 0.6, z + uz * 0.6, Math.min(half * 0.55, 3), 0, h - DECK_DEPTH);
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
  // the car park's bays: their two long lines, 5 m by 0.1 m, on the deck (x, z in dm, the bay's axis in milliradians)
  if (bays) for (let i = 0; i + 3 < bays.length; i += 4) {
    const x = bays[i] / 10, z = bays[i + 1] / 10, h = bays[i + 2] / 1000, ux = Math.cos(h), uz = Math.sin(h), y = H(x, z) + 0.015;
    for (const sd of [-1.25, 1.25]) {
      const cx = x - uz * sd, cz = z + ux * sd, ox = -uz * 0.05, oz = ux * 0.05;
      quad([cx - ux * 2.5 - ox, y, cz - uz * 2.5 - oz], [cx + ux * 2.5 - ox, y, cz + uz * 2.5 - oz], [cx + ux * 2.5 + ox, y, cz + uz * 2.5 + oz], [cx - ux * 2.5 + ox, y, cz - uz * 2.5 + oz], BAY);
    }
    stats.bays++;
  }
  // the carriageway's yellow edge lines, 0.12 m wide, 0.3 m in from each edge, where the deck stands off the street
  for (const [ax, az, bx, bz, ha, hb, half] of decks.segments()) {
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5 || (ha < 0.3 && hb < 0.3)) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
    for (const sd of [-1, 1]) {
      const o = (half - 0.3) * sd, x0 = ax + nx * o, z0 = az + nz * o, x1 = bx + nx * o, z1 = bz + nz * o;
      const y0 = Math.max(0, ha) + 0.016, y1 = Math.max(0, hb) + 0.016;
      quad([x0 - nx * 0.06, y0, z0 - nz * 0.06], [x1 - nx * 0.06, y1, z1 - nz * 0.06], [x1 + nx * 0.06, y1, z1 + nz * 0.06], [x0 + nx * 0.06, y0, z0 + nz * 0.06], YELLOW);
    }
  }
  // a zebra across the carriageway (x, z in dm, its heading in milliradians, the half width in dm): 0.5 m bars every
  // metre, 3 m long
  if (zebras) for (let i = 0; i + 3 < zebras.length; i += 4) {
    const x = zebras[i] / 10, z = zebras[i + 1] / 10, h = zebras[i + 2] / 1000, half = zebras[i + 3] / 10 - 0.4;
    const ux = Math.cos(h), uz = Math.sin(h), nx = -uz, nz = ux, y = H(x, z) + 0.017;
    for (let o = -half + 0.25; o <= half - 0.25; o += 1) {
      const cx = x + nx * o, cz = z + nz * o;
      quad([cx - ux * 1.5 - nx * 0.25, y, cz - uz * 1.5 - nz * 0.25], [cx + ux * 1.5 - nx * 0.25, y, cz + uz * 1.5 - nz * 0.25], [cx + ux * 1.5 + nx * 0.25, y, cz + uz * 1.5 + nz * 0.25], [cx - ux * 1.5 + nx * 0.25, y, cz - uz * 1.5 + nz * 0.25], BAY);
    }
  }
  // the lights under the deck and along its edges, where it stands 4.5 m up or more: on a 10 m grid over the whole slab
  // and every 8 m along its outer edge, 2 m in, so the street under it, its underside, its fascia and its railing are
  // lit at night from the lamps' light field like every other surface (x, z)
  const soffit: number[] = [];
  {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const ring of whole) for (const q of ring) { x0 = Math.min(x0, q.X / CM); x1 = Math.max(x1, q.X / CM); z0 = Math.min(z0, q.Y / CM); z1 = Math.max(z1, q.Y / CM); }
    // (over the span, where it has one, and 3 m up or more)
    const lit = (x: number, z: number) => (span ? span(x, z) && H(x, z) >= 3 : H(x, z) >= 4.5);
    for (let x = Math.floor(x0 / 10) * 10 + 5; x < x1; x += 10) for (let z = Math.floor(z0 / 10) * 10 + 5; z < z1; z += 10) if (onDeck(x, z) && lit(x, z)) soffit.push(x, z);
    for (const ring of whole) {
      const pts: [number, number][] = ring.map((q) => [q.X / CM, q.Y / CM]);
      let carry = 4;
      for (let k = 0; k < pts.length; k++) {
        const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 0.05) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        let d = carry;
        for (; d < L; d += 8) {
          for (const sd of [1, -1]) {
            const x = ax + ux * d - uz * 2 * sd, z = az + uz * d + ux * 2 * sd;
            if (onDeck(x, z) && lit(x, z)) { soffit.push(x, z); break; }
          }
        }
        carry = d - L;
      }
    }
  }
  stats.railing = Math.round(stats.railing); stats.kerbs = Math.round(stats.kerbs); stats.lamps = lamps.length / 4; stats.soffit = soffit.length / 2;
  return { position: Float32Array.from(P), normal: Float32Array.from(N), color: Uint8Array.from(C), index: Uint32Array.from(I), lamps: Float32Array.from(lamps), soffit: Float32Array.from(soffit), solids: Float32Array.from(S), stats };
}
