// A small fully-connected network: inputs → tanh hidden → tanh outputs.
// Weights live in one Float32Array so a whole population can be mutated, copied and saved cheaply.
import type { Rng } from './rng';

// 27 inputs since 2026-11-29: the 7 rays again for cars only, and a crossing hazard (see Agent.sense). Older 19-input
// networks load widened with the new inputs silent, and drive exactly as before.
export const LAYOUT = [27, 24, 2] as const;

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

export class Brain {
  readonly w: Float32Array;
  /** activations of every layer from the last forward pass (for the visualiser) */
  readonly act: Float32Array[];

  constructor(weights?: Float32Array, readonly layout: readonly number[] = LAYOUT) {
    this.w = weights ? new Float32Array(weights) : new Float32Array(weightCount(layout));
    this.act = layout.map((n) => new Float32Array(n));
  }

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
    return this.act[L.length - 1];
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
    // older, smaller networks are widened losslessly: same behaviour, room to learn more
    if (layout.join() !== LAYOUT.join() && layout.length === 3 && weights.length === weightCount(layout)) {
      const m = widen(weights, layout);
      if (m) ({ layout, weights } = m);
    }
    if (layout.join() !== LAYOUT.join() || weights.length !== weightCount()) return null;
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
