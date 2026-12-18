import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WIND as CITY_WIND, WIND_GLSL } from './wind';

// The avenue trees grown by tools/blender/plane_trees.py (public/models/trees-next): plane trees in three habits
// (free, leaning, grown over the street), a young plane and limes. A tree is wood (stem, limbs, branches, twigs:
// swept tubes under a tiling bark) and leaves (folded cards carrying sprays of lobed leaves, cut out by alpha).
// Three levels of detail as meshes, and an impostor (eight sides and the top) for the distance.
//
// Space: metres, y up, origin at the foot of the stem, +x the side of the road (the habit grows that way).
//
// Wind is carried per vertex in two attributes (0..1):
//   _wind  x: stem sway weight (0 at the foot, 1 at the top)   y: limb sway weight (0 at the fork, 1 at the limb's end)
//          z: the limb's phase                                 w: leaf flutter weight (0 on wood and at a card's cut end)
//   _tree  x: branch sway weight (0 where a branch leaves wood thicker than 6 cm, 1 three metres out)
//          y: the card's or the branch's phase                 z: ambient occlusion (dark inside the crown)
//          w: leaves: tint variation; wood: 1 on thin young wood, 0 on the old stem

export interface CrownExtent { back: number; front: number; side: number; bottom: number; bottomMin: number; top: number }
export interface TreeLod { wood: THREE.BufferGeometry | null; leaf: THREE.BufferGeometry | null; triangles: number }
export interface ImpostorFrames { frames: { u: number; v: number }[] }
export interface TreeVariant {
  name: string;
  species: 'plane' | 'lime';
  /** 0 free, 1 leaning, 2 grown over the street, 3 young plane, 4 lime */
  habit: number;
  height: number;
  forkHeight: number;
  trunkRadius: number;
  /** radius of the flared foot at the ground */
  footRadius: number;
  /** half the crown's width across the street, and how far its centre stands toward the road from the stem */
  crownRadius: number;
  lean: number;
  /** how far the stem itself has moved toward the road at the fork */
  stemLean: number;
  /** measured on the near mesh at scale 1: reach toward the wall, over the road, along the street; the leaves' underside over the road */
  extent: CrownExtent;
  /** near, mid, far (null where that file was not loaded) */
  lods: (TreeLod | null)[];
  impostor: ImpostorFrames | null;
}
export interface ImpostorInfo { frame: number; frameU: number; frameV: number; metres: number; centreHeight: number; elevationDeg: number }
export interface TreeUniforms {
  uTime: { value: number };
  /** x, z: the wind's direction; y: its strength (1 = a fresh breeze) */
  uWind: { value: THREE.Vector3 };
  /** toward the sun, world space */
  uSunDir: { value: THREE.Vector3 };
  /** the depth of the sun's shadow map in metres (far minus near), so a shader can ask "is anything more than n metres toward the sun?" */
  uShadowSpan: { value: number };
}
export interface TreeMaterials { bark: THREE.MeshStandardMaterial; leaf: THREE.MeshStandardMaterial; barkDepth: THREE.MeshDepthMaterial; leafDepth: THREE.MeshDepthMaterial }
export interface PlaneTrees {
  variants: TreeVariant[];
  byName: Map<string, TreeVariant>;
  /** the variants of one habit */
  ofHabit(habit: number): TreeVariant[];
  /** switch distances in metres: near | mid | far | impostor */
  lodDistances: [number, number, number];
  uniforms: TreeUniforms;
  materials: Record<'plane' | 'lime', TreeMaterials>;
  /** for the rows' cross-fades: the hand-over bands (near, mid, far, impostor) and a material set a level that reads its band */
  fade: {
    bands: { value: THREE.Vector4 }[]; materials: Record<'plane' | 'lime', { bark: THREE.Material; leaf: THREE.Material }[]>; impostor(variant: TreeVariant): THREE.Material | null;
    /** a set of the same fading materials (near, mid, far) on bands of the caller's own: the parks' trees hand over at their own distances */
    on(bands: { value: THREE.Vector4 }[]): Record<'plane' | 'lime', { bark: THREE.Material; leaf: THREE.Material }[]>;
  };
  impostor: { info: ImpostorInfo; geometry: THREE.BufferGeometry; material(variant: TreeVariant): THREE.Material; /** a card of its own for a caller's hand-over band, and its shadow */ fresh(variant: TreeVariant): THREE.Material; depth(variant: TreeVariant): THREE.Material } | null;
  dispose(): void;
}

