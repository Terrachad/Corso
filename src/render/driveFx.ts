// What the car you drive throws off, from what its physics did (src/sim/carPhysics.ts, src/sim/handling.ts
// DriveEvents): smoke from a tyre sliding past its grip, sparks where metal grinds along a wall, a post or the road,
// and chips of paint, plastic and glass on a hard hit. Effects only: the physics never reads them back, and the page
// drives the same without them (?fx=0). Three draws: the smoke as soft points, the sparks as streaks, the chips as
// one instanced mesh. The simulation's ground is x, y with z up; the scene's x, z with y up.
import * as THREE from 'three';
import type { Car } from '../sim/carPhysics';
import type { DriveEvents } from '../sim/handling';

const SMOKE = 420, SPARKS = 640, CHIPS = 140;
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** a soft, uneven puff for the smoke (made once on a canvas) */
function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  // (value noise in three octaves, under a round falloff)
  const lat = (n: number, s: number) => { const r: number[] = []; for (let i = 0; i < n * n; i++) r.push(Math.sin(i * 127.1 + s * 311.7) * 43758.5453 % 1); return r.map((v) => Math.abs(v)); };
  const oct = [lat(5, 1), lat(9, 2), lat(17, 3)];
  const sample = (L: number[], n: number, x: number, y: number) => {
    const fx = x * (n - 1), fy = y * (n - 1), ix = Math.min(n - 2, Math.floor(fx)), iy = Math.min(n - 2, Math.floor(fy)), tx = fx - ix, ty = fy - iy;
    const a = L[iy * n + ix], b = L[iy * n + ix + 1], c2 = L[(iy + 1) * n + ix], d = L[(iy + 1) * n + ix + 1];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return a + (b - a) * sx + (c2 - a) * sy + (a - b - c2 + d) * sx * sy;
  };
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const u = x / 127, v = y / 127, r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = 0.55 * sample(oct[0], 5, u, v) + 0.3 * sample(oct[1], 9, u, v) + 0.15 * sample(oct[2], 17, u, v);
    const a = Math.max(0, 1 - r) ** 1.6 * (0.45 + 0.75 * n);
    const i = (y * 128 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(Math.min(1, a) * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class DriveFx {
  readonly group = new THREE.Group();
  // smoke: position (scene), velocity, age, life, size, strength
  private sp = new Float32Array(SMOKE * 3); private sv = new Float32Array(SMOKE * 3);
  private sAge = new Float32Array(SMOKE).fill(1e9); private sLife = new Float32Array(SMOKE); private sSize = new Float32Array(SMOKE); private sStr = new Float32Array(SMOKE);
  private sNext = 0;
  private smokeGeo = new THREE.BufferGeometry();
  private smokeMat: THREE.ShaderMaterial;
  // sparks: position, velocity, age, life, floor
  private kp = new Float32Array(SPARKS * 3); private kv = new Float32Array(SPARKS * 3);
  private kAge = new Float32Array(SPARKS).fill(1e9); private kLife = new Float32Array(SPARKS); private kFloor = new Float32Array(SPARKS);
  private kNext = 0;
  private sparkGeo = new THREE.BufferGeometry();
  private headGeo = new THREE.BufferGeometry();
  /** the glow where metal grinds (a hot patch that flickers while it scrapes) and a hit's flash: a sprite each */
  private grind!: THREE.Sprite; private flash!: THREE.Sprite;
  private grindOn = 0; private flashT = 1;
  // chips: position, velocity, spin axis and rate, age, size, floor
  private cp = new Float32Array(CHIPS * 3); private cv = new Float32Array(CHIPS * 3); private cq: THREE.Quaternion[] = [];
  private cw = new Float32Array(CHIPS * 3); private cAge = new Float32Array(CHIPS).fill(1e9); private cSize = new Float32Array(CHIPS); private cFloor = new Float32Array(CHIPS);
  private cNext = 0;
  private chips: THREE.InstancedMesh;
  /** how much smoke each wheel owes (fractions of a puff carried to the next frame) */
  private owe = [0, 0, 0, 0];
  private sparkOwe = 0;
  private m4 = new THREE.Matrix4(); private dq = new THREE.Quaternion(); private v3 = new THREE.Vector3(); private s3 = new THREE.Vector3(); private ax = new THREE.Vector3();
  private paint = new THREE.Color(0x4f6b3a);

  constructor(uNight: { value: number }) {
    this.group.name = 'drive-fx';
    // ---- smoke
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage));
    this.smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SMOKE), 1).setUsage(THREE.DynamicDrawUsage));
    this.smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(SMOKE), 1).setUsage(THREE.DynamicDrawUsage));
    this.smokeGeo.setAttribute('aSpin', new THREE.BufferAttribute(Float32Array.from({ length: SMOKE }, () => Math.random() * 6.283), 1));
    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: puffTexture() }, uScale: { value: 500 }, uNight: uNight, uColor: { value: new THREE.Color(0.86, 0.83, 0.79) } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha; attribute float aSpin;
        uniform float uScale; varying float vAlpha; varying float vSpin;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAlpha > 0.0 ? aSize * uScale / max(0.5, -mv.z) : 0.0;
          vAlpha = aAlpha; vSpin = aSpin;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uNight; uniform vec3 uColor; varying float vAlpha; varying float vSpin;
        void main() {
          vec2 p = gl_PointCoord - 0.5; float c = cos(vSpin), s = sin(vSpin);
          vec2 uv = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
          float a = texture2D(uMap, uv).a * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * mix(1.0, 0.28, uNight), a);
        }`,
      transparent: true, depthWrite: false,
    });
    const smoke = new THREE.Points(this.smokeGeo, this.smokeMat);
    smoke.frustumCulled = false; smoke.renderOrder = 4; smoke.name = 'tyre-smoke';
    // ---- sparks
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const sparks = new THREE.LineSegments(this.sparkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    sparks.frustumCulled = false; sparks.renderOrder = 5; sparks.name = 'sparks';
    // (each spark's hot head, a soft glow a few centimetres across: a line alone is a pixel wide)
    this.headGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.headGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const glow = document.createElement('canvas'); glow.width = glow.height = 32;
    const gg = glow.getContext('2d')!, gr = gg.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.65)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = gr; gg.fillRect(0, 0, 32, 32);
    const glowMap = new THREE.CanvasTexture(glow);
    const heads = new THREE.Points(this.headGeo, new THREE.PointsMaterial({ size: 0.11, sizeAttenuation: true, map: glowMap, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    heads.frustumCulled = false; heads.renderOrder = 5; heads.name = 'spark heads';
    // (in daylight a spark a few pixels across is lost on a lit wall: the patch where the metal grinds glows and
    // flickers, and a hard hit flashes for a moment, so the eye finds the sparks at once)
    const sprite = (color: number) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0 })); m.renderOrder = 6; m.frustumCulled = false; return m; };
    this.grind = sprite(0xffb347); this.grind.name = 'grind glow';
    this.flash = sprite(0xffe2b0); this.flash.name = 'hit flash';
    // ---- chips
    const chipGeo = new THREE.BoxGeometry(1, 0.35, 0.7);
    this.chips = new THREE.InstancedMesh(chipGeo, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }), CHIPS);
    this.chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chips.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CHIPS * 3), 3);
    this.chips.count = 0; this.chips.frustumCulled = false; this.chips.castShadow = false; this.chips.name = 'chips';
    for (let i = 0; i < CHIPS; i++) this.cq.push(new THREE.Quaternion());
    this.group.add(smoke, sparks, heads, this.chips, this.grind, this.flash);
  }

  /** the car's paint, for the chips a hit knocks off it */
  setPaint(c: THREE.Color) { this.paint.copy(c); }

  /** Clears everything (a new start). */
  clear() { this.sAge.fill(1e9); this.kAge.fill(1e9); this.cAge.fill(1e9); this.chips.count = 0; }

  /** Each frame in Drive: the car, what it met, the camera (for the smoke's size on screen), the ground's height. */
  update(dt: number, car: Car, met: DriveEvents, camera: THREE.PerspectiveCamera, viewH: number, groundY: number) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    this.smokeMat.uniforms.uScale.value = viewH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    // ---- smoke from each tyre sliding: how far past its grip, how loaded, how fast it slides over the road; a car held
    // where it stands (spinning its wheels against a wall) smokes far less than one sliding, so it never hides in it
    const moving = 0.3 + 0.7 * smooth(0.5, 6, Math.hypot(car.vx, car.vy));
    car.wheels.forEach((w, i) => {
      if (!w.contact) { this.owe[i] = 0; return; }
      const slideV = Math.hypot(w.w * w.r - w.vx, w.vy);
      const s = smooth(1.05, 2.2, w.slip) * Math.min(1, w.load / 1800) * smooth(2.5, 9, slideV) * moving;
      if (s <= 0.02) { this.owe[i] = 0; return; }
      this.owe[i] += s * 70 * dt;
      while (this.owe[i] >= 1) {
        this.owe[i] -= 1;
        const k = this.sNext; this.sNext = (this.sNext + 1) % SMOKE;
        // (the scene's x, y, z from the simulation's x, z, y)
        this.sp[k * 3] = w.cx + (Math.random() - 0.5) * 0.3; this.sp[k * 3 + 1] = w.cz + 0.15; this.sp[k * 3 + 2] = w.cy + (Math.random() - 0.5) * 0.3;
        // (thrown back off the tyre a little, then left behind)
        const vx = car.vx * 0.25, vy = car.vy * 0.25;
        this.sv[k * 3] = vx + (Math.random() - 0.5) * 1.2; this.sv[k * 3 + 1] = 0.35 + Math.random() * 0.5; this.sv[k * 3 + 2] = vy + (Math.random() - 0.5) * 1.2;
        this.sAge[k] = 0; this.sLife[k] = 1.6 + Math.random() * 1.6; this.sSize[k] = 0.5 + Math.random() * 0.4; this.sStr[k] = 0.18 + 0.27 * s;
      }
    });
    // ---- sparks where it grinds, and a burst on a hard hit
    const fire = (n: number, x: number, y: number, z: number, along: [number, number, number], out: [number, number], speed: number, floor: number) => {
      for (let j = 0; j < n; j++) {
        const k = this.kNext; this.kNext = (this.kNext + 1) % SPARKS;
        this.kp[k * 3] = x; this.kp[k * 3 + 1] = y; this.kp[k * 3 + 2] = z;
        const sp = speed * (0.4 + Math.random() * 0.8);
        this.kv[k * 3] = along[0] * sp + out[0] * (Math.random() * 3) + (Math.random() - 0.5) * 2.5;
        this.kv[k * 3 + 1] = along[1] * sp + 0.6 + Math.random() * 2.8;
        this.kv[k * 3 + 2] = along[2] * sp + out[1] * (Math.random() * 3) + (Math.random() - 0.5) * 2.5;
        this.kAge[k] = 0; this.kLife[k] = 0.25 + Math.random() * 0.55; this.kFloor[k] = floor;
      }
    };
    if (met.scrape > 1 && met.scrapeForce > 400 && met.scrapeKind !== 'parked' && met.scrapeKind !== 'car') {
      // (thrown along the way the body slides over what it grinds, and off it)
      const sl = Math.hypot(car.vx, car.vy) || 1;
      this.sparkOwe += Math.min(360, met.scrape * Math.sqrt(met.scrapeForce) * 0.9) * dt;
      const n = Math.floor(this.sparkOwe); this.sparkOwe -= n;
      if (n) fire(n, met.sx, met.sz + 0.05, met.sy, [car.vx / sl, 0, car.vy / sl], [met.snx, met.sny], Math.min(12, met.scrape * 0.8), groundY);
      // (the hot patch: as bright as the grind is hard, a little off the wall toward the car)
      this.grind.position.set(met.sx + met.snx * 0.06, met.sz + 0.05, met.sy + met.sny * 0.06);
      this.grindOn = Math.min(1, 0.35 + Math.sqrt(met.scrape * met.scrapeForce) / 160);
    } else { this.sparkOwe = 0; this.grindOn = 0; }
    {
      const g = this.grind.material as THREE.SpriteMaterial, flick = 0.7 + Math.random() * 0.6;
      g.opacity += (this.grindOn * flick - g.opacity) * Math.min(1, dt * 30);
      const size = 0.35 + 0.35 * this.grindOn * flick;
      this.grind.scale.set(size, size, 1);
    }
    if (met.impact > 4 && met.impactKind !== 'sill') {
      const sl = Math.hypot(car.vx, car.vy) || 1;
      fire(Math.min(90, Math.round(met.impact * 4.5)), met.ix, met.iz, met.iy, [car.vx / sl, 0, car.vy / sl], [met.inx, met.iny], Math.min(10, met.impact * 0.5), groundY);
      // (and a flash where it struck, the harder the bigger, for a tenth of a second)
      if (met.impact > 6 && met.impactKind !== 'ground') { this.flash.position.set(met.ix + met.inx * 0.1, met.iz, met.iy + met.iny * 0.1); this.flashT = 0; this.flash.userData.size = Math.min(1.6, 0.5 + met.impact * 0.06); }
    }
    {
      this.flashT += dt;
      const f = Math.max(0, 1 - this.flashT / 0.11), m = this.flash.material as THREE.SpriteMaterial, sz = (this.flash.userData.size ?? 1) * (0.7 + 0.3 * f);
      m.opacity = f * f; this.flash.scale.set(sz, sz, 1);
    }
    // ---- a bin, a bollard or a sign knocked over: a few bits of it, and a spark or two off a bollard's iron
    for (let i = 0; i + 7 < met.knocks.length; i += 8) {
      const kn = met.knocks, x = kn[i + 1], y = kn[i + 2], z = kn[i + 3], v = kn[i + 6], kind = kn[i + 7];
      if (kind === 6 && v > 6) fire(Math.round(v), x, Math.max(groundY + 0.2, z - 0.1), y, [car.vx / (Math.hypot(car.vx, car.vy) || 1), 0, car.vy / (Math.hypot(car.vx, car.vy) || 1)], [kn[i + 4] / (v || 1), kn[i + 5] / (v || 1)], v * 0.4, groundY);
      const n = Math.min(10, Math.round(2 + v * 0.4));
      for (let j = 0; j < n; j++) {
        const k = this.cNext; this.cNext = (this.cNext + 1) % CHIPS;
        this.cp[k * 3] = x + (Math.random() - 0.5) * 0.4; this.cp[k * 3 + 1] = Math.max(groundY + 0.1, z - 0.2 + Math.random() * 0.4); this.cp[k * 3 + 2] = y + (Math.random() - 0.5) * 0.4;
        this.cv[k * 3] = kn[i + 4] * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 2.5; this.cv[k * 3 + 1] = 0.8 + Math.random() * 2.5; this.cv[k * 3 + 2] = kn[i + 5] * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 2.5;
        this.cw[k * 3] = Math.random() - 0.5; this.cw[k * 3 + 1] = Math.random() - 0.5; this.cw[k * 3 + 2] = (Math.random() - 0.5) * 30;
        this.cq[k].setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
        this.cAge[k] = 0; this.cSize[k] = 0.025 + Math.random() ** 2 * 0.06; this.cFloor[k] = groundY;
        const g = kind === 8 ? 0.06 + Math.random() * 0.05 : 0.18 + Math.random() * 0.15;
        this.chips.instanceColor!.setXYZ(k, g, g, g * 1.05);
      }
      this.chips.instanceColor!.needsUpdate = true;
    }
    // ---- chips off a hard hit: paint, black plastic, glass
    if (met.impact > 5.5 && met.impactKind !== 'sill' && met.impactKind !== 'ground') {
      const n = Math.min(40, Math.round((met.impact - 4) * 2.2));
      for (let j = 0; j < n; j++) {
        const k = this.cNext; this.cNext = (this.cNext + 1) % CHIPS;
        this.cp[k * 3] = met.ix + (Math.random() - 0.5) * 0.6; this.cp[k * 3 + 1] = met.iz + (Math.random() - 0.3) * 0.4; this.cp[k * 3 + 2] = met.iy + (Math.random() - 0.5) * 0.6;
        const out = 1 + Math.random() * 3.5;
        this.cv[k * 3] = car.vx * (0.3 + Math.random() * 0.5) + met.inx * out + (Math.random() - 0.5) * 2;
        this.cv[k * 3 + 1] = 1 + Math.random() * 3.5;
        this.cv[k * 3 + 2] = car.vy * (0.3 + Math.random() * 0.5) + met.iny * out + (Math.random() - 0.5) * 2;
        this.cw[k * 3] = Math.random() - 0.5; this.cw[k * 3 + 1] = Math.random() - 0.5; this.cw[k * 3 + 2] = (Math.random() - 0.5) * 30;
        this.cq[k].setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
        this.cAge[k] = 0; this.cSize[k] = 0.03 + Math.random() ** 2 * 0.1; this.cFloor[k] = groundY;
        const r = Math.random(), col = r < 0.45 ? this.paint : r < 0.8 ? new THREE.Color(0.05, 0.05, 0.055) : new THREE.Color(0.75, 0.82, 0.86);
        this.chips.instanceColor!.setXYZ(k, col.r, col.g, col.b);
      }
      this.chips.instanceColor!.needsUpdate = true;
    }
    this.step(dt);
  }

  private step(dt: number) {
    // smoke: rises, slows, spreads, fades
    const size = this.smokeGeo.getAttribute('aSize') as THREE.BufferAttribute, alpha = this.smokeGeo.getAttribute('aAlpha') as THREE.BufferAttribute;
    const drag = Math.exp(-dt * 1.4);
    for (let k = 0; k < SMOKE; k++) {
      const age = (this.sAge[k] += dt), life = this.sLife[k];
      if (age >= life) { alpha.array[k] = 0; continue; }
      this.sv[k * 3] *= drag; this.sv[k * 3 + 2] *= drag; this.sv[k * 3 + 1] = this.sv[k * 3 + 1] * drag + 0.25 * dt;
      this.sp[k * 3] += this.sv[k * 3] * dt; this.sp[k * 3 + 1] += this.sv[k * 3 + 1] * dt; this.sp[k * 3 + 2] += this.sv[k * 3 + 2] * dt;
      const t = age / life;
      size.array[k] = this.sSize[k] * (1 + 5 * Math.sqrt(t));
      alpha.array[k] = this.sStr[k] * Math.min(1, age / 0.12) * (1 - t) * (1 - t);
    }
    (this.smokeGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true; size.needsUpdate = true; alpha.needsUpdate = true;
    // sparks: fly, fall, skip off the road, cool from white-yellow to red
    const P = this.sparkGeo.getAttribute('position') as THREE.BufferAttribute, C = this.sparkGeo.getAttribute('color') as THREE.BufferAttribute;
    const pa = P.array as Float32Array, ca = C.array as Float32Array;
    const HP = this.headGeo.getAttribute('position') as THREE.BufferAttribute, HC = this.headGeo.getAttribute('color') as THREE.BufferAttribute;
    const hp = HP.array as Float32Array, hc = HC.array as Float32Array;
    for (let k = 0; k < SPARKS; k++) {
      const age = (this.kAge[k] += dt), life = this.kLife[k], o = k * 6;
      if (age >= life) { for (let j = 0; j < 6; j++) ca[o + j] = 0; pa[o] = pa[o + 3]; pa[o + 1] = pa[o + 4]; pa[o + 2] = pa[o + 5]; hc[k * 3] = hc[k * 3 + 1] = hc[k * 3 + 2] = 0; continue; }
      this.kv[k * 3 + 1] -= 9.81 * dt;
      this.kp[k * 3] += this.kv[k * 3] * dt; this.kp[k * 3 + 1] += this.kv[k * 3 + 1] * dt; this.kp[k * 3 + 2] += this.kv[k * 3 + 2] * dt;
      if (this.kp[k * 3 + 1] < this.kFloor[k] + 0.01 && this.kv[k * 3 + 1] < 0) { this.kp[k * 3 + 1] = this.kFloor[k] + 0.01; this.kv[k * 3 + 1] *= -0.35; this.kv[k * 3] *= 0.7; this.kv[k * 3 + 2] *= 0.7; }
      const t = age / life, len = 0.035;
      pa[o] = this.kp[k * 3]; pa[o + 1] = this.kp[k * 3 + 1]; pa[o + 2] = this.kp[k * 3 + 2];
      pa[o + 3] = this.kp[k * 3] - this.kv[k * 3] * len; pa[o + 4] = this.kp[k * 3 + 1] - this.kv[k * 3 + 1] * len; pa[o + 5] = this.kp[k * 3 + 2] - this.kv[k * 3 + 2] * len;
      const hot = 1 - t, r = 2.2 * hot + 0.4, g = 1.5 * hot * hot + 0.05, b = 0.6 * hot * hot * hot;
      ca[o] = r; ca[o + 1] = g; ca[o + 2] = b; ca[o + 3] = r * 0.35; ca[o + 4] = g * 0.2; ca[o + 5] = b * 0.1;
      hp[k * 3] = pa[o]; hp[k * 3 + 1] = pa[o + 1]; hp[k * 3 + 2] = pa[o + 2];
      hc[k * 3] = r * 0.8; hc[k * 3 + 1] = g * 0.7; hc[k * 3 + 2] = b * 0.5;
    }
    P.needsUpdate = true; C.needsUpdate = true; HP.needsUpdate = true; HC.needsUpdate = true;
    // chips: tumble, fall, bounce and settle, then sink away after a few seconds
    let live = 0;
    for (let k = 0; k < CHIPS; k++) {
      const age = (this.cAge[k] += dt);
      if (age > 6) continue;
      live = Math.max(live, k + 1);
      const onFloor = this.cp[k * 3 + 1] <= this.cFloor[k] + this.cSize[k] * 0.2 + 1e-3;
      if (!onFloor || Math.abs(this.cv[k * 3 + 1]) > 0.3) this.cv[k * 3 + 1] -= 9.81 * dt;
      this.cp[k * 3] += this.cv[k * 3] * dt; this.cp[k * 3 + 1] += this.cv[k * 3 + 1] * dt; this.cp[k * 3 + 2] += this.cv[k * 3 + 2] * dt;
      if (this.cp[k * 3 + 1] < this.cFloor[k] + this.cSize[k] * 0.2) {
        this.cp[k * 3 + 1] = this.cFloor[k] + this.cSize[k] * 0.2;
        if (this.cv[k * 3 + 1] < 0) this.cv[k * 3 + 1] *= -0.3;
        const f = Math.exp(-dt * 5); this.cv[k * 3] *= f; this.cv[k * 3 + 2] *= f;
        this.cw[k * 3 + 2] *= f;
      }
      const spin = Math.hypot(this.cv[k * 3], this.cv[k * 3 + 2]) * 4 + Math.abs(this.cw[k * 3 + 2]) * 0.2;
      this.ax.set(this.cw[k * 3], this.cw[k * 3 + 1], 0.3).normalize();
      this.dq.setFromAxisAngle(this.ax, spin * dt); this.cq[k].premultiply(this.dq);
      const sc = this.cSize[k] * (age > 4.5 ? Math.max(0, (6 - age) / 1.5) : 1);
      this.m4.compose(this.v3.set(this.cp[k * 3], this.cp[k * 3 + 1], this.cp[k * 3 + 2]), this.cq[k], this.s3.set(sc, sc, sc));
      this.chips.setMatrixAt(k, this.m4);
    }
    this.chips.count = live;
    if (live) this.chips.instanceMatrix.needsUpdate = true;
  }
}
