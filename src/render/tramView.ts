// Draws the trams (src/sim/trams.ts): each of the five modules of public/models/tram.glb (tools/blender/tram.py)
// is placed on its own pose along the track, so the tram bends through curves.
import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Trams } from '../sim/trams';
import type { View } from './cull';

export class TramView {
  readonly group = new THREE.Group();
  private modules: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[][] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private tmp = new THREE.Matrix4();

  constructor(private capacity: number) { this.group.name = 'trams'; }

  async load(url: string) {
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    for (let i = 0; i < 5; i++) {
      const node = gltf.scene.getObjectByName(`module_${i}`);
      const parts: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] = [];
      if (node) {
        const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
        node.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, this.capacity);
          // only the big parts cast shadows (fittings add draw calls, not visible shadow)
          if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
          im.castShadow = mesh.geometry.boundingSphere!.radius > 1.5; im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          this.group.add(im);
          parts.push({ mesh: im, local: new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld) });
        });
      }
      this.modules.push(parts);
    }
  }

  /** (?v=next) what is in sight: a tram out of sight, its shadow too, is not drawn */
  view: View | null = null;

  update(trams: Trams | null) {
    if (!this.modules.length) return;
    let n = 0;
    if (trams) for (const t of trams.trams) {
      if (!t.active || n >= this.capacity) continue;
      if (this.view) {
        // (five modules in a row: a column round the middle one that holds them all)
        const c = t.modules[2] ?? t.modules[0];
        if (c && !this.view.sees(c.x, c.y, 19, 3.7) && !this.view.shadowSeen(c.x, c.y, 19, 3.7)) continue;
      }
      t.modules.forEach((pose, i) => {
        this.q.setFromAxisAngle(this.up, -pose.h);
        this.m.compose(this.p.set(pose.x, 0, pose.y), this.q, this.one);
        for (const part of this.modules[i]) part.mesh.setMatrixAt(n, this.tmp.multiplyMatrices(this.m, part.local));
      });
      n++;
    }
    for (const parts of this.modules) for (const part of parts) { part.mesh.count = n; uploadInstances(part.mesh, n, false); }
  }
}
