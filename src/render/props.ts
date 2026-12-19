import * as THREE from 'three';
import { uploadInstances, copy16 } from './instanceUpload';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { withFade, type PlaneTrees, type TreeVariant } from './planeTrees';
import { CULL, type View } from './cull';
import { LOOK } from './look/lookKit';
import { forestKind, forestTurn, forestStretch } from '../city/placement';

// Procedural props: tree species with near/far levels of detail, Milanese lamp posts, chimneys.

function colourise(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, i: number) => THREE.Color) {
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), i);
    a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** cheap deterministic 3D value noise for displacing foliage */
function noise3(x: number, y: number, z: number) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function rnd(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** One foliage clump: a displaced icosphere with smooth normals and light/dark variation. */
function clump(r: number, detail: number, seed: number, base: THREE.Color) {
  const raw = new THREE.IcosahedronGeometry(r, detail);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const g = mergeVertices(raw);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + (noise3(x * 1.3 + seed, y * 1.3, z * 1.3) - 0.5) * 0.45;
    p.setXYZ(i, x * k, y * k * 0.92, z * k);
  }
  g.computeVertexNormals();
  const light = base.clone().multiplyScalar(1.18), dark = base.clone().multiplyScalar(0.62);
  return colourise(g.toNonIndexed(), (_x, y) => dark.clone().lerp(light, THREE.MathUtils.clamp(0.5 + y / (r * 1.6), 0, 1)));
}

function trunk(h: number, r0: number, r1: number, segs: number, bark: THREE.Color) {
  const g = new THREE.CylinderGeometry(r1, r0, h, segs, 2, true).translate(0, h / 2, 0).toNonIndexed();
  g.deleteAttribute('uv');
  return colourise(g, (_x, y) => bark.clone().multiplyScalar(0.85 + 0.25 * (y / h)));
}

function branch(from: THREE.Vector3, to: THREE.Vector3, r: number, bark: THREE.Color) {
  const len = from.distanceTo(to);
  const g = new THREE.CylinderGeometry(r * 0.6, r, len, 5, 1, true).translate(0, len / 2, 0).toNonIndexed();
  g.deleteAttribute('uv');
  const dir = to.clone().sub(from).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)).translate(from.x, from.y, from.z);
  return colourise(g, () => bark);
}

export type Species = 'plane' | 'lime' | 'poplar' | 'ornamental';

/** Detailed tree (near LOD). Sizes are for scale 1; instances are scaled 0.75–1.35. */
export function treeNear(species: Species, seed = 1) {
  const r = rnd(seed);
  const bark = new THREE.Color(species === 'plane' ? 0x8f8a74 : 0x5b4a3a);
  const greens: Record<Species, number> = { plane: 0x5d7d36, lime: 0x67853a, poplar: 0x4f7031, ornamental: 0x7a8f3c };
  const leaf = new THREE.Color(greens[species]);
  const parts: THREE.BufferGeometry[] = [];
  if (species === 'poplar') {
    parts.push(trunk(4, 0.22, 0.16, 7, bark));
    for (let k = 0; k < 6; k++) {
      const y = 3.5 + k * 1.7;
      const c = clump(1.6 - Math.abs(k - 2.2) * 0.18, 1, seed + k, leaf.clone().multiplyScalar(0.92 + r() * 0.16));
      parts.push(c.translate((r() - 0.5) * 0.4, y, (r() - 0.5) * 0.4));
    }
  } else {
    const trunkH = species === 'plane' ? 4.2 : species === 'lime' ? 3.4 : 2.2;
    const crownR = species === 'plane' ? 4.4 : species === 'lime' ? 3.4 : 2.3;
    const crownY = trunkH + crownR * (species === 'lime' ? 1.05 : 0.8);
    parts.push(trunk(trunkH, species === 'plane' ? 0.32 : 0.24, 0.2, 8, bark));
    const top = new THREE.Vector3(0, trunkH, 0);
    const lumps = species === 'plane' ? 9 : species === 'lime' ? 7 : 5;
    for (let k = 0; k < lumps; k++) {
      const a = (k / lumps) * Math.PI * 2 + r() * 0.6;
      const ring = k === 0 ? 0 : 0.55 + r() * 0.35;
      const pos = new THREE.Vector3(Math.cos(a) * crownR * ring, crownY + (r() - 0.35) * crownR * (species === 'lime' ? 0.9 : 0.55), Math.sin(a) * crownR * ring);
      if (k > 0 && k < 5) parts.push(branch(top, pos.clone().multiplyScalar(0.75).setY(pos.y * 0.85), 0.11, bark));
      const size = crownR * (k === 0 ? 0.72 : 0.42 + r() * 0.18);
      parts.push(clump(size, 1, seed * 7 + k, leaf.clone().multiplyScalar(0.88 + r() * 0.24)).translate(pos.x, pos.y, pos.z));
    }
  }
  const g = mergeGeometries(parts)!;
  g.computeBoundingSphere();
  return g;
}

