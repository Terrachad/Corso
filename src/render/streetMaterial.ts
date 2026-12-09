import * as THREE from 'three';
import { GROUND_COMMON } from './city';
import type { PhotoSet } from './textures';

/**
 * The street surfaces of the redesign (?v=next): the same flat, paint-ordered ground mesh, lit as stone and
 * tarmac rather than as coloured paper. Every surface gets its own roughness, so a low sun draws a sheen along
 * polished granite and tram rails and dies on dry asphalt; paint is worn through to the road under it;
 * asphalt carries repair patches and aggregate. All detail fades out before it can shimmer.
 * Surfaces are told apart by the ids and palette colours the geometry worker already writes (nothing is added
 * to the mesh).
 */
/** Tunables of the roadway, shared by every ground tile (review sessions move them from the console). */
export const ROAD = {
  /** albedo of the binder, how blue-grey it is, strength of the photographed relief, roughness of dry tarmac */
  uRoadA: { value: new THREE.Vector4(0.076, 0.7, 0.5, 0.9) },
  /** contrast of the photographed grain, share of pale aggregate chips, tone step between laid sections, polish */
  uRoadB: { value: new THREE.Vector4(0.7, 0.5, 0.16, 0.14) },
  /** the open sky over a street: how much more of the sky's light the ground takes than the walls beside it do.
   *  It is what keeps a street in a building's shadow a readable dark grey without lifting the whole picture */
  uSkyFill: { value: new THREE.Vector3(1.8, 1.62, 1.42) },
};

/** The roadway's tarmac, shared with the street-aligned layer (src/render/roadLayer.ts): needs lum3, fnoise, vnoise, R1, R2. */
export const ASPHALT_GLSL = /* glsl */ `
  uniform vec4 uRoadA; uniform vec4 uRoadB; uniform vec3 uSkyFill;
  uniform sampler2D uFine; uniform sampler2D uFineN; uniform sampler2D uFineA;
  // laid in sections: straight-edged fields tens of metres across, each a little older or newer than the next
  vec3 roadSection(vec2 p) {
    vec2 g = p / 34.0, gi = floor(g);
    float f1 = 9.0, f2 = 9.0; vec2 id = vec2(0.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 c = gi + vec2(float(x), float(y));
      vec2 o = c + 0.15 + 0.7 * vec2(h21(c + 11.0), h21(c + 4.7));
      float dd = dot(g - o, g - o);
      if (dd < f1) { f2 = f1; f1 = dd; id = c; } else if (dd < f2) f2 = dd;
    }
    // (distance to the border between the two nearest sections, metres)
    return vec3(h21(id + 2.3), h21(id + 8.1), (sqrt(f2) - sqrt(f1)) * 17.0);
  }
  vec3 asphalt(vec2 xz, float px, out float rough, out vec2 tilt) {
    float big = vnoise(xz * 0.035), mid = vnoise(xz * 0.21), blot = vnoise(xz * 1.3 + 2.0);
    // fine photographed tarmac at two scales and two turns, cross-faded in patches so no repeat can be followed
    vec2 p1 = R1 * xz / 1.7, p2 = R2 * xz / 3.9 + 0.31;
    vec2 u1 = vec2(p1.x, -p1.y), u2 = vec2(p2.x, -p2.y);
    float w = smoothstep(0.3, 0.7, vnoise(xz * 0.17 + 21.0));
    float mean = lum3(textureLod(uFine, vec2(0.5), 10.0).rgb) + 1e-3;
    float pl = mix(lum3(texture2D(uFine, u1).rgb), lum3(texture2D(uFine, u2).rgb), w) / mean;
    vec3 arm = mix(texture2D(uFineA, u1).xyz, texture2D(uFineA, u2).xyz, w);
    vec3 n1 = texture2D(uFineN, u1).xyz * 2.0 - 1.0, n2 = texture2D(uFineN, u2).xyz * 2.0 - 1.0;
    tilt = mix(vec2(0.8, 0.6) * n1.x + vec2(0.6, -0.8) * n1.y, vec2(0.28, -0.96) * n2.x + vec2(-0.96, -0.28) * n2.y, w) * uRoadA.z;
    vec3 sec = roadSection(xz);
    // the binder: dark blue-grey, never brown
    vec3 c = vec3(uRoadA.x) * mix(vec3(1.0), vec3(0.88, 1.0, 1.16), uRoadA.y);
    c *= pow(clamp(pl, 0.45, 1.7), uRoadB.x) * mix(1.0, arm.r, 0.5);
    c *= (1.0 + uRoadB.z * (sec.x - 0.5) * 2.0) * (0.88 + 0.2 * big + 0.1 * (mid - 0.5) + 0.06 * (blot - 0.5));
    // weathering at the scale of a hand to a stride: the photographed worn tarmac, large, as tone only, and a mottle
    float pw = lum3(texture2D(uAsph, vec2(p2.y, p1.x) * 0.61).rgb) / (lum3(textureLod(uAsph, vec2(0.5), 10.0).rgb) + 1e-3);
    c *= mix(1.0, clamp(pw, 0.55, 1.6), uRoadB.x * 0.6) * (0.9 + 0.2 * fnoise(R2 * xz * 4.3));
    // pale chips of aggregate where the binder has worn off them, drawn only where a chip is larger than a pixel
    float close = 1.0 - smoothstep(0.004, 0.018, px);
    float chips = fnoise(R1 * xz * 67.0) * fnoise(R2 * xz * 119.0 + 3.0);
    float chip = smoothstep(0.34, 0.6, chips) * close * uRoadB.y;
    c = mix(c, vec3(0.2, 0.2, 0.195) * (0.6 + 0.8 * fnoise(xz * 41.0)), chip);
    // older sections are greyer and rougher; traffic polishes the binder in broad patches
    float polish = smoothstep(0.45, 0.8, vnoise(xz * 0.4 + 9.0));
    rough = mix(uRoadA.w - 0.16, uRoadA.w + 0.08, arm.g) - uRoadB.w * polish + 0.05 * (sec.x - 0.5);
    return c;
  }
`;

