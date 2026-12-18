// The network's view, small, at the right edge on top of the network card: its seven rays, the cars it sees along
// them, the route it holds and its two answers, live (./scope.ts). A tap opens the card. Where it stands, and where
// it is left out: ./glance.css.
import './glance.css';
import type { Mode, World } from '../sim/world';
import { Scope } from './scope';

/** the windows that have no room for it outside the picture's middle (./glance.css) */
const NO_ROOM = matchMedia('(max-width: 760px), (max-height: 599px)');
const LABEL: Record<Mode, string> = { autopilot: 'The network\'s view', drive: 'The network, riding along', evolve: 'The leading network' };

class Glance {
  private world: World | null = null;
  private scope: Scope;

  constructor(private el: HTMLElement, private refs: Record<string, HTMLElement>) {
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    this.scope = new Scope({ steer: q('[data-g=steer]'), pedal: q('[data-g=pedal]'), mine: q('[data-g=mine]') });
    q('.c-glance-scope').append(this.scope.svg);
    el.addEventListener('click', () => this.open());
    // (it stands on the card, whose height is the card's own business)
    new ResizeObserver(() => el.style.setProperty('--card', `${Math.round(refs.brain.getBoundingClientRect().height)}px`)).observe(refs.brain);
  }

  attach(world: World) {
    this.world = world;
  }

  /** With the app's read-outs, a few times a second; not while the card it opens shows the whole network. */
  update() {
    const w = this.world;
    if (!w || NO_ROOM.matches || this.refs.brain.classList.contains('c-open')) return;
    this.scope.update(w.focus, w.mode === 'drive' ? w.manual.input : null);
  }

  modeChanged(m: Mode) {
    this.el.querySelector('.c-glance-label')!.textContent = LABEL[m];
  }

  /** the network card, opened as a click on it opens it */
  private open() {
    this.refs.brain.click();
  }
}

/** the glance, once the page has one (src/ui/hud.ts makes it; src/main.ts feeds it) */
export let glance: Glance | null = null;

export function createGlance(root: HTMLElement, refs: Record<string, HTMLElement>) {
  root.insertAdjacentHTML('beforeend', `
  <aside class="c-glance" aria-label="The network's view">
    <button class="c-glance-head" aria-haspopup="true"><span class="c-glance-label">${LABEL.autopilot}</span><span class="c-glance-more">Open</span></button>
    <div class="c-glance-scope"></div>
    <p class="c-glance-read"><span data-g="steer">Steering straight on</span><span data-g="pedal">Coasting</span></p>
    <p class="c-glance-read c-glance-mine" data-g="mine"></p>
  </aside>`);
  glance = new Glance(root.querySelector<HTMLElement>('.c-glance')!, refs);
  return glance;
}
