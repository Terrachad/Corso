// Cars parked along the kerbs, the way Milan's streets look. The layout is the simulation's (src/sim/parking.ts):
// cars and the network see them and can hit them; this draws the ones near the camera. The model is the
// modern Fiat 500 (tools/blender/modern_cars.py, "Fiat Abarth 500" by Luquita, CC-BY), each in its own colour.
import * as THREE from 'three';
import { CAR_ATLAS, ModelFleet } from './modelFleet';
import type { ParkedSpot } from '../sim/parking';
import { CULL, type View } from './cull';

const NEAR = 24;          // cars drawn at once (the nearest to the camera's focus)
/** (?v=next, atlas cars) where the far copy takes over from the mid one (m); ?carfar=42 as it was, for comparison */
export const CAR_FAR_FROM = CAR_ATLAS ? Number(new URLSearchParams(location.search).get('carfar') ?? 200) : 0;
const RADIUS = 130;       // metres

type Spot = ParkedSpot;

export class ParkedCars {
  readonly group = new THREE.Group();
  private spots: Spot[] = [];
  readonly fleet: ModelFleet;
  private last = -1e9;
  private camera = new THREE.Vector3();
  /** (?v=next) what is in sight: the cars drawn are the nearest of those the view sees (or whose shadow it sees) */
  view: View | null = null;
  private lastV = -1;
  /** where the eye was when the cars' detail was last chosen */
  private lastEye = new THREE.Vector3(1e9, 0, 0);

  /** the cars of a car park (ParkedSpot.park: the deck's): all drawn while the focus is within PARK_RADIUS, besides the
   *  NEAR kerbside ones (the Bussa's car park full from above, as in the aerial reference) */
  private park: Spot[] = [];
  private static PARK_RADIUS = 900;
  private static PARK_MAX = 320;

  constructor() {
    this.fleet = new ModelFleet(NEAR + ParkedCars.PARK_MAX, true, false);
    this.group.name = 'parked-cars';
  }

  /**
   * Weak GPUs (src/render/stage.ts lite tier): parked cars, which never move, are drawn only with the light
   * 'far' copy (its wheels built in: one draw per material instead of a body and four wheel sets) and cast no
   * shadow. Measured on a Redmi Note 9S: 169 draw calls a frame down to a few dozen. Call before load().
   */
  /** (?v=next) one shadow stand-in a model (ModelFleet.castWith); call before load() */
  castWith(shadowOnly: THREE.Object3D[]) { this.fleet.castWith(shadowOnly); }

  setLite() { this.fleet.shadows = false; this.fleet.nearFrom = 0; this.fleet.farFrom = 0; }

  /** Loads the car models parked cars are drawn with (any mix of modern_cars.py GLBs). */
  async load(models: Record<string, string>) {
    await Promise.all(Object.entries(models).map(([t, url]) => this.fleet.load(t, url)));
    this.group.add(this.fleet.mesh);
    // parked cars sit still: full detail only very close, the lighter copies beyond
    if (this.fleet.shadows) { this.fleet.nearFrom = 18; this.fleet.farFrom = 70; }
    // (with lighter copies sooner: they never roll, so the far copy with its wheels built in stands in from 24 m,
    // a draw per material instead of a body and four wheel sets, and the one-mesh copy from 40 m)
    if (this.fleet.shadows && CULL.lod) { this.fleet.nearFrom = 24; this.fleet.farFrom = 24; this.fleet.flatFrom = 40; }
    // (atlas cars: every level is one draw, so the mid copy is used again and the small far copy waits for 45 m)
    if (this.fleet.shadows && CULL.lod && CAR_ATLAS) { this.fleet.nearFrom = 20; this.fleet.farFrom = 45; }
    // (the far copy waits for 200 m, traffic's as well: src/main.ts)
    if (this.fleet.shadows && CULL.lod && CAR_ATLAS && CAR_FAR_FROM) this.fleet.farFrom = CAR_FAR_FROM;
  }

  /** The parked cars to draw: the simulation's layout (src/sim/parking.ts), so what is drawn is what cars meet. */
  setSpots(spots: ParkedSpot[]) {
    this.spots = spots.filter((s) => !s.park);
    this.park = spots.filter((s) => s.park).slice(0, ParkedCars.PARK_MAX);
    this.last = -1e9;
  }

  get count() { return this.spots.length; }
  /** parked spots nearest to (x, z), for debugging and pinned shots */
  nearest(x: number, z: number, n = 5) { return [...this.spots].sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2)).slice(0, n); }

  /** Shows the parked cars nearest to the focus (re-picked twice a second). */
  update(time: number, fx: number, fz: number, eye?: THREE.Vector3) {
    const view = this.view;
    // (after a sort of the view the cars wait their turn: this runs before the frame's view is taken, so the age it
    // reads is the last frame's, and 2 here is the third frame after the sort; trees and props have the two before)
    // (in a proof the cars are picked afresh every frame, so two pictures of one moment hold the same cars)
    // (a camera that has travelled 12 m since the cars' detail was chosen has outrun that choice: in the opening
    // descent the one-mesh copy picked from 40 m away was still standing 20 m from the lens. A drive at town speeds
    // covers 7 m in the half second, so it never asks for more than it did)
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
    // (detail by distance from the eye where one is given: a car beside the hero is no nearer the camera than the hero is)
    if (eye && view && CULL.lod) this.fleet.begin(this.camera.copy(eye)); else this.fleet.begin(this.camera.set(fx, 0, fz));
    const draw = (s: Spot, d: number) => {
      // (the same cars as ever, less those out of sight whose shadow is too; round the hero the reflection probe sees them)
      if (view && d > 30 * 30 && !view.sees(s.x, s.z, 2.4, 1.6 + (s.y ?? 0)) && !view.shadowSeen(s.x, s.z, 2.4, 1.6 + (s.y ?? 0))) return;
      this.fleet.add(s.x, s.z, s.h, s.c, types[Math.floor(s.t * types.length) % types.length], 0, 0, s.y ?? 0);
    };
    for (let i = 0; i < Math.min(NEAR, near.length); i++) draw(near[i].s, near[i].d);
    for (const s of this.park) { const d = (s.x - fx) ** 2 + (s.z - fz) ** 2; if (d < ParkedCars.PARK_RADIUS ** 2) draw(s, d); }
    this.fleet.end();
  }
}