/** Light tree (far LOD): same silhouette, a fraction of the triangles. */
export function treeFar(species: Species) {
  const leaf = new THREE.Color({ plane: 0x5d7d36, lime: 0x67853a, poplar: 0x4f7031, ornamental: 0x7a8f3c }[species]);
  const crownR = species === 'plane' ? 4.4 : species === 'lime' ? 3.4 : species === 'poplar' ? 1.6 : 2.3;
  const trunkH = species === 'plane' ? 4.2 : species === 'lime' ? 3.4 : species === 'poplar' ? 3 : 2.2;
  const c = clump(crownR, 0, 3, leaf);
  if (species === 'poplar') c.scale(1, 4.2, 1).translate(0, trunkH + 4.5, 0);
  else c.scale(1.1, species === 'lime' ? 1.15 : 0.85, 1.1).translate(0, trunkH + crownR * 0.8, 0);
  return mergeGeometries([trunk(trunkH, 0.25, 0.18, 4, new THREE.Color(0x6b5a46)), c])!;
}

/** Milanese street lamp: tall dark-green pole, swan-neck arm, lantern. Faces +x (over the road). */
export function lampPost() {
  const green = new THREE.Color(0x24342b);
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.CylinderGeometry(0.16, 0.22, 1.1, 10).translate(0, 0.55, 0).toNonIndexed();
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 7.6, 8).translate(0, 4.6, 0).toNonIndexed();
  // swan neck as a tube along a curve
  const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 8.2, 0), new THREE.Vector3(0, 9.4, 0), new THREE.Vector3(1.2, 9.5, 0), new THREE.Vector3(1.9, 8.9, 0));
  const arm = new THREE.TubeGeometry(curve, 12, 0.055, 6, false).toNonIndexed();
  const hood = new THREE.CylinderGeometry(0.08, 0.42, 0.28, 12).translate(1.9, 8.72, 0).toNonIndexed();
  for (const g of [base, pole, arm, hood]) { g.deleteAttribute('uv'); parts.push(colourise(g, () => green)); }
  const glow = new THREE.CylinderGeometry(0.34, 0.3, 0.12, 12).translate(1.9, 8.52, 0).toNonIndexed();
  glow.deleteAttribute('uv');
  parts.push(colourise(glow, () => new THREE.Color(0xfff1cf)));
  return mergeGeometries(parts)!;
}

