import * as THREE from 'three';
import { uploadInstances, copy16 } from './instanceUpload';
import { kerbDistance, offRoad, type Raster } from '../city/streetRules';
import { crownExtent } from './cardTrees';
import type { PlaneTrees } from './planeTrees';
import { crownClash, type Crown, type Footprints } from '../city/placement';
import { CULL, type View } from './cull';
import { lift } from '../city/lift';

/**
 * The tree rows of Milan's viali and wide streets (?v=next), by rule. The map holds single mapped trees but no
 * rows, so they are derived from the street graph and measured against the ground:
 *
 *  - a street qualifies where it is a viale or bastione by name, or at least 15 m from kerb to kerb (the corsi
 *    are left bare, as they are, but for the few laid out as avenues); its width with what the redrawn kerbs took
 *    from its roadway added back (`narrowed`), so they leave its rows standing;
 *  - trees stand at an even spacing along the whole street (not per segment), on both sides, in the pavement:
 *    the kerb is measured from the centre line, the pavement must be at least 1.9 m wide, and the stem stands
 *    0.8 to 1.7 m behind the kerb;
 *  - no tree within 11 m of a junction, 4 m of a crossing, 1.8 m of a signal pole, 5 m of a lamp or tram pole
 *    (they would stand among the limbs), or 7.5 m of a mapped tree
 *    or of another row's tree;
 *  - the crown is fitted to the room: the distance to the nearest wall picks the habit (free, leaning, grown
 *    over the street), so no crown passes through a house front or its balconies. Crowns start above the tram
 *    wires and above the follow camera.
 *
 * Nothing here is known to the simulation, so no stem may stand where a car drives: a disc around every stem
 * the size of its flared foot is tested against everything that reads as roadway or track, and `stats.onRoad`
 * re-counts the finished set with the same disc (it must be 0).
 */
export interface AvenueTree { x: number; z: number; rot: number; scale: number; habit: number; seed: number }

// (the tightest habit, grown wholly over the street, is not planted: its stem leaned and its crown was thin; such spots stay bare)
const HABITS = ['viale0', 'viale1', 'viale2'];
/** how far balconies, awnings and cornices stand out from a wall (m) */
const PROJECTION = 1.15;
const GAP = 10.5;
/** a lamp or a tram pole nearer than this to a stem would stand among its limbs. Measured on the grown planes
 *  (trees-near.glb, the six row variants, the furthest wood from the stem per metre of height): 0.9 m at 4 m, 1.4 m
 *  at 5 m, 2.3 m at 6 m, 5.9 m at 7 m, then 5.8 to 9.3 m from 8 m up; they fork at 3.9 to 4.6 m. So at 5 m a pole's
 *  shaft is clear of every limb up to 7 m, and its head (8.6 m up, 1.9 m out) hangs in the crown's outer wood and
 *  leaves, as Milan's do under planes. Clearing the head as well would take 8.5 m and two trees in five (the card
 *  crowns were kept 7.2 m off and cost that); the cure for the head is a lamp hung over the roadway on planted
 *  streets, not a wider gap. */
const LAMP_CLEAR = 5.0;
/** radius of a stem's flared foot at scale 1 (cardTrees: trunk 0.4 m x 1.6), with a little air */
const FOOT = 0.68;

