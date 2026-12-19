// Cars parked along the kerbs, the way Milan's streets look. The layout is the simulation's (src/sim/parking.ts):
// cars and the network see them and can hit them; this draws every one the camera can see, out to where a car is a
// few pixels long, and fades the last of them out. The model is the modern Fiat 500 (tools/blender/modern_cars.py,
// "Fiat Abarth 500" by Luquita, CC-BY) and its companions, each car in its own colour.
import * as THREE from 'three';
import { CAR_ATLAS, ModelFleet } from './modelFleet';
import type { ParkedSpot } from '../sim/parking';
import { CULL, type View } from './cull';
import { NEXT } from '../flags';
import { lift } from '../city/lift';

/** (?v=next, atlas cars) where the far copy takes over from the mid one (m); ?carfar=42 as it was, for comparison */
export const CAR_FAR_FROM = CAR_ATLAS ? Number(new URLSearchParams(location.search).get('carfar') ?? 200) : 0;

/**
 * How far the kerbside cars are drawn: by their size on screen. A car of CAR_LEN through the stage's lens (LENS, its
 * vertical field in degrees) in a window `innerHeight` pixels high is FLAT_PX pixels long where the box copy takes
 * over, FADE_PX where it begins to fade out and GONE_PX where it is gone: about 570, 1,140 and 1,710 m in a window
 * 884 pixels high. From the City overview's 2,700 m a car would be under 3 pixels and none is drawn; zoom in and the
 * streets fill. (The lens widens a few degrees with the drive camera's speed; a car is then a little smaller.)
 */
const CAR_LEN = 4, LENS = 38, FLAT_PX = 9, FADE_PX = 4.5, GONE_PX = 3;
/** with no view to test against (the lite tier, where only the far copy is drawn): the cars within this many metres of
 *  the eye towards where the camera looks, the last 40 m fading */
const PLAIN_REACH = 170;
/** (no view) the half-angle of the cone round the line of sight that is drawn: a wide window's corners and some */
const PLAIN_COS = Math.cos((55 * Math.PI) / 180);
/** in a proof (CULL.proof) every car is drawn at full detail: then only this far, fading over the last 40 m */
const PROOF_REACH = 150;
/** the street views' shadow map covers the street ahead (stage.ts placeLights): a car further from the eye casts nothing.
 *  A car out of sight casts only within SHADOW_ONLY of the eye: further off, a shadow from behind a house is a speck */
const STREET_SHADOWS = 450, SHADOW_ONLY = 200;
/** the side of a cell of the kerbside cars' grid, and of a block of 4 x 4 cells (m) */
const CELL = 64, BLOCK = 256;
/** within this of the focus every car is drawn, seen or not: round the hero the reflection probe sees them (m) */
const PROBE_R = 30;
/** a car's footprint radius and its height for the view's tests (m) */
const CAR_R = 2.4, CAR_TOP = 1.6;
/** from this high (m) the house fronts hide next to nothing: a car the view's frustum holds is drawn untested */
const HIGH = 120;
/** the copies each level can hold: near (within 20 m), mid (to 200 m), far (to 570 m), box (every kerbside car) */
const SIZES: [number, number, number, number] = [512, 2048, 8192, 16384];
/** (without ?v=next, unchanged) the nearest this many cars to the focus within RADIUS (m), picked twice a second */
const NEAR = 24, RADIUS = 130;

type Spot = ParkedSpot;
// (a parked car stands on the ground where it is, or on its deck's base on a deck: src/city/lift.ts; kept per spot until
// the spot moves)
const lifted = new WeakMap<Spot, number>();
const ys = (s: Spot) => { let g = lifted.get(s); if (g === undefined) lifted.set(s, (g = lift.at(s.x, s.y ?? 0, s.z))); return (s.y ?? 0) + g; };
/** a cell of the kerbside cars' grid (or a block of cells): the box round its cars (their size included), its tallest
 *  car's top, its cars (or its cells) */
