// A small fully-connected network: inputs → tanh hidden → tanh outputs.
// Weights live in one Float32Array so a whole population can be mutated, copied and saved cheaply.
import type { Rng } from './rng';

// 27 inputs since 2026-11-29: the 7 rays again for cars only, and a crossing hazard (see Agent.sense). Older 19-input
// networks load widened with the new inputs silent, and drive exactly as before.
// The trainer may switch to the honest sensor set (research/driving/PLAN.md 3.1, stage B): useInputs(45) adds inputs
// 27-44 (Agent.sense, SENSORS.honest). The app and the default trainer stay at 27.
export let LAYOUT: readonly number[] = [27, 24, 2];
/** switches the network size for this process (before any network is made): 27 (default) or 45 (honest sensors) */
export function useInputs(n: number) { LAYOUT = [n, 24, 2]; }
/** inputs 27-44 of the honest sensor set (PLAN.md 3.1) */
export const HONEST_LABELS = [
  'rear ray −105°', 'rear ray −135°', 'ray 180°', 'rear ray +105°', 'rear ray +135°',
  ...['−75°', '−45°', '−20°', '0°', '+20°', '+45°', '+75°', '−105°', '−135°', '180°', '+105°', '+135°'].map((a) => `ray ${a} 0.3 s ago`),
  'tram tracks ahead',
];

export const INPUT_LABELS = [
  'ray −75°', 'ray −45°', 'ray −20°', 'ray 0°', 'ray +20°', 'ray +45°', 'ray +75°',
  'speed', 'aim near', 'aim far', 'lane offset', 'arrival', 'stop ahead', 'brake need', 'lead car', 'closing', 'bend ahead', 'corridor car', 'corridor closing',
  'car −75°', 'car −45°', 'car −20°', 'car 0°', 'car +20°', 'car +45°', 'car +75°', 'crossing',
];
export const OUTPUT_LABELS = ['steer', 'throttle'];

export function weightCount(layout: readonly number[] = LAYOUT) {
  let n = 0;
  for (let l = 0; l + 1 < layout.length; l++) n += (layout[l] + 1) * layout[l + 1];
  return n;
}

/** the output-smoothing genes (research/driving/PLAN.md 3.2, stage B arm b1): 2 extra numbers after the weights, one
 *  per output, α in out = α·previous + (1 − α)·network (clamped to 0-0.95). A network without them, or with α = 0,
 *  drives exactly as before. */
export const SMOOTH_GENES = 2;
const ALPHA_MAX = 0.95;

export class Brain {
  readonly w: Float32Array;
  /** activations of every layer from the last forward pass (for the visualiser) */
  readonly act: Float32Array[];
  /** the smoothed outputs of the previous step (with smoothing genes) */
  private prev: Float32Array | null = null;

  constructor(weights?: Float32Array, readonly layout: readonly number[] = LAYOUT) {
    this.w = weights ? new Float32Array(weights) : new Float32Array(weightCount(layout));
    this.act = layout.map((n) => new Float32Array(n));
  }

  /** whether this network carries output-smoothing genes */
  get smoothing() { return this.w.length === weightCount(this.layout) + SMOOTH_GENES; }
  /** a new trip: no previous output to smooth towards */
  resetState() { this.prev = null; }

  static random(rng: Rng, scale = 0.6) {
    const b = new Brain();
    for (let i = 0; i < b.w.length; i++) b.w[i] = rng.gauss() * scale;
    return b;
  }

