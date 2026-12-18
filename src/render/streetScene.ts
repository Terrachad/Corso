import * as THREE from 'three';
import type { Streets } from '../sim/streets';
import { kerbDistance, offRoad, type Raster } from '../city/streetRules';
import { wallIndex } from './avenueTrees';
import { KIT_Y, kitTint, type KitSink } from './models/streetKit';

/** public/data/street.json (tools/fetch-street.mjs): what OpenStreetMap maps on and beside the pavements, in decimetres */
export interface StreetData { food: number[]; shops: number[]; bikeStands: number[]; motoStands: number[]; bikeShare: number[]; benches: number[]; fountains: number[]; postBoxes: number[]; tramStops: number[] }

/** what the placer is told beside the streets and the ground */
export interface SceneInputs {
  walls: Float32Array; surfAt: (x: number, z: number) => number; trunks?: number[]; taken?: number[]; busStops?: ArrayLike<number>; crossings?: ArrayLike<number>;
  /** the house front nearest a point within `max` m: the point on it and the way out of the house (for the bars and
   *  shops of squares and footways, which no street's kerb leads to) */
  wallOut?: (x: number, z: number, max: number) => { x: number; z: number; nx: number; nz: number } | null;
  /** for the checks: why a spot was refused or passed over */
  note?: (reason: string, x: number, z: number) => void;
}
export type SceneStats = ReturnType<typeof newSceneStats>;
export const newSceneStats = () => ({ terraces: 0, tables: 0, chairs: 0, parasols: 0, vases: 0, boards: 0, crates: 0, scooters: 0, motos: 0, bicycles: 0, docks: 0, benches: 0, fountains: 0, poles: 0, planters: 0, posts: 0, squares: 0, onRoad: 0, refused: 0, ms: 0, done: false });

/**
 * What makes a Milan pavement lived in (the street kit's models, tools/blender/street_kit4.py and
 * street_kit4_milano.py), placed by rule. No people. Everything stands on a pavement: a spot is taken only if it is
 * clear of the roadway and the tracks, of every house, of lawns and water where it needs paving, of the tree stems, of
 * the first kit's posts, bins and kiosks, of the bus shelters, of a zebra's ends by 3.5 m, and of everything placed
 * before it here. What has wheels is tested at its two ends as well as its middle. `stats.onRoad` counts the finished
 * set again, ends included, and must be 0.
 *
 * From the map's own data of bars and shops (each looked at against its street: the kerb measured from the street's
 * middle, then the pavement's depth to the house front; on a square or a footway, where no kerb leads to it, against
 * its own house front and the open paving before it):
 *  - a bar, cafe, ice-cream shop or restaurant sets tables out where OSM says it does, and where OSM says nothing
 *    about half of them do: two to four tables in a row along the front, two chairs to each, 0.75 m from the wall on
 *    a pavement of 2.6 m and more; under parasols, 1.5 m from the wall, on one of 3.4 m and more; a second row
 *    on one of 5.6 m. The cloth and the chairs are one colour to a bar. Vases of box at the ends of some, a
 *    pavement board by others. At least 1.1 m of walking room is left along the kerb.
 *  - a greengrocer or grocer has crates stacked by the door (on any pavement of 1.3 m), a florist vases, a bicycle
 *    shop bicycles, a scooter dealer scooters; other shops now and then a board or a pair of vases.
 *  - a mapped bicycle stand holds bicycles in a row square to the kerb; a BikeMi station its docks with the hire
 *    bicycles in most and its terminal at one end; a mapped motorcycle stand a row of scooters and motorbikes.
 *  - a mapped bench and a mapped drinking fountain (the green vedovella) stand where the map has them; a tram or
 *    bus stop has its orange pole at the kerb.
 * From the streets alone, a slot every 22 m of a street's side (a bend's short lengths have one each), about half
 * of them left empty: now and then on a wide pavement a short row of scooters and motorbikes at an angle, on a
 * middling one one or two in line along the kerb, more often bicycles chained there; on the old centre's narrow ones (0.75 to 2.3 m) a bicycle leant on the wall, a row of the
 * green iron posts along the kerb, or a vase by the wall.
 *
 * The placing is a run of steps (it yields every few dozen spots), so the page can lay it out between frames.
 */
