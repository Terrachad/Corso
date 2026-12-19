import * as THREE from 'three';
import { lift } from '../../city/lift';

/** how far each painted sheet reaches from the map's centre (m), and how far the ground does */
const NEAR_HALF = 5120, WIDE_HALF = 12288, REACH = 29000;

/**
 * The lite tier's ground past the map (phones, weak cards): greater Milan's painted sheets alone
 * (tools/world/bake-outskirts.py) on one ring of ground from the map's sides to the edge of sight, lit as the
 * rest of the scene is and taken by the scene's own fog with distance. Two reads a pixel, half-size sheets
 * (about 27 MB on the card), no heights, no houses, no lamps: the map's streets run on past its sides and the
 * far ground goes into the haze, at a cost a mid-range phone carries. Under a camera near the ground it is bare
 * earth for a few hundred metres round, as the full ground is (./farCity.ts).
 */
export class FarGroundLite {
  mesh: THREE.Mesh;

  constructor(scene: THREE.Scene, [x0, z0, x1, z1]: [number, number, number, number]) {
    const N = 48, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const pos: number[] = [], idx: number[] = [];
    for (const [x, z] of [[x1, z1], [x0, z1], [x0, z0], [x1, z0]]) pos.push(x, 0, z);
    for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; pos.push(mx + Math.cos(a) * REACH, 0, mz + Math.sin(a) * REACH); }
    // (each stretch of the rim to the map's corner in its quarter; at a quarter's end, the map's side as well)
    const up = (a: number, b: number, c: number) => {
      const cr = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[c * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]);
      if (cr > 0) idx.push(a, b, c); else idx.push(a, c, b);
    };
    const per = N / 4;
    for (let k = 0; k < N; k++) {
      const q = Math.floor(k / per), j = (k + 1) % N;
      up(4 + k, 4 + j, q);
      if ((k + 1) % per === 0) up(4 + j, q, (q + 1) % 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);
    const near = { value: null as THREE.Texture | null }, wide = { value: null as THREE.Texture | null }, on = { value: 0 };
    const loader = new THREE.TextureLoader();
    let came = 0;
    const sheet = (file: string, slot: { value: THREE.Texture | null }) => loader.load(new URL(`textures/v2/outskirts/${file}`, document.baseURI).href, (t) => {
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.anisotropy = 4;
      slot.value = t;
      if (++came === 2) on.value = 1;
    });
    sheet('milano-near-2k.webp', near);
    sheet('milano-far-1k.webp', wide);
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uLiteNear = near; sh.uniforms.uLiteWide = wide; sh.uniforms.uLiteOn = on;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLiteW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLiteW = position.xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLiteW; uniform sampler2D uLiteNear; uniform sampler2D uLiteWide; uniform float uLiteOn;')
        .replace('#include <color_fragment>', /* glsl */ `
          {
            vec2 p = vLiteW;
            float m = max(abs(p.x), abs(p.y));
            // (past the wide sheet, and until the sheets have come: the plain's mean tone)
            vec3 c = vec3(0.15, 0.15, 0.075);
            if (uLiteOn > 0.5) {
              vec3 w = texture2D(uLiteWide, p / ${(2 * WIDE_HALF).toFixed(1)} + 0.5).rgb, n = texture2D(uLiteNear, p / ${(2 * NEAR_HALF).toFixed(1)} + 0.5).rgb;
              c = mix(c, mix(w, n, 1.0 - smoothstep(${(NEAR_HALF - 700).toFixed(1)}, ${(NEAR_HALF - 60).toFixed(1)}, m)), 1.0 - smoothstep(${(WIDE_HALF - 2200).toFixed(1)}, ${(WIDE_HALF - 150).toFixed(1)}, m));
            }
            float low = (1.0 - smoothstep(25.0, 130.0, cameraPosition.y)) * (1.0 - smoothstep(160.0, 420.0, distance(p, cameraPosition.xz)));
            c = mix(c, vec3(0.125, 0.108, 0.086) * clamp(0.72 + 2.0 * dot(c, vec3(0.3, 0.5, 0.2)), 0.86, 1.1), low);
            // (the lite tier's city is lit brighter than the full one: the paint is brought up to it)
            diffuseColor.rgb = c * 1.8;
          }`);
    };
    const mesh = this.mesh = new THREE.Mesh(geo, m);
    mesh.name = 'far ground (lite)';
    mesh.frustumCulled = false;
    // (past the map the ground is the plane the city's own ground comes to, src/sim/ground.ts: the far ground sheared onto it)
    const G = lift.ground; mesh.matrix.set(1, 0, 0, 0, G.tiltX, 1, G.tiltZ, G.edge, 0, 0, 1, 0, 0, 0, 0, 1);
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 0.9;
    scene.add(mesh);
  }
}
