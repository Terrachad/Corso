// Where street furniture stands relative to the junction it guards. Pure geometry, shared by the
// renderer (signal poles, signs) and the geometry worker (stop lines).
import type { Streets } from '../sim/streets';

/** Where a signal or sign stands: the kerb on the right of traffic approaching a junction. */
export interface Placement { x: number; z: number; dx: number; dz: number; node: number; w: number }

/** Undirected neighbour lists (one-way streets included both ways). */
export function undirected(st: Streets) {
  const nb: number[][] = Array.from({ length: st.count }, () => []);
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i];
    if (a === b) continue;
    if (!nb[a].includes(b)) nb[a].push(b);
    if (!nb[b].includes(a)) nb[b].push(a);
  }
  return nb;
}

/** For a furniture node, the approach directions it governs (toward the nearest junction). */
export function approaches(st: Streets, nb: number[][], n: number): Placement[] {
  const out: Placement[] = [];
  const width = (a: number, b: number) => { const r = st.roadBetween(a, b); return r >= 0 ? st.roadWidth[r] : 6; };
  if (nb[n].length >= 3) {
    // on the junction node itself: one per street, set back to the kerb line
    for (const m of nb[n]) {
      const dx = st.x[n] - st.x[m], dz = st.y[n] - st.y[m], l = Math.hypot(dx, dz) || 1;
      const back = Math.min(6.5, l * 0.6);
      out.push(place(st.x[n] - (dx / l) * back, st.y[n] - (dz / l) * back, dx / l, dz / l, width(m, n), n));
    }
    return out;
  }
  // otherwise walk to the junction within a few hops and face traffic heading into it
  const seen = new Set([n]);
  let frontier: [number, number][] = nb[n].map((m) => [m, m]); // [node, first step]
  for (const [m] of frontier) seen.add(m);
  for (let hop = 0; hop < 5 && frontier.length; hop++) {
    const next: [number, number][] = [];
    for (const [v, first] of frontier) {
      if (Math.hypot(st.x[v] - st.x[n], st.y[v] - st.y[n]) > 40) continue;
      if (nb[v].length >= 3) {
        const dx = st.x[first] - st.x[n], dz = st.y[first] - st.y[n], l = Math.hypot(dx, dz) || 1;
        out.push(place(st.x[n], st.y[n], dx / l, dz / l, width(n, first), n));
        return out;
      }
      for (const w of nb[v]) if (!seen.has(w)) { seen.add(w); next.push([w, first]); }
    }
    frontier = next;
  }
  return out;
}

function place(x: number, z: number, dx: number, dz: number, w: number, node: number): Placement {
  // right of travel with y south is (-dz, dx)
  const off = w / 2 + 0.7;
  return { x: x - dz * off, z: z + dx * off, dx, dz, node, w };
}

