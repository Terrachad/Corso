import * as THREE from 'three';
import { lift } from '../../city/lift';

/**
 * The ground's heights (src/sim/ground.ts) as one picture of the map from above, for the shaders that read a height
 * over the street from a point's world height: the foot of a wall darkened where rain splashes it, the faces of a
 * kerb, the street lamps' light in the air pass. Built on level ground, they read `world.y - fieldH(world.xz)`.
 * One texel at every node of the ground's grid (4 m), stored as half floats, filtered by the hardware; past the
 * grid's square the edge texels run on, as the ground does (it is level there, at the edge's height).
 * Level ground: a single texel of 0, so the shaders need no second path.
 */
export const uGround = new THREE.Uniform<THREE.Texture>(flatTexture());
/** x and z of the first texel's corner, and one over the picture's size, both ways (m) */
export const uGroundBox = new THREE.Uniform(new THREE.Vector4(0, 0, 1 / 4096, 1 / 4096));

export const GROUND_GLSL = /* glsl */ `
uniform sampler2D uGround;
uniform vec4 uGroundBox;
float fieldH(vec2 xz) { return texture2D(uGround, (xz - uGroundBox.xy) * uGroundBox.zw).r; }
`;

function flatTexture() {
  const t = new THREE.DataTexture(new Uint16Array([0]), 1, 1, THREE.RedFormat, THREE.HalfFloatType);
  t.needsUpdate = true;
  return t;
}

/** Lays the map's ground into the picture (once the map is read, src/city/lift.ts). */
export function bakeGroundTex() {
  const g = lift.ground;
  if (!g.any) return;
  const n = g.n, data = new Uint16Array(n * n);
  for (let i = 0; i < n * n; i++) data[i] = THREE.DataUtils.toHalfFloat(g.h[i]);
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  uGround.value.dispose();
  uGround.value = t;
  // (texel i's middle on the node at x0 + i·step)
  const size = n * g.step;
  uGroundBox.value.set(g.x0 - g.step / 2, g.z0 - g.step / 2, 1 / size, 1 / size);
}