export interface AvenueInputs {
  /** the city file's road list: class, width, flags, name, n, nodes... */
  roads: number[];
  /** per road, how much narrower its roadway is drawn than before the streets were redrawn (dm; the map's
   *  graph.narrowed): added back to its width for a row, so kerbs drawn straight and tighter than its old lumps leave
   *  its rows standing */
  narrowed?: ArrayLike<number>;
  nodeX: ArrayLike<number>; nodeY: ArrayLike<number>;
  degree: ArrayLike<number>;
  names: string[];
  /** everything that reads as roadway, track or water */
  raster: Raster;
  surfAt: (x: number, z: number) => number;
  /** wall segments ax, az, bx, bz */
  walls: Float32Array;
  /** x, z of mapped trees; poles, lamps and crossings to keep clear of */
  mapped: number[]; poles: number[]; crossings: number[];
  /** x, z of street lamps: their heads stand at crown height, so no tree within reach of one */
  lamps: number[];
  /** the crowns the rows will be drawn with, per habit, at scale 1 (default: the card trees'); a tree may be
   *  shrunk by up to a fifth to fit its room. `side` and `bottom` (the lowest leaves) for the walls' test */
  extents?: { back: number; front: number; side?: number; bottom?: number }[];
  /** the houses (src/city/placement.ts): the whole crown clear of every wall standing at its height */
  footprints?: Footprints;
  /** radius of the stem's flared foot at scale 1 (default: the card trees') */
  foot?: number;
}

class Points {
  private grid = new Map<number, number[]>();
  constructor(private cell: number) {}
  private key(x: number, z: number) { return (Math.floor(x / this.cell) + 4096) * 8192 + (Math.floor(z / this.cell) + 4096); }
  add(x: number, z: number) { const k = this.key(x, z); let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(x, z); }
  near(x: number, z: number, r: number) {
    const n = Math.ceil(r / this.cell);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const l = this.grid.get(this.key(x + i * this.cell, z + j * this.cell));
      if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - z) < r) return true;
    }
    return false;
  }
}

/** Distance from a point to the nearest wall (up to `max`), and whether a point lies inside a footprint. */
export function wallIndex(W: Float32Array) {
  const CELL = 16, grid = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  for (let s = 0; s < W.length; s += 4) {
    const i0 = Math.floor(Math.min(W[s], W[s + 2]) / CELL), i1 = Math.floor(Math.max(W[s], W[s + 2]) / CELL);
    const j0 = Math.floor(Math.min(W[s + 1], W[s + 3]) / CELL), j1 = Math.floor(Math.max(W[s + 1], W[s + 3]) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(s); }
  }
  // rows of 8 m by z, for the inside test (a ray toward +x crosses an odd number of walls from inside a footprint;
  // courtyards are walls too, so a tree in a courtyard counts as outside)
  const rows = new Map<number, number[]>();
  for (let s = 0; s < W.length; s += 4) {
    if (W[s + 1] === W[s + 3]) continue;
    for (let j = Math.floor(Math.min(W[s + 1], W[s + 3]) / 8); j <= Math.floor(Math.max(W[s + 1], W[s + 3]) / 8); j++) { let l = rows.get(j); if (!l) rows.set(j, (l = [])); l.push(s); }
  }
  const inside = (x: number, z: number) => {
    const l = rows.get(Math.floor(z / 8));
    if (!l) return false;
    let c = false;
    for (const s of l) {
      const az = W[s + 1], bz = W[s + 3];
      if ((az > z) !== (bz > z) && x < W[s] + ((W[s + 2] - W[s]) * (z - az)) / (bz - az)) c = !c;
    }
    return c;
  };
  const dist = (x: number, z: number, max: number) => {
    let best = max;
    const i0 = Math.floor((x - max) / CELL), i1 = Math.floor((x + max) / CELL), j0 = Math.floor((z - max) / CELL), j1 = Math.floor((z + max) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = grid.get(key(i, j));
      if (!l) continue;
      for (const s of l) {
        const ax = W[s], az = W[s + 1], dx = W[s + 2] - ax, dz = W[s + 3] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (d < best) best = d;
      }
    }
    return best;
  };
  return { dist, inside };
}

