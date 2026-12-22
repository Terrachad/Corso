import * as THREE from 'three';
import type { CityBuild } from '../city/build.worker';
import type { DetailMesh } from '../city/buildingsNext';
import { DETAIL_CELL } from '../city/buildingsNext';
import type { PaveBuffers } from '../city/pavement';
import { flatSet, photoSet, type PhotoSet } from './textures';
import { facadeMaterial, detailMaterial, signAtlas, type FacadeInputs } from './facadeMaterial';
import { ROAD } from './streetMaterial';
import { LOOK, LOOK_TEX } from './look/lookKit';
import { LOOK_GLSL } from './look/lookGlsl';
import { CULL, type View, type Entry } from './cull';
import { UPLOADS } from './perf/uploads';
import { tilesFor, runOf } from '../city/tiles';

// The parts of the city that only the redesign (?v=next) has: the facade materials, the raised pavements and
// kerbs, the depth of the flat ground (so occlusion and haze can see it), and the stream of facade relief.

type Uniforms = { uNight: { value: number }; uTime: { value: number }; uFocus: { value: THREE.Vector3 }; uCut: { value: number } };

export interface NextKit {
  u: Uniforms;
  renderer: THREE.WebGLRenderer;
  sunDir: { value: THREE.Vector3 };
  /** the geometry worker, kept alive to build relief cells */
  worker: Worker;
  /** 0 dry, 1 after rain */
  wet: { value: number };
  /** what is in sight (src/render/cull.ts): pieces of the city are entered in it */
  view?: View;
}

/** `stations`: the names the stations bear, for their lettering (the city build's `stationNames`) */
export function facadeInputs(kit: NextKit, stations: string[] = []): FacadeInputs {
  // (with the walls on the packed array the two older sets are not read where anything is drawn)
  if (LOOK.walls) return { plaster: flatSet(), roof: flatSet(), sunDir: kit.sunDir, signs: signAtlas(stations) };
  return { plaster: photoSet('yellow_plaster_02', kit.renderer), roof: photoSet('clay_roof_tiles_02', kit.renderer), sunDir: kit.sunDir, signs: signAtlas(stations) };
}
export const nextFacade = (kit: NextKit, inp: FacadeInputs) => facadeMaterial(kit.u, inp);

/**
 * The flat ground is painted in order without writing depth. This plane writes the depth it lacks (nothing else),
 * a hair below the street, so ambient occlusion finds the corner where a wall or a wheel meets the ground and the
 * haze knows how far away the roadway is.
 */
export function groundDepth(bounds: number[]) {
  const [x0, z0, x1, z1] = bounds.map((v) => v / 10);
  const pad = 2600;
  const g = new THREE.PlaneGeometry(x1 - x0 + pad * 2, z1 - z0 + pad * 2).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, -0.02, (z0 + z1) / 2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 }));
  m.renderOrder = -4.9;
  m.userData.groundDepth = true;
  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  return m;
}

