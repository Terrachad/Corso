// Kinematic bicycle model with speed-dependent steering lock (lateral grip ~9 m/s²).

export const CAR = { length: 4.3, width: 1.85, wheelbase: 2.6, vmax: 13.9 /* 50 km/h */ } as const;

/** the points of the body that must stand on the road (its four corners and the middle of its nose), a little in */
const BODY: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]];
const BODY_HL = CAR.length / 2 - 0.15, BODY_HW = CAR.width / 2 - 0.1;
/**
 * Is a car at (x, y), heading along the unit (hx, hy), wholly on the road? The one test for the crash the network is
 * scored on (Agent.onRoad), for the lane lines (Route) and for the map checker (tools/world/check-map.ts).
 */
export function bodyOnRoad(road: { isRoad(x: number, y: number): boolean }, x: number, y: number, hx: number, hy: number) {
  for (const [l, w] of BODY) if (!road.isRoad(x + hx * BODY_HL * l - hy * BODY_HW * w, y + hy * BODY_HL * l + hx * BODY_HW * w)) return false;
  return true;
}

export class Vehicle {
  x = 0; y = 0; h = 0; v = 0;
  /** pose before the last step, for render interpolation */
  px = 0; py = 0; ph = 0;
  /** current front-wheel angle (rad) */
  wheel = 0;
  /** distance driven (m), for rolling the wheels */
  odo = 0;
  /** last commands, for lights and the instrument panel */
  steerCmd = 0; throttle = 0;

  place(x: number, y: number, h: number, v = 0) {
    this.x = this.px = x; this.y = this.py = y; this.h = this.ph = h; this.v = v; this.wheel = 0;
  }

  step(dt: number, steer: number, throttle: number) {
    this.steerCmd = steer; this.throttle = throttle;
    this.px = this.x; this.py = this.y; this.ph = this.h;
    const v = this.v;
    const lock = Math.min(0.62, Math.atan((9 * CAR.wheelbase) / (v * v + 1)));
    const target = Math.max(-1, Math.min(1, steer)) * lock;
    const rate = 2.4 * dt;
    this.wheel += Math.max(-rate, Math.min(rate, target - this.wheel));
    this.odo += v * dt;
    const a = throttle >= 0 ? throttle * 3.2 * (1 - v / (CAR.vmax + 2)) : throttle * 8;
    this.v = Math.max(0, Math.min(CAR.vmax, v + (a - 0.04 * v) * dt));
    this.h += (this.v / CAR.wheelbase) * Math.tan(this.wheel) * dt;
    if (this.h > Math.PI) this.h -= 2 * Math.PI; else if (this.h < -Math.PI) this.h += 2 * Math.PI;
    this.x += Math.cos(this.h) * this.v * dt;
    this.y += Math.sin(this.h) * this.v * dt;
  }
}
