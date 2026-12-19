import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';
import type { Streets } from '../sim/streets';
import { lampPost } from './props';
import { getModel } from './vehicles';
import { kerbDistance, settle, type Raster } from '../city/streetRules';
import { LAMP_FIELD, bakeLampField } from './world/lampField';
import { KIT_Y, type StreetKitBatches } from './models/streetKit';
import type { Footprints } from '../city/placement';
import { lift } from '../city/lift';

// (a pool lies on the ground where its light falls, tilted with it: the street is not level, src/city/lift.ts. On a
// deck it lies level on the deck's base)
const slope = { x: 0, z: 0 }, upV = new THREE.Vector3(0, 1, 0), nV = new THREE.Vector3(), tilt = new THREE.Quaternion(), poolP = new THREE.Vector3(), poolS = new THREE.Vector3();
const poolAt = (m: THREE.Matrix4, x: number, y: number, z: number, s: number) => {
  const deck = lift.onDeck(x, y, z);
  if (lift.any && !deck) { lift.ground.slope(x, z, slope); tilt.setFromUnitVectors(upV, nV.set(-slope.x, 1, -slope.z).normalize()); } else tilt.identity();
  return m.compose(poolP.set(x, y + lift.at(x, y, z), z), tilt, poolS.set(s, 1, s));
};

const glowMaterial = (color: number, uNight: { value: number }, shape: 'pool' | 'beam') =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // drawn over the street: pulled toward the camera so it never shares a depth with the paving under it
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -8,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uNight },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: shape === 'pool'
      ? /* glsl */ `
        uniform vec3 uColor; uniform float uNight; varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.2) * uNight * 0.55;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor * a, a);
        }`
      : /* glsl */ `
        uniform vec3 uColor; uniform float uNight; varying vec2 vUv;
        void main() {
          // u: along the beam (0 at the car), v: across
          float along = vUv.x;
          float spread = mix(0.12, 0.5, along);
          float across = abs(vUv.y - 0.5) / spread;
          // (a pool of light on the road, brightest a few metres ahead and thinning to nothing: never a hard-edged wedge)
          float a = exp(-across * across * 2.6) * pow(1.0 - along, 1.6) * smoothstep(0.0, 0.14, along) * uNight * 0.34;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor * a, a);
        }`,
  });

/** how far the lampione's swan neck reaches out from its post (m) */
export const ARM = 1.9;
/**
 * Milanese lamp posts and their night pools (rule 6): along the main streets every ~30 m, alternating
 * sides, on the pavement behind the measured kerb; never inside a junction mouth, never next to a signal.
 * `houses` (src/city/placement.ts): a post whose swan neck would reach into a wall at its height is not planted.
 */