/** a kerb stone's depth from its arris to the paving behind it (m: src/city/pavement.ts, KERB_W) */
const KERB_TOP = 0.3;
/** Pavement tops in poured asphalt (kind 0) and, in the old city, in stone slabs (kind 6), kerbs and pavement edges in pale granite, jointed stone by stone along the kerb. */
function pavementMaterial(asphalt: PhotoSet, offset: boolean) {
  // (a physical material, so the mirror strength can be held down: looking into a low sun a dry pavement keeps its tone)
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.85, metalness: 0, specularIntensity: 0.4, polygonOffset: offset, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  if (LOOK.paving) m.defines = { ...m.defines, LOOK_PAVING: '' };
  if (LOOK.stone) m.defines = { ...m.defines, LOOK_STONE: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uAsph = asphalt.diff; s.uniforms.uAsphN = asphalt.nor; s.uniforms.uAsphA = asphalt.arm;
    s.uniforms.uSkyFill = ROAD.uSkyFill;
    if (LOOK.paving || LOOK.stone) { s.uniforms.uGroundC = LOOK_TEX.groundC; s.uniforms.uGroundN = LOOK_TEX.groundN; s.uniforms.uDecalC = LOOK_TEX.decalC; }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float pk;\nattribute vec2 puv;\nvarying float vPk;\nvarying vec2 vPuv;\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPk = pk;\nvPuv = puv;\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uAsph; uniform sampler2D uAsphN; uniform sampler2D uAsphA; uniform vec3 uSkyFill;
        varying float vPk; varying vec2 vPuv; varying vec3 vWorld;
        float gRough = 0.85; vec2 gNxz = vec2(0.0);
        float lum3p(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
        float ph(vec2 i) { i = mod(i, 1024.0); vec3 p3 = fract(vec3(i.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float pn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(ph(i), ph(i + vec2(1.0, 0.0)), u.x), mix(ph(i + vec2(0.0, 1.0)), ph(i + vec2(1.0, 1.0)), u.x), u.y); }
        ${LOOK.paving || LOOK.stone ? `uniform sampler2DArray uGroundC; uniform sampler2DArray uGroundN; uniform sampler2DArray uDecalC; ${LOOK_GLSL}` : ''}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float k = floor(vPk + 0.5);
        vec2 xz = vWorld.xz;
        float big = pn(xz * 0.07), mid = pn(xz * 0.6);
        #ifdef LOOK_PAVING
        if (k < 0.5 || k > 5.5) {
          // (the look work) a pavement's top, laid out against its kerb: vPuv is metres along the kerb line and
          // metres behind it (behind < 0: no kerb within reach, and nothing here follows one)
          float u = vPuv.x, v = vPuv.y;
          float aa = max(max(fwidth(u), fwidth(v)), 1e-4);
          float nearK = 1.0 - smoothstep(0.03, 0.12, aa);
          vec3 col;
          if (k > 5.5) {
            // the old city's stone: courses 70 cm wide square to the kerb, each of slabs of its own length, no
            // two slabs of one tone or quite level, the joints a finger wide and dark with what is trodden into them
            float course = floor(u / 0.7);
            float len = mix(1.0, 1.7, ph(vec2(course, 3.0)));
            float vv = v + len * ph(vec2(course, 9.0));
            vec2 id = vec2(course, floor(vv / len));
            float jd = min((0.5 - abs(fract(u / 0.7) - 0.5)) * 0.7, (0.5 - abs(fract(vv / len) - 0.5)) * len);
            float joint = (1.0 - smoothstep(0.007, 0.007 + aa, jd)) * (1.0 - smoothstep(0.05, 0.22, aa));
            float h1 = ph(id), h2 = ph(id + 17.0);
            LookSample gr = lookOne(uGroundC, uGroundN, vec2(u, v) * 0.8 + vec2(h1, h2) * 7.0, 9.0);
            // (grey granite warmed by the city's dust, one slab in three the pink of Baveno)
            vec3 pal = mix(vec3(0.27, 0.249, 0.223), vec3(0.3, 0.253, 0.215), step(0.66, h2));
            col = lookTint(gr.color, vec3(0.4902, 0.469, 0.4437), pal, 0.4) * (0.91 + 0.18 * h1) * (0.86 + 0.24 * big);
            col *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.08, jd)) * (1.0 - smoothstep(0.05, 0.22, aa));
            col *= 1.0 - 0.22 * smoothstep(0.45, 0.8, pn(xz * 0.9 + 3.0));
            col *= 1.0 - 0.62 * joint;
            gRough = 0.6 + 0.16 * h2;
            gNxz = ((vec2(ph(id + 5.0), ph(id + 11.0)) - 0.5) * 0.07 + gr.normal.xy * 0.25) * nearK;
          } else {
            // poured asphalt from the packed array, laid on the hexagon lattice so no repeat shows; grey with a
            // little warmth, stained at the scale of a doorway
            LookSample a = lookHex(uGroundC, uGroundN, vec2(xz.x, -xz.y) / 3.0, 4.0, 4.0);
            float stain = lum3p(texture(uGroundC, vec3(vec2(xz.y, xz.x) / 9.0, 5.0)).rgb) / 0.1;
            // where it was cut and relaid: a trench along the kerb for a cable or a pipe, one across for a house's
            // connection, each a strip of newer or older asphalt with a sealed edge (away from any kerb, a patch)
            float relaid = 0.0, tone = 0.72, seal = 0.0;
            if (v > -0.5) {
              float wob = 0.03 * (pn(xz * 7.0) - 0.5);
              float c = floor(u / 17.0);
              vec3 h = vec3(ph(vec2(c, 21.0)), ph(vec2(c, 22.0)), ph(vec2(c, 23.0)));
              if (h.x < 0.6) {
                float run = 4.0 + 6.0 * h.z, w = 0.42 + 0.3 * h.y;
                float d = max(abs(u - (c * 17.0 + 1.0 + 6.0 * h.y + run * 0.5)) - run * 0.5, abs(v - (0.52 + 1.15 * h.z + w * 0.5)) - w * 0.5) + wob;
                relaid = 1.0 - smoothstep(-aa, aa, d);
                seal = 1.0 - smoothstep(0.01, 0.01 + aa, abs(d));
                tone = h.x < 0.38 ? 0.7 : 1.16;
              }
              float c2 = floor(u / 11.0);
              vec3 g = vec3(ph(vec2(c2, 31.0)), ph(vec2(c2, 32.0)), ph(vec2(c2, 33.0)));
              if (g.x < 0.34) {
                float d = abs(u - (c2 * 11.0 + 1.5 + 8.0 * g.y)) - (0.24 + 0.16 * g.z) + wob;
                float p2 = 1.0 - smoothstep(-aa, aa, d);
                if (p2 > relaid) { relaid = p2; tone = g.x < 0.2 ? 0.74 : 1.13; }
                seal = max(seal, 1.0 - smoothstep(0.01, 0.01 + aa, abs(d)));
              }
              seal *= nearK * 0.7;
            } else relaid = smoothstep(0.56, 0.6, pn(xz * 0.16 + 11.0));
            col = lookTint(a.color, vec3(0.31, 0.2688, 0.2149), vec3(0.165, 0.158, 0.148), 0.3) * mix(1.0, a.aux, 0.6)
              * (0.84 + 0.26 * big + 0.1 * (mid - 0.5)) * mix(1.0, tone, relaid) * mix(1.0, clamp(stain, 0.6, 1.4), 0.5) * (1.0 - 0.45 * seal);
            gRough = clamp(a.rough + 0.28 - 0.08 * relaid - 0.2 * seal, 0.0, 1.0);
            gNxz = a.normal.xy / max(a.normal.z, 0.3) * 0.8;
          }
          // an iron lid every so often, square to the kerb: the photographed ones the roadway carries
          if (v > 0.75) {
            float c = floor(u / 13.0);
            vec3 h = vec3(ph(vec2(c, 41.0)), ph(vec2(c, 42.0)), ph(vec2(c, 43.0)));
            if (h.x < 0.56) {
              float kind = h.x < 0.16 ? 0.0 : h.x < 0.3 ? 1.0 : h.x < 0.46 ? 2.0 : 3.0;
              vec2 size = kind < 1.5 ? vec2(0.62) : kind < 2.5 ? vec2(0.6) : vec2(1.0, 0.7);
              vec2 d = vec2(u - (c * 13.0 + 1.5 + 10.0 * h.y), v - (1.0 + 0.9 * h.z)), uv = d / size + 0.5;
              if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) {
                vec4 lid = textureGrad(uDecalC, vec3(uv, kind), dFdx(d) / size, dFdy(d) / size);
                if (lid.a > 0.004) {
                  vec3 lc = lid.rgb / lid.a;
                  if (kind < 1.5) lc = mix(vec3(lum3p(lc)) * vec3(1.08, 0.97, 0.86), lc, kind < 0.5 ? 0.5 : 0.15);
                  col = mix(col, lc * (kind < 1.5 ? 0.82 : 0.5), lid.a);
                  gRough = mix(gRough, kind < 1.5 ? 0.38 : 0.55, lid.a);
                  gNxz *= 1.0 - lid.a;
                }
              }
            }
          }
          diffuseColor.rgb = col;
        } else if (k < 4.5) {
          // granite kerbs and edges: the photographed grain, grey rather than white. A kerb is laid of stones of
          // uneven length (0.6 to 1.8 m, a joint at a 0.6 m mark where the stones' own numbers say so), each its own
          // tone, a street's length from one quarry (Montorfano's grey, Baveno's pink). What the street does to it:
          // the arris worn pale, chipped beside a joint; the face rubbed black by tyres and dark at its foot, grit
          // lying there; damp and green in the joints of the face; dirt in the joint behind the stone; rust and oil
          // on the top. (The picture is of a polished slab; a kerb is flamed and worn, so its roughness is set here.)
          float aa = fwidth(vPuv.x);
          float seen = 1.0 - smoothstep(0.02, 0.08, aa);
          float stoneId, jd;
          if (k < 3.5) {
            float seg = floor(vPuv.x / 0.6), along = fract(vPuv.x / 0.6) * 0.6;
            float j0 = step(0.42, ph(vec2(seg, 11.0))), j1 = step(0.42, ph(vec2(seg + 1.0, 11.0)));
            jd = min(mix(9.0, along, j0), mix(9.0, 0.6 - along, j1));
            stoneId = seg;
            if (j0 < 0.5) { stoneId -= 1.0; if (ph(vec2(seg - 1.0, 11.0)) < 0.42) stoneId -= 1.0; }
          } else {
            stoneId = floor(vPuv.x);
            jd = 0.5 - abs(fract(vPuv.x) - 0.5);
          }
          float joint = (1.0 - smoothstep(0.005, 0.005 + aa, jd)) * seen;
          LookSample gr = lookOne(uGroundC, uGroundN, (xz + vWorld.y) / 1.0 + ph(vec2(stoneId, 7.0)), 9.0);
          vec3 quarry = mix(vec3(0.305, 0.298, 0.282), vec3(0.335, 0.288, 0.262), smoothstep(0.48, 0.66, pn(xz * 0.011 + 3.0)));
          vec3 g = lookTint(gr.color, vec3(0.49, 0.4692, 0.4436), quarry, 0.5) * (0.8 + 0.34 * ph(vec2(stoneId, 3.0))) * (0.88 + 0.2 * big);
          float stain = smoothstep(0.5, 0.8, pn(xz * 1.7 + 5.0));
          g *= 1.0 - 0.25 * stain;
          gRough = k > 2.5 ? 0.6 : 0.68;
          if (k < 2.5) {
            // a face: dark at the foot, grit and dry leaves lying against it, tyres' rubber in runs along it
            g *= 0.5 + 0.5 * smoothstep(0.0, 0.13, vWorld.y);
            float rub = smoothstep(0.55, 0.75, pn(vec2(vPuv.x * 0.35, 3.0) + floor(xz * 0.02))) * smoothstep(0.03, 0.06, vWorld.y) * (1.0 - smoothstep(0.1, 0.14, vWorld.y)) * (0.6 + 0.4 * pn(vec2(vPuv.x * 9.0, vWorld.y * 60.0)));
            g = mix(g, vec3(0.03, 0.029, 0.028), 0.7 * rub * step(1.5, k));
            float grit = smoothstep(0.52, 0.7, pn(vec2(vPuv.x * 0.8, 17.0))) * (1.0 - smoothstep(0.0, 0.035, vWorld.y)) * seen;
            g = mix(g, vec3(0.085, 0.066, 0.045) * (0.7 + 0.6 * ph(floor(vec2(vPuv.x * 30.0, vWorld.y * 80.0)))), 0.8 * grit);
            float damp = (1.0 - smoothstep(0.0, 0.05, jd)) * smoothstep(0.35, 0.7, pn(vec2(stoneId * 1.7, 5.0))) * seen;
            g = mix(g, g * vec3(0.5, 0.6, 0.42), 0.6 * damp);
            gRough = mix(gRough, 0.5, rub);
          } else if (k < 3.5) {
            // a top (vPuv.y: metres back from the arris): worn pale along its front, a chip out of it beside one
            // joint in three, dirt packed in the joint against the paving, rust and oil in blots
            float back = vPuv.y, aw = fwidth(vPuv.y);
            float worn = 1.0 - smoothstep(0.0, 0.07, back);
            g *= 1.0 + 0.16 * worn;
            float chip = (1.0 - smoothstep(0.02, 0.05, jd + back * 0.8)) * step(0.66, ph(vec2(floor(vPuv.x / 0.6 + 0.5), 23.0))) * seen;
            g = mix(g, g * 0.42, chip);
            float seam = (1.0 - smoothstep(0.004, 0.004 + aw, ${KERB_TOP.toFixed(3)} - back)) * (1.0 - smoothstep(0.02, 0.08, aw));
            g = mix(g, vec3(0.05, 0.043, 0.036), 0.8 * seam);
            float blot = smoothstep(0.7, 0.82, pn(xz * 0.9 + 31.0));
            g = mix(g, g * mix(vec3(0.42, 0.4, 0.38), vec3(0.78, 0.5, 0.3), step(0.5, ph(floor(xz * 0.35)))), 0.55 * blot);
            gRough = mix(gRough, 0.46, max(worn * 0.7, blot * 0.6));
          }
          diffuseColor.rgb = g * (1.0 - 0.7 * joint);
        } else
        #endif
        if (k < 0.5 || k > 5.5) {
          // poured asphalt, as Milan's pavements are: fine, warm grey, patched and stained
          vec2 uv1 = vec2(xz.x, -xz.y) / 2.3, uv2 = vec2(xz.y, xz.x) / 5.3 + 0.41;
          float mean = dot(textureLod(uAsph, vec2(0.5), 10.0).rgb, vec3(0.3, 0.59, 0.11)) + 1e-3;
          float lum = (0.6 * dot(texture2D(uAsph, uv1).rgb, vec3(0.3, 0.59, 0.11)) + 0.4 * dot(texture2D(uAsph, uv2).rgb, vec3(0.3, 0.59, 0.11))) / mean;
          vec3 a = texture2D(uAsphA, uv1).xyz;
          vec3 n = texture2D(uAsphN, uv1).xyz * 2.0 - 1.0;
          float repair = smoothstep(0.56, 0.6, pn(xz * 0.16 + 11.0));
          diffuseColor.rgb = vec3(0.128, 0.122, 0.115) * clamp(lum, 0.5, 1.6) * (0.82 + 0.3 * big + 0.12 * (mid - 0.5)) * mix(1.0, 0.72, repair);
          gRough = clamp(mix(0.84, 0.98, a.g) - 0.08 * repair, 0.0, 1.0);
          gNxz = n.xy * 0.7;
        } else if (k > 4.5 && k < 5.5) {
          // masselli: granite blocks laid across the track, courses staggered, dark beside the rails
          float course = floor(vPuv.x / 0.4);
          float vv = vPuv.y + mod(course, 2.0) * 0.31;
          vec2 cell = vec2(course, floor(vv / 0.62));
          float aa = max(fwidth(vPuv.x), fwidth(vPuv.y));
          float jx = (0.5 - abs(fract(vPuv.x / 0.4) - 0.5)) * 0.4, jy = (0.5 - abs(fract(vv / 0.62) - 0.5)) * 0.62;
          float joint = (1.0 - smoothstep(0.008, 0.008 + aa, min(jx, jy))) * (1.0 - smoothstep(0.03, 0.1, aa));
          float speck = pn(xz * 43.0) * pn(xz * 87.0 + 3.0);
          float nearF = 1.0 - smoothstep(0.012, 0.05, aa);
          vec3 g = vec3(0.095, 0.094, 0.092) * (0.95 + 0.08 * ph(cell)) * (0.88 + 0.2 * big);
          #ifdef LOOK_STONE
          // (the look work) the blocks' grain from the photographed granite, turned off the track's axes
          LookSample gt = lookOne(uGroundC, uGroundN, mat2(0.8, -0.6, 0.6, 0.8) * xz, 9.0);
          g = lookTint(gt.color, vec3(0.4902, 0.469, 0.4437), g, 0.35);
          #else
          g *= 1.0 + nearF * (speck * 1.3 - 0.3);
          #endif
          g *= 0.68 + 0.32 * smoothstep(0.0, 0.3, abs(abs(vPuv.y) - 0.72) - 0.08);
          diffuseColor.rgb = g * (1.0 - 0.35 * joint);
          gRough = 0.86;
        } else {
          // granite: pale, salt and pepper, a joint between stones every metre along the kerb
          float stoneId = floor(vPuv.x / 1.0);
          float aa = fwidth(vPuv.x);
          float jd = 0.5 - abs(fract(vPuv.x) - 0.5);   // metres to the nearest joint (stones a metre long)
          float joint = (1.0 - smoothstep(0.006, 0.006 + aa, jd)) * (1.0 - smoothstep(0.02, 0.08, aa));
          float speck = pn(xz * 43.0) * pn(xz * 87.0 + 3.0);
          float close = 1.0 - smoothstep(0.012, 0.05, max(fwidth(xz.x), fwidth(xz.y)));
          vec3 g = vec3(0.47, 0.455, 0.43) * (0.86 + 0.2 * ph(vec2(stoneId, 3.0))) * (0.9 + 0.16 * big);
          g *= 1.0 + close * (speck * 1.3 - 0.3);
          // the foot of the kerb is dark with what the street leaves there
          if (k < 2.5) g *= 0.55 + 0.45 * smoothstep(0.0, 0.12, vWorld.y);
          diffuseColor.rgb = g * (1.0 - 0.6 * joint);
          gRough = k > 2.5 ? 0.5 : 0.62;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = gRough;')
      // (tops only: the open sky lies over a pavement as it does over the street)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n if (vPk < 0.5 || vPk > 2.5) reflectedLight.indirectDiffuse *= uSkyFill;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        if (vPk < 0.5 || vPk > 5.5) normal = normalize((viewMatrix * vec4(normalize(vec3(gNxz.x, 1.0, -gNxz.y)), 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => `pavement-next-v5-${offset}${LOOK.paving ? '-look' : ''}${LOOK.stone ? '-stone' : ''}`;
  return m;
}

/** the side of a tile of ground, pavement or road layer (m) */
export const TILE = CULL.cellSize;
/** Splits one indexed buffer into tiles by triangle centroid, each its own mesh over the shared attributes, entered in the view. */
export function tiled(P: Float32Array, I: Uint32Array, attrs: [string, THREE.BufferAttribute][], material: THREE.Material, each: (m: THREE.Mesh) => void, view?: View) {
  const tiles = new Map<string, number[]>();
  // (split by the worker where it sent the split, src/city/tiles.ts: the same tiles in the same order, with their bounds)
  const pre = tilesFor(I, TILE);
  if (!pre) for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const k = `${Math.floor((P[a] + P[b] + P[c]) / 3 / TILE)},${Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) / 3 / TILE)}`;
    let l = tiles.get(k);
    if (!l) tiles.set(k, (l = []));
    l.push(I[t], I[t + 1], I[t + 2]);
  }
  const v = new THREE.Vector3();
  const lists: ArrayLike<number>[] = pre ? Array.from({ length: pre.keys.length / 2 }, (_, n) => runOf(pre, n)) : [...tiles.values()];
  lists.forEach((list, n) => {
    const g = new THREE.BufferGeometry();
    for (const [name, at] of attrs) g.setAttribute(name, at);
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(list), 1));
    const box = new THREE.Box3();
    if (pre?.box) { const b = pre.box; box.min.set(b[n * 6], b[n * 6 + 1], b[n * 6 + 2]); box.max.set(b[n * 6 + 3], b[n * 6 + 4], b[n * 6 + 5]); }
    else for (let q = 0; q < list.length; q++) { const i = list[q]; box.expandByPoint(v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])); }
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    each(mesh);
    view?.add(mesh, box.min.x, box.min.z, box.max.x, box.max.z, box.max.y + 0.3);
  });
}

