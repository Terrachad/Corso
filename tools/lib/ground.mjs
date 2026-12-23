// The ground the city stands on, as one height field over the map's box (tools/build-map.mjs, "the ground").
//
// The Comune di Milano's topographic database (DBT 2020) surveys the city in 3D: every vertex of the surfaces that
// carry traffic has its height above sea level, and so do the spot heights and the foot of every building's volume
// (tools/fetch-dbt-ground.mjs, data-raw/dbt/ground.json). The field is built from them on a grid of STEP m, GRID nodes
// a side (a square of 4096 m round the box, as src/sim/ground.ts meshes it), in metres above sea level:
//  1. the ground's own heights: the spot heights on the ground that agree with the surveyed street round them (not a
//     car's roof, a kerb, a heap: SPOT_R, SPOT_STREET, SPOT_OFF), and the vertices of the surfaces in the open (seat
//     '01', open: level '02'), the street's own (vehicle and road areas) before the footways' and the cycle tracks', which
//     stand a kerb over it (the city adds its kerbs itself). Not a surface on a structure (a bridge's deck, seat '02')
//     or in a tunnel (seat '03'), nor a bridge's outline; nor anything within the map's own decks and tunnels (their
//     centre lines, half their width and EXCLUDE_M more): those are levels of their own, drawn and driven at their
//     own heights over the ground (src/city/decks.ts, src/sim/decks.ts). A ramp up to a structure or down into one (a
//     surface whose heights differ by more than RAMP_RISE that meets one of those) counts only where nothing else
//     does, away from the map's decks, and not where it falls SLOPE_PIT under the ground round it: a square's steps
//     up to its podium, a garden's slope, not a stair down into a station. A street the map lays at its own level
//     over a bridge of the survey's that it does not raise (Via Farini over the railway) takes the bridge's deck and
//     its ramps. And where none of those is, the green areas' (gardens, lawns, a moat's floor and banks: their outline's
//     vertices and the spot heights inside them), not where they stand GREEN_OFF off that ground with no spot height
//     within GREEN_R as low or as high to back them. A spot height on a raised forecourt (an open space round a
//     building that a flight of steps borders, PLATFORM_RISE or more over its outline: a church's sagrato) is the
//     platform's, not the ground's, and left out (tools/export-steps.ts lists those platforms, the flights and the walls);
//  2. a node takes the median of the heights within half a step of it; where none, the lowest foot of a building's
//     volume there, when it lies within FOOT_TRUST of the ground round it (a volume's foot on another's roof is not);
//  3. the water keeps a level surface: each water body of the map (its areas and its canals) takes the survey's
//     water level where the survey has its surface, otherwise the lowest ground along its banks, WATER_DROP below;
//  4. the nodes in between take the smoothest surface through the known ones (Laplace's, by multigrid), the whole is
//     smoothed SMOOTH times over 3 x 3 nodes (the water held, and the green areas' nodes off the streets, and a
//     square's outline at the square's own height, SQUARE_HOLD: a podium's edge over its stairs and walls; a street
//     along itself only, STREET_SMOOTH times more; off the streets, not across a step the survey has, STEP_KEEP or more
//     from node to node: a podium's edge, a cutting's side), and past the box the field comes, at the square's edge, to the plane that fits the box best
//     (the plain's tilt: the far city and the slab beyond stand on it).
// The field is written relative to the height at the map's origin (`base`, cm above sea level), in centimetres, each
// row's differences as zigzag varints, in base64: about a byte a node. The plane past the square: `edge`, its height
// at the map's origin (cm over `base`), and `tilt`, its rise east and south (1e-5 m a metre).
//
// Without the whole box's survey, GROUND=sample builds the field from what the repository holds of it: the
// Cavalcavia Bussa's box (data-raw/dbt/bussa.json) and the stations' sites (data-raw/stations/dbt.json, spot heights and
// volumes). There the ground is the surveyed one; farther than PRIOR_M from any surveyed node it is level, at their mean.
// GROUND_TEST=<m> adds a made-up relief of that amplitude, for reviewing the drawing on slopes only.

export const STEP = 4, GRID = 1025;
const RAMP_RISE = 0.8, EXCLUDE_M = 3, FOOT_TRUST = 1.2, WATER_DROP = 0.5, PRIOR_M = 150, OUTLIER = 1.5, OUTLIER_R = 24, STREET_M = 4, SMOOTH = 8, STREET_SMOOTH = 8, SPOT_R = 6, SPOT_STREET = 0.12, SPOT_OFF = 0.3, BRIDGE_REACH = 3, BRIDGE_STEP = 1.2, RAMP_REACH = 25, STEP_KEEP = 2, RAMP_CLEAR = 60, SLOPE_PIT = 1.5, EDGE_GRADE = 0.08, EDGE_LONG = 50, SLOPE_SPAN = 9, COVERED_PIT = 0.4, SQUARE_HOLD = 0.15, PLATFORM_RISE = 0.3, GREEN_OFF = 1.5, GREEN_R = 15, GREEN_SPOT = 1;

/** a ring's vertices and points every two metres along its edges, its heights between them (a ramp's or a deck's
 * long sides, a podium's edges) */
function alongRing(r, into) {
  for (let k = 0; k < r.length; k += 3) {
    const j = (k + 3) % r.length, dx = r[j] - r[k], dy = r[j + 1] - r[k + 1], len = Math.hypot(dx, dy);
    // (an edge steeper than EDGE_GRADE is no ramp's side: a stair, or a survey's slip; nor one longer than EDGE_LONG,
    // across a whole square from one corner to another: their ends only)
    const n = Math.abs(r[j + 2] - r[k + 2]) > EDGE_GRADE * len || len > EDGE_LONG ? 0 : Math.floor(len / 2);
    for (let q = 0; q <= n; q++) into.push(r[k] + (dx * q) / (n + 1), r[k + 1] + (dy * q) / (n + 1), r[k + 2] + ((r[j + 2] - r[k + 2]) * q) / (n + 1));
  }
}

