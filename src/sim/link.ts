// The page's side of the simulation's own thread (src/sim/sim.worker.ts): the page keeps its World, built the same way
// and from the same seed, as a mirror of the worker's. Everything that draws or reads the simulation reads that
// mirror as it always has; the worker steps the real world and each snapshot (src/sim/snapshot.ts) is written into
// the mirror at the step it belongs to.
//
// The page runs one step behind the worker: when the page's clock reaches step n it takes in step n - 1 and asks for
// step n, which the worker then has a whole step's time to make. So what the page does at a moment (a command, the
// car you drive) reaches the worker at the very step it would have reached the world on the page, and a seed gives
// the same city with the worker as without it; the cars are drawn a step (33 ms) later than they were.
//
// What the page does to the world it also does to its mirror at once (a car put down, a new destination, a mode), so
// it sees the result without waiting; the worker's version replaces it a few milliseconds later (`flush` waits for
// that). The car you drive is driven on the page and its pose sent with each ask; the page takes the worker's pose
// for it only when the worker itself put it down (after a crash).
import { World, STEP, type Destination } from './world';
import { PARKED_IDS } from './parking';
import { SnapReader, checksum, type Snap } from './snapshot';
import type { FromSim, ToSim, SimInit, Place, Cmd } from './sim.worker';

export class SimLink {
  private worker: Worker;
  private reader: SnapReader;
  private queue = new Map<number, Snap & { ms: number }>();
  /** the step the mirror shows, and the last one asked for */
  private applied = 0;
  private asked = 0;
  private ready = false;
  /** off: the worker failed or disagreed; the page steps its own world as before */
  private off = false;
  private turboOn = false;
  private turboEnd = false;
  private seq = 0;
  private answered = 0;
  /** commands the page ran on its mirror too: their events are the page's own, their placement its own */
  private localCmds = new Map<number, string>();
  private pushes: number[] = [];
  private shoves: number[] = [];
  private waiters: (() => void)[] = [];
  private applying = false;
  /** inside a command the page runs on its mirror (what it sets there is part of that command) */
  private inLocal = false;
  private dest: Destination | null = null;
  private readonly hero = new Array<number>(9).fill(0);
  private readonly origStep: (dt?: number) => boolean;
  /** the page's world after its start, to compare with the worker's */
  private check = 0;
  readonly stats = { steps: 0, holds: 0, workerMs: 0, workerMax: 0, applyMs: 0, applyMax: 0, initMs: 0, failed: '' as string };

