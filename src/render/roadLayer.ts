import { LOOK, LOOK_TEX } from './look/lookKit';
import * as THREE from 'three';
import type { MarkBuffers, RoadMarks } from '../city/roadMarks';
import { MarkMesh, PAINT } from '../city/roadMarks';
import { rand } from '../city/geomUtil';
import { tiled } from './cityNext';
import type { View } from './cull';
import { ROAD } from './streetMaterial';

// What lies on the roadway of the redesign (?v=next): the street-aligned strips (lane lines, wheel tracks, oil,
// sealed cracks, trenches, patches, covers and drains) and the paint laid across the street (zebras, stop lines,
// arrows, bays, bus boxes). Geometry and rules: src/city/roadMarks.ts. Both are drawn after the flat ground and
// before anything that stands on it, blended, without writing depth: like the ground's own paint they are ordered,
// never depth-tested against the street, so there is nothing for them to fight with. Every edge is the share of
// the pixel it covers (no cut-outs), so thin lines fade with distance instead of crawling.

const COMMON = /* glsl */ `
  varying vec4 vUv; varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec2 vXZ;
  uniform vec4 uRoadA; uniform vec3 uSkyFill;
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float fh(vec2 i) { i = mod(i, 1024.0); vec3 p3 = fract(vec3(i.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float fnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), u.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), u.x), u.y); }
  // share of a pixel 'aa' wide, centred d from the middle of a band of half-width hw, that the band covers
  float cover(float d, float hw, float aa) { return clamp((min(d + aa * 0.5, hw) - max(d - aa * 0.5, -hw)) / aa, 0.0, 1.0); }
  vec3 pm = vec3(0.0); float al = 0.0; float rm = 0.0;
  void lay(vec3 c, float a, float r) { a = clamp(a, 0.0, 1.0); pm = pm * (1.0 - a) + c * a; rm = rm * (1.0 - a) + r * a; al = al * (1.0 - a) + a; }
  // how much of a painted mark is left: worn through in patches, more where 'age' is high; its mean beyond the
  // distance at which a patch is a pixel
  float kept(vec2 xz, float age, float px) {
    float w = fnoise(xz * 1.9 + 4.0) * 0.55 + fnoise(xz * 11.0) * 0.3 + fnoise(xz * 37.0) * 0.15;
    return mix(smoothstep(age - 0.13, age + 0.13, w), clamp(1.15 - age * 1.3, 0.0, 1.0), smoothstep(0.02, 0.09, px));
  }
  // road paint: never clean. White gone grey, yellow gone ochre, blue gone slate
  vec3 paintTone(float kind, vec2 xz) {
    vec3 c = kind < 0.5 ? vec3(0.5, 0.495, 0.47) : kind < 1.5 ? vec3(0.07, 0.17, 0.42) : vec3(0.55, 0.36, 0.035);
    return c * (0.78 + 0.3 * fnoise(xz * 2.3 + 9.0)) * (0.9 + 0.2 * fnoise(xz * 23.0));
  }
`;

function baseMaterial(key: string, body: string, extraUniforms: Record<string, THREE.IUniform> = {}, head = '') {
  const m = new THREE.MeshPhysicalMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, envMapIntensity: 0.6, specularIntensity: 0.4 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uRoadA = ROAD.uRoadA; s.uniforms.uSkyFill = ROAD.uSkyFill;
    for (const [k, v] of Object.entries(extraUniforms)) s.uniforms[k] = v;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 muv; attribute vec4 ma; attribute vec4 mb; attribute vec4 mc;\nvarying vec4 vUv; varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec2 vXZ;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUv = muv; vA = ma; vB = mb; vC = mc; vXZ = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + head)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + body + `
        if (al < 0.004) discard;
        diffuseColor = vec4(pm / al, al);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(rm / max(al, 1e-4), 0.05, 1.0);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= uSkyFill;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** (the look work) Photographed lids, grates and breaks from the decal array: colour times coverage in rgb, coverage in a. */
const DECAL_HEAD = /* glsl */ `
  #define LOOK_DECALS
  uniform sampler2DArray uDecalC;
  // p: metres from the decal's centre along and across the street; nothing is read outside its rectangle
  vec4 decal(vec2 p, vec2 size, float layer) {
    vec2 uv = p / size + 0.5;
    vec2 dx = dFdx(p) / size, dy = dFdy(p) / size;
    if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec4(0.0);
    return textureGrad(uDecalC, vec3(uv, layer), dx, dy);
  }
  void layDecal(vec4 d, float tone, float k, float r) { if (d.a > 0.004) lay(d.rgb / d.a * tone, d.a * k, r); }
