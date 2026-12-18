import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dressHero } from './carLamps';
import { NEXT } from '../flags';
import { mergeHero } from './models/heroAtlas';

/**
 * Procedural cars. Each body is lofted from cross-sections along +x (forward), y up, z to the side:
 * a lower body (sill → shoulder) and a glasshouse with tumblehome (belt → roof), both shaped by
 * side-profile and plan-view curves. Faces are coloured by where they sit (windscreen, side glass,
 * pillars, arches, lamps), normals are smoothed only below a crease angle, so panels stay crisp.
 *
 * Every vertex carries `paint` (1 = body panel). Only painted parts take the instance colour; glass,
 * tyres, trim and lamps keep their own.
 */

const GLASS = 0x1d252d, TYRE = 0x161719, RIM = 0xb4b8bc, HUB = 0x3a3d41, TRIM = 0x232528, ARCH = 0x0f1011;
const LAMP = 0xf4f1e6, TAIL = 0xb3221a, SIGN = 0xf7f4ea;

type Table = [number, number][];

/** Monotone cubic interpolation through (x, y) pairs sorted by x (no overshoot between keys). */
function curve(t: Table) {
  const n = t.length, xs = t.map((p) => p[0]), ys = t.map((p) => p[1]);
  const d: number[] = [];
  for (let i = 0; i + 1 < n; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array<number>(n);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i + 1 < n; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], u = (x - xs[i]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h * m[i + 1];
  };
}

interface Spec {
  hl: number;
  /** underside, beltline, top (hood → windscreen → roof → rear glass → tail), body half-width */
  y0: Table; yb: Table; yr: Table; w: Table;
  /** how far the glasshouse leans in at the roof (m) */
  tumble: number;
  /** windscreen from top to base, rear glass from bottom to top (x) */
  screen: [number, number];
  rear: [number, number] | null;
  /** side glass span and the pillars inside it (x ranges) */
  side: [number, number];
  pillars: [number, number][];
  wheelR: number;
  roofSign?: boolean;
}

const HATCH: Spec = {
  hl: 2.15,
  y0: [[-2.15, 0.36], [-2.0, 0.29], [-1.7, 0.25], [1.7, 0.25], [2.0, 0.28], [2.15, 0.34]],
  yb: [[-2.15, 0.88], [-2.03, 0.98], [-1.8, 1.0], [-1.3, 0.99], [0, 0.96], [0.8, 0.94], [1.5, 0.9], [1.95, 0.82], [2.1, 0.73], [2.15, 0.66]],
  yr: [[-2.15, 0.9], [-2.04, 1.02], [-1.86, 1.1], [-1.55, 1.35], [-1.25, 1.44], [-0.6, 1.47], [-0.05, 1.45], [0.4, 1.22], [0.82, 0.985], [1.5, 0.93], [1.95, 0.85], [2.1, 0.755], [2.15, 0.685]],
  w: [[-2.15, 0.74], [-2.1, 0.85], [-1.95, 0.9], [-1.6, 0.92], [0, 0.925], [1.6, 0.915], [1.95, 0.89], [2.08, 0.83], [2.15, 0.72]],
  tumble: 0.2,
  screen: [-0.03, 0.8],
  rear: [-1.84, -1.28],
  side: [-1.5, 0.6],
  pillars: [[-0.52, -0.4]],
  wheelR: 0.31,
};

const SEDAN: Spec = {
  hl: 2.2,
  y0: [[-2.2, 0.38], [-2.05, 0.3], [-1.75, 0.25], [1.75, 0.25], [2.05, 0.28], [2.2, 0.34]],
  yb: [[-2.2, 0.86], [-2.08, 0.98], [-1.8, 1.0], [-1.3, 0.99], [0, 0.95], [0.9, 0.93], [1.6, 0.89], [2.0, 0.81], [2.15, 0.72], [2.2, 0.65]],
  yr: [[-2.2, 0.88], [-2.1, 1.01], [-1.85, 1.05], [-1.42, 1.08], [-1.15, 1.27], [-0.85, 1.41], [-0.3, 1.45], [0.1, 1.42], [0.5, 1.2], [0.92, 0.975], [1.6, 0.92], [2.0, 0.84], [2.15, 0.745], [2.2, 0.675]],
  w: [[-2.2, 0.76], [-2.15, 0.86], [-2.0, 0.9], [-1.6, 0.92], [0, 0.925], [1.6, 0.915], [2.0, 0.89], [2.13, 0.83], [2.2, 0.72]],
  tumble: 0.2,
  screen: [0.08, 0.92],
  rear: [-1.4, -0.86],
  side: [-1.3, 0.72],
  pillars: [[-0.4, -0.29]],
  wheelR: 0.32,
};