  constructor(private w: World, init: SimInit) {
    this.reader = new SnapReader(w);
    this.origStep = w.step.bind(w);
    const W = w as any;
    // (the page's world is never stepped: the worker's snapshots move it)
    w.step = () => this.step();
    // (what the page does to the world: on the mirror at once, and in the worker at the same step)
    for (const name of ['placeHero', 'goTo', 'setMode', 'adopt'] as const) {
      const f = W[name].bind(w);
      W[name] = (...a: any[]) => {
        this.inLocal = true;
        let r;
        try { r = f(...a); } finally { this.inLocal = false; }
        if (!this.off) this.cmd(name, name === 'goTo' ? [this.place(a[0])] : name === 'adopt' ? [a[0].toJSON()] : a, true);
        return r;
      };
    }
    // (the evolution's own steps are the worker's: the page only asks)
    for (const name of ['startEvolution', 'endGeneration'] as const) {
      const f = W[name].bind(w);
      W[name] = (...a: any[]) => (this.off ? f(...a) : this.cmd(name, a, false));
    }
    const setCount = w.traffic.setCount.bind(w.traffic);
    w.traffic.setCount = (n: number) => { setCount(n); if (!this.off) this.cmd('setCount', [n], true); };
    // (the traffic is put down by the worker alone: on the mirror these would only show a different scatter for a frame)
    const clearAround = w.traffic.clearAround.bind(w.traffic), scatter = w.traffic.scatter.bind(w.traffic);
    w.traffic.clearAround = (...a) => { if (this.off) clearAround(...a); };
    w.traffic.scatter = (...a) => { if (this.off) scatter(...a); };
    // (the destination a helper sets by hand)
    this.dest = w.destination;
    Object.defineProperty(w, 'destination', {
      configurable: true,
      get: () => this.dest,
      set: (d: Destination | null) => { this.dest = d; if (!this.applying && !this.inLocal && !this.off) this.cmd('destination', [d ? this.place(d) : null], true); },
    });
    // (the car you drive pushes the traffic's cars and shoves parked ones: sent with the next ask)
    for (const name of ['onShove', 'onPush'] as const) {
      let fn: any = (w.manual as any)[name];
      Object.defineProperty(w.manual, name, {
        configurable: true,
        get: () => fn,
        set: (g: any) => {
          fn = !g ? g : name === 'onShove'
            ? (id: number, x: number, y: number, h: number) => { g(id, x, y, h); if (id >= PARKED_IDS) this.shoves.push(id, x, y, h); }
            : (id: number, dv: number) => { g(id, dv); this.pushes.push(id, dv); };
        },
      });
    }
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromSim>) => this.take(e.data);
    this.worker.onerror = (e) => this.fail(`worker error: ${e.message}`);
    this.check = checksum(w);
    this.send({ t: 'init', init });
  }

  private send(m: ToSim, transfer: Transferable[] = []) { this.worker.postMessage(m, transfer); }

  private place(d: Destination): Place {
    const lm = this.w.landmarks.indexOf(d);
    return lm >= 0 ? { lm } : { x: d.x, y: d.y, label: d.label };
  }

  private cmd(name: string, args: unknown[], local: boolean) {
    const seq = ++this.seq;
    if (local) this.localCmds.set(seq, name);
    this.send({ t: 'cmd', seq, name, args, local } as Cmd);
  }

  private fail(why: string) {
    if (this.off) return;
    this.off = true;
    this.stats.failed = why;
    console.warn(`the simulation runs on the page: ${why}`);
    this.worker.terminate();
    for (const f of this.waiters.splice(0)) f();
  }

  private take(m: FromSim) {
    if (this.off) return;
    if (m.t === 'error') return this.fail(m.message);
    if (m.t === 'ready') {
      this.stats.initMs = m.ms;
      // (the same map, calls and seed must give the same world: if not, the page keeps its own)
      if (m.check !== this.check) return this.fail(`the worker's world differs (${m.check} against ${this.check})`);
      this.ready = true;
      return;
    }
    this.reader.receive(m.meta);
    this.stats.workerMs += (m.ms - this.stats.workerMs) * 0.05;
    this.stats.workerMax = Math.max(this.stats.workerMax, m.ms);
    if (m.cmd || m.turbo || this.turboEnd) {
      // (a command's result, or Max's latest: in at once)
      for (const q of this.queue.values()) this.apply(q, true);
      this.queue.clear();
      // (a change of mode answered: the car you are to drive is taken where the world has it at that step, a step on
      // from the mirror's; from then on the page drives it)
      this.apply(m, false, this.localCmds.get(m.cmd) === 'setMode');
      if (m.cmd) { this.answered = m.cmd; this.localCmds.delete(m.cmd); }
      if (this.turboEnd && !m.turbo) { this.turboEnd = false; this.asked = this.applied; }
      if (m.cmd >= this.seq) for (const f of this.waiters.splice(0)) f();
      return;
    }
    this.queue.set(m.k, m);
  }

  /** Writes a snapshot into the mirror and says its events. `quiet`: a step passed over (only its events). */
  private apply(s: Snap & { ms?: number }, quiet: boolean, takeCar = false) {
    const t0 = performance.now();
    this.applying = true;
    let events;
    try {
      events = quiet ? [] : this.reader.apply(s, this.w.mode === 'drive' && !takeCar, (by) => by > 0 && this.localCmds.has(by));
    } finally { this.applying = false; }
    if (!quiet) {
      this.applied = s.k;
      this.dest = this.w.destination;
      // the bodies the car you drive meets (src/sim/handling.ts), as the world's step leaves them
      if (this.w.mode === 'drive') this.fillObstacles();
    }
    // (a passed-over step's own events are still said, in order)
    const said = quiet ? this.reader.events(s.meta) : events!;
    for (const e of said) (this.w as any).emit(e);
    const ms = performance.now() - t0;
    this.stats.applyMs += (ms - this.stats.applyMs) * 0.05;
    this.stats.applyMax = Math.max(this.stats.applyMax, ms);
  }

  private fillObstacles() {
    const w = this.w, o = w.obstacles, h = w.hero;
    o.clear();
    o.add(h);
    for (const c of w.traffic.cars) if (c.active) o.add(c);
    w.parked?.addNear(o, h.x, h.y, 140);
    w.trams?.addTo(o);
  }

  /**
   * The page's step: takes in the step asked for last and asks for the next. False when that step is not here yet
   * (the worker is slow, or not started): the page then draws what it has and tries again next frame.
   */
  step(): boolean {
    if (this.off) return this.origStep(STEP);
    if (this.turboOn) { this.turboOn = false; this.turboEnd = true; this.send({ t: 'turbo', on: false }); }
    if (!this.ready || this.turboEnd) return false;
    if (this.asked > this.applied) {
      const s = this.queue.get(this.asked);
      if (!s) { this.stats.holds++; return false; }
      for (const [k, q] of this.queue) if (k < this.asked) this.apply(q, true);
      this.queue.clear();
      this.apply(s, false);
    }
    this.stats.steps++;
    this.ask(this.applied + 1);
    return true;
  }

  private ask(to: number) {
    const w = this.w, c = w.hero.car, p = this.hero;
    let hero: number[] | null = null;
    if (w.mode === 'drive') { p[0] = c.x; p[1] = c.y; p[2] = c.h; p[3] = c.v; p[4] = c.px; p[5] = c.py; p[6] = c.ph; p[7] = c.wheel; p[8] = c.odo; hero = p; }
    this.send({ t: 'ask', to, hero, placedSeen: this.reader.placedSeen, metres: w.manual.takeMetres(), pushes: this.pushes, shoves: this.shoves });
    this.pushes = []; this.shoves = [];
    this.asked = to;
  }

  /** Max (Evolve): the worker runs as fast as it can; each frame shows the latest step it has sent. */
  turbo() {
    if (this.off) { const t0 = performance.now(); let n = 0; while (performance.now() - t0 < 11 && n < 2000) { this.origStep(STEP); n++; } return; }
    if (!this.ready) return;
    if (!this.turboOn && !this.turboEnd) { this.turboOn = true; this.send({ t: 'turbo', on: true }); }
  }

  /** Resolves once the worker has answered every command sent so far (a helper that puts the car down, then looks). */
  flush(): Promise<void> {
    if (this.off || this.answered >= this.seq) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  get running() { return !this.off; }
  /** steps the mirror shows, the worker has made and is asked for */
  get at() { return { applied: this.applied, asked: this.asked, queued: this.queue.size }; }
}
