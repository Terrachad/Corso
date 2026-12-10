// The performance lead's handles on the running page, for the live harness's jobs (tools/perf/make-jobs.mjs):
// `window.__perf`. Kept apart from `window.__milano` so the two are never edited on the same line.
export const PERF: Record<string, unknown> = {};
if (typeof window !== 'undefined') (window as unknown as { __perf: typeof PERF }).__perf = PERF;