interface Box { x0: number; z0: number; x1: number; z1: number; cx: number; cz: number; r: number; top: number }
interface Cell extends Box { spots: number[] }
interface Block extends Box { cells: Cell[] }

export class ParkedCars {
  readonly group = new THREE.Group();
  /** the kerbside cars */
  private spots: Spot[] = [];
  /** the kerbside cars, every one in sight out to `fadeEnd`; levels and the far edge cross-fade (ModelFleet.fades) */
  readonly fleet: ModelFleet;
  /** the cars of a car park (ParkedSpot.park: the deck's): all drawn while the focus is within PARK_RADIUS (the Bussa's
   *  car park full from above, as in the aerial reference), with no edge of their own */
  private parks: ModelFleet;
  private park: Spot[] = [];
  private static PARK_RADIUS = 900;
  private static PARK_MAX = 320;
  /** (?v=next) what is in sight: a car is drawn if the view sees it, or casts its shadow if the view sees that */
  view: View | null = null;
  /** from the eye (m): where the farthest kerbside cars begin to fade out and where they are gone */
  fadeStart = 0;
  fadeEnd = 0;
  private blocks: Block[] = [];
  /** each kerbside car's matrix, made once (ModelFleet.addAt) */
  private mats = new Float32Array(0);
  private camera = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private dir = new THREE.Vector3();
  /** where the eye and the focus were when the cars were last picked, and the view's version then */
  private lastEye = new THREE.Vector3(1e9, 0, 0);
  private lastFx = 1e9; private lastFz = 0;
  private lastV = -1;
  /** the eye's travel over the last frame (m), and where it was */
  private speed = 0;
  private prevEye = new THREE.Vector3(1e9, 0, 0);
  /** how far the eye may travel from where the cars were last picked before the lists no longer hold (m) */
  private slack = 0;
  /** the camera's own position (`update`'s eye: the same vector every frame), the focus last given, and the scene whose
   *  drawing is watched (`watch`) */
  private eyeRef: THREE.Vector3 | null = null;
  private fx = 0; private fz = 0;
  private watched: THREE.Object3D | null = null;
  /** the levels' switch distances and the edge when the cars were last picked: a change picks them again */
  private lastLod = [0, 0, 0, 0];
  private fresh = true;
  /** frames left in which every level of every model is drawn once out of sight (its program made before it is needed) */
  private warm = 0;
  /** (without ?v=next) when the cars were last picked */
  private last = -1e9;

  constructor() {
    // (without ?v=next the app is unchanged: one fleet for both kinds, no fades, the nearest NEAR to the focus)
    this.fleet = NEXT ? new ModelFleet(0, true, false, SIZES) : new ModelFleet(NEAR + ParkedCars.PARK_MAX, true, false);
    this.fleet.fades = NEXT; this.fleet.boxes = NEXT;
    this.parks = NEXT ? new ModelFleet(ParkedCars.PARK_MAX, true, false) : this.fleet;
    this.group.name = 'parked-cars';
  }

  /** (?v=next) one shadow stand-in a model (ModelFleet.castWith); call before load() */
  castWith(shadowOnly: THREE.Object3D[]) { for (const f of this.fleets) f.castWith(shadowOnly); }

  private get fleets() { return this.parks === this.fleet ? [this.fleet] : [this.fleet, this.parks]; }

  /**
   * Weak GPUs (src/render/stage.ts lite tier): parked cars, which never move, are drawn only with the light
   * 'far' copy (its wheels built in: one draw per material instead of a body and four wheel sets) and cast no
   * shadow. Measured on a Redmi Note 9S: 169 draw calls a frame down to a few dozen. Call before load().
   */
  setLite() {
    for (const f of this.fleets) { f.shadows = false; f.nearFrom = 0; f.farFrom = 0; }
    this.fleet.boxes = false;
  }

