import * as THREE from 'three';

// One wind for every tree in the city: the grown trees (planeTrees.ts), their impostors and the leaf-card trees
// (cardTrees.ts) all read the same uniform and the same gusts, so a tree that changes its level of detail keeps
// leaning the same way at the same moment.

/** x, z: the direction the wind blows toward (unit); y: its strength (1 = a fresh breeze) */
export const WIND = { value: new THREE.Vector3(0.8, 0.6, 0.6) };

/**
 * GLSL, after `uniform float uTime; uniform vec3 uWind;`:
 *  - windGust(at): how strong the wind is at a place on the ground (world x, z), about 0.6 to 1.7 times uWind.y.
 *    Fronts of stronger air about 170 m apart roll downwind at some 5 m/s, bent a little across it, and swell and
 *    ease over a couple of minutes: a gust is seen going down an avenue, tree after tree.
 *  - windDir(m): the wind's direction in the tree's own frame (its matrix, instance included), so that an offset
 *    added before the matrix moves the crown along the wind in the world whatever the tree's turn and scale.
 */
export const WIND_GLSL = /* glsl */ `
  float windGust(vec2 at) {
    float along = dot(at, uWind.xz), across = dot(at, vec2(-uWind.z, uWind.x));
    float front = 0.5 + 0.5 * sin(along * 0.037 + sin(across * 0.011) * 1.4 - uTime * 0.19);
    float swell = 0.5 + 0.5 * sin(uTime * 0.047 + along * 0.0021);
    return 0.62 + front * front * (0.55 + 0.5 * swell);
  }
  vec2 windDir(mat4 m) {
    vec2 ax = m[0].xz, az = m[2].xz;
    return vec2(dot(uWind.xz, ax) / max(dot(ax, ax), 1e-6), dot(uWind.xz, az) / max(dot(az, az), 1e-6));
  }`;
