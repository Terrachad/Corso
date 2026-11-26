// Imported car models come as dozens of small parts (badges, trims, lights, cables), each its own draw call,
// and each drawn again for the shadow map. Parts that share a material are merged here into one geometry, their
// transforms baked in, so a car costs a draw per material instead of a draw per part.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Piece { geometry: THREE.BufferGeometry; material: THREE.Material; matrix: THREE.Matrix4 }

const KEEP = ['position', 'normal', 'uv', 'uv1', 'color'];

/** a plain float copy (merging needs every part's attributes in the same layout) */
function toFloat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const n = a.count, s = a.itemSize, arr = new Float32Array(n * s);
  for (let i = 0; i < n; i++) {
    arr[i * s] = a.getX(i);
    if (s > 1) arr[i * s + 1] = a.getY(i);
    if (s > 2) arr[i * s + 2] = a.getZ(i);
    if (s > 3) arr[i * s + 3] = a.getW(i);
  }
  return new THREE.BufferAttribute(arr, s);
}

function filled(n: number, s: number, v: number) { return new THREE.BufferAttribute(new Float32Array(n * s).fill(v), s); }

/** Merges the pieces that share a material (by `key`, default the material itself); one result per material. */
export function mergeByMaterial(pieces: Piece[], key: (m: THREE.Material) => string = (m) => m.uuid) {
  const groups = new Map<string, Piece[]>();
  for (const p of pieces) {
    const k = key(p.material);
    let list = groups.get(k);
    if (!list) groups.set(k, (list = []));
    list.push(p);
  }
  const out: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  for (const list of groups.values()) {
    const names = KEEP.filter((nm) => list.some((p) => p.geometry.getAttribute(nm)));
    const sizes = new Map(names.map((nm) => [nm, list.find((p) => p.geometry.getAttribute(nm))!.geometry.getAttribute(nm).itemSize]));
    let geos = list.map((p) => {
      const src = p.geometry, g = new THREE.BufferGeometry(), n = src.getAttribute('position').count;
      for (const nm of names) {
        const a = src.getAttribute(nm);
        // a part missing an attribute the others have: neutral values (no texture offset, white, up)
        g.setAttribute(nm, a ? toFloat(a) : filled(n, sizes.get(nm)!, nm === 'color' ? 1 : nm === 'normal' ? 0 : 0));
        if (!a && nm === 'normal') { const na = g.getAttribute('normal') as THREE.BufferAttribute; for (let i = 0; i < n; i++) na.setY(i, 1); }
      }
      if (src.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(src.index.array), 1));
      g.applyMatrix4(p.matrix);
      // a mirrored part (negative scale: a left wheel made from a right one) baked in turns its triangles inside out:
      // put the winding back, or the renderer shows the inside faces (hollow-looking tyres)
      if (p.matrix.determinant() < 0) {
        if (g.index) {
          const ix = g.index.array as Uint32Array;
          for (let t = 0; t + 2 < ix.length; t += 3) { const k = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = k; }
        } else {
          for (const nm of Object.keys(g.attributes)) {
            const a = g.getAttribute(nm) as THREE.BufferAttribute, s = a.itemSize, arr = a.array as Float32Array;
            for (let v = 0; v + 2 < a.count; v += 3) for (let c = 0; c < s; c++) { const k = arr[(v + 1) * s + c]; arr[(v + 1) * s + c] = arr[(v + 2) * s + c]; arr[(v + 2) * s + c] = k; }
          }
        }
      }
      return g;
    });
    if (geos.some((g) => g.index) && geos.some((g) => !g.index)) geos = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (merged) { merged.computeBoundingSphere(); out.push({ geometry: merged, material: list[0].material }); }
    else for (let i = 0; i < geos.length; i++) out.push({ geometry: geos[i], material: list[i].material });
  }
  return out;
}

/**
 * Replaces every mesh under `node` (single-material ones) by merged meshes, one per material, as direct children
 * of `node`. The node keeps its own transform, so wheels still turn on their axles.
 */
export function mergeNode(node: THREE.Object3D) {
  node.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const pieces: Piece[] = [];
  const drop: THREE.Mesh[] = [];
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o === node || Array.isArray(m.material)) return;
    pieces.push({ geometry: m.geometry, material: m.material as THREE.Material, matrix: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) });
    drop.push(m);
  });
  if (pieces.length < 2) return;
  for (const m of drop) m.removeFromParent();
  // empty groups left behind cost nothing to draw, but keep the tree tidy
  for (const r of mergeByMaterial(pieces)) {
    const mesh = new THREE.Mesh(r.geometry, r.material);
    mesh.name = `${node.name}:${r.material.name}`;
    node.add(mesh);
  }
}