/** Stone and concrete that only the redesign has: masselli, and the plain paved ground. Needs the same helpers as ASPHALT_GLSL. */
const PAVING_GLSL = /* glsl */ `
  vec3 yard(vec2 xz, float px, float big, float mid, float bays) {
    vec2 u1 = vec2(xz.y, xz.x) / 2.3;
    float gl = lum3(texture2D(uFine, u1).rgb) / (lum3(textureLod(uFine, vec2(0.5), 10.0).rgb) + 1e-3);
    vec3 c = vec3(0.118, 0.118, 0.116) * clamp(gl, 0.5, 1.6) * (0.8 + 0.3 * big + 0.16 * (mid - 0.5));
    // cast in bays three metres square, a dark joint between them, each bay its own age
    vec2 bay = xz / 3.0;
    vec2 f = abs(fract(bay) - 0.5);
    float jd = (0.5 - max(f.x, f.y)) * 3.0;
    float joint = (1.0 - smoothstep(0.008, 0.012 + px, jd)) * (1.0 - smoothstep(0.03, 0.12, px));
    c *= mix(1.0, (0.86 + 0.28 * h21(floor(bay))) * (1.0 - 0.5 * joint), bays);
    // stains that have run and dried
    c *= 1.0 - 0.22 * smoothstep(0.55, 0.8, vnoise(xz * 0.31 + 17.0));
    return c;
  }
  vec3 masselli(vec2 xz, float px, float big, out float rough, out vec2 tilt) {
    vec2 q = vec2(0.7071 * (xz.x + xz.y), 0.7071 * (xz.y - xz.x));
    float course = floor(q.x / 0.46);
    float run = q.y + h21(vec2(course, 3.0)) * 1.7;
    float len = 0.78 + 0.3 * h21(vec2(course, 9.0));
    vec2 id = vec2(course, floor(run / len));
    float jx = (0.5 - abs(fract(q.x / 0.46) - 0.5)) * 0.46, jy = (0.5 - abs(fract(run / len) - 0.5)) * len;
    float aa = max(px, 1e-4);
    float joint = (1.0 - smoothstep(0.006, 0.01 + aa, min(jx, jy))) * (1.0 - smoothstep(0.04, 0.16, aa));
    float hv = h21(id), hw = h21(id + 5.3);
    // granite of the lakes: grey, some pink, some blue-grey; darker where it is oiled and worn
    vec3 tone = hv < 0.5 ? vec3(1.0, 0.99, 0.97) : hv < 0.8 ? vec3(1.08, 0.97, 0.93) : vec3(0.93, 0.98, 1.05);
    float close = 1.0 - smoothstep(0.006, 0.03, aa);
    float speck = fnoise(R1 * xz * 47.0) * fnoise(R2 * xz * 91.0 + 3.0);
    vec3 c = vec3(0.115) * tone * (0.78 + 0.44 * hw) * (0.86 + 0.24 * big);
    c *= 1.0 + close * (speck * 1.5 - 0.35);
    c *= 1.0 - 0.6 * joint;
    // each block sits a hair off level, so a low sun picks some out
    tilt = (vec2(h21(id + 1.7), h21(id + 2.9)) - 0.5) * 0.05 * (1.0 - smoothstep(0.05, 0.2, aa));
    rough = mix(0.5 + 0.2 * hw, 0.9, joint);
    return c;
  }
`;

