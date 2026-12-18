// The car you drive yourself (Drive), as a rigid body on four wheels: raycast suspension (springs, dampers, anti-roll
// bars) over the ground's real heights, tyres with combined slip and relaxation, wheels that spin, lock and slip, a
// rear engine through a gearbox and an open differential. A fixed step, whatever the screen's frame rate. No DOM: the
// world steps it and the node tools can run it as the app does.
//
// Frames: the simulation's ground plane (x, y) with z up. The car's own axes: x forward, y to the side a positive
// steer turns to (the heading h grows that way), z up. Its geometry is the drawn car's (public/models/hero.glb).

export interface CarSpec {
  name: string;
  /** with a driver (kg); the centre of mass behind the front axle (share of the wheelbase) and above the ground (m) */
  mass: number; rearShare: number; cgHeight: number;
  /** yaw, roll and pitch inertia (kg m2) */
  izz: number; ixx: number; iyy: number;
  wheelbase: number; trackF: number; trackR: number;
  /** the drawn car: its front axle ahead of its origin (m), the model's scale (length, height, width), the body's box
   *  for knocks (length, width, its middle ahead of the origin; m), and how far the body leans on its wheels a g on top
   *  of the springs (roll, pitch; degrees) */
  frontX: number; size: readonly [number, number, number]; bodyL: number; bodyW: number; bodyX: number; bodyLean: number; bodyPitch: number;
  /** wheel radius (m), tyre width (m), wheel and tyre inertia (kg m2) */
  radiusF: number; radiusR: number; tyreW: number; wheelI: number;
  /** springs (N/m), dampers bump and rebound (N s/m), anti-roll bars (N/m of travel difference), travel (m) */
  springF: number; springR: number; bumpF: number; bumpR: number; reboundF: number; reboundR: number;
  arbF: number; arbR: number; travelUp: number; travelDown: number;
  /** tyres: peak grip, how grip falls with load, slip at the peak (longitudinal ratio, lateral rad), relaxation (m);
   *  kerbPush: the most a kerb's edge pushes the tyre back across it, per newton of load (its sidewall gives) */
  muF: number; muR: number; loadSens: number; slipPeak: number; anglePeak: number; anglePeakR: number; relaxX: number; relaxY: number;
  kerbPush: number;
  /** the tyre curve's shape past its peak (Pacejka's C): 1.35 keeps 85 % sliding, 1.2 about 95 % */
  tyreShape: number;
  /** engine: torque curve (Nm, every 1000 rpm from 0), idle, redline, rev limit (rpm), inertia (kg m2) */
  torque: number[]; idle: number; redline: number; limiter: number; engineI: number;
  /** the engine's drag off the gas at the redline (Nm): its braking through the gears */
  engineBrake: number;
  /** gearbox: forward ratios, reverse, final drive, efficiency, shift time (s); upshift and downshift rpm */
  gears: number[]; reverse: number; final: number; eff: number; shiftTime: number; upRpm: number; downRpm: number;
  /** differential: 0 open, 1 locked */
  lsd: number;
  /** brakes: torque at a full pedal (Nm per wheel, front and rear), the handbrake's on each rear wheel */
  brakeF: number; brakeR: number; handbrake: number;
  /** steering: road-wheel lock (rad), how fast hands turn it (rad/s at the road wheels), caster trail (m), pneumatic
   *  trail (m), the kingpins' centring (Nm per rad at 2 kN on the front axle) */
  lock: number; rackSpeed: number; casterTrail: number; tyreTrail: number; centring: number;
  /** keys: seconds for W to the floor and for S to full (0: at once); and whether, let go, the hands bring the wheel
   *  back to the middle (the car not sliding) */
  keyGas: number; keyBrake: number; keyCentre: boolean;
  /** keys: once a held key has stopped at the grip, how fast it winds on as the slip falls (a share of the hands'
   *  speed: 0 holds that lock until let go, 1 winds on at once) */
  feelWind: number;
  /** keys and the touch pad: turning in, a held key stops adding lock once the front tyres' slip reaches this share
   *  of their peak (1: where they grip best); 0: it turns on to the lock. An analogue stick is never held back */
  feel: number;
  /** keys: the front's slip read toward the held key (its grip that way), with the hands never let run free; false:
   *  either way, and free against the car's rotation */
  feelSigned: boolean;
  /** keys: seconds a held key takes to bring the hands to their full speed on the wheel, and the car's speed (m/s) at
   *  which they turn it half as quickly as standing (0: off) */
  keyRamp: number; keyRackV: number;
  /** keys (signed): read the front's slip ahead from the wheel's angle as well as from the tyre (feelAhead); a key
   *  just pressed stops at feelShort of the grip, moving out to feel over feelHold seconds held (0: feel at once) */
  feelAhead: boolean; feelShort: number; feelHold: number;
  /** keys, read ahead: a held key's wheel that the car has carried past the stop (speeding up, the turn opening) is let
   *  back to it at the hands' speed; false: it stays where it was */
  feelGive: boolean;
  /** keys: a held S eases each wheel's brake past this share of its grip's peak (0: the full pedal, whatever the wheels
   *  do; an analogue trigger always is) */
  brakeFeel: number;
  /** air drag area (m2), rolling resistance */
  cda: number; rolling: number;
  /** aids (off unless named): ABS, traction control, a stability aid, the lock narrowing with speed */
  abs: boolean; tcs: boolean; esc: boolean; speedLock: boolean;
  /** the front wheels' toe in a turn: 0 both at one angle (parallel), 1 each on its own circle about the turn's
   *  centre (Ackermann: the inner wheel turned more), so a tight turn at a crawl scrubs neither front tyre */
  ackermann: number;
  /** keys and the touch pad, at speed: about how many seconds a held key takes to turn the wheel to where the front
   *  grips its best at that speed (a steering ratio that slows with speed: a tap is a small correction at any speed;
   *  0: the hands at rackSpeed whatever the speed) */
  keyReach: number;
  /** an analogue stick: its full throw at speed asks for this many times the angle where the front grips its best
   *  (a ratio that narrows with speed: half a stick stays within the grip, a full one past it; 0: the full lock) */
  stickGrip: number;
  /** the height (m) over the ground where the tyres' side forces reach the body, through the suspension's links (its
   *  roll centre): the higher, the less a turn's side force leans the car and lifts its inner wheels (0: at the
   *  ground, where a grippy narrow car tips over its outer wheels at the first kerb it meets in a fast turn) */
  rollCentre: number;
}

/** the drawn car's geometry (hero.glb): wheels at x = +1.117 / -1.108, track 1.70 / 1.71, radius 0.338 / 0.348 */
const DRAWN = { wheelbase: 2.225, trackF: 1.698, trackR: 1.71, radiusF: 0.338, radiusR: 0.348, frontX: 1.117, size: [1, 1, 1], bodyL: 3.72, bodyW: 1.86, bodyX: -0.04 } as const;

/**
 * The car on screen: a wide-bodied Fiat 500 restomod ("Outlaw") with a rear-mounted 1.4 litre four of about 100 PS,
 * a five-speed box and sticky 195 street tyres. 760 kg with its driver, 62 % on the rear wheels. Three setups to
 * choose a direction by driving (T cycles them):
 * - A, as the owner drove it: about 1 g, the roll stiffness split 5:3 front to rear, keys straight to the pedals.
 */