export function streetLamps(st: Streets, uNight: { value: number }, raster: Raster, degree: Uint16Array, poles: [number, number][], kit?: StreetKitBatches, hung: number[] = [], houses?: Footprints, deckLamps?: ArrayLike<number>, soffit: ArrayLike<number> = []) {
  const spots: number[] = [];
  const heads: number[] = [];
  /** per post: the height it stands at (a deck's) */
  const ys: number[] = [];
  const spacing = 30;
  // junction nodes and existing poles in a coarse grid for clearance checks
  const CELL = 40;
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number) => (Math.floor(x / CELL) + 500) * 1000 + Math.floor(y / CELL) + 500;
  const addPt = (x: number, y: number, r: number) => { const k = key(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k)!.push(x, y, r); };
  for (let v = 0; v < st.count; v++) if (degree[v] >= 3) addPt(st.x[v], st.y[v], 24);
  for (const [x, y] of poles) addPt(x, y, 6);
  // (lanterns hung from the tram overhead light their street: no post within 26 m of one)
  for (let i = 0; i < hung.length; i += 2) addPt(hung[i], hung[i + 1], 26);
  const blocked = (x: number, y: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = grid.get(key(x + i * CELL, y + j * CELL));
      if (c) for (let k = 0; k < c.length; k += 3) if (Math.hypot(c[k] - x, c[k + 1] - y) < c[k + 2]) return true;
    }
    return false;
  };
  for (let i = 0; i < st.segA.length; i++) {
    const road = st.segRoad[i];
    if (st.roadClass[road] > 4 || st.roadTunnel[road] || st.roadDeck?.[road]) continue; // (no lamps over a tunnel, nor at grade under a deck)
    const a = st.segA[i], b = st.segB[i];
    const ax = st.x[a], ay = st.y[a], dx = st.x[b] - ax, dy = st.y[b] - ay;
    const len = Math.hypot(dx, dy);
    if (len < 10) continue;
    const ux = dx / len, uy = dy / len;
    const n = Math.max(1, Math.floor(len / spacing));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) * (len / n);
      const cx = ax + ux * t, cy = ay + uy * t;
      if (blocked(cx, cy)) continue;
      const side = (k + i) % 2 ? 1 : -1;
      const nx = -uy * side, ny = ux * side;
      const kerb = kerbDistance(raster, cx, cy, nx, ny, 20);
      const spot = settle(raster, cx + nx * (kerb + 0.7), cy + ny * (kerb + 0.7), 0.25, 0.8);
      if (!spot || blocked(spot[0], spot[1])) continue;
      // (the shaft clear of anything overhead up to the lantern, and the neck, 1.9 m back over the road at 8.2 to 9.5 m,
      // clear of the walls at that height)
      if (houses && (!houses.clear(spot[0], spot[1], 0.25, 0, 9.5) || houses.firstWall(spot[0], spot[1], spot[0] - nx * ARM, spot[1] - ny * ARM, 8.2, 9.5) >= 0)) continue;
      spots.push(spot[0], spot[1]); ys.push(0);
      // the swan neck reaches back over the road
      heads.push(Math.atan2(-ny, -nx));
      addPt(spot[0], spot[1], 12);
    }
  }
  // on the decks (bridges, ramps): the same posts every 30 m, alternating sides, at the deck's height, 0.6 m in from the
  // carriageway's edge (on its kerb or the pavement beside it); a deck lower than 2.5 m is lit from the street
  const deckZ = (a: number, b: number, t: number) => st.z[a] + (st.z[b] - st.z[a]) * t;
  for (let i = 0; i < st.segA.length; i++) {
    const road = st.segRoad[i];
    if (!st.roadDeck?.[road]) continue;
    const a = st.segA[i], b = st.segB[i];
    const ax = st.x[a], ay = st.y[a], dx = st.x[b] - ax, dy = st.y[b] - ay;
    const len = Math.hypot(dx, dy);
    if (len < 4) continue;
    const ux = dx / len, uy = dy / len;
    for (let t = 15 - (i * 7) % 15; t < len; t += 30) {
      const y = deckZ(a, b, t / len);
      if (y < 2.5) continue;
      const side = (Math.floor(t / 30) + i) % 2 ? 1 : -1;
      const nx = -uy * side, ny = ux * side, off = st.roadWidth[road] / 2 + 0.6;
      const x = ax + ux * t + nx * off, z = ay + uy * t + ny * off;
      if (blocked(x, z)) continue;
      if (houses && (!houses.clear(x, z, 0.25, y + 1.7, y + 9.5) || houses.firstWall(x, z, x - nx * ARM, z - ny * ARM, y + 8.2, y + 9.5) >= 0)) continue;
      spots.push(x, z); ys.push(y);
      heads.push(Math.atan2(-ny, -nx));
      addPt(x, z, 12);
    }
  }
  // and along the outer edge of a deck's slab, where the worker set them (x, z, height, heading)
  if (deckLamps) for (let i = 0; i + 3 < deckLamps.length; i += 4) {
    const x = deckLamps[i], z = deckLamps[i + 1], y = deckLamps[i + 2], hd = deckLamps[i + 3];
    if (blocked(x, z)) continue;
    if (houses && (!houses.clear(x, z, 0.25, y + 1.7, y + 9.5) || houses.firstWall(x, z, x + Math.cos(hd) * ARM, z + Math.sin(hd) * ARM, y + 8.2, y + 9.5) >= 0)) continue;
    spots.push(x, z); ys.push(y); heads.push(hd);
    addPt(x, z, 12);
  }
  const n = spots.length / 2, nh = hung.length / 2, ns = soffit.length / 2;
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(geo, glowMaterial(0xffb066, uNight, 'pool'), n + nh + ns);
  const posts = new THREE.InstancedMesh(getModel('lamp') ?? lampPost(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  /** where each lamp's light falls from: x, z */
  const lights: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = heads[i];
    const lx = spots[i * 2] + Math.cos(a) * 1.9, lz = spots[i * 2 + 1] + Math.sin(a) * 1.9;
    const s = 15 + ((i * 7919) % 5);
    // just above the raised pavements (15 cm): level with them, pool and paving fought for the same depth
    pools.setMatrixAt(i, poolAt(m, lx, ys[i] + 0.2, lz, s));
    lights.push(lx, lz);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
    p.set(spots[i * 2], ys[i], spots[i * 2 + 1]);
    posts.setMatrixAt(i, m.compose(p, q, one));
    kit?.tall.add('lampione', m.compose(p.setY(KIT_Y + ys[i]), q, one));
  }
  for (let i = 0; i < nh; i++) {
    const s = 17 + ((i * 7919) % 5);
    pools.setMatrixAt(n + i, poolAt(m, hung[i * 2], 0.06, hung[i * 2 + 1], s));
    lights.push(hung[i * 2], hung[i * 2 + 1]);
  }
  // the lights fixed under the decks (src/city/decks.ts): their light on the street below, the underside and the fascia
  for (let i = 0; i < ns; i++) {
    pools.setMatrixAt(n + nh + i, poolAt(m, soffit[i * 2], 0.06, soffit[i * 2 + 1], 14));
    lights.push(soffit[i * 2], soffit[i * 2 + 1]);
  }
  // (the redesign's desktop tier: the lamps' light is laid by the air pass from one picture of the whole map, on
  // stone, cars and house fronts alike, and the pools are not drawn)
  if (LAMP_FIELD.inAir) { bakeLampField(lights); pools.count = 0; }
  // (with the kit the posts are drawn from its batch; this mesh then only holds where they stand)
  if (kit?.tall.has('lampione')) posts.visible = false;
  pools.renderOrder = -3;
  pools.frustumCulled = false;
  posts.castShadow = true;
  return { pools, posts };
}