/** ATM bus shelter: glass back and side, canopy, bench, orange stop sign. Faces -z (toward the road). */
export function busShelter() {
  const frame = new THREE.Color(0x3a3d40), glassC = new THREE.Color(0x9fb4bf), orange = new THREE.Color(0xf07c1c), wood = new THREE.Color(0x8a6a4a);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.Color) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
    g.deleteAttribute('uv');
    return colourise(g, () => c);
  };
  return mergeGeometries([
    box(3.2, 0.08, 1.5, 0, 2.5, 0, frame),            // canopy
    box(3.0, 2.2, 0.04, 0, 1.3, 0.62, glassC),        // back glass
    box(0.04, 2.2, 1.1, -1.5, 1.3, 0.1, glassC),      // side glass
    box(0.08, 2.5, 0.08, -1.55, 1.25, 0.66, frame),
    box(0.08, 2.5, 0.08, 1.55, 1.25, 0.66, frame),
    box(2.0, 0.08, 0.4, 0.2, 0.5, 0.35, wood),         // bench
    box(0.06, 2.9, 0.06, 1.9, 1.45, -0.2, frame),      // sign pole
    box(0.5, 0.36, 0.04, 1.9, 2.75, -0.2, orange),     // stop sign
  ])!;
}

/** Chimney stack with a cap: 0.7 × 0.7 m, unit height (scaled per instance). */
export function chimney() {
  const brick = new THREE.Color(0xa0614a), cap = new THREE.Color(0x8e8a82);
  const body = new THREE.BoxGeometry(0.7, 1, 0.7).translate(0, 0.5, 0).toNonIndexed();
  const top = new THREE.BoxGeometry(0.9, 0.12, 0.9).translate(0, 1.04, 0).toNonIndexed();
  const pot = new THREE.CylinderGeometry(0.12, 0.14, 0.35, 8).translate(0, 1.25, 0).toNonIndexed();
  for (const g of [body, top, pot]) g.deleteAttribute('uv');
  return mergeGeometries([colourise(body, () => brick), colourise(top, () => cap), colourise(pot, () => brick)])!;
}

/**
 * Trees split into near and far instanced meshes per species; every so often the split is redone
 * around the camera target, so only nearby trees pay for full detail.
 */
/** Blender-grown trees (public/models/trees.glb, built by tools/blender/trees.py), by object name. */
const treeModels = new Map<string, THREE.BufferGeometry>();

export async function loadTreeModels(url: string) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.name.startsWith('tree_')) return;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (g.attributes.uv) g.deleteAttribute('uv');
    const c = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (c && c.itemSize === 4) {
      const rgb = new Float32Array(c.count * 3);
      for (let i = 0; i < c.count; i++) { rgb[i * 3] = c.getX(i); rgb[i * 3 + 1] = c.getY(i); rgb[i * 3 + 2] = c.getZ(i); }
      g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    }
    g.computeBoundingSphere();
    treeModels.set(m.name, g);
  });
  return treeModels.size;
}

type Kind = { lods: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] };

/**
 * Every tree in the city, instanced per kind (species × variant) and level of detail: near trees
 * within ~140 m of the camera target, mid ones to ~420 m, a single sculpted crown beyond.
 */
export class Forest {
  readonly group = new THREE.Group();
  private kinds: Kind[] = [];
  private meshes: THREE.InstancedMesh[][] = [];
  private mats: Float32Array[] = [];
  private pos: Float32Array[] = [];
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastR = -1;
  /** level-of-detail radii (m): near model, mid model; beyond `cull` nothing is drawn in close views */
  nearR = 140; midR = 420; cull = 900;
  /** levels of detail that cast shadows (0 near, 1 mid): weak GPUs keep it to the near trees */
  shadowLods = 2;
  setShadowLods(n: number) { this.shadowLods = n; for (const ms of this.meshes) ms.forEach((m, lod) => { m.castShadow = lod < n; }); }

