// Cars parked along the kerbs. One layout for everything: the renderer draws these spots (src/render/parkedCars.ts)
// and the simulation adds the ones near the action as standing bodies, so the network's car, the cars of an
// evolving population and offline training all see them with their sensors and can run into them (before,
// they were drawn only, and every car drove straight through them).
// A car is parked only where the street leaves room beyond the lane moving cars use, by the very rule routes
// use for their lane lines (laneOffset, carriageways of divided roads keeping right), never near a junction, a
// tram track or a crossing.
import type { Streets } from './streets';
import type { Surface } from './surface';
import type { Body, Obstacles } from './obstacles';
import { laneOffset, Route, COMFORT_KERB, COMFORT_MAX } from './route';
import { ON_STREET, ON_DECK } from './surface';
import { hyp } from './fmath';

export const PARKED_IDS = 8_000_000;
export const PARKED_W = 1.78, PARKED_L = 3.66;
const GAP = 1.4;

/** y: the height it stands at (a deck's, on a raised road); lvl: the level it meets others on (obstacles.ts LEVEL) */
/** y: the height it stands at (a deck's); lvl: the level it meets others on (decks.ts LEVEL); park: in a car park's bay
 *  (the deck's: all of them drawn from afar, src/render/parkedCars.ts) rather than at a kerb */
export interface ParkedSpot { x: number; z: number; h: number; c: number; t: number; y?: number; lvl?: number; park?: boolean }

// Italian street colours: lots of white, greys and black, some city-car pastels and a few reds
export const PARKED_PAINT = [0xf2f0eb, 0xe9e7e2, 0xb9bcbf, 0x8d9196, 0x55595e, 0x1f2124, 0x24324f, 0x8e1f22, 0xc9b79a, 0x6f8a95, 0xb04a2c, 0xd8d0bd];

/**
 * The cars in a deck's car park (the map's `asphalt.deckBays`: x, z in dm, the bay's axis in milliradians, how often it
 * is taken per mille: the Bussa's full at its south end, sparse in its north half, as in the aerial reference), taken by
 * a hash of the bay (not the street spots' draw, so a change elsewhere leaves them be), centred in it, nose to the
 * aisle (the bay's axis) within half a degree, at the deck's height (`height`), on its level.
 */
export function carParkSpots(bays: ArrayLike<number>, height: (x: number, z: number) => number, paint = PARKED_PAINT): ParkedSpot[] {
  const out: ParkedSpot[] = [];
  const hash = (i: number, k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i + 3 < bays.length; i += 4) {
    const b = i / 4;
    if (hash(b, 1) * 1000 >= bays[i + 3]) continue;
    const x = bays[i] / 10, z = bays[i + 1] / 10, h = bays[i + 2] / 1000 + (hash(b, 3) - 0.5) * 0.02;
    out.push({ x, z, h, c: paint[Math.floor(hash(b, 4) * paint.length)], t: hash(b, 5), y: Math.max(0, height(x, z)), lvl: 3, park: true });
  }
  return out;
}

