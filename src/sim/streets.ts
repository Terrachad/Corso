// Street network: directed graph with one-way rules, A* routing, nearest-node lookup.
// Units are metres, x east, y south.

import { laneOffset, URBAN_LIMIT } from './route';
import { hyp } from './fmath';
import { Decks } from './decks';

/** A/B switch: DECKS=0 keeps bridge decks on the street's level, as before 2026-12-10 (see decks.ts) */
const DECKS = (globalThis as any).process?.env?.DECKS !== '0';
export { URBAN_LIMIT };
/** bans: the turn bans, [fromRoad, viaNode, toRoad, only] (research/driving/plan/world-rules-build.md) */
/** lift: the heights of the raised roads' nodes, [node, decimetres, ...] (tools/build-map.mjs, "raised roads") */
export interface GraphSource { nodes: number[]; roads: number[]; bans?: number[]; lift?: number[] }

const enum Flag { Oneway = 1, Reverse = 2 }

/** A/B switch: TWIN_LANES=0 leaves a two-way street's lanes where moving one off an oncoming track put them (see twinLanes) */
const TWIN_LANES = (globalThis as any).process?.env?.TWIN_LANES !== '0';
/** A/B switch (on in the app): TIGHT_LANES=0: a lane moved off an oncoming track stays moved where the two lanes then lie
 *  closer than two cars pass at, as before 2026-12-16 (see markTramLanes) */
const TIGHT_LANES = (globalThis as any).process?.env?.TIGHT_LANES !== '0';
/** A/B switch for the audits: one-way tram streets keep their lane right (TRAM_LANES=0 turns it off) */
const TRAM_LANES = (globalThis as any).process?.env?.TRAM_LANES === '1'; // off: measured worse (more tram brushes, longer waits)

export class Streets {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** CSR adjacency: out-edges of node i are adj[off[i] .. off[i+1]) */
  readonly off: Int32Array;
  readonly adj: Int32Array;
  readonly cost: Float32Array;
  /** per out-edge: road index, for widths and lane rules */
  readonly edgeRoad: Int32Array;
  readonly roadWidth: Float32Array;
  readonly roadTwoWay: Uint8Array;
  readonly roadClass: Uint8Array;
  readonly roadName: Int32Array;
  /** 1 for a road in a tunnel (driven out of sight; no parked cars, nothing drawn) */
  readonly roadTunnel: Uint8Array;
  /** per road: 1 where the map flags a bridge (bit 4) */
  readonly roadBridge: Uint8Array;
  /** 1 for a raised road: a bridge, a ramp, a deck (flag 2048), driven on its own level (Route.on, Surface.isRoadOn) */
  readonly roadDeck: Uint8Array;
  /** per node: its height (m), 0 on the street; a raised road's nodes carry the deck's height there */
  readonly z: Float32Array;
  private decks_?: Decks;
  /** the raised roads as a level of their own (decks.ts), from the map's own layer: roadDeck, z */
  get decks() { return (this.decks_ ??= new Decks(this, this.roadDeck)); }
  /** per out-edge: 1 when it is part of a ring (a roundabout, or a one-way gyratory round a piazza) */
  readonly ringEdge: Uint8Array;
  /** 1 on a one-way edge that is one carriageway of a divided road: its twin, same name, runs the other way alongside */
  readonly twinEdge: Uint8Array;
  /** per road: the speed limit (m/s), URBAN_LIMIT where the map gives none */
  readonly roadLimit: Float32Array;
  /** per road: 0 open, 1 limited access (only to reach a place on it), 2 closed to cars */
  readonly roadAccess: Uint8Array;
  /** per road: 1 for a two-way road one lane wide, taken in turn */
  readonly roadOneLane: Uint8Array;
  /** per road: bus lanes, 1 on the right going the cars' way, 2 coming the other way (bits) */
  readonly roadBus: Uint8Array;
  /** per node: 1 where a trip may begin or end (an exit onto an open road) */
  readonly openNode: Uint8Array;
  /** per out-edge: its from-node */
  readonly edgeFrom: Int32Array;
  /** turn bans keyed fromRoad * count + via: the roads one may not turn onto, or the only ones one may */
  private bans = new Map<number, { only: number[]; no: number[] }>();
  /** undirected segment list for the drivable mask: a, b, road */
  readonly segA: Int32Array;
  readonly segB: Int32Array;
  readonly segRoad: Int32Array;
  readonly count: number;
  private grid = new Map<number, number[]>();
  private static CELL = 60;

  constructor(src: GraphSource) {
    const n = src.nodes.length / 2;
    this.count = n;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.x[i] = src.nodes[i * 2] / 10; this.y[i] = src.nodes[i * 2 + 1] / 10; }
    this.z = new Float32Array(n);
    const lift = src.lift ?? [];
    for (let i = 0; i + 1 < lift.length; i += 2) this.z[lift[i]] = lift[i + 1] / 10;