  /** `streetTrees`: how many of the leading entries are mapped street trees (the rest are park scatter). */
  constructor(trees: Float32Array, streetTrees: number, cards?: { make: (species: string, variant: number, lod: number) => THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material }) {
    const mat = cards?.material ?? new THREE.MeshLambertMaterial({ vertexColors: true });
    this.cardMat = mat;
    // (?v=next: crowns of leaf cards, src/render/cardTrees.ts, in the same five species and two variants)
    const modelled = treeModels.size > 0 || !!cards;
    // streets are lined with planes and limes (and the odd purple plum); parks add poplars and stone pines
    const species: Species[] | string[] = modelled ? ['plane', 'lime', 'poplar', 'ornamental', 'pine'] : ['plane', 'lime', 'poplar', 'ornamental'];
    // (the modelled kinds are the placement rules' own, src/city/placement.ts: the worker fitted each crown to them)
    const pick = (inPark: boolean, t: number) => inPark ? (t < 0.35 ? 0 : t < 0.6 ? 1 : t < 0.8 ? 2 : 3) : (t < 0.62 ? 0 : t < 0.9 ? 1 : 3);
    const variants = modelled ? 2 : 1;
    for (let k = 0; k < species.length; k++) for (let v = 0; v < variants; v++) {
      const sp = species[k];
      if (cards) this.kinds.push({ lods: [cards.make(sp, v, 0), cards.make(sp, v, 1), cards.make(sp, v, 2)] });
      else if (modelled) {
        const g = (lod: string) => treeModels.get(`tree_${sp}_${v}_${lod}`)!;
        this.kinds.push({ lods: [g('near'), g('mid'), g('far')] });
      } else {
        const near = treeNear(sp as Species, 11 + k * 31);
        this.kinds.push({ lods: [near, near, treeFar(sp as Species)] });
      }
    }
    this.kindOf = (street, t) => (modelled ? forestKind(!street, t) : pick(!street, t));
    const placed = this.place(trees, streetTrees);
    this.kinds.forEach((kind, k) => {
      const { mats, pos } = placed[k], count = pos.length / 2;
      this.mats.push(mats); this.pos.push(pos);
      this.meshes.push(kind.lods.map((geo, lod) => {
        const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.castShadow = lod < 2;
        if (cards) mesh.customDepthMaterial = cards.depth;
        this.group.add(mesh);
        return mesh;
      }));
    });
  }

