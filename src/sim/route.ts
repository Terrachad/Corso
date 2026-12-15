// A planned route turned into a drivable lane line: shifted into the right-hand lane on two-way
// streets, every bend replaced by a circular arc a car can follow, resampled every 2 m.
import type { Streets } from './streets';
import { hyp } from './fmath';
import { bodyOnRoad, CAR } from './vehicle';
import { ON_STREET, ON_DECK, ON_BOTH } from './surface';
import { LOW_DECK } from './decks';

const STEP = 2;

/** the speed limit where the map gives none: Italy's urban 50 km/h (m/s; the car's top speed, CAR.vmax) */
export const URBAN_LIMIT = 13.9;

/** Drivable surface used to validate turning arcs (set once by whoever builds the world). */
let ROAD: { isRoad(x: number, y: number): boolean; isRoadOn?(x: number, y: number, on: number): boolean } | null = null;
/** (the road of one level, for the body tests: Surface.isRoadOn through a reused view) */
const LEVEL_VIEW = { on: 3, isRoad(x: number, y: number) { return ROAD!.isRoadOn ? ROAD!.isRoadOn(x, y, this.on) : ROAD!.isRoad(x, y); } };
/** audits: corners whose arc was cut short or not found (tools/audit/tightplans.ts) */
export const ROUTE_DEBUG = { on: false, corners: [] as Record<string, number | boolean>[] };
export function setRouteSurface(r: { isRoad(x: number, y: number): boolean; isRoadOn?(x: number, y: number, on: number): boolean } | null) { ROAD = r; }

/** the room a lane line keeps to the kerb where the street has it (half a car and 0.7 m), and the most it is eased for
 *  it (m); LANE_COMFORT=0 turns it off. Parked cars keep clear of the eased lanes (parking.ts) */
export const COMFORT_KERB = 1.6;
export const COMFORT_MAX = (globalThis as any).process?.env?.LANE_COMFORT === '0' ? 0 : 0.5;
/** on the inside of a tight turn (under 12 m radius): the room kept, and the most the line is eased for it */
const COMFORT_TURN = 2.2, COMFORT_TURN_MAX = (globalThis as any).process?.env?.TURN_COMFORT === '0' ? 0 : 0.8;
/** A/B switch: TRAM_LANE_MOVE=0 keeps every car lane where the street's width puts it (see Streets.markTramLanes) */
const TRAM_LANE_MOVE = (globalThis as any).process?.env?.TRAM_LANE_MOVE !== '0';
/** the keep-on-road rule tests the whole body as the crash test does (bodyOnRoad); ROUTE_BODY=0: a band across the line only */
const ROUTE_BODY = (globalThis as any).process?.env?.ROUTE_BODY !== '0';
/**
 * the room a lane line keeps between the car's body and the kerb where the street has it (m, at the body's corners and
 * nose, the crash test's points), the most it is moved sideways for it where the body fits already (m), and the steps
 * it settles for where the street has less. 14 of a network's 25 kerb crashes in 300 trips came within 15 m after a
 * line that left under 0.3 m, and 96% of such places had the room within a metre sideways
 * (tools/audit/simworld-margins.ts, simworld-kerbfails.ts). LANE_MARGIN=0: as before.
 */
const MARGIN = Number((globalThis as any).process?.env?.LANE_MARGIN ?? 0.3), MARGIN_SHIFT = 0.8;
/** the sharpest bend (m) the margin's move may make where the line bent less (a car follows 3.5 m: World DRIVABLE) */
const BEND_FLOOR = 4;
/** the step (m) the line's body is walked at, between its samples (step 6) and for offRoadAt: a quarter metre (a kerb
 *  corner between two half-metre steps went unseen); LANE_WALK=0.5: as before */
const WALK = Number((globalThis as any).process?.env?.LANE_WALK ?? 0.25);
/** the last place along a line a car's centre reaches (m before its end): it arrives 9 m before (Agent.track), and a
 *  step's run on takes it under a metre further; LANE_END=0: the line walked to its very end, as before */
const ARRIVE_LAST = Number((globalThis as any).process?.env?.LANE_END ?? 8);
const MARGINS = [0.3, 0.2, 0.1, 0].filter((g) => g <= MARGIN);
/** the crash test's body (bodyOnRoad: its four corners and the middle of its nose) grown by g m each side and at each
 *  end; at 0, bodyOnRoad itself */
const GROWN: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]];
function bodyClear(road: { isRoad(x: number, y: number): boolean }, x: number, y: number, hx: number, hy: number, g: number) {
  if (g <= 0) return bodyOnRoad(road, x, y, hx, hy);
  const HL = CAR.length / 2 - 0.15 + g, HW = CAR.width / 2 - 0.1 + g;
  for (const [l, w] of GROWN) if (!road.isRoad(x + hx * HL * l - hy * HW * w, y + hy * HL * l + hx * HW * w)) return false;
  return true;
}

export class Route {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** cumulative distance at each sample */
  readonly s: Float64Array;
  readonly length: number;
  readonly nodes: number[];
  /** street names in driving order (deduplicated) */
  readonly streets: string[];
  /** sample index of each route node */
  readonly nodeSample: number[];
  /** tightest turning radius along the lane line (m); a car's front axle can't follow less than ~4.4 m */
  readonly minRadius: number;
  /** per sample: 1 on a ring (roundabout or gyratory) */
  readonly ring: Uint8Array;
  /** per sample: the speed limit there (m/s) */
  readonly vlim: Float32Array;
  /** per sample: 1 on a two-way road one lane wide, taken in turn */
  readonly oneLane: Uint8Array;
  /**
   * per sample: the ground its car reads (Surface ON_STREET, ON_DECK, ON_BOTH): a raised road's samples are on its deck,
   * or on both grounds where it is lower than LOW_DECK (near its foot). The level a car is fitted, sensed, scored and
   * met on (Streets.levelAt, obstacles.ts levelsMeet).
   */
  readonly on: Uint8Array;
  /** per sample: the height of the road there (m): 0 on the street, a deck's height on a raised road */
  readonly z: Float32Array;
  /** distances along the route where it enters a ring from a street that isn't one (merges) */
  readonly merges: number[] = [];
  /** half the width of the ring street at each merge: the give-way line is that far before the merge node */
  readonly mergeHalfW: number[] = [];

