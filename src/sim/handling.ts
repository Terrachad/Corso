// The car you drive yourself (Drive): a dynamic bicycle model of a lively hatchback. The networks and the trainer keep
// the kinematic Vehicle (vehicle.ts); this one writes its pose back into the agent's Vehicle every step, so the
// renderer, the sensors, the route, the lights and the speedo read it as before.
//
// Body frame: x forward, y toward the side a positive steer turns to (the heading h grows that way); r = dh/dt.
// No DOM, no renderer: the node tools can run it as the app does.
import { CAR, type Vehicle } from './vehicle';
import { Fate } from './agent';
import { carOverlap, outlineLength, outlineWidth, type OutlineBody } from './outline';

/** A small hot hatch: about 150 kW, front-wheel drive, 0-50 km/h in about 3 s and 0-100 in about 7. */
export const HAND = {
  mass: 1250,
  /** yaw inertia (kg m2) */
  inertia: 1750,
  /** centre of mass to the front and the rear axle (m): 60% of the weight on the front */
  a: 1.04, b: CAR.wheelbase - 1.04,
  /** centre of mass height (m): how far the load moves between the axles under braking and power */
  hcg: 0.5,
  /** peak tyre grip (front, rear): the front lets go first, a gentle understeer at the limit */
  muF: 1.0, muR: 1.06,
  /** lateral tyre curve (simplified Pacejka, per unit of grip): stiffness (B), shape (C), curvature (E). The rear is
   *  the stiffer axle: a touch of understeer in the linear range, crisp and stable */
  bF: 10, cF: 1.4, eF: 0.1,
  bR: 15, cR: 1.45, eR: 0.15,
  wheelR: 0.31,
  /** gearbox: forward ratios, reverse, final drive, driveline efficiency */
  gears: [3.45, 2.15, 1.55, 1.2, 0.97, 0.8], reverse: 3.3, final: 3.9, eff: 0.9,
  idle: 900, redline: 6700,
  /** engine torque (Nm) every 500 rpm from 1000 */
  torque: [190, 250, 300, 320, 320, 320, 320, 320, 315, 305, 290, 270, 250],
  shift: 0.12,
  /** brakes: the most the pedal can ask for (in g, well over the grip) and the share on the front axle */
  brakeG: 1.4, brakeFront: 0.68,
  rolling: 0.013, cda: 0.72,
  /** the top speed's limiter (m/s): 240 km/h */
  vmax: 240 / 3.6,
  /** reverse: no faster than this (m/s), and only part of the throttle (about 3 m/s2: a tight spot, not a launch) */
  reverseMax: 7.5, reverseGas: 0.3,
  /** road-wheel lock at walking pace (rad), how fast the rack can swing it (rad/s), and how far past the angle the
   *  grip runs out at a full stick or key may turn the wheels (rad): in town, and from 100 km/h on, where a car past
   *  its front grip answers a full stick with a slow sway */
  lock: 0.58, rack: 5, margin: 0.095, marginFast: 0.05,
  /** the rack's response time (s) at a standstill, and added per m/s */
  rackT: 0.03, rackTv: 0.0015,
  /** below `kin0` m/s the car moves as a rolling (kinematic) bicycle; from `kin1` on as the dynamic one */
  kin0: 1.5, kin1: 3.2,
  sub: 1 / 240,
} as const;

