// What the interface of ?v=next does by itself, beside what the app drives through the refs: the title over the
// live city and its hand-over to the drive, the wheel passing between you and the network, the loader's plan, the
// network's view, the menu, the keys that belong to the interface, the sound cues, and the way out (Esc and Back).
import type { CityMap } from '../city/build.worker';
import type { CameraRig } from '../render/cameraRig';
import type { Destination, Mode, World, WorldEvent } from '../sim/world';
import { Cues } from './cues';
import { showPlanOnLoader } from './loader';
import { Plan } from './plan';
import { Scope } from './scope';

const params = new URLSearchParams(location.search);
/** the title is skipped for review frames and measurements (?still, ?cam), and on ?intro=0 */
const NO_TITLE = params.has('still') || params.has('cam') || params.get('intro') === '0';
const FX = params.get('fx') !== '0';

/** the title's camera: this far from the car, this high, and turned this far round from behind it (rad) */
const TITLE_CAM = { d: 12.5, p: 1.32, turn: (152 * Math.PI) / 180 };
/**
 * The title's lens shift, as a share of the window: the car stands right of the word on a wide window and above it
 * on a tall one. Within what the view's culling allows (src/render/cull.ts opens its frustum 7 degrees a side).
 */
const TITLE_SHIFT = { wide: [0.15, 0], tall: [0, 0.16] } as const;
/** how fast the lens comes back to the middle once the title is left (1/s) */
const SHIFT_BACK = 2.4;
/**
 * On a phone held upright the car stands this much higher (share of the window), so the drive at the foot of the
 * page never covers it and the road ahead stays open above it (src/ui/phone.css).
 */
const PHONE_UPRIGHT_LIFT = 0.11;
const upright = matchMedia('(max-width: 760px) and (orientation: portrait)');
/** frames for review (?still, ?cam) keep the camera's own lens */
const REVIEW = params.has('still') || params.has('cam');
/** how long the camera takes to come round to the title's angle, and how far it then sways (rad) and how slowly (s) */
const TITLE_SWING_S = 4.5;
const TITLE_SWAY = 0.32;
const TITLE_SWAY_S = 26;
/** how sharp the loader's plan is drawn (canvas pixels per metre) */
const PLAN_PPM_DESKTOP = 0.5;
const PLAN_PPM_PHONE = 0.34;

const DRIVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const ease = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));

export interface ShellApi {
  world: World;
  rig: CameraRig;
  landmarks: Destination[];
  setMode(m: Mode): void;
  caption(title: string, sub?: string, warn?: boolean): void;
  /** the follow camera of Autopilot: its distance and tilt */
  chase: { d: number; p: number };
  /** the car's own sound: on or off (the app's M) */
  toggleSound(): void;
  soundOn(): boolean;
}

export let shell: Shell | null = null;

export function createShell(refs: Record<string, HTMLElement>) {
  shell = new Shell(refs);
  return shell;
}

class Shell {
  readonly cues = new Cues();
  private api: ShellApi | null = null;
  private plan: Plan | null = null;
  private scope: Scope;
  private titling = false;
  private titleT = 0;
  private titleFrom = 0;
  /** the lens shift now and where it is going (share of the window) */
  private shift = 0;
  private shiftGoal = 0;
  /** the lens as last set: x, y (px) and the window's size */
  private lensAt = '';
  private mode: Mode = 'autopilot';

  constructor(private r: Record<string, HTMLElement>) {
    this.scope = new Scope({ steer: r.scSteer, pedal: r.scPedal, mine: r.scMine });
    r.scope.prepend(this.scope.svg);
    this.brandHead();
    this.panels();
    this.history();
    // (?phone=a, b or c: one of three menus to try on a phone, src/ui/phone-proto.ts; without it nothing of it loads)
    const study = params.get('phone');
    if (study && /^[abc]$/.test(study)) void import('./phone-proto').then((m) => m.study(study as 'a' | 'b' | 'c'));
  }

  /** the tab's icon, manifest, colour and description (the classic app's head is left as it was) */
  private brandHead() {
    const link = (rel: string, href: string, type?: string) => {
      const l = document.createElement('link');
      l.rel = rel;
      l.href = new URL(href, document.baseURI).href;
      if (type) l.type = type;
      document.head.append(l);
    };
    link('icon', 'brand/favicon.svg', 'image/svg+xml');
    link('apple-touch-icon', 'brand/app-icon-180.png');
    link('manifest', 'brand/site.webmanifest');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#efe8da');
    document.querySelector('meta[name="description"]')?.setAttribute('content', 'Central Milan built from the map, driven by a small network evolved on its streets. Ride along, or take the wheel.');
  }

