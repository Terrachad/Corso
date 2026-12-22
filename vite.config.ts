import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { mkdir, writeFile, appendFile, readFile } from 'node:fs/promises';

/** where review frames and load marks go: review/, or CORSO_CAPTURE_DIR (another drive, when this one is full) */
const reviewDir = () => process.env.CORSO_CAPTURE_DIR ?? resolve(__dirname, 'review');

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
          const dir = reviewDir();
          await mkdir(dir, { recursive: true });
          await writeFile(resolve(dir, `${name}.jpg`), body);
          res.end(`saved ${body.length} bytes`);
        });
      });
    },
  };
}

/**
 * Dev-only: the page's load marks (src/loadMarks.ts), one line each, appended to review/load-marks.log as they
 * arrive: a load that hangs has its last stage on disk. Local requests only, never part of a build.
 */
function loadMarks(): Plugin {
  return {
    name: 'milano-load-marks',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__mark', (req, res) => {
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
        if (req.method !== 'POST' || !local || req.headers['cf-connecting-ip']) { res.statusCode = 403; res.end(); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => { size += c.length; if (size <= 4000) chunks.push(c); });
        req.on('end', async () => {
          let line = '';
          try { line = JSON.stringify(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { /* not a mark */ }
          if (size > 4000 || !line) { res.statusCode = 400; res.end(); return; }
          const dir = reviewDir();
          await mkdir(dir, { recursive: true });
          await appendFile(resolve(dir, 'load-marks.log'), `${new Date().toISOString()} ${line}
`);
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

/**
 * The texture decoder that ships with three.js (its Basis Universal transcoder, for card-compressed KTX2 pictures:
 * src/render/ktx2.ts), served at basis/ and written there into the build, from the installed three.js, so the two
 * never differ in version.
 */
function basisTranscoder(): Plugin {
  const files = ['basis_transcoder.js', 'basis_transcoder.wasm'];
  const from = (f: string) => resolve(__dirname, 'node_modules/three/examples/jsm/libs/basis', f);
  return {
    name: 'milano-basis-transcoder',
    configureServer(server) {
      server.middlewares.use('/basis/', async (req, res, next) => {
        const f = files.find((n) => req.url === `/${n}`);
        if (!f) { next(); return; }
        res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(await readFile(from(f)));
      });
    },
    async generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `basis/${f}`, source: await readFile(from(f)) });
    },
  };
}

// Relative base so the build can live under any portfolio sub-path.
export default defineConfig({
  base: './',
  plugins: [captureReviewFrame(), loadMarks(), basisTranscoder()],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1100 },
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true, watch: { ignored: ['**/review/**', '**/design/**', '**/dist/**', '**/dist-phone/**'] } },
});
