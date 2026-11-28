// Tram track spacing. On most double-track streets OpenStreetMap draws the two tracks about 3 m apart, as Milan lays
// them, but in places (about 4 km of track) the mappers drew them 1.5-2.7 m apart. A tram is 2.4 m wide, so two
// trams there overlap as they pass, and a car between such tracks is in the way of both: trams stood face to face
// and cars waited on trams that waited on them. Here every stretch where two tracks run alongside each other closer
// than GAP is eased apart, each track by half the shortfall, fading out where tracks join at a switch.

/** centre-line spacing of two tracks side by side (Milan: about 3 m) */
const GAP = 3.0;

/**
 * Polylines (flat x, y in metres) with parallel tracks eased apart to GAP. Returns new arrays; lines with nothing
 * alongside come back unchanged.
 */
export function spaceTracks(lines: number[][], gap = GAP): number[][] {
  const out = spaceApart(lines, gap);
  // ends that joined (within 2.5 m, as Trams links them) still join: each moves to the middle of the moved ends
  // (eased apart separately, the ends of two pieces of one track at (-117,975) ended up too far apart to link)
  const ends: { li: number; k: number; x: number; y: number }[] = [];
  lines.forEach((p, li) => { if (p.length >= 4) { ends.push({ li, k: 0, x: p[0], y: p[1] }, { li, k: out[li].length - 2, x: p[p.length - 2], y: p[p.length - 1] }); } });
  const done = new Uint8Array(ends.length);
  for (let i = 0; i < ends.length; i++) {
    if (done[i]) continue;
    const group = [i];
    for (let j = i + 1; j < ends.length; j++) if (!done[j] && Math.hypot(ends[j].x - ends[i].x, ends[j].y - ends[i].y) < 2.5) group.push(j);
    if (group.length < 2) continue;
    let mx = 0, my = 0;
    for (const g of group) { const e = ends[g]; mx += out[e.li][e.k]; my += out[e.li][e.k + 1]; done[g] = 1; }
    mx /= group.length; my /= group.length;
    for (const g of group) { const e = ends[g]; out[e.li][e.k] = mx; out[e.li][e.k + 1] = my; }
  }
  return out;
}

/**
 * Bridges short gaps in the track: an end that joins nothing, lined up across a gap of under 12 m with another such
 * end facing it, is extended to it. The map build drops service tracks, and where a crossing of two lines was mapped
 * as such a piece both lines stopped short of it; trams stood at the cut for 30 s each, the next queued behind, and
 * the cars behind them (Via Senato).
 */
export function bridgeGaps(lines: number[][], maxGap = 12): number[][] {
  const out = lines.map((p) => p.slice());
  type E = { li: number; atEnd: boolean; x: number; y: number; ux: number; uy: number };
  const ends: E[] = [];
  out.forEach((p, li) => {
    const n = p.length / 2;
    if (n < 2) return;
    for (const atEnd of [false, true]) {
      const k = atEnd ? n - 1 : 0, q = atEnd ? n - 2 : 1;
      const x = p[k * 2], y = p[k * 2 + 1], dx = x - p[q * 2], dy = y - p[q * 2 + 1], l = Math.hypot(dx, dy) || 1;
      ends.push({ li, atEnd, x, y, ux: dx / l, uy: dy / l });
    }
  });
  const joined = (e: E) => ends.some((o) => o !== e && Math.hypot(o.x - e.x, o.y - e.y) < 2.5);
  const loose = ends.filter((e) => !joined(e));
  const pairs: [E, E, number][] = [];
  for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
    const a = loose[i], b = loose[j];
    if (a.li === b.li) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d < 2.5 || d > maxGap) continue;
    // a points at b, b points back at a, and the two run on in line
    if ((dx * a.ux + dy * a.uy) / d < 0.85 || (-dx * b.ux - dy * b.uy) / d < 0.85 || a.ux * b.ux + a.uy * b.uy > -0.85) continue;
    pairs.push([a, b, d]);
  }
  pairs.sort((p, q) => p[2] - q[2]);
  const used = new Set<E>();
  for (const [a, b] of pairs) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a); used.add(b);
    const p = out[a.li];
    if (a.atEnd) p.push(b.x, b.y); else p.unshift(b.x, b.y);
  }
  return out;
}

