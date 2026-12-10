// A traffic or parked car on one atlas (tools/blender/car_atlas.py): the body, the cabin and the four wheels are
// one mesh and one draw, the wheels rolled and steered in the vertex shader; the see-through glass is a second
// draw at the near level only. The mid and the far copy are lighter meshes, each with its own textures baked from
// the near one.
//
// Textures: base (colour), fx (R occlusion, G roughness, B metalness), mask (R paint, G lamp: 1 head, 0.65 tail).
// Where the mask says paint, the car's own colour is laid under a clear coat; where it says lamp, the base colour
// glows with the night.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onCarNight } from '../carLamps';

export interface CarTextures { base: THREE.Texture; fx: THREE.Texture; mask: THREE.Texture }
export interface AtlasCar {
  /** body, cabin and wheels; `carWheel` per vertex: the wheel's axle point and 1 (front) or 2 (rear), or 0 */
  near: THREE.BufferGeometry;
  /** windows and lamp lenses with their tint and opacity per vertex (null when the model has no glass) */
  glass: THREE.BufferGeometry | null;
  mid: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  tex: CarTextures;
  /** the mid copy's own set: simplified on the near copy's charts its picture smeared across their borders */
  midTex: CarTextures;
  farTex: CarTextures;
  wheelRadius: number;
}

/** (?cars=atlas2k) the 2048 colour atlas in place of the 1024 one: 17 MB more a car on the graphics card */
const BIG = new URLSearchParams(location.search).get('cars') === 'atlas2k';
const cache = new Map<string, Promise<AtlasCar | null>>();

/** The atlas build of a car beside its classic file (`cars/x.glb` -> `cars/x.atlas.glb`), loaded once per file. */
export function loadAtlasCar(classicUrl: string): Promise<AtlasCar | null> {
  let hit = cache.get(classicUrl);
  if (!hit) cache.set(classicUrl, (hit = read(classicUrl.replace(/\.glb(\?.*)?$/, '')).catch((e) => { console.warn('car atlas not loaded', classicUrl, e); return null; })));
  return hit;
}

async function texture(stem: string, srgb: boolean) {
  const loader = new THREE.TextureLoader();
  const t = await loader.loadAsync(stem + '.webp').catch(() => loader.loadAsync(stem + '.png'));
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
async function textures(stem: string): Promise<CarTextures> {
  const [base, fx, mask] = await Promise.all([texture(stem + (BIG && !/\.(mid|far)p?$/.test(stem) ? '.base2k' : '.base'), true), texture(stem + '.fx', false), texture(stem + '.mask', false)]);
  return { base, fx, mask };
}

// tint (linear) and opacity of each kind of glass
const TINT: Record<string, [THREE.Color, number]> = {
  near_window: [new THREE.Color(0x0b0f12), 0.6],
  near_lens: [new THREE.Color(0xffffff), 0.2],
  near_red: [new THREE.Color(0x8e1212), 0.6],
};

function plain(mesh: THREE.Mesh, wheel: THREE.Vector4 | null, tint: [THREE.Color, number] | null) {
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  src.applyMatrix4(mesh.matrixWorld);
  const g = new THREE.BufferGeometry();
  const n = src.getAttribute('position').count;
  g.setAttribute('position', src.getAttribute('position'));
  g.setAttribute('normal', src.getAttribute('normal'));
  if (tint) {
    const c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { c[i * 4] = tint[0].r; c[i * 4 + 1] = tint[0].g; c[i * 4 + 2] = tint[0].b; c[i * 4 + 3] = tint[1]; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 4));
  } else {
    g.setAttribute('uv', src.getAttribute('uv') ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const w = new Float32Array(n * 4);
    if (wheel) for (let i = 0; i < n; i++) { w[i * 4] = wheel.x; w[i * 4 + 1] = wheel.y; w[i * 4 + 2] = wheel.z; w[i * 4 + 3] = wheel.w; }
    g.setAttribute('carWheel', new THREE.BufferAttribute(w, 4));
  }
  return g;
}

async function read(stem: string): Promise<AtlasCar | null> {
  // (the lighter copies' sets with their gutters filled, tools/blender/pad_lods.py: a car seen from 40 m and more reads
  // its picture far down the mip chain, where each small island was averaged with the black round it; the unfilled
  // sets where the filled are not on disk)
  const lighter = (level: string) => textures(`${stem}.${level}p`).catch(() => textures(`${stem}.${level}`));
  const [gltf, tex, midTex, farTex] = await Promise.all([new GLTFLoader().loadAsync(stem + '.atlas.glb'), textures(stem), lighter('mid'), lighter('far')]);
  gltf.scene.updateMatrixWorld(true);
  const near: THREE.BufferGeometry[] = [], mid: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  let far: THREE.BufferGeometry | null = null, wheelRadius = 0.3;
  const p = new THREE.Vector3();
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name;
    const w = /^(mid_)?wheel_([FR])/.exec(name);
    if (w) {
      mesh.getWorldPosition(p);
      if (!w[1]) { if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox(); wheelRadius = Math.max(0.2, (mesh.geometry.boundingBox!.max.y - mesh.geometry.boundingBox!.min.y) / 2); }
      (w[1] ? mid : near).push(plain(mesh, new THREE.Vector4(p.x, p.y, p.z, w[2] === 'F' ? 1 : 2), null));
    } else if (name.startsWith('near_body')) near.push(plain(mesh, null, null));
    else if (name.startsWith('mid_body')) mid.push(plain(mesh, null, null));
    else if (name.startsWith('far')) far = plain(mesh, null, null);
    else for (const k in TINT) if (name.startsWith(k)) glass.push(plain(mesh, null, TINT[k]));
  });
  if (!near.length || !mid.length || !far) return null;
  const done = (g: THREE.BufferGeometry) => { g.computeBoundingSphere(); return g; };
  return {
    near: done(mergeGeometries(near)!), mid: done(mergeGeometries(mid)!), far: done(far),
    glass: glass.length ? done(mergeGeometries(glass)!) : null, tex, midTex, farTex, wheelRadius,
  };
}

