import { resolve } from 'node:path';
import { mkdir, appendFile } from 'node:fs/promises';
import type { Plugin } from 'vite';
import base from '../../vite.config';

/**
 * Dev-only: the page with ?rec=1 appends its drive log (src/dev/driveLog.ts: JSON lines of numbers) to
 * review/drive-logs/<name>.jsonl (POST /__drivelog/<name>.jsonl). Local requests only, plain file names only, never part
 * of a build.
 */
function driveLog(root: string): Plugin {
  return {
    name: 'corso-drive-log',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__drivelog/', (req, res) => {
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
        const name = /^\/(drive-[0-9]{8}-[0-9]{6})\.jsonl$/.exec(req.url ?? '')?.[1];
        if (req.method !== 'POST' || !local || req.headers['cf-connecting-ip'] || !name) { res.statusCode = 403; res.end(); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => { size += c.length; if (size <= 4_000_000) chunks.push(c); });
        req.on('end', async () => {
          if (size > 4_000_000) { res.statusCode = 413; res.end(); return; }
          const dir = resolve(root, 'review/drive-logs');
          await mkdir(dir, { recursive: true });
          await appendFile(resolve(dir, `${name}.jsonl`), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}

// The live harness's server when it runs from a git worktree (tools/perf/live-bench.mjs): the worktree as its root,
// on its own port and with its own dependency cache, without hot reload. In a worktree node_modules is a link to
// another folder, so the server may read outside the root (the fonts are there).
//   node node_modules/vite/bin/vite.js --config tools/perf/vite.config.ts
const root = resolve(__dirname, '../..');
export default { ...base, plugins: [...(base.plugins ?? []), driveLog(root)], root, cacheDir: resolve(root, 'review/.vite-perf'), server: { ...base.server, port: Number(process.env.CORSO_PORT ?? 5198), strictPort: true, hmr: false, fs: { strict: false } } };
