// Traffic drawn with real, textured car models (tools/blender/modern_cars.py: body parts per material, four
// wheels on their axles, a light 'far' copy). Same interface as Fleet in vehicles.ts. Each car type keeps its
// own materials; only the body paint takes each car's colour.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeByMaterial, type Piece } from './mergeParts';

interface Part { mesh: THREE.InstancedMesh; local: THREE.Matrix4; paint: boolean }
interface Model {
  near: Part[];
  wheels: { parts: Part[]; pivot: THREE.Vector3; front: boolean; radius: number }[];
  mid: Part[];
  far: Part[];
}

/** These models have no real glass (some interiors were dropped): every glass or see-through material
 *  becomes one opaque, dark, reflective car glass, so windows read as windows. */
const GLASS_NAME = /glass|vetro|vidro|window|windscreen|finestr|cristal|lights?_?glass/i;
const darkGlass = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.08, metalness: 0.55, envMapIntensity: 1.4 });
darkGlass.name = 'dark-glass';
function fixGlass(mat: THREE.Material): THREE.Material {
  const m = mat as THREE.MeshStandardMaterial;
  const seeThrough = m.transparent || m.opacity < 0.99 || m.alphaTest > 0 || (m.alphaMap != null && !m.map);
  return GLASS_NAME.test(m.name) || seeThrough ? darkGlass : m;
}

/** paint materials by model: the body colour every car of that model takes from its tint */
const PAINT = /livrea|pintura|color\.0|paint|body/i;

export class ModelFleet {
  readonly mesh = new THREE.Group();
  /** full detail within this distance of the camera, the 'mid' copy up to farFrom, the 'far' copy beyond */
  nearFrom = 35;
  farFrom = 110;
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

  constructor(private capacity: number, public shadows: boolean) {}

  /** Loads one car model (a GLB from modern_cars.py) as a type. */
  async load(type: string, url: string) {
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const model: Model = { near: [], wheels: [], mid: [], far: [] };
    const make = (geometry: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, local: THREE.Matrix4, list: Part[], cast: boolean) => {
      const im = new THREE.InstancedMesh(geometry, mat, this.capacity);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = cast && this.shadows; im.receiveShadow = this.shadows; im.frustumCulled = false; im.count = 0;
      const paint = PAINT.test(mat.name);
      if (paint) im.setColorAt(0, this.c.set(0xffffff));
      list.push({ mesh: im, local, paint });
      this.mesh.add(im);
    };
    // the parts of one level of detail (or one wheel), merged per material: a draw per material, not per part
    const merged = (root: THREE.Object3D, base: THREE.Matrix4 | null, list: Part[], cast: boolean) => {
      const pieces: Piece[] = [];
      root.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (!mm.isMesh) return;
        const mats = Array.isArray(mm.material) ? mm.material : [mm.material];
        // multi-material meshes come in as groups of child meshes from GLTFLoader already; one material here
        pieces.push({ geometry: mm.geometry, material: fixGlass(mats[0]), matrix: base ? new THREE.Matrix4().multiplyMatrices(base, mm.matrixWorld) : mm.matrixWorld.clone() });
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
        merged(node, null, list, node.name !== 'far');
      }
    }
    this.models.set(type, model);
    this.types.push(type);
    return true;
  }

  get ready() { return this.models.size > 0; }

  begin(camera?: THREE.Vector3) {
    if (camera) this.cam.copy(camera);
    for (const m of this.models.values()) {
      for (const p of m.near) p.mesh.count = 0;
      for (const p of m.mid) p.mesh.count = 0;
      for (const p of m.far) p.mesh.count = 0;
      for (const w of m.wheels) for (const p of w.parts) p.mesh.count = 0;
    }
  }

  warm(n: number) {
    for (const m of this.models.values()) {
      for (const p of m.near) p.mesh.count = n;
      for (const p of m.mid) p.mesh.count = n;
      for (const p of m.far) p.mesh.count = n;
      for (const w of m.wheels) for (const p of w.parts) p.mesh.count = n;
    }
  }

  private put(p: Part, i: number, world: THREE.Matrix4, color: THREE.Color) {
    p.mesh.setMatrixAt(i, this.tmp.multiplyMatrices(world, p.local));
    if (p.paint) p.mesh.setColorAt(i, color);
  }

  /** `roll`: distance driven (m); `steer`: front-wheel angle (rad, + = right). */
  add(x: number, z: number, heading: number, color: number | THREE.Color, type: string, distance = 0, steer = 0) {
    const model = this.models.get(type) ?? this.models.values().next().value;
    if (!model) return;
    if (typeof color === 'number') this.c.setHex(color); else this.c.copy(color);
    this.q.setFromAxisAngle(this.up, -heading);
    this.m.compose(this.p.set(x, 0, z), this.q, this.one);
    const d = Math.hypot(x - this.cam.x, this.cam.y, z - this.cam.z);
    const list = d > this.farFrom && model.far.length ? model.far : d > this.nearFrom && model.mid.length ? model.mid : model.near;
    const i = list[0]?.mesh.count ?? 0;
    for (const p of list) { this.put(p, i, this.m, this.c); p.mesh.count = i + 1; }
    if (list === model.far) return; // the far copy carries its own wheels; near and mid cars roll theirs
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
      for (const list of [m.near, m.mid, m.far, ...m.wheels.map((w) => w.parts)]) for (const p of list) {
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