export function parkingSpots(st: Streets, sf: Surface, tram: ArrayLike<number>[], crossings: ArrayLike<number>, paint = PARKED_PAINT): ParkedSpot[] {
  const spots: ParkedSpot[] = [];
  const deg = new Uint16Array(st.count);
  for (let i = 0; i < st.segA.length; i++) { deg[st.segA[i]]++; deg[st.segB[i]]++; }
  const grid = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 20) + 1000) * 4000 + Math.floor(z / 20) + 1000;
  const near = (x: number, z: number, list: Map<number, number[]>, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = list.get(key(x + i * 20, z + j * 20));
      if (c) for (let k = 0; k < c.length; k += 2) if (hyp(c[k] - x, c[k + 1] - z) < r) return true;
    }
    return false;
  };
  const add = (m: Map<number, number[]>, x: number, z: number) => { const k = key(x, z); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x, z); };
  // the tracks as points every 2 m along each line (its own points alone can be 40 m apart on a straight, and a car
  // was parked on the rails between them, where trams stood behind it for good)
  for (const l of tram) {
    for (let k = 0; k + 1 < l.length; k += 2) {
      add(grid, l[k], l[k + 1]);
      if (k + 3 >= l.length) break;
      const dx = l[k + 2] - l[k], dz = l[k + 3] - l[k + 1], n = Math.floor(hyp(dx, dz) / 2);
      for (let q = 1; q < n; q++) add(grid, l[k] + (dx * q) / n, l[k + 1] + (dz * q) / n);
    }
  }
  const cross = new Map<number, number[]>();
  for (let k = 0; k < crossings.length; k += 2) add(cross, crossings[k], crossings[k + 1]);
  for (let v = 0; v < st.count; v++) if (deg[v] >= 3) add(cross, st.x[v], st.y[v]);
  // (the draws of each street piece from its own seed, its two nodes': a change at one street leaves the parked cars of
  // every other street where they were; one sequence for the whole city moved them all)
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const seedFor = (a: number, b: number) => { seed = ((Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0) % 2147483646 + 1; rnd(); rnd(); };
  // the real lane lines near each street piece: routes along the street through it (two nodes on either side,
  // through bends), each way it is driven, built exactly as cars' routes are (bends, width changes and corner
  // arcs move lanes away from the simple offset rule; a parked car there stood in the lane)
  const nb: number[][] = Array.from({ length: st.count }, () => []);
  for (let i = 0; i < st.segA.length; i++) { nb[st.segA[i]].push(st.segB[i]); nb[st.segB[i]].push(st.segA[i]); }
  const hasEdge = (a: number, b: number) => { for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.adj[e] === b) return true; return false; };
  const extend = (from: number, to: number) => {
    const out: number[] = [];
    let prev = from, cur = to;
    for (let k = 0; k < 2; k++) {
      const next = nb[cur].filter((x) => x !== prev);
      if (next.length !== 1) break;
      prev = cur; cur = next[0]; out.push(cur);
    }
    return out;
  };
  // every street piece by area, to keep spots out of other streets' carriageways (the two carriageways of a
  // divided road share one asphalt area: the kerb search from one ran across into the other's lane)
  const segGrid = new Map<number, number[]>();
  const sk = (x: number, z: number) => (Math.floor(x / 25) + 2000) * 4000 + Math.floor(z / 25) + 2000;
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i], l = hyp(st.x[b] - st.x[a], st.y[b] - st.y[a]);
    for (let d = 0; d <= l; d += 10) {
      const t = l ? d / l : 0, k = sk(st.x[a] + (st.x[b] - st.x[a]) * t, st.y[a] + (st.y[b] - st.y[a]) * t);
      const list = segGrid.get(k) ?? []; if (!list.length) segGrid.set(k, list);
      if (list[list.length - 1] !== i) list.push(i);
    }
  }
  const inOtherStreet = (x: number, z: number, own: number) => {
    const cx = Math.floor(x / 25), cz = Math.floor(z / 25);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
      for (const q of segGrid.get((gx + 2000) * 4000 + gz + 2000) ?? []) {
        if (q === own) continue;
        // (a street on the other level, a deck over this one or the street under it, is not in its way)
        if (!!st.roadDeck?.[st.segRoad[q]] !== !!st.roadDeck?.[st.segRoad[own]]) continue;
        const a = st.segA[q], b = st.segB[q];
        // (pieces sharing a node count too: a continuation of my own street only reaches me at that node, at least
        // 6 m away, while the twin carriageway of a divided road can meet mine at a node and run right alongside)
        const vx = st.x[b] - st.x[a], vz = st.y[b] - st.y[a], m2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - st.x[a]) * vx + (z - st.y[a]) * vz) / m2));
        const d = hyp(st.x[a] + vx * t - x, st.y[a] + vz * t - z);
        // within that street's own half width plus half a parked car: standing in its carriageway
        if (d < st.roadWidth[st.segRoad[q]] / 2 + PARKED_W / 2) return true;
      }
    }
    return false;
  };
  const lanePoints = (a: number, b: number) => {
    const pts: number[] = [];
    const chain = [...extend(b, a).reverse(), a, b, ...extend(a, b)];
    for (const nodes of [chain, [...chain].reverse()]) {
      let ok = true;
      for (let k = 0; k + 1 < nodes.length && ok; k++) ok = hasEdge(nodes[k], nodes[k + 1]);
      if (!ok) continue;
      const r = new Route(st, nodes);
      for (let i = 0; i < r.size; i++) pts.push(r.x[i], r.y[i]);
    }
    return pts;
  };
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i], r = st.segRoad[i];
    if (st.roadTunnel[r]) continue; // nobody parks in a tunnel
    seedFor(a, b);
    // (on a deck the kerb is the deck's own, and the car stands at its height)
    const deck = !!st.roadDeck?.[r], on = deck ? ON_DECK : ON_STREET;
    const ax = st.x[a], az = st.y[a], bx = st.x[b], bz = st.y[b];
    const len = hyp(bx - ax, bz - az);
    if (len < PARKED_L + 4) continue;
    // (nobody parks at a deck's kerb: the Bussa's carriageway is a through road, its cars stand in its car park,
    // carParkSpots, as in the aerial reference)
    if (deck) continue;
    const w = st.roadWidth[r], two = st.roadTwoWay[r];
    // the lane rule of routes: two-way streets and divided-road carriageways keep right, other one-ways the centre
    const twin = !two && (st.keepsRight(a, b) || st.keepsRight(b, a));
    const lane = laneOffset(w, two || twin);
    const ux = (bx - ax) / len, uz = (bz - az) / len, px = -uz, pz = ux; // right of the a->b direction
    // a one-way carriageway keeps right in its own direction of travel
    const twinDir = twin ? (st.keepsRight(a, b) ? 1 : -1) : 0;
    for (const side of [1, -1]) {
      // moving cars reach out to their lane offset + half a car + a margin on this side of the road
      const centre = two ? (side > 0 ? lane : -lane) * side : twin ? lane * twinDir * side : 0;
      const reach = Math.max(0, centre) + 0.93 + 0.55;
      let lanes: number[] | null = null;
      for (let s = 6; s + PARKED_L < len - 6; s += PARKED_L + GAP) {
        const t = s + PARKED_L / 2;
        const cx = ax + ux * t, cz = az + uz * t;
        const kerb = sf.ray(cx, cz, px * side, pz * side, 12, on);
        // (a lane closer than COMFORT_KERB to the other kerb is eased this way, up to COMFORT_MAX: see Route)
        const ease = COMFORT_MAX && sf.ray(cx, cz, -px * side, -pz * side, 12, on) + centre < COMFORT_KERB ? COMFORT_MAX : 0;
        if (kerb - 0.25 - PARKED_W < reach + ease || kerb > 9) continue;
        const off = kerb - 0.25 - PARKED_W / 2;
        const x = cx + px * side * off, z = cz + pz * side * off;
        // the whole car on asphalt, its ends and its four corners (0.3 m in: a corner over the kerb or into a house's
        // wall was a parked car standing half on the pavement), away from tracks, crossings and junction boxes
        if (!sf.isRoadOn(x + ux * 1.9, z + uz * 1.9, on) || !sf.isRoadOn(x - ux * 1.9, z - uz * 1.9, on)) continue;
        if (near(x, z, grid, 4.5) || near(x, z, cross, 14)) continue;
        if (rnd() < 0.3) continue; // gaps, as on a real street
        // (the car as it will stand, its slight angle to the kerb drawn first, its four corners 0.3 m in on the road)
        const skew = (rnd() - 0.5) * 0.04, cu = Math.cos(Math.atan2(uz, ux) + skew), su = Math.sin(Math.atan2(uz, ux) + skew);
        let corners = true;
        for (const [L, W] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const qx = x + cu * (PARKED_L / 2 - 0.3) * L - su * (PARKED_W / 2 - 0.3) * W, qz = z + su * (PARKED_L / 2 - 0.3) * L + cu * (PARKED_W / 2 - 0.3) * W;
          if (!sf.isRoadOn(qx, qz, on)) { corners = false; break; }
        }
        if (!corners) continue;
        if (inOtherStreet(x, z, i)) continue;
        // no lane may pass within a car's width of it (both half widths and a margin)
        lanes ??= lanePoints(a, b);
        const hh = Math.atan2(uz, ux);
        let clear = true;
        for (let k = 0; k < lanes.length && clear; k += 2) {
          const dx = lanes[k] - x, dz = lanes[k + 1] - z;
          const lon = Math.abs(dx * Math.cos(hh) + dz * Math.sin(hh)), lat = Math.abs(dz * Math.cos(hh) - dx * Math.sin(hh));
          if (lon < PARKED_L / 2 + 1.2 && lat < PARKED_W / 2 + 0.93 + 0.35) clear = false;
        }
        if (!clear) continue;
        // facing the traffic on its side of the road
        const flip = two ? side < 0 : twinDir < 0; // a carriageway's cars all face its one direction
        const h = Math.atan2(uz, ux) + (flip ? Math.PI : 0) + skew;
        const spot: ParkedSpot = { x, z, h, c: paint[Math.floor(rnd() * paint.length)], t: rnd() };
        if (deck) { spot.y = st.z[a] + ((st.z[b] - st.z[a]) * t) / len; spot.lvl = 3; }
        spots.push(spot);
      }
    }
  }
  return spots;
}

