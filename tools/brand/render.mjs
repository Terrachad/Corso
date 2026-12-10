// Renders the PNG icons and the social cards into public/brand from the vectors (tools/brand/assets.ts) and the
// card template. One Chrome at a time. Run: node tools/brand/render.mjs
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { shot } from './shot.mjs';

const brand = resolve('public/brand');
const url = (p, query = '') => pathToFileURL(resolve(p)).href + query;
const jobs = [
  [url(`${brand}/app-icon.svg`), 'app-icon-180.png', 180, 180],
  [url(`${brand}/app-icon.svg`), 'app-icon-192.png', 192, 192],
  [url(`${brand}/app-icon.svg`), 'app-icon-512.png', 512, 512],
  [url(`${brand}/app-icon-maskable.svg`), 'app-icon-maskable-512.png', 512, 512],
  [url(`${brand}/favicon.svg`), 'favicon-32.png', 32, 32],
  [url('tools/brand/templates/card.html'), 'card-og.png', 1200, 630],
  [url('tools/brand/templates/card.html', '?size=square'), 'card-square.png', 1080, 1080],
];
for (const [from, name, w, h] of jobs) {
  await shot(from, `${brand}/${name}`, w, h);
  console.log(name);
}
