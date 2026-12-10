// What a load spends on the graphics card's side, read on the page itself (`?perf=load`; nothing is wrapped without it).
//
// A shader program costs the main thread nothing when it is made: the browser compiles and links it elsewhere. The
// thread pays when it first asks the program something (its link status, its uniforms) and has to wait for the link
// to end. This wraps the context's calls, times each, and keeps which program it waited for; `__loadReport()` then
// gives the programs by name with what each held the thread for, the totals by kind of call (queries, textures,
// buffers, draws), and the same cut by load mark, so a long stage says what it was made of.
//
// Long tasks are always listed (a buffered observer, no wrapping): `longTasks(sinceMs)` is the proof that nothing
// held the thread once the loader was on screen.

const asked = typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('perf') ?? '').split(',') : [];
export const LOAD_PROBE = asked.includes('load');

interface ProgramRec { n: number; made: number; linked: number; firstAsk: number; wait: number; calls: number; draws: number; ready: number; gl: WebGL2RenderingContext }
interface Ev { t: number; kind: string; ms: number; program: number }

const recs = new Map<WebGLProgram, ProgramRec>();
const events: Ev[] = [];
const totals: Record<string, { n: number; ms: number }> = {};
let current: ProgramRec | null = null;

const QUERY = ['getProgramParameter', 'getProgramInfoLog', 'getShaderParameter', 'getShaderInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation',
  'getUniformBlockIndex', 'getActiveUniforms', 'getActiveUniformBlockParameter', 'getActiveUniformBlockName', 'getUniformIndices'];
const KINDS: Record<string, string[]> = {
  compile: ['compileShader', 'shaderSource', 'linkProgram', 'createShader', 'attachShader'],
  texture: ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'compressedTexImage3D', 'compressedTexSubImage3D', 'generateMipmap'],
  buffer: ['bufferData', 'bufferSubData'],
  draw: ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer'],
  sync: ['readPixels', 'getError', 'finish', 'flush', 'clientWaitSync', 'getSyncParameter', 'getQueryParameter', 'checkFramebufferStatus', 'getParameter'],
};
const COMPLETION_STATUS = 0x91b1;

function add(kind: string, ms: number, program: ProgramRec | null) {
  const t = totals[kind] ?? (totals[kind] = { n: 0, ms: 0 });
  t.n++; t.ms += ms;
  if (ms >= 1) events.push({ t: performance.now() - ms, kind, ms, program: program ? program.n : -1 });
}

if (LOAD_PROBE && typeof WebGL2RenderingContext !== 'undefined') {
  const proto = WebGL2RenderingContext.prototype as any;
  const wrap = (name: string, kind: string, around?: (args: any[], ms: number, out: unknown) => ProgramRec | null) => {
    const real = proto[name];
    if (typeof real !== 'function') return;
    proto[name] = function (...args: any[]) {
      const t0 = performance.now();
      const out = real.apply(this, args);
      const ms = performance.now() - t0;
      add(kind, ms, around ? around(args, ms, out) : null);
      return out;
    };
  };
  const createProgram = proto.createProgram, status = proto.getProgramParameter;
  proto.createProgram = function () {
    const p = createProgram.call(this);
    if (p) recs.set(p, { n: recs.size, made: performance.now(), linked: 0, firstAsk: 0, wait: 0, calls: 0, draws: 0, ready: 0, gl: this });
    return p;
  };
  // (when each program's build ended, to 50 ms: asked of the browser without waiting, until the page is ready)
  const watch = setInterval(() => {
    for (const [p, r] of recs) if (!r.ready && status.call(r.gl, p, COMPLETION_STATUS)) r.ready = performance.now();
    if (document.body?.classList.contains('ready')) clearInterval(watch);
  }, 50);
  const useProgram = proto.useProgram;
  proto.useProgram = function (p: WebGLProgram | null) { current = p ? recs.get(p) ?? null : null; return useProgram.call(this, p); };
  for (const name of QUERY) wrap(name, 'query', (args, ms) => {
    const r = recs.get(args[0]) ?? null;
    // (asking whether the link has ended does not wait for it)
    if (!r || (name === 'getProgramParameter' && args[1] === COMPLETION_STATUS)) return r;
    if (!r.firstAsk) r.firstAsk = performance.now() - ms;
    r.wait += ms; r.calls++;
    return r;
  });
  for (const [kind, names] of Object.entries(KINDS)) for (const name of names) wrap(name, kind, (args) => {
    if (name === 'linkProgram') { const r = recs.get(args[0]) ?? null; if (r) r.linked = performance.now(); return r; }
    if (kind === 'draw' && current) current.draws++;
    return kind === 'draw' ? current : null;
  });
}

