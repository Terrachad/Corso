import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Streets } from '../sim/streets';
import { kerbDistance, offRoad, type Raster } from '../city/streetRules';
import { wallIndex } from './avenueTrees';
import { KIT_Y, type StreetKitBatches } from './models/streetKit';
import type { BuildingLayer } from '../city/placement';

/**
 * Small things that stand on Milan's pavements (?v=next), by rule from the street graph:
 *  - cast-iron bollards along the kerb of every street up to class 4, one every 6 m, 45 cm behind the kerb;
 *  - a litter bin on a post about every 48 m, 90 cm behind the kerb.
 * Each spot is found by measuring the kerb from the street's centre line and is kept only if a disc around it
 * is clear of everything that reads as roadway or track. Nothing here is known to the simulation, so nothing
 * may stand where a car drives: `stats.onRoad` re-counts the finished set and must be 0.
 *
 * With the street kit (src/render/models/streetKit.ts) the rule is Milan's own, and everything is one draw:
 *  - at each end of a street that meets a junction, a concrete panettone at the corner and cast-iron posts for
 *    the next 12 m (6 m on a side street): they keep cars off the corner and the crossing, not off every kerb;
 *  - the green litter bin about every 48 m, as before;
 *  - a no-parking sign 17 m into a main street, a 30 sign at the start of a 30 km/h street;
 *  - five bike hoops in a row where the pavement is 3.6 m wide or more, about one street in four;
 *  - an edicola by a junction of main streets where the pavement is 5.6 m wide or more, standing on the pavement
 *    with no part of it or its counter on a lawn or in water, 350 m apart at least; and where the map has one (kind 6,
 *    tools/build-map.mjs "the edicole"), there, its counter turned away from the nearest roadway (`mappedEdicole`).
 * Every part of the kit goes 12 cm into the pavement, so on a ramp down to a crossing nothing floats.
 */
export function streetLife(st: Streets, raster: Raster, trunks: number[] = [], kit?: StreetKitBatches, wallList?: Float32Array, surfAt?: (x: number, z: number) => number, busStops?: ArrayLike<number>, mapped: ArrayLike<number> = []) {
  const bollards: number[] = [], bins: number[] = [];
  // tree stems (x, z): a bollard or a bin gives way to them
  const stems = new Map<number, number[]>();
  const sk = (x: number, y: number) => (Math.floor(x / 4) + 4096) * 8192 + (Math.floor(y / 4) + 4096);
  for (let i = 0; i < trunks.length; i += 2) { const k = sk(trunks[i], trunks[i + 1]); let l = stems.get(k); if (!l) stems.set(k, (l = [])); l.push(trunks[i], trunks[i + 1]); }
  const atStem = (x: number, y: number, r: number) => {
    if (!trunks.length) return false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = stems.get(sk(x + i * 4, y + j * 4));
      if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - y) < r) return true;
    }
    return false;
  };
  const useKit = !!kit && kit.kerb.has('bollard');
  if (useKit) return kitLife(st, raster, kit!, atStem, wallList, surfAt, busStops, mapped);
  for (let i = 0; i < st.segA.length; i++) {
    const road = st.segRoad[i];
    if (st.roadClass[road] > 4 || st.roadTunnel[road] || st.roadDeck?.[road]) continue;
    const a = st.segA[i], b = st.segB[i];
    const ax = st.x[a], ay = st.y[a], dx = st.x[b] - ax, dy = st.y[b] - ay;
    const len = Math.hypot(dx, dy);
    if (len < 14) continue;
    const ux = dx / len, uy = dy / len;
    // keep clear of the junction at each end
    for (let t = 7; t < len - 7; t += 6) {
      const cx = ax + ux * t, cy = ay + uy * t;
      for (const side of [1, -1]) {
        const nx = -uy * side, ny = ux * side;
        const kerb = kerbDistance(raster, cx, cy, nx, ny, 16);
        if (kerb >= 16) continue;
        const bx = cx + nx * (kerb + 0.45), by = cy + ny * (kerb + 0.45);
        // a pavement at least a metre and a half wide, or the post would block it
        if (!atStem(bx, by, 1.1) && offRoad(raster, bx, by, 0.3) && offRoad(raster, cx + nx * (kerb + 1.5), cy + ny * (kerb + 1.5), 0.2)) bollards.push(bx, by);
        if ((Math.floor(t / 6) + i) % 8 === (side > 0 ? 2 : 6)) {
          const qx = cx + nx * (kerb + 0.95) + ux * 3, qy = cy + ny * (kerb + 0.95) + uy * 3;
          if (!atStem(qx, qy, 1.5) && offRoad(raster, qx, qy, 0.45)) bins.push(qx, qy, Math.atan2(ny, nx));
        }
      }
    }
  }
  const strip = (g: THREE.BufferGeometry) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; };
  const iron = new THREE.MeshStandardMaterial({ color: 0x1d2420, roughness: 0.5, metalness: 0.55 });
  const bollardGeo = mergeGeometries([
    strip(new THREE.CylinderGeometry(0.05, 0.065, 0.92, 8).translate(0, 0.46 + 0.15, 0)),
    strip(new THREE.CylinderGeometry(0.085, 0.095, 0.16, 8).translate(0, 0.08 + 0.15, 0)),
    strip(new THREE.SphereGeometry(0.075, 8, 6).translate(0, 1.1, 0)),
  ])!;
  const binGeo = mergeGeometries([
    strip(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 6).translate(0, 0.62 + 0.15, 0)),
    strip(new THREE.CylinderGeometry(0.2, 0.17, 0.52, 10).translate(0.24, 0.95, 0)),
    strip(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 10).translate(0.24, 1.24, 0)),
  ])!;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  let onRoad = 0;
  const bm = new THREE.InstancedMesh(bollardGeo, iron, Math.max(1, bollards.length / 2));
  for (let k = 0; k < bollards.length; k += 2) { bm.setMatrixAt(k / 2, m4.compose(p.set(bollards[k], 0, bollards[k + 1]), q.identity(), s)); if (raster.isRoad(bollards[k], bollards[k + 1])) onRoad++; }
  bm.count = bollards.length / 2;
  const nm = new THREE.InstancedMesh(binGeo, new THREE.MeshStandardMaterial({ color: 0x24402e, roughness: 0.6, metalness: 0.3 }), Math.max(1, bins.length / 3));
  for (let k = 0; k < bins.length; k += 3) { nm.setMatrixAt(k / 3, m4.compose(p.set(bins[k], 0, bins[k + 1]), q.setFromAxisAngle(up, -bins[k + 2]), s)); if (raster.isRoad(bins[k], bins[k + 1])) onRoad++; }
  nm.count = bins.length / 3;
  bm.castShadow = nm.castShadow = true;
  const group = new THREE.Group();
  group.add(bm, nm);
  return { group, meshes: [bm, nm], stats: { bollards: bm.count, bins: nm.count, onRoad }, taken: [] as number[] };
}