interface Manifest {
  lods: { files: string[]; distances: [number, number, number] };
  bark: { plane: [string, string]; rough: [string, string]; metresAcross: number };
  leaves: { plane: [string, string]; lime: [string, string] };
  variants: (Omit<TreeVariant, 'lods' | 'impostor'> & { tris: Record<string, { wood: number; leaf: number }> })[];
  impostor: (ImpostorInfo & { files: [string, string]; variants: { name: string; frames: { u: number; v: number }[] }[] }) | null;
}

/** what avenueTrees fits a habit by: the same shape as cardTrees' crownExtent, measured on the mesh */
export function crownExtentOf(v: TreeVariant, scale = 1) {
  return { back: v.extent.back * scale, front: v.extent.front * scale, bottom: v.extent.bottom * scale, along: v.extent.side * scale };
}

const WIND = /* glsl */ `
  uniform float uTime; uniform vec3 uWind;
  attribute vec4 _wind; attribute vec4 _tree;
  ${WIND_GLSL}
  mat4 treeMatrix() {
    #ifdef USE_INSTANCING
    return modelMatrix * instanceMatrix;
    #else
    return modelMatrix;
    #endif
  }
  vec3 treeWind(vec3 p, vec3 n, vec3 origin) {
    float ph = dot(origin.xz, vec2(0.37, 0.23));
    // (the city's gusts, src/render/wind.ts, and this tree's own rocking on them)
    float s = uWind.y * windGust(origin.xz) * (0.62 + 0.38 * sin(uTime * 0.31 + ph * 0.4));
    // (the wind's world direction in the tree's own frame: every tree in a street leans the same way)
    vec2 dir = windDir(treeMatrix());
    // the whole tree leans with the gust and rocks a little
    p.xz += dir * (s * _wind.x * (0.11 + 0.05 * sin(uTime * 0.83 + ph)));
    // each limb on its own beat
    float lp = _wind.z * 6.2832 + ph;
    p.xz += dir * (s * _wind.y * 0.20 * sin(uTime * 1.27 + lp));
    p.y += s * _wind.y * 0.07 * sin(uTime * 1.71 + lp * 1.3);
    // branches
    float bp = _tree.y * 6.2832 + lp;
    p += vec3(sin(uTime * 2.3 + bp), 0.6 * cos(uTime * 2.9 + bp), cos(uTime * 2.1 + bp * 1.7)) * (s * _tree.x * 0.05);
    // leaves
    p += n * (_wind.w * s * 0.035 * sin(uTime * 6.1 + _tree.y * 40.0 + p.x * 1.9));
    return p;
  }
  vec3 treeOrigin() {
    #ifdef USE_INSTANCING
    return (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #else
    return (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #endif
  }`;
const WIND_APPLY = /* glsl */ `
  #include <begin_vertex>
  transformed = treeWind(transformed, normal, treeOrigin());`;

/**
 * The impostor's card leans with the wind as the grown tree's stem does (its mean over the crown: limbs and leaves
 * rock about it), its foot held, so a tree handed over to its card in the distance keeps moving. Wraps an impostor
 * material (its vertex code places the card as `wp` from the tree's foot `o` and scale `sc`).
 */
