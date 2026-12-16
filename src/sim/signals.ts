// Traffic signals and stop signs, placed where OpenStreetMap maps them.
// Signal nodes near the same junction share a controller with two phase groups (roughly the two crossing
// directions). Since 2026-11-29 the controllers work like the actuated lights going in across Milan, with detectors
// at the stop lines (see Signals.update): green runs on while cars keep arriving and switches when the cross street
// has someone waiting; amber 4 s, all-red 2 s; trams coming up get their green early or held; a crossing light on one
// street stays green for the cars until someone on foot presses the button. SIG_FIXED=1: the old fixed timing.
import type { Streets } from './streets';
import type { Route } from './route';
import { measureMouth, neighbours, canDrive, type Mouth, type Raster } from '../city/streetRules';
import { hyp } from './fmath';

export const enum Light { Green, Amber, Red }
export const enum StopKind { Signal, StopSign }

export interface RouteStop {
  /** arc length of the stop line along the route */
  s: number;
  kind: StopKind;
  ctrl: number;
  group: number;
  node: number;
}

const SENV = (globalThis as any).process?.env ?? {};
/** A/B switches for the audits: SIG_GREEN (s of green per group), SIG_PED (s of red per cycle at a light that
 *  governs one street only, a crossing light; 0 = it alternates like a junction) */
const GREEN = Number(SENV.SIG_GREEN ?? 13), CLEAR = 1.5;
const PED = Number(SENV.SIG_PED ?? 0);
/** ONE_SQUARE=0: a route that leaves a controller's junction and comes back into it (a square with lights at both
 *  ends) gets a second stop line, as it used to (see stopsFor) */
const ONE_SQUARE = SENV.ONE_SQUARE !== '0';
const TRAM_EARLY_ALWAYS = SENV.TRAM_EARLY_ALWAYS === '1';
/** TRACK_LINE=0: a signal's stop line stays where the junction puts it, also past a tram crossing (beforeTracks) */
const TRACK_LINE = SENV.TRACK_LINE !== '0';
/** TRAM_COMPENSATE=0: a tram's green hold whatever the cross street had (see Signals.update) */
const TRAM_COMPENSATE = SENV.TRAM_COMPENSATE !== '0';
/** SIG_CONFLICT=0: phase groups by the approach's bearing against one axis alone, as before 2026-12-13 (see colour) */
const CONFLICT = SENV.SIG_CONFLICT !== '0';
/** the most phase groups a controller has (its cars' groups and the trams' own: see colour and tramGroup) */
const MAXG = 6;
/** two approaches cross when their bearings lie 45 to 135 degrees apart (|cos| under this): closer to the same way
 *  they merge or queue, closer to the opposite way they pass each other (a left turn gives way, rules.ts). (At 35 to
 *  145 degrees, two streets coming in from the east 37 degrees apart got a group each at Piazzale Biancamano, and its
 *  lights four groups) */
const CROSS_COS = Math.SQRT1_2;
/** a tram runs along an approach when their bearings lie within 35 degrees of each other or of opposite ways */
const ALONG_COS = 0.82;
/** CYCLE_SHARE=0: every group's green may run to maxGreen however many groups a controller has (see update) */
const CYCLE_SHARE = SENV.CYCLE_SHARE !== '0';
/** how long (s) past its longest a green may still hold for a tram in the stretch before its line (see commit) */
const COMMIT_MAX = 20;
/** the longest red (s) a controller with three or four groups of cars aims at (see update) */
const RED_MOST = 60;
/** SQUARES=0: no lights added at the tram squares (see lightTramSquares) */
const SQUARES = SENV.SQUARES !== '0';
/** SIG_FIXED=1: every light on the old fixed cycle (green 13 s, amber 3 s, all-red 1.5 s, no detectors) */
const FIXED = SENV.SIG_FIXED === '1';
const AMBER = FIXED ? 3 : 4;
const PERIOD = 2 * (GREEN + AMBER + CLEAR);
/** the actuated controller (seconds): an Italian urban amber is 3-4 s (4 s upheld by the courts), then all-red */
const A = {
  minGreen: 10,       // a green never shorter (people on foot crossing with it)
  maxGreen: 45,       // ... and with someone waiting across, never longer
  extend: 30,         // a car moving towards the line within this many metres keeps the green (≈3 s at 36 km/h)
  allRed: 2,
  tramReach: 120,     // a tram this close to its line calls for priority
  tramHold: 15,       // a green may run this much past maxGreen for a tram about to cross
  tramEarly: 6,       // a green across a tram's way ends this early (after its own minimum) to let the tram through
  pedEvery: 60,       // people on foot press a crossing light's button about once a minute
  pedMinCarGreen: 20, // ... honoured once the cars have had this much green
  pedWalk: 12,
};
const enum Phase { Green, Amber, AllRed }

export interface Furniture { signals: number[]; stops: number[]; giveWays: number[]; crossings: number[] }

/** A measured approach that a controller or a sign governs. */
export interface Approach extends Mouth { ctrl: number; group: number }