const G = 9.81;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (e0: number, e1: number, v: number) => { const t = clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

/** lateral force per unit of grip (0..1) at slip angle `al` (rad): the simplified Pacejka curve */
function tyre(al: number, b: number, c: number, e: number) {
  const x = b * al;
  return Math.sin(c * Math.atan(x - e * (x - Math.atan(x))));
}
/** the slip angle (rad) a tyre curve peaks at */
function peakSlip(b: number, c: number, e: number) {
  let best = 0, at = 0;
  for (let a = 0.005; a < 0.5; a += 0.0025) { const f = tyre(a, b, c, e); if (f > best) { best = f; at = a; } }
  return at;
}
let PEAK_R = peakSlip(HAND.bR, HAND.cR, HAND.eR);
/** (tuning) after HAND's numbers change */
export function retune() { PEAK_R = peakSlip(HAND.bR, HAND.cR, HAND.eR); }

/** engine torque (Nm) at `rpm`, full throttle */
function torqueAt(rpm: number) {
  const T = HAND.torque, f = clamp((rpm - 1000) / 500, 0, T.length - 1), i = Math.min(T.length - 2, Math.floor(f));
  return T[i] + (T[i + 1] - T[i]) * (f - i);
}

/** The pedals and the wheel as the car reads them: steer -1..1 (+ turns the way h grows), gas and brake 0..1 (the
 *  brake held at a standstill engages reverse, where it drives backward and the gas brakes), and `hold` 0..1: a
 *  brake in any gear that never asks for reverse (waiting at a light). */
export interface HandInput { steer: number; gas: number; brake: number; hold?: number }

/**
 * The dynamics. `step` advances it; the pose and the readings the renderer wants (load-driven pitch and roll,
 * gear, engine speed) are public fields.
 */
export class Handling {
  x = 0; y = 0; h = 0;
  /** forward and sideways speed in the car's frame (m/s), yaw rate (rad/s) */
  u = 0; vy = 0; r = 0;
  /** front road-wheel angle (rad) */
  delta = 0;
  /** 1..6, or -1 for reverse */
  gear = 1;
  rpm: number = HAND.idle;
  private shifting = 0;
  /** seconds the brake (in reverse: the gas) has been held at a standstill, to change direction */
  private held = 0;
  /** acceleration in the car's frame (m/s2), as the springs feel it (a little behind the tyres) */
  ax = 0; ay = 0;
  /** body motion (rad, rad/s; m, m/s): pitch + = nose up, roll + = roof toward +y, heave + = up */
  pitch = 0; pitchV = 0; roll = 0; rollV = 0; heave = 0; heaveV = 0;
  /** signed distance rolled (m), for the wheels */
  odo = 0;
  /** the stability aid acted this step (for the readouts) */
  aid = 0;
  /** the yaw rate the steering asks for (rad/s), as the car could follow it */
  private rRef = 0;

  /** Takes over a car where it is, as it is going (a network's car, a new start). */
  take(c: Vehicle) {
    this.x = c.x; this.y = c.y; this.h = c.h;
    this.u = c.v; this.vy = 0; this.r = (c.v * Math.tan(c.wheel)) / CAR.wheelbase; this.vy = this.r * HAND.b * smooth(HAND.kin1, HAND.kin0, Math.abs(c.v));
    this.delta = c.wheel;
    this.gear = this.u < -0.1 ? -1 : this.gearFor(Math.max(0, this.u));
    this.shifting = 0; this.held = 0; this.rRef = this.r;
    this.ax = this.ay = 0; this.pitch = this.pitchV = this.roll = this.rollV = this.heave = this.heaveV = 0;
    this.odo = c.odo;
  }

  get speed() { return Math.hypot(this.u, this.vy); }
  get reversing() { return this.gear < 0; }

  /** the gear the box would pick at forward speed `u`, for a car taken over on the move */
  private gearFor(u: number) {
    for (let g = 1; g <= HAND.gears.length; g++) if (this.rpmIn(g, u) < 5200) return g;
    return HAND.gears.length;
  }
  private rpmIn(gear: number, u: number) {
    const ratio = gear < 0 ? HAND.reverse : HAND.gears[gear - 1];
    return (Math.abs(u) / HAND.wheelR) * ratio * HAND.final * (60 / (2 * Math.PI));
  }

  /** The most the front wheels may turn at forward speed `u`: about the angle the grip runs out at, so a full
   *  stick or key corners on the limit instead of ploughing on past it (full lock at walking pace). */
  static lockAt(u: number) {
    const v2 = u * u;
    const margin = HAND.margin + (HAND.marginFast - HAND.margin) * smooth(10, 28, Math.abs(u));
    return Math.min(HAND.lock, (CAR.wheelbase * HAND.muF * G) / Math.max(v2, 1) + margin);
  }

  /** Advances `dt` seconds in substeps of at most HAND.sub. */
  step(dt: number, inp: HandInput) {
    const n = Math.max(1, Math.ceil(dt / HAND.sub - 1e-6)), s = dt / n;
    for (let i = 0; i < n; i++) this.sub(s, inp);
  }

  private sub(dt: number, inp: HandInput) {
    const H = HAND, m = H.mass, L = CAR.wheelbase;
    const steer = clamp(inp.steer, -1, 1), gasIn = clamp(inp.gas, 0, 1), brakeIn = clamp(inp.brake, 0, 1), hold = clamp(inp.hold ?? 0, 0, 1);
    const u = this.u, au = Math.abs(u);

    // ---- direction: the brake held at a standstill engages reverse; in reverse the gas held there engages first
    if (au < 0.4) {
      const ask = this.gear > 0 ? brakeIn > 0.5 && gasIn < 0.1 && hold < 0.1 : gasIn > 0.5 && brakeIn < 0.1 && hold < 0.1;
      this.held = ask ? this.held + dt : 0;
      if (this.held > (this.gear > 0 ? 0.25 : 0.1)) { this.gear = this.gear > 0 ? -1 : 1; this.held = 0; this.shifting = 0; }
    } else this.held = 0;
    // in reverse the pedals swap: the brake pedal drives backward, the gas pedal brakes
    const rev = this.gear < 0;
    const gas = hold > 0.1 ? 0 : rev ? brakeIn * H.reverseGas : gasIn, brake = Math.max(hold, rev ? gasIn : brakeIn);

    // ---- the automatic gearbox (forward gears)
    if (!rev) {
      if (this.shifting > 0) this.shifting -= dt;
      const rpm = this.rpmIn(this.gear, u);
      const up = 2600 + 3700 * gas, down = 1500 + 1900 * gas;
      if (rpm > up && this.gear < H.gears.length && u > 0) { this.gear++; this.shifting = H.shift; }
      else if (rpm < down && this.gear > 1) { this.gear--; this.shifting = H.shift * 0.6; }
    }
    const ratio = (rev ? H.reverse : H.gears[this.gear - 1]) * H.final;
    const wheelRpm = this.rpmIn(this.gear, u);
    // (a slipping clutch below the idle: the engine pulls from a launch speed, not from zero)
    this.rpm = clamp(Math.max(wheelRpm, H.idle + 1700 * gas * (1 - smooth(4, 9, au))), H.idle, H.redline + 200);

    // ---- loads: the weight moves forward under braking and back under power
    const loadMove = (m * this.ax * H.hcg) / L;
    const fzF = Math.max(0.15 * m * G, (m * G * H.b) / L - loadMove), fzR = Math.max(0.15 * m * G, (m * G * H.a) / L + loadMove);
    const gripF = H.muF * fzF, gripR = H.muR * fzR;

    // ---- the steering: a speed-sensitive rack that swings fast, and lets the wheels trail the way the front is
    // going when the wheel is let go (self-aligning: a sliding rear is caught without a word)
    const blend = u > 0 ? smooth(H.kin0, H.kin1, u) : 0;
    const lock = Handling.lockAt(au);
    const front = Math.atan2(this.vy + H.a * this.r, Math.max(au, 0.5));
    // (the rear's own slip says a slide: in a tight turn at walking pace the car's middle crabs inward by itself)
    const slipR = Math.abs(Math.atan2(this.vy - H.b * this.r, Math.max(au, 0.5)));
    const slide = smooth(0.4 * PEAK_R, PEAK_R, slipR);
    const trail = blend * (1 - Math.abs(steer)) * (0.3 + 0.55 * slide) * clamp(front, -0.3, 0.3);
    const target = steer * lock + trail;
    // (the rack answers in about 30 ms at walking pace and a little slower at speed, as a driver's hands do)
    const want = (target - this.delta) / (H.rackT + H.rackTv * au);
    this.delta += clamp(want, -H.rack, H.rack) * dt;
    this.delta = clamp(this.delta, -H.lock, H.lock);
    const d = this.delta;

    // ---- longitudinal forces asked for: drive on the front, brakes on both, rolling and air drag
    const cut = this.shifting > 0 && !rev ? 0.15 : 1;
    let drive = 0;
    if (gas > 0) {
      const top = au > (rev ? H.reverseMax : H.vmax) ? 0 : 1;
      drive = (torqueAt(this.rpm) * gas * cut * top * ratio * H.eff) / H.wheelR;
      if (this.rpm > H.redline) drive = 0;
      if (rev) drive = -drive;
    } else if (au > 0.5) {
      // engine braking off the throttle
      const eb = ((18 + this.rpm * 0.0055) * ratio * H.eff) / H.wheelR;
      drive = -Math.sign(u) * eb * smooth(0.5, 3, au);
    }
    const brakeTotal = brake * H.brakeG * m * G;
    // the stability aid: a yaw rate past what the steering asks for in a steady turn (the car rotating more than
    // it is steered: a lift-off, a slide starting) is braked out of one wheel and the power eased off. Light: within
    // a tenth of the asked-for rate, and in any turn the car is only taking, it does nothing
    // (the rate the steering asks for, as fast as this car's yaw can follow it: about 0.13 s behind the wheel)
    const rMax = (1.03 * H.muF * G) / Math.max(au, 1);
    this.rRef += (clamp((u * Math.tan(d)) / (L + 0.002 * u * u), -rMax, rMax) - this.rRef) * (1 - Math.exp(-dt / 0.13));
    const rRef = this.rRef;
    // (turning against the steering is a slide only while the rear slips: in a quick change of direction the car's
    // rotation lags the wheel for a moment by itself)
    const over = Math.sign(this.r) === -Math.sign(rRef) && Math.abs(rRef) > 0.02
      ? Math.abs(this.r) * smooth(0.35 * PEAK_R, 0.75 * PEAK_R, slipR)
      : Math.max(0, Math.abs(this.r) - 1.1 * Math.abs(rRef) - 0.02);
    const aidOn = blend * clamp(Math.max(smooth(0.6 * PEAK_R, 1.1 * PEAK_R, slipR), smooth(0, 0.15, over)), 0, 1);
    this.aid = aidOn;
    if (aidOn > 0 && drive > 0) drive *= 1 - 0.8 * aidOn;
    const mzAid = -Math.sign(this.r) * blend * Math.min(6500, H.inertia * 9 * over + 5200 * smooth(0.6 * PEAK_R, 1.1 * PEAK_R, slipR));

    // ---- tyres: lateral force from slip, shared with the longitudinal force on each axle's friction circle
    // (front axle in the wheels' own frame, so its force follows the steering)
    const cd = Math.cos(d), sd = Math.sin(d);
    const vfx = u, vfy = this.vy + H.a * this.r;
    const vft = vfx * cd + vfy * sd, vfn = -vfx * sd + vfy * cd;
    const vrx = u, vry = this.vy - H.b * this.r;
    const alF = Math.atan2(vfn, Math.max(Math.abs(vft), 0.5)), alR = Math.atan2(vry, Math.max(Math.abs(vrx), 0.5));
    let fyF = -gripF * tyre(alF, H.bF, H.cF, H.eF), fyR = -gripR * tyre(alR, H.bR, H.cR, H.eR);
    // brakes oppose the rolling direction. ABS keeps the front just under its grip; the rear (brake-force
    // distribution) never takes more than leaves it holding the line, so braking in a bend never spins the car
    const dirF = Math.sign(vft) || Math.sign(u), dirR = Math.sign(vrx) || Math.sign(u);
    let fxF = drive - dirF * brakeTotal * H.brakeFront, fxR = -dirR * brakeTotal * (1 - H.brakeFront);
    const rearRoom = 0.6 * Math.sqrt(Math.max(0, gripR * gripR - fyR * fyR));
    fxF = clamp(fxF, -0.97 * gripF, 0.97 * gripF); fxR = clamp(fxR, -rearRoom, rearRoom);
    // the friction circle: a demand past the grip is scaled back along its own direction
    const cF = Math.hypot(fxF, fyF) / gripF, cR = Math.hypot(fxR, fyR) / gripR;
    if (cF > 1) { fxF /= cF; fyF /= cF; }
    if (cR > 1) { fxR /= cR; fyR /= cR; }
    // rolling resistance and the air
    const resist = -(H.rolling * m * G * Math.sign(u) * smooth(0, 0.5, au)) - 0.5 * 1.2 * H.cda * u * au;

    // ---- the body: forces in the car's frame
    const Fx = fxF * cd - fyF * sd + fxR + resist;
    const Fy = fxF * sd + fyF * cd + fyR;
    const Mz = H.a * (fxF * sd + fyF * cd) - H.b * fyR + mzAid;
    let du = Fx / m + this.vy * this.r;
    const dvy = Fy / m - u * this.r;
    const dr = Mz / H.inertia;
    // standing with the brake on (or nothing pressed): stays put; brakes and drag never push it backwards
    let nu = u + du * dt;
    if (gas === 0 && (Math.sign(nu) !== Math.sign(u) || au < 0.05) && au < 1) { nu = 0; du = -u / dt; }
    let nvy = this.vy + dvy * dt, nr = this.r + dr * dt;
    // ---- at walking pace the slip angles mean nothing: the car rolls where its wheels point
    if (blend < 1) {
      const rk = (nu * Math.tan(d)) / L, vk = rk * H.b;
      nvy = vk + (nvy - vk) * blend;
      nr = rk + (nr - rk) * blend;
    }
    const axNow = (nu - u) / dt - this.vy * this.r, ayNow = (nvy - this.vy) / dt + u * this.r;
    this.u = nu; this.vy = nvy; this.r = nr;

    // ---- the pose
    this.h += this.r * dt;
    if (this.h > Math.PI) this.h -= 2 * Math.PI; else if (this.h < -Math.PI) this.h += 2 * Math.PI;
    const ch = Math.cos(this.h), sh = Math.sin(this.h);
    this.x += (ch * this.u - sh * this.vy) * dt;
    this.y += (sh * this.u + ch * this.vy) * dt;
    this.odo += this.u * dt;

    // ---- what the springs feel (about 40 ms behind the tyres), and the body riding on them
    const k = 1 - Math.exp(-dt / 0.04);
    this.ax += (clamp(axNow, -14, 14) - this.ax) * k;
    this.ay += (clamp(ayNow, -14, 14) - this.ay) * k;
    this.body(dt);
  }

  /** pitch and roll on springs (about 1.6 Hz, a little under critically damped) */
  private body(dt: number) {
    const w = 10, z = 0.6;
    const pT = this.ax * 0.0028, rT = -this.ay * 0.0048;
    this.pitchV += (w * w * (pT - this.pitch) - 2 * z * w * this.pitchV) * dt; this.pitch += this.pitchV * dt;
    this.rollV += (w * w * (rT - this.roll) - 2 * z * w * this.rollV) * dt; this.roll += this.rollV * dt;
    const wh = 13;
    this.heaveV += (-wh * wh * this.heave - 2 * 0.45 * wh * this.heaveV) * dt; this.heave += this.heaveV * dt;
  }

  /** A jolt through the body: a kerb (m/s up, rad/s of roll and of pitch). */
  jolt(up: number, roll: number, pitch: number) { this.heaveV += up; this.rollV += roll; this.pitchV += pitch; }

  /** An impulse `j` (N s) at a point `px, py` (m from the centre, world frame) along the world direction `nx, ny`. */
  impulse(px: number, py: number, nx: number, ny: number, j: number) {
    const ch = Math.cos(this.h), sh = Math.sin(this.h);
    // to the car's frame
    const bx = nx * ch + ny * sh, by = -nx * sh + ny * ch;
    this.u += (bx * j) / HAND.mass;
    this.vy += (by * j) / HAND.mass;
    this.r += ((px * ny - py * nx) * j) / HAND.inertia;
  }

  /** velocity (world frame) of the point `px, py` (m from the centre, world frame) */
  pointVel(px: number, py: number, out: { x: number; y: number }) {
    const ch = Math.cos(this.h), sh = Math.sin(this.h);
    out.x = ch * this.u - sh * this.vy - this.r * py;
    out.y = sh * this.u + ch * this.vy + this.r * px;
    return out;
  }

  /** Writes the pose into the agent's car (no render interpolation: it is drawn where it is now). */
  write(c: Vehicle, inp: HandInput) {
    c.x = c.px = this.x; c.y = c.py = this.y; c.h = c.ph = this.h;
    c.v = this.u; c.wheel = this.delta; c.odo = this.odo;
    c.steerCmd = inp.steer; c.throttle = this.gear < 0 ? -inp.brake : inp.gas - Math.max(inp.brake, inp.hold ?? 0);
  }
}

/**
 * The network's car's body on the same springs as the driven car's, from its kinematic speed and turn (fed once a
 * drawn frame with the agent's car).
 */
export class Sway {
  pitch = 0; roll = 0;
  private pv = 0; private rv = 0; private v = NaN; private t = 0; private ax = 0; private ay = 0;
  feed(c: Vehicle) {
    const now = performance.now() / 1000, dt = Math.min(0.1, now - this.t || 0);
    this.t = now;
    const v = c.v;
    if (!(dt > 0)) { this.v = v; return; }
    // (the speed steps 30 times a second: its change is spread over the frames between)
    const ax = Number.isNaN(this.v) ? 0 : (v - this.v) / Math.max(dt, 1 / 30);
    if (v !== this.v) this.ax += (clamp(ax, -10, 10) - this.ax) * 0.5;
    else this.ax *= Math.exp(-dt * 6);
    this.v = v;
    this.ay += ((v * v * Math.tan(c.wheel)) / CAR.wheelbase - this.ay) * (1 - Math.exp(-dt / 0.06));
    const w = 10, z = 0.6, pT = this.ax * 0.0028, rT = -this.ay * 0.0048;
    this.pv += (w * w * (pT - this.pitch) - 2 * z * w * this.pv) * dt; this.pitch += this.pv * dt;
    this.rv += (w * w * (rT - this.roll) - 2 * z * w * this.rv) * dt; this.roll += this.rv * dt;
  }
}

/** the key curves' rates: turn-in (per second) at walking pace, from `townTo` m/s on and on the open road, the return
 *  to centre, and the shaping (0: none; more: a short tap is a smaller correction). A 0.15 s tap at 50 km/h is a
 *  0.4 g nudge, a hold reaches 90% of the turn in under 0.4 s */
export const KEYS = { townIn: 8, townTo: 9, fastIn: 4.2, openIn: 4, back: 11, shape: 0.2 };

/**
 * Keys and touch buttons are on or off; these ramps turn them into the wheel and pedals a driver's hands and feet
 * would give: the wheel turns in quickly at walking pace and more gently at speed (a tap is a correction, a hold
 * is a turn), and returns to centre faster than it turns in.
 */
export class KeyCurves {
  steer = 0; gas = 0; brake = 0;
  /** how far the key has turned the wheel (0..1 each way), before the shaping */
  private hand = 0;
  update(dt: number, left: boolean, right: boolean, gasOn: boolean, brakeOn: boolean, speed: number) {
    const want = (right ? 1 : 0) - (left ? 1 : 0), v = Math.abs(speed);
    // at walking pace the wheel is all there in an eighth of a second; at 50 km/h in under a quarter, at 100 in under
    // a third (the car's own yaw then takes its time: a tap is a nudge, a hold a turn)
    const town = smooth(2, KEYS.townTo, v), open = smooth(14, 28, v);
    const turnIn = KEYS.townIn + (KEYS.fastIn - KEYS.townIn) * town + (KEYS.openIn - KEYS.fastIn) * open, back = KEYS.back;
    const rate = want === 0 ? back : Math.sign(want) !== Math.sign(this.hand) && this.hand !== 0 ? back + turnIn : turnIn;
    this.hand += clamp(want - this.hand, -rate * dt, rate * dt);
    // (shaped: a short tap is a small correction, a hold the full turn)
    const p = 1 + KEYS.shape * (town + open);
    this.steer = Math.sign(this.hand) * Math.abs(this.hand) ** p;
    this.gas += clamp((gasOn ? 1 : 0) - this.gas, -12 * dt, 8 * dt);
    this.brake += clamp((brakeOn ? 1 : 0) - this.brake, -12 * dt, 9 * dt);
    return this;
  }
  reset() { this.steer = this.gas = this.brake = this.hand = 0; }
}

/** A stick's x: a small dead zone, then a gentle expo (fine near the centre, all of it at the edge). */
export function stickCurve(x: number, dead = 0.07, expo = 0.35) {
  const a = Math.abs(x);
  if (a <= dead) return 0;
  const t = Math.min(1, (a - dead) / (1 - dead));
  return Math.sign(x) * ((1 - expo) * t + expo * t * t * t);
}

// ---------------------------------------------------------------- the hand-driven car in the world

/** the body's outline points checked against the road (corners, the middle of each side, nose and tail), a little in */
const OUTLINE: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0]];
const OUT_L = CAR.length / 2 - 0.15, OUT_W = CAR.width / 2 - 0.1;
/** into a kerb faster than this (m/s, across it) the car rides up over it instead of glancing off */
const MOUNT = 4.5;
const DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);