  /** "Where to" and the network open from their headings; one at a time */
  private panels() {
    const { r } = this;
    const toggle = (head: HTMLElement, box: HTMLElement, open?: boolean) => {
      const on = open ?? head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(on));
      box.classList.toggle('c-open', on);
      return on;
    };
    r.whereToggle.addEventListener('click', () => { if (toggle(r.whereToggle, r.where)) toggle(r.netToggle, r.brain, false); });
    r.netToggle.addEventListener('click', () => { if (toggle(r.netToggle, r.brain)) toggle(r.whereToggle, r.where, false); });
    // (a place picked from the list closes it)
    r.line.addEventListener('click', (e) => { if ((e.target as Element).closest('button')) toggle(r.whereToggle, r.where, false); });
    this.closePanels = () => {
      const was = r.where.classList.contains('c-open') || r.brain.classList.contains('c-open');
      toggle(r.whereToggle, r.where, false); toggle(r.netToggle, r.brain, false);
      return was;
    };
  }
  private closePanels: () => boolean = () => false;

  /** Every sheet (the menu, About, the Model card) is a step in the page's history: Back closes it, as Esc does. */
  private history() {
    // one step in the history while any sheet is open: going from one sheet to another (the menu to About) keeps
    // that step, so Back still leaves the sheet and not the page
    let pushed = false, shown: HTMLDialogElement | null = null;
    const open = () => document.querySelector<HTMLDialogElement>('dialog.c-sheet[open]');
    new MutationObserver(() => {
      const now = open();
      if (now === shown) return;
      if (now) {
        if (!pushed) { history.pushState({ corsoSheet: 1 }, ''); pushed = true; }
        this.cues.play('choose');
      } else if (pushed) {
        pushed = false;
        if (history.state?.corsoSheet) history.back();
      }
      shown = now;
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    window.addEventListener('popstate', () => { if (!history.state?.corsoSheet) open()?.close(); });
    // a tap on the picture round a sheet closes it, as Esc and Back do (a click that lands on the dialog itself
    // came from its backdrop or its padding: only one outside its box counts)
    document.querySelectorAll<HTMLDialogElement>('dialog.c-sheet').forEach((d) => d.addEventListener('click', (e) => {
      if (e.target !== d) return;
      const b = d.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) d.close();
    }));
  }

  /** The map has been read: the plan is drawn on the loader, out from where the car starts. */
  map(map: CityMap, start: readonly [number, number], phone: boolean) {
    if (this.plan) return;
    const bounds = map.meta.bounds.map((v) => v / 10);
    this.plan = new Plan(map.houses, bounds, start, phone ? PLAN_PPM_PHONE : PLAN_PPM_DESKTOP);
    const loader = this.r.loader;
    if (loader?.isConnected && !loader.classList.contains('done')) showPlanOnLoader(loader, this.plan, this.r.loadBar);
  }

  /** The app is running: what the interface needs from it. */
  attach(api: ShellApi) {
    this.api = api;
    const { r } = this;
    api.world.on((e: WorldEvent) => {
      if (e.type === 'arrived') this.cues.play('arrived');
      else if (e.type === 'crashed') this.cues.play('incident');
    });
    r.wheelBtn.addEventListener('click', () => this.passWheel());
    r.menuBtn.addEventListener('click', () => this.openMenu());
    this.menu();
    // the title's choices
    r.title.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => this.endTitle(b.dataset.go as Mode)));
    // the street under the canvas is the user's at once: a drag, a wheel or a click ends the title
    const canvas = document.getElementById('scene');
    const handOver = () => { if (this.titling) this.endTitle('autopilot'); };
    canvas?.addEventListener('pointerdown', handOver);
    canvas?.addEventListener('wheel', handOver, { passive: true });
    // a mode button clicked by mouse gives the keys back to the drive; by keyboard it keeps the focus
    r.modes.addEventListener('click', (e) => { if ((e as MouseEvent).detail > 0) (document.activeElement as HTMLElement | null)?.blur?.(); });
    window.addEventListener('keydown', (e) => this.key(e));
    this.mode = api.world.mode;
    this.wheelLine();
  }

  // ------------------------------------------------------------------ the title

  /** The picture is handed over: the title over the live city, or straight to the drive. */
  reveal() {
    // (the app marks itself ready right after this: nothing here may stop that)
    try { this.showTitle(); } catch (e) { console.error(e); this.titling = false; document.body.classList.remove('titling'); this.live(); }
  }

  private showTitle() {
    if (NO_TITLE || !this.api || this.api.world.mode !== 'autopilot') { this.live(); return; }
    this.titling = true;
    this.titleT = 0;
    this.titleFrom = 0;
    document.body.classList.add('titling');
    this.r.title.hidden = false;
    this.api.rig.frame(TITLE_CAM.d, TITLE_CAM.p);
    this.shiftGoal = 1;
  }

  /** Leaves the title for `m`: everything acts at once; the word's move to its corner is the only thing left to play. */
  private endTitle(m: Mode) {
    if (!this.titling || !this.api) return;
    this.titling = false;
    this.shiftGoal = 0;
    const { rig, chase } = this.api;
    rig.follow();
    rig.frame(chase.d, chase.p);
    // (a new mode sounds its own cue: modeChanged)
    if (m !== this.api.world.mode) this.api.setMode(m); else this.cues.play('choose');
    this.settleWord();
    document.body.classList.remove('titling');
    this.live();
  }

  /** the title's word travels into the corner and becomes the header's */
  private settleWord() {
    const word = this.r.titleWord, to = this.r.brandWord, title = this.r.title;
    const hide = () => { title.hidden = true; title.classList.remove('leaving'); };
    if (!FX || !word.animate) { hide(); return; }
    const a = word.getBoundingClientRect(), b = to.getBoundingClientRect();
    const k = b.height / a.height;
    title.classList.add('leaving');
    const move = word.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${k})`, opacity: 1, offset: 0.86 }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${k})`, opacity: 0 }],
      { duration: 900, easing: 'cubic-bezier(0.5, 0, 0.12, 1)', fill: 'forwards' },
    );
    move.onfinish = hide;
    move.oncancel = hide;
  }

  private live() {
    document.body.classList.add('live');
    this.r.title.setAttribute('aria-hidden', 'true');
    // the loader's plan has done its work with the dive; its canvas is let go
    this.plan = null;
  }

  // ------------------------------------------------------------------ per frame and per read-out

  /** Every frame, before the camera moves: the title's camera and its lens. */
  frame(dt: number, pose: { x: number; z: number; h: number }) {
    const api = this.api;
    if (!api) return;
    if (this.titling) {
      // round from behind the car to its front, then a slow sway: the car comes on toward the camera
      this.titleT += dt;
      const t = this.titleT, swing = ease(t / TITLE_SWING_S);
      const turn = this.titleFrom + (TITLE_CAM.turn - this.titleFrom) * swing + Math.sin((t / TITLE_SWAY_S) * Math.PI * 2) * TITLE_SWAY * swing;
      api.rig.setAzimuth(pose.h + turn);
    }
    if (this.shift || this.shiftGoal || this.lensAt || (upright.matches && !REVIEW)) this.lens(dt);
  }

  /** the camera's lens moved off centre (a view offset), so the car is not under the title's word */
  private lens(dt: number) {
    const cam = this.api!.rig.camera, w = innerWidth, h = innerHeight;
    const k = FX ? 1 - Math.exp(-dt * SHIFT_BACK) : 1;
    this.shift += (this.shiftGoal - this.shift) * k;
    if (Math.abs(this.shift - this.shiftGoal) < 0.002) this.shift = this.shiftGoal;
    // (the title's shift, and out of it the phone's resting lift)
    const s = this.shift, [tx, ty] = w > h ? TITLE_SHIFT.wide : TITLE_SHIFT.tall;
    const lift = upright.matches && !REVIEW ? PHONE_UPRIGHT_LIFT : 0;
    const x = Math.round(-tx * s * w), y = Math.round((ty * s + lift * (1 - s)) * h);
    const at = x || y ? `${x},${y},${w},${h}` : '';
    if (at === this.lensAt) return;
    this.lensAt = at;
    if (at) cam.setViewOffset(w, h, x, y, w, h);
    else cam.clearViewOffset();
  }

  /** With the app's read-outs, a few times a second: the network's view. */
  update() {
    const api = this.api;
    if (!api) return;
    const w = api.world, f = w.focus;
    if (!this.r.brain.classList.contains('c-open')) this.scope.update(f, w.mode === 'drive' ? w.manual.input : null);
  }

  // ------------------------------------------------------------------ the wheel

  /** The app's mode changed (by any way in): the wheel's line, the cue, the menu. */
  modeChanged(m: Mode) {
    const was = this.mode;
    this.mode = m;
    if (this.titling) this.endTitle(m);
    this.wheelLine();
    if (was !== m && (m === 'drive' || was === 'drive')) this.cues.play(m === 'drive' ? 'take' : 'give');
    document.querySelectorAll<HTMLElement>('[data-menu-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.menuMode === m)));
    this.r.netLabel.textContent = m === 'drive' ? 'The network, riding along' : m === 'evolve' ? 'The leading network' : 'The network\'s view';
  }

  private wheelLine() {
    const m = this.mode, r = this.r;
    r.wheel.dataset.who = m;
    r.wheelWho.textContent = m === 'drive' ? 'You drive' : 'The network drives';
    r.wheelDo.textContent = m === 'drive' ? 'Hand it back' : 'Take the wheel';
  }

  /** Enter, or the wheel's button: the car changes hands where it is, at the speed it is going. */
  private passWheel() {
    const api = this.api;
    if (!api) return;
    const to: Mode = api.world.mode === 'drive' ? 'autopilot' : 'drive';
    api.setMode(to);
    api.caption(to === 'drive' ? 'You have the wheel' : 'The network has the wheel', to === 'drive' ? 'Enter hands it back' : 'From where you left it');
  }

  // ------------------------------------------------------------------ keys

  private key(e: KeyboardEvent) {
    const api = this.api;
    if (!api || e.defaultPrevented && e.key !== 'Escape') return;
    const t = e.target as HTMLElement;
    if (t.closest('dialog[open], input, textarea, select')) return;
    const k = e.key.toLowerCase();
    const onControl = !!t.closest('button, a, summary');
    if (k === 'escape') {
      if (this.titling) { this.endTitle('autopilot'); return; }
      if (this.closePanels()) return;
      // (on the key's own press a new dialog would take its Escape as a request to close at once)
      e.preventDefault();
      window.setTimeout(() => this.openMenu());
      return;
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'enter' && !onControl) {
      if (this.titling) this.endTitle('autopilot');
      else if (api.world.mode !== 'evolve') this.passWheel();
      return;
    }
    if (DRIVE_KEYS.has(k)) {
      if (this.titling) { this.endTitle('drive'); return; }
      // in Autopilot a driving key takes the wheel there and then; the key itself is already held
      if (api.world.mode === 'autopilot') {
        api.setMode('drive');
        api.caption('You have the wheel', 'Enter hands it back');
      }
      return;
    }
    if (k === 'v') this.r.sensors.click();
  }

  // ------------------------------------------------------------------ the menu

  private openMenu() {
    const d = this.r.menu as HTMLDialogElement;
    if (d.open) return;
    this.syncMenu();
    d.showModal();
    // (opening moves focus to Close, which stands at the foot on a phone: the sheet still opens at its top)
    d.scrollTop = 0;
  }

  private syncMenu() {
    const { r } = this;
    r.menu.querySelectorAll<HTMLElement>('[data-menu-click]').forEach((b) => b.setAttribute('aria-pressed', r[b.dataset.menuClick!]?.getAttribute('aria-pressed') ?? 'false'));
    r.menu.querySelector('[data-menu-sound]')?.setAttribute('aria-pressed', String(this.api?.soundOn() ?? true));
  }

  private menu() {
    const { r } = this, api = this.api!;
    const d = r.menu as HTMLDialogElement;
    d.querySelectorAll<HTMLElement>('[data-menu-mode]').forEach((b) => b.addEventListener('click', () => { api.setMode(b.dataset.menuMode as Mode); d.close(); }));
    d.querySelectorAll<HTMLElement>('[data-menu-click]').forEach((b) => b.addEventListener('click', () => { r[b.dataset.menuClick!]?.click(); this.syncMenu(); }));
    d.querySelector('[data-menu-sound]')?.addEventListener('click', () => {
      api.toggleSound();
      this.cues.muted = !api.soundOn();
      this.syncMenu();
    });
    // (placing by a tap on the street: the view's own Place, with the menu out of the way)
    d.querySelector('[data-menu-place]')?.addEventListener('click', () => {
      d.close();
      if (r.place.getAttribute('aria-pressed') !== 'true') r.place.click();
    });
    d.querySelectorAll<HTMLElement>('[data-menu-open]').forEach((b) => b.addEventListener('click', () => {
      d.close();
      (b.dataset.menuOpen === 'model' ? r.modelBtn : r.aboutBtn).click();
    }));
    // the keyboard's way to place the car: any of the places, facing the way the camera looks
    const sel = r.putSelect as HTMLSelectElement;
    sel.innerHTML = api.landmarks.slice().sort((a, b) => a.label.localeCompare(b.label)).map((l) => `<option>${l.label.replace(/[&<>]/g, '')}</option>`).join('');
    r.putBtn.addEventListener('click', () => {
      const l = api.landmarks.find((x) => x.label === sel.value);
      if (!l) return;
      const { world, rig } = api;
      const cam = rig.camera.position;
      const name = world.placeHero(l.x, l.y, rig.target.x - cam.x, rig.target.z - cam.z);
      d.close();
      if (!name) { api.caption('No street there', 'Try another place', true); return; }
      if (world.mode === 'drive') world.manual.take(world.hero, world.time);
      rig.follow();
      r.follow.setAttribute('aria-pressed', 'true');
      api.caption(`Placed on ${name}`, world.mode === 'drive' ? 'Your wheel' : `Driving on to ${world.destination?.label ?? 'the next stop'}`);
    });
  }
}
