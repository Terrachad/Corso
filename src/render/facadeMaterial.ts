import * as THREE from 'three';
import { TABLE, bayTable } from '../city/facadeRules';
import type { PhotoSet } from './textures';
import { LOOK, LOOK_TEX } from './look/lookKit';
import { WALLS_PARS, WALLS_COLOR } from './look/wallsGlsl';
import { GROUND_GLSL, uGround, uGroundBox } from './world/groundTex';
import { STREAM_FADE } from './cityStream';
import { ROAD } from './streetMaterial';
import { WIND, WIND_GLSL } from './wind';

type Uniforms = { uNight: { value: number }; uTime: { value: number }; uFocus: { value: THREE.Vector3 }; uCut: { value: number } };

export interface FacadeInputs {
  plaster: PhotoSet;
  roof: PhotoSet;
  /** unit vector towards the sun, world space */
  sunDir: { value: THREE.Vector3 };
  /** shop-sign lettering, one name per row */
  signs: { value: THREE.Texture };
}

let bays: THREE.DataTexture | null = null;
/** The table of src/city/facadeRules.ts as a texture: the shader reads the very bytes the geometry worker read. */
export function bayTexture() {
  if (bays) return bays;
  bays = new THREE.DataTexture(bayTable(), TABLE, TABLE, THREE.RGBAFormat, THREE.UnsignedByteType);
  bays.minFilter = bays.magFilter = THREE.NearestFilter;
  bays.generateMipmaps = false;
  bays.needsUpdate = true;
  return bays;
}

/** the lamps of the rooms: 0 by day, 1 when the night has stood a while; it follows the night slowly (src/main.ts), so
 *  windows come on one after another as it falls */
export const LAMPS = { value: 0 };

const SHARED_PARS = /* glsl */ `
  uniform float uNight;
  uniform float uLamps;
  uniform vec3 uFocus;
  uniform float uCut;
  uniform vec3 uSunDir;
  float gSun = 1.0;      // the sun reaching this point past everything the shader itself draws (reveals, courses, sills)
  float gEnv = 1.0;      // how much of the sky reflection survives
  vec3 gMirror = vec3(0.0); // world direction in which the probe is read for a mirror (glass); zero: the plain reflection
  vec3 gEmit = vec3(0.0);
  vec3 gTn = vec3(0.0, 0.0, 1.0);   // normal in the surface frame (along, up, out)
  float gRough = 0.9;
  float gMetal = 0.0;
  float bayer4(vec2 p) {
    vec2 q = mod(floor(p), 4.0);
    float i = q.x + q.y * 4.0;
    return mod(i * 7.0 + floor(i / 4.0) * 5.0, 16.0) / 16.0 + 1.0 / 32.0;
  }
  float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float rnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
  }
  // 1 inside the rectangle (centre c, half size h), with an edge one pixel wide (aa in the same units)
  float inRect(vec2 p, vec2 c, vec2 h, float aa) {
    vec2 d = abs(p - c) - h;
    return clamp(0.5 - max(d.x, d.y) / max(aa, 1e-4), 0.0, 1.0);
  }
`;

const CUTAWAY = /* glsl */ `
  if (uCut > 0.5) {
    vec3 seg = uFocus - cameraPosition;
    float L = length(seg);
    vec3 dir = seg / L;
    vec3 rel = vWorld - cameraPosition;
    float t = dot(rel, dir);
    if (t > 0.0 && t < L - 5.0) {
      float d = length(rel - dir * t);
      // (the low follow camera looks along the street: only what stands right on the line of sight gives way)
      float r = 2.0 + t * 0.03;
      float rim = smoothstep(r, r - 0.35, d);
      if (bayer4(gl_FragCoord.xy) < rim) discard;
    }
  }`;

/** the sun mask and the sky-reflection mask enter three's own lighting here */
function hookLights(fragment: string) {
  return fragment
    .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin
      .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= gSun;'))
    .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps
      .replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', 'radiance += getIBLRadiance( geometryViewDir, dot( gMirror, gMirror ) > 0.5 ? normalize( geometryViewDir + normalize( ( viewMatrix * vec4( gMirror, 0.0 ) ).xyz ) ) : geometryNormal, material.roughness ) * gEnv;'));
}

/**
 * Walls and roofs of the redesign. A wall is one flat quad; everything cut into it is drawn here with true
 * parallax: each opening is a box whose reveals, sill and back plane (glass, closed shutters, a shop window, a
 * street door) are found by following the view ray into the wall, lit by the sun where the sun's own ray clears
 * the opening's edge, and occluded toward the inner corners. Behind the glass is a room. Whatever stands out from
 * the wall (courses, sills, balconies, the cornice) throws its shadow on it analytically, so the relief stays
 * crisp at any distance and under any sun.
 */
