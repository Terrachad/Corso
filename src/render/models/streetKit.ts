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

/**
 * A level of detail gives way to the next over a band, copy by copy, by the ordered dither the cutaway uses: `kitLod`
 * is (where this level begins to show, where it shows whole, where it begins to go, where it is gone), in metres from
 * the camera to the copy's foot. The level before goes over the same band by the same pattern's other half, so every
 * pixel is drawn by one of the two and the change neither pops nor doubles.
 */
const LOD_VERTEX = `
  #ifdef KIT_LOD
    {
      float kd = distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition);
      float kin = smoothstep(kitLod.x, kitLod.y, kd), kout = smoothstep(kitLod.z, kitLod.w, kd);
      // (coming in: the pattern's upper part, as a negative; going out: its lower part)
      vKitLod = kin < 1.0 ? -(1.0 - kin) : 1.0 - kout;
      if (kin <= 0.0 || kout >= 1.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    }
  #endif`;

/** The kit's material. `pick`: for a KitBatch; `glass`: see-through where the mask says so (the shelter); `clear`:
 *  the part (its number in the batch) that gives way to the follow camera, with `uFocus` the point it keeps in sight. */
export function kitMaterial(kit: StreetKit, uNight: { value: number }, o: { pick?: boolean; glass?: boolean; clear?: number; uFocus?: { value: THREE.Vector3 }; tint?: boolean; lod?: { value: THREE.Vector4 } } = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: kit.base, aoMap: kit.fx, roughnessMap: kit.fx, metalnessMap: kit.fx, roughness: 1, metalness: 1, aoMapIntensity: 0.6,
    transparent: !!o.glass, alphaMap: o.glass ? kit.mask : null,
  });
  m.name = 'street-kit';
  const clear = o.clear !== undefined && o.uFocus && o.pick;
  m.defines = { ...(m.defines ?? {}), ...(o.pick ? { KIT_PICK: '' } : {}), ...(clear ? { KIT_CLEAR: o.clear } : {}), ...(o.tint ? { KIT_TINT: '' } : {}), ...(o.lod ? { KIT_LOD: '' } : {}) };
  m.onBeforeCompile = (s) => {
    s.uniforms.kitMask = { value: kit.mask };
    s.uniforms.uNight = uNight;
    if (clear) s.uniforms.uFocus = o.uFocus!;
    if (o.lod) s.uniforms.kitLod = o.lod;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\n#ifdef KIT_PICK\nattribute float kitPart;\n#endif\n#ifdef KIT_CLEAR\nuniform vec3 uFocus;\nvarying float vKitClear;\n#endif\n#ifdef KIT_TINT\nvarying vec3 vKitTint;\n#endif\n#ifdef KIT_LOD\nuniform vec4 kitLod;\nvarying float vKitLod;\n#endif')
      // (the instance colour is the part's number, not a colour; with `tint` its green is the copy's own paint, three
      // five-bit roots of a linear colour: `kitTint`)
      .replace('#include <color_vertex>', '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n  vColor = vec3( 1.0 );\n#endif\n#ifdef KIT_TINT\n  { float tq = instanceColor.g; vec3 tr = vec3(floor(tq / 1024.0), mod(floor(tq / 32.0), 32.0), mod(tq, 32.0)) / 31.0; vKitTint = tr * tr; }\n#endif')
      .replace('#include <project_vertex>', '#include <project_vertex>' + PICK_VERTEX + CLEAR_VERTEX + LOD_VERTEX);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D kitMask;\nuniform float uNight;\n#ifdef KIT_CLEAR\nvarying float vKitClear;\n#endif\n#ifdef KIT_TINT\nvarying vec3 vKitTint;\n#endif\n#ifdef KIT_LOD\nvarying float vKitLod;\n#endif')
      // (paint and cloth, the mask's blue, were baked near white, 0.74 linear: each copy's own colour is laid over that)
      .replace('#include <map_fragment>', '#include <map_fragment>\n#ifdef KIT_TINT\n  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vKitTint / 0.74, texture2D(kitMask, vMapUv).b);\n#endif')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        #ifdef KIT_CLEAR
          {
            vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
            float i = q.x + q.y * 4.0;
            if (mod(i * 7.0 + floor(i / 4.0) * 5.0, 16.0) / 16.0 + 1.0 / 32.0 > vKitClear) discard;
          }
        #endif
        #ifdef KIT_LOD
          {
            vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
            float i = q.x + q.y * 4.0, d = (mod(i * 7.0 + floor(i / 4.0) * 5.0, 16.0) + 0.5) / 16.0;
            if (vKitLod >= 0.0 ? d > vKitLod : d <= -vKitLod) discard;
          }
        #endif`)
      // painted iron is paint, not metal: the bake gave paint on iron a metalness of 0.2 to 0.6, by which it read
      // black in shade (half its colour taken away, the rest only as bright as the street it mirrors). Lifted a
      // third and no darker than 0.04 (a black-grey paint), so cast iron keeps its form in shade. Galvanised steel
      // (0.75, 0.8) stays metal; faces, concrete and glass (0) are as baked (review/md1-kit-k1z.jpg, md1-kit-k2.jpg)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        #ifndef KIT_LOD
        {
          float kitPaint = smoothstep(0.12, 0.17, metalnessFactor) * (1.0 - smoothstep(0.66, 0.71, metalnessFactor));
          metalnessFactor *= 1.0 - kitPaint;
          float kitLum = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
          diffuseColor.rgb *= mix(1.0, max(1.3, 0.04 / kitLum), kitPaint);
        }
        #else
          // (the finer kits' sources say what is metal themselves: an engine, a fork, a chrome rim keep theirs. The sky
          // they mirror is dim in a street, so bare metal keeps a tenth of its colour as its own)
          diffuseColor.rgb *= 1.0 + 0.6 * metalnessFactor; metalnessFactor *= 0.85;
        #endif`)
      // lamp bowls: pale glass by day, lit at night
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * texture2D( kitMask, vMapUv ).r * mix( 0.12, 3.2, uNight );');
  };
  m.customProgramCacheKey = () => `street-kit-v3-${o.pick ? 'p' : ''}${o.glass ? 'g' : ''}${clear ? `c${o.clear}` : ''}${o.tint ? 't' : ''}${o.lod ? 'l' : ''}`;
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

