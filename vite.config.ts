import { defineConfig } from 'vite';

// Relative base so the build can live under any portfolio sub-path.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1100 },
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true },
});
