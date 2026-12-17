// The network's view: what the driving network reads and what it answers, drawn round the car at true scale.
// Its seven rays to the kerb or a car, the cars it sees along them, the route ahead it is asked to hold, and its two
// outputs, steering and the pedal. In Drive, your own steering and pedal stand beside what it would do.
import { RAY_ANGLES, RAY_LEN } from '../sim/agent';

const NS = 'http://www.w3.org/2000/svg';
/** the drawing: 280 by 168, the car at its foot, 4.2 px to the metre (the rays' 28 m reach 118 px) */
const W = 280, H = 168, CX = W / 2, CY = H - 22, S = 4.2;
/** how far round the steering arc reaches either way (rad) */
const ARC = (52 * Math.PI) / 180;
/** the route ahead drawn: this many metres */
const AHEAD = 34;

export interface ScopeFocus {
  x: number; y: number; h: number; progress: number;
  rays: Float32Array; carRays: Float32Array;
  route: { at(d: number, out: { x: number; y: number }, hint?: number): number; length: number } | null;
  brain: { act: Float32Array[] | number[][] };
}

const el = <K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  return e;
};
const pct = (v: number) => `${Math.round(Math.abs(v) * 100)}%`;
const steerWords = (v: number) => (Math.abs(v) < 0.03 ? 'straight on' : `${pct(v)} ${v > 0 ? 'right' : 'left'}`);
const pedalWords = (v: number) => (Math.abs(v) < 0.03 ? 'coasting' : v > 0 ? `throttle ${pct(v)}` : `brake ${pct(v)}`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export class Scope {
  readonly svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'c-scope-svg', role: 'img' });
  private rays: SVGLineElement[] = [];
  private hits: SVGCircleElement[] = [];
  private cars: SVGRectElement[] = [];
  private route = el('polyline', { class: 'sc-route', points: '' });
  private steer = el('path', { class: 'sc-steer', d: '' });
  private mine = el('path', { class: 'sc-mine', d: '' });
  private pedal = el('rect', { class: 'sc-pedal', x: W - 10, y: 0, width: 3, height: 0 });
  private minePedal = el('rect', { class: 'sc-mine-pedal', x: W - 16, y: 0, width: 3, height: 0 });
  private p = { x: 0, y: 0 };
  private said = '';

  constructor(private readout: { steer: HTMLElement; pedal: HTMLElement; mine: HTMLElement }) {
    const { svg } = this;
    svg.setAttribute('aria-label', 'The network\'s view: its seven distance rays, the cars it sees and the route ahead');
    // the reach of every ray, and the steering arc
    let bed = '';
    for (const a of RAY_ANGLES) bed += `M${CX} ${CY}L${(CX + Math.sin(a) * RAY_LEN * S).toFixed(1)} ${(CY - Math.cos(a) * RAY_LEN * S).toFixed(1)}`;
    svg.append(el('path', { class: 'sc-bed', d: bed }));
    const r = RAY_LEN * S + 10;
    svg.append(el('path', { class: 'sc-arc', d: `M${(CX - Math.sin(ARC) * r).toFixed(1)} ${(CY - Math.cos(ARC) * r).toFixed(1)}A${r} ${r} 0 0 1 ${(CX + Math.sin(ARC) * r).toFixed(1)} ${(CY - Math.cos(ARC) * r).toFixed(1)}` }));
    svg.append(el('rect', { class: 'sc-pedal-bed', x: W - 10, y: 18, width: 3, height: CY - 18 }));
    svg.append(el('path', { class: 'sc-pedal-zero', d: `M${W - 18} ${(18 + (CY - 18) / 2).toFixed(1)}H${W - 4}` }));
    for (let i = 0; i < RAY_ANGLES.length; i++) {
      this.rays.push(svg.appendChild(el('line', { class: 'sc-ray', x1: CX, y1: CY, x2: CX, y2: CY })));
      this.cars.push(svg.appendChild(el('rect', { class: 'sc-car', width: 6, height: 6, display: 'none' })));
      this.hits.push(svg.appendChild(el('circle', { class: 'sc-hit', r: 2.6, display: 'none' })));
    }
    svg.append(this.route, this.steer, this.mine, this.pedal, this.minePedal);
    svg.append(el('circle', { class: 'sc-car-dot', cx: CX, cy: CY, r: 5 }));
  }

  /** `mine`: your own steering and pedal in Drive, or null when the network drives */
  update(f: ScopeFocus, mine: { steer: number; gas: number; brake: number } | null) {
    const ch = Math.cos(f.h), sh = Math.sin(f.h);
    for (let i = 0; i < RAY_ANGLES.length; i++) {
      const a = RAY_ANGLES[i], dx = Math.sin(a), dy = -Math.cos(a);
      const d = Math.min(RAY_LEN, f.rays[i]);
      const ex = CX + dx * d * S, ey = CY + dy * d * S;
      this.rays[i].setAttribute('x2', ex.toFixed(1));
      this.rays[i].setAttribute('y2', ey.toFixed(1));
      const hit = d < RAY_LEN - 0.05;
      this.hits[i].setAttribute('display', hit ? 'inline' : 'none');
      if (hit) { this.hits[i].setAttribute('cx', ex.toFixed(1)); this.hits[i].setAttribute('cy', ey.toFixed(1)); }
      const c = Math.min(RAY_LEN, f.carRays[i]), car = c < RAY_LEN - 0.05;
      this.cars[i].setAttribute('display', car ? 'inline' : 'none');
      if (car) { this.cars[i].setAttribute('x', (CX + dx * c * S - 3).toFixed(1)); this.cars[i].setAttribute('y', (CY + dy * c * S - 3).toFixed(1)); }
    }
    // the route ahead, turned into the car's own frame (ahead is up, right is right)
    let pts = '';
    if (f.route) {
      let hint = 0;
      for (let d = 0; d <= AHEAD && f.progress + d <= f.route.length; d += 2) {
        hint = f.route.at(f.progress + d, this.p, hint);
        const rx = this.p.x - f.x, ry = this.p.y - f.y;
        const fwd = rx * ch + ry * sh, side = -rx * sh + ry * ch;
        pts += `${(CX + side * S).toFixed(1)},${(CY - fwd * S).toFixed(1)} `;
      }
    }
    this.route.setAttribute('points', pts);
    const out = f.brain.act[f.brain.act.length - 1];
    const steer = Math.max(-1, Math.min(1, out[0] ?? 0)), pedal = Math.max(-1, Math.min(1, out[1] ?? 0));
    this.steer.setAttribute('d', this.tick(steer, 14));
    this.mine.setAttribute('d', mine ? this.tick(mine.steer, 9) : '');
    this.bar(this.pedal, pedal);
    if (mine) this.bar(this.minePedal, mine.gas - mine.brake); else this.minePedal.setAttribute('height', '0');
    const said = `${steerWords(steer)}|${pedalWords(pedal)}|${mine ? `${steerWords(mine.steer)}, ${pedalWords(mine.gas - mine.brake)}` : ''}`;
    if (said !== this.said) {
      this.said = said;
      const [s, p, m] = said.split('|');
      this.readout.steer.textContent = `Steering ${s}`;
      this.readout.pedal.textContent = cap(p);
      this.readout.mine.textContent = m ? `You: ${m}` : '';
    }
  }

  /** a mark on the steering arc at `v` (-1 full left, 1 full right) */
  private tick(v: number, len: number) {
    const a = v * ARC, r = RAY_LEN * S + 10, sx = Math.sin(a), cy = Math.cos(a);
    return `M${(CX + sx * (r - len / 2)).toFixed(1)} ${(CY - cy * (r - len / 2)).toFixed(1)}L${(CX + sx * (r + len / 2)).toFixed(1)} ${(CY - cy * (r + len / 2)).toFixed(1)}`;
  }

  /** the pedal from its middle: up for throttle, down for the brake */
  private bar(rect: SVGRectElement, v: number) {
    const top = 18, mid = top + (CY - top) / 2, half = (CY - top) / 2;
    const len = Math.abs(v) * half;
    rect.setAttribute('y', (v >= 0 ? mid - len : mid).toFixed(1));
    rect.setAttribute('height', len.toFixed(1));
    rect.classList.toggle('brake', v < 0);
  }
}
