import { resolve } from 'node:path';
import base from '../../vite.config';

// The live harness's server when it runs from a git worktree (tools/perf/live-bench.mjs): the worktree as its root,
// on its own port and with its own dependency cache, without hot reload. In a worktree node_modules is a link to
// another folder, so the server may read outside the root (the fonts are there).
//   node node_modules/vite/bin/vite.js --config tools/perf/vite.config.ts
const root = resolve(__dirname, '../..');
export default { ...base, root, cacheDir: resolve(root, 'review/.vite-perf'), server: { ...base.server, port: Number(process.env.CORSO_PORT ?? 5198), strictPort: true, hmr: false, fs: { strict: false } } };