export class Signals {
  /** controller per junction node it governs */
  readonly junctionCtrl = new Map<number, number>();
  readonly ctrlX: number[] = [];
  readonly ctrlY: number[] = [];
  readonly ctrlAxis: number[] = [];
  /** every signal-controlled approach, measured (rules 2–3) */
  readonly approaches: Approach[] = [];
  /** approaches that carry a stop sign / give-way sign, keyed "m>j" */
  readonly stopApproaches = new Map<string, Mouth>();
  readonly giveWayApproaches: Mouth[] = [];
  /** the same approaches keyed "m>j" (rules.ts) */
  readonly giveWayKeys = new Set<string>();
  readonly degree: Uint16Array;
  private mouths = new Map<string, Mouth>();
  private offset: number[] = [];
  /** controllers whose approaches are all in one phase group (a crossing light on one street: nobody crosses
   *  but people on foot) */
  private single: boolean[] = [];
  /** per controller: its cars' phase groups, and those and the trams' own together (see colour and tramGroup) */
  private ncar: number[] = [];
  private ngrp: number[] = [];
  /** per controller: the bearings of the trams in each of its trams' own groups (see tramGroup) */
  private tramWays: { group: number; bearings: number[] }[][] = [];
  /** the phase group of every approach, keyed "m>j" */
  private apGroup = new Map<string, number>();
  /** per controller: the group a crossing light's cars give their green to (a tram's own), or -1 */
  private nextGrp: Int8Array = new Int8Array(0);
  time = 0;
  /** controller state: the group that has (or last had) green, the phase it is in and for how long */
  private grp: Uint8Array = new Uint8Array(0);
  private phase: Uint8Array = new Uint8Array(0);
  private inPhase: Float32Array = new Float32Array(0);
  /** a crossing light's button pressed (seconds since), and the walk phase running */
  private pedCall: Float32Array = new Float32Array(0);
  private pedWalk: Uint8Array = new Uint8Array(0);
  /** the detectors, filled during a step by call() and read by update(): per controller x MAXG + group */
  private waiting: Uint16Array = new Uint16Array(0);
  private arriving: Uint16Array = new Uint16Array(0);
  private tramCall: Uint8Array = new Uint8Array(0);
  /** this step: a tram is past the place it waits at before this light, short of its line (see commit) */
  private tramIn: Uint8Array = new Uint8Array(0);
  /** how long each group's last green lasted (s), per controller x MAXG + group (see the tram hold) */
  private lastGreen: Float32Array = new Float32Array(0);
  private seed = 1;
  /** per controller: the all-red it needs to let a car that came in on the last moment of amber across its whole
   *  area (2 s, and a second more for every 8 m its junction nodes lie apart: a square under one controller; 6 s at
   *  most, as the intergreens of Milan's big squares) */
  private clearFor: Float32Array = new Float32Array(0);
  private cache = new WeakMap<Route, RouteStop[]>();
  /** every node's neighbours (streetRules.neighbours) */
  private nb: number[][];

