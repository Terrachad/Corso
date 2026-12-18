// Three studies for the phone's menu (?phone=a, b or c), for the owner to choose from before one is built. Each is a
// throwaway element whose controls press the interface's own buttons; nothing else is wired, and without ?phone=
// none of it loads.
//   A  Pause: a game's pause screen over the stopped, blurred city; each choice opens its own page.
//   B  Corner arc: one disc at the thumb's corner fans out four; View and Where to fan out their own.
//   C  Edge drawer: a tab on the right edge pulls out a sheet of paper; four large choices open in place.
import './phone-proto.css';

export type Kind = 'a' | 'b' | 'c';
type Sub = '' | 'who' | 'where' | 'view';
type State = 'closed' | 'opening' | 'open' | 'closing';

const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const press = (s: string) => q(s)?.click();
const isOn = (s: string, attr = 'aria-pressed') => q(s)?.getAttribute(attr) === 'true';
const mode = () => document.body.dataset.mode ?? 'autopilot';
const places = () => [...document.querySelectorAll<HTMLButtonElement>('[data-ref=line] button')];
const text = (s: string) => q(s)?.textContent?.trim() ?? '';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const milano = () => (window as unknown as { __milano?: { hold?: (v: boolean) => void } }).__milano;

// what a phone needs, and nothing else: who drives, where to, what to see, and the story
const VIEWS = [
  { key: 'overview', label: 'City view', short: 'City' },
  { key: 'night', label: 'Night', short: 'Night' },
  { key: 'sensors', label: 'Rays on the street', short: 'Rays' },
  { key: 'network', label: "The network's view", short: 'Network' },
  { key: 'sound', label: 'Sound', short: 'Sound' },
];
const viewOn = (k: string) =>
  k === 'network' ? isOn('[data-ref=netToggle]', 'aria-expanded') : k === 'sound' ? isOn('[data-menu-sound]') : isOn(`[data-ref=${k}]`);
const viewDo = (k: string) =>
  k === 'network' ? press('[data-ref=netToggle]') : k === 'sound' ? press('[data-menu-sound]') : press(`[data-ref=${k}]`);
const whoWord = () => (mode() === 'drive' ? 'You drive' : 'The network');
const viewWord = () => [viewOn('overview') ? 'City view' : 'Following', viewOn('night') ? 'night' : 'day', viewOn('sound') ? 'sound on' : 'sound off'].join(' · ');

const who = () => `
  <div class="ph-who" role="group" aria-label="Who drives">
    <button data-ph-who="autopilot"><b>Autopilot</b><span>The network drives, you watch</span></button>
    <button data-ph-who="drive"><b>Drive</b><span>You take the wheel</span></button>
  </div>`;
const placeItems = () => places().map((b, i) => `<li><button data-ph-place="${i}">${esc(b.textContent ?? '')}</button></li>`).join('');
const where = () => `<ul class="ph-where" aria-label="Places">${placeItems()}</ul>`;
const view = (short = false) => `
  <div class="ph-view" role="group" aria-label="View">${VIEWS.map((v) => `<button data-ph-view="${v.key}" aria-pressed="false"><b>${short ? v.short : v.label}</b><i></i></button>`).join('')}</div>`;