const OUTLAW_A: CarSpec = {
  name: 'Outlaw \u00b7 A',
  mass: 760, rearShare: 0.62, cgHeight: 0.5,
  izz: 760, ixx: 260, iyy: 780,
  ...DRAWN, tyreW: 0.2, wheelI: 0.9,
  springF: 17000, springR: 26000, bumpF: 1500, bumpR: 1900, reboundF: 2300, reboundR: 2900,
  arbF: 5000, arbR: 3000, travelUp: 0.09, travelDown: 0.08,
  muF: 1.15, muR: 1.2, loadSens: 0.12, slipPeak: 0.1, anglePeak: 0.13, anglePeakR: 0.13, relaxX: 0.25, relaxY: 0.35,
  kerbPush: 3, tyreShape: 1.35,
  torque: [70, 98, 112, 122, 128, 130, 126, 116, 100],
  idle: 900, redline: 6900, limiter: 7100, engineI: 0.12, engineBrake: 30,
  gears: [3.55, 2.24, 1.52, 1.16, 0.95], reverse: 3.4, final: 4.6, eff: 0.9, shiftTime: 0.18, upRpm: 6600, downRpm: 2300,
  lsd: 0,
  brakeF: 600, brakeR: 420, handbrake: 1400,
  lock: 0.6, rackSpeed: 1.8, casterTrail: 0.05, tyreTrail: 0.045, centring: 120,
  feel: 1, feelWind: 1, feelSigned: false, keyRamp: 0, keyRackV: 0, feelAhead: false, feelShort: 1, feelHold: 0, keyGas: 0, keyBrake: 0, keyCentre: false, bodyLean: 2.5, bodyPitch: 2,
  cda: 0.55, rolling: 0.014,
  abs: false, tcs: false, esc: false, speedLock: false,
  ackermann: 0, keyReach: 0, stickGrip: 0, feelGive: false, brakeFeel: 0, rollCentre: 0,
};

/**
 * - B, planted: rear tyres stickier than the front (1.3 / 1.15), brakes biased forward, mild engine braking, lowered
 *   (centre of mass 0.42 m), a kerb's edge no harder than a 45-degree face; a foot's travel on W and S and the hands
 *   bringing the wheel back on keys; a held key turns to where the front grips best at any speed, no further cut.
 */
const OUTLAW_B: CarSpec = {
  ...OUTLAW_A, name: 'Outlaw \u00b7 B',
  cgHeight: 0.42, muR: 1.3, kerbPush: 1, engineBrake: 15, brakeF: 650, brakeR: 300,
  keyGas: 0.25, keyBrake: 0.15, keyCentre: true,
};

/**
 * - C, light and sharp: tyres that grip like a light car's sticky street rubber on warm asphalt (about 1.45 g, the
 *   rear a little more) and build their side force within a few hundredths of a second (peak at 4.6 degrees, a 12 cm
 *   relaxation length), a yaw inertia for 760 kg on a 2.2 m wheelbase, a quick rack, firmer springs and the engine's
 *   full braking; a held key turns a fifth past the front's peak, so it turns hard and the front scrubs the speed
 *   off; brakes for about 1 g without locking, and a handbrake strong enough to lock the stickier rear.
 */
const OUTLAW_C: CarSpec = {
  ...OUTLAW_B, name: 'Outlaw \u00b7 C',
  izz: 700,
  springF: 22000, springR: 33000, bumpF: 1900, bumpR: 2400, reboundF: 2900, reboundR: 3700,
  muF: 1.65, muR: 1.75, anglePeak: 0.08, anglePeakR: 0.07, relaxX: 0.15, relaxY: 0.12,
  engineBrake: 30, brakeF: 840, brakeR: 560, handbrake: 2200, rackSpeed: 3, feel: 1.2,
};

/**
 * - D, C at a real Fiat 500's size: the drawn Outlaw scaled to 2.98 m long and 1.40 m across its flared arches
 *   (0.8 along and up, 0.75 across), so a 1.78 m wheelbase, a 1.28 m track (the wheels stay in the flares) and
 *   0.28 m wheels; the inertias, travel, trails and relaxation scaled with it, the final drive with the wheels (the
 *   same speed for the revs), lowered (centre of mass 0.32 m), the anti-roll bars stiffened for the narrower track.
 *   A short narrow car on a 1.78 m wheelbase turns twice as nervously: wider rear tyres (2.0, peaking at 3.2 deg)
 *   against the front (1.6, 4.6 deg) keep the rear behind it, and tyres that keep about 95 % of their grip past the
 *   peak let a slide build instead of snapping. A held key turns to the front's best grip toward it, from either
 *   lock and in any slide. The body barely leans on its wheels (half a degree a g on top of the springs).
 */
const OUTLAW_D: CarSpec = {
  ...OUTLAW_C, name: 'Outlaw \u00b7 D',
  wheelbase: 1.78, trackF: 1.279, trackR: 1.288, radiusF: 0.27, radiusR: 0.278, frontX: 0.894,
  size: [0.8, 0.8, 0.753], bodyL: 2.98, bodyW: 1.4, bodyX: -0.032, bodyLean: 0.5, bodyPitch: 1,
  cgHeight: 0.32, izz: 440, ixx: 160, iyy: 500, tyreW: 0.16, wheelI: 0.5,
  arbF: 9000, arbR: 5400, travelUp: 0.072, travelDown: 0.064,
  muF: 1.6, muR: 2.0, anglePeak: 0.08, anglePeakR: 0.055, tyreShape: 1.2, relaxX: 0.12, relaxY: 0.1,
  casterTrail: 0.04, tyreTrail: 0.036,
  final: 3.68, brakeF: 800, brakeR: 520, handbrake: 1760,
  feel: 1, feelSigned: true,
};

/**
 * - E, C's way of driving at the real size, with D's brakes: C's front tyres (1.65, peaking at 4.6 deg) and its held
 *   key going a fifth past the front's grip (toward the key, so never wound to the lock at speed), the rear a little
 *   stickier than C's (1.85, peaking at 3.4 deg) for the shorter, narrower car, tyres between C's and D's past the
 *   peak; the yaw inertia of a car whose engine hangs behind its rear axle (560 kg m2); anti-roll bars of a stiff
 *   little car (body roll 1.3 deg a g, and 0.2 more drawn on its wheels); D's brakes a little more to the front, so
 *   a key tapped braking from 150 km/h does not swing the light rear round.
 */
const OUTLAW_E: CarSpec = {
  ...OUTLAW_D, name: 'Outlaw \u00b7 E',
  muF: 1.65, muR: 1.85, anglePeak: 0.08, anglePeakR: 0.06, tyreShape: 1.25, izz: 560,
  arbF: 24000, arbR: 14400, bodyLean: 0.2, bodyPitch: 0.8, brakeF: 900, brakeR: 460,
  feel: 1.2, feelSigned: true,
};

/**
 * - F, E with a driver's hands on the keys and C's roll: at speed a tap is a small correction and a held key the full
 *   turn. Over 40 km/h (fully by 70) the hands reach their full speed on the wheel only after 0.35 s held and turn it
 *   half as quickly at 14 m/s; a key just pressed stops at 0.85 of the front's grip, read ahead from the wheel's angle
 *   as well as from the tyre, the stop moving out to C's fifth past the grip over 0.8 s held. A 0.3 s tap at 80 to
 *   160 km/h stays within the grip; a held key turns as C's does. Softer anti-roll bars and the drawn lean show a
 *   lively little car's roll (about 4.8 deg at 1.43 g).
 */
const OUTLAW_F: CarSpec = {
  ...OUTLAW_E, name: 'Outlaw \u00b7 F',
  keyRamp: 0.35, keyRackV: 14, feelAhead: true, feelShort: 0.85, feelHold: 0.8,
  arbF: 6000, arbR: 3600, bodyLean: 1.1, bodyPitch: 1,
};

/**
 * - G, F with C's quick hands and a little more grip: the front tyres 9 % stickier than C's (1.80) and the rear with
 *   them (2.00), and the yaw inertia of the engine hanging behind the rear axle a little higher (620 kg m2); F's
 *   brakes, roll and size. Steered as a small car driven well: the hands as quick as C's at a crawl and slower with
 *   speed, so a held key reaches the front's best grip in about a quarter of a second at any speed and a tap is a
 *   small correction; a held key stops short of the grip's peak (0.85 of it, read ahead from the wheel's angle) and
 *   gives the wheel back if the car carries it past; a held S brakes each wheel only as hard as its tyre holds; a
 *   stick's half throw stays within the grip at any speed and its full throw goes past it; the front wheels on
 *   Ackermann's circles. The tyres slide when the car is abused: the handbrake, a stick flicked to full lock at speed.
 *   Its side forces reach the body 0.08 m over the ground, through the suspension's links: on grip this strong, a
 *   narrow car taking them at the ground tips over its outer wheels when they meet a kerb in a fast turn.
 */