/** what the rules read of the world (World's surface and obstacles; Agent) */
interface Ground { isRoadOn(x: number, y: number, on: number): boolean }
interface Others {
  level: number | null;
  underAt: ((x: number, y: number) => boolean) | null;
  near(x: number, y: number, r: number, fn: (b: OutlineBody & { v: number }) => void): void;
}
interface Driven { readonly car: Vehicle; readonly id: number; readonly on: number; readonly fate: Fate; under?: boolean; lvl?: number }

/**
 * The car you drive, in the world: the model, the pedals and wheel it reads, and the rules of hand driving. A kerb
 * is a jolt and lost speed: the car glances off it, or rides up over a hard hit. A crash is the car's middle off
 * the road (onto the pavement, into a wall) or its leading end (the tail, reversing) into another vehicle, from the
 * moment the outlines touch; a vehicle brushed from the side or behind pushes the car back out of it (a bump).
 * main.ts drives it with each frame; World's drive step catches it up for any time no frame drove (a review helper
 * stepping the world), then reads it.
 */
export class HandDrive {
  readonly model = new Handling();
  readonly input: HandInput = { steer: 0, gas: 0, brake: 0 };
  /** the world time it has been driven up to */
  clock = 0;
  /** why it crashed (null while it drives): World turns this into the agent's fate */
  crashed: 'off-road' | 'collision' | null = null;
  /** kerb strikes so far, and the last one's speed into the kerb (m/s) */
  kerbs = 0; lastKerb = 0;
  /** the pose it last wrote: the agent's car found anywhere else was moved by the world (a new start) */
  private wx = NaN; private wy = NaN; private wh = NaN;
  private metres = 0;
  private touching = new Uint8Array(OUTLINE.length);
  /** seconds since each point last struck: a corner rubbing along a kerb jolts once, not at every cell it crosses */
  private since = new Float32Array(OUTLINE.length).fill(9);
  private mounted = new Uint8Array(OUTLINE.length);
  private vel = { x: 0, y: 0 };