function withSway<T extends THREE.Material>(m: T, u: TreeUniforms): T {
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    inner.call(m, s, r);
    s.uniforms.uTime = u.uTime; s.uniforms.uWind = u.uWind;
    s.vertexShader = s.vertexShader
      .replace('void main() {', `uniform float uTime; uniform vec3 uWind;\n${WIND_GLSL}\nvoid main() {`)
      .replace('vec4 mvPosition = viewMatrix * vec4(wp, 1.0);', `{
          float ph = dot(o.xz, vec2(0.37, 0.23));
          float gust = uWind.y * windGust(o.xz) * (0.62 + 0.38 * sin(uTime * 0.31 + ph * 0.4));
          float up = clamp((wp.y - o.y) / max((uFrame.w + 0.5 * uFrame.z) * sc, 1.0), 0.0, 1.0);
          wp.xz += uWind.xz * (gust * up * (0.11 + 0.05 * sin(uTime * 0.83 + ph)));
        }
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);`);
  };
  m.customProgramCacheKey = () => key.call(m) + '-sway';
  return m;
}

function deinterleave(g: THREE.BufferGeometry) {
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name];
    if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
    const src = a.array as unknown as { constructor: new (n: number) => THREE.TypedArray };
    const out = new src.constructor(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = (a as THREE.InterleavedBufferAttribute).data.array[i * (a as THREE.InterleavedBufferAttribute).data.stride + (a as THREE.InterleavedBufferAttribute).offset + k];
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
  }
  return g;
}

/** parses one of the three glb files into geometries by node name ("<variant>_wood", "<variant>_leaf") */
export async function parseTreeGlb(data: ArrayBuffer): Promise<Map<string, THREE.BufferGeometry>> {
  const gltf = await new GLTFLoader().parseAsync(data, '');
  const out = new Map<string, THREE.BufferGeometry>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) out.set(m.name, deinterleave(m.geometry));
  });
  return out;
}

function texture(loader: THREE.TextureLoader, url: string, colour: boolean, repeat: boolean, anisotropy: number) {
  const t = loader.load(url);
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = anisotropy;
  // (the glb's uv has v up, as the atlases were painted)
  t.flipY = false;
  return t;
}