const VAN: Spec = {
  hl: 2.25,
  y0: [[-2.25, 0.4], [-2.1, 0.31], [-1.8, 0.27], [1.75, 0.27], [2.1, 0.3], [2.25, 0.36]],
  yb: [[-2.25, 0.98], [-2.15, 1.02], [0.5, 1.0], [1.2, 0.97], [1.7, 0.92], [2.1, 0.82], [2.25, 0.72]],
  yr: [[-2.25, 1.76], [-2.19, 1.84], [-2.0, 1.87], [0.25, 1.87], [0.55, 1.75], [1.15, 1.03], [1.7, 0.96], [2.1, 0.85], [2.25, 0.74]],
  w: [[-2.25, 0.84], [-2.18, 0.9], [-1.9, 0.92], [0, 0.93], [1.6, 0.92], [2.0, 0.9], [2.15, 0.84], [2.25, 0.74]],
  tumble: 0.07,
  screen: [0.3, 1.15],
  rear: null,
  side: [-0.05, 0.85],
  pillars: [],
  wheelR: 0.31,
};

const TAXI: Spec = { ...SEDAN, roofSign: true };

export type BodyType = 'hatch' | 'sedan' | 'van' | 'taxi' | 'compact' | 'panda';
// compact and panda exist only as modelled cars (public/models/traffic.glb); the procedural stand-in is the hatch
const SPECS: Record<BodyType, Spec> = { hatch: HATCH, sedan: SEDAN, van: VAN, taxi: TAXI, compact: HATCH, panda: HATCH };

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Builds one body shell: indexed loft + capped ends, crease-shaded, with per-face colour and paint mask. */
function shell(sp: Spec) {
  const y0 = curve(sp.y0), yb = curve(sp.yb), yr = curve(sp.yr), w = curve(sp.w);
  const hl = sp.hl;
  // stations: every 8 cm plus every colour boundary, so panel edges fall on grid lines
  const xsSet = new Set<number>();
  for (let x = -hl; x <= hl + 1e-6; x += 0.08) xsSet.add(+x.toFixed(3));
  const keys = [sp.screen[0], sp.screen[1], sp.side[0], sp.side[1], ...sp.pillars.flat(), -1.3, 1.3, hl];
  if (sp.rear) keys.push(sp.rear[0], sp.rear[1]);
  for (const k of keys) if (k >= -hl && k <= hl) xsSet.add(+k.toFixed(3));
  const xs = [...xsSet].sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1] > 0.012);
  // glasshouse inset: full tumblehome over the cabin, a narrow rim over the hood and the tail
  const cabinFrom = sp.rear ? sp.rear[0] : -hl + 0.1, cabinTo = sp.screen[1];
  const inset = (x: number) => 0.08 + (sp.tumble - 0.08) * smooth(cabinTo + 0.05, cabinTo - 0.35, x) * smooth(cabinFrom - 0.05, cabinFrom + 0.35, x);
  // half ring, bottom centre → top centre (13 points)
  const half = (x: number): [number, number][] => {
    const a = y0(x), b = yb(x), r = Math.max(yr(x), b + 0.015), W = w(x);
    const gb = W - 0.065, gt = W - inset(x);
    return [
      [0, a], [W * 0.78, a], [W * 0.96, a + 0.05], [W, a + 0.22 * (b - a)], [W, a + 0.62 * (b - a)],
      [W * 0.988, b - 0.035], [W - 0.035, b], [gb, b + 0.012], [gb + (gt - gb) * 0.55, b + (r - b) * 0.55],
      [gt, r - 0.035], [gt * 0.93, r - 0.006], [gt * 0.5, r], [0, r + 0.006],
    ];
  };
  const N = 24; // full ring: half 0..12, then mirrored 11..1
  const ring = (x: number) => {
    const h = half(x);
    const out: [number, number][] = h.slice();
    for (let i = 11; i >= 1; i--) out.push([-h[i][0], h[i][1]]);
    return out;
  };
  const pos: number[] = [], idx: number[] = [], tri: { col: number; paint: number }[] = [];
  const rings = xs.map((x) => ring(x));
  xs.forEach((x, k) => { for (const [z, y] of rings[k]) pos.push(x, y, z); });
  const seg = (i: number) => (i < 12 ? i : 23 - i); // half-ring segment index of ring segment i
  const inR = (x: number, r: [number, number] | null) => !!r && x > r[0] && x < r[1];
  const classify = (x: number, y: number, z: number, j: number) => {
    if (j <= 1) return { col: TRIM, paint: 0 };
    // wheel wells
    if (j >= 2 && j <= 5) for (const wx of [1.3, -1.3]) if (Math.hypot(x - wx, y - sp.wheelR) < sp.wheelR + 0.1) return { col: ARCH, paint: 0 };
    // lamps wrapping round the corners
    if (j >= 4 && j <= 6 && x > hl - 0.2 && y > yb(x) - 0.15) return { col: LAMP, paint: 0 };
    if (j >= 4 && j <= 6 && x < -hl + 0.17 && y > yb(x) - 0.17) return { col: TAIL, paint: 0 };
    if (j === 7 || j === 8) {
      if (sp.pillars.some((p) => x > p[0] && x < p[1]) && x > sp.side[0] && x < sp.side[1]) return { col: TRIM, paint: 0 };
      if (x > sp.side[0] && x < sp.side[1]) return { col: GLASS, paint: 0 };
      return { col: 0xffffff, paint: 1 };
    }
    if (j >= 10) {
      if (x > sp.screen[0] && x < sp.screen[1]) return { col: GLASS, paint: 0 };
      if (inR(x, sp.rear)) return { col: GLASS, paint: 0 };
    }
    void z;
    return { col: 0xffffff, paint: 1 };
  };
  for (let k = 0; k + 1 < xs.length; k++) {
    for (let i = 0; i < N; i++) {
      const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + ((i + 1) % N), d = (k + 1) * N + i;
      idx.push(a, c, b, a, d, c);
      const xm = (xs[k] + xs[k + 1]) / 2;
      const p = rings[k][i], q = rings[k][(i + 1) % N];
      const cl = classify(xm, (p[1] + q[1]) / 2, (p[0] + q[0]) / 2, seg(i));
      tri.push(cl, cl);
    }
  }
  // end caps: concentric rings shrinking to the centre, so lamps and grille can be drawn on them
  const cap = (k: number, front: boolean) => {
    const base = rings[k], x = xs[k];
    let cy = 0;
    for (const r of base) cy += r[1];
    cy /= N;
    let prev = k * N;
    for (const f of [0.72, 0.42, 0.14]) {
      const start = pos.length / 3;
      for (const [z, y] of base) pos.push(x + (front ? 1 : -1) * (1 - f) * 0.025, cy + (y - cy) * f, z * f);
      for (let i = 0; i < N; i++) {
        const a = prev + i, b = prev + ((i + 1) % N), c = start + ((i + 1) % N), d = start + i;
        if (front) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
        const ym = cy + ((base[i][1] + base[(i + 1) % N][1]) / 2 - cy) * (f + 0.15);
        const zm = Math.abs((base[i][0] + base[(i + 1) % N][0]) / 2) * (f + 0.15);
        let cl = { col: 0xffffff, paint: 1 };
        if (front) {
          if (ym > yb(x) - 0.17 && zm > 0.36) cl = { col: LAMP, paint: 0 };
          else if (ym < y0(x) + 0.3 && ym > y0(x) + 0.08 && zm < 0.55) cl = { col: TRIM, paint: 0 };
        } else {
          if (ym > yb(x) - 0.2 && zm > 0.4) cl = { col: TAIL, paint: 0 };
          else if (ym < y0(x) + 0.14) cl = { col: TRIM, paint: 0 };
        }
        tri.push(cl, cl);
      }
      prev = start;
    }
    const centre = pos.length / 3;
    pos.push(x + (front ? 1 : -1) * 0.025, cy, 0);
    for (let i = 0; i < N; i++) {
      if (front) idx.push(prev + i, prev + ((i + 1) % N), centre); else idx.push(prev + i, centre, prev + ((i + 1) % N));
      tri.push({ col: front ? TRIM : 0xffffff, paint: front ? 0 : 1 });
    }
  };
  cap(xs.length - 1, true);
  cap(0, false);
  // outward winding: flip everything if the signed volume says the loft came out inside-out
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0) for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const out = toCreasedNormals(g, 0.62);
  return colourise(out, (t) => tri[t]);
}

