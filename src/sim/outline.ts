// The outlines of the bodies as they are drawn, for keeping them out of each other: a car is the rectangle of
// CAR.length x CAR.width round its centre (the drawn models are 3.7 to 4.5 m long and 1.6 to 1.75 m wide without their
// mirrors); a tram's eight bodies (src/sim/trams.ts) each a 4.4 m piece of its width. The collision bodies the
// sensors and the network's crash test use are two circles a car (src/sim/obstacles.ts); their ends are rounder than
// a car's corners, which they leave about 0.4 m proud: two cars that keep their circles apart can still be drawn
// corner in corner, so traffic keeps its outlines apart (tools/audit/overlaps-traffic.ts counts what is drawn).
import { CAR } from './vehicle';

/** bodies with ids from here on are trams (src/sim/trams.ts); from PARKED_IDS (8,000,000) to here, parked cars */
const TRAM_IDS = 16_000_000;
/** a tram's width: Milan's trams are 2.4 m wide. (The drawn model, public/models/tram.glb, is wider, its sides 1.3 to
 *  1.35 m from the centre line. The map lays a car lane 2.2 m from an oncoming track's centre, Streets.markTramLanes:
 *  kept apart at the model's width, trams and the cars in those lanes waited for each other, and knots of trams and
 *  cars stood for minutes, the network's car behind them. At 2.4 m a car passes 0.075 m clear, and is drawn 0.05 m
 *  inside the model's flank.) */
export const TRAM_WIDTH = 2.4;
/** the length of the piece of a tram one of its eight bodies stands for (they lie 4.4 m apart along it) */
export const TRAM_PIECE = 4.4;

export const outlineLength = (id: number) => (id >= TRAM_IDS ? TRAM_PIECE : CAR.length);
export const outlineWidth = (id: number) => (id >= TRAM_IDS ? TRAM_WIDTH : CAR.width);

/** a body as the outline tests see it: a tram's body carries the module it lies in (trams.ts), whose rigid outline is
 *  what is drawn (on a curve a 9.2 m module stands up to 0.7 m off the track at its middle and ends) */
export interface OutlineBody { x: number; y: number; h: number; id: number; module?: { x: number; y: number; h: number }; moduleLen?: number }

/**
 * How far two oriented rectangles overlap: the least push along any of their four axes that parts them (m), or 0
 * when they don't overlap. `pad` widens both (a margin each side).
 */
export function overlapDepth(ax: number, ay: number, ah: number, al: number, aw: number, bx: number, by: number, bh: number, bl: number, bw: number, pad = 0) {
  const ca = Math.cos(ah), sa = Math.sin(ah), cb = Math.cos(bh), sb = Math.sin(bh);
  const dx = bx - ax, dy = by - ay;
  const hal = al / 2 + pad, haw = aw / 2 + pad, hbl = bl / 2 + pad, hbw = bw / 2 + pad;
  // the four axes: a's length and width, b's length and width
  const cc = ca * cb + sa * sb, cs = -ca * sb + sa * cb; // cos and sin of (b - a), as seen from a
  const acc = Math.abs(cc), acs = Math.abs(cs);
  let best = Infinity;
  // along a's length: b spans hbl*|cos| + hbw*|sin|
  let o = hal + hbl * acc + hbw * acs - Math.abs(dx * ca + dy * sa);
  if (o <= 0) return 0; if (o < best) best = o;
  o = haw + hbl * acs + hbw * acc - Math.abs(-dx * sa + dy * ca);
  if (o <= 0) return 0; if (o < best) best = o;
  // along b's length and width: a spans hal*|cos| + haw*|sin|
  o = hbl + hal * acc + haw * acs - Math.abs(dx * cb + dy * sb);
  if (o <= 0) return 0; if (o < best) best = o;
  o = hbw + hal * acs + haw * acc - Math.abs(-dx * sb + dy * cb);
  if (o <= 0) return 0; if (o < best) best = o;
  return best;
}

/** How far a car's outline at (x, y, h) overlaps the body b's (0: apart). */
export function carOverlap(x: number, y: number, h: number, b: OutlineBody, pad = 0) {
  const m = b.module;
  if (m) return overlapDepth(x, y, h, CAR.length, CAR.width, m.x, m.y, m.h, b.moduleLen!, TRAM_WIDTH, pad);
  return overlapDepth(x, y, h, CAR.length, CAR.width, b.x, b.y, b.h, outlineLength(b.id), outlineWidth(b.id), pad);
}