  /** Inputs must already be written into act[0]. Returns the output layer. */
  forward(): Float32Array {
    const L = this.layout;
    let o = 0;
    for (let l = 0; l + 1 < L.length; l++) {
      const inp = this.act[l], out = this.act[l + 1];
      const ni = L[l], no = L[l + 1];
      for (let j = 0; j < no; j++) {
        let s = this.w[o + ni]; // bias stored after the inputs for each neuron
        for (let i = 0; i < ni; i++) s += inp[i] * this.w[o + i];
        o += ni + 1;
        out[j] = Math.tanh(s);
      }
    }
    const out = this.act[L.length - 1];
    if (this.w.length === o + SMOOTH_GENES) {
      if (!this.prev) this.prev = Float32Array.from(out);
      for (let k = 0; k < out.length && k < SMOOTH_GENES; k++) {
        const a = Math.max(0, Math.min(ALPHA_MAX, this.w[o + k]));
        out[k] = this.prev[k] = a * this.prev[k] + (1 - a) * out[k];
      }
    }
    return out;
  }

  clone() { return new Brain(this.w, this.layout); }

  /** Gaussian perturbation of a random subset of weights. */
  mutate(rng: Rng, sigma: number, rate = 0.25) {
    for (let i = 0; i < this.w.length; i++) if (rng.next() < rate) this.w[i] += rng.gauss() * sigma;
    return this;
  }

  /** Uniform crossover of two parents. */
  static cross(a: Brain, b: Brain, rng: Rng) {
    const c = a.clone();
    for (let i = 0; i < c.w.length; i++) if (rng.next() < 0.5) c.w[i] = b.w[i];
    return c;
  }

  // (every weight exactly: rounded to 1e-5, a network saved as champion drove its trips differently from the one that
  // was tested, a trip's path being that sensitive; 722 weights are ~15 KB either way)
  toJSON() { return { layout: [...this.layout], weights: Array.from(this.w) }; }

  static fromJSON(o: unknown): Brain | null {
    const raw = o as { layout?: number[]; weights?: number[] };
    if (!raw || !Array.isArray(raw.layout) || !Array.isArray(raw.weights)) return null;
    let layout = raw.layout, weights = raw.weights;
    // the output-smoothing genes ride after the weights (SMOOTH_GENES)
    let tail: number[] = [];
    if (layout.length === 3 && weights.length === weightCount(layout) + SMOOTH_GENES) { tail = weights.slice(-SMOOTH_GENES); weights = weights.slice(0, -SMOOTH_GENES); }
    // older, smaller networks are widened losslessly: same behaviour, room to learn more
    if (layout.join() !== LAYOUT.join() && layout.length === 3 && weights.length === weightCount(layout)) {
      const m = widen(weights, layout);
      if (m) ({ layout, weights } = m);
    }
    if (layout.join() !== LAYOUT.join() || weights.length !== weightCount()) return null;
    weights = [...weights, ...tail];
    if (weights.some((v) => typeof v !== 'number' || !Number.isFinite(v))) return null;
    return new Brain(Float32Array.from(weights));
  }
}

/**
 * Widens a [ni, nh, 2] network to the current layout. New inputs get zero weights; new hidden
 * neurons get tiny input weights and zero output weights, so the network behaves exactly as before.
 */
function widen(w: number[], layout: number[]) {
  const [ni, nh, no] = layout;
  const NI = LAYOUT[0], NH = LAYOUT[1];
  if (no !== LAYOUT[2] || ni > NI || nh > NH) return null;
  const tiny = (a: number, b: number) => (Math.sin(a * 12.9898 + b * 78.233) * 43758.5453 % 1) * 0.05;
  const out: number[] = [];
  for (let j = 0; j < NH; j++) {
    for (let i = 0; i < NI; i++) out.push(j < nh ? (i < ni ? w[j * (ni + 1) + i] : 0) : tiny(j, i));
    out.push(j < nh ? w[j * (ni + 1) + ni] : 0);
  }
  const o = nh * (ni + 1);
  for (let k = 0; k < no; k++) {
    for (let j = 0; j < NH; j++) out.push(j < nh ? w[o + k * (nh + 1) + j] : 0);
    out.push(w[o + k * (nh + 1) + nh]);
  }
  return { layout: [...LAYOUT] as number[], weights: out };
}
