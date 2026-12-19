// The ground the city stands on, as one height field over the map's box (tools/build-map.mjs, "the ground").
//
// The Comune di Milano's topographic database (DBT 2020) surveys the city in 3D: every vertex of the surfaces that
// carry traffic has its height above sea level, and so do the spot heights and the foot of every building's volume
// (tools/fetch-dbt-ground.mjs, data-raw/dbt/ground.json). The field is built from them on a grid of STEP m, GRID nodes
// a side (a square of 4096 m round the box, as src/sim/ground.ts meshes it), in metres above sea level:
//  1. the ground's own heights: the spot heights on the ground, and the vertices of the surfaces in the open and on
//     the ground (level '02', seat '01'), the street's own (vehicle and road areas) before the footways' and the cycle
//     tracks', which stand a kerb over it (the city adds its kerbs itself). Not a surface on a structure (a bridge's deck, seat '02'), under something
//     (an underpass, a street under a bridge, level '01'), nor a ramp up to one or down into one (a surface whose
//     heights differ by more than RAMP_RISE that meets one of those), nor a bridge's outline; nor anything within the
//     map's own decks and tunnels (their centre lines, half their width and EXCLUDE_M more): those are levels of their
//     own, drawn and driven at their own heights over the ground (src/city/decks.ts, src/sim/decks.ts);
//  2. a node takes the median of the heights within half a step of it; where none, the lowest foot of a building's
//     volume there, when it lies within FOOT_TRUST of the ground round it (a volume's foot on another's roof is not);
//  3. the water keeps a level surface: each water body of the map (its areas and its canals) takes the survey's
//     water level where the survey has its surface, otherwise the lowest ground along its banks, WATER_DROP below;
//  4. the nodes in between take the smoothest surface through the known ones (Laplace's, by multigrid), the whole is
//     smoothed SMOOTH times over 3 x 3 nodes (the water held, a street smoothed along itself only), and past the box the field comes, at the square's edge, to the
//     plane that fits the box best (the plain's tilt: the far city and the slab beyond stand on it).
// The field is written relative to the height at the map's origin (`base`, cm above sea level), in centimetres, each
// row's differences as zigzag varints, in base64: about a byte a node. The plane past the square: `edge`, its height
// at the map's origin (cm over `base`), and `tilt`, its rise east and south (1e-5 m a metre).
//
// Without the whole box's survey, GROUND=sample builds the field from what the repository holds of it: the
// Cavalcavia Bussa's box (data-raw/dbt/bussa.json) and the stations' sites (data-raw/stations/dbt.json, spot heights and
// volumes). There the ground is the surveyed one; farther than PRIOR_M from any surveyed node it is level, at their mean.
// GROUND_TEST=<m> adds a made-up relief of that amplitude, for reviewing the drawing on slopes only.

export const STEP = 4, GRID = 1025;
const RAMP_RISE = 0.8, EXCLUDE_M = 3, FOOT_TRUST = 1.2, WATER_DROP = 0.5, PRIOR_M = 150, OUTLIER = 1.5, OUTLIER_R = 24, STREET_M = 4, SMOOTH = 8;

/** the surveyed layers as fetch-dbt-ground.mjs writes them (x, y dm; z cm), into points in metres with their kind */
function surveyPoints(layers, log) {
  const pts = { ground: [], walk: [], structure: [], feet: [], water: [] };
  const polys = [];
  for (const name of ['veicolare', 'stradale', 'ciclabile', 'pedonale']) for (const ft of layers[name] ?? []) {
    const rings = (ft.rings ?? []).map((r) => { const o = []; for (let k = 0; k + 2 < r.length; k += 3) if (Number.isFinite(r[k + 2])) o.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100); return o; }).filter((r) => r.length >= 9);
    if (!rings.length) continue;
    let lo = Infinity, hi = -Infinity;
    for (const r of rings) for (let k = 2; k < r.length; k += 3) { lo = Math.min(lo, r[k]); hi = Math.max(hi, r[k]); }
    polys.push({ name, id: ft.id, rings, liv: ft.liv, sed: ft.sed, off: ft.sed === '02' || ft.liv === '01', sloped: hi - lo > RAMP_RISE });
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
    if (p.off && !p.ramp) for (const r of p.rings) if (p.rings.length && !polysUnder(p)) for (let k = 0; k < r.length; k += 3) pts.structure.push(r[k], r[k + 1], r[k + 2]);
    if (p.off) { off++; continue; }
    // (the footways and the cycle tracks stand a kerb over the street: the street's own heights go first, below)
    const into = p.name === 'pedonale' || p.name === 'ciclabile' ? pts.walk : pts.ground;
    for (const r of p.rings) for (let k = 0; k < r.length; k += 3) into.push(r[k], r[k + 1], r[k + 2]);
  }
  const S = layers.spots;
  if (S && S.p) for (let i = 0; i * 3 < S.p.length; i++) if ((S.sed?.[i] ?? '01') === '01' && Number.isFinite(S.p[i * 3 + 2])) pts.ground.push(S.p[i * 3] / 10, S.p[i * 3 + 1] / 10, S.p[i * 3 + 2] / 100);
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
  const walkBins = new Map();
  for (let k = 0; k < pts.walk.length; k += 3) {
    const i = node(pts.walk[k], pts.walk[k + 1]);
    if (i < 0 || off[i] || wet[i]) { dropped++; continue; }
    if (bins.has(i)) continue;
    let l = walkBins.get(i); if (!l) walkBins.set(i, (l = [])); l.push(pts.walk[k + 2]); used++;
  }
  for (const [i, l] of walkBins) bins.set(i, l);
  const v = new Float64Array(NN), known = new Uint8Array(NN);
  for (const [i, l] of bins) { l.sort((a, b) => a - b); v[i] = l[l.length >> 1]; known[i] = 1; }
  // (a node of one or two points that lies more than OUTLIER from the median of the nodes round it is a spot in a
  // pit, a trench or a stair down, not the ground: Garibaldi's yard has spot heights of 117 and 104 m among 124 m)
  let outliers = 0;
  const R = Math.ceil(OUTLIER_R / STEP);
  for (const [i, l] of bins) {
    if (l.length > 2) continue;
    const x = i % N, y = (i - x) / N, near = [];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < N && yy < N && known[yy * N + xx]) near.push(v[yy * N + xx]);
    }
    if (near.length < 3) continue;
    near.sort((a, b) => a - b);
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
    const t = Float64Array.from(v), tk = Uint8Array.from(known);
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
  for (let pass = 0; pass < SMOOTH; pass++) {
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i;
      if (wet[k]) continue;
      let s = 0, w = 0;
      // (a bank is not smoothed into its water: a quay's edge stays where the survey has it; nor a street into what
      // lies beside it)
      const onStreet = street[k];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * N + di; if (wet[q] || (onStreet && !street[q])) continue; const ww = (2 - Math.abs(di)) * (2 - Math.abs(dj)); s += src[q] * ww; w += ww; }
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
