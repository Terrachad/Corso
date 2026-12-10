// Car lamps and car glass, for the traffic models and the hero.
//
// The imported models name their parts in Italian, Portuguese or English. Here each material is read by name and
// becomes what it is on a real car:
// - the lamp housings glow (headlamps warm white, tail lamps red), faintly by day and fully at night;
// - the lamp lenses are clear, so the housing shows through instead of a black pane;
// - the windows are dark tinted glass with a real Fresnel reflection: dark looking straight in, the street and the
//   sky mirrored at a grazing angle;
// - alpha-cut parts (grilles, badges) stay cut-outs instead of turning into glass.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';

export type CarPart = 'window' | 'lens' | 'redLens' | 'head' | 'tail' | 'cutout' | 'other';

const LENS = /vetro_fanali|light_?glass|lightglass|headlamp_glass|^light\d/i;
const RED_LENS = /vidros_vermelh/i;
const HEAD = /fari_?ant|headlight|head_light|headlamp_refl|farol/i;
const TAIL = /luci_?poster|brake|rearlight|spoilerlight|vermelho_?1$/i;
const WINDOW = /glass|vetro|vidro|window|windscreen|finestr|cristal/i;
/** indicators and reversing lamps: lenses that stay unlit */
const UNLIT = /indic|indiact|blinker|reverse/i;

/** what a material is on the car, from its name and its alpha */
export function partOf(mat: THREE.Material): CarPart {
  const m = mat as THREE.MeshStandardMaterial;
  const n = m.name ?? '';
  if (UNLIT.test(n)) return m.transparent || m.opacity < 0.99 ? 'lens' : 'other';
  if (RED_LENS.test(n)) return 'redLens';
  if (LENS.test(n)) return 'lens';
  if (HEAD.test(n)) return 'head';
  if (TAIL.test(n)) return 'tail';
  if (WINDOW.test(n)) return 'window';
  const seeThrough = m.transparent || m.opacity < 0.99 || m.alphaTest > 0 || (m.alphaMap != null && !m.map);
  if (seeThrough) return m.map ? 'cutout' : 'window';
  return 'other';
}

// lamps light up with the night: [by day, at night] emissive intensity
const HEAD_GLOW: [number, number] = [0.18, 2.6];
const TAIL_GLOW: [number, number] = [0.0, 1.7];
const lamps: { mat: THREE.MeshStandardMaterial; day: number; night: number }[] = [];

const nightListeners: ((n: number) => void)[] = [];
let night = 0;
/** Calls `fn` with the time of day (0 day, 1 night) now and whenever it changes: for lamps that are not a material of their own. */
export function onCarNight(fn: (n: number) => void) { nightListeners.push(fn); fn(night); }

/** Sets every car lamp for the time of day (0 day, 1 night). */
export function setCarNight(n: number) {
  night = n;
  for (const l of lamps) l.mat.emissiveIntensity = l.day + (l.night - l.day) * n;
  for (const fn of nightListeners) fn(n);
}

/** Window glass for the far copies of the traffic models (no cabin is drawn there, so it stays opaque). */
export const carGlass = new THREE.MeshPhysicalMaterial({
  name: 'car-glass', color: 0x0c1013, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
  ior: 1.52, specularIntensity: 1, envMapIntensity: 1.5,
});
/** Window glass for the near copies: tinted and see-through onto the cabin built below. Its reflection is drawn
 *  at partial opacity, so the environment is turned up to keep the street in the glass. */
export const carGlassClear = new THREE.MeshPhysicalMaterial({
  name: 'car-glass-clear', color: 0x0b0f12, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
  ior: 1.52, specularIntensity: 1, envMapIntensity: 2.6, transparent: true, opacity: 0.6, depthWrite: false,
});

// The cabin: the traffic models were cut down to their outside, so behind clear glass there would be nothing,
// and through the far window the street. Every model gets the same simple cabin, fitted to its glass: a dark
// lining (drawn from inside only, so it hides the far side), two front seats and a rear bench with headrests, a
// dashboard and a steering wheel on the left (Italian cars). Seen through tinted glass from the street it is all
// that a cabin is.
const lining = new THREE.MeshStandardMaterial({ name: 'cabin-lining', color: 0x2a2826, roughness: 0.92, side: THREE.BackSide });
const fabric = new THREE.MeshStandardMaterial({ name: 'cabin-seat', color: 0x2c2b2a, roughness: 0.88 });
const trim = new THREE.MeshStandardMaterial({ name: 'cabin-dash', color: 0x141414, roughness: 0.6 });

function box(w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tilt) g.rotateZ(tilt);
  return g.translate(x, y, z);
}