const MARKUP: Record<Kind, () => string> = {
  a: () => `
    <button class="ph-trigger" data-ph="open" aria-haspopup="dialog">Pause</button>
    <div class="ph-sheet" role="dialog" aria-modal="true" aria-label="Paused">
      <div class="ph-veil"></div>
      <div class="ph-a-body">
        <div class="ph-a-top"><p class="ph-a-word">Paused</p><p class="ph-a-here" data-ph-here></p></div>
        <nav class="ph-a-list">
          <button class="ph-a-row ph-a-go" data-ph="close"><b>Carry on</b></button>
          <button class="ph-a-row" data-ph-sub="who"><b>Who drives</b><span data-ph-val="who"></span></button>
          <button class="ph-a-row" data-ph-sub="where"><b>Where to</b><span data-ph-val="where"></span></button>
          <button class="ph-a-row" data-ph-sub="view"><b>View</b><span data-ph-val="view"></span></button>
          <button class="ph-a-row ph-a-about" data-ph-about><b>About Corso</b></button>
        </nav>
        <section class="ph-a-page" data-page="who"><button class="ph-back" data-ph-sub="">Back</button><h2>Who drives</h2>${who()}</section>
        <section class="ph-a-page" data-page="where"><button class="ph-back" data-ph-sub="">Back</button><h2>Where to</h2>${where()}</section>
        <section class="ph-a-page" data-page="view"><button class="ph-back" data-ph-sub="">Back</button><h2>View</h2>${view()}</section>
      </div>
    </div>`,
  b: () => `
    <div class="ph-sheet" aria-label="Menu">
      <div class="ph-veil" data-ph="close"></div>
      <div class="ph-ring ph-ring-main">
        <button class="ph-disc" style="--i:0" data-ph-flip><b data-ph-val="flip"></b></button>
        <button class="ph-disc" style="--i:1" data-ph-sub="where"><b>Where</b></button>
        <button class="ph-disc" style="--i:2" data-ph-sub="view"><b>View</b></button>
        <button class="ph-disc" style="--i:3" data-ph-about><b>About</b></button>
      </div>
      <div class="ph-ring ph-ring-view">${VIEWS.map((v, i) => `<button class="ph-disc" style="--i:${i}" data-ph-view="${v.key}" aria-pressed="false"><b>${v.short}</b></button>`).join('')}</div>
      <div class="ph-b-where">${where()}</div>
    </div>
    <button class="ph-trigger" data-ph="toggle" aria-expanded="false"><b data-ph-val="disc">Menu</b></button>`,
  c: () => `
    <button class="ph-trigger" data-ph="open" aria-haspopup="dialog"><b>Menu</b></button>
    <div class="ph-sheet" role="dialog" aria-modal="true" aria-label="Menu">
      <div class="ph-veil" data-ph="close"></div>
      <aside class="ph-c-drawer">
        <header class="ph-c-head"><p><em>Corso</em> Milano</p><button class="ph-c-close" data-ph="close">Close</button></header>
        <section class="ph-c-sec" data-sec="who"><button class="ph-c-row" data-ph-sub="who"><b>Who drives</b><span data-ph-val="who"></span></button><div class="ph-c-in">${who()}</div></section>
        <section class="ph-c-sec" data-sec="where"><button class="ph-c-row" data-ph-sub="where"><b>Where to</b><span data-ph-val="where"></span></button><div class="ph-c-in">${where()}</div></section>
        <section class="ph-c-sec" data-sec="view"><button class="ph-c-row" data-ph-sub="view"><b>View</b><span data-ph-val="view"></span></button><div class="ph-c-in">${view()}</div></section>
        <section class="ph-c-sec"><button class="ph-c-row" data-ph-about><b>About</b><span>How it was made</span></button></section>
      </aside>
    </div>`,
};

class Study {
  root: HTMLElement | null = null;
  kind: Kind = 'a';

  use(kind: Kind) {
    this.root?.remove();
    document.body.classList.remove('ph-a', 'ph-b', 'ph-c');
    document.body.classList.add('ph', `ph-${kind}`);
    this.kind = kind;
    const root = document.createElement('div');
    root.className = `ph-m ph-m-${kind}`;
    root.dataset.state = 'closed';
    root.dataset.sub = '';
    root.innerHTML = MARKUP[kind]();
    root.addEventListener('click', (e) => this.tap(e));
    document.body.append(root);
    this.root = root;
    this.sync();
    return kind;
  }