export function avenueTrees(inp: AvenueInputs) {
  const { roads: R, nodeX: X, nodeY: Y, raster } = inp;
  const walls = wallIndex(inp.walls);
  const junctions = new Points(16), crossings = new Points(8), poles = new Points(4), mapped = new Points(8), own = new Points(8);
  for (let v = 0; v < inp.degree.length; v++) if (inp.degree[v] >= 3) junctions.add(X[v], Y[v]);
  for (let i = 0; i < inp.crossings.length; i += 2) crossings.add(inp.crossings[i], inp.crossings[i + 1]);
  for (let i = 0; i < inp.poles.length; i += 2) poles.add(inp.poles[i], inp.poles[i + 1]);
  const lamps = new Points(8);
  for (let i = 0; i < inp.lamps.length; i += 2) lamps.add(inp.lamps[i], inp.lamps[i + 1]);
  for (let i = 0; i < inp.mapped.length; i += 2) mapped.add(inp.mapped[i], inp.mapped[i + 1]);
  const ext: { back: number; front: number; side?: number; bottom?: number }[] = inp.extents ?? HABITS.map(crownExtent);
  const foot = inp.foot ?? FOOT;
  // each habit's crown as an ellipse round its centre (it grows toward the roadway, the habit's +x), from its lowest leaves up
  const fp = inp.footprints;
  const crowns: Crown[][] = ext.map((e, h) => {
    const card = crownExtent(HABITS[h]);
    // (AvenueRows stretches a tree's width across up to 1.08 times its scale)
    return [{ c: (e.front - e.back) / 2, r: (e.front + e.back) / 2, rz: (e.side ?? card.side) * 1.08, base: e.bottom ?? card.bottom, top: 60 }];
  });
  const trees: AvenueTree[] = [];
  const stats = { streets: 0, trees: 0, habits: [0, 0, 0], onRoad: 0, narrowPavement: 0, noRoom: 0, taken: 0, junction: 0, indoors: 0, lamp: 0, walls: 0 };
  const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  for (let i = 0, ri = -1; i < R.length; ) {
    const cls = R[i], flags = R[i + 2], name = R[i + 3], k = R[i + 4], at = i + 5;
    i += 5 + k; ri++;
    const back = (inp.narrowed?.[ri] ?? 0) / 10;
    // not tunnels, not roundabouts, not service ways
    if (flags & (32 | 8 | 2048) || cls > 4 || k < 2) continue;
    const label = name >= 0 ? inp.names[name] ?? '' : '';
    const viale = /^(Viale|Bastioni)\b/.test(label);
    // Milan's corsi are shopping streets without trees, but for a few that were laid out as avenues
    if (/^Corso\b/.test(label) && !/Sempione|Indipendenza|XXII Marzo|Lodi|Plebisciti|Concordia/.test(label)) continue;
    let total = 0;
    for (let j = 0; j + 1 < k; j++) total += Math.hypot(X[R[at + j + 1]] - X[R[at + j]], Y[R[at + j + 1]] - Y[R[at + j]]);
    if (total < 24) continue;
    // an even chainage along the whole street, centred
    const n = Math.floor(total / GAP);
    let next = (total - (n - 1) * GAP) / 2, run = 0, planted = 0;
    for (let j = 0; j + 1 < k; j++) {
      const ax = X[R[at + j]], ay = Y[R[at + j]], dx = X[R[at + j + 1]] - ax, dy = Y[R[at + j + 1]] - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) continue;
      const ux = dx / len, uy = dy / len;
      for (; next < run + len; next += GAP) {
        const t = next - run, cx = ax + ux * t, cy = ay + uy * t;
        if (!raster.isRoad(cx, cy)) continue;
        if (junctions.near(cx, cy, 11) || crossings.near(cx, cy, 4)) { stats.junction++; continue; }
        const kr = kerbDistance(raster, cx, cy, -uy, ux, 46), kl = kerbDistance(raster, cx, cy, uy, -ux, 46);
        if (kr >= 46 || kl >= 46) continue;
        // wide enough for a row: a viale by name, or 15 m of roadway
        const wide = kr + kl + back;
        if (wide < (viale ? 9 : 15)) continue;
        for (const side of [1, -1]) {
          const nx = -uy * side, ny = ux * side, kerb = side > 0 ? kr : kl;
          let pave = 0;
          for (let d = kerb + 0.1; d < kerb + 14; d += 0.25) {
            const px = cx + nx * d, py = cy + ny * d;
            if (raster.isRoad(px, py)) break;
            // (the kerbstone itself is painted without a surface: the first half metre may be plain)
            if (inp.surfAt(px, py) !== 3) { if (pave === 0 && d < kerb + 0.6) continue; break; }
            pave = d - kerb;
          }
          if (pave < 1.9) { stats.narrowPavement++; continue; }
          const off = Math.max(0.8, Math.min(1.7, pave * 0.38));
          const x = cx + nx * (kerb + off), z = cy + ny * (kerb + off);
          const seed = hash(x, z);
          let scale = 0.96 + 0.2 * hash(z, x);
          // the whole foot of the stem, flare included, clear of anything that reads as roadway (a younger,
          // slimmer tree where the pavement is tight)
          if (!offRoad(raster, x, z, foot * scale)) {
            if (!offRoad(raster, x, z, foot * scale * 0.82)) { stats.narrowPavement++; continue; }
            scale *= 0.82;
          }
          if (poles.near(x, z, 1.8) || mapped.near(x, z, 7.5) || own.near(x, z, 7.5)) { stats.taken++; continue; }
          // (a lamp's head or a tram pole's top inside a crown: the tree gives way)
          if (lamps.near(x, z, LAMP_CLEAR)) { stats.lamp++; continue; }
          // (where the map's roadway runs under a house front, so does its pavement: nothing is planted indoors)
          if (walls.inside(x, z)) { stats.indoors++; continue; }
          const room = walls.dist(x, z, 14) - PROJECTION;
          // the opposite side: the crown may not reach the house fronts across a narrow viale
          const across = wide + off;
          let habit = -1, fit = scale;
          const rot = Math.atan2(ny, -nx);
          for (let h = 0; h < HABITS.length && habit < 0; h++) {
            let s = Math.min(scale, room / ext[h].back, (across + 1) / ext[h].front);
            if (s < scale * 0.8) continue;
            // (the whole crown, sides and front too, clear of the walls standing at its height: AvenueRows draws it
            // `s` wide and at least 0.95 tall)
            if (fp) {
              const crown = crowns[h];
              while (s >= scale * 0.8 && crownClash(fp, crown, x, z, s, rot, Math.max(0.95, s * 0.94) / s) > 0) s *= 0.96;
              if (s < scale * 0.8) { stats.walls++; continue; }
            }
            habit = h; fit = s;
          }
          if (habit < 0) { stats.noRoom++; continue; }
          own.add(x, z);
          // the habit's +x is the side it grows toward: the roadway
          trees.push({ x, z, rot, scale: fit, habit, seed });
          stats.habits[habit]++;
          planted++;
        }
      }
      run += len;
    }
    if (planted) stats.streets++;
  }
  stats.trees = trees.length;
  // (recounted with the same disc the stem's foot fills)
  for (const t of trees) if (!offRoad(raster, t.x, t.z, foot * t.scale)) stats.onRoad++;
  return { trees, stats, crowns };
}

