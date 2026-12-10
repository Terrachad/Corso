// Traffic drawn with real, textured car models (tools/blender/modern_cars.py: body parts per material, four
// wheels on their axles, a light 'far' copy). Same interface as Fleet in vehicles.ts. Each car type keeps its
// own materials; only the body paint takes each car's colour.
import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeByMaterial, type Piece } from './mergeParts';
import { cabinFor, glassProfile, partOf, trafficMaterial } from './carLamps';
import { CULL } from './cull';
import { NEXT } from '../flags';
import { carGlassAtlas, carPaint, loadAtlasCar, sharedGeometry, type AtlasCar } from './models/atlasCar';

/** (?v=next) cars on one atlas each (tools/blender/car_atlas.py): a draw a level, two at the near one. The default
 *  since the atlas cars read as clean as the classic ones close up and in motion (design/MODELS.md 11.4);
 *  ?cars=classic draws the classic files to compare, ?cars=atlas2k takes the 2048 colour atlas.
 *  A model whose atlas build is not on disk loads as before. */
export const CAR_ATLAS = NEXT && new URLSearchParams(location.search).get('cars') !== 'classic';

interface Part {
  mesh: THREE.InstancedMesh; local: THREE.Matrix4; paint: boolean;
  /** (atlas cars) per car: the wheels' roll and the front wheels' steer, turned in the vertex shader */
  roll?: THREE.InstancedBufferAttribute;
}
interface Model {
  near: Part[];
  wheels: { parts: Part[]; pivot: THREE.Vector3; front: boolean; radius: number }[];
  mid: Part[];
  far: Part[];
  /** the far copy as one mesh in flat colours: one draw for every such car of the model, whatever it is made of */
  flat: Part[];
  /** (atlas cars) the wheels' radius: they are part of the body's mesh and roll in its shader */
  radius?: number;
  /** drawn into the shadow map only, for every car of the model whatever copy it wears (see `castWith`) */
  caster: THREE.InstancedMesh | null;
}

// Glass, lenses and lamps are read by name in carLamps.ts: windows become dark tinted glass with a real
// reflection (these models have no cabins, so it stays opaque), lamp lenses turn clear over lit housings.

/** paint materials by model: the body colour every car of that model takes from its tint */
const PAINT = /livrea|pintura|color\.0|paint|body/i;

/** the stand-ins' material: only its depth is ever drawn */
const CASTER = new THREE.MeshBasicMaterial({ colorWrite: false });

/** (a car's pitch on a ramp: about its own across axis, its nose along +x) */
const PITCH = new THREE.Quaternion(), ACROSS = new THREE.Vector3(0, 0, 1);

export class ModelFleet {
  readonly mesh = new THREE.Group();
  /** full detail within this distance of the camera, the 'mid' copy up to farFrom, the 'far' copy beyond */
  nearFrom = 35;
  farFrom = 110;
  /** beyond this the far copy is drawn as one mesh in flat colours (a car is then under 60 pixels long) */
  flatFrom = Infinity;
  readonly types: string[] = [];
  private models = new Map<string, Model>();
  private cam = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private wm = new THREE.Matrix4();
  private wl = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private wq = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private c = new THREE.Color();
  private tmp = new THREE.Matrix4();

  /** the cars' stand-ins in the shadow map (shown by the view round the shadow pass only) */
  private casters: THREE.Group | null = null;
  /**
   * (?v=next) Every car's shadow is cast by one mesh a model (the far copy merged, wheels and all) in place of a
   * draw per material and wheel set: a shadow has no materials. The visible copies then cast nothing. Call before
   * load(); `shadowOnly` is the view's list of groups drawn into the shadow map alone.
   */
  castWith(shadowOnly: THREE.Object3D[]) {
    this.casters = new THREE.Group();
    this.casters.name = 'car-shadow-casters';
    this.casters.visible = false;
    shadowOnly.push(this.casters);
    this.mesh.add(this.casters);
  }

  /** `lamps`: false for parked cars, whose head and tail lamps stay dark at night */
  constructor(private capacity: number, public shadows: boolean, private lamps = true) {}