/** Headlight beams on the ground in front of each car. */
export class Headlights {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(26, 1, 11);
  private static UP = new THREE.Vector3(0, 1, 0);

  constructor(capacity: number, uNight: { value: number }) {
    // unit beam: x from 0 (bumper) to 1 (far end), z centred
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    this.mesh = new THREE.InstancedMesh(geo, glowMaterial(0xfff1d6, uNight, 'beam'), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = -2;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin() { this.mesh.count = 0; LAMP_FIELD.hero.w = 0; }

  /** `hero`: the followed car, whose lamps also light what the air pass finds before them */
  /** `y`: the road's height over the datum (the ground's, or a deck's) */
  add(x: number, z: number, heading: number, hero = false, y = 0) {
    if (hero) LAMP_FIELD.hero.set(x, z, heading, 1);
    if (this.mesh.count >= this.mesh.instanceMatrix.count) return;
    this.q.setFromAxisAngle(Headlights.UP, -heading);
    this.p.set(x + Math.cos(heading) * 2.1, y + 0.18, z + Math.sin(heading) * 2.1);
    // (on the ground, the beam tilts with it: the street is not level, src/city/lift.ts)
    if (lift.any && Math.abs(y - lift.under(x, z)) < 0.3) { lift.ground.slope(this.p.x, this.p.z, slope); this.q.premultiply(tilt.setFromUnitVectors(upV, nV.set(-slope.x, 1, -slope.z).normalize())); }
    this.mesh.setMatrixAt(this.mesh.count++, this.m.compose(this.p, this.q, this.s));
  }

  end() { uploadInstances(this.mesh, this.mesh.count, false); }
}