  constructor(readonly st: Streets, f: Furniture, private raster: Raster) {
    const nb = neighbours(st);
    this.nb = nb;
    this.degree = new Uint16Array(st.count);
    for (let v = 0; v < st.count; v++) this.degree[v] = nb[v].length;
    const junctions: number[] = [];
    for (let v = 0; v < st.count; v++) if (this.degree[v] >= 3) junctions.push(v);

    // 1) cluster OSM signal nodes that belong to the same intersection (within 45 m)
    const nodes = [...new Set(f.signals)];
    const parent = nodes.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      if (hyp(st.x[nodes[i]] - st.x[nodes[j]], st.y[nodes[i]] - st.y[nodes[j]]) < 45) parent[find(i)] = find(j);
    }
    const clusters = new Map<number, number[]>();
    nodes.forEach((n, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r)!.push(n); });

    // 2) each cluster controls the junction nodes it surrounds
    for (const [root, members] of clusters) {
      let J = junctions.filter((v) => members.some((n) => hyp(st.x[v] - st.x[n], st.y[v] - st.y[n]) < 25));
      if (!J.length) {
        let cx = 0, cy = 0;
        for (const n of members) { cx += st.x[n]; cy += st.y[n]; }
        cx /= members.length; cy /= members.length;
        let best = -1, bd = 50;
        for (const v of junctions) { const d = hyp(st.x[v] - cx, st.y[v] - cy); if (d < bd) { bd = d; best = v; } }
        if (best < 0) continue;
        J = [best];
      }
      J = J.filter((v) => !this.junctionCtrl.has(v));
      if (!J.length) continue;
      const ctrl = this.ctrlX.length;
      let cx = 0, cy = 0;
      for (const v of J) { this.junctionCtrl.set(v, ctrl); cx += st.x[v]; cy += st.y[v]; }
      this.ctrlX.push(cx / J.length); this.ctrlY.push(cy / J.length); this.ctrlAxis.push(NaN);
      this.offset.push(((root * 2654435761) >>> 0) % 1000 / 1000 * PERIOD);
    }
    // 3) measured approaches into every controlled junction, from outside it, in phase groups by the ways that cross
    this.build();
    // 4) stop and give-way signs bind to the approach they stand on (the junction ahead within 40 m)
    const bind = (n: number): Mouth | null => {
      if (this.degree[n] >= 3) return null; // a sign on the junction node itself is ambiguous
      const prev = new Map<number, number>([[n, -1]]);
      let frontier = [n];
      for (let hop = 0; hop < 6 && frontier.length; hop++) {
        const next: number[] = [];
        for (const v of frontier) for (const w of nb[v]) {
          if (prev.has(w) || hyp(st.x[w] - st.x[n], st.y[w] - st.y[n]) > 40) continue;
          prev.set(w, v);
          if (this.degree[w] >= 3) return canDrive(st, v, w) ? this.mouth(v, w) : null;
          next.push(w);
        }
        frontier = next;
      }
      return null;
    };
    for (const n of new Set(f.stops)) { const m = bind(n); if (m && !this.junctionCtrl.has(m.j)) this.stopApproaches.set(`${m.m}>${m.j}`, m); }
    for (const n of new Set(f.giveWays)) { const m = bind(n); if (m && !this.junctionCtrl.has(m.j)) { this.giveWayApproaches.push(m); this.giveWayKeys.add(`${m.m}>${m.j}`); } }
  }

  /** The approaches into every controlled junction, from outside it, and their phase groups (see colour). */
  private build() {
    this.approaches.length = 0;
    this.apGroup.clear();
    for (const [j, ctrl] of this.junctionCtrl) {
      for (const m of this.nb[j]) {
        if (this.junctionCtrl.get(m) === ctrl || !canDrive(this.st, m, j)) continue;
        const mouth = this.mouth(m, j);
        if (Number.isNaN(this.ctrlAxis[ctrl])) this.ctrlAxis[ctrl] = Math.atan2(mouth.dy, mouth.dx);
        this.approaches.push({ ...mouth, ctrl, group: 0 });
      }
    }
    const byCtrl: Approach[][] = Array.from({ length: this.ctrlX.length }, () => []);
    for (const a of this.approaches) byCtrl[a.ctrl].push(a);
    for (let c = 0; c < this.ctrlX.length; c++) {
      const ap = byCtrl[c], g = this.colour(c, ap.map((a) => Math.atan2(a.dy, a.dx)));
      ap.forEach((a, i) => { a.group = g[i]; this.apGroup.set(`${a.m}>${a.j}`, g[i]); });
      this.ncar[c] = Math.max(1, ...g.map((x) => x + 1));
      this.ngrp[c] = this.ncar[c];
      this.tramWays[c] = [];
      this.single[c] = ap.length > 0 && ap.every((a) => a.group === ap[0].group);
    }
  }

  /** tram tracks (Trams.obeySignals, or the trainer, sets it): within a tram's reach of a car at x, y. Set the first
   *  time, it also lights the dense tram squares (see lightTramSquares) */
  get trackAt() { return this.trackAt_; }
  set trackAt(f: ((x: number, y: number) => boolean) | null) {
    this.trackAt_ = f;
    if (f && !this.squaresLit && SQUARES) { this.squaresLit = true; this.lightTramSquares(f); }
  }
  private trackAt_: ((x: number, y: number) => boolean) | null = null;
  private squaresLit = false;

  /**
   * Lights where trams cross the streets of a square: a junction with tram tracks in its box, unlit, within 30 m of a
   * lit junction becomes part of that junction's lights (Largo Paolo D'Ancona had one light for the five junctions of
   * its tram square, the node 27 m from it with the most passes of all); and four or more such junctions within 45 m
   * of each other with no light within 60 m get lights of their own (Piazza Cordusio had none, with 722 m of track in
   * the square). The phase groups then keep the crossing ways apart there too (colour, tramGroup).
   */
  private lightTramSquares(trackAt: (x: number, y: number) => boolean) {
    const st = this.st;
    const tracked = (v: number) => {
      const r = this.boxRadius(v);
      for (let dx = -r; dx <= r; dx += 2) for (let dy = -r; dy <= r; dy += 2) if (dx * dx + dy * dy <= r * r && trackAt(st.x[v] + dx, st.y[v] + dy)) return true;
      return false;
    };
    const lit = [...this.junctionCtrl.keys()];
    const near = (v: number, list: number[], d: number) => list.find((u) => hyp(st.x[u] - st.x[v], st.y[u] - st.y[v]) < d);
    const join: [number, number][] = [], lone: number[] = [];
    for (let v = 0; v < st.count; v++) {
      if (this.degree[v] < 3 || this.junctionCtrl.has(v) || !tracked(v)) continue;
      const u = near(v, lit, 30);
      if (u !== undefined) join.push([v, this.junctionCtrl.get(u)!]);
      else if (near(v, lit, 60) === undefined) lone.push(v);
    }
    for (const [v, c] of join) this.junctionCtrl.set(v, c);
    const before = this.ctrlX.length;
    // (the squares with no light: clusters of four or more)
    const parent = lone.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < lone.length; i++) for (let k = i + 1; k < lone.length; k++) if (hyp(st.x[lone[i]] - st.x[lone[k]], st.y[lone[i]] - st.y[lone[k]]) < 45) parent[find(i)] = find(k);
    const squares = new Map<number, number[]>();
    lone.forEach((v, i) => { const r = find(i); (squares.get(r) ?? squares.set(r, []).get(r)!).push(v); });
    for (const J of squares.values()) {
      if (J.length < 4) continue;
      const ctrl = this.ctrlX.length;
      let cx = 0, cy = 0;
      for (const v of J) { this.junctionCtrl.set(v, ctrl); cx += st.x[v]; cy += st.y[v]; }
      this.ctrlX.push(cx / J.length); this.ctrlY.push(cy / J.length); this.ctrlAxis.push(NaN);
      this.offset.push(((J[0] * 2654435761) >>> 0) % 1000 / 1000 * PERIOD);
    }
    if (!join.length && this.ctrlX.length === before) return;
    // (a sign at a junction now lit no longer governs it)
    for (const k of [...this.stopApproaches.keys()]) if (this.junctionCtrl.has(Number(k.split('>')[1]))) this.stopApproaches.delete(k);
    for (let i = this.giveWayApproaches.length - 1; i >= 0; i--) {
      const m = this.giveWayApproaches[i];
      if (this.junctionCtrl.has(m.j)) { this.giveWayApproaches.splice(i, 1); this.giveWayKeys.delete(`${m.m}>${m.j}`); }
    }
    this.build();
    this.cache = new WeakMap();
    this.grp = new Uint8Array(0); // (sized anew by ensure)
  }

  mouthOf(m: number, j: number) { return this.mouth(m, j); }

  /** How far a junction's box reaches from its node (m): its farthest mouth, where a street coming in narrows back to
   *  its own width (at least 3 m). */
  boxRadius(j: number) {
    let r = 3;
    for (const m of this.nb[j]) r = Math.max(r, this.mouth(m, j).t);
    return r;
  }

  private mouth(m: number, j: number) {
    const key = `${m}>${j}`;
    let mo = this.mouths.get(key);
    if (!mo) { mo = measureMouth(this.st, this.raster, m, j); this.mouths.set(key, mo); }
    return mo;
  }

  private ensure() {
    const n = this.ctrlX.length;
    if (this.grp.length === n) return;
    this.grp = new Uint8Array(n); this.phase = new Uint8Array(n); this.inPhase = new Float32Array(n);
    this.pedCall = new Float32Array(n).fill(-1); this.pedWalk = new Uint8Array(n);
    this.waiting = new Uint16Array(n * MAXG); this.arriving = new Uint16Array(n * MAXG); this.tramCall = new Uint8Array(n * MAXG);
    this.tramIn = new Uint8Array(n * MAXG);
    this.lastGreen = new Float32Array(n * MAXG).fill(A.maxGreen);
    this.nextGrp = new Int8Array(n).fill(-1);
    this.clearFor = new Float32Array(n).fill(A.allRed);
    const nodesOf: number[][] = Array.from({ length: n }, () => []);
    for (const [v, c] of this.junctionCtrl) nodesOf[c].push(v);
    nodesOf.forEach((vs, c) => {
      let span = 0;
      for (const a of vs) for (const b of vs) span = Math.max(span, hyp(this.st.x[a] - this.st.x[b], this.st.y[a] - this.st.y[b]));
      // (up to 6 s: the spread of a big square's lit junctions is no car's way across it. Uncapped, 43 controllers
      // ran an all-red of 8-20 s twice a cycle, and their streets queued)
      this.clearFor[c] = A.allRed + Math.min(span, 32) / 8;
    });
    this.reset(0);
  }

  /** Every controller to a state of its own, from `seed` (a trip in training starts somewhere in the cycles). */
  reset(seed: number) {
    this.time = seed;
    this.ensure();
    let h = (Math.floor(seed * 1000) ^ 0x9e3779b9) >>> 0;
    const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296);
    for (let c = 0; c < this.grp.length; c++) {
      // (one of its cars' groups: for two, as it always was)
      this.grp[c] = this.single[c] ? 0 : Math.min(this.ncar[c] - 1, Math.floor(rnd() * this.ncar[c]));
      this.phase[c] = Phase.Green; this.inPhase[c] = rnd() * 25;
      this.pedCall[c] = -1; this.pedWalk[c] = 0; this.nextGrp[c] = -1;
    }
    this.waiting.fill(0); this.arriving.fill(0); this.tramCall.fill(0); this.tramIn.fill(0); this.lastGreen.fill(A.maxGreen);
    this.seed = (h || 1) >>> 0;
  }

  /**
   * A detector reading for this step: a vehicle `dist` m short of a stop line of this controller and group, at speed
   * `v` (a tram: `tram`). Traffic, trams and the network's car report themselves every step; update() reads it.
   */
  call(ctrl: number, group: number, dist: number, v: number, tram = false) {
    if (FIXED || ctrl < 0) return;
    this.ensure();
    const k = ctrl * MAXG + group;
    if (tram) { if (dist < A.tramReach) this.tramCall[k] = 1; return; }
    if (dist < 60 && v < 1) this.waiting[k]++;
    else if (dist < A.extend && v >= 1) this.arriving[k]++;
  }

  /**
   * A tram is past the place it waits at before this light at red and short of its line, on its green (the junction
   * behind the light lies closer to the line than a tram is long): the green holds until it is over the line, up to
   * COMMIT_MAX s past the longest it may run. Ended under it, the tram stood at the line with its tail across that
   * junction. Trams report themselves every step, as on a detector.
   */
  commit(ctrl: number, group: number) {
    if (FIXED || ctrl < 0) return;
    this.ensure();
    this.tramIn[ctrl * MAXG + group] = 1;
  }

  update(dt: number) {
    this.time += dt;
    if (FIXED) return;
    this.ensure();
    for (let c = 0; c < this.grp.length; c++) {
      const g = this.grp[c], base = c * MAXG, G = this.ngrp[c], nc = this.ncar[c];
      this.inPhase[c] += dt;
      const t = this.inPhase[c];
      if (this.single[c]) {
        // a crossing light: green for the cars until the button is pressed, then amber, red while people walk
        // ... and a tram's own green when one calls (a crossing light on a street its tracks cross)
        const held = this.tramIn[base + g] > 0 && t < A.maxGreen + COMMIT_MAX;
        if (g >= nc) {
          if (this.phase[c] === Phase.Green) { if (t >= A.tramEarly && !this.tramCall[base + g] && !held) this.go(c, Phase.Amber); }
          else if (this.phase[c] === Phase.Amber) { if (t >= AMBER) this.go(c, Phase.AllRed); }
          else if (t >= this.clearFor[c]) { this.grp[c] = 0; this.go(c, Phase.Green); }
          continue;
        }
        if (this.pedCall[c] >= 0) this.pedCall[c] += dt;
        else if (this.rnd() < dt / A.pedEvery) this.pedCall[c] = 0;
        let tram = -1;
        for (let h = nc; h < G && tram < 0; h++) if (this.tramCall[base + h]) tram = h;
        if (this.phase[c] === Phase.Green && !held && ((this.pedCall[c] >= 0 && t >= A.pedMinCarGreen) || (tram >= 0 && t >= A.minGreen))) { this.nextGrp[c] = this.pedCall[c] >= 0 && t >= A.pedMinCarGreen ? -1 : tram; this.go(c, Phase.Amber); }
        else if (this.phase[c] === Phase.Amber && t >= AMBER) { this.go(c, Phase.AllRed); if (this.nextGrp[c] < 0) { this.pedWalk[c] = 1; this.pedCall[c] = -1; } }
        else if (this.phase[c] === Phase.AllRed && this.nextGrp[c] >= 0 && t >= this.clearFor[c]) { this.grp[c] = this.nextGrp[c]; this.nextGrp[c] = -1; this.go(c, Phase.Green); }
        else if (this.phase[c] === Phase.AllRed && this.nextGrp[c] < 0 && t >= A.pedWalk + A.allRed) { this.go(c, Phase.Green); this.pedWalk[c] = 0; }
        continue;
      }
      if (this.phase[c] === Phase.Green) {
        // (with two groups, as it always was: the other group is the one that wants green)
        let wantOther = false, tramThere = false, owed = false;
        for (let h = 0; h < G; h++) {
          if (h === g) continue;
          const k = base + h;
          if (this.tramCall[k]) tramThere = true;
          if (this.waiting[k] > 0 || this.arriving[k] > 0 || this.tramCall[k] > 0) wantOther = true;
          // (no hold for a tram while a cross street, cars waiting, had a short green last time: compensation, as
          // tram priority in practice gives; at Cantore the trams' street held 60 s every cycle, the other 10 s)
          if (this.waiting[k] > 0 && this.lastGreen[k] <= A.minGreen + 5) owed = true;
        }
        owed = owed && TRAM_COMPENSATE;
        const tramHere = this.tramCall[base + g] > 0;
        const keep = this.arriving[base + g] > 0 || tramHere;
        // (cut short for a tram only while nobody uses it: at Piazzale Antonio Cantore, where a tram calls every
        // cycle, the cross street got 6 s of green while the last trams still crossed in front of it, and its cars
        // waited 100 s and more; TRAM_EARLY_ALWAYS=1: as before)
        const used = this.waiting[base + g] > 0 || this.arriving[base + g] > 0;
        // (a trams' own green, once its tram has gone over its line, is used by nobody)
        const min = g >= nc ? A.tramEarly : tramThere && !tramHere && (!used || TRAM_EARLY_ALWAYS) ? Math.min(A.minGreen, A.tramEarly) : A.minGreen;
        // (a controller with three or four groups of cars keeps every red to about a minute: each group's green ends
        // sooner, and runs on for no tram. Given 45 s each, with the all-reds of a big square, a car waited through
        // three greens, 100 s and more, at Piazzale Biancamano, and the network's car stood long enough there to count
        // as stuck)
        const share = CYCLE_SHARE && nc > 2;
        const most = share ? Math.max(A.minGreen, RED_MOST / (nc - 1) - AMBER - this.clearFor[c]) : A.maxGreen;
        const max = tramHere && !owed && !share ? most + A.tramHold : most;
        // (and never while a tram is in the stretch between the place it waits at and the line: see commit)
        const held = this.tramIn[base + g] > 0 && t < max + COMMIT_MAX;
        if (t >= min && wantOther && !held && (!keep || t >= max || (tramThere && !tramHere))) { this.lastGreen[base + g] = t; this.go(c, Phase.Amber); }
      } else if (this.phase[c] === Phase.Amber) {
        if (t >= AMBER) this.go(c, Phase.AllRed);
      } else if (t >= this.clearFor[c]) {
        // the next group in turn that someone waits at, comes up to or a tram calls; if none, the next of the cars'
        let nx = -1;
        for (let i = 1; i < G && nx < 0; i++) { const h = (g + i) % G, k = base + h; if (this.waiting[k] > 0 || this.arriving[k] > 0 || this.tramCall[k] > 0) nx = h; }
        if (nx < 0) { nx = (g + 1) % G; while (nx >= nc) nx = (nx + 1) % G; }
        this.grp[c] = nx; this.go(c, Phase.Green);
      }
    }
    this.waiting.fill(0); this.arriving.fill(0); this.tramCall.fill(0); this.tramIn.fill(0);
  }

  private go(c: number, p: Phase) { this.phase[c] = p; this.inPhase[c] = 0; }

  private rnd() {
    let h = this.seed;
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    this.seed = h || 1;
    return h / 4294967296;
  }

  /**
   * The phase groups of a controller's approaches (bearings, rad): two approaches whose ways cross never share one.
   * Until 2026-12-13 the group was the bearing against one axis alone (groupFor), and at five-arm squares, Y junctions
   * and skewed piazzas crossing streets were green together at 50 lights (Piazza Oberdan, Piazza della Repubblica,
   * Bastioni di Porta Nuova with Via Melchiorre Gioia, Largo Paolo D'Ancona with four crossing pairs in one group): the
   * road rules leave crossing flows at a light to the light, so nothing decided who went. Where that split has no
   * crossing pair it stays as it was; elsewhere the approaches are coloured anew, most constrained first (as many
   * groups as the crossings need, the controller then gives them green in turn: see update).
   */
  private colour(ctrl: number, bearings: number[]) {
    const n = bearings.length;
    const split = bearings.map((b) => this.groupFor(ctrl, b));
    const cross = (i: number, k: number) => Math.abs(Math.cos(bearings[i] - bearings[k])) < CROSS_COS;
    let clash = false;
    for (let i = 0; i < n && !clash; i++) for (let k = i + 1; k < n; k++) if (split[i] === split[k] && cross(i, k)) { clash = true; break; }
    if (!CONFLICT || !clash) return split;
    const col = new Array<number>(n).fill(-1);
    const deg = bearings.map((_, i) => bearings.reduce((d, _b, k) => d + (k !== i && cross(i, k) ? 1 : 0), 0));
    for (let done = 0; done < n; done++) {
      // the approach with the most groups already barred to it, then the most crossings, then the first
      let pick = -1, sat = -1;
      for (let i = 0; i < n; i++) {
        if (col[i] >= 0) continue;
        const used = new Set<number>();
        for (let k = 0; k < n; k++) if (col[k] >= 0 && cross(i, k)) used.add(col[k]);
        if (used.size > sat || (used.size === sat && deg[i] > deg[pick])) { pick = i; sat = used.size; }
      }
      let g = 0;
      while ([...Array(n).keys()].some((k) => col[k] === g && cross(pick, k))) g++;
      // (more groups than a controller has room for, its trams' own included: the one it crosses least)
      if (g > MAXG - 3) {
        let best = 0, fewest = Infinity;
        for (let h = 0; h <= MAXG - 3; h++) { const f = col.filter((x, k) => x === h && cross(pick, k)).length; if (f < fewest) { fewest = f; best = h; } }
        g = best;
      }
      col[pick] = g;
    }
    return col;
  }

  /** The phase group of the approach m -> j into a controlled junction (its bearing's, if it is not one). */
  approachGroup(ctrl: number, m: number, j: number, bearing: number) {
    return this.apGroup.get(`${m}>${j}`) ?? this.groupFor(ctrl, bearing);
  }

  /**
   * The phase group of a tram crossing this controller's junction with this bearing (rad), its tracks there being
   * the way it runs: a group of the cars whose approaches all run along its tracks (either way: they pass it or
   * follow it), the one with most of them; where every group of cars has an approach that crosses its way, a group of
   * the trams' own, green only when a tram calls for it (see update). Until 2026-12-13 a tram's group was its tracks'
   * bearing against the same axis as the cars', and at 15% of the crossings the trips met a tram and a car crossing its
   * tracks had green together (Via Legnano at Piazzale Biancamano, Corso Cristoforo Colombo, Via Larga, Piazza
   * Oberdan, Largo D'Ancona at Via Carducci). The cars' groups never change for it: a group of the trams' own has no
   * cars and is skipped while no tram calls, so a world without trams runs its lights as one with them would.
   */
  tramGroup(ctrl: number, bearing: number, more: number[] = []) {
    if (!CONFLICT) return this.groupFor(ctrl, bearing);
    // (a track that curves through a square crosses its streets at several bearings: it runs along them at each)
    const all = [bearing, ...more];
    const along = (b: number) => all.every((t) => Math.abs(Math.cos(t - b)) >= ALONG_COS);
    let best = -1, most = 0;
    for (let g = 0; g < this.ncar[ctrl]; g++) {
      let n = 0, ok = true;
      for (const a of this.approaches) {
        if (a.ctrl !== ctrl || a.group !== g) continue;
        if (!along(Math.atan2(a.dy, a.dx))) { ok = false; break; }
        n++;
      }
      if (ok && n > most) { most = n; best = g; }
    }
    if (best >= 0) return best;
    // a group of the trams' own: one whose trams all run along this one's tracks, or a new one
    for (const w of this.tramWays[ctrl]) if (w.bearings.every(along)) { w.bearings.push(...all); return w.group; }
    if (this.ngrp[ctrl] >= MAXG) return this.ngrp[ctrl] - 1;
    const g = this.ngrp[ctrl]++;
    this.tramWays[ctrl].push({ group: g, bearings: all });
    return g;
  }

  /** Which phase group an approach with this bearing belongs to, by the controller's axis alone. */
  groupFor(ctrl: number, bearing: number) {
    const axis = Number.isNaN(this.ctrlAxis[ctrl]) ? bearing : this.ctrlAxis[ctrl];
    return Math.abs(Math.cos(bearing - axis)) > 0.7071 ? 0 : 1;
  }

  light(ctrl: number, group: number, at = this.time): Light {
    if (!FIXED) {
      this.ensure();
      // (a crossing light, SIG_CONFLICT=0: one light for every group, as it was)
      if (this.single[ctrl] && !CONFLICT) return this.phase[ctrl] === Phase.Green ? Light.Green : this.phase[ctrl] === Phase.Amber ? Light.Amber : Light.Red;
      if (this.grp[ctrl] !== group) return Light.Red;
      return this.phase[ctrl] === Phase.Green ? Light.Green : this.phase[ctrl] === Phase.Amber ? Light.Amber : Light.Red;
    }
    const G = this.ngrp[ctrl] ?? 2;
    let t = (at + this.offset[ctrl]) % (G > 2 ? (PERIOD / 2) * G : PERIOD);
    if (PED > 0 && this.single[ctrl] && group === 0) {
      // a crossing light: green but for a short walk phase
      if (t < PERIOD - AMBER - PED) return Light.Green;
      return t < PERIOD - PED ? Light.Amber : Light.Red;
    }
    if (G > 2) t = (t - (group * PERIOD) / 2 + (PERIOD / 2) * G) % ((PERIOD / 2) * G);
    else if (group === 1) t = (t + PERIOD / 2) % PERIOD;
    if (t < GREEN) return Light.Green;
    if (t < GREEN + AMBER) return Light.Amber;
    return Light.Red;
  }

  /** Stop lines met along a route, in order: entering a controlled junction, or a stop-sign approach. */

  /**
   * A stop line where a car waiting at it would stand on a tram track crossing its street moves back to 1 m before
   * the track: at Via Carducci the cars' line lay past the tracks, the cars waiting at red stood on them, the tram
   * stood behind them in the junction, and the cross street's greens went to nobody (TRACK_LINE=0: as before).
   * Not where the street itself carries the tracks (they are under the car all along).
   */
  private beforeTracks(r: Route, s: number) {
    if (!this.trackAt || !TRACK_LINE) return s;
    const p = { x: 0, y: 0 };
    const on = (d: number) => { r.at(d, p, 0); return this.trackAt!(p.x, p.y); };
    // the car's body at the line: from its front back 5 m
    let hit = false;
    for (let d = s; d >= s - 5 && d > 0; d -= 0.5) if (on(d)) { hit = true; break; }
    if (!hit || on(Math.max(0, s - 25))) return s;
    // the start of the tracks on the way in
    let start = s;
    for (let d = s - 20; d <= s; d += 0.5) if (d > 0 && on(d)) { start = d; break; }
    return Math.max(0, Math.min(s, start - 1));
  }

  stopsFor(r: Route): RouteStop[] {
    let list = this.cache.get(r);
    if (list) return list;
    list = [];
    // the controller whose junction the route last passed, and where: a square under one controller (nodes up to 45 m
    // apart) is entered once. At Piazzale Antonio Cantore a mid-street node between the square's two lit junctions
    // made the far one a second stop line: cars that came in on one phase stopped 18 m on, on the other, inside the
    // square, across the tram tracks and the turning traffic, and the square locked whenever a tram came through
    let lastCtrl = -1, lastS = -Infinity;
    for (let k = 1; k < r.nodes.length - 1; k++) {
      const prev = r.nodes[k - 1], n = r.nodes[k];
      const sk = r.s[r.nodeSample[k]];
      const ctrl = this.junctionCtrl.get(n);
      const inside = ctrl !== undefined && ONE_SQUARE && ctrl === lastCtrl && sk - lastS < 50;
      if (ctrl !== undefined) { lastCtrl = ctrl; lastS = sk; }
      if (ctrl !== undefined && this.junctionCtrl.get(prev) !== ctrl && !inside) {
        const mo = this.mouth(prev, n);
        list.push({ s: this.beforeTracks(r, Math.max(0, sk - mo.t)), kind: StopKind.Signal, ctrl, group: this.approachGroup(ctrl, prev, n, Math.atan2(mo.dy, mo.dx)), node: n });
        continue;
      }
      const sign = this.stopApproaches.get(`${prev}>${n}`);
      if (sign) list.push({ s: Math.max(0, sk - sign.t), kind: StopKind.StopSign, ctrl: -1, group: 0, node: n });
    }
    this.cache.set(r, list);
    return list;
  }
}