/** Per-triangle colour + paint mask on a non-indexed geometry. */
function colourise(g: THREE.BufferGeometry, pick: (tri: number) => { col: number; paint: number }) {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3), paint = new Float32Array(n);
  const c = new THREE.Color();
  for (let v = 0; v < n; v++) {
    const p = pick(Math.floor(v / 3));
    c.setHex(p.col);
    col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
    paint[v] = p.paint;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
  return g;
}

/** A solid part (keeps its own smooth normals) in one colour. */
function part(g: THREE.BufferGeometry, hex: number, paint = 0) {
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return colourise(geo, () => ({ col: hex, paint }));
}

function wheels(sp: Spec, parts: THREE.BufferGeometry[]) {
  const r = sp.wheelR;
  const tyre = new THREE.CylinderGeometry(r, r, 0.21, 18, 1).rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.02, 14).rotateX(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.03, 8).rotateX(Math.PI / 2);
  for (const x of [1.3, -1.3]) for (const s of [1, -1]) {
    const z = s * 0.79;
    parts.push(part(tyre.clone().translate(x, r, z), TYRE));
    parts.push(part(rim.clone().translate(x, r, z + s * 0.106), RIM));
    parts.push(part(hub.clone().translate(x, r, z + s * 0.12), HUB));
  }
}

