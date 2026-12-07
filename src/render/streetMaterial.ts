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
export function streetMaterial(time: { value: number }, tile: { value: THREE.Vector4 }, photos?: { asphalt: PhotoSet; setts: PhotoSet; wet: { value: number } }) {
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
    }
    s.vertexShader = s.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <common>', '#include <common>\nattribute float surf;\nvarying float vSurf;\nvarying vec2 vXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvXZ = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', GROUND_COMMON + '\nfloat gRough = 0.9; float gMetal = 0.0; vec2 gTilt = vec2(0.0);\n'
        + '#ifdef PHOTO\nuniform float uWet; uniform sampler2D uAsph; uniform sampler2D uAsphN; uniform sampler2D uAsphA; uniform sampler2D uSett; uniform sampler2D uSettN; uniform sampler2D uSettA;\n#endif\n'
        + 'float lum3(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }\n'
        // two turns of the noise lattice, so fine grain never lines up with the world axes
        + 'const mat2 R1 = mat2(0.8, -0.6, 0.6, 0.8); const mat2 R2 = mat2(0.28, 0.96, -0.96, 0.28);\n'
        // fine grain: noise on a wrapped lattice. The shared hash loses its precision at centimetre scale a
        // kilometre from the origin and draws a plaid; this one repeats every 1024 cells and stays exact
        + 'float fh(vec2 i) { i = mod(i, 1024.0); vec3 p3 = fract(vec3(i.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\n'
        + 'float fnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), u.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), u.x), u.y); }\n')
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
          // asphalt: sun-bleached warm grey, darker smoother repair patches, aggregate up close
          c = vec3(lum) * vec3(1.06, 1.0, 0.93) * 1.05;
          float fresh = smoothstep(0.57, 0.6, vnoise(vXZ * 0.085 + 7.0));
          float blot = vnoise(vXZ * 1.3 + 2.0);
          c *= mix(1.0, 0.66, fresh) * (0.84 + 0.26 * big + 0.14 * (mid - 0.5) + 0.07 * (blot - 0.5));
          #ifdef PHOTO
          c *= vec3(0.93, 1.0, 1.1);   // (cooler than the classic ground's sun-bleached grey: the low sun warms it again)
          // the photographed tarmac at two scales and two turns, cross-faded in patches so no repeat can be followed
          vec2 p1 = R1 * vXZ / 3.4, p2 = R2 * vXZ / 7.9 + 0.31;
          vec2 u1 = vec2(p1.x, -p1.y), u2 = vec2(p2.x, -p2.y);
          float w = smoothstep(0.3, 0.7, vnoise(vXZ * 0.17 + 21.0));
          float mean = lum3(textureLod(uAsph, vec2(0.5), 10.0).rgb) + 1e-3;
          float pl = mix(lum3(texture2D(uAsph, u1).rgb), lum3(texture2D(uAsph, u2).rgb), w) / mean;
          vec3 arm = mix(texture2D(uAsphA, u1).xyz, texture2D(uAsphA, u2).xyz, w);
          vec3 n1 = texture2D(uAsphN, u1).xyz * 2.0 - 1.0, n2 = texture2D(uAsphN, u2).xyz * 2.0 - 1.0;
          gTilt = mix(vec2(0.8, 0.6) * n1.x + vec2(0.6, -0.8) * n1.y, vec2(0.28, -0.96) * n2.x + vec2(-0.96, -0.28) * n2.y, w) * 1.5;
          c *= pow(clamp(pl, 0.4, 1.8), 1.25) * mix(1.0, arm.r, 0.6) * 0.86;
          gRough = mix(0.74, 1.0, arm.g) - 0.1 * fresh - 0.08 * smoothstep(0.5, 0.8, vnoise(vXZ * 0.4 + 9.0));
          #else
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
          c = mix(vec3(lum3(c)), c, 0.7);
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
          // squares and flat paving: the stone's grain and relief from the photographed set, a calmer, darker tone
          vec2 u1 = vec2(vXZ.x, -vXZ.y) / 2.9;
          float gl = lum3(texture2D(uAsph, u1).rgb) / (lum3(textureLod(uAsph, vec2(0.5), 10.0).rgb) + 1e-3);
          vec3 n1 = texture2D(uAsphN, u1).xyz * 2.0 - 1.0;
          // (grey granite slabs, weathered: a third of the painted tone, each slab its own, dark joints)
          c *= 0.125 * clamp(gl, 0.6, 1.5) * (0.8 + 0.4 * mid) * (0.82 + 0.36 * h21(slab + 9.0)) * vec3(1.0, 0.99, 0.96);
          gRough = 0.93;
          gTilt = vec2(n1.x, -n1.y) * 0.45;
          #endif
        } else if (sid == 4.0) {
          // water: dark, slow ripples, the sky on it
          float r = vnoise(vXZ * 0.45 + vec2(uTime * 0.25, uTime * 0.12)) * vnoise(vXZ * 0.9 - vec2(uTime * 0.18, 0.0));
          c *= 0.55 + 0.3 * r;
          gRough = 0.1 + 0.12 * r;
        } else if (sid == 5.0) {
          c *= 0.9 + 0.1 * (fine - 0.5) + 0.1 * big;
          c *= 1.0 + close * (fnoise(vXZ * 31.0) - 0.5) * 0.4;
        } else if (sid == 6.0) {
          // porphyry setts: greyer than painted, polished where tyres run
          // (the stone-by-stone pattern gives way to its mean tone before single setts fall under a pixel)
          #ifdef PHOTO
          // porphyry setts in their fans, photographed; two placements cross-faded in patches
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
          // granite strips and slabs: the smoothest stone in the street
          vec2 slab = floor(vXZ / vec2(0.9, 0.6));
          float speck = fnoise(R1 * vXZ * 23.0) * fnoise(R2 * vXZ * 41.0 + 3.0);
          c = mix(c, vec3(lum), 0.4) * (0.92 + 0.1 * h21(slab) - 0.2 * joints(vXZ, vec2(0.9, 0.6))) * (0.9 + 0.24 * speck);
          gRough = 0.42 + 0.1 * h21(slab + 5.0);
        } else if (vc.r > 0.92) {
          // road paint: worn through in patches, greyed by tyres
          float wear = vnoise(vXZ * 1.9 + 4.0) * 0.55 + fnoise(vXZ * 11.0) * 0.45;
          if (wear > mix(1.2, 0.6, 1.0 - smoothstep(0.1, 0.3, px))) discard;
          c *= 0.74 + 0.16 * fine - 0.1 * big;
          gRough = 0.55;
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
          // the plain ground inside the blocks (forecourts, yards): poured concrete and gravel, grey and stained
          if (sid == 0.0 && vc.r > 0.8 && vc.g > 0.8) {
            vec2 u1 = vec2(vXZ.y, vXZ.x) / 4.1;
            float gl = lum3(texture2D(uAsph, u1).rgb) / (lum3(textureLod(uAsph, vec2(0.5), 10.0).rgb) + 1e-3);
            // (cast in bays three metres square, a dark joint between them)
            vec2 bay = vXZ / 3.0;
            float bj = 1.0 - smoothstep(0.0, 0.012 + px * 0.4, min(abs(fract(bay.x) - 0.5), abs(fract(bay.y) - 0.5)) - 0.488 > 0.0 ? 0.0 : 0.5 - max(abs(fract(bay.x) - 0.5), abs(fract(bay.y) - 0.5)));
            c = vec3(0.125, 0.12, 0.112) * clamp(gl, 0.6, 1.5) * (0.74 + 0.4 * big + 0.2 * (mid - 0.5)) * (0.86 + 0.28 * h21(floor(bay))) * (1.0 - 0.45 * bj * (1.0 - smoothstep(0.03, 0.1, px)));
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
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(normalize(vec3(gTilt.x, 1.0, gTilt.y)), 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => (photos ? 'street-v7-photo' : 'street-v1');
  return m;
}
