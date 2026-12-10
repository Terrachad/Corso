// A frame rate that holds: the cost of a frame kept inside a budget, and (opt-in, ?pace=16) frames drawn on a fixed
// beat of the display. The beat is off by default: the owner wants no cap on the frame rate (2026-12-10).
//
// The pacer. The display's refresh is read from the browser's own frame callbacks (they come on its vertical blank:
// 6.06 ms apart on the 165 Hz desktop). A frame is drawn on every n-th of them, n the fewest blanks that hold the
// frame's budget, so the picture moves on an even beat (18.18 ms on that display, three blanks, for a 16 ms budget)
// instead of 6, 12 or 18 ms as each frame happens to land. The callbacks in between draw nothing and cost nothing.
//
// The governor. What a frame costs is read each frame: the page's own time for it, and whether it missed its beat.
// When the cost stays over the beat's budget, it gives something up; when it stays well under, it takes it back:
//   - the scene's level of detail (a bias on the distances at which trees, cars and props go lighter or out), when
//     the page is over its budget: most of a frame here is the page sending draws;
//   - the resolution (a scale on the drawing buffer), when the page is well inside its budget and frames still
//     miss the beat: then the graphics card is the slower.
// (The timer queries are logged, not used to decide: they measure the card's work, which scales with the resolution
// from above (14.8 to 11.8 ms at 1,200 m from full to 0.8), but while the page is the slower they also count the
// card waiting for its calls, and alone they cannot say which side holds the frame back.)
// It never changes anything a shader program depends on: the old step-down turned the occlusion pass to half
// resolution and off, and each step had the browser build three programs in the frame (482 ms, a second after the
// page was ready). Steps wait for the cost to stay over (or under) for a while, and a step down waits less than a
// step up, so it does not hunt.

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

export class FramePacer {
  /** the display's refresh (ms between vertical blanks), as measured; 0 until measured */
  vblank = 0;
  /** the beat a frame is drawn on (ms): a whole number of blanks */
  interval = 0;
  /** blanks a beat */
  blanks = 1;
  private lastCb = 0;
  private lastDrawn = -1e9;
  /** frames skipped and drawn, for the read-outs */
  stats = { skipped: 0, drawn: 0 };

  /** `budgetMs`: what one frame may take; the beat is the fewest blanks that hold it. 0: every blank (no pacing) */
  constructor(public budgetMs: number) {}

  /** every frame callback, first thing: true when this one draws nothing (it falls between two beats) */
  skip(now: number): boolean {
    if (this.lastCb) this.measure(now - this.lastCb);
    this.lastCb = now;
    // (no beat: every callback draws, and is counted, so the frame-gap recorders read the same either way)
    if (!this.interval || !this.budgetMs) { this.lastDrawn = now; this.stats.drawn++; return false; }
    // (half a blank of slack: the callbacks' times are the blanks', give or take the browser's own jitter)
    if (now - this.lastDrawn < this.interval - this.vblank * 0.5) { this.stats.skipped++; return true; }
    // (a frame that ran late starts the beat again from here rather than hurrying to catch up)
    this.lastDrawn = now;
    this.stats.drawn++;
    return false;
  }

  /**
   * The refresh, from the gaps between callbacks. A callback comes on a blank, so every gap is a whole number of
   * blanks give or take a fraction of a millisecond; while the page is busy most are two or three, and a single one
   * comes as soon as a frame is cheap (between two beats every callback is). So: the smallest gaps seen (the middle
   * of the seven smallest, so one early or late callback cannot set it), then the middle of the recent gaps near
   * them (the jitter pulls the smallest below the true blank), drawn to the nearest common refresh within 4 %. It
   * moves down at once and up only when the last 240 gaps have none under one and a half times it (a window dragged
   * to a slower display).
   */
  private measure(d: number) {
    if (!(d > 2 && d < 60)) return;
    const r = this.recent;
    r.push(d);
    if (r.length > 240) r.shift();
    const b = this.best;
    let changed = false;
    if (b.length < 7 || d < b[b.length - 1]) { b.push(d); b.sort((x, y) => x - y); if (b.length > 7) b.pop(); changed = true; }
    if (b.length < 7) return;
    // (taken again when the smallest gaps change, and every 60 callbacks)
    if (!changed && this.vblank && ++this.seen % 60) return;
    if (this.vblank && r.length === 240 && !r.some((x) => x < this.vblank * 1.5)) {
      // (no single blank in 240 gaps: the display is slower than it was; the smallest gaps start again from these)
      this.best = r.slice().sort((x, y) => x - y).slice(0, 7);
    }
    // (the smallest gaps lie below the blank by the jitter: the middle of the recent gaps near them is the blank itself)
    let v = this.best[3];
    const near = r.filter((x) => x > v * 0.85 && x < v * 1.3).sort((x, y) => x - y);
    if (near.length >= 15) v = near[near.length >> 1];
    for (const hz of REFRESH) { const t = 1000 / hz; if (Math.abs(v - t) / t < 0.04) { v = t; break; } }
    if (this.vblank && Math.abs(v - this.vblank) / this.vblank < 0.02) return;
    this.vblank = v;
    this.blanks = this.budgetMs ? Math.max(1, Math.ceil((this.budgetMs - 0.5) / v)) : 1;
    this.interval = v * this.blanks;
  }
  private best: number[] = [];
  private recent: number[] = [];
  private seen = 0;
}

/** common display refreshes (Hz) */
const REFRESH = [240, 165, 144, 120, 100, 90, 75, 60, 50, 30];

export interface GovernorKnobs {
  /** the scene's level of detail: 1 as designed, less draws lighter copies nearer */
  lod(bias: number): void;
  /** the drawing buffer's scale: 1 full, less fewer pixels */
  resolution(scale: number): void;
}