function spaceApart(lines: number[][], gap: number): number[][] {
  // 1) densify to <= 4 m, so a long straight piece can bend away from a neighbour along its whole length
  const dense = lines.map((p) => {
    const out: number[] = [];
    for (let k = 0; k + 1 < p.length; k += 2) {
      out.push(p[k], p[k + 1]);
      if (k + 3 >= p.length) break;
      const ax = p[k], ay = p[k + 1], bx = p[k + 2], by = p[k + 3], l = Math.hypot(bx - ax, by - ay);
      const n = Math.ceil(l / 4);
      for (let j = 1; j < n; j++) out.push(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n);
    }
    return out;
  });
  // 2) segments in an 8 m grid
  const CELL = 8;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cy: number) => (cx + 5000) * 10000 + (cy + 5000);
  dense.forEach((p, li) => {
    for (let k = 0; k + 3 < p.length; k += 2) {
      const cx = Math.floor((p[k] + p[k + 2]) / 2 / CELL), cy = Math.floor((p[k + 1] + p[k + 3]) / 2 / CELL);
      const kk = key(cx, cy);
      let list = grid.get(kk);
      if (!list) grid.set(kk, (list = []));
      list.push(li, k);
    }
  });
  // 3) the push on every point, measured on the drawn geometry (so both tracks of a pair move alike)
  const push = dense.map((p) => new Float64Array(p.length));
  let moved = false;
  dense.forEach((p, li) => {
    const n = p.length / 2;
    // short pieces (switches, connectors in a junction) stay as drawn: moved, some came to lie on another track and
    // were dropped as its duplicate, cutting the line there
    let len = 0;
    for (let q = 1; q < n; q++) len += Math.hypot(p[q * 2] - p[q * 2 - 2], p[q * 2 + 1] - p[q * 2 - 1]);
    if (len < 30) return;
    for (let q = 0; q < n; q++) {
      const x = p[q * 2], y = p[q * 2 + 1];
      const a = Math.max(0, q - 1), b = Math.min(n - 1, q + 1);
      let tx = p[b * 2] - p[a * 2], ty = p[b * 2 + 1] - p[a * 2 + 1];
      const tl = Math.hypot(tx, ty);
      if (tl < 1e-6) continue;
      tx /= tl; ty /= tl;
      // the nearest point of each other line running alongside
      const best = new Map<number, { d: number; fx: number; fy: number }>();
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(key(cx + dx, cy + dy));
        if (!list) continue;
        for (let i = 0; i < list.length; i += 2) {
          const lj = list[i], k = list[i + 1];
          if (lj === li) continue;
          const o = dense[lj];
          const ax = o[k], ay = o[k + 1], vx = o[k + 2] - ax, vy = o[k + 3] - ay, vl = Math.hypot(vx, vy);
          if (vl < 1e-6 || Math.abs((vx * tx + vy * ty) / vl) < 0.94) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vl * vl)));
          const fx = ax + vx * t, fy = ay + vy * t, d = Math.hypot(x - fx, y - fy);
          const cur = best.get(lj);
          if (!cur || d < cur.d) best.set(lj, { d, fx, fy });
        }
      }
      for (const { d, fx, fy } of best.values()) {
        if (d >= gap || d < 1e-3) continue;
        // fade out towards a switch, where the tracks join (no push at 0.8 m, the full push from 1.6 m)
        const ramp = Math.max(0, Math.min(1, (d - 0.8) / 0.8));
        const m = ((gap - d) / 2) * ramp;
        if (m <= 0) continue;
        push[li][q * 2] += ((x - fx) / d) * m;
        push[li][q * 2 + 1] += ((y - fy) / d) * m;
        moved = true;
      }
    }
  });
  if (!moved) return lines.map((p) => p.slice());
  // 4) smooth the pushes along each line (no kinks), apply, and drop the points that are needed no more
  return dense.map((p, li) => {
    const n = p.length / 2, P = push[li];
    const out: number[] = [];
    for (let q = 0; q < n; q++) {
      let sx = 0, sy = 0, w = 0;
      for (let o = -2; o <= 2; o++) { const i = q + o; if (i < 0 || i >= n) continue; const k = 3 - Math.abs(o); sx += P[i * 2] * k; sy += P[i * 2 + 1] * k; w += k; }
      out.push(p[q * 2] + sx / w, p[q * 2 + 1] + sy / w);
    }
    if (n < 3) return out;
    // simplify: a point within 3 cm of the line through its neighbours carries nothing
    const keep: number[] = [out[0], out[1]];
    for (let q = 1; q + 1 < n; q++) {
      const ax = keep[keep.length - 2], ay = keep[keep.length - 1], bx = out[q * 2 + 2], by = out[q * 2 + 3], x = out[q * 2], y = out[q * 2 + 1];
      const vx = bx - ax, vy = by - ay, vl = Math.hypot(vx, vy) || 1;
      if (Math.abs(-(x - ax) * vy + (y - ay) * vx) / vl > 0.03 || Math.hypot(x - ax, y - ay) > 40) keep.push(x, y);
    }
    keep.push(out[out.length - 2], out[out.length - 1]);
    return keep;
  });
}