  constructor(streets: Streets, nodes: number[], names: string[] = []) {
    this.nodes = nodes;
    const seen: string[] = [];
    const n = nodes.length;
    // per segment: direction, right normal, lane offset
    const ux: number[] = [], uy: number[] = [], len: number[] = [], lane: number[] = [];
    // (the shift each piece's lane took to keep within its asphalt, NaN where the piece is too short to measure, and its road)
    const fitShift: number[] = [], fitRoad: number[] = [];
    for (let i = 0; i + 1 < n; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const road = streets.roadBetween(a, b);
      const w = road >= 0 ? streets.roadWidth[road] : 6;
      // a carriageway of a divided road keeps right like half of a two-way street (see Streets.findTwins)
      const two = road >= 0 ? streets.roadTwoWay[road] || streets.keepsRight(a, b) : 1;
      // ~1 m of kerb margin on a 6.5 m street; narrow two-way streets keep just right of centre so
      // oncoming cars pass ~1.6 m apart instead of meeting head-on on the centre line
      // (off the track of trams coming the other way, where the map put the lane on it: Streets.markTramLanes)
      const moved = TRAM_LANE_MOVE ? streets.tramLaneOf(a, b) : NaN;
      let off = Number.isNaN(moved) ? laneOffset(w, two) : moved;
      // (a one-way street with a bus lane: cars keep off it, right of the centre with the buses coming the other way
      // on their left, left of it with a bus lane on their right; only where both fit with parking, 9 m and over)
      if (Number.isNaN(moved) && !two && road >= 0 && w >= 9 && (streets.roadBus[road] === 1 || streets.roadBus[road] === 2)) {
        const sh = Math.min(1.6, w / 2 - 3.3);
        off = streets.roadBus[road] === 2 ? sh : -sh;
      }
      // (within the asphalt the street has, not the width it is mapped with: see laneInAsphalt)
      if (Number.isNaN(moved) && ROAD && LANE_FIT) {
        const fit = laneInAsphalt(streets, a, b, off, road >= 0 && !!streets.roadDeck?.[road]);
        fitShift.push(Number.isNaN(fit) ? NaN : fit - off); fitRoad.push(road);
        if (!Number.isNaN(fit)) off = fit;
      } else { fitShift.push(0); fitRoad.push(road); }
      lane.push(off);
      const nm = road >= 0 && streets.roadName[road] >= 0 ? names[streets.roadName[road]] : undefined;
      if (nm && seen[seen.length - 1] !== nm) seen.push(nm);
      const dx = streets.x[b] - streets.x[a], dy = streets.y[b] - streets.y[a];
      const l = hyp(dx, dy) || 1e-6;
      ux.push(dx / l); uy.push(dy / l); len.push(l);
    }
    this.streets = seen;
    // (a piece too short to measure takes the shift of the nearest measured piece of the same road, so a street's lane
    // moves as one: moved on one piece and not the next, short one, the line stepped sideways right after a corner and
    // bent under 3.5 m: Via Anselmo Ronchetti into Via Cerva, on 28 of 3,000 trips)
    for (let i = 0; i < fitShift.length; i++) {
      if (!Number.isNaN(fitShift[i])) continue;
      let best = NaN, bd = Infinity;
      for (const dir of [-1, 1]) for (let j = i + dir, d = 1; j >= 0 && j < fitShift.length && fitRoad[j] === fitRoad[i]; j += dir, d++) if (!Number.isNaN(fitShift[j])) { if (d < bd) { bd = d; best = fitShift[j]; } break; }
      if (!Number.isNaN(best) && best) lane[i] += best;
    }
    // the pieces on a deck (a raised road): the line is fitted, and its car tested, on the ground of its own level, so a
    // lane under a deck is never fitted onto the deck's surface above it, nor a deck's onto the street below
    const segDeck = new Uint8Array(Math.max(0, n - 1));
    let anyDeck = false;
    for (let k = 0; k + 1 < n; k++) { const rd = streets.roadBetween(nodes[k], nodes[k + 1]); if (rd >= 0 && streets.roadDeck?.[rd]) { segDeck[k] = 1; anyDeck = true; } }
    /** the ground a node's neighbourhood reads: street 1, deck 2 (high), both 3 (a deck low near its foot) */
    const nodeOn = (k: number) => {
      if (!anyDeck) return ON_STREET;
      let on = 0;
      for (const sg of [k - 1, k]) if (sg >= 0 && sg + 1 < n) on |= segDeck[sg] ? (streets.z[nodes[k]] < LOW_DECK ? ON_BOTH : ON_DECK) : ON_STREET;
      return on || ON_STREET;
    };
    // 1) lane vertices: where consecutive offset lines meet (right-hand normal with y south is (-uy, ux))
    const vx: number[] = [], vy: number[] = [];
    for (let k = 0; k < n; k++) {
      const node = nodes[k], X = streets.x[node], Y = streets.y[node];
      if (k === 0 || k === n - 1 || n < 3) {
        const i = k === 0 ? 0 : n - 2;
        vx.push(X - uy[i] * lane[i]); vy.push(Y + ux[i] * lane[i]);
        continue;
      }
      const i = k - 1, j = k;
      const ax = X - uy[i] * lane[i], ay = Y + ux[i] * lane[i];
      const bx = X - uy[j] * lane[j], by = Y + ux[j] * lane[j];
      const cr = ux[i] * uy[j] - uy[i] * ux[j];
      // (nearly straight on through the node: the offset of the narrower street, so a change of width is made
      // while still in the wider one. Halfway, the vertex barely bent the line and was simplified away, and the
      // shift spread 80 m into the narrow street: on Via Carducci the car ran off its edge, again and again)
      let px = lane[i] <= lane[j] ? ax : bx, py = lane[i] <= lane[j] ? ay : by;
      if (Math.abs(cr) > 0.05) {
        // intersect a + t·u_i with b + r·u_j
        const t = ((bx - ax) * uy[j] - (by - ay) * ux[j]) / cr;
        const ix = ax + ux[i] * t, iy = ay + uy[i] * t;
        if (hyp(ix - X, iy - Y) < 0.5 + 1.5 * Math.max(lane[i], lane[j])) { px = ix; py = iy; }
      }
      vx.push(px); vy.push(py);
    }
    // 2) drop lane vertices that barely bend the line: OSM splits streets at every crossing and signal
    //    node, leaving 1-3 m stubs beside junctions that would otherwise squeeze turns into radii no
    //    car can follow
    //    (and first, the lane vertices that would send the line back on itself: where a wide two-way street meets a
    //    narrow one through a 1-2 m stub, the offset lines meet beyond the stub, and the line went forward, back and
    //    forward again, a U-turn no car can drive, on a third of the Autopilot's plans once streets had their real
    //    widths)
    const fwd: number[] = [0];
    for (let k = 1; k < n; k++) {
      const p = fwd[fwd.length - 1];
      const sx = streets.x[nodes[k]] - streets.x[nodes[p]], sy = streets.y[nodes[k]] - streets.y[nodes[p]];
      if (k < n - 1 && (vx[k] - vx[p]) * sx + (vy[k] - vy[p]) * sy <= 0.25 * hyp(sx, sy)) continue;
      fwd.push(k);
    }
    const fx = fwd.map((i) => vx[i]), fy = fwd.map((i) => vy[i]);
    const keep = simplify(fx, fy, 0.35);
    const kx = keep.map((i) => fx[i]), ky = keep.map((i) => fy[i]);
    const turnAt = (k: number) => {
      const ax = kx[k] - kx[k - 1], ay = ky[k] - ky[k - 1], bx = kx[k + 1] - kx[k], by = ky[k + 1] - ky[k];
      const la = hyp(ax, ay), lb = hyp(bx, by);
      if (la < 0.05 || lb < 0.05) return 0;
      const a = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
      return ax * by - ay * bx > 0 ? a : -a; // + = right (y south)
    };
    //    two bends the same way with a short straight between are one turn: corner where the outer
    //    straights meet, so the arc can use their length
    for (let k = 1; k + 2 < kx.length; k++) {
      const seg = hyp(kx[k + 1] - kx[k], ky[k + 1] - ky[k]);
      if (seg > 7) continue;
      const t1 = turnAt(k), t2 = turnAt(k + 1);
      if (t1 * t2 <= 0 || Math.abs(t1 + t2) > 2.6) continue;
      const ux1 = kx[k] - kx[k - 1], uy1 = ky[k] - ky[k - 1], ux2 = kx[k + 2] - kx[k + 1], uy2 = ky[k + 2] - ky[k + 1];
      const cr = ux1 * uy2 - uy1 * ux2;
      if (Math.abs(cr) < 1e-6) continue;
      const t = ((kx[k + 1] - kx[k]) * uy2 - (ky[k + 1] - ky[k]) * ux2) / cr;
      const ix = kx[k] + ux1 * t, iy = ky[k] + uy1 * t;
      if (hyp(ix - (kx[k] + kx[k + 1]) / 2, iy - (ky[k] + ky[k + 1]) / 2) > 10) continue;
      kx.splice(k, 2, ix); ky.splice(k, 2, iy);
      k = Math.max(0, k - 2);
    }
    const K = kx.length;
    const bend = new Float64Array(K);
    for (let k = 1; k < K - 1; k++) bend[k] = Math.abs(turnAt(k));
    //    share each straight between the bends at its two ends by need: first enough for a 5 m
    //    radius each, then the rest towards their comfortable radius
    const need = (k: number, R: number) => (k <= 0 || k >= K - 1 || bend[k] < 0.06 ? 0 : R * Math.tan(bend[k] / 2));
    const want = (k: number) => need(k, bend[k] < 0.5 ? 25 : turnAt(k) > 0 ? 6.5 : 10);
    const tIn = new Float64Array(K), tOut = new Float64Array(K);
    for (let k = 0; k + 1 < K; k++) {
      const L = hyp(kx[k + 1] - kx[k], ky[k + 1] - ky[k]) * 0.96;
      const mA = need(k, 5), mB = need(k + 1, 5), wA = want(k), wB = want(k + 1);
      let a: number, b: number;
      if (wA + wB <= L) { a = wA + (L - wA - wB) / 2; b = L - a; }
      else if (mA + mB <= L) {
        const rest = L - mA - mB, xa = Math.max(0, wA - mA), xb = Math.max(0, wB - mB);
        a = mA + (xa + xb > 0 ? (rest * xa) / (xa + xb) : rest / 2); b = L - a;
      } else { a = mA + mB > 0 ? (L * mA) / (mA + mB) : L / 2; b = L - a; }
      tOut[k] = a; tIn[k + 1] = b;
    }
    // 3) every bend becomes a circular arc: gentle bends as wide as the straights allow (curving
    //    streets stay fluid), real turns at junction radii (≈6.5 m right, 10 m left), shrunk only
    //    while a car-wide band along the arc would leave the road
    const ptsX: number[] = [kx[0]], ptsY: number[] = [ky[0]];
    for (let k = 1; k < K - 1; k++) {
      let dix = kx[k] - kx[k - 1], diy = ky[k] - ky[k - 1];
      let dox = kx[k + 1] - kx[k], doy = ky[k + 1] - ky[k];
      const li = hyp(dix, diy), lo = hyp(dox, doy);
      const phi = bend[k];
      if (li < 0.05 || lo < 0.05 || phi < 0.06) { ptsX.push(kx[k]); ptsY.push(ky[k]); continue; }
      dix /= li; diy /= li; dox /= lo; doy /= lo;
      const right = dix * doy - diy * dox > 0;
      const side = right ? 1 : -1;
      const Tmax = Math.min(tIn[k], tOut[k]);
      const tanH = Math.tan(phi / 2);
      const Rfit = Tmax / tanH;
      const Rcap = phi < 0.5 ? 60 : right ? 6.5 : 10;
      let arc: number[] | null = null;
      // (first the arcs along which the car's whole body stays on the road, as the crash test has it; where none
      // does, the widest along which a band across the line does, as before)
      if (ROAD) {
        // (the knot's level: the nearest lane vertex's)
        let kk = 0, bd = Infinity;
        for (let v = 0; v < n; v++) { const d = (vx[v] - kx[k]) ** 2 + (vy[v] - ky[k]) ** 2; if (d < bd) { bd = d; kk = v; } }
        LEVEL_VIEW.on = nodeOn(kk);
      }
      for (const body of ROUTE_BODY && ROAD ? [true, false] : [false]) for (let R = Math.min(Rfit, Rcap); R >= 2.5 && !arc; R *= 0.8) {
        const T = R * tanH;
        const sx = kx[k] - dix * T, sy = ky[k] - diy * T;
        const cx = sx + -diy * R * side, cy = sy + dix * R * side;
        const a0 = Math.atan2(sy - cy, sx - cx);
        const sweep = phi * side; // y-south: increasing angle turns right
        const steps = Math.max(2, Math.ceil((R * phi) / 0.8));
        const out: number[] = [];
        let ok = true;
        for (let q = 0; q <= steps && ok; q++) {
          const a = a0 + (sweep * q) / steps;
          const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R;
          if (ROAD) {
            const rx = Math.cos(a), ry = Math.sin(a); // radial = across the path
            if (!LEVEL_VIEW.isRoad(px, py) || !LEVEL_VIEW.isRoad(px + rx * 1.0, py + ry * 1.0) || !LEVEL_VIEW.isRoad(px - rx * 1.0, py - ry * 1.0)) ok = false;
            else if (body && !bodyOnRoad(LEVEL_VIEW, px, py, -ry * side, rx * side)) ok = false;
          }
          out.push(px, py);
        }
        if (ok) arc = out;
      }
      if (ROUTE_DEBUG.on && (!arc || Math.min(Rfit, Rcap) < 3.6)) ROUTE_DEBUG.corners.push({ x: kx[k], y: ky[k], phi, Rfit, Rcap, tIn: tIn[k], tOut: tOut[k], arc: !!arc, lenIn: li, lenOut: lo });
      if (!arc) { ptsX.push(kx[k]); ptsY.push(ky[k]); continue; }
      for (let q = 0; q < arc.length; q += 2) { ptsX.push(arc[q]); ptsY.push(arc[q + 1]); }
    }
    ptsX.push(kx[K - 1]); ptsY.push(ky[K - 1]);
    // 4) resample evenly every STEP metres
    const cum: number[] = [0];
    for (let i = 1; i < ptsX.length; i++) cum.push(cum[i - 1] + hyp(ptsX[i] - ptsX[i - 1], ptsY[i] - ptsY[i - 1]));
    const total = cum[cum.length - 1];
    const m = Math.max(2, Math.round(total / STEP) + 1);
    this.x = new Float64Array(m);
    this.y = new Float64Array(m);
    let seg = 0;
    for (let q = 0; q < m; q++) {
      const d = (total * q) / (m - 1);
      while (seg + 2 < cum.length && cum[seg + 1] < d) seg++;
      const t = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
      this.x[q] = ptsX[seg] + (ptsX[seg + 1] - ptsX[seg]) * t;
      this.y[q] = ptsY[seg] + (ptsY[seg + 1] - ptsY[seg]) * t;
    }
    // (each sample's level, from the nodes as the line now stands: the fitting below reads it, see segDeck)
    const fitNs = this.mapNodes(vx, vy, n);
    const fitOn = this.levels(streets, nodes, fitNs, segDeck, anyDeck).on;
    // 5) keep-on-road rule: any sample whose car-wide band touches the kerb is nudged sideways to the
    //    nearest place where it fits, then the nudges are smoothed so the line stays fluid
    if (ROAD) {
      const shift = new Float64Array(m);
      // (a band 1.1 m either side of the line, and the car's body along it, 2 m ahead and behind: on a bend or by a
      // house's corner the band fitted while the body's corners stood over the kerb, a crash for a car on its line)
      // (the body at the sample and half a metre and a metre either way along the line: samples are 2 m apart, and a
      // house's corner between two of them met the body's corner as it passed)
      const bodyAround = (x: number, y: number, tx: number, ty: number) => {
        for (const d of [0, -1, -0.5, 0.5, 1]) if (!bodyOnRoad(LEVEL_VIEW, x + tx * d, y + ty * d, tx, ty)) return false;
        return true;
      };
      const fits = (x: number, y: number, nx: number, ny: number) =>
        LEVEL_VIEW.isRoad(x, y) && LEVEL_VIEW.isRoad(x + nx * 1.1, y + ny * 1.1) && LEVEL_VIEW.isRoad(x - nx * 1.1, y - ny * 1.1) && (!ROUTE_BODY || bodyAround(x, y, ny, -nx));
      // per sample: the side a tight turn bends to (1 right, -1 left, 0 none: under 12 m radius over 8 m of line)
      const turnSide = new Int8Array(m);
      for (let q = 2; q + 2 < m; q++) {
        const ax = this.x[q] - this.x[q - 2], ay = this.y[q] - this.y[q - 2], bx = this.x[q + 2] - this.x[q], by = this.y[q + 2] - this.y[q];
        const la = hyp(ax, ay), lb = hyp(bx, by);
        if (la < 0.5 || lb < 0.5) continue;
        const cr = (ax * by - ay * bx) / (la * lb), dt = (ax * bx + ay * by) / (la * lb);
        // (the angle between two 4 m chords is 4 m / the radius)
        if (Math.abs(Math.atan2(cr, dt)) > 4 / 12) turnSide[q] = cr > 0 ? 1 : -1; // y south: + bends right
      }
      for (let q = 0; q < m; q++) {
        LEVEL_VIEW.on = fitOn[q];
        const a = Math.max(0, q - 1), b = Math.min(m - 1, q + 1);
        let tx = this.x[b] - this.x[a], ty = this.y[b] - this.y[a];
        const l = hyp(tx, ty) || 1; tx /= l; ty /= l;
        const nx = -ty, ny = tx;
        if (fits(this.x[q], this.y[q], nx, ny)) {
          // fits, but closer than a driver keeps to the kerb (1.6 m: half a car and 0.7 m) on one side with room on
          // the other: eased up to COMFORT_MAX that way. Where the map's line runs off the asphalt's middle (Via
          // Filippo Sassetti, Piazza Sant'Ambrogio, the Porta Nuova promenade) the lane ran 1.0-1.5 m from the kerb
          // and a turn's wobble took the car over it: 27 crashes at three spots in 48 drives
          // ... and on the inside of a tight turn 2.2 m, eased up to 0.8 m: a driver swings a little wide on a sharp
          // turn from a standstill (the corner of Via Sassetti into Via Melchiorre Gioia, at its light: 10 crashes)
          if (!COMFORT_MAX) continue;
          const x = this.x[q], y = this.y[q], ts = turnSide[q];
          const Rr = ts === 1 ? COMFORT_TURN : COMFORT_KERB, Rl = ts === -1 ? COMFORT_TURN : COMFORT_KERB;
          const rOk = LEVEL_VIEW.isRoad(x + nx * Rr, y + ny * Rr), lOk = LEVEL_VIEW.isRoad(x - nx * Rl, y - ny * Rl);
          if (rOk === lOk) continue;
          const dir = rOk ? 1 : -1, Rfar = dir > 0 ? Rr : Rl, Rnear = dir > 0 ? Rl : Rr;
          const most = ts ? COMFORT_TURN_MAX : COMFORT_MAX;
          let best = 0;
          for (let d = 0.1; d <= most + 1e-9; d += 0.1) {
            const cx = x + nx * dir * d, cy = y + ny * dir * d;
            if (!LEVEL_VIEW.isRoad(cx + nx * dir * Rfar, cy + ny * dir * Rfar)) break; // the roomy side keeps its room too
            best = d;
            if (LEVEL_VIEW.isRoad(cx - nx * dir * Rnear, cy - ny * dir * Rnear)) break;
          }
          shift[q] = dir * best;
          continue;
        }
        for (let d = 0.25; d <= 2.5; d += 0.25) {
          if (fits(this.x[q] + nx * d, this.y[q] + ny * d, nx, ny)) { shift[q] = d; break; }
          if (fits(this.x[q] - nx * d, this.y[q] - ny * d, nx, ny)) { shift[q] = -d; break; }
        }
      }
      // spread each nudge over its neighbours (a few metres) so there is no kink
      const sm = new Float64Array(m);
      for (let q = 0; q < m; q++) {
        let acc = 0, wsum = 0;
        for (let o = -3; o <= 3; o++) { const i = q + o; if (i < 0 || i >= m) continue; const w = 4 - Math.abs(o); acc += shift[i] * w; wsum += w; }
        sm[q] = Math.abs(shift[q]) > Math.abs(acc / wsum) ? shift[q] : acc / wsum;
      }
      const X0 = this.x.slice(), Y0 = this.y.slice();
      for (let q = 0; q < m; q++) {
        if (!sm[q]) continue;
        LEVEL_VIEW.on = fitOn[q];
        const a = Math.max(0, q - 1), b = Math.min(m - 1, q + 1);
        let tx = X0[b] - X0[a], ty = Y0[b] - Y0[a];
        const l = hyp(tx, ty) || 1; tx /= l; ty /= l;
        // (the spread nudge, unless it takes the body off the road where the sample's own nudge kept it on)
        let d = sm[q];
        if (ROUTE_BODY && d !== shift[q] && !bodyAround(X0[q] - ty * d, Y0[q] + tx * d, tx, ty) && bodyAround(X0[q] - ty * shift[q], Y0[q] + tx * shift[q], tx, ty)) d = shift[q];
        this.x[q] = X0[q] - ty * d; this.y[q] = Y0[q] + tx * d;
      }
    }
    // 6) the line as driven: the crash test (bodyOnRoad) along each piece between samples, every half metre and, where
    //    the body has under 0.15 m to spare, every quarter metre. Where it fails, the piece's two samples are eased
    //    sideways together, 15 cm at a time, to the side where the body fits better, at most a metre in all, and the line
    //    is walked again (a house's corner at a side street's mouth stood between two samples that both passed, and the
    //    body's corner met it in passing; walked every half metre only, 50 places on 48 of 3,000 trips still stood the
    //    body over the kerb between two steps: Via Stampa, Via Vitruvio)
    if (ROAD && ROUTE_BODY && m > 1) this.easeOffRoad(fitOn);
    // 7) the kerb's margin. Where the body keeps less than MARGIN to the kerb, the line moves sideways, smoothly, to
    //     keep as much as the street allows (the full margin, else 0.2 m, else 0.1 m; at most MARGIN_SHIFT where the
    //     body stood on the road already, a metre where not). Each sample within 6 of such a place gets the range of
    //     sideways offsets in which it keeps that much (a sample with the full margin: the range in which it keeps
    //     it), and the offsets are smoothed and held in their ranges until they settle: the line bends gently round
    //     the kerb, never jumps (moved sample by sample, lines bent under 3.5 m where the next sample stayed put); never
    //     further out than the street's mapped width, nor onto a bend sharper than 4 m (see keepMargin)
    //     (after step 6, against the line as it is then; and step 6 again where it moved anything)
    if (ROAD && ROUTE_BODY && MARGINS.length && MARGIN > 0 && this.keepMargin(fitOn, streets, nodes, fitNs) && m > 1) this.easeOffRoad(fitOn);
    this.s = new Float64Array(m);
    for (let i = 1; i < m; i++) this.s[i] = this.s[i - 1] + hyp(this.x[i] - this.x[i - 1], this.y[i] - this.y[i - 1]);
    this.length = this.s[m - 1] ?? 0;
    // tightest bend: circle through samples two apart (≈4 m chords), so resampling noise doesn't count
    let minR = Infinity;
    for (let q = 2; q + 2 < m; q++) {
      const ax = this.x[q - 2], ay = this.y[q - 2], bx = this.x[q], by = this.y[q], cx = this.x[q + 2], cy = this.y[q + 2];
      const ab = hyp(bx - ax, by - ay), bc = hyp(cx - bx, cy - by), ca = hyp(ax - cx, ay - cy);
      const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
      if (area2 < 1e-6) continue;
      minR = Math.min(minR, (ab * bc * ca) / (2 * area2));
    }
    this.minRadius = minR;
    // each route node maps to the sample nearest its lane vertex (searching forward, in order)
    this.nodeSample = this.mapNodes(vx, vy, n);
    // the speed limit and one-lane roads along the way (a road's limit holds from the node where it begins)
    this.vlim = new Float32Array(m).fill(URBAN_LIMIT);
    this.oneLane = new Uint8Array(m);
    for (let k = 0; k + 1 < n; k++) {
      const rd = streets.roadBetween(nodes[k], nodes[k + 1]);
      if (rd < 0) continue;
      this.vlim.fill(streets.roadLimit[rd], this.nodeSample[k], this.nodeSample[k + 1] + 1);
      this.oneLane.fill(streets.roadOneLane[rd], this.nodeSample[k] + (k > 0 ? 1 : 0), this.nodeSample[k + 1] + 1);
    }
    // the level and the height along the way (a raised road's nodes carry the deck's height)
    ({ on: this.on, z: this.z } = this.levels(streets, nodes, this.nodeSample, segDeck, anyDeck));
    this.ring = new Uint8Array(m);
    for (let k = 0; k + 1 < n; k++) {
      if (!streets.isRing(nodes[k], nodes[k + 1])) continue;
      this.ring.fill(1, this.nodeSample[k], this.nodeSample[k + 1] + 1);
      if (k === 0 || !streets.isRing(nodes[k - 1], nodes[k])) {
        this.merges.push(this.s[this.nodeSample[k]]);
        const rd = streets.roadBetween(nodes[k], nodes[k + 1]);
        this.mergeHalfW.push(rd >= 0 ? streets.roadWidth[rd] / 2 : 4);
      }
    }
  }

