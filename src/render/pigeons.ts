import * as THREE from 'three';
import type { Raster } from '../city/streetRules';
import { lift } from '../city/lift';

/**
 * Pigeons on a few of the old city's squares. A flock keeps to its patch of paving a little off a street, pecking
 * and shuffling about; when the followed car comes by, or every minute or two of its own accord, it goes up all
 * at once and flies as one, a loop that leaves away from the car, wheels clear of the houses and brings it back
 * to settle where it was. At night they roost.
 *
 * One draw for every bird near the view: a body of a few triangles and two wings, the wingbeat and the pecking made
 * in the vertex shader, each bird placed by its instance matrix. Nothing here is known to the simulation.
 */

/** name, x, z, radius (m): open paving 12 to 14 m from the nearest roadway, checked against the map's ground.
 *  (the Darsena's quay was left out: it lies under the fog bank at the map's edge) */
export const FLOCK_SITES: [string, number, number, number][] = [
  ['Piazza del Duomo', -97, 660, 7],
  ['Piazza Castello', -634, 158, 7],
  ['Piazza Cordusio', -268, 518, 6],
  ['Piazza XXV Aprile', -238, -1182, 5],
];
/** birds a flock, at most; the camera's reach (m) past which a flock is not drawn; the car's, at which it goes up */
const BIRDS = 24, REACH = 260, STARTLE = 17;
/** the paving's height (src/city/pavement.ts KERB_H) */
const GROUND = 0.15;
/** a loop's point and 5 m about it, for the houses' test */
const AROUND = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [3.5, 3.5], [-3.5, 3.5], [3.5, -3.5], [-3.5, -3.5]];
const hash = (n: number) => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A bird 32 cm long, facing +z, its feet at y = 0: a body of two pyramids, a head and beak, a tail, and two wings of
 * two triangles each, every face once (the material is two-sided). `aBird`: x the wing's signed share of its span
 * (0 on the body, +-1 at a tip), y 1 on the head (it dips to peck).
 */