const OUTLAW_G: CarSpec = {
  ...OUTLAW_F, name: 'Outlaw \u00b7 G',
  keyRamp: 0, keyRackV: 0, feelAhead: true, feelShort: 1, feelHold: 0, feel: 0.85,
  muF: 1.8, muR: 2.0, izz: 620,
  ackermann: 1, keyReach: 0.25, stickGrip: 1.3, feelGive: true, brakeFeel: 0.9, rollCentre: 0.08,
};

/** The car as Abarth built it in 1965: the 695 SS's 38 PS twin, four speeds, period street tyres; the drawn body. */
const ABARTH: CarSpec = {
  ...OUTLAW_B, name: 'Abarth 695 (1965)',
  mass: 620, izz: 640, ixx: 220, iyy: 660,
  springF: 14000, springR: 21000, bumpF: 1300, bumpR: 1600, reboundF: 1900, reboundR: 2400,
  muF: 0.8, muR: 0.82, anglePeak: 0.12, anglePeakR: 0.11,
  torque: [30, 40, 47, 51, 52, 50, 44, 36, 30], redline: 5600, limiter: 5800,
  gears: [3.7, 2.07, 1.3, 0.87], reverse: 3.7, final: 6.8, upRpm: 5400, downRpm: 2100, rackSpeed: 0.95,
  brakeF: 380, brakeR: 230, handbrake: 1100,
};

/** The Outlaw with the street car's aids: ABS, traction control, a stability aid and a lock that narrows with speed. */
const STREET: CarSpec = { ...OUTLAW_B, name: 'Outlaw, aids on', abs: true, tcs: true, esc: true, speedLock: true, brakeF: 680, brakeR: 380, rackSpeed: 1.6 };

/** the setups; T cycles the first DRIVE_SETUPS (G, F, C), the panel reaches all */
export const PRESETS: CarSpec[] = [OUTLAW_G, OUTLAW_F, OUTLAW_C, OUTLAW_E, OUTLAW_D, OUTLAW_A, OUTLAW_B, ABARTH, STREET];
export const DRIVE_SETUPS = 3;

/** what the driver does: steer -1..1 (+ turns the way h grows), gas and brake 0..1, the handbrake, and whether the
 *  wheel is held (keys and sticks hold it; hands off, the tyres turn it back) */
/** `keys`: the wheel is turned by keys or the touch pad (on or off, nothing between), not an analogue stick */
export interface CarInput { steer: number; gas: number; brake: number; handbrake: boolean; held: boolean; keys?: boolean }

/** the ground under a wheel: the road's height, the kerb (how much higher and which way it rises) */
export interface Ground {
  /** the height of the ground under (x, y) for a wheel of radius r and width w heading (fx, fy): `out.h` the height
   *  its tyre rests at, `out.nx, ny` the push of a kerb's edge on the tyre (horizontal, per newton of load) */
  wheel(x: number, y: number, fx: number, fy: number, r: number, w: number, out: { h: number; nx: number; ny: number }): void;
}

const G = 9.81;
/** hardpoint to wheel centre at rest (m) */
const LEN0 = 0.12;
/** the speed (m/s) a tyre's slip along it relaxes at as if rolling, standing still: its carcass's damping */
const LOW_X = 2.5;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class Wheel {
  /** hardpoint in the car's frame (relative to the centre of mass), radius, front or rear, left (+y) or right */
  hx = 0; hy = 0; hz = 0; r = 0.3; front = true; left = true;
  /** spin (rad/s), angle (rad), suspension length (m, hardpoint to wheel centre) and the last one */
  w = 0; angle = 0; len = 0; lenPrev = 0;
  /** the road wheel's own angle this step (rad; the fronts each on their geometry's circle, the rears 0) */
  steer = 0;
  /** tyre slip states: longitudinal ratio and lateral tan(angle) (relaxed) */
  kappa = 0; tanA = 0;
  /** last step: on the ground, load (N), forces (N, along and across the tyre), slip (0: rolling, 1: at the peak) */
  contact = false; load = 0; fx = 0; fy = 0; slip = 0; slide = 0;
  /** a kerb's push on the tyre (world, per newton of load) */
  kx = 0; ky = 0;
  /** the contact point (world) and the tyre's speed over the ground (m/s), for the marks and the sound */
  cx = 0; cy = 0; cz = 0; vx = 0; vy = 0;
}

/** grip (share of the peak) at a normalised combined slip s (1 at the peak): Pacejka's shape c (1.35: 85 % when
 *  sliding; nearer 1, a tyre that holds more of its grip past the peak) */
const tyreCurve = (s: number, c: number, b: number) => Math.sin(c * Math.atan(b * s));

export class Car {
  spec: CarSpec;
  /** centre of mass (world), its velocity, orientation (quaternion w, x, y, z), angular velocity (world, rad/s) */
  px = 0; py = 0; pz = 0; vx = 0; vy = 0; vz = 0;
  qw = 1; qx = 0; qy = 0; qz = 0; wx = 0; wy = 0; wz = 0;
  readonly wheels = [new Wheel(), new Wheel(), new Wheel(), new Wheel()]; // FL, FR, RL, RR
  /** front road-wheel angle (rad) */
  steer = 0;
  private gasK = 0; private brakeK = 0; private feelDir = 0; private feelSet = false; private holdT = 0; private holdDir = 0;
  gear = 1; rpm = 900; throttle = 0; private shifting = 0; private held = 0; private clutch = 1;
  /** the engine's load (0..1, torque as a share of the curve), for the sound */
  load = 0;
  /** rev limiter cutting (for the sound) */
  limiting = false;
  /** rotation matrix, body to world (row-major), kept from the last step */
  readonly R = new Float64Array(9);
  /** the centre of mass above the drawn car's origin and behind it (m), in the car's frame */
  cgx = 0; cgz = 0;
  /** the tyre curve's stiffness for its shape: the peak at a normalised slip of 1 */
  private curveB = Math.tan(Math.PI / 2 / 1.35);
  /** last step's acceleration in the car's frame (m/s2), for the camera and the readouts */
  ax = 0; ay = 0; az = 0;
  /** a hit this step (m/s into what was hit), for the sound and the camera */
  hit = 0;
  /** the aids that acted this step */
  aid = 0;

  constructor(spec: CarSpec) {
    this.spec = spec;
    this.setSpec(spec);
  }

  /** Takes a spec (a preset or the tune panel's), keeping the car where it is. */
  setSpec(spec: CarSpec) {
    this.spec = spec;
    const a = spec.wheelbase * spec.rearShare;
    // (the drawn car's origin sits on the ground between its axles' midpoint and its front: its front axle at frontX)
    this.cgx = spec.frontX - a; this.cgz = spec.cgHeight;
    this.curveB = Math.tan(Math.PI / 2 / spec.tyreShape);
    const rest = (k: number, share: number) => (spec.mass * G * share) / 2 / k;
    const W = this.wheels;
    const set = (wh: Wheel, front: boolean, left: boolean) => {
      wh.front = front; wh.left = left; wh.r = front ? spec.radiusF : spec.radiusR;
      wh.hx = front ? a : -(spec.wheelbase - a);
      wh.hy = (left ? 1 : -1) * (front ? spec.trackF : spec.trackR) / 2;
      // the hardpoint stands LEN0 over the wheel's centre at rest: the wheel centre then sits at its radius
      wh.hz = wh.r + LEN0 - spec.cgHeight;
      wh.len = wh.lenPrev = LEN0;
    };
    set(W[0], true, true); set(W[1], true, false); set(W[2], false, true); set(W[3], false, false);
    this.restF = LEN0 + rest(spec.springF, 1 - spec.rearShare);
    this.restR = LEN0 + rest(spec.springR, spec.rearShare);
    // (a box with fewer gears: the top one it has)
    this.gear = Math.max(1, Math.min(this.gear, spec.gears.length));
  }
  /** spring free lengths (m), so the car sits at its drawn height loaded (LEN0 from hardpoint to wheel centre) */
  private restF = 0.2; private restR = 0.2;