    const R = src.roads;
    const widths: number[] = [], twoWay: number[] = [], cls: number[] = [], names: number[] = [], round: number[] = [], tunnel: number[] = [], bridge: number[] = [], deck: number[] = [];
    const limit: number[] = [], access: number[] = [], oneLane: number[] = [], bus: number[] = [], ends: number[] = [];
    const edges: [number, number, number][] = [];
    const segs: number[] = [];
    let ri = 0;
    for (let i = 0; i < R.length; ri++) {
      const c = R[i], w = R[i + 1] / 10, f = R[i + 2], name = R[i + 3], k = R[i + 4];
      widths.push(w); cls.push(c); names.push(name); round.push(f & 8 ? 1 : 0); tunnel.push(f & 32 ? 1 : 0); bridge.push(f & 4 ? 1 : 0); deck.push(f & 2048 ? 1 : 0);
      twoWay.push(f & (Flag.Oneway | Flag.Reverse) ? 0 : 1);
      // the road rules (bits 6-10, limit in bits 16-23; see tools/build-map.mjs)
      const kmh = (f >> 16) & 255;
      limit.push(kmh ? Math.min(URBAN_LIMIT, kmh / 3.6) : URBAN_LIMIT);
      access.push(f & 128 ? 2 : f & 64 ? 1 : 0);
      oneLane.push(f & 256 ? 1 : 0);
      bus.push((f & 512 ? 1 : 0) | (f & 1024 ? 2 : 0));
      ends.push(R[i + 5], R[i + 4 + k]);
      for (let j = 0; j + 1 < k; j++) {
        const a = R[i + 5 + j], b = R[i + 6 + j];
        if (a === b) continue;
        segs.push(a, b, ri);
        if (!(f & Flag.Reverse)) edges.push([a, b, ri]);
        if (!(f & Flag.Oneway)) edges.push([b, a, ri]);
      }
      i += 5 + k;
    }
    this.roadWidth = Float32Array.from(widths);
    this.roadTwoWay = Uint8Array.from(twoWay);
    this.roadClass = Uint8Array.from(cls);
    this.roadName = Int32Array.from(names);
    this.roadTunnel = Uint8Array.from(tunnel);
    this.roadBridge = Uint8Array.from(bridge);
    this.roadDeck = Uint8Array.from(deck);
    this.segA = new Int32Array(segs.length / 3);
    this.segB = new Int32Array(segs.length / 3);
    this.segRoad = new Int32Array(segs.length / 3);
    for (let i = 0; i < segs.length / 3; i++) { this.segA[i] = segs[i * 3]; this.segB[i] = segs[i * 3 + 1]; this.segRoad[i] = segs[i * 3 + 2]; }

    this.roadLimit = Float32Array.from(limit);
    this.roadAccess = Uint8Array.from(access);
    this.roadOneLane = Uint8Array.from(oneLane);
    this.roadBus = Uint8Array.from(bus);

    // class preference: arterials are cheaper per metre, alleys dearer, like a real router
    // (and the road rules: slower streets cost more, by the square root of the limit; a street with limited access is
    // used only to reach a place on it, one closed to cars only where there is no other way, a one-lane road reluctantly)
    const classCost = [0.8, 0.85, 0.9, 0.95, 1.0, 1.35, 1.8];
    edges.sort((p, q) => p[0] - q[0]);
    this.off = new Int32Array(n + 1);
    this.adj = new Int32Array(edges.length);
    this.cost = new Float32Array(edges.length);
    this.edgeRoad = new Int32Array(edges.length);
    this.edgeFrom = new Int32Array(edges.length);
    for (let e = 0; e < edges.length; e++) {
      const [a, b, r] = edges[e];
      this.off[a + 1]++;
      this.adj[e] = b;
      this.edgeRoad[e] = r;
      this.edgeFrom[e] = a;
      let c = hyp(this.x[b] - this.x[a], this.y[b] - this.y[a]) * (classCost[cls[r]] ?? 1) * Math.sqrt(URBAN_LIMIT / limit[r]);
      if (access[r] === 1) c = c * 4 + 100;
      else if (access[r] === 2) c = c * 4 + 3000;
      if (oneLane[r]) c *= 1.6;
      this.cost[e] = c;
    }
    for (let i = 0; i < n; i++) this.off[i + 1] += this.off[i];
    this.openNode = new Uint8Array(n);
    for (let e = 0; e < edges.length; e++) if (!access[edges[e][2]]) this.openNode[edges[e][0]] = 1;
    // turn bans: only where the from-road really ends at the via node (a road through it has two ways in)
    const B = src.bans ?? [];
    for (let i = 0; i + 3 < B.length; i += 4) {
      const fr = B[i], v = B[i + 1], tr = B[i + 2], only = B[i + 3];
      if (ends[fr * 2] !== v && ends[fr * 2 + 1] !== v) continue;
      const key = fr * n + v;
      let b = this.bans.get(key);
      if (!b) this.bans.set(key, (b = { only: [], no: [] }));
      (only ? b.only : b.no).push(tr);
    }
    this.ringEdge = this.findRings(edges, round);
    this.twinEdge = this.findTwins(edges);
    // (the new world only: a map with the road rules; FORKS=0 leaves them out for the audits)
    if (B.length && (globalThis as any).process?.env?.FORKS !== '0') this.markForks(round);