/** where a row tree's stem meets the pavement: for tree pits and grates (x, z in metres; radii at the ground) */
export interface TreeFoot { x: number; z: number; /** the stem itself */ trunk: number; /** its flared foot, with a little air */ foot: number }

/**
 * The row trees' feet, read-only, from the list `avenueTrees()` returns. `foot` is the flared foot's radius at
 * scale 1 (the same value the planting was given; the grown planes' is 0.63 to 0.68 m) and `trunk` the stem's
 * (0.33 to 0.35 m): both shrink with a tree fitted into a tight spot.
 */
export function treeFeet(trees: readonly AvenueTree[], foot = FOOT, trunk = 0.35): TreeFoot[] {
  return trees.map((t) => ({ x: t.x, z: t.z, trunk: trunk * t.scale, foot: foot * t.scale }));
}

type Cards = { make: (species: string, variant: number, lod: number) => THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material };

/** The rows, instanced per habit, variant and level of detail; re-partitioned around the view like the Forest. */
export class AvenueRows {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[][] = [];
  private mats: Float32Array[] = [];
  private pos: Float32Array[] = [];
  private lastX = Infinity; private lastZ = Infinity; private lastR = -1;
  nearR = 150; midR = 430; cull = 950;
  /** the tree pits, one instanced mesh (the caller culls it by distance) */
  readonly pits: THREE.InstancedMesh;