/** The same vertex data under a geometry of its own, so each fleet can hang its own per-car attribute on it. */
export function sharedGeometry(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  for (const name in g.attributes) out.setAttribute(name, g.attributes[name]);
  if (g.index) out.setIndex(g.index);
  out.boundingSphere = g.boundingSphere; out.boundingBox = g.boundingBox;
  return out;
}

export interface PaintOptions {
  /** wheels roll and steer by the per-car attribute `carRoll` (roll angle, steer angle) */
  roll: boolean;
  /** lamps glow (faintly by day, fully at night); parked cars keep theirs dark */
  lamps: boolean;
  /** a clear coat over the paint and flakes in it close to the lens; the far copy does without both */
  coat: boolean;
}

// lamps: [by day, at night] for headlamps and for tail lamps
// (by day a headlamp housing only keeps its own brightness in shade: more and it reads as switched on)
const HEAD: [number, number] = [0.04, 2.6], TAIL: [number, number] = [0.0, 3.0];

/** The one material a level of a car draws with. */
export function carPaint(tex: CarTextures, o: PaintOptions) {
  const m = new THREE.MeshPhysicalMaterial({
    map: tex.base, roughnessMap: tex.fx, metalnessMap: tex.fx, aoMap: tex.fx, roughness: 1, metalness: 1,
    // (the coat was softened to 0.6 at roughness 0.22 while the bake's bent normals streaked every panel; with the
    // source's normals carried through (design/MODELS.md 11.1) a full coat at 0.08 reads lacquered and clean:
    // review/md1-cars-v1.jpg, md1-cars-v3.jpg)
    clearcoat: o.coat ? 1 : 0, clearcoatRoughness: 0.08, side: THREE.FrontSide,
    // (the baked occlusion at part strength: in open shade everything is ambient light, and at full strength the
    // bake's grain shows as blotches on a dark car)
    aoMapIntensity: 0.35,
  });
  m.name = 'car-atlas';
  const lamp = { value: new THREE.Vector2(o.lamps ? HEAD[0] : 0, o.lamps ? TAIL[0] : 0) };
  if (o.lamps) onCarNight((n) => lamp.value.set(HEAD[0] + (HEAD[1] - HEAD[0]) * n, TAIL[0] + (TAIL[1] - TAIL[0]) * n));
  m.onBeforeCompile = (s) => {
    s.uniforms.carMask = { value: tex.mask };
    s.uniforms.uCarLamp = lamp;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vCarPos;
        #ifdef CAR_ROLL
          attribute vec4 carWheel;
          attribute vec2 carRoll;
          // a wheel turned about its axle, a front wheel then about the upright
          vec3 carTurn(vec3 v, float kind) {
            float c = cos(carRoll.x), s = sin(carRoll.x);
            v = vec3(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
            if (kind < 1.5) { c = cos(carRoll.y); s = sin(carRoll.y); v = vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }
            return v;
          }
        #endif`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        #ifdef CAR_ROLL
          if (carWheel.w > 0.5) objectNormal = carTurn(objectNormal, carWheel.w);
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCarPos = position;
        #ifdef CAR_ROLL
          if (carWheel.w > 0.5) transformed = carTurn(transformed - carWheel.xyz, carWheel.w) + carWheel.xyz;
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D carMask;\nuniform vec2 uCarLamp;\nvarying vec3 vCarPos;')
      // the car's colour only where the mask says paint
      .replace('#include <color_fragment>', `vec3 carMaskTexel = texture2D(carMask, vMapUv).rgb;
        #ifdef USE_COLOR
          diffuseColor.rgb *= mix(vec3(1.0), vColor, carMaskTexel.r);
        #endif`)
      // the paint's base layer: smoother under the coat than the bake's 0.42 (dark paint read satin); the far copy,
      // which has no coat, at about the coat's look from 45 m
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #ifdef USE_CLEARCOAT
          roughnessFactor = mix(roughnessFactor, 0.3, carMaskTexel.r);
        #else
          roughnessFactor = mix(roughnessFactor, 0.16, carMaskTexel.r);
        #endif`)
      // rims: baked as polished metal (metalness 0.9, roughness 0.3: the only texels so; chrome is 0.08, the discs 0.7,
      // lamp housings 0.16), which is only as bright as the street it mirrors, so they read near black in shade. An
      // alloy wheel is silver paint under lacquer: mostly what it is lit by, a little of what it mirrors
      // (review/md1-cars-v1.jpg; review/md1-rims-a.jpg shows where this lands)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        {
          float carRim = (1.0 - carMaskTexel.r) * smoothstep(0.76, 0.84, metalnessFactor) * smoothstep(0.17, 0.22, roughnessFactor) * (1.0 - smoothstep(0.38, 0.44, roughnessFactor));
          metalnessFactor = mix(metalnessFactor, 0.25, carRim);
          roughnessFactor = mix(roughnessFactor, 0.4, carRim);
          diffuseColor.rgb *= 1.0 + 0.1 * carRim;
        }`)
      // flakes under the lacquer: the base layer's normal scattered grain by grain, the coat left smooth
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef CAR_FLAKES
        {
          vec3 q = vCarPos * 400.0;
          float fine = carMaskTexel.r * (1.0 - smoothstep(0.7, 1.6, length(fwidth(q))));
          if (fine > 0.0) {
            vec3 cell = floor(q);
            vec3 h = fract(sin(vec3(dot(cell, vec3(12.9898, 78.233, 37.719)), dot(cell, vec3(39.346, 11.135, 83.155)), dot(cell, vec3(73.156, 52.235, 9.151)))) * 43758.5453) - 0.5;
            normal = normalize(normal + h * 0.2 * fine);
          }
        }
        #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float head = smoothstep(0.8, 0.95, carMaskTexel.g);
          totalEmissiveRadiance += diffuseColor.rgb * (head * uCarLamp.x + carMaskTexel.g * (1.0 - head) / 0.65 * uCarLamp.y);
        }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= carMaskTexel.r;
        #endif`);
  };
  m.defines = { ...(m.defines ?? {}), ...(o.roll ? { CAR_ROLL: '' } : {}), ...(o.coat ? { CAR_FLAKES: '' } : {}) };
  m.customProgramCacheKey = () => `car-atlas-v2-${o.roll ? 'r' : ''}${o.coat ? 'c' : ''}`;
  return m;
}

let glassMat: THREE.MeshPhysicalMaterial | null = null;
/** Windows and lenses of every car: tint and opacity come per vertex, the street is mirrored in all of it. */
export function carGlassAtlas() {
  if (glassMat) return glassMat;
  glassMat = new THREE.MeshPhysicalMaterial({
    name: 'car-atlas-glass', color: 0xffffff, vertexColors: true, roughness: 0.03, metalness: 0, ior: 1.52, specularIntensity: 1,
    envMapIntensity: 2.6, transparent: true, depthWrite: false,
  });
  return glassMat;
}