function barkMaterials(plane: THREE.Texture, planeN: THREE.Texture, rough: THREE.Texture, roughN: THREE.Texture, kind: 'plane' | 'lime', u: TreeUniforms) {
  const bark = new THREE.MeshStandardMaterial({ map: kind === 'plane' ? plane : rough, normalMap: kind === 'plane' ? planeN : roughN, roughness: 0.88, metalness: 0 });
  // (the maps are painted green-up; the glb's v runs down)
  bark.normalScale.set(1, -1);
  bark.onBeforeCompile = (s) => {
    s.uniforms.uTime = u.uTime; s.uniforms.uWind = u.uWind;
    s.uniforms.uRough = { value: rough }; s.uniforms.uRoughN = { value: roughN };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + WIND + '\nvarying vec4 vTreeB; varying vec3 vBarkP;')
      .replace('#include <begin_vertex>', WIND_APPLY + '\nvTreeB = _tree; vBarkP = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRough; uniform sampler2D uRoughN; varying vec4 vTreeB; varying vec3 vBarkP;
        float bkh(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
        float bkn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(bkh(i), bkh(i + vec3(1, 0, 0)), f.x), mix(bkh(i + vec3(0, 1, 0)), bkh(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(bkh(i + vec3(0, 0, 1)), bkh(i + vec3(1, 0, 1)), f.x), mix(bkh(i + vec3(0, 1, 1)), bkh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
        float barkFoot;`)
      // a plane keeps its rough grey bark at the foot; it breaks up into the plates between 0.5 and 2 m
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${kind === 'plane' ? `
        // a plane's bark is pale and soft: the painted plates, seen from the street under a warm low sun, read
        // too hard-edged, too dark and too colourful (camouflage). Blur their edges, then pull the colours together
        // toward a cream-grey and take most of the saturation out
        {
          vec3 soft = texture2D(map, vMapUv, 2.0).rgb;
          vec3 bk = mix(soft, diffuseColor.rgb, 0.55);
          bk = mix(vec3(dot(bk, vec3(0.299, 0.587, 0.114))), bk, 0.7);
          // the darkest plates are old bark about to fall, a grey-olive, never the near-black that reads as camouflage
          float bl = dot(bk, vec3(0.299, 0.587, 0.114));
          bk = mix(bk, bk * (0.30 / max(bl, 0.05)), 0.6 * (1.0 - smoothstep(0.16, 0.34, bl)));
          diffuseColor.rgb = mix(vec3(0.5, 0.49, 0.42), bk, 0.72);
        }` : ''}
        barkFoot = ${kind === 'plane' ? '1.0 - smoothstep(0.5, 1.9, vBarkP.y + 1.6 * bkn(vBarkP * 2.2) - 0.8)' : '0.0'};
        diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uRough, vMapUv).rgb, barkFoot);
        // young wood is smoother and one colour; the inside of the crown is in shade
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.35, 0.28), 0.55 * vTreeB.w);
        diffuseColor.rgb *= 0.55 + 0.45 * vTreeB.z;
        // high in the crown the limbs stood out pale against the leaves: there the bark is younger and greener
        // and sits in the leaves' own shade
        {
          float up = smoothstep(4.5, 11.0, vBarkP.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.68, 0.56), up);
        }`)
      .replace('#include <normal_fragment_maps>', `
        vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(uRoughN, vNormalMapUv).xyz, barkFoot) * 2.0 - 1.0;
        mapN.xy *= normalScale * (1.0 - 0.7 * vTreeB.w);
        normal = normalize(tbn * mapN);`);
  };
  bark.customProgramCacheKey = () => 'tree-bark-v4-' + kind;
  const barkDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  barkDepth.onBeforeCompile = (s) => {
    s.uniforms.uTime = u.uTime; s.uniforms.uWind = u.uWind;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + WIND).replace('#include <begin_vertex>', WIND_APPLY);
  };
  barkDepth.customProgramCacheKey = () => 'tree-bark-depth-v1';
  return { bark, barkDepth };
}

function leafMaterials(map: THREE.Texture, aux: THREE.Texture, u: TreeUniforms) {
  const leaf = new THREE.MeshStandardMaterial({ map, normalMap: aux, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0 });
  leaf.normalScale.set(1, -1);
  leaf.onBeforeCompile = (s) => {
    s.uniforms.uTime = u.uTime; s.uniforms.uWind = u.uWind; s.uniforms.uSunDir = u.uSunDir; s.uniforms.uShadowSpan = u.uShadowSpan;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + WIND + '\nvarying vec4 vTreeL; varying vec3 vLeafN;')
      .replace('#include <begin_vertex>', WIND_APPLY + `
        vTreeL = _tree;
        vec3 leafN = normal;
        #ifdef USE_INSTANCING
        leafN = mat3(instanceMatrix) * leafN;
        #endif
        vLeafN = normalize(mat3(modelMatrix) * leafN);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir; uniform float uShadowSpan; varying vec4 vTreeL; varying vec3 vLeafN; float leafThrough; float leafFar;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // the atlas carries a few turned leaves: lit from behind they read as red dots, so they are held to a yellow-olive
        {
          float turned = clamp((diffuseColor.r - diffuseColor.g) * 5.0 + 0.15, 0.0, 1.0);
          float ll = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, ll * vec3(1.12, 1.0, 0.42), 0.8 * turned);
        }
        // card by card a little yellower or deeper, and darker inside the crown
        diffuseColor.rgb *= mix(vec3(0.86, 0.94, 0.80), vec3(1.16, 1.06, 0.82), vTreeL.w) * (0.42 + 0.58 * vTreeL.z);
        leafThrough = texture2D(normalMap, vNormalMapUv).a;
        // far off a card is a few pixels: each painted leaf's own gloss, tilt and lit pane then land on single
        // pixels and the sunlit side of a crown breaks into white speckle. From 60 to 150 m the card goes matt,
        // keeps only the crown's rounded normal, and its pane takes the picture's mean
        leafFar = smoothstep(60.0, 150.0, length(vViewPosition));
        leafThrough = mix(leafThrough, 0.4, leafFar);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.96, leafFar);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, leafFar));`)
      // the card is lit by the crown's rounded normal, the same on both faces, bent by each painted leaf
      .replace('#include <normal_fragment_begin>', `
        vec3 normal = normalize((viewMatrix * vec4(vLeafN, 0.0)).xyz);
        vec3 nonPerturbedNormal = normal;
        mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv);`)
      // Seen against the sun a leaf is a lit pane, and a crown is not a solid: the sun comes through several layers
      // of leaves, so the underside of a crown in sunlight is a luminous yellow-green, not a shadow. The shadow map
      // is asked twice: the usual test (is this leaf in direct sun), and one with a bias as deep as a row of crowns
      // (is anything more than 26 m toward the sun: a low sun along an avenue comes through the crowns ahead, and
      // a solid test leaves the whole canopy black). A leaf under the canopy gets the light that has filtered down
      // to it, less the deeper it hangs. The cost: a house closer than that does not shade the leaves' glow.
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float through = pow(max(dot(-normalize(vViewPosition), sunV), 0.0), 2.5);
          vec3 sunNow = vec3(0.0);
          float direct = 1.0, open = 1.0;
          #if NUM_DIR_LIGHTS > 0
          sunNow = directionalLights[0].color * 0.139;
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          DirectionalLightShadow ls = directionalLightShadows[0];
          if (receiveShadow) {
            direct = getShadow(directionalShadowMap[0], ls.shadowMapSize, ls.shadowIntensity, ls.shadowBias, ls.shadowRadius, vDirectionalShadowCoord[0]);
            vec3 sc = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
            if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) {
              vec2 px = 1.5 / ls.shadowMapSize;
              float zc = sc.z + ls.shadowBias - 26.0 / uShadowSpan;
              open = 0.25 * (texture2DCompare(directionalShadowMap[0], sc.xy + px, zc) + texture2DCompare(directionalShadowMap[0], sc.xy - px, zc)
                + texture2DCompare(directionalShadowMap[0], sc.xy + vec2(px.x, -px.y), zc) + texture2DCompare(directionalShadowMap[0], sc.xy + vec2(-px.x, px.y), zc));
            }
          }
          #endif
          #endif
          // what reaches a leaf through the crown above it: most of it near the crown's skin, a third deep inside
          float filtered = open * (1.0 - direct) * (0.30 + 0.45 * vTreeL.z);
          float reach = direct + filtered;
          vec3 pane = diffuseColor.rgb * vec3(1.0, 0.92, 0.45) * sunNow * leafThrough;
          totalEmissiveRadiance += pane * reach * (0.5 * max(0.0, -dot(vLeafN, uSunDir)) + 1.5 * through);
          // and the light scattered about inside a sunlit crown, whichever way a leaf faces
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.95, 1.0, 0.55) * sunNow * (0.55 * filtered + 0.06 * open);
        }`);
  };
  leaf.customProgramCacheKey = () => 'tree-leaf-v5';
  const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 });
  leafDepth.onBeforeCompile = (s) => {
    s.uniforms.uTime = u.uTime; s.uniforms.uWind = u.uWind;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + WIND).replace('#include <begin_vertex>', WIND_APPLY);
  };
  leafDepth.customProgramCacheKey = () => 'tree-leaf-depth-v1';
  return { leaf, leafDepth };
}

/**
 * A level of detail's share of a cross-fade (rows only). `band`: the distance from the eye at which this level
 * comes in and the one at which it goes out, and half the width of each hand-over. Inside a hand-over both levels
 * are drawn and each keeps its share of the pixels of one screen pattern: this one where the pattern is under its
 * own weight, its neighbour the rest, so the two always add up to one whole tree and nothing pops.
 * The distance is the tree's foot to the eye, as the rows' sorter takes it, so all of a tree fades as one.
 */
export function withFade<T extends THREE.Material>(m: T, band: { value: THREE.Vector4 }): T {
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    inner.call(m, s, r);
    s.uniforms.uTreeFade = band;
    s.vertexShader = s.vertexShader.replace('void main() {', `uniform vec4 uTreeFade; varying vec2 vTreeFade;
      void main() {
        #ifdef USE_INSTANCING
          vec3 treeAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 treeAt = modelMatrix[3].xyz;
        #endif
        float treeD = length(vec3(treeAt.x - cameraPosition.x, cameraPosition.y, treeAt.z - cameraPosition.z));
        // (far inside its coming-in distance a copy is whole: the stand-ins the reflection probe sees round the car)
        vTreeFade = vec2(treeD < uTreeFade.x - 3.0 * uTreeFade.z ? 1.0 : smoothstep(uTreeFade.x - uTreeFade.z, uTreeFade.x + uTreeFade.z, treeD),
          1.0 - smoothstep(uTreeFade.y - uTreeFade.w, uTreeFade.y + uTreeFade.w, treeD));`);
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec2 vTreeFade;
      void main() {
        {
          float tn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (tn >= vTreeFade.x || tn < 1.0 - vTreeFade.y) discard;
        }`);
  };
  m.customProgramCacheKey = () => key.call(m) + '-fade';
  return m;
}

