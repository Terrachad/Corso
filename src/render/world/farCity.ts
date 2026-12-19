import { early } from '../../loadEarly';
import * as THREE from 'three';
import type { FarCity as FarBuffers } from './farCityBuild';
import { FAR } from './farCityBuild';
import { USES_FILE } from '../../flags';

const ONE = new THREE.Vector3(1, 1, 1);
/** greater Milan's ground as paint (tools/world/bake-outskirts.py, from OpenStreetMap): how far each sheet reaches from the map's centre (m) */
const NEAR_HALF = 5120, WIDE_HALF = 12288;

/**
 * The far city: one draw for everything that stands where the detailed city is not held. The mapped buildings as
 * plain prisms beyond the stream's reach, and the ground from the map's side to the edge of sight: greater Milan
 * itself for twelve kilometres each way, its real streets, roofs, parks, railways and fields painted from
 * OpenStreetMap (two sheets, the near one with every roof's outline and height, so roofs lay shadows), and past
 * that a plain of fields and villages laid out by rule (./farCityBuild.ts). The streets of the map run on into it
 * without a break. It writes depth, so the air takes it as it takes the city. Under a camera near the ground it is
 * bare ground for a few hundred metres round, the paint's streets still darker bands on it: a car driven out of the
 * map drives on over open ground, not over roofs.
 */
export class FarCity {
  mesh: THREE.Mesh | null = null;
  /** x, z of the camera and the radius inside which the mapped prisms are not drawn (where the roofs are cut away round the car) */
  private hole = new THREE.Vector3(0, 0, 0);
  private tone = new THREE.Vector3(1, 1, 1);
  private shade = new THREE.Vector3(0.25, 0.27, 0.32);
  private night = { value: 0 };
  /** the painted ground: the near sheet, its heights, the wide sheet, and whether all three have come */
  /** the painted ground's tone against the mapped city's: its gain and how much of its colour it keeps */
  paint = new THREE.Vector2(1, 1);
  private maps = { near: { value: null as THREE.Texture | null }, high: { value: null as THREE.Texture | null }, wide: { value: null as THREE.Texture | null }, on: { value: 0 } };
  counts: FarBuffers['counts'] | null = null;
  private mat: THREE.Material;

  /**
   * A stand-in drawn as the far city will be (the same material, the same attributes and their sizes), for the
   * program warmer (src/render/perf/warm.ts) to ask for its program while the buffers are still being built: the
   * program then builds beside the rest of the load, not after it
   */
  standIn(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(12), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
    const m = new THREE.Mesh(g, this.mat);
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 0.9;
    return m;
  }