// the ground's surface ids (src/city/build.worker.ts): 3 sidewalks, plazas and parking (parking reads as roadway to
// the raster), 5 the footpaths' network, 2 parks, pitches and gardens, 4 water. The sidewalk is a band of a few
// metres along the kerb; behind it the ground is 0 (kerbs, paths and the city's base are 0 too).
const PAVED = new Set([3, 5]), SOFT = new Set([2, 4]);

/** The kit's rule (see streetLife). Without `surfAt` no kiosk is placed: room and no wall alone put one on a park's
 *  lawn (review/n5-kit-sheet.jpg). */
function kitLife(st: Streets, raster: Raster, kit: StreetKitBatches, atStem: (x: number, y: number, r: number) => boolean, wallList?: Float32Array, surfAt?: (x: number, z: number) => number, busStops: ArrayLike<number> = [], mapped: ArrayLike<number> = []) {
  const walls = wallList ? wallIndex(wallList) : null;
  const degree = new Uint8Array(st.count);
  for (let i = 0; i < st.segA.length; i++) { if (degree[st.segA[i]] < 250) degree[st.segA[i]]++; if (degree[st.segB[i]] < 250) degree[st.segB[i]]++; }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const stats = { bollards: 0, panettoni: 0, bins: 0, racks: 0, edicole: 0, signs: 0, onRoad: 0 };
  const kiosks: number[] = [], taken: number[] = [];
  // (the map's own edicole first: the rule's keep their distance from them)
  for (let k = 0; k + 2 < mapped.length; k += 3) {
    kit.tall.add('edicola', m4.compose(p.set(mapped[k], KIT_Y, mapped[k + 1]), q.setFromAxisAngle(up, mapped[k + 2]), one));
    kiosks.push(mapped[k], mapped[k + 1]);
    stats.edicole++;
  }
  const put = (part: string, x: number, y: number, turn: number) => {
    kit.kerb.add(part, m4.compose(p.set(x, KIT_Y, y), q.setFromAxisAngle(up, turn), one));
    taken.push(x, y);
    if (raster.isRoad(x, y)) stats.onRoad++;
  };
  // (clear of the houses by `r`: where the pavement is narrower than the spot behind the kerb, a part set at it would
  // stand in a house front)
  const clear = (x: number, y: number, r: number) => !walls || (!walls.inside(x, y) && walls.dist(x, y, r + 0.5) >= r);
  for (let i = 0; i < st.segA.length; i++) {
    const road = st.segRoad[i], cls = st.roadClass[road];
    if (cls > 4 || st.roadTunnel[road] || st.roadDeck?.[road]) continue;
    const a = st.segA[i], b = st.segB[i];
    const ax = st.x[a], ay = st.y[a], dx = st.x[b] - ax, dy = st.y[b] - ay;
    const len = Math.hypot(dx, dy);
    if (len < 14) continue;
    const ux = dx / len, uy = dy / len;
    const ends: [boolean, number, number][] = [[degree[a] >= 3, 0, 1], [degree[b] >= 3, len, -1]];
    for (const side of [1, -1]) {
      const nx = -uy * side, ny = ux * side;
      // a spot `back` metres behind the kerb at t along the street, on this side (null: no kerb found)
      const at = (t: number, back: number): [number, number] | null => {
        const cx = ax + ux * t, cy = ay + uy * t;
        const kerb = kerbDistance(raster, cx, cy, nx, ny, 16);
        return kerb >= 16 ? null : [cx + nx * (kerb + back), cy + ny * (kerb + back)];
      };
      // room behind the kerb: the pavement is clear of roadway out to `depth`, and no house front stands in it
      const room = (t: number, depth: number, r: number) => {
        const c = at(t, depth / 2);
        return !!c && offRoad(raster, c[0], c[1], r) && (!walls || (walls.dist(c[0], c[1], depth) >= depth / 2 + 0.6 && !walls.inside(c[0], c[1]))) ? c : null;
      };
      for (const [junction, from, dir] of ends) {
        if (!junction) continue;
        const dome = at(from + dir * 6.5, 0.5);
        if (dome && len > 24 && !atStem(dome[0], dome[1], 1.2) && offRoad(raster, dome[0], dome[1], 0.42) && clear(dome[0], dome[1], 0.42)) { put('panettone', dome[0], dome[1], (i * 2.4) % 6.28); stats.panettoni++; }
        for (let k = 0, n = cls <= 3 ? 4 : 2; k < n && 9.5 + k * 3 < len / 2; k++) {
          const t = from + dir * (9.5 + k * 3);
          const s = at(t, 0.45), w = at(t, 1.5);
          if (s && w && !atStem(s[0], s[1], 1.1) && offRoad(raster, s[0], s[1], 0.3) && offRoad(raster, w[0], w[1], 0.2) && clear(s[0], s[1], 0.15)) { put('bollard', s[0], s[1], 0); stats.bollards++; }
        }
      }
      // signs face the traffic that passes them: on this side it runs along +u (side 1) or -u
      const face = -Math.atan2(uy * side, ux * side);
      const starts = side > 0 ? ends[0] : ends[1];
      if (starts[0] && len > 40) {
        const limit = st.roadLimit[road];
        const part = limit > 0 && limit <= 30.5 / 3.6 ? 'sign_trenta' : cls <= 3 && (i + (side > 0 ? 0 : 1)) % 3 === 0 ? 'sign_sosta' : '';
        const s = part ? at(starts[1] + starts[2] * 17, 0.5) : null;
        if (s && !atStem(s[0], s[1], 1.2) && offRoad(raster, s[0], s[1], 0.3) && clear(s[0], s[1], 0.15)) { put(part, s[0], s[1], face); stats.signs++; }
      }
      for (let t = 7; t < len - 7; t += 6) {
        if ((Math.floor(t / 6) + i) % 8 !== (side > 0 ? 2 : 6)) continue;
        const s = at(t + 3, 0.95);
        if (s && !atStem(s[0], s[1], 1.5) && offRoad(raster, s[0], s[1], 0.45) && clear(s[0], s[1], 0.3)) { put('bin', s[0], s[1], -Math.atan2(ny, nx)); stats.bins++; }
      }
      // bike hoops along the kerb, mid-street
      if (walls && len > 44 && (i * 7 + (side > 0 ? 0 : 3)) % 8 === 0) {
        const c = room(len / 2, 3.6, 1.5);
        const s = c ? at(len / 2, 1.25) : null;
        if (s && !atStem(s[0], s[1], 2.6) && offRoad(raster, s[0], s[1], 1.1)) { put('rack', s[0], s[1], -Math.atan2(uy, ux)); stats.racks++; }
      }
      // an edicola by a junction of main streets, its counter to the walkers (away from the kerb)
      if (surfAt && walls && cls <= 2 && len > 40) for (const [junction, from, dir] of ends) {
        if (!junction) continue;
        const t = from + dir * 21;
        const c = room(t, 5.6, 2.2);
        const s = c ? at(t, 2.1) : null;
        if (!s || atStem(s[0], s[1], 3.4) || !offRoad(raster, s[0], s[1], 2.0)) continue;
        // it stands on the pavement, and no part of it (the plinth is 2.7 by 2.1 m: a ring of 1.9 m holds its corners)
        // nor the walkers at its counter, 2.4 m further from the kerb, is on a lawn or in water
        let paved = PAVED.has(surfAt(s[0], s[1])) && !SOFT.has(surfAt(s[0] + nx * 2.4, s[1] + ny * 2.4));
        for (let k = 0; k < 12 && paved; k++) paved = !SOFT.has(surfAt(s[0] + Math.cos(k * 0.5236) * 1.9, s[1] + Math.sin(k * 0.5236) * 1.9));
        if (!paved) continue;
        // and 15 m from a mapped bus stop (in decimetres), whose shelter it would crowd
        let clear = true;
        for (let k = 0; k < busStops.length && clear; k += 2) clear = Math.hypot(busStops[k] / 10 - s[0], busStops[k + 1] / 10 - s[1]) >= 15;
        if (!clear) continue;
        let far = true;
        for (let k = 0; k < kiosks.length && far; k += 2) if (Math.hypot(kiosks[k] - s[0], kiosks[k + 1] - s[1]) < 350) far = false;
        if (!far) continue;
        kiosks.push(s[0], s[1]);
        kit.tall.add('edicola', m4.compose(p.set(s[0], KIT_Y, s[1]), q.setFromAxisAngle(up, Math.atan2(nx, ny)), one));
        if (raster.isRoad(s[0], s[1])) stats.onRoad++;
        stats.edicole++;
      }
    }
  }
  // (`taken`: where the kit's kerbside parts and kiosks stand, for what is placed after them, ./streetScene.ts)
  for (let k = 0; k < kiosks.length; k += 2) for (let c = 0; c < 6; c++) taken.push(kiosks[k] + Math.cos(c * 1.047) * 1.5, kiosks[k + 1] + Math.sin(c * 1.047) * 1.5);
  return { group: new THREE.Group(), meshes: [] as THREE.InstancedMesh[], stats, taken };
}

