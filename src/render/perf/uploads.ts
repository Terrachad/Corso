import type * as THREE from 'three';

// How much new geometry goes to the graphics card in one frame. A piece of the map (src/city/mapTiles.ts), a house
// cell coming back into reach (../cityStream.ts) and a cell of relief (../cityNext.ts DetailStream) each send their
// buffers with the frame that first draws them; two or three of them in one frame made a frame of 50 to 80 ms. Each
// asks here first, and what finds no room waits a frame. The first ask of a frame always finds room, so a piece
// larger than the budget still goes, alone in its frame.

export const UPLOADS = {
  /** bytes a frame (desktop); the load sets less on a phone or the lighter tier */
  perFrame: 6 * 1048576,
  left: 6 * 1048576,
  /** asks turned away this frame, and in all */
  waited: 0, waitedAll: 0,
  /** a new frame: the whole budget again */
  frame() { this.left = this.perFrame; this.waited = 0; },
  /** room for `bytes` this frame (taken if so); `must`: taken whatever is left (the car waits on it) */
  take(bytes: number, must = false) {
    if (must || this.left === this.perFrame || bytes <= this.left) { this.left -= bytes; return true; }
    this.waited++; this.waitedAll++;
    return false;
  },
};

/** the bytes a geometry sends: its attributes and its index */
export function geometryBytes(g: THREE.BufferGeometry) {
  let n = g.index ? (g.index.array as ArrayLike<number> & { byteLength: number }).byteLength : 0;
  for (const name in g.attributes) {
    const a = g.attributes[name] as THREE.BufferAttribute;
    n += (a.array as unknown as { byteLength: number })?.byteLength ?? 0;
  }
  return n;
}
