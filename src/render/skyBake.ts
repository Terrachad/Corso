import * as THREE from 'three';
import { FAR_AIR } from './sky';

// The sky of the redesign (?v=next), computed rather than painted, once per look, into a panorama the dome then
// only reads.
//  - The air: single scattering through a Rayleigh and Mie atmosphere with an ozone layer, integrated along every
//    view ray with the sun where the look puts it. The deep blue overhead, the pale horizon, the warm bright
//    field around a low sun all come out of the same integral.
//  - The clouds: a layer of fair-weather cumulus between 1.3 and 2.7 km, marched through as a volume on a curved
//    earth. Each sample is lit by a second march toward the sun, so a cloud has a bright side, a grey base and,
//    looking toward the sun, a dark body with a burning rim (the forward peak of the phase function). Distance
//    fades them into the air, so they stack toward the horizon and give the sky its depth. Thin cirrus above.
//  - Two panoramas a look. The clear air with its cirrus (2048 x 512, smooth, standing still), and the cumulus
//    alone (6144 x 768, about one texel per screen pixel at the horizon in a street view; rows crowd toward the
//    horizon): their light, and how much of the sky behind them they let through.
//  - The cumulus drift. The dome reads their panorama through a shift along the wind on the cloud layer, so a
//    bake stays true for some seconds either side of its moment; meanwhile the next moment is baked into a spare
//    panorama a strip at a time, and the two are cross-faded where they agree. Nothing is marched per frame
//    but that strip.

export const PANO_K = 1.6;
const W = 6144, H = 768, TILES = 24, STRIPS = 192;
const AW = 2048, AH = 512;
/** the height the drift is taken at: the middle of the cumulus (km) */
const SHELL = 1.9;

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
uniform vec2 uDrift;       // how far the wind has carried the cumulus (km)
uniform sampler2D uAir;    // (the cumulus bake) the clear air already baked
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
  vec3 ambient = atmosphere(normalize(vec3(-uSunDir.x, 0.9, -uSunDir.z)), through) * sunTop * 1.6;   // what the sky gives a cloud
  float cs = dot(dir, uSunDir);
#ifdef AIR
  vec3 air = atmosphere(dir, through) * sunTop;
  // ---- cirrus, high and thin: it stands still, so it is kept with the air
  float tc = shell(dir.y, 9.0);
  vec2 cq = (dir * tc).xz * 0.035 + uSeed * 0.3;
  float ci = fbm2(vec2(cq.x * 0.6 + n2(cq * 0.7) * 1.2, cq.y * 3.2)) * fbm2(cq * 0.8 + 5.0);
  float cirrus = smoothstep(0.24, 0.52, ci) * 0.3 * exp(-tc * 0.012);
  vec3 ciLight = sunTop * sunT * (hg(cs, 0.7) * 2.2 + 0.05) + ambient * 0.5;
  gl_FragColor = vec4((air * (1.0 - cirrus * 0.5) + ciLight * cirrus) * uGain, 1.0);
