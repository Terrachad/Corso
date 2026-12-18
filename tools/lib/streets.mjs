// The streets redrawn (tools/build-map.mjs, STREETS=0: as before).
// The roadway the map build lays is a union of many things: each way's buffer, the houses' cut along every jog of
// their facades, a kerb line per OSM way, the bands the lanes and the turns need with their round ends, what a
// narrowed street is given back. Each is right where it stands and their union wanders: a kerb that steps where OSM
// splits a street, a lobe at every corner, a round blob where a way stops. A street is built the other way round:
// two straight kerbs from one junction to the next, a radius at each corner, a square end at a gate or a wall.
// So the asphalt is drawn again from what the build found:
//  - a run is a street from one junction (or its end) to the next, through the nodes where OSM only splits it;
//  - each side of a run takes one kerb offset: the asphalt's half width there as the build left it, sampled every 2 m
//    clear of the junctions, its 35th percentile (lumps are wider than the street, notches rarer than its length),
//    never under the band its lanes need and never nearer than the pavement's width to the nearest facade of the whole
//    run (the houses' steps are the pavement's, not the kerb's); a run whose ways really differ (0.75 m or more) keeps
//    each way's own, tapered 1 in 6 where they meet;
//  - the runs' strips, mitred, end square at their nodes; a junction takes a round join no wider than its narrowest
//    arm, and each corner between two neighbouring arms its own radius (CORNER_RADII: the kerb radius, or with more
//    given the smallest that holds the cars turning round it);
//  - a street's end: square, a car's half length past its last node; run on to the wall where a facade or a gate
//    stands within 7 m ahead; a round head only where OSM maps a turning circle;
//  - a row of parked cars only where cars stood before the kerbs were drawn in (tools/lib/parked-before.json), by the
//    run's whole side; a side no car stood along is drawn a little under a row's room where it would leave just that;
//  - what the cars need stays: the lanes' and the turns' own bodies (a car's half width and BODY_ROOM), the tram
//    tracks' ground, the passages and the mouths of tunnels and decks as they were; the houses cut it as before and a
//    facade keeps its pavement; the islands a street builds stay; and the spots of tools/lib/streets-keep.json keep
//    the build's ground, where the map check found the simulation's lanes leave the redrawn one.
// What the redrawing takes from the roadway is drawn as pavement (`carved`). The city is put together a tile at a time.
// STREETS_OFF=need,house,facade,clamp,corner,cap leaves a layer out, to name what draws a lump (tools/lib/streets-run.mjs).

const BODY_ROOM = 0.45; // m beside a car's body on its lane line and round its turns
const HALF_CAR = 0.925; // m
const TURN_BODY = Number(process.env.TURN_BODY ?? 1.0); // m beside the body round a turn: the routes fit their arcs to the asphalt left
const PARK_ROOM = 0.93 + 0.55 + 1.78 + 0.25 + 0.15; // m from the lane line to the kerb behind a parked car (src/sim/parking.ts)
const ROW_FROM = 0.93 + 0.55 + 1.78 + 0.25; // m from the lane line to the kerb: from here on the app parks a car (src/sim/parking.ts)
const NO_ROW_UNDER = 30; // cm under it a kerb with no row is drawn
const NO_ROW_PULL = Number(process.env.NO_ROW_PULL ?? 100); // cm: a kerb is moved in by no more to leave no row's room
const NO_ROW_SPARSE = Number(process.env.NO_ROW_SPARSE ?? 1e9); // cm: a side with fewer cars than one to this length had no row (the default: with no car at all)
const PARK_PAVE = 1.5; // m of pavement left behind the kerb
const PARK_PAVE_REF = 1.0; // m, where the cars are known to have stood
const CORNER_RADII = (process.env.CORNER_RADII ?? '350').split(',').map(Number); // cm: a corner's radius, the smallest that holds its turns
const LANE_KEEP = Number(process.env.LANE_KEEP ?? 550); // cm: a narrower street is one of the old city's lanes
const END_ON = 250; // cm a street's square end lies past its last node
const LANE_OLD = process.env.LANE_OLD === '1'; // the old city's lanes keep the ground the build left them (default: drawn as the other streets, at their widest)
const CELL = 25; // cm: the raster the old asphalt is read on
const STOP_HALF = 750; // cm: half the kerb kept clear of parked cars at a bus stop
const ISLAND_MIN = 6; // m2: a smaller hole in the redrawn ground, where the old was asphalt, is closed
const TREE_CELL = 2000; // cm: the cells the mapped trees are found in
const TREE_CLEAR = 90; // cm from a kerb to a trunk the old pavement held (the city's worker keeps 0.8 m: src/city/build.worker.ts)
const RESERVE_EDGE = Number(process.env.RESERVE_EDGE ?? 0.75); // a strip of the old roadway with the redrawn one along this much of its outline is a reservation the redrawing made
const ISLAND_OLD = Number(process.env.ISLAND_OLD ?? 0.8); // a larger hole this much of which was the old ground's roadway is closed too

/** A bitset raster of polygons (even-odd over their rings, as a union's outer rings and holes are). */
function rasterOf(paths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const q of p) { if (q.X < x0) x0 = q.X; if (q.X > x1) x1 = q.X; if (q.Y < y0) y0 = q.Y; if (q.Y > y1) y1 = q.Y; }
  const W = Math.ceil((x1 - x0) / CELL) + 2, H = Math.ceil((y1 - y0) / CELL) + 2;
  const bits = new Uint8Array(Math.ceil((W * H) / 8)), rows = Array.from({ length: H }, () => []);
  for (const p of paths) for (let k = 0; k < p.length; k++) {
    const a = p[k], b = p[(k + 1) % p.length];
    if (a.Y === b.Y) continue;
    const [lo, hi] = a.Y < b.Y ? [a, b] : [b, a];
    // (rows are read at their middles)
    const j0 = Math.max(0, Math.ceil((lo.Y - y0) / CELL - 0.5)), j1 = Math.min(H - 1, Math.ceil((hi.Y - y0) / CELL - 0.5) - 1);
    for (let j = j0; j <= j1; j++) { const y = y0 + (j + 0.5) * CELL; rows[j].push(lo.X + ((hi.X - lo.X) * (y - lo.Y)) / (hi.Y - lo.Y)); }
  }
  for (let j = 0; j < H; j++) {
    const r = rows[j].sort((p, q) => p - q);
    for (let k = 0; k + 1 < r.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((r[k] - x0) / CELL - 0.5)), i1 = Math.min(W - 1, Math.ceil((r[k + 1] - x0) / CELL - 0.5) - 1);
      for (let i = i0; i <= i1; i++) { const o = j * W + i; bits[o >> 3] |= 1 << (o & 7); }
    }
  }
  return (x, y) => { const i = Math.floor((x - x0) / CELL), j = Math.floor((y - y0) / CELL); if (i < 0 || j < 0 || i >= W || j >= H) return false; const o = j * W + i; return (bits[o >> 3] >> (o & 7)) & 1; };
}

