// The traffic the app runs with, shared by the app (main.ts) and the measuring tools (soak, incident study,
// Model card), so what is measured is what people see.
import type { World } from './world';
import { spaceTracks, bridgeGaps } from './tracks';

const TRACK_GAP = Number((globalThis as any).process?.env?.TRACK_GAP ?? 3);
const spaced = new WeakMap<object, number[][]>();

/**
 * Tram polylines (metres) from the city file's packed [n, x0, y0, ...] decimetre list, with short gaps in the track
 * bridged and tracks drawn too close together eased apart (src/sim/tracks.ts; env TRACK_BRIDGE=0 / TRACK_GAP=0 keep
 * them as drawn). The same arrays for the same list.
 */
export function tramLines(packed: ArrayLike<number>): number[][] {
  const hit = spaced.get(packed as object);
  if (hit) return hit;
  const raw = (globalThis as any).process?.env?.TRACK_BRIDGE === '0' ? rawTramLines(packed) : bridgeGaps(rawTramLines(packed));
  const lines = TRACK_GAP > 0 ? spaceTracks(raw, TRACK_GAP) : raw;
  spaced.set(packed as object, lines);
  return lines;
}

/** the polylines as the city file draws them */
export function rawTramLines(packed: ArrayLike<number>): number[][] {
  const lines: number[][] = [];
  for (let i = 0; i < packed.length; ) {
    const n = packed[i];
    const pts: number[] = [];
    for (let k = 0; k < n * 2; k++) pts.push(packed[i + 1 + k] / 10);
    lines.push(pts);
    i += 1 + n * 2;
  }
  return lines;
}

export function setupLikeApp(world: World, trams: ArrayLike<number>, phone = false, tramCount = 10, cars?: number) {
  world.traffic.setCount(Number((globalThis as any).process?.env?.CARS ?? cars ?? (phone ? 70 : 130)));
  // the area the cars live in round the network's car (m; the tools take env BUBBLE_APP). 130 cars within 420 m locked
  // whole junctions (a third of 16 test drives crawled at 2-3 km/h); over 540 m the streets near the car carry what
  // their lights let through (19.6 km/h, one drive in 16 slow), the density 80 cars had within 420 m. The phone's 70
  // cars keep 420 m, the same density.
  world.traffic.bubble = Number((globalThis as any).process?.env?.BUBBLE_APP ?? (phone ? 420 : 540));
  // trams on the real lines (the network trains with them since 2026-11-26). The tools take env TRAMS, the app
  // ?trams=N; 0 turns them off
  const n = Number((globalThis as any).process?.env?.TRAMS ?? tramCount);
  const lines = tramLines(trams);
  // one-way streets with tram tracks keep their car lane right (on the track running their way), trams or not
  world.streets.markTramEdges(lines);
  if (n > 0) world.setTrams(lines, phone ? Math.ceil(n / 2) : n);
  // parked cars along the kerbs: obstacles in the simulation, drawn by the renderer from the same layout
  world.setParking(lines);
}
