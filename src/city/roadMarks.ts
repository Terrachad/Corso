// What lies on the roadway of the redesign (?v=next), laid by rule from the map and measured against the real
// drivable surface: new geometry over the flat street, for looks only. The ground mesh the car drives on is not
// touched (same buffers, same hashes).
//
//  - strips: one ribbon per stretch of street, kerb to kerb, carrying a coordinate along the street and one across
//    it. The shader draws on it everything that runs with the street: lane lines and dashes, the centre line, edge
//    lines, wheel tracks, oil, sealed cracks, trenches, patches, manhole covers and drains.
//  - paint: one quad per thing painted across the street or at a spot: zebras, stop lines, give-way teeth, arrows,
//    bus-stop boxes (and, from the main thread, the parking bays of the simulation's parked cars). A zebra lies only
//    where the map has a painted crossing (OSM's crossing nodes, less the unmarked ones), never at a light by rule.
//
// Lanes come from the rule the cars drive by (laneOffset, carriageways of divided roads keeping right), so a line
// never lies under a car's wheels on a straight: the map itself carries no lane counts.
import type { CityFile } from './data';
import type { GroundBuffers } from './build.worker';
import { Streets } from '../sim/streets';
import { Surface } from '../sim/surface';
import { Signals } from '../sim/signals';
import { Trams } from '../sim/trams';
import { deckMouths } from './decks';
import { laneOffset } from '../sim/route';
import { neighbours, canDrive, type Mouth } from './streetRules';
import { GroundMap } from './groundMap';
import { F32, U32, rand } from './geomUtil';

export interface MarkBuffers { position: Float32Array; uv: Float32Array; a: Float32Array; b: Float32Array; c: Float32Array; index: Uint32Array }
/** `crossings`: where each zebra meets its two kerbs, five numbers an end: x, z, the kerb's direction (x, z), and which side the pavement lies on (+1: to the right of that direction) */
export interface RoadMarks { strip: MarkBuffers; paint: MarkBuffers; crossings: number[]; stats: Record<string, number> }

/** kinds of paint quad (attribute a.x) */
export const PAINT = { zebra: 1, stop: 2, arrow: 3, bay: 4, bus: 5, teeth: 6 } as const;
/** arrow glyphs in the atlas, by movements: bit 1 straight, 2 left, 4 right; cell 7 is the word BUS */
export const GLYPH_BUS = 7;

export class MarkMesh {
  p = new F32(); uv = new F32(); a = new F32(); b = new F32(); c = new F32(); idx = new U32();
  /** `y`: the height the marks lie at (the paint across the street: over the tram bed, which lies 4 mm up) */
  constructor(readonly y = 0) {}
  /** (o1, o2: 1 where the left / right side of a strip has no kerb of its own) */
  v(x: number, z: number, u: number, w: number, a: number[], b: number[], c: number[], o1 = 0, o2 = 0) {
    this.p.p3(x, this.y, z); this.uv.p4(u, w, o1, o2);
    this.a.p4(a[0], a[1], a[2], a[3]); this.b.p4(b[0], b[1], b[2], b[3]); this.c.p4(c[0], c[1], c[2], c[3]);
    return this.p.n / 3 - 1;
  }
  /** a quad centred on (x, z), `dx, dz` its long axis (unit): across −hw..hw (uv.x), along t0..t1 (uv.y) */
  quad(x: number, z: number, dx: number, dz: number, hw: number, t0: number, t1: number, a: number[], b: number[] = [0, 0, 0, 0], c: number[] = [0, 0, 0, 0]) {
    const rx = -dz, rz = dx;
    const i0 = this.v(x + dx * t0 - rx * hw, z + dz * t0 - rz * hw, -hw, t0, a, b, c), i1 = this.v(x + dx * t0 + rx * hw, z + dz * t0 + rz * hw, hw, t0, a, b, c);
    const i2 = this.v(x + dx * t1 + rx * hw, z + dz * t1 + rz * hw, hw, t1, a, b, c), i3 = this.v(x + dx * t1 - rx * hw, z + dz * t1 - rz * hw, -hw, t1, a, b, c);
    this.idx.quad(i0, i1, i2, i3);
  }
  out(): MarkBuffers { return { position: this.p.out(), uv: this.uv.out(), a: this.a.out(), b: this.b.out(), c: this.c.out(), index: this.idx.out() }; }
}

/** 1 on every footpath vertex that lies on a lawn (a path through a park), 0 elsewhere. */
export function groundAux(g: GroundBuffers): Uint8Array {
  const P = g.position, I = g.index, S = g.surf, out = new Uint8Array(S.length);
  const CELL = 16, cells = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 30000) * 60000 + (j + 30000);
  for (let t = 0; t < I.length; t += 3) {
    if (S[I[t]] !== 2) continue;
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const x0 = Math.min(P[a], P[b], P[c]), x1 = Math.max(P[a], P[b], P[c]), z0 = Math.min(P[a + 2], P[b + 2], P[c + 2]), z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]);
    if (x1 - x0 > 600 || z1 - z0 > 600) continue;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = key(i, j);
      let l = cells.get(k);
      if (!l) cells.set(k, (l = []));
      l.push(t);
    }
  }
  const onLawn = (x: number, z: number) => {
    const l = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return false;
    for (const t of l) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const d1 = (x - P[b]) * (P[a + 2] - P[b + 2]) - (P[a] - P[b]) * (z - P[b + 2]);
      const d2 = (x - P[c]) * (P[b + 2] - P[c + 2]) - (P[b] - P[c]) * (z - P[c + 2]);
      const d3 = (x - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (z - P[a + 2]);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return true;
    }
    return false;
  };
  // a path through a park has grass on both sides of it; a footway along a street has it on one side at most.
  // Decided per vertex (the shader blends between them), from four points just off the path's edge
  const seen = new Uint8Array(S.length);
  for (let t = 0; t < I.length; t++) {
    const v = I[t];
    if (S[v] !== 5 || seen[v]) continue;
    seen[v] = 1;
    const x = P[v * 3], z = P[v * 3 + 2];
    let n = 0;
    for (const [dx, dz] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1], [0.8, 0.8], [-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8]]) if (onLawn(x + dx, z + dz)) n++;
    if (n >= 6) out[v] = 1;
  }
  return out;
}

/**
 * The traffic lights as the simulation has them (src/sim/world.ts: World, then setTrams): its streets and its surface,
 * its Signals, then its trams told to obey them, which lights whatever the simulation lights for the trams. The stop
 * lines, arrows and zebras at the lights are laid from these, so they follow the simulation's lights as they change.
 */
export function simSignals(f: CityFile, lines: number[][], st = new Streets(f.graph), surface = simSurface(f)) {
  const sig = new Signals(st, f.furniture, surface);
  st.markTramEdges(lines);
  const trams = new Trams(lines, 1, 1);
  trams.orient(st);
  const tk = trams.tracks();
  st.markTramLanes(tk.lines, tk.way);
  trams.obeySignals(sig);
  return { sig, st, surface };
}
/** the simulation's surface: the asphalt, with the decks' mouths */
export function simSurface(f: CityFile) {
  const surface = new Surface(f.asphalt);
  deckMouths(surface, f.graph);
  return surface;
}

const STEP = 3;          // metres between stations along a street
const LANE = 3.2;        // marked lane width on wide carriageways
const HALF_CAR = 0.93;
/** the shortest run of a lane line (m): two dashes and their gaps (a main street's ways run 20 to 60 m between
 *  junctions, so a longer minimum left them bare) */
const RUN_MIN = 15;