function mirrors(sp: Spec, parts: THREE.BufferGeometry[]) {
  const yb = curve(sp.yb), w = curve(sp.w);
  const x = sp.screen[1] - 0.12, y = yb(x) + 0.08;
  for (const s of [1, -1]) {
    parts.push(part(new THREE.BoxGeometry(0.11, 0.1, 0.17).translate(x, y, s * (w(x) + 0.05)), 0xffffff, 1));
    parts.push(part(new THREE.BoxGeometry(0.02, 0.07, 0.13).translate(x - 0.06, y, s * (w(x) + 0.055)), TRIM));
  }
}

const cache = new Map<string, THREE.BufferGeometry>();
/** Blender-modelled cars (public/models/cars.glb, built by tools/blender/cars.py), by object name. */
const modelled = new Map<string, THREE.BufferGeometry>();

/**
 * Loads the Blender cars. Every object becomes one geometry: each material's primitives are merged with
 * the material colour as vertex colour, and `paint` set where the material is the body paint.
 * If the file is missing the procedural cars below are used instead.
 */
export async function loadCarModels(url: string) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  for (const node of gltf.scene.children) {
    const parts: THREE.BufferGeometry[] = [];
    node.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const base = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      const groups = m.geometry.groups.length && mats.length > 1 ? m.geometry.groups : [{ start: 0, count: base.attributes.position.count, materialIndex: 0 }];
      for (const g of groups) {
        const mat = mats[g.materialIndex ?? 0] as THREE.MeshStandardMaterial;
        const geo = new THREE.BufferGeometry();
        for (const name of ['position', 'normal']) {
          const a = base.getAttribute(name) as THREE.BufferAttribute;
          geo.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(g.start * 3, (g.start + g.count) * 3), 3));
        }
        geo.applyMatrix4(m.matrixWorld);
        const isPaint = mat.name === 'paint';
        colourise(geo, () => ({ col: 0xffffff, paint: isPaint ? 1 : 0 }));
        // non-paint parts keep their material colour (already linear, as glTF stores it)
        const c = geo.getAttribute('color') as THREE.BufferAttribute;
        if (!isPaint) for (let i = 0; i < c.count; i++) c.setXYZ(i, mat.color.r, mat.color.g, mat.color.b);
        parts.push(geo);
      }
    });
    if (!parts.length) continue;
    const g = mergeGeometries(parts)!;
    g.computeBoundingSphere();
    modelled.set(node.name, g);
  }
  return modelled.size;
}