/** the surveyed layers as fetch-dbt-ground.mjs writes them (x, y dm; z cm), into points in metres with their kind */
function surveyPoints(layers, log) {
  const pts = { ground: [], walk: [], structure: [], ramp: [], rampFrom: [], covered: [], green: [], square: [], spots: [], allSpots: [], feet: [], water: [] };
  const polys = [];
  for (const name of ['veicolare', 'stradale', 'ciclabile', 'pedonale']) for (const ft of layers[name] ?? []) {
    const rings = (ft.rings ?? []).map((r) => { const o = []; for (let k = 0; k + 2 < r.length; k += 3) if (Number.isFinite(r[k + 2])) o.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100); return o; }).filter((r) => r.length >= 9);
    if (!rings.length) continue;
    let lo = Infinity, hi = -Infinity;
    for (const r of rings) for (let k = 2; k < r.length; k += 3) { lo = Math.min(lo, r[k]); hi = Math.max(hi, r[k]); }
    polys.push({ name, id: ft.id, rings, liv: ft.liv, sed: ft.sed, zon: ft.zon, off: ft.sed !== '01' || ft.liv === '01', sloped: hi - lo > RAMP_RISE, lo, hi });
  }
  // (a ramp: a sloped surface that meets one that is off the ground, or a ramp; two surfaces meet where they share a
  // vertex, to half a metre)
  const at = new Map(), key = (x, y) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  polys.forEach((p, i) => { for (const r of p.rings) for (let k = 0; k < r.length; k += 3) { const kk = key(r[k], r[k + 1]); let l = at.get(kk); if (!l) at.set(kk, (l = [])); l.push(i); } });
  let ramps = 0;
  for (let pass = 0, grew = true; pass < 4 && grew; pass++) {
    grew = false;
    polys.forEach((p, i) => {
      if (p.off || !p.sloped) return;
      for (const r of p.rings) for (let k = 0; k < r.length; k += 3) for (const j of at.get(key(r[k], r[k + 1])) ?? []) if (j !== i && polys[j].off) { p.off = true; p.ramp = true; ramps++; grew = true; return; }
    });
  }
  const polysUnder = (p) => p.liv === '01' || p.sed !== '02';
  let off = 0;
  for (const p of polys) {
    // (a surface on a structure in the open, a bridge's deck: kept apart, for a street the map lays over water)
    if (p.off && !p.ramp) for (const r of p.rings) if (p.rings.length && !polysUnder(p)) alongRing(r, pts.structure);
    // (a ramp's own surface, on the ground: kept apart too, for a street the map lays over a bridge it does not raise)
    // (not one that spans more than SLOPE_SPAN from its lowest vertex to its highest: a stair down into a station, up to
    // a roof's terrace, or a slip of the survey's)
    if (p.ramp && p.hi - p.lo <= SLOPE_SPAN) { pts.rampFrom.push(pts.ramp.length); for (const r of p.rings) alongRing(r, pts.ramp); }
    // (a surface in the open but covered, under a building's overhang or through a passage: kept apart, the last ground
    // a node takes, and not where it falls COVERED_PIT under the ground round it, a ramp down to a courtyard or a garage)
    if (p.liv === '01' && p.sed === '01' && !p.ramp) for (const r of p.rings) alongRing(r, pts.covered);
    // (a square for people only, a podium, a forecourt, in the open on the ground, a ramp's or not: its outline's heights
    // are held, below)
    if (p.zon === '09' && p.liv === '02' && p.sed === '01') for (const r of p.rings) for (let k = 0; k < r.length; k += 3) pts.square.push(r[k], r[k + 1], r[k + 2]);
    if (p.off) { off++; continue; }
    // (the footways and the cycle tracks stand a kerb over the street: the street's own heights go first, below)
    const into = p.name === 'pedonale' || p.name === 'ciclabile' ? pts.walk : pts.ground;
    for (const r of p.rings) for (let k = 0; k < r.length; k += 3) into.push(r[k], r[k + 1], r[k + 2]);
  }
  // (the green areas: gardens, lawns, flower beds, each vertex with its height; their gentle edges every two metres.
  // A spot height inside one is the lawn's own ground between its edges, a moat's floor: it goes with them)
  const greens = [], gcell = new Map(), GC = 50;
  for (const ft of layers.verde ?? []) for (const r of ft.rings ?? []) {
    const o = []; for (let k = 0; k + 2 < r.length; k += 3) if (Number.isFinite(r[k + 2])) o.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100);
    if (o.length < 9) continue;
    alongRing(o, pts.green);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < o.length; k += 3) { x0 = Math.min(x0, o[k]); x1 = Math.max(x1, o[k]); y0 = Math.min(y0, o[k + 1]); y1 = Math.max(y1, o[k + 1]); }
    const g = greens.push(o) - 1;
    for (let a = Math.floor(x0 / GC); a <= Math.floor(x1 / GC); a++) for (let b = Math.floor(y0 / GC); b <= Math.floor(y1 / GC); b++) { const kk = a * 100000 + b; let l = gcell.get(kk); if (!l) gcell.set(kk, (l = [])); l.push(g); }
  }
  // (within the area's own heights, GREEN_SPOT m wider at most: one far under them is a shaft or a pit in the lawn)
  const inGreen = (x, y, z) => {
    for (const g of gcell.get(Math.floor(x / GC) * 100000 + Math.floor(y / GC)) ?? []) {
      const r = greens[g];
      let inside = false, lo = Infinity, hi = -Infinity;
      for (let a = 0, b = r.length - 3; a < r.length; b = a, a += 3) {
        if ((r[a + 1] > y) !== (r[b + 1] > y) && x < ((r[b] - r[a]) * (y - r[a + 1])) / (r[b + 1] - r[a + 1]) + r[a]) inside = !inside;
        lo = Math.min(lo, r[a + 2]); hi = Math.max(hi, r[a + 2]);
      }
      if (inside) return z >= lo - GREEN_SPOT && z <= hi + GREEN_SPOT ? 1 : -1;
    }
    return 0;
  };
  // (a raised forecourt, a church's sagrato up its steps: an open space round a building that a flight of steps borders.
  // A spot height in it PLATFORM_RISE or more over its outline is the platform's, not the ground's: left out, for the
  // builders to raise it on its steps)
  const plats = [], pcell = new Map(), PC = 50, fcell = new Map();
  for (const ft of layers.detail ?? []) if (ft.ty === '02') for (const q of (ft.rings ?? []).slice(0, 1)) for (let k = 0; k + 1 < q.length; k += 3) { const kk = Math.floor(q[k] / 10) * 100000 + Math.floor(q[k + 1] / 10); let l = fcell.get(kk); if (!l) fcell.set(kk, (l = [])); l.push(q[k] / 10, q[k + 1] / 10); }
  for (const ft of layers.yard ?? []) {
    if (ft.ty !== '03' && ft.ty !== '08') continue;
    const q = ft.rings?.[0]; if (!q || q.length < 12) continue;
    const o = [], zs = []; for (let k = 0; k + 2 < q.length; k += 3) { o.push(q[k] / 10, q[k + 1] / 10); if (Number.isFinite(q[k + 2])) zs.push(q[k + 2] / 100); }
    if (!zs.length) continue;
    let flight = false;
    for (let k = 0; k < o.length && !flight; k += 2) for (const l of [fcell.get(Math.floor(o[k]) * 100000 + Math.floor(o[k + 1])) ?? []]) for (let j = 0; j < l.length; j += 2) if (Math.hypot(l[j] - o[k], l[j + 1] - o[k + 1]) < 1) { flight = true; break; }
    if (!flight) continue;
    zs.sort((a, b) => a - b);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < o.length; k += 2) { x0 = Math.min(x0, o[k]); x1 = Math.max(x1, o[k]); y0 = Math.min(y0, o[k + 1]); y1 = Math.max(y1, o[k + 1]); }
    const g = plats.push({ o, z: zs[zs.length >> 1] }) - 1;
    for (let a = Math.floor(x0 / PC); a <= Math.floor(x1 / PC); a++) for (let b = Math.floor(y0 / PC); b <= Math.floor(y1 / PC); b++) { const kk = a * 100000 + b; let l = pcell.get(kk); if (!l) pcell.set(kk, (l = [])); l.push(g); }
  }
  const onPlatform = (x, y, z) => {
    for (const g of pcell.get(Math.floor(x / PC) * 100000 + Math.floor(y / PC)) ?? []) {
      const { o, z: base } = plats[g];
      if (z < base + PLATFORM_RISE) continue;
      let inside = false;
      for (let a = 0, b = o.length - 2; a < o.length; b = a, a += 2) if ((o[a + 1] > y) !== (o[b + 1] > y) && x < ((o[b] - o[a]) * (y - o[a + 1])) / (o[b + 1] - o[a + 1]) + o[a]) inside = !inside;
      if (inside) return true;
    }
    return false;
  };
  const S = layers.spots;
  let greenSpots = 0, platformSpots = 0;
  if (S && S.p) for (let i = 0; i * 3 < S.p.length; i++) if ((S.sed?.[i] ?? '01') === '01' && Number.isFinite(S.p[i * 3 + 2])) {
    const x = S.p[i * 3] / 10, y = S.p[i * 3 + 1] / 10, z = S.p[i * 3 + 2] / 100;
    if (onPlatform(x, y, z)) { platformSpots++; continue; }
    pts.allSpots.push(x, y, z);
    const g = inGreen(x, y, z);
    if (g > 0) { pts.green.push(x, y, z); greenSpots++; } else if (g === 0) pts.spots.push(x, y, z);
  }
  log.greenSpots = greenSpots; log.platformSpots = platformSpots;
  for (const v of layers.volumes ?? []) {
    if (v.foot == null || !v.ring) continue;
    for (let k = 0; k + 1 < v.ring.length; k += 2) pts.feet.push(v.ring[k] / 10, v.ring[k + 1] / 10, v.foot / 100);
  }
  for (const [name, list] of Object.entries(layers)) if (name.startsWith('water-')) for (const ft of list) for (const r of ft.rings ?? []) for (let k = 0; k + 2 < r.length; k += 3) if (Number.isFinite(r[k + 2])) pts.water.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100);
  const bridges = [];
  for (const ft of layers.ponte ?? []) for (const r of ft.rings ?? []) { const o = []; for (let k = 0; k + 2 < r.length; k += 3) o.push([r[k] / 10, r[k + 1] / 10]); if (o.length >= 3) bridges.push(o); }
  log.surfaces = polys.length; log.surfacesOff = off; log.ramps = ramps;
  return { pts, bridges };
}