const LOD_DITHER = `
  {
    vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
    float i = q.x + q.y * 4.0, d = (mod(i * 7.0 + floor(i / 4.0) * 5.0, 16.0) + 0.5) / 16.0;
    if (vKitLod >= 0.0 ? d > vKitLod : d <= -vKitLod) discard;
  }`;
/** The shadow pass's material for a level of a LodBatch: its shadow goes with it over the same band (`eye` is the
 *  view's camera: in the shadow pass the camera is the sun's). */
function lodDepth(lod: { value: THREE.Vector4 }, eye: { value: THREE.Vector3 }) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.defines = { KIT_LOD: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.kitLod = lod; s.uniforms.kitEye = eye;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 kitLod;\nuniform vec3 kitEye;\nvarying float vKitLod;')
      .replace('#include <project_vertex>', '#include <project_vertex>' + LOD_VERTEX.split('cameraPosition').join('kitEye'));
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKitLod;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>' + LOD_DITHER);
  };
  m.customProgramCacheKey = () => 'street-kit-lod-depth-v1';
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
  /** a finer kit: the parts it has are drawn from it, each with its own levels of detail, and not from this batch */
  fine: { has(name: string): boolean; add(name: string, matrix: THREE.Matrix4, tint?: number): void } | null = null;

  add(name: string, matrix: THREE.Matrix4, tint = WHITE_TINT) {
    if (this.fine?.has(name)) { this.fine.add(name, matrix); this.counts[name] = (this.counts[name] ?? 0) + 1; return; }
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
export interface StreetKitBatches { tall: KitBatch; kerb: KitBatch; kit: StreetKit; uNight: { value: number }; /** the finer kit, where it loaded (its shelter stands in for this kit's) */ fine?: KitSinks }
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

/** from the camera: a part's full model to NEAR_M, its far copy to MID_M, its outline to FAR_M, each going over to
 *  the next through the BAND before its end; nothing beyond */
const NEAR_M = 26, MID_M = 78, FAR_M = 170, BAND = [7, 14, 30], CAPS = [192, 768, 2048], CELL = 48;
interface LodPart { name: string; levels: THREE.InstancedMesh[]; mats: Float32Array; tints: Float32Array; n: number; used: number[] }

/**
 * Parts of the finer kits (tools/blender/street_kit4.py: `<name>`, `<name>__far` and `<name>__far2` on one picture),
 * each drawn as three instanced meshes: the full model for the copies near the camera, a tenth of it for the street,
 * an outline for the street's far end. Only the parts that have copies in reach are drawn at all, and a copy runs
 * its own part's vertices and no other's. The copies lie in cells of 48 m, so sorting them reads the cells in reach
 * and not the city; they are sorted again when the camera has moved 2.5 m or turned a ninth of a quarter turn, and
 * what stands well behind the camera is left out. A level gives way to the next by a dither (LOD_VERTEX).
 */
export class LodBatch implements KitSink {
  private lists = new Map<string, { mats: number[]; tints: number[] }>();
  private parts: LodPart[] = [];
  private cells = new Map<number, Int32Array>();
  private last = new THREE.Vector3(Infinity, 0, 0);
  private lastDir = new THREE.Vector3();
  private lastScale = 0;
  private dir = new THREE.Vector3();
  private bands = [0, 1, 2].map(() => ({ value: new THREE.Vector4() }));
  private eye = { value: new THREE.Vector3() };
  readonly group = new THREE.Group();
  readonly counts: Record<string, number> = {};
  drawn = { near: 0, far: 0, far2: 0, ms: 0 };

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
    const materials = this.bands.map((lod) => { const m = kitMaterial(this.kit, this.uNight, { tint: true, lod }); m.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide; return m; });
    const depth = lodDepth(this.bands[0], this.eye);
    const cells = new Map<number, number[]>();
    for (const [part, l] of this.lists) {
      const n = l.tints.length, k = this.parts.length;
      const geometries = [this.kit.parts.get(part)!, this.kit.parts.get(`${part}__far`)!, this.kit.parts.get(`${part}__far2`) ?? this.kit.parts.get(`${part}__far`)!];
      const levels = geometries.map((geometry, lv) => {
        const cap = Math.min(n, CAPS[lv]);
        const m = new THREE.InstancedMesh(geometry, materials[lv], cap);
        m.name = `${name}-${part}-${['near', 'far', 'far2'][lv]}`;
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        // (one copy stands in until the first sorting, so the mesh, the pictures and the program reach the card at
        // once and not at the first row the car drives up to)
        m.setMatrixAt(0, new THREE.Matrix4().fromArray(l.mats, 0)); m.instanceColor.setXYZ(0, 0, l.tints[0], 0);
        // (the street's far end casts no shadow worth its pass; the outline receives none)
        m.count = 1; m.frustumCulled = false; m.castShadow = lv === 0; m.receiveShadow = lv < 2;
        if (lv === 0) m.customDepthMaterial = depth;
        this.group.add(m);
        return m;
      });
      this.parts.push({ name: part, levels, mats: new Float32Array(l.mats), tints: new Float32Array(l.tints), n, used: [0, 0, 0] });
      for (let i = 0; i < n; i++) {
        const key = (Math.floor(l.mats[i * 16 + 12] / CELL) + 4096) * 8192 + Math.floor(l.mats[i * 16 + 14] / CELL) + 4096;
        let c = cells.get(key);
        if (!c) cells.set(key, (c = []));
        c.push(k, i);
      }
    }
    for (const [key, c] of cells) this.cells.set(key, Int32Array.from(c));
    this.lists.clear();
    this.group.name = name;
    return this.group;
  }

  /** every copy as built, for the audit: (part, matrices) */
  all() { return this.parts.map((p) => ({ part: p.name, mats: p.mats })); }

  update(camera: THREE.Camera, scale = 1, force = false) {
    const at = camera.position;
    this.eye.value.copy(at);
    camera.getWorldDirection(this.dir);
    if (!force && scale === this.lastScale && at.distanceToSquared(this.last) < 2.5 * 2.5 && this.dir.dot(this.lastDir) > 0.985) return;
    const began = performance.now();
    this.last.copy(at); this.lastDir.copy(this.dir); this.lastScale = scale;
    const near = NEAR_M * scale, mid = MID_M * scale, far = FAR_M * scale, h2 = at.y * at.y;
    this.bands[0].value.set(-2, -1, near - BAND[0] * scale, near);
    this.bands[1].value.set(near - BAND[0] * scale, near, mid - BAND[1] * scale, mid);
    this.bands[2].value.set(mid - BAND[1] * scale, mid, far - BAND[2] * scale, far);
    // (a copy is in a level from where the level begins to show to where it is gone, and 3 m more each way for the
    // camera's way until the next sorting)
    const lo = [0, (near - BAND[0] * scale - 3) ** 2, (mid - BAND[1] * scale - 3) ** 2], hi = [(near + 3) ** 2, (mid + 3) ** 2, far ** 2];
    for (const p of this.parts) p.used[0] = p.used[1] = p.used[2] = 0;
    if (h2 < hi[2]) {
      // (the way the camera looks, on the ground; looking down, everything round it is in sight)
      const fx = this.dir.x, fz = this.dir.z, flat = Math.hypot(fx, fz);
      const i0 = Math.floor((at.x - far) / CELL), i1 = Math.floor((at.x + far) / CELL), j0 = Math.floor((at.z - far) / CELL), j1 = Math.floor((at.z + far) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const c = this.cells.get((i + 4096) * 8192 + j + 4096);
        if (!c) continue;
        for (let e = 0; e < c.length; e += 2) {
          const p = this.parts[c[e]], o = c[e + 1] * 16, dx = p.mats[o + 12] - at.x, dz = p.mats[o + 14] - at.z, g2 = dx * dx + dz * dz, d2 = g2 + h2;
          if (d2 > hi[2]) continue;
          // (behind the camera by more than a quarter turn and a ninth, and further than its own shadow reaches)
          if (g2 > 900 && flat > 0.5 && dx * fx + dz * fz < -0.34 * flat * Math.sqrt(g2)) continue;
          for (let lv = 0; lv < 3; lv++) {
            if (d2 < lo[lv] || d2 > hi[lv]) continue;
            const m = p.levels[lv], k = p.used[lv];
            if (k >= m.instanceMatrix.count) continue;
            copy16(m.instanceMatrix.array as Float32Array, k * 16, p.mats, o);
            (m.instanceColor!.array as Float32Array)[k * 3 + 1] = p.tints[c[e + 1]];
            p.used[lv] = k + 1;
          }
        }
      }
    }
    this.drawn.near = this.drawn.far = this.drawn.far2 = 0;
    for (const p of this.parts) for (let lv = 0; lv < 3; lv++) {
      const m = p.levels[lv], k = p.used[lv];
      m.count = k; m.visible = k > 0;
      uploadInstances(m, k);
      this.drawn[lv === 0 ? 'near' : lv === 1 ? 'far' : 'far2'] += k;
    }
    this.drawn.ms = performance.now() - began;
  }
}

/** the finer kit's sets (tools/blender/street_kit4.py, street_kit4_milano.py) as they loaded: what has an engine, the
 *  bicycles and a bar's things, Milan's own pieces */
export interface Kit4 { motor: StreetKit | null; life: StreetKit | null; milano: StreetKit | null }

/** what the street scene lays its copies into: a part goes to the set that has it (to none where its file is missing) */
export interface KitSinks extends KitSink { has(name: string): boolean; lod: LodBatch[] }
export function kit4Sinks(kit: Kit4, uNight: { value: number }): KitSinks {
  const lod = [kit.motor, kit.life, kit.milano].filter((k): k is StreetKit => !!k).map((k) => new LodBatch(k, uNight));
  const of = (name: string) => lod.find((b) => b.has(name));
  return { lod, has: (name) => !!of(name), add: (name, m, tint) => of(name)?.add(name, m, tint) };
}