`;

/** Everything that runs along the street. vUv: metres along, metres across (right positive), no kerb left / right. */
const STRIP = /* glsl */ `
  float u = vUv.x, v = vUv.y;
  float aaU = max(fwidth(u), 1e-4), aaV = max(fwidth(v), 1e-4), px = max(aaU, aaV);
  float kl = vA.x, kr = vA.y, live = step(0.5, vA.z);
  // (a per-street constant arrives interpolated and wobbles in its last bits from pixel to pixel: round it before hashing)
  float seed = floor(vA.w * 1024.0 + 0.5) / 1024.0;
  float flags = floor(vC.x + 0.5), cA = vC.y, cB = vC.z, wearK = vC.w;
  float inside = cover(v - (kr - kl) * 0.5, (kr + kl) * 0.5 - 0.04, aaV);
  float nearK = 1.0 - smoothstep(0.03, 0.12, px);          // decimetre things drawn
  vec3 tar = vec3(0.011, 0.011, 0.012);
  vec3 base = vec3(uRoadA.x) * mix(vec3(1.0), vec3(0.88, 1.0, 1.16), uRoadA.y);
  float grain = 1.0 + 0.2 * (fnoise(vXZ * 31.0) - 0.5) * (1.0 - smoothstep(0.008, 0.03, px));
  float s1 = seed * 91.7;

  // ---- wheel tracks: rubber and polish where the tyres run, a dark drip line between them
  float tA = min(abs(v - cA - 0.78), abs(v - cA + 0.78)), tB = min(abs(v - cB - 0.78), abs(v - cB + 0.78));
  float oA = abs(v - cA), oB = abs(v - cB);
  if (vB.w >= vB.z && vB.y > 2.0) {
    // marked lanes: every lane between two lines (or a line and the kerb side) has its own pair of tracks
    float lc = vB.x + (clamp(floor((v - vB.x) / vB.y), vB.z - 1.0, vB.w) + 0.5) * vB.y;
    tA = tB = abs(abs(v - lc) - 0.78); oA = oB = abs(v - lc);
  }
  float track = max(exp(-tA * tA / 0.13), exp(-tB * tB / 0.13));
  float along = 0.45 + 0.55 * fnoise(vec2(u * 0.045, s1));
  lay(base * 0.6, 0.42 * track * along * wearK, 0.56);
  float oil = max(exp(-oA * oA / 0.07), exp(-oB * oB / 0.07)) * fnoise(vec2(u * 0.21, s1 + 3.0)) * (0.6 + 0.4 * fnoise(vec2(u * 0.9, v * 1.3)));
  lay(vec3(0.014, 0.013, 0.012), 0.3 * oil * wearK, 0.5);

  // ---- a trench reinstated along the street: a long strip of another asphalt, its edges sealed
  {
    float cell = floor(u / 61.0);
    vec4 h = vec4(h21(vec2(cell, s1)), h21(vec2(cell, s1 + 1.3)), h21(vec2(cell, s1 + 2.9)), h21(vec2(cell, s1 + 4.1)));
    if (h.x < 0.46) {
      float len = 12.0 + 30.0 * h.z, uc = cell * 61.0 + 6.0 + len * 0.5 + (49.0 - len) * h.w;
      float hw = 0.27 + 0.22 * h.y, v0 = mix(-kl + 0.5 + hw, kr - 0.5 - hw, h21(vec2(cell, s1 + 7.7))) + 0.05 * (fnoise(vec2(u * 0.7, s1)) - 0.5);
      float du = abs(u - uc) - len * 0.5, dv = abs(v - v0) - hw, sd = max(du, dv);
      float fill = cover(u - uc, len * 0.5, aaU) * cover(v - v0, hw, aaV);
      vec3 tone = h.w < 0.6 ? base * 0.7 : base * 1.3 + 0.006;
      lay(tone * grain, 0.5 * fill * wearK, h.w < 0.6 ? 0.8 : 0.95);
      lay(tar, 0.9 * cover(sd + 0.01, 0.02, px) * step(sd, 0.03) * smoothstep(0.2, 0.5, fnoise(vec2(u * 0.9, v * 0.9 + s1))) * wearK * (1.0 - smoothstep(0.06, 0.2, px)), 0.86);
    }
  }
  // ---- a cut across the street
  {
    float cell = floor((u + 23.0) / 83.0);
    float h = h21(vec2(cell, s1 + 11.0));
    if (h < 0.36) {
      float uc = cell * 83.0 - 23.0 + 12.0 + 59.0 * h21(vec2(cell, s1 + 12.0)), hw = 0.3 + 0.25 * h21(vec2(cell, s1 + 13.0));
      float reach = h21(vec2(cell, s1 + 14.0));
      float v1 = reach < 0.5 ? kr : mix(-kl * 0.2, kr * 0.6, reach);
      float mid = (v1 - kl) * 0.5, hv = (v1 + kl) * 0.5 - 0.15;
      float du = abs(u - uc + 0.04 * (fnoise(vec2(v * 0.8, s1)) - 0.5)) - hw, dv = abs(v - mid) - hv, sd = max(du, dv);
      lay(base * 0.7 * grain, 0.5 * cover(u - uc, hw, aaU) * cover(v - mid, hv, aaV) * wearK, 0.8);
      lay(tar, 0.9 * cover(sd + 0.01, 0.02, px) * step(sd, 0.03) * wearK * (1.0 - smoothstep(0.06, 0.2, px)), 0.86);
    }
  }
  // ---- patches: rectangles cut square to the street and filled
  for (int q = 0; q < 2; q++) {
    float per = q == 0 ? 19.0 : 37.0, so = s1 + float(q) * 17.0;
    float cell = floor(u / per);
    vec4 h = vec4(h21(vec2(cell, so + 21.0)), h21(vec2(cell, so + 22.0)), h21(vec2(cell, so + 23.0)), h21(vec2(cell, so + 24.0)));
    if (h.x < 0.34) {
      vec2 hs = vec2(0.6 + 2.2 * h.y * h.y, 0.45 + 1.0 * h.z);
      float uc = cell * per + hs.x + (per - 2.0 * hs.x) * h.w, v0 = mix(-kl + hs.y + 0.3, kr - hs.y - 0.3, h21(vec2(cell, so + 25.0)));
      float sd = max(abs(u - uc) - hs.x, abs(v - v0) - hs.y);
      vec3 tone = h.y < 0.7 ? base * 0.68 : base * 1.28 + 0.005;
      lay(tone * grain, 0.5 * cover(u - uc, hs.x, aaU) * cover(v - v0, hs.y, aaV) * wearK, 0.82);
      lay(tar, 0.9 * cover(sd + 0.008, 0.018, px) * step(sd, 0.03) * smoothstep(0.25, 0.5, fnoise(vec2(u * 1.3 + so, v * 1.3))) * wearK * (1.0 - smoothstep(0.06, 0.2, px)), 0.86);
    }
  }
  // ---- cracks sealed with a band of tar, wandering along the street
  for (int q = 0; q < 2; q++) {
    float so = s1 + 40.0 + float(q) * 9.0;
    float cell = floor((u + float(q) * 19.0) / 47.0);
    float h = h21(vec2(cell, so));
    if (h < 0.5) {
      float uc = (cell + 0.5) * 47.0 - float(q) * 19.0, len = 9.0 + 12.0 * h21(vec2(cell, so + 1.0));
      float v0 = mix(-kl + 0.7, kr - 0.7, h21(vec2(cell, so + 2.0))) + 0.5 * (fnoise(vec2(u * 0.19, so)) - 0.5) + 0.07 * (fnoise(vec2(u * 2.3, so)) - 0.5);
      float fade = smoothstep(len, len - 3.0, abs(u - uc));
      lay(tar, 0.92 * cover(v - v0, 0.014 + 0.012 * fnoise(vec2(u * 0.6, so + 5.0)), aaV) * fade * wearK * (1.0 - smoothstep(0.05, 0.16, px)), 0.86);
    }
  }
  // ---- covers: a round cast-iron lid in a collar of newer asphalt, or a small square one
  {
    float cell = floor((u + 7.0) / 29.0);
    vec3 h = vec3(h21(vec2(cell, s1 + 51.0)), h21(vec2(cell, s1 + 52.0)), h21(vec2(cell, s1 + 53.0)));
    if (h.x < 0.62) {
      float uc = cell * 29.0 - 7.0 + 3.0 + 23.0 * h.y;
      float v0 = h.z < 0.4 ? cA : h.z < 0.7 ? cB + 0.78 : mix(-kl + 0.9, kr - 0.9, h.z);
      v0 = clamp(v0, -kl + 0.7, kr - 0.7);
      vec2 d = vec2(u - uc, v - v0);
      float r = length(d);
      #ifdef LOOK_DECALS
      // (the look work) the lids are photographs from the decal array: two round ones in a collar of newer
      // asphalt, a square one filled with concrete, a double one
      float kind = h.x < 0.2 ? 0.0 : h.x < 0.36 ? 1.0 : h.x < 0.5 ? 2.0 : 3.0;
      vec2 lidSize = kind < 1.5 ? vec2(0.68) : kind < 2.5 ? vec2(0.74) : vec2(1.2, 0.84);
      if (kind < 1.5) lay(base * 0.62 * grain, 0.62 * cover(d.x, 0.55, aaU) * cover(d.y, 0.55, aaV) * wearK, 0.8);
      vec4 lidC = decal(d, lidSize, kind);
      // (the second round lid's ring is painted blue in its photograph: here it is iron like the first)
      if (kind > 0.5 && kind < 1.5) lidC.rgb = mix(vec3(dot(lidC.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.08, 0.97, 0.86), lidC.rgb, 0.15);
      // (and the first one's rust, an orange disc in this light, is taken half way to the same iron)
      else if (kind < 0.5) lidC.rgb = mix(vec3(dot(lidC.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.08, 0.97, 0.86), lidC.rgb, 0.5);
      // cast iron worn by tyres is paler than tarmac and shines; at the concrete lids' tone (0.5: at 0.85 one lay on
      // the tarmac like a pale card) a round lid was the tarmac's own value and could not be found from the car
      layDecal(lidC, kind < 1.5 ? 0.82 : 0.5, wearK, kind < 0.5 ? 0.32 : kind < 1.5 ? 0.4 : 0.55);
      #else
      if (h.x < 0.44) {
        float lid = cover(r, 0.305, px), collar = cover(d.x, 0.55, aaU) * cover(d.y, 0.55, aaV);
        lay(base * 0.7 * grain, 0.5 * collar * wearK, 0.8);
        // the lid's tread: a waffle of raised studs, a ring where it sits in its frame
        vec2 g = d / 0.055;
        float stud = step(0.42, abs(fract(g.x) - 0.5)) + step(0.42, abs(fract(g.y) - 0.5));
        float ring = smoothstep(0.02, 0.0, abs(r - 0.265));
        vec3 iron = vec3(0.03, 0.027, 0.024) * (1.0 + nearK * (0.9 * (1.0 - min(stud, 1.0)) - 0.5 * ring));
        lay(iron, lid * wearK, 0.52 - 0.12 * nearK * (1.0 - min(stud, 1.0)));
      } else {
        vec2 hs = vec2(0.3, 0.2);
        float lid = cover(d.x, hs.x, aaU) * cover(d.y, hs.y, aaV);
        float tread = step(0.5, fract((d.x + d.y) / 0.05)) * step(0.5, fract((d.x - d.y) / 0.05));
        lay(vec3(0.034, 0.031, 0.028) * (1.0 + nearK * (0.8 * tread - 0.2)), lid * wearK, 0.5);
      }
      #endif
    }
  }
  #ifdef LOOK_DECALS
  // ---- tarmac broken through to its bed, here and there in a wheel path (grey: the picture's gravel is a yellow stone)
  {
    float cell = floor((u + 3.0) / 43.0);
    vec3 h = vec3(h21(vec2(cell, s1 + 61.0)), h21(vec2(cell, s1 + 62.0)), h21(vec2(cell, s1 + 63.0)));
    if (h.x < 0.38) {
      vec2 d = vec2(u - (cell * 43.0 - 3.0 + 5.0 + 33.0 * h.y), v - clamp((h.z < 0.5 ? cA : cB) + (h.z - 0.5) * 1.6, -kl + 0.8, kr - 0.8));
      vec4 br = decal(d, vec2(0.8 + 0.7 * h.y), 5.0 + floor(h.z * 3.99));
      br.rgb = vec3(dot(br.rgb, vec3(0.3, 0.59, 0.11))) * vec3(0.5, 0.5, 0.49);
      // (a break in the tarmac shows the grey stone under it, a third as bright as its
      // photograph: at the picture's own sand colour, five times the tarmac's, each read as a splash of paint)
      layDecal(br, 0.36, wearK, 0.9);
    }
  }
  #endif
  // ---- drains at the foot of each kerb, every twenty-odd metres
  {
    float per = 23.0, du = mod(u + seed * per, per) - per * 0.5;
    float slots = step(0.5, fract(du / 0.07));
    vec3 iron = vec3(0.028, 0.026, 0.024) * (1.0 - nearK * 0.75 * slots);
    float along2 = cover(du, 0.25, aaU);
    #ifdef LOOK_DECALS
    // (the look work) a photographed cast-iron grate at the foot of each kerb
    layDecal(decal(vec2(du, v - (kr - 0.26)), vec2(0.52, 0.36), 4.0), 0.7, (1.0 - step(0.01, vUv.w)) * wearK, 0.5);
    layDecal(decal(vec2(-du, -v - (kl - 0.26)), vec2(0.52, 0.36), 4.0), 0.7, (1.0 - step(0.01, vUv.z)) * wearK, 0.5);
    #else
    lay(iron, along2 * cover(v - (kr - 0.24), 0.17, aaV) * (1.0 - step(0.01, vUv.w)) * wearK, 0.5);
    lay(iron, along2 * cover(v + (kl - 0.24), 0.17, aaV) * (1.0 - step(0.01, vUv.z)) * wearK, 0.5);
    #endif
  }

  // ---- paint: lane lines (three metres on, four and a half off), a solid centre line on main streets, edge lines
  {
    float lat0 = vB.x, L = vB.y, iLo = vB.z, iHi = vB.w;
    float solid = mod(flags, 2.0), edgeR = mod(floor(flags / 2.0), 2.0), edgeL = mod(floor(flags / 4.0), 2.0);
    float age = 0.3 + 0.3 * fnoise(vec2(u * 0.02, s1)) + 0.22 * track;
    float keep = kept(vXZ, age, px);
    float dash = cover(mod(u, 7.5) - 1.5, 1.5, aaU);
    vec3 white = paintTone(0.0, vXZ);
    if (iHi >= iLo) {
      float i = clamp(floor((v - lat0) / L + 0.5), iLo, iHi);
      float line = cover(v - (lat0 + i * L), 0.06, aaV);
      float on = (solid > 0.5 && abs(lat0 + i * L) < 0.01) ? 1.0 : dash;
      lay(white, line * on * keep * live, 0.62);
    }
    float e = edgeR * cover(v - (kr - 0.42), 0.06, aaV) * (1.0 - step(0.01, vUv.w)) + edgeL * cover(v + (kl - 0.42), 0.06, aaV) * (1.0 - step(0.01, vUv.z));
    lay(white, e * keep * live, 0.62);
  }
  al *= inside; pm *= inside; rm *= inside;
`;

/** Everything painted across the street or at a spot. vUv: metres across the quad's axis, metres along it. */
const PAINTED = /* glsl */ `
  float x = vUv.x, y = vUv.y;
  float aaX = max(fwidth(x), 1e-4), aaY = max(fwidth(y), 1e-4), px = max(aaX, aaY);
  float kind = floor(vA.x + 0.5), hw = vA.y, hl = vA.z, seed = floor(vA.w * 1024.0 + 0.5) / 1024.0;
  // tyres cross a marking in lanes: worn in bands along the traffic
  float bands = fnoise(vec2(x * 0.55 + seed * 31.0, y * 0.05));
  float age = 0.3 + 0.26 * seed + 0.32 * smoothstep(0.35, 0.75, bands);
  if (kind < 1.5) {
    // zebra: whole bars lying along the traffic, laid from the middle out (vB: the first bar's centre across, the pitch,
    // a bar's half-width, the count); where tram tracks cross it (vC: each track's offset across and how fast that
    // changes along) the rails' heads and grooves stay bare steel, the setts between them painted
    float k = clamp(floor((x - vB.x) / vB.y + 0.5), 0.0, vB.w - 1.0);
    float bar = cover(x - (vB.x + k * vB.y), vB.z, aaX) * cover(y, hl, aaY);
    for (int i = 0; i < 2; i++) {
      float o = i == 0 ? vC.x : vC.z, sl = i == 0 ? vC.y : vC.w;
      if (o < 90.0) bar *= 1.0 - cover(abs(abs(x - (o + sl * y)) - 0.7225 * sqrt(1.0 + sl * sl)), 0.065, aaX);
    }
    lay(paintTone(0.0, vXZ), bar * kept(vXZ, age, px), 0.6);
  } else if (kind < 2.5) {
    lay(paintTone(0.0, vXZ), cover(x, hw, aaX) * cover(y, hl - 0.02, aaY) * kept(vXZ, age, px), 0.6);
  } else if (kind < 3.5) {
    // an arrow (or a word) from the atlas: eight cells in a row
    vec2 uv = vec2((clamp(x / (2.0 * hw) + 0.5, 0.02, 0.98) + vB.x) / 8.0, clamp(y / hl, 0.0, 1.0));
    lay(paintTone(0.0, vXZ), texture2D(uGlyphs, uv).r * kept(vXZ, age - 0.12, px), 0.6);
  } else if (kind < 4.5) {
    // a row of parking bays: a line on the traffic side, a tick at the end of every bay (vB.z apart; a lone bay with
    // no pitch given has its two). The city repaints its blue lines often: less worn than the old white paint
    float xs = x * vB.y;
    float ty = vB.z > 0.5 ? (0.5 - abs(fract((y + hl) / vB.z) - 0.5)) * vB.z : abs(abs(y) - hl);
    float line = max(cover(xs + hw - 0.07, 0.06, aaX) * cover(y, hl + 0.06, aaY), cover(ty, 0.06, aaY) * cover(xs + 0.15, hw - 0.15, aaX) * cover(y, hl + 0.06, aaY));
    lay(paintTone(vB.x, vXZ), line * kept(vXZ, age - 0.18, px), 0.6);
  } else if (kind < 5.5) {
    // a bus stop: a yellow box at the kerb, zigzags at its ends, BUS in the middle
    float xs = x * vB.y;
    float box = max(cover(xs + hw - 0.07, 0.07, aaX) * cover(y, hl, aaY), cover(abs(y) - hl + 0.07, 0.07, aaY) * cover(x, hw, aaX));
    float t = abs(y) - 2.6;
    float zig = cover(xs - (abs(fract(t / 1.6) - 0.5) * 4.0 - 1.0) * (hw - 0.35), 0.075, aaX * 1.6) * step(0.0, t) * cover(y, hl - 0.1, aaY);
    vec2 uv = vec2((clamp(x / (2.0 * hw) + 0.5, 0.02, 0.98) + vB.x) / 8.0, clamp(y / 4.4 + 0.5, 0.0, 1.0));
    float word = texture2D(uGlyphs, uv).r * step(abs(y), 2.2);
    lay(paintTone(2.0, vXZ), max(max(box, zig), word) * kept(vXZ, age, px), 0.6);
  } else {
    // give way: a row of teeth, their points toward whoever arrives
    float tooth = abs(mod(x + hw, 0.7) - 0.35);
    float wd = 0.25 * clamp((y + hl) / (2.0 * hl), 0.0, 1.0);
    lay(paintTone(0.0, vXZ), cover(tooth, wd, aaX) * cover(y, hl, aaY) * cover(x, hw, aaX) * kept(vXZ, age, px), 0.6);
  }
`;

/** Arrows by movement (bit 1 straight, 2 left, 4 right) and the word BUS: eight cells, travel toward the top. */
function glyphAtlas(renderer: THREE.WebGLRenderer) {
  const W = 128, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W * 8; cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineJoin = 'round';
  const tri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => { g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.closePath(); g.fill(); };
  const straight = (cx: number, top: number) => { g.fillRect(cx - 11, top + 150, 22, 500 - top - 150); tri(cx, top, cx - 38, top + 170, cx + 38, top + 170); };
  /** a branch leaving the shaft at (cx, y0) and turning to the side `s` (-1 left, 1 right), its head at height yh */
  const turn = (cx: number, y0: number, yh: number, s: number) => {
    const tip = s < 0 ? 8 : W - 8, neck = tip - s * 50;
    g.lineWidth = 22; g.beginPath(); g.moveTo(cx, y0); g.quadraticCurveTo(cx, yh, neck + s * 2, yh); g.stroke();
    tri(tip, yh, neck, yh - 52, neck, yh + 52);
  };
  for (let k = 1; k < 8; k++) {
    g.save();
    g.translate(k * W, 0);
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    const S = k & 1, L = k & 2, R = k & 4;
    if (k === 7) {
      // (cell 7 is the word; the three-way arrow is never laid)
      g.translate(W / 2, H / 2); g.scale(0.58, 3.5);
      g.font = '700 96px "Schibsted Grotesk", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('BUS', 0, 4);
    } else {
      const cx = S ? (L && !R ? 80 : R && !L ? 48 : 64) : L && R ? 64 : L ? 92 : 36;
      if (S) straight(cx, 14);
      const y0 = 500, yh = S ? 330 : 140;
      if (!S) g.fillRect(cx - 11, yh + 60, 22, y0 - yh - 60);
      if (L) turn(cx, S ? 430 : yh + 70, yh, -1);
      if (R) turn(cx, S ? 430 : yh + 70, yh, 1);
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class RoadLayer {
  readonly group = new THREE.Group();
  private paintMat: THREE.Material;
  private stripMat: THREE.Material;
  stats: Record<string, number>;

  constructor(marks: RoadMarks, renderer: THREE.WebGLRenderer, private view?: View) {
    this.stats = { ...marks.stats };
    const stripMat = LOOK.decals
      ? baseMaterial('road-strip-v6-decals', STRIP, { uDecalC: LOOK_TEX.decalC }, DECAL_HEAD)
      : baseMaterial('road-strip-v6', STRIP);
    this.paintMat = baseMaterial('road-paint-v7', PAINTED, { uGlyphs: { value: glyphAtlas(renderer) } }, 'uniform sampler2D uGlyphs;\n');
    // (the paint across the street lies 8 mm up, over the tram bed's 4, pulled toward the eye as the bed is: a zebra
    // over the tracks is painted on the bed's setts)
    Object.assign(this.paintMat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    this.stripMat = stripMat;
    this.add(marks.strip, stripMat, -4.49);
    this.add(marks.paint, this.paintMat, -4.48);
    this.group.matrixAutoUpdate = false;
  }

  /** a tile of the map's marks, built after the start (src/city/mapTiles.ts) */
  addMarks(marks: RoadMarks) {
    for (const k of Object.keys(marks.stats)) this.stats[k] = (this.stats[k] ?? 0) + marks.stats[k];
    this.add(marks.strip, this.stripMat, -4.49);
    this.add(marks.paint, this.paintMat, -4.48);
  }

  private add(b: MarkBuffers, material: THREE.Material, order: number) {
    if (!b.index.length) return;
    const attrs: [string, THREE.BufferAttribute][] = [
      ['position', new THREE.BufferAttribute(b.position, 3)], ['muv', new THREE.BufferAttribute(b.uv, 4)],
      ['ma', new THREE.BufferAttribute(b.a, 4)], ['mb', new THREE.BufferAttribute(b.b, 4)], ['mc', new THREE.BufferAttribute(b.c, 4)],
    ];
    tiled(b.position, b.index, attrs, material, (m) => { m.receiveShadow = true; m.renderOrder = order; this.group.add(m); }, this.view);
  }

  /**
   * Bays for the simulation's parked cars (its layout, so every car stands in one), laid by rows (see bayRows): each
   * row one straight band along the kerb, a tick at the end of every bay. Blue (paid) on most streets, yellow
   * (residents) or white on the rest. `kerbRay(x, z, dx, dz, max)`: distance to the kerb.
   */
  setBays(spots: { x: number; z: number; h: number }[], kerbRay: (x: number, z: number, dx: number, dz: number, max: number) => number) {
    const mesh = new MarkMesh();
    const rows = bayRows(spots, kerbRay);
    let bays = 0;
    rows.forEach((r, n) => {
      const tone = rand(Math.floor(r.x0 / 70) * 131 + Math.floor(r.z0 / 70) * 17 + 5);
      const colour = tone < 0.64 ? 1 : tone < 0.86 ? 2 : 0;
      // (the band runs 8 cm past its end ticks, so that they are drawn whole)
      mesh.quad(r.x + r.rx * r.side * 0.09, r.z + r.rz * r.side * 0.09, r.dx, r.dz, BAY_HW, -r.hl - 0.08, r.hl + 0.08, [PAINT.bay, BAY_HW, r.hl, Math.floor(rand(n * 13 + 7) * 1024) / 1024], [colour, r.side, BAY_PITCH, 0]);
      bays += r.n;
    });
    this.add(mesh.out(), this.paintMat, -4.47);
    this.stats.bays = bays;
    this.stats.bayRows = rows.length;
  }
}

/** a parking bay's length along the kerb (a parked car and the gap the layout leaves, src/sim/parking.ts) and half its width */
export const BAY_PITCH = 5.06, BAY_HW = 1.05;

/**
 * The rows of bays the parked cars stand in. Cars whose bays lie in line along one kerb (parallel within 3.5 degrees,
 * within half a metre of one line, at most two empty bays apart) are one row; the row's line runs through their
 * mean, along the line between its end cars (each car stands a degree or two off the kerb, so a bay laid along each
 * car's own heading met its neighbours askew), and its bays are laid end to end from the first car to the last, the
 * empty ones between included. `side`: which side of the row's direction the kerb is on.
 */
export function bayRows(spots: { x: number; z: number; h: number }[], kerbRay: (x: number, z: number, dx: number, dz: number, max: number) => number) {
  const P = BAY_PITCH;
  // each car's axis, one way along (cars face either way)
  const ax = spots.map((s) => { let dx = Math.cos(s.h), dz = Math.sin(s.h); if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dz < 0)) { dx = -dx; dz = -dz; } return [dx, dz]; });
  const cells = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 16) + 4000) * 8000 + Math.floor(z / 16) + 4000;
  spots.forEach((s, i) => { const k = key(s.x, s.z); let c = cells.get(k); if (!c) cells.set(k, (c = [])); c.push(i); });
  const parent = spots.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  spots.forEach((s, i) => {
    const [dx, dz] = ax[i];
    for (let gi = -1; gi <= 1; gi++) for (let gj = -1; gj <= 1; gj++) for (const j of cells.get(key(s.x + gi * 16, s.z + gj * 16)) ?? []) {
      if (j <= i) continue;
      const o = spots[j], ex = o.x - s.x, ez = o.z - s.z;
      if (Math.abs(dx * ax[j][1] - dz * ax[j][0]) > 0.061) continue;
      if (Math.abs(ex * -dz + ez * dx) > 0.5 || Math.abs(ex * dx + ez * dz) > 3 * P + 0.6) continue;
      parent[find(j)] = find(i);
    }
  });
  const groups = new Map<number, number[]>();
  spots.forEach((_, i) => { const r = find(i); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(i); });
  const rows: { x: number; z: number; dx: number; dz: number; rx: number; rz: number; hl: number; n: number; side: number; x0: number; z0: number }[] = [];
  for (const g of groups.values()) {
    // the row's direction: from its first car to its last along the first car's axis (or that axis, for one car)
    const [fx, fz] = ax[g[0]];
    g.sort((a, b) => (spots[a].x - spots[b].x) * fx + (spots[a].z - spots[b].z) * fz);
    const A = spots[g[0]], B = spots[g[g.length - 1]];
    let dx = fx, dz = fz;
    const L = Math.hypot(B.x - A.x, B.z - A.z);
    if (L > P * 0.9) { dx = (B.x - A.x) / L; dz = (B.z - A.z) / L; }
    let mx = 0, mz = 0;
    for (const i of g) { mx += spots[i].x; mz += spots[i].z; }
    mx /= g.length; mz /= g.length;
    let lo = Infinity, hi = -Infinity;
    for (const i of g) { const t = (spots[i].x - mx) * dx + (spots[i].z - mz) * dz; lo = Math.min(lo, t); hi = Math.max(hi, t); }
    const n = Math.max(1, Math.round((hi - lo) / P) + 1), mid = (lo + hi) / 2;
    const x = mx + dx * mid, z = mz + dz * mid, rx = -dz, rz = dx;
    const right = kerbRay(x, z, rx, rz, 4), left = kerbRay(x, z, -rx, -rz, 4);
    rows.push({ x, z, dx, dz, rx, rz, hl: (n * P) / 2, n, side: right <= left ? 1 : -1, x0: A.x, z0: A.z });
  }
  return rows;
}
