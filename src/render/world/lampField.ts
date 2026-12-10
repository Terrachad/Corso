import * as THREE from 'three';

/**
 * The street lamps' light, as one picture of the whole map seen from above (?v=next): how much lamp light falls
 * on the ground at each place, the sum of every lamp's pool. The air pass reads it with the depth it already has
 * (../sky.ts), so stone, tarmac, cars and the lower storeys of the house fronts are lit in the pass that is drawn
 * anyway, and the pools' own draw is gone.
 */
export const LAMP_FIELD = {
  /** the picture (one channel, the square root of the light, so the dim skirts of a pool keep their steps) */
  texture: null as THREE.DataTexture | null,
  /** the map's corner (x, z) and one over its width and depth (m) */
  box: new THREE.Vector4(0, 0, 1, 1),
  /** the air pass draws the lamps' light (the desktop tier of ?v=next); otherwise the pools are drawn as they were */
  inAir: false,
  /** the followed car's headlamps, for the air pass: x, z, its heading (radians, x toward z), 1 while they are on */
  hero: new THREE.Vector4(0, 0, 0, 0),
};

/** metres a texel, the height of a lamp's head over the ground, and how far a pool is laid out */
const TEXEL = 2, HEAD = 8.5, REACH = 30;

/** Lays every lamp's pool into the picture. `xz`: the lamps' heads, x and z in turn. */
export function bakeLampField(xz: ArrayLike<number>) {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i < xz.length; i += 2) { x0 = Math.min(x0, xz[i]); x1 = Math.max(x1, xz[i]); z0 = Math.min(z0, xz[i + 1]); z1 = Math.max(z1, xz[i + 1]); }
  if (x0 > x1) return;
  x0 -= REACH + TEXEL * 2; z0 -= REACH + TEXEL * 2; x1 += REACH + TEXEL * 2; z1 += REACH + TEXEL * 2;
  const texel = Math.max(TEXEL, (x1 - x0) / 4096, (z1 - z0) / 4096);
  const w = Math.ceil((x1 - x0) / texel), h = Math.ceil((z1 - z0) / texel);
  const sum = new Float32Array(w * h), r = Math.ceil(REACH / texel);
  for (let i = 0; i < xz.length; i += 2) {
    const cx = (xz[i] - x0) / texel - 0.5, cz = (xz[i + 1] - z0) / texel - 0.5;
    const ix = Math.round(cx), iz = Math.round(cz);
    for (let j = Math.max(0, iz - r); j <= Math.min(h - 1, iz + r); j++) for (let k = Math.max(0, ix - r); k <= Math.min(w - 1, ix + r); k++) {
      const d2 = ((k - cx) ** 2 + (j - cz) ** 2) * texel * texel;
      if (d2 > REACH * REACH) continue;
      // (a point of light over a plane: the cube of the cosine; let go smoothly at the pool's edge)
      const e = (1 + d2 / (HEAD * HEAD)) ** -1.5, edge = 1 - d2 / (REACH * REACH);
      sum[j * w + k] += e * edge * edge;
    }
  }
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.sqrt(Math.min(sum[i], 1)) * 255);
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  LAMP_FIELD.texture?.dispose();
  LAMP_FIELD.texture = t;
  LAMP_FIELD.box.set(x0, z0, 1 / (w * texel), 1 / (h * texel));
}