/**
 * Per-driver bookkeeping for the next stop line: whether it currently demands a stop,
 * and whether a stop sign has been honoured. Shared by the network car and traffic.
 */
export class StopTracker {
  private idx = 0;
  private honoured = -1;
  /** the stop whose amber we decided to stop for: the decision holds, it never flips back to go */
  private amberStop = -1;
  private stops: RouteStop[] = [];
  /** front-bumper position relative to the current stop line at the previous check */
  private lastRel = Infinity;
  private lastIdx = -1;

  reset(stops: RouteStop[], progress: number) {
    this.stops = stops;
    this.idx = 0;
    this.honoured = -1;
    this.amberStop = -1;
    this.lastRel = Infinity;
    this.lastIdx = -1;
    while (this.idx < stops.length && stops[this.idx].s < progress) this.idx++;
  }

  /**
   * True only at the moment the front bumper crosses a stop line that is red (or an unhonoured stop sign).
   * Entering on amber and still being over the line when it turns red is legal.
   */
  violated(sig: Signals, front: number, v: number) {
    const d = this.demand(sig, front, v);
    const st = this.stops[this.idx];
    if (!st) return false;
    const rel = st.s - front;
    const crossed = this.lastIdx === this.idx && this.lastRel >= -0.3 && rel < -0.3;
    this.lastIdx = this.idx; this.lastRel = rel;
    return crossed && d.hard;
  }

