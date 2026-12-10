// Placement rules for everything that lives on or beside the street, measured against the real
// drivable surface (the same 0.5 m raster the car drives on) instead of guessed offsets:
//
//  1. Nothing stands on asphalt. Poles, lamps, trees, shelters are tested against the raster and
//     moved onto the pavement or dropped.
//  2. Junction mouths are measured: walking back from a junction along an approach, the stop line
//     sits where the kerb-to-kerb width returns to the street's normal width.
//  3. Signals: one pole per approach into a controlled junction, on the right-hand pavement
//     0.8 m behind the kerb at the stop line, facing oncoming traffic.
//  4. Stop lines: perpendicular to the approach, from the centre line (or left kerb on one-way
//     streets) to the right kerb, at the measured mouth.
//  5. Zebra crossings: kerb to kerb, oriented to the street; near junctions they sit between the
//     stop line and the junction.
//  6. Lamps: on the pavement behind the measured kerb, kept clear of junction mouths and signals.
import type { Streets } from '../sim/streets';

/**
 * The ground a placer measures against. `isRoad`: the roadway (the kerb is where it ends). `occupied`, where the
 * placement raster carries the houses (src/city/placement.ts withFootprints): a ground-standing building there, so
 * no foot stands in one.
 */
export interface Raster { isRoad(x: number, y: number): boolean; occupied?(x: number, y: number): boolean }

/** Distance from (x,y) along unit (dx,dy) to the first off-road point (the kerb), up to max. */
export function kerbDistance(r: Raster, x: number, y: number, dx: number, dy: number, max = 30) {
  for (let d = 0.25; d <= max; d += 0.25) if (!r.isRoad(x + dx * d, y + dy * d)) return d;
  return max;
}

/** True when a disc of radius rad at (x,y) touches neither the road nor (where the raster knows them) a house. */
export function offRoad(r: Raster, x: number, y: number, rad: number) {
  const occ = r.occupied;
  if (r.isRoad(x, y) || (occ && occ(x, y))) return false;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (r.isRoad(px, py) || (occ && occ(px, py))) return false;
  }
  return true;
}

/** Nearest spot within maxShift where a disc of radius rad is clear of the road, or null. */
export function settle(r: Raster, x: number, y: number, rad: number, maxShift: number): [number, number] | null {
  if (offRoad(r, x, y, rad)) return [x, y];
  for (let d = 0.5; d <= maxShift; d += 0.5) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (offRoad(r, px, py, rad)) return [px, py];
    }
  }
  return null;
}

/** An approach into a junction, measured. Direction of travel is m → j. */
export interface Mouth {
  j: number;
  m: number;
  /** unit direction of travel */
  dx: number; dy: number;
  /** distance back from the junction node to the stop line */
  t: number;
  /** centre-line point at the stop line */
  x: number; y: number;
  /** kerb distances there, to the right and left of travel */
  right: number; left: number;
  oneway: boolean;
}

/** Undirected neighbour lists. */
export function neighbours(st: Streets) {
  const nb: number[][] = Array.from({ length: st.count }, () => []);
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i];
    if (a === b) continue;
    if (!nb[a].includes(b)) nb[a].push(b);
    if (!nb[b].includes(a)) nb[b].push(a);
  }
  return nb;
}

export function canDrive(st: Streets, a: number, b: number) {
  for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.adj[e] === b) return true;
  return false;
}

/** Measures the stop-line position on the approach m → j (rule 2). */
export function measureMouth(st: Streets, r: Raster, m: number, j: number): Mouth {
  let dx = st.x[j] - st.x[m], dy = st.y[j] - st.y[m];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  const road = st.roadBetween(m, j);
  const nominal = road >= 0 ? st.roadWidth[road] : 6;
  const oneway = road >= 0 ? !st.roadTwoWay[road] : false;
  // right of travel with y south is (-dy, dx)
  const rx = -dy, ry = dx;
  let t = Math.min(len * 0.7, 12), right = nominal / 2, left = nominal / 2;
  for (let s = 2; s < len - 0.5; s += 0.5) {
    const px = st.x[j] - dx * s, py = st.y[j] - dy * s;
    const rr = kerbDistance(r, px, py, rx, ry, 25), ll = kerbDistance(r, px, py, -rx, -ry, 25);
    if (rr + ll <= nominal + 0.9) { t = Math.min(len - 0.3, s + 1.0); break; }
  }
  const x = st.x[j] - dx * t, y = st.y[j] - dy * t;
  right = kerbDistance(r, x, y, rx, ry, 25);
  left = kerbDistance(r, x, y, -rx, -ry, 25);
  return { j, m, dx, dy, t, x, y, right, left, oneway };
}