export function streetMaterial(time: { value: number }, tile: { value: THREE.Vector4 }, photos?: { asphalt: PhotoSet; setts: PhotoSet; fine: PhotoSet; wet: { value: number } }) {
  // (with the photographed sets the ground is a physical material, so its mirror strength can be halved: a low sun
  // ahead otherwise turns every dry surface into a sheet of glare)
  const m: THREE.MeshStandardMaterial = photos
    ? new THREE.MeshPhysicalMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, envMapIntensity: 0.6, specularIntensity: photos.wet.value > 0 ? 1 : 0.4 })
    : new THREE.MeshStandardMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, envMapIntensity: 0.8 });
  if (photos) m.defines = { ...m.defines, PHOTO: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.uniforms.uTile = tile;
    if (photos) {
      s.uniforms.uWet = photos.wet;
      s.uniforms.uAsph = photos.asphalt.diff; s.uniforms.uAsphN = photos.asphalt.nor; s.uniforms.uAsphA = photos.asphalt.arm;
      s.uniforms.uSett = photos.setts.diff; s.uniforms.uSettN = photos.setts.nor; s.uniforms.uSettA = photos.setts.arm;
      s.uniforms.uFine = photos.fine.diff; s.uniforms.uFineN = photos.fine.nor; s.uniforms.uFineA = photos.fine.arm;
      s.uniforms.uRoadA = ROAD.uRoadA; s.uniforms.uRoadB = ROAD.uRoadB; s.uniforms.uSkyFill = ROAD.uSkyFill;
    }
    s.vertexShader = s.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <common>', '#include <common>\nattribute float surf;\nvarying float vSurf;\nvarying vec2 vXZ;\n#ifdef PHOTO\nattribute float aux;\nvarying float vAux;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvXZ = position.xz;\n#ifdef PHOTO\nvAux = aux;\n#endif');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', GROUND_COMMON + '\nfloat gRough = 0.9; float gMetal = 0.0; float gFill = 1.0; vec2 gTilt = vec2(0.0);\n'
        + '#ifdef PHOTO\nvarying float vAux; uniform float uWet; uniform sampler2D uAsph; uniform sampler2D uAsphN; uniform sampler2D uAsphA; uniform sampler2D uSett; uniform sampler2D uSettN; uniform sampler2D uSettA;\n#endif\n'
        + 'float lum3(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }\n'
        // two turns of the noise lattice, so fine grain never lines up with the world axes
        + 'const mat2 R1 = mat2(0.8, -0.6, 0.6, 0.8); const mat2 R2 = mat2(0.28, 0.96, -0.96, 0.28);\n'
        // fine grain: noise on a wrapped lattice. The shared hash loses its precision at centimetre scale a
        // kilometre from the origin and draws a plaid; this one repeats every 1024 cells and stays exact
        + 'float fh(vec2 i) { i = mod(i, 1024.0); vec3 p3 = fract(vec3(i.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\n'
        + 'float fnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), u.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), u.x), u.y); }\n'
        + (photos ? ASPHALT_GLSL + PAVING_GLSL : ''))
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vXZ.x < uTile.x || vXZ.y < uTile.y || vXZ.x >= uTile.z || vXZ.y >= uTile.w) discard;
        vec3 vc = diffuseColor.rgb;                 // the palette colour as painted (sRGB)
        vec3 c = pow(vc, vec3(2.2));
        float sid = floor(vSurf + 0.5);
        float big = vnoise(vXZ * 0.035), mid = vnoise(vXZ * 0.21), fine = vnoise(vXZ * 3.1);
        float px = max(fwidth(vXZ.x), fwidth(vXZ.y));        // metres per pixel here
        float close = 1.0 - smoothstep(0.012, 0.05, px);      // 1 where centimetre detail can be drawn
        float lum = dot(c, vec3(0.3, 0.59, 0.11));
        if (sid == 1.0) {
          #ifdef PHOTO
          // the roadway: dark blue-grey tarmac with fine aggregate, laid in sections (what runs along the street,
          // wheel tracks, trenches, sealed cracks and the paint, is the street-aligned layer's: roadLayer.ts)
          c = asphalt(vXZ, px, gRough, gTilt);
          #else
          // asphalt: sun-bleached warm grey, darker smoother repair patches, aggregate up close
          c = vec3(lum) * vec3(1.06, 1.0, 0.93) * 1.05;
          float fresh = smoothstep(0.57, 0.6, vnoise(vXZ * 0.085 + 7.0));
          float blot = vnoise(vXZ * 1.3 + 2.0);
          c *= mix(1.0, 0.66, fresh) * (0.84 + 0.26 * big + 0.14 * (mid - 0.5) + 0.07 * (blot - 0.5));
          float stones = fnoise(R1 * vXZ * 37.0) * fnoise(R2 * vXZ * 71.0 + 3.0);
          c *= 1.0 + close * (stones * 1.1 - 0.27);
          // dry and matt, with polished patches where traffic has worn the binder smooth
          gRough = mix(1.0, 0.86, fresh) - 0.07 * smoothstep(0.5, 0.8, vnoise(vXZ * 0.4 + 9.0)) - 0.05 * (blot - 0.5) + close * 0.4 * (stones - 0.25);
          #endif
        } else if (sid == 2.0) {
          // lawn: a dry olive, mottled, blades up close
          c *= vec3(0.74, 0.78, 0.6) * (0.8 + 0.34 * big + 0.14 * (mid - 0.5));
          #ifdef PHOTO
          // (late in the year: worn, uneven, more olive and straw than green)
          c *= vec3(0.74, 0.66, 0.56) * (0.8 + 0.4 * vnoise(vXZ * 0.9 + 3.0));
          c = mix(vec3(lum3(c)), c, 0.55) * 0.5;   // (the street's share of open sky lifts it again)
          #endif
          c = mix(c, c * vec3(1.16, 1.04, 0.78), smoothstep(0.6, 0.9, big) * 0.6);
          c *= 1.0 + close * (fnoise(vXZ * 29.0) - 0.5) * 0.5;
          gRough = 1.0;
        } else if (sid == 3.0) {
          // granite pavement: slabs with tight joints, tone per slab, salt-and-pepper speckle
          vec2 slab = floor(vXZ / vec2(1.2, 0.8));
          float speck = fnoise(R1 * vXZ * 23.0) * fnoise(R2 * vXZ * 41.0 + 3.0);
          c = mix(c, vec3(lum), 0.3) * (0.9 + 0.12 * h21(slab) - 0.2 * joints(vXZ, vec2(1.2, 0.8))) * (0.92 + 0.12 * big);
          c *= 1.0 + close * (speck * 0.9 - 0.2);
          gRough = 0.7 - 0.12 * h21(slab + 3.0) * close;
          #ifdef PHOTO
          if (abs(vc.r - 0.561) < 0.01 && abs(vc.b - 0.51) < 0.01) {
            // a car park is tarmac like the street beside it, a little paler and more patched
            c = asphalt(vXZ * 1.13 + 40.0, px, gRough, gTilt) * 1.25;
          } else {
            // squares and flat paving: grey granite slabs, weathered, each its own tone, dark joints
            vec2 u1 = vec2(vXZ.x, -vXZ.y) / 2.9;
            float gl = lum3(texture2D(uAsph, u1).rgb) / (lum3(textureLod(uAsph, vec2(0.5), 10.0).rgb) + 1e-3);
            vec3 n1 = texture2D(uAsphN, u1).xyz * 2.0 - 1.0;
            c = mix(c, vec3(lum3(c)), 0.8) * 0.125 * clamp(gl, 0.6, 1.5) * (0.8 + 0.4 * mid) * (0.88 + 0.24 * h21(slab + 9.0)) * vec3(1.0, 0.99, 0.96);
            gRough = 0.93;
            gTilt = vec2(n1.x, -n1.y) * 0.45;
          }
          #endif
        } else if (sid == 4.0) {
          // water: dark, slow ripples, the sky on it
          float r = vnoise(vXZ * 0.45 + vec2(uTime * 0.25, uTime * 0.12)) * vnoise(vXZ * 0.9 - vec2(uTime * 0.18, 0.0));
          c *= 0.55 + 0.3 * r;
          gRough = 0.1 + 0.12 * r;
        } else if (sid == 5.0) {
          #ifdef PHOTO
          // a path through a park: rolled pale gravel (calcestre), darker where feet and rain have packed it;
          // a footway mapped on its own beside a street: the same poured asphalt as the raised pavements
          float tread = vnoise(vXZ * 0.5 + 13.0);
          vec3 gravel = vec3(0.3, 0.262, 0.2) * (0.74 + 0.3 * big + 0.24 * (tread - 0.5)) * (1.0 + close * (fnoise(vXZ * 43.0) * fnoise(vXZ * 71.0 + 5.0) * 1.6 - 0.4));
          float park = smoothstep(0.3, 0.7, vAux + 0.3 * (vnoise(vXZ * 0.8) - 0.5));
          c = mix(yard(vXZ, px, big, mid, 0.0), gravel, park);
          gRough = mix(0.9, 0.96, park);
          #else
          c *= 0.9 + 0.1 * (fine - 0.5) + 0.1 * big;
          c *= 1.0 + close * (fnoise(vXZ * 31.0) - 0.5) * 0.4;
          #endif
        } else if (sid == 6.0) {
          // porphyry setts: greyer than painted, polished where tyres run
          // (the stone-by-stone pattern gives way to its mean tone before single setts fall under a pixel)
          #ifdef PHOTO
          // porphyry setts in their fans, photographed; two placements cross-faded in patches
          // (stone streets keep the light they were tuned in: the extra share of sky is the tarmac's and the paving's)
          gFill = 0.0;
          vec2 u1 = vec2(vXZ.x, -vXZ.y) / 3.3, u2 = vec2(vXZ.y, vXZ.x) / 3.3 + 0.43;
          float w = smoothstep(0.42, 0.58, vnoise(vXZ * 0.09 + 31.0));
          float mean = lum3(textureLod(uSett, vec2(0.5), 10.0).rgb) + 1e-3;
          vec3 st = mix(texture2D(uSett, u1).rgb, texture2D(uSett, u2).rgb, w) / mean;
          vec3 arm = mix(texture2D(uSettA, u1).xyz, texture2D(uSettA, u2).xyz, w);
          vec3 n1 = texture2D(uSettN, u1).xyz * 2.0 - 1.0, n2 = texture2D(uSettN, u2).xyz * 2.0 - 1.0;
          gTilt = mix(vec2(n1.x, -n1.y), vec2(n2.y, n2.x), w) * 1.1;
          // (porphyry is a dark stone: red-brown and violet-grey; each sett keeps its own tone, the joints stay dark)
          c = mix(c, vec3(lum) * vec3(1.05, 1.0, 0.95), 0.3) * mix(vec3(lum3(st)), st, 0.72) * pow(clamp(lum3(st), 0.2, 2.0), 0.5) * (0.84 + 0.2 * big) * mix(1.0, arm.r, 0.8) * 0.72;
          // worn where tyres run, but stone, not glass: looking into the sun it keeps its colour
          gRough = mix(0.56, 0.93, arm.g) - 0.1 * (mid - 0.5);
          #else
          vec3 laid = mix(setts(vXZ), vec3(0.92, 0.85, 0.81), smoothstep(0.03, 0.085, px));
          c = mix(c, vec3(lum) * vec3(1.05, 1.0, 0.95), 0.3) * laid * (0.84 + 0.2 * big + 0.12 * (vnoise(vXZ * 1.3 + 2.0) - 0.5));
          gRough = 0.66 - 0.2 * (mid - 0.5) - 0.14 * (vnoise(vXZ * 1.3 + 2.0) - 0.5) + close * 0.2 * (fine - 0.5);
          #endif
        } else if (sid == 7.0) {
          c *= cobbles(vXZ) * (0.9 + 0.12 * big);
          gRough = 0.62;
        } else if (sid == 8.0) {
          #ifdef PHOTO
          if (vc.r < 0.66) {
            // a street or square of masselli: big granite blocks laid in diagonal courses, worn smooth and dark
            // with a century of tyres, every block its own grey, pink-grey or blue-grey
            c = masselli(vXZ, px, big, gRough, gTilt);
          } else {
          #endif
          // granite strips and slabs: the smoothest stone in the street
          vec2 slab = floor(vXZ / vec2(0.9, 0.6));
          float speck = fnoise(R1 * vXZ * 23.0) * fnoise(R2 * vXZ * 41.0 + 3.0);
          c = mix(c, vec3(lum), 0.4) * (0.92 + 0.1 * h21(slab) - 0.2 * joints(vXZ, vec2(0.9, 0.6))) * (0.9 + 0.24 * speck);
          gRough = 0.42 + 0.1 * h21(slab + 5.0);
          #ifdef PHOTO
          c *= 0.42;
          }
          #endif
        } else if (vc.r > 0.92) {
          #ifdef PHOTO
          // (the paint written into the ground mesh is not drawn here: the street-aligned layer lays every
          // marking, in one hand; what was painted under it shows instead)
          discard;
          #else
          // road paint: worn through in patches, greyed by tyres
          float wear = vnoise(vXZ * 1.9 + 4.0) * 0.55 + fnoise(vXZ * 11.0) * 0.45;
          if (wear > mix(1.2, 0.6, 1.0 - smoothstep(0.1, 0.3, px))) discard;
          c *= 0.74 + 0.16 * fine - 0.1 * big;
          gRough = 0.55;
          #endif
        } else if (abs(vc.r - 0.851) < 0.015 && vc.r > vc.b + 0.03) {
          // kerbstones: pale granite
          float speck = fnoise(R1 * vXZ * 23.0) * fnoise(R2 * vXZ * 41.0 + 3.0);
          c = vec3(lum) * vec3(1.02, 1.0, 0.97) * (0.82 + 0.12 * mid) * (1.0 + close * (speck * 0.9 - 0.2));
          gRough = 0.5;
        } else if (abs(vc.r - 0.706) < 0.015 && vc.b > vc.r) {
          // rail heads: polished steel
          // rail heads: worn steel, bright only where the sun's mirror ray meets the eye
          c = vec3(0.42, 0.43, 0.45) * (0.8 + 0.3 * mid);
          gRough = 0.5 + 0.2 * fine; gMetal = 1.0;
        } else {
          c *= 0.92 + 0.12 * big + 0.06 * (fine - 0.5);
          #ifdef PHOTO
          // the plain ground inside the blocks (forecourts, yards, the field of a traffic island): poured concrete
          // in bays, grey and stained. (The map has nothing there; the base under the whole city is this too.)
          if (sid == 0.0 && abs(vc.r - 0.741) < 0.02 && abs(vc.b - 0.643) < 0.02) {
            c = yard(vXZ, px, big, mid, 1.0);
            gRough = 0.92;
          }
          #endif
        }
        // the city's grime: nothing is one flat tone over a whole block
        c *= 0.93 + 0.14 * vnoise(vXZ * 0.011 + 5.0);
        #ifdef PHOTO
        // after rain: everything darker, a film of water that pools in the hollows and mirrors the street
        if (uWet > 0.0 && sid != 2.0 && sid != 4.0) {
          float pool = smoothstep(0.38, 0.62, vnoise(vXZ * 0.23 + 40.0));
          c *= mix(1.0, 0.5, uWet);
          gRough = mix(gRough, mix(0.3, 0.05, pool), uWet);
          gTilt *= mix(1.0, mix(0.6, 0.04, pool), uWet);
        }
        #endif
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(gRough, 0.05, 1.0);')
      .replace('#include <lights_fragment_end>', photos ? '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= mix(vec3(1.0), uSkyFill, gFill);' : '#include <lights_fragment_end>')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(normalize(vec3(gTilt.x, 1.0, gTilt.y)), 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => (photos ? 'street-v13-photo' : 'street-v1');
  return m;
}
