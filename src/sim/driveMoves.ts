// Manoeuvres for reviewing the car you drive, driven as a person on keys would: bang-bang keys (a key held for as long
// as the wheel needs to turn, let go and the tyres turn it back), the car seen 0.2 s late. The same drivers run in the
// page (src/main.ts drivePlay `move`) and headless, so what the traces say and what the clips show is one drive.
import type { Car, CarInput } from './carPhysics';

/** the agent's car along its route, for the street driver (null away from a street) */
export interface Way {
  x: number; y: number; progress: number; idx: number; leadGap: number; leadV: number;
  /** the distance to a line that demands a stop (a red light, a stop sign; Infinity: none), and to the nearest car
   *  in the corridor straight ahead and how fast the car closes on it */
  stopDist: number; corrGap: number; corrClose: number;
  route: { at(d: number, out: { x: number; y: number }, idx: number): unknown } | null;
}
type Seen = { t: number; h: number; r: number; b: number; u: number; x: number; y: number };

/** the slalom's swing either side (m); the hairpin's turn-in (rad) and handbrake pull (s); the countersteer per slide
 *  and how far ahead of the slide it reads (s of its growth) */
const AMP = 1.3, HP_IN = 2.4, HP_PULL = 0.45, CS_GAIN = 1, CS_LEAD = 0.2;
/** the catch's flick: right (s), left (s), the handbrake's tug at the turn (s) */
const CT_R = 0.45, CT_L = 0.3, CT_HB = 0.15;
const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const keysTo = (inp: CarInput, L: boolean, R: boolean, W: boolean, S: boolean, SP: boolean) => {
  inp.steer = (R ? 1 : 0) - (L ? 1 : 0); inp.held = L || R; inp.gas = W ? 1 : 0; inp.brake = S ? 1 : 0; inp.handbrake = SP; inp.keys = true;
};

export class Driver {
  private hist: Seen[] = [];
  /** the sample the driver sees now (0.2 s old) */
  private at = 0;
  private x0 = 0; private y0 = 0; private h0 = 0; private i = 0.3;
  private until = 0; private next = 0; private dir = 0; private lean = 0; private lastT = 0;
  private aim = { x: 0, y: 0 }; private q = { x: 0, y: 0 }; private a3 = { x: 0, y: 0 }; private b3 = { x: 0, y: 0 };
  constructor(readonly move: string) {}

  /** the car as the driver saw it 0.2 s ago, in the frame of where the manoeuvre began */
  private seen(t: number, k: Car) {
    if (!this.hist.length) { this.x0 = k.px; this.y0 = k.py; this.h0 = k.heading; }
    const c = Math.cos(-this.h0), s = Math.sin(-this.h0), dx = k.px - this.x0, dy = k.py - this.y0;
    this.hist.push({ t, h: wrap(k.heading - this.h0), r: k.yawRate, b: k.beta, u: k.forward, x: dx * c - dy * s, y: dx * s + dy * c });
    // (kept back to 0.35 s: what was seen 0.2 s ago, and how it was moving then)
    while (this.hist.length > 1 && this.hist[1].t <= t - 0.35) this.hist.shift();
    let i = this.hist.length - 1;
    while (i > 0 && this.hist[i].t > t - 0.2) i--;
    this.at = i;
    return this.hist[i];
  }
  /** how fast the slide the driver sees was growing (rad/s): over the tenth before what it sees, 0.2 s late too */
  private slideRate() {
    const h = this.hist, n = this.at;
    if (n < 1) return 0;
    let j = n; while (j > 0 && h[n].t - h[j].t < 0.1) j--;
    const dt = h[n].t - h[j].t;
    return dt > 0 ? (h[n].b - h[j].b) / dt : 0;
  }
  /** a key held toward the wheel angle wanted, for as long as the wheel takes to get there (taps, a gap between) */
  private steerTo(t: number, k: Car, want: number, lean = false) {
    // (on a steady line the wheel creeps back between taps; the driver feels it and leans on the key a little more,
    // as long as it does)
    const dt = Math.min(0.05, Math.max(0, t - this.lastT)); this.lastT = t;
    if (lean) {
      this.lean = Math.max(-0.08, Math.min(0.08, this.lean + (want - k.steer) * dt * 4));
      if (Math.sign(this.lean) !== Math.sign(want) && Math.abs(want) > 0.02) this.lean *= 0.9;
    } else this.lean = 0;
    // (held while the wheel is short of it, the driver watching it: a car whose hands slow with speed takes longer
    // to get there, and the key is let go once it has)
    if (this.dir && t < this.until && Math.sign(want + this.lean - k.steer) !== this.dir) { this.until = t; this.next = t + 0.05; }
    if (t >= this.next) {
      const d = want + this.lean - k.steer;
      if (Math.abs(d) > 0.012) { this.dir = Math.sign(d); this.until = t + Math.min(0.6, Math.max(0.035, (3 * Math.abs(d)) / k.spec.rackSpeed)); }
      else { this.dir = 0; this.until = t; }
      this.next = this.until + 0.05;
    }
    return t < this.until ? this.dir : 0;
  }