  /** Loads the car models parked cars are drawn with (any mix of modern_cars.py GLBs). */
  async load(models: Record<string, string>) {
    await Promise.all(Object.entries(models).flatMap(([t, url]) => this.fleets.map((f) => f.load(t, url))));
    for (const f of this.fleets) {
      this.group.add(f.mesh);
      // parked cars sit still: full detail only very close, the lighter copies beyond
      if (f.shadows) { f.nearFrom = 18; f.farFrom = 70; }
      // (with lighter copies sooner: they never roll, so the far copy with its wheels built in stands in from 24 m,
      // a draw per material instead of a body and four wheel sets, and the one-mesh copy from 40 m)
      if (f.shadows && CULL.lod) { f.nearFrom = 24; f.farFrom = 24; f.flatFrom = 40; }
      // (atlas cars: every level is one draw, so the mid copy is used again and the small far copy waits for 45 m)
      if (f.shadows && CULL.lod && CAR_ATLAS) { f.nearFrom = 20; f.farFrom = 45; }
      // (the far copy waits for 200 m, traffic's as well: src/main.ts)
      if (f.shadows && CULL.lod && CAR_ATLAS && CAR_FAR_FROM) f.farFrom = CAR_FAR_FROM;
    }
    this.warm = 2; this.fresh = true;
  }