  /** `sun`: the unit vector toward the sun, as the stage keeps it (the far city's shadows are laid along it) */
  constructor(scene: THREE.Scene, bounds: [number, number, number, number], private sun: THREE.Vector3, onReady?: () => void) {
    // (the material is made now, before the buffers come: its program can be asked for on a stand-in meanwhile)
    const material = this.mat = this.material(bounds);
    const worker = new Worker(new URL('./farCity.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FarBuffers>) => {
      worker.terminate();
      const f = e.data, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(f.position, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(f.color, 4, true));
      geo.setAttribute('normal', new THREE.BufferAttribute(f.normal, 4, true));
      geo.setIndex(new THREE.BufferAttribute(f.index, 1));
      this.counts = f.counts;
      const mesh = this.mesh = new THREE.Mesh(geo, material);
      mesh.name = 'far city';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      // (after the city's own blocks: where they stand, the prisms inside them are never shaded)
      mesh.renderOrder = 0.9;
      scene.add(mesh);
      onReady?.();
    };
    worker.onerror = (e) => console.warn('far city not built', e.message);
    const ask = { url: new URL('data/milano.json', document.baseURI).href, rim: new URL('textures/v2/outskirts/milano-rim.bin', document.baseURI).href, uses: USES_FILE };
    // (the map in tiles: built from the core and the tiles once all have come, no map file of its own)
    if (early.tiles) early.tiles.then(({ core, tiles }) => worker.postMessage({ ...ask, core, tiles }, [core, ...tiles]));
    else worker.postMessage(ask);
    const loader = new THREE.TextureLoader();
    let came = 0;
    const sheet = (file: string, slot: { value: THREE.Texture | null }, colour: boolean) => loader.load(new URL(`textures/v2/outskirts/${file}`, document.baseURI).href, (t) => {
      t.flipY = false;
      t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.anisotropy = colour ? 8 : 1;
      if (!colour) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
      slot.value = t;
      if (++came === 3) this.maps.on.value = 1;
    });
    sheet('milano-near.webp', this.maps.near, true);
    sheet('milano-near-height.png', this.maps.high, false);
    sheet('milano-far.webp', this.maps.wide, true);
  }

  /**
   * What a shadow leaves of the ground's light, colour by colour: the sky's light alone over the sky's and the
   * sun's together, as the stage has them now. Deep and cool under a hard sun, pale under a closed deck, gone at night.
   */
  setShade(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, night: number) {
    const up = Math.max(this.sun.y, 0.05);
    const a = [hemi.color.r, hemi.color.g, hemi.color.b].map((c) => c * hemi.intensity), d = [sun.color.r, sun.color.g, sun.color.b].map((c) => c * sun.intensity * up);
    this.shade.set(a[0] / (a[0] + d[0]), a[1] / (a[1] + d[1]), a[2] / (a[2] + d[2])).lerp(ONE, night);
    this.night.value = night;
  }

  /** where the camera is, and how far from it the mapped prisms are left out */
  setHole(x: number, z: number, r: number) { this.hole.set(x, z, r); }

  private material(bounds: [number, number, number, number]) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFarHole = { value: this.hole };
      sh.uniforms.uFarTone = { value: this.tone };
      sh.uniforms.uFarShade = { value: this.shade };
      sh.uniforms.uFarSun = { value: this.sun };
      sh.uniforms.uFarNight = this.night;
      sh.uniforms.uFarBounds = { value: new THREE.Vector4(...bounds) };
      sh.uniforms.uFarNear = this.maps.near; sh.uniforms.uFarHigh = this.maps.high; sh.uniforms.uFarWide = this.maps.wide; sh.uniforms.uFarMap = this.maps.on; sh.uniforms.uFarPaint = { value: this.paint };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFarW; varying vec3 vFarN; uniform vec3 uFarSun;')
        // (a shadow's vertex stands at the height of the roof that casts it: it is laid on the ground along the sun,
        // four times the height at most, and drawn a little toward the eye so that it lies over the ground)
        .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          bool farShadow = color.a > 0.3 && color.a < 0.44;
          if (farShadow) { transformed.xz -= uFarSun.xz * (transformed.y / max(uFarSun.y, 0.26)); transformed.y = 0.0; }
          vFarW = transformed; vFarN = normal;`)
        .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
          if (farShadow) { mvPosition.xyz *= 0.997; gl_Position = projectionMatrix * mvPosition; }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${paint}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += farEmit * uFarNight;')
        // (a crown shades as one rounded mass, not as its few faces: their normals are leaned toward the sky)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  if (vColor.a > 0.6 && vColor.a < 0.9) normal = normalize(normal + 0.9 * (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);')
        .replace('#include <color_fragment>', /* glsl */ `
          vec3 farEmit = vec3(0.0);
          farLamp = 0.0;
          {
            float kind = vColor.a;
            vec2 toCam = vFarW.xz - uFarHole.xy;
            vec3 alb = pow(vColor.rgb, vec3(2.2));
            if (kind < 0.25) {
              // (a mapped building's prism: left out where the roofs are cut away round the car)
              if (dot(toCam, toCam) < uFarHole.z * uFarHole.z) discard;
              if (uFarNight > 0.0 && abs(vFarN.y) < 0.3) farEmit = farRooms();
            } else if (kind < 0.44) {
              // (a shadow: the ground with the sun taken off it; never over the mapped city, which has its own)
              if (vFarW.x > uFarBounds.x && vFarW.x < uFarBounds.z && vFarW.z > uFarBounds.y && vFarW.z < uFarBounds.w) discard;
              // (the same ground it lies on, by what the sky alone leaves of its light: it follows the look)
              alb = farGround(vFarW.xz) * uFarShade;
            } else if (kind < 0.6) {
              alb = farGround(vFarW.xz);
              // (under a camera near the ground the paint gives way to plain open earth for a few hundred metres
              // round, in the mist of ../edgeFog.ts: a car driven out of the map drives over ground, not over roofs)
              float low = (1.0 - smoothstep(25.0, 130.0, cameraPosition.y)) * (1.0 - smoothstep(160.0, 420.0, distance(vFarW.xz, cameraPosition.xz)));
              // (the paint's light and dark are kept: the street the car left runs on ahead as a darker band)
              if (uFarNight > 0.0 && uFarMap > 0.5) farEmit += vec3(1.0, 0.68, 0.38) * 1.3 * farLamps(vFarW.xz) * (1.0 - low);
              if (low > 0.0) { alb = mix(alb, vec3(0.125, 0.108, 0.086) * clamp(0.72 + 2.0 * dot(alb, vec3(0.3, 0.5, 0.2)), 0.86, 1.1) * (0.9 + 0.2 * farNoise(vFarW.xz / 9.0)), low); farLamp *= 1.0 - low; }
            }
            // (crowns: broken into leaf and gap)
            else if (kind < 0.9) {
              // (and, near enough to resolve them, the gaps cut out of the outline: a row is crowns, not a hedge)
              float fine = length(fwidth(vFarW.xz));
              if (farNoise(vFarW.xz / 2.6 + vFarW.y * 0.41) < 0.34 * (1.0 - smoothstep(0.5, 1.6, fine))) discard;
              alb *= 0.66 + 0.68 * farNoise(vFarW.xz / 3.2);
              // (a crown is clumps of leaves, each lit on top and dark under the next, with the dark of the crown's
              // inside between them; past where a clump is a pixel, their mean. And the olive of a dry summer held
              // to the near trees' green: from a hundred metres under a low sun the plain faces read flat yellow)
              float clump = farNoise(vFarW.xz / 1.3 + vFarW.y * 0.77 + 5.0);
              alb *= mix(0.84, 0.62 + 0.45 * smoothstep(0.2, 0.8, clump), 1.0 - smoothstep(0.35, 1.4, fine)) * vec3(0.46, 0.46, 0.9);
            } else {
              // (a house round the map: not drawn within a few hundred metres of a camera near the ground, where
              // the ground is plain earth; they thin out toward it house by house)
              float low = (1.0 - smoothstep(25.0, 130.0, cameraPosition.y)) * (1.0 - smoothstep(160.0, 420.0, distance(vFarW.xz, cameraPosition.xz)));
              if (low > 0.0 && farNoise(floor(vFarW.xz / 14.0)) < low * 1.2) discard;
              alb *= (0.88 + 0.24 * farNoise(vFarW.xz / 6.0)) * (abs(vFarN.y) < 0.3 ? 0.8 : uFarPaint.x);
              if (abs(vFarN.y) < 0.3) {
                // (a house front: rows of windows, a darker ground floor; their mean tone where they are too fine to draw)
                float u = dot(vFarW.xz, normalize(vec2(-vFarN.z, vFarN.x))), fine = fwidth(u) + fwidth(vFarW.y);
                vec2 w = abs(fract(vec2(u / 2.7, vFarW.y / 3.3 - 0.12)) - 0.5);
                float pane = (1.0 - smoothstep(0.2, 0.24, w.x)) * (1.0 - smoothstep(0.24, 0.28, w.y)) * step(3.6, vFarW.y);
                alb *= mix(mix(1.0, 0.4, pane), 0.87, smoothstep(0.9, 2.2, fine)) * (vFarW.y < 3.6 ? 0.72 : 1.0);
                // (plaster seen across a kilometre of air is paler and greyer than its paint)
                alb = mix(alb, vec3(dot(alb, vec3(0.3, 0.5, 0.2))), 0.3) * 0.82;
                if (uFarNight > 0.0) farEmit = farRooms();
              }
            }
            // (the painted streets' lamps: their light on the roadway, as the mapped streets have it from the air pass)
            farEmit += vec3(1.0, 0.68, 0.38) * 0.016 * farLamp;
            // (at night the far blocks stand in the dark like the mapped ones: lit by the moon and the sky alone they read pale)
            diffuseColor.rgb = alb * uFarTone * (kind > 0.9 ? 1.0 - 0.45 * uFarNight : 1.0);
          }`);
    };
    return m;
  }
}

// The ground past the map's edge, as paint: the bent grid's streets and lots (a tiled roof round a court, a
// shed, a park), thinning into fields further out; each pattern gives way to its mean tone before it is too
// fine for the screen.
const paint = /* glsl */ `
uniform vec3 uFarHole; uniform vec3 uFarTone; uniform vec4 uFarBounds; uniform vec3 uFarSun; uniform vec3 uFarShade;
uniform sampler2D uFarNear; uniform sampler2D uFarHigh; uniform sampler2D uFarWide; uniform float uFarMap; uniform vec2 uFarPaint;
varying vec3 vFarW; varying vec3 vFarN; uniform float uFarNight;
/** how much of this place of the painted ground is a street under lamps (written by farGround) */
float farLamp;
float farRand(int n) {
  uint h = uint(n);
  h = (h ^ (h >> 16)) * 0x45d9f3bu; h = (h ^ (h >> 16)) * 0x45d9f3bu;
  return float(h ^ (h >> 16)) / 4294967296.0;
}
float farNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = farRand(c.x * 7349 + c.y * 3571 + 77), b = farRand((c.x + 1) * 7349 + c.y * 3571 + 77);
  float d = farRand(c.x * 7349 + (c.y + 1) * 3571 + 77), e = farRand((c.x + 1) * 7349 + (c.y + 1) * 3571 + 77);
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
/** a house front at night: one room in four is lit, each its own warmth; their mean where the rows are too fine to draw */
vec3 farRooms() {
  float u = dot(vFarW.xz, normalize(vec2(-vFarN.z, vFarN.x))), fine = fwidth(u) + fwidth(vFarW.y);
  vec2 g = vec2(u / 2.7, vFarW.y / 3.3 - 0.12), w = abs(fract(g) - 0.5);
  float pane = (1.0 - smoothstep(0.2, 0.24, w.x)) * (1.0 - smoothstep(0.24, 0.28, w.y)) * step(3.6, vFarW.y);
  int id = int(floor(g.x)) * 7349 + int(floor(g.y)) * 3571 + int(floor(vFarN.x * 3.0)) * 131;
  float r = farRand(id + 5);
  vec3 lamp = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.86, 0.66), farRand(id + 9)) * (0.25 + 0.5 * farRand(id + 3));
  return mix(lamp * pane * step(r, 0.26), vec3(1.0, 0.72, 0.42) * 0.024 * step(3.6, vFarW.y), smoothstep(0.9, 2.2, fine));
}
vec2 farSeed(ivec2 c, out int h) {
  h = c.x * 7349 + c.y * 3571;
  return (vec2(c) + 0.5 + ${FAR.jitter.toFixed(2)} * (vec2(farRand(h + 11), farRand(h + 12)) - 0.5)) * ${FAR.district.toFixed(1)};
}
/**
 * Greater Milan's own ground at p, and how much of it there is here (0 past the wide sheet's sides). Near the map
 * every roof has its outline and its height: what stands up-sun of a place and higher lays its shadow on it (two
 * reads of the heights along the way to the sun). \`lamp\`: how much of the place is roadway.
 */
