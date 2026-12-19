import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { offRoad, type Raster } from '../city/streetRules';
import { KIT_Y, type StreetKitBatches } from './models/streetKit';
import type { Footprints } from '../city/placement';
import { lift } from '../city/lift';

/**
 * Milan's tram overhead, by rule from the tracks the trams run on (?v=next), hung as one network:
 *  - a contact wire 5.5 m over the centre of every track, hung only where something holds it: between two supports
 *    (a span's end on it, or a span crossing it) at most 50 m apart along the wire. A stretch nothing can hold (a
 *    track down the middle of a roadway too wide for a pole on either side) has no wire: none is left floating;
 *  - every 32 m along a track, unless a span already holds its wire within 16 m, a station: a span on each side from
 *    the first spot, walking out from the track, where a pole's foot is clear of every surface that reads as roadway
 *    or track and of every tram bed (2.4 m from any track's axis, and not in the paved gap between two tracks). Walking
 *    out it may pass over the other tracks of the street: the span then holds their wires too, each by a dropper,
 *    as Milan's cross-spans do. Where a track has another laid beside it, the walk reaches as far past that one as
 *    past its own. Poles closer than 3 m to one already standing are shared;
 *  - and wherever a wire still lies 16 m or more from anything that holds it (at a junction, where the lines'
 *    stations fall where they fall), another station, the farthest first;
 *  - a span crosses another track's wire only near square to it (60 degrees or more), and never crosses another span:
 *    a side that would is not hung;
 *  - (with the street kit) at every second pole a lantern hung from the span wire, over the lane between the pole
 *    and the track: tram streets are lit from their own overhead, as Milan's are, and take no lamp posts.
 * Nothing stands on asphalt, setts or a tram bed: every pole is tested against the same raster the signals and
 * lamps use, and `stats.onRoad` re-counts the finished poles (it must be 0).
 * With the houses (src/city/placement.ts): the walk out from the track stops at the first house in its way. Where
 * that house stands taller than the pole's head, the span is anchored on its facade, as Milan's are on many
 * streets, and no pole is planted; a lower house leaves that side without a span. A span that would cross a wall
 * at its height is not hung, and its pole is not planted: a pole and its span go together.
 */