function birdGeometry() {
  const pos: number[] = [], bird: number[] = [], col: number[] = [];
  const grey = new THREE.Color(0x868b95), dark = new THREE.Color(0x50555f), wingC = new THREE.Color(0x979ca5), bar = new THREE.Color(0x3f434a), neck = new THREE.Color(0x5e6a68);
  const tri = (a: number[], b: number[], c: number[], ca: THREE.Color, cb = ca, cc = ca, wa = 0, wb = 0, wc = 0, head = 0) => {
    pos.push(...a, ...b, ...c);
    bird.push(wa, head, wb, head, wc, head);
    for (const c2 of [ca, cb, cc]) col.push(c2.r, c2.g, c2.b);
  };
  const nose = [0, 0.13, 0.12], tail = [0, 0.1, -0.13], top = [0, 0.18, 0], bottom = [0, 0.05, 0.01], l = [-0.055, 0.12, 0], r = [0.055, 0.12, 0];
  for (const [a, b] of [[top, r], [r, bottom], [bottom, l], [l, top]]) { tri(nose, b, a, neck, grey, grey); tri(tail, a, b, dark, grey, grey); }
  // the tail's fan
  tri([0, 0.11, -0.12], [0.045, 0.09, -0.22], [-0.045, 0.09, -0.22], dark);
  // the head, on a short neck, and the beak
  const head = [0, 0.215, 0.15], hl = [-0.028, 0.17, 0.12], hr = [0.028, 0.17, 0.12], hb = [0, 0.165, 0.17], beak = [0, 0.19, 0.205];
  tri(head, hr, hl, dark, neck, neck, 0, 0, 0, 1); tri(head, hl, hb, dark, neck, dark, 0, 0, 0, 1); tri(head, hb, hr, dark, dark, neck, 0, 0, 0, 1); tri(hl, hr, hb, neck, neck, dark, 0, 0, 0, 1);
  tri(head, beak, hb, dark, dark, dark, 0, 0, 0, 1);
  // the wings: a broad inner part from the shoulder, a pointed outer part with the dark bars
  for (const s of [-1, 1]) {
    const root0 = [s * 0.04, 0.15, 0.07], root1 = [s * 0.04, 0.15, -0.07], mid = [s * 0.19, 0.15, 0.0], midB = [s * 0.18, 0.15, -0.08], tip = [s * 0.33, 0.15, -0.05];
    tri(root0, mid, root1, wingC, wingC, wingC, 0, s * 0.55, 0);
    tri(root1, mid, midB, wingC, wingC, bar, 0, s * 0.55, s * 0.55);
    tri(mid, tip, midB, wingC, bar, bar, s * 0.55, s, s * 0.55);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBird', new THREE.Float32BufferAttribute(bird, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

interface Flock {
  name: string; x: number; z: number; r: number;
  /** its loop's radius (m) */
  R: number;
  /** each bird's spot on the paving (x, z) */
  home: number[];
  /** the loops it may fly clear of the houses (heading index x 2 + hand, see the constructor) */
  ways: number[];
  /** seconds into a flight (-1 on the ground), its length (len0 as it went up, len stretched while the car stays
   *  near), when it next goes up by itself, the loop's heading (away from the car) and which hand it turns */
  t: number; len: number; len0: number; next: number; ax: number; az: number; turn: number;
}

export class Pigeons {
  readonly mesh: THREE.InstancedMesh;
  private flocks: Flock[] = [];
  private fly: Float32Array;
  private flyAttr: THREE.InstancedBufferAttribute;
  private time = { value: 0 };
  private lastX = NaN; private lastZ = NaN; private lastT = 0; private speed = 0;
  private tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), ahead: new THREE.Vector3(), sc: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ') };
  stats = { flocks: 0, shown: 0, birds: 0, flying: 0, sites: [] as string[] };
  /** (measuring) none drawn */
  off = false;

  /** `ground`: the page's placement raster (roadway, water and houses), to keep every bird's spot on open paving */
  constructor(sites: [string, number, number, number][], ground: Raster) {
    for (let f = 0; f < sites.length; f++) {
      const [name, x, z, r] = sites[f];
      const home: number[] = [];
      const want = Math.round(BIRDS * Math.min(1, 0.45 + r / 14));
      for (let b = 0, tries = 0; b < want && tries < want * 12; tries++) {
        // (most close together in the middle of their patch, a few strays out to its edge)
        const a = hash(f * 977 + tries * 13) * 6.2832, d = r * Math.sqrt(hash(f * 131 + tries * 7 + 5)) * (hash(f * 53 + tries) < 0.85 ? 0.55 : 1);
        const hx = x + Math.cos(a) * d, hz = z + Math.sin(a) * d;
        if (ground.isRoad(hx, hz) || ground.occupied?.(hx, hz)) continue;
        home.push(hx, hz); b++;
      }
      // (a site the map has since built over or paved as roadway is dropped)
      if (home.length / 2 < want * 0.6) continue;
      // the ways a flock may fly its loop (sixteen headings, either hand) without passing through a house: the
      // loop and 5 m about it (the flock's spread), every 1/32 of the way round; a tighter loop on a small square
      const ways: number[] = [];
      let R = 0;
      for (const extra of [12, 8, 5]) {
        R = r + extra;
        for (let w = 0; w < 32; w++) {
          const th = ((w >> 1) * Math.PI) / 8, ax = Math.cos(th), az = Math.sin(th), turn = w & 1 ? 1 : -1, nx = -az * turn, nz = ax * turn;
          let clear = true;
          for (let k = 1; k < 32 && clear; k++) {
            const a = (k * Math.PI) / 16, gx = x + ax * R * Math.sin(a) + nx * R * (1 - Math.cos(a)), gz = z + az * R * Math.sin(a) + nz * R * (1 - Math.cos(a));
            for (const [ox, oz] of AROUND) if (ground.occupied?.(gx + ox, gz + oz)) { clear = false; break; }
          }
          if (clear) ways.push(w);
        }
        if (ways.length) break;
      }
      if (!ways.length) continue;
      this.flocks.push({ name, x, z, r, R, home, ways, t: -1, len: 0, len0: 1, next: 40 + hash(f * 17) * 80, ax: 1, az: 0, turn: 1 });
      this.stats.sites.push(name);
    }
    this.stats.flocks = this.flocks.length;
    const cap = Math.max(1, this.flocks.reduce((n, F) => n + F.home.length / 2, 0));
    const g = birdGeometry();
    this.fly = new Float32Array(cap * 2);
    this.flyAttr = new THREE.InstancedBufferAttribute(this.fly, 2);
    this.flyAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iFly', this.flyAttr);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aBird; attribute vec2 iFly; uniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            // iFly: x how far into flight (0 on the ground, 1 flying), y the bird's own number
            float fly = iFly.x, n = iFly.y;
            if (aBird.x != 0.0) {
              // a wing swings about the body's long axis, some six beats a second, now and then a glide; folded on the ground
              float glide = smoothstep(0.55, 0.85, sin(uTime * 0.9 + n * 11.0));
              float beat = sin(uTime * 37.0 + n * 40.0) * fly * (1.0 - 0.8 * glide) * 1.05 + 0.12 * fly * glide;
              float span = transformed.x * mix(0.24, 1.0, fly);
              transformed.x = span * cos(beat);
              transformed.y += abs(span) * sin(beat) - (1.0 - fly) * 0.025 * abs(aBird.x);
            }
            // on the ground the head goes down to peck now and then
            float peck = (1.0 - fly) * smoothstep(0.7, 1.0, sin(uTime * 2.6 + n * 17.0));
            transformed.y -= peck * aBird.y * 0.075;
            transformed.z += peck * aBird.y * 0.035;
          }`);
    };
    mat.customProgramCacheKey = () => 'pigeons-v1';
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.name = 'pigeons';
    // each bird a little lighter or darker, a few the pale or brown chequers of a town pigeon
    const tint = new THREE.Color();
    for (let i = 0; i < cap; i++) {
      const u = hash(i * 31 + 3);
      if (u < 0.1) tint.setRGB(1.35, 1.3, 1.25); else if (u < 0.18) tint.setRGB(1.12, 0.92, 0.75); else { const k = 0.8 + 0.35 * hash(i * 7 + 1); tint.setRGB(k, k, k); }
      this.mesh.setColorAt(i, tint);
    }
  }

  /** every flock on the ground at once (a proof starts from here) */
  calm() { for (const F of this.flocks) { F.t = -1; F.next = 60; } }
  /** (a proof) the flock of that name goes up at the next frame, of its own accord */
  lift(name: string) {
    const F = this.flocks.find((f) => f.name === name);
    if (F) { F.t = -1; F.next = 0; }
  }

  /**
   * `time`: the shader clock (s); `carX, carZ`: the followed car as drawn; `viewX, viewZ, viewDistance`: what the
   * camera looks at and from how far; `night` 0 to 1.
   */
  update(time: number, carX: number, carZ: number, viewX: number, viewZ: number, viewDistance: number, night: number) {
    const dt = Math.min(0.1, Math.max(0, time - this.lastT));
    // the car's speed, from where it was drawn last (a jump of the car, a view put down elsewhere, is no speed)
    const moved = Math.hypot(carX - this.lastX, carZ - this.lastZ);
    if (dt > 0) this.speed = moved > 30 || !(moved >= 0) ? 0 : this.speed + (moved / dt - this.speed) * Math.min(1, dt * 8);
    this.lastX = carX; this.lastZ = carZ; this.lastT = time;
    this.time.value = time;
    const st = this.stats;
    st.shown = st.birds = st.flying = 0;
    const { m, q, p, ahead, sc, e } = this.tmp;
    let n = 0;
    for (let f = 0; f < this.flocks.length; f++) {
      const F = this.flocks[f];
      // going up: startled by the car going by, or of its own accord
      const carD = Math.hypot(carX - F.x, carZ - F.z);
      if (F.t < 0) {
        F.next -= dt;
        if (F.next < 0 || (this.speed > 2 && carD < F.r + STARTLE)) {
          F.t = 0; F.len = F.len0 = 11 + hash(f * 31 + Math.floor(time)) * 7; F.next = 70 + hash(f * 17 + Math.floor(time)) * 110;
          // away from the car (or any way, going up by itself): the clear loop nearest that heading
          const want = carD < F.r + STARTLE && carD > 0.1 ? Math.atan2(F.z - carZ, F.x - carX) : hash(f + Math.floor(time)) * 6.2832;
          let best = F.ways[0], bd = 9;
          for (const w of F.ways) { const d = Math.abs(Math.atan2(Math.sin((w >> 1) * Math.PI / 8 - want), Math.cos((w >> 1) * Math.PI / 8 - want))) + (hash(w + Math.floor(time)) * 0.01); if (d < bd) { bd = d; best = w; } }
          F.ax = Math.cos(((best >> 1) * Math.PI) / 8); F.az = Math.sin(((best >> 1) * Math.PI) / 8); F.turn = best & 1 ? 1 : -1;
        }
      } else {
        F.t += dt;
        // (with the car still about, they keep circling)
        if (F.t > F.len - 3 && this.speed > 2 && carD < F.r + STARTLE) F.len += dt;
        if (F.t > F.len + 2) F.t = -1;
      }
      // (from further than 200 m a bird is a pixel or less)
      if (this.off || night > 0.6 || viewDistance > 200 || Math.hypot(F.x - viewX, F.z - viewZ) > REACH) continue;
      st.shown++;
      const count = F.home.length / 2;
      for (let b = 0; b < count; b++) {
        const id = f * 64 + b, u = hash(id + 77), v = hash(id + 9001);
        const k = this.place(F, b, id, u, v, F.t, time, p);
        // facing: where it is going (in the air), its own way on the ground
        let yaw = u * 6.2832 + Math.sin(time * 0.23 + id) * 0.9, pitch = 0;
        if (k > 0.02) {
          this.place(F, b, id, u, v, F.t + 0.08, time, ahead);
          const dx = ahead.x - p.x, dz = ahead.z - p.z, dy = ahead.y - p.y, h = Math.hypot(dx, dz);
          if (h > 1e-4) { yaw = Math.atan2(dx, dz); pitch = -Math.atan2(dy, h) * 0.6; }
        }
        e.set(pitch, yaw, 0);
        q.setFromEuler(e);
        const s = 0.92 + 0.16 * v;
        m.compose(p, q, sc.set(s, s, s));
        this.mesh.setMatrixAt(n, m);
        this.fly[n * 2] = k; this.fly[n * 2 + 1] = u + b;
        if (k > 0.5) st.flying++;
        n++;
      }
    }
    st.birds = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, n * 16); this.mesh.instanceMatrix.needsUpdate = true;
      this.flyAttr.clearUpdateRanges(); this.flyAttr.addUpdateRange(0, n * 2); this.flyAttr.needsUpdate = true;
    }
  }

  /** where bird `b` is at `t` seconds into its flock's flight (on the ground if t < 0); returns how far into flight */
  private place(F: Flock, b: number, id: number, u: number, v: number, t: number, time: number, out: THREE.Vector3) {
    // its spot on the paving, shuffled about slowly
    const hx = F.home[b * 2] + Math.sin(time * 0.13 + id * 1.7) * 0.35, hz = F.home[b * 2 + 1] + Math.cos(time * 0.11 + id * 2.3) * 0.35;
    out.set(hx, GROUND + lift.under(hx, hz), hz);
    if (t < 0) return 0;
    // each a moment after the first, up into the flock; down to its own spot at the end
    const tb = t - u * 0.5, left = F.len - t - v * 1.4;
    if (tb <= 0 || left <= 0) return 0;
    const k = smooth(0, 1.8, tb) * smooth(0, 3.2, left);
    // the flock flies as one: a loop that leaves the square away from the car and comes round to it again at the
    // flight's end (once round in the flight's first length; longer while the car keeps them up), each bird a few
    // metres off the flock's middle, drifting about in it
    const R = F.R, a = (t * 6.2832) / F.len0, nx = -F.az * F.turn, nz = F.ax * F.turn;
    const gx = F.x + F.ax * R * Math.sin(a) + nx * R * (1 - Math.cos(a)), gz = F.z + F.az * R * Math.sin(a) + nz * R * (1 - Math.cos(a));
    const wob = 1 + 0.3 * Math.sin(t * 1.7 + id);
    const fx = gx + (u - 0.5) * 5 * wob + Math.sin(t * 0.9 + id * 2.1) * 0.6, fz = gz + (v - 0.5) * 5 * wob + Math.cos(t * 0.8 + id * 1.3) * 0.6;
    out.x = hx + (fx - hx) * k; out.z = hz + (fz - hz) * k;
    out.y = GROUND + lift.under(out.x, out.z) + k * (7.5 + 2.5 * Math.sin(t * 0.6) + (hash(id + 4242) - 0.5) * 2.4);
    return Math.min(1, Math.min(tb, left) * 2.5);
  }
}