  /** Loads one car model (a GLB from modern_cars.py) as a type. */
  async load(type: string, url: string) {
    if (CAR_ATLAS) {
      const car = await loadAtlasCar(url);
      if (car) { this.adopt(type, car); return true; }
    }
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const model: Model = { near: [], wheels: [], mid: [], far: [], flat: [], caster: null };
    const flatPieces: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; matrix: THREE.Matrix4 }[] = [];
    const make = (geometry: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, local: THREE.Matrix4, list: Part[], cast: boolean) => {
      const im = new THREE.InstancedMesh(geometry, mat, this.capacity);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = cast && this.shadows && !this.casters; im.receiveShadow = this.shadows; im.frustumCulled = false; im.count = 0;
      const paint = PAINT.test(mat.name);
      if (paint) im.setColorAt(0, this.c.set(0xffffff));
      list.push({ mesh: im, local, paint });
      this.mesh.add(im);
    };
    // the near copy's glass vertices, in the car's own frame: the cabin is fitted to them
    const glass: THREE.Vector3[] = [];
    // the parts of one level of detail (or one wheel), merged per material: a draw per material, not per part
    const merged = (root: THREE.Object3D, base: THREE.Matrix4 | null, list: Part[], cast: boolean) => {
      const pieces: Piece[] = [];
      const near = list === model.near;
      root.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (!mm.isMesh) return;
        const mats = Array.isArray(mm.material) ? mm.material : [mm.material];
        const matrix = base ? new THREE.Matrix4().multiplyMatrices(base, mm.matrixWorld) : mm.matrixWorld.clone();
        if (list === model.far) flatPieces.push({ geometry: mm.geometry, material: mats[0] as THREE.MeshStandardMaterial, matrix });
        if (near && partOf(mats[0]) === 'window') {
          const pos = mm.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) glass.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrix));
        }
        // a small red or chrome part on the car's centre line is a badge, not a lamp: it stays unlit
        let lamps = this.lamps;
        const part = partOf(mats[0]);
        if (lamps && (part === 'head' || part === 'tail')) {
          if (!mm.geometry.boundingBox) mm.geometry.computeBoundingBox();
          const b = new THREE.Box3().copy(mm.geometry.boundingBox!).applyMatrix4(matrix), size = b.getSize(new THREE.Vector3());
          if (Math.abs(b.getCenter(new THREE.Vector3()).z) < 0.2 && Math.max(size.x, size.y, size.z) < 0.2) lamps = false;
        }
        // multi-material meshes come in as groups of child meshes from GLTFLoader already; one material here
        pieces.push({ geometry: mm.geometry, material: trafficMaterial(mats[0], near, lamps), matrix });
      });
      const identity = new THREE.Matrix4();
      for (const r of mergeByMaterial(pieces)) make(r.geometry, r.material as THREE.MeshStandardMaterial, identity, list, cast);
    };
    for (const node of gltf.scene.children) {
      if (/^wheel_/.test(node.name)) {
        const front = /^wheel_F/.test(node.name);
        const parts: Part[] = [];
        const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
        merged(node, inv, parts, true);
        const box = new THREE.Box3().setFromObject(node);
        model.wheels.push({ parts, pivot: node.getWorldPosition(new THREE.Vector3()), front, radius: Math.max(0.2, (box.max.y - box.min.y) / 2) });
      } else {
        const list = node.name === 'far' ? model.far : node.name === 'mid' ? model.mid : model.near;
        // (the far copy casts no shadow, unless lighter copies stand in sooner: then it is the copy most cars wear)
        merged(node, null, list, node.name !== 'far' || CULL.lod);
      }
    }
    // a cabin behind the near copy's clear glass (carLamps.ts); it casts no shadow
    const profile = glassProfile(glass);
    if (profile) for (const c of cabinFor(profile)) make(c.geometry, c.material as THREE.MeshStandardMaterial, new THREE.Matrix4(), model.near, false);
    if (CULL.lod && flatPieces.length) {
      const im = new THREE.InstancedMesh(flatCar(flatPieces), flatMaterial(), this.capacity);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = this.shadows && !this.casters; im.receiveShadow = this.shadows; im.frustumCulled = false; im.count = 0;
      im.setColorAt(0, this.c.set(0xffffff));
      model.flat.push({ mesh: im, local: new THREE.Matrix4(), paint: true });
      this.mesh.add(im);
      if (this.casters && this.shadows) {
        const cm = new THREE.InstancedMesh(im.geometry, CASTER, this.capacity);
        cm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        cm.castShadow = true; cm.frustumCulled = false; cm.count = 0;
        model.caster = cm;
        this.casters.add(cm);
      }
    }
    this.models.set(type, model);
    this.types.push(type); this.types.sort(); // (by name, not by which file arrived first: a bay holds the same model in every load)
    return true;
  }

  /** A car from its atlas build: near (body with wheels, then glass), mid and far are a draw each. */
  private adopt(type: string, car: AtlasCar) {
    const model: Model = { near: [], wheels: [], mid: [], far: [], flat: [], caster: null, radius: car.wheelRadius };
    const identity = new THREE.Matrix4();
    const make = (src: THREE.BufferGeometry, mat: THREE.Material, list: Part[], paint: boolean, roll: boolean) => {
      const geometry = sharedGeometry(src);
      const im = new THREE.InstancedMesh(geometry, mat, this.capacity);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = this.shadows && !this.casters && paint; im.receiveShadow = this.shadows && paint; im.frustumCulled = false; im.count = 0;
      if (paint) im.setColorAt(0, this.c.set(0xffffff));
      const part: Part = { mesh: im, local: identity, paint };
      if (roll) {
        part.roll = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 2), 2);
        part.roll.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('carRoll', part.roll);
      }
      list.push(part);
      this.mesh.add(im);
    };
    // (parked cars never roll and keep their lamps dark: `lamps` is false for them)
    const rolls = this.lamps;
    const paint = carPaint(car.tex, { roll: rolls, lamps: this.lamps, coat: true });
    make(car.near, paint, model.near, true, rolls);
    if (car.glass) make(car.glass, carGlassAtlas(), model.near, false, false);
    make(car.mid, carPaint(car.midTex, { roll: rolls, lamps: this.lamps, coat: true }), model.mid, true, rolls);
    make(car.far, carPaint(car.farTex, { roll: false, lamps: this.lamps, coat: false }), model.far, true, false);
    if (this.casters && this.shadows) {
      const cm = new THREE.InstancedMesh(car.far, CASTER, this.capacity);
      cm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      cm.castShadow = true; cm.frustumCulled = false; cm.count = 0;
      model.caster = cm;
      this.casters.add(cm);
    }
    this.models.set(type, model);
    this.types.push(type); this.types.sort(); // (by name, not by which file arrived first: a bay holds the same model in every load)
  }

  get ready() { return this.models.size > 0; }

  begin(camera?: THREE.Vector3) {
    if (camera) this.cam.copy(camera);
    for (const m of this.models.values()) {
      for (const p of m.near) p.mesh.count = 0;
      for (const p of m.mid) p.mesh.count = 0;
      for (const p of m.far) p.mesh.count = 0;
      for (const p of m.flat) p.mesh.count = 0;
      for (const w of m.wheels) for (const p of w.parts) p.mesh.count = 0;
      if (m.caster) m.caster.count = 0;
    }
  }

  warm(n: number) {
    for (const m of this.models.values()) {
      for (const p of m.near) p.mesh.count = n;
      for (const p of m.mid) p.mesh.count = n;
      for (const p of m.far) p.mesh.count = n;
      for (const p of m.flat) p.mesh.count = n;
      for (const w of m.wheels) for (const p of w.parts) p.mesh.count = n;
    }
  }

  private put(p: Part, i: number, world: THREE.Matrix4, color: THREE.Color) {
    p.mesh.setMatrixAt(i, this.tmp.multiplyMatrices(world, p.local));
    if (p.paint) p.mesh.setColorAt(i, color);
  }

  /** `roll`: distance driven (m); `steer`: front-wheel angle (rad, + = right); `y`: the road's height (a deck's);
   *  `pitch`: the road's slope under the car (rad, + = nose up, on a ramp) */
  add(x: number, z: number, heading: number, color: number | THREE.Color, type: string, distance = 0, steer = 0, y = 0, pitch = 0) {
    const model = this.models.get(type) ?? this.models.values().next().value;
    if (!model) return;
    if (typeof color === 'number') this.c.setHex(color); else this.c.copy(color);
    this.q.setFromAxisAngle(this.up, -heading);
    if (pitch) this.q.multiply(PITCH.setFromAxisAngle(ACROSS, pitch));
    this.m.compose(this.p.set(x, y, z), this.q, this.one);
    if (model.caster) model.caster.setMatrixAt(model.caster.count++, this.m);
    const d = Math.hypot(x - this.cam.x, this.cam.y, z - this.cam.z);
    const list = CULL.proof ? model.near : d > this.flatFrom && model.flat.length ? model.flat : d > this.farFrom && model.far.length ? model.far : d > this.nearFrom && model.mid.length ? model.mid : model.near;
    const i = list[0]?.mesh.count ?? 0;
    for (const p of list) {
      this.put(p, i, this.m, this.c); p.mesh.count = i + 1;
      if (p.roll) { p.roll.array[i * 2] = -distance / (model.radius ?? 0.3); p.roll.array[i * 2 + 1] = -steer; }
    }
    if (list === model.far || list === model.flat) return; // the far copies carry their own wheels; near and mid cars roll theirs
    for (const w of model.wheels) {
      this.e.set(0, w.front ? -steer : 0, -distance / w.radius);
      this.wq.setFromEuler(this.e);
      this.wl.compose(w.pivot, this.wq, this.one);
      this.wm.multiplyMatrices(this.m, this.wl);
      const j = w.parts[0]?.mesh.count ?? 0;
      for (const p of w.parts) { this.put(p, j, this.wm, this.c); p.mesh.count = j + 1; }
    }
  }

  end() {
    for (const m of this.models.values()) {
      for (const list of [m.near, m.mid, m.far, m.flat, ...m.wheels.map((w) => w.parts)]) for (const p of list) {
        uploadInstances(p.mesh);
        if (p.roll && p.mesh.count > 0) { p.roll.clearUpdateRanges(); p.roll.addUpdateRange(0, p.mesh.count * 2); p.roll.needsUpdate = true; }
      }
      if (m.caster) uploadInstances(m.caster, m.caster.count, false);
    }
  }
}

