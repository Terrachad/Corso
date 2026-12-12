import { resolve } from 'node:path';
import base from '../../vite.config';

// The world sittings' review server: the project as its root, on its own port and with its own dependency cache,
// without hot reload. In a git worktree node_modules is a link to another folder, so the server is allowed to
// read outside the root (the fonts are there).
//   node node_modules/vite/bin/vite.js --config tools/world/vite.config.ts
const root = resolve(__dirname, '../..');
export default { ...base, root, cacheDir: resolve(root, 'review/.vite-world'), server: { ...base.server, port: Number(process.env.CORSO_SITE_PORT ?? 5197), strictPort: true, hmr: false, fs: { strict: false } } };