export function redrawStreets(Clipper, c) {
  const { A0, roads, gNodes, passageRoad, offOn, LANE_ROOM, houseCut, trams, TRAM_HALF, turns, fans, facadeZone, turning, facadeRay, KERB_RADIUS, rowsOf, rowsTag, parkedRef, busStops, keepSpots, bounds, trees, rowTrees, log } = c;
  log.kerbsOffFacades = 0;
  // (STREETS_OFF=need,house,facade,clamp,fillet,open: a layer left out, to name what draws a lump; tools/lib/streets-run.mjs)
  const OFF = new Set((process.env.STREETS_OFF ?? '').split(',').filter(Boolean));
  const CT = Clipper.ClipType, PF = Clipper.PolyFillType.pftNonZero;
  const op = (type, a, b) => { const k = new Clipper.Clipper(); k.AddPaths(a, Clipper.PolyType.ptSubject, true); k.AddPaths(b, Clipper.PolyType.ptClip, true); const r = new Clipper.Paths(); k.Execute(type, r, PF, PF); return r; };
  const union = (a) => op(CT.ctUnion, a, []);
  const offset = (paths, d, end = Clipper.EndType.etClosedPolygon) => { const co = new Clipper.ClipperOffset(2, 20); co.AddPaths(paths, Clipper.JoinType.jtRound, end); const o = new Clipper.Paths(); co.Execute(o, d); return o; };
  const disc = (x, y, r) => { const o = []; const n = Math.max(16, Math.round(r / 12)); for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI; o.push({ X: Math.round(x + Math.cos(a) * r), Y: Math.round(y - Math.sin(a) * r) }); } return Clipper.Clipper.Orientation(o) ? o : o.reverse(); };
  const X = (v) => gNodes[v * 2] * 10, Y = (v) => gNodes[v * 2 + 1] * 10; // cm
  const drawn = (i) => !(roads[i][2] & (32 | 2048)) && passageRoad[i] !== 1 && passageRoad[i] !== 2 && roads[i][4].length > 1;
  const halfOf = (i) => (Math.max(roads[i][1] / 10, 4.4) / 2) * 100; // cm
  const inA0 = rasterOf(A0);
  // the mapped trees and the row trees of the city file before the kerbs were drawn in (`rowTrees`,
  // tools/lib/trees-before.json) that stood off the old ground's roadway (on a pavement, a reservation, a verge), cm,
  // by cells of TREE_CELL: the kerbs are kept off them (`treeCap`) and so is all the rest of the redrawn ground (below)
  const standing = [], treeCells = new Map();
  const both = !OFF.has('trees') ? [...(trees ?? []), ...(rowTrees ?? [])] : [];
  for (let k = 0; k + 1 < both.length; k += 2) {
    const x = both[k] * 10, y = both[k + 1] * 10;
    if (inA0(x, y)) continue;
    const t = standing.length / 2; standing.push(x, y);
    const key = Math.floor(x / TREE_CELL) * 100003 + Math.floor(y / TREE_CELL);
    let l = treeCells.get(key); if (!l) treeCells.set(key, (l = [])); l.push(t);
  }
  const treesIn = (b) => { const out = []; for (let cx = Math.floor(b[0] / TREE_CELL); cx <= Math.floor(b[2] / TREE_CELL); cx++) for (let cy = Math.floor(b[1] / TREE_CELL); cy <= Math.floor(b[3] / TREE_CELL); cy++) for (const t of treeCells.get(cx * 100003 + cy) ?? []) out.push(t); return out; };

  // ---------- the runs ----------
  const uses = new Map(), endsAt = new Map();
  roads.forEach((r, i) => {
    for (const v of r[4]) uses.set(v, (uses.get(v) ?? 0) + 1);
    const ids = r[4];
    for (const v of [ids[0], ids[ids.length - 1]]) { if (!endsAt.has(v)) endsAt.set(v, []); endsAt.get(v).push(i); }
  });
  const dirAt = (i, v) => { const ids = roads[i][4], a = ids[0] === v ? [ids[0], ids[1]] : [ids[ids.length - 1], ids[ids.length - 2]]; const dx = X(a[1]) - X(a[0]), dy = Y(a[1]) - Y(a[0]), l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  // (a node two drawn ways meet at, end to end, and nothing else, bending under 75 degrees: the street runs through)
  const through = (v) => {
    const l = endsAt.get(v);
    if (!l || l.length !== 2 || uses.get(v) !== 2 || l[0] === l[1] || !drawn(l[0]) || !drawn(l[1])) return false;
    const p = dirAt(l[0], v), q = dirAt(l[1], v);
    return p[0] * q[0] + p[1] * q[1] < -0.26;
  };
  const taken = new Uint8Array(roads.length), runs = [];
  roads.forEach((_, i0) => {
    if (taken[i0] || !drawn(i0)) return;
    // back to the run's start, then forward
    let i = i0, v = roads[i0][4][0];
    const seen = new Set([i0]);
    while (through(v)) { const j = endsAt.get(v).find((k) => k !== i); if (seen.has(j)) break; seen.add(j); i = j; const ids = roads[j][4]; v = ids[0] === v ? ids[ids.length - 1] : ids[0]; }
    const run = { ways: [], nodes: [v], wayOf: [] };
    for (;;) {
      taken[i] = 1;
      const ids = roads[i][4], fwd = ids[0] === v, seq = fwd ? ids : ids.slice().reverse();
      for (let k = 1; k < seq.length; k++) { run.nodes.push(seq[k]); run.wayOf.push(i); }
      run.ways.push(i);
      v = seq[seq.length - 1];
      if (!through(v)) break;
      const j = endsAt.get(v).find((k) => k !== i);
      if (taken[j]) break;
      i = j;
    }
    runs.push(run);
  });

  // ---------- each run's kerbs ----------
  const pct = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
  // the cars parked along the kerbs before the kerbs were drawn in (tools/world/parked.ts on that city file): a way's
  // side has a row where they stood, and only there
  // (each car is its nearest way's, and that way's only: the cars of a side road across a reservation, or of the other
  // carriageway, gave a carriageway a row along its middle)
  const refOfSeg = parkedRef ? new Map() : null, stopOfSeg = new Map(), RG = 2000;
  {
    const segGrid = new Map();
    roads.forEach((r, i) => {
      const ids = r[4];
      for (let k = 0; k + 1 < ids.length; k++) {
        const ax = X(ids[k]), ay = Y(ids[k]), bx = X(ids[k + 1]), by = Y(ids[k + 1]), l = Math.hypot(bx - ax, by - ay);
        if (l < 10) continue;
        const seg = [i, ids[k], ids[k + 1], ax, ay, bx, by, l];
        for (let t = 0, n = Math.ceil(l / 1000); t <= n; t++) { const key = Math.floor((ax + ((bx - ax) * t) / n) / RG) * 100003 + Math.floor((ay + ((by - ay) * t) / n) / RG); let c = segGrid.get(key); if (!c) segGrid.set(key, (c = [])); if (c[c.length - 1] !== seg) c.push(seg); }
      }
    });
    const give = (list, to, reach) => { for (let k = 0; k + 1 < list.length; k += 2) {
      const x = list[k] * 10, y = list[k + 1] * 10, cx = Math.floor(x / RG), cy = Math.floor(y / RG);
      let best = null, bd = Infinity;
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) for (const seg of segGrid.get(gx * 100003 + gy) ?? []) {
        const [, , , ax, ay, bx, by, l] = seg, t = Math.max(0, Math.min(l, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)), d = Math.hypot(ax + ((bx - ax) * t) / l - x, ay + ((by - ay) * t) / l - y);
        if (d < bd) { bd = d; best = seg; }
      }
      if (!best || bd > halfOf(best[0]) + reach) continue;
      const key = best[0] + ':' + Math.min(best[1], best[2]) + ':' + Math.max(best[1], best[2]);
      let c = to.get(key); if (!c) to.set(key, (c = [])); c.push(x, y);
    } };
    if (refOfSeg) give(parkedRef, refOfSeg, 450);
    // (and the bus stops, each to the way it stands by)
    if (busStops && !OFF.has('stops')) give(busStops, stopOfSeg, 600);
  }
  // (the cars of way i between two of its nodes, by the side of a to b they stood on: [the side of (uy, -ux), the other])
  const refBeside = (i, a, b, ax, ay, bx, by) => {
    const n = [0, 0], g = refOfSeg.get(i + ':' + Math.min(a, b) + ':' + Math.max(a, b)), dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    if (!g || l < 10) return n;
    for (let k = 0; k < g.length; k += 2) { const d = ((g[k] - ax) * dy - (g[k + 1] - ay) * dx) / l; if (d >= 120) n[0]++; else if (d <= -120) n[1]++; }
    return n;
  };
  const strips = [], stripRun = [], bandStrips = [], laneStrips = [], laneEnds = [], freeStrips = [], bodies = [], joins = new Map(), heads = [], bulbs = [];
  let kerbsOne = 0, kerbsOwn = 0, unsampled = 0;
  runs.forEach((run, ri) => {
    const n = run.nodes.length, P = run.nodes.map((v) => [X(v), Y(v)]);
    const cum = [0];
    for (let k = 1; k < n; k++) cum.push(cum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
    const L = cum[n - 1];
    if (L < 20) return;
    const band = (k) => { const [, w, f] = roads[run.wayOf[k]], a = run.nodes[k], b = run.nodes[k + 1]; return Math.max(1.5, Math.max(offOn(w, f, a, b), offOn(w, f, b, a)) / 10 + HALF_CAR + LANE_ROOM) * 100; };
    const body = (k) => { const [, w, f] = roads[run.wayOf[k]], a = run.nodes[k], b = run.nodes[k + 1]; return (Math.max(offOn(w, f, a, b), offOn(w, f, b, a)) / 10 + HALF_CAR + BODY_ROOM) * 100; };
    // samples per way and side: [the side of (uy, -ux), the other]
    const sample = (clear) => {
      const by = new Map();
      for (let k = 0; k + 1 < n; k++) {
        const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dy);
        if (l < 10) continue;
        const ux = dx / l, uy = dy / l, i = run.wayOf[k], reach = halfOf(i) + 400;
        if (!by.has(i)) by.set(i, [[], []]);
        for (let t = 100; t < l; t += 200) {
          const s = cum[k] + t;
          if (s < clear || L - s < clear) continue;
          const x = P[k][0] + ux * t, y = P[k][1] + uy * t;
          if (inA0(x, y)) {
            for (const [si, sg] of [[0, 1], [1, -1]]) {
              let h = 0;
              while (h < reach && inA0(x + uy * sg * (h + CELL), y - ux * sg * (h + CELL))) h += CELL;
              if (h < reach) by.get(i)[si].push(h);
            }
            continue;
          }
          // (a way drawn along a wall, off its own ground: the widest stretch of asphalt across it within its width)
          let best = null, from = null;
          for (let o = -reach; o <= reach + CELL; o += CELL) {
            const on = o <= reach && inA0(x + uy * o, y - ux * o);
            if (on && from === null) from = o;
            if (!on && from !== null) { if (from > -reach && o <= reach && (!best || o - from > best[1] - best[0])) best = [from, o - CELL]; from = null; }
          }
          // (the first side's kerb at best[1]; the other's offset is -best[0], under 0 when the ground lies all to the first side)
          if (best && best[1] - best[0] >= 200) { by.get(i)[0].push(best[1]); by.get(i)[1].push(-best[0]); }
        }
      }
      return by;
    };
    let by = sample(Math.min(1000, L / 4));
    const kerbOfWay = new Map();
    let all = [[], []];
    for (const [, s] of by) { all[0].push(...s[0]); all[1].push(...s[1]); }
    if (all[0].length < 2 || all[1].length < 2) { by = sample(0); all = [[], []]; for (const [, s] of by) { all[0].push(...s[0]); all[1].push(...s[1]); } }
    const whole = [0, 1].map((si) => (all[si].length ? pct(all[si], 0.35) : null));
    // the facades along each side, from the run's line every 2 m: the room a row of parked cars needs, and the kerb's
    // own limit. A kerb stands the pavement's width off the nearest facade of its whole run, so the houses' steps are
    // taken by the pavement and the kerb runs straight (the facades' pavement, cut from the asphalt later, bites
    // nowhere along it)
    const room = [[], []], refN = new Map(), wayLen = new Map();
    let total = 0;
    for (let k = 0; k + 1 < n; k++) {
      const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dy), i = run.wayOf[k];
      if (l < 10) continue;
      wayLen.set(i, (wayLen.get(i) ?? 0) + l);
      if (refOfSeg) { const c = refBeside(i, run.nodes[k], run.nodes[k + 1], P[k][0], P[k][1], P[k + 1][0], P[k + 1][1]), t = refN.get(i) ?? [0, 0]; t[0] += c[0]; t[1] += c[1]; refN.set(i, t); }
      if (!facadeRay) continue;
      const ux = dx / l, uy = dy / l;
      for (let t = 100; t < l; t += 200) {
        const s = cum[k] + t;
        if (s < 600 || L - s < 600) continue;
        total++;
        for (const [si, sg] of [[0, 1], [1, -1]]) { const h = facadeRay((P[k][0] + ux * t) / 10, (P[k][1] + uy * t) / 10, uy * sg, -ux * sg, 300); if (h < Infinity) room[si].push(h * 10); }
      }
    }
    const free = [0, 1].map((si) => (total >= 2 && room[si].length >= 0.4 * total ? pct(room[si], 0.1) : null));
    const cap = [0, 1].map((si) => (!OFF.has('cap') && room[si].length >= 3 ? pct(room[si], 0.05) - PARK_PAVE * 100 : Infinity));
    // The mapped trees beside the run that stood off the old ground: a kerb stands TREE_CLEAR short of the nearest on
    // its side, or no nearer the line than the old kerb was at that tree (a tree in a pit at the old kerb keeps it),
    // so no trunk the old pavement held is paved over by a kerb drawn straight past it, nor by a row of parked cars
    const treeCap = [Infinity, Infinity];
    if (standing.length) {
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const q of P) { bx0 = Math.min(bx0, q[0]); bx1 = Math.max(bx1, q[0]); by0 = Math.min(by0, q[1]); by1 = Math.max(by1, q[1]); }
      const R = Math.max(...run.ways.map(halfOf)) + 600;
      for (const t of treesIn([bx0 - R, by0 - R, bx1 + R, by1 + R])) {
        const x = standing[t * 2], y = standing[t * 2 + 1];
        let best = Infinity, bk = -1, bt = 0;
        for (let k = 0; k + 1 < n; k++) {
          const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l2 = dx * dx + dy * dy;
          if (l2 < 100) continue;
          const u = ((x - P[k][0]) * dx + (y - P[k][1]) * dy) / l2;
          // (beside the run, not past its ends: what stands beyond a junction is the next street's)
          if ((k === 0 && u < 0) || (k + 2 === n && u > 1)) continue;
          const uu = Math.max(0, Math.min(1, u)), e = Math.hypot(P[k][0] + dx * uu - x, P[k][1] + dy * uu - y);
          if (e < best) { best = e; bk = k; bt = uu; }
        }
        if (bk < 0 || best > R) continue;
        const dx = P[bk + 1][0] - P[bk][0], dy = P[bk + 1][1] - P[bk][1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
        const px = P[bk][0] + dx * bt, py = P[bk][1] + dy * bt, d = (x - px) * uy - (y - py) * ux, si = d >= 0 ? 0 : 1, sg = si ? -1 : 1, ad = Math.abs(d);
        // the old kerb along the way to the tree
        let h0 = 0;
        if (inA0(px, py)) while (h0 < ad && inA0(px + uy * sg * (h0 + CELL), py - ux * sg * (h0 + CELL))) h0 += CELL;
        if (h0 >= ad) continue;
        treeCap[si] = Math.min(treeCap[si], Math.max(ad - TREE_CLEAR, h0));
      }
      for (const si of [0, 1]) if (treeCap[si] < cap[si]) { cap[si] = treeCap[si]; log.kerbsOffTrees = (log.kerbsOffTrees ?? 0) + 1; }
    }
    // a row of parked cars: the kerb stands a parked car, its door's gap and the moving car's room off the lane line.
    // Where: on the sides the cars stood along before (`parkedRef`), a car to every 25 m at least; with no such list,
    // every street OSM does not tag as without, on the side with more room, where the facades leave PARK_PAVE behind it
    const parkSides = new Map(), narrowed = new Set();
    const refRun = [0, 0];
    for (const c of refN.values()) { refRun[0] += c[0]; refRun[1] += c[1]; }
    let anyPark = false;
    for (const i of run.ways) {
      const tagged = rowsTag ? rowsTag(i) : rowsOf(i), len = wayLen.get(i) ?? 0;
      let sides = [];
      // (by the run's whole side, so no row starts and stops along one kerb and steps it; PARK_BY=way: each way its own)
      if (refOfSeg) { const byRun = process.env.PARK_BY !== 'way', c = byRun ? refRun : refN.get(i) ?? [0, 0], of = byRun ? L : len; if (tagged && process.env.PARK_ROWS !== '0') sides = [0, 1].filter((si) => c[si] >= 2 && c[si] * 2500 >= of); }
      const [, w, f] = roads[i], ids = roads[i][4], want = Math.max(offOn(w, f, ids[0], ids[1]), offOn(w, f, ids[1], ids[0])) * 10 + PARK_ROOM * 100;
      const pave = (refOfSeg ? PARK_PAVE_REF : PARK_PAVE) * 100;
      sides = sides.filter((si) => { if (want > treeCap[si]) { log.parkUnderTrees = (log.parkUnderTrees ?? 0) + 1; return false; } if (free[si] !== null && free[si] - pave < want) { log.parkNoRoom++; return false; } if (free[si] === null && !refOfSeg) { log.parkNoRoom++; return false; } return true; });
      if (sides.length) { parkSides.set(i, [sides, want]); anyPark = true; }
    }
    // (a lane under 5.5 m from edge to edge runs from wall to wall, its edges its houses': its ground stays as the
    // build left it, squared at its ends, and the lanes the simulation fits to it stay where they were)
    const lane = whole[0] !== null && whole[1] !== null && whole[0] + whole[1] < LANE_KEEP && !anyPark;
    if (lane) { for (const si of [0, 1]) whole[si] = pct(all[si], 0.9) + CELL; log.lanesKept++; }
    else for (const si of [0, 1]) if (whole[si] !== null && cap[si] < whole[si]) { whole[si] = cap[si]; log.kerbsOffFacades++; }
    let own = false;
    for (const i of run.ways) {
      const s = by.get(i) ?? [[], []];
      const k = [0, 1].map((si) => (lane ? whole[si] : Math.min(cap[si], s[si].length >= 4 ? pct(s[si], 0.35) : whole[si] ?? halfOf(i))));
      if (whole[0] === null || whole[1] === null) unsampled++;
      if ([0, 1].some((si) => whole[si] !== null && Math.abs(k[si] - whole[si]) >= 75)) own = true;
      kerbOfWay.set(i, k);
    }
    if (!own) for (const i of run.ways) kerbOfWay.set(i, [whole[0] ?? kerbOfWay.get(i)[0], whole[1] ?? kerbOfWay.get(i)[1]]);
    for (const [i, [sides, want]] of parkSides) {
      const kk = kerbOfWay.get(i).slice();
      for (const si of sides) { if (kk[si] >= want) log.parkHad++; else { kk[si] = want; log.parkGiven++; } }
      kerbOfWay.set(i, kk);
    }
    // And no row where none stood: the app parks a car wherever the kerb leaves a parked car's room beyond the lane
    // (src/sim/parking.ts), so a side of a run no car stood along (or fewer than one to NO_ROW_SPARSE), whose kerb falls within NO_ROW_PULL of that room,
    // is drawn just under it (never under its lanes' band: `kAt`). A side the old ground had no kerb on is another
    // carriageway's, across a reservation the redrawing makes: its kerb there is under a row's room too, or the
    // parked cars stand along the middle of the road (Via Melchiorre Gioia, Bastioni di Porta Venezia)
    if (refOfSeg && !OFF.has('norow')) for (const i of run.ways) {
      const k0 = run.wayOf.indexOf(i), a = run.nodes[k0], b = run.nodes[k0 + 1], [, w, f] = roads[i], kk = kerbOfWay.get(i).slice(), sides = parkSides.get(i)?.[0] ?? [];
      const roomAt = [offOn(w, f, b, a) * 10 + ROW_FROM * 100, offOn(w, f, a, b) * 10 + ROW_FROM * 100];
      for (const si of [0, 1]) {
        if (sides.includes(si) || refRun[si] * NO_ROW_SPARSE >= Math.max(L, 1) || kk[si] < roomAt[si] - NO_ROW_UNDER) continue;
        if (kk[si] > roomAt[si] + NO_ROW_PULL && whole[si] !== null) continue;
        kk[si] = roomAt[si] - NO_ROW_UNDER; log.rowsKeptOut = (log.rowsKeptOut ?? 0) + 1;
        // (the band and the body of its lanes are drawn the same width either side of the way's line, as wide as its
        // lane lies off it: on a carriageway that keeps right they reach past a row's room on its left, where no car
        // drives. That side takes the band of a lane on the line, and the bodies end at its kerb)
        if (!OFF.has('rowcut')) narrowed.add(i * 2 + si);
      }
      kerbOfWay.set(i, kk);
    }
    if (own) kerbsOwn++; else kerbsOne++;
    // A bus stop: nobody parks at it. Where the kerb leaves a parked car's room, the pavement comes out to the
    // moving cars' edge for a bus's length (the stop's own platform, as the city builds them), so the app, which
    // parks wherever the asphalt leaves room, parks no car there
    for (let k = 0; k + 1 < n; k++) {
      const i = run.wayOf[k], a = run.nodes[k], b = run.nodes[k + 1], g = stopOfSeg.get(i + ':' + Math.min(a, b) + ':' + Math.max(a, b));
      if (!g) continue;
      const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l, [, w, f] = roads[i], kk = kerbOfWay.get(i);
      for (let q = 0; q < g.length; q += 2) {
        const t = (g[q] - P[k][0]) * ux + (g[q + 1] - P[k][1]) * uy, d = (g[q] - P[k][0]) * uy - (g[q + 1] - P[k][1]) * ux, si = d >= 0 ? 0 : 1, sg = si ? -1 : 1;
        const from = (si ? offOn(w, f, a, b) : offOn(w, f, b, a)) * 10 + ROW_FROM * 100 - NO_ROW_UNDER;
        if (kk[si] <= from) continue;
        const at = (tt, o) => ({ X: Math.round(P[k][0] + ux * tt + uy * sg * o), Y: Math.round(P[k][1] + uy * tt - ux * sg * o) });
        const ring = [at(t - STOP_HALF - 150, kk[si] + 150), at(t - STOP_HALF, from), at(t + STOP_HALF, from), at(t + STOP_HALF + 150, kk[si] + 150)];
        bulbs.push(Clipper.Clipper.Orientation(ring) ? ring : ring.reverse()); log.busStopsCleared = (log.busStopsCleared ?? 0) + 1;
      }
    }
    if (process.env.STREETS_DBG) { const [dx, dy] = process.env.STREETS_DBG.split(',').map(Number); if (P.some((q) => Math.hypot(q[0] / 100 - dx, q[1] / 100 - dy) < (Number(process.env.STREETS_DBG_R) || 12))) console.log('run', ri, 'L', Math.round(L / 100), 'lane', lane, 'whole', whole, 'cap', cap, 'free', free, 'ways', run.ways.map((i) => [i, roads[i][1], kerbOfWay.get(i), parkSides.get(i)?.join('/'), refN.get(i)])); }
    // the line's vertices with their offsets; where two ways' offsets differ, the wider narrows over 1 in 6
    const V = [];
    const kAt = (k) => { const i = run.wayOf[Math.min(k, n - 2)], kk = kerbOfWay.get(i), q = Math.min(k, n - 2), b = band(q), [, w, f] = roads[i], own = (off) => Math.max(150, off * 10 + (HALF_CAR + LANE_ROOM) * 100); return [Math.max(kk[0], narrowed.has(i * 2) ? own(offOn(w, f, run.nodes[q + 1], run.nodes[q])) : b), Math.max(kk[1], narrowed.has(i * 2 + 1) ? own(offOn(w, f, run.nodes[q], run.nodes[q + 1])) : b), b]; };
    for (let k = 0; k < n; k++) {
      const before = k > 0 ? kAt(k - 1) : null, after = k + 1 < n ? kAt(k) : null;
      const at = before && after ? [Math.min(before[0], after[0]), Math.min(before[1], after[1]), Math.min(before[2], after[2])] : (before ?? after);
      if (before && (before[0] > at[0] + 1 || before[1] > at[1] + 1)) {
        const d = Math.max(before[0] - at[0], before[1] - at[1]) * 6, l = cum[k] - cum[k - 1];
        if (d < l - 10) { const t = (l - d) / l; V.push({ p: [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * t, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * t], o: before }); }
      }
      V.push({ p: P[k], o: at });
      if (after && (after[0] > at[0] + 1 || after[1] > at[1] + 1)) {
        const d = Math.max(after[0] - at[0], after[1] - at[1]) * 6, l = cum[k + 1] - cum[k];
        if (d < l - 10) { const t = d / l; V.push({ p: [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t], o: after }); }
      }
    }
    // the ends: a street's own end runs on to a wall close ahead; a mapped turning circle is its round head
    const quad = (q, ext) => { const dx = ext.p[0] - q.p[0], dy = ext.p[1] - q.p[1], l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l; const r = [{ X: Math.round(q.p[0] + nx * q.o[0]), Y: Math.round(q.p[1] + ny * q.o[0]) }, { X: Math.round(ext.p[0] + nx * q.o[0]), Y: Math.round(ext.p[1] + ny * q.o[0]) }, { X: Math.round(ext.p[0] - nx * q.o[1]), Y: Math.round(ext.p[1] - ny * q.o[1]) }, { X: Math.round(q.p[0] - nx * q.o[1]), Y: Math.round(q.p[1] - ny * q.o[1]) }]; return Clipper.Clipper.Orientation(r) ? r : r.reverse(); };
    for (const e of [0, n - 1]) {
      const v = run.nodes[e];
      if (uses.get(v) !== 1) { if (!joins.has(v)) joins.set(v, { w: [], runs: new Set() }); joins.get(v).w.push(Math.min((e ? V[V.length - 1] : V[0]).o[0], (e ? V[V.length - 1] : V[0]).o[1])); continue; }
      const q = e ? V[V.length - 1] : V[0], nb = e ? P[n - 2] : P[1], dx = (q.p[0] - nb[0]), dy = (q.p[1] - nb[1]), l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      // (at the map's edge the street runs on: 8 m past its last node)
      if (bounds && (q.p[0] < bounds[0] * 10 + 1500 || q.p[1] < bounds[1] * 10 + 1500 || q.p[0] > bounds[2] * 10 - 1500 || q.p[1] > bounds[3] * 10 - 1500)) { const ext = { p: [q.p[0] + ux * 800, q.p[1] + uy * 800], o: q.o }; laneEnds.push(quad(q, ext)); if (e) V.push(ext); else V.unshift(ext); log.endsAtEdge++; continue; }
      if (turning.has(v)) { heads.push(disc(q.p[0], q.p[1], Math.max(600, Math.max(q.o[0], q.o[1]) + 250))); log.turningCircles++; continue; }
      const wall = facadeRay ? facadeRay(q.p[0] / 10, q.p[1] / 10, ux, uy, 70) : Infinity;
      // (square, a car's half length past its last node: the car that drives to the node stands on asphalt)
      const on = wall < Infinity && wall > 4 ? wall * 10 : wall < Infinity ? 0 : END_ON;
      if (on > 0) { const ext = { p: [q.p[0] + ux * on, q.p[1] + uy * on], o: q.o }; laneEnds.push(quad(q, ext)); if (e) V.push(ext); else V.unshift(ext); }
      if (wall < Infinity && wall > 4) log.endsToWall++; else log.endsSquare++;
    }
    // the strip, mitred
    const m = V.length, seg = [];
    for (let k = 0; k + 1 < m; k++) { const dx = V[k + 1].p[0] - V[k].p[0], dy = V[k + 1].p[1] - V[k].p[1], l = Math.hypot(dx, dy) || 1; seg.push([dy / l, -dx / l]); }
    const nrm = V.map((_, j) => { const p = seg[Math.max(0, j - 1)], q = seg[Math.min(seg.length - 1, j)], x = p[0] + q[0], y = p[1] + q[1], l = Math.hypot(x, y) || 1, cs = Math.max(0.5, (x / l) * q[0] + (y / l) * q[1]); return [x / l / cs, y / l / cs]; });
    // (nrm is the side the samples' first offset was read on, (uy, -ux): that kerb at +o[0], the other at -o[1])
    const ringOf = (a, b) => { const ring = [...V.map((q, j) => ({ X: Math.round(q.p[0] + nrm[j][0] * q.o[a]), Y: Math.round(q.p[1] + nrm[j][1] * q.o[a]) })), ...V.map((q, j) => ({ X: Math.round(q.p[0] - nrm[j][0] * q.o[b]), Y: Math.round(q.p[1] - nrm[j][1] * q.o[b]) })).reverse()]; return Clipper.Clipper.SimplifyPolygon(Clipper.Clipper.Orientation(ring) ? ring : ring.reverse(), PF); };
    const strip = ringOf(0, 1);
    // (a lane keeps all its old ground: its corridor is its strip and 2 m)
    if (lane && LANE_OLD) { for (const q of V) q.o = [q.o[0], q.o[1], q.o[2], q.o[0] + 200, q.o[1] + 200]; laneStrips.push(...ringOf(3, 4)); } else strips.push(...strip);
    stripRun.push([ri, strip, lane && LANE_OLD]);
    if (!lane || !LANE_OLD) bandStrips.push(...ringOf(2, 2));
    if (anyPark) freeStrips.push(...strip);
    // the lanes' bodies along it, square at the street's own ends
    for (let k = 0; k + 1 < n; k++) {
      let bd = offset([[{ X: P[k][0], Y: P[k][1] }, { X: P[k + 1][0], Y: P[k + 1][1] }]], body(k), uses.get(run.nodes[k]) === 1 || uses.get(run.nodes[k + 1]) === 1 ? Clipper.EndType.etOpenButt : Clipper.EndType.etOpenRound);
      const i = run.wayOf[k];
      for (const si of [0, 1]) if (narrowed.has(i * 2 + si)) {
        const kk = kerbOfWay.get(i)[si], D = body(k) + 50 - kk;
        if (D <= 50) continue;
        const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, sg = si ? -1 : 1, at = (t, o) => ({ X: Math.round(P[k][0] + ux * t + uy * sg * o), Y: Math.round(P[k][1] + uy * t - ux * sg * o) });
        const ring = [at(-body(k) - 50, kk), at(l + body(k) + 50, kk), at(l + body(k) + 50, kk + D), at(-body(k) - 50, kk + D)];
        bd = op(CT.ctDifference, bd, [Clipper.Clipper.Orientation(ring) ? ring : ring.reverse()]);
      }
      bodies.push(...bd);
    }
  });
  // ---------- the junctions ----------
  // A junction: a round join no wider than its narrowest arm, and each corner between two neighbouring arms rounded:
  // to the kerb radius, or to the smallest radius that holds the cars turning round it (their bodies and TURN_BODY
  // beside them), so the turn is one arc from kerb to kerb and not the turning car's own shape laid on a square corner
  const boxOf = (p) => { let a = Infinity, b = Infinity, c2 = -Infinity, d = -Infinity; for (const q of p) { if (q.X < a) a = q.X; if (q.X > c2) c2 = q.X; if (q.Y < b) b = q.Y; if (q.Y > d) d = q.Y; } return [a, b, c2, d]; };
  const areaOf = (ps) => ps.reduce((t, r) => t + Clipper.Clipper.Area(r), 0);
  const turnNeed = [];
  for (const t of turns) turnNeed.push(...offset([t], (HALF_CAR + TURN_BODY) * 100, Clipper.EndType.etOpenRound));
  for (const f of fans) turnNeed.push(...offset([f], (HALF_CAR + TURN_BODY) * 100));
  const TG = 5000, turnGrid = new Map();
  turnNeed.forEach((p, k) => { const b = boxOf(p); for (let cx = Math.floor(b[0] / TG); cx <= Math.floor(b[2] / TG); cx++) for (let cy = Math.floor(b[1] / TG); cy <= Math.floor(b[3] / TG); cy++) { const key = cx * 100003 + cy; let l = turnGrid.get(key); if (!l) turnGrid.set(key, (l = [])); l.push(k); } });
  const stripsOfRun = new Map();
  for (const [ri, strip, lane] of stripRun) stripsOfRun.set(ri, [strip, lane]);
  const nodeRuns = new Map();
  runs.forEach((run, ri) => { if (stripsOfRun.has(ri)) run.nodes.forEach((v, k) => { if (!joins.has(v)) return; joins.get(v).runs.add(ri); let l = nodeRuns.get(v); if (!l) nodeRuns.set(v, (l = [])); if (k > 0) l.push(run.nodes[k - 1]); if (k + 1 < run.nodes.length) l.push(run.nodes[k + 1]); }); });
  const rounds = [], corners = [];
  log.corners = 0; log.cornersWider = 0; log.cornersNotHeld = 0;
  for (const [v, j] of joins) {
    if (!j.w.length) j.w.push(...[...j.runs].map((ri) => halfOf(runs[ri].ways[0])));
    const x = X(v), y = Y(v), round = disc(x, y, Math.min(...j.w)), R0 = Math.max(...j.w) + KERB_RADIUS + 900;
    rounds.push(round);
    if (OFF.has('corner')) continue;
    const mine = [round], lanesHere = [];
    for (const ri of j.runs) { const s = stripsOfRun.get(ri); if (s) { mine.push(...s[0]); if (s[1]) lanesHere.push(...s[0]); } }
    const arms = [...new Set((nodeRuns.get(v) ?? []).map((u) => Math.atan2(Y(u) - y, X(u) - x)))].sort((p, q) => p - q);
    if (arms.length < 2) continue;
    const Ul = union(mine), near = [];
    { const seen = new Set(); for (let cx = Math.floor((x - R0) / TG); cx <= Math.floor((x + R0) / TG); cx++) for (let cy = Math.floor((y - R0) / TG); cy <= Math.floor((y + R0) / TG); cy++) for (const k of turnGrid.get(cx * 100003 + cy) ?? []) if (!seen.has(k)) { seen.add(k); near.push(turnNeed[k]); } }
    const closed = new Map(), closeTo = (R) => { if (!closed.has(R)) closed.set(R, offset(offset(Ul, R), -R)); return closed.get(R); };
    for (let a = 0; a < arms.length; a++) {
      const from = arms[a], to = a + 1 < arms.length ? arms[a + 1] : arms[0] + 2 * Math.PI;
      if (to - from < 0.05) continue;
      const wedge = [{ X: Math.round(x), Y: Math.round(y) }];
      for (let q = 0, nq = Math.max(2, Math.ceil((to - from) / 0.2)); q <= nq; q++) { const t = from + ((to - from) * q) / nq; wedge.push({ X: Math.round(x + Math.cos(t) * R0), Y: Math.round(y + Math.sin(t) * R0) }); }
      if (!Clipper.Clipper.Orientation(wedge)) wedge.reverse();
      const needW = near.length ? op(CT.ctIntersection, near, [wedge]) : [];
      // (the smallest radius that leaves no more of the turns' room outside it than the widest does)
      let C = op(CT.ctIntersection, closeTo(KERB_RADIUS), [wedge]);
      if (needW.length) {
        const lackAt = (R) => areaOf(op(CT.ctDifference, needW, op(CT.ctIntersection, closeTo(R), [wedge])));
        const radii = CORNER_RADII.filter((R) => R > KERB_RADIUS), least = radii.length ? lackAt(radii[radii.length - 1]) : Infinity;
        if (lackAt(KERB_RADIUS) > least + 2500) for (const R of radii) if (lackAt(R) <= least + 2500) { C = op(CT.ctIntersection, closeTo(R), [wedge]); log.cornersWider++; break; }
        if (least > 2500) log.cornersNotHeld++;
      }
      log.corners++;
      corners.push(...(lanesHere.length ? op(CT.ctDifference, C, lanesHere) : C));
    }
  }
  // ---------- what stays as it was ----------
  const line = (ids) => ids.map((v) => ({ X: X(v), Y: Y(v) }));
  const keepZone = [];
  roads.forEach((r, i) => {
    if (r[4].length < 2) return;
    if (passageRoad[i] === 1 || passageRoad[i] === 2) { keepZone.push(...offset([line(r[4])], halfOf(i) + 200, Clipper.EndType.etOpenRound)); for (const v of [r[4][0], r[4][r[4].length - 1]]) keepZone.push(disc(X(v), Y(v), halfOf(i) + 800)); }
    else if (r[2] & (32 | 2048)) for (const v of [r[4][0], r[4][r[4].length - 1]]) keepZone.push(disc(X(v), Y(v), halfOf(i) + 800));
  });
  // (and the spots where the lanes the simulation fits to the redrawn ground left it or met a house: [x, y, r] m,
  // tools/lib/streets-keep.json, from the map check)
  const keepDiscs = (keepSpots ?? []).map(([x, y, r]) => disc(x * 100, y * 100, r * 100));
  // (a run too short to draw keeps its ground)
  for (const run of runs) { const P = run.nodes.map((v) => ({ X: X(v), Y: Y(v) })); let L = 0; for (let k = 1; k < P.length; k++) L += Math.hypot(P[k].X - P[k - 1].X, P[k].Y - P[k - 1].Y); if (L < 20) keepZone.push(...offset([P], halfOf(run.ways[0]) + 100, Clipper.EndType.etOpenRound)); }
  for (const l of trams) { const o = []; for (let k = 0; k + 1 < l.length; k += 2) o.push({ X: l[k] * 10, Y: l[k + 1] * 10 }); keepZone.push(...offset([o], TRAM_HALF + 50, Clipper.EndType.etOpenRound)); }
  // (the islands a street builds: the old asphalt's holes under 1,500 m2 with no house in them)
  const islands = [];
  {
    const k = new Clipper.Clipper(); k.AddPaths(A0, Clipper.PolyType.ptSubject, true);
    const tree = new Clipper.PolyTree(); k.Execute(CT.ctUnion, tree, PF, PF);
    const holes = [];
    const walk = (nd) => { for (const ch of nd.Childs()) { if (ch.IsHole()) { const h = ch.Contour(); if (Math.abs(Clipper.Clipper.Area(h)) < 1500e4) holes.push(Clipper.Clipper.Orientation(h) ? h : h.slice().reverse()); } walk(ch); } };
    walk(tree);
    // (a hole with a house in it: any piece of the houses within it)
    const housed = op(CT.ctIntersection, holes, houseCut);
    islands.push(...holes.filter((h) => !housed.some((p) => Clipper.Clipper.PointInPolygon(p[0], h) !== 0 || Clipper.Clipper.PointInPolygon(h[0], p) !== 0)));
    log.islands = islands.length;
  }
  // ---------- together, a tile of the city at a time (the whole city's outline in one piece clips slowly) ----------
  // closed by a sliver, cut by the houses and the facades' pavement, within reach of the old
  const boxed = (list) => list.map((p) => [p, boxOf(p)]);
  const L_ = { bulbs: boxed(bulbs), strips: boxed(strips), rounds: boxed([...rounds, ...heads]), corners: boxed(corners), keepZone: boxed(keepZone), laneStrips: boxed(laneStrips), laneEnds: boxed(laneEnds), freeStrips: boxed(freeStrips), bandStrips: boxed(bandStrips), bodies: boxed(bodies), turnNeed: boxed(turnNeed), islands: boxed(islands), keepDiscs: boxed(keepDiscs), A0: boxed(A0), houseCut: boxed(houseCut), facadeZone: boxed(facadeZone ?? []) };
  const SLIVER = 75, TILE = 50000, MARGIN = 6000;
  const all = boxOf(A0.flat());
  const outA = [], outCarved = [], parts = { corners, lack: [], turnNeed, strips, laneStrips };
  for (let tx = Math.floor(all[0] / TILE) * TILE; tx < all[2]; tx += TILE) for (let ty = Math.floor(all[1] / TILE) * TILE; ty < all[3]; ty += TILE) {
    const rect = [[{ X: tx, Y: ty }, { X: tx + TILE, Y: ty }, { X: tx + TILE, Y: ty + TILE }, { X: tx, Y: ty + TILE }]];
    const B = [tx - MARGIN, ty - MARGIN, tx + TILE + MARGIN, ty + TILE + MARGIN], wide = [[{ X: B[0], Y: B[1] }, { X: B[2], Y: B[1] }, { X: B[2], Y: B[3] }, { X: B[0], Y: B[3] }]];
    const sel = (l) => l.filter(([, b]) => b[0] <= B[2] && b[2] >= B[0] && b[1] <= B[3] && b[3] >= B[1]).map(([p]) => p);
    const cut = (l) => { const o = sel(l); return o.length ? op(CT.ctIntersection, o, wide) : o; };
    const A0t = cut(L_.A0);
    if (!A0t.length && !sel(L_.strips).length) continue;
    const houses = cut(L_.houseCut), facades = cut(L_.facadeZone), laneU = union(sel(L_.laneStrips)), laneEndsT = sel(L_.laneEnds);
    const U = union([...sel(L_.strips), ...sel(L_.rounds), ...sel(L_.corners)]);
    // (the old city's lanes: the ground they had, within their strips, and their run on to a wall)
    const kept = [...op(CT.ctIntersection, A0t, union([...sel(L_.keepZone), ...laneU])), ...op(CT.ctIntersection, laneEndsT, laneU)];
    // (what the cars need and the corners did not give: a turn through a bend of one street, a corner no radius holds)
    const need = union([...sel(L_.bodies), ...sel(L_.turnNeed)]);
    const lack = OFF.has('need') ? [] : op(CT.ctDifference, need, union([...U, ...kept]));
    let A = union([...U, ...kept, ...lack]);
    A = offset(offset(A, SLIVER), -SLIVER);
    if (!OFF.has('house')) A = op(CT.ctDifference, A, houses);
    // (the facades' pavement less what the cars need and the band their lanes run in, opened by 0.75 m: a strip of it
    // under 1.5 m wide left between a moving car and a wall is no pavement but a notch in the kerb)
    if (facades.length && !OFF.has('facade')) A = op(CT.ctDifference, A, offset(offset(op(CT.ctDifference, facades, union([...need, ...sel(L_.bandStrips), ...laneU])), -SLIVER), SLIVER));
    // (within 2.5 m of the old ground; a corner's radius, a street given its row of parked cars and a street's run on
    // to a wall are their own)
    if (!OFF.has('clamp')) A = op(CT.ctIntersection, A, union([...offset(A0t, 250), ...op(CT.ctDifference, union([...sel(L_.freeStrips), ...laneEndsT, ...sel(L_.corners)]), houses)]));
    const isl = sel(L_.islands);
    if (isl.length) A = op(CT.ctDifference, A, isl);
    // (the bus stops' platforms, never into what the cars need)
    { const bs = sel(L_.bulbs); if (bs.length) A = op(CT.ctDifference, A, op(CT.ctDifference, bs, union([...need, ...sel(L_.bandStrips), ...laneU]))); }
    // (opened by half a metre: no spike of asphalt into the pavement; the cars' bodies and the old lanes keep all they had)
    A = union([...offset(offset(A, -50), 50), ...op(CT.ctIntersection, A, union([...need, ...laneU]))]);
    // (and what that leaves between the cars' room and the kerb, a nick under a metre, closed; never into a house)
    A = op(CT.ctDifference, offset(offset(A, 50), -50), houses);
    // (the kept spots: the old ground there, no more and no less)
    { const ks = sel(L_.keepDiscs); if (ks.length) A = union([...op(CT.ctDifference, A, ks), ...op(CT.ctIntersection, A0t, ks)]); }
    // (a mapped tree the old pavement held that the redrawn ground still reaches, at a corner's radius or a street's
    // end: the old ground round it, TREE_CLEAR out, as it was; never what the cars need)
    if (standing.length) {
      const discs = [];
      for (const t of treesIn(B)) { const x = standing[t * 2], y = standing[t * 2 + 1]; if (x >= B[0] && x <= B[2] && y >= B[1] && y <= B[3]) discs.push(disc(x, y, TREE_CLEAR)); }
      if (discs.length) { const back = op(CT.ctDifference, op(CT.ctDifference, union(discs), A0t), union([...need, ...laneU])); if (back.length) { const before = areaOf(A); A = op(CT.ctDifference, A, back); if (areaOf(A) < before - 1) log.treePits = (log.treePits ?? 0) + 1; } }
    }
    outA.push(...op(CT.ctIntersection, A, rect));
    outCarved.push(...op(CT.ctIntersection, op(CT.ctDifference, A0t, A), rect));
    parts.lack.push(...op(CT.ctIntersection, lack, rect));
  }
  let A = union(outA), carved = union(outCarved);
  // (what is given back to the roadway below is never a house's: the old ground ran under some)
  const unhoused = (ps) => { let b0 = Infinity, b1 = Infinity, b2 = -Infinity, b3 = -Infinity; for (const p of ps) { const b = boxOf(p); b0 = Math.min(b0, b[0]); b1 = Math.min(b1, b[1]); b2 = Math.max(b2, b[2]); b3 = Math.max(b3, b[3]); } const h = L_.houseCut.filter(([, b]) => b[0] <= b2 && b[2] >= b0 && b[1] <= b3 && b[3] >= b1).map(([p]) => p); return h.length ? op(CT.ctDifference, union(ps), h) : ps; };
  // (a hole under ISLAND_MIN the redrawing leaves where the old ground was asphalt is no island but the gap between
  // two strips or a corner and its street: closed. The old ground's own small islands stay)
  // And a larger hole that lay on the old ground's roadway (ISLAND_OLD of it or more) is no island either: it is the
  // room between two ways drawn as strips of their own along one carriageway (a side road and the service lane beside
  // it on Bastioni di Porta Volta, at the app's start), which the old ground paved as one. It is closed, so the street
  // keeps its one carriageway, the row trees on its pavements and its kerbs where they were.
  if (!OFF.has('holes')) {
    const k = new Clipper.Clipper(); k.AddPaths(A, Clipper.PolyType.ptSubject, true);
    const tree = new Clipper.PolyTree(); k.Execute(CT.ctUnion, tree, PF, PF);
    const fill = [], oldGround = boxed(A0);
    const oldShare = (h, a) => { const b = boxOf(h), near = oldGround.filter(([, q]) => q[0] <= b[2] && q[2] >= b[0] && q[1] <= b[3] && q[3] >= b[1]).map(([p]) => p); return near.length ? areaOf(op(CT.ctIntersection, [h], near)) / a : 0; };
    let invented = 0;
    const walk = (nd) => { for (const ch of nd.Childs()) { if (ch.IsHole()) { const h = ch.Contour(), a = Math.abs(Clipper.Clipper.Area(h)), hole = Clipper.Clipper.Orientation(h) ? h : h.slice().reverse(); if (a < ISLAND_MIN * 1e4 && !ch.Childs().length) { let cx = 0, cy = 0; for (const q of h) { cx += q.X; cy += q.Y; } if (inA0(cx / h.length, cy / h.length)) fill.push(hole); } else if (!OFF.has('invented') && !ch.Childs().length && !treesIn(boxOf(hole)).some((t) => Clipper.Clipper.PointInPolygon({ X: standing[t * 2], Y: standing[t * 2 + 1] }, hole) !== 0) && oldShare(hole, a) >= ISLAND_OLD) { fill.push(hole); invented++; log.inventedArea = (log.inventedArea ?? 0) + Math.round(a / 1e4); } } walk(ch); } };
    walk(tree);
    log.holesClosed = fill.length; log.inventedIslands = invented;
    if (fill.length) { const f = unhoused(fill); A = union([...A, ...f]); carved = op(CT.ctDifference, carved, f); }
  }
  // And a reservation the redrawing makes where the old ground had none: two ways drawn as carriageways of their own
  // along one wide carriageway (Via Melchiorre Gioia, Bastioni di Porta Venezia, Viale Città di Fiume) leave a strip of
  // the old roadway between them that is open at its ends, so no hole. A piece of what the redrawing took from the
  // roadway (`carved`) with the redrawn roadway along RESERVE_EDGE of its outline or more is such a strip, not a kerb
  // drawn in (roadway on one side, the pavement on the other) nor a bus stop's platform (on three sides at most): the
  // old ground is given back, and the street keeps its one carriageway and the rows of trees and parked cars it had.
  if (!OFF.has('reserve') && carved.length) {
    const inA = rasterOf(A), fill = [];
    const k = new Clipper.Clipper(); k.AddPaths(carved, Clipper.PolyType.ptSubject, true);
    const tree = new Clipper.PolyTree(); k.Execute(CT.ctUnion, tree, PF, PF);
    const pieces = []; const walk = (nd) => { for (const ch of nd.Childs()) { if (!ch.IsHole()) pieces.push([ch.Contour(), ...ch.Childs().map((h) => h.Contour())]); walk(ch); } }; walk(tree);
    for (const pc of pieces) {
      const outer = Clipper.Clipper.Orientation(pc[0]) ? pc[0] : pc[0].slice().reverse(), a = areaOf(pc);
      if (a < ISLAND_MIN * 1e4) continue;
      // (its outline walked, each half metre probed 0.35 m out of it: the redrawn roadway there or not)
      let len = 0, along = 0;
      for (let q = 0; q < outer.length; q++) {
        const p0 = outer[q], p1 = outer[(q + 1) % outer.length], dx = p1.X - p0.X, dy = p1.Y - p0.Y, l = Math.hypot(dx, dy);
        if (l < 1) continue;
        const nx = dy / l, ny = -dx / l;
        for (let t = 25; t < l; t += 50) { const x = p0.X + (dx * t) / l, y = p0.Y + (dy * t) / l; len += 50; if (inA(x + nx * 35, y + ny * 35)) along += 50; }
      }
      if (len < 2000 || along < RESERVE_EDGE * len) continue;
      if (treesIn(boxOf(outer)).some((t) => Clipper.Clipper.PointInPolygon({ X: standing[t * 2], Y: standing[t * 2 + 1] }, outer) !== 0)) continue;
      fill.push(...pc.map((r, i) => (Clipper.Clipper.Orientation(r) === (i === 0) ? r : r.slice().reverse())));
      log.reservesGivenBack = (log.reservesGivenBack ?? 0) + 1; log.reserveArea = (log.reserveArea ?? 0) + Math.round(a / 1e4);
    }
    if (fill.length) { const f = unhoused(fill); A = union([...A, ...f]); carved = op(CT.ctDifference, carved, f); }
  }
  // How much narrower each way's roadway is drawn than the old ground had it, from kerb to kerb (dm, the median of the
  // difference at a sample every 3 m; 0: none): what the placers that read a street's width add back where the kerbs
  // drawn straight run tighter than its old lumps did (the row trees of a viale or a wide street, src/render/avenueTrees.ts)
  const inNew = rasterOf(A);
  const across = (inside, x, y, ux, uy) => { const h = [1, -1].map((sg) => { let d = 0; while (d < 4600 && inside(x + uy * sg * (d + CELL), y - ux * sg * (d + CELL))) d += CELL; return d; }); return h[0] < 4600 && h[1] < 4600 ? h[0] + h[1] + CELL : -1; };
  const narrowed = roads.map((r, i) => {
    const ids = r[4];
    if (!drawn(i)) return 0;
    const w = [];
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = X(ids[k]), ay = Y(ids[k]), dx = X(ids[k + 1]) - ax, dy = Y(ids[k + 1]) - ay, l = Math.hypot(dx, dy);
      if (l < 1) continue;
      const ux = dx / l, uy = dy / l;
      for (let t = 150; t < l; t += 300) {
        const x = ax + ux * t, y = ay + uy * t;
        if (!inA0(x, y) || !inNew(x, y)) continue;
        const o = across(inA0, x, y, ux, uy), nw = across(inNew, x, y, ux, uy);
        if (o > 0 && nw > 0) w.push(o - nw);
      }
    }
    return w.length ? Math.max(0, Math.round(pct(w, 0.5) / 10)) : 0;
  });
  log.runs = runs.length; log.kerbsOne = kerbsOne; log.kerbsOwn = kerbsOwn; log.unsampled = unsampled;
  const m2 = (ps) => Math.round(areaOf(ps) / 1e4);
  log.needLeft = m2(parts.lack); log.before = m2(A0); log.after = m2(A);
  log.toPavement = m2(carved); log.fromPavement = log.after - log.before + log.toPavement;
  return { asphalt: A, carved, parts, narrowed };
}