  /** Takes the agent's car as it is (entering Drive, a new start). */
  take(a: Driven, clock: number) {
    this.model.take(a.car);
    this.crashed = null; this.clock = clock;
    this.touching.fill(0); this.mounted.fill(0);
    this.wx = a.car.x; this.wy = a.car.y; this.wh = a.car.h;
  }

  /** Drives `dt` seconds (with the frame) and writes the car back into the agent's. */
  drive(dt: number, a: Driven, ground: Ground, others: Others) {
    const c = a.car;
    if (c.x !== this.wx || c.y !== this.wy || c.h !== this.wh) this.take(a, this.clock);
    // (it drives on through an arrival: the next stop is planned while it rolls)
    if (this.crashed || (a.fate !== Fate.Driving && a.fate !== Fate.Arrived) || !(dt > 0)) return;
    const m = this.model;
    const n = Math.max(1, Math.ceil(dt / HAND.sub - 1e-6)), s = dt / n;
    for (let i = 0; i < n && !this.crashed; i++) {
      const x0 = m.x, y0 = m.y;
      m.step(s, this.input);
      this.metres += Math.hypot(m.x - x0, m.y - y0);
      for (let k = 0; k < OUTLINE.length; k++) this.since[k] += s;
      this.kerb(a, ground);
    }
    if (!this.crashed) this.cars(a, others);
    m.write(c, this.input);
    this.wx = c.x; this.wy = c.y; this.wh = c.h;
  }

