import * as THREE from 'three';

// The sky of the redesign (?v=next), computed rather than painted, once per look, into a panorama the dome then
// only reads.
//  - The air: single scattering through a Rayleigh and Mie atmosphere with an ozone layer, integrated along every
//    view ray with the sun where the look puts it. The deep blue overhead, the pale horizon, the warm bright
//    field around a low sun all come out of the same integral.
//  - The clouds: a layer of fair-weather cumulus between 1.3 and 2.7 km, marched through as a volume on a curved
//    earth. Each sample is lit by a second march toward the sun, so a cloud has a bright side, a grey base and,
//    looking toward the sun, a dark body with a burning rim (the forward peak of the phase function). Distance
//    fades them into the air, so they stack toward the horizon and give the sky its depth. Thin cirrus above.
//  - The panorama is 6144 x 768 half-float texels, about one per screen pixel at the horizon in a street view
//    (rows crowd toward the horizon). The dome, the reflection probes and the haze read it; nothing is marched
//    per frame.

export const PANO_K = 1.6;
const W = 6144, H = 768, TILES = 24;

function noiseTexture() {
  // (red is random; green is red shifted by (37, 17), so one fetch gives two layers of a 3D lattice)
  const N = 256, data = new Uint8Array(N * N * 4);
  let s = 1234567;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const R = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) R[i] = Math.floor(rnd() * 256);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4;
    data[o] = R[y * N + x];
    data[o + 1] = R[((y - 17 + N) % N) * N + ((x - 37 + N) % N)];
    data[o + 2] = R[((y * 7 + 3) % N) * N + ((x * 5 + 11) % N)];
    data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const bakeFragment = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uSunDir;
uniform vec3 uSunCol;      // the look's sunlight at the ground (colour x strength)
uniform float uCover;      // share of the sky the cumulus take
uniform float uGain;
uniform vec2 uSeed;
varying vec2 vUv;
const float PI = 3.14159265;
const float RE = 6360.0, RA = 6420.0;           // km
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3);  // Rayleigh scattering per km at sea level
const float BM = 13.0e-3;                         // Mie scattering per km: a clear day on the Po plain
const vec3 BO = vec3(0.65e-3, 1.88e-3, 0.085e-3); // ozone absorption
const float HB = 1.3, HT = 2.7;                   // cumulus base and top, km

float n2(vec2 x) { vec2 p = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return textureLod(uNoise, (p + f + 0.5) / 256.0, 0.0).x; }
float n3(vec3 x) {
  vec3 p = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  vec2 rg = textureLod(uNoise, (p.xy + vec2(37.0, 17.0) * p.z + f.xy + 0.5) / 256.0, 0.0).yx;
  return mix(rg.x, rg.y, f.z);
}
float fbm2(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 11.3; a *= 0.5; } return s / 0.9375; }
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.13 + vec3(7.1, 3.3, 5.7); a *= 0.5; } return s / 0.9375; }

// distance along a ray from the ground to the shell at height h
float shell(float sinEl, float h) { return -RE * sinEl + sqrt(RE * RE * sinEl * sinEl + 2.0 * RE * h + h * h); }

vec3 airDensity(float h) { return vec3(exp(-h / 8.0), exp(-h / 1.2), max(0.0, 1.0 - abs(h - 25.0) / 15.0)); }

// optical depth from p toward the sun, out of the atmosphere
vec3 sunDepth(vec3 p) {
  float b = dot(p, uSunDir), c = dot(p, p) - RA * RA;
  float L = -b + sqrt(max(b * b - c, 0.0));
  vec3 od = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float t0 = L * pow(float(i) / 6.0, 2.0), t1 = L * pow(float(i + 1) / 6.0, 2.0);
    vec3 q = p + uSunDir * (t0 + t1) * 0.5;
    od += airDensity(length(q) - RE) * (t1 - t0);
  }
  return od;
}
vec3 extinction(vec3 od) { return exp(-(BR * od.x + BM * 1.1 * od.y + BO * od.z)); }
float hg(float c, float g) { return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }

// radiance of the clear air along dir, for unit sunlight above the atmosphere
vec3 atmosphere(vec3 dir, out vec3 through) {
  vec3 o = vec3(0.0, RE + 0.12, 0.0);
  float b = dot(o, dir), c = dot(o, o) - RA * RA;
  float L = -b + sqrt(b * b - c);
  float cs = dot(dir, uSunDir);
  float pr = 3.0 / (16.0 * PI) * (1.0 + cs * cs);
  // (haze scatters forward: a broad lobe, and a tight one that makes the bright field round the sun)
  float pm = 0.8 * hg(cs, 0.76) + 0.2 * hg(cs, 0.93);
  vec3 od = vec3(0.0), sumR = vec3(0.0), sumM = vec3(0.0);
  const int N = 24;
  for (int i = 0; i < N; i++) {
    float t0 = L * pow(float(i) / float(N), 2.2), t1 = L * pow(float(i + 1) / float(N), 2.2), dt = t1 - t0;
    vec3 p = o + dir * (t0 + t1) * 0.5;
    vec3 dn = airDensity(length(p) - RE);
    od += dn * dt * 0.5;
    vec3 T = extinction(od + sunDepth(p));
    sumR += T * dn.x * dt;
    sumM += T * dn.y * dt;
    od += dn * dt * 0.5;
  }
  through = extinction(od);
  // (a share of light scattered more than once, which fills the sky away from the sun)
  return sumR * BR * (pr + 0.03) + sumM * BM * (pm + 0.02);
}