#else
  vec3 air = texture2D(uAir, vUv).rgb;

  // ---- cumulus
  float t0 = shell(dir.y, HB), t1 = min(shell(dir.y, HT), t0 + 26.0);
  const int STEPS = 64;
  float dt = (t1 - t0) / float(STEPS);
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float T = 1.0, tMean = 0.0, wSum = 0.0;
  vec3 lit = vec3(0.0);
  const float SIGMA = 22.0;   // extinction per km of full cloud
  float phase = mix(hg(cs, 0.82), hg(cs, -0.2), 0.35);
  vec3 o = vec3(0.0, RE, 0.0);
  for (int i = 0; i < STEPS; i++) {
    float t = t0 + (float(i) + jitter) * dt;
    vec3 p = o + dir * t;
    float h = length(p) - RE;
    vec3 pp = vec3(p.x - uDrift.x, h, p.z - uDrift.y);
    float d = cloudDensity(pp, h, true);
    if (d > 0.004) {
      // toward the sun: how much cloud the light has come through
      float tau = 0.0, sl = 0.07;
      for (int j = 0; j < 6; j++) {
        vec3 q = p + uSunDir * sl * (float(j) + 0.5);
        float hq = length(q) - RE;
        tau += cloudDensity(vec3(q.x - uDrift.x, hq, q.z - uDrift.y), hq, false) * sl * SIGMA;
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
  // (the last degree or two above the horizon is cloud sixty kilometres off and more, seen edge on through
  // air that has all but taken it: marched this coarsely it comes out as fine level lines, so it is let go)
  float clearLow = smoothstep(0.004, 0.045, dir.y);
  lit *= clearLow; T = mix(1.0, T, clearLow);
  // (their own light, and the air they have sunk into; what stands behind them is the dome's to add)
  gl_FragColor = vec4(lit * fade * uGain + air * (1.0 - T) * (1.0 - fade), T);
#endif
}`;

export interface SkyBakeParams {
  sunDir: THREE.Vector3; sunColor: THREE.Color; sunIntensity: number; cover: number; gain: number; seed: [number, number];
  /** where the wind carries the cumulus (km a second: x east, z south) */
  wind: [number, number];
}

interface LookSky {
  p: SkyBakeParams;
  air: THREE.WebGLRenderTarget;
  /** the cumulus as they stand at `at` on this look's own clock (s) */
  cloud: THREE.WebGLRenderTarget; at: number;
  /** this look's clock: it runs only while the look is shown */
  now: number;
}

/** how long one bake of the cumulus serves (s), and how long it is faded into the next */
const SPAN = 16, FADE = 5;

/**
 * A look's sky: baked on first use and kept, the cumulus then carried along by the wind while the look is shown.
 * The dome and whatever else reads the sky take the textures from `uniforms`.
 */
export class SkyPanorama {
  private noise = noiseTexture();
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private airMat: THREE.ShaderMaterial;
  private cloudMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;
  private baked = new Map<string, LookSky>();
  private active: LookSky | null = null;
  /** the panorama being baked for the active look's next moment, and how many of its strips are done */
  private spare: THREE.WebGLRenderTarget | null = null;
  private next: { rt: THREE.WebGLRenderTarget; at: number; strips: number; from: number; fade: number } | null = null;
  /** strips drawn by the last `update` (0 or 1 in a drive) */
  drawn = 0;
  /** a strip may be drawn by the next `update` */
  get baking() { return !this.still && !!this.active && (!this.next || this.next.strips < STRIPS); }
  /** the cumulus stand still (review frames that must repeat) */
  still = false;
  readonly uniforms = {
    uAir: { value: null as THREE.Texture | null },
    uCloudA: { value: null as THREE.Texture | null }, uCloudB: { value: null as THREE.Texture | null },
    uDriftA: { value: new THREE.Vector2() }, uDriftB: { value: new THREE.Vector2() }, uCloudMix: { value: 0 },
  };

  constructor(private renderer: THREE.WebGLRenderer) {
    const make = (air: boolean) => new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      defines: air ? { AIR: 1 } : {},
      uniforms: {
        uNoise: { value: this.noise }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Vector3() }, uCover: { value: 0.4 }, uGain: { value: 1 },
        uSeed: { value: new THREE.Vector2() }, uDrift: { value: new THREE.Vector2() }, uAir: { value: null },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: bakeFragment,
    });
    this.airMat = make(true); this.cloudMat = make(false);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.cloudMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private target(w: number, h: number) {
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
  }

  private setup(m: THREE.ShaderMaterial, L: LookSky, at: number) {
    const u = m.uniforms, p = L.p;
    (u.uSunDir.value as THREE.Vector3).copy(p.sunDir);
    (u.uSunCol.value as THREE.Vector3).set(p.sunColor.r, p.sunColor.g, p.sunColor.b).multiplyScalar(p.sunIntensity);
    u.uCover.value = p.cover; u.uGain.value = p.gain; (u.uSeed.value as THREE.Vector2).set(p.seed[0], p.seed[1]);
    (u.uDrift.value as THREE.Vector2).set(p.wind[0] * at, p.wind[1] * at);
    u.uAir.value = L.air.texture;
    this.quad.material = m;
  }

  /**
   * Draws strips `from` to `to` of `n` into `rt`. The smaller levels are built only with the last strip (the
   * reflection probes and the haze read them): building them after every strip costs a pass over the whole
   * panorama each time.
   */
  private strips(rt: THREE.WebGLRenderTarget, from: number, to: number, n: number) {
    const r = this.renderer;
    const before = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    rt.scissorTest = true;
    for (let t = from; t < to; t++) {
      // (the storage for every level is made with the first draw, so that one must ask for them too)
      rt.texture.generateMipmaps = t === n - 1 || !(rt as any).__levels;
      (rt as any).__levels = true;
      const x0 = Math.round((t * rt.width) / n), x1 = Math.round(((t + 1) * rt.width) / n);
      rt.scissor.set(x0, 0, x1 - x0, rt.height);
      r.setRenderTarget(rt);
      r.render(this.scene, this.cam);
    }
    rt.scissorTest = false;
    r.setRenderTarget(before);
    r.autoClear = auto;
  }

  /** The sky for `key`, baked whole on first use (behind the loader: a cut to it then costs nothing). */
  get(key: string, p: SkyBakeParams) {
    let L = this.baked.get(key);
    if (L) return L;
    L = { p, air: this.target(AW, AH), cloud: this.target(W, H), at: 0, now: 0 };
    this.setup(this.airMat, L, 0);
    this.strips(L.air, 0, 1, 1);
    this.setup(this.cloudMat, L, 0);
    this.strips(L.cloud, 0, TILES, TILES);
    this.baked.set(key, L);
    return L;
  }

  /** Shows `key`'s sky. Its cumulus are where they were when it was last shown. */
  show(key: string, p: SkyBakeParams) {
    const L = this.get(key, p);
    if (this.active !== L) {
      // (a bake under way belonged to the look that is leaving)
      if (this.next) { this.spare = this.next.rt; this.next = null; }
      this.active = L;
    }
    this.spare ??= this.target(W, H);
    this.place();
    return L;
  }

  private place() {
    const L = this.active!, u = this.uniforms, n = this.next;
    u.uAir.value = L.air.texture;
    u.uCloudA.value = L.cloud.texture;
    u.uDriftA.value.set(L.p.wind[0] * (L.now - L.at), L.p.wind[1] * (L.now - L.at));
    const ready = n && n.strips >= STRIPS;
    u.uCloudB.value = ready ? n!.rt.texture : L.cloud.texture;
    if (ready) u.uDriftB.value.set(L.p.wind[0] * (L.now - n!.at), L.p.wind[1] * (L.now - n!.at)); else u.uDriftB.value.copy(u.uDriftA.value);
    u.uCloudMix.value = ready && n!.fade >= 0 ? THREE.MathUtils.smoothstep(L.now, n!.fade, n!.fade + FADE) : 0;
  }

  /**
   * Once a frame: the wind carries the cumulus on, and the next moment is baked a strip at a time, in step with
   * the clock, so it is whole just before its fade begins. `bake` false: no strip this frame (another piece of
   * work has it). `whole`: the pending bake is finished now (review frames).
   */
  update(dt: number, bake = true, whole = false) {
    const L = this.active;
    this.drawn = 0;
    if (!L || this.still) return;
    L.now += Math.min(dt, 0.25);
    // (left far behind, by a tab that slept: the bake is taken to stand where the clock is)
    if (L.now - L.at > SPAN * 1.5) { L.at = L.now; if (this.next) { this.spare = this.next.rt; this.next = null; } }
    if (!this.next && this.spare) { this.next = { rt: this.spare, at: L.at + SPAN, strips: 0, from: L.now, fade: -1 }; this.spare = null; }
    const n = this.next;
    if (n) {
      if (n.strips < STRIPS) {
        // due by the middle of the span, less the fade's first half
        const due = Math.max(n.at - SPAN / 2 - FADE / 2 - 1 - n.from, 1);
        const want = whole ? STRIPS : Math.min(STRIPS, Math.ceil(((L.now - n.from) / due) * STRIPS));
        const to = whole ? STRIPS : bake ? Math.min(want, n.strips + (want - n.strips > 24 ? 2 : 1)) : n.strips;
        if (to > n.strips) {
          this.setup(this.cloudMat, L, n.at);
          this.strips(n.rt, n.strips, to, STRIPS);
          this.drawn = to - n.strips;
          n.strips = to;
        }
      }
      if (n.strips >= STRIPS) {
        if (n.fade < 0) n.fade = Math.max(L.now, n.at - SPAN / 2 - FADE / 2);
        if (L.now >= n.fade + FADE) { this.spare = L.cloud; L.cloud = n.rt; L.at = n.at; this.next = null; }
      }
    }
    this.place();
  }
}

/**
 * The dome: the clear air, the cumulus over it where the wind has carried them, the sun's disc where no cloud
 * covers it, and the night sky.
 */
/** how strongly the city's own light glows in the night sky and under the cumulus (0: as the sky was first drawn) */
export const CITY_GLOW = { value: 0 };
export function panoramaSky(u: { uNight: { value: number }; uSunDir: { value: THREE.Vector3 }; uSunCol: { value: THREE.Color }; uGlow: { value: number }; uAlps: { value: number }; uGroundAir: { value: number }; uNightAir: { value: THREE.Color } } & SkyPanorama['uniforms']) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...(u as unknown as Record<string, THREE.IUniform>), uCityGlow: CITY_GLOW },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform float uCityGlow;
      uniform sampler2D uAir; uniform sampler2D uCloudA; uniform sampler2D uCloudB; uniform vec2 uDriftA; uniform vec2 uDriftB; uniform float uCloudMix;
      uniform float uNight; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow; uniform float uAlps; uniform float uGroundAir; uniform vec3 uNightAir;
      varying vec3 vDir;
      float starHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      // The night over a city: a deep sky that the city's own light lifts toward the horizon, few stars and none
      // low down, the moon where the day's sun stands (the night's shadows are laid from there), and the cumulus
      // lit from below by the streets, silver toward the moon. clear: how much of the sky the cumulus let through.
      vec3 nightSky(vec3 d, float clear) {
        float up = max(d.y, 0.0), s = max(dot(d, uSunDir), 0.0);
        // (the city's glow: the haze over a lit city of a million and a half, warm and wide, highest at the horizon)
        vec3 sky = mix(vec3(0.0075, 0.011, 0.024), vec3(0.003, 0.0048, 0.012), pow(up, 0.6)) + uNightAir * (exp(-up * 6.0) + uCityGlow * (1.2 * exp(-up * 9.0) + 0.35 * exp(-up * 2.4)));
        vec3 g = d * 170.0, id = floor(g);
        vec3 f = fract(g) - 0.5 - (vec3(starHash(id), starHash(id + 7.7), starHash(id + 3.1)) - 0.5) * 0.6;
        float mag = pow(starHash(id + 19.3), 36.0);
        sky += mix(vec3(1.0, 0.86, 0.7), vec3(0.75, 0.86, 1.0), starHash(id + 5.5)) * (mag * 2.2 * exp(-dot(f, f) * 70.0) * smoothstep(0.06, 0.5, up));
        const vec3 moonC = vec3(1.0, 0.95, 0.86);
        sky += moonC * (0.05 * pow(s, 900.0) + 0.012 * pow(s, 60.0));
        vec3 cloud = uNightAir * ((0.22 + 0.5 * exp(-up * 5.0)) * (1.0 + 1.4 * uCityGlow)) + vec3(0.004, 0.006, 0.012) + moonC * (0.02 * pow(s, 10.0) + 0.05 * pow(s, 80.0) * clear);
        sky = sky * clear + cloud * (1.0 - clear);
        // the moon itself: three quarters of a degree across (a long lens), a little past full, its seas as soft stains
        vec3 mr = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir)), mu = cross(uSunDir, mr);
        vec2 mp = vec2(dot(d, mr), dot(d, mu)) / 0.0068;
        float m1 = length(mp), fw = fwidth(m1) + 1e-4;
        if (s > 0.9 && m1 < 1.0 + fw) {
          vec3 n = vec3(mp, sqrt(max(1.0 - m1 * m1, 0.0)));
          float lit = smoothstep(-0.08, 0.3, dot(n, normalize(vec3(-0.5, 0.3, 0.8))));
          float sea = 0.5 + 0.5 * sin(mp.x * 4.1 + sin(mp.y * 3.3) * 1.7) * sin(mp.y * 3.7 + 1.0);
          sky = mix(sky, moonC * (4.5 * lit * mix(0.72, 1.0, sea) * (0.75 + 0.25 * n.z)) + sky * (1.0 - lit), clear * (1.0 - smoothstep(1.0 - fw, 1.0 + fw, m1)));
        }
        return mix(uNightAir, sky, smoothstep(0.0, 0.03, d.y));
      }
      ${FAR_AIR}
      // the Alps from the plain: the height of a ridge line (degrees above the horizon) at a bearing from north (rad)
      float ridge(float a, float seed, float rough) {
        float h = 0.0, f = 5.0, w = 0.5;
        for (int i = 0; i < 6; i++) { h += w * abs(sin(a * f + seed + 1.7 * sin(a * f * 0.43 + seed))); f *= 1.93; w *= rough; seed += 2.1; }
        return h;
      }
      const float RE = 6360.0, HC = ${SHELL.toFixed(1)}, K = ${PANO_K.toFixed(1)};
      vec2 panoUv(vec3 d) {
        float el = asin(clamp(d.y, 0.0, 1.0));
        return vec2(fract(atan(d.z, d.x) / 6.2831853), log(1.0 + el / 1.5707963 * (exp(K) - 1.0)) / K);
      }
      // the cumulus of a bake, seen along d after the wind has carried them drift (km): the place on the cloud
      // layer that d meets was that far upwind when the bake was made, and the bake is read toward there
      vec4 cumulus(sampler2D pano, vec3 d, vec2 drift, float lod) {
        float sy = max(d.y, 0.0), c = 2.0 * RE * HC + HC * HC;
        float t = c / (RE * sy + sqrt(RE * RE * sy * sy + c));
        vec2 q = d.xz * t - drift;
        vec3 from = normalize(vec3(q.x, HC - dot(q, q) / (2.0 * (RE + HC)), q.y));
        return textureLod(pano, panoUv(from), lod);
      }
      void main() {
        vec3 d = normalize(vDir);
        // (the level by hand: the angle jumps once round the compass, and there the screen's own measure fails)
        float lod = log2(max(length(fwidth(d)) * ${(W / (2 * Math.PI)).toFixed(1)}, 1.0));
        vec3 air = textureLod(uAir, panoUv(d), max(lod - ${Math.log2(W / AW).toFixed(2)}, 0.0)).rgb;
        if (uAlps > 0.0 && d.y < 0.07) {
          // north of the city on a clear day: the Prealps, and behind them the high chain with its snow, each a
          // shade of the air it is seen through (60 and 110 km of it), the further the paler
          float a = atan(d.x, -d.z), el = degrees(asin(clamp(d.y, -1.0, 1.0)));
          float span = smoothstep(1.9, 1.1, abs(a + 0.12));
          float soft = length(fwidth(d)) * 57.3 * 1.2 + 0.004;
          float hi = (1.2 + 3.1 * ridge(a, 0.3, 0.52) + 1.4 * exp(-pow((a + 1.05) / 0.16, 2.0))) * span;   // (the Monte Rosa group stands highest, west of north-west)
          float lo = (0.6 + 2.1 * ridge(a * 1.7, 4.1, 0.46)) * span;
          float sunSide = 0.5 + 0.5 * dot(normalize(uSunDir.xz), vec2(sin(a), -cos(a)));
          vec3 snow = air * 1.02 + uSunCol * (0.035 + 0.05 * (1.0 - sunSide));
          vec3 far = mix(air * vec3(0.72, 0.8, 0.94), snow, smoothstep(hi * 0.5, hi * 0.82, el) * 0.8);
          air = mix(air, far, uAlps * 0.75 * (1.0 - smoothstep(hi - soft, hi + soft, el)));
          air = mix(air, air * vec3(0.66, 0.74, 0.88), uAlps * 0.6 * (1.0 - smoothstep(lo - soft, lo + soft, el)));
        }
        vec4 cu = cumulus(uCloudA, d, uDriftA, lod);
        if (uCloudMix > 0.0) cu = mix(cu, cumulus(uCloudB, d, uDriftB, lod), uCloudMix);
        float s = max(dot(d, uSunDir), 0.0);
        // (never a cloud across the sun itself: the street's light comes from there)
        float open = smoothstep(0.93, 0.9985, s);
        cu = mix(cu, vec4(0.0, 0.0, 0.0, 1.0), open * open);
        vec3 day = air * cu.a + cu.rgb;
        // the disc (half a degree across, darker toward its limb) inside its aureole
        float disc = smoothstep(0.999962, 0.99998, s);
        day += uSunCol * uGlow * cu.a * (120.0 * disc * (0.55 + 0.45 * smoothstep(0.99998, 0.999995, s)) + 2.2 * pow(s, 900.0) + 0.35 * pow(s, 90.0));
        if (uGroundAir > 0.5) {
          // at the horizon and below it: air too deep to see through, which is what the far ground closes to
          day = mix(farAir(uAir, d), day, smoothstep(0.0, 0.03, d.y));
        } else day = mix(day, day * vec3(0.62, 0.6, 0.58), smoothstep(0.0, -0.1, d.y));
        gl_FragColor = vec4(uNight > 0.0 ? mix(day, nightSky(d, cu.a), uNight) : day, 1.0);
      }`,
  });
}