/** A Blender-modelled object loaded by `loadCarModels` (cars, street furniture), by name. */
export function getModel(name: string) { return modelled.get(name); }

/** Body + wheels + mirrors (+ roof sign for taxis, sensor kit for the network's car). */
/** True when the Blender bodies come with loose wheels (they roll and steer in the app). */
export const hasLooseWheels = () => modelled.has('wheel_L') && modelled.has('car_hatch_body');
export const WHEEL_R = 0.33;
/** wheel centres in the car's frame: x forward, z to the right */
const WHEELS: [number, number, boolean][] = [[1.3, -0.79, true], [1.3, 0.79, true], [-1.3, -0.79, false], [-1.3, 0.79, false]];

export function carGeometry(type: BodyType = 'hatch', withSensor = false, far = false) {
  const loose = hasLooseWheels() && !far;
  const named = modelled.get(withSensor ? (loose ? 'car_hero_body' : 'car_hero') : far ? `car_${type}_lo` : loose ? `car_${type}_body` : `car_${type}`) ?? modelled.get(`car_${type}`);
  if (named) return named;
  const key = `${type}:${withSensor}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const sp = SPECS[type];
  const parts: THREE.BufferGeometry[] = [shell(sp)];
  wheels(sp, parts);
  mirrors(sp, parts);
  const yr = curve(sp.yr);
  if (sp.roofSign) {
    const x = -0.35, y = yr(x);
    parts.push(part(new THREE.BoxGeometry(0.22, 0.13, 0.55).translate(x, y + 0.08, 0), SIGN));
    parts.push(part(new THREE.BoxGeometry(0.24, 0.02, 0.57).translate(x, y + 0.015, 0), TRIM));
  }
  if (withSensor) {
    // roof lidar on a low plinth, and a slim camera bar along the top of the windscreen
    const x = -0.55, y = yr(x);
    parts.push(part(new THREE.CylinderGeometry(0.24, 0.27, 0.05, 20).translate(x, y + 0.025, 0), TRIM));
    parts.push(part(new THREE.CylinderGeometry(0.15, 0.15, 0.13, 20).translate(x, y + 0.115, 0), 0x2d3035));
    parts.push(part(new THREE.CylinderGeometry(0.152, 0.152, 0.035, 20).translate(x, y + 0.13, 0), 0x5b6c7a));
    parts.push(part(new THREE.CylinderGeometry(0.13, 0.15, 0.02, 20).translate(x, y + 0.19, 0), 0x45484d));
    const bx = sp.screen[0] + 0.02;
    parts.push(part(new THREE.BoxGeometry(0.09, 0.05, 1.05).translate(bx, yr(bx) + 0.03, 0), TRIM));
  }
  const g = mergeGeometries(parts)!;
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

/**
 * Makes `paint` decide which parts take the instance (or material) colour: body panels are tinted,
 * glass, rubber, trim and lamps are not.
 */
function paintOnly<T extends THREE.Material>(mat: T, tintKey: string): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <color_pars_vertex>', '#include <color_pars_vertex>\nattribute float paint;\nvarying float vPaint;')
      .replace('#include <color_vertex>', `#include <color_vertex>
      vPaint = paint;
      #ifdef USE_INSTANCING_COLOR
        vColor.xyz = color.xyz * mix(vec3(1.0), instanceColor.xyz, paint);
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_pars_fragment>', '#include <color_pars_fragment>\nvarying float vPaint;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix(vColor, diffuseColor.rgb, vPaint);');
  };
  mat.customProgramCacheKey = () => tintKey;
  return mat;
}

/** Milan traffic: lots of white, silver and grey, some dark blue and black, the odd red. */
const FLEET = [0xf2f1ee, 0xe9e8e4, 0xc3c6c9, 0xa4a8ac, 0x5d6166, 0x2b2e33, 0x1c2a44, 0x3b4c63, 0x8d1f1f, 0xf4f3ef, 0xd9d2c3, 0x4d5a4c];
const TAXI_WHITE = 0xf3f2ee;