  /** (step 6, see the constructor) the line as driven, eased off the kerb where the body leaves the road between samples */
  private easeOffRoad(fitOn: Uint8Array) {
    const m = this.x.length;
    const eased = new Float64Array(m);
    const misses = (q: number, ox: number, oy: number) => {
      LEVEL_VIEW.on = fitOn[q] | fitOn[q + 1];
      const ax = this.x[q] + ox, ay = this.y[q] + oy, bx = this.x[q + 1] + ox, by = this.y[q + 1] + oy;
      const L = hyp(bx - ax, by - ay);
      if (L < 1e-6) return 0;
      const hx = (bx - ax) / L, hy = (by - ay) / L;
      let n = 0;
      if (WALK >= 0.5) { for (let t = 0; t <= L + 1e-6; t += 0.5) if (!bodyOnRoad(LEVEL_VIEW, ax + hx * t, ay + hy * t, hx, hy)) n++; return n; }
      // (every half metre with the body 0.15 m larger, and where that is not clear, the body itself there and a
      // quarter metre on: the quarter steps cost only near a kerb; offRoadAt, every quarter metre, has the last word)
      for (let t = 0; t <= L + 1e-6; t += 0.5) {
        if (bodyClear(LEVEL_VIEW, ax + hx * t, ay + hy * t, hx, hy, 0.15)) continue;
        if (!bodyOnRoad(LEVEL_VIEW, ax + hx * t, ay + hy * t, hx, hy)) n++;
        const u = t + 0.25;
        if (u <= L + 1e-6 && !bodyOnRoad(LEVEL_VIEW, ax + hx * u, ay + hy * u, hx, hy)) n++;
      }
      return n;
    };
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (let q = 0; q + 1 < m; q++) {
        const bad = misses(q, 0, 0);
        if (!bad) continue;
        const L = hyp(this.x[q + 1] - this.x[q], this.y[q + 1] - this.y[q]) || 1;
        const nx = -(this.y[q + 1] - this.y[q]) / L, ny = (this.x[q + 1] - this.x[q]) / L;
        const r = misses(q, nx * 0.15, ny * 0.15), l = misses(q, -nx * 0.15, -ny * 0.15);
        if (Math.min(r, l) >= bad) continue;
        const d = r <= l ? 0.15 : -0.15;
        if (Math.abs(eased[q] + d) > 1 || Math.abs(eased[q + 1] + d) > 1) continue;
        for (const i of [q, q + 1]) { this.x[i] += nx * d; this.y[i] += ny * d; eased[i] += d; }
        moved = true;
      }
      if (!moved) break;
    }
  }

  /** (step 7, see the constructor) the line moved off the kerb within each sample's margin range, smoothly */
  private keepMargin(fitOn: Uint8Array, streets: Streets, nodes: number[], ns: number[]): boolean {
    const m = this.x.length, W = 6, STEPS = 10, E = 0.1;
    const tx = new Float64Array(m), ty = new Float64Array(m);
    for (let q = 0; q < m; q++) {
      const a = Math.max(0, q - 1), b = Math.min(m - 1, q + 1);
      let x = this.x[b] - this.x[a], y = this.y[b] - this.y[a];
      const l = hyp(x, y) || 1; tx[q] = x / l; ty[q] = y / l;
    }
    // does the body, grown by g, stand on the road at a sample moved e m to the right (taken there and half a metre and
    // a metre either way along the line)? and the room it keeps there (MARGINS: the largest, -1 when off the road)
    const clearAt = (q: number, e: number, g: number) => {
      const x = this.x[q] - ty[q] * e, y = this.y[q] + tx[q] * e;
      for (const d of [0, -1, 1, -0.5, 0.5]) if (!bodyClear(LEVEL_VIEW, x + tx[q] * d, y + ty[q] * d, tx[q], ty[q], g)) return false;
      return true;
    };
    const marginAt = (q: number, e: number) => { for (const g of MARGINS) if (clearAt(q, e, g)) return g; return -1; };
    // the street a sample lies along (its route piece's road): how far right of its centre line the sample stands
    // (lat), how a move along the sample's own right turns into one across the street (dot), and how far from the
    // centre line the body may reach (half the road's mapped width and 0.2 m). A move may take the body further out
    // only that far: where the asphalt is wider than the street (a pedestrian street paved round it, a square), moved
    // out onto it, the lane ran through a bollard drawn on what is shown as pavement (Via Bagutta)
    const lat = new Float64Array(m), dot = new Float64Array(m), reach = new Float64Array(m);
    for (let q = 0, k = 0; q < m; q++) {
      while (k + 2 < ns.length && ns[k + 1] <= q) k++;
      const a = nodes[k], b = nodes[Math.min(nodes.length - 1, k + 1)], rd = streets.roadBetween(a, b);
      const ux = streets.x[b] - streets.x[a], uy = streets.y[b] - streets.y[a], ul = hyp(ux, uy) || 1;
      const nx = -uy / ul, ny = ux / ul;
      lat[q] = (this.x[q] - streets.x[a]) * nx + (this.y[q] - streets.y[a]) * ny;
      dot[q] = -ty[q] * nx + tx[q] * ny;
      reach[q] = (rd >= 0 ? streets.roadWidth[rd] : 6) / 2 + 0.2;
    }
    const HALF = CAR.width / 2;
    /** a move of e m to the sample's right keeps the body within the street's reach, or no further out than it stood */
    const inside = (q: number, e: number) => Math.abs(lat[q] + e * dot[q]) + HALF <= Math.max(reach[q], Math.abs(lat[q]) + HALF) + 1e-6;
    const full = new Uint8Array(m);
    let any = false;
    for (let q = 0; q < m; q++) { LEVEL_VIEW.on = fitOn[q]; full[q] = clearAt(q, 0, MARGIN) ? 1 : 0; if (!full[q]) any = true; }
    if (!any) return false;
    // the samples near a tight place, and each one's range [lo, hi] of offsets (m, + right)
    const near = new Uint8Array(m);
    for (let q = 0; q < m; q++) if (!full[q]) for (let i = Math.max(0, q - W); i <= Math.min(m - 1, q + W); i++) near[i] = 1;
    const lo = new Float64Array(m), hi = new Float64Array(m), g = new Float64Array(2 * STEPS + 1), was = new Float64Array(m);
    for (let q = 0; q < m; q++) {
      if (!near[q]) continue;
      LEVEL_VIEW.on = fitOn[q];
      was[q] = MARGIN;
      if (full[q]) {
        // (with the full margin: the offsets round it that keep it)
        let a = 0, b = 0;
        while (a - 1 >= -STEPS && inside(q, (a - 1) * E) && clearAt(q, (a - 1) * E, MARGIN)) a--;
        while (b + 1 <= STEPS && inside(q, (b + 1) * E) && clearAt(q, (b + 1) * E, MARGIN)) b++;
        lo[q] = a * E; hi[q] = b * E;
        continue;
      }
      const base = marginAt(q, 0), most = base >= 0 ? MARGIN_SHIFT : 1, k = Math.round(most / E);
      was[q] = base;
      // the margin at each offset; the target: the most within reach, never more than MARGIN (the full margin tried at
      // every offset first: where some offset has it, the lower ones are never needed)
      let target = base;
      // (an offset that takes the body out of the street's reach counts as off the road: -2)
      for (let i = -k; i <= k; i++) { g[i + STEPS] = !i ? base : !inside(q, i * E) ? -2 : clearAt(q, i * E, MARGIN) ? MARGIN : -1; if (g[i + STEPS] > target) target = g[i + STEPS]; }
      if (target < MARGIN) for (let i = -k; i <= k; i++) { g[i + STEPS] = !i ? base : !inside(q, i * E) ? -2 : marginAt(q, i * E); if (g[i + STEPS] > target) target = g[i + STEPS]; }
      // the run of offsets keeping the target, the one nearest the line as it stands
      let best = -1;
      for (let j = 0; j <= k && best < 0; j++) for (const i of j ? [j, -j] : [0]) if (g[i + STEPS] >= target) { best = i; break; }
      let a = best, b = best;
      while (a - 1 >= -k && g[a - 1 + STEPS] >= target) a--;
      while (b + 1 <= k && g[b + 1 + STEPS] >= target) b++;
      lo[q] = a * E; hi[q] = b * E;
    }
    // the offsets: smoothed (1-2-1), held in their ranges, until they settle; 0 beyond the tight places' reach
    const off = new Float64Array(m), nxt = new Float64Array(m);
    for (let q = 0; q < m; q++) if (near[q]) off[q] = Math.max(lo[q], Math.min(hi[q], 0));
    for (let it = 0; it < 40; it++) {
      let change = 0;
      for (let q = 0; q < m; q++) {
        if (!near[q]) { nxt[q] = 0; continue; }
        const p = q > 0 ? off[q - 1] : off[q], n = q + 1 < m ? off[q + 1] : off[q];
        nxt[q] = Math.max(lo[q], Math.min(hi[q], (p + 2 * off[q] + n) / 4));
        change = Math.max(change, Math.abs(nxt[q] - off[q]));
      }
      off.set(nxt);
      if (change < 0.005) break;
    }
    // never a bend sharper than BEND_FLOOR that the move made where the line bent less (circles through samples two
    // apart, as minRadius takes them), and never a sample nearer the kerb than it stood: each stretch of moved samples
    // keeps the largest share of its move (all, 3/4, 1/2, 1/4, none) that passes both (moved in full, a turn's inside
    // came off its kerb onto a corner under the 3.5 m a car can follow, on four trips)
    const radius = (X: ArrayLike<number>, Y: ArrayLike<number>, q: number) => {
      const ax = X[q - 2], ay = Y[q - 2], bx = X[q], by = Y[q], cx = X[q + 2], cy = Y[q + 2];
      const a2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
      return a2 < 1e-6 ? Infinity : (hyp(bx - ax, by - ay) * hyp(cx - bx, cy - by) * hyp(ax - cx, ay - cy)) / (2 * a2);
    };
    const X1 = new Float64Array(m), Y1 = new Float64Array(m);
    for (let g0 = 0; g0 < m; ) {
      if (!near[g0]) { g0++; continue; }
      let g1 = g0;
      while (g1 + 1 < m && near[g1 + 1]) g1++;
      let share = 0;
      for (const f of [1, 0.75, 0.5, 0.25]) {
        let ok = true;
        for (let q = g0; q <= g1 && ok; q++) { LEVEL_VIEW.on = fitOn[q]; if (off[q] && marginAt(q, off[q] * f) < was[q]) ok = false; }
        for (let q = Math.max(0, g0 - 4); q <= Math.min(m - 1, g1 + 4); q++) { const o = q >= g0 && q <= g1 ? off[q] * f : 0; X1[q] = this.x[q] - ty[q] * o; Y1[q] = this.y[q] + tx[q] * o; }
        for (let q = Math.max(2, g0 - 2); q <= Math.min(m - 3, g1 + 2) && ok; q++) {
          const r1 = radius(X1, Y1, q);
          if (r1 < BEND_FLOOR && r1 < radius(this.x, this.y, q) - 0.005) ok = false;
        }
        if (ok) { share = f; break; }
      }
      for (let q = g0; q <= g1; q++) off[q] *= share;
      g0 = g1 + 1;
    }
    let moved = false;
    for (let q = 0; q < m; q++) if (off[q]) { this.x[q] -= ty[q] * off[q]; this.y[q] += tx[q] * off[q]; moved = true; }
    return moved;
  }

  /**
   * where along the line (m, at most one every 2 m) a car following it exactly would have part of its body off the
   * road (`bodyAt`): a crash in training. Plans with any are not taken (src/sim/trips.ts, World.plan), as plans with a
   * bend tighter than a car can follow are not; the map checker lists where (tools/world/check-map.ts)
   * (Walked every quarter metre on each sample's own level, on first read: trips and plans read it, traffic's routes
   * never do. Only as far as a car drives it: one arrives 9 m before the line's end (Agent.track), so the body is
   * walked to ARRIVE_LAST m before it; walked to the very end, six of 3,000 trips were turned down for a body over the
   * kerb in their last 0.1 m, a place none of them ever reaches: Largo Quinto Alpini, Via Bagutta.)
   */
  get offRoadAt(): number[] {
    if (this.offRoad_) return this.offRoad_;
    const out: number[] = [];
    if (ROAD) for (let d = 0; d <= this.length - ARRIVE_LAST; d += WALK) {
      if (this.bodyAt(d)) continue;
      const last = out[out.length - 1];
      if (last === undefined || d - last >= 2) out.push(d);
    }
    return (this.offRoad_ = out);
  }
  private offRoad_: number[] | null = null;

  get size() { return this.x.length; }

  /**
   * each route node's sample: the one nearest its lane vertex, searching forward, in order, over the whole piece of
   * street from the last node (its length and a quarter, and 20 m; never less than 80 samples). Searched 80 samples
   * (160 m) on only, a node after a longer piece was mapped where the search stopped, up to 115 m short of it (Viale
   * Emilio Caldara; 41 m on Via Vincenzo Monti into Largo Paolo D'Ancona), and the stop lines, speed limits, levels
   * and give-way points keyed to it moved with it
   */
  private mapNodes(vx: number[], vy: number[], n: number) {
    const out: number[] = [], m = this.x.length;
    let from = 0;
    for (let k = 0; k < n; k++) {
      let best = from, bd = Infinity;
      const span = k > 0 ? Math.max(80, Math.ceil((hyp(vx[k] - vx[k - 1], vy[k] - vy[k - 1]) * 1.25 + 20) / STEP)) : 80;
      for (let q = from; q < m && q < from + span; q++) {
        const d = (this.x[q] - vx[k]) ** 2 + (this.y[q] - vy[k]) ** 2;
        if (d < bd) { bd = d; best = q; }
      }
      if (k === n - 1) best = m - 1;
      out.push(best);
      from = best;
    }
    return out;
  }

  /**
   * Per sample, the ground it reads and its height: a deck's samples between their two nodes' heights, on the deck
   * where it is high and on both grounds where it is lower than LOW_DECK (near its foot: a car there meets the
   * street's cars and reads the street's kerbs as well as its own); the street's samples on the street.
   */
  private levels(streets: Streets, nodes: number[], ns: number[], segDeck: Uint8Array, anyDeck: boolean) {
    const m = this.x.length, on = new Uint8Array(m).fill(ON_STREET), z = new Float32Array(m);
    if (anyDeck) for (let k = 0; k + 1 < nodes.length; k++) {
      if (!segDeck[k]) continue;
      const q0 = ns[k], q1 = ns[k + 1], za = streets.z[nodes[k]], zb = streets.z[nodes[k + 1]];
      for (let q = q0; q <= q1; q++) { const h = za + ((zb - za) * (q - q0)) / Math.max(1, q1 - q0); z[q] = h; on[q] = h < LOW_DECK ? ON_BOTH : ON_DECK; }
    }
    return { on, z };
  }

  private bodyHint = 0;

  /**
   * Does a car on the line at arc length s, facing along it (to the point half a metre on), stand wholly on the road?
   * The one pose walk for the route's own `offRoadAt` and the map checker.
   */
  bodyAt(s: number) {
    if (!ROAD) return true;
    const p = BP, q = BQ;
    // (from the sample the last call found: a walk along the line is then linear, not quadratic)
    const i = (this.bodyHint = this.at(s, p, this.bodyHint));
    if (s + 0.5 <= this.length) this.at(s + 0.5, q, i);
    else { this.at(s - 0.5, q, i); q.x = 2 * p.x - q.x; q.y = 2 * p.y - q.y; }
    const l = hyp(q.x - p.x, q.y - p.y) || 1;
    // (on the sample's own level: a deck's, the street's, or both at a ramp's foot)
    LEVEL_VIEW.on = this.on ? this.on[i] : ON_BOTH;
    return bodyOnRoad(LEVEL_VIEW, p.x, p.y, (q.x - p.x) / l, (q.y - p.y) / l);
  }

  /** Does a car placed at arc length s, as Agent.start places it (facing the line 3 m on), stand wholly on the road? */
  fitsAt(s: number) {
    if (!ROAD) return true;
    const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
    this.at(s, p); this.at(s + 3, q);
    const h = Math.atan2(q.y - p.y, q.x - p.x);
    LEVEL_VIEW.on = this.on ? this.on[this.sampleAt(s)] : ON_BOTH;
    return bodyOnRoad(LEVEL_VIEW, p.x, p.y, Math.cos(h), Math.sin(h));
  }

  /** the road's height at distance s along the route (m: a deck's, 0 on the street), between samples */
  zAt(s: number) {
    const i = this.sampleAt(s), j = Math.min(this.size - 1, i + 1);
    if (j === i || (!this.z[i] && !this.z[j])) return this.z[i];
    const t = Math.max(0, Math.min(1, (s - this.s[i]) / (this.s[j] - this.s[i] || 1)));
    return this.z[i] + (this.z[j] - this.z[i]) * t;
  }

  /** sample index at distance s along the route (binary search) */
  sampleAt(s: number) {
    let lo = 0, hi = this.s.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.s[mid] <= s) lo = mid; else hi = mid - 1; }
    return lo;
  }

  nearestSample(px: number, py: number) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.size; i++) {
      const d = (this.x[i] - px) ** 2 + (this.y[i] - py) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /** Index (into nodes) of the first route node at least `ahead` metres past arc length s. */
  nodeAhead(s: number, ahead: number) {
    for (let k = 0; k < this.nodes.length; k++) if (this.s[this.nodeSample[k]] >= s + ahead) return k;
    return this.nodes.length - 1;
  }

  /** Point at arc length d (clamped), written into out. */
  at(d: number, out: { x: number; y: number }, hint = 0) {
    const n = this.size;
    if (d <= 0) { out.x = this.x[0]; out.y = this.y[0]; return 0; }
    if (d >= this.length) { out.x = this.x[n - 1]; out.y = this.y[n - 1]; return n - 1; }
    let i = Math.max(0, Math.min(hint, n - 2));
    while (i > 0 && this.s[i] > d) i--;
    while (i + 2 < n && this.s[i + 1] < d) i++;
    const t = (d - this.s[i]) / (this.s[i + 1] - this.s[i] || 1);
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out.y = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    return i;
  }

  /**
   * Projects (px,py) onto the route near sample `from` (searching ahead and slightly back).
   * Returns the sample index; writes arc length and signed lateral offset (+ = right of lane).
   */
  project(px: number, py: number, from: number, out: { s: number; lat: number; i: number }) {
    const n = this.size;
    let best = from, bd = Infinity, bt = 0;
    const i0 = Math.max(0, from - 6), i1 = Math.min(n - 2, from + 40);
    for (let i = i0; i <= i1; i++) {
      const ax = this.x[i], ay = this.y[i], dx = this.x[i + 1] - ax, dy = this.y[i + 1] - ay;
      const ll = dx * dx + dy * dy || 1e-9;
      let t = ((px - ax) * dx + (py - ay) * dy) / ll;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t - px, qy = ay + dy * t - py;
      const d = qx * qx + qy * qy;
      if (d < bd) { bd = d; best = i; bt = t; }
    }
    const dx = this.x[best + 1] - this.x[best], dy = this.y[best + 1] - this.y[best];
    const l = hyp(dx, dy) || 1;
    // positive when the point is to the right of the direction of travel; the true distance to the
    // line (not to the segment's infinite extension), so overshooting a bend never reads as "on lane"
    const cross = dx * (py - this.y[best]) - dy * (px - this.x[best]);
    out.s = this.s[best] + bt * l;
    out.lat = (cross >= 0 ? 1 : -1) * Math.sqrt(bd);
    out.i = best;
    return best;
  }
}