export function tramOverhead(lines: number[][], raster: Raster, taken: [number, number][], kit?: StreetKitBatches, houses?: Footprints) {
  const WIRE = 5.5, HEAD = 7.0, STEP = 32, HOLD = 50;
  /** a pole's foot from any track's axis (the bed's half-width and a margin), and the widest gap between two tracks
   *  that is paved over as bed (src/city/pavement.ts: twice its half-width and half the gap it closes) */
  const CLEAR = 2.4, PAVED = 5.0;
  const seg: number[] = [];
  const poles: [number, number, number][] = []; // x, z, heading
  /** hung lanterns: x, y of the wire they hang from, z */
  const lamps: number[] = [];
  let station = 0;
  const stats = { wallAnchors: 0, noSpan: 0, sharedSpans: 0, gapStations: 0, oblique: 0, crossing: 0, droppers: 0, wireDropped: 0 };
  const grid = new Map<number, [number, number][]>();
  const key = (x: number, z: number) => (Math.floor(x / 3) + 4096) * 8192 + (Math.floor(z / 3) + 4096);
  const near = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get(key(x + i * 3, z + j * 3));
      if (l) for (const p of l) if (Math.hypot(p[0] - x, p[1] - z) < 3) return p;
    }
    return null;
  };
  const put = (x: number, z: number) => { const k = key(x, z); let l = grid.get(k); if (!l) grid.set(k, (l = [])); const p: [number, number] = [x, z]; l.push(p); return p; };
  for (const t of taken) put(t[0], t[1]);

  // ---- the tracks, piece by piece, hashed (10 m cells): for clearance and for the wires a span crosses
  type Piece = { ax: number; az: number; bx: number; bz: number; ux: number; uz: number; len: number; line: number; k: number; along: number };
  const pieces: Piece[] = [];
  const firstPiece: number[] = [];
  const cells = new Map<number, number[]>();
  const ck = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  lines.forEach((l, li) => {
    firstPiece.push(pieces.length);
    let along = 0;
    for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const n = pieces.length;
      pieces.push({ ax, az, bx, bz, ux: (bx - ax) / len, uz: (bz - az) / len, len, line: li, k, along });
      along += len;
      for (let i = Math.floor((Math.min(ax, bx) - PAVED) / 10); i <= Math.floor((Math.max(ax, bx) + PAVED) / 10); i++)
        for (let j = Math.floor((Math.min(az, bz) - PAVED) / 10); j <= Math.floor((Math.max(az, bz) + PAVED) / 10); j++) {
          const c = ck(i, j);
          let cl = cells.get(c);
          if (!cl) cells.set(c, (cl = []));
          cl.push(n);
        }
    }
  });
  firstPiece.push(pieces.length);
  const piecesAt = (x: number, z: number) => cells.get(ck(Math.floor(x / 10), Math.floor(z / 10))) ?? [];
  /** a pole's foot here keeps off every tram bed: CLEAR from every track's axis, and not in the paved gap between two
   *  tracks on either side of it */
  const offBeds = (x: number, z: number) => {
    let d1 = Infinity, vx = 0, vz = 0;
    const near: [number, number, number][] = [];
    for (const n of piecesAt(x, z)) {
      const p = pieces[n], t = Math.max(0, Math.min(p.len, (x - p.ax) * p.ux + (z - p.az) * p.uz));
      const qx = p.ax + p.ux * t - x, qz = p.az + p.uz * t - z, d = Math.hypot(qx, qz);
      if (d < CLEAR) return false;
      near.push([qx, qz, d]);
      if (d < d1) { d1 = d; vx = qx; vz = qz; }
    }
    for (const [qx, qz, d] of near) if (qx * vx + qz * vz < 0 && d + d1 < PAVED + 0.4) return false;
    return true;
  };
  /** where a span (plan, from a to b) crosses a piece of track: [piece, fraction along the span, cos of the angle] */
  const crossings = (ax: number, az: number, bx: number, bz: number) => {
    const out: [number, number, number][] = [];
    const seen = new Set<number>();
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 5));
    for (let q = 0; q <= steps; q++) for (const n of piecesAt(ax + ((bx - ax) * q) / steps, az + ((bz - az) * q) / steps)) {
      if (seen.has(n)) continue;
      seen.add(n);
      const p = pieces[n], ex = bx - ax, ez = bz - az, fx = p.bx - p.ax, fz = p.bz - p.az, den = ex * fz - ez * fx;
      if (Math.abs(den) < 1e-9) continue;
      const wx = p.ax - ax, wz = p.az - az, s = (wx * fz - wz * fx) / den, t = (wx * ez - wz * ex) / den;
      if (s > 1e-4 && s < 1 - 1e-4 && t >= 0 && t <= 1) out.push([n, s, Math.abs(ex * fx + ez * fz) / (Math.hypot(ex, ez) * p.len)]);
    }
    return out;
  };
  // ---- the spans hung so far (plan), hashed (10 m cells), so that no two cross
  const spans: number[] = [];
  const spanCells = new Map<number, number[]>();
  const spanCrosses = (ax: number, az: number, bx: number, bz: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 5));
    const seen = new Set<number>();
    for (let q = 0; q <= steps; q++) for (const s of spanCells.get(ck(Math.floor((ax + ((bx - ax) * q) / steps) / 10), Math.floor((az + ((bz - az) * q) / steps) / 10))) ?? []) {
      if (seen.has(s)) continue;
      seen.add(s);
      const cx = spans[s], cz = spans[s + 1], dx = spans[s + 2], dz = spans[s + 3];
      // (two spans from one pole, or to one point of a wire, meet there and do not cross)
      if (Math.hypot(cx - ax, cz - az) < 0.3 || Math.hypot(dx - bx, dz - bz) < 0.3) continue;
      const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
      const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
    return false;
  };
  const addSpan = (ax: number, az: number, bx: number, bz: number) => {
    const s = spans.length;
    spans.push(ax, az, bx, bz);
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 5));
    const seen = new Set<number>();
    for (let q = 0; q <= steps; q++) {
      const c = ck(Math.floor((ax + ((bx - ax) * q) / steps) / 10), Math.floor((az + ((bz - az) * q) / steps) / 10));
      if (seen.has(c)) continue;
      seen.add(c);
      let l = spanCells.get(c);
      if (!l) spanCells.set(c, (l = []));
      l.push(s);
    }
  };
  // ---- what holds each line's wire: positions along it (m)
  const held: number[][] = lines.map(() => []);
  const holdAt = (n: number, x: number, z: number) => { const p = pieces[n]; held[p.line].push(p.along + Math.max(0, Math.min(p.len, (x - p.ax) * p.ux + (z - p.az) * p.uz))); };
  /** a span hung: from its head (pole or facade) to the contact wire at (px, pz), droppers to the wires it crosses */
  /** a span hung: from its head (pole or facade) to the contact wire at (px, pz), droppers to the wires it crosses.
   *  It hangs as a sagging wire does, a curve sampled every 3 m or so, its sag a fortieth of its length (a few
   *  centimetres on a short span, 30 cm on a cross-span over two tracks). Returns its height `at` a share of the way
   *  from the head */
  const hang = (hx: number, hy: number, hz: number, px: number, pz: number, over: [number, number, number][], own: number) => {
    // (no deeper than a quarter of its fall from the head, so that it never dips below the wire it holds)
    const ey = WIRE + 0.05, L = Math.hypot(px - hx, pz - hz), sag = Math.min((hy - ey) / 4, Math.max(0.08, L / 40));
    const yAt = (t: number) => hy + (ey - hy) * t - 4 * sag * t * (1 - t);
    const n = Math.max(2, Math.ceil(L / 3));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      seg.push(hx + (px - hx) * t0, yAt(t0), hz + (pz - hz) * t0, hx + (px - hx) * t1, yAt(t1), hz + (pz - hz) * t1);
    }
    for (const [nn, t] of over) {
      // (the span's height where it passes over that wire: a dropper down to it)
      const y = yAt(t), x = hx + (px - hx) * t, z = hz + (pz - hz) * t;
      if (y > WIRE + 0.05) { seg.push(x, y, z, x, WIRE, z); stats.droppers++; }
      holdAt(nn, x, z);
    }
    holdAt(own, px, pz);
    addSpan(hx, hz, px, pz);
    return yAt;
  };

  /**
   * A station at s metres along piece n of line li: a span on each side, from a pole (or a facade) to the contact
   * wire there. True if either side was hung.
   */
  const stationAt = (li: number, n: number, s: number) => {
    const { ax, az, ux, uz } = pieces[n];
    const px = ax + ux * s, pz = az + uz * s;
    station++;
    let hung = false;
    for (const side of [1, -1]) {
      const nx = -uz * side, nz = ux * side;
      // (a track laid beside this one on this side, within PAVED + 1: the span reaches as far past it as it would
      // past its own, and holds both, as one cross-span)
      const beside = crossings(px, pz, px + nx * (PAVED + 1), pz + nz * (PAVED + 1)).filter(([o]) => pieces[o].line !== li).reduce((m, [, f]) => Math.max(m, f * (PAVED + 1)), 0);
      const R = 14 + beside;
      // (with the houses: the first wall the span would meet at its heights, raised storeys over the pavement
      // included, and the first house standing on the ground; the pole stands in the open before both)
      let wallAt = R, groundAt = R;
      if (houses) {
        const t = houses.firstWall(px, pz, px + nx * R, pz + nz * R, WIRE, HEAD);
        if (t >= 0) wallAt = t * R;
        for (let d = 0; d < wallAt; d += 0.2) if (houses.at(px + nx * d, pz + nz * d) >= 0) { groundAt = d; break; }
      }
      const stop = Math.min(wallAt, groundAt);
      let spot: [number, number] | null = null;
      for (let d = CLEAR; d <= R - 1 && d + 0.55 < stop; d += 0.4) {
        const x = px + nx * d, z = pz + nz * d;
        if (offRoad(raster, x, z, 0.45) && offBeds(x + nx * 0.25, z + nz * 0.25)) { spot = [x + nx * 0.25, z + nz * 0.25]; break; }
      }
      // (and its shaft clear of anything overhead, up to its head)
      if (spot && houses && !houses.clear(spot[0], spot[1], 0.3, 0, HEAD + 0.2)) spot = null;
      if (!spot && houses && stop < R - 0.5) {
        // no room for a pole before the house: the span is anchored on its facade if it stands at the span's height
        const fx = px + nx * (stop - 0.05), fz = pz + nz * (stop - 0.05);
        const k = houses.at(px + nx * (stop + 0.1), pz + nz * (stop + 0.1), HEAD - 0.4, HEAD - 0.1);
        if (k < 0 || stop < 2) { stats.noSpan++; continue; }
        const over = crossings(fx, fz, px, pz);
        if (over.some(([, , cos]) => cos > 0.5)) { stats.oblique++; continue; }
        if (spanCrosses(fx, fz, px, pz)) { stats.crossing++; continue; }
        hang(fx, HEAD - 0.25, fz, px, pz, over, n);
        stats.wallAnchors++;
        hung = true;
        continue;
      }
      if (!spot || !offRoad(raster, spot[0], spot[1], 0.3)) continue;
      const shared = near(spot[0], spot[1]);
      // (the span from the pole's head down to the contact wire: clear of every wall at its height)
      const head = shared ?? spot;
      if (houses && houses.firstWall(head[0], head[1], px, pz, WIRE, HEAD) >= 0) { stats.noSpan++; continue; }
      // (near square to every other wire it passes over, and across no other span)
      const over = crossings(head[0], head[1], px, pz);
      if (over.some(([, , cos]) => cos > 0.5)) { stats.oblique++; continue; }
      if (spanCrosses(head[0], head[1], px, pz)) { stats.crossing++; continue; }
      const pole = shared ?? put(spot[0], spot[1]);
      if (!shared) poles.push([pole[0], pole[1], Math.atan2(nz, nx)]);
      const yAt = hang(pole[0], HEAD - 0.25, pole[1], px, pz, over, n);
      hung = true;
      // a lantern on this span, 0.42 of the way from the pole to the track, where the span is long enough to
      // carry it clear of both; sides alternate from station to station, and no two hang within 24 m
      const reach = Math.hypot(px - pole[0], pz - pole[1]);
      if (kit && reach > 4.5 && side === (station % 2 ? 1 : -1)) {
        const lx = pole[0] + (px - pole[0]) * 0.42, lz = pole[1] + (pz - pole[1]) * 0.42, ly = yAt(0.42);
        let free = true;
        for (let q = 0; q < lamps.length && free; q += 3) if (Math.hypot(lamps[q] - lx, lamps[q + 2] - lz) < 24) free = false;
        if (free) lamps.push(lx, ly, lz);
      }
    }
    return hung;
  };

  // ---- stations every STEP along each line, the longest lines first: their spans hold the wires of the shorter
  // lines beside them, and a line whose wire is already held near a station of its own skips it
  const lineLen = lines.map((_, li) => { const last = pieces[firstPiece[li + 1] - 1]; return firstPiece[li + 1] > firstPiece[li] ? last.along + last.len : 0; });
  const order = lines.map((_, li) => li).sort((a, b) => lineLen[b] - lineLen[a] || a - b);
  for (const li of order) {
    let carry = STEP * 0.5;
    for (let n = firstPiece[li]; n < firstPiece[li + 1]; n++) {
      const pc = pieces[n];
      for (let s = carry; s < pc.len; s += STEP) {
        const at = pc.along + s;
        if (held[li].some((h) => Math.abs(h - at) < STEP * 0.5)) { stats.sharedSpans++; continue; }
        stationAt(li, n, s);
      }
      carry = (carry - pc.len) % STEP;
      if (carry < 0) carry += STEP;
    }
  }

  // ---- the wires sampled every 2 m, and for each sample how far the nearest support lies each way along the wires
  // (on through the joints where one line's wire runs into another's)
  type Node = { x: number; z: number; line: number; piece: number; s: number; along: number };
  const nodes: Node[] = [];
  const lineNodes: number[][] = lines.map(() => []);
  lines.forEach((_, li) => {
    for (let n = firstPiece[li]; n < firstPiece[li + 1]; n++) {
      const pc = pieces[n], m = Math.max(1, Math.ceil(pc.len / 2));
      for (let k = n === firstPiece[li] ? 0 : 1; k <= m; k++) { lineNodes[li].push(nodes.length); nodes.push({ x: pc.ax + (pc.bx - pc.ax) * (k / m), z: pc.az + (pc.bz - pc.az) * (k / m), line: li, piece: n, s: (pc.len * k) / m, along: pc.along + (pc.len * k) / m }); }
    }
  });
  const joints = new Map<string, number[]>();
  const jk = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
  lineNodes.forEach((ns) => { if (ns.length < 2) return; for (const e of [ns[0], ns[ns.length - 1]]) { const k = jk(nodes[e].x, nodes[e].z); let l = joints.get(k); if (!l) joints.set(k, (l = [])); l.push(e); } });
  const isFirst = (v: number) => lineNodes[nodes[v].line][0] === v;
  /** up: metres to the nearest support toward a line's last sample, down: toward its first. On past a line's end the
   *  wire runs on along whichever line meets it there, away from the joint */
  const distances = () => {
    const N = nodes.length, up = new Float64Array(N).fill(Infinity), down = new Float64Array(N).fill(Infinity);
    lineNodes.forEach((ns, li) => {
      for (const h of held[li]) {
        // (a support sits on the sample nearest it)
        let lo = 0, hi = ns.length - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (nodes[ns[mid]].along < h) lo = mid; else hi = mid; }
        const v = Math.abs(nodes[ns[lo]].along - h) <= Math.abs(nodes[ns[hi]].along - h) ? ns[lo] : ns[hi];
        up[v] = down[v] = 0;
      }
    });
    // (each line walked both ways, then again only where a joint brought a nearer support onto one of its ends)
    const walk = (ns: number[]) => {
      let changed = false;
      for (let k = ns.length - 2; k >= 0; k--) { const v = ns[k], w = ns[k + 1], c = up[w] + (nodes[w].along - nodes[v].along); if (c < up[v]) { up[v] = c; changed = true; } }
      for (let k = 1; k < ns.length; k++) { const v = ns[k], w = ns[k - 1], c = down[w] + (nodes[v].along - nodes[w].along); if (c < down[v]) { down[v] = c; changed = true; } }
      return changed;
    };
    lineNodes.forEach(walk);
    const queue = lineNodes.map((_, li) => li), queued = new Uint8Array(lines.length).fill(1);
    while (queue.length) {
      const li = queue.pop()!;
      queued[li] = 0;
      const ns = lineNodes[li];
      if (ns.length < 2) continue;
      // (from this line's ends into the lines that meet them: up along one that starts there, down along one that ends)
      for (const e of [ns[0], ns[ns.length - 1]]) {
        const list = joints.get(jk(nodes[e].x, nodes[e].z));
        if (!list) continue;
        const on = isFirst(e) ? up[e] : down[e];
        for (const v of list) {
          if (v === e || nodes[v].line === li) continue;
          const better = isFirst(v) ? on < down[v] : on < up[v];
          if (!better) continue;
          if (isFirst(v)) down[v] = on; else up[v] = on;
          const lv = nodes[v].line;
          walk(lineNodes[lv]);
          if (!queued[lv]) { queued[lv] = 1; queue.push(lv); }
        }
      }
    }
    return { up, down };
  };

  // ---- a station wherever the wire still lies GAP or more from any support (at a junction the stations of the lines
  // fall where they fall, and some cannot be hung): the farthest first, a few rounds
  const GAP = 16;
  for (let round = 0; round < 4; round++) {
    const { up, down } = distances();
    const far = nodes.map((_, v) => v).filter((v) => Math.min(up[v], down[v]) >= GAP).sort((a, b) => Math.min(up[b], down[b]) - Math.min(up[a], down[a]) || a - b);
    if (!far.length) break;
    const tried: number[][] = lines.map(() => []);
    let hung = 0;
    for (const v of far) {
      const nd = nodes[v], li = nd.line;
      if (held[li].some((h) => Math.abs(h - nd.along) < GAP) || tried[li].some((t) => Math.abs(t - nd.along) < 10)) continue;
      tried[li].push(nd.along);
      if (stationAt(li, nd.piece, nd.s)) { hung++; stats.gapStations++; }
    }
    if (!hung) break;
  }

  // ---- the contact wires, kept where they are held: a sample is kept where it lies between two supports at most HOLD
  // apart along the wires, or within a metre of one. A stretch nothing holds (a track down the middle of a roadway too
  // wide for a pole on either side) has no wire: none is left floating
  {
    const { up, down } = distances();
    const keep = (v: number) => Math.min(up[v], down[v]) <= 1 || up[v] + down[v] <= HOLD;
    // (each run of kept samples on one piece of track is one straight piece of wire: a piece kept whole is the piece)
    for (const ns of lineNodes) {
      let from = -1;
      for (let k = 0; k + 1 < ns.length; k++) {
        const a = ns[k], b = ns[k + 1], kept = keep(a) && keep(b);
        if (!kept) stats.wireDropped += nodes[b].along - nodes[a].along;
        if (kept && from < 0) from = a;
        // (the run ends where the wire is dropped, and at the end of each piece of track)
        const ends = !kept || k + 2 >= ns.length || nodes[ns[k + 2]].piece !== nodes[b].piece;
        if (from >= 0 && ends) {
          const to = kept ? b : a;
          if (to !== from) seg.push(nodes[from].x, WIRE, nodes[from].z, nodes[to].x, WIRE, nodes[to].z);
          from = -1;
        }
      }
    }
    stats.wireDropped = Math.round(stats.wireDropped);
  }

  const group = new THREE.Group();
  // (built over level ground; every point of the wires hung over the ground where it is, src/city/lift.ts. The poles
  // and lanterns are lifted where they are drawn, src/render/instanceCuller.ts)
  if (lift.any) for (let i = 0; i < seg.length; i += 3) seg[i + 1] += lift.under(seg[i], seg[i + 2]);
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const wireMat = new THREE.LineBasicMaterial({ color: 0x15171a, transparent: true, opacity: 0.85 });
  // a wire is always one pixel wide on screen, so far ones are thinned by fading instead
  wireMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWireDist;').replace('#include <project_vertex>', '#include <project_vertex>\nvWireDist = -mvPosition.z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWireDist;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= clamp(38.0 / max(vWireDist, 1.0), 0.0, 1.0) * (1.0 - smoothstep(380.0, 520.0, vWireDist));');
  };
  const wires = new THREE.LineSegments(wireGeo, wireMat);
  wires.matrixAutoUpdate = false;
  wires.frustumCulled = false;
  group.add(wires);

  // the pole: a tapered steel tube on a cast base, a ball finial, in the grey-green of the city's street iron
  const parts = [
    new THREE.CylinderGeometry(0.075, 0.11, HEAD, 10).translate(0, HEAD / 2, 0),
    new THREE.CylinderGeometry(0.15, 0.19, 0.9, 10).translate(0, 0.45, 0),
    new THREE.SphereGeometry(0.1, 8, 6).translate(0, HEAD + 0.06, 0),
  ].map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; });
  const poleGeo = mergeGeometries(parts)!;
  const poleMesh = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x39423d, roughness: 0.55, metalness: 0.5 }), Math.max(1, poles.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1);
  let onRoad = 0;
  poles.forEach(([x, z], i) => {
    poleMesh.setMatrixAt(i, m4.compose(p.set(x, 0, z), q, s1));
    kit?.tall.add('tram_pole', m4.compose(p.set(x, KIT_Y, z), q, s1));
    if (raster.isRoad(x, z)) onRoad++;
  });
  poleMesh.count = poles.length;
  poleMesh.castShadow = true;
  // (with the kit the poles are drawn from its batch; this mesh then only holds where they stand)
  if (kit?.tall.has('tram_pole')) poleMesh.visible = false;
  group.add(poleMesh);
  const hung: number[] = [];
  if (kit?.tall.has('hung_lamp')) for (let i = 0; i < lamps.length; i += 3) { kit.tall.add('hung_lamp', m4.compose(p.set(lamps[i], lamps[i + 1], lamps[i + 2]), q, s1)); hung.push(lamps[i], lamps[i + 2]); }
  return { group, poles: poleMesh, wires, lamps: hung, stats: { poles: poles.length, wireSegments: seg.length / 6, onRoad, lamps: hung.length / 2, ...stats } };
}
