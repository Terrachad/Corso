import * as THREE from 'three';
import type { CameraClear } from './cameraClear';

/** the least the Drive camera's lens takes in across, in a window taller than wide (degrees) */
const PORTRAIT_H = 40;
/** how far up an upright window's picture is moved, as a share of its height: the car above the touch pad's keys
 *  and the speed under them, in the clear band below the menu, the road ahead above it */
const UPRIGHT_LIFT = 0.17;
/** a focus the camera can follow: numbers, within a hundred kilometres of the map's middle */
const sound = (x: number, z: number, h: number) => Number.isFinite(x + z + h) && Math.abs(x) < 1e5 && Math.abs(z) < 1e5;
/** the greatest distance a view may stand off (m): from further the whole map and its end would be in one frame */
const MAX_DIST = 3000;

/**
 * One camera, three behaviours that blend into each other:
 *  - follow: trails behind the focused car, settles behind its heading
 *  - orbit: you drag around the car; it keeps following
 *  - free: you pan away (map exploration); "follow" brings it back
 * Everything is critically damped toward targets, so no motion snaps.
 */
export class CameraRig {
  readonly target = new THREE.Vector3();
  private goalTarget = new THREE.Vector3();
  azimuth = 0;          // radians, 0 = looking toward +x
  polar = 1.05;         // from vertical
  distance = 30;
  private goalAz = 0;
  private goalPolar = 1.05;
  private goalDist = 30;
  following = true;
  /** overall responsiveness; lowered for the slow opening shot */
  ease = 6;
  /** metres added to the height the camera aims at (a low follow view lifts its gaze to show the street ahead) */
  lift = 0;
  /** metres the whole rig stands above the ground: the road's height under the followed car (a deck), or a view's */
  raise = 0;
  /** the far plane this rig keeps, where the held city ends (m). The stage pushes the camera's own far plane out to
   *  the far city's 40 km for the drawing alone, so the city's culling takes this one */
  farPlane = 2500;
  /** seconds since the user last rotated; auto-align resumes after a pause */
  private userIdle = 99;
  private drag: { id: number; x: number; y: number; button: number; moved: number } | null = null;
  private pinch: { d: number; dist: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  onClickGround?: (x: number, z: number) => void;
  onDetach?: () => void;
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  bounds = { minX: -2500, maxX: 2500, minZ: -2500, maxZ: 2500 };
  /** the city's walls, which the following camera keeps out of (src/render/cameraClear.ts) */
  clear: CameraClear | null = null;
  /** what the drive camera must stand over at (x, z): a bus shelter's roof (m), 0 where nothing is (src/main.ts) */
  propTop: ((x: number, z: number) => number) | null = null;
  /** how far it stands risen over one now, and how fast it rises (m, m/s) */
  private overProp = 0; private overPropV = 0;
  /** where the walls have moved the camera from where the rig would have it, eased */
  private clearOff = new THREE.Vector3();
  private clearVel = new THREE.Vector3();
  private clearAsk = new THREE.Vector3();
  private clearCar = new THREE.Vector3();
  /**
   * Drive: the camera of a driving game. It rides right behind the car (no lag in where it is), turns after it with
   * a little lag on the yaw, stands a little further back and widens its lens a little as the speed grows, and is
   * never swimmy. A drag still swings it round the car; it comes back behind a moment after.
   */
  chase = false;
  private chaseVel = 0;
  private chaseSpeed = 0;
  private lens = 0;

  constructor(readonly camera: THREE.PerspectiveCamera, readonly el: HTMLElement) {
    el.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    el.addEventListener('wheel', this.wheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Smoothly frames a distance/tilt (used by the view buttons). */
  frame(distance: number, polar = this.goalPolar) { this.goalDist = distance; this.goalPolar = polar; }

  /** Turn to face north (-z), as a map would. */
  northUp() { this.goalAz = -Math.PI / 2; this.userIdle = 0; }
  setAzimuth(a: number) { this.goalAz = this.azimuth = a; this.userIdle = 0; }

  panTo(x: number, z: number) { this.goalTarget.set(x, 0, z); }

  jumpTo(x: number, z: number) { this.target.set(x, 0, z); this.goalTarget.set(x, 0, z); this.clearOff.set(0, 0, 0); this.clearVel.set(0, 0, 0); }

  follow() { this.following = true; this.userIdle = 99; }

  get zoomedOut() { return this.goalDist > 600; }

  groundAt(cx: number, cy: number): THREE.Vector3 | null {
    const r = this.el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    return this.ray.ray.intersectPlane(this.plane, this.hit);
  }

  private down = (e: PointerEvent) => {
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: this.goalDist };
      this.drag = null;
      return;
    }
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, moved: 0 };
  };