/**
 * The edicole the map draws where they stand (a building of kind 6: tools/build-map.mjs, "the edicole"), for
 * `streetLife`: x, z and the turn that puts the counter away from the nearest roadway (`isRoad`, within 12 m), as
 * the rule's own edicole stand; with no roadway near, along the footprint's longer side.
 */
export function mappedEdicole(b: BuildingLayer, isRoad: (x: number, y: number) => boolean): number[] {
  const out: number[] = [];
  if (!b.kind) return out;
  for (let i = 0, k = 0; i < b.rings.length; k++) {
    const st = b.rings[i], n = b.rings[i + 1];
    i += 3 + b.rings[i + 2];
    if ((b.kind[k] & 7) !== 6) continue;
    let x = 0, z = 0, lx = 1, lz = 0, ll = 0;
    for (let q = 0; q < n; q++) {
      const ax = b.coords[(st + q) * 2] / 10, az = b.coords[(st + q) * 2 + 1] / 10, bx = b.coords[(st + ((q + 1) % n)) * 2] / 10, bz = b.coords[(st + ((q + 1) % n)) * 2 + 1] / 10;
      x += ax; z += az;
      const l = Math.hypot(bx - ax, bz - az);
      if (l > ll) { ll = l; lx = (bx - ax) / l; lz = (bz - az) / l; }
    }
    x /= n; z /= n;
    let best = Infinity, nx = -lz, nz = lx;
    for (let d = 0; d < 24; d++) {
      const dx = Math.cos((d / 24) * 2 * Math.PI), dz = Math.sin((d / 24) * 2 * Math.PI);
      for (let r = 1; r <= 12 && r < best; r += 0.25) if (isRoad(x + dx * r, z + dz * r)) { best = r; nx = -dx; nz = -dz; break; }
    }
    out.push(x, z, Math.atan2(nx, nz));
  }
  return out;
}
