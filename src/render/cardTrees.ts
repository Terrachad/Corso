import * as THREE from 'three';
import { WIND as WIND_U, WIND_GLSL } from './wind';

// Trees of the redesign (?v=next): a trunk with a few limbs, and a crown made of leaf cards. Every card is a
// small square of painted leaves, cut out by alpha; the cards sit on and inside the crown's volume and are lit
// with the crown's own rounded normal, so a tree shades as one soft mass while its edge stays ragged and lets
// the sky through. Three levels of detail differ only in how many cards they carry.

function rnd(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

type Shape = {
  trunkH: number; trunkR: number; rx: number; ry: number; cy: number; card: number; leaf: [number, number, number]; turn: [number, number, number]; bark: number;
  /** a crown that grows toward the light: its centre this far along +x, and its radius on the -x side (a wall stands there) */
  reach?: number; back?: number;
  /** leaf cards per level of detail, limbs */
  cards?: [number, number, number]; limbs?: number;
};
// the plane of a Milanese viale: a clear stem to above the tram wires, the crown high over the roadway. Four
// habits, by how close the house fronts stand: free, leaning out, and grown wholly over the street
const VIALE = { trunkH: 7.6, trunkR: 0.4, rx: 4.7, ry: 3.9, cy: 12.1, card: 2.7, leaf: [0.2, 0.25, 0.085] as [number, number, number], turn: [0.5, 0.4, 0.1] as [number, number, number], bark: 0x6c685a, cards: [150, 64, 20] as [number, number, number], limbs: 6 };
const SHAPES: Record<string, Shape> = {
  // plane trees: tall, broad, the leaves turning yellow at the edges of the crown
  plane: { trunkH: 4.6, trunkR: 0.32, rx: 4.3, ry: 3.6, cy: 7.6, card: 2.5, leaf: [0.2, 0.26, 0.09], turn: [0.42, 0.36, 0.1], bark: 0x8f8a74 },
  lime: { trunkH: 3.6, trunkR: 0.25, rx: 3.2, ry: 3.6, cy: 6.6, card: 2.1, leaf: [0.16, 0.24, 0.08], turn: [0.36, 0.34, 0.1], bark: 0x5b4a3a },
  poplar: { trunkH: 2.6, trunkR: 0.24, rx: 1.5, ry: 6.2, cy: 8.4, card: 1.7, leaf: [0.15, 0.23, 0.08], turn: [0.3, 0.32, 0.1], bark: 0x6b6252 },
  ornamental: { trunkH: 2.2, trunkR: 0.16, rx: 2.1, ry: 1.8, cy: 3.8, card: 1.5, leaf: [0.22, 0.25, 0.1], turn: [0.4, 0.2, 0.12], bark: 0x4f4038 },
  // stone pine: a bare stem and a flat umbrella
  pine: { trunkH: 7.0, trunkR: 0.3, rx: 4.0, ry: 1.5, cy: 8.6, card: 2.2, leaf: [0.1, 0.17, 0.08], turn: [0.14, 0.2, 0.09], bark: 0x7a5a48 },
  viale0: { ...VIALE },
  viale1: { ...VIALE, reach: 1.7, back: 2.7 },
  viale2: { ...VIALE, reach: 2.5, back: 2.0 },
  viale3: { ...VIALE, reach: 3.3, back: 1.5 },
};
/** how far a habit's crown reaches behind its stem (toward the wall), in front of it and to either side, in metres at scale 1, leaf cards included */
export function crownExtent(species: string) {
  const S = SHAPES[species] ?? SHAPES.plane;
  const pad = S.card * 0.45;
  return { back: (S.back ?? S.rx) - (S.reach ?? 0) + pad, front: S.rx + (S.reach ?? 0) + pad, side: S.rx + pad, bottom: S.cy - S.ry - pad };
}

/** lod 0 near, 1 mid, 2 far */
export function cardTree(species: string, variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[species] ?? SHAPES.plane;
  const r = rnd(101 + variant * 977 + species.length * 131 + (species.startsWith('viale') ? species.charCodeAt(5) * 7 : 0));
  const reach = S.reach ?? 0, back = S.back ?? S.rx;
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const bark = new THREE.Color(S.bark);
  // ---- trunk and limbs: plain tubes; their uv is negative, which the material reads as "not a leaf card"
  const tube = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number, sides: number) => {
    const g = new THREE.CylinderGeometry(r1, r0, 1, sides, 1, true).translate(0, 0.5, 0);
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az), len = d.length();
    g.scale(1, len, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(ax, ay, az);
    const n = g.toNonIndexed();
    const base = pos.length / 3, P = n.attributes.position, N = n.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nrm.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(-1, -1);
      const k = 0.7 + 0.4 * Math.min(1, P.getY(i) / S.trunkH);
      col.push(bark.r * k, bark.g * k, bark.b * k);
      idx.push(base + i);
    }
  };
  // (a stem beside a wall leans out toward the light)
  const lean = (r() - 0.5) * 0.3 + reach * 0.24, leanZ = (r() - 0.5) * 0.3;
  // (the big street trees stand on a flared foot)
  if (S.limbs && lod < 2) tube(0, -0.05, 0, 0, 0.75, 0, S.trunkR * 1.6, S.trunkR * 1.0, 9);
  if (reach > 0) {
    // two lengths, so the lean is a curve and not a tilted pole
    tube(0, 0, 0, lean * 0.3, S.trunkH * 0.55, leanZ * 0.5, S.trunkR, S.trunkR * 0.84, lod === 2 ? 5 : 9);
    tube(lean * 0.3, S.trunkH * 0.55, leanZ * 0.5, lean, S.trunkH, leanZ, S.trunkR * 0.84, S.trunkR * 0.7, lod === 2 ? 5 : 9);
  } else tube(0, 0, 0, lean, S.trunkH, leanZ, S.trunkR, S.trunkR * 0.7, lod === 2 ? 5 : 8);
  const limbs = S.limbs ?? 4;
  if (lod < 2) for (let k = 0; k < limbs; k++) {
    const a = (k / limbs) * Math.PI * 2 + r() * 0.8;
    const lx = Math.cos(a), ex = reach + lx * (lx < 0 ? back : S.rx) * 0.6, ey = S.cy - S.ry * 0.25 + r() * S.ry * 0.5, ez = Math.sin(a) * S.rx * 0.6;
    tube(lean, S.trunkH - 0.2, leanZ, ex, ey, ez, S.trunkR * 0.45, S.trunkR * 0.16, 5);
    // (a fork on every limb of the big street trees: seen from under, the crown has a frame)
    if (S.limbs && lod === 0) {
      const mx = lean + (ex - lean) * 0.55, my = S.trunkH + (ey - S.trunkH) * 0.55, mz = leanZ + (ez - leanZ) * 0.55;
      tube(mx, my, mz, mx + (r() - 0.5) * S.rx * 0.7, ey + S.ry * (0.2 + r() * 0.4), mz + (r() - 0.5) * S.rx * 0.7, S.trunkR * 0.24, S.trunkR * 0.08, 4);
    }
  }
  // ---- crown: leaf cards on and inside an ellipsoid
  const cards = S.cards ? S.cards[lod] : species === 'ornamental' ? [46, 22, 9][lod] : [96, 44, 14][lod];
  const grow = [1, 1.35, 2.1][lod];
  const leaf = new THREE.Color().setRGB(...S.leaf), turn = new THREE.Color().setRGB(...S.turn);
  const c = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    // a point in the crown, crowded toward its surface
    const u = r() * 2 - 1, th = r() * Math.PI * 2, rad = Math.pow(r(), 0.35);
    const sx = Math.sqrt(1 - u * u) * Math.cos(th), sz = Math.sqrt(1 - u * u) * Math.sin(th);
    const cx = reach + sx * (sx < 0 ? back : S.rx) * rad, cy = S.cy + u * S.ry * rad, cz = sz * S.rx * rad;
    const size = S.card * (0.75 + r() * 0.5) * grow;
    e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
    q.setFromEuler(e);
    // the crown's rounded normal, tipped up a little (leaves face the sky)
    nn.set(sx, u * 0.8 + 0.35, sz).normalize();
    // sun-side leaves have turned; the inside and the underside of the crown are darker
    const depth = 0.55 + 0.45 * rad, under = 0.72 + 0.28 * (u * 0.5 + 0.5);
    c.copy(leaf).lerp(turn, Math.max(0, Math.min(1, (rad - 0.55) * 1.6 * r() + (r() < 0.12 ? 0.5 : 0)))).multiplyScalar(depth * under * (0.85 + r() * 0.3));
    const base = pos.length / 3;
    const cell = Math.floor(r() * 4), u0 = (cell % 2) * 0.5, v0 = Math.floor(cell / 2) * 0.5;
    for (const [px, py, tu, tv] of [[-0.5, -0.5, 0.02, 0.02], [0.5, -0.5, 0.48, 0.02], [0.5, 0.5, 0.48, 0.48], [-0.5, 0.5, 0.02, 0.48]]) {
      v.set(px * size, py * size, 0).applyQuaternion(q);
      pos.push(cx + v.x, cy + v.y, cz + v.z); nrm.push(nn.x, nn.y, nn.z); uv.push(u0 + tu, v0 + tv); col.push(c.r, c.g, c.b);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Four tiles of leaf sprays (white, alpha-cut): lobed plane leaves on twigs, sparse toward the rim, so a card's edge is leaves and sky, never a mass. The card's vertex colour gives the green. */
function leafTexture() {
  const N = 512, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const r = rnd(77);
  const leaf = (x: number, y: number, size: number, turn: number, shade: number) => {
    // five pointed lobes round a short stalk
    g.save(); g.translate(x, y); g.rotate(turn);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.beginPath();
    const lobes = [[-1.9, 0.5], [-1.0, 0.95], [0, 1.15], [1.0, 0.95], [1.9, 0.5]];
    g.moveTo(0, -0.25 * size);
    for (let k = 0; k < lobes.length; k++) {
      const [a, len] = lobes[k];
      g.lineTo(Math.sin(a - 0.33) * size * 0.42, -Math.cos(a - 0.33) * size * 0.42 + size * 0.2);
      g.lineTo(Math.sin(a) * size * len, -Math.cos(a) * size * len + size * 0.2);
    }
    g.lineTo(Math.sin(2.25) * size * 0.42, -Math.cos(2.25) * size * 0.42 + size * 0.2);
    g.closePath(); g.fill();
    // the midrib, a little darker
    g.strokeStyle = `rgb(${shade - 38},${shade - 38},${shade - 38})`; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, size * 0.2); g.lineTo(0, -size * 0.9); g.stroke();
    g.restore();
  };
  for (let tile = 0; tile < 4; tile++) {
    const T = N / 2, ox = (tile % 2) * T, oy = Math.floor(tile / 2) * T;
    g.save();
    g.beginPath(); g.rect(ox + 3, oy + 3, T - 6, T - 6); g.clip();
    // a few twigs from the middle, leaves along them, thinning outward
    for (let tw = 0; tw < 9; tw++) {
      const a = (tw / 9) * Math.PI * 2 + r() * 0.6, len = T * (0.3 + r() * 0.16);
      const bend = (r() - 0.5) * 0.9;
      g.strokeStyle = 'rgb(96,96,96)'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(ox + T / 2, oy + T / 2);
      let px = ox + T / 2, py = oy + T / 2;
      const steps = 9;
      for (let k = 1; k <= steps; k++) {
        const aa = a + bend * (k / steps);
        px += Math.cos(aa) * len / steps; py += Math.sin(aa) * len / steps;
        g.lineTo(px, py);
      }
      g.stroke();
      px = ox + T / 2; py = oy + T / 2;
      for (let k = 1; k <= steps; k++) {
        const aa = a + bend * (k / steps);
        px += Math.cos(aa) * len / steps; py += Math.sin(aa) * len / steps;
        const n = k < 3 ? 1 : 2 + (r() < 0.5 ? 1 : 0);
        for (let j = 0; j < n; j++) {
          if (r() < 0.12 * k / steps * 3) continue;
          leaf(px + (r() - 0.5) * 26, py + (r() - 0.5) * 26, 9 + r() * 7, r() * Math.PI * 2, 140 + Math.floor(r() * 115));
        }
      }
    }
    g.restore();
  }
  // (a solid corner: tubes sample the texture there in the shadow pass)
  g.fillStyle = '#fff'; g.fillRect(0, N - 4, 4, 4);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const WIND = /* glsl */ `
        // wind (src/render/wind.ts, as the grown trees take it): the crown leans and rocks with the city's gusts, the
        // taller the more, and each spray flutters on its own beat (trunks stand still)
        if (uv.x >= 0.0) {
          mat4 tm = modelMatrix;
          #ifdef USE_INSTANCING
          tm = modelMatrix * instanceMatrix;
          #endif
          vec3 o = tm[3].xyz;
          float ph = dot(o.xz, vec2(0.37, 0.23));
          float s = uWind.y * windGust(o.xz) * (0.62 + 0.38 * sin(uTime * 0.31 + ph * 0.4));
          float lift = clamp(position.y / 14.0, 0.0, 1.2), leaves = smoothstep(1.5, 5.0, position.y) * (0.8 + s);
          transformed.xz += windDir(tm) * (lift * (0.04 + s * (0.11 + 0.05 * sin(uTime * 0.83 + ph) + 0.1 * sin(uTime * 1.27 + ph + dot(position.xz, vec2(0.45, 0.31))))));
          transformed.x += sin(uTime * 3.1 + position.x * 2.3 + position.z * 1.7 + o.x) * 0.035 * leaves;
          transformed.z += cos(uTime * 2.6 + position.y * 2.1 + o.z) * 0.035 * leaves;
          transformed.y += sin(uTime * 3.7 + position.x * 3.1 + o.z * 0.7) * 0.025 * leaves;
        }`;
const WIND_UNIFORMS = `\nuniform float uTime;\nuniform vec3 uWind;\n${WIND_GLSL}\n`;

export function leafMaterials(sunDir: { value: THREE.Vector3 }, time: { value: number } = { value: 0 }) {
  const map = leafTexture();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  material.onBeforeCompile = (s) => {
    s.uniforms.uSunDir = sunDir; s.uniforms.uTime = time; s.uniforms.uWind = WIND_U;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + WIND_UNIFORMS + 'varying vec3 vLeafN;\nvarying vec3 vBarkP;').replace('#include <begin_vertex>', '#include <begin_vertex>' + WIND + '\nvBarkP = position;\nvec3 leafN = normal;\n#ifdef USE_INSTANCING\nleafN = mat3(instanceMatrix) * leafN;\n#endif\nvLeafN = normalize(mat3(modelMatrix) * leafN);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDir; varying vec3 vLeafN; varying vec3 vBarkP;
        float bh(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
        float bn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(bh(i), bh(i + vec3(1, 0, 0)), f.x), mix(bh(i + vec3(0, 1, 0)), bh(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(bh(i + vec3(0, 0, 1)), bh(i + vec3(1, 0, 1)), f.x), mix(bh(i + vec3(0, 1, 1)), bh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`)
      // tubes (negative uv) are solid bark; cards are cut out by the painted leaves
      .replace('#include <map_fragment>', /* glsl */ `
        if (vMapUv.x >= 0.0) {
          vec4 leafTexel = texture2D(map, vMapUv);
          if (leafTexel.a < 0.4) discard;
          diffuseColor.rgb *= leafTexel.rgb;
        } else {
          // bark: grey-olive plates that flake to pale cream and to darker green-brown, as a plane's does; fine fissures
          vec3 bp = vBarkP * vec3(17.0, 7.5, 17.0);
          float plate = bn(bp), plate2 = bn(bp * 2.3 + 7.0);
          vec3 bark = diffuseColor.rgb;
          bark = mix(bark, bark * vec3(1.3, 1.29, 1.22), smoothstep(0.6, 0.64, plate));
          bark = mix(bark, bark * vec3(0.62, 0.64, 0.56), smoothstep(0.6, 0.66, plate2) * (1.0 - smoothstep(0.58, 0.63, plate)));
          bark *= 0.86 + 0.28 * bn(vBarkP * vec3(19.0, 3.0, 19.0));
          // darker toward the foot, where the street reaches it
          bark *= 0.62 + 0.38 * smoothstep(0.0, 1.6, vBarkP.y);
          diffuseColor.rgb = bark;
        }`)
      // the crown is lit by its rounded normal on both faces, and glows a little where the sun comes through it
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(vLeafN, 0.0)).xyz);')
      // seen against the sun a leaf is a lit pane: the light comes through it, yellow-green
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vMapUv.x >= 0.0) {
          vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float through = pow(max(dot(-normalize(vViewPosition), sunV), 0.0), 2.5);
          // only where the sun reaches the leaf (the shadow map says), and only as strong as the sun is now
          vec3 sunNow = vec3(0.0);
          #if NUM_DIR_LIGHTS > 0
          sunNow = directionalLights[0].color * 0.139;
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          DirectionalLightShadow ls = directionalLightShadows[0];
          if (receiveShadow) sunNow *= getShadow(directionalShadowMap[0], ls.shadowMapSize, ls.shadowIntensity, ls.shadowBias, ls.shadowRadius, vDirectionalShadowCoord[0]);
          #endif
          #endif
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.92, 0.5) * sunNow * (0.55 * max(0.0, -dot(vLeafN, uSunDir)) + 1.5 * through);
        }`);
  };
  material.customProgramCacheKey = () => 'leaf-cards-v6';
  // shadows are cut by the same leaves
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4 });
  // a crown is not a lid: the sun finds its way through in flecks. The gaps are a pattern on the plane square to the
  // sun, so every card along one ray agrees on it and the fleck reaches the ground whatever the crown's depth
  depth.onBeforeCompile = (s) => {
    s.uniforms.uSunDir = sunDir; s.uniforms.uTime = time; s.uniforms.uWind = WIND_U;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSunP;\nuniform vec3 uSunDir;' + WIND_UNIFORMS)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${WIND}
        vec4 dwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        dwp = instanceMatrix * dwp;
        #endif
        dwp = modelMatrix * dwp;
        vec3 sa = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))), sb = cross(uSunDir, sa);
        vSunP = vec3(dot(dwp.xyz, sa), dot(dwp.xyz, sb), dwp.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vSunP;
        float dh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float dn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dh(i), dh(i + vec2(1.0, 0.0)), f.x), mix(dh(i + vec2(0.0, 1.0)), dh(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        #ifdef USE_MAP
        if (vMapUv.x >= 0.0) {
          float gap = 0.62 * dn(vSunP.xy * 1.15) + 0.38 * dn(vSunP.xy * 3.1 + 5.0);
          if (gap > 0.6) discard;
        }
        #endif`);
  };
  depth.customProgramCacheKey = () => 'leaf-depth-v3';
  return { material, depth };
}
