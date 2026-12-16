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
  /** (`boxes`) the shadow of a car wearing the box copy: the box itself */
  flatCaster?: THREE.InstancedMesh;
  /** near, mid, far and flat, in that order */
  levels: Part[][];
}

/** a level's place in `ModelFleet.bands`: near, mid, far, flat, and the classic cars' wheels (near and mid); and the
 *  shadow stand-ins' room (ModelFleet.room) */
const NEAR = 0, MID = 1, FAR = 2, FLAT = 3, WHEELS = 4, CASTS = 5;

/**
 * (`fades`) A level's share of the hand-overs. `band`: the distance from the eye at which the level comes in, the one
 * at which it goes out, and half the width of each hand-over. Inside a hand-over both levels are drawn and each keeps
 * its share of the pixels of one screen pattern, the rows' trees' own (planeTrees.ts withFade), so the two always make
 * one whole car and nothing pops; past the last level's going-out the car is gone. The distance is the car's foot to
 * the eye, as `add` takes it, so all of a car fades as one. A copy with no share at all is folded to a point outside
 * the view in the vertex shader: a car listed at a level it may need before the next pick costs no pixels.
 */
function fading<T extends THREE.Material>(m: T, band: { value: THREE.Vector4 }): T {
  // (the key is taken now, from the material's own hook: the default key is the hook's source, which would then be this one's)
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = (s, r) => {
    inner.call(m, s, r);
    s.uniforms.uCarFade = band;
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'uniform vec4 uCarFade;\nvarying vec2 vCarFade;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 carAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          #else
            vec3 carAt = modelMatrix[3].xyz;
          #endif
          float carD = length(vec3(carAt.x - cameraPosition.x, cameraPosition.y, carAt.z - cameraPosition.z));
          vCarFade = vec2(smoothstep(uCarFade.x - uCarFade.z, uCarFade.x + uCarFade.z, carD), 1.0 - smoothstep(uCarFade.y - uCarFade.w, uCarFade.y + uCarFade.w, carD));
          if (vCarFade.x + vCarFade.y <= 1.0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
        }`);
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec2 vCarFade;
      void main() {
        {
          float carN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (carN >= vCarFade.x || carN < 1.0 - vCarFade.y) discard;
        }`);
  };
  m.customProgramCacheKey = () => key + '-car-fade';
  return m;
}

/** a copy of a material that may be shared, with its shader hooks, so a fade can be laid on it alone */
function own<T extends THREE.Material>(m: T): T {
  const c = m.clone() as T;
  c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
  (c as THREE.Material & { defines?: Record<string, unknown> }).defines = { ...((m as THREE.Material & { defines?: Record<string, unknown> }).defines ?? {}) };
  return c;
}

// Glass, lenses and lamps are read by name in carLamps.ts: windows become dark tinted glass with a real
// reflection (these models have no cabins, so it stays opaque), lamp lenses turn clear over lit housings.

/** paint materials by model: the body colour every car of that model takes from its tint */
const PAINT = /livrea|pintura|color\.0|paint|body/i;

