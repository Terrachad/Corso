// Draws the trams (src/sim/trams.ts): each of the five modules of public/models/tram.glb (tools/blender/tram.py)
// is placed on its own pose along the track, so the tram bends through curves.
import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TRAM_MODULES, type Tram, type Trams } from '../sim/trams';
import type { View } from './cull';
import { NEXT } from '../flags';
import { lift } from '../city/lift';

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

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** from heading a to heading b the short way round, a share t of the way */
const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};
/** a module that moved further than this in one step (m), or turned further (radians), was put there, not driven
 *  there: a tram that appeared, or turned round where it stood. It is drawn where it is, not swept across */
const JUMP = 6, TURN = 1.2;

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
  private slope = { x: 0, z: 0 };
  private qp = new THREE.Quaternion();
  private side = new THREE.Vector3(0, 0, 1);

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

  /** where each tram's modules stood before the simulation's last step (x, y, heading per module): kept by `keep` */
  private before = new Map<Tram, Float64Array>();
  /** the poses drawn last frame, by tram (its front body's id): per module x, z (the map's y), heading */
  readonly drawn: { id: number; mods: number[][] }[] = [];

  /** Called before each step of the simulation: where each tram's modules stand now, to draw them from. The view keeps
   *  its own copy; the simulation's trams are only read. */
  keep(trams: Trams | null) {
    if (!trams) { this.before.clear(); return; }
    for (const t of trams.trams) {
      if (!t.active) { this.before.delete(t); continue; }
      let b = this.before.get(t);
      if (!b) this.before.set(t, (b = new Float64Array(TRAM_MODULES.length * 3)));
      t.modules.forEach((p, i) => { b![i * 3] = p.x; b![i * 3 + 1] = p.y; b![i * 3 + 2] = p.h; });
    }
  }

  /**
   * Draws the trams. `alpha`: how far the frame lies between the simulation's last two steps (0 the one before, 1 the
   * last), as the cars are drawn: each module between where it stood before the step (`keep`) and where the step left
   * it, its heading the short way round. Drawn as the last step left them, the trams moved in steps of a thirtieth of a
   * second, five or six frames each on a 165 Hz screen: they juddered (the owner's frame of 2026-12-17).
   */
  update(trams: Trams | null, alpha = 1) {
    if (!this.modules.length) return;
    let n = 0;
    const a = Math.max(0, Math.min(1, alpha));
    if (trams) for (const t of trams.trams) {
      if (!t.active || n >= this.capacity) continue;
      if (this.view) {
        // (five modules in a row: a column round the middle one that holds them all)
        const c = t.modules[2] ?? t.modules[0];
        const top = 3.7 + (c ? lift.under(c.x, c.y) : 0);
        if (c && !this.view.sees(c.x, c.y, 19, top) && !this.view.shadowSeen(c.x, c.y, 19, top)) continue;
      }
      // (from where it stood before the step, unless it was put where it is)
      let b = this.before.get(t) ?? null;
      if (b && (Math.hypot(t.modules[0].x - b[0], t.modules[0].y - b[1]) > JUMP || Math.abs(lerpAngle(b[2], t.modules[0].h, 1) - b[2]) > TURN)) b = null;
      const d = this.drawn[n] ?? (this.drawn[n] = { id: 0, mods: TRAM_MODULES.map(() => [0, 0, 0, 0]) });
      d.id = t.bodies[0].id;
      t.modules.forEach((pose, i) => {
        const x = b ? lerp(b[i * 3], pose.x, a) : pose.x, y = b ? lerp(b[i * 3 + 1], pose.y, a) : pose.y, h = b ? lerpAngle(b[i * 3 + 2], pose.h, a) : pose.h;
        // (on the ground where it is, pitched with it along its heading: src/city/lift.ts)
        const gy = lift.under(x, y);
        this.q.setFromAxisAngle(this.up, -h);
        if (lift.any) { lift.ground.slope(x, y, this.slope); this.q.multiply(this.qp.setFromAxisAngle(this.side, Math.atan(this.slope.x * Math.cos(h) + this.slope.z * Math.sin(h)))); }
        this.m.compose(this.p.set(x, gy, y), this.q, this.one);
        for (const part of this.modules[i]) part.mesh.setMatrixAt(n, this.tmp.multiplyMatrices(this.m, part.local));
        const o = d.mods[i]; o[0] = x; o[1] = y; o[2] = gy; o[3] = h;
      });
      n++;
    }
    this.drawn.length = n;
    for (const parts of this.modules) for (const part of parts) { part.mesh.count = n; uploadInstances(part.mesh, n, false); }
  }
}