  /** a tree's kind (species and variant) from whether it is a mapped street tree and its seed */
  private kindOf: (street: boolean, seed: number) => number;
  /** every kind's instance matrices and places for a list of trees (x, z, scale, seed), `streetTrees` of them leading */
  private place(trees: Float32Array, streetTrees: number) {
    const buckets: number[][] = this.kinds.map(() => []);
    const n = trees.length / 4;
    for (let i = 0; i < n; i++) buckets[this.kindOf(i < streetTrees, trees[i * 4 + 3])].push(i);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    return buckets.map((ids) => {
      const mats = new Float32Array(ids.length * 16);
      const pos = new Float32Array(ids.length * 2);
      ids.forEach((i, j) => {
        const s = trees[i * 4 + 2], t = trees[i * 4 + 3];
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, forestTurn(t));
        sc.set(s, s * forestStretch(t), s);
        p.set(trees[i * 4], 0, trees[i * 4 + 1]);
        m4.compose(p, q, sc).toArray(mats, j * 16);
        pos[j * 2] = p.x; pos[j * 2 + 1] = p.z;
      });
      return { mats, pos };
    });
  }

  /** a mesh with room for `n` copies: itself, or one like it in its place */
  private room(m: THREE.InstancedMesh, n: number) {
    if (m.instanceMatrix.count >= n) return m;
    const g = new THREE.InstancedMesh(m.geometry, m.material, Math.max(n, Math.ceil(m.instanceMatrix.count * 1.5)));
    g.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.frustumCulled = m.frustumCulled; g.count = 0; g.castShadow = m.castShadow; g.receiveShadow = m.receiveShadow;
    g.customDepthMaterial = m.customDepthMaterial; g.renderOrder = m.renderOrder;
    this.group.add(g); this.group.remove(m); m.dispose();
    return g;
  }

  /** more trees, laid out as the first (a tile of the map built after the start, src/city/mapTiles.ts) */
  add(trees: Float32Array, streetTrees: number) {
    if (!trees.length) return;
    const placed = this.place(trees, streetTrees), cat = (a: Float32Array, b: Float32Array) => { const c = new Float32Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };
    placed.forEach(({ mats, pos }, k) => {
      if (!pos.length) return;
      this.mats[k] = cat(this.mats[k], mats); this.pos[k] = cat(this.pos[k], pos);
      const n = this.pos[k].length / 2;
      this.meshes[k] = this.meshes[k].map((m) => this.room(m, n));
      const f = this.grownF[k];
      if (this.grownMats[k] && f !== undefined) {
        const out = new Float32Array(mats.length);
        for (let j = 0; j < mats.length; j += 16) { for (let c = 0; c < 12; c++) out[j + c] = mats[j + c] * (c % 4 === 3 ? 1 : f); for (let c = 12; c < 16; c++) out[j + c] = mats[j + c]; }
        this.grownMats[k] = cat(this.grownMats[k]!, out);
        const g = this.grown?.[k];
        if (g) for (const parts of g) parts.forEach((im, q) => { parts[q] = this.room(im, n); });
      }
      const far = this.far[k];
      if (far) this.far[k] = this.room(far, n);
    });
    this.lastR = -1;
  }

  /** each kind's scale for its grown tree */
  private grownF: number[] = [];

  // (?v=next) the grown trees (planeTrees.ts) for the planes and limes near the camera: per kind (null where
  // none was grown), per level of detail, wood and leaves; and each kind's matrices at the grown tree's scale
  private grown: (THREE.InstancedMesh[][] | null)[] | null = null;
  private grownMats: (Float32Array | null)[] = [];
  private grownR: [number, number, number] = [45, 130, 320];
  /** (the look work, ?lw=trees) beyond the grown trees' meshes, their own impostors in place of the leaf cards: one a kind */
  private far: (THREE.InstancedMesh | null)[] = [];
  private cardMat: THREE.Material;
  /** (with a view) the hand-over bands of the grown trees' near and mid copies and of the cards beyond them: as the
   *  rows' (planeTrees.ts withFade), at the parks' own distances */
  private bands: { value: THREE.Vector4 }[] | null = null;

  /**
   * Draws the mapped and park planes and limes with the trees grown in Blender within `lodDistances[2]` of the
   * view (the young plane, and a full-grown one brought to the same height; the two limes). Poplars, ornamental
   * trees and pines keep their leaf cards. Only for the card-tree kinds (?v=next).
   */
  usePlaneTrees(pt: PlaneTrees) {
    if (this.kinds.length < 4) return;
    const young = pt.byName.get('plane_young'), big = pt.byName.get('plane_free_b');
    // kinds are species x 2 variants: plane 0/1, lime 2/3
    const pick: [TreeVariant | undefined, number][] = [
      [young, 1],
      [big, young && big ? young.height / big.height : 0.65],
      [pt.byName.get('lime_a'), 1],
      [pt.byName.get('lime_b'), 1],
    ];
    this.grownR = pt.lodDistances;
    const OFF = () => ({ value: new THREE.Vector4(-1e9, 1e9, 1, 1) });
    this.bands = CULL.lod ? [OFF(), OFF(), OFF()] : null;
    const fade = this.bands ? pt.fade.on(this.bands) : null;
    // (the cards that take over from a grown tree fade in on the third band: a copy of the cards' material, its
    // compile hook and key with it, so the other cards are untouched)
    let cardFade: THREE.Material | null = null;
    if (this.bands) {
      const src = this.cardMat, c = src.clone();
      c.onBeforeCompile = src.onBeforeCompile; c.customProgramCacheKey = src.customProgramCacheKey;
      cardFade = withFade(c, this.bands[2]);
    }
    this.grown = this.kinds.map((_, k) => {
      const [v, f] = pick[k] ?? [undefined, 1];
      this.grownF[k] = f;
      if (!v) { this.grownMats.push(null); return null; }
      // the instance matrices with the grown tree's own scale folded in
      const src = this.mats[k], out = new Float32Array(src.length);
      for (let j = 0; j < src.length; j += 16) {
        for (let c = 0; c < 12; c++) out[j + c] = src[j + c] * (c % 4 === 3 ? 1 : f);
        out[j + 12] = src[j + 12]; out[j + 13] = src[j + 13]; out[j + 14] = src[j + 14]; out[j + 15] = src[j + 15];
      }
      this.grownMats.push(out);
      const M = pt.materials[v.species], n = Math.max(1, src.length / 16);
      if (cardFade) { this.meshes[k][1].material = cardFade; this.meshes[k][2].material = cardFade; }
      return [0, 1, 2].map((lod) => {
        const L = v.lods[lod], parts: THREE.InstancedMesh[] = [];
        const F = fade ? fade[v.species][lod] : M;
        for (const [g, m, depth] of [[L?.wood, F.bark, M.barkDepth], [L?.leaf, F.leaf, M.leafDepth]] as const) {
          if (!g) continue;
          const im = new THREE.InstancedMesh(g, m, n);
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          im.frustumCulled = false;
          im.count = 0;
          im.castShadow = lod < 2; im.receiveShadow = true;
          im.customDepthMaterial = depth;
          this.group.add(im);
          parts.push(im);
        }
        return parts;
      });
    });
    // (the look work, ?lw=trees) Past 130 m a park's planes and limes were the older leaf cards: a dark tuft on a
    // stick, a third of the crown's width, so a park from a roof read as scrub. They are now the grown trees' own
    // impostors (the eight sides and the top baked from the same models), which keep the crown's size, its colour
    // and its light, and lay its shadow.
    const imp = pt.impostor;
    this.far = this.kinds.map((_, k) => {
      const v = pick[k]?.[0];
      if (!LOOK.trees || !imp || !v?.impostor || !this.grownMats[k]) return null;
      let mat = imp.material(v);
      if (this.bands) { mat = withFade(imp.fresh(v), this.bands[2]); }
      const im = new THREE.InstancedMesh(imp.geometry, mat, Math.max(1, this.mats[k].length / 16));
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; im.count = 0; im.castShadow = true; im.receiveShadow = true;
      im.customDepthMaterial = imp.depth(v);
      this.group.add(im);
      return im;
    });
    this.lastR = -1;
  }

  /** every tree as drawn, per kind (species x variant): its instance matrices, read-only (the placement audit) */
  get instanceSets(): readonly { kind: number; mats: Float32Array }[] { return this.mats.map((mats, kind) => ({ kind, mats })); }

  /** (?v=next) trees out of sight are not drawn, unless their shadow is in sight */
  view: View | null = null;
  private lastV = -1;

  /** Re-partition when the camera target has moved enough. `eye`: the camera (with a view, the grown trees' detail
   *  goes by the distance from the eye and hands over by a dithered cross-fade, as the rows' does) */
  update(x: number, z: number, cameraDistance: number, eye?: THREE.Vector3) {
    const cityView = cameraDistance > 900;
    const near = cityView ? 0 : this.nearR, mid = cityView ? 260 : this.midR;
    // close views see a few hundred metres at most (then fog): trees beyond that aren't drawn at all
    const far = cityView ? Infinity : Math.max(this.cull, cameraDistance * 7);
    // (the camera distance moves the grown trees' detail too: re-partition when it changes by 10 m)
    const key = near + (cityView ? 0.5 : 0) + far * 1e-6 + (this.grown ? Math.round(cameraDistance / 10) * 1e-9 : 0);
    // (the grown trees switch detail within tens of metres: re-partition more often)
    const view = cityView ? null : this.view;
    if (Math.hypot(x - this.lastX, z - this.lastZ) < (this.grown && !cityView ? 6 : 25) && key === this.lastR && (!view || view.version === this.lastV || !view.due(1, this.lastV))) return;
    this.lastX = x; this.lastZ = z; this.lastR = key; this.lastV = view ? view.version : -1;
    const n2 = near * near, m2 = mid * mid, f2 = far * far;
    const g2 = this.grownR.map((r) => r * r);
    // (distances are taken from the view's centre: the camera stands this much further off, so a tree under a
    // high camera never gets the near model)
    const lift = (cameraDistance * 0.85) ** 2;
    // hand-overs (as the rows'): within a few metres of a switch a grown tree is on both lists and each level's
    // material keeps its share of the pixels. The lists are redone every 6 m, so a tree joins a list that much sooner.
    const fading = !!(eye && view && this.bands && this.grown && !CULL.proof);
    const TD = [this.grownR[0], this.grownR[1]], WD = [3, 8], STEP = 6;
    const lo2 = [0, (TD[0] - WD[0] - STEP) ** 2, (TD[1] - WD[1] - STEP) ** 2], hi2 = [(TD[0] + WD[0] + STEP) ** 2, (TD[1] + WD[1] + STEP) ** 2];
    if (this.bands) {
      const B = this.bands;
      if (fading) { B[0].value.set(-1e9, TD[0], 1, WD[0]); B[1].value.set(TD[0], TD[1], WD[0], WD[1]); B[2].value.set(TD[1], 1e9, WD[1], 1); }
      else for (const b of B) b.value.set(-1e9, 1e9, 1, 1);
    }
    const ex = eye?.x ?? 0, ey2 = (eye?.y ?? 0) ** 2, ez = eye?.z ?? 0;
    for (let k = 0; k < this.kinds.length; k++) {
      const mats = this.mats[k], pos = this.pos[k];
      const arrs = this.meshes[k].map((m) => m.instanceMatrix.array as Float32Array);
      const counts = [0, 0, 0], gc = [0, 0, 0];
      const gk = !cityView && this.grown ? this.grown[k] : null, gm = this.grownMats[k];
      const fm = this.far[k] ?? null, fa = fm && gm ? (fm.instanceMatrix.array as Float32Array) : null;
      let fc = 0;
      for (let j = 0; j < pos.length / 2; j++) {
        const dx = pos[j * 2] - x, dz = pos[j * 2 + 1] - z, d2 = dx * dx + dz * dz;
        if (d2 > f2) continue;
        // (kept while it or its shadow is in sight, and round the car for the reflection probe; shadows reach 430 m at most)
        if (view && d2 > 45 * 45 && !view.sees(pos[j * 2], pos[j * 2 + 1], 9, 30) && (d2 > 430 * 430 || !view.shadowSeen(pos[j * 2], pos[j * 2 + 1], 9, 30))) continue;
        // (the parks' and streets' single trees: the grown near and mid models only; the cards beyond)
        if (gk && gm && fading) {
          const dd = (pos[j * 2] - ex) ** 2 + (pos[j * 2 + 1] - ez) ** 2 + ey2;
          for (let l = 0; l < 2; l++) if (dd >= lo2[l] && dd < hi2[l]) {
            for (const im of gk[l]) copy16(im.instanceMatrix.array as Float32Array, gc[l] * 16, gm, j * 16);
            gc[l]++;
          }
          if (dd < lo2[2]) continue;
        } else if (gk && gm && (CULL.proof || d2 + lift < g2[1])) {
          const lod = CULL.proof || d2 + lift < g2[0] ? 0 : 1;
          for (const im of gk[lod]) copy16(im.instanceMatrix.array as Float32Array, gc[lod] * 16, gm, j * 16);
          gc[lod]++;
          continue;
        }
        // (beyond the grown trees, their impostors)
        if (fa && gm) { copy16(fa, fc * 16, gm, j * 16); fc++; continue; }
        // (or the cards' mid and far copies only)
        const lod = CULL.proof ? 1 : d2 < n2 && !gk ? 0 : d2 < m2 ? 1 : 2;
        copy16(arrs[lod], counts[lod] * 16, mats, j * 16);
        counts[lod]++;
      }
      this.meshes[k].forEach((m, lod) => { m.count = counts[lod]; uploadInstances(m, m.count, false); });
      if (fm) { fm.count = fc; uploadInstances(fm, fc, false); }
      const all = this.grown?.[k];
      if (all) all.forEach((parts, lod) => { for (const im of parts) { im.count = gk ? gc[lod] : 0; uploadInstances(im, im.count, false); } });
    }
  }
}