// cumulus: where they stand (a plan), how they rise from a flat base, and the detail that eats their edges
float cloudShape(vec3 p, float h, out float hn) {
  hn = (h - HB) / (HT - HB);
  if (hn < 0.0 || hn > 1.0) return 0.0;
  vec2 q = p.xz * 0.3 + uSeed;
  q += 0.6 * vec2(n2(q * 0.6 + 3.0), n2(q * 0.6 + 9.0));
  float plan = fbm2(q);
  float s = smoothstep(1.0 - uCover, 1.0 - uCover + 0.3, plan);
  // taller where the plan is fuller; flat underneath, rounded above
  float top = 0.3 + 0.7 * s;
  return s * smoothstep(0.0, 0.07, hn) * (1.0 - smoothstep(top * 0.55, top, hn));
}
float cloudDensity(vec3 p, float h, bool fine) {
  float hn;
  float s = cloudShape(p, h, hn);
  if (s <= 0.0) return 0.0;
  if (fine) {
    // (billows: rounded lumps from the folded noise, then finer wisps)
    float lump = 1.0 - abs(2.0 * fbm3(p * vec3(1.5, 1.8, 1.5) + vec3(uSeed, 0.0)) - 1.0);
    float wisp = fbm3(p * vec3(5.2, 6.0, 5.2) + 3.0);
    float d = 0.62 * (1.0 - lump) * 1.6 + 0.38 * wisp;
    s = clamp((s - d * (0.5 + 0.35 * hn)) / 0.5, 0.0, 1.0);
  } else s = max(0.0, s - 0.25) / 0.75;
  return s;
}

