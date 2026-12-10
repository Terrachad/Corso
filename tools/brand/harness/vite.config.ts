import { resolve } from 'node:path';
import base from '../../../vite.config';

// The preview harness's server: the project as its root, on its own port, without hot reload. In a git worktree
// node_modules is a link to another folder, so the server is allowed to read outside the root.
export default { ...base, root: resolve(__dirname, '../../..'), server: { ...base.server, port: 5193, hmr: false, fs: { strict: false } } };