  /** Sets one state for a still: closed, opening, open or closing, with a sub-choice open or not. */
  set(state: State, sub: Sub = '') {
    const r = this.root!;
    r.classList.add('ph-still');
    r.dataset.state = state;
    r.dataset.sub = sub;
    this.sync();
    if (this.kind === 'a') milano()?.hold?.(state !== 'closed');
    // (arrivals still running are finished, so the still shows the state and not a fade on its way; endless ones stay)
    document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* endless */ } });
    return `${state} ${sub}`.trim();
  }

  open() { const r = this.root!; r.classList.remove('ph-still'); r.dataset.state = 'open'; if (this.kind === 'a') milano()?.hold?.(true); this.sync(); }
  close() { const r = this.root!; r.classList.remove('ph-still'); r.dataset.state = 'closed'; r.dataset.sub = ''; if (this.kind === 'a') milano()?.hold?.(false); this.sync(); }
  sub(s: Sub) { const r = this.root!; r.dataset.sub = r.dataset.sub === s && this.kind === 'c' ? '' : s; this.sync(); }

  private tap(e: Event) {
    const t = (e.target as Element).closest<HTMLElement>('button, .ph-veil');
    if (!t) return;
    const d = t.dataset;
    if (d.ph === 'open') this.open();
    else if (d.ph === 'close') this.close();
    else if (d.ph === 'toggle') { if (this.root!.dataset.sub) this.sub(''); else if (this.root!.dataset.state === 'open') this.close(); else this.open(); }
    else if (d.phSub !== undefined) this.sub(d.phSub as Sub);
    else if (d.phWho) { if (d.phWho !== mode()) press(`.c-modes [data-mode=${d.phWho}]`); this.close(); }
    else if (d.phFlip !== undefined) { press(`.c-modes [data-mode=${mode() === 'drive' ? 'autopilot' : 'drive'}]`); this.close(); }
    else if (d.phPlace) { places()[Number(d.phPlace)]?.click(); this.close(); }
    else if (d.phView) { viewDo(d.phView); if (d.phView === 'network') this.close(); }
    else if (d.phAbout !== undefined) { this.close(); press('[data-ref=aboutBtn]'); }
    this.sync();
  }

  /** Brings the choices' words and states up to date with the interface. */
  sync() {
    const r = this.root;
    if (!r) return;
    const set = (k: string, v: string) => r.querySelectorAll<HTMLElement>(`[data-ph-val=${k}]`).forEach((el) => { el.textContent = v; });
    set('who', whoWord());
    set('where', text('[data-ref=dest]') || 'Choose a place');
    set('view', viewWord());
    set('flip', mode() === 'drive' ? 'Ride along' : 'Drive');
    r.querySelectorAll<HTMLElement>('[data-ph-here]').forEach((el) => { el.textContent = `${text('[data-ref=street]')} · ${whoWord()}`; });
    r.querySelectorAll<HTMLElement>('[data-ph-who]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.phWho === mode())));
    r.querySelectorAll<HTMLElement>('[data-ph-view]').forEach((b) => b.setAttribute('aria-pressed', String(viewOn(b.dataset.phView!))));
    // (the places arrive with the map, after the study is built)
    r.querySelectorAll<HTMLElement>('.ph-where').forEach((ul) => { if (ul.children.length !== places().length) ul.innerHTML = placeItems(); });
    const here = text('[data-ref=dest]');
    r.querySelectorAll<HTMLElement>('[data-ph-place]').forEach((b) => b.setAttribute('aria-current', String(b.textContent === here)));
    const open = r.dataset.state === 'open' || r.dataset.state === 'opening';
    r.querySelector<HTMLElement>('.ph-trigger')?.setAttribute('aria-expanded', String(open));
    set('disc', !open ? 'Menu' : r.dataset.sub ? 'Back' : 'Close');
    // (an opened choice shows itself: the drawer scrolls to it, the arc's places start at the thumb)
    const sec = r.querySelector<HTMLElement>(`.ph-c-sec[data-sec='${r.dataset.sub}']`);
    const drawer = r.querySelector<HTMLElement>('.ph-c-drawer');
    if (drawer) drawer.scrollTop = sec ? sec.offsetTop - (drawer.querySelector<HTMLElement>('.ph-c-head')?.offsetHeight ?? 0) - 6 : 0;
    const arc = r.querySelector<HTMLElement>('.ph-b-where .ph-where');
    if (arc) arc.scrollTop = arc.scrollHeight;
  }
}

export function study(kind: Kind) {
  const s = new Study();
  s.use(kind);
  (window as unknown as { __study: Study }).__study = s;
}