void main() {
  float az = vUv.x * 2.0 * PI;
  float el = 0.5 * PI * (exp(${PANO_K.toFixed(1)} * vUv.y) - 1.0) / (exp(${PANO_K.toFixed(1)}) - 1.0);
  vec3 dir = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  vec3 sunT = extinction(sunDepth(vec3(0.0, RE + 0.12, 0.0)));
  // the sun above the atmosphere, such that what arrives at the ground is the look's sunlight
  vec3 sunTop = uSunCol / max(sunT, vec3(0.05));
  vec3 through;
  vec3 air = atmosphere(dir, through) * sunTop;
  vec3 ambient = atmosphere(normalize(vec3(-uSunDir.x, 0.9, -uSunDir.z)), through) * sunTop * 1.6;   // what the sky gives a cloud

  // ---- cumulus
  float cs = dot(dir, uSunDir);
  float t0 = shell(dir.y, HB), t1 = min(shell(dir.y, HT), t0 + 26.0);
  const int STEPS = 64;
  float dt = (t1 - t0) / float(STEPS);
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float T = 1.0, tMean = 0.0, wSum = 0.0;
  vec3 lit = vec3(0.0);
  const float SIGMA = 22.0;   // extinction per km of full cloud
  // (never a cloud across the sun itself: the street's light comes from there)
  float clearSun = 1.0 - smoothstep(0.985, 0.9985, cs);
  float phase = mix(hg(cs, 0.82), hg(cs, -0.2), 0.35);
  vec3 o = vec3(0.0, RE, 0.0);
  for (int i = 0; i < STEPS; i++) {
    float t = t0 + (float(i) + jitter) * dt;
    vec3 p = o + dir * t;
    float h = length(p) - RE;
    vec3 pp = vec3(p.x, h, p.z);
    float d = cloudDensity(pp, h, true) * clearSun;
    if (d > 0.004) {
      // toward the sun: how much cloud the light has come through
      float tau = 0.0, sl = 0.07;
      for (int j = 0; j < 6; j++) {
        vec3 q = p + uSunDir * sl * (float(j) + 0.5);
        float hq = length(q) - RE;
        tau += cloudDensity(vec3(q.x, hq, q.z), hq, false) * sl * SIGMA;
        sl *= 1.55;
      }
      // direct light, and the light that has bounced about inside (softer, wider, reaching deeper)
      vec3 sun = sunTop * sunT * (exp(-tau) * phase + 0.42 * exp(-0.28 * tau) * mix(phase, 1.0 / (4.0 * PI), 0.6) + 0.14 * exp(-0.07 * tau) / (4.0 * PI));
      float hn = clamp((h - HB) / (HT - HB), 0.0, 1.0);
      vec3 S = (sun * 1.6 + ambient * (0.25 + 0.75 * hn)) * SIGMA * d;
      float a = exp(-SIGMA * d * dt);
      lit += T * S * (1.0 - a) / (SIGMA * d);
      tMean += t * T * (1.0 - a); wSum += T * (1.0 - a);
      T *= a;
      if (T < 0.01) break;
    }
  }
  // distance: a far cloud is seen through the air between, and sinks into it
  float far = wSum > 0.0 ? tMean / wSum : 0.0;
  float fade = exp(-far * 0.03);
  vec3 cloud = lit * fade + air * (1.0 - T) * (1.0 - fade);
  // ---- cirrus, high and thin
  float tc = shell(dir.y, 9.0);
  vec2 cq = (dir * tc).xz * 0.035 + uSeed * 0.3;
  float ci = fbm2(vec2(cq.x * 0.6 + n2(cq * 0.7) * 1.2, cq.y * 3.2)) * fbm2(cq * 0.8 + 5.0);
  float cirrus = smoothstep(0.24, 0.52, ci) * 0.3 * exp(-tc * 0.012) * T;
  vec3 ciLight = sunTop * sunT * (hg(cs, 0.7) * 2.2 + 0.05) + ambient * 0.5;
  vec3 col = air * T * (1.0 - cirrus * 0.5) + cloud + ciLight * cirrus;
  gl_FragColor = vec4(col * uGain, T * (1.0 - cirrus * 0.6));
}`;

export interface SkyBakeParams { sunDir: THREE.Vector3; sunColor: THREE.Color; sunIntensity: number; cover: number; gain: number; seed: [number, number] }

/** Bakes and keeps one panorama per look. */
export class SkyPanorama {
  private noise = noiseTexture();
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  private baked = new Map<string, THREE.WebGLRenderTarget>();

  constructor(private renderer: THREE.WebGLRenderer) {
    this.material = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { uNoise: { value: this.noise }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Vector3() }, uCover: { value: 0.4 }, uGain: { value: 1 }, uSeed: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: bakeFragment,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** The panorama for `key`, baked on first use, in strips (so no single draw is long). */
  get(key: string, p: SkyBakeParams) {
    const have = this.baked.get(key);
    if (have) return have.texture;
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
    const u = this.material.uniforms;
    (u.uSunDir.value as THREE.Vector3).copy(p.sunDir);
    const c = p.sunColor;
    (u.uSunCol.value as THREE.Vector3).set(c.r, c.g, c.b).multiplyScalar(p.sunIntensity);
    u.uCover.value = p.cover; u.uGain.value = p.gain; (u.uSeed.value as THREE.Vector2).set(p.seed[0], p.seed[1]);
    const r = this.renderer;
    const before = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    rt.scissorTest = true;
    for (let t = 0; t < TILES; t++) {
      rt.scissor.set((t * W) / TILES, 0, W / TILES, H);
      r.setRenderTarget(rt);
      r.render(this.scene, this.cam);
    }
    rt.scissorTest = false;
    // (the mip chain is rebuilt after each strip; the haze and the reflection probes read the coarse levels)
    r.setRenderTarget(before);
    r.autoClear = auto;
    this.baked.set(key, rt);
    return rt.texture;
  }
}

/** The dome: reads the panorama, adds the sun's disc where no cloud covers it, and blends to the night sky. */
export function panoramaSky(u: { uNight: { value: number }; uSunDir: { value: THREE.Vector3 }; uSunCol: { value: THREE.Color }; uGlow: { value: number }; uPano: { value: THREE.Texture | null } }) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: u as unknown as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPano; uniform float uNight; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float el = asin(clamp(d.y, 0.0, 1.0));
        float v = log(1.0 + el / 1.5707963 * (exp(${PANO_K.toFixed(1)}) - 1.0)) / ${PANO_K.toFixed(1)};
        // (the angle jumps once round the compass: the mip level is taken from whichever of two phases is smooth here)
        float u1 = fract(atan(d.z, d.x) / 6.2831853), u2 = fract(u1 + 0.5) - 0.5;
        float us = fwidth(u1) < fwidth(u2) ? u1 : u2;
        vec4 sky = textureGrad(uPano, vec2(u1, v), vec2(dFdx(us), dFdx(v)), vec2(dFdy(us), dFdy(v)));
        vec3 day = sky.rgb;
        float s = max(dot(d, uSunDir), 0.0);
        day += uSunCol * uGlow * sky.a * (90.0 * smoothstep(0.99992, 0.99997, s) + 2.2 * pow(s, 900.0) + 0.35 * pow(s, 90.0));
        // below the horizon (seen in reflections only): the haze the city stands in
        day = mix(day, day * vec3(0.62, 0.6, 0.58), smoothstep(0.0, -0.1, d.y));
        vec3 night = mix(vec3(0.085, 0.09, 0.12), vec3(0.015, 0.02, 0.04), pow(max(d.y, 0.0), 0.5));
        gl_FragColor = vec4(mix(day, night, uNight), 1.0);
      }`,
  });
}
