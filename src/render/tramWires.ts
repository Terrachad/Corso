import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { offRoad, type Raster } from '../city/streetRules';
import { KIT_Y, type StreetKitBatches } from './models/streetKit';
import type { Footprints } from '../city/placement';

/**
 * Milan's tram overhead, by rule from the tracks the trams run on (?v=next):
 *  - a contact wire 5.5 m over the centre of every track;
 *  - every 32 m along a track, a steel pole on each side where there is pavement within 13 m: the first spot,
 *    walking out from the track, where a pole's foot is clear of every surface that reads as roadway or track.
 *    Poles closer than 3 m to one already standing are shared;
 *  - a span wire from each pole's head to the contact wire;
 *  - (with the street kit) at every second pole a lantern hung from the span wire, over the lane between the pole
 *    and the track: tram streets are lit from their own overhead, as Milan's are, and take no lamp posts.
 * Nothing stands on asphalt, setts or a tram bed: every pole is tested against the same raster the signals and
 * lamps use, and `stats.onRoad` re-counts the finished poles (it must be 0).
 * With the houses (src/city/placement.ts): the walk out from the track stops at the first house in its way. Where
 * that house stands taller than the pole's head, the span is anchored on its facade, as Milan's are on many
 * streets, and no pole is planted; a lower house leaves that side without a span. A span that would cross a wall
 * at its height is not hung, and its pole is not planted: a pole and its span go together.
 */
