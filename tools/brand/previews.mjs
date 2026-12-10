// Screenshots of the preview harness (tools/brand/harness) into review/brand. The harness server must be up:
//   node node_modules/vite/bin/vite.js --config tools/brand/harness/vite.config.ts
// Run: node tools/brand/previews.mjs [name ...]
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { shot } from './shot.mjs';

const base = 'http://localhost:5193/tools/brand/harness/harness.html?v=next';
const D = [1891, 884], P = [390, 844];
const all = {
  'ui-drive': ['&state=drive', ...D],
  'ui-drive-bright': ['&state=drive&bg=v2-s', ...D],
  'ui-where': ['&state=where&bg=v2-a', ...D],
  'ui-net': ['&state=net', ...D],
  'ui-caption': ['&state=caption&bg=v2-h', ...D],
  'ui-evolve': ['&state=evolve', ...D],
  'ui-drivemode': ['&state=drivemode', ...D],
  'ui-about': ['&state=about', ...D],
  'ui-model': ['&state=model', ...D],
  'loader-0': ['&state=loader&p=0.05&stage=Downloading map', ...D],
  'loader-rise': ['&state=loader&p=0.35&t=380&stage=Raising buildings', ...D],
  'loader-70': ['&state=loader&p=0.7', ...D],
  'loader-100': ['&state=loader&p=0.99&stage=Warming up shaders', ...D],
  'phone-drive': ['&state=drive&bg=k1-m', ...P],
  'phone-brain': ['&state=brain', ...P],
  'phone-drivemode': ['&state=drivemode', ...P],
  'phone-loader': ['&state=loader&p=0.7', ...P],
  'phone-about': ['&state=about', ...P],
  'classic-drive': ['&state=drive', ...D],
};
mkdirSync('review/brand', { recursive: true });
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(all);
for (const name of names) {
  const [query, w, h] = all[name];
  const url = name.startsWith('classic') ? base.replace('?v=next', '?v=classic') + query : base + query;
  const out = `review/brand/${name}.png`;
  if (w >= 500) await shot(url, out, w, h, 6000);
  else {
    await shot(`http://localhost:5193/tools/brand/harness/frame.html?w=${w}&h=${h}&u=${encodeURIComponent(url)}`, out, 500, h, 6000);
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/brand/crop.ps1', resolve(out), String(w), String(h)]);
  }
  console.log(name);
}