/**
 * A pedestrian street is paved from wall to wall (Corso Vittorio Emanuele II, Via Dante, Corso Como), not a 6 m ribbon
 * down its middle with bare ground to the facades: each takes the room between its facades, across it every 5 m, the
 * 40th percentile, where facades stand on both sides of four samples in ten; from 6 m to 30 m. `paths`: [width dm,
 * flat points dm], `walks`: the indices of the pedestrian streets with no width of their own.
 */
export function widenWalks(paths, walks, facadeRay, log, trees = null) {
  // (the mapped trees, dm, by cells of 20 m: a pedestrian street is widened no further than TREE_CLEAR short of the
  // trunks along it, so no tree that stood beside its old ribbon is paved over and dropped)
  const TC = 200, cells = new Map();
  if (trees) for (let k = 0; k + 1 < trees.length; k += 2) { const key = Math.floor(trees[k] / TC) * 100003 + Math.floor(trees[k + 1] / TC); let l = cells.get(key); if (!l) cells.set(key, (l = [])); l.push(k); }
  const treeRoom = (pts, reach) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k + 1 < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]); }
    let best = Infinity;
    for (let cx = Math.floor((x0 - reach) / TC); cx <= Math.floor((x1 + reach) / TC); cx++) for (let cy = Math.floor((y0 - reach) / TC); cy <= Math.floor((y1 + reach) / TC); cy++) for (const t of cells.get(cx * 100003 + cy) ?? []) {
      const x = trees[t], y = trees[t + 1];
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const ax = pts[k], ay = pts[k + 1], dx = pts[k + 2] - ax, dy = pts[k + 3] - ay, l2 = dx * dx + dy * dy;
        if (l2 < 1) continue;
        const u = ((x - ax) * dx + (y - ay) * dy) / l2;
        if (u < 0 || u > 1) continue;
        best = Math.min(best, Math.hypot(ax + dx * u - x, ay + dy * u - y));
      }
    }
    return best;
  };
  for (const pi of walks) {
    const [w, pts] = paths[pi], vals = [];
    let total = 0;
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k], ay = pts[k + 1], dx = pts[k + 2] - ax, dy = pts[k + 3] - ay, l = Math.hypot(dx, dy);
      if (l < 10) continue;
      const ux = dx / l, uy = dy / l;
      for (let t = Math.min(25, l / 2); t < l; t += 50) {
        total++;
        const a = facadeRay(ax + ux * t, ay + uy * t, -uy, ux, 200), b = facadeRay(ax + ux * t, ay + uy * t, uy, -ux, 200);
        // (the way drawn the same width either side of its line: twice the nearer wall reaches neither into a house)
        if (a < Infinity && b < Infinity) vals.push(Math.min(a + b, 2 * Math.min(a, b) + 20));
      }
    }
    if (total < 2 || vals.length < 0.4 * total) continue;
    vals.sort((p, q) => p - q);
    let to = Math.max(w, Math.min(300, Math.round(vals[Math.floor(0.4 * (vals.length - 1))])));
    if (cells.size) { const d = treeRoom(pts, to / 2); if (d < Infinity) { const most = Math.max(w, Math.floor(2 * (d - TREE_CLEAR / 10))); if (most < to) { to = most; log.underTrees = (log.underTrees ?? 0) + 1; } } }
    if (to > w) { paths[pi][0] = to; log.widened++; log.metres += Math.round((to - w) / 10); }
  }
}
