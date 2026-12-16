// Trams on Milan's real tram tracks (OSM railway=tram, the same lines the ground draws). Each tram is a
// 35 m articulated vehicle whose five modules follow the track behind its front, so it bends through curves.
// They are bodies in the obstacle field, so traffic and the network's car see them and give way like to any
// car; a tram itself stops for anything standing in its path, dwells at stops, keeps to 30 km/h and (since
// 2026-11-29) stops at red lights like the traffic beside it.
import type { Body, Obstacles } from './obstacles';
import type { Streets } from './streets';
import { Light, type Signals } from './signals';
import { Rng } from './rng';
import { hyp } from './fmath';
import { overlapDepth, outlineLength, outlineWidth, TRAM_PIECE, TRAM_WIDTH } from './outline';

/** module centres behind the tram's front (m) and their lengths: CAF Urbos-style, 5 modules, 35 m */
export const TRAM_MODULES: { back: number; len: number }[] = [
  { back: 4.8, len: 9.2 }, { back: 11.7, len: 6.3 }, { back: 17.5, len: 7.0 }, { back: 23.3, len: 6.3 }, { back: 30.2, len: 9.2 },
];
export const TRAM_LENGTH = 35;
const VMAX = 8.3, ACC = 0.9, DEC = 1.4;
/** clearance (m, centre lines) a tram needs from an oncoming car before it sets off past it */
const ONCOMING_CLEAR = Number((globalThis as any).process?.env?.ONCOMING_CLEAR ?? 1.75);
/** A/B switch: TRAM_LIGHTS=0 lets trams run through red lights as they used to (see Trams.obeySignals) */
const TRAM_LIGHTS = (globalThis as any).process?.env?.TRAM_LIGHTS !== '0';
/** a track passing this close (m) to a junction node a light governs runs through that junction */
const LIGHT_NEAR = 8;
/** a tram stops this far (m) before the first node of the junction its light governs */
const LIGHT_BACK = 9;
/** A/B switch: BOX_LIGHTS=0: a tram has a light where its track passes within LIGHT_NEAR of a lit node, and stops
 *  LIGHT_BACK before the node, as before 2026-12-13 (see obeySignals) */
const BOX_LIGHTS = (globalThis as any).process?.env?.BOX_LIGHTS !== '0';
/** A/B switch: TRAM_AHEAD=0: a tram's path as traffic predicts it ends with its piece of track and at 24 m, as before
 *  2026-12-15 (see pathAhead, and Traffic's prediction) */
const TRAM_AHEAD = (globalThis as any).process?.env?.TRAM_AHEAD !== '0';
/** A/B switch: TRAM_KEEP_CLEAR=0: a tram stops at a stop wherever its count runs out, and at a red wherever its tail
 *  falls, as before 2026-12-13 (see update's stops and holdBefore) */
const TRAM_KEEP_CLEAR = (globalThis as any).process?.env?.TRAM_KEEP_CLEAR !== '0';
/** A/B switch (off in the app): HOLD_WAY=1: a tram sees the lights over the pieces of track it will take, waits at a
 *  red clear of every junction behind it, calls the light from there, and a light holds its green for a tram past that
 *  place (see lightAhead, holdBack and callLight). It brings the trams' tails out of the junctions behind their lights
 *  (35 of 207 red waits to none, 6 seeds x 10 min), but the trams, no longer running the reds of the next piece's lights
 *  and served at their lights in turn, hold the cars: 6 times as many car-samples standing 45 s at a stop line, and the
 *  network's car stalled 3 times in 4 drives of 15 min (none before). Off until the lights serve trams and cars both */
const HOLD_WAY = (globalThis as any).process?.env?.HOLD_WAY === '1';
/** A/B switch (on with HOLD_WAY): CROSS_HOLD=0: a tram waiting at a red keeps clear of junction boxes only, not of
 *  where other tram tracks cross its own (see holdBack, crossings) */
const CROSS_HOLD = (globalThis as any).process?.env?.CROSS_HOLD !== '0';
/** within this (m) of where two tracks cross, a tram stands across the other track */
const CROSS_R = 3.5;
/** how far ahead (m) a tram looks for the lights on its way, over the pieces of track it will take (the place to wait
 *  at may lie 100 m before a light in a square of close junctions, and the tram must see it in time to stop there) */
const LIGHT_REACH = 160;
/** A/B switch: TRAM_BOX_ALL=0 lets a tram into an unlit junction it can't clear, as before 2026-12-15 (see anyBoxAhead) */
const TRAM_BOX_ALL = (globalThis as any).process?.env?.TRAM_BOX_ALL !== '0';
/** A/B switch: TRAM_BOX=0 lets a tram into a lit junction it can't clear (see boxAhead) */
const TRAM_BOX = (globalThis as any).process?.env?.TRAM_BOX !== '0';
/** TRAM_REACT=1 (research/driving/PLAN.md item 16; off until a review adopts it): a tram driver's late emergency brake.
 *  A moving car whose path (heading and speed held) brings it in front of the tram's nose within 2 s, seen for 0.7 s
 *  (a driver's reaction), makes the tram brake at 6 m/s2. Without it, trams braked only for what stood in their path
 *  and drove on (some still speeding up) into cars that were plainly entering it: 21 of g288's 72 tram crashes in the
 *  48 h review drives (research/driving/plan/tram-check-review-g288.md) */
const TRAM_REACT = (globalThis as any).process?.env?.TRAM_REACT === '1';
/** A/B switch: TRAM_OUTLINE=0: a tram looks for what is in its way along a straight line from its front, 1.75 m either
 *  side, appears and turns round wherever it may, as before 2026-12-10 (see update, spawn and reverse) */
const TRAM_OUTLINE = (globalThis as any).process?.env?.TRAM_OUTLINE !== '0';
const trackP = { x: 0, y: 0, hx: 0, hy: 0 }, flankA = { x: 0, y: 0 }, flankB = { x: 0, y: 0 };
/** A/B switch (off in the app; on with HOLD_WAY unless BOX_CAP=0): BOX_CAP=1: a junction's box reaches 20 m at most (see
 *  boxR). Without the holds it moved a few trams' lights at Largo Cairoli, and the trams there stood in a knot */
const BOX_CAP = (globalThis as any).process?.env?.BOX_CAP === '1' || (HOLD_WAY && (globalThis as any).process?.env?.BOX_CAP !== '0');
/**
 * The reach (m) of a junction's box as the trams keep clear of it and take its lights: its farthest measured mouth, at
 * most 20 m. At 14 junctions a mouth measured 25 m to 229 m out (a street with no kerb found near the node), and one by
 * Piazzale Biancamano, 129 m, put a box over the trams' tracks there: a tram waiting at the light of the next junction
 * counted its whole length in that box, and waited 150 m back or stood at the line "across" it.
 */
function boxR(sig: Signals, v: number) {
  const r = sig.boxRadius(v);
  return BOX_CAP ? Math.min(r, 20) : r;
}
/** A/B switch: TURN_TRAIL=0 lays a tram that turns round along the piece of track under its rear (see reverse) */
/** A/B switch (on in the app): TURN_CLEAR=0: a tram turns round whatever stands before its new front, as before
 *  2026-12-16 (see reverse) */
const TURN_CLEAR = (globalThis as any).process?.env?.TURN_CLEAR !== '0';
const TURN_TRAIL = (globalThis as any).process?.env?.TURN_TRAIL !== '0';

interface Line { x: Float32Array; y: Float32Array; s: Float32Array; len: number }
interface End { line: number; atStart: boolean }

export interface TramPose { x: number; y: number; h: number }

export class Tram {
  line = 0;
  dir = 1;          // +1 along the line's points, -1 against
  s = 0;            // position of the front along the line
  v = 0;
  dwell = 0;
  nextStop = 400;
  /** recent front positions (x, y) every ~1 m, newest last: the modules are laid along this trail */
  trail: number[] = [];
  readonly bodies: Body[] = [];
  readonly modules: TramPose[] = TRAM_MODULES.map(() => ({ x: 0, y: 0, h: 0 }));
  active = false;
  /** the body a standing tram has been waiting behind, and for how long */
  waitOn = 0;
  waitFor = 0;
  /** seconds a car has been predicted in front of the nose (TRAM_REACT) */
  react = 0;
  /** its next stop has been moved clear of the junctions' boxes (see update) */
  stopChecked = false;
  /** time spent held at a dead end in view (see advance) */
  endWait = 0;
  /** metres run since it appeared (see advance): where along its way things lie, whatever piece of track it is on */
  odo = 0;
  /** per light on its way (see eachLight): where (odo) the tram waits at red, its whole length clear of every other
   *  junction behind it, and where its line is (see holdBack) */
  readonly holds = new Map<number, { hold: number; line: number }>();
  /** the controller of the light it last stopped for, or -1 (for the audits) */
  redCtrl = -1;
  constructor(id: number) {
    for (let k = 0; k < 8; k++) {
      // (the module whose span holds the body's centre, 2.2 + 4.4 k m behind the front: outline.ts tests its outline)
      const at = 2.2 + k * 4.4, i = Math.max(0, TRAM_MODULES.findIndex((m) => Math.abs(at - m.back) <= m.len / 2));
      this.bodies.push({ x: 0, y: 0, h: 0, v: 0, id: id * 16 + k, module: this.modules[i], moduleLen: TRAM_MODULES[i].len });
    }
  }
}

/** where a track runs through a junction under lights: its controller and phase group, and the stretch of the
 *  track (s) within reach of the controller's nodes */
/** a light on a line: its controller and group, the stretch of the line within its reach, and where a tram waits at
 *  its red, going up (hold1) and down (hold0) the line: before the light, or before a junction behind it that its
 *  35 m would stand across (see obeySignals) */
interface TrackLight { ctrl: number; group: number; sMin: number; sMax: number; hold1: number; hold0: number }
/** the junction boxes the trams keep clear of (nodes where three or more streets meet, with the reach of their box),
 *  in a 20 m grid (see obeySignals, inBox) */