  /** Distance from the front bumper to the next stop line, whatever it demands now (Infinity if none). */
  lineAhead(front: number) {
    const st = this.stopAhead(front);
    return st ? st.s - front : Infinity;
  }

  /** The next stop line ahead of the front bumper (a light or a sign), or null. */
  stopAhead(front: number): RouteStop | null {
    let i = this.idx;
    while (i < this.stops.length && this.stops[i].s < front - 1.5) i++;
    return i < this.stops.length ? this.stops[i] : null;
  }

  /**
   * Distance from the front bumper to the next stop line that currently requires stopping,
   * or Infinity. `front` = arc length of the front bumper.
   */
  demand(sig: Signals, front: number, v: number): { dist: number; kind: StopKind; hard: boolean } {
    const out = { dist: Infinity, kind: StopKind.Signal, hard: false };
    while (this.idx < this.stops.length && this.stops[this.idx].s < front - 1.5) this.idx++;
    const st = this.stops[this.idx];
    if (!st) return out;
    const dist = st.s - front;
    if (st.kind === StopKind.StopSign) {
      if (this.honoured === this.idx) return out;
      // stopping for the sign anywhere in the last few car lengths honours it: the network often
      // halts a little short where a line sits just after a turn, and must not wait there forever
      if (v < 0.5 && dist < 12) { this.honoured = this.idx; return out; }
      out.dist = dist; out.kind = StopKind.StopSign; out.hard = true;
      return out;
    }
    const l = sig.light(st.ctrl, st.group);
    if (l === Light.Red) { out.dist = dist; out.hard = true; }
    // amber: stop if there's room to do so comfortably, otherwise clear the junction. Once stopping
    // is chosen it stays chosen: braking brings the line within the "too close" distance, and
    // flipping back to go there sent the car over on red
    else if (l === Light.Amber && (this.amberStop === this.idx || dist > (v * v) / (2 * 4) + 1)) { this.amberStop = this.idx; out.dist = dist; }
    else if (l !== Light.Amber && this.amberStop === this.idx) this.amberStop = -1;
    return out;
  }
}