  /** Each frame: `t` seconds into the manoeuvre, the car, its input to set, the agent's car (the street driver). */
  drive(t: number, k: Car, inp: CarInput, way?: Way) {
    const v = this.seen(t, k);
    const turned = Math.abs(wrap(k.heading - this.h0));
    switch (this.move) {
      case 'slalom': {
        // gates 18 m apart, a metre either side of the line, at 50 km/h; the gas while it is under 50 and nearly
        // straight
        const ax = v.x + 7 + Math.max(0, v.u) * 0.2, ay = AMP * Math.sin((Math.PI * ax) / 18);
        const a = wrap(Math.atan2(ay - v.y, ax - v.x) - v.h), ld = Math.hypot(ay - v.y, ax - v.x);
        const want = Math.atan((2 * k.spec.wheelbase * Math.sin(a)) / ld) - 0.06 * v.r;
        const d = this.steerTo(t, k, want);
        return keysTo(inp, d < 0, d > 0, v.u < 50 / 3.6 && Math.abs(v.r) < 0.35, false, false);
      }
      case 'lift':
        // a steady turn at 55 km/h on a pad (stick and gas held, as steady as a person holds them), the gas let go at 4 s
        if (t < 4) { const e = 55 / 3.6 - k.forward; this.i += e * (1 / 60) * 0.4; inp.gas = Math.max(0, Math.min(1, 0.5 * e + this.i)); } else inp.gas = 0;
        inp.steer = 0.16; inp.held = true; inp.brake = 0; inp.handbrake = false; inp.keys = false;
        return;
      case 'hairpin': {
        // at 40 km/h: the key into the turn, the handbrake pulled as it bites; let go once it swings, the key held in
        // until it points back, then the wheel against the slide it sees (as much as the slide) and the gas, to drive
        // out the way it came
        if (t < 0.2) return keysTo(inp, false, false, false, false, false);
        if (turned < HP_IN && t < 3) return keysTo(inp, false, true, false, false, t > 0.3 && t < 0.3 + HP_PULL);
        const d = this.steerTo(t, k, Math.max(-k.spec.lock, Math.min(k.spec.lock, CS_GAIN * v.b)));
        return keysTo(inp, d < 0, d > 0, true, false, false);
      }
      case 'catch': {
        // at 60 km/h a flick: right, then left as the weight comes over (briefly: held on, a key swings the wheel far
        // past straight), the gas let go and a tug of the handbrake: the
        // rear steps out; the driver turns the wheel against the slide it sees, as far as the slide is, and the gas
        // back on gently once it points straight
        if (t < 0.5) return keysTo(inp, false, false, k.forward < 60 / 3.6, false, false);
        if (t < 0.5 + CT_R) return keysTo(inp, false, true, false, false, false);
        if (t < 0.5 + CT_R + CT_L) return keysTo(inp, true, false, false, false, t > 0.5 + CT_R && t < 0.5 + CT_R + CT_HB);
        // (the wheel turned as far as the slide is, the way it slides: the car pointed where it is going; a driver
        // reads where the slide is going as well as where it is: how fast it grew over the tenth before)
        const d = this.steerTo(t, k, Math.max(-k.spec.lock, Math.min(k.spec.lock, CS_GAIN * (v.b + CS_LEAD * this.slideRate()))));
        return keysTo(inp, d < 0, d > 0, t > 2.5 && Math.abs(v.b) < 0.05 && Math.abs(v.r) < 0.2 && k.forward < 55 / 3.6, false, false);
      }
      case 'street': {
        // the streets: the route ahead, the wheel turned toward a point on it, the speed every bend in the next 60 m
        // allows at 0.45 g (braking at 4 m/s2 to it), the brake key when over it, the gas when under
        const r = way?.route;
        if (!way || !r) return keysTo(inp, false, false, false, false, false);
        const look = 5 + Math.max(0, k.forward) * 0.35;
        r.at(way.progress + look, this.aim, way.idx);
        const a = wrap(Math.atan2(this.aim.y - way.y, this.aim.x - way.x) - k.heading);
        const ld = Math.max(2, Math.hypot(this.aim.x - way.x, this.aim.y - way.y));
        const want = Math.max(-k.spec.lock, Math.min(k.spec.lock, Math.atan((2 * k.spec.wheelbase * Math.sin(a)) / ld) - 0.05 * v.r));
        const d = this.steerTo(t, k, want, true);
        let vt = 50 / 3.6;
        for (let s = 2; s < 60; s += 2) {
          r.at(way.progress + s - 3, this.a3, way.idx); r.at(way.progress + s, this.q, way.idx); r.at(way.progress + s + 3, this.b3, way.idx);
          const area = Math.abs((this.q.x - this.a3.x) * (this.b3.y - this.a3.y) - (this.q.y - this.a3.y) * (this.b3.x - this.a3.x));
          if (area < 1e-4) continue;
          const R = (Math.hypot(this.q.x - this.a3.x, this.q.y - this.a3.y) * Math.hypot(this.b3.x - this.q.x, this.b3.y - this.q.y) * Math.hypot(this.a3.x - this.b3.x, this.a3.y - this.b3.y)) / (2 * area);
          vt = Math.min(vt, Math.sqrt(0.45 * 9.81 * R + 2 * 4 * Math.max(0, s - 6)));
        }
        if (way.leadGap < 60) { const room = Math.max(0, way.leadGap - 5); vt = Math.min(vt, Math.sqrt(Math.max(0, way.leadV) ** 2 + 2 * 3 * room)); }
        // (and the road's rules, as a careful driver keeps them: a red light or a stop, a car across the way ahead)
        if (way.stopDist < 80) vt = Math.min(vt, Math.sqrt(2 * 3 * Math.max(0, way.stopDist - 2)));
        if (way.corrGap < 40) vt = Math.min(vt, Math.sqrt(Math.max(0, k.forward - way.corrClose) ** 2 + 2 * 3 * Math.max(0, way.corrGap - 5)));
        return keysTo(inp, d < 0, d > 0, v.u < vt - 0.4 && Math.abs(k.steer) < 0.3, v.u > vt + 0.8, false);
      }
    }
    keysTo(inp, false, false, false, false, false);
  }
}
