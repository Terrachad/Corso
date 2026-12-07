import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

/**
 * Dev-only: lets the running page save a review frame of its own canvas
 * (POST /__capture/<name>.jpg with a JPEG body) into review/. Local requests only,
 * plain file names only, never part of a build.
 */
function captureReviewFrame(): Plugin {
  return {
    name: 'milano-capture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__capture/', (req, res) => {
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
        const name = /^\/([a-z0-9][a-z0-9-]{0,60})\.jpg$/.exec(req.url ?? '')?.[1];
        if (req.method !== 'POST' || !local || req.headers['cf-connecting-ip'] || !name) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => { size += c.length; if (size <= 8_000_000) chunks.push(c); });
        req.on('end', async () => {
          const body = Buffer.concat(chunks);
          if (size > 8_000_000 || body[0] !== 0xff || body[1] !== 0xd8) {
            res.statusCode = 400;
            res.end('expected a jpeg');
            return;
          }
          const dir = resolve(__dirname, 'review');
          await mkdir(dir, { recursive: true });
          await writeFile(resolve(dir, `${name}.jpg`), body);
          res.end(`saved ${body.length} bytes`);
        });
      });
    },
  };
}

// Relative base so the build can live under any portfolio sub-path.
export default defineConfig({
  base: './',
  plugins: [captureReviewFrame()],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1100 },
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true, watch: { ignored: ['**/review/**', '**/design/**', '**/dist/**', '**/dist-phone/**'] } },
});
