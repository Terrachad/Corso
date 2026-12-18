// Milan's street furniture on one atlas (tools/blender/furniture.py --kit): tram poles, hung lamps, the lampione,
// signals, signs, bollards, panettoni, bins, bike racks, the edicola, the shelter.
//
// Every part shares one material, and a `KitBatch` draws several parts with ONE instanced mesh: its geometry holds
// all of its parts, each vertex tagged with its part's number, and each copy says which part it is (in the red of
// its instance colour, which the distance culler already carries about). The vertex shader throws the other parts'
// triangles out of the clip volume. So a street's poles, lamps, signals and kiosks are one draw call, its kerbside
// posts, bins, racks and signs another, however many kinds there are.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { uploadInstances, copy16 } from '../instanceUpload';

export interface StreetKit {
  parts: Map<string, THREE.BufferGeometry>;
  base: THREE.Texture; fx: THREE.Texture; mask: THREE.Texture;
}

let loaded: StreetKit | null = null;
/** the kit, once `loadStreetKit` has it (null before, or when its files are not there: the older props stand in) */
export const streetKit = () => loaded;

export async function loadStreetKit(dir: string, anisotropy = 4): Promise<StreetKit | null> {
  loaded = await loadKit(dir, 'street-kit', anisotropy);
  return loaded;
}