vec4 farMap(vec2 p, out float lamp) {
  float m = max(abs(p.x), abs(p.y));
  float inWide = 1.0 - smoothstep(${(WIDE_HALF - 2200).toFixed(1)}, ${(WIDE_HALF - 150).toFixed(1)}, m);
  float inNear = 1.0 - smoothstep(${(NEAR_HALF - 700).toFixed(1)}, ${(NEAR_HALF - 60).toFixed(1)}, m);
  // (both sheets are read wherever this runs: a read inside a branch has no slope to choose its level by)
  vec2 uv = p / ${(2 * NEAR_HALF).toFixed(1)} + 0.5;
  vec3 c = texture2D(uFarWide, p / ${(2 * WIDE_HALF).toFixed(1)} + 0.5).rgb, n = texture2D(uFarNear, uv).rgb;
  // (shadows where the screen resolves a house: finer than 9 m a pixel)
  float fine = length(fwidth(p));
  if (inNear > 0.0 && fine < 9.0) {
    vec2 L = uFarSun.xz / max(uFarSun.y, 0.26) / ${(2 * NEAR_HALF).toFixed(1)};
    float h0 = textureLod(uFarHigh, uv, 0.0).r * 510.0;
    float sh = max(smoothstep(0.0, 4.0, textureLod(uFarHigh, uv + L * 7.0, 0.0).r * 510.0 - 7.0 - h0), smoothstep(0.0, 6.0, textureLod(uFarHigh, uv + L * 17.0, 0.0).r * 510.0 - 17.0 - h0));
    n *= mix(vec3(1.0), uFarShade, sh * (1.0 - smoothstep(5.0, 9.0, fine)));
  }
  c = mix(c, n, inNear);
  // (roadway: dark and without colour)
  float lum = dot(c, vec3(0.3, 0.5, 0.2)), chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  lamp = (1.0 - smoothstep(0.055, 0.085, lum)) * (1.0 - smoothstep(0.008, 0.016, chroma));
  // (the paint's own grain: no lot is one flat tone)
  c = mix(vec3(dot(c, vec3(0.3, 0.5, 0.2))), c, uFarPaint.y) * uFarPaint.x * (0.9 + 0.2 * farNoise(p / 31.0));
  return vec4(c, inWide);
}
/**
 * The painted streets' lamps at night, as points: one to a 28 m square where a roadway runs through it
 * (the near sheet's every street, the wide sheet's main roads), so the lamps of the map run on past its sides as
 * the streets do. A point is never smaller than a pixel; past 30 m a pixel they are their mean, which farGround gives.
 */