/** Standing bodies for the parked cars, found by area, for the obstacle field. */
export class ParkedBodies {
  private bodies: Body[];
  private grid = new Map<number, number[]>();
  private static CELL = 40;
  constructor(readonly spots: ParkedSpot[]) {
    this.bodies = spots.map((s, i) => ({ x: s.x, y: s.z, h: s.h, v: 0, id: PARKED_IDS + i, fixedLvl: s.lvl ?? 0 }));
    spots.forEach((s, i) => {
      const k = this.key(s.x, s.z);
      let list = this.grid.get(k);
      if (!list) this.grid.set(k, (list = []));
      list.push(i);
    });
  }
  private key(x: number, y: number) { return (Math.floor(x / ParkedBodies.CELL) + 2000) * 4000 + Math.floor(y / ParkedBodies.CELL) + 2000; }
  /** Adds every parked car within about r m of (x, y). */
  addNear(obstacles: Obstacles, x: number, y: number, r: number) {
    const C = ParkedBodies.CELL, n = Math.ceil(r / C);
    const cx = Math.floor(x / C), cy = Math.floor(y / C);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const list = this.grid.get((cx + i + 2000) * 4000 + cy + j + 2000);
      if (list) for (const k of list) obstacles.add(this.bodies[k]);
    }
  }
}