/** a kit by its files' stem under `dir` (null when its files are not there) */
export async function loadKit(dir: string, stem: string, anisotropy = 4): Promise<StreetKit | null> {
  let loaded: StreetKit | null = null;
  try {
    const tl = new THREE.TextureLoader();
    const tex = async (name: string, srgb: boolean) => {
      const t = await tl.loadAsync(`${dir}${stem}.${name}.webp`);
      t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = anisotropy;
      return t;
    };
    const [gltf, base, fx, mask] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${dir}${stem}.glb`), tex('base', true), tex('fx', false), tex('mask', false)]);
    gltf.scene.updateMatrixWorld(true);
    const parts = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // (kept indexed: every copy in a batch runs its batch's vertices, and the parts share each vertex among 2.8
      // triangles on average, so 2,786 runs a copy of `kit-tall` in place of 6,816, 2,081 of `kit-kerb` in place of 4,872)
      const src = m.geometry.clone();
      src.applyMatrix4(m.matrixWorld);
      const g = new THREE.BufferGeometry();
      for (const a of ['position', 'normal', 'uv']) g.setAttribute(a, src.getAttribute(a));
      if (src.index) g.setIndex(src.index);
      parts.set(m.name, g);
    });
    loaded = { parts, base, fx, mask };
  } catch (e) {
    console.warn(`${stem} not loaded`, e);
    loaded = null;
  }
  return loaded;
}

const PICK_VERTEX = `
  #ifdef KIT_PICK
    if (abs(kitPart - instanceColor.r) > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  #endif`;

/**
 * A lamp hung over the street that comes near the follow camera, or stands on its line of sight to the car, gives way:
 * hung at the camera's own height over a tram street, one filled a quarter of the frame. It is thinned out over 4 m,
 * from 13 m to 9 m from the camera, and within 1.8 to 3 m of the line from the camera to the car (the uFocus the
 * facades' cutaway keeps in sight), its whole copy at once by its hanging point, by the same ordered dither as the
 * cutaway. Its shadow stays.
 */
const CLEAR_VERTEX = `
  #ifdef KIT_CLEAR
    vKitClear = 1.0;
    if (abs(kitPart - float(KIT_CLEAR)) < 0.5) {
      vec3 o = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec3 seg = uFocus - cameraPosition;
      float L = max(length(seg), 1e-3);
      vec3 dir = seg / L;
      float t = clamp(dot(o - cameraPosition, dir), 0.0, L);
      vKitClear = min(smoothstep(9.0, 13.0, distance(o, cameraPosition)), smoothstep(1.8, 3.0, length(o - cameraPosition - dir * t)));
    }
  #endif`;

/** The kit's material. `pick`: for a KitBatch; `glass`: see-through where the mask says so (the shelter); `clear`:
 *  the part (its number in the batch) that gives way to the follow camera, with `uFocus` the point it keeps in sight. */
export function kitMaterial(kit: StreetKit, uNight: { value: number }, o: { pick?: boolean; glass?: boolean; clear?: number; uFocus?: { value: THREE.Vector3 }; tint?: boolean } = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: kit.base, aoMap: kit.fx, roughnessMap: kit.fx, metalnessMap: kit.fx, roughness: 1, metalness: 1, aoMapIntensity: 0.6,
    transparent: !!o.glass, alphaMap: o.glass ? kit.mask : null,
  });
  m.name = 'street-kit';
  const clear = o.clear !== undefined && o.uFocus && o.pick;
  m.defines = { ...(m.defines ?? {}), ...(o.pick ? { KIT_PICK: '' } : {}), ...(clear ? { KIT_CLEAR: o.clear } : {}), ...(o.tint ? { KIT_TINT: '' } : {}) };
  m.onBeforeCompile = (s) => {
    s.uniforms.kitMask = { value: kit.mask };
    s.uniforms.uNight = uNight;
    if (clear) s.uniforms.uFocus = o.uFocus!;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\n#ifdef KIT_PICK\nattribute float kitPart;\n#endif\n#ifdef KIT_CLEAR\nuniform vec3 uFocus;\nvarying float vKitClear;\n#endif\n#ifdef KIT_TINT\nvarying vec3 vKitTint;\n#endif')
      // (the instance colour is the part's number, not a colour; with `tint` its green is the copy's own paint, three
      // five-bit roots of a linear colour: `kitTint`)
      .replace('#include <color_vertex>', '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n  vColor = vec3( 1.0 );\n#endif\n#ifdef KIT_TINT\n  { float tq = instanceColor.g; vec3 tr = vec3(floor(tq / 1024.0), mod(floor(tq / 32.0), 32.0), mod(tq, 32.0)) / 31.0; vKitTint = tr * tr; }\n#endif')
      .replace('#include <project_vertex>', '#include <project_vertex>' + PICK_VERTEX + CLEAR_VERTEX);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D kitMask;\nuniform float uNight;\n#ifdef KIT_CLEAR\nvarying float vKitClear;\n#endif\n#ifdef KIT_TINT\nvarying vec3 vKitTint;\n#endif')
      // (paint and cloth, the mask's blue, were baked near white, 0.74 linear: each copy's own colour is laid over that)
      .replace('#include <map_fragment>', '#include <map_fragment>\n#ifdef KIT_TINT\n  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vKitTint / 0.74, texture2D(kitMask, vMapUv).b);\n#endif')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        #ifdef KIT_CLEAR
          {
            vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
            float i = q.x + q.y * 4.0;
            if (mod(i * 7.0 + floor(i / 4.0) * 5.0, 16.0) / 16.0 + 1.0 / 32.0 > vKitClear) discard;
          }
        #endif`)
      // painted iron is paint, not metal: the bake gave paint on iron a metalness of 0.2 to 0.6, by which it read
      // black in shade (half its colour taken away, the rest only as bright as the street it mirrors). Lifted a
      // third and no darker than 0.04 (a black-grey paint), so cast iron keeps its form in shade. Galvanised steel
      // (0.75, 0.8) stays metal; faces, concrete and glass (0) are as baked (review/md1-kit-k1z.jpg, md1-kit-k2.jpg)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        {
          float kitPaint = smoothstep(0.12, 0.17, metalnessFactor) * (1.0 - smoothstep(0.66, 0.71, metalnessFactor));
          metalnessFactor *= 1.0 - kitPaint;
          float kitLum = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
          diffuseColor.rgb *= mix(1.0, max(1.3, 0.04 / kitLum), kitPaint);
        }`)
      // lamp bowls: pale glass by day, lit at night
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * texture2D( kitMask, vMapUv ).r * mix( 0.12, 3.2, uNight );');
  };
  m.customProgramCacheKey = () => `street-kit-v2-${o.pick ? 'p' : ''}${o.glass ? 'g' : ''}${clear ? `c${o.clear}` : ''}${o.tint ? 't' : ''}`;
  return m;
}

/** The shadow pass's material for a KitBatch: the same throwing-out of the other parts. */
function kitDepth() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.defines = { KIT_PICK: '' };
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float kitPart;')
      .replace('#include <project_vertex>', '#include <project_vertex>' + PICK_VERTEX);
  };
  m.customProgramCacheKey = () => 'street-kit-depth-v1';
  return m;
}

/** a paint for one copy of a tinted part: an sRGB colour as the instance colour's green carries it */
export function kitTint(hex: number) {
  const q = (v: number) => { const c = v / 255, l = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); return Math.round(Math.sqrt(l) * 31); };
  return q((hex >> 16) & 255) * 1024 + q((hex >> 8) & 255) * 32 + q(hex & 255);
}
const WHITE_TINT = 29 * 1024 + 29 * 32 + 28;

/** Several parts of the kit as one instanced mesh: `add` copies while the street is laid out, then `build` once. */
export class KitBatch {
  private index = new Map<string, number>();
  private geometry: THREE.BufferGeometry;
  private mats: number[] = [];
  private kinds: number[] = [];
  private tints: number[] = [];
  mesh: THREE.InstancedMesh | null = null;
  /** copies of each part, for the record */
  readonly counts: Record<string, number> = {};

  constructor(private kit: StreetKit, names: string[], private uNight: { value: number }, private uFocus?: { value: THREE.Vector3 }, private tinted = false) {
    const gs: THREE.BufferGeometry[] = [];
    names.forEach((name, k) => {
      const src = kit.parts.get(name);
      if (!src) return;
      const g = src.clone();
      g.setAttribute('kitPart', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1));
      gs.push(g);
      this.index.set(name, k);
      this.counts[name] = 0;
    });
    this.geometry = mergeGeometries(gs)!;
    this.geometry.computeBoundingBox(); this.geometry.computeBoundingSphere();
  }

  has(name: string) { return this.index.has(name); }

  /** `tint`: this copy's paint (`kitTint`), in a tinted batch */
  add(name: string, matrix: THREE.Matrix4, tint = WHITE_TINT) {
    const k = this.index.get(name);
    if (k === undefined) return;
    for (let i = 0; i < 16; i++) this.mats.push(matrix.elements[i]);
    this.kinds.push(k);
    this.tints.push(tint);
    this.counts[name]++;
  }

  build(name: string) {
    const n = this.kinds.length;
    const mesh = new THREE.InstancedMesh(this.geometry, kitMaterial(this.kit, this.uNight, { pick: true, clear: this.index.get('hung_lamp'), uFocus: this.uFocus, tint: this.tinted }), Math.max(1, n));
    mesh.name = name;
    (mesh.instanceMatrix.array as Float32Array).set(this.mats);
    const col = new Float32Array(Math.max(1, n) * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = this.kinds[i]; col[i * 3 + 1] = this.tints[i]; }
    mesh.instanceColor = new THREE.InstancedBufferAttribute(col, 3);
    mesh.count = n;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.customDepthMaterial = kitDepth();
    this.mesh = mesh;
    this.mats = []; this.kinds = []; this.tints = [];
    return mesh;
  }
}

/** the two batches of a street: what stands tall, and what stands at the kerb */
export interface StreetKitBatches { tall: KitBatch; kerb: KitBatch; kit: StreetKit; uNight: { value: number } }
/** a kit part stands on the pavement (its root goes 12 cm into it) */
export const KIT_Y = 0.15;
export const TALL = ['tram_pole', 'hung_lamp', 'lampione', 'signal', 'edicola'];
export const KERB = ['bollard', 'panettone', 'bin', 'rack', 'sign_stop', 'sign_precedenza', 'sign_sosta', 'sign_pedoni', 'sign_trenta', 'sign_dritto'];
/** `uFocus`: the point the follow camera keeps in sight (the car), for the hung lamps that give way to it */
export function kitBatches(kit: StreetKit, uNight: { value: number }, uFocus?: { value: THREE.Vector3 }): StreetKitBatches {
  return { tall: new KitBatch(kit, TALL, uNight, uFocus), kerb: new KitBatch(kit, KERB, uNight), kit, uNight };
}

/** what a street's layout hands its copies to: a part by name, where it stands, its paint */
export interface KitSink { add(name: string, matrix: THREE.Matrix4, tint?: number): void }

/** from the camera: a part's full model within NEAR_M, its far copy out to FAR_M, nothing beyond */
const NEAR_M = 24, FAR_M = 190, NEAR_MAX = 160, FAR_MAX = 2400;
interface LodPart { near: THREE.InstancedMesh; far: THREE.InstancedMesh; mats: Float32Array; tints: Float32Array; n: number }

/**
 * Parts of the third kit (tools/blender/street_kit3.py: `<name>` and `<name>__far` on one picture), each drawn as
 * two instanced meshes: the full model for the copies near the camera, a tenth of it for the rest of the street.
 * Only the parts that have copies near are drawn at all, and a copy runs its own part's vertices and no other's
 * (a `KitBatch` runs every part's for every copy, which these models are too fine for). The sets are sorted again
 * whenever the camera has moved 2.5 m.
 */
export class LodBatch implements KitSink {
  private lists = new Map<string, { mats: number[]; tints: number[] }>();
  private parts: LodPart[] = [];
  private last = new THREE.Vector3(Infinity, 0, 0);
  readonly group = new THREE.Group();
  readonly counts: Record<string, number> = {};
  drawn = { near: 0, far: 0 };

  constructor(private kit: StreetKit, private uNight: { value: number }) {}

  has(name: string) { return this.kit.parts.has(name) && this.kit.parts.has(`${name}__far`); }

  add(name: string, matrix: THREE.Matrix4, tint = WHITE_TINT) {
    let l = this.lists.get(name);
    if (!l) this.lists.set(name, (l = { mats: [], tints: [] }));
    for (let i = 0; i < 16; i++) l.mats.push(matrix.elements[i]);
    l.tints.push(tint);
    this.counts[name] = (this.counts[name] ?? 0) + 1;
  }

  build(name: string) {
    // (thin sheet in these models has one face: a leg shield, a mudguard, a parasol's cloth)
    const material = kitMaterial(this.kit, this.uNight, { tint: true });
    material.side = THREE.DoubleSide; material.shadowSide = THREE.DoubleSide;
    for (const [part, l] of this.lists) {
      const n = l.tints.length;
      const mesh = (geometry: THREE.BufferGeometry, cap: number, level: string) => {
        const m = new THREE.InstancedMesh(geometry, material, Math.min(n, cap));
        m.name = `${name}-${part}-${level}`;
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.min(n, cap) * 3), 3);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        // (one copy stands in until the first sorting, so the mesh, the pictures and the program reach the card while the
        // page is still loading and not at the first row the car drives up to)
        m.setMatrixAt(0, new THREE.Matrix4().fromArray(l.mats, 0)); m.instanceColor.setXYZ(0, 0, l.tints[0], 0);
        m.count = 1; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
        this.group.add(m);
        return m;
      };
      this.parts.push({ near: mesh(this.kit.parts.get(part)!, NEAR_MAX, 'near'), far: mesh(this.kit.parts.get(`${part}__far`)!, FAR_MAX, 'far'), mats: new Float32Array(l.mats), tints: new Float32Array(l.tints), n });
    }
    this.lists.clear();
    this.group.name = name;
    return this.group;
  }

  /** every copy as built, for the audit: (part, matrices) */
  all() { return this.parts.map((p) => ({ part: p.near.name, mats: p.mats })); }

  update(camera: THREE.Vector3, scale = 1, force = false) {
    if (!force && camera.distanceToSquared(this.last) < 2.5 * 2.5) return;
    this.last.copy(camera);
    const near2 = (NEAR_M * scale) ** 2, far2 = (FAR_M * scale) ** 2, h2 = camera.y * camera.y;
    this.drawn.near = 0; this.drawn.far = 0;
    for (const p of this.parts) {
      let a = 0, b = 0;
      if (h2 < far2) {
        const na = p.near.instanceMatrix.array as Float32Array, ca = p.near.instanceColor!.array as Float32Array, capA = p.near.instanceMatrix.count;
        const nb = p.far.instanceMatrix.array as Float32Array, cb = p.far.instanceColor!.array as Float32Array, capB = p.far.instanceMatrix.count;
        for (let i = 0; i < p.n; i++) {
          const dx = p.mats[i * 16 + 12] - camera.x, dz = p.mats[i * 16 + 14] - camera.z, d2 = dx * dx + dz * dz + h2;
          if (d2 > far2) continue;
          if (d2 < near2 && a < capA) { copy16(na, a * 16, p.mats, i * 16); ca[a * 3 + 1] = p.tints[i]; a++; }
          else if (b < capB) { copy16(nb, b * 16, p.mats, i * 16); cb[b * 3 + 1] = p.tints[i]; b++; }
        }
      }
      p.near.count = a; p.near.visible = a > 0; p.far.count = b; p.far.visible = b > 0;
      uploadInstances(p.near, a); uploadInstances(p.far, b);
      this.drawn.near += a; this.drawn.far += b;
    }
  }
}

/** the third kit's two sets when they are there (null: the second kit's models stand in) */
export interface Kit3 { motor: StreetKit | null; life: StreetKit | null }
/** a third-kit part's stand-in from the second kit */
const OLDER: Record<string, string> = { bikemi: 'bicycle', crate: 'crates', crate_fruit: 'crates' };
const older = (name: string) => OLDER[name] ?? name.replace(/_[a-z]$/, '');

/** the second kit's batches (tools/blender/street_kit2.py): what has wheels, a bar's tables, and what else stands
 *  on a pavement; with the third kit, its finer models take their names' copies and the second keeps the rest */
export interface Kit2Batches { motor: KitSink; bikes: KitSink; cafe: KitSink; street: KitSink; old: Record<string, KitBatch>; lod: LodBatch[] }
export function kit2Batches(kit: StreetKit, uNight: { value: number }, kit3?: Kit3 | null): Kit2Batches {
  const old = {
    motor: new KitBatch(kit, ['scooter', 'moto'], uNight, undefined, true), bikes: new KitBatch(kit, ['bicycle', 'dock'], uNight, undefined, true),
    cafe: new KitBatch(kit, ['table', 'chair', 'parasol', 'parasol_shut'], uNight, undefined, true),
    street: new KitBatch(kit, ['vase', 'planter', 'aframe', 'crates', 'palina', 'bench', 'vedovella'], uNight, undefined, true),
  };
  const motor = kit3?.motor ? new LodBatch(kit3.motor, uNight) : null, life = kit3?.life ? new LodBatch(kit3.life, uNight) : null;
  const sink = (fine: LodBatch | null, batch: KitBatch): KitSink => ({ add: (name, m, tint) => (fine?.has(name) ? fine.add(name, m, tint) : batch.add(batch.has(name) ? name : older(name), m, tint)) });
  return { motor: sink(motor, old.motor), bikes: sink(life, old.bikes), cafe: sink(life, old.cafe), street: sink(life, old.street), old, lod: [motor, life].filter((b): b is LodBatch => !!b) };
}