/** the impostor's card: placed and turned toward whoever looks (the camera, or the sun when it lays its shadow) */
const IMPOSTOR_VERTEX = /* glsl */ `
        mat4 treeM = modelMatrix;
        #ifdef USE_INSTANCING
        treeM = modelMatrix * instanceMatrix;
        #endif
        vec3 o = treeM[3].xyz;
        float sc = length(treeM[1].xyz);
        // the tree's own +x and +z on the ground
        vec2 ax = normalize(treeM[0].xz), az = normalize(treeM[2].xz);
        vec3 toCam = cameraPosition - o;
        vec2 h = normalize(toCam.xz);
        // the camera's azimuth in the tree's frame: frame k was baked from (cos, -sin) of k * 45 degrees
        float az_ = atan(-dot(h, az), dot(h, ax));
        float k = mod(floor(az_ / 0.785398 + 0.5) + 8.0, 8.0);
        vImpTop = step(0.80, normalize(toCam).y);
        vec2 f = uFrames[int(mix(k, 8.0, vImpTop))];
        vImpUv = f + vec2(position.x + 0.5, 0.5 - position.y) * uFrame.xy;
        vImpYaw = ax;
        vec3 right = vec3(h.y, 0.0, -h.x);
        vec3 wp = o + right * (position.x * uFrame.z * sc) + vec3(0.0, (uFrame.w + position.y * uFrame.z) * sc, 0.0);
        // from above: a card lying flat over the crown, image right = the tree's +x, image up = its -z
        vec3 flat_ = o + vec3(ax.x, 0.0, ax.y) * (position.x * uFrame.z * sc) - vec3(az.x, 0.0, az.y) * (position.y * uFrame.z * sc) + vec3(0.0, uFrame.w * sc, 0.0);
        wp = mix(wp, flat_, vImpTop);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;`;