const LOD_STEPS = [1, 0.85, 0.7, 0.55];
const RES_STEPS = [1, 0.9, 0.8];

export class FrameGovernor {
  /** held at full detail and full resolution (stills, proofs, pinned measurements) */
  held = false;
  private lodAt = 0;
  private resAt = 0;
  private cpuAvg = 0; private missAvg = 0; private gpuAvg = 0;
  private overFor = 0; private underFor = 0;
  private lastStep = -1e9;
  /** a step down is checked two seconds on: one that did not help is taken back, and that knob rests */
  private check: { at: number; cpu: number; miss: number; knob: 'lod' | 'res' } | null = null;
  private restUntil = { lod: 0, res: 0 };
  /** what it did, for the read-outs and the traces */
  readonly log: { at: number; why: string; lod: number; res: number; cpu: number; miss: number; gpu: number }[] = [];

  /** `beat`: the interval frames are drawn on (ms) */
  constructor(private knobs: GovernorKnobs, private beat: () => number) {}

  get lodBias() { return LOD_STEPS[this.lodAt]; }
  get resolution() { return RES_STEPS[this.resAt]; }

  /** puts everything back to full and holds it there (`on`), or lets the governor work again */
  hold(on: boolean) {
    this.held = on;
    if (on && (this.lodAt || this.resAt)) { this.lodAt = 0; this.resAt = 0; this.apply(); }
    this.overFor = this.underFor = 0;
    this.check = null;
  }

  /**
   * One drawn frame: `cpuMs` the page's whole time for it, `dtMs` the time since the frame before was drawn, `gpuMs`
   * the timer queries' reading (logged only: see the head of this file).
   *
   * Two loads, two knobs. The page over the beat's budget: fewer and lighter copies. The page well inside it and
   * frames still missing the beat: the graphics card, so a smaller buffer. Each step is checked two seconds on.
   */
  frame(cpuMs: number, dtMs: number, gpuMs = 0) {
    const T = this.beat();
    if (this.held || !(dtMs > 0) || dtMs > 250 || !(T > 0)) return;
    const B = T - 0.6, dt = dtMs / 1000;
    // (a single long frame is a hitch, not a load: each reading is clipped before it is averaged)
    const k = 1 - Math.exp(-dt / 0.5);
    this.cpuAvg += (Math.min(cpuMs, 2 * B) - this.cpuAvg) * k;
    this.missAvg += ((dtMs > T * 1.4 ? 1 : 0) - this.missAvg) * k;
    this.gpuAvg += (gpuMs - this.gpuAvg) * k;
    const cpuOver = this.cpuAvg > B, gpuOver = !cpuOver && this.cpuAvg < B * 0.8 && this.missAvg > 0.15;
    if (cpuOver || gpuOver) { this.overFor += dt; this.underFor = 0; }
    else if (this.cpuAvg < B * 0.7 && this.missAvg < 0.03) { this.underFor += dt; this.overFor = 0; }
    else { this.overFor = 0; this.underFor = 0; }
    const now = performance.now();
    if (this.check && now - this.check.at > 2000) {
      const c = this.check;
      this.check = null;
      const helped = c.knob === 'lod' ? this.cpuAvg < c.cpu * 0.93 : this.missAvg < c.miss * 0.6;
      if (!helped) {
        // (it bought nothing: the frame is bound by something this knob does not touch)
        if (c.knob === 'lod' && this.lodAt) this.lodAt--; else if (c.knob === 'res' && this.resAt) this.resAt--;
        this.restUntil[c.knob] = now + 30000;
        this.step(now, 'undone');
        return;
      }
    }
    if (this.overFor > 1.2 && now - this.lastStep > 1000 && !this.check) {
      let knob: 'lod' | 'res';
      if (cpuOver && this.lodAt < LOD_STEPS.length - 1 && now > this.restUntil.lod) { this.lodAt++; knob = 'lod'; }
      else if (gpuOver && this.resAt < RES_STEPS.length - 1 && now > this.restUntil.res) { this.resAt++; knob = 'res'; }
      else return;
      this.check = { at: now, cpu: this.cpuAvg, miss: this.missAvg, knob };
      this.step(now, knob);
    } else if (this.underFor > 4 && now - this.lastStep > 4000 && (this.lodAt || this.resAt)) {
      // (back the other way: the resolution first, which is the most seen)
      if (this.resAt) this.resAt--; else this.lodAt--;
      this.check = null;
      this.step(now, 'up');
    }
  }

  private step(now: number, why: string) {
    this.lastStep = now;
    this.overFor = this.underFor = 0;
    this.apply();
    const r = (v: number) => Math.round(v * 100) / 100;
    this.log.push({ at: Math.round(now), why, lod: this.lodBias, res: this.resolution, cpu: r(this.cpuAvg), miss: r(this.missAvg), gpu: r(this.gpuAvg) });
    if (this.log.length > 200) this.log.shift();
  }

  private apply() {
    this.knobs.lod(this.lodBias);
    this.knobs.resolution(this.resolution);
  }
}

/**
 * ?pace=<ms>: what a frame may take, from which the beat is chosen. Off by default (the owner, 2026-12-10: no cap on
 * the frame rate): every blank draws, and the governor keeps a frame's cost under 16.7 ms. ?pace=16 brings the beat
 * back: 18.18 ms on a 165 Hz display (three blanks), 16.67 at 60 and 120 Hz, 20.8 at 144 Hz. ?govern=0: no governor
 */
export const PACE_MS = params.has('pace') ? Number(params.get('pace')) || 0 : 0;
export const GOVERN = params.get('govern') !== '0';
