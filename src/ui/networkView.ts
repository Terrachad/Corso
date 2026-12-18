import type { Brain } from '../sim/brain';
import { INPUT_LABELS, HONEST_LABELS, OUTPUT_LABELS } from '../sim/brain';
import { NEXT } from '../flags';

/** every input's name: the 27, the honest sensors' 18, then the sat-nav's speed limit and give-way (47 in all) */
const ALL_LABELS = [...INPUT_LABELS, ...HONEST_LABELS, 'speed limit ahead', 'give way ahead'];

const ACCENT = [255, 91, 20];
const COOL = [150, 172, 194];
const FILM = [251, 244, 230];
const SANS = '"Schibsted Grotesk", "Helvetica Neue", Arial, sans-serif';
const SERIF = '"Bodoni Moda Var", "Bodoni Moda", Didot, serif';
/** the strongest live signals drawn moving: into the hidden layer, and from it into the two answers */
const LIVE_IN = 34, LIVE_OUT = 14;
/** a signal's pulse runs its line in this many seconds, trailing what it ran in the last tenth of a second (the app
 * draws the card some 13 to 24 times a second: the trail carries the eye from one drawing to the next) */
const PULSE_S = 1.6, TRAIL_S = 0.1;
/** the read-out follows the network's answers with this time constant (s): the raw steering swings by a fifth from
 * one drawing to the next, which as words is a flicker, not a reading */
const SETTLE_S = 0.3;

const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
const pct = (v: number) => `${Math.round(Math.abs(v) * 100)}%`;
/** a share of the edge: its own place along the pulse's run, so the pulses never march in step */
const seed = (e: number) => (e * 0.6180339887) % 1;

/**
 * Draws the live network in its card. Every weight is a hairline (orange +, steel −), laid once into a picture of
 * its own per network and size. Over it, at each drawing, the signals that carry the decision now (weight times
 * what flows into it) are drawn bright, with a pulse running each line from the inputs to the answers; the nodes
 * are lit by their activation, and the two answers, steering and the pedal, are set as words beside their nodes.
 * The card's size is read from an observer, never from the page in a drawing, so a drawing forces no layout; a card
 * that is not shown has no size and is not drawn. (The classic app keeps the drawing it always had.)
 */
export class NetworkView {
  readonly canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private layout = '';
  private last: [Brain, Float32Array | undefined] | null = null;
  // the weights' picture, and what it was made for
  private base = document.createElement('canvas');
  private baseKey = '';
  private baseBrain: Brain | null = null;
  private pos: [number, number][][] = [];
  private compact = false;
  private outW = 0;
  /** the answers' size, fitted to their column: the widest answer, "100% right", fills it at most */
  private valueFont = '';
  // the strongest signals of a drawing (scratch, reused)
  private contrib = new Float32Array(0);
  private order = new Uint16Array(0);
  /** the answers as last shown, eased toward the network's */
  private shown: number[] = [];
  private shownAt = 0;

  constructor() {
    this.canvas.className = 'net-canvas';
    this.canvas.setAttribute('role', 'img');
    this.ctx = this.canvas.getContext('2d')!;
    new ResizeObserver(([e]) => {
      this.w = e.contentRect.width; this.h = e.contentRect.height;
      if (this.last) this.draw(...this.last);
    }).observe(this.canvas);
    // (the answers are set in Bodoni: drawn again once the face has come)
    if (NEXT) document.fonts?.load(`italic 400 20px ${SERIF}`).then(() => { this.baseKey = ''; if (this.last) this.draw(...this.last); }).catch(() => {});
  }