// ---- long tasks (always on: the observer is the browser's own, and costs nothing between tasks)
const tasks: { t: number; ms: number }[] = [];
try {
  new PerformanceObserver((list) => { for (const e of list.getEntries()) tasks.push({ t: Math.round(e.startTime), ms: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true });
} catch { /* no long-task timing in this browser */ }

/** tasks of 50 ms or more that began after `sinceMs` (the browser reports none shorter) */
export function longTasks(sinceMs = 0) {
  const list = tasks.filter((x) => x.t >= sinceMs);
  return { n: list.length, over200: list.filter((x) => x.ms > 200).length, worst: list.reduce((m, x) => Math.max(m, x.ms), 0), sum: list.reduce((s, x) => s + x.ms, 0), list };
}

/** names for the programs: three keeps `{ name, program }` in `renderer.info.programs` */
type Named = { name: string; program: WebGLProgram; cacheKey?: string }[];

/** The report (`window.__loadReport()`): see the head of this file. */
export function loadReport(named: Named | null, marks: { t: number; stage: string }[]) {
  const nameOf = new Map<number, string>();
  // (a material without a name is told by its key: the shader it is built on at the head, the material's own key at the tail)
  if (named) for (const p of named) {
    const r = recs.get(p.program);
    if (!r) continue;
    const key = p.cacheKey ?? '', head = key.split(',')[0].slice(0, 24), tail = key.slice(key.lastIndexOf(',', key.length - 2) + 1).slice(-44);
    nameOf.set(r.n, `${p.name || '-'} [${/^[a-z]+$/i.test(head) ? head : 'own shader'}${tail && tail !== head ? ' … ' + tail : ''}]`);
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  const programs = [...recs.values()].map((r) => ({ n: r.n, name: nameOf.get(r.n) ?? '(gone or not three\'s)', madeAt: Math.round(r.made), askedAt: Math.round(r.firstAsk), waitMs: round(r.wait), draws: r.draws, readyAt: Math.round(r.ready), buildMs: r.ready ? Math.round(r.ready - r.made) : null }));
  // by load mark: what was made and what was waited for between this mark and the next
  const stages = marks.map((m, i) => {
    const end = marks[i + 1]?.t ?? Infinity;
    const inside = events.filter((e) => e.t >= m.t && e.t < end);
    const by: Record<string, number> = {};
    for (const e of inside) by[e.kind] = round((by[e.kind] ?? 0) + e.ms);
    return { at: m.t, stage: m.stage, lasts: Number.isFinite(end) ? end - m.t : 0, made: programs.filter((p) => p.madeAt >= m.t && p.madeAt < end).length, by };
  }).filter((s) => s.lasts >= 50 || s.made > 0);
  const byName: Record<string, { n: number; waitMs: number }> = {};
  for (const p of programs) { const b = byName[p.name] ?? (byName[p.name] = { n: 0, waitMs: 0 }); b.n++; b.waitMs = round(b.waitMs + p.waitMs); }
  return {
    probe: LOAD_PROBE,
    programs: programs.length,
    waitedMs: round(programs.reduce((s, p) => s + p.waitMs, 0)),
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, { n: v.n, ms: round(v.ms) }])),
    byName: Object.fromEntries(Object.entries(byName).sort((a, b) => b[1].waitMs - a[1].waitMs)),
    slowest: [...programs].sort((a, b) => b.waitMs - a.waitMs).slice(0, 15),
    /** the longest builds, made to ready (to 50 ms; a program first used before it was seen ready shows its wait) */
    longestBuilds: [...programs].filter((p) => p.buildMs !== null).sort((a, b) => b.buildMs! - a.buildMs!).slice(0, 20),
    /** every program, in the order made */
    list: programs,
    slowCalls: [...events].sort((a, b) => b.ms - a.ms).slice(0, 25).map((e) => ({ at: Math.round(e.t), kind: e.kind, ms: round(e.ms), program: e.program >= 0 ? `${e.program} ${nameOf.get(e.program) ?? ''}` : undefined })),
    stages,
    longTasks: longTasks(0),
  };
}

/** every program made so far, for a count at a mark */
export const programsMade = () => recs.size;