  /** The parked cars to draw: the simulation's layout (src/sim/parking.ts), so what is drawn is what cars meet. */
  setSpots(spots: ParkedSpot[]) {
    this.spots = spots.filter((s) => !s.park);
    this.park = spots.filter((s) => s.park).slice(0, ParkedCars.PARK_MAX);
    // each kerbside car's matrix, as ModelFleet.add makes it; the cars by cell
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
    this.mats = new Float32Array(this.spots.length * 16);
    const empty = () => ({ x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, cx: 0, cz: 0, r: 0, top: 0 });
    const grow = (b: Box, x: number, z: number, top: number) => {
      b.x0 = Math.min(b.x0, x - CAR_R); b.x1 = Math.max(b.x1, x + CAR_R); b.z0 = Math.min(b.z0, z - CAR_R); b.z1 = Math.max(b.z1, z + CAR_R);
      b.top = Math.max(b.top, top);
    };
    const close = (b: Box) => { b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2; b.r = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2; };
    const byCell = new Map<number, Cell>(), byBlock = new Map<number, Block>();
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i], top = (ys(s)) + CAR_TOP;
      m.compose(at.set(s.x, ys(s), s.z), q.setFromAxisAngle(up, -s.h), one).toArray(this.mats, i * 16);
      const k = Math.floor(s.x / CELL) * 65536 + Math.floor(s.z / CELL), kb = Math.floor(s.x / BLOCK) * 65536 + Math.floor(s.z / BLOCK);
      let c = byCell.get(k), b = byBlock.get(kb);
      if (!b) byBlock.set(kb, (b = { ...empty(), cells: [] }));
      if (!c) { byCell.set(k, (c = { ...empty(), spots: [] })); b.cells.push(c); }
      c.spots.push(i);
      grow(c, s.x, s.z, top); grow(b, s.x, s.z, top);
    }
    for (const c of byCell.values()) close(c);
    this.blocks = [...byBlock.values()];
    for (const b of this.blocks) close(b);
    this.fresh = true;
  }

  /** A kerbside car the car you drive shoved (src/sim/handling.ts): drawn where its spot now says, picked again */
  moved(spot: ParkedSpot) {
    const i = this.spots.indexOf(spot);
    if (i < 0) return;
    lifted.delete(spot);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -spot.h);
    m.compose(new THREE.Vector3(spot.x, ys(spot), spot.z), q, new THREE.Vector3(1, 1, 1)).toArray(this.mats, i * 16);
    this.fresh = true;
  }

  get count() { return this.spots.length; }
  /** parked spots nearest to (x, z), for debugging and pinned shots */
  nearest(x: number, z: number, n = 5) { return [...this.spots].sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2)).slice(0, n); }

  /** the kerbside cars' edge, from the eye (m), and where the box copy takes over */
  private reach() {
    const F = this.fleet;
    if (CULL.proof) { this.fadeStart = PROOF_REACH - 40; this.fadeEnd = PROOF_REACH; return; }
    if (!this.view || !F.shadows) { this.fadeStart = PLAIN_REACH - 40; this.fadeEnd = PLAIN_REACH; return; }
    const px = (CAR_LEN * Math.max(200, innerHeight)) / (2 * Math.tan((LENS * Math.PI) / 360));
    this.fadeStart = px / FADE_PX; this.fadeEnd = px / GONE_PX;
    if (F.boxed) F.flatFrom = Math.max(F.farFrom + 60, px / FLAT_PX);
  }

  /**
   * Draws every kerbside car the view sees (or whose shadow it sees) out to `fadeEnd` from the eye, and the car park's
   * as before. The cars are picked again whenever the view has been sorted again (the camera has moved a metre or
   * turned three degrees: the view's answers hold for that much), a frame after the trees and props; between picks
   * the shader fades each car by its own distance from the eye every frame, so a pick never adds or drops a car that
   * shows: one comes in or goes out only past `fadeEnd`, where it has no pixels left.
   */
  update(time: number, fx: number, fz: number, eye?: THREE.Vector3) {
    if (!NEXT) { this.nearestOnly(time, fx, fz, eye); return; }
    const F = this.fleet;
    if (!F.ready) return;
    if (eye) this.eyeRef = eye;
    this.fx = fx; this.fz = fz;
    this.watch();
    const view = this.view;
    const E = this.eye.copy(eye ?? this.camera.set(fx, 0, fz));
    const step = E.distanceTo(this.prevEye);
    this.speed = step < 1e5 ? step : 0; this.prevEye.copy(E);
    this.reach();
    const lod = this.lastLod;
    const changed = lod[0] !== F.nearFrom || lod[1] !== F.farFrom || lod[2] !== F.flatFrom || lod[3] !== this.fadeEnd;
    const travel = E.distanceTo(this.lastEye);
    // (after a sort of the view the cars wait their turn: this runs before the frame's view is taken, so the age it
    // reads is the last frame's, and 2 here is the third frame after the sort; trees and props have the two before.
    // With no view: a metre and a half of travel, or of the focus, which is where the camera looks.) Whatever the
    // view, the cars are picked again before the eye can leave the slack they were picked with: this runs before the
    // camera moves, so the frame drawn next stands a step further on, and a zoom gathers pace from frame to frame
    let go = this.fresh || changed || this.warm > 0 || CULL.proof || travel + 2.5 * this.speed > this.slack;
    if (!go) go = view ? view.version !== this.lastV && view.due(2, this.lastV) : travel > 1.5 || Math.hypot(fx - this.lastFx, fz - this.lastFz) > 1.5;
    if (!go) return;
    this.pick(E, fx, fz);
  }

  /**
   * This runs before the camera moves for the frame (src/main.ts, drawCars), so a camera that sets off at once (a
   * zoom's or the Overview button's first frame takes it a quarter of its distance) would draw a frame from outside
   * the slack the cars were picked with. The scene's own hook runs as each picture of it begins, before anything is
   * sorted or drawn: from the camera this frame is drawn from, the cars are picked again there if it has gone that far.
   * (A hook already on the scene is kept and runs first; the reflection probe's cameras are passed over.)
   */
  private watch() {
    const scene = this.group.parent;
    if (!scene || !(scene as THREE.Scene).isScene || this.watched === scene) return;
    this.watched = scene;
    const before = scene.onBeforeRender;
    scene.onBeforeRender = (...a: Parameters<THREE.Object3D['onBeforeRender']>) => {
      before.apply(scene, a);
      const at = a[2].position;
      if (at !== this.eyeRef || !this.fleet.ready || at.distanceTo(this.lastEye) <= this.slack) return;
      const step = at.distanceTo(this.prevEye);
      this.speed = step < 1e5 ? step : 0;
      this.reach();
      this.pick(this.eye.copy(at), this.fx, this.fz);
    };
  }

  /** picks the kerbside cars from the eye at E (see `update`), and the car park's */
  private pick(E: THREE.Vector3, fx: number, fz: number) {
    const F = this.fleet, view = this.view, eye = this.eyeRef;
    const lod = this.lastLod;
    this.fresh = false;
    this.lastV = view ? view.version : -1;
    this.lastEye.copy(E); this.lastFx = fx; this.lastFz = fz;
    lod[0] = F.nearFrom; lod[1] = F.farFrom; lod[2] = F.flatFrom; lod[3] = this.fadeEnd;

    // how far a car's distance from the eye may change before the next pick (no more than the eye travels): three
    // frames at the eye's pace, 3 m at least. (A zoom, which gathers pace, is picked again every frame)
    const slack = this.slack = Math.min(this.fadeEnd / 2, Math.max(3, 3 * this.speed));
    F.edge[0] = this.fadeStart; F.edge[1] = this.fadeEnd; F.slack = slack;
    F.begin(E);
    const types = F.types, D = this.fadeEnd + slack, D2 = D * D, ey2 = E.y * E.y;
    // shadows only where they can fall into the shadow map (the street views' covers the street ahead), and none for the
    // cars that are fading out
    const street = Math.hypot(E.x - fx, E.z - fz, E.y) < 160;
    const castR = Math.min(this.fadeStart, street ? STREET_SHADOWS : Infinity), cast2 = castR * castR, only2 = Math.min(castR, SHADOW_ONLY) ** 2;
    // (no view: a cone round the line from the eye to the focus)
    const dir = this.dir.set(fx - E.x, 1 - E.y, fz - E.z);
    const aim = dir.lengthSq() > 1 ? (dir.normalize(), true) : false;
    const typeOf = (s: Spot) => types[Math.floor(s.t * types.length) % types.length];
    const spots = this.spots, mats = this.mats, high = E.y > HIGH;
    // the distance from the eye to a box's nearest point, squared; whether a box lies within PROBE_R of the focus; and
    // whether a box can be passed over whole: neither it nor (within the shadows' reach) its shadow in sight
    const near2 = (b: Box) => Math.max(b.x0 - E.x, 0, E.x - b.x1) ** 2 + Math.max(b.z0 - E.z, 0, E.z - b.z1) ** 2 + ey2;
    const probed = (b: Box) => Math.max(b.x0 - fx, 0, fx - b.x1) ** 2 + Math.max(b.z0 - fz, 0, fz - b.z1) ** 2 < PROBE_R * PROBE_R;
    const hidden = (b: Box, d2: number) => !view!.sees(b.cx, b.cz, b.r, b.top) && !(d2 < only2 && view!.shadowSeen(b.cx, b.cz, b.r, b.top));
    for (const b of this.blocks) {
      const bd2 = near2(b);
      if (bd2 > D2 || (view && !probed(b) && hidden(b, bd2))) continue;
      for (const c of b.cells) {
        const cd2 = near2(c);
        if (cd2 > D2) continue;
        const probe = probed(c);
        // (a cell neither seen nor casting into sight is passed over whole; from high up, one wholly inside the view's
        // frustum needs no test car by car)
        let each = !!view;
        if (view && !probe) {
          if (hidden(c, cd2)) continue;
          if (high && view.inView(c.cx, c.top / 2, c.cz, -(c.r + c.top / 2))) each = false;
        }
        for (const i of c.spots) {
          const s = spots[i], y = ys(s), dx = s.x - E.x, dz = s.z - E.z, d2 = dx * dx + dz * dz + ey2;
          if (d2 > D2) continue;
          let seen = true;
          if (view && each) seen = high ? view.inView(s.x, y + CAR_TOP / 2, s.z, CAR_R + CAR_TOP / 2) : view.sees(s.x, s.z, CAR_R, CAR_TOP + y);
          else if (!view && aim && d2 > 625) { const dy = y + 0.75 - E.y; seen = dx * dir.x + dy * dir.y + dz * dir.z > PLAIN_COS * Math.sqrt(dx * dx + dy * dy + dz * dz); }
          if (!seen && probe && (s.x - fx) ** 2 + (s.z - fz) ** 2 < PROBE_R * PROBE_R) seen = true;
          if (seen) F.addAt(mats, i * 16, s.c, typeOf(s), d2 < cast2);
          else if (view && d2 < only2 && view.shadowSeen(s.x, s.z, CAR_R, CAR_TOP + y)) F.castAt(mats, i * 16, s.c, typeOf(s));
        }
      }
    }
    // (once, after the models load: every level drawn once far out of sight, so no program is made while driving)
    if (this.warm > 0) { this.warm--; F.warmAt(E.x + 1e5, E.z + 1e5); }
    F.end();

    // the car park's, as they always were: every one while the focus is within PARK_RADIUS, those out of sight whose
    // shadow is too left out beyond 30 m of the focus, their detail by the eye's distance
    const P = this.parks;
    if (!P.ready) return;
    if (eye && view && CULL.lod) P.begin(this.camera.copy(eye)); else P.begin(this.camera.set(fx, 0, fz));
    for (const s of this.park) {
      const d = (s.x - fx) ** 2 + (s.z - fz) ** 2;
      if (d >= ParkedCars.PARK_RADIUS ** 2) continue;
      if (view && d > PROBE_R * PROBE_R && !view.sees(s.x, s.z, CAR_R, CAR_TOP + (ys(s))) && !view.shadowSeen(s.x, s.z, CAR_R, CAR_TOP + (ys(s)))) continue;
      P.add(s.x, s.z, s.h, s.c, typeOf(s), 0, 0, ys(s));
    }
    P.end();
  }

  /** (without ?v=next, as it always was) the NEAR kerbside cars nearest to the focus, re-picked twice a second */
  private nearestOnly(time: number, fx: number, fz: number, eye?: THREE.Vector3) {
    const view = this.view;
    const swept = !!eye && eye.distanceToSquared(this.lastEye) > 144;
    if (!this.fleet.ready || (!CULL.proof && !swept && time - this.last < 0.5 && (!view || view.version === this.lastV || !view.due(2, this.lastV)))) return;
    this.last = time; this.lastV = view ? view.version : -1;
    if (eye) this.lastEye.copy(eye);
    const near: { s: Spot; d: number }[] = [];
    for (const s of this.spots) {
      const d = (s.x - fx) ** 2 + (s.z - fz) ** 2;
      if (d < RADIUS * RADIUS) near.push({ s, d });
    }
    near.sort((a, b) => a.d - b.d);
    const types = this.fleet.types;
    if (eye && view && CULL.lod) this.fleet.begin(this.camera.copy(eye)); else this.fleet.begin(this.camera.set(fx, 0, fz));
    const draw = (s: Spot, d: number) => {
      if (view && d > 30 * 30 && !view.sees(s.x, s.z, 2.4, 1.6 + (ys(s))) && !view.shadowSeen(s.x, s.z, 2.4, 1.6 + (ys(s)))) return;
      this.fleet.add(s.x, s.z, s.h, s.c, types[Math.floor(s.t * types.length) % types.length], 0, 0, ys(s));
    };
    for (let i = 0; i < Math.min(NEAR, near.length); i++) draw(near[i].s, near[i].d);
    for (const s of this.park) { const d = (s.x - fx) ** 2 + (s.z - fz) ** 2; if (d < ParkedCars.PARK_RADIUS ** 2) draw(s, d); }
    this.fleet.end();
  }
}