  /** Puts the car down at (x, y), heading h, standing on ground of height z, moving forward at v. */
  place(x: number, y: number, h: number, z = 0, v = 0) {
    this.px = x; this.py = y; this.pz = z + this.cgz;
    const c = Math.cos(h / 2), s = Math.sin(h / 2);
    this.qw = c; this.qx = 0; this.qy = 0; this.qz = s;
    this.vx = Math.cos(h) * v; this.vy = Math.sin(h) * v; this.vz = 0; this.wx = this.wy = this.wz = 0;
    for (const w of this.wheels) { w.w = v / w.r; w.kappa = 0; w.tanA = 0; w.len = w.lenPrev = LEN0; }
    this.steer = 0; this.gear = v < -0.1 ? -1 : 1; this.shifting = 0; this.held = 0;
    this.ax = this.ay = this.az = 0; this.hit = 0;
    // (set down afresh, nothing left over that is not a number: a step gone bad is set aside here, src/sim/handling.ts)
    const me = this as unknown as Record<string, unknown>;
    for (const key in me) if (typeof me[key] === 'number' && !Number.isFinite(me[key])) me[key] = key === 'rpm' ? this.spec.idle : 0;
    for (const w of this.wheels) {
      const o = w as unknown as Record<string, unknown>;
      for (const key in o) if (typeof o[key] === 'number' && !Number.isFinite(o[key])) o[key] = 0;
    }
    this.matrix();
  }

  get heading() { const R = this.R; return Math.atan2(R[3], R[0]); }
  /** speed along the car's own axis (m/s; negative reversing) */
  get forward() { const R = this.R; return this.vx * R[0] + this.vy * R[3]; }
  get lateral() { const R = this.R; return this.vx * R[1] + this.vy * R[4]; }
  /** yaw rate (rad/s, about the car's own up axis) */
  get yawRate() { const R = this.R; return this.wx * R[2] + this.wy * R[5] + this.wz * R[8]; }
  /** the slip angle of the whole car (rad): the way it goes against the way it points */
  get beta() { const u = this.forward; return Math.abs(u) < 1 ? 0 : Math.atan2(this.lateral, Math.abs(u)); }
  get reversing() { return this.gear < 0; }

