import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Streets } from '../sim/streets';
import { kerbDistance, offRoad, type Raster } from '../city/streetRules';

/**
 * Small things that stand on Milan's pavements (?v=next), by rule from the street graph:
 *  - cast-iron bollards along the kerb of every street up to class 4, one every 6 m, 45 cm behind the kerb;
 *  - a litter bin on a post about every 48 m, 90 cm behind the kerb.
 * Each spot is found by measuring the kerb from the street's centre line and is kept only if a disc around it
 * is clear of everything that reads as roadway or track. Nothing here is known to the simulation, so nothing
 * may stand where a car drives: `stats.onRoad` re-counts the finished set and must be 0.
 */
export function streetLife(st: Streets, raster: Raster) {
  const bollards: number[] = [], bins: number[] = [];
  for (let i = 0; i < st.segA.length; i++) {
    const road = st.segRoad[i];
    if (st.roadClass[road] > 4 || st.roadTunnel[road]) continue;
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
        if (offRoad(raster, bx, by, 0.3) && offRoad(raster, cx + nx * (kerb + 1.5), cy + ny * (kerb + 1.5), 0.2)) bollards.push(bx, by);
        if ((Math.floor(t / 6) + i) % 8 === (side > 0 ? 2 : 6)) {
          const qx = cx + nx * (kerb + 0.95) + ux * 3, qy = cy + ny * (kerb + 0.95) + uy * 3;
          if (offRoad(raster, qx, qy, 0.45)) bins.push(qx, qy, Math.atan2(ny, nx));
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
  return { group, meshes: [bm, nm], stats: { bollards: bm.count, bins: nm.count, onRoad } };
}