  constructor(trees: AvenueTree[], cards: Cards) {
    const VARIANTS = 2;
    // the pit each stem stands in: a square of dark earth let into the pavement
    const pit = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1c1712, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), Math.max(1, trees.length));
    {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      trees.forEach((t, i) => pit.setMatrixAt(i, m4.compose(p.set(t.x, 0.153, t.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.rot), one)));
      pit.count = trees.length;
      pit.receiveShadow = true;
    }
    this.pits = pit;
    this.group.add(pit);
    const buckets: AvenueTree[][] = Array.from({ length: HABITS.length * VARIANTS }, () => []);
    for (const t of trees) buckets[t.habit * VARIANTS + (t.seed > 0.5 ? 1 : 0)].push(t);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    buckets.forEach((list, b) => {
      const mats = new Float32Array(list.length * 16), pos = new Float32Array(list.length * 2);
      list.forEach((t, j) => {
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.rot);
        // (a tree fitted into a tight spot is narrower, not shorter: under 0.95 of its height the lowest leaves on
        // the road side, grown at 5.8 m, would hang under 5.5 m, in the way of a tram's wire and a lorry's roof)
        sc.set(t.scale, Math.max(0.95, t.scale * (0.94 + ((t.seed * 7.1) % 1) * 0.12)), t.scale * (0.92 + ((t.seed * 3.3) % 1) * 0.16));
        m4.compose(p.set(t.x, 0.15 + lift.at(t.x, 0.15, t.z), t.z), q, sc).toArray(mats, j * 16);
        pos[j * 2] = t.x; pos[j * 2 + 1] = t.z;
      });
      this.mats.push(mats); this.pos.push(pos);
      const species = HABITS[Math.floor(b / VARIANTS)], variant = b % VARIANTS;
      this.meshes.push([0, 1, 2].map((lod) => {
        const mesh = new THREE.InstancedMesh(list.length ? cards.make(species, variant, lod) : new THREE.BufferGeometry(), cards.material, Math.max(1, list.length));
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.castShadow = lod < 2; mesh.receiveShadow = true;
        mesh.customDepthMaterial = cards.depth;
        mesh.visible = list.length > 0;
        this.group.add(mesh);
        return mesh;
      }));
    });
  }

  /** every row tree as drawn, per bucket (habit x variant): its instance matrices, read-only (the placement audit) */
  get instanceSets(): readonly { habit: number; variant: number; mats: Float32Array }[] { return this.mats.map((mats, b) => ({ habit: Math.floor(b / 2), variant: b % 2, mats })); }

  // the grown plane trees (planeTrees.ts), once loaded: per bucket, per level of detail, wood and leaves
  private plane: THREE.InstancedMesh[][][] | null = null;
  private planeR: [number, number, number] = [45, 130, 320];
  /** (with a view) what casts the rows' shadows: copies of the same trees drawn into the shadow map only, each
   *  at the detail its shadow needs, whether or not the tree itself is in sight */
  private casters: THREE.InstancedMesh[][][] | null = null;
  /** per bucket: the tree as one card with its eight baked sides, for the distance */
  private far: (THREE.InstancedMesh | null)[] | null = null;
  /** the grown trees' hand-over bands (planeTrees.ts `fade`): near, mid, far, impostor */
  private bands: { value: THREE.Vector4 }[] | null = null;
  readonly shadowGroup = new THREE.Group();
  private view: View | null = null;
  private lastV = -1;
  /** a crown's reach and height (m), for the view's tests */
  private reach = 11; private tall = 22;
  stats = { near: 0, mid: 0, far: 0, cards: 0, casting: 0 };
  /** trees are sorted by what the view sees; their shadows are cast by stand-ins */
  useView(view: View) { this.view = view; view.shadowOnly.push(this.shadowGroup); this.shadowGroup.visible = false; this.group.add(this.shadowGroup); this.lastR = -1; }

  /**
   * Draws the rows with the plane trees grown in Blender near the camera (three levels of detail out to
   * `lodDistances[2]`); the card trees' far copy stays beyond that. Buckets are habit x variant, as built.
   */
  usePlaneTrees(pt: PlaneTrees) {
    const names = [['plane_free_a', 'plane_free_b'], ['plane_lean_a', 'plane_lean_b'], ['plane_over_a', 'plane_over_b']];
    this.planeR = pt.lodDistances;
    // (levels hand over by a dithered cross-fade where they go by distance from the eye: `update` sets the bands)
    this.bands = CULL.lod ? pt.fade.bands : null;
    this.plane = this.mats.map((mats, b) => {
      const n = Math.max(1, mats.length / 16);
      const v = pt.byName.get(names[Math.floor(b / 2)]?.[b % 2] ?? '') ?? pt.variants[0];
      const M = pt.materials[v.species];
      return [0, 1, 2].map((lod) => {
        const L = v.lods[lod], parts: THREE.InstancedMesh[] = [];
        const F = this.bands ? pt.fade.materials[v.species][lod] : M;
        for (const [g, m, depth] of [[L?.wood, F.bark, M.barkDepth], [L?.leaf, F.leaf, M.leafDepth]] as const) {
          if (!g) continue;
          const im = new THREE.InstancedMesh(g, m, n);
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          im.frustumCulled = false;
          im.count = 0;
          im.castShadow = lod < 2; im.receiveShadow = true;
          im.customDepthMaterial = depth;
          this.group.add(im);
          parts.push(im);
        }
        return parts;
      });
    });
    if (pt.impostor && CULL.lod) {
      const imp = pt.impostor;
      this.far = this.mats.map((mats, b) => {
        const v = pt.byName.get(names[Math.floor(b / 2)]?.[b % 2] ?? '') ?? pt.variants[0];
        if (!v.impostor) return null;
        const im = new THREE.InstancedMesh(imp.geometry, (this.bands && pt.fade.impostor(v)) || imp.material(v), Math.max(1, mats.length / 16));
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false; im.count = 0; im.receiveShadow = true;
        this.group.add(im);
        return im;
      });
    }
    if (this.view) {
      this.reach = Math.max(...pt.variants.map((v) => Math.max(v.extent.front, v.extent.side, v.extent.back))) * 1.3;
      // (a row tree is scaled up to 1.16 and stretched up to 1.06 and 1.08 on its own axes)
      this.tall = Math.max(...pt.variants.map((v) => v.extent.top)) * 1.3;
      this.casters = this.mats.map((mats, b) => {
        const n = Math.max(1, mats.length / 16);
        const v = pt.byName.get(names[Math.floor(b / 2)]?.[b % 2] ?? '') ?? pt.variants[0];
        const M = pt.materials[v.species];
        return [0, 1, 2].map((lod) => {
          const L = v.lods[lod], parts: THREE.InstancedMesh[] = [];
          for (const [g, m, depth] of [[L?.wood, M.bark, M.barkDepth], [L?.leaf, M.leaf, M.leafDepth]] as const) {
            if (!g) continue;
            const im = new THREE.InstancedMesh(g, m, n);
            im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            im.frustumCulled = false; im.count = 0; im.castShadow = true;
            im.customDepthMaterial = depth;
            this.shadowGroup.add(im);
            parts.push(im);
          }
          return parts;
        });
      });
      for (const lods of this.plane) for (const parts of lods) for (const im of parts) im.castShadow = false;
    }
    // the card trees' near and mid copies are no longer drawn
    for (const ms of this.meshes) { ms[0].count = 0; ms[1].count = 0; }
    this.lastR = -1;
  }

  /** `eye`: the camera (with a view and lighter copies sooner, a tree's detail goes by its distance from the eye, not from the view's centre) */
  update(x: number, z: number, cameraDistance: number, eye?: THREE.Vector3) {
    const cityView = cameraDistance > 900;
    const near = cityView ? 0 : this.nearR, mid = cityView ? 260 : this.midR;
    const far = cityView ? Infinity : Math.max(this.cull, cameraDistance * 7);
    // (the camera distance moves the grown trees' detail too: re-partition when it changes by 10 m)
    const key = near + (cityView ? 0.5 : 0) + far * 1e-6 + (this.plane ? Math.round(cameraDistance / 10) * 1e-9 : 0);
    // (the grown trees switch detail within tens of metres: re-partition more often)
    const step = this.plane && !cityView ? 6 : 20;
    const view = cityView ? null : this.view;
    if (Math.hypot(x - this.lastX, z - this.lastZ) < step && key === this.lastR && (!view || view.version === this.lastV)) return;
    this.lastX = x; this.lastZ = z; this.lastR = key; this.lastV = view ? view.version : -1;
    const R = this.reach, T = this.tall;
    // shadows: the detail a shadow needs falls off sooner than the tree's own (the map has 7 cm to a texel)
    const s2 = CULL.proof ? [1e12, 1e12, 1e12] : CULL.lod ? [25 * 25, 70 * 70, 260 * 260] : [this.planeR[0] ** 2, this.planeR[1] ** 2, this.planeR[1] ** 2];
    const st = this.stats;
    st.near = st.mid = st.far = st.cards = st.casting = 0;
    const n2 = near * near, m2 = mid * mid, f2 = far * far;
    const plane = this.plane && !cityView ? this.plane : null;
    const byEye = !!(eye && view && CULL.lod);
    const p2 = CULL.proof ? [1e12, 1e12, 1e12] : (byEye ? [34, 100, this.planeR[2]] : this.planeR).map((r) => r * r);
    const ex = eye?.x ?? 0, ey2 = (eye?.y ?? 0) ** 2, ez = eye?.z ?? 0;
    // hand-overs: within a few metres of a switch distance a tree is drawn at both levels, and each level's material keeps its
    // share of the pixels (planeTrees.ts withFade). Only where detail goes by the eye's distance, as the shader's does.
    const fading = byEye && !!this.bands && !CULL.proof && !!plane;
    const TD = [34, 100, this.planeR[2]], WD = fading ? [3, 8, this.far ? 16 : 0] : [0, 0, 0];
    // (the lists are redone every `step` metres of travel while the shader fades by the eye's own distance, so a tree
    // is on both lists that much sooner than its hand-over begins and that much longer than it lasts)
    const lo2 = [0, (TD[0] - WD[0] - step) ** 2, (TD[1] - WD[1] - step) ** 2, (TD[2] - WD[2] - step) ** 2];
    const hi2 = fading ? [(TD[0] + WD[0] + step) ** 2, (TD[1] + WD[1] + step) ** 2, (TD[2] + WD[2] + step) ** 2] : p2;
    if (this.bands) {
      const B = this.bands;
      if (fading) { B[0].value.set(-1e9, TD[0], 1, WD[0]); B[1].value.set(TD[0], TD[1], WD[0], WD[1]); B[2].value.set(TD[1], WD[2] ? TD[2] : 1e9, WD[1], WD[2] || 1); B[3].value.set(TD[2], 1e9, WD[2] || 1, 1); }
      else for (const b of B) b.value.set(-1e9, 1e9, 1, 1);
    }
    // (distances are taken from the view's centre: the camera stands this much further off)
    const lift = (cameraDistance * 0.85) ** 2;
    for (let k = 0; k < this.meshes.length; k++) {
      const mats = this.mats[k], pos = this.pos[k];
      if (!pos.length) continue;
      const arrs = this.meshes[k].map((m) => m.instanceMatrix.array as Float32Array);
      const counts = [0, 0, 0], pc = [0, 0, 0], sc = [0, 0, 0];
      const fk = plane ? this.far?.[k] ?? null : null;
      let fc = 0;
      const pk = plane?.[k];
      const ck = pk && view ? this.casters?.[k] : null;
      for (let j = 0; j < pos.length / 2; j++) {
        const dx = pos[j * 2] - x, dz = pos[j * 2 + 1] - z, d2 = dx * dx + dz * dz;
        if (d2 > f2) continue;
        const mi = j * 16;
        if (view) {
          const px = pos[j * 2], pz = pos[j * 2 + 1];
          const seen = view.sees(px, pz, R, T);
          if (ck && d2 + lift < s2[2] && (seen || view.shadowSeen(px, pz, R, T))) {
            const lod = d2 + lift < s2[0] ? 0 : d2 + lift < s2[1] ? 1 : 2;
            for (const im of ck[lod]) copy16(im.instanceMatrix.array as Float32Array, sc[lod] * 16, mats, mi);
            sc[lod]++; st.casting++;
          }
          if (!seen) {
            // (round the car the reflection probe still sees it: the lightest copy stands in)
            if (!pk || d2 > 45 * 45) continue;
            for (const im of pk[2]) copy16(im.instanceMatrix.array as Float32Array, pc[2] * 16, mats, mi);
            pc[2]++;
            continue;
          }
        }
        const dd = byEye ? (pos[j * 2] - ex) ** 2 + (pos[j * 2 + 1] - ez) ** 2 + ey2 : d2 + lift;
        if (pk && dd < hi2[2]) {
          const lod = dd < p2[0] ? 0 : dd < p2[1] ? 1 : 2;
          if (!fading) {
            for (const im of pk[lod]) copy16(im.instanceMatrix.array as Float32Array, pc[lod] * 16, mats, mi);
            pc[lod]++;
          } else for (let l = 0; l < 3; l++) if (dd >= lo2[l] && dd < hi2[l]) {
            for (const im of pk[l]) copy16(im.instanceMatrix.array as Float32Array, pc[l] * 16, mats, mi);
            pc[l]++;
          }
          if (dd < p2[2]) { if (lod === 0) st.near++; else if (lod === 1) st.mid++; else st.far++; }
          // (in the last hand-over the card is drawn as well)
          if (!fading || dd < lo2[3] || !fk) continue;
        }
        st.cards++;
        // (beyond the grown tree: the same tree baked on a card, so its outline does not change)
        if (fk) { copy16(fk.instanceMatrix.array as Float32Array, fc * 16, mats, mi); fc++; continue; }
        const lod = pk ? 2 : d2 < n2 ? 0 : d2 < m2 ? 1 : 2;
        copy16(arrs[lod], counts[lod] * 16, mats, mi);
        counts[lod]++;
      }
      this.meshes[k].forEach((m, lod) => { m.count = counts[lod]; uploadInstances(m, m.count, false); });
      if (this.plane) this.plane[k].forEach((parts, lod) => { for (const im of parts) { im.count = plane ? pc[lod] : 0; uploadInstances(im, im.count, false); } });
      const fm = this.far?.[k];
      if (fm) { fm.count = fc; uploadInstances(fm, fc, false); }
      if (this.casters) this.casters[k].forEach((parts, lod) => { for (const im of parts) { im.count = ck ? sc[lod] : 0; uploadInstances(im, im.count, false); } });
    }
  }
}