/** The shape of a car's glasshouse, read from its window vertices (car frame: x forward, y up, z to the right). */
export interface GlassProfile {
  /** rear and front ends of the glass, at the belt line */
  x0: number; x1: number;
  /** belt line (lowest glass) and roof line (highest glass) */
  belt: number; roof: number;
  /** where the rear window and the windscreen meet the roof */
  xRearTop: number; xFrontTop: number;
  /** half widths at the belt and at the roof, and the centre line */
  halfBelt: number; halfTop: number; cz: number;
}

/** Reads the glasshouse from the window vertices (null when there is too little glass to fit a cabin). */
export function glassProfile(points: THREE.Vector3[]): GlassProfile | null {
  if (points.length < 12) return null;
  const b = new THREE.Box3().setFromPoints(points);
  const cz = (b.max.z + b.min.z) / 2, roof = b.max.y;
  // the roof edge of the glass: where the windscreen and the rear window meet the roof
  const band = roof - 0.12;
  let xr = Infinity, xf = -Infinity, zt = 0;
  for (const p of points) if (p.y >= band) { xr = Math.min(xr, p.x); xf = Math.max(xf, p.x); zt = Math.max(zt, Math.abs(p.z - cz)); }
  if (!(xf - xr > 0.4)) return null;
  // the belt line from the side windows alone (between the two roof edges): some models share their window
  // material with lamp lenses or a low rear panel, which sit lower and further out
  let belt = Infinity;
  for (const p of points) if (p.x > xr + 0.1 && p.x < xf - 0.1) belt = Math.min(belt, p.y);
  if (!Number.isFinite(belt) || roof - belt < 0.25) return null;
  const keep = new THREE.Box3();
  for (const p of points) if (p.y >= belt - 0.03 && p.x > xr - 1.0 && p.x < xf + 1.2) keep.expandByPoint(p);
  return {
    x0: keep.min.x, x1: keep.max.x, belt, roof, xRearTop: xr, xFrontTop: xf,
    halfBelt: (keep.max.z - keep.min.z) / 2, halfTop: zt, cz,
  };
}

/**
 * A cabin fitted inside a car's glasshouse. The lining follows the glass (windscreen and rear window rake
 * included), set in from it, so no part of it can show outside the car. One merged geometry per material.
 */
export function cabinFor(g: GlassProfile): { geometry: THREE.BufferGeometry; material: THREE.Material }[] {
  const { belt, cz } = g;
  const top = g.roof - 0.07, floor = belt - 0.55;
  const x0 = g.x0 + 0.06, x1 = g.x1 - 0.08, L = x1 - x0;
  const wb = g.halfBelt * 0.86, wt = Math.min(g.halfTop * 0.84, wb);
  const xr = Math.min(g.xRearTop + 0.07, (x0 + x1) / 2 - 0.2), xf = Math.max(g.xFrontTop - 0.07, xr + 0.4);
  const pts: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    pts.push(new THREE.Vector3(x0, floor, cz + s * wb), new THREE.Vector3(x1, floor, cz + s * wb));
    pts.push(new THREE.Vector3(x0, belt, cz + s * wb), new THREE.Vector3(x1, belt, cz + s * wb));
    pts.push(new THREE.Vector3(xr, top, cz + s * wt), new THREE.Vector3(xf, top, cz + s * wt));
  }
  const shell = new ConvexGeometry(pts);
  // the height of the lining's roof line over a point along the car: under the raked glass it comes down
  const ceil = (x: number) => x < xr ? belt + (top - belt) * Math.max(0, (x - x0) / Math.max(0.05, xr - x0))
    : x > xf ? belt + (top - belt) * Math.max(0, (x1 - x) / Math.max(0.05, x1 - xf)) : top;
  const cushion = belt - 0.33;
  const seatW = Math.min(0.5, wb * 0.8);
  const seats: THREE.BufferGeometry[] = [];
  const front = x0 + 0.47 * L, rear = x0 + 0.18 * L;
  const backF = Math.min(belt + 0.2, ceil(front) - 0.22), restF = Math.min(belt + 0.38, ceil(front - 0.09) - 0.05);
  const backR = Math.min(belt + 0.16, ceil(rear) - 0.18), restR = Math.min(belt + 0.32, ceil(rear - 0.05) - 0.05);
  for (const side of [-1, 1]) {
    const z = cz + side * wb * 0.5;
    seats.push(box(0.5, 0.14, seatW, front + 0.22, cushion - 0.07, z));                                         // cushion
    seats.push(box(0.12, backF - cushion, seatW * 0.92, front - 0.04, (cushion + backF) / 2, z, 0.18));          // back, raked
    if (restF - backF > 0.08) seats.push(box(0.1, restF - backF - 0.02, seatW * 0.55, front - 0.09, (backF + restF) / 2 + 0.01, z, 0.1)); // headrest
    if (restR - backR > 0.08) seats.push(box(0.1, restR - backR - 0.02, seatW * 0.5, rear - 0.05, (backR + restR) / 2 + 0.01, z, 0.12));
  }
  seats.push(box(0.45, 0.14, wb * 1.8, rear + 0.24, cushion - 0.07, cz));                                         // rear bench
  seats.push(box(0.12, backR - cushion, wb * 1.8, rear, (cushion + backR) / 2, cz, 0.2));
  // dashboard under the windscreen, and the wheel on the left
  const dashTop = Math.min(belt + 0.02, ceil(x1 - 0.06) - 0.03);
  const dash: THREE.BufferGeometry[] = [box(0.34, dashTop - floor - 0.2, wb * 1.96, x1 - 0.23, (dashTop + floor + 0.2) / 2, cz)];
  const wheel = new THREE.TorusGeometry(0.18, 0.025, 6, 20).rotateY(Math.PI / 2).rotateZ(-0.45);
  dash.push(wheel.translate(x1 - 0.47, belt - 0.02, cz - wb * 0.5));
  return [
    { geometry: shell, material: lining },
    { geometry: mergeGeometries(seats.map((s) => s.toNonIndexed()))!, material: fabric },
    { geometry: mergeGeometries(dash.map((s) => s.toNonIndexed()))!, material: trim },
  ];
}