  private move = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.goalDist = THREE.MathUtils.clamp(this.pinch.dist * (this.pinch.d / Math.max(d, 1)), 9, MAX_DIST);
      return;
    }
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    d.moved += Math.abs(dx) + Math.abs(dy);
    if (d.moved < 4) return;
    const pan = d.button === 2 || e.shiftKey || (e.pointerType === 'mouse' && this.zoomedOut && d.button === 0);
    if (pan) {
      // move the ground under the cursor: scale by distance so it tracks the finger
      const k = (this.goalDist * 1.1) / this.el.clientHeight;
      const s = Math.sin(this.azimuth), c = Math.cos(this.azimuth);
      // ground-forward f = (c, s), screen-right r = (-s, c): target -= r·dx, target += f·dy
      this.goalTarget.x += (s * dx + c * dy) * k;
      this.goalTarget.z += (-c * dx + s * dy) * k;
      this.goalTarget.x = THREE.MathUtils.clamp(this.goalTarget.x, this.bounds.minX, this.bounds.maxX);
      this.goalTarget.z = THREE.MathUtils.clamp(this.goalTarget.z, this.bounds.minZ, this.bounds.maxZ);
      if (this.following) { this.following = false; this.onDetach?.(); }
    } else {
      this.goalAz += dx * 0.006;
      this.goalPolar = THREE.MathUtils.clamp(this.goalPolar - dy * 0.004, 0.18, 1.38);
      this.userIdle = 0;
    }
  };

  private up = (e: PointerEvent) => {
    const d = this.drag;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (d && d.id === e.pointerId) {
      if (d.moved < 6 && d.button === 0 && this.onClickGround) {
        const p = this.groundAt(e.clientX, e.clientY);
        if (p) this.onClickGround(p.x, p.z);
      }
      this.drag = null;
    }
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const k = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    this.goalDist = THREE.MathUtils.clamp(this.goalDist * k, 9, MAX_DIST);
  };

  /**
   * What a view from `dist` metres is held to so that it never shows where the modelled city ends: the steepest it
   * may look (radians from straight down) and how far inside the map's sides its target stays (m). Up to 1,100 m
   * it may look almost straight down, from 200 m inside and further in the steeper and higher it looks; from there to the greatest distance it leans to 0.62 and
   * stays 950 m inside, so the far side of what it sees lies among the houses round the map, in their haze.
   */
  limits(dist: number, polar = 0) {
    const t = THREE.MathUtils.smoothstep(dist, 1100, MAX_DIST);
    // (looking down, half of what a wide screen shows to either side must still be the map)
    const steep = (1 - THREE.MathUtils.smoothstep(polar, 0.45, 0.95)) * (0.55 * dist - 150);
    return { minPolar: 0.18 + 0.44 * t, margin: dist < 250 ? 0.8 * dist : Math.min(950, Math.max(steep, THREE.MathUtils.clamp(200 + (dist - 1100) * 0.83, 200, 950))) };
  }

  /** focus: the car being followed (x, z, heading, and its speed for the chase camera, m/s). */
  update(dt: number, fx: number, fz: number, heading: number, speed = 0) {
    // (time does not run backwards: with a negative step every ease below overshoots without bound)
    if (!(dt > 0)) dt = 0;
    // (a focus that is not a number, or off any map, is not followed: the view stays where it is)
    if (!sound(fx, fz, heading)) return;
    if (!Number.isFinite(speed)) speed = 0;
    this.userIdle += dt;
    // (the Drive camera's upright framing is its own: out of Drive the picture is where it always was)
    if (this.camera.view?.enabled) this.camera.clearViewOffset();
    const chase = this.chase && this.following && this.goalDist < 60;
    this.lens ||= this.camera.fov;
    this.chaseSpeed += ((chase ? Math.abs(speed) : 0) - this.chaseSpeed) * (1 - Math.exp(-dt * 2.5));
    if (chase) {
      this.goalTarget.set(fx, 0, fz);
      if (this.userIdle > 1.2) this.goalAz = heading;
    } else if (this.following) {
      this.goalTarget.set(fx, 0, fz);
      // drift behind the car when the user isn't steering the view and we're close in
      if (this.userIdle > 2.5 && this.goalDist < 320 && this.distance < 360) {
        let diff = heading - this.goalAz;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        this.goalAz += diff * Math.min(1, dt * 1.2);
      }
    }
    // (the map's end is never in the frame unveiled: the higher the view, the more it leans and the further in it
    // stays; a view dragged or zoomed past that eases back, it meets no wall)
    const lim = this.limits(this.goalDist, this.goalPolar);
    const minPolar = lim.minPolar;
    if (this.goalDist > 60) {
      const b = this.bounds, m = Math.min(lim.margin, (b.maxX - b.minX) / 2 - 1, (b.maxZ - b.minZ) / 2 - 1);
      this.goalTarget.x = THREE.MathUtils.clamp(this.goalTarget.x, b.minX + m, b.maxX - m);
      this.goalTarget.z = THREE.MathUtils.clamp(this.goalTarget.z, b.minZ + m, b.maxZ - m);
    }
    // (from high up the view may lean out as far as the horizon's haze: the ground goes on to it past the map)
    const maxPolar = this.goalDist > 900 ? 1.12 : this.goalDist > 300 ? 1.15 : 1.36;
    this.goalPolar = THREE.MathUtils.clamp(this.goalPolar, minPolar, maxPolar);

    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const k = this.ease / 6;
    // (the chase: on the car once it has come in close, so it never trails behind it)
    if (chase && this.target.distanceToSquared(this.goalTarget) < 4) this.target.copy(this.goalTarget);
    else this.target.lerp(this.goalTarget, ease((chase ? 14 : this.following ? 9 : 10) * Math.max(k, 0.6)));
    let dAz = this.goalAz - this.azimuth;
    while (dAz > Math.PI) { dAz -= 2 * Math.PI; this.goalAz -= 2 * Math.PI; }
    while (dAz < -Math.PI) { dAz += 2 * Math.PI; this.goalAz += 2 * Math.PI; }
    if (chase) {
      // (critically damped, about a fifth of a second behind the car's heading)
      const om = 6, x = om * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const change = -dAz, temp = (this.chaseVel + om * change) * dt;
      this.chaseVel = (this.chaseVel - om * temp) * e;
      this.azimuth = this.goalAz + (change + temp) * e;
    } else { this.chaseVel = 0; this.azimuth += dAz * ease(7 * k); }
    this.polar += (this.goalPolar - this.polar) * ease(6 * k);
    this.distance *= Math.pow(this.goalDist / this.distance, ease(6 * k));
    // (a little further back and a little wider with speed: 50 km/h adds a tenth and two degrees)
    const s = this.chaseSpeed, dist = this.distance * (1 + Math.min(0.4, s * 0.0075));
    const fov = this.lens + Math.min(6, s * 0.14);
    if (Math.abs(this.camera.fov - fov) > 0.02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }

    // camera sits opposite the look direction
    const sp = Math.sin(this.polar);
    const lookY = Math.min(1.2 + dist * 0.02, 6);
    this.camera.position.set(
      this.target.x - Math.cos(this.azimuth) * sp * dist,
      Math.cos(this.polar) * dist + lookY + this.raise,
      this.target.z - Math.sin(this.azimuth) * sp * dist,
    );
    // (out of the houses: a critically damped spring toward what the walls ask, so the camera's own speed never
    // jumps; in within about half a second, back out over about one)
    this.clearAsk.set(0, 0, 0);
    // (a camera on the car, following it or held at its own angle beside it as a side view is: Via Francesco Sforza's
    // side view stood inside the houses and drew their balconies in the street. Not from Evolve's 170 m or Drive's
    // 60 m, where a house by the car stands under the line of sight, nor once panned away from the car)
    const onCar = this.following || Math.hypot(this.target.x - fx, this.target.z - fz) < 2;
    if (this.clear && onCar && this.distance < 45) {
      this.clearCar.set(this.target.x, 1.2 + this.raise, this.target.z);
      this.clear.solve(this.camera.position, this.clearCar, this.clearAsk);
      this.clearAsk.sub(this.camera.position);
    }
    const inward = this.clearAsk.lengthSq() > this.clearOff.lengthSq();
    const om = 2 / (inward ? 0.28 : 0.6), x = om * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (const c of ['x', 'y', 'z'] as const) {
      const change = this.clearOff[c] - this.clearAsk[c], temp = (this.clearVel[c] + om * change) * dt;
      this.clearVel[c] = (this.clearVel[c] - om * temp) * e;
      this.clearOff[c] = this.clearAsk[c] + (change + temp) * e;
    }
    this.camera.position.add(this.clearOff);
    this.camera.lookAt(this.target.x, lookY * 0.6 + this.lift + this.raise, this.target.z);
    const far = Math.max(2500, this.distance * 3 + 2000);
    const near = Math.max(0.5, this.distance * 0.02);
    this.farPlane = far;
    if (Math.abs(this.camera.far - far) > 50 || Math.abs(this.camera.near - near) > 0.2) {
      this.camera.far = far; this.camera.near = near; this.camera.updateProjectionMatrix();
    }
  }

  // ------------------------------------------------------------------ Drive

  /**
   * Drive: the chase camera of a driving game, a path of its own. It rides on the car and looks along the way the car
   * is going blended with the way it points, so a slide shows as the car turned across the view; a little behind the
   * car's turns; further back and a little wider with speed, a kick wider as it pulls; a shake from kerbs and hits.
   * Reversing or at walking pace it looks the way the car points (a three-point turn never whips it round). A drag
   * swings it round the car; it comes back behind a moment after.
   */
  drive = false;
  /** how much of the slide the view shows (0: along the car, 1: along its path), its lag (s) and the speed's lens;
   *  `wide`: degrees more lens toward top speed (none under 60 km/h, all by 180), `ahead`: how far the gaze leads into
   *  a turn (s of the car's turning), `weight`: how far the camera carries on past a hit (m at most) */
  driveTune = { slip: 0.55, lag: 0.17, fovPerMs: 0.13, fovMax: 7, kick: 0.35, shake: 1, wide: 4, ahead: 0.35, weight: 0.7 };
  /** Drive: the car's drawn size against the full-size Outlaw: the camera's distance and height go with it */
  driveScale = 1;
  private dAzV = 0;
  private dKick = 0;
  private dShake = new THREE.Vector3();
  private dShakeV = new THREE.Vector3();
  private dRand = 1;
  /** the camera's own body: where it has carried on to past a hit and how fast (x, z), and the car's last velocity */
  private carry = new THREE.Vector2();
  private carryV = new THREE.Vector2();
  private lastV = new THREE.Vector2(NaN, NaN);
  /** the gaze led into the turn (m, across the car) */
  private lead = 0;
  /** a scrape's tremble, its phase */
  private rumble = 0;

  /** Drive: straight to behind the car where it now stands (it was set down somewhere else) */
  snapDrive(x: number, z: number, heading: number) {
    this.jumpTo(x, z); this.goalAz = this.azimuth = heading; this.dAzV = 0; this.userIdle = 9;
    this.dShake.set(0, 0, 0); this.dShakeV.set(0, 0, 0);
    this.carry.set(0, 0); this.carryV.set(0, 0); this.lastV.set(NaN, NaN); this.lead = 0;
  }

  /** `vx, vz`: the car's velocity (m/s); `ahead`: its acceleration along itself (m/s2); `bump`: a jolt (m/s);
   *  `met`: what the car met this frame (src/sim/handling.ts DriveEvents) and its yaw rate (rad/s), for the weight */
  updateDrive(dt: number, x: number, z: number, heading: number, vx: number, vz: number, reversing: boolean, ahead: number, bump: number, met?: { yawRate: number; impact: number; kerb: number; scrape: number; scrapeForce: number }) {
    if (!(dt > 0)) dt = 0;
    if (!sound(x, z, heading)) return;
    if (!Number.isFinite(vx + vz + ahead + bump)) { vx = 0; vz = 0; ahead = 0; bump = 0; }
    this.userIdle += dt;
    const T = this.driveTune, speed = Math.hypot(vx, vz);
    this.lens ||= this.camera.fov;
    this.goalTarget.set(x, 0, z);
    if (this.target.distanceToSquared(this.goalTarget) < 9) this.target.copy(this.goalTarget);
    else this.target.lerp(this.goalTarget, 1 - Math.exp(-14 * dt));
    // the camera's weight: past what driving does (3 g, and the steps' unevenness), a change of the car's speed is not followed at once; the
    // camera carries on the old way, a spring brings it back (a hit throws it toward the car and it settles in about
    // a third of a second). Driving, braking and turning hard leave it exactly where it was.
    if (dt > 0 && Number.isFinite(this.lastV.x)) {
      const dvx = vx - this.lastV.x, dvz = vz - this.lastV.y, dv = Math.hypot(dvx, dvz), free = 3 * 9.81 * dt + 0.15;
      if (dv > free) { const k = (dv - free) / dv; this.carryV.x -= dvx * k; this.carryV.y -= dvz * k; }
    }
    this.lastV.set(vx, vz);
    if (dt > 0.25) { this.carry.set(0, 0); this.carryV.set(0, 0); }
    else for (let left = dt; left > 1e-6; left -= 1 / 240) {
      const h = Math.min(1 / 240, left);
      // (about 2 Hz, a little under critical: one soft overshoot)
      this.carryV.x += (-160 * this.carry.x - 20 * this.carryV.x) * h; this.carryV.y += (-160 * this.carry.y - 20 * this.carryV.y) * h;
      this.carry.x += this.carryV.x * h; this.carry.y += this.carryV.y * h;
      const l = this.carry.length(), m = T.weight * this.driveScale;
      if (l > m) { this.carry.multiplyScalar(m / l); this.carryV.multiplyScalar(0.5); }
    }
    // the way it goes against the way it points
    let slip = Math.atan2(vz, vx) - heading;
    while (slip > Math.PI) slip -= 2 * Math.PI;
    while (slip < -Math.PI) slip += 2 * Math.PI;
    const blend = reversing ? 0 : T.slip * Math.min(1, Math.max(0, (speed - 3) / 7));
    if (this.userIdle > 1.2) this.goalAz = heading + Math.max(-1.2, Math.min(1.2, slip)) * blend;
    let dAz = this.goalAz - this.azimuth;
    while (dAz > Math.PI) { dAz -= 2 * Math.PI; this.goalAz -= 2 * Math.PI; }
    while (dAz < -Math.PI) { dAz += 2 * Math.PI; this.goalAz += 2 * Math.PI; }
    {
      // (critically damped: `lag` seconds behind)
      const om = 2 / Math.max(0.03, T.lag), xx = om * dt, e = 1 / (1 + xx + 0.48 * xx * xx + 0.235 * xx * xx * xx);
      const change = -dAz, temp = (this.dAzV + om * change) * dt;
      this.dAzV = (this.dAzV - om * temp) * e;
      this.azimuth = this.goalAz + (change + temp) * e;
    }
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    this.polar += (this.goalPolar - this.polar) * ease(6);
    this.distance *= Math.pow(this.goalDist / this.distance, ease(6));
    // the speed's distance and lens, and a kick wider as the car pulls (narrower as it brakes)
    this.chaseSpeed += (speed - this.chaseSpeed) * (1 - Math.exp(-dt * 2.5));
    this.dKick += (Math.max(-4, Math.min(6, ahead)) * T.kick - this.dKick) * (1 - Math.exp(-dt * 4));
    // (the lens widens with the speed, and toward top speed a good deal more: none of it under 60 km/h. That last part
    // stretches the street round the car, not the car: the camera comes in by as much, so the car keeps its size)
    // (a window taller than wide, an upright phone: the lens keeps at least PORTRAIT_H degrees across and the camera
    // stands back up to 30 % further, so the car takes a fifth of the width and the road ahead reads; the speed's
    // widening, up and down, shrinks with the width, as the lens is tall already. A window wider than tall is framed
    // as it always was)
    const a = this.camera.aspect, upright = a < 1 ? Math.min(1, (1 - a) / 0.54) : 0, narrow = Math.min(1, a);
    const across = a < 1 ? (2 * Math.atan(Math.tan((PORTRAIT_H * Math.PI) / 360) / a) * 180) / Math.PI : 0;
    const fast = Math.min(1, Math.max(0, (this.chaseSpeed - 16.7) / 33.3)), wide = T.wide * fast * fast * (3 - 2 * fast) * narrow;
    const lens0 = Math.max(this.lens, across) + (Math.min(T.fovMax, this.chaseSpeed * T.fovPerMs) + this.dKick) * narrow, fov = lens0 + wide;
    const keep = Math.tan((lens0 * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360);
    const s = this.chaseSpeed, dist = this.distance * this.driveScale * (1 + Math.min(0.35, s * 0.006)) * keep * (1 + 0.3 * upright);
    if (Math.abs(this.camera.fov - fov) > 0.02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    // (upright, the picture moves up: the car stands in the clear band over the touch pad's keys, not under them)
    // (in the window's own proportions: three.js takes the camera's aspect from the offset's full size)
    const liftUp = UPRIGHT_LIFT * upright, view = this.camera.view;
    if (liftUp > 0.002) {
      if (!view?.enabled || Math.abs(view.offsetY - liftUp) > 0.002 || Math.abs(view.fullWidth - a) > 1e-4) this.camera.setViewOffset(a, 1, 0, liftUp, a, 1);
    } else if (view?.enabled) this.camera.clearViewOffset();
    // a shake: each jolt kicks a damped spring in a new direction; a hit kicks it the way it was thrown, a kerb kicks
    // it up
    if (bump > 0.3) {
      this.dRand = (this.dRand * 16807) % 2147483647;
      const a = (this.dRand / 2147483647) * Math.PI * 2, k = Math.min(0.6, bump * 0.05) * T.shake;
      this.dShakeV.x += Math.cos(a) * k; this.dShakeV.y += k * 1.2; this.dShakeV.z += Math.sin(a) * k;
    }
    if (met && met.kerb > 0.5) this.dShakeV.y += Math.min(0.35, met.kerb * 0.06) * T.shake;
    // (scraping along a wall or on the body: a fine tremble while it lasts)
    if (met && met.scrape > 0.6 && met.scrapeForce > 300) {
      this.rumble += dt * 37;
      const k = Math.min(0.025, met.scrape * met.scrapeForce * 2e-7) * T.shake;
      this.dShake.x += Math.sin(this.rumble * 6.1) * k; this.dShake.y += Math.sin(this.rumble * 7.3) * k * 0.6;
    }
    // the gaze led into the turn: across the car by its turning (none going straight, none standing)
    const leadTo = reversing ? 0 : Math.max(-1.6, Math.min(1.6, (met?.yawRate ?? 0) * speed * T.ahead * 0.5)) * this.driveScale;
    this.lead += (leadTo - this.lead) * (1 - Math.exp(-dt * 3));
    // (stepped at 240 Hz whatever the frame rate: a spring this stiff stepped by a slow or stalled frame at once
    // flings the camera off; and it is let go after a quarter of a second without frames)
    if (dt > 0.25) { this.dShake.set(0, 0, 0); this.dShakeV.set(0, 0, 0); }
    else for (let left = dt; left > 1e-6; left -= 1 / 240) {
      const h = Math.min(1 / 240, left);
      for (const c of ['x', 'y', 'z'] as const) {
        this.dShakeV[c] += (-400 * this.dShake[c] - 18 * this.dShakeV[c]) * h;
        this.dShake[c] += this.dShakeV[c] * h;
      }
    }
    const sp = Math.sin(this.polar);
    const lookY = Math.min(1.2 * this.driveScale + dist * 0.02, 6);
    this.camera.position.set(
      this.target.x - Math.cos(this.azimuth) * sp * dist,
      Math.cos(this.polar) * dist + lookY + this.raise,
      this.target.z - Math.sin(this.azimuth) * sp * dist,
    );
    // out of the houses, as the follow camera keeps (the walls' own spring)
    this.clearAsk.set(0, 0, 0);
    if (this.clear && this.distance < 45) {
      this.clearCar.set(this.target.x, 1.2 * this.driveScale + this.raise, this.target.z);
      this.clear.solve(this.camera.position, this.clearCar, this.clearAsk);
      this.clearAsk.sub(this.camera.position);
    }
    const inward = this.clearAsk.lengthSq() > this.clearOff.lengthSq();
    const om = 2 / (inward ? 0.28 : 0.6), xx = om * dt, e = 1 / (1 + xx + 0.48 * xx * xx + 0.235 * xx * xx * xx);
    for (const c of ['x', 'y', 'z'] as const) {
      const change = this.clearOff[c] - this.clearAsk[c], temp = (this.clearVel[c] + om * change) * dt;
      this.clearVel[c] = (this.clearVel[c] - om * temp) * e;
      this.clearOff[c] = this.clearAsk[c] + (change + temp) * e;
    }
    this.camera.position.add(this.clearOff).add(this.dShake);
    this.camera.position.x += this.carry.x; this.camera.position.z += this.carry.y;
    // (over a bus shelter's roof, never in it: where the camera comes over one, a spring lifts it a little over the
    // roof, quickly, and lets it down again once past; the walls' clearance keeps it from the houses, not from these)
    const top = this.propTop ? this.propTop(this.camera.position.x, this.camera.position.z) : 0;
    const need = Math.max(0, top - this.camera.position.y), up = need > this.overProp;
    const pom = 2 / (up ? 0.12 : 0.5), px = pom * dt, pe = 1 / (1 + px + 0.48 * px * px + 0.235 * px * px * px);
    const pch = this.overProp - need, ptemp = (this.overPropV + pom * pch) * dt;
    this.overPropV = (this.overPropV - pom * ptemp) * pe;
    this.overProp = Math.max(up ? 0 : need, need + (pch + ptemp) * pe);
    this.camera.position.y += this.overProp;
    // (and never under the roof while the spring catches up: `top` is asked a metre round it, 0.4 m over it)
    if (top > 0) this.camera.position.y = Math.max(this.camera.position.y, top - 0.3);
    // (the lead: to the car's left as it turns left, in the scene's x, z: heading h points along (cos h, sin h))
    const lx = -Math.sin(heading) * this.lead, lz = Math.cos(heading) * this.lead;
    this.camera.lookAt(this.target.x + this.dShake.x * 0.5 + this.carry.x * 0.5 + lx, lookY * 0.6 + this.lift * this.driveScale + this.raise + this.dShake.y * 0.5, this.target.z + this.dShake.z * 0.5 + this.carry.y * 0.5 + lz);
    const far = Math.max(2500, this.distance * 3 + 2000), near = Math.max(0.5, this.distance * 0.02);
    this.farPlane = far;
    if (Math.abs(this.camera.far - far) > 50 || Math.abs(this.camera.near - near) > 0.2) {
      this.camera.far = far; this.camera.near = near; this.camera.updateProjectionMatrix();
    }
  }
}
