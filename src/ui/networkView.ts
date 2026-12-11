import type { Brain } from '../sim/brain';
import { INPUT_LABELS, HONEST_LABELS, OUTPUT_LABELS } from '../sim/brain';

/** every input's name: the 27, the honest sensors' 18, then the sat-nav's speed limit and give-way (47 in all) */
const ALL_LABELS = [...INPUT_LABELS, ...HONEST_LABELS, 'speed limit ahead', 'give way ahead'];
import { NEXT } from '../flags';

const ACCENT = [255, 91, 20];
const COOL = [150, 172, 194];

/** Draws the live network: weights as lines (orange +, steel −), activations as filled nodes. */
export class NetworkView {
  readonly canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private layout = '';
  private last: [Brain, Float32Array | undefined] | null = null;

  constructor() {
    this.canvas.className = 'net-canvas';
    this.canvas.setAttribute('role', 'img');
    this.ctx = this.canvas.getContext('2d')!;
    // the app redraws a few times a second at most: a card that changes size is redrawn here, not stretched
    new ResizeObserver(() => { if (this.last) this.draw(...this.last); }).observe(this.canvas);
  }

  private fit() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (r.width !== this.w || r.height !== this.h || dpr !== this.dpr) {
      this.w = r.width; this.h = r.height; this.dpr = dpr;
      this.canvas.width = Math.max(1, Math.round(r.width * dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * dpr));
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
    const { ctx, w, h } = this;
    if (!w || !h) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const L = brain.layout;
    // the small card has no room for the input names
    const compact = w < 260;
    const labelW = compact ? 8 : NEXT ? 104 : 70, outW = NEXT && !compact ? 74 : 62;
    const colX = [labelW, labelW + (w - labelW - outW) * 0.5, w - outW];
    const pos = L.map((n, l) => {
      const top = 10, bottom = h - 10;
      const gap = (bottom - top) / Math.max(1, n - 1);
      const off = l === L.length - 1 ? (bottom - top) / 2 - gap * (n - 1) / 2 * 0.35 : 0;
      return Array.from({ length: n }, (_, i) => [colX[l], l === L.length - 1 ? top + off + i * gap * 0.35 : top + i * gap] as [number, number]);
    });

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
    ctx.font = `500 ${NEXT ? 12 : 10}px "Schibsted Grotesk", Arial, sans-serif`;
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
    // outputs: labels + value bars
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
