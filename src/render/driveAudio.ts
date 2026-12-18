// The car you drive, heard: an engine made from its revs and load (the firing note of a four, its harmonics and the
// intake's roar through a filter that opens with the throttle; the limiter's stutter, a gear change's dip), the tyres'
// squeal from their slip, the road's rumble and the wind with speed, a thump for a bump; what it meets (src/sim/
// handling.ts DriveEvents): a hit's crunch of panels (and glass on a hard one, a ring off a post), a tyre's knock on a
// kerb's edge, the grind of metal scraping along a wall or on the road; and under it all the city's own murmur. All of
// it made with WebAudio from the simulation (src/sim/carPhysics.ts), nothing recorded. Loaded on entering Drive; it
// starts on the first key or the pad (a page may only sound once it has been touched).
import type { Car } from '../sim/carPhysics';
import type { DriveEvents } from '../sim/handling';

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class DriveAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private eng!: { o1: OscillatorNode; o2: OscillatorNode; o3: OscillatorNode; g1: GainNode; g2: GainNode; g3: GainNode; lp: BiquadFilterNode; gain: GainNode; roar: BiquadFilterNode; roarG: GainNode };
  private tyre!: { bp: BiquadFilterNode; bp2: BiquadFilterNode; gain: GainNode };
  private road!: GainNode; private wind!: GainNode; private windBp!: BiquadFilterNode;
  private thump!: { lp: BiquadFilterNode; gain: GainNode };
  /** one-shots made once: a crunch of panels, glass, a knock; the scrape's grind and the city's murmur, running */
  private bufs!: { crunch: AudioBuffer; glass: AudioBuffer; knock: AudioBuffer };
  private grind!: { bp: BiquadFilterNode; bp2: BiquadFilterNode; gain: GainNode; am: GainNode };
  private city!: GainNode;
  private lastHitT = 0; private lastKerbT = 0;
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
    // ---- what the car meets
    const sr = ctx.sampleRate;
    const make = (secs: number, f: (t: number) => number) => { const b = ctx.createBuffer(1, Math.round(sr * secs), sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = f(i / sr); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); if (m > 0) for (let i = 0; i < d.length; i++) d[i] /= m; return b; };
    const rnd = () => Math.random() * 2 - 1;
    // panels crumpling: a body of noise dying over a fifth of a second, and a crackle of buckling sheet through it
    const clicks = Array.from({ length: 46 }, () => ({ t: Math.random() ** 1.6 * 0.32, a: 0.3 + Math.random() * 0.7, d: 0.002 + Math.random() * 0.01 }));
    const crunch = make(0.55, (t) => {
      let v = rnd() * Math.exp(-t / 0.09) * 0.9 + Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t / 0.07) * 1.2;
      for (const c of clicks) if (t >= c.t && t < c.t + c.d * 6) v += rnd() * c.a * Math.exp(-(t - c.t) / c.d);
      return v;
    });
    // glass: bright short pings scattered over a third of a second
    const pings = Array.from({ length: 22 }, () => ({ t: Math.random() ** 1.3 * 0.4, f: 2600 + Math.random() * 5200, a: 0.2 + Math.random() * 0.8 }));
    const glass = make(0.6, (t) => { let v = 0; for (const p of pings) if (t >= p.t) v += Math.sin(2 * Math.PI * p.f * (t - p.t)) * p.a * Math.exp(-(t - p.t) / 0.025); return v + rnd() * 0.15 * Math.exp(-t / 0.05); });
    // a tyre's knock on stone: a low thud and the rubber's slap
    const knock = make(0.25, (t) => Math.sin(2 * Math.PI * (48 + 40 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.06) + rnd() * Math.exp(-t / 0.012) * 0.5);
    this.bufs = { crunch, glass, knock };
    // the grind: noise through two bands, its loudness shaken by a rough tremble (metal chattering along stone)
    const gb = ctx.createBiquadFilter(); gb.type = 'bandpass'; gb.Q.value = 1.6; gb.frequency.value = 1700;
    const gb2 = ctx.createBiquadFilter(); gb2.type = 'bandpass'; gb2.Q.value = 3; gb2.frequency.value = 3900;
    const am = ctx.createGain(); am.gain.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 31;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.4; lfo.connect(lfoG).connect(am.gain); lfo.start();
    const gg = ctx.createGain(); gg.gain.value = 0;
    const gn = src(); gn.connect(gb).connect(am); gn.connect(gb2).connect(am); am.connect(gg).connect(master);
    this.grind = { bp: gb, bp2: gb2, gain: gg, am };
    // the city: a far-off murmur of traffic (deep, slow-moving noise) and the air of the street
    const cl = ctx.createBiquadFilter(); cl.type = 'lowpass'; cl.frequency.value = 320; cl.Q.value = 0.4;
    const ch = ctx.createBiquadFilter(); ch.type = 'bandpass'; ch.frequency.value = 2400; ch.Q.value = 0.5;
    const cg = ctx.createGain(); cg.gain.value = 0.07;
    const chg = ctx.createGain(); chg.gain.value = 0.012;
    const swell = ctx.createOscillator(); swell.frequency.value = 0.07;
    const swellG = ctx.createGain(); swellG.gain.value = 0.025; swell.connect(swellG).connect(cg.gain); swell.start();
    src().connect(cl).connect(cg).connect(master);
    src().connect(ch).connect(chg).connect(master);
    this.city = cg;
  }

  /** a one-shot through a filter: `rate` plays it higher (smaller, harder) or lower */
  private shot(buf: AudioBuffer, gain: number, rate: number, lowpass: number) {
    const ctx = this.ctx!, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; s.playbackRate.value = rate;
    f.type = 'lowpass'; f.frequency.value = lowpass;
    g.gain.value = gain;
    s.connect(f).connect(g).connect(this.master);
    s.start();
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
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

  /** Each frame in Drive: the car as it is, the strongest hit (m/s) and jolt this frame, and what it met. */
  update(car: Car, hit: number, jolt: number, met?: DriveEvents) {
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
    // a bump (the hits have sounds of their own below)
    const bang = Math.min(1, (met ? 0 : hit * 0.18) + jolt * 0.8);
    if (bang > 0.05) {
      this.thump.gain.gain.cancelScheduledValues(t);
      this.thump.gain.gain.setValueAtTime(Math.min(0.9, bang), t);
      this.thump.gain.gain.setTargetAtTime(0, t + 0.02, 0.06);
    }
    if (!met) return;
    // a hit: the crunch louder and lower the harder it is; glass on a hard one; a post rings
    if (met.impact > 0.8 && t - this.lastHitT > 0.08) {
      this.lastHitT = t;
      const v = met.impact, k = met.impactKind;
      const loud = Math.min(1, 0.12 + v / 12), soft = k === 'ground' || k === 'sill';
      this.shot(this.bufs.crunch, loud * (soft ? 0.5 : 1), (soft ? 0.7 : 1) * (1.15 - Math.min(0.45, v / 30)) * (0.95 + Math.random() * 0.1), 900 + v * 260);
      if (v > 7 && !soft) this.shot(this.bufs.glass, Math.min(0.5, (v - 7) / 14), 0.9 + Math.random() * 0.2, 12000);
      if (k === 'post') this.shot(this.bufs.glass, Math.min(0.35, v / 25), 0.32, 3000);
    }
    // a bin, a bollard or a sign knocked over: a plastic bin's hollow crunch, a cast-iron bollard's clank, a sign
    // pole's ring (src/sim/drivePosts.ts POST_KINDS: 6 bollard, 8 bin, 9 sign)
    const kn = met.knocks;
    for (let i = 0; i + 7 < kn.length; i += 8) {
      const v = kn[i + 6], kind = kn[i + 7], loud = Math.min(1, 0.25 + v / 20);
      if (kind === 8) { this.shot(this.bufs.crunch, loud * 0.55, 1.7 + Math.random() * 0.2, 2600); this.shot(this.bufs.knock, loud * 0.5, 1.4, 1800); }
      else if (kind === 6) { this.shot(this.bufs.knock, loud * 0.8, 0.85, 1500); this.shot(this.bufs.glass, loud * 0.35, 0.22 + Math.random() * 0.04, 2400); }
      else { this.shot(this.bufs.glass, loud * 0.4, 0.45 + Math.random() * 0.1, 5000); this.shot(this.bufs.knock, loud * 0.35, 1.6, 2000); }
    }
    // a tyre on a kerb's edge
    if (met.kerb > 0.6 && t - this.lastKerbT > 0.09) {
      this.lastKerbT = t;
      this.shot(this.bufs.knock, Math.min(0.8, 0.15 + met.kerb / 8), 0.9 + Math.min(0.4, met.kerb / 20), 1400);
    }
    // the grind of a scrape: its loudness from how hard and how fast, its pitch from how fast; on the road (the body
    // down) lower
    const sc = met.scrape > 0.6 ? Math.min(1, Math.sqrt(met.scrape * met.scrapeForce) / 260) : 0;
    const low = met.scrapeKind === 'ground' || met.scrapeKind === 'sill';
    this.grind.gain.gain.setTargetAtTime(sc * 0.5, t, sc > 0 ? 0.02 : 0.08);
    this.grind.bp.frequency.setTargetAtTime((low ? 600 : 1300) + Math.min(20, met.scrape) * (low ? 25 : 60), t, 0.05);
    this.grind.bp2.frequency.setTargetAtTime((low ? 1500 : 3400) + Math.min(20, met.scrape) * 80, t, 0.05);
    // the city's murmur, a little under the car's own noise as it speeds up
    this.city.gain.setTargetAtTime(0.07 * (1 - 0.5 * Math.min(1, sp / 25)), t, 0.5);
  }
}
