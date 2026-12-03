// Cars parked along the kerbs, the way Milan's streets look. The layout is the simulation's (src/sim/parking.ts):
// cars and the network see them and can hit them; this draws the ones near the camera. The model is the
// modern Fiat 500 (tools/blender/modern_cars.py, "Fiat Abarth 500" by Luquita, CC-BY), each in its own colour.
import * as THREE from 'three';
import { ModelFleet } from './modelFleet';
import type { ParkedSpot } from '../sim/parking';

const NEAR = 24;          // cars drawn at once (the nearest to the camera's focus)
const RADIUS = 130;       // metres

type Spot = ParkedSpot;

export class ParkedCars {
  readonly group = new THREE.Group();
  private spots: Spot[] = [];
  readonly fleet = new ModelFleet(NEAR, true);
  private last = -1e9;
  private camera = new THREE.Vector3();

  constructor() {
    this.group.name = 'parked-cars';
  }

  /**
   * Weak GPUs (src/render/stage.ts lite tier): parked cars, which never move, are drawn only with the light
   * 'far' copy (its wheels built in: one draw per material instead of a body and four wheel sets) and cast no
   * shadow. Measured on a Redmi Note 9S: 169 draw calls a frame down to a few dozen. Call before load().
   */
  setLite() { this.fleet.shadows = false; this.fleet.nearFrom = 0; this.fleet.farFrom = 0; }

  /** Loads the car models parked cars are drawn with (any mix of modern_cars.py GLBs). */
  async load(models: Record<string, string>) {
    await Promise.all(Object.entries(models).map(([t, url]) => this.fleet.load(t, url)));
    this.group.add(this.fleet.mesh);
    // parked cars sit still: full detail only very close, the lighter copies beyond
    if (this.fleet.shadows) { this.fleet.nearFrom = 18; this.fleet.farFrom = 70; }
  }

  /** The parked cars to draw: the simulation's layout (src/sim/parking.ts), so what is drawn is what cars meet. */
  setSpots(spots: ParkedSpot[]) { this.spots = spots; this.last = -1e9; }

  get count() { return this.spots.length; }
  /** parked spots nearest to (x, z), for debugging and pinned shots */
  nearest(x: number, z: number, n = 5) { return [...this.spots].sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2)).slice(0, n); }

  /** Shows the parked cars nearest to the focus (re-picked twice a second). */
  update(time: number, fx: number, fz: number) {
    if (!this.fleet.ready || time - this.last < 0.5) return;
    this.last = time;
    const near: { s: Spot; d: number }[] = [];
    for (const s of this.spots) {
      const d = (s.x - fx) ** 2 + (s.z - fz) ** 2;
      if (d < RADIUS * RADIUS) near.push({ s, d });
    }
    near.sort((a, b) => a.d - b.d);
    const types = this.fleet.types;
    this.fleet.begin(this.camera.set(fx, 0, fz));
    for (let i = 0; i < Math.min(NEAR, near.length); i++) {
      const s = near[i].s;
      this.fleet.add(s.x, s.z, s.h, s.c, types[Math.floor(s.t * types.length) % types.length]);
    }
    this.fleet.end();
  }
}