  private matrix() {
    const { qw: w, qx: x, qy: y, qz: z } = this, R = this.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y);
    R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x);
    R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  }

  // scratch
  private g = { h: 0, nx: 0, ny: 0 };
  private fX = 0; private fY = 0; private fZ = 0; private tX = 0; private tY = 0; private tZ = 0;

  /** a force (world, N) at a point (world) */
  private push(fx: number, fy: number, fz: number, x: number, y: number, z: number) {
    this.fX += fx; this.fY += fy; this.fZ += fz;
    const rx = x - this.px, ry = y - this.py, rz = z - this.pz;
    this.tX += ry * fz - rz * fy; this.tY += rz * fx - rx * fz; this.tZ += rx * fy - ry * fx;
  }

  /** world velocity of a point (world) */
  pointVel(x: number, y: number, z: number, out: { x: number; y: number; z: number }) {
    const rx = x - this.px, ry = y - this.py, rz = z - this.pz;
    out.x = this.vx + this.wy * rz - this.wz * ry; out.y = this.vy + this.wz * rx - this.wx * rz; out.z = this.vz + this.wx * ry - this.wy * rx;
    return out;
  }

  /** the inverse inertia (world) applied to a torque (world) */
  invInertia(tx: number, ty: number, tz: number, out: { x: number; y: number; z: number }) {
    const R = this.R, s = this.spec;
    // to the body, divide, back to the world
    const bx = R[0] * tx + R[3] * ty + R[6] * tz, by = R[1] * tx + R[4] * ty + R[7] * tz, bz = R[2] * tx + R[5] * ty + R[8] * tz;
    const cx = bx / s.ixx, cy = by / s.iyy, cz = bz / s.izz;
    out.x = R[0] * cx + R[1] * cy + R[2] * cz; out.y = R[3] * cx + R[4] * cy + R[5] * cz; out.z = R[6] * cx + R[7] * cy + R[8] * cz;
    return out;
  }

  /** An impulse (N s, world) at a point (world). */
  impulse(jx: number, jy: number, jz: number, x: number, y: number, z: number) {
    const m = this.spec.mass;
    this.vx += jx / m; this.vy += jy / m; this.vz += jz / m;
    const rx = x - this.px, ry = y - this.py, rz = z - this.pz;
    const d = this.invInertia(ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx, this.tmp);
    this.wx += d.x; this.wy += d.y; this.wz += d.z;
  }
  private tmp = { x: 0, y: 0, z: 0 };
  private pv = { x: 0, y: 0, z: 0 };

  /** Moves the body by (dx, dy, dz) and turns it by the small rotation (ax, ay, az) (world, rad): a contact's push out
   *  of what it is in (src/sim/handling.ts), which changes no speed. */
  nudge(dx: number, dy: number, dz: number, ax: number, ay: number, az: number) {
    this.px += dx; this.py += dy; this.pz += dz;
    if (!ax && !ay && !az) return;
    const { qw, qx, qy, qz } = this;
    this.qw += 0.5 * (-ax * qx - ay * qy - az * qz);
    this.qx += 0.5 * (ax * qw + ay * qz - az * qy);
    this.qy += 0.5 * (ay * qw + az * qx - ax * qz);
    this.qz += 0.5 * (az * qw + ax * qy - ay * qx);
    const ql = Math.hypot(this.qw, this.qx, this.qy, this.qz);
    this.qw /= ql; this.qx /= ql; this.qy /= ql; this.qz /= ql;
    this.matrix();
  }

  /** Stands the car back on its wheels where it is, pointing the way it pointed, at rest (after a roll). */
  upright(groundZ: number) {
    const R = this.R, h = Math.atan2(R[3], R[0]);
    const c = Math.cos(h / 2), s = Math.sin(h / 2);
    this.qw = c; this.qx = 0; this.qy = 0; this.qz = s;
    this.pz = groundZ + this.cgz + 0.05;
    this.vx = this.vy = this.vz = 0; this.wx = this.wy = this.wz = 0;
    for (const w of this.wheels) { w.w = 0; w.kappa = 0; w.tanA = 0; w.len = w.lenPrev = LEN0; }
    this.matrix();
  }

  /**
   * Lays the car where it stands on the ground under its wheels: `ground(x, y, r, w)` the ground's height under a
   * wheel's contact (a kerb's edge, a ramp). Its heading and speeds kept, its body tilted with the plane that fits the
   * four wheels best (a kerb under one side leans it as the kerb does), its centre of mass at its height over that
   * plane, and each spring as long as its own wheel's ground leaves it, so nothing starts squeezed into a kerb or a
   * pavement and kicks the car over. Flat ground at the height place() was given leaves it as place() set it.
   */
  seat(ground: (x: number, y: number, r: number, w: number) => number) {
    const W = this.wheels, h = this.heading, ch = Math.cos(h), sh = Math.sin(h);
    // the ground under each wheel (in the car's yaw frame: x along it, y to its left), and the plane through them
    const z = [0, 0, 0, 0];
    let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      z[i] = ground(this.px + ch * w.hx - sh * w.hy, this.py + sh * w.hx + ch * w.hy, w.r, this.spec.tyreW);
      n++; sx += w.hx; sy += w.hy; sz += z[i]; sxx += w.hx * w.hx; syy += w.hy * w.hy; sxy += w.hx * w.hy; sxz += w.hx * z[i]; syz += w.hy * z[i];
    }
    // (least squares: z = a + b x + c y; the wheels sit on a rectangle, so it is solved as three by three)
    const m = [n, sx, sy, sx, sxx, sxy, sy, sxy, syy], v = [sz, sxz, syz];
    const det = (q: number[]) => q[0] * (q[4] * q[8] - q[5] * q[7]) - q[1] * (q[3] * q[8] - q[5] * q[6]) + q[2] * (q[3] * q[7] - q[4] * q[6]);
    const d = det(m);
    if (!(Math.abs(d) > 1e-9)) return;
    const col = (j: number) => m.map((e, k) => (k % 3 === j ? v[Math.floor(k / 3)] : e));
    const a0 = det(col(0)) / d, b = clamp(det(col(1)) / d, -0.35, 0.35), c = clamp(det(col(2)) / d, -0.35, 0.35);
    if (Math.abs(b) < 0.004 && Math.abs(c) < 0.004 && Math.abs(a0 - (this.pz - this.cgz)) < 0.005 && Math.max(...z.map((q, i) => Math.abs(q - a0 - b * W[i].hx - c * W[i].hy))) < 0.01) return;
    // the body: along the plane, its up the plane's normal (a tilt, then the heading)
    const xl = Math.hypot(1, b), X = [1 / xl, 0, b / xl];
    const zl = Math.hypot(b, c, 1), Z = [-b / zl, -c / zl, 1 / zl];
    const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
    const tw = Math.sqrt(Math.max(1e-9, 1 + X[0] + Y[1] + Z[2])) / 2;
    const tx = (Y[2] - Z[1]) / (4 * tw), ty = (Z[0] - X[2]) / (4 * tw), tz = (X[1] - Y[0]) / (4 * tw);
    const hw = Math.cos(h / 2), hz = Math.sin(h / 2);
    this.qw = hw * tw - hz * tz; this.qx = hw * tx - hz * ty; this.qy = hw * ty + hz * tx; this.qz = hw * tz + hz * tw;
    this.pz = a0 + this.cgz * Z[2];
    this.matrix();
    // each spring as its wheel's ground leaves it
    const R = this.R;
    for (let i = 0; i < 4; i++) {
      const w = W[i], az = this.pz + R[6] * w.hx + R[7] * w.hy + R[8] * w.hz;
      w.len = w.lenPrev = clamp((az - z[i]) / Math.max(0.3, R[8]) - w.r, LEN0 - this.spec.travelUp, LEN0 + this.spec.travelDown);
    }
  }

  /** the engine's torque at full throttle (Nm) */
  private torqueAt(rpm: number) {
    const T = this.spec.torque, f = clamp(rpm / 1000, 0, T.length - 1), i = Math.min(T.length - 2, Math.floor(f));
    return T[i] + (T[i + 1] - T[i]) * (f - i);
  }

  /** One fixed step of `dt` seconds. */
  step(dt: number, inp: CarInput, ground: Ground) {
    const s = this.spec, R = this.R, W = this.wheels;
    this.matrix();
    this.fX = 0; this.fY = 0; this.fZ = -s.mass * G; this.tX = 0; this.tY = 0; this.tZ = 0;
    const u = this.forward, au = Math.abs(u);
    // ---- the driver: the wheel, then the pedals (the brake held at a standstill selects reverse, and back)
    this.steering(dt, inp, au, u);
    // (keys: W and S are on or off; a foot takes a moment to press a pedal down and to come off it, so on keys the
    // pedals travel at a foot's speed: keyGas seconds to the floor, a little quicker off; keyBrake seconds to full.
    // An analogue trigger is the driver's own foot and stays raw)
    let gasIn = clamp(inp.gas, 0, 1), brakeIn = clamp(inp.brake, 0, 1);
    if (inp.keys) {
      const g = gasIn > this.gasK ? (s.keyGas > 0 ? dt / s.keyGas : 1) : (s.keyGas > 0 ? dt / (s.keyGas * 0.6) : 1);
      const b = brakeIn > this.brakeK ? (s.keyBrake > 0 ? dt / s.keyBrake : 1) : 1;
      this.gasK += clamp(gasIn - this.gasK, -g, g); this.brakeK += clamp(brakeIn - this.brakeK, -b, b);
      gasIn = this.gasK; brakeIn = this.brakeK;
    } else { this.gasK = gasIn; this.brakeK = brakeIn; }
    if (au < 0.5) {
      const ask = this.gear > 0 ? brakeIn > 0.5 && gasIn < 0.1 : gasIn > 0.5 && brakeIn < 0.1;
      this.held = ask ? this.held + dt : 0;
      if (this.held > (this.gear > 0 ? 0.25 : 0.1)) { this.gear = this.gear > 0 ? -1 : 1; this.held = 0; this.shifting = 0; }
    } else this.held = 0;
    const rev = this.gear < 0;
    let gas = rev ? brakeIn : gasIn;
    const brake = rev ? gasIn : brakeIn;

    // ---- suspension and tyres, wheel by wheel
    // (each front wheel at its own angle: on its circle about the turn's centre, as much as the geometry has it)
    for (const wh of W) wh.steer = wh.front ? this.toe(wh.hy) : 0;
    const lens = this.lens;
    for (let i = 0; i < 4; i++) {
      const wh = W[i];
      // hardpoint (world)
      const ax = this.px + R[0] * wh.hx + R[1] * wh.hy + R[2] * wh.hz;
      const ay = this.py + R[3] * wh.hx + R[4] * wh.hy + R[5] * wh.hz;
      const az = this.pz + R[6] * wh.hx + R[7] * wh.hy + R[8] * wh.hz;
      // the wheel's heading (body), then in the world
      const hx = Math.cos(wh.steer), hy = Math.sin(wh.steer);
      let fwx = R[0] * hx + R[1] * hy, fwy = R[3] * hx + R[4] * hy;
      const fl = Math.hypot(fwx, fwy) || 1; fwx /= fl; fwy /= fl;
      ground.wheel(ax, ay, fwx, fwy, wh.r, s.tyreW, this.g);
      // (a kerb's edge pushes the tyre back across it; the sidewall gives, so no more than kerbPush per newton)
      const kp = Math.hypot(this.g.nx, this.g.ny), kk = kp > s.kerbPush ? s.kerbPush / kp : 1;
      wh.kx = this.g.nx * kk; wh.ky = this.g.ny * kk;
      // down the strut (the body's -z) to the ground
      const reach = (az - this.g.h) / Math.max(0.3, R[8]);
      const maxLen = LEN0 + s.travelDown;
      wh.lenPrev = wh.len;
      let len = reach - wh.r;
      // (a car on its side or roof stands on its body, not on wheels reaching sideways: src/sim/handling.ts)
      wh.contact = len < maxLen && R[8] > 0.35;
      if (!wh.contact) len = maxLen;
      wh.len = len; lens[i] = len;
    }
    for (let i = 0; i < 4; i++) {
      const wh = W[i];
      const k = wh.front ? s.springF : s.springR, rest = wh.front ? this.restF : this.restR;
      let fz = 0;
      if (wh.contact) {
        const minLen = LEN0 - s.travelUp;
        fz = k * (rest - wh.len);
        // the bump stop: stiff once the travel is used up
        if (wh.len < minLen) fz += 120000 * (minLen - wh.len);
        // the damper (capped: a kerb's edge is a step the tyre rolls over, not a blow)
        const vl = (wh.len - wh.lenPrev) / dt;
        const c = vl < 0 ? (wh.front ? s.bumpF : s.bumpR) : (wh.front ? s.reboundF : s.reboundR);
        fz += clamp(-c * vl, -6000, 9000);
        // the anti-roll bar of its axle
        const other = this.lens[i ^ 1], arb = wh.front ? s.arbF : s.arbR;
        fz += arb * (other - wh.len);
        fz = Math.max(0, fz);
      }
      wh.load = fz;
    }

    // ---- the drivetrain: engine speed from the driven wheels, its torque through the gearbox and an open (or locked) diff
    const RL = W[2], RR = W[3];
    const rw = (RL.w + RR.w) / 2;
    if (!rev && this.shifting <= 0) {
      // (shifts go by the road speed, as a box reading its output shaft would: spinning wheels never shift it up)
      const roadRpm = (Math.max(0, u) / s.radiusR) * s.gears[this.gear - 1] * s.final * (60 / (2 * Math.PI));
      const up = s.upRpm * (0.75 + 0.25 * gas), down = s.downRpm * (brake > 0.3 ? 1.35 : 1);
      if (roadRpm > up && this.gear < s.gears.length) { this.gear++; this.shifting = s.shiftTime; }
      else if (this.gear > 1) {
        const lower = (Math.max(0, u) / s.radiusR) * s.gears[this.gear - 2] * s.final * (60 / (2 * Math.PI));
        if (roadRpm < down && lower < s.upRpm * 0.9) { this.gear--; this.shifting = s.shiftTime * 0.7; }
      }
    }
    if (this.shifting > 0) this.shifting -= dt;
    const ratio = (rev ? -s.reverse : s.gears[this.gear - 1]) * s.final;
    const wheelRpm = rw * ratio * (60 / (2 * Math.PI));
    // (the clutch slips below 1,800 rpm with the gas on, as a driver launches; off the gas below idle it is open)
    const launch = s.idle + (3000 - s.idle) * gas;
    let engRpm: number, drive = 0;
    this.limiting = false;
    if (this.shifting > 0) { gas = 0; this.clutch = 0; } else this.clutch = 1;
    // (slipping, the clutch passes the engine's torque and the engine runs at its own speed; locked, the engine turns
    // with the wheels and its inertia with them: see the differential below)
    let locked = false;
    if (wheelRpm < 1800 && gas > 0.05) {
      engRpm = Math.max(wheelRpm, launch);
      drive = this.torqueAt(engRpm) * gas;
    } else if (wheelRpm < s.idle && gas <= 0.05) {
      engRpm = s.idle; drive = 0;
    } else {
      locked = this.shifting <= 0;
      engRpm = Math.max(s.idle, wheelRpm);
      if (engRpm > s.limiter) { gas = 0; this.limiting = true; }
      drive = gas > 0.05 ? this.torqueAt(engRpm) * gas : -s.engineBrake * (0.3 + engRpm / s.redline) * (this.clutch > 0 ? 1 : 0);
    }
    if (this.shifting > 0) drive = 0;
    // traction control (an aid): the drive eased off while the driven wheels spin
    if (s.tcs && drive > 0) {
      const spin = Math.max(RL.kappa, RR.kappa);
      if (spin > s.slipPeak * 1.2) { drive *= clamp(1 - (spin - s.slipPeak * 1.2) * 8, 0.1, 1); this.aid = 1; }
    }
    this.rpm += (engRpm - this.rpm) * Math.min(1, dt * 30);
    this.load = gas > 0.05 ? clamp(drive / Math.max(1, this.torqueAt(this.rpm)), 0, 1) : 0;
    this.throttle = gas;
    // the differential: an open one gives both rear wheels the same torque. With the clutch slipping that is half the
    // clutch's; locked, the engine turns at the wheels' mean speed through the gears and its inertia (times the ratio
    // squared) turns with them: the wheels' mean (the carrier) carries the engine, their difference is free (an open
    // diff), so a wheel that lets go cannot race away and both get what it holds. Integrated as those two after the
    // tyres (couple)
    // (braking hard, or on the handbrake, the driver has the clutch in: the engine idles, the wheels are the brakes';
    // off the gas it stays in until the driven wheels roll with the road again, as a driver lets the clutch up once
    // the handbrake is off, not with the wheels still locked against the engine)
    const rollsAgain = Math.max(Math.abs(RL.kappa), Math.abs(RR.kappa)) < 0.2;
    const declutched = inp.handbrake || brake > 0.3 || (gas <= 0.05 && !rollsAgain);
    if (declutched && drive < 0) drive = 0;
    const coupled = locked && !declutched;
    const td = coupled ? 0 : (drive * ratio * s.eff) / 2;
    const tq = [0, 0, td, td];
    const engineT = drive * s.eff * ratio;

    // ---- the stability aid (an aid): a yaw rate well past the steering's is braked out of one front wheel
    let escL = 0, escR = 0;
    if (s.esc && au > 5) {
      const r = this.yawRate, want = (u * Math.tan(this.steer)) / (s.wheelbase + 0.002 * u * u);
      const lim = (0.85 * G) / au, ref = clamp(want, -lim, lim);
      const over = Math.abs(r) - Math.abs(ref) - 0.08;
      if (over > 0 && Math.sign(r) === Math.sign(ref || r)) { const b = clamp(over * 2500, 0, 900); if (r > 0) escR = b; else escL = b; this.aid = 1; }
    }

    // ---- tyres
    const tmp = this.pv;
    for (let i = 0; i < 4; i++) {
      const wh = W[i];
      const ax = this.px + R[0] * wh.hx + R[1] * wh.hy + R[2] * wh.hz;
      const ay = this.py + R[3] * wh.hx + R[4] * wh.hy + R[5] * wh.hz;
      const az = this.pz + R[6] * wh.hx + R[7] * wh.hy + R[8] * wh.hz;
      const reach = wh.len + wh.r;
      wh.cx = ax - R[2] * reach; wh.cy = ay - R[5] * reach; wh.cz = az - R[8] * reach;
      // the suspension's force up the strut, at the hardpoint
      if (wh.load > 0) this.push(R[2] * wh.load, R[5] * wh.load, R[8] * wh.load, ax, ay, az);
      const hx = Math.cos(wh.steer), hy = Math.sin(wh.steer);
      let fwx = R[0] * hx + R[1] * hy, fwy = R[3] * hx + R[4] * hy;
      const fl = Math.hypot(fwx, fwy) || 1; fwx /= fl; fwy /= fl;
      const lwx = -fwy, lwy = fwx;
      const v = this.pointVel(wh.cx, wh.cy, wh.cz, tmp);
      const vxw = v.x * fwx + v.y * fwy, vyw = v.x * lwx + v.y * lwy;
      wh.vx = vxw; wh.vy = vyw;
      const avx = Math.abs(vxw);
      // brakes (the handbrake on the rears), ABS keeping the slip under the peak
      let bt = brake * (wh.front ? s.brakeF : s.brakeR) + (inp.handbrake && !wh.front ? s.handbrake : 0) + (i === 0 ? escL : i === 1 ? escR : 0);
      if (s.abs && brake > 0 && !(inp.handbrake && !wh.front) && wh.kappa < -s.slipPeak * 1.1 && avx > 2) { bt *= 0.35; this.aid = 1; }
      // (keys: S is all or nothing, so a held S brakes each wheel only as hard as its tyre holds: no more torque than
      // the tyre gives back at brakeFeel of its grip's peak, with what the turn already takes of it, as a driver's foot
      // at the threshold; the rears to 0.8 of that, so a turn braked hard keeps the tail behind the car. The handbrake
      // is never eased, and an analogue trigger is the driver's own foot)
      else if (s.brakeFeel > 0 && inp.keys && brake > 0 && !(inp.handbrake && !wh.front) && avx > 1) {
        const f = s.brakeFeel * (wh.front ? 1 : 0.8), sy = wh.tanA / Math.tan(wh.front ? s.anglePeak : s.anglePeakR), sx = Math.sqrt(Math.max(0, f * f - sy * sy));
        const mu = (wh.front ? s.muF : s.muR) * clamp(1 - s.loadSens * (wh.load / ((s.mass * G) / 4) - 1), 0.6, 1.15);
        bt = Math.min(bt, mu * Math.max(0, wh.load) * tyreCurve(f, s.tyreShape, this.curveB) * (sx / f) * wh.r);
      }
      if (!wh.contact || wh.load <= 0) {
        // in the air: the wheel spins down under its brake, its slip relaxes
        wh.fx = wh.fy = 0; wh.slip = 0; wh.slide = 0;
        wh.w += (tq[i] / s.wheelI) * dt;
        wh.w = Math.sign(wh.w) * Math.max(0, Math.abs(wh.w) - (bt / s.wheelI) * dt);
        wh.kappa *= 0.9; wh.tanA *= 0.9;
      } else {
        // the slips relax toward what the speeds say (a tyre is a spring of a few tenths of a metre: it holds the car
        // standing still, and nothing divides by a speed near zero)
        // (solved over the step, not stepped: a short relaxation at speed relaxes many times within one step, and a
        // stepped tyre then flips its slip each step instead of settling)
        // (along the tyre the carcass damps it too: at a crawl the slip relaxes as if the tyre rolled at LOW_X m/s, so
        // rocking on one spot, forward and back, the wheel and the car settle instead of ringing on the tyre's spring)
        const sv = wh.w * wh.r - vxw, rate = avx + LOW_X, rateY = avx + 0.4;
        const ex = Math.exp((-rate * dt) / s.relaxX), ey = Math.exp((-rateY * dt) / s.relaxY);
        wh.kappa = sv / rate + (wh.kappa - sv / rate) * ex;
        wh.tanA = vyw / rateY + (wh.tanA - vyw / rateY) * ey;
        wh.kappa = clamp(wh.kappa, -1.2, 4); wh.tanA = clamp(wh.tanA, -3, 3);
        const sx = wh.kappa / s.slipPeak, sy = wh.tanA / Math.tan(wh.front ? s.anglePeak : s.anglePeakR);
        const sl = Math.hypot(sx, sy);
        const fz0 = (s.mass * G) / 4;
        const mu = (wh.front ? s.muF : s.muR) * clamp(1 - s.loadSens * (wh.load / fz0 - 1), 0.6, 1.15);
        const F = mu * wh.load * tyreCurve(sl, s.tyreShape, this.curveB);
        const fx = sl > 1e-6 ? (F * sx) / sl : 0, fy = sl > 1e-6 ? (-F * sy) / sl : 0;
        wh.fx = fx; wh.fy = fy; wh.slip = sl; wh.slide = Math.max(0, sl - 1);
        // (along the tyre at its contact; across it through the roll centre: CarSpec.rollCentre)
        const rc = s.rollCentre;
        if (rc > 0) { this.push(fwx * fx, fwy * fx, 0, wh.cx, wh.cy, wh.cz); this.push(lwx * fy, lwy * fy, 0, wh.cx + R[2] * rc, wh.cy + R[5] * rc, wh.cz + R[8] * rc); }
        else this.push(fwx * fx + lwx * fy, fwy * fx + lwy * fy, 0, wh.cx, wh.cy, wh.cz);
        // a kerb's edge pushes the tyre back as it climbs it
        if (wh.kx || wh.ky) this.push(wh.kx * wh.load, wh.ky * wh.load, 0, wh.cx, wh.cy, wh.cz);
        // the wheel: drive, the tyre's reaction, rolling resistance (the driven pair, coupled, after the loop)
        this.wt[i] = -fx * wh.r - Math.sign(wh.w) * s.rolling * wh.load * wh.r * Math.min(1, Math.abs(wh.w));
        // (and how stiffly that reaction answers the wheel's own spin within the step: the tyre's slope there, through
        // its relaxation. A wheel is a small inertia on a stiff spring; stepped forward alone it rang from one step to
        // the next at a crawl, where the relaxation barely damps it, and rocked the car. Taken into its own step it
        // settles: kw is the reaction's torque per rad/s, solved with the spin below)
        const e = 1e-3, slope = (tyreCurve(sl + e, s.tyreShape, this.curveB) - tyreCurve(Math.max(0, sl - e), s.tyreShape, this.curveB)) / (sl + e - Math.max(0, sl - e));
        const kx = sl > 1e-6 ? mu * wh.load * (slope * (sx * sx) / (sl * sl) + (tyreCurve(sl, s.tyreShape, this.curveB) / sl) * (1 - (sx * sx) / (sl * sl))) : mu * wh.load * slope;
        this.kw[i] = Math.max(0, kx / s.slipPeak) * wh.r * wh.r * ((1 - ex) / rate);
      }
      if (!wh.contact || wh.load <= 0) this.kw[i] = 0;
      this.bt[i] = bt;
      if (!(coupled && !wh.front) && wh.contact && wh.load > 0) {
        const ie = s.wheelI + this.kw[i] * dt;
        wh.w += ((tq[i] + this.wt[i]) * dt) / ie;
        // the brake, which never turns a wheel backwards (against the same stiffened inertia as the tyre's reaction, so
        // the two balance where the tyre holds the brake)
        const bd = (bt / ie) * dt;
        wh.w = Math.abs(wh.w) <= bd ? 0 : wh.w - Math.sign(wh.w) * bd;
      }
    }
    if (coupled) {
      // the carrier (the engine with it) and the difference between the two wheels
      const Ic = s.engineI * ratio * ratio + 2 * s.wheelI, Id = 2 * s.wheelI;
      const tl = RL.contact && RL.load > 0 ? this.wt[2] : 0, tr = RR.contact && RR.load > 0 ? this.wt[3] : 0;
      let wc = (RL.w + RR.w) / 2, wd = (RL.w - RR.w) / 2;
      const kc = (RL.contact && RL.load > 0 ? this.kw[2] : 0) + (RR.contact && RR.load > 0 ? this.kw[3] : 0);
      wc += ((engineT + tl + tr) * dt) / (Ic + kc * dt);
      wd += ((tl - tr - s.lsd * 800 * wd) * dt) / (Id + (kc + s.lsd * 800) * dt);
      RL.w = wc + wd; RR.w = wc - wd;
      // the brakes, each wheel (they slow the engine with it: shared by the carrier's inertia)
      for (const i of [2, 3]) {
        const wh = W[i], bd = (this.bt[i] / (s.wheelI + (s.engineI * ratio * ratio) / 2 + this.kw[i] * dt)) * dt;
        wh.w = Math.abs(wh.w) <= bd ? 0 : wh.w - Math.sign(wh.w) * bd;
      }
    }
    for (const wh of W) wh.angle += wh.w * dt;

    // ---- the air
    const sp = Math.hypot(this.vx, this.vy, this.vz), drag = 0.5 * 1.2 * s.cda * sp;
    this.fX -= drag * this.vx; this.fY -= drag * this.vy; this.fZ -= drag * this.vz;

    // ---- integrate (semi-implicit): velocity, then position; angular velocity with the gyroscopic term
    const m = s.mass;
    const axw = this.fX / m, ayw = this.fY / m, azw = this.fZ / m + G;
    this.vx += (this.fX / m) * dt; this.vy += (this.fY / m) * dt; this.vz += (this.fZ / m) * dt;
    // (to the car's frame for the readouts, gravity left out: what the springs and the driver feel)
    this.ax += (R[0] * axw + R[3] * ayw + R[6] * azw - this.ax) * Math.min(1, dt * 20);
    this.ay += (R[1] * axw + R[4] * ayw + R[7] * azw - this.ay) * Math.min(1, dt * 20);
    this.az = R[2] * axw + R[5] * ayw + R[8] * azw;
    // L = I w (world): gyroscopic torque -w x L
    const bwx = R[0] * this.wx + R[3] * this.wy + R[6] * this.wz, bwy = R[1] * this.wx + R[4] * this.wy + R[7] * this.wz, bwz = R[2] * this.wx + R[5] * this.wy + R[8] * this.wz;
    const Lb = [s.ixx * bwx, s.iyy * bwy, s.izz * bwz];
    const Lx = R[0] * Lb[0] + R[1] * Lb[1] + R[2] * Lb[2], Ly = R[3] * Lb[0] + R[4] * Lb[1] + R[5] * Lb[2], Lz = R[6] * Lb[0] + R[7] * Lb[1] + R[8] * Lb[2];
    const gx = this.tX - (this.wy * Lz - this.wz * Ly), gy = this.tY - (this.wz * Lx - this.wx * Lz), gz = this.tZ - (this.wx * Ly - this.wy * Lx);
    const d = this.invInertia(gx, gy, gz, this.tmp);
    this.wx += d.x * dt; this.wy += d.y * dt; this.wz += d.z * dt;
    this.px += this.vx * dt; this.py += this.vy * dt; this.pz += this.vz * dt;
    // q += 0.5 * (0, w) q dt
    const { qw, qx, qy, qz } = this;
    this.qw += 0.5 * (-this.wx * qx - this.wy * qy - this.wz * qz) * dt;
    this.qx += 0.5 * (this.wx * qw + this.wy * qz - this.wz * qy) * dt;
    this.qy += 0.5 * (this.wy * qw + this.wz * qx - this.wx * qz) * dt;
    this.qz += 0.5 * (this.wz * qw + this.wx * qy - this.wy * qx) * dt;
    const ql = Math.hypot(this.qw, this.qx, this.qy, this.qz);
    this.qw /= ql; this.qx /= ql; this.qy /= ql; this.qz /= ql;
    this.matrix();
  }
  private lens = new Float64Array(4);
  /** per wheel this step: the ground's torque on it and its brake's */
  private wt = new Float64Array(4); private bt = new Float64Array(4); private kw = new Float64Array(4);

  /**
   * The wheel: held (a key or a stick), the rack runs toward where the driver puts it at its own speed; let go, the
   * front tyres' aligning torque (their pneumatic and caster trail times their side force) and the geometry's centring
   * turn it, so a slide's rear stepping out turns the wheels into it as it does in a real car with the hands off. Held
   * the way that torque turns it (countersteering a slide), the wheel goes as fast as either the hands or the tyres
   * turn it: the hands let it run through them.
   */
  /** a front wheel's angle for the wheel's angle (the turn's, at the middle of the axle), `hy` to its side: Ackermann's
   *  circle about the centre on the rear axle's line, blended with parallel by the setup's `ackermann` */
  private toe(hy: number) {
    const d = this.steer, k = this.spec.ackermann;
    if (!k || Math.abs(d) < 1e-6) return d;
    const L = this.spec.wheelbase, t = Math.tan(d);
    return d + k * (Math.atan((L * t) / (L - hy * t)) - d);
  }

  private steering(dt: number, inp: CarInput, au: number, u: number) {
    const s = this.spec, W = this.wheels;
    let lock = s.lock;
    // (an aid: the lock narrowing with speed to about where the front grip runs out)
    if (s.speedLock) lock = Math.min(lock, (s.wheelbase * s.muF * G) / Math.max(au * au, 1) + 0.08);
    // (keys, at speed: a key held, the hands move the wheel the more quickly the longer it is held (their full speed
    // after keyRamp seconds), and less quickly the faster the car goes (half as quickly at keyRackV m/s): a tap is a
    // small correction, a held key the full turn. In town, under 40 km/h, they turn at their full speed at once, and
    // the change comes in by 70. Let go, they bring the wheel back at their full speed. An analogue stick is the
    // driver's own hands and keeps the one speed)
    if (inp.held && inp.keys && Math.sign(inp.steer) === this.holdDir) this.holdT += dt; else { this.holdT = 0; this.holdDir = Math.sign(inp.steer); }
    const atSpeed = clamp((au - 11) / 8.5, 0, 1);
    const shape = inp.held && inp.keys
      ? 1 + ((s.keyRamp > 0 ? Math.min(1, (this.holdT + dt) / s.keyRamp) : 1) * (s.keyRackV > 0 ? s.keyRackV / (s.keyRackV + au) : 1) - 1) * atSpeed
      : 1;
    // (the angle where the front grips its best in a steady turn at this speed: the turn's own angle at the front's
    // grip, and the front tyres' peak slip angle on top. An analogue stick's full throw asks stickGrip times that, the
    // rack running it over in the same time at any speed; a held key turns the wheel to it in about keyReach seconds,
    // never faster than the hands' own speed: steering that slows with speed, as a real car's ratio and hands do)
    const grip = (s.wheelbase * s.muF * G) / Math.max(au * au, 1) + s.anglePeak;
    let ratio = 1;
    if (s.stickGrip > 0 && !inp.keys) { const l = Math.min(lock, s.stickGrip * grip); ratio = l / lock; lock = l; }
    if (s.keyReach > 0 && inp.keys) ratio = Math.min(1, grip / s.keyReach / s.rackSpeed);
    const rack = s.rackSpeed * dt * shape * ratio;
    // aligning torque about the kingpins: the side forces' trail (the pneumatic part fading past the peak), and the
    // kingpins' centring, which lifts the front as the wheels turn (rolling: standing, the tyres' scrub holds them).
    // The rack, damped, turns as that torque asks
    const fz = W[0].load + W[1].load;
    let t = -s.centring * (fz / 2000) * this.steer * Math.min(1, au / 3);
    // (a side force acting behind the kingpin turns the wheel toward the way the tyre is going)
    for (let i = 0; i < 2; i++) {
      const wh = W[i], fade = clamp(1 - wh.slip, 0, 1);
      t -= (s.casterTrail + s.tyreTrail * fade) * wh.fy;
    }
    const max = s.rackSpeed * 1.6, free = clamp(t / 60, -max, max) * dt;
    if (inp.held) {
      const move = clamp(inp.steer, -1, 1) * lock - this.steer, dir = Math.sign(move);
      let step = Math.sign(free) === dir && Math.abs(free) > rack ? dir * Math.abs(free) : dir * rack;
      // (on keys, the hands a key cannot be: turning in, a person adds lock until the front tyres grip their best,
      // where the wheel goes light, and no more; as the car slows in the turn and the slip falls, a held key winds on.
      // A key cannot modulate, so without this a held key turns the rack to the lock at any speed and the front
      // ploughs. An analogue stick is the driver's own hands and stays raw. Only turning in, with the car's rotation
      // or from straight: against a slide the hands are free, as a driver's are catching one)
      if (dir !== this.feelDir) { this.feelDir = dir; this.feelSet = false; }
      if (s.feelSigned) {
        // (the front's slip toward the key: the grip it gives that way. Coming back from the other lock, or catching a
        // slide, the wheel runs until the front pulls its hardest that way, and no further: the hands of a driver
        // who knows where the grip is, not a wheel wound to the lock at speed)
        if (s.feel > 0 && inp.keys && Math.sign(step) === dir) {
          let toward = Math.max(-dir * W[0].tanA, -dir * W[1].tanA) / Math.tan(s.anglePeak);
          // (and, feelAhead, the slip the wheel's angle asks of the front as the car moves now: the tyre takes a moment
          // to build its slip, so a quick wheel read by the tyre alone runs past the grip before the tyre says so)
          // (the way the front axle is going, against the car's heading)
          const going = au > 3 ? Math.atan2(this.lateral + s.wheelbase * s.rearShare * this.yawRate, au) : 0;
          if (s.feelAhead && au > 3) toward = Math.max(toward, (dir * (this.steer - going)) / s.anglePeak);
          // (a key just pressed stops at feelShort of the grip; held on, the stop moves out to feel over feelHold s:
          // a tap corrects within the grip, a held key turns as hard as the setup asks)
          const stop = s.feelHold > 0 ? s.feelShort + (s.feel - s.feelShort) * Math.min(1, this.holdT / s.feelHold) : s.feel;
          if (toward >= stop) {
            step = 0; this.feelSet = true;
            // (feelGive: past it as the car speeds up or the turn opens, the hands let the wheel back to where the front
            // grips its best, as a driver's give a wheel that has gone light, rather than hold the front past its grip)
            if (s.feelGive && s.feelAhead && au > 3) {
              const over = dir * (this.steer - going) - stop * s.anglePeak;
              if (over > 0) step = -dir * Math.min(rack, over);
            }
          } else if (this.feelSet) step *= s.feelWind;
        }
      } else if (s.feel > 0 && inp.keys && Math.sign(step) === dir && Math.sign(this.steer) === dir && dir * this.yawRate > -0.05) {
        const front = Math.max(Math.abs(W[0].tanA), Math.abs(W[1].tanA)) / Math.tan(s.anglePeak);
        if (front >= s.feel) { step = 0; this.feelSet = true; }
        else if (this.feelSet) step *= s.feelWind;
      }
      this.steer += dir > 0 ? Math.min(step, move) : dir < 0 ? Math.max(step, move) : 0;
    } else if ((this.feelDir = 0), u < -1) {
      // (going backwards the trail turns the wheel away, not back: the driver's hands keep it straight)
      this.steer += clamp(-this.steer, -rack, rack);
    } else if (s.keyCentre && inp.keys && Math.abs(this.beta) < 0.05) {
      // (keys, let go, the car not sliding: the hands bring the wheel back to the middle, as a driver's do coming out of
      // a turn, at least at their own speed; sliding, they let it go and the tyres turn it)
      const back = -Math.sign(this.steer) * Math.min(rack, Math.abs(this.steer));
      this.steer += Math.sign(free) === Math.sign(back) && Math.abs(free) > Math.abs(back) ? free : back;
    } else this.steer += free;
    this.steer = clamp(this.steer, -s.lock, s.lock);
  }
}