/** the pavements' materials, made once for the city (each tile of the map's pavements takes them up) */
const paveMats = new WeakMap<NextKit, { pave: (offset: boolean) => THREE.Material; depth: (pulled: boolean) => THREE.Material; gutter: THREE.Material }>();
function paveMaterials(kit: NextKit) {
  let m = paveMats.get(kit);
  if (m) return m;
  // (with the pavements on the packed array the older set is not read where anything is drawn)
  const asphalt = LOOK.paving ? flatSet() : photoSet('asphalt_03', kit.renderer);
  const pave = new Map<boolean, THREE.Material>(), depth = new Map<boolean, THREE.Material>();
  m = {
    pave: (offset) => pave.get(offset) ?? (pave.set(offset, pavementMaterial(asphalt, offset)), pave.get(offset)!),
    depth: (pulled) => depth.get(pulled) ?? (depth.set(pulled, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: pulled, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })), depth.get(pulled)!),
    gutter: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  };
  paveMats.set(kit, m);
  return m;
}

export function pavements(build: CityBuild, kit: NextKit) {
  const group = new THREE.Group();
  const pv = build.pavement;
  if (!pv) return group;
  const mats = paveMaterials(kit);
  const add = (b: PaveBuffers, offset: boolean, order: number) => {
    const attrs: [string, THREE.BufferAttribute][] = [
      ['position', new THREE.BufferAttribute(b.position, 3)], ['normal', new THREE.BufferAttribute(b.normal, 3)],
      ['puv', new THREE.BufferAttribute(b.uv, 2)], ['pk', new THREE.BufferAttribute(b.kind, 1)],
    ];
    tiled(b.position, b.index, attrs, mats.pave(offset), (m) => { m.receiveShadow = true; m.renderOrder = order; group.add(m); }, kit.view);
  };
  add(pv.pave, false, -4.2);
  add(pv.kerb, true, -4.1);
  add(pv.bed, true, -4.45);
  // the tram bed's depth over its rails' grooves (pulled toward the eye as the bed is) and down its aprons, nothing in
  // the colour (src/city/pavement.ts, `trackBed`), so the ambient occlusion reads no rail as a trench and no edge of the
  // bed as a step. Drawn after the blended layers on the roadway (-4.5 to -4.3), so what they lay there stays as it was
  const depthOnly = (b: PaveBuffers | undefined, pulled: boolean) => {
    if (!b?.index.length) return;
    const m = mats.depth(pulled);
    tiled(b.position, b.index, [['position', new THREE.BufferAttribute(b.position, 3)]], m, (t) => { t.renderOrder = -4.25; group.add(t); }, kit.view);
  };
  depthOnly(pv.bedDepth, true);
  depthOnly(pv.bedApron, false);
  // gutters: a soft dark band on the roadway at the kerb's foot
  const G = pv.gutter;
  const gm = mats.gutter;
  tiled(G.position, G.index, [['position', new THREE.BufferAttribute(G.position, 3)], ['color', new THREE.BufferAttribute(G.alpha, 4, true)]], gm, (m) => { m.renderOrder = -4.4; group.add(m); }, kit.view);
  group.matrixAutoUpdate = false;
  return group;
}