export function tramOverhead(lines: number[][], raster: Raster, taken: [number, number][], kit?: StreetKitBatches, houses?: Footprints) {
  const WIRE = 5.5, HEAD = 7.0, STEP = 32;
  const seg: number[] = [];
  const poles: [number, number, number][] = []; // x, z, heading
  /** hung lanterns: x, y of the wire they hang from, z */
  const lamps: number[] = [];
  let station = 0;
  const stats = { wallAnchors: 0, noSpan: 0 };
  const grid = new Map<number, [number, number][]>();
  const key = (x: number, z: number) => (Math.floor(x / 3) + 4096) * 8192 + (Math.floor(z / 3) + 4096);
  const near = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get(key(x + i * 3, z + j * 3));
      if (l) for (const p of l) if (Math.hypot(p[0] - x, p[1] - z) < 3) return p;
    }
    return null;
  };
  const put = (x: number, z: number) => { const k = key(x, z); let l = grid.get(k); if (!l) grid.set(k, (l = [])); const p: [number, number] = [x, z]; l.push(p); return p; };
  for (const t of taken) put(t[0], t[1]);

  for (const l of lines) {
    let carry = STEP * 0.5;
    for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      seg.push(ax, WIRE, az, bx, WIRE, bz);
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let s = carry; s < len; s += STEP) {
        const px = ax + ux * s, pz = az + uz * s;
        station++;
        for (const side of [1, -1]) {
          const nx = -uz * side, nz = ux * side;
          // (with the houses: the first wall the span would meet at its heights, raised storeys over the pavement
          // included, and the first house standing on the ground; the pole stands in the open before both)
          let wallAt = 14, groundAt = 14;
          if (houses) {
            const t = houses.firstWall(px, pz, px + nx * 14, pz + nz * 14, WIRE, HEAD);
            if (t >= 0) wallAt = t * 14;
            for (let d = 0; d < wallAt; d += 0.2) if (houses.at(px + nx * d, pz + nz * d) >= 0) { groundAt = d; break; }
          }
          const stop = Math.min(wallAt, groundAt);
          let spot: [number, number] | null = null;
          for (let d = 2.4; d <= 13 && d + 0.55 < stop; d += 0.4) {
            const x = px + nx * d, z = pz + nz * d;
            if (offRoad(raster, x, z, 0.45)) { spot = [x + nx * 0.25, z + nz * 0.25]; break; }
          }
          // (and its shaft clear of anything overhead, up to its head)
          if (spot && houses && !houses.clear(spot[0], spot[1], 0.3, 0, HEAD + 0.2)) spot = null;
          if (!spot && houses && stop < 13.5) {
            // no room for a pole before the house: the span is anchored on its facade if it stands at the span's height
            const ax = px + nx * (stop - 0.05), az = pz + nz * (stop - 0.05);
            const k = houses.at(px + nx * (stop + 0.1), pz + nz * (stop + 0.1), HEAD - 0.4, HEAD - 0.1);
            if (k < 0 || stop < 2) { stats.noSpan++; continue; }
            const mx = (ax + px) / 2, mz = (az + pz) / 2, my = (HEAD + WIRE) / 2 - 0.22;
            seg.push(ax, HEAD - 0.25, az, mx, my, mz, mx, my, mz, px, WIRE + 0.05, pz);
            stats.wallAnchors++;
            continue;
          }
          if (!spot || !offRoad(raster, spot[0], spot[1], 0.3)) continue;
          const shared = near(spot[0], spot[1]);
          // (the span from the pole's head down to the contact wire: clear of every wall at its height)
          const head = shared ?? spot;
          if (houses && houses.firstWall(head[0], head[1], px, pz, WIRE, HEAD) >= 0) { stats.noSpan++; continue; }
          const at = shared ?? put(spot[0], spot[1]);
          if (!shared) poles.push([at[0], at[1], Math.atan2(nz, nx)]);
          // span wire: from the pole's head down to the contact wire, with a little sag
          const mx = (at[0] + px) / 2, mz = (at[1] + pz) / 2, my = (HEAD + WIRE) / 2 - 0.22;
          seg.push(at[0], HEAD - 0.25, at[1], mx, my, mz, mx, my, mz, px, WIRE + 0.05, pz);
          // a lantern on this span, 0.42 of the way from the pole to the track, where the span is long enough to
          // carry it clear of both; sides alternate from station to station, and no two hang within 24 m
          const reach = Math.hypot(px - at[0], pz - at[1]);
          if (kit && reach > 4.5 && side === (station % 2 ? 1 : -1)) {
            const lx = at[0] + (px - at[0]) * 0.42, lz = at[1] + (pz - at[1]) * 0.42, ly = HEAD - 0.25 + (my - (HEAD - 0.25)) * 0.84;
            let free = true;
            for (let q = 0; q < lamps.length && free; q += 3) if (Math.hypot(lamps[q] - lx, lamps[q + 2] - lz) < 24) free = false;
            if (free) lamps.push(lx, ly, lz);
          }
        }
      }
      carry = (carry - len) % STEP;
      if (carry < 0) carry += STEP;
    }
  }

  const group = new THREE.Group();
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const wireMat = new THREE.LineBasicMaterial({ color: 0x15171a, transparent: true, opacity: 0.85 });
  // a wire is always one pixel wide on screen, so far ones are thinned by fading instead
  wireMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWireDist;').replace('#include <project_vertex>', '#include <project_vertex>\nvWireDist = -mvPosition.z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWireDist;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= clamp(38.0 / max(vWireDist, 1.0), 0.0, 1.0) * (1.0 - smoothstep(380.0, 520.0, vWireDist));');
  };
  const wires = new THREE.LineSegments(wireGeo, wireMat);
  wires.matrixAutoUpdate = false;
  wires.frustumCulled = false;
  group.add(wires);

  // the pole: a tapered steel tube on a cast base, a ball finial, in the grey-green of the city's street iron
  const parts = [
    new THREE.CylinderGeometry(0.075, 0.11, HEAD, 10).translate(0, HEAD / 2, 0),
    new THREE.CylinderGeometry(0.15, 0.19, 0.9, 10).translate(0, 0.45, 0),
    new THREE.SphereGeometry(0.1, 8, 6).translate(0, HEAD + 0.06, 0),
  ].map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; });
  const poleGeo = mergeGeometries(parts)!;
  const poleMesh = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x39423d, roughness: 0.55, metalness: 0.5 }), Math.max(1, poles.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1);
  let onRoad = 0;
  poles.forEach(([x, z], i) => {
    poleMesh.setMatrixAt(i, m4.compose(p.set(x, 0, z), q, s1));
    kit?.tall.add('tram_pole', m4.compose(p.set(x, KIT_Y, z), q, s1));
    if (raster.isRoad(x, z)) onRoad++;
  });
  poleMesh.count = poles.length;
  poleMesh.castShadow = true;
  // (with the kit the poles are drawn from its batch; this mesh then only holds where they stand)
  if (kit?.tall.has('tram_pole')) poleMesh.visible = false;
  group.add(poleMesh);
  const hung: number[] = [];
  if (kit?.tall.has('hung_lamp')) for (let i = 0; i < lamps.length; i += 3) { kit.tall.add('hung_lamp', m4.compose(p.set(lamps[i], lamps[i + 1], lamps[i + 2]), q, s1)); hung.push(lamps[i], lamps[i + 2]); }
  return { group, poles: poleMesh, wires, lamps: hung, stats: { poles: poles.length, wireSegments: seg.length / 6, onRoad, lamps: hung.length / 2, ...stats } };
}