/** an upright card turned to the camera about the stem, showing the nearest of eight baked sides (or the top from high above) */
function impostorMaterial(map: THREE.Texture, normals: THREE.Texture, info: ImpostorInfo, frames: { u: number; v: number }[]) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.7, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uImpN = { value: normals };
    s.uniforms.uFrames = { value: frames.map((f) => new THREE.Vector2(f.u, f.v)) };
    s.uniforms.uFrame = { value: new THREE.Vector4(info.frameU, info.frameV, info.metres, info.centreHeight) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 uFrames[9]; uniform vec4 uFrame; varying vec2 vImpUv; varying vec2 vImpYaw; varying float vImpTop;`)
      .replace('#include <project_vertex>', IMPOSTOR_VERTEX)
      .replace('#include <worldpos_vertex>', `
        #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = vec4(wp, 1.0);
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uImpN; varying vec2 vImpUv; varying vec2 vImpYaw; varying float vImpTop;')
      .replace('#include <map_fragment>', `
        vec4 impTexel = texture2D(map, vImpUv);
        diffuseColor *= impTexel;`)
      .replace('#include <normal_fragment_begin>', `
        vec3 impN = texture2D(uImpN, vImpUv).xyz * 2.0 - 1.0;
        // the baked normal is in the tree's own space: turn it by the tree's yaw
        vec3 wn = vec3(impN.x * vImpYaw.x - impN.z * vImpYaw.y, impN.y, impN.x * vImpYaw.y + impN.z * vImpYaw.x);
        vec3 normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        vec3 nonPerturbedNormal = normal;`);
  };
  m.customProgramCacheKey = () => 'tree-impostor-v1';
  return m;
}