/** a texture's mean colour (linear), or white */
function meanOf(map: THREE.Texture | null): THREE.Color {
  const out = new THREE.Color(1, 1, 1);
  const img = map?.image as CanvasImageSource | undefined;
  if (!img) return out;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 4, 4);
    const d = g.getImageData(0, 0, 4, 4).data;
    let r = 0, gg = 0, b = 0, a = 0;
    for (let i = 0; i < d.length; i += 4) { const w = d[i + 3] / 255; r += d[i] * w; gg += d[i + 1] * w; b += d[i + 2] * w; a += w; }
    if (a > 0) out.setRGB(r / a / 255, gg / a / 255, b / a / 255, THREE.SRGBColorSpace);
  } catch { /* an image that cannot be read keeps white */ }
  return out;
}

/**
 * A car's far copy as one mesh: every part baked in with its material's colour (its texture's mean) per vertex,
 * and per vertex how much of the car's own paint it takes (carFx.x) and how rough it is (carFx.y).
 */
function flatCar(pieces: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; matrix: THREE.Matrix4 }[]) {
  const P: number[] = [], N: number[] = [], C: number[] = [], F: number[] = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const p of pieces) {
    const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    const mat = p.material, part = partOf(mat);
    const paint = PAINT.test(mat.name) ? 1 : 0;
    const col = part === 'window' ? new THREE.Color(0.012, 0.014, 0.017) : paint ? new THREE.Color(1, 1, 1) : meanOf(mat.map).multiply(mat.color ?? new THREE.Color(1, 1, 1));
    const rough = part === 'window' ? 0.12 : paint ? 0.36 : Math.max(0.3, mat.roughness ?? 0.6);
    nm.getNormalMatrix(p.matrix);
    const flip = p.matrix.determinant() < 0;
    for (let t = 0; t + 2 < pos.count; t += 3) {
      for (const k of flip ? [0, 2, 1] : [0, 1, 2]) {
        v.fromBufferAttribute(pos, t + k).applyMatrix4(p.matrix);
        if (nor) n.fromBufferAttribute(nor, t + k).applyMatrix3(nm).normalize(); else n.set(0, 1, 0);
        P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); C.push(col.r, col.g, col.b); F.push(paint, rough);
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  out.setAttribute('carFx', new THREE.Float32BufferAttribute(F, 2));
  out.computeBoundingSphere();
  return out;
}

let flatMat: THREE.MeshStandardMaterial | null = null;
/** one material for every flat car: vertex colours, the car's paint only where carFx.x says, roughness from carFx.y */
function flatMaterial() {
  if (flatMat) return flatMat;
  const m = flatMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.18, roughness: 0.5 });
  m.name = 'car-flat';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 carFx;\nvarying float vCarRough;')
      .replace('#include <color_vertex>', `vColor = vec3(1.0);
        vColor *= color;
        #ifdef USE_INSTANCING_COLOR
          vColor *= mix(vec3(1.0), instanceColor.xyz, carFx.x);
        #endif
        vCarRough = carFx.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCarRough;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = vCarRough;');
  };
  m.customProgramCacheKey = () => 'car-flat-v1';
  return m;
}