interface Boxes { grid: Map<number, number[]>; x: Float64Array; y: Float64Array; r: Float64Array; ctrl: Int32Array }
interface Network { lines: Line[]; ends: End[][][]; way: Int8Array; oriented: boolean; lights?: WeakMap<Signals, TrackLight[][]>; boxes?: WeakMap<Signals, Boxes>; crossings?: Map<number, number[]> }
const NETWORKS = new WeakMap<object, Network>();

export class Trams {
  private net!: Network;
  readonly trams: Tram[] = [];
  private lines: Line[] = [];
  private ends: End[][][] = []; // ends[line][0 = start, 1 = end] -> connected line ends
  /** the way trams run on each line: +1 along its points, -1 against, 0 either (single track) */
  private way = new Int8Array(0);
  private rng: Rng;
  /** trams live within this distance of the focus, like traffic */
  bubble = 650;
  /** called with the id of a body standing in a tram's way (the world removes traffic cars) */
  onBlocked: ((id: number) => void) | null = null;
  /** a blocking car is removed only this far from the focus (in view, a car never just disappears); the
   *  trainer has no viewer and sets 0, so no trip is lost to a car and a tram waiting on each other */
  retireBeyond = 200;
  /** trams appear and leave only this far from the focus, out of sight of the chase camera */
  hideBeyond = 220;
  /**
   * (the app only: 0 leaves the trainer's trams as they were) the spacing, in metres, kept between trams running
   * the same way on one street. Ten trams within 650 m of the car, none overtaking, closed up behind whichever dwelt
   * longest and ran nose to tail, four or five to a street. A tram this close behind another eases off, to stand no
   * nearer than a third of it; out of sight, one closer than two thirds of it leaves and appears elsewhere; and none
   * appears within it of another.
   */
  headway = 0;
  /** the traffic lights, once obeySignals is called, and where each line's tracks pass them (see obeySignals) */
  private sig: Signals | null = null;
  private lights: TrackLight[][] | null = null;
  private boxes: Boxes | null = null;
  private fx = 0;
  private fy = 0;