float farLamps(vec2 p) {
  float fine = length(fwidth(p));
  if (fine > 30.0 || max(abs(p.x), abs(p.y)) > ${(WIDE_HALF - 2200).toFixed(1)}) return 0.0;
  vec2 cell = floor(p / 28.0);
  int h = int(cell.x) * 7349 + int(cell.y) * 3571;
  // (two places tried in each square, the first that falls on a roadway is the lamp)
  vec2 at = vec2(0.0); float street = 0.0;
  for (int i = 0; i < 2 && street < 0.5; i++) {
    at = (cell + 0.12 + 0.76 * vec2(farRand(h + 1 + i * 7), farRand(h + 2 + i * 7))) * 28.0;
    vec3 c = max(abs(at.x), abs(at.y)) < ${(NEAR_HALF - 400).toFixed(1)} ? textureLod(uFarNear, at / ${(2 * NEAR_HALF).toFixed(1)} + 0.5, 0.0).rgb : textureLod(uFarWide, at / ${(2 * WIDE_HALF).toFixed(1)} + 0.5, 0.0).rgb;
    float lum = dot(c, vec3(0.3, 0.5, 0.2)), chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    street = (1.0 - smoothstep(0.06, 0.09, lum)) * (1.0 - smoothstep(0.008, 0.016, chroma));
  }
  // (a pool of light on the roadway, as the map's own lamps lay: eleven metres across from near, a pixel from far)
  float r = max(11.0, 1.0 * fine), d = distance(p, at);
  return street * (1.0 - smoothstep(0.12 * r, r, d)) * (0.7 + 0.3 * farRand(h + 3)) * (1.0 - smoothstep(18.0, 30.0, fine));
}
vec3 farGround(vec2 p) {
  float mapLamp = 0.0;
  vec4 mapped = uFarMap > 0.5 ? farMap(p, mapLamp) : vec4(0.0);
  if (mapped.a >= 1.0) { farLamp = 0.5 * mapLamp; return mapped.rgb; }
  const float DIST = ${FAR.district.toFixed(1)}, AVE = ${FAR.avenue.toFixed(1)}, STREET = ${FAR.street.toFixed(1)}, RING = ${FAR.ring.toFixed(1)};
  const vec3 street = vec3(0.05, 0.047, 0.043), paving = vec3(0.16, 0.145, 0.12);
  // how far past the map's edge
  float e = max(max(uFarBounds.x - p.x, p.x - uFarBounds.z), max(uFarBounds.y - p.y, p.y - uFarBounds.w));
  vec2 mid = 0.5 * (uFarBounds.xy + uFarBounds.zw);
  float px = length(fwidth(p)) * 0.7 + 0.01;
  // ---- the city: the district this point is in, and how far it is from the nearest other (as ./farCityBuild.ts has them)
  ivec2 c0 = ivec2(floor(p / DIST));
  float d1 = 1e9; vec2 s1 = vec2(0.0); int h1 = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    int h; vec2 s = farSeed(c0 + ivec2(i, j), h);
    float d = distance(p, s);
    if (d < d1) { d1 = d; s1 = s; h1 = h; }
  }
  float bd = 1e9; int h2 = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    int h; vec2 s = farSeed(c0 + ivec2(i, j), h);
    if (h == h1) continue;
    float b = (dot(p - s, p - s) - d1 * d1) / (2.0 * distance(s, s1));
    if (b < bd) { bd = b; h2 = h; }
  }
  float r1 = farRand(h1 + 1);
  int type = r1 < 0.05 ? 3 : r1 < 0.1 ? 2 : r1 < 0.36 ? 1 : 0;
  float ang = atan(s1.y - mid.y, s1.x - mid.x) + (farRand(h1 + 2) - 0.5) * 0.8;
  vec2 pitch = vec2(78.0 + 44.0 * farRand(h1 + 3), 62.0 + 34.0 * farRand(h1 + 4)) * (type == 2 ? 1.5 : type == 1 ? 1.25 : 1.0);
  float ca = cos(ang), sa = sin(ang);
  vec2 dp = p - s1, q = vec2(ca * dp.x + sa * dp.y, -sa * dp.x + ca * dp.y);
  vec2 cell = floor(q / pitch), f = q - cell * pitch;
  int ci = int(cell.x), cj = int(cell.y), pr = ci >> 1;
  // (two lots in a row are one, now and then)
  int ph = h1 * 31 + pr * 9241 + cj * 3571, lh = h1 * 31 + ci * 7349 + cj * 3571 + 17;
  float lo = f.x, hi = pitch.x - f.x;
  if (farRand(ph + 5) < (type == 2 ? 0.5 : 0.18)) { if ((ci & 1) == 0) hi += pitch.x; else lo += pitch.x; lh = ph; }
  // metres inside the lot (negative: on a street or an avenue)
  float d = min(min(min(lo, hi), min(f.y, pitch.y - f.y)) - STREET * 0.5, bd - AVE * 0.5 - 1.5);
  float rl = farRand(lh + 1), tint = farRand(lh + 4);
  // what stands on the lot: 0 houses round a court, 1 slabs in green, 2 sheds, 3 a park, 4 a yard
  int what = type == 0 ? (rl < 0.06 ? 3 : rl < 0.12 ? 1 : rl < 0.16 ? 2 : 0) : type == 1 ? (rl < 0.12 ? 3 : rl < 0.3 ? 0 : 1) : type == 2 ? (rl < 0.08 ? 4 : 2) : 3;
  vec3 lawn = vec3(0.1, 0.125, 0.04) * (0.7 + 0.6 * farNoise(p / 23.0));
  vec3 green = mix(lawn, paving, 0.3);
  // (where the blocks themselves stand, out to the ring's edge, a lot is its ground alone)
  vec3 lotNear = what == 3 ? lawn : what == 1 ? green : paving * (what == 0 && d > 15.0 ? 0.7 : 1.0);
  vec3 roofT = mix(vec3(0.3, 0.1, 0.05), vec3(0.34, 0.2, 0.14), tint) * 0.8, roofG = mix(vec3(0.17, 0.165, 0.155), vec3(0.3, 0.29, 0.26), tint);
  vec3 roof = farRand(lh + 6) < (type == 1 ? 0.6 : type == 2 ? 0.75 : 0.26) ? roofG : roofT;
  vec3 lotFar;
  if (what == 3) lotFar = lawn * mix(1.0, 0.5, smoothstep(0.5, 0.62, farNoise(p / 11.0)));
  else if (what == 1) lotFar = mix(green, roofG, smoothstep(8.0 - px, 8.0 + px, d) * (1.0 - smoothstep(6.3 - px, 6.3 + px, abs(fract(f.y / pitch.y * 2.0) - 0.5) * pitch.y * 0.5)));
  else if (what == 2) lotFar = mix(paving, (farRand(lh + 6) < 0.75 ? roofG : roofT) * (0.75 + 0.5 * farRand(lh + 8)), smoothstep(4.7 - px, 4.7 + px, d));
  else if (what == 4) lotFar = paving;
  else lotFar = mix(mix(paving, roof, smoothstep(2.2 - px, 2.2 + px, d)), paving * 0.5, smoothstep(14.5 - px, 14.5 + px, d));
  float ringK = smoothstep(RING - 25.0, RING + 25.0, e);
  // (painted houses lay a painted shadow: the street is dark where the lot up-sun of it is built on)
  vec2 sl = vec2(ca * uFarSun.x + sa * uFarSun.z, -sa * uFarSun.x + ca * uFarSun.z) * (17.0 / max(uFarSun.y, 0.26));
  vec2 fs = mod(f + sl, pitch), ds = min(fs, pitch - fs) - STREET * 0.5;
  float shade = (what == 0 || what == 2 ? 1.0 : 0.0) * smoothstep(2.2 - px, 2.2 + px, min(ds.x, ds.y)) * ringK * step(AVE * 0.5 + 1.5, bd);
  vec3 town = mix(street * mix(vec3(1.0), min(uFarShade * 1.5, vec3(1.0)), shade), mix(lotNear, lotFar, ringK), smoothstep(-px, px, d));
  // plane trees along most avenues: their crowns as paint out here, the ground in their shade where they stand
  if (farRand(min(h1, h2) * 31 + max(h1, h2)) < 0.62) {
    float row = 1.0 - smoothstep(4.0 - px, 4.0 + px, abs(bd - 7.5));
    town = mix(town, mix(street * min(uFarShade * 1.5, vec3(1.0)), vec3(0.075, 0.09, 0.03) * (0.6 + 0.8 * farNoise(p / 5.0)), ringK), row);
  }
  vec3 townMean = mix(street, vec3(0.19, 0.135, 0.095), 0.6);
  town = mix(town, townMean, smoothstep(14.0, 50.0, px));
  // ---- the plain: fields in strips, each its own crop
  vec2 pf = p + 420.0 * vec2(sin(p.y / 1300.0 + 2.0) + 0.6 * sin(p.x / 2100.0), sin(p.x / 1700.0) + 0.6 * sin(p.y / 900.0 + 4.0));
  vec2 fq = vec2(0.94 * pf.x + 0.34 * pf.y, -0.34 * pf.x + 0.94 * pf.y) / vec2(520.0, 230.0);
  fq.x += farRand(int(floor(fq.y)) * 313 + 3) + 0.35 * sin(fq.y * 2.3);
  ivec2 fc = ivec2(floor(fq));
  float crop = farRand(fc.x * 911 + fc.y * 577 + 5);
  vec3 field = crop < 0.45 ? vec3(0.13, 0.15, 0.055) : crop < 0.7 ? vec3(0.24, 0.2, 0.1) : crop < 0.88 ? vec3(0.17, 0.125, 0.075) : vec3(0.09, 0.115, 0.045);
  field *= 0.85 + 0.3 * farRand(fc.x * 131 + fc.y * 733 + 9);
  field = mix(field, vec3(0.16, 0.15, 0.075), smoothstep(40.0, 160.0, px));
  // the town thins out unevenly: tongues of it along the roads, villages further on
  float n = farNoise(p / 1900.0) * 0.65 + farNoise(p / 620.0 + 7.0) * 0.35;
  float built = 1.0 - smoothstep(3000.0, 9000.0, e + (n - 0.5) * 7000.0);
  built = max(built, smoothstep(0.74, 0.8, farNoise(p / 1300.0 + 31.0)) * 0.9);
  // (a lamp every 30 m along each street, as a pool on the roadway where the screen resolves it, their mean further off)
  float alongX = min(f.y, pitch.y - f.y) < min(lo, hi) ? q.x : q.y, m30 = mod(alongX + 15.0 + float(h1 & 7) * 3.0, 30.0) - 15.0;
  float dots = bd - AVE * 0.5 - 1.5 < min(min(lo, hi), min(f.y, pitch.y - f.y)) - STREET * 0.5 ? 0.5 : mix(0.15 + 1.6 * exp(-m30 * m30 / 12.0), 0.48, smoothstep(2.5, 7.0, px));
  farLamp = mix(mix((1.0 - smoothstep(-px, px, d)) * dots, 0.16, smoothstep(14.0, 50.0, px)) * built, 0.5 * mapLamp, mapped.a);
  return mix(mix(field, town, built), mapped.rgb, mapped.a);
}`;