  /** World's step: drives the time no frame has (none while frames run), to `clock`. */
  catchUp(clock: number, a: Driven, ground: Ground, others: Others) {
    if (clock > this.clock + 1e-9) this.drive(clock - this.clock, a, ground, others);
    this.clock = Math.max(this.clock, clock);
  }

  /** metres driven (forwards and backwards) since the last call */
  takeMetres() { const d = this.metres; this.metres = 0; return d; }

  /** the kerbs (each outline point off the road pushes back, rubs and jolts) and the middle off the road (a crash) */
  private kerb(a: Driven, ground: Ground) {
    const m = this.model, on = a.on;
    if (!ground.isRoadOn(m.x, m.y, on)) { this.crashed = 'off-road'; return; }
    const ch = Math.cos(m.h), sh = Math.sin(m.h);
    for (let k = 0; k < OUTLINE.length; k++) {
      const l = OUTLINE[k][0] * OUT_L, w = OUTLINE[k][1] * OUT_W;
      const px = ch * l - sh * w, py = sh * l + ch * w;
      if (ground.isRoadOn(m.x + px, m.y + py, on)) { this.touching[k] = 0; this.mounted[k] = 0; continue; }
      // the kerb's normal, into the road: toward the road found round the point (or toward the car's middle)
      let nx = 0, ny = 0;
      for (const [dx, dy] of DIRS) if (ground.isRoadOn(m.x + px + dx * 0.7, m.y + py + dy * 0.7, on)) { nx += dx; ny += dy; }
      if (nx * nx + ny * ny < 1e-6) { nx = -px; ny = -py; }
      const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
      const v = m.pointVel(px, py, this.vel), into = -(v.x * nx + v.y * ny);
      if (into > 0.05 && !this.mounted[k]) {
        const rn = px * ny - py * nx, meff = 1 / (1 / HAND.mass + (rn * rn) / HAND.inertia);
        // a glancing touch is turned back off the kerb (a little bounce); a hard hit rides up over it, losing speed
        const hard = into > MOUNT;
        m.impulse(px, py, nx, ny, meff * (hard ? 0.5 * MOUNT : 1.25 * into));
        if (hard) this.mounted[k] = 1;
        // the tyre scrubbing along the kerb
        const tx = -ny, ty = nx, vt = v.x * tx + v.y * ty, rt = px * ty - py * tx, mt = 1 / (1 / HAND.mass + (rt * rt) / HAND.inertia);
        const jn = meff * (hard ? 0.5 * MOUNT : 1.25 * into), jt = clamp(-vt * mt, -0.35 * jn, 0.35 * jn);
        m.impulse(px, py, tx, ty, jt);
        if (!this.touching[k] && this.since[k] > 0.35) {
          this.kerbs++; this.lastKerb = into; this.since[k] = 0;
          // the jolt: up, and rolled and pitched away from the side that hit
          const side = OUTLINE[k][1], end = OUTLINE[k][0];
          m.jolt(Math.min(0.35, 0.08 + 0.06 * into), -side * Math.min(0.5, 0.12 * into), -end * Math.min(0.4, 0.08 * into));
        }
      }
      this.touching[k] = 1;
    }
  }

