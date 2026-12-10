// A frame rate that holds: frames drawn on a fixed beat of the display, and the cost of a frame kept inside it.
//
// The pacer. The display's refresh is read from the browser's own frame callbacks (they come on its vertical blank:
// 6.06 ms apart on the 165 Hz desktop). A frame is drawn on every n-th of them, n the fewest blanks that hold the
// frame's budget, so the picture moves on an even beat (12.12 ms on that display) instead of 6, 12 or 18 ms as each
// frame happens to land. The callbacks in between draw nothing and cost nothing.
//
// The governor. What a frame costs is read each frame: the graphics card's time from the timer queries (which also
// counts the time it waited for the page's draw calls) and the page's own time for the frame. When the larger of the
// two stays over the beat's budget, it gives something up; when it stays well under, it takes it back:
//   - the scene's level of detail first (a bias on the distances at which trees, cars and props go lighter or
//     out), when the page is the slower: from above most of a frame is the page sending draws;
//   - then the resolution (a scale on the drawing buffer, down to `floor`), when the graphics card is the slower.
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
  private deltas: number[] = [];
  private seen = 0;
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
    if (!this.interval || !this.budgetMs) { this.lastDrawn = now; return false; }
    // (half a blank of slack: the callbacks' times are the blanks', give or take the browser's own jitter)
    if (now - this.lastDrawn < this.interval - this.vblank * 0.5) { this.stats.skipped++; return true; }
    // (a frame that ran late starts the beat again from here rather than hurrying to catch up)
    this.lastDrawn = now;
    this.stats.drawn++;
    return false;
  }

  /** the refresh: the median of the shortest third of the last 240 callback gaps (long gaps are frames that ran over) */
  private measure(d: number) {
    if (!(d > 2 && d < 60)) return;
    this.deltas.push(d);
    if (this.deltas.length > 240) this.deltas.shift();
    // (taken again every 30 gaps)
    if (this.deltas.length < 30 || (++this.seen % 30 && this.vblank)) return;
    const s = this.deltas.slice().sort((a, b) => a - b), low = s.slice(0, Math.max(5, Math.floor(s.length / 3)));
    const v = low[Math.floor(low.length / 2)];
    // (the beat is set once the refresh is known, and moves only if the display does: a window dragged to another)
    if (!this.vblank || Math.abs(v - this.vblank) / this.vblank > 0.15) {
      this.vblank = v;
      this.blanks = this.budgetMs ? Math.max(1, Math.ceil((this.budgetMs - 0.5) / v)) : 1;
      this.interval = v * this.blanks;
    }
  }
}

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
  private gpuAvg = 0; private cpuAvg = 0; private drawAvg = 0;
  private overFor = 0; private underFor = 0;
  private lastStep = -1e9;
  /** what it did, for the read-outs and the traces */
  readonly log: { at: number; lod: number; res: number; gpu: number; cpu: number }[] = [];

  constructor(private knobs: GovernorKnobs, private budget: () => number) {}

  get lodBias() { return LOD_STEPS[this.lodAt]; }
  get resolution() { return RES_STEPS[this.resAt]; }

  /** puts everything back to full and holds it there (`on`), or lets the governor work again */
  hold(on: boolean) {
    this.held = on;
    if (on && (this.lodAt || this.resAt)) { this.lodAt = 0; this.resAt = 0; this.apply(); }
    this.overFor = this.underFor = 0;
  }

  /**
   * One drawn frame: `gpuMs` the graphics card's time (timer queries, smoothed by the caller or not), `cpuMs` the
   * page's whole time for the frame, `drawMs` the part of it spent sending the draws, `dt` seconds since the last.
   */
  frame(gpuMs: number, cpuMs: number, drawMs: number, dt: number) {
    if (this.held || !(dt > 0) || dt > 0.25) return;
    const B = this.budget();
    if (!(B > 0)) return;
    // (a single long frame is a hitch, not a load: each reading is clipped at twice the budget before it is averaged)
    const k = 1 - Math.exp(-dt / 0.35);
    this.gpuAvg += (Math.min(gpuMs, 2 * B) - this.gpuAvg) * k;
    this.cpuAvg += (Math.min(cpuMs, 2 * B) - this.cpuAvg) * k;
    this.drawAvg += (Math.min(drawMs, 2 * B) - this.drawAvg) * k;
    const cost = Math.max(this.gpuAvg, this.cpuAvg);
    if (cost > B) { this.overFor += dt; this.underFor = 0; }
    else if (cost < B * 0.72) { this.underFor += dt; this.overFor = 0; }
    else { this.overFor = 0; this.underFor = 0; }
    const now = performance.now();
    if (this.overFor > 0.6 && now - this.lastStep > 1000) {
      // (the graphics card is the slower when it takes clearly longer than the page takes to send it the draws)
      const gpuBound = this.gpuAvg > this.drawAvg + 2 && this.gpuAvg >= this.cpuAvg;
      if (gpuBound && this.resAt < RES_STEPS.length - 1) this.resAt++;
      else if (this.lodAt < LOD_STEPS.length - 1) this.lodAt++;
      else if (this.resAt < RES_STEPS.length - 1) this.resAt++;
      else return;
      this.step(now);
    } else if (this.underFor > 3 && now - this.lastStep > 3000 && (this.lodAt || this.resAt)) {
      // (back the other way: the resolution first, which is the most seen)
      if (this.resAt) this.resAt--; else this.lodAt--;
      this.step(now);
    }
  }

  private step(now: number) {
    this.lastStep = now;
    this.overFor = this.underFor = 0;
    this.apply();
    this.log.push({ at: Math.round(now), lod: this.lodBias, res: this.resolution, gpu: Math.round(this.gpuAvg * 10) / 10, cpu: Math.round(this.cpuAvg * 10) / 10 });
    if (this.log.length > 200) this.log.shift();
  }

  private apply() {
    this.knobs.lod(this.lodBias);
    this.knobs.resolution(this.resolution);
  }
}

/** ?pace=<ms>: the frame budget the beat is chosen for (0: no pacing); ?govern=0: no governor */
export const PACE_MS = params.has('pace') ? Number(params.get('pace')) || 0 : 11;
export const GOVERN = params.get('govern') !== '0';
