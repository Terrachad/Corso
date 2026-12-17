import type { Brain } from '../sim/brain';
import { INPUT_LABELS, HONEST_LABELS, OUTPUT_LABELS } from '../sim/brain';
import { NEXT } from '../flags';

/** every input's name: the 27, the honest sensors' 18, then the sat-nav's speed limit and give-way (47 in all) */
const ALL_LABELS = [...INPUT_LABELS, ...HONEST_LABELS, 'speed limit ahead', 'give way ahead'];

const ACCENT = [255, 91, 20];
const COOL = [150, 172, 194];

/**
 * Draws the live network: weights as lines (orange +, steel −), activations as filled nodes. The names of the inputs
 * and outputs, and the outputs' values, are text in the page beside the canvas, set where their nodes are drawn.
 */
export class NetworkView {
  readonly canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private layout = '';
  private last: [Brain, Float32Array | undefined] | null = null;
  private labels: HTMLOListElement | null = null;
  private outs: HTMLOListElement | null = null;
  private placed = '';

  constructor() {
    this.canvas.className = 'net-canvas';
    this.canvas.setAttribute('role', 'img');
    this.ctx = this.canvas.getContext('2d')!;
    // (its size is read from the observer, never from the page in a draw: a draw forces no layout. A card that
    // changes size is redrawn here, not stretched)
    new ResizeObserver(([e]) => {
      this.w = e.contentRect.width; this.h = e.contentRect.height;
      if (this.last) this.draw(...this.last);
    }).observe(this.canvas);
  }

  private fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(this.w * dpr)), chh = Math.max(1, Math.round(this.h * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== chh || dpr !== this.dpr) {
      this.dpr = dpr;
      this.canvas.width = cw;
      this.canvas.height = chh;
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

  /** the names beside the nodes, in the page: made once the canvas is in its card, moved only when the layout does */
  private names(L: readonly number[], pos: [number, number][][], compact: boolean) {
    const host = this.canvas.parentElement;
    if (!host) return;
    if (!this.labels) {
      this.labels = document.createElement('ol');
      this.labels.className = 'net-inputs';
      this.labels.setAttribute('aria-label', 'Inputs');
      this.outs = document.createElement('ol');
      this.outs.className = 'net-outputs';
      this.outs.setAttribute('aria-label', 'Outputs');
      host.append(this.labels, this.outs);
    }
    const key = `${L.join(',')}|${this.w}x${this.h}|${compact}`;
    if (key === this.placed) return;
    this.placed = key;
    this.labels.hidden = compact;
    this.labels.innerHTML = pos[0].map(([x, y], i) => `<li style="right:${(this.w - x + 9).toFixed(1)}px;top:${y.toFixed(1)}px">${ALL_LABELS[i] ?? `input ${i + 1}`}</li>`).join('');
    const last = pos[L.length - 1];
    this.outs!.innerHTML = last.map(([x, y], i) => `<li style="left:${(x + 9).toFixed(1)}px;top:${(y - 7).toFixed(1)}px">${OUTPUT_LABELS[i] ?? `output ${i + 1}`} <b></b></li>`).join('');
  }

  draw(brain: Brain, override?: Float32Array) {
    this.last = [brain, override];
    this.name(brain.layout);
    const { ctx, w, h } = this;
    if (!w || !h) return;
    this.fit();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const L = brain.layout;
    // the small card has no room for the input names
    const compact = w < 260;
    const labelW = compact ? 8 : NEXT ? 112 : 70, outW = NEXT && !compact ? 96 : 62;
    const colX = [labelW, labelW + (w - labelW - outW) * 0.5, w - outW];
    const pos = L.map((n, l) => {
      const top = 10, bottom = h - 10;
      const gap = (bottom - top) / Math.max(1, n - 1);
      const off = l === L.length - 1 ? (bottom - top) / 2 - gap * (n - 1) / 2 * 0.35 : 0;
      return Array.from({ length: n }, (_, i) => [colX[l], l === L.length - 1 ? top + off + i * gap * 0.35 : top + i * gap] as [number, number]);
    });
    if (NEXT) this.names(L, pos, compact);

    // edges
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
    // nodes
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
        // (the classic sheet keeps its names in the canvas, as it always had them)
        if (!NEXT && l === 0 && !compact) {
          ctx.font = '500 10px "Schibsted Grotesk", Arial, sans-serif';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'right';
          ctx.fillStyle = 'rgba(239,234,226,0.55)';
          ctx.fillText(ALL_LABELS[i] ?? '', x - 9, y);
        }
      }
    }
    // outputs: value bars, their figures in the page
    const outs = override ?? brain.act[L.length - 1];
    const figures = this.outs?.querySelectorAll('b');
    for (let i = 0; i < L[L.length - 1]; i++) {
      const [x, y] = pos[L.length - 1][i];
      const bw = outW - 14, bx = x + 9, by = y + (NEXT ? 6 : 3);
      ctx.fillStyle = 'rgba(236,231,221,0.12)';
      ctx.fillRect(bx, by, bw, 3);
      const v = Math.max(-1, Math.min(1, outs[i]));
      ctx.fillStyle = v >= 0 ? `rgb(${ACCENT})` : `rgb(${COOL})`;
      const mid = bx + bw / 2;
      ctx.fillRect(v >= 0 ? mid : mid + v * bw / 2, by, Math.abs(v) * bw / 2, 3);
      ctx.fillStyle = 'rgba(236,231,221,0.5)';
      ctx.fillRect(mid - 0.5, by - 2, 1, 7);
      if (!NEXT) {
        ctx.font = '500 10px "Schibsted Grotesk", Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(236,231,221,0.75)';
        ctx.fillText(OUTPUT_LABELS[i], x + 9, y - 7);
      }
      const f = figures?.[i];
      const text = (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
      if (f && f.textContent !== text) f.textContent = text;
    }
  }
}
