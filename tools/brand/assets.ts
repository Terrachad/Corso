// Writes the brand's vector files into public/brand from the mark in src/brand.ts and the outlined wordmark
// (tools/brand/wordmark.json). Run after changing either: node node_modules/tsx/dist/cli.mjs tools/brand/assets.ts
// The PNG icons and the social cards are rendered from these by tools/brand/render.mjs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BRAND, MARK, type MarkCut } from '../../src/brand';

const out = new URL('../../public/brand/', import.meta.url);
mkdirSync(out, { recursive: true });
const word = JSON.parse(readFileSync(new URL('./wordmark.json', import.meta.url), 'utf8')) as Record<'display' | 'text' | 'place', { d: string; advance: number; capHeight: number }>;

const INK = '#1a1510', PAPER = '#efe8da', FILM = '#fbf4e6', SIGNAL = '#ff5b14';
const save = (name: string, svg: string) => writeFileSync(new URL(name, out), `${svg}\n`);
const n = (v: number) => Number(v.toFixed(2));

/** the mark's drawing, in metres, origin at its top left */
const mark = (cut: MarkCut, colour: string) => {
  const c = MARK.cuts[cut];
  return `<path d="${MARK.kerb}" fill="none" stroke="${colour}" stroke-width="${c.kerb}"/><circle cx="${MARK.car[0]}" cy="${MARK.car[1]}" r="${c.car}" fill="${SIGNAL}"/>`;
};
const pad = (cut: MarkCut) => Math.max(MARK.cuts[cut].kerb / 2, MARK.cuts[cut].car);

for (const [suffix, colour] of [['', INK], ['-film', FILM]] as const) {
  for (const cut of ['display', 'text', 'small'] as const) {
    const p = pad(cut);
    save(`mark-${cut}${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(-p)} ${n(-p)} ${n(MARK.width + p * 2)} ${n(MARK.height + p * 2)}"><title>${BRAND.name}</title>${mark(cut, colour)}</svg>`);
  }
  const w = word.display;
  save(`wordmark${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -780 ${w.advance} 800"><title>${BRAND.name}</title><path d="${w.d}" fill="${colour}"/></svg>`);

  // the lockup: the mark stands on the baseline at cap height, one corner radius from the word
  const k = w.capHeight / MARK.height, gap = MARK.radius * k, markW = MARK.width * k, p = pad('text') * k;
  const lock = `<g transform="translate(0 ${-w.capHeight}) scale(${n(k)})">${mark('text', colour)}</g><path transform="translate(${n(markW + gap)} 0)" d="${w.d}" fill="${colour}"/>`;
  const lockW = markW + gap + w.advance;
  save(`lockup${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(-p)} ${n(-w.capHeight - p)} ${n(lockW + p * 2)} ${n(w.capHeight + p * 2 + 20)}"><title>${BRAND.name}</title>${lock}</svg>`);
  // with the place: Milano at a quarter of the word's size, on the same baseline
  const s = 0.26, place = `<path transform="translate(${n(lockW + gap * 0.6)} 0) scale(${s})" d="${word.place.d}" fill="${colour}"/>`;
  save(`lockup-place${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(-p)} ${n(-w.capHeight - p)} ${n(lockW + gap * 0.6 + word.place.advance * s + p * 2)} ${n(w.capHeight + p * 2 + 20)}"><title>${BRAND.name}, ${BRAND.place}</title>${lock}${place}</svg>`);
}

/** a square tile with the mark centred on it; share = the mark's width as a share of the tile */
const tile = (size: number, cut: MarkCut, share: number, ground: string, colour: string) => {
  const k = (size * share) / MARK.width;
  const x = (size - MARK.width * k) / 2, y = (size - MARK.height * k) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${ground}"/><g transform="translate(${n(x)} ${n(y)}) scale(${n(k)})">${mark(cut, colour)}</g></svg>`;
};
save('favicon.svg', tile(32, 'small', 0.6, PAPER, INK));
save('app-icon.svg', tile(512, 'text', 0.52, PAPER, INK));
save('app-icon-maskable.svg', tile(512, 'text', 0.4, PAPER, INK));

writeFileSync(new URL('site.webmanifest', out), `${JSON.stringify({
  name: `${BRAND.name} · ${BRAND.place}`,
  short_name: BRAND.name,
  description: BRAND.pitch,
  display: 'standalone',
  background_color: PAPER,
  theme_color: PAPER,
  icons: [
    { src: 'app-icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'app-icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2)}\n`);
console.log('brand vectors written');
