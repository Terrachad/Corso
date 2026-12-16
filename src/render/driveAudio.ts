// The car you drive, heard: an engine made from its revs and load (the firing note of a four, its harmonics and the
// intake's roar through a filter that opens with the throttle; the limiter's stutter, a gear change's dip), the tyres'
// squeal from their slip, the road's rumble and the wind with speed, a thump for a kerb or a hit. All of it made with
// WebAudio from the simulation (src/sim/carPhysics.ts), nothing recorded. Loaded on entering Drive; it starts on the
// first key or the pad (a page may only sound once it has been touched).
import type { Car } from '../sim/carPhysics';

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class DriveAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private eng!: { o1: OscillatorNode; o2: OscillatorNode; o3: OscillatorNode; g1: GainNode; g2: GainNode; g3: GainNode; lp: BiquadFilterNode; gain: GainNode; roar: BiquadFilterNode; roarG: GainNode };
  private tyre!: { bp: BiquadFilterNode; bp2: BiquadFilterNode; gain: GainNode };
  private road!: GainNode; private wind!: GainNode; private windBp!: BiquadFilterNode;
  private thump!: { lp: BiquadFilterNode; gain: GainNode };
  /** a recording's tap: everything the car makes (src/main.ts drivePlay can record it with the picture) */
  stream: MediaStream | null = null;
  private _muted = false;
  private gearWas = 0; private dip = 0; private lastT = 0; private wobble = 0;

  get muted() { return this._muted; }
  set muted(v: boolean) {
    this._muted = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }
  /** whether it sounds (an AudioContext running) */
  get running() { return this.ctx?.state === 'running'; }

  /** Starts the sound (call it from a key or button handler: the page's first touch unlocks it). */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const master = (this.master = ctx.createGain());
    master.gain.value = this._muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.15;
    master.connect(comp).connect(ctx.destination);
    const tap = ctx.createMediaStreamDestination();
    comp.connect(tap);
    this.stream = tap.stream;
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 8192;
    comp.connect(this.analyser);
    // white noise, looped, for the roar, the tyres, the road and the wind
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = () => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.loopStart = Math.random(); s.start(); return s; };
    // the engine: the firing note (sawtooth), the crank's half (square, the rumble) and the second harmonic, through a
    // low-pass that opens with revs and load, a little drive for grit
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o3 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square'; o3.type = 'sine';
    const g1 = ctx.createGain(), g2 = ctx.createGain(), g3 = ctx.createGain();
    g1.gain.value = 0.32; g2.gain.value = 0.22; g3.gain.value = 0.18;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(2.2 * x); }
    shaper.curve = curve;
    const gain = ctx.createGain(); gain.gain.value = 0;
    o1.connect(g1).connect(lp); o2.connect(g2).connect(lp); o3.connect(g3).connect(lp);
    lp.connect(shaper).connect(gain).connect(master);
    const roar = ctx.createBiquadFilter(); roar.type = 'bandpass'; roar.Q.value = 1.4;
    const roarG = ctx.createGain(); roarG.gain.value = 0;
    src().connect(roar).connect(roarG).connect(master);
    for (const o of [o1, o2, o3]) o.start();
    this.eng = { o1, o2, o3, g1, g2, g3, lp, gain, roar, roarG };
    // the tyres: noise through two narrow bands
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 9; bp.frequency.value = 1150;
    const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.Q.value = 12; bp2.frequency.value = 2350;
    const tg = ctx.createGain(); tg.gain.value = 0;
    const tn = src(); tn.connect(bp).connect(tg); tn.connect(bp2).connect(tg); tg.connect(master);
    this.tyre = { bp, bp2, gain: tg };
    // the road (a low rumble) and the wind (a soft hiss)
    const rl = ctx.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 220;
    this.road = ctx.createGain(); this.road.gain.value = 0;
    src().connect(rl).connect(this.road).connect(master);
    this.windBp = ctx.createBiquadFilter(); this.windBp.type = 'bandpass'; this.windBp.Q.value = 0.6; this.windBp.frequency.value = 700;
    this.wind = ctx.createGain(); this.wind.gain.value = 0;
    src().connect(this.windBp).connect(this.wind).connect(master);
    // a thump: low noise, gated
    const tl = ctx.createBiquadFilter(); tl.type = 'lowpass'; tl.frequency.value = 140;
    const thg = ctx.createGain(); thg.gain.value = 0;
    src().connect(tl).connect(thg).connect(master);
    this.thump = { lp: tl, gain: thg };
  }

  stop() { if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend(); }

  private analyser: AnalyserNode | null = null;
  /** (checks) the strongest frequency under 600 Hz now (Hz), the loudest sample (1 is full scale) and the level (rms) */
  listen() {
    const a = this.analyser, ctx = this.ctx;
    if (!a || !ctx) return null;
    const f = new Float32Array(a.frequencyBinCount), w = new Float32Array(a.fftSize);
    a.getFloatFrequencyData(f); a.getFloatTimeDomainData(w);
    let best = -Infinity, at = 0;
    const hz = ctx.sampleRate / a.fftSize;
    for (let i = 2; i * hz < 600; i++) if (f[i] > best) { best = f[i]; at = i * hz; }
    let peak = 0, sum = 0;
    for (const v of w) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    return { hz: Math.round(at), peak: Math.round(peak * 1000) / 1000, rms: Math.round(Math.sqrt(sum / w.length) * 1000) / 1000, state: ctx.state };
  }

  /** Each frame in Drive: the car as it is, the strongest hit (m/s) and jolt this frame. */
  update(car: Car, hit: number, jolt: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime, dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const tc = 0.03;
    // the engine: a four fires twice a revolution
    const rpm = car.rpm, f = (rpm / 60) * 2;
    // (a gear change: the note drops as the revs do, and the throttle's cut dips it)
    if (car.gear !== this.gearWas) { this.dip = 1; this.gearWas = car.gear; }
    this.dip = Math.max(0, this.dip - dt * 5);
    this.wobble += dt * 15;
    const load = car.load, cut = car.limiting ? 0.35 + 0.65 * (Math.sin(this.wobble * Math.PI * 2) > 0 ? 1 : 0) : 1;
    const e = this.eng;
    e.o1.frequency.setTargetAtTime(f, t, tc); e.o2.frequency.setTargetAtTime(f * 0.5 * 1.004, t, tc); e.o3.frequency.setTargetAtTime(f * 2, t, tc);
    e.lp.frequency.setTargetAtTime(380 + rpm * 0.22 + load * 1700, t, tc);
    const vol = (0.16 + 0.3 * load + 0.08 * smooth(900, 6500, rpm)) * cut * (1 - 0.55 * this.dip);
    e.gain.gain.setTargetAtTime(vol, t, tc);
    e.roar.frequency.setTargetAtTime(f * 2.6, t, tc);
    e.roarG.gain.setTargetAtTime((0.02 + 0.22 * load * smooth(1500, 6500, rpm)) * cut, t, tc);
    // the tyres: the slip past the grip's peak, on a loaded tyre, moving
    let sq = 0, pitch = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      const v = Math.hypot(w.vx, w.vy);
      const s = smooth(0.85, 2.2, w.slip) * Math.min(1, w.load / 2500) * smooth(1, 5, v + Math.abs(w.w * w.r - w.vx));
      if (s > sq) { sq = s; pitch = w.slip; }
    }
    this.tyre.gain.gain.setTargetAtTime(sq * 0.22, t, 0.04);
    this.tyre.bp.frequency.setTargetAtTime(1050 + Math.min(4, pitch) * 70, t, 0.05);
    // the road and the wind with speed
    const sp = Math.abs(car.forward);
    this.road.gain.setTargetAtTime(Math.min(0.28, sp * 0.012), t, 0.1);
    this.wind.gain.setTargetAtTime(Math.min(0.22, sp * sp * 0.00018), t, 0.15);
    this.windBp.frequency.setTargetAtTime(500 + sp * 18, t, 0.2);
    // a kerb or a hit
    const bang = Math.min(1, hit * 0.18 + jolt * 0.8);
    if (bang > 0.05) {
      this.thump.gain.gain.cancelScheduledValues(t);
      this.thump.gain.gain.setValueAtTime(Math.min(0.9, bang), t);
      this.thump.gain.gain.setTargetAtTime(0, t + 0.02, 0.06);
    }
  }
}
