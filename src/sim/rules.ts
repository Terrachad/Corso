// Right of way at junctions (research/driving/plan/world-rules-build.md): who goes first when two ways through a
// junction meet. Shared by traffic (who gives way to whom), the network's car (a break of the rules is priced) and
// its sat-nav input "give way ahead".
//
// 1. Signals: the lights separate the crossing flows; of the rest, a car turning left gives way to oncoming traffic.
// 2. A stop or give-way sign on one approach and not the other: the signed one gives way.
// 3. No signs, different road classes: the minor road gives way.
// 4. Same class, no signs: a car turning left gives way to oncoming traffic, otherwise the car from the right goes.
// 5. Otherwise (rings, merges, the same way): no rule here (traffic decides by who arrives first, as before).
import type { Route } from './route';
import type { Streets } from './streets';
import type { Signals } from './signals';
import { hyp } from './fmath';

const ENV = (globalThis as any).process?.env ?? {};
/** RULES=0: the world of tag world-v1 (no right of way, traffic always gives way to the network's car) */
export const RULES = ENV.RULES !== '0';

/** a turn sharper than this (rad, about 35 degrees) to the left is a left turn */
const LEFT = -0.6;

export interface Way { j: number; m: number; o: number; inX: number; inY: number; outX: number; outY: number; turn: number }

/** A route's way through its node k (0 < k < last): the node before and after, and its heading in and out over 10 m. */
export function wayAt(r: Route, k: number, out: Way): boolean {
  if (k <= 0 || k >= r.nodes.length - 1) return false;
  const sj = r.s[r.nodeSample[k]];
  const a = r.sampleAt(Math.max(0, sj - 10)), b = r.nodeSample[k], c = r.sampleAt(Math.min(r.length, sj + 10));
  let ix = r.x[b] - r.x[a], iy = r.y[b] - r.y[a], ox = r.x[c] - r.x[b], oy = r.y[c] - r.y[b];
  const li = hyp(ix, iy), lo = hyp(ox, oy);
  if (li < 0.5 || lo < 0.5) return false;
  ix /= li; iy /= li; ox /= lo; oy /= lo;
  out.j = r.nodes[k]; out.m = r.nodes[k - 1]; out.o = r.nodes[k + 1];
  out.inX = ix; out.inY = iy; out.outX = ox; out.outY = oy;
  // + right, - left (y south)
  out.turn = Math.atan2(ix * oy - iy * ox, ix * ox + iy * oy);
  return true;
}

const signed = (sig: Signals, m: number, j: number) => sig.stopApproaches.has(`${m}>${j}`) || sig.giveWayKeys.has(`${m}>${j}`);

/**
 * Who goes first of A and B, meeting at a junction both pass through: +1 A, -1 B, 0 no rule. A and B may be at two
 * nodes of the same lights (a big signalled junction); signs and the rule of the right need the same node.
 */
export function priority(st: Streets, sig: Signals, A: Way, B: Way): number {
  if (st.isRing(A.j, A.o) || st.isRing(A.m, A.j) || st.isRing(B.j, B.o) || st.isRing(B.m, B.j)) return 0;
  const dIn = A.inX * B.inX + A.inY * B.inY;
  if (dIn > 0.7) return 0; // the same way: a queue or a merge
  const leftA = A.turn < LEFT, leftB = B.turn < LEFT;
  if (dIn < -0.7) {
    // oncoming: the one turning left gives way
    if (leftA && !leftB) return -1;
    if (leftB && !leftA) return 1;
    return 0;
  }
  const lit = sig.junctionCtrl.has(A.j) || sig.junctionCtrl.has(B.j);
  if (lit || A.j !== B.j) return 0; // the lights decide crossing flows
  const sA = signed(sig, A.m, A.j), sB = signed(sig, B.m, B.j);
  if (sA !== sB) return sA ? -1 : 1;
  const ra = st.roadBetween(A.m, A.j), rb = st.roadBetween(B.m, B.j);
  const ca = ra >= 0 ? st.roadClass[ra] : 4, cb = rb >= 0 ? st.roadClass[rb] : 4;
  if (!sA && ca !== cb) return ca < cb ? 1 : -1;
  // the same class (or both signed): the one coming from the other's right goes first
  // (B comes from A's right when the way back to where B came from points to A's right: right normal (-y, x))
  if (-B.inX * -A.inY + -B.inY * A.inX > 0.3) return -1;
  if (-A.inX * -B.inY + -A.inY * B.inX > 0.3) return 1;
  return 0;
}

/** incoming neighbours of each node (lazily, per Streets) */
const incoming = new WeakMap<Streets, number[][]>();
function inOf(st: Streets) {
  let l = incoming.get(st);
  if (!l) {
    l = Array.from({ length: st.count }, () => []);
    for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) l[st.adj[e]].push(a);
    incoming.set(st, l);
  }
  return l;
}

const tmpW: Way = { j: 0, m: 0, o: 0, inX: 0, inY: 0, outX: 0, outY: 0, turn: 0 };
const otherW: Way = { j: 0, m: 0, o: 0, inX: 0, inY: 0, outX: 0, outY: 0, turn: 0 };
const yieldCache = new WeakMap<Route, Uint8Array>();

/**
 * Per route node: 1 where a car on this route must give way to some other way into the junction (the sat-nav knows the
 * signs and the road classes): rules 1-4 against every other street coming in, that one going straight on.
 */
export function mustGiveWay(st: Streets, sig: Signals, r: Route): Uint8Array {
  let y = yieldCache.get(r);
  if (y) return y;
  y = new Uint8Array(r.nodes.length);
  const ins = inOf(st);
  for (let k = 1; k + 1 < r.nodes.length; k++) {
    if (!wayAt(r, k, tmpW) || sig.degree[tmpW.j] < 3) continue;
    const j = tmpW.j;
    for (const u of ins[j]) {
      if (u === tmpW.m) continue;
      let ix = st.x[j] - st.x[u], iy = st.y[j] - st.y[u];
      const l = hyp(ix, iy);
      if (l < 0.5) continue;
      ix /= l; iy /= l;
      otherW.j = j; otherW.m = u; otherW.o = -1; otherW.inX = ix; otherW.inY = iy; otherW.outX = ix; otherW.outY = iy; otherW.turn = 0;
      // (no ring test for the other way: its exit is unknown)
      if (st.isRing(u, j) && !st.isRing(tmpW.m, j)) { y[k] = 1; break; } // entering a ring: ring traffic goes first
      if (priority(st, sig, tmpW, otherW) < 0) { y[k] = 1; break; }
    }
  }
  yieldCache.set(r, y);
  return y;
}