/**
 * Facade relief near the camera: the worker builds one 120 m cell at a time; cells within `near` metres of the
 * view's target are kept, cells beyond `far` are freed. In the city view nothing is streamed.
 */
export class DetailStream {
  readonly group = new THREE.Group();
  near = 300; far = 430;
  private have = new Map<string, THREE.Mesh | null>();
  private entries = new Map<string, Entry>();
  private view?: View;
  private cells = new Set<string>();
  private pending = 0;
  private material: THREE.Material;
  /** triangles currently held */
  tris = 0;

  constructor(private worker: Worker, cells: string[], kit: NextKit, inp: FacadeInputs) {
    this.addCells(cells);
    this.material = detailMaterial(kit.u, inp);
    this.view = kit.view;
    this.group.matrixAutoUpdate = false;
  }

  /** more cells the worker can build (a tile of the map built after the start, src/city/mapTiles.ts) */
  addCells(cells: string[]) { for (const c of cells) this.cells.add(c); }

  /**
   * A stand-in drawn as a relief cell will be (the same material, the same attributes and sizes, casting and taking
   * shadow), for the program warmer to ask for its programs before the first cell comes: they were otherwise made at
   * the first frame, which waited on them
   */
  standIn(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(9), 3, true));
    g.setAttribute('matl', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
    g.setAttribute('duv', new THREE.BufferAttribute(new Float32Array(6), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
    return mesh;
  }

  /** nothing asked for is still being built (what has come in is taken now: the stills and proofs ask this) */
  get settled() { this.drain(); return this.pending === 0; }

  /** cells the worker has sent and the frames have not yet taken: one a frame, so no frame sends several to the card */
  private incoming: DetailMesh[] = [];
  accept(d: DetailMesh) { this.incoming.push(d); }
  /** everything that has come in, now (the first frame, behind the loader) */
  drain() { while (this.incoming.length) this.take(this.incoming.shift()!); }

  private take(d: DetailMesh) {
    this.pending--;
    if (!this.have.has(d.key) || d.index.length === 0) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
    g.setAttribute('color', new THREE.BufferAttribute(d.color, 3, true));
    g.setAttribute('matl', new THREE.BufferAttribute(d.matl, 4, true));
    g.setAttribute('duv', new THREE.BufferAttribute(d.uv, 2));
    g.setIndex(new THREE.BufferAttribute(d.index, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    this.have.set(d.key, mesh);
    this.group.add(mesh);
    if (this.view) {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const e = this.view.add(mesh, b.min.x, b.min.z, b.max.x, b.max.z, b.max.y);
      e.fresh = 2;
      this.entries.set(d.key, e);
    }
    this.tris += d.index.length / 3;
  }

  /** how far from the eye relief still throws a shadow of its own (m), with lighter copies sooner: beyond it a railing's shadow is under a texel of the map */
  castWithin = 110;

  update(x: number, z: number, cameraDistance: number, eye?: THREE.Vector3) {
    const on = cameraDistance < 420;
    this.group.visible = on;
    if (!on) return;
    // (a cell's buffers only where this frame has room for them, src/render/perf/uploads.ts)
    const d = this.incoming[0];
    if (d && UPLOADS.take(d.position.byteLength + d.normal.byteLength + d.color.byteLength + d.matl.byteLength + d.uv.byteLength + d.index.byteLength)) this.take(this.incoming.shift()!);
    if (eye && CULL.lod && this.view) for (const [key, e] of this.entries) {
      const [i, j] = key.split(',').map(Number);
      const cast = CULL.proof || Math.hypot((i + 0.5) * DETAIL_CELL - eye.x, (j + 0.5) * DETAIL_CELL - eye.z) < this.castWithin + DETAIL_CELL * 0.7;
      if (e.casts !== cast) { e.casts = cast; (e.mesh as THREE.Mesh).castShadow = cast; }
    }
    const c0 = Math.floor((x - this.near) / DETAIL_CELL), c1 = Math.floor((x + this.near) / DETAIL_CELL);
    const r0 = Math.floor((z - this.near) / DETAIL_CELL), r1 = Math.floor((z + this.near) / DETAIL_CELL);
    for (let i = c0; i <= c1; i++) for (let j = r0; j <= r1; j++) {
      const key = `${i},${j}`;
      if (this.have.has(key) || !this.cells.has(key)) continue;
      if (Math.hypot((i + 0.5) * DETAIL_CELL - x, (j + 0.5) * DETAIL_CELL - z) > this.near + DETAIL_CELL * 0.7) continue;
      this.have.set(key, null);
      this.pending++;
      this.worker.postMessage({ detail: key });
    }
    for (const [key, mesh] of this.have) {
      if (!mesh) continue;
      const [i, j] = key.split(',').map(Number);
      if (Math.hypot((i + 0.5) * DETAIL_CELL - x, (j + 0.5) * DETAIL_CELL - z) < this.far + DETAIL_CELL) continue;
      this.group.remove(mesh);
      const e = this.entries.get(key);
      if (e) { this.view!.remove(e); this.entries.delete(key); }
      this.tris -= mesh.geometry.index!.count / 3;
      mesh.geometry.dispose();
      this.have.delete(key);
    }
  }
}