/** the impostor's shadow: the same card turned toward the sun, cut out by the side baked from there */
function impostorDepthMaterial(map: THREE.Texture, info: ImpostorInfo, frames: { u: number; v: number }[], sun: { value: THREE.Vector3 }) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.uniforms.uImpMap = { value: map }; s.uniforms.uSunDir = sun;
    s.uniforms.uFrames = { value: frames.map((f) => new THREE.Vector2(f.u, f.v)) };
    s.uniforms.uFrame = { value: new THREE.Vector4(info.frameU, info.frameV, info.metres, info.centreHeight) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 uFrames[9]; uniform vec4 uFrame; uniform vec3 uSunDir; varying vec2 vImpUv; varying vec2 vImpYaw; varying float vImpTop;`)
      // (a depth pass is not told where its camera stands: the card turns toward the sun itself)
      .replace('#include <project_vertex>', IMPOSTOR_VERTEX.replace('vec3 toCam = cameraPosition - o;', 'vec3 toCam = uSunDir * 1000.0;'));
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uImpMap; varying vec2 vImpUv; varying vec2 vImpYaw; varying float vImpTop;')
      .replace('#include <map_fragment>', 'if (texture2D(uImpMap, vImpUv).a < 0.5) discard;');
  };
  m.customProgramCacheKey = () => 'tree-impostor-depth-v1';
  return m;
}

export interface LoadOptions {
  /** where the files are; default '/models/trees-next/' */
  base?: string;
  /** which levels of detail to fetch now: 0 near, 1 mid, 2 far. Default all three */
  lods?: number[];
  anisotropy?: number;
  uniforms?: Partial<TreeUniforms>;
}

export async function loadPlaneTrees(opts: LoadOptions = {}): Promise<PlaneTrees> {
  const base = opts.base ?? '/models/trees-next/';
  const man = (await (await fetch(base + 'trees.json')).json()) as Manifest;
  const want = opts.lods ?? [0, 1, 2];
  const geos = await Promise.all([0, 1, 2].map(async (lod) => (want.includes(lod) ? parseTreeGlb(await (await fetch(base + man.lods.files[lod])).arrayBuffer()) : null)));
  const uniforms: TreeUniforms = {
    uTime: opts.uniforms?.uTime ?? { value: 0 },
    uWind: opts.uniforms?.uWind ?? CITY_WIND,
    uSunDir: opts.uniforms?.uSunDir ?? { value: new THREE.Vector3(0.4, 0.5, 0.3).normalize() },
    uShadowSpan: opts.uniforms?.uShadowSpan ?? { value: 890 },
  };
  const loader = new THREE.TextureLoader();
  const an = opts.anisotropy ?? 8;
  const owned: THREE.Texture[] = [];
  const tex = (name: string, colour: boolean, repeat: boolean) => { const t = texture(loader, base + name, colour, repeat, an); owned.push(t); return t; };
  const bp = tex(man.bark.plane[0], true, true), bpn = tex(man.bark.plane[1], false, true), br = tex(man.bark.rough[0], true, true), brn = tex(man.bark.rough[1], false, true);
  // (the painted plates are 20 to 40 cm across; a plane's flakes are half that. The tubes wrap a whole number of
  // times, so doubling keeps the seam closed)
  for (const t of [bp, bpn, br, brn]) t.repeat.set(2, 2);
  const materials = {} as Record<'plane' | 'lime', TreeMaterials>;
  const OFF = () => ({ value: new THREE.Vector4(-1e9, 1e9, 1, 1) });
  const bands = [OFF(), OFF(), OFF(), OFF()];
  const leafTex = {} as Record<'plane' | 'lime', [THREE.Texture, THREE.Texture]>;
  for (const kind of ['plane', 'lime'] as const) {
    const lm = tex(man.leaves[kind][0], true, false), la = tex(man.leaves[kind][1], false, false);
    leafTex[kind] = [lm, la];
    materials[kind] = { ...barkMaterials(bp, bpn, br, brn, kind, uniforms), ...leafMaterials(lm, la, uniforms) };
  }
  // (each set is new materials on the same textures and programs: a set costs no texture and no compile)
  const fadeOn = (b: { value: THREE.Vector4 }[]) => {
    const out = {} as PlaneTrees['fade']['materials'];
    for (const kind of ['plane', 'lime'] as const) out[kind] = [0, 1, 2].map((lod) => ({ bark: withFade(barkMaterials(bp, bpn, br, brn, kind, uniforms).bark, b[lod]), leaf: withFade(leafMaterials(leafTex[kind][0], leafTex[kind][1], uniforms).leaf, b[lod]) }));
    return out;
  };
  const fadeMaterials = fadeOn(bands);
  const variants: TreeVariant[] = man.variants.map((v) => {
    const names = ['near', 'mid', 'far'];
    const lods = geos.map((g, lod) => (g ? { wood: g.get(v.name + '_wood') ?? null, leaf: g.get(v.name + '_leaf') ?? null, triangles: v.tris[names[lod]].wood + v.tris[names[lod]].leaf } : null));
    const imp = man.impostor?.variants.find((i) => i.name === v.name);
    const { tris: _tris, ...rest } = v;
    void _tris;
    return { ...rest, lods, impostor: imp ? { frames: imp.frames } : null };
  });
  let impostor: PlaneTrees['impostor'] = null;
  let fadeImpostor: (variant: TreeVariant) => THREE.Material | null = () => null;
  if (man.impostor) {
    const info = man.impostor;
    const a = tex(info.files[0], true, false), n = tex(info.files[1], false, false);
    const cache = new Map<string, THREE.Material>(), depths = new Map<string, THREE.Material>();
    impostor = {
      info,
      geometry: new THREE.PlaneGeometry(1, 1),
      material: (variant) => {
        let m = cache.get(variant.name);
        if (!m) { m = withSway(impostorMaterial(a, n, info, variant.impostor?.frames ?? []), uniforms); cache.set(variant.name, m); }
        return m;
      },
      // (swayed with the city's wind like the rest, so a far tree does not stand still; the shadow's card below is not)
      fresh: (variant) => withSway(impostorMaterial(a, n, info, variant.impostor?.frames ?? []), uniforms),
      depth: (variant) => {
        let m = depths.get(variant.name);
        if (!m) { m = impostorDepthMaterial(a, info, variant.impostor?.frames ?? [], uniforms.uSunDir); depths.set(variant.name, m); }
        return m;
      },
    };
    const faded = new Map<string, THREE.Material>();
    fadeImpostor = (variant) => {
      let m = faded.get(variant.name);
      if (!m) { m = withFade(withSway(impostorMaterial(a, n, info, variant.impostor?.frames ?? []), uniforms), bands[3]); faded.set(variant.name, m); }
      return m;
    };
  }
  return {
    variants,
    byName: new Map(variants.map((v) => [v.name, v])),
    ofHabit: (habit) => variants.filter((v) => v.habit === habit),
    lodDistances: man.lods.distances,
    uniforms,
    materials,
    fade: { bands, materials: fadeMaterials, impostor: fadeImpostor, on: fadeOn },
    impostor,
    dispose() {
      for (const t of owned) t.dispose();
      for (const v of variants) for (const l of v.lods) { l?.wood?.dispose(); l?.leaf?.dispose(); }
      for (const k of ['plane', 'lime'] as const) Object.values(materials[k]).forEach((m) => m.dispose());
    },
  };
}