/** Instanced cars of several body types; each car picks its type and colour from a stable tint. */
export class Fleet {
  readonly mesh = new THREE.Group();
  /** body type → [near, far] */
  private meshes = new Map<BodyType, [THREE.InstancedMesh, THREE.InstancedMesh]>();
  /** cars further than this from the camera use the light far model */
  farFrom = 70;
  private cx = 0; private cy = 0; private cz = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private c = new THREE.Color();
  private static UP = new THREE.Vector3(0, 1, 0);

  /** loose wheels for the near cars: left-side and right-side models */
  private wheels: [THREE.InstancedMesh, THREE.InstancedMesh] | null = null;
  private wm = new THREE.Matrix4();
  private wl = new THREE.Matrix4();
  private wq = new THREE.Quaternion();
  private we = new THREE.Euler(0, 0, 0, 'YXZ');
  private wp = new THREE.Vector3();

  constructor(capacity: number, material: THREE.Material, shadows: boolean, types: BodyType[] = ['hatch'], tintPaintOnly = false) {
    if (tintPaintOnly) paintOnly(material, 'car-paint-v1');
    if (hasLooseWheels() && tintPaintOnly) {
      const wmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
      this.wheels = (['wheel_L', 'wheel_R'] as const).map((n) => {
        const im = new THREE.InstancedMesh(modelled.get(n)!, wmat, capacity * 2);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.castShadow = shadows; im.frustumCulled = false; im.count = 0;
        this.mesh.add(im);
        return im as THREE.InstancedMesh;
      }) as unknown as [THREE.InstancedMesh, THREE.InstancedMesh];
    }
    for (const t of types) {
      const pair = [false, true].map((far) => {
        const im = new THREE.InstancedMesh(carGeometry(t, false, far), material, capacity);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.castShadow = shadows;
        im.receiveShadow = shadows;
        im.frustumCulled = false;
        im.count = 0;
        im.setColorAt(0, this.c.set(0xffffff));
        this.mesh.add(im);
        return im;
      }) as [THREE.InstancedMesh, THREE.InstancedMesh];
      this.meshes.set(t, pair);
    }
  }

  /** Starts a frame; the camera position picks each car's level of detail. */
  begin(camera?: THREE.Vector3) {
    if (camera) { this.cx = camera.x; this.cy = camera.y; this.cz = camera.z; }
    for (const [a, b] of this.meshes.values()) { a.count = 0; b.count = 0; }
    if (this.wheels) { this.wheels[0].count = 0; this.wheels[1].count = 0; }
  }

  /** Shows `n` instances of every model (shader warm-up behind the loader). */
  warm(n: number) {
    for (const [a, b] of this.meshes.values()) { a.count = n; b.count = n; }
    if (this.wheels) { this.wheels[0].count = n; this.wheels[1].count = n; }
  }

  /** `roll`: wheel rotation (rad, distance / radius); `steer`: front-wheel angle (rad, + = right); `y`: the road's height. */
  add(x: number, z: number, heading: number, color: number | THREE.Color, type: BodyType = 'hatch', scale = 1, roll = 0, steer = 0, y = 0, pitch = 0) {
    const pair = this.meshes.get(type) ?? this.meshes.values().next().value!;
    const far = Math.hypot(x - this.cx, this.cy, z - this.cz) > this.farFrom;
    const im = pair[far ? 1 : 0];
    const i = im.count++;
    this.q.setFromAxisAngle(Fleet.UP, -heading);
    // (on a ramp, the car pitched with the road: about its own across axis, its nose along +x)
    if (pitch) this.q.multiply(this.wq.setFromAxisAngle(Fleet.ACROSS, pitch));
    this.p.set(x, y, z);
    this.s.setScalar(scale);
    im.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    if (typeof color === 'number') this.c.setHex(color); else this.c.copy(color);
    im.setColorAt(i, this.c);
    if (this.wheels && !far) {
      for (const [wx, wz, front] of WHEELS) {
        this.we.set(0, front ? -steer : 0, -roll);
        this.wq.setFromEuler(this.we);
        this.wl.compose(this.wp.set(wx, WHEEL_R, wz), this.wq, Fleet.ONE);
        const w = this.wheels[wz < 0 ? 0 : 1];
        w.setMatrixAt(w.count++, this.wm.multiplyMatrices(this.m, this.wl));
      }
    }
  }
  private static ONE = new THREE.Vector3(1, 1, 1);
  private static ACROSS = new THREE.Vector3(0, 0, 1);

