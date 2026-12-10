// Where a load stands. Every stage of the start is marked as it is reached: kept on the page
// (`window.__loadMarks`, and the performance timeline as `load:<stage>`), and on the dev server sent out of the
// thread at once (POST /__mark, appended to review/load-marks.log), so a load that never becomes ready says where
// it stopped even when the page no longer answers. Errors that would otherwise pass in silence (a rejection in
// the start, a worker that fails) are marked the same way.
export interface LoadMark { t: number; stage: string; note?: string }

const marks: LoadMark[] = [];
const id = `${Date.now().toString(36)}-${Math.floor(performance.now())}`;
const send = import.meta.env.DEV && typeof navigator !== 'undefined' && !!navigator.sendBeacon;
if (typeof window !== 'undefined') (window as any).__loadMarks = marks;

export function mark(stage: string, note?: string) {
  const m: LoadMark = { t: Math.round(performance.now()), stage };
  if (note) m.note = note;
  marks.push(m);
  try { performance.mark(`load:${stage}`); } catch { /* not available */ }
  if (send) {
    try { navigator.sendBeacon('/__mark', JSON.stringify({ id, hidden: document.hidden, q: location.search, ...m })); } catch { /* the page goes on without it */ }
  }
}

/** the first time only (a stage reached once a frame) */
const seen = new Set<string>();
export function markOnce(stage: string, note?: string) {
  if (seen.has(stage)) return;
  seen.add(stage);
  mark(stage, note);
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => mark('error', `${e.message} at ${e.filename}:${e.lineno}:${e.colno}\n${(e.error as Error | undefined)?.stack ?? ''}`.slice(0, 1500)));
  window.addEventListener('unhandledrejection', (e) => mark('rejection', String((e.reason as Error | undefined)?.stack ?? e.reason).slice(0, 1500)));
}