  constructor(polylines: number[][], seed: number, count: number) {
    this.rng = new Rng(seed);
    // the track network is the same for every set of trams on the same lines: built once (the trainer makes
    // a new set for every trip with traffic)
    const cached = NETWORKS.get(polylines);
    if (cached) { this.lines = cached.lines; this.ends = cached.ends; this.way = cached.way; this.net = cached; }
    else {
      for (const p of polylines) {
        const n = p.length / 2;
        if (n < 2) continue;
        const x = new Float32Array(n), y = new Float32Array(n), s = new Float32Array(n);
        for (let k = 0; k < n; k++) { x[k] = p[k * 2]; y[k] = p[k * 2 + 1]; if (k) s[k] = s[k - 1] + hyp(x[k] - x[k - 1], y[k] - y[k - 1]); }
        if (s[n - 1] < 3) continue;
        this.lines.push({ x, y, s, len: s[n - 1] });
      }
      this.way = this.keepRight();
      this.dropDuplicates();
      // which line ends meet (the OSM ways are split at every junction and change of tags)
      const key = (x: number, y: number) => `${Math.round(x / 2)},${Math.round(y / 2)}`;
      const grid = new Map<string, End[]>();
      this.lines.forEach((l, i) => {
        for (const atStart of [true, false]) {
          const k = atStart ? 0 : l.x.length - 1;
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            const kk = key(l.x[k] + dx * 2, l.y[k] + dy * 2);
            if (!grid.has(kk)) grid.set(kk, []);
          }
          grid.get(key(l.x[k], l.y[k]))!.push({ line: i, atStart });
        }
      });
      this.ends = this.lines.map((l, i) => [true, false].map((atStart) => {
        const k = atStart ? 0 : l.x.length - 1;
        const out: End[] = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const e of grid.get(key(l.x[k] + dx * 2, l.y[k] + dy * 2)) ?? []) {
            if (e.line === i) continue;
            const m = this.lines[e.line], q = e.atStart ? 0 : m.x.length - 1;
            if (hyp(m.x[q] - l.x[k], m.y[q] - l.y[k]) < 2.5 && !out.some((o) => o.line === e.line && o.atStart === e.atStart)) out.push(e);
          }
        }
        return out;
      }));
      this.net = { lines: this.lines, ends: this.ends, way: this.way, oriented: false };
      NETWORKS.set(polylines, this.net);
    }
    for (let i = 0; i < count; i++) {
      const t = new Tram(1_000_000 + i);
      // the front body tells traffic where the tram is going, so cars give way before its tracks
      t.bodies[0].pathAhead = (out, step) => this.pathAhead(t, out, step);
      this.trams.push(t);
    }
  }

  get lineCount() { return this.lines.length; }

  /**
   * Trams stop at red lights. They used to run through every junction with absolute priority: cars with a green
   * light had to read a tram's path and wait for it whenever one came, a 35 m tram crossing slowly from the side
   * held a whole green phase, and cars and trams locked each other in knots round the junctions on the lines. Now a
   * tram keeps to the phase of its axis at a junction under lights, like the cars beside it on its street (real
   * trams in Milan have their own signals, timed with the traffic's). Where a track runs within LIGHT_NEAR of a node
   * a controller governs, the tram stops LIGHT_BACK before the first such node it meets, in its phase group there:
   * the group of the cars that run along its tracks, or the trams' own where every group of cars crosses them, never
   * with a car crossing its tracks on the same green (Signals.tramGroup).
   */
  obeySignals(sig: Signals) {
    // (the lights keep cars' stop lines off the tracks: Signals.beforeTracks)
    if (!sig.trackAt) sig.trackAt = (x, y) => this.nearTrack(x, y, 2.2);
    if (!TRAM_LIGHTS) return;
    this.sig = sig;
    // (per set of lights: a tram's phase group is the lights' own, Signals.tramGroup, worked out once for each)
    const known = (this.net.lights ??= new WeakMap()).get(sig);
    if (known) { this.lights = known; this.boxes = this.net.boxes!.get(sig)!; return; }
    {
      const st = sig.st, ids: number[] = [];
      for (let v = 0; v < st.count; v++) if (sig.degree[v] >= 3) ids.push(v);
      const B: Boxes = { grid: new Map(), x: new Float64Array(ids.length), y: new Float64Array(ids.length), r: new Float64Array(ids.length), ctrl: new Int32Array(ids.length) };
      ids.forEach((v, i) => {
        B.x[i] = st.x[v]; B.y[i] = st.y[v]; B.r[i] = boxR(sig, v); B.ctrl[i] = sig.junctionCtrl.get(v) ?? -1;
        for (let gx = Math.floor((B.x[i] - B.r[i]) / 20); gx <= Math.floor((B.x[i] + B.r[i]) / 20); gx++) for (let gy = Math.floor((B.y[i] - B.r[i]) / 20); gy <= Math.floor((B.y[i] + B.r[i]) / 20); gy++) {
          const k = gx * 100003 + gy; let l = B.grid.get(k); if (!l) B.grid.set(k, (l = [])); l.push(i);
        }
      });
      this.boxes = B;
      (this.net.boxes ??= new WeakMap()).set(sig, B);
    }
    // (each lit node with the reach of its box: a track that crossed a big junction more than LIGHT_NEAR from its
    // nodes had no light there, and the tram ran on the cross street's green, at 60 junction crossings of 1,529)
    const nodes: { x: number; y: number; ctrl: number; r: number }[] = [];
    for (const [v, ctrl] of sig.junctionCtrl) nodes.push({ x: sig.st.x[v], y: sig.st.y[v], ctrl, r: Math.max(LIGHT_NEAR, BOX_LIGHTS ? boxR(sig, v) : 0) });
    const p = { x: 0, y: 0, hx: 0, hy: 0 };
    this.lights = this.lines.map((l) => {
      const hits = new Map<number, { sMin: number; sMax: number; inMin: number; inMax: number; bearings: number[] }>();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = 0; k < l.x.length; k++) { x0 = Math.min(x0, l.x[k]); x1 = Math.max(x1, l.x[k]); y0 = Math.min(y0, l.y[k]); y1 = Math.max(y1, l.y[k]); }
      for (const n of nodes) {
        if (n.x < x0 - n.r || n.x > x1 + n.r || n.y < y0 - n.r || n.y > y1 + n.r) continue;
        let best = Infinity, bs = 0, inMin = Infinity, inMax = -Infinity;
        for (let k = 0; k < l.x.length - 1; k++) {
          const ax = l.x[k], ay = l.y[k], dx = l.x[k + 1] - ax, dy = l.y[k + 1] - ay;
          const len2 = dx * dx + dy * dy || 1;
          const u = Math.max(0, Math.min(1, ((n.x - ax) * dx + (n.y - ay) * dy) / len2));
          const d = hyp(ax + dx * u - n.x, ay + dy * u - n.y);
          if (d < best) { best = d; bs = l.s[k] + (l.s[k + 1] - l.s[k]) * u; }
          // (where the track runs inside the node's box: the closest point, and half the chord either side)
          if (d < n.r) {
            const half = Math.sqrt(n.r * n.r - d * d), at = l.s[k] + (l.s[k + 1] - l.s[k]) * u;
            inMin = Math.min(inMin, at - half); inMax = Math.max(inMax, at + half);
          }
        }
        if (best > n.r) continue;
        this.point(l, bs, p);
        const b = Math.atan2(p.hy, p.hx);
        const h = hits.get(n.ctrl);
        if (h) { h.sMin = Math.min(h.sMin, bs); h.sMax = Math.max(h.sMax, bs); h.inMin = Math.min(h.inMin, inMin); h.inMax = Math.max(h.inMax, inMax); h.bearings.push(b); }
        else hits.set(n.ctrl, { sMin: bs, sMax: bs, inMin, inMax, bearings: [b] });
      }
      const out: TrackLight[] = [];
      for (const [ctrl, h] of hits) {
        this.point(l, (h.sMin + h.sMax) / 2, p);
        // (the line before the box, never inside it: LIGHT_BACK before the first node, or a metre before the box)
        const sMin = BOX_LIGHTS ? Math.min(h.sMin, h.inMin - 1 + LIGHT_BACK) : h.sMin, sMax = BOX_LIGHTS ? Math.max(h.sMax, h.inMax + 1 - LIGHT_BACK) : h.sMax;
        const group = sig.tramGroup(ctrl, Math.atan2(p.hy, p.hx), h.bearings);
        out.push({ ctrl, group, sMin, sMax, hold1: this.holdBefore(l, sMin - LIGHT_BACK, 1, ctrl), hold0: this.holdBefore(l, sMax + LIGHT_BACK, -1, ctrl) });
      }
      return out;
    });
    this.net.lights.set(sig, this.lights);
  }

  /**
   * Where two tram tracks cross at 20 degrees or more (not where pieces join, nor a switch's fork): points in a 20 m
   * grid, built once per network. A tram waiting at a red keeps its whole length off them as off a junction's box (see
   * holdBack): one stood at its line across the track of another line in Largo Paolo D'Ancona, the other waited on
   * it, it on the other, and both stood for minutes.
   */
  private crossings() {
    if (this.net.crossings) return this.net.crossings;
    const grid = new Map<number, number[]>(), segs = new Map<number, number[]>(), L = this.lines;
    const key = (x: number, y: number) => Math.floor(x / 20) * 100003 + Math.floor(y / 20);
    L.forEach((l, i) => { for (let k = 0; k + 1 < l.x.length; k++) { const c = key((l.x[k] + l.x[k + 1]) / 2, (l.y[k] + l.y[k + 1]) / 2); (segs.get(c) ?? segs.set(c, []).get(c)!).push(i, k); } });
    for (const [c, list] of segs) {
      const cells = [c, c + 1, c - 1, c + 100003, c - 100003, c + 100004, c - 100004, c + 100002, c - 100002];
      for (let a = 0; a < list.length; a += 2) {
        const la = L[list[a]], ka = list[a + 1];
        const ax = la.x[ka], ay = la.y[ka], ux = la.x[ka + 1] - ax, uy = la.y[ka + 1] - ay, ul = hyp(ux, uy);
        if (ul < 0.1) continue;
        for (const c2 of cells) for (let q = 0, l2 = segs.get(c2) ?? []; q < l2.length; q += 2) {
          if (l2[q] <= list[a]) continue;
          const lb = L[l2[q]], kb = l2[q + 1];
          const bx = lb.x[kb], by = lb.y[kb], vx = lb.x[kb + 1] - bx, vy = lb.y[kb + 1] - by, vl = hyp(vx, vy);
          if (vl < 0.1 || Math.abs((ux * vx + uy * vy) / (ul * vl)) > 0.94) continue;
          const den = ux * vy - uy * vx, t = ((bx - ax) * vy - (by - ay) * vx) / den, u = ((bx - ax) * uy - (by - ay) * ux) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const px = ax + ux * t, py = ay + uy * t;
          (grid.get(key(px, py)) ?? grid.set(key(px, py), []).get(key(px, py))!).push(px, py);
        }
      }
    }
    return (this.net.crossings = grid);
  }

  /** (x, y) lies within CROSS_R of where two tram tracks cross (see crossings). */
  private onCrossing(x: number, y: number) {
    const g = this.crossings(), gx = Math.floor(x / 20), gy = Math.floor(y / 20);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = g.get((gx + i) * 100003 + gy + j);
      if (l) for (let k = 0; k < l.length; k += 2) if (hyp(l[k] - x, l[k + 1] - y) < CROSS_R) return true;
    }
    return false;
  }

  /** The junction box (of a controller other than `but`) that (x, y) lies in: its index, or -1. */
  private inBox(x: number, y: number, but = -2) {
    const B = this.boxes;
    if (!B) return -1;
    for (const i of B.grid.get(Math.floor(x / 20) * 100003 + Math.floor(y / 20)) ?? []) {
      if (B.ctrl[i] >= 0 && B.ctrl[i] === but) continue;
      if (hyp(B.x[i] - x, B.y[i] - y) < B.r[i]) return i;
    }
    return -1;
  }

  /**
   * Where a tram coming along line l (dir) waits at a red line at s: there, if its 35 m behind the line stand clear of
   * every junction box but its own light's; otherwise a metre before the box it would stand across (as far back as
   * that box begins). At 26 of the trams' 269 lights its tail stood across the junction behind (Largo D'Ancona at Corso
   * Magenta, Via Mazzini at Via Dogana, Piazzale Cantore, Largo Greppi), with that junction's traffic standing on it.
   */
  private holdBefore(l: Line, s: number, dir: number, ctrl: number) {
    if (!TRAM_KEEP_CLEAR) return s;
    const p = trackP;
    let hold = s;
    // (again from there, as held before one junction its tail may lie across the next one back; three times at most,
    // then the light's own line)
    for (let round = 0; round < 3; round++) {
      let next = hold;
      for (let b = 1; b <= TRAM_LENGTH + 1; b += 1) {
        const at = hold - b * dir;
        if (at < 0 || at > l.len) break;
        this.point(l, at, p);
        if (this.inBox(p.x, p.y, ctrl) < 0) continue;
        // (the box from the tram's side: back to where it begins)
        let e = at;
        while (e - dir >= 0 && e - dir <= l.len) { this.point(l, e - dir, p); if (this.inBox(p.x, p.y, ctrl) < 0) break; e -= dir; }
        next = e - dir;
        break;
      }
      if (next === hold) return hold;
      hold = next;
    }
    return s;
  }


  /** None of the tram's body, its front `ahead` m on along its track and 35 m back from there, lies in a junction's
   *  box: on its line (carried on straight past the line's end ahead), or on its trail behind the line's start. */
  private bodyClear(t: Tram, ahead: number) {
    if (!this.boxes) return true;
    const l = this.lines[t.line], p = trackP;
    this.measure(t);
    for (let b = 0; b <= TRAM_LENGTH; b += 2.5) {
      const at = t.s + (ahead - b) * t.dir;
      if (ahead - b >= 0 || (at >= 0 && at <= l.len)) { this.trackAt(l, at, p); if (this.inBox(p.x, p.y) >= 0) return false; }
      else { this.behind(t, b - ahead, flankA); if (this.inBox(flankA.x, flankA.y) >= 0) return false; }
    }
    return true;
  }

  /** The next light on the tram's way within reach: the tram is on its detector (Signals.call, priority). */
  private callLight(t: Tram) {
    if (!this.sig || !this.lights) return;
    // (HOLD_WAY) the lights on its way over the pieces it will take, as it sees them: it calls one it moves towards or
    // waits for at the place to wait at (a tram held there, short of the junction behind the light, never called it,
    // and its own green never came)
    if (HOLD_WAY) {
      this.eachLight(t, (c, key, dl) => {
        if (dl >= 120) return;
        const dh = dl - this.holdBack(t, c, key, dl);
        if (t.dwell <= 0 && (t.v > 1 || dl < 3 || (dh >= -1 && dh < 3))) this.sig!.call(c.ctrl, c.group, dl, t.v, true);
      });
      return;
    }
    for (const c of this.lights[t.line]) {
      const line = t.dir > 0 ? c.sMin - LIGHT_BACK : c.sMax + LIGHT_BACK;
      const d = (line - t.s) * t.dir;
      // (only a tram that will use the green: moving towards the line, or waiting at it. One stuck in a queue 100 m
      // back called for good: its street got a minute of green and the cross street 6 s)
      if (d >= -0.5 && d < 120 && t.dwell <= 0 && (t.v > 1 || d < 3)) this.sig.call(c.ctrl, c.group, d, t.v, true);
    }
  }

  /** (HOLD_WAY) Past the place to wait at before a light and short of its line, its tail in the stretch the junction
   *  behind leaves, or too close to that place to stop there any more: the light holds its green until the tram is over
   *  the line (Signals.commit), as it gave the tram that green; whatever else holds the tram (a queue beyond, for which
   *  it stopped calling: see callLight). Amber coming on as it could no longer stop at that place, a tram ran on to the
   *  line, stood there at red with its tail across the junction behind (1 of 109 red waits, 3 seeds x 5 min) */
  private commitLights(t: Tram) {
    if (!HOLD_WAY || !this.sig || !this.lights) return;
    const stop = (t.v * t.v) / (2 * DEC * 1.8) + 0.5;
    this.eachLight(t, (c, key, dl) => {
      const back = this.holdBack(t, c, key, dl), dh = dl - back;
      if (dl < 120 && back > 0 && (dh < -1 || (t.v > 0.5 && dh < stop))) this.sig!.commit(c.ctrl, c.group);
    });
  }

  /** Distance (m) from the tram's front to the stop line of a lit junction it can't clear (something standing
   *  `gap` m ahead, closer than the junction and most of the tram's length beyond that line), or Infinity. */
  private boxAhead(t: Tram, gap: number) {
    if (!this.sig || !this.lights) return Infinity;
    let best = Infinity;
    for (const c of this.lights[t.line]) {
      const line = t.dir > 0 ? c.sMin - LIGHT_BACK : c.sMax + LIGHT_BACK;
      const d = (line - t.s) * t.dir;
      if (d < 0.5 || d > 40 || d >= best) continue;
      if (gap > d && gap < d + (c.sMax - c.sMin) + 2 * LIGHT_BACK + TRAM_LENGTH * 0.8) best = d;
    }
    return best;
  }

  /**
   * Distance (m) from the tram's front to a metre before a junction's box, lit or not, that it can't clear: something
   * stands `gap` m ahead, past the box's start but closer than the box's end and the whole tram beyond it; or
   * Infinity. A tram queued behind a car stood with its body across the junction behind it, the cross street turning
   * into its flank and its own queue waiting on that street: two such at Largo D'Ancona, one on each track, stood for
   * good (tools/audit/junction-watch.ts).
   */
  private anyBoxAhead(t: Tram, gap: number) {
    if (!this.boxes || gap > 40 + TRAM_LENGTH) return Infinity;
    const l = this.lines[t.line], p = trackP;
    let start = -1;
    for (let d = 0; d <= Math.min(gap, 40); d += 1) {
      this.trackAt(l, t.s + d * t.dir, p);
      const inside = this.inBox(p.x, p.y) >= 0;
      if (start < 0 && inside) start = d;
      if (start >= 0 && !inside) return start > 0.5 && gap < d + TRAM_LENGTH + 1 ? start - 1 : Infinity;
    }
    return start > 0.5 ? start - 1 : Infinity;
  }

  /** Distance (m) from the tram's front to the stop line of a light it has to stop for, or Infinity. On amber it
   *  stops only if it can do so comfortably. */
  private lightAhead(t: Tram) {
    if (!this.sig || !this.lights) return Infinity;
    if (HOLD_WAY) return this.redAhead(t);
    let best = Infinity;
    for (const c of this.lights[t.line]) {
      const line = t.dir > 0 ? c.sMin - LIGHT_BACK : c.sMax + LIGHT_BACK;
      // (at red, short of the junction behind the light where its tail would stand across that one, unless it is past
      // it already: see holdBefore)
      const hold = t.dir > 0 ? c.hold1 : c.hold0, dh = (hold - t.s) * t.dir;
      const d = dh >= -0.5 ? dh : (line - t.s) * t.dir;
      if (d < -0.5 || d > 60 || d >= best) continue;
      const l = this.sig.light(c.ctrl, c.group);
      if (l === Light.Red || (l === Light.Amber && d > (t.v * t.v) / (2 * DEC) + 1)) best = d;
    }
    return best;
  }

  /**
   * Each light on the tram's way within LIGHT_REACH, over the pieces of track it will take: fn(light, its key, the
   * distance (m) from the tram's front to its stop line). The light of the next piece was unseen until the tram was on
   * it: where the junction behind it lay at that piece's start, the place to wait at lay on the piece before, and the
   * tram, past it already, stood at the line with its tail across that junction (11 of 55 red waits, by
   * tools/audit/tram-stops.ts).
   */
  private eachLight(t: Tram, fn: (c: TrackLight, key: number, dl: number) => void) {
    let line = t.line, dir = t.dir, entry = t.s, off = 0;
    for (let piece = 0; piece < 8 && off < LIGHT_REACH; piece++) {
      const l = this.lines[line], lights = this.lights![line];
      for (let i = 0; i < lights.length; i++) {
        const c = lights[i], at = dir > 0 ? c.sMin - LIGHT_BACK : c.sMax + LIGHT_BACK;
        const dl = off + (at - entry) * dir;
        if (dl >= -0.5 && dl <= LIGHT_REACH) fn(c, line * 4096 + i * 2 + (dir > 0 ? 1 : 0), dl);
      }
      off += dir > 0 ? l.len - entry : entry;
      const e = this.nextPiece(line, dir > 0);
      if (!e) break;
      line = e.line; dir = e.atStart ? 1 : -1; entry = e.atStart ? 0 : this.lines[line].len;
    }
  }

  /** (HOLD_WAY) the light ahead: at red, the tram waits short of the junctions behind it (see holdBack); past that
   *  place, at the line (it is in the stretch between: see callLight) */
  private redAhead(t: Tram) {
    let best = Infinity, ctrl = -1;
    this.eachLight(t, (c, key, dl) => {
      if (dl - LIGHT_REACH >= best) return;
      const l = this.sig!.light(c.ctrl, c.group);
      if (l === Light.Green) return;
      // (the place to wait at is a metre before the box: a tram up to that metre past it still stops, there)
      const dh = dl - this.holdBack(t, c, key, dl);
      const d = dh >= -1 ? Math.max(0, dh) : dl;
      // (amber at the place to wait at: it stops there if its brakes can bring it to a stop at all, as at a red; past
      // the line it would stand with its tail across the junction behind)
      const can = dh >= -1 && dh < dl ? (t.v * t.v) / (2 * DEC * 1.8) + 0.5 : (t.v * t.v) / (2 * DEC) + 1;
      if (d < best && (l === Light.Red || d > can)) { best = d; ctrl = c.ctrl; }
    });
    t.redCtrl = best < 3 ? ctrl : -1;
    return best;
  }

  /**
   * How far before the stop line of light c (key, `dl` m from the tram's front) the tram waits at red: its whole length
   * clear of every junction's box but that light's own, along its way (the pieces ahead, its trail behind), as far back
   * as it must (behind a box, behind the one before it, ...). Measured once as the tram comes up to the light, and kept
   * where it lies along the tram's way (its odo) until the tram is over the line.
   */
  private holdBack(t: Tram, c: TrackLight, key: number, dl: number) {
    let h = t.holds.get(key);
    if (h && Math.abs(h.line - (t.odo + dl)) < 2) return h.line - h.hold;
    if (t.holds.size > 24) for (const [k, v] of t.holds) if (v.line < t.odo - 1) t.holds.delete(k);
    this.measure(t);
    const p = trackP;
    let hold = dl;
    for (let round = 0; round < 6; round++) {
      let next = hold;
      const kept = (x: number, y: number) => this.inBox(x, y, c.ctrl) >= 0 || (CROSS_HOLD && this.onCrossing(x, y));
      for (let k = 1; k <= TRAM_LENGTH + 1; k++) {
        const at = hold - k;
        this.alongWay(t, at, p);
        if (!kept(p.x, p.y)) continue;
        // (the box from the tram's side: back to where it begins)
        let e = at;
        for (let g = 0; g < 80; g++) { this.alongWay(t, e - 1, p); if (!kept(p.x, p.y)) break; e -= 1; }
        next = e - 1;
        break;
      }
      if (next === hold) break;
      hold = next;
    }
    h = { hold: t.odo + hold, line: t.odo + dl };
    t.holds.set(key, h);
    return dl - hold;
  }

  /** The point `d` m along the tram's way from its front: on over the pieces it will take, or back along its trail
   *  (d < 0, after measure). */
  private alongWay(t: Tram, d: number, out: { x: number; y: number; hx: number; hy: number }) {
    // (behind its trail nothing is known: no box there)
    if (d < 0) { if (this.cumN < 2 || -d >= this.cum[this.cumN - 1]) { out.x = NaN; out.y = NaN; } else this.behind(t, -d, out); return; }
    let line = t.line, s = t.s + d * t.dir;
    for (let g = 0; g < 4; g++) {
      const l = this.lines[line];
      if (s >= 0 && s <= l.len) { this.point(l, s, out); return; }
      const atEnd = s > l.len, over = atEnd ? s - l.len : -s, e = this.nextPiece(line, atEnd);
      if (!e) { this.trackAt(l, s, out); return; }
      line = e.line; s = e.atStart ? over : this.lines[line].len - over;
    }
    this.trackAt(this.lines[line], s, out);
  }

  /** What the standing tram with this body id waits behind (a body id), or 0 (traffic's loop breaker follows it). */
  waitOnOf(bodyId: number) {
    const t = this.trams[Math.floor(bodyId / 16) - 1_000_000];
    return t && t.active && t.v < 0.2 ? t.waitOn : 0;
  }

  private trackGrid: Map<number, number[]> | null = null;
  /** Within `r` m of any tram track. */
  nearTrack(x: number, y: number, r = 2.6) {
    const CELL = 8;
    if (!this.trackGrid) {
      this.trackGrid = new Map();
      this.lines.forEach((l, i) => {
        for (let k = 0; k < l.x.length - 1; k++) {
          const len = l.s[k + 1] - l.s[k];
          for (let d = 0; d <= len; d += 2) {
            const px = l.x[k] + (l.x[k + 1] - l.x[k]) * (len ? d / len : 0), py = l.y[k] + (l.y[k + 1] - l.y[k]) * (len ? d / len : 0);
            const key = (Math.floor(px / CELL) + 5000) * 10000 + Math.floor(py / CELL) + 5000;
            let list = this.trackGrid!.get(key);
            if (!list) this.trackGrid!.set(key, (list = []));
            if (list[list.length - 2] !== i || list[list.length - 1] !== k) list.push(i, k);
          }
        }
      });
    }
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
      const list = this.trackGrid.get((gx + 5000) * 10000 + gy + 5000);
      if (!list) continue;
      for (let n = 0; n < list.length; n += 2) {
        const l = this.lines[list[n]], k = list[n + 1];
        const vx = l.x[k + 1] - l.x[k], vy = l.y[k + 1] - l.y[k], m2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((x - l.x[k]) * vx + (y - l.y[k]) * vy) / m2));
        if (hyp(l.x[k] + vx * t - x, l.y[k] + vy * t - y) < r) return true;
      }
    }
    return false;
  }

  /**
   * Trams keep right, like cars: on a double-track street each OSM track carries one direction, the one with
   * the other track on its left. A tram on the left-hand track would meet the cars in their own lane head-on,
   * and the two would wait for each other for ever. A track with no parallel partner runs both ways.
   */
  private keepRight() {
    const CELL = 10, grid = new Map<number, number[]>();
    const key = (x: number, y: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
    this.lines.forEach((l, i) => {
      for (let k = 0; k < l.x.length - 1; k++) {
        const kk = key((l.x[k] + l.x[k + 1]) / 2, (l.y[k] + l.y[k + 1]) / 2);
        if (!grid.has(kk)) grid.set(kk, []);
        grid.get(kk)!.push(i, k);
      }
    });
    const way = new Int8Array(this.lines.length);
    this.lines.forEach((l, i) => {
      let left = 0, right = 0;
      for (let k = 0; k < l.x.length - 1; k++) {
        const len = l.s[k + 1] - l.s[k];
        if (len < 0.5) continue;
        const ux = (l.x[k + 1] - l.x[k]) / len, uy = (l.y[k + 1] - l.y[k]) / len;
        // test points every 4 m along the segment
        for (let d = Math.min(2, len / 2); d < len; d += 4) {
          const px = l.x[k] + ux * d, py = l.y[k] + uy * d;
          let best = 5.5, side = 0;
          const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
          for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
            const list = grid.get((gx + 5000) * 10000 + gy + 5000);
            if (!list) continue;
            for (let n = 0; n < list.length; n += 2) {
              const j = list[n], q = list[n + 1];
              if (j === i) continue;
              const m = this.lines[j];
              const ml = m.s[q + 1] - m.s[q];
              if (ml < 0.5) continue;
              const vx = (m.x[q + 1] - m.x[q]) / ml, vy = (m.y[q + 1] - m.y[q]) / ml;
              if (Math.abs(ux * vx + uy * vy) < 0.94) continue;
              const t = Math.max(0, Math.min(ml, (px - m.x[q]) * vx + (py - m.y[q]) * vy));
              const dx = m.x[q] + vx * t - px, dy = m.y[q] + vy * t - py;
              const dist = hyp(dx, dy);
              if (dist < 1.8 || dist >= best) continue;
              best = dist;
              // right-hand normal (y south) is (-uy, ux)
              side = -dx * uy + dy * ux > 0 ? 1 : -1;
            }
          }
          if (side > 0) right += 4; else if (side < 0) left += 4;
        }
      }
      // the partner on our left: we are the right-hand track for travel along the points
      if (left > 6 && left > right * 2) way[i] = 1;
      else if (right > 6 && right > left * 2) way[i] = -1;
    });
    return way;
  }

  /**
   * The same track drawn twice (two OSM ways on one alignment, at Largo D'Ancona each drawn the other way): a
   * tram on one copy would meet the trams and cars of the other head-on. Keep the copy whose direction is known
   * (or the longer), drop the other.
   */
  private dropDuplicates() {
    const CELL = 10, grid = new Map<number, number[]>();
    const key = (x: number, y: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
    this.lines.forEach((l, i) => {
      for (let k = 0; k < l.x.length - 1; k++) {
        const kk = key((l.x[k] + l.x[k + 1]) / 2, (l.y[k] + l.y[k + 1]) / 2);
        const list = grid.get(kk) ?? []; if (!list.length) grid.set(kk, list);
        list.push(i, k);
      }
    });
    const drop = new Uint8Array(this.lines.length);
    const rank = (i: number) => (this.way[i] ? 1e6 : 0) + this.lines[i].len;
    this.lines.forEach((l, i) => {
      let on = 0, total = 0;
      const with_ = new Map<number, number>();
      for (let k = 0; k < l.x.length - 1; k++) {
        const len = l.s[k + 1] - l.s[k];
        for (let d = 0; d < len; d += 2) {
          const px = l.x[k] + (l.x[k + 1] - l.x[k]) * (d / len), py = l.y[k] + (l.y[k + 1] - l.y[k]) * (d / len);
          total++;
          const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
          let hit = -1;
          for (let gx = cx - 1; gx <= cx + 1 && hit < 0; gx++) for (let gy = cy - 1; gy <= cy + 1 && hit < 0; gy++) {
            const list = grid.get((gx + 5000) * 10000 + gy + 5000);
            if (!list) continue;
            for (let n = 0; n < list.length; n += 2) {
              const j = list[n], q = list[n + 1];
              if (j === i || drop[j]) continue;
              const m = this.lines[j], ml = m.s[q + 1] - m.s[q];
              if (ml < 0.1) continue;
              const vx = (m.x[q + 1] - m.x[q]) / ml, vy = (m.y[q + 1] - m.y[q]) / ml;
              const t = Math.max(0, Math.min(ml, (px - m.x[q]) * vx + (py - m.y[q]) * vy));
              if (hyp(m.x[q] + vx * t - px, m.y[q] + vy * t - py) < 0.9) { hit = j; break; }
            }
          }
          if (hit >= 0) { on++; with_.set(hit, (with_.get(hit) ?? 0) + 1); }
        }
      }
      if (total < 3 || on < total * 0.7) return;
      // the copy it overlaps most; drop whichever of the two ranks lower
      let j = -1, most = 0;
      for (const [o, n] of with_) if (n > most) { most = n; j = o; }
      if (j >= 0 && rank(i) <= rank(j)) drop[i] = 1;
    });
    const keep = this.lines.map((_, i) => i).filter((i) => !drop[i]);
    this.lines = keep.map((i) => this.lines[i]);
    this.way = Int8Array.from(keep.map((i) => this.way[i]));
    this.dropped = this.lines.length ? drop.reduce((a, b) => a + b, 0) : 0;
  }
  /** how many duplicate track pieces were dropped (for the audit) */
  dropped = 0;

  /**
   * Every track takes its direction from the street it lies in: off its centre line, a track carries the trams
   * of the lane it sits in, keeping right like the cars there (measured: with the partner rule alone a quarter
   * of tram running was against the traffic, head-on into it). Tracks no street runs along keep the partner rule.
   */
  orient(st: Streets) {
    if (this.net.oriented) return 0;
    this.net.oriented = true;
    const CELL = 20, grid = new Map<number, number[]>();
    const key = (x: number, y: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(y / CELL) + 5000;
    for (let i = 0; i < st.segA.length; i++) {
      const a = st.segA[i], b = st.segB[i];
      if (!st.roadTwoWay[st.segRoad[i]]) continue;
      const l = hyp(st.x[b] - st.x[a], st.y[b] - st.y[a]);
      for (let d = 0; d <= l; d += 8) {
        const t = l ? d / l : 0, k = key(st.x[a] + (st.x[b] - st.x[a]) * t, st.y[a] + (st.y[b] - st.y[a]) * t);
        const list = grid.get(k) ?? []; if (!list.length) grid.set(k, list);
        if (list[list.length - 1] !== i) list.push(i);
      }
    }
    let set = 0;
    this.lines.forEach((l, i) => {
      let vote = 0, votes = 0;
      for (let k = 0; k < l.x.length - 1; k++) {
        const len = l.s[k + 1] - l.s[k];
        if (len < 0.5) continue;
        const ux = (l.x[k + 1] - l.x[k]) / len, uy = (l.y[k + 1] - l.y[k]) / len;
        for (let d = Math.min(1, len / 2); d < len; d += 3) {
          const px = l.x[k] + ux * d, py = l.y[k] + uy * d;
          let best = 6, off = 0;
          const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
          for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
            for (const q of grid.get((gx + 5000) * 10000 + gy + 5000) ?? []) {
              const a = st.segA[q], b = st.segB[q];
              const vx = st.x[b] - st.x[a], vy = st.y[b] - st.y[a], m = hyp(vx, vy);
              if (m < 1 || Math.abs((ux * vx + uy * vy) / m) < 0.9) continue;
              const t = Math.max(0, Math.min(m, ((px - st.x[a]) * vx + (py - st.y[a]) * vy) / m));
              const qx = st.x[a] + (vx / m) * t, qy = st.y[a] + (vy / m) * t;
              const dist = hyp(px - qx, py - qy);
              if (dist >= best) continue;
              best = dist;
              // right of the centre line when moving along the points (right normal, y south, is (-uy, ux))
              off = (px - qx) * -uy + (py - qy) * ux;
            }
          }
          if (Math.abs(off) > 0.6) { vote += off > 0 ? 1 : -1; votes++; }
        }
      }
      // the street decides where it is clear (cars keep right in it; a tram against them meets them head-on);
      // the parallel-partner rule only stands for tracks no street runs along
      if (Math.abs(vote) >= 2 && Math.abs(vote) >= votes * 0.6) { const w = vote > 0 ? 1 : -1; if (this.way[i] !== w) set++; this.way[i] = w; }
    });
    return set;
  }

  /** The tracks as the trams run them (after orient): each line's points and the way trams go along it (1 along the
   *  points, -1 against, 0 both), for Streets.markTramLanes. */
  tracks() { return { lines: this.lines, way: this.way }; }

  /** How far ahead (m, along its heading) the nearest tram running the same way stands, within the headway and 6 m
   *  of the line ahead of the front at (x, y) heading (hx, hy); Infinity when none does. */
  private leadGap(t: Tram, x: number, y: number, hx: number, hy: number) {
    let best = Infinity;
    this.leadV = Infinity;
    for (const o of this.trams) {
      if (o === t || !o.active) continue;
      const b = o.bodies[o.bodies.length - 1];
      if (Math.cos(o.bodies[0].h - t.bodies[0].h) < 0.85) continue;
      const ox = b.x - x, oy = b.y - y, along = ox * hx + oy * hy;
      if (along <= 0 || along >= Math.min(best, this.headway) || Math.abs(-ox * hy + oy * hx) > 6) continue;
      best = along; this.leadV = o.v;
    }
    return best;
  }
  /** the speed of the tram leadGap last found ahead (Infinity: none) */
  private leadV = Infinity;

  /** Points along the track ahead of a tram's front, every `step` m for 24 m (within its current piece). */
  private pathAhead(t: Tram, out: Float64Array, step: number) {
    const p = { x: 0, y: 0, hx: 0, hy: 0 };
    let n = 0;
    // a tram stopping at a red light goes no further than its stop line: nobody gives way to it beyond
    // (twelve steps on: 24 m at 2 m a step, 42 m at a full speed's 3.5, see Traffic's prediction)
    const reach = Math.min(TRAM_AHEAD ? 12 * step : 24, this.lightAhead(t));
    // (on along the pieces of track it will take: the OSM ways are short, and a path that ended with its piece let
    // cars into the way of a tram coming round from the next one)
    let line = t.line, dir = t.dir, s = t.s;
    for (let d = 0; d <= reach && n * 2 + 1 < out.length; d += step) {
      let l = this.lines[line];
      for (let guard = 0; (s < 0 || s > l.len) && guard < 4 && TRAM_AHEAD; guard++) {
        const atEnd = s > l.len, over = atEnd ? s - l.len : -s, e = this.nextPiece(line, atEnd);
        if (!e) break;
        line = e.line; dir = e.atStart ? 1 : -1; l = this.lines[line];
        s = e.atStart ? over : l.len - over;
      }
      if (s < 0 || s > l.len) break;
      this.point(l, s, p);
      out[n * 2] = p.x; out[n * 2 + 1] = p.y; n++;
      s += step * dir;
    }
    return n;
  }

  private point(l: Line, s: number, out: { x: number; y: number; hx: number; hy: number }) {
    s = Math.max(0, Math.min(l.len, s));
    let k = 1;
    while (k < l.s.length - 1 && l.s[k] < s) k++;
    const t = (s - l.s[k - 1]) / Math.max(1e-6, l.s[k] - l.s[k - 1]);
    out.x = l.x[k - 1] + (l.x[k] - l.x[k - 1]) * t;
    out.y = l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t;
    const d = hyp(l.x[k] - l.x[k - 1], l.y[k] - l.y[k - 1]) || 1;
    out.hx = (l.x[k] - l.x[k - 1]) / d; out.hy = (l.y[k] - l.y[k - 1]) / d;
  }

  private spawn(t: Tram, fx: number, fy: number, obstacles?: Obstacles) {
    // a line near the focus, long enough to lay the whole tram behind its front
    // the OSM ways are short pieces: choose among the ones long enough, within reach of the focus
    const cands: number[] = [];
    for (let i = 0; i < this.lines.length; i++) {
      const l = this.lines[i];
      if (l.len < TRAM_LENGTH + 10) continue;
      const mid = l.x.length >> 1;
      const d = hyp(l.x[mid] - fx, l.y[mid] - fy);
      if (d < this.bubble * 0.9 && d > Math.max(60, this.hideBeyond - 40)) cands.push(i);
    }
    if (!cands.length) return;
    const p0 = { x: 0, y: 0, hx: 0, hy: 0 };
    for (let tries = 0; tries < 12; tries++) {
      const i = cands[this.rng.int(cands.length)];
      const l = this.lines[i];
      const mid = l.x.length >> 1;
      // not on top of another tram (nor, with a headway, within it)
      if (this.trams.some((o) => o.active && hyp(o.bodies[0].x - l.x[mid], o.bodies[0].y - l.y[mid]) < Math.max(80, this.headway))) continue;
      t.line = i; t.dir = this.way[i] || (this.rng.next() < 0.5 ? 1 : -1);
      t.s = t.dir > 0 ? TRAM_LENGTH + 2 + this.rng.range(0, l.len - TRAM_LENGTH - 4) : this.rng.range(2, l.len - TRAM_LENGTH - 2);
      // the front and the whole body out of sight: a tram never appears in view
      this.point(l, t.s, p0); const a0 = hyp(p0.x - fx, p0.y - fy);
      this.point(l, t.s - TRAM_LENGTH * t.dir, p0);
      if (Math.min(a0, hyp(p0.x - fx, p0.y - fy)) < this.hideBeyond) continue;
      t.v = this.rng.range(3, 7); t.dwell = 0; t.nextStop = this.rng.range(150, 500);
      // trail: back along the line from the front
      t.trail.length = 0;
      const p = { x: 0, y: 0, hx: 0, hy: 0 };
      for (let b = TRAM_LENGTH + 3; b >= 0; b -= 1) { this.point(l, t.s - b * t.dir, p); t.trail.push(p.x, p.y); }
      // ... and never on top of anything (cars stood inside trams that appeared round them, out of sight but in the
      // city view from above)
      if (TRAM_OUTLINE && obstacles) { this.pose(t); if (!this.clearOf(t, obstacles, 0.5)) continue; }
      t.holds.clear();
      // (HOLD_WAY) never past the place to wait at before a light that is not green, nor too close to it to stop there:
      // one that appeared 6 m short of it as the amber came on ran on to the line and stood there at red, its tail
      // across the junction behind; a little short of it, it appears slower
      if (HOLD_WAY && this.sig && this.lights) {
        let past = false;
        this.measure(t);
        this.eachLight(t, (c, key, dl) => {
          if (this.sig!.light(c.ctrl, c.group) === Light.Green) return;
          const dh = dl - this.holdBack(t, c, key, dl);
          if (dh < -1 && dl > 0) past = true;
          else t.v = Math.min(t.v, Math.sqrt(2 * DEC * Math.max(0, dh - 0.5)));
        });
        if (past) continue;
      }
      t.active = true;
      return;
    }
  }

  /**
   * How far the tram's front piece (its first 4.4 m, its drawn width) can run on along its track before its outline,
   * `pad` m wider each side, meets the body b (whose centre is `along` m ahead of the front, straight): 0 when it
   * touches already, -1 when it never does within 40 m.
   */
  private contact(t: Tram, b: Body, along: number, pad: number) {
    const p = trackP;
    const l = this.lines[t.line], m = b.module ?? b, bl = b.module ? b.moduleLen! : outlineLength(b.id), bw = outlineWidth(b.id);
    for (let d = Math.max(0, Math.floor(along - 6)); d <= Math.min(40, along + 6); d++) {
      this.trackAt(l, t.s + (d - TRAM_PIECE / 2) * t.dir, p);
      const h = Math.atan2(p.hy * t.dir, p.hx * t.dir);
      if (overlapDepth(p.x, p.y, h, TRAM_PIECE, TRAM_WIDTH, m.x, m.y, m.h, bl, bw, pad) > 0) return d;
    }
    return -1;
  }

  /** A point on the line, carried on straight past its ends (the next piece of track is not known here). */
  private trackAt(l: Line, s: number, out: { x: number; y: number; hx: number; hy: number }) {
    this.point(l, s, out);
    const over = s < 0 ? s : s > l.len ? s - l.len : 0;
    if (over) { out.x += out.hx * over; out.y += out.hy * over; }
  }

  /** A body (not a tram) that one of the tram's modules would overlap by over 0.1 m, deeper than it does now, once the
   *  tram has run `ds` m on (each module then between the points of the trail its ends will be at; the first module's
   *  front end on the track ahead): its id, or 0. */
  private flankHit(t: Tram, ds: number, obstacles: Obstacles) {
    this.measure(t);
    const a = flankA, b = flankB, l = this.lines[t.line];
    let hit = 0;
    TRAM_MODULES.forEach((m, i) => {
      if (hit) return;
      const front = m.back - m.len / 2 - ds, rear = m.back + m.len / 2 - ds;
      if (front >= 0) this.behind(t, front, a); else { this.trackAt(l, t.s - front * t.dir, trackP); a.x = trackP.x; a.y = trackP.y; }
      this.behind(t, rear, b);
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, h = Math.atan2(a.y - b.y, a.x - b.x), p = t.modules[i];
      obstacles.near(x, y, m.len / 2 + 4, (o) => {
        if (hit || o.id >= 16_000_000) return;
        const bl = outlineLength(o.id), bw = outlineWidth(o.id);
        const after = overlapDepth(x, y, h, m.len, TRAM_WIDTH, o.x, o.y, o.h, bl, bw);
        if (after > 0.1 && after > overlapDepth(p.x, p.y, p.h, m.len, TRAM_WIDTH, o.x, o.y, o.h, bl, bw) + 1e-4) hit = o.id;
      });
    });
    if (hit) { if (hit !== t.waitOn) { t.waitOn = hit; t.waitFor = 0; } }
    return hit;
  }

  /** None of the tram's five modules (its width) overlaps a body that is not its own, `pad` m each side. */
  private clearOf(t: Tram, obstacles: Obstacles, pad: number) {
    let clear = true;
    t.modules.forEach((p, i) => {
      if (!clear) return;
      const len = TRAM_MODULES[i].len;
      obstacles.near(p.x, p.y, len / 2 + 4, (b) => {
        if (!clear || t.bodies.includes(b)) return;
        const m = b.module ?? b;
        if (overlapDepth(p.x, p.y, p.h, len, TRAM_WIDTH, m.x, m.y, m.h, b.module ? b.moduleLen! : outlineLength(b.id), outlineWidth(b.id), pad) > 0) clear = false;
      });
    });
    return clear;
  }

  /** Front of tram moves on; at the end of a line it takes the straightest connection, or turns back. */
  /** The piece of track a tram takes on at the end (atEnd) or start of `line`: the straightest connection, keeping
   *  right (never onto a track that runs the other way, if there is any other choice), or null (a dead end). */
  private nextPiece(line: number, atEnd: boolean): End | null {
    const l = this.lines[line];
    const k = atEnd ? l.x.length - 1 : 0;
    const kp = atEnd ? l.x.length - 2 : 1;
    const hx = l.x[k] - l.x[kp], hy = l.y[k] - l.y[kp], hl = hyp(hx, hy) || 1;
    let best: End | null = null, bestCos = 0.5;
    const ends = this.ends[line][atEnd ? 1 : 0];
    const rightWay = ends.filter((e) => !this.way[e.line] || this.way[e.line] === (e.atStart ? 1 : -1));
    for (const e of rightWay.length ? rightWay : ends) {
      const m = this.lines[e.line];
      const q = e.atStart ? 0 : m.x.length - 1, q2 = e.atStart ? 1 : m.x.length - 2;
      const ex = m.x[q2] - m.x[q], ey = m.y[q2] - m.y[q], el = hyp(ex, ey) || 1;
      const cos = (hx * ex + hy * ey) / (hl * el);
      if (cos > bestCos) { bestCos = cos; best = e; }
    }
    return best;
  }

  private advance(t: Tram, ds: number) {
    let l = this.lines[t.line];
    t.s += ds * t.dir;
    t.odo += ds;
    let guard = 0;
    while ((t.s > l.len || t.s < 0) && guard++ < 4) {
      const atEnd = t.s > l.len;
      const over = atEnd ? t.s - l.len : -t.s;
      const best = this.nextPiece(t.line, atEnd);
      if (!best) {
        // a dead end is where the mapped area cuts the line off (real lines end in loops): the tram leaves
        // and another appears elsewhere. Turning back would drive it into whatever queues behind it. In sight
        // of the camera it waits at the end of the track instead, and leaves once out of view.
        const p = { x: 0, y: 0, hx: 0, hy: 0 };
        this.point(l, atEnd ? l.len : 0, p);
        // (at most 30 s: it stands in the street, and the cars behind it must not wait for ever)
        if (hyp(p.x - this.fx, p.y - this.fy) < this.hideBeyond && t.endWait < 30) { t.s = atEnd ? l.len : 0; t.v = 0; t.dwell = 2; t.endWait += 2; return; }
        t.endWait = 0;
        t.active = false;
        return;
      }
      t.line = best.line; l = this.lines[t.line];
      t.dir = best.atStart ? 1 : -1;
      t.s = best.atStart ? over : l.len - over;
    }
  }

  update(dt: number, fx: number, fy: number, obstacles: Obstacles) {
    // trams run on the street, never in a tunnel: they meet only what is on the street
    obstacles.level = obstacles.underAt ? 0 : null;
    this.updateOn(dt, fx, fy, obstacles);
    obstacles.level = null;
  }

  private updateOn(dt: number, fx: number, fy: number, obstacles: Obstacles) {
    const p = { x: 0, y: 0, hx: 0, hy: 0 };
    this.fx = fx; this.fy = fy;
    for (const t of this.trams) {
      if (!t.active) { this.spawn(t, fx, fy, obstacles); if (!t.active) continue; }
      if (!t.active) continue;
      const l = this.lines[t.line];
      this.point(l, t.s, p);
      const hx = p.hx * t.dir, hy = p.hy * t.dir;
      if (hyp(p.x - fx, p.y - fy) > this.bubble) { t.active = false; continue; }
      // anything standing in the swept path ahead (not our own bodies): stop short of it
      let gap = 40, blocker = 0, bx = 0, by = 0, bv = 0;
      // Trams have priority (as in the Highway Code): traffic predicts a tram's path and gives way before its
      // tracks. A tram queues behind traffic going its own way and brakes for anything close in front of it.
      obstacles.near(p.x + hx * 15, p.y + hy * 15, 22, (b) => {
        if (t.bodies.includes(b)) return;
        const ox = b.x - p.x, oy = b.y - p.y;
        const along = ox * hx + oy * hy, side = Math.abs(-ox * hy + oy * hx);
        const dir = Math.cos(b.h) * hx + Math.sin(b.h) * hy, same = dir > 0.5;
        // an oncoming car is in the way until there is real clearance: tram 1.2 + car 0.9 m half widths (1.75
        // let a tram set off while a car edging aside for it was still 1.8 m off: they brushed). Crossing cars
        // keep 1.75: wider made trams stop across junctions for cars waiting beside the tracks, and lock them
        // crossing / oncoming: they give way, but anything already standing in the path is braked for in time
        // (a stop from full speed takes ~14 m; 9 m was too late, and the tram ran into it)
        const near = Math.max(9, (t.v * t.v) / (2 * DEC * 1.8) + 8);
        if (TRAM_OUTLINE) {
          // what the tram's front would meet as it runs on along its track (on a curve, as the track bends), its
          // drawn width against the other's outline: a straight line 1.75 m either side of the front missed cars
          // standing across the track with their noses or tails, and passed oncoming cars 1.75 to 2.25 m off, through
          // their sides (car and tram outlines were drawn inside each other 98 times in an hour of six drives)
          if (along < -6 || along > 42 || (!same && along > near + 4)) return;
          // (a margin only for what stands across the track: alongside, the map's lanes lie 2.2 m from a track, a car
          // there passes a tram 0.075 m clear, and on parallel tracks two trams pass 0.6 m apart)
          const dc = this.contact(t, b, along, same || dir < -0.7 || b.id >= 16_000_000 ? 0 : 0.15);
          if (dc < 0 || (!same && dc > near)) return;
          if (dc - 0.5 < gap) { gap = dc - 0.5; blocker = b.id; bx = b.x; by = b.y; bv = b.v; }
          return;
        }
        if (along < -1 || along > 40 || side > (dir < -0.7 ? ONCOMING_CLEAR : 1.75)) return;
        if (!same && along > near) return;
        if (along - 3 < gap) { gap = along - 3; blocker = b.id; bx = b.x; by = b.y; bv = b.v; }
      });
      // deadlock breaker: standing for long behind the same traffic car (not at a stop), the car goes
      if (blocker && t.v < 0.2 && t.dwell <= 0) {
        if (blocker === t.waitOn) t.waitFor += dt; else { t.waitOn = blocker; t.waitFor = 0; }
        // only where nobody is watching: in view, a car never just disappears
        if (t.waitFor > 8 && blocker < 16_000_000 && this.onBlocked && hyp(p.x - fx, p.y - fy) > this.retireBeyond && hyp(bx - fx, by - fy) > this.retireBeyond) { this.onBlocked(blocker); t.waitFor = 0; }
        // face to face with another tram on one track (one came onto it against its direction, with no other way
        // on at a junction): after a while the one running against its track reverses, as trams do at a stub end
        if (t.waitFor > 8 && blocker >= 16_000_000) {
          const o = this.trams[Math.floor(blocker / 16) - 1_000_000];
          if (o && o !== t && o.active && o.v < 0.2 && Math.cos(o.bodies[0].h - t.bodies[0].h) < -0.7) {
            const wrong = (x: Tram) => (this.way[x.line] && this.way[x.line] !== x.dir ? 1 : 0);
            const me = wrong(t), them = wrong(o);
            // the wrong-way one turns back; if neither (or both) is, the one with the lower id
            const mine = me !== them ? me > them : t.bodies[0].id < o.bodies[0].id;
            // (if the one whose turn it is can't, the other does)
            // (TURN_CLEAR: if neither may, a car standing before both new fronts, the one whose turn it is turns round
            // all the same after 20 s: two trams face to face stood for good at Largo Cairoli, their queues behind them)
            const anyway = t.waitFor > 20;
            if (mine ? this.reverse(t, obstacles) || this.reverse(o, obstacles) || (anyway && this.reverse(t, obstacles, true)) : false) { t.waitFor = 0; t.waitOn = 0; continue; }
          }
        }
      } else { t.waitOn = 0; t.waitFor = 0; }
      // (TRAM_REACT) a moving car predicted in front of the nose within 2 s
      if (TRAM_REACT) {
        let pred = false;
        obstacles.near(p.x + hx * 12, p.y + hy * 12, 22, (b) => {
          if (pred || t.bodies.includes(b) || b.id >= 16_000_000 || b.v < 0.5) return;
          const bhx = Math.cos(b.h), bhy = Math.sin(b.h);
          for (let k = 0; k <= 20; k++) {
            const q = k * 0.1, cx = b.x + bhx * b.v * q - (p.x + hx * t.v * q), cy = b.y + bhy * b.v * q - (p.y + hy * t.v * q);
            const along = cx * hx + cy * hy, side = Math.abs(-cx * hy + cy * hx);
            if (along > -2 && along < 6 && side < 2.2) { pred = true; return; }
          }
        });
        t.react = pred ? t.react + dt : 0;
      }
      // tell the car it waits for: that car may move off its tracks (it would otherwise see the tram as a wall
      // across its path and wait for the tram, which waits for it)
      const wf = t.v < 0.2 ? t.waitOn : 0;
      for (const b of t.bodies) b.waitingFor = wf;
      let target = VMAX;
      if (this.headway > 0) {
        const g = this.leadGap(t, p.x, p.y, hx, hy);
        if (g < this.headway * 0.67 && hyp(p.x - fx, p.y - fy) > this.hideBeyond) { t.active = false; continue; }
        // (HOLD_WAY) behind a tram standing at a light or a stop it closes up, as trams queue there: its own way ahead and
        // the junctions it must keep clear hold it (see anyBoxAhead). Held a third of the headway back, 60 m, a tram stood
        // where that fell, at Largo Paolo D'Ancona across the junction, and its queue of cars behind it, for minutes,
        // once the trams waited at the lights' places to wait at (tools/audit/junction-watch.ts)
        if (g < this.headway && !(HOLD_WAY && this.leadV < 1)) target = VMAX * Math.min(1, Math.max(0, (g - this.headway / 3) / (this.headway * 0.67)));
      }
      if (t.dwell > 0) { t.dwell -= dt; target = 0; }
      else if (t.nextStop < 30) target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, t.nextStop - 2)));
      target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, gap - 4)));
      // a lit junction it can't clear: something stands beyond it too close for the whole tram to get across, so it
      // waits at the line, as a red (at Via Carducci trams queued behind a car through the junction, every green of
      // the cross street went to trams standing across it, and its queue stood for good; TRAM_BOX=0: they go in)
      const box = TRAM_BOX && blocker && bv < 0.5 ? Math.min(this.boxAhead(t, gap), TRAM_BOX_ALL ? this.anyBoxAhead(t, gap) : Infinity) : Infinity;
      // a red light ahead (see obeySignals); and the tram calls the next light for priority (Signals.call), unless
      // it waits for room beyond (its green would only hold the cross street)
      if (box === Infinity) this.callLight(t);
      this.commitLights(t);
      const red = Math.min(this.lightAhead(t), box);
      if (red < Infinity) target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, red - 0.5)));
      // service braking; with something close in front, the emergency (track) brake: a car that pulls in just
      // ahead must never be driven into
      const emergency = TRAM_REACT && t.react >= 0.7;
      if (emergency) target = 0;
      const brake = gap < 8 || emergency ? 6 : DEC * 1.8;
      t.v = t.v < target ? Math.min(target, t.v + ACC * dt) : Math.max(target, t.v - brake * dt);
      const ds = t.v * dt;
      // its flanks: a step that would put one of its pieces behind the front into a car it was clear of (one standing
      // by the inside of a curve that the last modules cut, where the front had passed it) is not taken: it stands
      if (TRAM_OUTLINE && ds > 0 && this.flankHit(t, ds, obstacles)) { t.v = 0; continue; }
      t.nextStop -= ds;
      // the approach above stops 2 m short of the stop: arriving there (or past) starts the dwell
      // (a stop only where the whole tram stands clear of every junction's box: it dwelt wherever its count ran out,
      // and at 17% of the places its body stood in a junction, the commonest stall of the trips, the good driver's
      // too, Via Vitruvio at Via Settembrini, Foro Buonaparte at Largo Maria Callas, tools/audit/simworld-*; the stop
      // moves on 5 m at a time, at most 150 m)
      if (TRAM_KEEP_CLEAR && t.nextStop <= 30 && t.nextStop > 2.2 && !t.stopChecked) {
        t.stopChecked = true;
        let k = 0;
        while (k < 30 && !this.bodyClear(t, t.nextStop - 2 + k * 5)) k++;
        if (k > 0) t.nextStop += k * 5;
      }
      if (t.nextStop <= 2.2 && t.dwell <= 0) {
        if (TRAM_KEEP_CLEAR && !this.bodyClear(t, 0)) t.nextStop += 5;
        else { t.dwell = this.rng.range(12, 22); t.nextStop = this.rng.range(320, 600); t.stopChecked = false; }
      }
      this.advance(t, ds);
      if (!t.active) continue;
      // trail of the front, one point a metre: the last point is the live front; once it is a metre past the
      // last fixed point it stays, and a new live point starts. (Measuring from the live point itself never
      // reached a metre: the trail stopped growing, and the modules and bodies were laid along a straight line
      // back to where the tram appeared, across pavements and through cars.)
      this.point(this.lines[t.line], t.s, p);
      const n = t.trail.length;
      if (n < 4 || hyp(p.x - t.trail[n - 4], p.y - t.trail[n - 3]) >= 1) {
        t.trail.push(p.x, p.y);
        if (t.trail.length > (TRAM_LENGTH + 8) * 2) t.trail.splice(0, 2);
      } else { t.trail[n - 2] = p.x; t.trail[n - 1] = p.y; }
      this.pose(t);
    }
  }

  /**
   * Turns a standing tram round: its rear becomes its front (the model is the same both ways round: a cab at each
   * end, modules mirrored), and it drives back along its track. Only when its rear is on the same track piece.
   */
  private reverse(t: Tram, obstacles?: Obstacles, anyway = false) {
    // (as it was, to put back if the tram turned round would stand in something: see the end)
    const was = { line: t.line, dir: t.dir, s: t.s, trail: t.trail.slice(), v: t.v, dwell: t.dwell };
    t.holds.clear();
    // where the tram stands, front to rear, a point a metre (the trail it will have, turned round: see below)
    this.measure(t);
    const body: number[] = [], q = { x: 0, y: 0 };
    for (let b = 0; b <= TRAM_LENGTH; b++) { this.behind(t, b, q); body.push(q.x, q.y); }
    let l = this.lines[t.line];
    let s = t.s - TRAM_LENGTH * t.dir;
    if (s < 0 || s > l.len) {
      // the rear is on another piece of track: find the piece under it, running the way the tram will now go
      const rx = TURN_TRAIL ? body[body.length - 2] : t.trail[0], ry = TURN_TRAIL ? body[body.length - 1] : t.trail[1];
      const f = t.bodies[0], hx = -Math.cos(f.h), hy = -Math.sin(f.h);
      let best = 1.5, bi = -1, bs = 0, bd = 1;
      this.lines.forEach((m, i) => {
        for (let k = 0; k < m.x.length - 1; k++) {
          const vx = m.x[k + 1] - m.x[k], vy = m.y[k + 1] - m.y[k], len = hyp(vx, vy);
          if (len < 0.1) continue;
          const tt = Math.max(0, Math.min(len, ((rx - m.x[k]) * vx + (ry - m.y[k]) * vy) / len));
          const d = hyp(m.x[k] + (vx / len) * tt - rx, m.y[k] + (vy / len) * tt - ry);
          const along = (vx * hx + vy * hy) / len;
          if (d < best && Math.abs(along) > 0.8) { best = d; bi = i; bs = m.s[k] + tt; bd = along > 0 ? 1 : -1; }
        }
      });
      if (bi < 0) return false;
      t.line = bi; l = this.lines[bi]; s = bs;
      t.dir = bd as 1 | -1;
    } else t.dir = -t.dir as 1 | -1;
    t.s = s;
    // the trail, from the new rear (old front) to the new front (old rear), one point a metre: where the tram stood,
    // turned round (with 3 m more past its old front). Laid anew along the piece of track under its rear, a tram whose
    // rear stood on a short piece piled up its modules at that piece's end: 35 m of tram drawn in 5, its first module
    // sticking out over the car that queued behind it (Corso Magenta). TURN_TRAIL=0: laid along the piece, as before.
    t.trail.length = 0;
    const p = { x: 0, y: 0, hx: 0, hy: 0 };
    if (TURN_TRAIL) {
      const f = t.bodies[0], ux = Math.cos(f.h), uy = Math.sin(f.h);
      for (let b = 3; b >= 1; b--) t.trail.push(body[0] + ux * b, body[1] + uy * b);
      t.trail.push(...body);
    } else for (let b = TRAM_LENGTH + 3; b >= 0; b -= 1) { this.point(l, t.s - b * t.dir, p); t.trail.push(p.x, p.y); }
    t.v = 0; t.dwell = 0;
    this.pose(t);
    // laid along the track from its old rear, a tram whose rear stood on a curve or another piece of track can land a
    // little aside of where it stood, onto a car beside it: then it does not turn round (a car stood inside one at
    // Largo Cairoli for 6 s)
    // ... nor where a car stands within 8 m before its new front, on its track: it would wait on that car, nose to nose,
    // the car's way back held by the queue it waited in behind the tram's old rear (Largo Paolo D'Ancona, 7 min)
    if ((TRAM_OUTLINE && obstacles && !this.clearOf(t, obstacles, 0)) || (TURN_CLEAR && !anyway && obstacles && this.carBefore(t, obstacles))) {
      t.line = was.line; t.dir = was.dir as 1 | -1; t.s = was.s; t.trail = was.trail; t.v = was.v; t.dwell = was.dwell;
      this.pose(t);
      return false;
    }
    return true;
  }

  /** A body not a tram's stands within 8 m before the tram's front, within its half width and a car's of its track. */
  private carBefore(t: Tram, obstacles: Obstacles) {
    const p = { x: 0, y: 0, hx: 0, hy: 0 };
    let hit = false;
    for (let d = 1; d <= 8 && !hit; d += 1) {
      this.alongWay(t, d, p);
      obstacles.near(p.x, p.y, 3, (b) => { if (!hit && b.id < 16_000_000 && hyp(b.x - p.x, b.y - p.y) < 2.2) hit = true; });
    }
    return hit;
  }

  /** cumulative distance back along the trail from the front, per trail point (newest first), for `behind` */
  private cum = new Float64Array(256);
  private cumN = 0;

  /** Measures the trail once per pose (it was walked from the front for each of the 26 points a tram places). */
  private measure(t: Tram) {
    const tr = t.trail, n = tr.length / 2;
    if (this.cum.length < n) this.cum = new Float64Array(n * 2);
    this.cum[0] = 0;
    for (let j = 1; j < n; j++) {
      const k = tr.length - 2 * j;
      this.cum[j] = this.cum[j - 1] + hyp(tr[k] - tr[k - 2], tr[k + 1] - tr[k - 1]);
    }
    this.cumN = n;
  }

  /** Point on the trail `back` metres behind the front (after `measure`). */
  private behind(t: Tram, back: number, out: { x: number; y: number }) {
    const tr = t.trail, c = this.cum, n = this.cumN;
    if (n < 2 || back >= c[n - 1]) { out.x = tr[0]; out.y = tr[1]; return; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid] <= back) lo = mid; else hi = mid; }
    // between trail points lo and lo + 1 counted from the front
    const k = tr.length - 2 - 2 * lo, seg = c[lo + 1] - c[lo];
    const f = (back - c[lo]) / (seg || 1);
    out.x = tr[k] + (tr[k - 2] - tr[k]) * f; out.y = tr[k + 1] + (tr[k - 1] - tr[k + 1]) * f;
  }

  private pose(t: Tram) {
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    this.measure(t);
    TRAM_MODULES.forEach((m, i) => {
      this.behind(t, m.back - m.len / 2, a);
      this.behind(t, m.back + m.len / 2, b);
      const pose = t.modules[i];
      pose.x = (a.x + b.x) / 2; pose.y = (a.y + b.y) / 2; pose.h = Math.atan2(a.y - b.y, a.x - b.x);
    });
    // eight car-sized bodies along the length, for sensors, traffic and collisions
    for (let k = 0; k < t.bodies.length; k++) {
      this.behind(t, 2.2 + k * 4.4, a);
      this.behind(t, 2.2 + k * 4.4 + 1, b);
      const body = t.bodies[k];
      body.x = a.x; body.y = a.y; body.h = Math.atan2(a.y - b.y, a.x - b.x); body.v = t.v;
    }
  }

  addTo(obstacles: Obstacles) {
    for (const t of this.trams) if (t.active) for (const b of t.bodies) obstacles.add(b);
  }
}