const redLensMat = new THREE.MeshPhysicalMaterial({
  name: 'car-red-lens', color: 0x8e1212, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
  transparent: true, opacity: 0.6, depthWrite: false,
});

function lit(src: THREE.MeshStandardMaterial, color: number, glow: [number, number], useMap: boolean) {
  const m = src.clone();
  m.emissive.setHex(color);
  if (useMap && m.map) m.emissiveMap = m.map;
  m.emissiveIntensity = glow[0];
  m.toneMapped = true;
  lamps.push({ mat: m, day: glow[0], night: glow[1] });
  return m;
}

function lensOf(src: THREE.MeshStandardMaterial) {
  const m = src.clone();
  m.transparent = true;
  m.opacity = Math.min(m.opacity, 0.22);
  m.roughness = 0.02;
  m.metalness = 0;
  m.color.setHex(0xffffff);
  m.depthWrite = false;
  m.envMapIntensity = 1.4;
  return m;
}

const cache = new Map<string, THREE.Material>();

/**
 * The material a traffic car draws for one of its imported materials. The same source material always gives the
 * same result, so parts that shared a material still merge into one draw.
 */
export function trafficMaterial(mat: THREE.Material, withCabin = false, lamps = true): THREE.Material {
  // near copies have a cabin behind their glass, so their windows can be clear
  const part = partOf(mat);
  if (part === 'window') return withCabin ? carGlassClear : carGlass;
  // parked cars keep their lamps dark: housings stay as modelled, behind the clear lens
  if (!lamps && (part === 'head' || part === 'tail')) return mat;
  const hit = cache.get(mat.uuid);
  if (hit) return hit;
  const src = mat as THREE.MeshStandardMaterial;
  let out: THREE.Material;
  switch (part) {
    case 'redLens': out = redLensMat; break;
    case 'lens': out = lensOf(src); break;
    case 'head': out = lit(src, 0xfff1dc, HEAD_GLOW, false); break;
    case 'tail': out = lit(src, src.map ? 0xffffff : 0xff2414, TAIL_GLOW, true); break;
    case 'cutout': {
      const m = src.clone();
      m.transparent = false; m.opacity = 1; m.alphaTest = 0.5; m.depthWrite = true;
      out = m; break;
    }
    default: out = mat;
  }
  cache.set(mat.uuid, out);
  return out;
}

/**
 * The hero's lamps and glass, set on its own materials (it has a cabin, so its windows stay see-through).
 * Call once on the loaded model, after its transmission is turned off.
 */
export function dressHero(root: THREE.Object3D) {
  const done = new Set<string>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((mat) => {
      if (done.has(mat.uuid)) return mat;
      const src = mat as THREE.MeshPhysicalMaterial;
      const part = partOf(mat);
      let out: THREE.Material = mat;
      if (part === 'head') out = lit(src, 0xfff1dc, HEAD_GLOW, false);
      else if (part === 'tail') out = lit(src, src.map ? 0xffffff : 0xff2414, TAIL_GLOW, true);
      else if (part === 'window') {
        src.color.setHex(0x0e1316);
        src.metalness = 0;
        src.roughness = 0.03;
        if ('clearcoat' in src) { src.clearcoat = 1; src.clearcoatRoughness = 0.03; src.specularIntensity = 1; src.ior = 1.52; }
        src.transparent = true;
        src.opacity = 0.62;
        src.depthWrite = false;
        src.needsUpdate = true;
      }
      done.add(out.uuid);
      return out;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0];
  });
}
