// Skid marks for the car you drive: where a tyre slides (past its grip's peak, moving), a dark stripe of rubber is laid
// on the ground under it, segment by segment. One instanced draw; the oldest marks are laid over first (a ring).
import * as THREE from 'three';
import type { Car } from '../sim/carPhysics';
import { lift } from '../city/lift';

const N = 3000;

export class SkidMarks {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  /** where each wheel last laid a mark (NaN: not sliding then) */
  private last = Array.from({ length: 4 }, () => ({ x: NaN, y: NaN, z: 0 }));
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0x0c0b0a, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    mat.name = 'skid-marks';
    this.mesh = new THREE.InstancedMesh(g, mat, N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = -3;
    this.mesh.name = 'skid-marks';
  }

  /** Each frame in Drive: a segment for every sliding tyre since its last mark. */
  update(car: Car) {
    car.wheels.forEach((w, i) => {
      const L = this.last[i];
      const sliding = w.contact && w.load > 300 && w.slip > 1.15 && Math.hypot(w.vx, w.vy) + Math.abs(w.w * w.r - w.vx) > 1.5;
      if (!sliding) { L.x = NaN; return; }
      // (the simulation's ground x, y is the scene's x, z)
      if (Number.isNaN(L.x)) { L.x = w.cx; L.y = w.cy; L.z = w.cz; return; }
      const dx = w.cx - L.x, dy = w.cy - L.y, len = Math.hypot(dx, dy);
      if (len < 0.25) return;
      const mx = (w.cx + L.x) / 2, mz = (w.cy + L.y) / 2, my = (w.cz + L.z) / 2;
      this.p.set(mx, my + 0.012 + lift.at(mx, my, mz), mz);
      this.q.setFromAxisAngle(this.up, -Math.atan2(dy, dx));
      this.s.set(len + 0.04, 1, 0.19 * Math.min(1, 0.5 + 0.25 * w.slip));
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(this.next, this.m);
      this.next = (this.next + 1) % N;
      this.mesh.count = Math.max(this.mesh.count, this.next === 0 ? N : this.next);
      this.mesh.instanceMatrix.needsUpdate = true;
      L.x = w.cx; L.y = w.cy; L.z = w.cz;
    });
  }

  clear() { this.mesh.count = 0; this.next = 0; for (const L of this.last) L.x = NaN; }
}
