// The interface's sound cues, made as they play (no files): the wheel changing hands, an arrival, an incident,
// a choice. Quiet, short and warm; each one says something the screen also says. Silent until the page has been
// touched (a browser lets a page play only after that) and whenever sound is off.

/** the cues' level against the car's own sound */
const LEVEL = 0.16;

type Cue = 'take' | 'give' | 'arrived' | 'incident' | 'choose';

export class Cues {
  muted = false;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private touched = false;

  constructor() {
    const wake = () => { this.touched = true; };
    window.addEventListener('pointerdown', wake, { once: true, capture: true });
    window.addEventListener('keydown', wake, { once: true, capture: true });
  }

  private audio() {
    if (!this.touched || this.muted) return null;
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return null; }
      this.out = this.ctx.createGain();
      this.out.gain.value = LEVEL;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** a soft struck tone: a sine and its octave, quick in, a long fall */
  private tone(at: number, hz: number, len: number, level = 1, type: OscillatorType = 'sine') {
    const ctx = this.ctx!, g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    g.connect(this.out!);
    for (const [mul, l] of [[1, 1], [2, 0.18]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz * mul;
      const og = ctx.createGain();
      og.gain.value = l;
      o.connect(og).connect(g);
      o.start(at);
      o.stop(at + len + 0.05);
    }
  }

  play(cue: Cue) {
    const ctx = this.audio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    // (the wheel: a fourth up when it comes to you, down when it goes back to the network)
    if (cue === 'take') { this.tone(t, 392, 0.32, 0.8); this.tone(t + 0.09, 523.25, 0.5, 0.8); }
    else if (cue === 'give') { this.tone(t, 523.25, 0.32, 0.8); this.tone(t + 0.09, 392, 0.5, 0.8); }
    else if (cue === 'arrived') { this.tone(t, 523.25, 0.6, 0.6); this.tone(t + 0.11, 659.25, 0.6, 0.55); this.tone(t + 0.22, 783.99, 0.9, 0.5); }
    else if (cue === 'incident') { this.tone(t, 98, 0.35, 1.2, 'triangle'); this.tone(t + 0.05, 92.5, 0.45, 0.8, 'triangle'); }
    else this.tone(t, 1567.98 * (0.96 + Math.random() * 0.08), 0.06, 0.35);
  }
}