  /** other vehicles, by their drawn outlines: the leading end (the nose, or the tail reversing) into one is a crash;
   *  one touched from the side or behind pushes the car back out of it, its speed into it lost (it is not moved) */
  private cars(a: Driven, others: Others) {
    const m = this.model;
    let hit: (OutlineBody & { v: number }) | null = null, depth = 0.05;
    others.level = others.underAt ? (a.lvl ?? (a.under ? 1 : 0)) : null;
    others.near(m.x, m.y, 8, (b) => { if (b.id === a.id) return; const o = carOverlap(m.x, m.y, m.h, b); if (o > depth) { depth = o; hit = b; } });
    others.level = null;
    const b = hit as (OutlineBody & { v: number }) | null;
    if (!b) return;
    // the face of it the car is against: its side or its end, whichever the car's middle lies further across. The car
    // is put back to touching it (a crash stops it there: it never stands inside what it hit)
    const bx = b.module?.x ?? b.x, by = b.module?.y ?? b.y, bh = b.module?.h ?? b.h, ch = Math.cos(bh), sh = Math.sin(bh);
    const dx = m.x - bx, dy = m.y - by, lx = dx * ch + dy * sh, ly = -dx * sh + dy * ch;
    const across = Math.abs(ly) / (outlineWidth(b.id) + CAR.width) > Math.abs(lx) / ((b.moduleLen ?? outlineLength(b.id)) + CAR.length);
    const sx = Math.sign(lx) || 1, sy = Math.sign(ly) || 1;
    const nx = across ? -sh * sy : ch * sx, ny = across ? ch * sy : sh * sx;
    m.x += nx * depth; m.y += ny * depth;
    const dir = m.u < -0.05 ? -1 : 1;
    if (((b.x - m.x) * Math.cos(m.h) + (b.y - m.y) * Math.sin(m.h)) * dir > 0.8) { this.crashed = 'collision'; return; }
    const v = m.pointVel(0, 0, this.vel), into = (v.x - Math.cos(b.h) * b.v) * nx + (v.y - Math.sin(b.h) * b.v) * ny;
    if (into < 0) {
      m.impulse(0, 0, nx, ny, -1.2 * into * HAND.mass);
      if (into < -0.5) m.jolt(Math.min(0.25, -0.05 * into), 0, 0);
    }
  }
}