  private fit() {
    if (!NEXT) {
      // (the classic sheet measures as it always did)
      const r = this.canvas.getBoundingClientRect();
      this.w = r.width; this.h = r.height;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, NEXT ? 3 : 2);
    const cw = Math.max(1, Math.round(this.w * dpr)), ch = Math.max(1, Math.round(this.h * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch || dpr !== this.dpr) {
      this.dpr = dpr;
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  /** The layout is the live brain's: the label and every [data-layout] in the page read it from here. */
  private name(L: readonly number[]) {
    const layout = L.join(' · ');
    if (layout === this.layout) return;
    this.layout = layout;
    this.canvas.setAttribute('aria-label', `Live view of the driving network: ${L[0]} inputs, ${L[1]} hidden neurons, ${L[L.length - 1]} outputs`);
    document.querySelectorAll('[data-layout]').forEach((n) => { n.textContent = layout; });
  }

  draw(brain: Brain, override?: Float32Array) {
    this.last = [brain, override];
    this.fit();
    this.name(brain.layout);
    if (!this.w || !this.h) return;
    if (NEXT) this.drawLive(brain, override);
    else this.drawClassic(brain, override);
  }

  // ------------------------------------------------------------------ the card's drawing

  /** the weights' picture: every line, the inputs' names, the nodes' rims; made again only for a new network or size */
  private lay(brain: Brain) {
    const { w, h, dpr } = this, L = brain.layout;
    let sig = 0;
    for (let k = 0; k < brain.w.length; k += 13) sig += brain.w[k];
    const key = `${w}x${h}@${dpr}|${L.join(',')}|${sig.toFixed(5)}`;
    if (key === this.baseKey && brain === this.baseBrain) return;
    this.baseKey = key;
    this.baseBrain = brain;
    const compact = (this.compact = w < 240);
    const b = this.base;
    b.width = this.canvas.width; b.height = this.canvas.height;
    const g = b.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    // (the inputs' names are set only where their rows have room for them, a little smaller where they are close;
    // the names' column is as wide as its longest name, and the answers' takes about a third of the card)
    const top = compact ? 7 : 9, bottom = h - top;
    const gap = (bottom - top) / Math.max(1, L[0] - 1), nameSize = Math.min(10.5, gap - 0.5);
    const named = !compact && nameSize >= 8;
    g.font = `400 ${nameSize.toFixed(1)}px ${SANS}`;
    const names = ALL_LABELS.slice(0, L[0]);
    const labelW = named ? 12 + Math.max(...names.map((s) => g.measureText(s).width)) : compact ? 6 : 10;
    const outW = (this.outW = compact ? 66 : Math.round(Math.min(112, Math.max(84, w * 0.32))));
    const room = outW - (compact ? 12 : 16), face = compact ? `500 11px ${SANS}` : `italic 400 19px ${SERIF}`;
    g.font = face;
    const fit = Math.min(1, room / g.measureText('100% right').width);
    this.valueFont = compact ? `500 ${(11 * fit).toFixed(1)}px ${SANS}` : `italic 400 ${(19 * fit).toFixed(1)}px ${SERIF}`;
    const x0 = labelW, x2 = w - outW, x1 = x0 + (x2 - x0) * 0.56;
    const spread = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + (n > 1 ? ((to - from) * i) / (n - 1) : (to - from) / 2));
    const ys = L.map((n, l) => (l === L.length - 1 ? spread(n, top + (bottom - top) * 0.26, top + (bottom - top) * 0.74) : spread(n, top, bottom)));
    const xs = [x0, ...L.slice(1, -1).map(() => x1), x2];
    this.pos = L.map((n, l) => Array.from({ length: n }, (_, i) => [xs[l], ys[l][i]] as [number, number]));
    const edges = L.slice(0, -1).reduce((s, n, l) => s + n * L[l + 1], 0);
    if (this.contrib.length !== edges) { this.contrib = new Float32Array(edges); this.order = new Uint16Array(edges); }
    this.shown = Array.from({ length: L[L.length - 1] }, (_, i) => this.shown[i] ?? 0);
    // every weight, as a hairline: batched by colour and strength, so the 700 lines are a few dozen strokes
    const BUCKETS = 8;
    for (const sign of [1, -1]) {
      for (let k = 0; k < BUCKETS; k++) {
        g.beginPath();
        let any = false, o = 0;
        for (let l = 0; l + 1 < L.length; l++) {
          const ni = L[l], no = L[l + 1];
          for (let j = 0; j < no; j++) {
            for (let i = 0; i < ni; i++) {
              const wt = brain.w[o + i];
              if (Math.sign(wt) !== sign) continue;
              if (Math.min(BUCKETS - 1, Math.floor((Math.min(1, Math.abs(wt) / 1.6)) * BUCKETS)) !== k) continue;
              g.moveTo(this.pos[l][i][0], this.pos[l][i][1]);
              g.lineTo(this.pos[l + 1][j][0], this.pos[l + 1][j][1]);
              any = true;
            }
            o += ni + 1;
          }
        }
        if (!any) continue;
        const a = (k + 0.5) / BUCKETS;
        g.strokeStyle = rgba(sign > 0 ? ACCENT : COOL, (compact ? 0.05 : 0.04) + a * (compact ? 0.2 : 0.17));
        g.lineWidth = Math.max(1 / dpr, 0.45 + a * 0.5);
        g.stroke();
      }
    }
    // the inputs' names, set beside their nodes
    if (named) {
      g.font = `400 ${nameSize.toFixed(1)}px ${SANS}`;
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      g.fillStyle = rgba(FILM, 0.56);
      for (let i = 0; i < L[0]; i++) g.fillText(names[i] ?? `input ${i + 1}`, x0 - 8, this.pos[0][i][1]);
    }
  }

  private drawLive(brain: Brain, override?: Float32Array) {
    this.lay(brain);
    const { ctx, w, dpr, pos, compact } = this, L = brain.layout;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t = performance.now() / 1000;

    // the signals now: each weight times what flows into it; the strongest of each layer are drawn bright and moving
    const { contrib, order } = this;
    let o = 0, e = 0;
    const layerStart: number[] = [];
    for (let l = 0; l + 1 < L.length; l++) {
      layerStart.push(e);
      const ni = L[l], no = L[l + 1], a = brain.act[l];
      for (let j = 0; j < no; j++) {
        for (let i = 0; i < ni; i++) contrib[e++] = brain.w[o + i] * a[i];
        o += ni + 1;
      }
    }
    layerStart.push(e);
    ctx.lineCap = 'round';
    for (let l = 0; l + 1 < L.length; l++) {
      const from = layerStart[l], to = layerStart[l + 1], n = to - from, ni = L[l];
      const take = Math.min(n, l + 2 < L.length ? LIVE_IN : LIVE_OUT);
      for (let k = 0; k < n; k++) order[k] = from + k;
      const part = order.subarray(0, n).sort((p, q) => Math.abs(contrib[q]) - Math.abs(contrib[p]));
      const top = Math.abs(contrib[part[0]]) || 1;
      // (a signal's strength is counted from the first one left out, so a line fades in as it rises into the drawn
      // set and out as it falls from it, never blinking where the set changes from one drawing to the next)
      const cut = take < n ? Math.abs(contrib[part[take]]) / top : 0;
      for (let k = take - 1; k >= 0; k--) {
        const ed = part[k], c = contrib[ed], s = Math.sqrt(Math.max(0, (Math.abs(c) / top - cut) / (1 - cut || 1)));
        if (s < 0.05) continue;
        const local = ed - from, j = Math.floor(local / ni), i = local - j * ni;
        const [ax, ay] = pos[l][i], [bx, by] = pos[l + 1][j];
        const col = c >= 0 ? ACCENT : COOL;
        ctx.strokeStyle = rgba(col, s * 0.8);
        ctx.lineWidth = (compact ? 0.5 : 0.6) + s * (compact ? 1.3 : 1.8);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        // its pulse, running toward the answers, brightest mid-way, with its trail
        const f = (t / PULSE_S + seed(ed)) % 1, fade = Math.sin(Math.PI * f), back = Math.max(0, f - TRAIL_S / PULSE_S);
        const glow = c >= 0 ? [255, 176, 128] : [214, 226, 238], pr = (compact ? 0.8 : 1.1) + s * (compact ? 1.2 : 1.7);
        const hx = ax + (bx - ax) * f, hy = ay + (by - ay) * f;
        const trail = ctx.createLinearGradient(ax + (bx - ax) * back, ay + (by - ay) * back, hx, hy);
        trail.addColorStop(0, rgba(glow, 0));
        trail.addColorStop(1, rgba(glow, s * fade * 0.7));
        ctx.strokeStyle = trail;
        ctx.lineWidth = pr * 1.5;
        ctx.beginPath();
        ctx.moveTo(ax + (bx - ax) * back, ay + (by - ay) * back);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        ctx.fillStyle = rgba(glow, s * fade);
        ctx.beginPath();
        ctx.arc(hx, hy, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // the answers as shown: eased toward the network's, so the words do not flicker from one drawing to the next
    const outs = override ?? brain.act[L.length - 1], shown = this.shown;
    const k = this.shownAt ? 1 - Math.exp(-Math.min(1, t - this.shownAt) / SETTLE_S) : 1;
    this.shownAt = t;
    for (let i = 0; i < shown.length; i++) shown[i] += (Math.max(-1, Math.min(1, outs[i])) - shown[i]) * k;

    // the nodes, lit by their activation (the answers' by the answer as shown, so a node never disagrees with its words)
    for (let l = 0; l < L.length; l++) {
      const last = l === L.length - 1;
      const r = last ? (compact ? 4.6 : 6) : l === 0 ? (compact ? 1.6 : 2.6) : (compact ? 2.1 : 3.2);
      for (let i = 0; i < L[l]; i++) {
        const [x, y] = pos[l][i], v = last ? shown[i] : brain.act[l][i], c = v >= 0 ? ACCENT : COOL;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#16100a';
        ctx.fill();
        ctx.fillStyle = rgba(c, Math.min(1, 0.12 + Math.abs(v) * 0.95));
        ctx.fill();
        ctx.strokeStyle = rgba(FILM, last ? 0.85 : 0.42);
        ctx.lineWidth = last ? 1.2 : Math.max(1 / dpr, 0.7);
        ctx.stroke();
      }
    }

    // the answers, as words: steering, and the pedal
    const tx = w - this.outW + (compact ? 10 : 14), bw = this.outW - (compact ? 14 : 20);
    for (let i = 0; i < L[L.length - 1]; i++) {
      const sv = shown[i];
      const [, y] = pos[L.length - 1][i];
      const name = OUTPUT_LABELS[i] === 'steer' ? 'Steering' : Math.abs(sv) < 0.03 ? 'Pedal' : sv > 0 ? 'Throttle' : 'Brake';
      const value = OUTPUT_LABELS[i] === 'steer'
        ? (Math.abs(sv) < 0.03 ? 'straight' : `${pct(sv)} ${sv > 0 ? 'right' : 'left'}`)
        : (Math.abs(sv) < 0.03 ? 'coasting' : pct(sv));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = rgba(FILM, 0.62);
      ctx.font = `500 ${compact ? 9.5 : 10.5}px ${SANS}`;
      ctx.fillText(name, tx, y - (compact ? 6 : 10));
      ctx.fillStyle = rgba(FILM, 1);
      ctx.font = this.valueFont;
      ctx.fillText(value, tx, y + (compact ? 6 : 9));
      // its bar: from the middle, orange one way and steel the other
      const by = y + (compact ? 11 : 16), mid = tx + bw / 2;
      ctx.fillStyle = rgba(FILM, 0.14);
      ctx.fillRect(tx, by, bw, 2);
      ctx.fillStyle = rgba(sv >= 0 ? ACCENT : COOL, 1);
      ctx.fillRect(sv >= 0 ? mid : mid + (sv * bw) / 2, by, (Math.abs(sv) * bw) / 2, 2);
      ctx.fillStyle = rgba(FILM, 0.55);
      ctx.fillRect(mid - 0.5, by - 2, 1, 6);
    }
  }

  // ------------------------------------------------------------------ the classic app's drawing, as it always was

  private drawClassic(brain: Brain, override?: Float32Array) {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const L = brain.layout;
    const compact = w < 260;
    const labelW = compact ? 8 : 70, outW = 62;
    const colX = [labelW, labelW + (w - labelW - outW) * 0.5, w - outW];
    const pos = L.map((n, l) => {
      const top = 10, bottom = h - 10;
      const gap = (bottom - top) / Math.max(1, n - 1);
      const off = l === L.length - 1 ? (bottom - top) / 2 - gap * (n - 1) / 2 * 0.35 : 0;
      return Array.from({ length: n }, (_, i) => [colX[l], l === L.length - 1 ? top + off + i * gap * 0.35 : top + i * gap] as [number, number]);
    });
    let o = 0;
    ctx.lineCap = 'round';
    for (let l = 0; l + 1 < L.length; l++) {
      const ni = L[l], no = L[l + 1];
      for (let j = 0; j < no; j++) {
        for (let i = 0; i < ni; i++) {
          const wt = brain.w[o + i];
          const a = Math.min(1, Math.abs(wt) / 1.6);
          const act = Math.abs(brain.act[l][i]);
          const c = wt > 0 ? ACCENT : COOL;
          ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${(0.06 + a * 0.5 * (0.35 + act * 0.65)).toFixed(3)})`;
          ctx.lineWidth = 0.5 + a * 1.4;
          ctx.beginPath();
          ctx.moveTo(pos[l][i][0], pos[l][i][1]);
          ctx.lineTo(pos[l + 1][j][0], pos[l + 1][j][1]);
          ctx.stroke();
        }
        o += ni + 1;
      }
    }
    ctx.font = '500 10px "Schibsted Grotesk", Arial, sans-serif';
    ctx.textBaseline = 'middle';
    for (let l = 0; l < L.length; l++) {
      for (let i = 0; i < L[l]; i++) {
        const [x, y] = pos[l][i];
        const v = brain.act[l][i];
        const r = l === 1 ? 3.6 : 4.4;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#15120e';
        ctx.fill();
        const c = v >= 0 ? ACCENT : COOL;
        ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${Math.min(1, Math.abs(v)).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(239,234,226,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (l === 0 && !compact) {
          ctx.textAlign = 'right';
          ctx.fillStyle = 'rgba(239,234,226,0.55)';
          ctx.fillText(ALL_LABELS[i] ?? '', x - 9, y);
        }
      }
    }
    const outs = override ?? brain.act[L.length - 1];
    ctx.textAlign = 'left';
    for (let i = 0; i < L[L.length - 1]; i++) {
      const [x, y] = pos[L.length - 1][i];
      ctx.fillStyle = 'rgba(236,231,221,0.75)';
      ctx.fillText(OUTPUT_LABELS[i], x + 9, y - 7);
      const bw = outW - 14, bx = x + 9, by = y + 3;
      ctx.fillStyle = 'rgba(236,231,221,0.12)';
      ctx.fillRect(bx, by, bw, 3);
      const v = Math.max(-1, Math.min(1, outs[i]));
      ctx.fillStyle = v >= 0 ? `rgb(${ACCENT})` : `rgb(${COOL})`;
      const mid = bx + bw / 2;
      ctx.fillRect(v >= 0 ? mid : mid + v * bw / 2, by, Math.abs(v) * bw / 2, 3);
      ctx.fillStyle = 'rgba(236,231,221,0.5)';
      ctx.fillRect(mid - 0.5, by - 2, 1, 7);
    }
  }
}