export function buildRoadMarks(f: CityFile, ground: GroundBuffers, tramLines: number[][], sim?: ReturnType<typeof simSignals> & { nb?: number[][] }, near?: [number, number, number, number]): RoadMarks {
  // (`near`: a tile's build lays only what lies in this box, in metres (x0, z0, x1, z1): the tile and well round it.
  // A street's strip, a zebra, a line or a bus box beyond it is the business of the tiles it lies in)
  const nearBy = (x: number, z: number) => !near || (x >= near[0] && x <= near[2] && z >= near[1] && z <= near[3]);
  // (the streets, the surface and the lights as the simulation has them: the same objects serve the marks. A tile's
  // build is handed the whole map's, made once: ./mapTiles.ts)
  const { sig, st, surface: road } = sim ?? simSignals(f, tramLines);
  const nb = sim?.nb ?? neighbours(st);
  const gm = new GroundMap(ground);
  const C = ground.color;
  const stats: Record<string, number> = { stripKm: 0, tramStripKm: 0, tramStations: 0, beddedStations: 0, freeStations: 0, okBedded: 0, laneLineKm: 0, zebras: 0, zebraAtSignals: 0, zebraAtCrossings: 0, crossingNodes: 0, crossingNoRoom: 0, crossingOpen: 0, crossingTaken: 0, zebraSkew: 0, zebraOverStreet: 0, zebraOverlap: 0, zebraStacked: 0, stopOffBed: 0, stopTaken: 0, stopInBox: 0, zebraInBox: 0, zebraAligned: 0, zebraSameCrossing: 0, zebraTracksPast2: 0, zebraOverTracks: 0, zebraMoved: 0, zebraEndAtCorner: 0, stoneBridged: 0, stoneBridges: 0, zebraBesideAnother: 0, crossingUnpainted: 0, crossingAtJunctionNode: 0, crossingOffStreet: 0, stopBeforeZebra: 0, busTurned: 0, stopLines: 0, arrows: 0, busBoxes: 0, teeth: 0 };

  /** exact distance to the kerb along a ray (the raster march finds the step, the outline the crossing) */
  const kerb = (x: number, y: number, dx: number, dy: number, max = 25) => { const d = road.ray(x, y, dx, dy, max); return d >= max ? max : Math.max(0, d - 0.25); };
  /** a stone street's paving on top here (setts, cobbles or slabs: src/city/build.worker.ts, OSM's surface tags) */
  const stoneAt = (x: number, z: number) => {
    const t = gm.top(x, z);
    if (t < 0) return false;
    const s = ground.surf[ground.index[t]];
    return s === 6 || s === 7 || s === 8;
  };
  /** tarmac on top here (or the old paint written over it) */
  const tarmac = (x: number, z: number) => {
    const t = gm.top(x, z);
    if (t < 0) return false;
    const v = ground.index[t], s = ground.surf[v];
    return s === 1 || (s === 0 && C[v * 3] > 0xe8 && C[v * 3 + 1] > 0xe8);
  };

  // ---- tram tracks, as points every 2 m
  const tramCells = new Map<number, number[]>();
  const tk = (x: number, z: number) => (Math.floor(x / 8) + 4000) * 8000 + Math.floor(z / 8) + 4000;
  for (const l of tramLines) for (let k = 0; k + 3 < l.length; k += 2) {
    const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let q = 0; q <= n; q++) { const x = ax + ((bx - ax) * q) / n, z = az + ((bz - az) * q) / n, key = tk(x, z); let c = tramCells.get(key); if (!c) tramCells.set(key, (c = [])); c.push(x, z); }
  }
  /**
   * The tram bed across the street at a station: from where to where it lies, in metres right of the street's axis
   * (tx, tz: the street's direction; the granite bed is 1.5 m either side of a track's axis). Null where no track is
   * within `r` of the station. A track that crosses the street gives a span from kerb to kerb.
   */
  const bedSpan = (x: number, z: number, tx: number, tz: number, r: number): [number, number] | null => {
    const n = Math.ceil((r + 3) / 8);
    let lo = 1e9, hi = -1e9;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const c = tramCells.get(tk(x + i * 8, z + j * 8));
      if (c) for (let k = 0; k < c.length; k += 2) {
        const ex = c[k] - x, ez = c[k + 1] - z, al = ex * tx + ez * tz, la = -ex * tz + ez * tx;
        if (Math.abs(al) > 2.6 || Math.abs(la) > r + 1.5) continue;
        if (la < lo) lo = la;
        if (la > hi) hi = la;
      }
    }
    return hi < lo ? null : [lo - 1.45, hi + 1.45];
  };
  const tramWithin = (x: number, z: number, r: number) => {
    const n = Math.ceil(r / 8);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const c = tramCells.get(tk(x + i * 8, z + j * 8));
      if (c) for (let k = 0; k < c.length; k += 2) if (Math.hypot(c[k] - x, c[k + 1] - z) < r) return true;
    }
    return false;
  };

  // ---- junction boxes: every node where three or more streets meet, with the widest street through it
  const N = f.graph.nodes, R = f.graph.roads;
  /** the roads in a tunnel or on a deck: nothing is painted for them (it would lie on the ground over or under them) */
  const offGround = new Set<number>();
  for (let i = 0, r = 0; i < R.length; r++) { if (R[i + 2] & (32 | 2048)) offGround.add(r); i += 5 + R[i + 4]; }
  const maxW = new Float32Array(st.count);
  for (let i = 0; i < R.length; ) {
    const n = R[i + 4], w = R[i + 1] / 10;
    if (!(R[i + 2] & (32 | 2048))) for (let k = 0; k < n; k++) { const id = R[i + 5 + k]; if (w > maxW[id]) maxW[id] = w; }
    i += 5 + n;
  }
  const JG = new Map<number, number[]>();
  const jk = (x: number, y: number) => (Math.floor(x / 40) + 500) * 1000 + Math.floor(y / 40) + 500;
  for (let v = 0; v < st.count; v++) if (nb[v].length >= 3) { const k = jk(st.x[v], st.y[v]); let c = JG.get(k); if (!c) JG.set(k, (c = [])); c.push(v); }
  /** metres to the edge of the nearest junction box (negative inside one) */
  const boxDistance = (x: number, y: number) => {
    let best = 1e9;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = JG.get(jk(x + i * 40, y + j * 40));
      if (c) for (const v of c) best = Math.min(best, Math.hypot(st.x[v] - x, st.y[v] - y) - (maxW[v] / 2 + 5.5));
    }
    return best;
  };

  // ---- the centrelines of every street that carries a strip (its own carriageway), hashed: a strip ends halfway to
  // the centreline of another laid alongside it, so that two carriageways drawn in one surface never paint over each
  // other (a divided road, a service road beside a viale)
  const CL: number[] = [], clRoad: number[] = [], clHalf: number[] = [];
  const CG = new Map<number, number[]>();
  const ck = (x: number, y: number) => (Math.floor(x / 20) + 2000) * 4000 + Math.floor(y / 20) + 2000;
  for (let i = 0, r = 0; i < R.length; r++) {
    const n = R[i + 4];
    if (!(R[i + 2] & (32 | 2048)) && R[i] <= 5) for (let k = 0; k + 1 < n; k++) {
      const a = R[i + 5 + k], b = R[i + 6 + k];
      const ax = N[a * 2] / 10, az = N[a * 2 + 1] / 10, bx = N[b * 2] / 10, bz = N[b * 2 + 1] / 10, l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const s0 = CL.length / 4;
      CL.push(ax, az, bx, bz); clRoad.push(r); clHalf.push(R[i + 1] / 20);
      const seen = new Set<number>();
      for (let d = 0; d <= l + 20; d += 10) { const t = Math.min(1, d / l), key = ck(ax + (bx - ax) * t, az + (bz - az) * t); if (seen.has(key)) continue; seen.add(key); let c = CG.get(key); if (!c) CG.set(key, (c = [])); c.push(s0); }
    }
    i += 5 + n;
  }
  /** metres along the ray from (x, y) to the first centreline of another street running alongside (within 30
   *  degrees), beyond 1.5 m and within `max` (or Infinity) */
  const alongside = (x: number, y: number, dx: number, dy: number, tx: number, ty: number, own: number, max: number) => {
    let best = Infinity;
    const seen = new Set<number>();
    for (let d = 0; d <= max + 10; d += 10) {
      for (const s0 of CG.get(ck(x + dx * d, y + dy * d)) ?? []) {
        if (seen.has(s0) || clRoad[s0] === own) continue;
        seen.add(s0);
        const ax = CL[s0 * 4], az = CL[s0 * 4 + 1], ex = CL[s0 * 4 + 2] - ax, ez = CL[s0 * 4 + 3] - az, el = Math.hypot(ex, ez);
        if (Math.abs((ex * tx + ez * ty) / el) < 0.866) continue;
        const den = dx * ez - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const wx = ax - x, wz = az - y, t = (wx * ez - wz * ex) / den, q = (wx * dy - wz * dx) / den;
        if (t > 1.5 && t < best && t <= max && q >= 0 && q <= 1) best = t;
      }
    }
    return best;
  };

  // =====================================================================================================
  // strips
  // =====================================================================================================
  const strip = new MarkMesh();
  let ri = -1;
  for (let i = 0; i < R.length; ) {
    ri++;
    const cls = R[i], w = R[i + 1] / 10, flags = R[i + 2], n = R[i + 4];
    const ids = R.slice(i + 5, i + 5 + n);
    i += 5 + n;
    // (not in a tunnel, nor on a deck: its paint would lie on the ground under it)
    if (flags & (32 | 2048) || cls > 5 || n < 2) continue;
    if (near) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const id of ids) { const x = N[id * 2] / 10, z = N[id * 2 + 1] / 10; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      if (x1 < near[0] || x0 > near[2] || z1 < near[1] || z0 > near[3]) continue;
    }
    const two = !(flags & 3), dir = flags & 2 ? -1 : 1;

    // stations
    const X: number[] = [], Z: number[] = [], U: number[] = [], TX: number[] = [], TZ: number[] = [], sharp: boolean[] = [], nodeAt: number[] = [];
    let u = 0, twinLen = 0, len = 0;
    for (let k = 0; k + 1 < ids.length; k++) {
      const a = ids[k], b = ids[k + 1];
      const ax = N[a * 2] / 10, az = N[a * 2 + 1] / 10, bx = N[b * 2] / 10, bz = N[b * 2 + 1] / 10;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const ux = (bx - ax) / l, uz = (bz - az) / l;
      if (!two && (dir > 0 ? st.keepsRight(a, b) : st.keepsRight(b, a))) twinLen += l;
      len += l;
      const pieces = Math.max(1, Math.ceil(l / STEP));
      for (let q = X.length ? 1 : 0; q <= pieces; q++) {
        X.push(ax + ((bx - ax) * q) / pieces); Z.push(az + ((bz - az) * q) / pieces); U.push(u + (l * q) / pieces); TX.push(ux); TZ.push(uz); sharp.push(false);
        nodeAt.push(q === pieces ? b : q === 0 ? a : -1);
      }
      // at the node the two pieces meet: the tangent is their mean, and a sharp bend carries nothing
      if (k > 0 && X.length > pieces + 1) {
        const j = X.length - pieces - 1, px = TX[j - 1] ?? ux, pz = TZ[j - 1] ?? uz;
        const mx = px + ux, mz = pz + uz, ml = Math.hypot(mx, mz);
        if (px * ux + pz * uz < 0.8 || ml < 1e-6) sharp[j] = true; else { TX[j] = mx / ml; TZ[j] = mz / ml; }
      }
      u += l;
    }
    const m = X.length;
    if (m < 2 || len < 9) continue;
    const twin = !two && twinLen > len * 0.5;
    const lo = laneOffset(w, two || twin);
    const cA = two ? lo : twin ? lo * dir : 0, cB = two ? -lo : twin ? (w >= 5.6 && lo < LANE - 1e-3 ? -lo * dir : lo * dir) : 0;

    // measure every station
    const half = w / 2;
    const KL = new Float32Array(m), KR = new Float32Array(m), ok = new Uint8Array(m), openL = new Uint8Array(m), openR = new Uint8Array(m);
    // (1 where that side ends at the midline with another carriageway, not at a kerb)
    const midL = new Uint8Array(m), midR = new Uint8Array(m);
    // (beside a tram bed: the tarmac left of it reaches from the left kerb to BL, the tarmac right of it from BR to the right kerb)
    const BL = new Float32Array(m), BR = new Float32Array(m), bedded = new Uint8Array(m), base = new Uint8Array(m), free = new Uint8Array(m);
    let nOk = 0, nOpenL = 0, nOpenR = 0, nTram = 0, roomL = 0, roomR = 0;
    for (let k = 0; k < m; k++) {
      const rx = -TZ[k], rz = TX[k];
      let kr = kerb(X[k], Z[k], rx, rz), kl = kerb(X[k], Z[k], -rx, -rz);
      const lim = half * 1.5 + 1.5;
      // (no kerb found either side: an open square, where nothing is laid; a side that ends at a midline is open too,
      // but the strip is laid up to it)
      const farR = kr > lim, farL = kl > lim;
      if (farR) { kr = half + 0.3; openR[k] = 1; }
      if (farL) { kl = half + 0.3; openL[k] = 1; }
      // (halfway to another carriageway's centreline, where that comes before the kerb)
      const cr = alongside(X[k], Z[k], rx, rz, TX[k], TZ[k], ri, kr * 2), cl = alongside(X[k], Z[k], -rx, -rz, TX[k], TZ[k], ri, kl * 2);
      if (cr / 2 < kr) { kr = cr / 2; openR[k] = 1; midR[k] = 1; }
      if (cl / 2 < kl) { kl = cl / 2; openL[k] = 1; midL[k] = 1; }
      KR[k] = kr; KL[k] = kl;
      const tram = tramWithin(X[k], Z[k], half + 1.2);
      if (tram) nTram++;
      base[k] = !sharp[k] && kr > 0.9 && kl > 0.9 && !(farL && farR) && boxDistance(X[k], Z[k]) > 0 ? 1 : 0;
      const span = bedSpan(X[k], Z[k], TX[k], TZ[k], Math.max(kl, kr));
      if (span && span[0] < kr && span[1] > -kl) {
        bedded[k] = 1; BL[k] = span[0]; BR[k] = span[1];
        if (base[k]) { roomL += Math.max(0, span[0] + kl); roomR += Math.max(0, kr - span[1]); }
      }
      // (lines: only where no track runs near, as before)
      ok[k] = base[k] && !tram && tarmac(X[k], Z[k]) ? 1 : 0;
      if (ok[k]) { nOk++; nOpenL += openL[k]; nOpenR += openR[k]; }
      // (a track near whose bed is not in this roadway, beyond a kerb or still ahead: wear kerb to kerb, no lines)
      free[k] = base[k] && tram && !bedded[k] && tarmac(X[k], Z[k]) ? 1 : 0;
      if (tram) stats.tramStations++;
      if (bedded[k]) stats.beddedStations++;
      if (free[k]) stats.freeStations++;
      if (ok[k] && bedded[k]) stats.okBedded++;
    }
    // A short stretch of stone in a street that is tarmac either side of it (a paved table across the street, a
    // square's paving carried over it: up to 60 m) carries the street's lines over it, painted on the stone, and none of
    // the tarmac's wear: the lines go on across, the trench, the patches and the covers stop at the seam. (Granite wheel
    // strips lie only on stone streets that run on to a junction, src/city/build.worker.ts: never here.)
    const stone = new Uint8Array(m);
    for (let k = 0; k < m; ) {
      if (ok[k] || !base[k] || !stoneAt(X[k], Z[k]) || tramWithin(X[k], Z[k], half + 1.2)) { k++; continue; }
      let e = k;
      while (e + 1 < m && !ok[e + 1] && base[e + 1] && stoneAt(X[e + 1], Z[e + 1]) && !tramWithin(X[e + 1], Z[e + 1], half + 1.2)) e++;
      if (k > 0 && ok[k - 1] && e + 1 < m && ok[e + 1] && U[e] - U[k] <= 60) for (let q = (stats.stoneBridges++, k); q <= e; q++) { stone[q] = 1; ok[q] = 1; nOk++; nOpenL += openL[q]; nOpenR += openR[q]; stats.stoneBridged++; }
      k = e + 1;
    }
    // What carries wear. A station with a tram bed in it carries a ribbon on the tarmac beside the bed: the wider
    // side all along this street (`main`, one run with the stretches that have no bed), and the other side as a
    // run of its own. A side needs 1.6 m of tarmac: a cover is never cut by the bed's edge.
    const SIDE = 1.6, mainRight = roomR >= roomL;
    // (mode: 0 nothing, 1 kerb to kerb, 2 beside the bed)
    const mode = new Uint8Array(m), ML = new Float32Array(m), MR = new Float32Array(m), ok2 = new Uint8Array(m), SL = new Float32Array(m), SR = new Float32Array(m);
    let nWear = 0;
    for (let k = 0; k < m; k++) {
      ML[k] = KL[k]; MR[k] = KR[k];
      if (!bedded[k]) { mode[k] = ok[k] || free[k] ? 1 : 0; nWear += mode[k]; continue; }
      if (!base[k]) continue;
      const rx = -TZ[k], rz = TX[k];
      const side = (right: boolean): [number, number] | null => {
        const from = right ? BR[k] : -KL[k], to = right ? KR[k] : BL[k];
        if (to - from < SIDE) return null;
        const mid = (from + to) / 2;
        return tarmac(X[k] + rx * mid, Z[k] + rz * mid) ? [from, to] : null;
      };
      const a = side(mainRight), b = side(!mainRight);
      if (a) { mode[k] = 2; ML[k] = -a[0]; MR[k] = a[1]; nWear++; }
      if (b) { ok2[k] = 1; SL[k] = -b[0]; SR[k] = b[1]; nWear++; }
    }
    if (nWear < 3) continue;
    // Which neighbours a ribbon joins (`joins(k)`: station k - 1 to station k). Never across a bed: not where the
    // ribbon changes from the whole street to the side of a bed, not to a station whose kerb-to-kerb edges lie over
    // a bed, not where the bed's edge steps sideways by more than 0.7 m from one station to the next (a track
    // joining, or leaving the street at an angle).
    const STEP_MAX = 0.7;
    const overBed = (k: number) => bedded[k] === 1 && mode[k] !== 2;
    const joinsMain = (k: number) => {
      const a = mode[k - 1] === 2, b = mode[k] === 2;
      if (a !== b || overBed(k - 1) || overBed(k)) return false;
      return !a || Math.abs(mainRight ? ML[k] - ML[k - 1] : MR[k] - MR[k - 1]) <= STEP_MAX;
    };
    const joinsSide = (k: number) => ok2[k - 1] === 1 && ok2[k] === 1 && Math.abs(mainRight ? SR[k] - SR[k - 1] : SL[k] - SL[k - 1]) <= STEP_MAX;
    // metres to the nearest station that carries nothing: wear fades toward it and toward the ends (and to nothing
    // at the last station before a ribbon breaks off, so that no edge of it shows)
    const away = (dead: (k: number) => boolean) => {
      const D = new Float32Array(m).fill(1e9);
      for (let k = 0; k < m; k++) if (dead(k)) D[k] = 0;
      for (let k = 1; k < m; k++) D[k] = Math.min(D[k], D[k - 1] + (U[k] - U[k - 1]));
      for (let k = m - 2; k >= 0; k--) D[k] = Math.min(D[k], D[k + 1] + (U[k + 1] - U[k]));
      return D;
    };
    const D = away((k) => !mode[k] || stone[k] === 1 || (k > 0 && !joinsMain(k)) || (k + 1 < m && !joinsMain(k + 1)));
    // (lines run only where they carry on for RUN_MIN at least: a shorter run leaves a stub of a dash or two)
    const lineOk = new Uint8Array(m);
    let nLine = 0;
    for (let k = 0; k < m; ) {
      if (!ok[k]) { k++; continue; }
      let e = k;
      while (e + 1 < m && ok[e + 1]) e++;
      if (U[e] - U[k] >= RUN_MIN) for (let q = k; q <= e; q++) { lineOk[q] = 1; nLine++; }
      k = e + 1;
    }
    // (lines stop at the nearest station that carries none)
    const DL = away((k) => !lineOk[k]);
    const D2 = away((k) => !ok2[k] || (k > 0 && !joinsSide(k)) || (k + 1 < m && !joinsSide(k + 1)));

    // the lines of this street: v = lat0 + i * L for i in [iLo, iHi] (none when iHi < iLo)
    const pick = (A: Float32Array) => { const s: number[] = []; for (let k = 0; k < m; k++) if (ok[k]) s.push(A[k]); s.sort((p, q) => p - q); return s.length ? s[Math.floor(s.length * 0.2)] : half; };
    const kl = pick(KL), kr = pick(KR);
    let lat0 = 0, L = 1, iLo = 1, iHi = 0, solid = 0;
    const onTracks = nTram > m * 0.3;
    // What is painted, by the street's class: lanes marked on the main streets (primary to tertiary); on the others
    // only the centre line of a two-way street wide enough for a lane each way and its parking (7 m)
    const main = cls <= 3;
    if (cls <= 4 && !onTracks) {
      if (two) { if (w >= 5.6 && (main || w >= 7)) { iLo = iHi = 0; solid = main && w >= 7.5 ? 1 : 0; } }
      else if (twin && lo < LANE - 1e-3) { if (w >= 5.6 && main) iLo = iHi = 0; }
      else if (main && (twin || w >= 9)) {
        // marked lanes with the cars' own lane in the middle of one: lines half a lane either side of it, and on
        L = LANE; lat0 = (twin ? lo * dir : 0) - LANE / 2;
        // (a line is laid only where a lane is left between it and the cars parked at the kerb; on a side that ends
        // at the midline with another carriageway, half a lane from it)
        let mL = 0, mR = 0;
        for (let k = 0; k < m; k++) if (ok[k]) { mL += midL[k]; mR += midR[k]; }
        const marginL = mL > nOk / 2 ? LANE / 2 : 4.7, marginR = mR > nOk / 2 ? LANE / 2 : 4.7;
        iLo = Math.ceil((-kl + marginL - lat0) / L - 1e-6); iHi = Math.floor((kr - marginR - lat0) / L + 1e-6);
      }
    }
    // (and only on a street with a run that carries them)
    if (nLine < 3) { iLo = 1; iHi = 0; }
    const lines = iHi >= iLo;
    // an edge line where no car can park between the lane and the kerb (main streets only)
    let edge = 0;
    if (cls <= 3 && !onTracks) {
      if (nOpenR < nOk * 0.3 && kr - (Math.max(cA, cB) + HALF_CAR) < 2.3) edge |= 1;
      if (nOpenL < nOk * 0.3 && kl - (-Math.min(cA, cB) + HALF_CAR) < 2.3) edge |= 2;
    }
    const seed = Math.floor(rand(ri * 7919 + 17) * 1024) / 1024;
    const b4 = [lat0, L, iLo, iHi], flagsOut = solid + edge * 2;
    // one ribbon: `L`, `Rt` its edges (metres left and right of the axis), `oL`, `oR`: 1 where that edge is not a kerb
    const ribbon = (Dw: Float32Array, L: Float32Array, Rt: Float32Array, oL: (k: number) => number, oR: (k: number) => number, sd: number, withLines: boolean, joins: (k: number) => boolean) => {
      let run = -1;
      const carries = (k: number) => Dw[k] > 0 || (withLines && DL[k] > 0);
      for (let k = 0; k < m; k++) {
        const lineLive = withLines && DL[k] > 0;
        const live = carries(k) || (k > 0 && joins(k) && carries(k - 1)) || (k + 1 < m && joins(k + 1) && carries(k + 1));
        if (!live) { run = -1; continue; }
        if (k > 0 && !joins(k)) run = -1;
        const rx = -TZ[k], rz = TX[k];
        const wl = L[k] + 0.05, wr = Rt[k] + 0.05;
        // a.z: lines live here (1) or not; c.w: how much of the wear shows (fades over 8 m, and at the street's ends)
        const endFade = Math.min(1, Math.min(U[k], U[m - 1] - U[k]) / 8);
        const a4 = [L[k], Rt[k], lineLive ? 1 : 0, sd];
        const c4 = [flagsOut, cA, cB, Math.min(1, Dw[k] / 8) * endFade];
        const i0 = strip.v(X[k] - rx * wl, Z[k] - rz * wl, U[k], -wl, a4, b4, c4, oL(k), oR(k)), i1 = strip.v(X[k] + rx * wr, Z[k] + rz * wr, U[k], wr, a4, b4, c4, oL(k), oR(k));
        if (run >= 0) {
          strip.idx.quad(run, run + 1, i1, i0); stats.stripKm += (U[k] - U[k - 1]) / 1000;
          if (!withLines || mode[k] === 2) stats.tramStripKm += (U[k] - U[k - 1]) / 1000;
          if (lines && (lineLive || (withLines && DL[k - 1] > 0))) stats.laneLineKm += ((U[k] - U[k - 1]) * (iHi - iLo + 1)) / 1000;
        }
        run = i0;
      }
    };
    ribbon(D, ML, MR, (k) => (mode[k] === 2 && mainRight ? 1 : openL[k]), (k) => (mode[k] === 2 && !mainRight ? 1 : openR[k]), seed, true, joinsMain);
    // (the other side of the bed: its own covers and patches)
    if (ok2.some((v) => v === 1)) ribbon(D2, SL, SR, (k) => (mainRight ? openL[k] : 1), (k) => (mainRight ? 1 : openR[k]), ((seed * 1024 + 517) % 1024) / 1024, false, joinsSide);
  }

  // =====================================================================================================
  // paint across the street
  // =====================================================================================================
  const paint = new MarkMesh(0.008);
  const roadOf = (a: number, b: number) => st.roadBetween(a, b);
  /** an approach m -> j that is a link inside a junction, and takes no line of its own: walking back from it (through
   *  the nodes that only shape the street), under 8 m to the node before, under 25 m to another junction, or on to a
   *  node of its own light within 60 m (a big junction's inner links, which the lights see as approaches) */
  const innerLink = (mo: Mouth & { ctrl?: number }) => {
    let prev = mo.j, cur = mo.m, run = Math.hypot(st.x[mo.m] - st.x[mo.j], st.y[mo.m] - st.y[mo.j]);
    while (run < 60 && nb[cur].length === 2) {
      const nxt = nb[cur][0] === prev ? nb[cur][1] : nb[cur][0];
      run += Math.hypot(st.x[nxt] - st.x[cur], st.y[nxt] - st.y[cur]);
      prev = cur; cur = nxt;
    }
    if (mo.ctrl !== undefined && sig.junctionCtrl.get(cur) === mo.ctrl) return true;
    return run < 8 || (nb[cur].length >= 3 && run < 25);
  };
  const nominalOf = (a: number, b: number) => { const rd = roadOf(a, b); return rd >= 0 ? st.roadWidth[rd] : 7; };
  /** the cross-section at a point of a street: kerb distances right and left of (dx, dy), or the street's own half
   *  width on a side that has no kerb of its own (the other carriageway of a divided road, a square) */
  const section = (x: number, y: number, dx: number, dy: number, nominal: number) => {
    const rx = -dy, ry = dx, lim = (nominal / 2) * 1.6 + 2;
    let right = kerb(x, y, rx, ry), left = kerb(x, y, -rx, -ry), open = 0, openRight = false;
    if (right > lim) { right = nominal / 2 + 0.2; open++; openRight = true; }
    if (left > lim) { left = nominal / 2 + 0.2; open++; }
    return { right, left, open, openRight };
  };
  /** a mark's own wear, from where it lies, so it is the same whichever build lays it (a tile's or the whole map's:
   *  ./mapTiles.ts). In steps of 1/1024: the shader rounds it back after interpolation */
  const seedOf = (x: number, y: number) => Math.floor(rand(Math.round(x * 10) * 73856093 ^ Math.round(y * 10) * 19349663) * 1024) / 1024;
  const crossings: number[] = [];
  // ---- what is painted across a street keeps to its own footprint: no two markings overlap, and none lies in a
  // junction box (over the carriageway of another street meeting this one)
  type Foot = { p: number[]; zebra: boolean; x: number; y: number; dx: number; dy: number; hw: number; hl: number; road: number };
  const feet = new Map<number, Foot[]>();
  const fk = (x: number, y: number) => (Math.floor(x / 32) + 1000) * 2000 + Math.floor(y / 32) + 1000;
  /** the corners of a rectangle: centre, axis (dx, dy) along the traffic, half-width across, from h0 to h1 along */
  const rect = (x: number, y: number, dx: number, dy: number, hw: number, h0: number, h1: number) => {
    const rx = -dy, ry = dx;
    return [x + dx * h0 - rx * hw, y + dy * h0 - ry * hw, x + dx * h1 - rx * hw, y + dy * h1 - ry * hw, x + dx * h1 + rx * hw, y + dy * h1 + ry * hw, x + dx * h0 + rx * hw, y + dy * h0 + ry * hw];
  };
  /** two convex quads overlap (no separating axis among their edges) */
  const overlap = (a: number[], b: number[]) => {
    for (const q of [a, b]) for (let e = 0; e < 4; e++) {
      const nx = -(q[((e + 1) % 4) * 2 + 1] - q[e * 2 + 1]), ny = q[((e + 1) % 4) * 2] - q[e * 2];
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (let k = 0; k < 4; k++) { const pa = a[k * 2] * nx + a[k * 2 + 1] * ny, pb = b[k * 2] * nx + b[k * 2 + 1] * ny; a0 = Math.min(a0, pa); a1 = Math.max(a1, pa); b0 = Math.min(b0, pb); b1 = Math.max(b1, pb); }
      if (a1 <= b0 || b1 <= a0) return false;
    }
    return true;
  };
  const feetNear = (x: number, y: number) => { const out: Foot[] = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(feet.get(fk(x + i * 32, y + j * 32)) ?? [])); return out; };
  const putFoot = (f: Foot) => { const k = fk(f.x, f.y); let l = feet.get(k); if (!l) feet.set(k, (l = [])); l.push(f); };
  // (a stamp per centreline piece: each looked at once per search)
  const visited = new Int32Array(CL.length / 4);
  let visit = 0;
  /** the centreline segments hashed in the cells round (x, y) */
  const clNear = (x: number, y: number) => {
    const out = new Set<number>();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s0 of CG.get(ck(x + i * 20, y + j * 20)) ?? []) out.add(s0);
    return out;
  };
  // (one street: the ways of the map joined end to end at a node no other way meets, as `walk` follows them; a
  // street kinked there is not a junction)
  const chain: number[] = [];
  {
    const ends = new Map<number, number[]>();
    for (let i = 0, r = 0; i < R.length; r++) {
      const n = R[i + 4];
      chain.push(r);
      for (const e of [R[i + 5], R[i + 4 + n]]) if (nb[e]?.length === 2) { const l = ends.get(e) ?? []; l.push(r); ends.set(e, l); }
      i += 5 + n;
    }
    const root = (r: number): number => (chain[r] === r ? r : (chain[r] = root(chain[r])));
    for (const l of ends.values()) if (l.length === 2) chain[root(l[0])] = root(l[1]);
    for (let r = 0; r < chain.length; r++) root(r);
  }
  /** a rectangle (centre, axis along the traffic, half-width across, half-length along) reaches into a junction box:
   *  the capsule of another street's carriageway (each centreline piece and its half width, less 30 cm, meeting it at
   *  more than 30 degrees) meets it */
  const rectInBox = (x: number, y: number, dx: number, dy: number, hw: number, hl: number, own: number) => {
    const rx = -dy, ry = dx, mine = chain[own] ?? -1;
    // (in the rectangle's own frame: a along the traffic, c across)
    const loc = (px: number, py: number): [number, number] => [(px - x) * dx + (py - y) * dy, (px - x) * rx + (py - y) * ry];
    const ptRect = (a: number, c: number) => Math.hypot(Math.max(0, Math.abs(a) - hl), Math.max(0, Math.abs(c) - hw));
    const ptSeg = (a: number, c: number, a0: number, c0: number, a1: number, c1: number) => {
      const ea = a1 - a0, ec = c1 - c0, l2 = ea * ea + ec * ec, t = l2 > 0 ? Math.max(0, Math.min(1, ((a - a0) * ea + (c - c0) * ec) / l2)) : 0;
      return Math.hypot(a0 + ea * t - a, c0 + ec * t - c);
    };
    const seen = new Set<number>();
    for (const [px, py] of [[x, y], [x + rx * hw, y + ry * hw], [x - rx * hw, y - ry * hw]]) for (const s0 of clNear(px, py)) {
      if (seen.has(s0)) continue;
      seen.add(s0);
      if (clRoad[s0] === own || chain[clRoad[s0]] === mine) continue;
      const ex = CL[s0 * 4 + 2] - CL[s0 * 4], ez = CL[s0 * 4 + 3] - CL[s0 * 4 + 1], el = Math.hypot(ex, ez);
      if (Math.abs((ex * dx + ez * dy) / el) > 0.866) continue;
      const h = clHalf[s0] - 0.3;
      const [a0, c0] = loc(CL[s0 * 4], CL[s0 * 4 + 1]), [a1, c1] = loc(CL[s0 * 4 + 2], CL[s0 * 4 + 3]);
      // (the piece crosses the rectangle, or comes within its half width of it: an end of it near the rectangle, or a
      // corner of the rectangle near it)
      let d = Math.min(ptRect(a0, c0), ptRect(a1, c1));
      for (const [ca, cc] of [[-hl, -hw], [-hl, hw], [hl, hw], [hl, -hw]]) d = Math.min(d, ptSeg(ca, cc, a0, c0, a1, c1));
      // (crossing it: the piece meets one of the rectangle's middle lines within it)
      if (d >= h) {
        const ea = a1 - a0, ec = c1 - c0;
        if (Math.abs(ec) > 1e-9) { const t = -c0 / ec; if (t >= 0 && t <= 1 && Math.abs(a0 + ea * t) <= hl) d = 0; }
        if (Math.abs(ea) > 1e-9) { const t = -a0 / ea; if (t >= 0 && t <= 1 && Math.abs(c0 + ec * t) <= hw) d = 0; }
      }
      if (d < h) return true;
    }
    return false;
  };
  /** how far a side of the line across (x, y) may reach before it is a square rather than the street: past the
   *  farthest centreline running alongside that the line crosses (its half width and 1.5 m more), or the street's own
   *  half width and a half, whichever is farther; and the street's edge on that side (its own half width, or the far
   *  edge of the farthest carriageway alongside) */
  const reachEdge = (x: number, y: number, rx: number, ry: number, tx: number, ty: number, nominal: number, max: number) => {
    let reach = (nominal / 2) * 1.5 + 1.5, edge = nominal / 2;
    const stamp = ++visit;
    for (let d = 0; d <= max + 10; d += 10) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s0 of CG.get(ck(x + rx * d + i * 20, y + ry * d + j * 20)) ?? []) {
      if (visited[s0] === stamp) continue;
      visited[s0] = stamp;
      const ax = CL[s0 * 4], az = CL[s0 * 4 + 1], ex = CL[s0 * 4 + 2] - ax, ez = CL[s0 * 4 + 3] - az, el = Math.hypot(ex, ez);
      if (Math.abs((ex * tx + ez * ty) / el) < 0.866) continue;
      const den = rx * ez - ry * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = ax - x, wz = az - y, t = (wx * ez - wz * ex) / den, q = (wx * ry - wz * rx) / den;
      if (t >= 0 && t <= max && q >= 0 && q <= 1) { reach = Math.max(reach, t + clHalf[s0] + 1.5); edge = Math.max(edge, t + clHalf[s0]); }
    }
    return [reach, edge];
  };
  /** metres from (x, y) to the nearest kerb in any direction, up to `max` */
  const kerbNear = (x: number, y: number, max: number) => {
    let best = max;
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; best = Math.min(best, road.ray(x, y, Math.cos(a), Math.sin(a), max)); }
    return best;
  };

  // ---- tram tracks as pieces, hashed: what a zebra crosses (its rails are left bare) and what it must not
  const TP: number[] = [];
  const TPG = new Map<number, number[]>();
  for (const l of tramLines) for (let k = 0; k + 3 < l.length; k += 2) {
    const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const s0 = TP.length / 4;
    TP.push(ax, az, bx, bz);
    const seen = new Set<number>();
    for (let d = 0; d <= len + 4; d += 4) { const t = Math.min(1, d / len), key = tk(ax + (bx - ax) * t, az + (bz - az) * t); if (seen.has(key)) continue; seen.add(key); let c = TPG.get(key); if (!c) TPG.set(key, (c = [])); c.push(s0); }
  }
  /** a track running with the traffic (within 45 degrees) passes within r of (x, y): beyond a zebra's end, the zebra
   *  would stop short in the middle of a track bed */
  const trackAlong = (x: number, y: number, dx: number, dy: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s0 of TPG.get(tk(x + i * 8, y + j * 8)) ?? []) {
      const ax = TP[s0 * 4], az = TP[s0 * 4 + 1], ex = TP[s0 * 4 + 2] - ax, ez = TP[s0 * 4 + 3] - az, l2 = ex * ex + ez * ez;
      if (Math.abs(ex * dx + ez * dy) < 0.7 * Math.sqrt(l2)) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - az) * ez) / l2));
      if (Math.hypot(ax + ex * t - x, az + ez * t - y) < r) return true;
    }
    return false;
  };
  /**
   * The tracks a zebra's line crosses (centre x, y; across r = (-dy, dx), from -hw to hw): each as its offset across at
   * the line and how fast that offset changes along the traffic. Null when a track crosses the footprint more than 25
   * degrees off the traffic (a curve or a branch through a junction: no crossing lies there).
   */
  const tracksAcross = (x: number, y: number, dx: number, dy: number, hw: number, hl: number) => {
    const rx = -dy, ry = dx, out: [number, number][] = [];
    const pieces = new Set<number>();
    for (let o = -hw - 3; o <= hw + 3; o += 4) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s0 of TPG.get(tk(x + rx * o + i * 8, y + ry * o + j * 8)) ?? []) pieces.add(s0);
    for (const s0 of pieces) {
      const ax = TP[s0 * 4], az = TP[s0 * 4 + 1], ex = TP[s0 * 4 + 2] - ax, ez = TP[s0 * 4 + 3] - az, el = Math.hypot(ex, ez);
      const ux = ex / el, uz = ez / el, along = ux * dx + uz * dy, across = ux * rx + uz * ry;
      // (where the piece's line meets the zebra's middle line, and whether the piece itself reaches its footprint)
      const den = rx * ez - ry * ex;
      // a piece running across the traffic within the footprint: a foreign track
      const near = (() => {
        for (let q = 0; q <= 1.0001; q += Math.min(1, 1 / Math.ceil(el))) {
          const px = ax + ex * q - x, pz = az + ez * q - y, a = px * dx + pz * dy, c = px * rx + pz * ry;
          if (Math.abs(a) <= hl + 1.5 && Math.abs(c) <= hw + 1.5) return true;
        }
        return false;
      })();
      if (!near) continue;
      if (Math.abs(along) < Math.cos((25 * Math.PI) / 180)) return null;
      if (Math.abs(den) < 1e-9) continue;
      const wx = ax - x, wz = az - y, o = (wx * ez - wz * ex) / den, q = (wx * ry - wz * rx) / den;
      if (q < -0.05 || q > 1.05 || Math.abs(o) > hw + 1.5) continue;
      const k = across / along;
      if (!out.some(([o2]) => Math.abs(o2 - o) < 0.6)) out.push([o, k]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };

  // ---- zebras: one at every crossing the map has painted (OSM's crossing nodes, less the unmarked ones and those that
  // carry a cycle crossing's own marks only), across its street at right angles, from kerb to kerb: over every
  // carriageway and tram bed laid flush between the two kerbs. Its stripes run with the traffic, 50 cm wide and 50 cm
  // apart (as the Highway Code's rules have them), whole, laid from the middle out; 4 m long on the main streets, 3 m
  // on the others. Where the mapped node lies in a junction box or where the kerbs still curve round a corner, it is
  // moved along its street, away from the junction, to the first place it lies whole between straight kerbs.
  type Zebra = { x: number; y: number; dx: number; dy: number; hw: number; hl: number; road: number };
  const zebraList: Zebra[] = [];
  const BAR = 0.5, PITCH = 1.0;
  /** the section across (x, y): kerb distances right and left (to 40 m) and whether each is a street's, not a square's */
  // (a side that runs on past the street into the mouth of another, where the kerb rounds the corner within a metre
  // and a half of the street's own edge, ends at that edge: the corner's kerb is there, curving away)
  const across = (x: number, y: number, dx: number, dy: number, nominal: number) => {
    const rx = -dy, ry = dx;
    let capped = 0;
    const side = (sx: number, sy: number) => {
      // (the street's own reach first: most kerbs lie within it, and the ray stops there)
      const r0 = (nominal / 2) * 1.5 + 1.5;
      let k = kerb(x, y, sx, sy, r0 + 0.3);
      if (k <= r0) return k;
      k = kerb(x, y, sx, sy, 40);
      const [reach, edge] = reachEdge(x, y, sx, sy, dx, dy, nominal, Math.min(k, 39));
      if (k < 40 && k <= reach) return k;
      if (edge < k && kerbNear(x + sx * edge, y + sy * edge, 1.6) < 1.5) { capped++; return edge; }
      return -1;
    };
    const right = side(rx, ry), left = side(-rx, -ry);
    return { right: Math.max(right, 0), left: Math.max(left, 0), ok: right >= 0 && left >= 0, capped };
  };
  const layZebra = (n: number, dx0: number, dy0: number, own: number, toward: number) => {
    const cls = st.roadClass[own] ?? 4, nominal = st.roadWidth[own] ?? 7;
    const hl = cls <= 2 ? 2.0 : 1.5;
    // the places tried, nearest first: the mapped one, then either way (every half metre to 3 m, every metre beyond),
    // away from the junction (to 9 m) before toward it (to 4 m)
    const steps: number[] = [0];
    for (let s = 0.5; s <= 9.01; s += s < 2.9 ? 0.5 : 1) { steps.push(toward ? -toward * s : s); if (s <= 4.01) steps.push(toward ? toward * s : -s); }
    let why = 'noRoom', why0 = '';
    const fail = (w: string) => { why = w; if (!why0) why0 = w; };
    /** the point `s` metres along the street from the node (signed with its direction), following its bends but
     *  never through a junction, and the street's direction there */
    const walk = (s: number): [number, number, number, number] | null => {
      if (s === 0) return [st.x[n], st.y[n], dx0, dy0];
      const sg = Math.sign(s);
      const first = nb[n].find((q) => ((st.x[q] - st.x[n]) * dx0 + (st.y[q] - st.y[n]) * dy0) * sg > 0);
      if (first === undefined) return null;
      let rem = Math.abs(s), prev = n, cur: number = first;
      for (let hop = 0; hop < 24; hop++) {
        const ex = st.x[cur] - st.x[prev], ey = st.y[cur] - st.y[prev], l = Math.hypot(ex, ey);
        if (l > 1e-6 && rem <= l) return [st.x[prev] + (ex * rem) / l, st.y[prev] + (ey * rem) / l, (ex / l) * sg, (ey / l) * sg];
        rem -= l;
        if (nb[cur].length !== 2) return null;
        const nxt: number = nb[cur][0] === prev ? nb[cur][1] : nb[cur][0];
        prev = cur; cur = nxt;
      }
      return null;
    };
    for (const s of steps) {
      const w = walk(s);
      if (!w) { fail('end'); continue; }
      const [x0, y0, dx, dy] = w, rx = -dy, ry = dx;
      if (!road.isRoad(x0, y0)) { fail('offRoad'); continue; }
      // the kerbs at the middle and at either end of the stripes: a street's on both sides (not a square's, nor a
      // mouth's), straight or curving away by 1.2 m at most (a corner's radius beginning); the stripes reach the nearer
      // (the middle first: where it is open the ends are not measured)
      const mid0 = across(x0, y0, dx, dy, nominal);
      if (!mid0.ok) { fail('open'); continue; }
      const secs = [mid0, across(x0 + dx * hl, y0 + dy * hl, dx, dy, nominal), across(x0 - dx * hl, y0 - dy * hl, dx, dy, nominal)];
      if (secs.some((q) => !q.ok)) { fail('open'); continue; }
      const rs = secs.map((q) => q.right), ls = secs.map((q) => q.left);
      if (Math.max(...rs) - Math.min(...rs) > 1.2 || Math.max(...ls) - Math.min(...ls) > 1.2) { fail('curve'); continue; }
      const a = { right: Math.min(...rs), left: Math.min(...ls) };
      const capped = secs.some((q) => q.capped);
      if (a.right + a.left < 2.8) { fail('narrow'); continue; }
      const mid = (a.right - a.left) / 2, hw = (a.right + a.left) / 2 - 0.15;
      const cx = x0 + rx * mid, cy = y0 + ry * mid;
      if (rectInBox(cx, cy, dx, dy, hw, hl + 0.3, own)) { fail('box'); continue; }
      const tracks = tracksAcross(cx, cy, dx, dy, hw, hl);
      if (!tracks) { fail('track'); continue; }
      // (rails cross the bars square, as on a straight: none slanting through them on a curve, and no fan of points
      // or branch on it or just beside it: the same tracks across the street a few metres on either way, and each
      // track clear of the next)
      if (tracks.some(([, sl]) => Math.abs(sl) > 0.12)) { fail('trackSlant'); continue; }
      const ahead = tracksAcross(cx + dx * (hl + 3), cy + dy * (hl + 3), dx, dy, hw, 0.5), behind = tracksAcross(cx - dx * (hl + 3), cy - dy * (hl + 3), dx, dy, hw, 0.5);
      const spread = (t: [number, number][]) => { const o = t.map(([v]) => v).sort((a, b) => a - b); return o.every((v, i) => i === 0 || v - o[i - 1] > 2.2); };
      // (and straight: each track within 45 cm of where it crosses the zebra, a few metres on either way)
      const same = (t: [number, number][]) => t.length === tracks.length && [...t].sort((a, b) => a[0] - b[0]).every(([v], i) => Math.abs(v - [...tracks].sort((a, b) => a[0] - b[0])[i][0]) <= 0.45);
      if (!ahead || !behind || !same(ahead) || !same(behind) || !spread(tracks)) { fail('trackFan'); continue; }
      // (no end stops short of a track bed running on beyond it)
      if (trackAlong(cx + rx * (hw + 1.0), cy + ry * (hw + 1.0), dx, dy, 1.6) || trackAlong(cx - rx * (hw + 1.0), cy - ry * (hw + 1.0), dx, dy, 1.6)) { fail('trackEnd'); continue; }
      // (one crossing over two carriageways is one zebra: the second node finds the first's footprint)
      const p = rect(cx, cy, dx, dy, hw, -hl, hl);
      const near = feetNear(cx, cy);
      if (near.some((ft) => ft.zebra && Math.abs(ft.dx * dx + ft.dy * dy) > 0.9 && overlap(p, ft.p))) { stats.zebraSameCrossing++; return true; }
      // (two crossings mapped side by side across one street, a few metres apart, are one zebra: never two laid
      // stripe to stripe)
      if (near.some((ft) => ft.zebra && Math.abs(ft.dx * dx + ft.dy * dy) > 0.9 && overlap(rect(cx, cy, dx, dy, hw, -hl - 2.5, hl + 2.5), ft.p))) { stats.zebraBesideAnother++; return true; }
      if (near.some((ft) => overlap(p, ft.p))) { fail('taken'); continue; }
      // whole bars from the middle out
      const bars = Math.max(1, Math.floor((2 * hw + PITCH - BAR) / PITCH));
      const first = -((bars - 1) * PITCH) / 2;
      const c4 = [tracks[0]?.[0] ?? 99, tracks[0]?.[1] ?? 0, tracks[1]?.[0] ?? 99, tracks[1]?.[1] ?? 0];
      if (tracks.length > 2) stats.zebraTracksPast2++;
      if (tracks.length) stats.zebraOverTracks++;
      paint.quad(cx, cy, dx, dy, hw, -hl, hl, [PAINT.zebra, hw, hl, seedOf(cx, cy)], [first, PITCH, BAR / 2, bars], c4);
      crossings.push(x0 + rx * a.right, y0 + ry * a.right, dx, dy, 1, x0 - rx * a.left, y0 - ry * a.left, dx, dy, -1);
      putFoot({ p, zebra: true, x: cx, y: cy, dx, dy, hw, hl, road: own });
      zebraList.push({ x: cx, y: cy, dx, dy, hw, hl, road: own });
      stats.zebras++;
      if (s !== 0) stats.zebraMoved++;
      if (capped) stats.zebraEndAtCorner++;
      return true;
    }
    stats[`crossingNo_${why0 || why}`] = (stats[`crossingNo_${why0 || why}`] ?? 0) + 1;
    return false;
  };
  const Fc = f.furniture.crossings;
  for (let i = 0; i < Fc.length; i += 2) {
    const n = Fc[i], kind = Fc[i + 1];
    if (!nearBy(st.x[n], st.y[n])) continue;
    stats.crossingNodes++;
    // (bit 2: unmarked; bit 4: a cycle crossing's own marks only)
    if (kind & 6) { stats.crossingUnpainted++; continue; }
    if (nb[n].length === 0) continue;
    if (nb[n].length > 2) { stats.crossingAtJunctionNode++; continue; }
    const a = nb[n][0], b = nb[n][1] ?? n;
    const own = roadOf(a, n) >= 0 ? roadOf(a, n) : roadOf(n, b);
    if (own < 0 || offGround.has(own) || st.roadClass[own] > 5) { stats.crossingOffStreet++; continue; }
    // the street's direction at the node: the mean of its two pieces
    const p1x = st.x[n] - st.x[a], p1y = st.y[n] - st.y[a], p2x = st.x[b] - st.x[n], p2y = st.y[b] - st.y[n];
    const l1 = Math.hypot(p1x, p1y) || 1, l2 = Math.hypot(p2x, p2y) || 1;
    let dx = (b === n ? 0 : p2x / l2) + p1x / l1, dy = (b === n ? 0 : p2y / l2) + p1y / l1;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    // which way is the nearest junction (within 30 m along the street)?
    let toward = 0, best = 30;
    for (const first of nb[n]) {
      let prev = n, cur = first, dist = Math.hypot(st.x[cur] - st.x[n], st.y[cur] - st.y[n]);
      for (let hop = 0; hop < 8 && dist < best; hop++) {
        if (nb[cur].length >= 3) { best = dist; toward = (st.x[first] - st.x[n]) * dx + (st.y[first] - st.y[n]) * dy > 0 ? 1 : -1; break; }
        const nxt = nb[cur].find((q) => q !== prev);
        if (nxt === undefined) break;
        dist += Math.hypot(st.x[nxt] - st.x[cur], st.y[nxt] - st.y[cur]);
        prev = cur; cur = nxt;
      }
    }
    if (layZebra(n, dx, dy, own, toward)) stats.zebraAtCrossings++;
  }
  /** the zebra across an approach near its mouth: its offset along the approach from the mouth (positive toward the
   *  junction) and its half-length, or null */
  const zebraOn = (x: number, y: number, dx: number, dy: number) => {
    let out: { at: number; hl: number } | null = null;
    for (const z of zebraList) {
      if (Math.abs(z.x - x) > 30 || Math.abs(z.y - y) > 30 || Math.abs(z.dx * dx + z.dy * dy) < 0.9) continue;
      const at = (z.x - x) * dx + (z.y - y) * dy, off = Math.abs((z.x - x) * -dy + (z.y - y) * dx);
      if (at < -14 || at > 14 || off > z.hw + 1.5) continue;
      if (!out || Math.abs(at) < Math.abs(out.at)) out = { at, hl: z.hl };
    }
    return out;
  };

  const stopLine = (mo: Mouth, solidLine = true) => {
    if (innerLink(mo) || offGround.has(roadOf(mo.m, mo.j))) return false;
    const nominal = nominalOf(mo.m, mo.j);
    // (before the approach's own zebra: a metre short of it where the mouth lies on it or beyond it)
    let back = 0;
    const z = zebraOn(mo.x, mo.y, mo.dx, mo.dy);
    if (z && z.at - z.hl - 0.75 < 0) { back = z.at - z.hl - 1.0; if (back < -12) return false; stats.stopBeforeZebra++; }
    const px = mo.x + mo.dx * back, py = mo.y + mo.dy * back;
    const s = section(px, py, mo.dx, mo.dy, nominal);
    if (s.open >= 2 || !road.isRoad(px, py)) return false;
    // (a mouth measured inside the junction, with no kerb on its right within reach or one farther than a lane and a
    // half beyond the cars' lane, is the junction's own ground: a line there would lie across the box, beside its islands)
    if (s.openRight || s.right > nominal * 0.75 + 1.5) { stats.stopInBox++; return false; }
    const rx = -mo.dy, ry = mo.dx, own = roadOf(mo.m, mo.j);
    // across the approach's own carriageway (its half of a two-way street; halfway to the centreline of another
    // carriageway laid alongside in the same surface), and off any tram bed: where a bed lies across it, the line keeps
    // to the side the cars' lane is on (the trams stop at their own lights)
    const left = Math.min(s.left, alongside(px, py, -rx, -ry, mo.dx, mo.dy, own, s.left * 2) / 2);
    const right = Math.min(s.right, alongside(px, py, rx, ry, mo.dx, mo.dy, own, s.right * 2) / 2);
    let from = mo.oneway ? -left + (left < s.left ? 0.12 : 0.25) : 0.12, to = right - (right < s.right ? 0.12 : 0.25);
    const bed = bedSpan(px, py, mo.dx, mo.dy, Math.max(s.left, s.right) + 1);
    if (bed && bed[0] < to && bed[1] > from) {
      const rd = roadOf(mo.m, mo.j), lane = rd >= 0 ? laneOffset(st.roadWidth[rd], st.roadTwoWay[rd] === 1 || st.keepsRight(mo.m, mo.j)) : 0;
      const left: [number, number] = [from, bed[0] - 0.15], right: [number, number] = [bed[1] + 0.15, to];
      const pick = lane >= right[0] ? right : lane <= left[1] ? left : right[1] - right[0] >= left[1] - left[0] ? right : left;
      [from, to] = pick;
      stats.stopOffBed++;
    }
    if (to - from < 1.2) return false;
    const mid = (from + to) / 2, hw = (to - from) / 2;
    const cx = px + rx * mid, cy = py + ry * mid;
    // (never in a junction box)
    if (rectInBox(cx, cy, mo.dx, mo.dy, hw, 0.35, own)) { stats.stopInBox++; return false; }
    // (one line where two approaches measure their mouths on one another, and none over a zebra)
    const foot = rect(cx, cy, mo.dx, mo.dy, hw, -0.35, 0.35);
    if (feetNear(cx, cy).some((f) => overlap(foot, f.p))) { stats.stopTaken++; return false; }
    if (solidLine) { paint.quad(cx, cy, mo.dx, mo.dy, hw, -0.25, 0.25, [PAINT.stop, hw, 0.25, seedOf(cx, cy)]); stats.stopLines++; }
    else { paint.quad(cx, cy, mo.dx, mo.dy, hw, -0.35, 0.35, [PAINT.teeth, hw, 0.35, seedOf(cx, cy)]); stats.teeth++; }
    putFoot({ p: foot, zebra: false, x: cx, y: cy, dx: mo.dx, dy: mo.dy, hw, hl: 0.35, road: own });
    return true;
  };
  /** arrows on an approach, 9 m back from its stop line, one per marked lane of its own direction */
  const arrows = (mo: Mouth) => {
    const rd = roadOf(mo.m, mo.j);
    if (rd < 0 || st.roadClass[rd] > 4 || offGround.has(rd)) return;
    let S = 0, Lf = 0, Rt = 0;
    for (const n of nb[mo.j]) {
      if (n === mo.m || !canDrive(st, mo.j, n)) continue;
      const ex = st.x[n] - st.x[mo.j], ey = st.y[n] - st.y[mo.j], el = Math.hypot(ex, ey) || 1;
      const cos = (mo.dx * ex + mo.dy * ey) / el, cross = (mo.dx * ey - mo.dy * ex) / el;
      if (cos > 0.8) S = 1; else if (cos > -0.8) { if (cross > 0) Rt = 1; else Lf = 1; }
    }
    if (S + Lf + Rt < 2) return;
    const two = st.roadTwoWay[rd], twin = !two && st.keepsRight(mo.m, mo.j);
    const lo = laneOffset(st.roadWidth[rd], two || twin), w = st.roadWidth[rd];
    const lanes: [number, number][] = [];
    if (!two && twin && w >= 5.6 && lo < LANE - 1e-3) lanes.push([-lo, S + Lf * 2 || 1], [lo, S + Rt * 4 || 1]);
    else lanes.push([two || twin ? lo : 0, S + Lf * 2 + Rt * 4]);
    const rx = -mo.dy, ry = mo.dx;
    // (behind the approach's zebra where it stands before the mouth)
    const z = zebraOn(mo.x, mo.y, mo.dx, mo.dy), back = z && z.at - z.hl - 0.75 < 0 ? z.at - z.hl - 1.0 : 0;
    for (const [off, glyph] of lanes) {
      const x = mo.x + mo.dx * (back - 9) + rx * off, y = mo.y + mo.dy * (back - 9) + ry * off;
      if (!tarmac(x, y) || !tarmac(x - mo.dx * 3, y - mo.dy * 3) || tramWithin(x, y, 2.2) || boxDistance(x, y) < 1) continue;
      if (kerb(x, y, rx, ry, 4) < 1.1 || kerb(x, y, -rx, -ry, 4) < 1.1) continue;
      if (rectInBox(x + mo.dx * 2.5, y + mo.dy * 2.5, mo.dx, mo.dy, 0.75, 2.5, rd)) continue;
      // (clear of every zebra and line by half a metre)
      if (feetNear(x, y).some((f) => overlap(rect(x, y, mo.dx, mo.dy, 1.25, -0.5, 5.5), f.p))) continue;
      paint.quad(x, y, mo.dx, mo.dy, 0.75, 0, 5, [PAINT.arrow, 0.75, 5, seedOf(x, y)], [glyph, 0, 0, 0]);
      putFoot({ p: rect(x, y, mo.dx, mo.dy, 0.75, 0, 5), zebra: false, x, y, dx: mo.dx, dy: mo.dy, hw: 0.75, hl: 2.5, road: rd });
      stats.arrows++;
    }
  };

  // the lines: at the lights (the measured mouth, or a metre short of the approach's zebra), then at stop and give-way
  // signs; the arrows last (an arrow only says what the lanes do)
  const lined = sig.approaches.map((a) => nearBy(a.x, a.y) && stopLine(a));
  const stopLined = [...sig.stopApproaches.values()].filter((a) => nearBy(a.x, a.y) && stopLine(a));
  for (const a of sig.giveWayApproaches) if (nearBy(a.x, a.y)) stopLine(a, false);
  // the arrows last: an arrow only says what the lanes do
  sig.approaches.forEach((a, i) => { if (lined[i]) arrows(a); });
  for (const a of stopLined) arrows(a);

  // bus stops: a yellow box at the kerb, the word BUS in it
  const segCells = new Map<number, number[]>();
  const sk = (x: number, z: number) => (Math.floor(x / 30) + 2000) * 4000 + Math.floor(z / 30) + 2000;
  for (let s = 0; s < st.segA.length; s++) {
    const a = st.segA[s], b = st.segB[s], l = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
    for (let d = 0; d <= l; d += 12) { const t = l ? d / l : 0, k = sk(st.x[a] + (st.x[b] - st.x[a]) * t, st.y[a] + (st.y[b] - st.y[a]) * t); let c = segCells.get(k); if (!c) segCells.set(k, (c = [])); if (c[c.length - 1] !== s) c.push(s); }
  }
  const bs = f.furniture.busStops ?? [];
  const boxes: number[] = [];
  for (let i = 0; i + 1 < bs.length; i += 2) {
    const px = bs[i] / 10, pz = bs[i + 1] / 10;
    if (!nearBy(px, pz)) continue;
    let best = 14, bsg = -1, bt = 0;
    for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const s of segCells.get(sk(px + gx * 30, pz + gz * 30)) ?? []) {
      const a = st.segA[s], b = st.segB[s], vx = st.x[b] - st.x[a], vz = st.y[b] - st.y[a], m2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((px - st.x[a]) * vx + (pz - st.y[a]) * vz) / m2));
      const d = Math.hypot(st.x[a] + vx * t - px, st.y[a] + vz * t - pz);
      if (d < best) { best = d; bsg = s; bt = t; }
    }
    if (bsg < 0) continue;
    const a = st.segA[bsg], b = st.segB[bsg], rd = st.segRoad[bsg];
    if (st.roadTunnel[rd] || offGround.has(rd) || st.roadClass[rd] > 4) continue;
    const l = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]) || 1;
    let ux = (st.x[b] - st.x[a]) / l, uz = (st.y[b] - st.y[a]) / l;
    const cx = st.x[a] + (st.x[b] - st.x[a]) * bt, cz = st.y[a] + (st.y[b] - st.y[a]) * bt;
    const two = st.roadTwoWay[rd];
    // the direction of travel on the stop's side of the street
    const lat = (px - cx) * -uz + (pz - cz) * ux;
    if (two) { if (Math.abs(lat) < 1) continue; if (lat < 0) { ux = -ux; uz = -uz; } }
    else if (!canDrive(st, a, b)) { ux = -ux; uz = -uz; }
    const rx = -uz, rz = ux;
    let side = two ? 1 : ((px - cx) * rx + (pz - cz) * rz) >= 0 ? 1 : -1;
    const w = st.roadWidth[rd], k0 = kerb(cx, cz, rx * side, rz * side);
    if (k0 > (w / 2) * 1.5 + 1.5 || k0 < 2.9) continue;
    const off = k0 - 0.2 - 1.3, x = cx + rx * side * off, z = cz + rz * side * off;
    if (boxDistance(x, z) < 4 || tramWithin(x, z, 3)) continue;
    // (a metre clear of every zebra and stop line)
    const box = rect(x, z, ux, uz, 1.3, -7, 7);
    if (feetNear(x, z).some((f) => overlap(box, f.p))) continue;
    let room = true;
    for (const t of [-6, 0, 6]) if (!tarmac(x + ux * t, z + uz * t) || Math.abs(kerb(cx + ux * t, cz + uz * t, rx * side, rz * side) - k0) > 0.7) room = false;
    for (let q = 0; q < boxes.length && room; q += 2) if (Math.hypot(boxes[q] - x, boxes[q + 1] - z) < 22) room = false;
    if (!room) continue;
    // (the box is written for the traffic of the carriageway it lies in: on a one-way street, the way that street
    // runs, whichever centreline the stop was found nearest)
    {
      let bd = Infinity, bseg = -1;
      for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const sg of segCells.get(sk(x + gx * 30, z + gz * 30)) ?? []) {
        const sa = st.segA[sg], sb = st.segB[sg], vx = st.x[sb] - st.x[sa], vz = st.y[sb] - st.y[sa], m2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - st.x[sa]) * vx + (z - st.y[sa]) * vz) / m2)), d = Math.hypot(st.x[sa] + vx * t - x, st.y[sa] + vz * t - z);
        if (d < bd) { bd = d; bseg = sg; }
      }
      if (bseg >= 0 && !st.roadTwoWay[st.segRoad[bseg]]) {
        const sa = st.segA[bseg], sb = st.segB[bseg], fwd = canDrive(st, sa, sb) ? 1 : canDrive(st, sb, sa) ? -1 : 0;
        if (fwd && ((st.x[sb] - st.x[sa]) * ux + (st.y[sb] - st.y[sa]) * uz) * fwd < 0) { ux = -ux; uz = -uz; side = -side; stats.busTurned++; }
      }
    }
    // (b.y: which side the kerb is on, in the quad's own frame)
    paint.quad(x, z, ux, uz, 1.3, -6, 6, [PAINT.bus, 1.3, 6, seedOf(x, z)], [GLYPH_BUS, side, 0, 0]);
    boxes.push(x, z);
    stats.busBoxes++;
  }
  return { strip: strip.out(), paint: paint.out(), crossings, stats };
}