  end() {
    for (const pair of this.meshes.values()) for (const im of pair) {
      uploadInstances(im);
    }
    if (this.wheels) for (const w of this.wheels) uploadInstances(w, w.count, false);
  }

  /** Body type for a car's tint: mostly hatchbacks and saloons, some vans, the white taxis. */
  static typeFor(t: number): BodyType {
    const u = (t * 7.31) % 1;
    return u < 0.5 ? 'hatch' : u < 0.8 ? 'sedan' : u < 0.9 ? 'van' : 'taxi';
  }

  static colorFor(t: number) {
    if (Fleet.typeFor(t) === 'taxi') return TAXI_WHITE;
    return FLEET[Math.floor(t * FLEET.length) % FLEET.length];
  }
}

/** The network-driven car: the hatchback with its sensor kit, paint in the accent colour. */
let heroModel: THREE.Object3D | null = null;
/**
 * The network's car as modelled (tools/blender/hero_outlaw.py: "Fiat 500 x Outlaw" by Subin, CC-BY):
 * real PBR materials and textures, wheels as separate nodes on their axles.
 */
export async function loadHeroModel(url: string) {
  const gltf = await new GLTFLoader().loadAsync(url);
  heroModel = gltf.scene;
  // (the hero keeps its parts as modelled: merging them saved a few draw calls on one car and the
  // wheels went wrong after a drive; the glass below is what cost a whole extra scene render)
  // glass with physical transmission makes three.js render the whole opaque scene a second time, every frame,
  // just for these windows to refract it. Plain tinted see-through glass looks the same from the chase camera.
  heroModel.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshPhysicalMaterial[]) {
      if (!(mat.transmission > 0)) continue;
      const glass = /glass/i.test(mat.name);
      mat.transmission = 0;
      mat.transparent = true;
      const lamp = /headlamp/i.test(mat.name);
      mat.opacity = glass ? (lamp ? 0.28 : 0.55) : 0.85;
      // windows: smoked glass that mirrors the street (a white pane at partial opacity reads as milky)
      if (glass && !lamp) { mat.color.setHex(0x161b20); mat.roughness = 0.04; mat.metalness = 0.4; mat.envMapIntensity = 1.6; }
      mat.depthWrite = !glass;
      mat.needsUpdate = true;
    }
  });
  // lit headlamps and tail lamps, and windows of dark tinted glass that show the cabin (carLamps.ts)
  dressHero(heroModel);
  // (?v=next&hero=atlas) its opaque parts on one material per node (models/heroAtlas.ts): about 9 draws for 35
  if (HERO_ATLAS) heroPaint = mergeHero(heroModel);
  return true;
}

/** (?v=next&hero=atlas) the hero's opaque parts merged onto one material */
export const HERO_ATLAS = NEXT && new URLSearchParams(location.search).get('hero') === 'atlas';
let heroPaint: ReturnType<typeof mergeHero> = null;

