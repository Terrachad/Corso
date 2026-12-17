// Bins, bollards and signs the car you drive knocks over (src/sim/handling.ts DriveEvents.knocks): the copy the street
// kit drew standing is flung the way the car met it, tips, tumbles if it flew, bounces and comes to lie on its side,
// and stays there. It is the kit's own copy moved (the culler's matrix), so it looks as it did standing. Effects only:
// the physics let it go when it was hit. The simulation's ground is x, y; the scene's x, z with y up.
import * as THREE from 'three';
import type { InstanceCuller } from './instanceCuller';
import type { PostSource } from './drivePostsFrom';

interface Fall {
  src: PostSource; p: THREE.Vector3; v: THREE.Vector3; q0: THREE.Quaternion; s: THREE.Vector3;
  /** the tip's axis (level, across the throw), how far tipped (rad) and how fast; its spin about itself */
  axis: THREE.Vector3; th: number; w: number; yaw: number; wy: number;
  floor: number;
}

const MAX = 48, G = 9.81, HALF = Math.PI / 2;

export class KnockedProps {
  private falls: Fall[] = [];
  private down = new Set<number>();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private qt = new THREE.Quaternion(); private qy = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private culler: InstanceCuller, private sources: Map<number, PostSource>) {}

  /** a post knocked over: flung at (vx, vy) on the ground (m/s), the body having gone into it at `speed`, the car moving
   *  at (cvx, cvy) */
  knock(id: number, vx: number, vy: number, speed: number, cvx: number, cvy: number) {
    const src = this.sources.get(id), b = src && this.culler.all(src.mesh);
    if (!src || !b || this.down.has(id)) return;
    this.down.add(id);
    const p = new THREE.Vector3(), q0 = new THREE.Quaternion(), s = new THREE.Vector3();
    this.m.fromArray(b.mats, src.index * 16).decompose(p, q0, s);
    const r = () => Math.random() - 0.5;
    const v = new THREE.Vector3(vx + cvx * 0.3 + r() * 1.5, Math.min(4.5, 0.4 + speed * 0.16) * (0.6 + Math.random() * 0.8), vy + cvy * 0.3 + r() * 1.5);
    const flat = Math.hypot(v.x, v.z) || 1;
    // (tipping toward the throw: about up x the throw's way)
    const axis = new THREE.Vector3(v.z / flat, 0, -v.x / flat);
    const w = Math.min(src.h > 1.5 ? 9 : 16, (speed * 1.1) / Math.max(0.6, src.h * 0.6) + 1.5);
    if (this.falls.length >= MAX) this.falls.shift();
    this.falls.push({ src, p, v, q0, s, axis, th: 0.02, w, yaw: 0, wy: r() * 10, floor: p.y });
  }

  update(dt: number) {
    if (!(dt > 0) || !this.falls.length) return;
    dt = Math.min(dt, 0.05);
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i], h = f.src.h, r = f.src.r, short = h <= 1.5;
      f.v.y -= G * dt;
      f.p.addScaledVector(f.v, dt);
      // on the ground a tall one falls over as a stick about its foot does, and a short one rolls onto its nearer side;
      // in the air either turns on freely (a tall one never past its side: it lands on it)
      const floorY = f.floor + r * Math.abs(Math.sin(f.th));
      const onGround = f.p.y <= floorY + 0.005;
      if (onGround && short) {
        const lie = HALF + Math.round((f.th - HALF) / Math.PI) * Math.PI;
        f.w += (lie - f.th) * 60 * dt; f.w *= Math.exp(-dt * 8);
        if (Math.abs(lie - f.th) < 0.01 && Math.abs(f.w) < 0.3) { f.th = lie; f.w = 0; }
      } else if (onGround) f.w += ((3 * G) / (2 * h)) * Math.sin(f.th) * dt;
      f.th += f.w * dt; f.yaw += f.wy * dt;
      if (!short && f.th >= HALF) { f.th = HALF; f.w = f.w > 1.2 ? -f.w * 0.22 : 0; }
      if (f.p.y < floorY) {
        f.p.y = floorY;
        if (f.v.y < 0) f.v.y = f.v.y < -1 ? -f.v.y * 0.28 : 0;
        const k = Math.exp(-dt * 5); f.v.x *= k; f.v.z *= k; f.wy *= k;
      }
      const still = onGround && Math.abs(f.v.y) < 0.05 && Math.hypot(f.v.x, f.v.z) < 0.15 && f.w === 0;
      this.qt.setFromAxisAngle(f.axis, f.th);
      this.qy.setFromAxisAngle(this.up, f.yaw);
      this.q.copy(this.qt).multiply(this.qy).multiply(f.q0);
      this.m.compose(f.p, this.q, f.s);
      this.culler.setMatrix(f.src.mesh, f.src.index, this.m.elements);
      if (still) this.falls.splice(i, 1);
    }
  }
}