    for (let i = 0; i < n; i++) {
      if (this.off[i + 1] === this.off[i]) continue; // nodes with no exits can't be route ends
      const key = this.key(this.x[i], this.y[i]);
      let cell = this.grid.get(key);
      if (!cell) this.grid.set(key, (cell = []));
      cell.push(i);
    }
  }

  /**
   * Rings: roundabouts (tagged), and gyratories, which Milan has round many piazzas (Cadorna, Repubblica...):
   * a short directed loop of one-way streets that all carry the same name. Found as strongly connected sets of
   * one-way edges per street name, under 1.5 km round. Edges come sorted by their from-node, like adj.
   */
  private findRings(edges: [number, number, number][], round: number[]) {
    const ring = new Uint8Array(edges.length);
    const groups = new Map<number, number[]>();
    edges.forEach(([, , r], e) => {
      if (round[r]) { ring[e] = 1; return; }
      if (this.roadTwoWay[r] || this.roadName[r] < 0) return;
      const g = groups.get(this.roadName[r]);
      if (g) g.push(e); else groups.set(this.roadName[r], [e]);
    });
    for (const list of groups.values()) {
      if (list.length < 3) continue;
      const out = new Map<number, number[]>();
      for (const e of list) { const a = edges[e][0]; const o = out.get(a); if (o) o.push(e); else out.set(a, [e]); }
      // Tarjan on the nodes of this street
      const index = new Map<number, number>(), low = new Map<number, number>(), on = new Set<number>(), st: number[] = [];
      const comp = new Map<number, number>();
      let idx = 0, nc = 0;
      const visit = (v: number) => {
        index.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v);
        for (const e of out.get(v) ?? []) {
          const w = edges[e][1];
          if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
          else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
        }
        if (low.get(v) === index.get(v)) { let w: number; do { w = st.pop()!; on.delete(w); comp.set(w, nc); } while (w !== v); nc++; }
      };
      for (const v of out.keys()) if (!index.has(v)) visit(v);
      const size = new Map<number, number>(), len = new Map<number, number>();
      for (const c of comp.values()) size.set(c, (size.get(c) ?? 0) + 1);
      for (const e of list) {
        const [a, b] = edges[e];
        if (comp.get(a) !== undefined && comp.get(a) === comp.get(b)) len.set(comp.get(a)!, (len.get(comp.get(a)!) ?? 0) + hyp(this.x[b] - this.x[a], this.y[b] - this.y[a]));
      }
      // compact loops only (a piazza, not a boulevard's two carriageways)
      const box = new Map<number, number[]>();
      for (const [v, c] of comp) {
        const bb = box.get(c) ?? [Infinity, Infinity, -Infinity, -Infinity];
        bb[0] = Math.min(bb[0], this.x[v]); bb[1] = Math.min(bb[1], this.y[v]); bb[2] = Math.max(bb[2], this.x[v]); bb[3] = Math.max(bb[3], this.y[v]);
        box.set(c, bb);
      }
      for (const e of list) {
        const [a, b] = edges[e];
        const c = comp.get(a);
        if (c === undefined || c !== comp.get(b) || size.get(c)! < 3 || (len.get(c) ?? 0) > 1500) continue;
        const bb = box.get(c)!;
        if (Math.max(bb[2] - bb[0], bb[3] - bb[1]) > 420) continue;
        ring[e] = 1;
      }
    }
    return ring;
  }

  /**
   * Divided roads: two one-way carriageways of the same street, a few metres apart, running opposite ways. Where
   * OSM joins both to the same node (Piazzale Cadorna), centre-line driving would send their cars head-on through
   * that node; these edges keep right like half of a two-way street instead.
   */
  private findTwins(edges: [number, number, number][]) {
    const twin = new Uint8Array(edges.length);
    const CELL = 20, grid = new Map<number, number[]>();
    const key = (x: number, y: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
    const oneWay = (r: number) => !this.roadTwoWay[r] && this.roadName[r] >= 0;
    edges.forEach(([a, b, r], e) => {
      if (!oneWay(r)) return;
      const l = hyp(this.x[b] - this.x[a], this.y[b] - this.y[a]);
      for (let d = 0; d <= l; d += 8) {
        const t = l ? d / l : 0, k = key(this.x[a] + (this.x[b] - this.x[a]) * t, this.y[a] + (this.y[b] - this.y[a]) * t);
        const list = grid.get(k) ?? []; if (!list.length) grid.set(k, list);
        if (list[list.length - 1] !== e) list.push(e);
      }
    });
    edges.forEach(([a, b, r], e) => {
      if (!oneWay(r)) return;
      const ux = this.x[b] - this.x[a], uy = this.y[b] - this.y[a], l = hyp(ux, uy);
      if (l < 1) return;
      const mx = (this.x[a] + this.x[b]) / 2, my = (this.y[a] + this.y[b]) / 2;
      const cx = Math.floor(mx / CELL), cy = Math.floor(my / CELL);
      for (let gx = cx - 1; gx <= cx + 1 && !twin[e]; gx++) for (let gy = cy - 1; gy <= cy + 1 && !twin[e]; gy++) {
        for (const f of grid.get((gx + 5000) * 10000 + gy + 5000) ?? []) {
          const [c, d, q] = edges[f];
          if (f === e || this.roadName[q] !== this.roadName[r]) continue;
          const vx = this.x[d] - this.x[c], vy = this.y[d] - this.y[c], m = hyp(vx, vy);
          if (m < 1 || (ux * vx + uy * vy) / (l * m) > -0.8) continue;
          const t = Math.max(0, Math.min(1, ((mx - this.x[c]) * vx + (my - this.y[c]) * vy) / (m * m)));
          const dist = hyp(this.x[c] + vx * t - mx, this.y[c] + vy * t - my);
          if (dist > 1.5 && dist < 16) { twin[e] = 1; break; }
        }
      }
    });
    return twin;
  }

  /**
   * (the road rules map) Forks: a two-way street that splits at one node into two one-way carriageways, one going on
   * and one coming back, as Via Filippo Turati does into Piazza della Repubblica. On their centre lines the car
   * coming back and the car going on both aimed at the node, and met nose to nose there (19 of a network's 47 jams
   * were at two such spots); the carriageways' segments at the fork keep right like a divided road's (twinEdge).
   * Tagged roundabouts are left alone; a gyratory's corner counts (the Turati fork is one), told by its shape: the two
   * carriageways leave the node close together, where a ring passing through runs on the other way.
   * Only carriageways 7 m wide or more (Turati's are 7.2 m): on a narrower one, keeping right put the car within a hand
   * of the kerb, and the network's car hit it again and again (the 4.5 m loop under Torre UniCredit, Via Sassetti).
   */
  forks = 0;
  private markForks(round: number[]) {
    const n = this.count;
    const inE: number[][] = Array.from({ length: n }, () => []);
    for (let e = 0; e < this.adj.length; e++) inE[this.adj[e]].push(e);
    const unit = (a: number, b: number) => { const dx = this.x[b] - this.x[a], dy = this.y[b] - this.y[a], l = hyp(dx, dy) || 1; return [dx / l, dy / l]; };
    for (let v = 0; v < n; v++) {
      const twoWay: number[] = [], out1: number[] = [], in1: number[] = [];
      for (let e = this.off[v]; e < this.off[v + 1]; e++) {
        const r = this.edgeRoad[e];
        if (round[r]) continue;
        if (this.roadTwoWay[r]) twoWay.push(this.adj[e]); else if (this.roadWidth[r] >= FORK_MIN_W) out1.push(e);
      }
      for (const e of inE[v]) if (!round[this.edgeRoad[e]] && !this.roadTwoWay[this.edgeRoad[e]] && this.roadWidth[this.edgeRoad[e]] >= FORK_MIN_W) in1.push(e);
      if (twoWay.length !== 1 || !out1.length || !in1.length) continue;
      const [tx, ty] = unit(v, twoWay[0]);
      for (const eo of out1) for (const ei of in1) {
        const w = this.adj[eo], u = this.edgeFrom[ei];
        if (w === u) continue;
        const [ox, oy] = unit(v, w), [ix, iy] = unit(v, u);
        // both carriageways leave the node on the far side from the two-way street, and close together
        if (ox * tx + oy * ty > -0.5 || ix * tx + iy * ty > -0.5 || ox * ix + oy * iy < 0.34) continue;
        if (!this.twinEdge[eo] || !this.twinEdge[ei]) this.forks++;
        this.twinEdge[eo] = 1; this.twinEdge[ei] = 1;
      }
    }
  }

  /** 1 when a → b is a carriageway of a divided road (see findTwins) */
  isTwin(a: number, b: number) {
    for (let e = this.off[a]; e < this.off[a + 1]; e++) if (this.adj[e] === b) return this.twinEdge[e];
    return 0;
  }

  /** 1 on a one-way edge that carries tram tracks (see markTramEdges) */
  tramEdge = new Uint8Array(0);

  /**
   * One-way streets that carry tram tracks: in Milan the cars there drive on the track that runs their way and the
   * other track is the oncoming trams'. A car lane in the middle of the street stood within a tram's width of both
   * tracks, and trams either way stopped for every car on it, for good.
   */
  markTramEdges(lines: number[][]) {
    this.tramEdge = new Uint8Array(this.adj.length);
    const CELL = 10, grid = new Map<number, number[]>();
    const key = (x: number, y: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
    lines.forEach((p, li) => {
      for (let k = 0; k + 3 < p.length; k += 2) {
        const kk = key((p[k] + p[k + 2]) / 2, (p[k + 1] + p[k + 3]) / 2);
        let list = grid.get(kk); if (!list) grid.set(kk, (list = []));
        list.push(li, k);
      }
    });
    for (let a = 0; a < this.count; a++) for (let e = this.off[a]; e < this.off[a + 1]; e++) {
      const r = this.edgeRoad[e];
      if (this.roadTwoWay[r]) continue;
      const b = this.adj[e], ux = this.x[b] - this.x[a], uy = this.y[b] - this.y[a], l = hyp(ux, uy);
      if (l < 4) continue;
      let hits = 0, tries = 0;
      for (const t of [0.25, 0.5, 0.75]) {
        const px = this.x[a] + ux * t, py = this.y[a] + uy * t; tries++;
        let found = false;
        const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
        for (let gx = cx - 1; gx <= cx + 1 && !found; gx++) for (let gy = cy - 1; gy <= cy + 1 && !found; gy++) {
          const list = grid.get((gx + 5000) * 10000 + gy + 5000);
          if (!list) continue;
          for (let n = 0; n < list.length && !found; n += 2) {
            const p = lines[list[n]], k = list[n + 1];
            const vx = p[k + 2] - p[k], vy = p[k + 3] - p[k + 1], m = hyp(vx, vy);
            if (m < 0.5 || Math.abs((ux * vx + uy * vy) / (l * m)) < 0.9) continue;
            const tt = Math.max(0, Math.min(1, ((px - p[k]) * vx + (py - p[k + 1]) * vy) / (m * m)));
            if (hyp(p[k] + vx * tt - px, p[k + 1] + vy * tt - py) < this.roadWidth[r] / 2 + 0.5) found = true;
          }
        }
        if (found) hits++;
      }
      if (hits >= 2) this.tramEdge[e] = 1;
    }
  }

  /** 1 when the one-way a → b keeps its lane right like half of a two-way street (divided road, or tram tracks) */
  keepsRight(a: number, b: number) {
    for (let e = this.off[a]; e < this.off[a + 1]; e++) if (this.adj[e] === b) return this.twinEdge[e] || (TRAM_LANES ? this.tramEdge[e] ?? 0 : 0);
    return 0;
  }

  /** 1 when the directed street a → b is part of a ring */
  isRing(a: number, b: number) {
    for (let e = this.off[a]; e < this.off[a + 1]; e++) if (this.adj[e] === b) return this.ringEdge[e];
    return 0;
  }

  private key(x: number, y: number) {
    return (Math.floor(x / Streets.CELL) + 1000) * 4096 + (Math.floor(y / Streets.CELL) + 1000);
  }

  private through?: Uint8Array;
  /**
   * 1 where a car can arrive and drive on forever without a U-turn: every street into the node belongs to
   * the largest strongly connected set of directed streets when turning straight back is forbidden
   * (Tarjan on the edge graph), and one street out of it is open to cars. Excludes cul-de-sacs and the stubs that
   * only lead into them, and the ways closed to cars.
   */
  private throughNodes() {
    if (this.through) return this.through;
    const E = this.adj.length;
    const from = new Int32Array(E);
    for (let u = 0; u < this.count; u++) for (let e = this.off[u]; e < this.off[u + 1]; e++) from[e] = u;
    const index = new Int32Array(E).fill(-1), low = new Int32Array(E), it = new Int32Array(E), comp = new Int32Array(E).fill(-1);
    const onStack = new Uint8Array(E);
    const stack: number[] = [], work: number[] = [];
    let idx = 0, nComp = 0;
    const open = (f: number) => { index[f] = low[f] = idx++; stack.push(f); onStack[f] = 1; it[f] = this.off[this.adj[f]]; work.push(f); };
    for (let s0 = 0; s0 < E; s0++) {
      if (index[s0] >= 0) continue;
      open(s0);
      while (work.length) {
        const e = work[work.length - 1];
        const end = this.off[this.adj[e] + 1];
        let pushed = false;
        while (it[e] < end) {
          const f = it[e]++;
          if (this.adj[f] === from[e]) continue; // straight back: not allowed
          if (index[f] < 0) { open(f); pushed = true; break; }
          if (onStack[f]) low[e] = Math.min(low[e], index[f]);
        }
        if (pushed) continue;
        if (low[e] === index[e]) {
          let f: number;
          do { f = stack.pop()!; onStack[f] = 0; comp[f] = nComp; } while (f !== e);
          nComp++;
        }
        work.pop();
        if (work.length) { const p = work[work.length - 1]; low[p] = Math.min(low[p], low[e]); }
      }
    }
    const size = new Int32Array(nComp);
    for (let e = 0; e < E; e++) size[comp[e]]++;
    let big = 0;
    for (let c = 1; c < nComp; c++) if (size[c] > size[big]) big = c;
    this.through = new Uint8Array(this.count);
    const bad = new Uint8Array(this.count), seen = new Uint8Array(this.count);
    for (let e = 0; e < E; e++) { const n = this.adj[e]; seen[n] = 1; if (comp[e] !== big) bad[n] = 1; }
    // (and on a street open to cars: a node only on ways closed to them, as the map closes a lane too narrow for a car,
    // is no place to send one)
    const forCars = new Uint8Array(this.count);
    for (let e = 0; e < E; e++) if (this.roadAccess[this.edgeRoad[e]] < 2) forCars[this.edgeFrom[e]] = 1;
    for (let n = 0; n < this.count; n++) this.through[n] = seen[n] && !bad[n] && forCars[n] ? 1 : 0;
    return this.through;
  }

  /** Nearest routable node; with `through`, only nodes a car can arrive at and leave without a U-turn. */
  nearest(x: number, y: number, maxDist = 250, through = false): number {
    const ok = through ? this.throughNodes() : null;
    let best = -1, bd = maxDist * maxDist;
    const r = Math.ceil(maxDist / Streets.CELL);
    const cx = Math.floor(x / Streets.CELL), cy = Math.floor(y / Streets.CELL);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const cell = this.grid.get((cx + i + 1000) * 4096 + (cy + j + 1000));
      if (!cell) continue;
      for (const n of cell) {
        if (ok && !ok[n]) continue;
        const d = (this.x[n] - x) ** 2 + (this.y[n] - y) ** 2;
        if (d < bd) { bd = d; best = n; }
      }
    }
    return best;
  }

  /** per directed edge: where its car lane runs (offset right of the centre line, m), moved off a track whose trams
   *  come the other way; NaN = the usual lane (see markTramLanes) */
  tramLane = new Float32Array(0);

  /**
   * Car lanes off the oncoming trams' track. Where a tram runs against the traffic (the contraflow tracks of Via
   * Torino, Corso di Porta Ticinese, Via Meravigli; a line both ways on one track), the map put the car lane on that
   * track in 249 pieces of street: a tram and a car met nose to nose, the tram can't swerve, the network's car
   * doesn't, and both stood (Foro Buonaparte, Piazza Lega Lombarda). There the lane moves to 2.2 m from the track's
   * centre, as far as the street allows (1.1 m off its edge). `lines` and `way` as Trams.tracks() gives them.
   */
  markTramLanes(lines: { x: ArrayLike<number>; y: ArrayLike<number> }[], way: ArrayLike<number>) {
    this.tramLane = new Float32Array(this.adj.length).fill(NaN);
    const CELL = 10, grid = new Map<number, number[]>();
    // (kept: the trips and the road rules ask where the tracks run, see trackNear)
    this.trackLines = lines; this.trackGrid = grid;
    const key = (x: number, y: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
    lines.forEach((l, li) => {
      for (let k = 0; k + 1 < l.x.length; k++) {
        const len = hyp(l.x[k + 1] - l.x[k], l.y[k + 1] - l.y[k]);
        for (let d = 0; d <= len; d += 4) {
          const t = len ? d / len : 0, kk = key(l.x[k] + (l.x[k + 1] - l.x[k]) * t, l.y[k] + (l.y[k + 1] - l.y[k]) * t);
          let g = grid.get(kk); if (!g) grid.set(kk, (g = []));
          if (g[g.length - 2] !== li || g[g.length - 1] !== k) g.push(li, k);
        }
      }
    });
    const SEP = 2.2;
    // (where each edge's oncoming track lies, offset right of its centre line, for the twin lanes below)
    const trackOf = new Float32Array(this.adj.length).fill(NaN);
    for (let a = 0; a < this.count; a++) for (let e = this.off[a]; e < this.off[a + 1]; e++) {
      const b = this.adj[e], r = this.edgeRoad[e], W = this.roadWidth[r];
      const ux = this.x[b] - this.x[a], uy = this.y[b] - this.y[a], l = hyp(ux, uy);
      if (l < 4) continue;
      const hx = ux / l, hy = uy / l, nx = -hy, ny = hx; // right normal (y south)
      const lane = laneOffset(W, this.roadTwoWay[r] || this.keepsRight(a, b));
      let hits = 0, sum = 0;
      for (const t of [0.25, 0.5, 0.75]) {
        const cx0 = this.x[a] + ux * t, cy0 = this.y[a] + uy * t, px = cx0 + nx * lane, py = cy0 + ny * lane;
        let best = SEP, lat = 0;
        const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const g = grid.get((gx + 5000) * 10000 + gy + 5000);
          if (!g) continue;
          for (let n = 0; n < g.length; n += 2) {
            const L = lines[g[n]], k = g[n + 1];
            const vx = L.x[k + 1] - L.x[k], vy = L.y[k + 1] - L.y[k], m = hyp(vx, vy);
            if (m < 0.5) continue;
            const cos = (vx * hx + vy * hy) / m;
            if (Math.abs(cos) < 0.9) continue;
            const wy = way[g[n]];
            if (wy !== 0 && wy * Math.sign(cos) > 0) continue; // trams that go my way
            const tt = Math.max(0, Math.min(1, ((px - L.x[k]) * vx + (py - L.y[k]) * vy) / (m * m)));
            const qx = L.x[k] + vx * tt, qy = L.y[k] + vy * tt;
            if (Math.abs((qx - px) * hx + (qy - py) * hy) > 1) continue;
            const d = Math.abs((qx - px) * nx + (qy - py) * ny);
            if (d < best) { best = d; lat = (qx - cx0) * nx + (qy - cy0) * ny; }
          }
        }
        if (best < SEP) { hits++; sum += lat; }
      }
      if (hits < 2) continue;
      const track = sum / hits, room = W / 2 - 1.1;
      // to the side of the track the lane is on (on it: the side with more street)
      const side = lane > track + 0.05 ? 1 : lane < track - 0.05 ? -1 : track <= 0 ? 1 : -1;
      const want = Math.max(-room, Math.min(room, track + side * SEP));
      if (Math.abs(want - track) > Math.abs(lane - track) + 0.3) { this.tramLane[e] = want; trackOf[e] = track; }
    }
    if (TWIN_LANES) this.twinLanes(trackOf);
    // ... and where the two lanes stay closer than two cars pass at (2.6 m, centre to centre: the street has no room for
    // both beside the track), the lanes are put back where the street lays them, on the track: in 6 m of Largo Paolo
    // D'Ancona the moved lane swung 1.7 m over and 2.2 m back to lie 2.05 m from the other one, cars coming at each
    // other met nose to nose in the swing, and a tram coming along the track it crossed met them there (three such
    // pieces in the map: Largo Paolo D'Ancona, Largo Quinto Alpini, Piazza Duca d'Aosta). On the track, a car makes way
    // for a tram facing it as anywhere a lane runs on one
    if (TIGHT_LANES) {
      for (let a = 0; a < this.count; a++) for (let e = this.off[a]; e < this.off[a + 1]; e++) {
        const b = this.adj[e];
        let f = -1;
        for (let q = this.off[b]; q < this.off[b + 1]; q++) if (this.adj[q] === a) f = q;
        if (f < 0 || (Number.isNaN(this.tramLane[e]) && Number.isNaN(this.tramLane[f]))) continue;
        const r = this.edgeRoad[e], W = this.roadWidth[r];
        const lane = (x: number, p: number, q: number) => (Number.isNaN(this.tramLane[x]) ? laneOffset(W, this.roadTwoWay[r] || this.keepsRight(p, q)) : this.tramLane[x]);
        if (this.roadTwoWay[r] && lane(e, a, b) + lane(f, b, a) < 2.6) { this.tramLane[e] = NaN; this.tramLane[f] = NaN; }
      }
    }
  }

  /**
   * The two lanes of a two-way street, one of them moved off an oncoming track, kept a car's width apart: in a 6.5 m
   * piece of Largo Paolo D'Ancona the lane moved off the track came to 1.5 m from the oncoming lane, every car met the
   * next coming the other way nose to nose, and with the trams waiting on them the square stood in knots for minutes
   * (tools/audit/junction-watch.ts). The other lane moves out to its kerb edge first, then the moved one back towards
   * its track, never closer than a tram's half width and a car's (2.13 m); where the street has no room for both,
   * they stay.
   */
  private twinLanes(trackOf: Float32Array) {
    const NEED = 2.05, CLEAR = 2.13;
    for (let a = 0; a < this.count; a++) for (let e = this.off[a]; e < this.off[a + 1]; e++) {
      const b = this.adj[e];
      if (b < a) continue;
      let f = -1;
      for (let q = this.off[b]; q < this.off[b + 1]; q++) if (this.adj[q] === a) f = q;
      if (f < 0 || (Number.isNaN(this.tramLane[e]) && Number.isNaN(this.tramLane[f]))) continue;
      const r = this.edgeRoad[e], W = this.roadWidth[r], room = W / 2 - 1.1;
      const laneOf = (x: number, p: number, q: number) => (Number.isNaN(this.tramLane[x]) ? laneOffset(W, this.roadTwoWay[r] || this.keepsRight(p, q)) : this.tramLane[x]);
      // (in e's frame: e's lane at P, f's at Q; each edge's track there at T, T2)
      let P = laneOf(e, a, b), Q = -laneOf(f, b, a);
      if (P - Q >= NEED || P < Q) continue;
      const T = trackOf[e], T2 = Number.isNaN(trackOf[f]) ? NaN : -trackOf[f];
      const okP = (x: number) => Math.abs(x) <= room + 1e-6 && (Number.isNaN(T) || Math.abs(x - T) >= CLEAR);
      const okQ = (x: number) => Math.abs(x) <= room + 1e-6 && (Number.isNaN(T2) || Math.abs(x - T2) >= CLEAR);
      const moveP = () => { let p = Math.min(room, Q + NEED); while (p > P && !okP(p)) p -= 0.05; if (p > P && okP(p)) P = p; };
      const moveQ = () => { let q = Math.max(-room, P - NEED); while (q < Q && !okQ(q)) q += 0.05; if (q < Q && okQ(q)) Q = q; };
      // (the lane with no track beside it first)
      if (Number.isNaN(T)) { moveP(); if (P - Q < NEED) moveQ(); } else { moveQ(); if (P - Q < NEED) moveP(); }
      if (P - Q < NEED - 0.02) continue;
      this.tramLane[e] = P; this.tramLane[f] = -Q;
    }
  }

  /** the tram tracks (as markTramLanes was given them) in 10 m cells of (line, piece) pairs; none until then */
  private trackLines: { x: ArrayLike<number>; y: ArrayLike<number> }[] = [];
  private trackGrid: Map<number, number[]> | null = null;

  /** The heading (rad) of the tram track nearest (x, y) within r m of its centre line, or NaN (no track, or no tracks
   *  marked: markTramLanes). A car's centre within 2.1 m of it stands in a 2.4 m tram's way. */
  trackNear(x: number, y: number, r = 2.1) {
    const g = this.trackGrid;
    if (!g) return NaN;
    let best = r, h = NaN;
    const cx = Math.floor(x / 10), cy = Math.floor(y / 10), reach = Math.ceil(r / 10);
    for (let gx = cx - reach; gx <= cx + reach; gx++) for (let gy = cy - reach; gy <= cy + reach; gy++) {
      const c = g.get((gx + 5000) * 10000 + gy + 5000);
      if (!c) continue;
      for (let n = 0; n < c.length; n += 2) {
        const L = this.trackLines[c[n]], k = c[n + 1];
        const vx = L.x[k + 1] - L.x[k], vy = L.y[k + 1] - L.y[k], m2 = vx * vx + vy * vy;
        if (m2 < 1e-4) continue;
        const t = Math.max(0, Math.min(1, ((x - L.x[k]) * vx + (y - L.y[k]) * vy) / m2));
        const d = hyp(L.x[k] + vx * t - x, L.y[k] + vy * t - y);
        if (d < best) { best = d; h = Math.atan2(vy, vx); }
      }
    }
    return h;
  }

  /** per node: how far its junction's box reaches from it (m; 0 where fewer than three streets meet), see boxReach */
  private reach: Float32Array | null = null;
  /**
   * How far the box of the junction at node j reaches from it (m), from the streets alone: along each street in, the
   * half width of every other street across it (wider the more skewed it crosses) and 3 m more, at most the street
   * piece's length and 14 m; 0 where fewer than three streets meet. (Within 0.5 m of the reach measured on the
   * asphalt, Signals.boxRadius, at 93% of the junctions, and further out at most of the rest.)
   */
  boxReach(j: number) {
    if (!this.reach) {
      const nb: number[][] = Array.from({ length: this.count }, () => []);
      for (let i = 0; i < this.segA.length; i++) {
        const a = this.segA[i], b = this.segB[i];
        if (a === b) continue;
        if (!nb[a].includes(b)) nb[a].push(b);
        if (!nb[b].includes(a)) nb[b].push(a);
      }
      this.reach = new Float32Array(this.count);
      for (let v = 0; v < this.count; v++) {
        if (nb[v].length < 3) continue;
        let R = 3;
        for (const m of nb[v]) {
          const am = Math.atan2(this.y[m] - this.y[v], this.x[m] - this.x[v]);
          let t = 0;
          for (const o of nb[v]) {
            if (o === m) continue;
            const ro = this.roadBetween(o, v);
            if (ro < 0) continue;
            const sn = Math.max(0.35, Math.abs(Math.sin(Math.atan2(this.y[o] - this.y[v], this.x[o] - this.x[v]) - am)));
            t = Math.max(t, this.roadWidth[ro] / 2 / sn);
          }
          R = Math.max(R, Math.min(hyp(this.x[m] - this.x[v], this.y[m] - this.y[v]) - 0.3, t + 3));
        }
        this.reach[v] = Math.min(14, R);
      }
    }
    return this.reach[j];
  }

  /** The car lane of a → b (offset right of the centre line, m) where it is moved off an oncoming track, or NaN. */
  tramLaneOf(a: number, b: number) {
    if (!this.tramLane.length) return NaN;
    for (let e = this.off[a]; e < this.off[a + 1]; e++) if (this.adj[e] === b) return this.tramLane[e];
    return NaN;
  }

  /** per node: 1 where a tunnel road meets a road in the open (a tunnel's mouth) */
  private portal?: Uint8Array;
  /**
   * The level a car on route r at arc length s (at x, y) is on: 1 on a tunnel road, 0 on any other, 2 (both) within
   * 30 m of a tunnel's mouth, where the cars going in and the cars still on the ramp follow each other.
   */
  levelAt(r: import('./route').Route, s: number, x: number, y: number): number {
    if (!this.portal) {
      const n = this.x.length, tun = new Uint8Array(n), open = new Uint8Array(n);
      for (let a = 0; a < n; a++) for (let e = this.off[a]; e < this.off[a + 1]; e++) {
        const b = this.adj[e];
        if (this.roadTunnel[this.edgeRoad[e]]) tun[a] = tun[b] = 1; else open[a] = open[b] = 1;
      }
      this.portal = new Uint8Array(n);
      for (let a = 0; a < n; a++) this.portal[a] = tun[a] & open[a];
    }
    const N = r.nodes.length;
    if (N < 2) return 0;
    // the route's piece the car is on: the last node at or before s
    let lo = 0, hi = N - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (r.s[r.nodeSample[m]] <= s) lo = m; else hi = m - 1; }
    const k = Math.min(lo, N - 2), a = r.nodes[k], b = r.nodes[k + 1];
    if (this.nearPortal(a, x, y) || this.nearPortal(b, x, y)) return 2;
    const rd = this.roadBetween(a, b);
    if (rd >= 0 && this.roadTunnel[rd]) return 1;
    // (on a raised road: the deck, or both where it is low; decks.ts, from the map's heights)
    const d = DECKS ? this.decks.onRoad(rd, a, b, x, y) : -1;
    return d >= 0 ? d : 0;
  }

  /** The level of something off the road graph (a parked car, a tram) at (x, y): a deck's or the street's. */
  pointLevel(x: number, y: number) { return DECKS ? this.decks.pointLevel(x, y) : 0; }

  /** (levelAt) node v is a tunnel mouth within 30 m of (x, y) */
  private nearPortal(v: number, x: number, y: number) { return this.portal![v] === 1 && hyp(this.x[v] - x, this.y[v] - y) < 30; }

  /** Road (index) joining two consecutive route nodes, preferring the directed edge. */
  roadBetween(a: number, b: number): number {
    for (let e = this.off[a]; e < this.off[a + 1]; e++) if (this.adj[e] === b) return this.edgeRoad[e];
    for (let e = this.off[b]; e < this.off[b + 1]; e++) if (this.adj[e] === a) return this.edgeRoad[e];
    return -1;
  }

  /** May a car on road rIn turn at node v onto road rOut? (the turn bans; rIn < 0: no road in) */
  turnAllowed(rIn: number, v: number, rOut: number) {
    if (rIn < 0 || !this.bans.size) return true;
    const b = this.bans.get(rIn * this.count + v);
    if (!b) return true;
    if (b.only.length && !b.only.includes(rOut)) return false;
    return !b.no.includes(rOut);
  }

  // reusable A* buffers (per directed edge)
  private g?: Float64Array;
  private from?: Int32Array;
  private stamp?: Uint32Array;
  private closed?: Uint32Array;
  private gen = 0;
  /** edges the last search took from its queue (a measure of its cost) */
  lastExpanded = 0;

  /**
   * A* over the directed edges, so that turns can be banned (the turn bans: a turn from one road onto another at a
   * node). `noFirst` is the node the car comes from: no U-turn back to it on departure, and its turn bans hold at the
   * start; `turnWeight` scales the cost of turning (higher = detours around the block rather than sharp turns).
   * `avoid`: nodes that cost 300 m more to pass through (World.plan: where a bend came out too tight to drive).
   * A route never turns straight back the way it came (as before, when no node was ever visited twice).
   */
  route(start: number, goal: number, noFirst = -1, turnWeight = 1, avoid: Set<number> | null = null, maxExpand = Infinity): number[] | null {
    this.lastExpanded = 0;
    if (start === goal) return [start];
    const E = this.adj.length;
    if (!this.g) { this.g = new Float64Array(E); this.from = new Int32Array(E); this.stamp = new Uint32Array(E); this.closed = new Uint32Array(E); }
    const g = this.g!, from = this.from!, stamp = this.stamp!, closed = this.closed!;
    const gen = ++this.gen;
    const gx = this.x[goal], gy = this.y[goal];
    const h = (i: number) => hyp(this.x[i] - gx, this.y[i] - gy) * 0.8;
    // binary heap of [f, node]
    const heapF: number[] = [], heapN: number[] = [];
    const push = (f: number, v: number) => {
      let i = heapF.length;
      heapF.push(f); heapN.push(v);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapF[i] = heapF[p]; heapN[i] = heapN[p]; i = p;
      }
      heapF[i] = f; heapN[i] = v;
    };
    const pop = () => {
      const v = heapN[0];
      const lf = heapF.pop()!, ln = heapN.pop()!;
      if (heapF.length) {
        let i = 0;
        const len = heapF.length;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i, mf = lf;
          if (l < len && heapF[l] < mf) { m = l; mf = heapF[l]; }
          if (r < len && heapF[r] < mf) { m = r; mf = heapF[r]; }
          if (m === i) break;
          heapF[i] = heapF[m]; heapN[i] = heapN[m]; i = m;
        }
        heapF[i] = lf; heapN[i] = ln;
      }
      return v;
    };
    const relax = (f: number, ng: number, via: number) => {
      if (closed[f] === gen) return;
      if (stamp[f] !== gen || ng < g[f]) { stamp[f] = gen; g[f] = ng; from[f] = via; push(ng + h(this.adj[f]), f); }
    };
    // departure: every way out of the start, but back to where the car came from, or a turn banned from its road
    const rIn0 = noFirst >= 0 ? this.roadBetween(noFirst, start) : -1;
    for (let f = this.off[start]; f < this.off[start + 1]; f++) {
      const v = this.adj[f];
      if (v === noFirst || !this.turnAllowed(rIn0, start, this.edgeRoad[f])) continue;
      let ng = this.cost[f];
      if (avoid && v !== goal && avoid.has(v)) ng += AVOID;
      if (noFirst >= 0) ng += turnWeight * turnCost(this.x[noFirst], this.y[noFirst], this.x[start], this.y[start], this.x[v], this.y[v]);
      relax(f, ng, -1);
    }
    let expanded = 0;
    while (heapF.length) {
      const e = pop();
      if (closed[e] === gen) continue;
      closed[e] = gen;
      // (a search may be given a ceiling: past it, no plan; the caller tries another goal)
      if (++expanded > maxExpand) { this.lastExpanded = expanded; return null; }
      const u = this.edgeFrom[e], v = this.adj[e];
      if (v === goal) {
        this.lastExpanded = expanded;
        const path: number[] = [v];
        for (let k = e; k !== -1; k = from[k]) path.push(this.edgeFrom[k]);
        return path.reverse();
      }
      // incoming direction over the last ~8 m (short OSM stubs would hide a U-turn from a one-hop view)
      let px = this.x[u], py = this.y[u];
      for (let k = from[e], hops = 0; hops < 2 && hyp(this.x[v] - px, this.y[v] - py) < 8; hops++) {
        if (k >= 0) { px = this.x[this.edgeFrom[k]]; py = this.y[this.edgeFrom[k]]; k = from[k]; }
        else { if (noFirst >= 0) { px = this.x[noFirst]; py = this.y[noFirst]; } break; }
      }
      const rIn = this.edgeRoad[e];
      for (let f = this.off[v]; f < this.off[v + 1]; f++) {
        const w = this.adj[f];
        if (w === u || closed[f] === gen || !this.turnAllowed(rIn, v, this.edgeRoad[f])) continue;
        let ng = g[e] + this.cost[f];
        // (avoid: junctions where a plan needed a bend no car can turn; going round is worth up to 300 m)
        if (avoid && w !== goal && avoid.has(w)) ng += AVOID;
        ng += turnWeight * turnCost(px, py, this.x[v], this.y[v], this.x[w], this.y[w]);
        relax(f, ng, e);
      }
    }
    this.lastExpanded = expanded;
    return null;
  }
}

/**
 * Extra cost (metres) for turning at b when arriving from a and leaving to c: real turns cost a
 * little (routes prefer to keep going), sharp turns a lot, hairpins almost always lose.
 */
/** the narrowest carriageway a fork keeps right on (m): see Streets.markForks */
const FORK_MIN_W = 7;
const AVOID = Number((globalThis as any).process?.env?.AVOID ?? 300);
function turnCost(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  const ix = bx - ax, iy = by - ay, ox = cx - bx, oy = cy - by;
  const l = hyp(ix, iy) * hyp(ox, oy);
  if (l < 1e-9) return 0;
  const c = (ix * ox + iy * oy) / l;
  return c < -0.71 ? 400 : c < -0.17 ? 60 : c < 0.5 ? 6 : 0;
}