/** the surveyed layers the repository holds without the whole box's fetch: the Bussa's box and the stations' sites */
export function sampleLayers(bussa, stations) {
  const layers = { ...(bussa?.layers ?? {}) };
  const p = [], sed = [], volumes = [];
  for (const site of Object.values(stations?.sites ?? {})) {
    for (const s of site.spots ?? []) if (s.p) { p.push(...s.p); sed.push('01'); }
    for (const v of site.volumes ?? []) {
      const r = v.rings?.[0];
      if (!r) continue;
      const ring = [], zs = [];
      for (let k = 0; k + 2 < r.length; k += 3) { ring.push(r[k], r[k + 1]); zs.push(r[k + 2]); }
      volumes.push({ id: v.id, foot: Math.min(...zs), ring });
    }
  }
  layers.spots = { p, sed };
  layers.volumes = volumes;
  return layers;
}

const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** Laplace's surface through the known nodes (`known` 1), by a pyramid of coarser grids and relaxation at each */
function fill(v, known, n) {
  if (n <= 3) {
    let s = 0, c = 0;
    for (let i = 0; i < n * n; i++) if (known[i]) { s += v[i]; c++; }
    for (let i = 0; i < n * n; i++) if (!known[i]) v[i] = c ? s / c : 0;
    return;
  }
  const m = (n + 1) >> 1, cv = new Float64Array(m * m), ck = new Uint8Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    let s = 0, c = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const x = i * 2 + di, y = j * 2 + dj;
      if (x < 0 || y < 0 || x >= n || y >= n || !known[y * n + x]) continue;
      s += v[y * n + x]; c++;
    }
    if (c) { cv[j * m + i] = s / c; ck[j * m + i] = 1; }
  }
  fill(cv, ck, m);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = y * n + x;
    if (known[k]) continue;
    const fx = x / 2, fy = y / 2, x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(m - 1, x0 + 1), y1 = Math.min(m - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    v[k] = (cv[y0 * m + x0] * (1 - tx) + cv[y0 * m + x1] * tx) * (1 - ty) + (cv[y1 * m + x0] * (1 - tx) + cv[y1 * m + x1] * tx) * ty;
  }
  for (let it = 0; it < 24; it++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = y * n + x;
    if (known[k]) continue;
    let s = 0, c = 0;
    if (x > 0) { s += v[k - 1]; c++; } if (x + 1 < n) { s += v[k + 1]; c++; }
    if (y > 0) { s += v[k - n]; c++; } if (y + 1 < n) { s += v[k + n]; c++; }
    v[k] = s / c;
  }
}

/** marks the nodes within `hw` m of the segment (ax, ay)-(bx, by), metres in the grid's frame */
function markSegment(mask, gx0, gy0, ax, ay, bx, by, hw, value = 1) {
  const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - gx0) / STEP)), i1 = Math.min(GRID - 1, Math.ceil((Math.max(ax, bx) + hw - gx0) / STEP));
  const j0 = Math.max(0, Math.floor((Math.min(ay, by) - hw - gy0) / STEP)), j1 = Math.min(GRID - 1, Math.ceil((Math.max(ay, by) + hw - gy0) / STEP));
  const dx = bx - ax, dy = by - ay, ll = dx * dx + dy * dy || 1;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = gx0 + i * STEP, y = gy0 + j * STEP, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / ll));
    if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= hw) mask[j * GRID + i] = value;
  }
}
function markRing(mask, gx0, gy0, ring, value = 1) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  for (let j = Math.max(0, Math.floor((y0 - gy0) / STEP)); j <= Math.min(GRID - 1, Math.ceil((y1 - gy0) / STEP)); j++)
    for (let i = Math.max(0, Math.floor((x0 - gx0) / STEP)); i <= Math.min(GRID - 1, Math.ceil((x1 - gx0) / STEP)); i++)
      if (inRing(gx0 + i * STEP, gy0 + j * STEP, ring)) mask[j * GRID + i] = value;
}