const IDENTITY = new THREE.Matrix4();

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

  /**
   * (cars that never move: the parked ones) Each level hands over to the next by a dithered cross-fade on the distance
   * from the eye, as the rows' trees do (planeTrees.ts withFade), and the last fades out between `edge`'s two
   * distances, so no car ever switches or vanishes in one frame. A car is drawn at every level whose band it is in,
   * or may come into before the next `begin` (`slack`); the shader gives each its share of the pixels. Set before load().
   */
  fades = false;
  /** (`fades`) from the eye (m): where the last level begins to fade out and where it is gone */
  edge: [number, number] = [Infinity, Infinity];
  /** (`fades`) how far a car's distance from the eye may change before the next `begin` (m) */
  slack = 0;
  /** (`fades`) per level (NEAR..WHEELS): the distance it comes in at, the one it goes out at, and half of each hand-over */
  readonly bands = [0, 1, 2, 3, 4].map(() => ({ value: new THREE.Vector4(1e9, -1e9, 1, 1) }));
  /** (atlas cars) a box of a car in flat colours as the lightest level, for cars a few pixels long; set before load() */
  boxes = false;
  /** whether any model has the box copy (`boxes` and an atlas build) */
  boxed = false;

  /** `lamps`: false for parked cars, whose head and tail lamps stay dark at night. `sizes`: the copies each level can
   *  hold (near, mid, far, flat), where they differ from `capacity`; past that a level takes no more */
  constructor(private capacity: number, public shadows: boolean, private lamps = true, private sizes?: [number, number, number, number]) {}

  /** the copies a level can hold */
  private room(level: number) {
    const s = this.sizes;
    if (!s) return this.capacity;
    return level === WHEELS ? s[NEAR] + s[MID] : level === CASTS ? s[NEAR] + s[MID] + s[FAR] + s[FLAT] : s[level];
  }

  /** a level's material, with its share of the hand-over where the fleet `fades` (`shared`: also drawn by others) */
  private look<T extends THREE.Material>(m: T, level: number, shared: boolean): T {
    if (!this.fades) return m;
    return fading(shared ? own(m) : m, this.bands[level]);
  }

  /** Loads one car model (a GLB from modern_cars.py) as a type. */
  async load(type: string, url: string) {
    if (CAR_ATLAS) {
      const car = await loadAtlasCar(url);
      if (car) { this.adopt(type, car); return true; }
    }
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const model: Model = { near: [], wheels: [], mid: [], far: [], flat: [], caster: null, levels: [] };
    model.levels = [model.near, model.mid, model.far, model.flat];
    const flatPieces: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; matrix: THREE.Matrix4 }[] = [];
    const make = (geometry: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, local: THREE.Matrix4, list: Part[], cast: boolean) => {
      // (the classic materials are shared between fleets and parts: a fading fleet draws with copies of its own)
      const level = list === model.near ? NEAR : list === model.mid ? MID : list === model.far ? FAR : WHEELS;
      const im = new THREE.InstancedMesh(geometry, this.look(mat, level, true), this.room(level));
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
      const im = new THREE.InstancedMesh(flatCar(flatPieces), this.look(flatMaterial(), FLAT, true), this.room(FLAT));
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = this.shadows && !this.casters; im.receiveShadow = this.shadows; im.frustumCulled = false; im.count = 0;
      im.setColorAt(0, this.c.set(0xffffff));
      model.flat.push({ mesh: im, local: new THREE.Matrix4(), paint: true });
      this.mesh.add(im);
      if (this.casters && this.shadows) {
        const cm = new THREE.InstancedMesh(im.geometry, CASTER, this.room(CASTS));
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
    const model: Model = { near: [], wheels: [], mid: [], far: [], flat: [], caster: null, levels: [], radius: car.wheelRadius };
    model.levels = [model.near, model.mid, model.far, model.flat];
    const identity = new THREE.Matrix4();
    const make = (src: THREE.BufferGeometry, mat: THREE.Material, list: Part[], paint: boolean, roll: boolean, level: number) => {
      const geometry = sharedGeometry(src), n = this.room(level);
      const im = new THREE.InstancedMesh(geometry, mat, n);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = this.shadows && !this.casters && paint; im.receiveShadow = this.shadows && paint; im.frustumCulled = false; im.count = 0;
      if (paint) im.setColorAt(0, this.c.set(0xffffff));
      const part: Part = { mesh: im, local: identity, paint };
      if (roll) {
        part.roll = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
        part.roll.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('carRoll', part.roll);
      }
      list.push(part);
      this.mesh.add(im);
    };
    const caster = (g: THREE.BufferGeometry, n: number) => {
      const cm = new THREE.InstancedMesh(g, CASTER, n);
      cm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      cm.castShadow = true; cm.frustumCulled = false; cm.count = 0;
      this.casters!.add(cm);
      return cm;
    };
    // (parked cars never roll and keep their lamps dark: `lamps` is false for them)
    const rolls = this.lamps;
    const paint = carPaint(car.tex, { roll: rolls, lamps: this.lamps, coat: true });
    make(car.near, this.look(paint, NEAR, false), model.near, true, rolls, NEAR);
    // (the glass is every fleet's one material)
    if (car.glass) make(car.glass, this.look(carGlassAtlas(), NEAR, true), model.near, false, false, NEAR);
    make(car.mid, this.look(carPaint(car.midTex, { roll: rolls, lamps: this.lamps, coat: true }), MID, false), model.mid, true, rolls, MID);
    make(car.far, this.look(carPaint(car.farTex, { roll: false, lamps: this.lamps, coat: false }), FAR, false), model.far, true, false, FAR);
    const box = this.boxes ? boxCar(car.far, car.glass) : null;
    if (box) { make(box, this.look(boxMaterial(), FLAT, false), model.flat, true, false, FLAT); this.boxed = true; }
    if (this.casters && this.shadows) {
      // (where there is a box copy, the far copy's stand-in casts for the nearer levels' cars alone)
      model.caster = caster(car.far, box ? this.room(NEAR) + this.room(MID) + this.room(FAR) : this.room(CASTS));
      if (box) model.flatCaster = caster(box, this.room(FLAT));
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
      if (m.flatCaster) m.flatCaster.count = 0;
    }
    if (this.fades) this.setBands();
  }

  /**
   * (`fades`) Each level's band, for the shader and for `add` alike: it comes in where the one before goes out, over a
   * hand-over of 6 % of that distance either side (2 m at least), and the last in use goes out over `edge`. A level
   * not in use gets a band that discards every pixel. In a proof every car is drawn whole, at full detail.
   */
  private setBands() {
    const BIG = 1e9, B = this.bands, [e0, e1] = this.edge;
    const edged = Number.isFinite(e1), ec = edged ? (e0 + e1) / 2 : BIG, ew = edged ? Math.max(0.5, (e1 - e0) / 2) : 100;
    let flat = this.models.size > 0;
    for (const m of this.models.values()) if (!m.flat.length) flat = false;
    const t = (CULL.proof ? [BIG, BIG, BIG] : [this.nearFrom, this.farFrom, flat ? this.flatFrom : BIG]).map((v) => Math.min(v, BIG));
    const w = t.map((v) => Math.max(2, v * 0.06));
    for (let k = NEAR; k <= FLAT; k++) {
      let i = k === NEAR ? -BIG : t[k - 1], iw = k === NEAR ? 100 : w[k - 1];
      let o = k === FLAT ? BIG : t[k], ow = k === FLAT ? 100 : w[k];
      if (i <= 0) { i = -BIG; iw = 100; }
      if (o >= ec) { o = ec; ow = ew; }
      if (o >= BIG) ow = 100;
      if (!(o > 0 && o > i && i < ec)) { i = BIG; o = -BIG; iw = ow = 100; }
      B[k].value.set(i, o, iw, ow);
    }
    // (the classic cars' wheels go under the near and the mid copy alike)
    const n = B[NEAR].value, m = B[MID].value, mid = m.y > m.x, near = n.y > n.x;
    if (near) B[WHEELS].value.set(n.x, mid ? m.y : n.y, n.z, mid ? m.w : n.w);
    else B[WHEELS].value.copy(m);
  }

  warm(n: number) {
    for (const m of this.models.values()) {
      for (const p of m.near) p.mesh.count = n;
      for (const p of m.mid) p.mesh.count = n;
      for (const p of m.far) p.mesh.count = n;
      for (const p of m.flat) p.mesh.count = n;
      for (const w of m.wheels) for (const p of w.parts) p.mesh.count = n;
      for (const list of [m.near, m.mid, m.far, m.flat, ...m.wheels.map((w) => w.parts)]) for (const p of list) p.mesh.visible = n > 0;
    }
  }

  /**
   * One copy of every level of every model at (x, z), for the frames until the next `begin`: drawn once with every
   * material, so the graphics card has each program before a car first needs it. Put it where nothing is seen.
   */
  warmAt(x: number, z: number) {
    this.m.makeTranslation(x, -50, z); this.c.set(0xffffff);
    for (const model of this.models.values()) {
      for (const list of model.levels) if (list.length) this.putList(list, model, 0, 0);
      if (model.wheels.length) this.wheelsOf(model, 0, 0);
      for (const c of [model.caster, model.flatCaster]) if (c && c.count < c.instanceMatrix.count) c.setMatrixAt(c.count++, this.m);
    }
  }

  private put(p: Part, i: number, world: THREE.Matrix4, color: THREE.Color) {
    // (every part sits in its car's own frame so far: then the car's matrix is the part's)
    p.mesh.setMatrixAt(i, p.local.equals(IDENTITY) ? world : this.tmp.multiplyMatrices(world, p.local));
    if (p.paint) p.mesh.setColorAt(i, color);
  }

  /** the car in `this.m` and `this.c` as one copy of a level (false where the level is full) */
  private putList(list: Part[], model: Model, distance: number, steer: number) {
    const i = list[0]?.mesh.count ?? 0;
    if (list.length && i >= list[0].mesh.instanceMatrix.count) return false;
    for (const p of list) {
      this.put(p, i, this.m, this.c); p.mesh.count = i + 1;
      if (p.roll) { p.roll.array[i * 2] = -distance / (model.radius ?? 0.3); p.roll.array[i * 2 + 1] = -steer; }
    }
    return true;
  }

  /** (classic cars) the four wheels of the car in `this.m`, rolled and steered */
  private wheelsOf(model: Model, distance: number, steer: number) {
    for (const w of model.wheels) {
      this.e.set(0, w.front ? -steer : 0, -distance / w.radius);
      this.wq.setFromEuler(this.e);
      this.wl.compose(w.pivot, this.wq, this.one);
      this.wm.multiplyMatrices(this.m, this.wl);
      const j = w.parts[0]?.mesh.count ?? 0;
      if (w.parts.length && j >= w.parts[0].mesh.instanceMatrix.count) continue;
      for (const p of w.parts) { this.put(p, j, this.wm, this.c); p.mesh.count = j + 1; }
    }
  }

  /** the shadow stand-in of the car in `this.m`, `d` from the eye: the box's where the car wears the box */
  private shadowOf(model: Model, d: number) {
    const c = model.flatCaster && d > this.flatFrom ? model.flatCaster : model.caster;
    if (c && c.count < c.instanceMatrix.count) c.setMatrixAt(c.count++, this.m);
  }

  /** `roll`: distance driven (m); `steer`: front-wheel angle (rad, + = right); `y`: the road's height (a deck's);
   *  `pitch`: the road's slope under the car (rad, + = nose up, on a ramp); `cast`: false for a car too far for its
   *  shadow to show (where the fleet has shadow stand-ins) */
  add(x: number, z: number, heading: number, color: number | THREE.Color, type: string, distance = 0, steer = 0, y = 0, pitch = 0, cast = true) {
    const model = this.models.get(type) ?? this.models.values().next().value;
    if (!model) return;
    if (typeof color === 'number') this.c.setHex(color); else this.c.copy(color);
    this.q.setFromAxisAngle(this.up, -heading);
    if (pitch) this.q.multiply(PITCH.setFromAxisAngle(ACROSS, pitch));
    this.m.compose(this.p.set(x, y, z), this.q, this.one);
    this.place(model, distance, steer, cast);
  }

  /**
   * (cars that never move) A car by its matrix, as `add` would make it, read from `e` at `o` (its sixteen numbers, as
   * Matrix4.toArray writes them): a parked car's never changes, so it is made once.
   */
  addAt(e: ArrayLike<number>, o: number, color: number, type: string, cast = true) {
    const model = this.models.get(type) ?? this.models.values().next().value;
    if (!model) return;
    this.c.setHex(color);
    this.m.fromArray(e, o);
    this.place(model, 0, 0, cast);
  }

  /** the car in `this.m` and `this.c`: its shadow stand-in and its copies at the levels its distance asks for */
  private place(model: Model, distance: number, steer: number, cast: boolean) {
    const t = this.m.elements, d = Math.hypot(t[12] - this.cam.x, this.cam.y, t[14] - this.cam.z);
    if (cast) this.shadowOf(model, d);
    if (this.fades) {
      // every level whose band the car is in, or may come into before the next begin; where it has no share the
      // shader folds the copy away. (A near car is on the mid level too: the Overview button's first frame takes the
      // eye 11 m back before the next pick can follow)
      const B = this.bands, s = this.slack, levels = model.levels;
      let wheels = false;
      for (let k = NEAR; k <= FLAT; k++) {
        const list = levels[k], b = B[k].value;
        if (!list.length || b.y < b.x || (k !== MID && d < b.x - b.z - s) || d > b.y + b.w + s) continue;
        if (this.putList(list, model, distance, steer) && k <= MID) wheels = true;
      }
      if (wheels) this.wheelsOf(model, distance, steer);
      return;
    }
    const list = CULL.proof ? model.near : d > this.flatFrom && model.flat.length ? model.flat : d > this.farFrom && model.far.length ? model.far : d > this.nearFrom && model.mid.length ? model.mid : model.near;
    if (!this.putList(list, model, distance, steer)) return;
    if (list === model.far || list === model.flat) return; // the far copies carry their own wheels; near and mid cars roll theirs
    this.wheelsOf(model, distance, steer);
  }

  /**
   * A car out of sight whose shadow is in it: only its shadow stand-in, where the fleet has them (`castWith`);
   * otherwise the whole car, which casts its own.
   */
  cast(x: number, z: number, heading: number, color: number | THREE.Color, type: string, y = 0, pitch = 0) {
    const model = this.models.get(type) ?? this.models.values().next().value;
    if (!model) return;
    if (!model.caster) { this.add(x, z, heading, color, type, 0, 0, y, pitch); return; }
    this.q.setFromAxisAngle(this.up, -heading);
    if (pitch) this.q.multiply(PITCH.setFromAxisAngle(ACROSS, pitch));
    this.m.compose(this.p.set(x, y, z), this.q, this.one);
    this.shadowOf(model, Math.hypot(x - this.cam.x, this.cam.y, z - this.cam.z));
  }

  /** `cast` for a car by its matrix (as `addAt`) */
  castAt(e: ArrayLike<number>, o: number, color: number, type: string) {
    const model = this.models.get(type) ?? this.models.values().next().value;
    if (!model) return;
    if (!model.caster) { this.addAt(e, o, color, type); return; }
    this.m.fromArray(e, o);
    this.shadowOf(model, Math.hypot(e[o + 12] - this.cam.x, this.cam.y, e[o + 14] - this.cam.z));
  }

  end() {
    // (a level with no copies is not drawn at all: it would still cost its program's set-up in every pass)
    for (const m of this.models.values()) {
      for (const list of [m.near, m.mid, m.far, m.flat, ...m.wheels.map((w) => w.parts)]) for (const p of list) {
        uploadInstances(p.mesh);
        p.mesh.visible = p.mesh.count > 0;
        if (p.roll && p.mesh.count > 0) { p.roll.clearUpdateRanges(); p.roll.addUpdateRange(0, p.mesh.count * 2); p.roll.needsUpdate = true; }
      }
      for (const c of [m.caster, m.flatCaster]) if (c) { uploadInstances(c, c.count, false); c.visible = c.count > 0; }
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

/**
 * (`boxes`) A car a few pixels long, as a few boxes sized to the car: a painted body over a dark band (sills, bumpers,
 * wheels) and a cabin of dark glass under a painted roof, its sides where the near copy's windows are (their tint
 * marks them in `glass`). 28 triangles in flat colours, drawn with the flat cars' material (carFx as flatCar's).
 */
type Rgb = [number, number, number];
function boxCar(far: THREE.BufferGeometry, glass: THREE.BufferGeometry | null) {
  if (!far.boundingBox) far.computeBoundingBox();
  const b = far.boundingBox!, H = b.max.y - b.min.y, y0 = b.min.y, zc = (b.min.z + b.max.z) / 2, hw = (b.max.z - b.min.z) / 2;
  const L = b.max.x - b.min.x, x0 = b.min.x, x1 = b.max.x;
  // the windows: the glass of the near copy's window tint (lenses are light or red), its foot and its head
  let belt = Infinity, head = -Infinity;
  const at: number[] = [];
  if (glass) {
    const pos = glass.getAttribute('position'), col = glass.getAttribute('color');
    for (let i = 0; i < pos.count; i++) if (col && col.getX(i) < 0.05 && col.getY(i) < 0.05) { const y = pos.getY(i); at.push(i); belt = Math.min(belt, y); head = Math.max(head, y); }
  }
  let bx0 = x0 + 0.12 * L, bx1 = x1 - 0.27 * L, bw = 0.9 * hw, tx0 = x0 + 0.2 * L, tx1 = x1 - 0.45 * L, tw = 0.8 * hw;
  if (glass && at.length && head - belt > 0.15) {
    const pos = glass.getAttribute('position'), lo = belt + (head - belt) * 0.25, hi = head - (head - belt) * 0.25;
    let a0 = Infinity, a1 = -Infinity, aw = 0, c0 = Infinity, c1 = -Infinity, cw = 0;
    for (const i of at) {
      const x = pos.getX(i), y = pos.getY(i), z = Math.abs(pos.getZ(i) - zc);
      if (y <= lo) { a0 = Math.min(a0, x); a1 = Math.max(a1, x); aw = Math.max(aw, z); }
      if (y >= hi) { c0 = Math.min(c0, x); c1 = Math.max(c1, x); cw = Math.max(cw, z); }
    }
    if (a1 > a0 && c1 > c0) { bx0 = a0; bx1 = a1; bw = Math.min(hw, aw + 0.03); tx0 = c0; tx1 = c1; tw = Math.min(bw, cw + 0.03); }
  } else { belt = y0 + 0.6 * H; }
  const top = b.max.y;
  const P: number[] = [], N: number[] = [], C: number[] = [], F: number[] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), mid = new THREE.Vector3();
  // a face, turned to face away from `centre`
  const face = (q: THREE.Vector3[], centre: THREE.Vector3, col: Rgb, paint: number, rough: number) => {
    n.crossVectors(e1.subVectors(q[1], q[0]), e2.subVectors(q[2], q[0])).normalize();
    mid.set(0, 0, 0); for (const p of q) mid.add(p); mid.multiplyScalar(1 / q.length);
    if (n.dot(mid.sub(centre)) < 0) { q.reverse(); n.negate(); }
    for (const k of [0, 1, 2, 0, 2, 3]) { P.push(q[k].x, q[k].y, q[k].z); N.push(n.x, n.y, n.z); C.push(col[0], col[1], col[2]); F.push(paint, rough); }
  };
  // a block between a rectangle at ya and one at yb (each: x from, x to, half width), its sides and, if asked, a painted top
  const block = (ya: number, a: [number, number, number], yb: number, t: [number, number, number], col: Rgb, paint: number, rough: number, lid: Rgb | null) => {
    const A = [v(a[0], ya, zc - a[2]), v(a[1], ya, zc - a[2]), v(a[1], ya, zc + a[2]), v(a[0], ya, zc + a[2])];
    const T = [v(t[0], yb, zc - t[2]), v(t[1], yb, zc - t[2]), v(t[1], yb, zc + t[2]), v(t[0], yb, zc + t[2])];
    const centre = v((a[0] + a[1] + t[0] + t[1]) / 4, (ya + yb) / 2, zc);
    for (let k = 0; k < 4; k++) face([A[k], A[(k + 1) % 4], T[(k + 1) % 4], T[k]], centre, col, paint, rough);
    if (lid) face([T[0], T[1], T[2], T[3]], centre, lid, 1, PAINT_ROUGH);
  };
  const sill = y0 + 0.22 * H, PAINT_ROUGH = 0.16;
  // the dark band, a little inside the body; the body (painted, its top too); the cabin (glass sides, a painted roof)
  // (colours and roughness as the far copy's paint and parts read from a few hundred metres: review/pc/look)
  const TRIM: Rgb = [0.1, 0.1, 0.1], PAINT: Rgb = [1, 1, 1], GLASS: Rgb = [0.05, 0.055, 0.06];
  block(y0 + 0.04 * H, [x0 + 0.04 * L, x1 - 0.04 * L, hw * 0.92], sill, [x0 + 0.04 * L, x1 - 0.04 * L, hw * 0.92], TRIM, 0, 0.5, null);
  block(sill - 0.02 * H, [x0 + 0.005 * L, x1 - 0.005 * L, hw * 0.99], belt, [x0 + 0.01 * L, x1 - 0.01 * L, hw * 0.98], PAINT, 1, PAINT_ROUGH, PAINT);
  block(belt, [bx0, bx1, bw], top, [tx0, tx1, tw], GLASS, 0, 0.12, PAINT);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  out.setAttribute('carFx', new THREE.Float32BufferAttribute(F, 2));
  out.computeBoundingSphere();
  return out;
}

/** (`boxes`) the box copies' own material: the flat cars', with less metal, so the paint reads as the far copy's does */
function boxMaterial() {
  const m = own(flatMaterial());
  m.metalness = 0;
  return m;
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
