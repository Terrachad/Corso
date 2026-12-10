// Draws the trams (src/sim/trams.ts): each of the five modules of public/models/tram.glb (tools/blender/tram.py)
// is placed on its own pose along the track, so the tram bends through curves.
import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Trams } from '../sim/trams';
import type { View } from './cull';
import { NEXT } from '../flags';

/**
 * (?v=next) Milan's livery on the model's own: the source is painted for Kaohsiung, white with orange chevrons.
 * Its white paint and the chevrons are laid in ATM's yellow; the shading and grime in the picture stay (the white's
 * brightness carries them), the black window band, greys, glass and signs are left as they are. The yellow is
 * 237, 181, 27 (linear 0.84, 0.46, 0.012): review/md4-tram-side.jpg, md4-tram-front.jpg.
 */
function milanLivery(m: THREE.Material) {
  if (!NEXT || !/^caf_urbos_100_(singledoor_)?exterior/.test(m.name)) return;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float hi = max(c.r, max(c.g, c.b)), sat = (hi - min(c.r, min(c.g, c.b))) / max(hi, 1e-4);
          // white paint: light, grey to blue-grey (the source's white is a cool 200/216/232), not the mid-grey roof;
          // the chevrons: saturated orange (green a fifth of red or more: red lamps and signs are not)
          float white = smoothstep(0.45, 0.58, l) * (1.0 - smoothstep(0.3, 0.4, sat));
          float orange = smoothstep(0.55, 0.75, sat) * smoothstep(0.08, 0.14, c.g / max(c.r, 1e-4)) * (1.0 - smoothstep(0.3, 0.5, c.b / max(c.r, 1e-4)));
          vec3 paint = vec3(0.84, 0.46, 0.012) * mix(1.0, clamp(l / 0.68, 0.0, 1.2), white);
          diffuseColor.rgb = mix(c, paint, max(white, orange));
        }`);
  };
  m.customProgramCacheKey = () => 'tram-livery-v1';
}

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
          for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) milanLivery(mat);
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