export function* streetSceneSteps(st: Streets, raster: Raster, kit: KitSink, data: StreetData, o: SceneInputs, stats: SceneStats = newSceneStats()): Generator<void, SceneStats> {
  const walls = wallIndex(o.walls);
  let spent = 0, began = performance.now(), tick = 0;
  const rnd = (a: number, b: number) => { let x = Math.imul((a | 0) * 374761393 + (b | 0) * 668265263, 1274126177); x ^= x >>> 15; x = Math.imul(x, 2246822519); x ^= x >>> 13; return ((x >>> 0) % 100003) / 100003; };

  // ---- what is already there: discs (x, z, r) in 4 m cells
  const cells = new Map<number, number[]>();
  const ck = (x: number, z: number) => (Math.floor(x / 4) + 4096) * 8192 + (Math.floor(z / 4) + 4096);
  const claim = (x: number, z: number, r: number) => { const k = ck(x, z); let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(x, z, r); };
  const clash = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = cells.get(ck(x + i * 4, z + j * 4));
      if (l) for (let k = 0; k < l.length; k += 3) if (Math.hypot(l[k] - x, l[k + 1] - z) < l[k + 2] + r) return true;
    }
    return false;
  };
  const T = o.trunks ?? [], K = o.taken ?? [], B = o.busStops ?? [], Z = o.crossings ?? [];
  for (let i = 0; i < T.length; i += 2) claim(T[i], T[i + 1], 0.8);
  for (let i = 0; i < K.length; i += 2) claim(K[i], K[i + 1], 0.45);
  for (let i = 0; i < B.length; i += 2) claim(B[i] / 10, B[i + 1] / 10, 2.6);
  // (a zebra's two ends, five numbers each: nothing stands where people step off the kerb)
  for (let i = 0; i < Z.length; i += 5) claim(Z[i], Z[i + 1], 3.5);

  // ---- the streets a front can belong to, in 32 m cells
  const segCells = new Map<number, number[]>();
  const sk = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  for (let s = 0; s < st.segA.length; s++) {
    const road = st.segRoad[s];
    // (every class: the old centre's limited streets, Corso di Porta Ticinese among them, are the map's class 6)
    if (st.roadTunnel[road] || st.roadDeck?.[road]) continue;
    const a = st.segA[s], b = st.segB[s];
    const i0 = Math.floor(Math.min(st.x[a], st.x[b]) / 32), i1 = Math.floor(Math.max(st.x[a], st.x[b]) / 32), j0 = Math.floor(Math.min(st.y[a], st.y[b]) / 32), j1 = Math.floor(Math.max(st.y[a], st.y[b]) / 32);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = sk(i, j); let l = segCells.get(k); if (!l) segCells.set(k, (l = [])); l.push(s); }
  }
  /** a pavement seen from its street: the kerb's point abreast of (x, z), the way along the street (u), the way from
   *  the kerb to the fronts (n), the pavement's depth (m) and whether a house front ends it */
  interface Front { kx: number; kz: number; ux: number; uz: number; nx: number; nz: number; depth: number; wall: boolean; t: number; len: number; /** from the kerb to the wall itself (the depth stops a step short of it) */ room: number }
  const frontAt = (x: number, z: number, reach = 30): Front | null => {
    let best = reach, bs = -1, bt = 0;
    const ci = Math.floor(x / 32), cj = Math.floor(z / 32);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const s of segCells.get(sk(i, j)) ?? []) {
      const a = st.segA[s], b = st.segB[s], ax = st.x[a], az = st.y[a], dx = st.x[b] - ax, dz = st.y[b] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < best) { best = d; bs = s; bt = t; }
    }
    if (bs < 0) return null;
    const a = st.segA[bs], b = st.segB[bs], ax = st.x[a], az = st.y[a], dx = st.x[b] - ax, dz = st.y[b] - az, len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len, cx = ax + dx * bt, cz = az + dz * bt;
    const side = (x - cx) * -uz + (z - cz) * ux >= 0 ? 1 : -1, nx = -uz * side, nz = ux * side;
    const kerb = kerbDistance(raster, cx, cz, nx, nz, 16);
    if (kerb >= 16) return null;
    let depth = 12, wall = false, room = 12;
    for (let d = 0.25; d <= 12; d += 0.25) {
      const px = cx + nx * (kerb + d), pz = cz + nz * (kerb + d);
      // (a wall within a step: the inside test reads every wall of its row of the city, 48 times a front)
      if (walls.dist(px, pz, 0.26) < 0.26) { depth = d - 0.25; wall = true; room = depth + walls.dist(cx + nx * (kerb + depth), cz + nz * (kerb + depth), 0.6); break; }
      if (d > 0.5 && raster.isRoad(px, pz)) { depth = d - 0.25; break; }
    }
    return { kx: cx + nx * kerb, kz: cz + nz * kerb, ux, uz, nx, nz, depth, wall, t: bt * len, len, room };
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const SOFT = new Set([2, 4]);
  /** a disc clear of the roadway (the houses are asked of the walls themselves: for what leans on one) */
  const clearOfRoad = (x: number, z: number, r: number) => { if (raster.isRoad(x, z)) return false; for (let k = 0; k < 8; k++) if (raster.isRoad(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r)) return false; return true; };
  /** a part of `r` m set at (x, z), its length toward (dx, dz); `paved`: not on a lawn; `half`: half its length, for
   *  what is longer than it is wide (its two ends are tested and kept clear as its middle is); `lean`: it leans on a wall. False where it may
   *  not stand. */
  const put = (part: string, x: number, z: number, dx: number, dz: number, r: number, tint?: number, paved = true, scale = 1, half = 0, lean = false) => {
    const l = Math.hypot(dx, dz) || 1, ex = (dx / l) * half, ez = (dz / l) * half;
    let no = !clearOfRoad(x, z, r) ? 'road' : !lean && !offRoad(raster, x, z, r) ? 'houses raster' : walls.inside(x, z) ? 'house' : walls.dist(x, z, r + 0.2) < Math.min(r, 0.3) ? 'wall' : (paved ? SOFT.has(o.surfAt(x, z)) : o.surfAt(x, z) === 4) ? 'soft' : '';
    if (!no && half) for (const s of [1, -1]) {
      const px = x + ex * s, pz = z + ez * s;
      if (!clearOfRoad(px, pz, 0.14)) no = 'road at its end'; else if (walls.inside(px, pz) || walls.dist(px, pz, 0.3) < 0.1) no = 'wall at its end';
    }
    // (what is long keeps three smaller discs along itself: rows stand closer than their length)
    const rc = half > r ? r * 0.75 : r;
    if (!no && (clash(x, z, rc) || (half > r && (clash(x + ex * 0.7, z + ez * 0.7, rc) || clash(x - ex * 0.7, z - ez * 0.7, rc))))) no = 'taken';
    if (no) { stats.refused++; o.note?.(`${no} ${part.replace(/_[a-z]$/, '')}`, x, z); return false; }
    claim(x, z, rc);
    if (half > r) { claim(x + ex * 0.7, z + ez * 0.7, rc); claim(x - ex * 0.7, z - ez * 0.7, rc); }
    kit.add(part, m4.compose(p.set(x, KIT_Y, z), q.setFromAxisAngle(up, Math.atan2(-dz, dx)), scale === 1 ? one : sc.set(scale, scale, scale)), tint);
    if (raster.isRoad(x, z) || (half && (raster.isRoad(x + ex, z + ez) || raster.isRoad(x - ex, z - ez)))) stats.onRoad++;
    return true;
  };
  /** a bar's or a shop's own house front where no street's kerb leads to it (a square, a footway): the open paving
   *  before the wall, as a pavement whose "kerb" is where that paving ends, 9 m out at most */
  const wallFront = (x: number, z: number): Front | null => {
    const w = o.wallOut?.(x, z, 12);
    if (!w) return null;
    let depth = 0;
    for (let d = 0.5; d <= 9; d += 0.25) {
      const px = w.x + w.nx * d, pz = w.z + w.nz * d;
      if (raster.isRoad(px, pz) || SOFT.has(o.surfAt(px, pz)) || (d > 1 && walls.dist(px, pz, 0.3) < 0.3)) break;
      depth = d;
    }
    if (depth < 2) return null;
    return { kx: w.x + w.nx * depth, kz: w.z + w.nz * depth, ux: -w.nz, uz: w.nx, nx: -w.nx, nz: -w.nz, depth, wall: true, t: 50, len: 100, room: depth };
  };
  /** the placing gives way to the page every few dozen spots */
  const pause = () => (++tick & 31) === 0;
  const pick = (list: number[], h: number) => kitTint(list[Math.floor(h * list.length) % list.length]);
  const turn = (x: number, z: number, a: number): [number, number] => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
  const CLOTH = [0xe9e2cf, 0xe9e2cf, 0xdcd2b8, 0x2f4a3a, 0x6e2a2a, 0x27344d, 0xb5603c, 0xd9b24a], SEATS = [0x9a2f2a, 0x2f4a3a, 0x23262b, 0xd8d4c8, 0xb38a52, 0x27456b, 0xb38a52];
  const SCOOTERS = [0xe6e2d8, 0xe6e2d8, 0x1d1f22, 0x1d1f22, 0x8f1d1d, 0x8fb7c9, 0x9bbfa8, 0xd9b53a, 0x6f7479, 0x1f2f55, 0xc9c4b8], MOTOS = [0x17181a, 0x17181a, 0x8f1d1d, 0x6f7479, 0x1f3a6b, 0xd3651f, 0xdad7cf], BIKES = [0x1c1d1f, 0x1c1d1f, 0x25324d, 0x6b2227, 0xdcd6c4, 0x2f4d3a, 0x8fb7c9, 0x8a8d90];
  const BIKEMI = kitTint(0xe8741c), BIKEMI_RED = kitTint(0xc0281f), PRODUCE = [0xe07a1f, 0xc62f24, 0x7fa832, 0xe0b82a, 0xb8322c];

  // (the third kit's models of each: more of today's scooters than of the old Vespas, as on the street)
  const SCOOTER = ['scooter_d', 'scooter_d', 'scooter_c', 'scooter_c', 'scooter_d', 'scooter_a', 'scooter_b'], MOTO = ['moto_a', 'moto_b', 'moto_a', 'moto_c', 'moto_e', 'moto_b'], BICYCLE = ['bicycle_a', 'bicycle_b', 'bicycle_c', 'bicycle_b'];
  const of = (list: string[], h: number) => list[Math.floor(h * list.length) % list.length];
  const scooterRow = (f: Front, at: number, n: number, seed: number, back = 1.15) => {
    // (set at an angle to the kerb, all one way, tails to the road)
    const lean = (rnd(seed, 3) < 0.5 ? 1 : -1) * (0.3 + 0.35 * rnd(seed, 4));
    for (let k = 0; k < n; k++) {
      if (rnd(seed, 20 + k) < 0.14) continue;
      const along = at + (k - (n - 1) / 2) * 0.82, moto = rnd(seed, 40 + k) < 0.24;
      const [dx, dz] = turn(f.nx, f.nz, lean + (rnd(seed, 60 + k) - 0.5) * 0.16);
      const x = f.kx + f.ux * along + f.nx * (back + (rnd(seed, 80 + k) - 0.5) * 0.12), z = f.kz + f.uz * along + f.nz * (back + (rnd(seed, 80 + k) - 0.5) * 0.12);
      // (a disc of 0.4 m a machine: they stand closer than their length)
      if (put(of(moto ? MOTO : SCOOTER, rnd(seed, 120 + k)), x, z, dx, dz, 0.4, pick(moto ? MOTOS : SCOOTERS, rnd(seed, 100 + k)), true, 1, 0.85)) moto ? stats.motos++ : stats.scooters++;
    }
  };
  const bikeRow = (f: Front, at: number, n: number, seed: number, back = 1.05, tintOf?: (k: number) => number) => {
    for (let k = 0; k < n; k++) {
      if (!tintOf && rnd(seed, 20 + k) < 0.2) continue;
      const along = at + (k - (n - 1) / 2) * 0.66, s = k % 2 ? 1 : -1;
      const [dx, dz] = turn(f.nx * s, f.nz * s, (rnd(seed, 60 + k) - 0.5) * 0.3);
      if (put(of(BICYCLE, rnd(seed, 120 + k)), f.kx + f.ux * along + f.nx * back, f.kz + f.uz * along + f.nz * back, dx, dz, 0.32, tintOf ? tintOf(k) : pick(BIKES, rnd(seed, 100 + k)), true, 1, 0.8)) stats.bicycles++;
    }
  };

  // ---- the mapped stands first (they are where they are), then the bars, the shops, the rest
  const D = data;
  for (let i = 0; i + 2 < D.bikeShare.length; i += 3) {
    const f = frontAt(D.bikeShare[i] / 10, D.bikeShare[i + 1] / 10);
    if (!f || f.depth < 2.6) continue;
    const n = Math.max(8, Math.min(16, D.bikeShare[i + 2] || 12));
    for (let k = 0; k < n; k++) {
      const along = (k - (n - 1) / 2) * 0.8, x = f.kx + f.ux * along + f.nx * 0.55, z = f.kz + f.uz * along + f.nz * 0.55;
      if (!put('dock', x, z, f.ux, f.uz, 0.18)) continue;
      stats.docks++;
      // (the bicycle's front wheel in the dock, its tail to the houses)
      if (rnd(i, 30 + k) < 0.66 && put('bikemi', x + f.nx * 0.95, z + f.nz * 0.95, -f.nx, -f.nz, 0.26, rnd(i, 50 + k) < 0.12 ? BIKEMI_RED : BIKEMI, true, 1, 0.6)) stats.bicycles++;
    }
    put('dock_totem', f.kx + f.ux * (n * 0.4 + 0.9) + f.nx * 0.6, f.kz + f.uz * (n * 0.4 + 0.9) + f.nz * 0.6, f.nx, f.nz, 0.3);
    if (pause()) { spent += performance.now() - began; yield; began = performance.now(); }
  }
  for (let i = 0; i + 2 < D.bikeStands.length; i += 3) {
    const f = frontAt(D.bikeStands[i] / 10, D.bikeStands[i + 1] / 10);
    if (f && f.depth >= 2.3) bikeRow(f, 0, Math.max(4, Math.min(10, D.bikeStands[i + 2] || 6)), 7000 + i);
  }
  for (let i = 0; i + 2 < D.motoStands.length; i += 3) {
    const f = frontAt(D.motoStands[i] / 10, D.motoStands[i + 1] / 10);
    if (f && f.depth >= 2.8) scooterRow(f, 0, Math.max(3, Math.min(6, D.motoStands[i + 2] || 4)), 9000 + i);
  }
  for (let i = 0; i + 3 < D.food.length; i += 4) {
    const kind = D.food[i + 2], said = D.food[i + 3], h = rnd(i, 1);
    if (said === 2 || (said === 0 && h > (kind === 1 ? 0.6 : kind === 3 ? 0.4 : 0.75))) continue;
    if (pause()) { spent += performance.now() - began; yield; began = performance.now(); }
    let f = frontAt(D.food[i] / 10, D.food[i + 1] / 10, 26), square = false;
    if (!f || !f.wall) { f = wallFront(D.food[i] / 10, D.food[i + 1] / 10); square = !!f; }
    if (!f || !f.wall || f.depth < 2.0) continue;
    const shade = f.depth >= 3.8 && rnd(i, 2) < 0.7, wd = shade ? 1.5 : f.depth < 2.6 ? 0.55 : 0.75;
    const cloth = pick(CLOTH, rnd(i, 3)), seat = pick(SEATS, rnd(i, 4)), chair = 'chair_a', table = rnd(i, 32) < 0.5 ? 'table_a' : 'table_b';
    const rows = f.depth >= 5.6 ? 2 : 1, n = f.depth >= 4 ? 3 + Math.floor(rnd(i, 5) * 2) : 2 + Math.floor(rnd(i, 5) * 2);
    let sets = 0;
    for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
      const along = (k - (n - 1) / 2) * 1.75, back = f.depth - wd - r * 1.7;
      // (walking room along the kerb)
      if (back - 0.5 < (f.depth < 2.6 ? 0.9 : 1.1)) continue;
      const x = f.kx + f.ux * along + f.nx * back, z = f.kz + f.uz * along + f.nz * back;
      if (!put(table, x, z, f.ux, f.uz, 0.34)) continue;
      sets++; stats.tables++;
      for (const s of [1, -1]) {
        const a = (rnd(i, 200 + k * 2 + r * 20 + s) - 0.5) * 0.5, [dx, dz] = turn(-f.ux * s, -f.uz * s, a);
        if (put(chair, x + f.ux * s * 0.62, z + f.uz * s * 0.62, dx, dz, 0.2, seat)) stats.chairs++;
      }
      // (the parasol's foot on the kerb's side of the table, its cloth over the table and clear of the wall)
      if (shade && put('parasol', x - f.nx * 0.66, z - f.nz * 0.66, f.ux, f.uz, 0.26, cloth)) stats.parasols++;
      else if (rnd(i, 300 + k + r * 9) < 0.35 && put(chair, x - f.nx * 0.62, z - f.nz * 0.62, f.nx, f.nz, 0.2, seat)) stats.chairs++;
    }
    if (!sets) continue;
    stats.terraces++;
    if (square) stats.squares++;
    const end = (n * 1.75) / 2 + 0.55;
    if (rnd(i, 6) < (kind === 1 ? 0.6 : 0.35)) for (const s of [1, -1]) if (put(rnd(i, 7) < 0.3 && f.depth >= 4 ? 'planter' : 'vase', f.kx + f.ux * s * end + f.nx * (f.depth - 0.55), f.kz + f.uz * s * end + f.nz * (f.depth - 0.55), f.ux, f.uz, 0.36)) stats.vases++;
    // (a wide pavement's terrace is fenced from the kerb's side by planters of box)
    if (f.depth >= 5 && rnd(i, 9) < 0.6) for (const s of [1, -1]) if (put('planter', f.kx + f.ux * s * end * 0.55 + f.nx * (f.depth - wd - (rows - 1) * 1.7 - 1.45), f.kz + f.uz * s * end * 0.55 + f.nz * (f.depth - wd - (rows - 1) * 1.7 - 1.45), f.ux, f.uz, 0.5)) stats.planters++;
    if (rnd(i, 8) < 0.38 && put('aframe', f.kx + f.ux * (end + 0.9) + f.nx * (f.depth - 0.6), f.kz + f.uz * (end + 0.9) + f.nz * (f.depth - 0.6), f.ux, f.uz, 0.4)) stats.boards++;
  }
  for (let i = 0; i + 2 < D.shops.length; i += 3) {
    const trade = D.shops[i + 2], h = rnd(i, 11);
    if (trade === 0 && h > 0.4) continue;
    if (trade === 3 && h > 0.5) continue;
    if (trade === 4 && h > 0.5) continue;
    if (trade === 5 && h > 0.45) continue;
    if (pause()) { spent += performance.now() - began; yield; began = performance.now(); }
    let f0 = frontAt(D.shops[i] / 10, D.shops[i + 1] / 10, 26);
    if (!f0 || !f0.wall) f0 = wallFront(D.shops[i] / 10, D.shops[i + 1] / 10);
    // (crates and vases by the door need little room: the old centre's greengrocers have 1.3 m)
    if (!f0 || !f0.wall || f0.depth < (trade === 1 || trade === 2 ? 1.3 : 2.2)) continue;
    const f = f0;
    const at = (along: number, wd: number): [number, number] => [f.kx + f.ux * along + f.nx * (f.depth - wd), f.kz + f.uz * along + f.nz * (f.depth - wd)];
    if (trade === 1) { const [x, z] = at(1.3, 0.5); if (put('crate_fruit', x, z, f.ux, f.uz, 0.3, pick(PRODUCE, h))) stats.crates++; if (put('crate', x + f.ux * 0.62, z + f.uz * 0.62, f.ux, f.uz, 0.2)) stats.crates++; const [x2, z2] = at(-1.6, 0.5); if (h < 0.5 && put('crate_fruit', x2, z2, -f.ux, -f.uz, 0.4, pick(PRODUCE, rnd(i, 12)))) stats.crates++; }
    else if (trade === 2) { for (let k = 0; k < 4; k++) { const [x, z] = at((k - 1.5) * 0.85 + (k > 1 ? 1.2 : -1.2), 0.5); if (put('vase', x, z, f.ux, f.uz, 0.34, undefined, true, 0.7 + 0.3 * rnd(i, 13 + k))) stats.vases++; } }
    else if (trade === 6) { for (let k = 0; k < 3; k++) { const [x, z] = at(1.2 + k * 0.5, 0.55 + k * 0.12); if (put(of(BICYCLE, rnd(i, 34 + k)), x, z, f.ux, f.uz, 0.3, pick(BIKES, rnd(i, 14 + k)), true, 1, 0.8)) stats.bicycles++; } }
    else if (trade === 7) { if (f.depth >= 3) scooterRow(f, 0, 4, 11000 + i, f.depth - 1.2); }
    else if (h < 0.18) { const [x, z] = at(1.4, 0.6); if (put('aframe', x, z, f.ux, f.uz, 0.4)) stats.boards++; }
    else for (const s of [1, -1]) { const [x, z] = at(s * 1.1, 0.5); if (put('vase', x, z, f.ux, f.uz, 0.34, undefined, true, 0.85)) stats.vases++; }
  }
  // (toward the nearest street, or any way where none is near)
  const facing = (x: number, z: number, i: number): [number, number] => { const f = frontAt(x, z, 14); const a = rnd(i, 21) * 6.283; return f ? [-f.nx, -f.nz] : [Math.cos(a), Math.sin(a)]; };
  for (let i = 0; i + 1 < D.benches.length; i += 2) {
    const x = D.benches[i] / 10, z = D.benches[i + 1] / 10, [dx, dz] = facing(x, z, i);
    if (put('bench', x, z, dx, dz, 0.85, undefined, false)) stats.benches++;
  }
  for (let i = 0; i + 1 < D.fountains.length; i += 2) {
    const x = D.fountains[i] / 10, z = D.fountains[i + 1] / 10, [dx, dz] = facing(x, z, i);
    if (put('vedovella', x, z, dx, dz, 0.5, undefined, false)) stats.fountains++;
  }
  const pole = (x: number, z: number) => {
    const f = frontAt(x, z, 12);
    if (f && f.depth >= 1.2 && f.t > 6 && f.t < f.len - 6 && put('palina', f.kx + f.nx * 0.5, f.kz + f.nz * 0.5, f.nx, f.nz, 0.2)) stats.poles++;
  };
  for (let i = 0; i + 1 < D.tramStops.length; i += 2) pole(D.tramStops[i] / 10, D.tramStops[i + 1] / 10);
  for (let i = 0; i + 1 < B.length; i += 2) {
    // (beside the shelter the stop already has: 3.2 m along the kerb from it)
    const f = frontAt(B[i] / 10, B[i + 1] / 10, 12);
    if (f) pole(f.kx + f.ux * 3.2 + f.nx * 0.5, f.kz + f.uz * 3.2 + f.nz * 0.5);
  }
  // ---- from the streets alone: every 22 m or so of a street's side, about half of the slots left empty; scooters and
  // motorbikes in one slot in ten, bicycles more often (the owner: too many scooters and motorbikes, bicycles fine)
  for (let s = 0; s < st.segA.length; s++) {
    const road = st.segRoad[s];
    if (st.roadTunnel[road] || st.roadDeck?.[road]) continue;
    const a = st.segA[s], b = st.segB[s], ax = st.x[a], az = st.y[a], dx = st.x[b] - ax, dz = st.y[b] - az, len = Math.hypot(dx, dz);
    // (a bend is drawn in short lengths: one of 6 m and more has its slot, a long one a slot every 22 m)
    if (len < 6) { o.note?.('street: short', ax, az); continue; }
    if (pause()) { spent += performance.now() - began; yield; began = performance.now(); }
    for (const side of [1, -1]) for (let m = 0, slots = Math.max(1, Math.floor(len / 22)); m < slots; m++) {
      const id = s * 16 + m * 2 + (side > 0 ? 1 : 0), h = rnd(id, 5);
      if (h > 0.55 || (len < 10 && rnd(id, 6) < 0.5)) continue;
      const t = (len * (m + 0.25 + 0.5 * rnd(id, 9))) / slots, cx = ax + (dx / len) * t, cz = az + (dz / len) * t;
      const f = frontAt(cx + (-dz / len) * side * 0.5, cz + (dx / len) * side * 0.5, 2);
      if (!f) { o.note?.('slot: no kerb', cx, cz); continue; }
      o.note?.(`slot: depth ${f.room < 0.8 ? '<0.8' : f.depth < 1.5 ? '<1.5' : f.depth < 2.3 ? '<2.3' : f.depth < 3.4 ? '<3.4' : '3.4+'}${f.wall ? '' : ' open'}`, cx, cz);
      const u = rnd(id, 17) < 0.5 ? 1 : -1, g = rnd(id, 31);
      if (h < 0.06 && f.depth >= 3.4) scooterRow(f, 0, 3 + Math.floor(rnd(id, 13) * 3), 13000 + id);
      else if (h < 0.11 && f.depth >= 1.9) for (let k = 0, n = 1 + Math.floor(rnd(id, 15) * 2); k < n; k++) {
        const moto = rnd(id, 40 + k) < 0.25;
        if (put(of(moto ? MOTO : SCOOTER, rnd(id, 50 + k)), f.kx + f.ux * k * 2.05 * u + f.nx * 0.5, f.kz + f.uz * k * 2.05 * u + f.nz * 0.5, f.ux * u, f.uz * u, 0.36, pick(moto ? MOTOS : SCOOTERS, rnd(id, 60 + k)), true, 1, 0.85)) moto ? stats.motos++ : stats.scooters++;
      } else if (f.depth >= 2.3 && h < 0.4) for (let k = 0, n = 1 + Math.floor(rnd(id, 15) * 2); k < n; k++) {
        if (put(of(BICYCLE, rnd(id, 29 + k)), f.kx + f.ux * k * 1.9 + f.nx * 0.42, f.kz + f.uz * k * 1.9 + f.nz * 0.42, f.ux * u, f.uz * u, 0.3, pick(BIKES, rnd(id, 19 + k)), true, 1, 0.8)) stats.bicycles++;
      } else if (f.wall && f.room >= 0.8) {
        // the old centre's pavements: a bicycle leant on the wall (0.25 m of it stands out), iron posts along the
        // kerb, a vase by the wall
        if (g < 0.42) for (let k = 0, n = rnd(id, 33) < 0.3 ? 2 : 1; k < n; k++) {
          const x = f.kx + f.ux * k * 1.95 + f.nx * (f.room - 0.24), z = f.kz + f.uz * k * 1.95 + f.nz * (f.room - 0.24);
          if (put(of(BICYCLE, rnd(id, 27 + k)), x, z, f.ux * u, f.uz * u, 0.2, pick(BIKES, rnd(id, 23 + k)), true, 1, 0.8, true)) stats.bicycles++;
        } else if (g < 0.72 && f.room >= 1.1) for (let k = 0, n = 2 + Math.floor(rnd(id, 35) * 3); k < n; k++) {
          if (put('bollard', f.kx + f.ux * (k - (n - 1) / 2) * 1.6 + f.nx * 0.3, f.kz + f.uz * (k - (n - 1) / 2) * 1.6 + f.nz * 0.3, f.ux, f.uz, 0.1)) stats.posts++;
        } else if (g < 0.86 && f.room >= 1.5) {
          if (put('vase', f.kx + f.nx * (f.room - 0.4), f.kz + f.nz * (f.room - 0.4), f.ux, f.uz, 0.3, undefined, true, 0.8, 0, true)) stats.vases++;
        } else if (g >= 0.95 && f.room >= 1.7) {
          if (put(of(SCOOTER, rnd(id, 27)), f.kx + f.nx * 0.45, f.kz + f.nz * 0.45, f.ux * u, f.uz * u, 0.34, pick(SCOOTERS, rnd(id, 25)), true, 1, 0.85)) stats.scooters++;
        }
      }
    }
  }
  stats.ms = Math.round(spent + performance.now() - began); stats.done = true;
  return stats;
}

/** the whole placing at once */
export function streetScene(st: Streets, raster: Raster, kit: KitSink, data: StreetData, o: SceneInputs) {
  const steps = streetSceneSteps(st, raster, kit, data, o);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}