const BP = { x: 0, y: 0 }, BQ = { x: 0, y: 0 };

/** Douglas-Peucker: indices of the vertices needed to keep the line within `tol` metres. */
function simplify(x: number[], y: number[], tol: number): number[] {
  const n = x.length;
  if (n < 3) return x.map((_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: number[] = [0, n - 1];
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    const dx = x[b] - x[a], dy = y[b] - y[a], l = hyp(dx, dy);
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = l < 1e-3 ? hyp(x[i] - x[a], y[i] - y[a]) : Math.abs((x[i] - x[a]) * dy - (y[i] - y[a]) * dx) / l;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; stack.push(a, mi, mi, b); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

/** LANE_FIT=0: each piece's lane offset from the mapped width alone, as before (see laneInAsphalt) */
const LANE_FIT = (globalThis as any).process?.env?.LANE_FIT !== '0';
/**
 * A piece's lane offset (m right of its centre line) kept within the asphalt it has. The offset comes from the width the
 * street is mapped with, but that is not always the asphalt: the carriageways of a divided road carry the whole road's
 * width (Via Vitruvio, Via Luigi Settembrini, Via Francesco Petrarca: 12.4-12.7 m each, with 3.6-4.4 m of asphalt right
 * of the centre line), and service roads and alleys the 4.5 m given to any service road (Vicolo Giardino: 2.9 m
 * between its houses). There the lane kept right of a road that is not there, the body stood over the kerb and the
 * corners fitted to it clipped it. Measured across the piece's middle (at a third, half and two thirds, on the level it
 * runs on), a lane kept right (or left, off a bus lane) comes back towards the centre line until the body keeps MARGIN
 * from the kerb, never past it. A lane on its centre line stays there, and so does every lane where the asphalt has no
 * room for the margin at all (the narrow lanes of the old city, Via Bagnera, Via Gian Giacomo Mora: moved there, their
 * corners came out tighter). A lane moved off a tram track is left as it is.
 * NaN: the piece is too short to measure (under 6 m: a stub at a junction), see the constructor.
 */
function laneInAsphalt(streets: Streets, a: number, b: number, off: number, deck: boolean) {
  // (a lane on its centre line stays there: the rule moves only an offset kept from it)
  if (!off) return 0;
  const ux = streets.x[b] - streets.x[a], uy = streets.y[b] - streets.y[a], L = hyp(ux, uy);
  if (L < 6) return NaN;
  const hx = ux / L, hy = uy / L, nx = -hy, ny = hx, keep = CAR.width / 2 + Math.max(0.3, MARGIN);
  LEVEL_VIEW.on = deck ? ON_DECK : ON_STREET;
  // (how far the asphalt reaches from (x, y) along (dx, dy), to 12 m: half-metre steps, then a tenth)
  const reach = (x: number, y: number, dx: number, dy: number) => {
    let d = 0.5;
    while (d <= 12 && LEVEL_VIEW.isRoad(x + dx * d, y + dy * d)) d += 0.5;
    if (d > 12) return 12;
    let e = d - 0.5;
    while (e + 0.1 < d && LEVEL_VIEW.isRoad(x + dx * (e + 0.1), y + dy * (e + 0.1))) e += 0.1;
    return e;
  };
  let right = Infinity, left = Infinity;
  for (const t of [1 / 3, 1 / 2, 2 / 3]) {
    const x = streets.x[a] + ux * t, y = streets.y[a] + uy * t;
    if (!LEVEL_VIEW.isRoad(x, y)) continue; // (the centre line itself off the asphalt there: a passage, a gap)
    // (only where the lane's body and its margin would reach past the asphalt: elsewhere the lane is as it was)
    if (LEVEL_VIEW.isRoad(x + nx * (off + keep), y + ny * (off + keep)) && LEVEL_VIEW.isRoad(x - nx * (keep - off), y - ny * (keep - off))) continue;
    right = Math.min(right, reach(x, y, nx, ny)); left = Math.min(left, reach(x, y, -nx, -ny));
  }
  if (right === Infinity) return off;
  const hi = right - keep, lo = -(left - keep);
  if (lo > hi) return off;
  // (towards the centre line as far as the kerb needs, never past it)
  return off > 0 ? Math.max(0, Math.min(off, hi)) : Math.min(0, Math.max(off, lo));
}

/**
 * How far right of the centre line cars keep on a street of width w. Two-way streets: the middle of the
 * right-hand lane (a quarter of the width), but never closer than 1.6 m to the kerb; narrow streets keep just
 * right of centre so oncoming cars pass ~1.6 m apart. One-way streets: the centre.
 */
export function laneOffset(w: number, twoWay: number | boolean) {
  if (!twoWay) return 0;
  if (w >= 5.5) return Math.max(0, Math.min(w / 4, w / 2 - 1.6, 3.2));
  return Math.max(0, Math.min(0.95, w / 2 - 1.3));
}