function modelledHero(color: number) {
  const root = heroModel!.clone(true);
  let paint: THREE.MeshStandardMaterial | null = null;
  const wheels: THREE.Object3D[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      // only the big parts cast shadows (badges, trims and lamps add draw calls, not visible shadow)
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      m.castShadow = m.geometry.boundingSphere!.radius > 0.6;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats as THREE.MeshStandardMaterial[]) {
        if (mat.userData.heroAtlas) continue;
        mat.envMapIntensity = 1.2;
        if (/paint/i.test(mat.name)) { paint = mat; mat.userData.base = mat.color.clone(); }
      }
    }
    if (/^hero_wheel_/.test(o.name)) {
      o.rotation.order = 'YXZ';
      o.userData.front = o.name !== 'hero_wheel_R';
      wheels.push(o);
    }
  });
  root.userData.wheels = wheels;
  root.userData.wheelR = 0.345;
  root.userData.paint = paint ?? heroPaint;
  // the body (not the wheels) on a pivot about its roll axis, a little above the ground: it pitches and rolls on
  // its springs (poseBody)
  const pivot = new THREE.Group(), inner = new THREE.Group();
  pivot.name = 'hero_body_pivot'; pivot.position.y = BODY_AXIS; inner.position.y = -BODY_AXIS;
  for (const o of [...root.children]) if (!wheels.includes(o)) inner.add(o);
  pivot.add(inner);
  root.add(pivot);
  root.userData.body = pivot;
  void color;
  return root as unknown as THREE.Mesh;
}
/** the height of the hero's roll and pitch axis (m) */
const BODY_AXIS = 0.42;

/** Pitches (+ nose up), rolls (+ roof to the right) and lifts (m) the hero's body on its wheels. */
export function poseBody(hero: THREE.Object3D, pitch: number, roll: number, heave: number) {
  const b = hero.userData.body as THREE.Object3D | undefined;
  if (!b) return;
  b.rotation.set(roll, 0, pitch);
  b.position.y = BODY_AXIS + heave;
}

export function heroMesh(color: number) {
  if (heroModel) return modelledHero(color);
  const mat = paintOnly(new THREE.MeshPhysicalMaterial({ vertexColors: true, color, roughness: 0.3, metalness: 0.1, clearcoat: 0.85, clearcoatRoughness: 0.18 }), 'hero-paint-v1');
  const mesh = new THREE.Mesh(carGeometry('hatch', true), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (hasLooseWheels()) {
    const wmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 });
    mesh.userData.wheels = WHEELS.map(([wx, wz, front]) => {
      const w = new THREE.Mesh(modelled.get(wz < 0 ? 'wheel_hero_L' : 'wheel_hero_R')!, wmat);
      w.position.set(wx, WHEEL_R, wz);
      w.rotation.order = 'YXZ';
      w.castShadow = true;
      w.userData.front = front;
      mesh.add(w);
      return w;
    });
  }
  return mesh;
}

/** Rolls the hero's wheels by the distance driven and turns the front pair with the steering. */
export function poseWheels(hero: THREE.Mesh, odo: number, steer: number) {
  const ws = hero.userData.wheels as THREE.Mesh[] | undefined;
  if (!ws) return;
  const r = (hero.userData.wheelR as number | undefined) ?? WHEEL_R;
  for (const w of ws) {
    w.rotation.y = w.userData.front ? -steer : 0; w.rotation.z = -odo / r;
    if (w.userData.y0 !== undefined) w.position.y = w.userData.y0;
  }
}

/**
 * The car you drive (src/sim/carPhysics.ts): each wheel spun by its own angle (a locked wheel stands, a spinning one
 * races), the fronts steered, and each dropped or lifted on its spring against the body. The drawn car's two rear
 * wheels are one part: they take the pair's mean.
 */
export function poseDriveWheels(hero: THREE.Object3D, car: { steer: number; wheels: { angle: number; len: number; left: boolean; front: boolean; steer?: number }[] }, rest = 0.12, scaleY = 1) {
  const ws = hero.userData.wheels as THREE.Object3D[] | undefined;
  if (!ws) return;
  const W = car.wheels;
  for (const w of ws) {
    w.userData.y0 ??= w.position.y;
    // (the drawn car's left is its +z: the simulation's +y side, its wheels 0 and 2)
    const k = !w.userData.front ? -1 : w.position.z > 0 ? 0 : 1;
    const spin = k < 0 ? (W[2].angle + W[3].angle) / 2 : W[k].angle;
    const len = k < 0 ? (W[2].len + W[3].len) / 2 : W[k].len;
    // (each front wheel at its own angle: the inner one turned more, on Ackermann's circle)
    w.rotation.y = k >= 0 ? -(W[k].steer ?? car.steer) : 0;
    w.rotation.z = -spin;
    // (the spring's travel in metres, the wheel in the model's own units: the car may be drawn at another size)
    w.position.y = w.userData.y0 - (len - rest) / scaleY;
  }
}