export function facadeMaterial(u: Uniforms, inp: FacadeInputs) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = u.uNight;
    s.uniforms.uLamps = LAMPS;
    s.uniforms.uFocus = u.uFocus;
    s.uniforms.uCut = u.uCut;
    s.uniforms.uSunDir = inp.sunDir;
    if (LOOK.walls) { s.uniforms.uTime = u.uTime; s.uniforms.uFacC = LOOK_TEX.facadeC; s.uniforms.uFacN = LOOK_TEX.facadeN; }
    s.uniforms.uStreamFade = STREAM_FADE.uniform;
    s.uniforms.uBays = { value: bayTexture() };
    // (a roof sees the whole sky, as the street does: in the shade it takes the street's share of the sky's light and
    // the city's warm bounce, ROAD.uSkyFill. Lit as a wall, a roof in a tower's shadow read a flat olive-grey slab)
    s.uniforms.uRoofFill = ROAD.uSkyFill;
    s.uniforms.uGround = uGround; s.uniforms.uGroundBox = uGroundBox;
    if (LOOK.walls) { s.uniforms.uBuildC = LOOK_TEX.buildingC; s.uniforms.uBuildN = LOOK_TEX.buildingN; s.uniforms.uGrime = LOOK_TEX.grime; if (LOOK.blind) s.uniforms.uSigns = inp.signs; }
    else {
      s.uniforms.uPlaster = inp.plaster.diff; s.uniforms.uPlasterN = inp.plaster.nor; s.uniforms.uPlasterA = inp.plaster.arm;
      s.uniforms.uRoof = inp.roof.diff; s.uniforms.uRoofN = inp.roof.nor; s.uniforms.uRoofA = inp.roof.arm;
    }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 facade;\nattribute vec4 fac2;\nvarying vec4 vFacade;\nvarying vec4 vFac2;\nvarying vec3 vWorld;\nvarying vec3 vNw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;\nvFac2 = fac2;\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNw = normal;');
    s.fragmentShader = hookLights(s.fragmentShader)
      .replace('#include <common>', `#include <common>
        ${SHARED_PARS}
        uniform sampler2D uBays;
        uniform vec3 uRoofFill;
        float gRoof = 0.0;     // 1 on a roof: it takes the open sky's share
        ${LOOK.walls ? '' : GROUND_GLSL}
        ${LOOK.walls ? WALLS_PARS : 'uniform sampler2D uPlaster; uniform sampler2D uPlasterN; uniform sampler2D uPlasterA; uniform sampler2D uRoof; uniform sampler2D uRoofN; uniform sampler2D uRoofA;'}
        varying vec4 vFacade;
        varying vec4 vFac2;
        varying vec3 vWorld;
        varying vec3 vNw;
        ${STREAM_FADE.glsl}
        // louvres of a shutter leaf: a shade factor and a tilt of the normal; fades out before it can shimmer
        float louvres(float y, float aa, out float tilt) {
          float q = y / 0.075;
          float f = fract(q);
          float keep = 1.0 - smoothstep(0.02, 0.06, aa);
          tilt = (f - 0.5) * keep;
          return mix(0.82, 0.62 + 0.5 * f, keep);
        }`)
      // (the blocks thin out pixel by pixel at the stream's edge)
      .replace('void main() {', 'void main() { if (streamGone(vWorld.xz)) discard;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUTAWAY}`)
      .replace('#include <color_fragment>', LOOK.walls ? WALLS_COLOR : /* glsl */ `#include <color_fragment>
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2)); // sRGB palette -> linear
        float kind = floor(vFacade.w + 0.5);
        vec3 Nw = normalize(vNw);
        vec3 Tw = abs(Nw.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(Nw.z, 0.0, -Nw.x));
        vec3 Bw = normalize(cross(Nw, Tw));
        vec3 Vw = normalize(vWorld - cameraPosition);
        vec3 Vt = vec3(dot(Vw, Tw), dot(Vw, Bw), dot(Vw, Nw));
        vec3 St = vec3(dot(uSunDir, Tw), dot(uSunDir, Bw), dot(uSunDir, Nw));
        float sunZ = max(St.z, 0.03);
        vec2 sunSlope = St.xy / sunZ;                  // where a ray toward the sun moves, per metre out from the wall
        float sunUp = St.z > 0.0 ? 1.0 : 0.0;
        if (kind < 3.5 || kind > 29.5) {
          // ---------------- walls
          float um = dot(vWorld.xz, Tw.xz), vm = vWorld.y;
          vec3 tint = diffuseColor.rgb;
          // plaster from the photographed set: its grain and relief, never its colour
          vec2 puv = vec2(um, vm) / 2.7, puv2 = vec2(vm, -um) / 6.1 + 0.37;
          float pMean = dot(textureLod(uPlaster, vec2(0.5), 10.0).rgb, vec3(0.3, 0.59, 0.11)) + 1e-3;
          float pLum = 0.6 * dot(texture2D(uPlaster, puv).rgb, vec3(0.3, 0.59, 0.11)) + 0.4 * dot(texture2D(uPlaster, puv2).rgb, vec3(0.3, 0.59, 0.11));
          float grain = clamp(pLum / pMean, 0.55, 1.5);
          vec3 pN = texture2D(uPlasterN, puv).xyz * 2.0 - 1.0;
          vec3 pA = texture2D(uPlasterA, puv).xyz;
          float stain = rnoise(vec2(um * 0.23, vm * 0.11) + 3.0), streak = rnoise(vec2(um * 5.1, vm * 0.21));
          vec3 wallCol = tint * mix(1.0, grain, 0.85) * (0.9 + 0.2 * stain);
          vec3 wallN = vec3(pN.xy * 0.55, 1.0);
          float wallRough = clamp(0.62 + 0.38 * pA.g, 0.0, 1.0);
          float wallSun = 1.0, wallAo = mix(1.0, pA.r, 0.5);
          vec3 stone = vec3(0.66, 0.62, 0.55) * (0.86 + 0.28 * grain * stain);
          float aaY = fwidth(vFacade.y);
          vec3 openCol = vec3(0.0), openN = vec3(0.0, 0.0, 1.0), openEmit = vec3(0.0);
          float openRough = 0.9, openMetal = 0.0, openSun = 1.0, openEnv = 1.0, cov = 0.0;
          if (kind < 2.5) {
            // (the wall's height to the millimetre too: a wall of exactly 5.4 m was a hair over or under it pixel by pixel,
            // and the shade under its eave came and went in patches)
            float top = floor(vFacade.z * 1000.0 + 0.5) / 1000.0, y = vFacade.y;
            float pk = floor(vFac2.x + 0.5);
            float seedRow = mod(pk, 64.0), salt = floor(pk / 64.0);
            // (to the millimetre, as written: read straight off the interpolated attribute, a ground floor of exactly 3 m
            // was a hair over or under it pixel by pixel, a shop in one pixel and a barred window in the next)
            float floors = floor(vFac2.y + 0.5), groundH = floor(vFac2.z * 1000.0 + 0.5) / 1000.0, bayW = floor(vFac2.w * 1000.0 + 0.5) / 1000.0;
            float floorH = floors > 0.5 ? (top - groundH) / floors : 1.0;
            float s, fy, H, fy0;
            if (y < groundH || floors < 0.5) { s = 0.0; fy = y; H = groundH; fy0 = 0.0; }
            else {
              float k = min((y - groundH) / floorH, floors - 0.001);
              s = floor(k) + 1.0; fy0 = groundH + floor(k) * floorH; fy = y - fy0; H = floorH;
            }
            float bay = floor(vFacade.x);
            float fu = (vFacade.x - bay - 0.5) * bayW;
            float aaX = fwidth(vFacade.x) * max(bayW, 1.0);
            float aa = max(aaX, aaY);
            vec2 P = vec2(fu, fy);
            // ---- what this bay of this storey holds (src/city/facadeRules.ts, openingAt)
            ivec2 kq = ivec2(int(mod(bay + salt, 64.0)), int(seedRow));
            vec4 K = floor(texelFetch(uBays, kq, 0) * 255.0 + 0.5);
            vec4 C = floor(texelFetch(uBays, ivec2(kq.x, int(mod(seedRow + 13.0 + s * 7.0, 64.0))), 0) * 255.0 + 0.5);
            float okind = 0.0, hw = 0.0, y0 = 0.0, y1 = 0.0, dep = 0.0, closed = 0.0;
            if (bayW >= 2.0) {
              if (s < 0.5) {
                if (H >= 2.6) {
                  if (K.b < 36.0) { okind = 4.0; hw = min(1.05, bayW * 0.5 - 0.4); y0 = 0.03; y1 = min(H - 0.55, 3.3); dep = 0.45; }
                  else if (K.b < 190.0 && H >= 3.0) { okind = 3.0; hw = bayW * 0.5 - 0.4; y0 = 0.14; y1 = H - 0.95; dep = 0.32; closed = step(C.r, 55.5); }
                  else { okind = 5.0; hw = 0.5; y0 = 1.25; y1 = min(H - 0.6, 2.85); dep = 0.22; }
                }
              } else if (kind > 1.5) {
                float bal = step(K.g, 63.5);
                okind = 1.0 + bal; hw = min(bayW * 0.5 - 0.45, 1.25); y0 = mix(0.95, 0.1, bal); y1 = min(H - 0.45, 2.5); dep = 0.14; closed = step(C.r, 63.5);
              } else {
                float lim = kind > 0.5 ? (s < 1.5 ? 180.0 : 105.0) : 30.0;
                float bal = step(K.g, lim - 0.5);
                okind = 1.0 + bal; hw = bayW < 2.6 ? 0.5 : 0.58; y0 = mix(0.95, 0.1, bal); y1 = min(H - 0.5, 2.75); dep = 0.22; closed = step(C.r, 79.5);
              }
            }
            bool palazzo = kind < 1.5;
            // how long since this house was last painted: one number per building, from its own row and colour
            float age = hash12(vec2(seedRow, 7.0) + floor(tint.rg * 40.0));
            vec3 shutterCol = kind < 0.5 ? mix(vec3(0.07, 0.13, 0.08), vec3(0.11, 0.17, 0.11), K.r / 255.0) : mix(vec3(0.12, 0.1, 0.08), vec3(0.17, 0.145, 0.115), K.r / 255.0);
            // sun-faded paint on old shutters
            shutterCol = mix(shutterCol, vec3(dot(shutterCol, vec3(0.33)) * 1.7 + 0.02), age * 0.55);
            // the render itself: faded and greyed with age, patched where it was repaired
            wallCol *= mix(1.05, 0.78, age);
            wallCol = mix(wallCol, vec3(dot(wallCol, vec3(0.3, 0.59, 0.11))) * vec3(1.03, 1.0, 0.95), age * 0.35);
            float mend = smoothstep(0.66, 0.7, rnoise(vec2(um * 0.33, vm * 0.27) + seedRow)) * step(0.35, age);
            wallCol = mix(wallCol, tint * mix(1.0, grain, 0.5) * 1.08, mend * 0.6);
            wallCol *= 1.0 - age * 0.3 * smoothstep(0.45, 0.8, rnoise(vec2(um * 0.9, vm * 0.12) + 5.0));
            vec3 trim = palazzo ? stone : tint * 1.08 * mix(1.0, grain, 0.6);

            // ---- the wall around the openings
            if (s < 0.5 && floors > 0.5) {
              if (palazzo) {
                // rusticated base: stone courses with drafted joints, staggered
                float row = floor(y / 0.46);
                float jy = (0.5 - abs(fract(y / 0.46) - 0.5)) * 0.46;
                float xs = um + mod(row, 2.0) * 0.55;
                float jx = (0.5 - abs(fract(xs / 1.1) - 0.5)) * 1.1;
                float keep = 1.0 - smoothstep(0.03, 0.09, aa);
                float groove = max(1.0 - smoothstep(0.012, 0.012 + aa, jy), 1.0 - smoothstep(0.009, 0.009 + aa, jx)) * keep;
                float block = hash12(vec2(row, floor(xs / 1.1)) + seedRow);
                wallCol = mix(tint, stone, 0.62) * (0.84 + 0.16 * block) * mix(1.0, grain, 0.85) * (1.0 - 0.5 * groove);
                // the joint's upper lip is in shadow under a sun from above, its lower lip catches it
                wallN.y += keep * (smoothstep(0.03, 0.0, jy) * sign(fract(y / 0.46) - 0.5)) * 0.7;
                wallRough = 0.8;
              } else {
                wallCol = mix(tint, vec3(0.5, 0.48, 0.45), 0.5) * mix(1.0, grain, 0.7);
                float jx = (0.5 - abs(fract(um / 1.2) - 0.5)) * 1.2;
                wallCol *= 1.0 - 0.35 * (1.0 - smoothstep(0.006, 0.006 + aa, jx)) * (1.0 - smoothstep(0.03, 0.09, aa));
                wallRough = 0.6;
              }
              // the fascia zone over a shopfront
              if (okind > 2.5 && okind < 3.5 && fy > y1 + 0.1 && fy < y1 + 0.7 && abs(fu) < hw) wallCol *= 0.8;
            } else if (palazzo && top - y < 0.5) {
              // frieze under the cornice
              wallCol = stone * 0.96;
            }
            // plinth, splash and grime at the foot; rain streaks from the top
            float foot = vWorld.y - fieldH(vWorld.xz);
            if (foot < 0.6) wallCol = mix(wallCol, vec3(0.4, 0.39, 0.37) * (0.7 + 0.5 * grain), palazzo ? 0.75 : 0.5);
            wallCol *= 1.0 - (0.2 + 0.3 * age) * (1.0 - smoothstep(0.0, 1.9, foot)) * (0.5 + 0.5 * streak);
            wallCol *= 1.0 - (0.1 + 0.3 * age) * smoothstep(0.5, 0.9, streak) * smoothstep(top - 5.0, top, y);

            if (okind > 0.5) {
              // stone surround (palazzi) or a rendered band (post-war)
              float band = okind > 3.5 ? 0.0 : okind > 2.5 ? 0.1 : palazzo ? 0.13 : 0.06;
              float inS = inRect(P, vec2(0.0, (y0 + y1) * 0.5), vec2(hw + band, (y1 - y0) * 0.5 + band), aa);
              wallCol = mix(wallCol, trim * (okind > 2.5 ? 0.82 : 1.0), inS * step(0.01, band));
              // shutters folded back against the wall, each side of an open window
              float sw = min(hw, bayW * 0.5 - hw - 0.1);
              if (palazzo && okind < 2.5 && closed < 0.5 && sw > 0.25) {
                float sx = hw + 0.035 + sw * 0.5;
                vec2 sc = vec2(sx, (y0 + y1) * 0.5), sh = vec2(sw * 0.5, (y1 - y0) * 0.5);
                float leaf = inRect(vec2(abs(P.x), P.y), sc, sh, aa);
                float tilt;
                float lv = louvres(P.y, aaY, tilt);
                float frame = 1.0 - inRect(vec2(abs(P.x), P.y), sc, sh - 0.05, aa);
                wallCol = mix(wallCol, shutterCol * mix(lv, 0.9, frame), leaf);
                wallN = mix(wallN, vec3(0.0, -tilt * 1.2 * (1.0 - frame), 1.0), leaf);
                wallRough = mix(wallRough, 0.55, leaf);
                // their thin shadow on the plaster
                vec2 q = P + sunSlope * 0.045;
                wallSun *= 1.0 - (1.0 - leaf) * inRect(vec2(abs(q.x), q.y), sc, sh, aa) * 0.9;
              }
              // the sill's (or a balcony slab's) shadow below the opening, the hood's above it
              if (okind < 1.5 || okind > 4.5) {
                // rain carries the sill's dirt down the wall
                float run = step(abs(P.x), hw + 0.16) * step(P.y, y0 - 0.08) * (1.0 - smoothstep(0.0, 1.3, y0 - P.y));
                wallCol *= 1.0 - run * (0.12 + 0.3 * age) * smoothstep(0.3, 0.75, rnoise(vec2(um * 9.0, vm * 0.4)));
                vec2 q = P + sunSlope * 0.11;
                wallSun *= 1.0 - inRect(q, vec2(0.0, y0 - 0.04), vec2(hw + 0.16, 0.04), aa) * 0.92;
              }
              if (palazzo && s > 0.5 && s < 1.5 && okind < 2.5) {
                vec2 q = P + sunSlope * 0.13;
                wallSun *= 1.0 - inRect(q, vec2(0.0, y1 + 0.25), vec2(hw + 0.24, 0.05), aa) * 0.92;
              }
            }
            // a balcony slab's shadow on the wall beneath it
            if (s < floors - 0.5 && bayW >= 2.0 && St.y > 0.02 && floors > 0.5) {
              // is there a balcony on the storey above, in this bay?
              float sa = s + 1.0;
              float limA = kind > 1.5 ? 64.0 : kind > 0.5 ? (sa < 1.5 ? 180.0 : 105.0) : 30.0;
              if (K.g < limA) {
                float hwA = kind > 1.5 ? min(bayW * 0.5 - 0.45, 1.25) : (bayW < 2.6 ? 0.5 : 0.58);
                float t = (H - 0.1 - P.y) / St.y;            // metres along the sun ray to the slab's underside
                float outAt = St.z * t, xAt = P.x + St.x * t;
                float hit = step(0.0, outAt) * (1.0 - smoothstep(0.86, 0.94, outAt)) * (1.0 - smoothstep(hwA + 0.46, hwA + 0.54, abs(xAt)));
                wallSun *= 1.0 - hit * sunUp;
              }
            }
            // courses and the cornice shade the wall beneath them
            if (palazzo && floors > 0.5 && groundH > 0.0) {
              float below = groundH - 0.14 - y;
              wallSun *= 1.0 - step(0.0, below) * (1.0 - smoothstep(0.1 * sunSlope.y, 0.1 * sunSlope.y + aaY + 0.01, below));
              if (s > 0.5 && s < floors - 0.5) {
                float b2 = (H - 0.07) - fy;
                wallSun *= 1.0 - step(0.0, b2) * (1.0 - smoothstep(0.05 * sunSlope.y, 0.05 * sunSlope.y + aaY + 0.01, b2));
              }
            }
            if (kind < 2.5 && top > 5.4005) {
              float below = top - y;
              wallSun *= 1.0 - (1.0 - smoothstep(0.5 * sunSlope.y, 0.5 * sunSlope.y + aaY + 0.04, below));
              // and the eaves keep the sky off it
              wallAo *= 0.62 + 0.38 * smoothstep(0.0, 1.3, below);
            }

            // ---- the opening itself
            vec2 oc = vec2(0.0, (y0 + y1) * 0.5), oh = vec2(hw, (y1 - y0) * 0.5);
            cov = okind > 0.5 ? inRect(P, oc, oh, aa) : 0.0;
            if (cov > 0.0) {
              if (closed > 0.5 && okind < 2.5) dep = 0.06;
              float tz = max(-Vt.z, 0.06);
              vec2 dxy = Vt.xy / tz;
              // (far away the box flattens: its sides are below a pixel, and parallax would only add noise)
              dxy *= 1.0 - smoothstep(0.12, 0.4, aa);
              vec2 Q = P + dxy * dep;
              vec2 lo = oc - oh, hi = oc + oh;
              bool back = Q.x > lo.x && Q.x < hi.x && Q.y > lo.y && Q.y < hi.y;
              float d0;      // depth of the point seen
              vec2 R;        // where it is, across the opening
              if (!back) {
                float tx = dxy.x > 1e-5 ? (hi.x - P.x) / dxy.x : dxy.x < -1e-5 ? (lo.x - P.x) / dxy.x : 1e6;
                float ty = dxy.y > 1e-5 ? (hi.y - P.y) / dxy.y : dxy.y < -1e-5 ? (lo.y - P.y) / dxy.y : 1e6;
                d0 = clamp(min(tx, ty), 0.0, dep);
                R = P + dxy * d0;
                bool side = tx < ty;
                openN = side ? vec3(-sign(dxy.x), 0.0, 0.0) : vec3(0.0, -sign(dxy.y), 0.0);
                // reveal: the wall's own render turned in; the sill is stone
                bool sill = !side && dxy.y < 0.0;
                openCol = (sill ? stone * 1.02 : (okind > 2.5 ? trim * 0.8 : mix(wallCol, trim, palazzo ? 0.6 : 0.2))) * (0.62 + 0.38 * (1.0 - d0 / dep));
                // (a reveal sees mostly the wall opposite, not the sky: its fill is warm)
                openCol *= vec3(1.0, 0.93, 0.8) * 0.85;
                openRough = 0.85;
              } else {
                d0 = dep; R = Q;
                vec2 g = R - oc;                       // across the back plane, from its centre
                float edge = min(oh.x - abs(g.x), oh.y - abs(g.y));
                float ao = 0.55 + 0.45 * smoothstep(0.0, 0.22, edge);
                if (okind < 2.5 && closed > 0.5) {
                  if (palazzo) {
                    // closed persiane: two leaves, louvred
                    float tilt;
                    float lv = louvres(R.y, aaY, tilt);
                    float gap = 1.0 - smoothstep(0.0, 0.012 + aa, abs(g.x));
                    float frame = 1.0 - inRect(vec2(abs(g.x), g.y), vec2(oh.x * 0.5, 0.0), vec2(oh.x * 0.5 - 0.05, oh.y - 0.05), aa);
                    openCol = shutterCol * mix(lv, 0.9, frame) * (1.0 - 0.7 * gap) * ao;
                    openN = vec3(0.0, -tilt * 1.2 * (1.0 - frame), 1.0);
                    openRough = 0.55;
                  } else {
                    // a roller blind, down
                    float slat = fract(R.y / 0.055);
                    float keep = 1.0 - smoothstep(0.02, 0.06, aa);
                    openCol = mix(vec3(0.5, 0.52, 0.48), vec3(0.34, 0.4, 0.33), step(128.0, C.g)) * mix(0.9, 0.78 + 0.3 * slat, keep) * ao;
                    openN = vec3(0.0, (slat - 0.5) * 0.8 * keep, 1.0);
                    openRough = 0.6;
                  }
                } else if (okind > 3.5 && okind < 4.5) {
                  // street door: two panelled leaves under a transom
                  vec3 wood = mix(vec3(0.15, 0.09, 0.05), vec3(0.04, 0.085, 0.06), step(150.0, C.g));
                  float gap = 1.0 - smoothstep(0.0, 0.012 + aa, abs(g.x));
                  vec2 pp = vec2(abs(g.x) - oh.x * 0.5, mod(g.y + oh.y, 1.05) - 0.525);
                  float panel = inRect(pp, vec2(0.0), vec2(oh.x * 0.5 - 0.13, 0.4), aa);
                  openCol = wood * (1.0 - 0.6 * gap) * (0.9 + 0.16 * panel) * ao * (0.8 + 0.4 * grain);
                  openN = vec3(0.0, 0.0, 1.0);
                  openRough = 0.42;
                } else if (okind > 2.5 && okind < 3.5 && closed > 0.5) {
                  // a shop shut behind its roller shutter
                  float slat = fract(R.y / 0.09);
                  float keep = 1.0 - smoothstep(0.03, 0.09, aa);
                  openCol = vec3(0.36, 0.37, 0.37) * mix(0.9, 0.7 + 0.45 * slat, keep) * ao;
                  openN = vec3(0.0, (slat - 0.5) * 1.0 * keep, 1.0);
                  openRough = 0.45; openMetal = 0.6;
                } else {
                  // ---- glazing: frame, bars, then the room behind
                  bool shop = okind > 2.5 && okind < 3.5;
                  float fr = shop ? 0.07 : 0.055;
                  float glass = inRect(g, vec2(0.0), oh - fr, aa);
                  float bars;
                  if (shop) {
                    // a door in the middle third, a transom above head height
                    bars = max(1.0 - smoothstep(0.02, 0.02 + aa, abs(abs(g.x) - oh.x * 0.36)), 1.0 - smoothstep(0.02, 0.02 + aa, abs(R.y - (y0 + 2.25))));
                  } else {
                    bars = max(1.0 - smoothstep(0.022, 0.022 + aa, abs(g.x)), 1.0 - smoothstep(0.018, 0.018 + aa, abs(R.y - (y1 - 0.55))));
                  }
                  glass *= 1.0 - bars;
                  // a stall riser under a shop window
                  float riser = shop ? (1.0 - smoothstep(0.42, 0.42 + aa, R.y - y0)) * step(oh.x * 0.36, abs(g.x)) : 0.0;
                  vec3 frameCol = shop ? vec3(0.05, 0.055, 0.05) : palazzo ? vec3(0.5, 0.45, 0.37) : vec3(0.26, 0.25, 0.24);
                  frameCol = mix(frameCol, trim * 0.7, riser);
                  glass *= 1.0 - riser;
                  // the room: follow the ray on to its walls
                  float rw = bayW * 0.5, rdep = shop ? 6.0 : 4.2;
                  vec3 ro = vec3(R.x, R.y, 0.0), rd = vec3(dxy, 1.0);
                  float tX = rd.x > 1e-5 ? (rw - ro.x) / rd.x : rd.x < -1e-5 ? (-rw - ro.x) / rd.x : 1e6;
                  float tY = rd.y > 1e-5 ? (H - ro.y) / rd.y : rd.y < -1e-5 ? (0.0 - ro.y) / rd.y : 1e6;
                  float tr = min(rdep, min(tX, tY));
                  vec3 hp = ro + rd * tr;
                  float h1 = C.b / 255.0, h2 = C.a / 255.0;
                  vec3 paint = h1 < 0.3 ? vec3(0.78, 0.74, 0.66) : h1 < 0.55 ? vec3(0.74, 0.66, 0.48) : h1 < 0.8 ? vec3(0.62, 0.66, 0.68) : vec3(0.66, 0.46, 0.36);
                  if (shop) paint = vec3(0.44, 0.42, 0.39) + 0.12 * paint;
                  vec3 room;
                  if (tr >= rdep - 1e-3) {
                    room = paint * 0.8;
                    if (shop) {
                      // shelves along the back wall, stocked
                      vec2 cell = floor(vec2(hp.x / 0.35, hp.y / 0.42));
                      float shelf = step(0.16, fract(hp.y / 0.42)) * step(0.3, hp.y) * step(hp.y, 2.4);
                      vec3 goods = 0.35 + 0.6 * vec3(hash12(cell + C.rg), hash12(cell + C.gb + 7.0), hash12(cell + C.ba + 13.0));
                      room = mix(paint * 0.5, goods * (0.5 + 0.5 * step(0.25, hash12(cell + 3.0))), shelf);
                    } else room *= 0.8 + 0.2 * step(0.5, hash12(floor(hp.xy * vec2(0.9, 0.7)) + C.rg));     // a door, a picture, a cupboard
                  } else if (tY < tX) {
                    // ceiling (a shop's has a row of lamps) or floor
                    if (rd.y > 0.0) room = shop ? vec3(0.7) + 5.0 * step(0.86, sin(hp.x * 3.3) * sin(hp.z * 2.6)) : vec3(0.8);
                    else room = shop ? vec3(0.34, 0.32, 0.3) * (0.8 + 0.2 * step(0.5, fract(hp.x * 1.6 + 0.5 * floor(hp.z * 1.6)))) : vec3(0.3, 0.22, 0.15);
                  } else room = paint * 0.62;
                  // a counter or a display a little way in
                  if (shop) {
                    float tc = rd.z > 0.0 ? 1.1 : 1e6;
                    vec3 cpnt = ro + rd * tc;
                    if (tc < tr && cpnt.y < 1.0 && abs(cpnt.x) > oh.x * 0.36) { room = mix(vec3(0.2, 0.15, 0.1), paint * 0.9, step(0.92, cpnt.y) + 0.4 * step(0.5, hash12(floor(cpnt.xy * vec2(2.0, 3.0)) + C.gb))); tr = tc; }
                  }
                  float fall = exp(-tr * (shop ? 0.16 : 0.42));
                  // curtains just behind the glass, drawn part way in from both sides
                  float curtain = (!shop && C.g > 90.0) ? step(oh.x * (0.25 + 0.6 * h2), abs(g.x)) : 0.0;
                  vec3 cloth = vec3(0.78, 0.75, 0.68) * (0.75 + 0.25 * sin(g.x * 46.0));
                  // by day a room is far darker than the street; a shop has its lights on; at night some rooms are lit
                  float litRoom = step(0.55, hash12(vec2(bay, s) + seedRow * 1.7));
                  float day = shop ? 0.3 : 0.12;
                  float lamp = shop ? 0.5 : litRoom * (0.9 + 0.8 * h2);
                  // (each room's own lamp, tungsten to deep amber, a third of them dim: held under the tone curve's clip, or it reads white)
                  float hTint = hash12(vec2(bay * 3.0 + s, seedRow + 5.0));
                  vec3 lampCol = shop ? vec3(1.0, 0.52, 0.2) : hTint < 0.4 ? vec3(1.0, 0.42, 0.1) : hTint < 0.75 ? vec3(1.0, 0.33, 0.05) : vec3(1.0, 0.52, 0.2);
                  float lampOn = shop ? uNight : smoothstep(0.0, 0.07, uLamps - 0.9 * hash12(vec2(s, bay) + seedRow * 0.37));
                  lamp *= shop ? 0.55 : 0.18 + 0.18 * step(0.34, fract(hTint * 7.0));
                  vec3 lit = mix(room * fall, cloth, curtain * 0.9);
                  if (shop) lit = mix(lit, lit / (1.0 + 0.75 * max(lit.r, max(lit.g, lit.b))), uNight);
                  vec3 inside = lit * (day * (1.0 - uNight) * mix(vec3(1.0), lampCol, shop ? 0.12 : 0.0) + lamp * lampOn * 1.6 * lampCol);
                  openEmit = inside * glass;
                  openCol = mix(frameCol * ao, vec3(0.2), glass);   // (with metalness 1 this is the pane's mirror strength, and it has no diffuse)
                  openRough = mix(0.5, mix(0.07, 0.45, smoothstep(0.08, 0.5, aa)), glass);
                  openMetal = glass;
                  // a pane mirrors the sky only where its mirror ray clears the roofs across the street
                  vec3 rv = reflect(Vw, Nw);
                  openEnv = 1.0;   // (the environment is the street itself now)
                  rv = rv;
                  // a grille over a ground-floor window
                  if (okind > 4.5) {
                    float keep = 1.0 - smoothstep(0.02, 0.07, aa);
                    float bar = max(1.0 - smoothstep(0.012, 0.012 + aa, abs(fract(P.x / 0.13) - 0.5) * 0.13), 1.0 - smoothstep(0.012, 0.012 + aa, abs(fract(P.y / 0.45) - 0.5) * 0.45)) * keep;
                    openCol = mix(openCol, vec3(0.03), bar); openEmit *= 1.0 - bar; openRough = mix(openRough, 0.5, bar);
                  }
                }
              }
              // the sun reaches a point inside the opening only where its ray clears the opening's edge
              vec2 E = R + sunSlope * d0;
              openSun = sunUp * inRect(E, oc, oh, aa + 0.02 * d0);
            }
          } else {
            // plain walls and stone trim: the same render, the cornice with its mouldings
            if (kind > 29.5 && vFacade.z < 0.5 && vFacade.y > 0.0 && abs(Nw.y) < 0.5) {
              float yy = vFacade.y;
              float line = (1.0 - smoothstep(0.0, 0.02 + aaY, abs(yy - 0.17))) + (1.0 - smoothstep(0.0, 0.02 + aaY, abs(yy - 0.4)));
              wallCol *= 1.0 - 0.4 * clamp(line, 0.0, 1.0) * (1.0 - smoothstep(0.03, 0.1, aaY));
              wallCol *= 0.9 + 0.1 * smoothstep(0.17, 0.4, yy);
            }
            float foot = vWorld.y - fieldH(vWorld.xz);
            wallCol *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 1.6, foot)) * (0.5 + 0.5 * streak);
          }
          // (a plain wall's second number, where it has one: the light a passage through the house leaves it, src/city/passages.ts)
          if (kind > 29.5 && vFac2.y > 0.0) wallCol *= vFac2.y;
          diffuseColor.rgb = mix(wallCol * wallAo, openCol, cov);
          gTn = normalize(mix(wallN, openN, cov));
          gRough = mix(wallRough, openRough, cov);
          gMetal = openMetal * cov;
          gSun = mix(wallSun, openSun, cov);
          gEnv = mix(1.0, openEnv, cov);
          gEmit = openEmit * cov;
          // light thrown back by the sunlit side of the street, onto walls that face away from the sun
          vec2 sh = normalize(uSunDir.xz + 1e-4);
          gEmit += diffuseColor.rgb * vec3(1.0, 0.86, 0.68) * 0.15 * max(0.0, -dot(Nw.xz, sh)) * (1.0 - uNight) * (1.0 - cov);
        } else if (kind < 29.5) {
          // ---------------- roofs
          gRoof = 1.0;
          vec2 c = vFacade.xy;
          float bseed = fract(vFacade.z * 7.31 + kind * 0.13);
          float weather = 0.84 + 0.22 * rnoise(vWorld.xz * 0.11 + bseed * 37.0) + 0.08 * (rnoise(vWorld.xz * 0.9) - 0.5);
          if (kind < 21.5) {
            // coppi from the photographed set, laid along the eave; each roof keeps its own clay
            vec2 tuv = kind < 20.5 ? c / 1.9 : vWorld.xz / 1.9;
            float tMean = dot(textureLod(uRoof, vec2(0.5), 10.0).rgb, vec3(0.3, 0.59, 0.11)) + 1e-3;
            vec3 tt = texture2D(uRoof, tuv).rgb;
            float tl = dot(tt, vec3(0.3, 0.59, 0.11)) / tMean;
            vec3 tn = texture2D(uRoofN, tuv).xyz * 2.0 - 1.0;
            vec3 ta = texture2D(uRoofA, tuv).xyz;
            diffuseColor.rgb *= clamp(tl, 0.45, 1.6) * weather * mix(1.0, ta.r, 0.6);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.02, 0.92), smoothstep(0.7, 0.85, rnoise(vWorld.xz * 0.25 + bseed * 11.0)) * 0.5);
            // sun-bleached: toward a dusty clay
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.14, 0.96, 0.8), 0.45);
            gTn = normalize(vec3(tn.xy * 1.2, 1.0));
            gRough = clamp(0.5 + 0.5 * ta.g, 0.0, 1.0);
          } else if (kind < 22.5) {
            diffuseColor.rgb *= weather * (0.95 + 0.08 * (rnoise(vWorld.xz * 2.7) - 0.5));
          } else {
            float seam = fract(vWorld.x / 0.6);
            float fw2 = fwidth(vWorld.x / 0.6);
            diffuseColor.rgb *= weather * (1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.08 + fw2, seam)) * (1.0 - smoothstep(0.2, 0.5, fw2)));
            gRough = 0.5; gMetal = 0.5;
          }
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        {
          vec3 Tv = normalize((viewMatrix * vec4(Tw, 0.0)).xyz);
          vec3 Bv = normalize((viewMatrix * vec4(Bw, 0.0)).xyz);
          vec3 Nv = normalize((viewMatrix * vec4(Nw, 0.0)).xyz);
          normal = normalize(Tv * gTn.x + Bv * gTn.y + Nv * gTn.z);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(gRough, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = gMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += gEmit;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= mix(vec3(1.0), uRoofFill, gRoof);');
  };
  m.customProgramCacheKey = () => 'facade-next-v2' + (LOOK.walls ? '-walls' : '') + (LOOK.blind ? '-blind' : '');
  return m;
}

/**
 * Everything that stands out from a wall (src/city/buildingsNext.ts, buildDetail): stone, render, metal,
 * iron railings drawn as bars with a dither that keeps their mean coverage at any distance, awning cloth and
 * shop signs.
 */
export function detailMaterial(u: Uniforms, inp: FacadeInputs) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = u.uNight;
    s.uniforms.uLamps = LAMPS;
    s.uniforms.uFocus = u.uFocus;
    s.uniforms.uCut = u.uCut;
    s.uniforms.uSunDir = inp.sunDir;
    s.uniforms.uStreamFade = STREAM_FADE.uniform;
    if (LOOK.walls) s.uniforms.uBuildC = LOOK_TEX.buildingC; else s.uniforms.uPlaster = inp.plaster.diff;
    s.uniforms.uSigns = inp.signs;
    s.uniforms.uTime = u.uTime; s.uniforms.uWind = WIND;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 matl;\nattribute vec2 duv;\nvarying vec4 vMatl;\nvarying vec2 vDuv;\nvarying vec3 vWorld;\nvarying vec3 vNw;\nuniform float uTime; uniform vec3 uWind;\n' + WIND_GLSL)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // awning cloth stirs in the city's wind (src/render/wind.ts). The cloth is one sheet from the wall down to its
        // front edge, the hem one strip hanging from that edge (both faces of each drawn): the front edge, the cloth's
        // and the hem's top alike, lifts and drops a few centimetres, the cloth flexing from the wall, which stays put;
        // the hem's lower edge swings out and back besides, along its normal turned to one side so both faces go together
        if (abs(floor(matl.x * 255.0 + 0.5) - 3.0) < 0.5) {
          vec3 wa = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float gust = uWind.y * windGust(wa.xz);
          float stir = sin(uTime * 1.9 + wa.x * 0.37 + wa.z * 0.29) * 0.65 + sin(uTime * 3.3 + wa.x * 1.1 - wa.z * 0.8) * 0.35;
          bool hem = abs(normal.y) < 0.3;
          // (v: on the cloth from the wall to the front edge, 1.35 m; on the hem from its lower edge, 0.2 m)
          transformed.y += (hem ? 1.0 : step(1.3, duv.y)) * 0.1 * gust * stir;
          if (hem) transformed += normal * sign(dot(normal, vec3(1.0, 0.0, 0.37)) + 1e-4) * (0.16 * clamp(1.0 - duv.y / 0.2, 0.0, 1.0) * gust * sin(uTime * 2.7 + wa.x * 0.5 - wa.z * 0.41));
        }
        vMatl = matl;\nvDuv = duv;\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNw = normal;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        ${SHARED_PARS}
        ${LOOK.walls ? 'uniform sampler2DArray uBuildC;' : 'uniform sampler2D uPlaster;'}
        uniform sampler2D uSigns;
        varying vec4 vMatl;
        varying vec2 vDuv;
        varying vec3 vWorld;
        varying vec3 vNw;
        ${STREAM_FADE.glsl}`)
      // (the blocks thin out pixel by pixel at the stream's edge)
      .replace('void main() {', 'void main() { if (streamGone(vWorld.xz)) discard;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUTAWAY}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2));
        float dk = floor(vMatl.x * 255.0 + 0.5);
        gRough = vMatl.y; gMetal = vMatl.z;
        vec3 Nw = normalize(vNw);
        if (dk < 0.5 || dk > 4.5) {
          // stone and render: grain from the plaster set, on the two axes the surface spans
          vec3 an = abs(Nw);
          vec2 puv = an.y > 0.7 ? vWorld.xz : an.x > an.z ? vWorld.zy : vWorld.xy;
          ${LOOK.walls ? `// (the look work) grain from the stained render of the packed array
          float grain = clamp(dot(texture(uBuildC, vec3(puv / 3.0, 4.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.52, 0.88, 1.08);` : `float pMean = dot(textureLod(uPlaster, vec2(0.5), 10.0).rgb, vec3(0.3, 0.59, 0.11)) + 1e-3;
          float grain = clamp(dot(texture2D(uPlaster, puv / 2.3).rgb, vec3(0.3, 0.59, 0.11)) / pMean, 0.55, 1.5);`}
          diffuseColor.rgb *= mix(1.0, grain, 0.8) * (0.9 + 0.2 * rnoise(puv * 0.4));
          // undersides sit in their own shade
          diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(-0.9, -0.2, Nw.y);
        } else if (dk < 2.5 && dk > 1.5) {
          // iron railing: uprights every 11 cm between a top and a bottom rail
          // Bars thinner than a pixel can only be dithered, and a dither crawls as the railing moves. So a bar is
          // kept at least a pixel and a half wide: with distance every second bar thins away while the others
          // widen (the iron's share of the railing stays 18 mm in every 11 cm), and past eight times that only
          // the two rails are left. The older edge grew with distance until a far railing was a black slab.
          float aa = max(fwidth(vDuv.x), 1e-4);
          float lod = max(0.0, log2(aa * 1.5 / 0.018));
          float lv = min(floor(lod), 3.0), lf = lod - lv;
          float pit = 0.11 * exp2(lv);
          float bi = floor(vDuv.x / pit + 0.5);
          float bhw = 0.009 * exp2(lv) * (mod(bi, 2.0) > 0.5 ? 1.0 - min(lf, 1.0) : 1.0 + min(lf, 1.0));
          float bar = clamp((bhw - abs(vDuv.x - bi * pit)) / aa + 0.5, 0.0, 1.0) * (1.0 - smoothstep(4.0, 4.6, lod));
          float aay = max(fwidth(vDuv.y), 1e-4);
          float rw = max(0.045, 1.3 * aay);
          float rail = max(clamp((vDuv.y - (1.0 - rw)) / aay + 0.5, 0.0, 1.0), clamp((rw - vDuv.y) / aay + 0.5, 0.0, 1.0));
          float coverage = max(bar, rail);
          if (coverage < bayer4(gl_FragCoord.xy)) discard;
        } else if (dk > 2.5 && dk < 3.5) {
          // awning cloth: a faint weave, a hem
          diffuseColor.rgb *= 0.9 + 0.1 * sin(vDuv.x * 48.0) * (1.0 - smoothstep(0.01, 0.05, fwidth(vDuv.x)));
        } else if (dk > 3.5) {
          // lettering: the vertex colour is the ink, drawn where the sign atlas says
          float ink = texture2D(uSigns, vec2(vDuv.x, vDuv.y / 64.0)).r;
          if (ink < 0.5) discard;
        }
        // light thrown back by the sunlit side of the street
        vec2 sh = normalize(uSunDir.xz + 1e-4);
        gEmit = diffuseColor.rgb * vec3(1.0, 0.86, 0.68) * 0.34 * max(0.0, -dot(Nw.xz, sh)) * (1.0 - uNight) * (1.0 - abs(Nw.y));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(gRough, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = gMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += gEmit;');
  };
  m.customProgramCacheKey = () => 'facade-detail-v2' + (LOOK.walls ? '-walls' : '');
  return m;
}

const SHOPS = ['Bar', 'Tabacchi', 'Farmacia', 'Panetteria', 'Libreria', 'Ottica', 'Ferramenta', 'Caffè', 'Pasticceria', 'Fiorista', 'Cartoleria', 'Alimentari',
  'Macelleria', 'Gelateria', 'Merceria', 'Sartoria', 'Enoteca', 'Trattoria', 'Edicola', 'Calzature', 'Profumeria', 'Latteria', 'Osteria', 'Lavanderia',
  'Gioielleria', 'Salumeria', 'Erboristeria', 'Tipografia', 'Barbiere', 'Pizzeria', 'Orologeria', 'Drogheria'];

/**
 * Shop names set in the two faces of the piece (Bodoni Moda, Schibsted Grotesk), one per row, white on black; from
 * row 32 the names the stations bear (`stations`, src/city/buildingsNext.ts), in the grotesque's letter-spaced caps.
 */
export function signAtlas(stations: string[] = []): { value: THREE.Texture } {
  const W = 512, RH = 64, c = document.createElement('canvas');
  c.width = W; c.height = RH * 64;
  const slot = { value: new THREE.CanvasTexture(c) as THREE.Texture };
  const paint = () => {
    const g = c.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    SHOPS.forEach((name, i) => {
      const bodoni = i % 3 !== 1;
      g.font = bodoni ? `${i % 2 ? 'italic ' : ''}400 44px "Bodoni Moda"` : '500 34px "Schibsted Grotesk"';
      const text = bodoni ? name : name.toUpperCase();
      // (letter-spaced grotesque caps; the Bodoni as set)
      if (!bodoni && 'letterSpacing' in g) (g as any).letterSpacing = '5px';
      else if ('letterSpacing' in g) (g as any).letterSpacing = '0px';
      // canvas rows run down; row i of the texture (v = (i + 0.5) / 64) is drawn from the bottom
      g.fillText(text, W / 2, c.height - (i + 0.5) * RH + 2, W - 40);
    });
    stations.slice(0, 32).forEach((name, i) => {
      g.font = '600 40px "Schibsted Grotesk"';
      if ('letterSpacing' in g) (g as any).letterSpacing = '3px';
      g.fillText(name.toUpperCase(), W / 2, c.height - (32 + i + 0.5) * RH + 2, W - 16);
    });
    slot.value.needsUpdate = true;
  };
  slot.value.colorSpace = THREE.NoColorSpace;
  slot.value.wrapS = slot.value.wrapT = THREE.ClampToEdgeWrapping;
  slot.value.anisotropy = 8;
  paint();
  Promise.all([document.fonts.load('400 44px "Bodoni Moda"'), document.fonts.load('italic 400 44px "Bodoni Moda"'), document.fonts.load('500 34px "Schibsted Grotesk"'), document.fonts.load('600 40px "Schibsted Grotesk"')]).then(paint).catch(() => { /* the fallback face stays */ });
  return slot;
}