/**
 * Builds the field. `bounds`: the map's box (dm); `layers`: the survey (fetch-dbt-ground.mjs's layers); `decks`,
 * `tunnels`: the map's centre lines to keep the survey off, as [ax, ay, bx, by, half width] in dm; `streets`: the map's
 * other roads, the same way (the ground along them is held to the street's own level, STREET_M past their sides); `water`: the map's
 * water bodies, each { rings: [[[x, y], ...] dm] } or { line: [x, y, ...] dm, width: m }.
 * Returns { block (for the city file), at(x, y) (m above sea level, x, y in m), stats }.
 */
export function buildGroundField({ bounds, layers, decks = [], tunnels = [], streets = [], water = [], sample = false, test = 0, source = '' }) {
  const log = {};
  const [bx0, by0, bx1, by1] = bounds.map((v) => v / 10);
  const half = ((GRID - 1) * STEP) / 2;
  const gx0 = Math.round((bx0 + bx1) / 2 - half), gy0 = Math.round((by0 + by1) / 2 - half);
  const N = GRID, NN = N * N;
  const node = (x, y) => { const i = Math.round((x - gx0) / STEP), j = Math.round((y - gy0) / STEP); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
  const { pts, bridges } = surveyPoints(layers, log);

  // the map's own decks and tunnels (1), and the survey's bridges (2): no ground point there
  const off = new Uint8Array(NN);
  for (const r of bridges) markRing(off, gx0, gy0, r, 2);
  for (const [ax, ay, bx, by, hw] of [...decks, ...tunnels]) markSegment(off, gx0, gy0, ax / 10, ay / 10, bx / 10, by / 10, hw / 10 + EXCLUDE_M, 1);
  // (and round the map's decks, RAMP_CLEAR past their sides and ends: where the survey's ramps up to them lie, which
  // the map's decks climb themselves)
  const nearDeck = new Uint8Array(NN);
  for (const [ax, ay, bx, by, hw] of decks) markSegment(nearDeck, gx0, gy0, ax / 10, ay / 10, bx / 10, by / 10, hw / 10 + RAMP_CLEAR, 1);
  // the map's streets: the ground along them, out to STREET_M past their sides (1), and their carriageways a metre
  // past their sides (2)
  const street = new Uint8Array(NN);
  for (const [ax, ay, bx, by, hw] of streets) markSegment(street, gx0, gy0, ax / 10, ay / 10, bx / 10, by / 10, hw / 10 + STREET_M, 1);
  for (const [ax, ay, bx, by, hw] of streets) markSegment(street, gx0, gy0, ax / 10, ay / 10, bx / 10, by / 10, hw / 10 + 1, 2);
  // the water bodies, numbered from 1
  const wet = new Uint16Array(NN);
  water.forEach((w, k) => {
    if (w.rings) markRing(wet, gx0, gy0, w.rings[0].map(([x, y]) => [x / 10, y / 10]), k + 1);
    else for (let q = 0; q + 3 < w.line.length; q += 2) markSegment(wet, gx0, gy0, w.line[q] / 10, w.line[q + 1] / 10, w.line[q + 2] / 10, w.line[q + 3] / 10, w.width / 2, k + 1);
  });

  // (a street the map lays over water at the street's own level crosses it on a bridge the map does not raise: there
  // the street is no water, and its ground is the bridge's deck)
  let overWater = 0;
  for (let i = 0; i < NN; i++) if (street[i] === 2 && wet[i] && off[i] !== 1) { wet[i] = 0; off[i] = 3; overWater++; }
  log.overWater = overWater;
  // (and a street the map lays at its own level over one of the survey's bridges, a road bridge over the railway the
  // map does not raise: its ground is the bridge's deck, and the ramps up to it are its ground too, where the street
  // runs onto the bridge from its ramps at about the deck's height. A street the bridge passes over, under it, meets
  // the deck metres lower: left alone)
  const rampNode = new Uint8Array(NN);
  {
    const at = (list, keep) => { const m = new Map(); for (let k = 0; k < list.length; k += 3) { const i = node(list[k], list[k + 1]); if (i >= 0 && keep(i)) { let l = m.get(i); if (!l) m.set(i, (l = [])); l.push(list[k + 2]); } } return m; };
    const deckAt = at(pts.structure, (i) => off[i] === 2);
    const groundAt = at(pts.ground, (i) => street[i] === 2 && !off[i]), rampAt = at(pts.ramp, (i) => street[i] && !off[i]);
    const med = (l) => { l.sort((a, b) => a - b); return l[l.length >> 1]; };
    const seen = new Uint8Array(NN), onDeck = [];
    const around = (i, fn) => { const ix = i % N, iy = (i / N) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = ix + dx, y = iy + dy; if ((dx || dy) && x >= 0 && y >= 0 && x < N && y < N) fn(y * N + x); } };
    let raised = 0;
    for (let s = 0; s < NN; s++) {
      if (seen[s] || street[s] !== 2 || off[s] !== 2) continue;
      const comp = [s], ends = new Set();
      seen[s] = 1;
      for (let q = 0; q < comp.length; q++) around(comp[q], (j) => {
        if (seen[j]) return;
        if (street[j] === 2 && off[j] === 2) { seen[j] = 1; comp.push(j); } else if (street[j] && !off[j]) ends.add(j);
      });
      const deckPts = comp.flatMap((i) => deckAt.get(i) ?? []);
      if (deckPts.length < 3) continue;
      const deck = med(deckPts);
      // (the street just past the bridge's ends, its own surfaces and its ramps', within BRIDGE_REACH nodes)
      const near = new Set();
      for (const e of ends) { const ex = e % N, ey = (e / N) | 0; for (let dy = -BRIDGE_REACH; dy <= BRIDGE_REACH; dy++) for (let dx = -BRIDGE_REACH; dx <= BRIDGE_REACH; dx++) { const j = (ey + dy) * N + ex + dx; if (j >= 0 && j < NN && (groundAt.has(j) || rampAt.has(j))) near.add(j); } }
      const ap = [...near].flatMap((j) => [...(groundAt.get(j) ?? []), ...(rampAt.get(j) ?? [])]);
      const approach = ap.length ? med(ap) : NaN, ok = Math.abs(deck - approach) <= BRIDGE_STEP;
      onDeck.push([gx0 + (s % N) * STEP, gy0 + ((s / N) | 0) * STEP, comp.length, +deck.toFixed(2), +approach.toFixed(2), ok ? 1 : 0]);
      if (!ok) continue;
      // (the deck under the street and its footways, and the ramps from either end, as far as they run along the street)
      for (let q = 0; q < comp.length; q++) { off[comp[q]] = 3; raised++; around(comp[q], (j) => { if (street[j] && off[j] === 2) { off[j] = 3; comp.push(j); } }); }
      // (out to RAMP_REACH nodes from the bridge's ends: the ramps' long sides run on along the streets they meet)
      let ramp = [...ends].filter((j) => rampAt.has(j));
      for (const j of ramp) rampNode[j] = 1;
      for (let d = 0; d < RAMP_REACH && ramp.length; d++) {
        const next = [];
        for (const i of ramp) around(i, (j) => { if (!rampNode[j] && street[j] && !off[j] && rampAt.has(j)) { rampNode[j] = 1; next.push(j); } });
        ramp = next;
      }
    }
    log.overBridges = raised;
    log.rampNodes = rampNode.reduce((a, b) => a + b, 0);
    if (process.env.GROUND_DIAG) console.log('streets over the survey\'s bridges [x, y, nodes, deck, approach, raised]:', JSON.stringify(onDeck));
  }

  // (a spot height that stands off the surveyed street round it, a car's roof, a kerb, a heap on a site: dropped. The
  // street's own surfaces within SPOT_R, at least three of their vertices, give the level; along a street a spot may
  // stand SPOT_STREET off it, elsewhere SPOT_OFF. Where no surface is near, the spot stays, for the outlier test below)
  {
    const cells = new Map(), CELL = 8;
    for (let k = 0; k < pts.ground.length; k += 3) { const key = Math.floor(pts.ground[k] / CELL) * 100000 + Math.floor(pts.ground[k + 1] / CELL); let l = cells.get(key); if (!l) cells.set(key, (l = [])); l.push(k); }
    let kept = 0, dropped = 0;
    const near = [];
    for (let k = 0; k < pts.spots.length; k += 3) {
      const x = pts.spots[k], y = pts.spots[k + 1], z = pts.spots[k + 2];
      near.length = 0;
      for (let a = Math.floor((x - SPOT_R) / CELL); a <= Math.floor((x + SPOT_R) / CELL); a++) for (let b = Math.floor((y - SPOT_R) / CELL); b <= Math.floor((y + SPOT_R) / CELL); b++)
        for (const q of cells.get(a * 100000 + b) ?? []) if (Math.hypot(pts.ground[q] - x, pts.ground[q + 1] - y) <= SPOT_R) near.push(pts.ground[q + 2]);
      if (near.length >= 3) {
        near.sort((p, q) => p - q);
        const i = node(x, y), tol = i >= 0 && street[i] ? SPOT_STREET : SPOT_OFF;
        if (Math.abs(z - near[near.length >> 1]) > tol) { dropped++; continue; }
      }
      pts.ground.push(x, y, z); kept++;
    }
    log.spots = kept; log.spotsOff = dropped;
  }

  // 2. the nodes' heights
  const bins = new Map();
  for (let k = 0; k < pts.structure.length; k += 3) {
    const i = node(pts.structure[k], pts.structure[k + 1]);
    if (i < 0 || off[i] !== 3) continue;
    let l = bins.get(i); if (!l) bins.set(i, (l = [])); l.push(pts.structure[k + 2]);
  }
  let used = 0, dropped = 0;
  for (let k = 0; k < pts.ground.length; k += 3) {
    const i = node(pts.ground[k], pts.ground[k + 1]);
    if (i < 0 || off[i] || wet[i]) { dropped++; continue; }
    let l = bins.get(i); if (!l) bins.set(i, (l = [])); l.push(pts.ground[k + 2]); used++;
  }
  // (a node with no street height of its own takes the footways' there: a square, a park's paths)
  const walkBins = new Map(), rampBin = new Map();
  for (let k = 0; k < pts.walk.length; k += 3) {
    const i = node(pts.walk[k], pts.walk[k + 1]);
    if (i < 0 || off[i] || wet[i]) { dropped++; continue; }
    if (bins.has(i)) continue;
    let l = walkBins.get(i); if (!l) walkBins.set(i, (l = [])); l.push(pts.walk[k + 2]); used++;
  }
  // (and before them, a node along a ramp up to a bridge the map does not raise takes the ramp's surface there)
  for (let k = 0; k < pts.ramp.length; k += 3) {
    const i = node(pts.ramp[k], pts.ramp[k + 1]);
    if (i < 0 || !rampNode[i] || bins.has(i) && !walkBins.has(i) && !rampBin.has(i)) continue;
    walkBins.delete(i);
    let l = rampBin.get(i); if (!l) rampBin.set(i, (l = [])); l.push(pts.ramp[k + 2]); used++;
  }
  for (const [i, l] of walkBins) bins.set(i, l);
  for (const [i, l] of rampBin) bins.set(i, l);
  // (and last, a node with neither takes the other ramps' and slopes' surfaces: a square's steps up to its podium, a garden's slope. Not near a deck of the map's; and a ramp down to a tunnel is a pit, below)
  const slopeBins = new Map(), slopeNode = new Uint8Array(NN);
  for (let r = 0; r < pts.rampFrom.length; r++) {
    const a = pts.rampFrom[r], b = pts.rampFrom[r + 1] ?? pts.ramp.length;
    for (let k = a; k < b; k += 3) {
      const i = node(pts.ramp[k], pts.ramp[k + 1]);
      if (i < 0 || off[i] || wet[i] || nearDeck[i] || bins.has(i)) continue;
      let l = slopeBins.get(i); if (!l) slopeBins.set(i, (l = [])); l.push(pts.ramp[k + 2]); used++;
    }
  }
  for (const [i, l] of slopeBins) { bins.set(i, l); slopeNode[i] = 1; }
  // (a node with none of those, nor a slope, takes the green areas' surface there: a park's lawns and slopes, a moat's floor and its
  // banks, a courtyard's garden)
  const greenBins = new Map(), greenNode = new Uint8Array(NN);
  for (let k = 0; k < pts.green.length; k += 3) {
    const i = node(pts.green[k], pts.green[k + 1]);
    if (i < 0 || off[i] || wet[i] || bins.has(i)) continue;
    let l = greenBins.get(i); if (!l) greenBins.set(i, (l = [])); l.push(pts.green[k + 2]); used++;
  }
  for (const [i, l] of greenBins) { bins.set(i, l); greenNode[i] = 1; }
  const coveredBins = new Map();
  for (let k = 0; k < pts.covered.length; k += 3) {
    const i = node(pts.covered[k], pts.covered[k + 1]);
    if (i < 0 || off[i] || wet[i] || bins.has(i)) continue;
    let l = coveredBins.get(i); if (!l) coveredBins.set(i, (l = [])); l.push(pts.covered[k + 2]); used++;
  }
  for (const [i, l] of coveredBins) { bins.set(i, l); slopeNode[i] = 2; }
  const v = new Float64Array(NN), known = new Uint8Array(NN);
  for (const [i, l] of bins) { l.sort((a, b) => a - b); v[i] = l[l.length >> 1]; known[i] = 1; }
  // (a node on a square's outline at the square's own height there, a podium's edge: no outlier, below, and held
  // through the smoothing)
  const squareNode = new Uint8Array(NN);
  for (let k = 0; k < pts.square.length; k += 3) { const i = node(pts.square[k], pts.square[k + 1]); if (i >= 0 && known[i] && !off[i] && !wet[i] && Math.abs(v[i] - pts.square[k + 2]) < SQUARE_HOLD) squareNode[i] = 1; }
  // (a slope's node that stands SLOPE_PIT below the ground round it, as the streets, the footways and the spots alone
  // give it, is a stair down into a station or a car park, a ramp into a cutting or a tunnel: not the ground the city
  // stands on. One above it, a podium, a bank, stays)
  {
    const t = Float64Array.from(v), tk = Uint8Array.from(known, (k, i) => (slopeNode[i] || greenNode[i] ? 0 : k));
    fill(t, tk, N);
    let pits = 0;
    let covPits = 0;
    for (let i = 0; i < NN; i++) if (slopeNode[i] && v[i] < t[i] - (slopeNode[i] === 2 ? COVERED_PIT : SLOPE_PIT)) { if (slopeNode[i] === 2) covPits++; else pits++; known[i] = 0; slopeNode[i] = 0; bins.delete(i); }
    log.slopeNodes = slopeBins.size - pits; log.slopePits = pits; log.coveredNodes = coveredBins.size - covPits; log.coveredPits = covPits;
    // (and a green area's node more than GREEN_OFF off that ground stays only where a spot height within GREEN_R
    // stands as low or as high, within GREEN_SPOT: a moat's floor is spotted, a bed's edge given a planter's or a
    // garage's level, or a roof garden, is not)
    const sc = new Map(), SC = GREEN_R;
    for (let k = 0; k < pts.allSpots.length; k += 3) { const allSpots = pts.allSpots, kk = Math.floor(allSpots[k] / SC) * 100000 + Math.floor(allSpots[k + 1] / SC); let l = sc.get(kk); if (!l) sc.set(kk, (l = [])); l.push(k); }
    let unsure = 0;
    for (let i = 0; i < NN; i++) {
      if (!greenNode[i] || !known[i] || Math.abs(v[i] - t[i]) <= GREEN_OFF) continue;
      const x = (i % N) * STEP + gx0, y = Math.floor(i / N) * STEP + gy0, allSpots = pts.allSpots;
      let ok = false;
      for (let a = Math.floor(x / SC) - 1; a <= Math.floor(x / SC) + 1 && !ok; a++) for (let b = Math.floor(y / SC) - 1; b <= Math.floor(y / SC) + 1 && !ok; b++)
        for (const k of sc.get(a * 100000 + b) ?? []) if (Math.hypot(allSpots[k] - x, allSpots[k + 1] - y) <= GREEN_R && Math.abs(allSpots[k + 2] - v[i]) <= GREEN_SPOT) { ok = true; break; }
      if (!ok) { known[i] = 0; greenNode[i] = 0; bins.delete(i); unsure++; }
    }
    log.greenNodes = greenBins.size - unsure; log.greenUnsure = unsure;
  }
  // (a node of one or two points that lies more than OUTLIER from the median of the nodes round it is a spot in a
  // pit, a trench or a stair down, not the ground: Garibaldi's yard has spot heights of 117 and 104 m among 124 m)
  let outliers = 0;
  const R = Math.ceil(OUTLIER_R / STEP);
  for (const [i, l] of bins) {
    // (a green area's node is the surveyed ground of a lawn, a bank or a moat's floor: no outlier, see below)
    if (l.length > 2 || greenNode[i] || squareNode[i]) continue;
    const x = i % N, y = (i - x) / N, near = [];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < N && yy < N && known[yy * N + xx] && !slopeNode[yy * N + xx]) near.push(v[yy * N + xx]);
    }
    // (the slopes' nodes do not count against a spot or a street: a moat's floor among its banks stays)
    if (near.length < 3) continue;
    near.sort((a, b) => a - b);
    // (a slope's node above the nodes round it is a podium's edge, a bank's top, where three more nodes within three
    // steps stand at its height: it stays. Alone it is a stair up to a roof, a slip)
    if (slopeNode[i] && v[i] > near[near.length >> 1]) {
      let level = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx, yy = y + dy; if ((dx || dy) && xx >= 0 && yy >= 0 && xx < N && yy < N && known[yy * N + xx] && Math.abs(v[yy * N + xx] - v[i]) <= STEP_KEEP) level++; }
      if (level >= 3) continue;
    }
    if (Math.abs(v[i] - near[near.length >> 1]) > OUTLIER) { known[i] = 0; outliers++; }
  }
  // (along a street, any node that lies more than OUTLIER from the street's level round it, the median of the street's
  // nodes within OUTLIER_R, however many points it has: a car park's ramp down beside the carriageway, a sunken yard, the
  // steps up to a raised square. The street keeps its own slope; what lies beside it at another level is not its ground)
  let offStreet = 0;
  if (streets.length) {
    const drop = [];
    for (const [i] of bins) {
      if (!street[i] || !known[i]) continue;
      const x = i % N, y = (i - x) / N, near = [];
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy, k = yy * N + xx;
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < N && yy < N && known[k] && street[k]) near.push(v[k]);
      }
      if (near.length < 5) continue;
      near.sort((a, b) => a - b);
      if (Math.abs(v[i] - near[near.length >> 1]) > OUTLIER) drop.push(i);
    }
    for (const i of drop) { known[i] = 0; offStreet++; }
  }
  for (let i = 0; i < NN; i++) if (!known[i] && bins.has(i)) bins.delete(i);
  log.points = used; log.pointsOff = dropped; log.nodes = bins.size; log.outliers = outliers; log.offStreet = offStreet;
  const feet = new Map();
  for (let k = 0; k < pts.feet.length; k += 3) {
    const i = node(pts.feet[k], pts.feet[k + 1]);
    if (i < 0 || known[i] || off[i] || wet[i]) continue;
    feet.set(i, Math.min(feet.get(i) ?? Infinity, pts.feet[k + 2]));
  }
  // (the feet that lie within FOOT_TRUST of the ground round them, as the surveyed ground alone gives it)
  if (feet.size && bins.size) {
    // (the streets', the footways' and the spots' nodes: not the slopes', whose banks would hide a moat's floor)
    const t = Float64Array.from(v), tk = Uint8Array.from(known, (k, i) => (slopeNode[i] ? 0 : k));
    fill(t, tk, N);
    let kept = 0;
    for (const [i, z] of feet) if (Math.abs(z - t[i]) <= FOOT_TRUST) { v[i] = z; known[i] = 2; kept++; }
    log.feet = feet.size; log.feetKept = kept;
  } else if (feet.size) { for (const [i, z] of feet) { v[i] = z; known[i] = 2; } log.feet = log.feetKept = feet.size; }
  let have = 0, mean = 0;
  for (let i = 0; i < NN; i++) if (known[i]) { have++; mean += v[i]; }
  if (!have) return null;
  mean /= have;

  // (a sample: level at the surveyed nodes' mean farther than PRIOR_M from any of them)
  if (sample) {
    const R = Math.ceil(PRIOR_M / STEP), dist = new Int32Array(NN).fill(1 << 29);
    for (let i = 0; i < NN; i++) if (known[i]) dist[i] = 0;
    // (a chamfer distance in nodes, two passes)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; if (i) dist[k] = Math.min(dist[k], dist[k - 1] + 1); if (j) dist[k] = Math.min(dist[k], dist[k - N] + 1); }
    for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) { const k = j * N + i; if (i < N - 1) dist[k] = Math.min(dist[k], dist[k + 1] + 1); if (j < N - 1) dist[k] = Math.min(dist[k], dist[k + N] + 1); }
    let fixed = 0;
    for (let i = 0; i < NN; i++) if (!known[i] && dist[i] > R && ((i % N) % 8 === 0) && (Math.floor(i / N) % 8 === 0)) { v[i] = mean; known[i] = 3; fixed++; }
    log.prior = fixed;
  }

  // 3. the water's levels: the survey's surface where it has one, else the lowest bank, WATER_DROP below
  const levels = [];
  if (water.length) {
    const t = Float64Array.from(v), tk = Uint8Array.from(known);
    fill(t, tk, N);
    const surveyed = new Map();
    for (let k = 0; k < pts.water.length; k += 3) {
      const i = node(pts.water[k], pts.water[k + 1]);
      // (the survey's water outline lies on the bank: its body is the one under it or beside it)
      let b = 0;
      if (i >= 0) for (const d of [0, 1, -1, N, -N, 2, -2, 2 * N, -2 * N]) if (i + d >= 0 && i + d < NN && wet[i + d]) { b = wet[i + d]; break; }
      if (!b) continue;
      let l = surveyed.get(b); if (!l) surveyed.set(b, (l = [])); l.push(pts.water[k + 2]);
    }
    water.forEach((_, k) => {
      const b = k + 1, l = surveyed.get(b);
      if (l && l.length >= 3) { l.sort((p, q) => p - q); levels[k] = { level: l[l.length >> 1], from: 'survey' }; return; }
      let lo = Infinity;
      for (let i = 0; i < NN; i++) {
        if (wet[i] !== b) continue;
        const x = i % N, y = (i - x) / N;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue; const q = yy * N + xx; if (!wet[q]) lo = Math.min(lo, t[q]); }
      }
      levels[k] = Number.isFinite(lo) ? { level: lo - WATER_DROP, from: 'banks' } : null;
    });
    for (let i = 0; i < NN; i++) if (wet[i] && levels[wet[i] - 1]) { v[i] = levels[wet[i] - 1].level; known[i] = 4; }
  }


  // 4. the surface between, smoothed (the water held), and past the box to the plane
  fill(v, known, N);
  // (SMOOTH passes of 3 x 3: the survey's own roughness, a few centimetres from node to node, is no relief a street
  // shows, and the ground's mesh, src/sim/ground.ts, stays as coarse as the city's real slopes let it)
  let sm = Float64Array.from(v), src = Float64Array.from(v);
  const raw = v;
  // (the green areas' own surveyed nodes away from the streets, a lawn's spots and edges, a moat's floor, are held like
  // the water: their roughness is the ground's)
  const held = new Uint8Array(NN);
  for (let i = 0; i < NN; i++) if (greenNode[i] && known[i] && !street[i]) held[i] = 1;
  // (and so are a square's, where its outline stands: a podium's edge over the stairs and walls down from it stays at the
  // podium's height, not smoothed into the street below)
  for (let i = 0; i < NN; i++) if (squareNode[i] && known[i] && !street[i]) held[i] = 1;
  // (a node no two of whose neighbours stand within STEP_KEEP of it is no step's side but a lone pit or spike: smoothed
  // into the ground round it like any other)
  const lone = new Uint8Array(NN);
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    const k = j * N + i;
    let level = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && Math.abs(raw[k + dj * N + di] - raw[k]) <= STEP_KEEP) level++;
    lone[k] = level < 2 ? 1 : 0;
  }
  // (and STREET_SMOOTH more along the streets alone: a street's small bumps, from one surveyed surface to the next)
  for (let pass = 0; pass < SMOOTH + STREET_SMOOTH; pass++) {
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i;
      if (wet[k] || held[k] || (pass >= SMOOTH && !street[k])) continue;
      let s = 0, w = 0;
      // (a bank is not smoothed into its water: a quay's edge stays where the survey has it; nor a street into what
      // lies beside it)
      const onStreet = street[k];
      // (nor, off the streets, a step the survey has, a square raised on its podium, a cutting's side, a wall: two nodes
      // whose heights before smoothing stand more than STEP_KEEP apart are not smoothed into each other)
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * N + di; if (wet[q] || (onStreet && !street[q]) || (!onStreet && !lone[k] && Math.abs(raw[q] - raw[k]) > STEP_KEEP)) continue; const ww = (2 - Math.abs(di)) * (2 - Math.abs(dj)); s += src[q] * ww; w += ww; }
      sm[k] = s / w;
    }
    [src, sm] = [sm, src];
    sm.set(src);
  }
  sm = src;
  if (test) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = gx0 + i * STEP, y = gy0 + j * STEP;
    sm[j * N + i] += test * (0.6 * Math.sin(x / 310) * Math.cos(y / 420) + 0.4 * Math.sin((x + 2 * y) / 230));
  }
  // (past the box the field comes to the plane that fits the box best, at the square's edge: the city's own tilt, the
  // plain falling to the south-east. The far city and the slab beyond the square stand on that plane, src/sim/ground.ts)
  const inBox = (x, y) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1;
  let n0 = 0, sx = 0, sy = 0, sh = 0, sxx = 0, syy = 0, sxy = 0, sxh = 0, syh = 0;
  for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) {
    const x = gx0 + i * STEP, y = gy0 + j * STEP;
    if (!inBox(x, y) || wet[j * N + i]) continue;
    const h = sm[j * N + i];
    n0++; sx += x; sy += y; sh += h; sxx += x * x; syy += y * y; sxy += x * y; sxh += x * h; syh += y * h;
  }
  // (least squares for h = a + b x + c y, about the mean)
  const mx = sx / n0, my = sy / n0, mh = sh / n0;
  const cxx = sxx / n0 - mx * mx, cyy = syy / n0 - my * my, cxy = sxy / n0 - mx * my, cxh = sxh / n0 - mx * mh, cyh = syh / n0 - my * mh;
  const det = cxx * cyy - cxy * cxy;
  const tx = det > 1e-9 ? Math.round(((cxh * cyy - cyh * cxy) / det) * 1e5) / 1e5 : 0, ty = det > 1e-9 ? Math.round(((cyh * cxx - cxh * cxy) / det) * 1e5) / 1e5 : 0;
  const plane0 = mh - tx * mx - ty * my, plane = (x, y) => plane0 + tx * x + ty * y;
  const gx1 = gx0 + (N - 1) * STEP, gy1 = gy0 + (N - 1) * STEP;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = gx0 + i * STEP, y = gy0 + j * STEP;
    if (inBox(x, y)) continue;
    const dBox = Math.hypot(Math.max(0, bx0 - x, x - bx1), Math.max(0, by0 - y, y - by1));
    const dSq = Math.min(x - gx0, gx1 - x, y - gy0, gy1 - y);
    const t = dSq <= 0 ? 1 : dBox / (dBox + dSq), s = t * t * (3 - 2 * t);
    sm[j * N + i] = sm[j * N + i] * (1 - s) + plane(x, y) * s;
  }
  const edge = plane(0, 0);

  // the datum: the height at the map's origin, to the decimetre
  const at = (x, y) => {
    const fx = Math.max(0, Math.min(N - 1, (x - gx0) / STEP)), fy = Math.max(0, Math.min(N - 1, (y - gy0) / STEP));
    const i = Math.min(N - 2, Math.floor(fx)), j = Math.min(N - 2, Math.floor(fy)), tx = fx - i, ty = fy - j, k = j * N + i;
    return (sm[k] * (1 - tx) + sm[k + 1] * tx) * (1 - ty) + (sm[k + N] * (1 - tx) + sm[k + N + 1] * tx) * ty;
  };
  const base = Math.round(at(0, 0) * 10) / 10;
  const bytes = [];
  const varint = (u) => { while (u > 127) { bytes.push((u & 127) | 128); u = Math.floor(u / 128); } bytes.push(u); };
  let rowFirst = 0;
  for (let j = 0; j < N; j++) {
    let prev = rowFirst;
    for (let i = 0; i < N; i++) {
      const q = Math.round((sm[j * N + i] - base) * 100), d = q - prev;
      varint(d >= 0 ? d * 2 : -d * 2 - 1);
      prev = q;
      if (i === 0) rowFirst = q;
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (inBox(gx0 + i * STEP, gy0 + j * STEP)) { lo = Math.min(lo, sm[j * N + i]); hi = Math.max(hi, sm[j * N + i]); }
  const stats = { ...log, known: have, of: NN, low: +lo.toFixed(2), high: +hi.toFixed(2), base, edge: +edge.toFixed(2), tilt: `${(tx * 1000).toFixed(2)} m/km east, ${(-ty * 1000).toFixed(2)} m/km north`, bytes: bytes.length,
    water: levels.map((l, k) => (l ? `${k}: ${l.level.toFixed(2)} m (${l.from})` : `${k}: none`)) };
  const block = { step: STEP * 10, x0: gx0 * 10, y0: gy0 * 10, n: N, base: Math.round(base * 100), edge: Math.round((edge - base) * 100), tilt: [Math.round(tx * 1e5), Math.round(ty * 1e5)], h: Buffer.from(bytes).toString('base64'), source, ...(sample ? { sample: true } : {}), ...(test ? { test } : {}) };
  return { block, at, stats };
}

/**
 * The survey's own foot for each of the map's buildings: of the survey's building volumes that stand on the ground
 * (codes 01, 03, 05: their feet lie on the ground round them, where 02 and 04 stand over a portico or another volume),
 * those whose middle lies inside the building's outline, the highest foot (a house on a slope stands at its upper
 * end). `buildings`: the city file's block (coordinates in dm); `volumes`: the survey's (fetch-dbt-ground.mjs);
 * `base`: the datum (m). Returns one height a building, cm over the datum, -32768 where no volume lies inside, as
 * little-endian 16-bit integers in base64.
 */
export function buildingFeet(buildings, volumes, base) {
  const C = buildings.coords, R = buildings.rings, count = buildings.height.length;
  const out = new Int16Array(count).fill(-32768);
  const cells = new Map(), CELL = 20;
  for (const v of volumes ?? []) {
    if (v.foot == null || !v.ring || !['01', '03', '05'].includes(v.por ?? '01')) continue;
    let cx = 0, cy = 0;
    const m = v.ring.length / 2;
    for (let k = 0; k < v.ring.length; k += 2) { cx += v.ring[k] / 10 / m; cy += v.ring[k + 1] / 10 / m; }
    const key = Math.floor(cx / CELL) * 100000 + Math.floor(cy / CELL);
    let l = cells.get(key); if (!l) cells.set(key, (l = [])); l.push(cx, cy, v.foot / 100);
  }
  let found = 0;
  for (let i = 0, bi = 0; i < R.length; bi++) {
    const start = R[i], len = R[i + 1], hc = R[i + 2];
    i += 3 + hc;
    const ring = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < len; k++) {
      const x = C[(start + k) * 2] / 10, y = C[(start + k) * 2 + 1] / 10;
      ring.push([x, y]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    let best = -Infinity;
    for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(y0 / CELL); b <= Math.floor(y1 / CELL); b++) {
      const l = cells.get(a * 100000 + b);
      if (l) for (let k = 0; k < l.length; k += 3) if (l[k + 2] > best && inRing(l[k], l[k + 1], ring)) best = l[k + 2];
    }
    if (best > -Infinity) { out[bi] = Math.max(-32767, Math.min(32767, Math.round((best - base) * 100))); found++; }
  }
  return { feet: Buffer.from(out.buffer).toString('base64'), found, of: count };
}
