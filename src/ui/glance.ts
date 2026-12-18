// The network's view, small, in a corner of the page: its seven rays, the cars it sees along them, the route it holds
// and its two answers, live (./scope.ts). A tap opens the network card, as the Network button does on a phone.
import './glance.css';
import type { Mode, World } from '../sim/world';
import { Scope } from './scope';

const LABEL: Record<Mode, string> = { autopilot: 'The network\'s view', drive: 'The network, riding along', evolve: 'The leading network' };

class Glance {
  private world: World | null = null;
  private scope: Scope;

  constructor(private el: HTMLElement, private refs: Record<string, HTMLElement>) {
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    this.scope = new Scope({ steer: q('[data-g=steer]'), pedal: q('[data-g=pedal]'), mine: q('[data-g=mine]') });
    q('.c-glance-scope').append(this.scope.svg);
    el.addEventListener('click', () => this.open());
  }

  attach(world: World) {
    this.world = world;
  }

  /** With the app's read-outs, a few times a second; not while the card it opens shows the whole network. */
  update() {
    const w = this.world;
    if (!w || document.body.classList.contains('show-brain') || this.refs.brain.classList.contains('c-open')) return;
    this.scope.update(w.focus, w.mode === 'drive' ? w.manual.input : null);
  }

  modeChanged(m: Mode) {
    this.el.querySelector('.c-glance-label')!.textContent = LABEL[m];
  }

  /** the network card: by the Network button where the page has one (a phone), or the card itself */
  private open() {
    const views = this.refs.overview.parentElement;
    const button = [...(views?.children ?? [])].find((b) => (b as HTMLElement).textContent === 'Network' && !(b as HTMLElement).hidden) as HTMLElement | undefined;
    (button ?? this.refs.brain).click();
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
