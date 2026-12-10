import type * as THREE from 'three';

/**
 * What a frame costs, pass by pass (?v=next, desktop tier): GPU time from timer queries, draw calls and
 * triangles from the renderer's own counters.
 *
 * A timer query cannot be nested, so the frame is cut into segments that follow one another: `mark(name)` ends
 * the running segment and starts the next. The frame's GPU time is the sum of its segments. Results come back a
 * few frames late; a frame is published once every one of its queries has answered.
 */
export interface FrameRecord {
  /** GPU milliseconds per segment */
  gpu: Record<string, number>;
  /** draw calls and triangles per segment */
  calls: Record<string, number>;
  tris: Record<string, number>;
  /** sum of the segments (the reflection probe's faces left out: they are not drawn every frame) */
  total: number;
  /** milliseconds since the frame before (0 for the first) */
  dt: number;
  /** main-thread milliseconds, by name (set with `cpu`) */
  cpu: Record<string, number>;
}

interface Open { id: number; left: number; rec: FrameRecord; dead: boolean }

export class FrameStats {
  private ext: any;
  readonly supported: boolean;
  private running: { q: WebGLQuery; name: string; frame: Open } | null = null;
  private pending: { q: WebGLQuery; name: string; frame: Open }[] = [];
  private frame: Open;
  private nextId = 0;
  private name = '';
  private c0 = 0; private t0 = 0;
  private lastEnd = 0;
  /** smoothed GPU milliseconds a frame (probe left out), for the quality governor */
  ms = 0;
  /** smoothed per segment */
  readonly avg: Record<string, number> = {};
  /** a measurement is recording: callers add their main-thread parts and counters only while it is */
  detail = false;
  /** the last frames published, oldest first */
  readonly frames: FrameRecord[] = [];
  keep = 1200;
  /** the last finished frame's counters (available at once, unlike its GPU times) */
  last: FrameRecord | null = null;

  constructor(private gl: WebGL2RenderingContext, private info: THREE.WebGLInfo) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.supported = !!this.ext;
    info.autoReset = false;
    this.frame = this.open();
  }

  private open(): Open {
    return { id: this.nextId++, left: 0, rec: { gpu: {}, calls: {}, tris: {}, total: 0, dt: 0, cpu: {} }, dead: false };
  }

  /** the record of the frame being drawn (a caller may add to it after the frame has closed) */
  get open_() { return this.frame.rec; }

  /** the segment now running ('' between frames) */
  get current() { return this.name; }

  /** main-thread time of a named piece of the frame */
  cpu(name: string, ms: number) { this.frame.rec.cpu[name] = (this.frame.rec.cpu[name] ?? 0) + ms; }

  /** ends the running segment and starts `name` ('' : none) */
  mark(name: string) {
    const gl = this.gl, r = this.info.render;
    if (this.name) {
      const rec = this.frame.rec;
      rec.calls[this.name] = (rec.calls[this.name] ?? 0) + r.calls - this.c0;
      rec.tris[this.name] = (rec.tris[this.name] ?? 0) + r.triangles - this.t0;
    }
    if (this.running) {
      gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push(this.running);
      this.running = null;
    }
    this.name = name;
    this.c0 = r.calls; this.t0 = r.triangles;
    if (!name || !this.ext) return;
    // (a backlog means the driver is not answering: stop asking until it has)
    if (this.pending.length > 64) { this.frame.dead = true; return; }
    const q = gl.createQuery();
    if (!q) return;
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.running = { q, name, frame: this.frame };
    this.frame.left++;
  }

  /** closes the frame: its counters are final, its times follow */
  endFrame() {
    this.mark('');
    const now = performance.now();
    this.frame.rec.dt = this.lastEnd ? now - this.lastEnd : 0;
    this.lastEnd = now;
    this.last = this.frame.rec;
    const done = this.frame;
    this.frame = this.open();
    this.info.reset();
    if (done.left === 0) this.publish(done);
    this.poll();
  }

  private publish(f: Open) {
    if (f.dead) return;
    let total = 0;
    for (const k in f.rec.gpu) {
      if (k !== 'probe') total += f.rec.gpu[k];
      this.avg[k] = (this.avg[k] ?? f.rec.gpu[k]) + (f.rec.gpu[k] - (this.avg[k] ?? f.rec.gpu[k])) * 0.1;
    }
    f.rec.total = total;
    if (total > 0) this.ms += (total - this.ms) * 0.1;
    this.frames.push(f.rec);
    if (this.frames.length > this.keep) this.frames.splice(0, this.frames.length - this.keep);
  }

  private poll() {
    const gl = this.gl;
    while (this.pending.length) {
      const p = this.pending[0];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) p.frame.dead = true;
      else p.frame.rec.gpu[p.name] = (p.frame.rec.gpu[p.name] ?? 0) + (gl.getQueryParameter(p.q, gl.QUERY_RESULT) as number) / 1e6;
      gl.deleteQuery(p.q);
      this.pending.shift();
      if (--p.frame.left === 0 && p.frame !== this.frame) this.publish(p.frame);
    }
  }

  /** forgets the published frames (before a measurement) */
  clear() { this.frames.length = 0; }

  /** means and spread over the published frames */
  summary() {
    const F = this.frames, n = F.length;
    const out = { frames: n, gpu: {} as Record<string, number>, calls: {} as Record<string, number>, tris: {} as Record<string, number>, cpu: {} as Record<string, number>, gpuTotal: { mean: 0, p50: 0, p95: 0, max: 0 }, dt: { mean: 0, p50: 0, p95: 0, p99: 0, max: 0, over20: 0, over34: 0 } };
    if (!n) return out;
    const add = (into: Record<string, number>, from: Record<string, number>) => { for (const k in from) into[k] = (into[k] ?? 0) + from[k] / n; };
    for (const f of F) { add(out.gpu, f.gpu); add(out.calls, f.calls); add(out.tris, f.tris); add(out.cpu, f.cpu); }
    const q = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const tot = F.map((f) => f.total).sort((a, b) => a - b), dts = F.map((f) => f.dt).filter((v) => v > 0).sort((a, b) => a - b);
    out.gpuTotal = { mean: r2(tot.reduce((a, b) => a + b, 0) / n), p50: r2(q(tot, 0.5)), p95: r2(q(tot, 0.95)), max: r2(tot[n - 1]) };
    if (dts.length) out.dt = { mean: r2(dts.reduce((a, b) => a + b, 0) / dts.length), p50: r2(q(dts, 0.5)), p95: r2(q(dts, 0.95)), p99: r2(q(dts, 0.99)), max: r2(dts[dts.length - 1]), over20: dts.filter((v) => v > 20).length, over34: dts.filter((v) => v > 34).length };
    for (const o of [out.gpu, out.cpu]) for (const k in o) o[k] = r2(o[k]);
    for (const o of [out.calls, out.tris]) for (const k in o) o[k] = Math.round(o[k]);
    return out;
  }
}
