// Writes public/textures/CREDITS.md from the download log (models/textures-src/downloads.json) and from the
// Poly Haven files that were already in public/textures before the log existed. Sections of the file that this
// script does not write itself (the typed fronts' sets, the street kit, whatever a later step adds under its own
// `## ` heading) are kept as they stand, after the ones written here.
//   node tools/look/write-credits.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tex = path.join(root, 'public/textures');
const log = JSON.parse(fs.readFileSync(path.join(root, 'models/textures-src/downloads.json'), 'utf8'));
const mb = (b) => (b / 1048576).toFixed(2);
const sum = (rows) => rows.reduce((s, r) => s + r.bytes, 0);

// the sets fetched by hand on 2026-12-07 (models/SHOPPING.md): their URLs follow Poly Haven's one pattern
const before = fs.readdirSync(tex).filter((f) => /_(diff|nor_gl|arm)_[12]k\.jpg$/.test(f)).map((f) => {
  const [, set, res] = f.match(/^(.*)_(?:diff|nor_gl|arm)_([12]k)\.jpg$/);
  return { set, file: f, url: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/${res}/${set}/${f}`, bytes: fs.statSync(path.join(tex, f)).size };
});
const look = path.join(tex, 'look');
const built = fs.existsSync(look) ? fs.readdirSync(look).map((f) => ({ file: f, bytes: fs.statSync(path.join(look, f)).size })) : [];

const L = [];
L.push('# Texture credits', '');
L.push('Every file here, the sheets of greater Milan apart (their own section below), is a photographed, tiling material set or a decal under CC0 1.0 (public domain dedication):');
L.push('[Poly Haven](https://polyhaven.com/license) and [ambientCG](https://docs.ambientcg.com/license/). No credit is');
L.push('required; the sources are listed so each file can be traced. None is a scan of a building or a landmark.');
L.push('This file is written by `tools/look/write-credits.mjs`.', '');
L.push(`## Totals`, '');
L.push('| | Files | MB |', '|---|---|---|');
L.push(`| In \`public/textures/\` before 2026-12-10 (Poly Haven, 7 sets) | ${before.length} | ${mb(sum(before))} |`);
L.push(`| Downloaded 2026-12-10 to \`models/textures-src/\` (not shipped) | ${log.length} | ${mb(sum(log))} |`);
for (const src of ['Poly Haven', 'ambientCG']) { const r = log.filter((x) => x.source === src); L.push(`| of which ${src} | ${r.length} (${new Set(r.map((x) => x.set)).size} sets) | ${mb(sum(r))} |`); }
L.push(`| Built from them in \`public/textures/look/\` (shipped) | ${built.length} | ${mb(sum(built))} |`, '');
L.push('## Downloaded 2026-12-10', '');
L.push('An ambientCG row is one archive; the maps kept from it are named. Sizes are as downloaded.', '');
L.push('| Set | Used for | File | Source URL | Licence | MB |', '|---|---|---|---|---|---|');
for (const r of log) L.push(`| [${r.set}](${r.page}) | ${r.use} | ${r.kept ? r.kept.filter((k) => /_/.test(k)).map((k) => k.replace(/^.*-JPG_/, '').replace('.jpg', '')).join(', ') : path.basename(r.file)} | ${r.url} | ${r.licence} | ${mb(r.bytes)} |`);
L.push('', '## In `public/textures/` before 2026-12-10', '');
L.push('| Set | File | Source URL | Licence | MB |', '|---|---|---|---|---|');
for (const r of before) L.push(`| [${r.set}](https://polyhaven.com/a/${r.set}) | ${r.file} | ${r.url} | CC0 1.0 | ${mb(r.bytes)} |`);
L.push('', '## Built files (`public/textures/look/`)', '');
L.push('Made by `tools/look/build-textures.mjs` from the sets above; `look.json` names the set behind each layer.', '');
L.push('| File | MB |', '|---|---|');
for (const r of built) L.push(`| ${r.file} | ${mb(r.bytes)} |`);
L.push('', '## Greater Milan past the map (`public/textures/v2/outskirts/`)', '');
L.push('Not photographs: three sheets painted by `tools/world/bake-outskirts.py` from OpenStreetMap vector data (buildings, streets, land use, water, railways for 12 km each way from the centre), fetched 2026-12-18 by `tools/world/fetch-outskirts.mjs`. (c) OpenStreetMap contributors, Open Database License 1.0; the sheets are a Produced Work and the app credits the source on screen. Details in `licenses/OpenStreetMap-outskirts.txt`.', '');
L.push('| File | What |', '|---|---|');
L.push('| milano-near.webp | 4096 x 4096, 5,120 m each way: roofs, streets, avenue trees, parks, water, railways |');
L.push('| milano-near-height.png | 2048 x 2048, the same square: heights for the painted shadows |');
L.push('| milano-far.webp | 2048 x 2048, 12,288 m each way: land use, main roads, railways, water, a fleck for every building |');
L.push('', '## Tools downloaded (not shipped, kept outside the repository)', '');
L.push('| Tool | Source | Licence | MB |', '|---|---|---|---|');
L.push('| KTX-Software 4.4.2, Windows x64 (unpacked, not installed; sha256 1f323b0fec19794f5e6c0425a61d4b1da396872a10be862d105f4f4b2d2957fe) | https://github.com/KhronosGroup/KTX-Software/releases/download/v4.4.2/KTX-Software-4.4.2-Windows-x64.exe | Apache-2.0 | 6.12 |');
L.push('| sharp 0.34.5 with its prebuilt libvips | https://www.npmjs.com/package/sharp | Apache-2.0 (libvips LGPL-3.0-or-later) | see npm |');
L.push('', '## Notes', '');
L.push('- Downloaded but in no built file yet: `ManholeCover002` (a German gas cover, its lettering too large to pass), `ceramic_roof_01` (mossier than a Milan roof), `Leaking003`, `Leaking006`, `Leaking009` (spare streak and damp masks).');
L.push('- `ManholeCover001` and `ManholeCover008` are in the decal array and carry foundry lettering that is not Italian. From the driving camera a cover is some 40 pixels across and the letters are under one. A cover of our own replaces them if a close camera ever shows one.');
// ---- the sections others wrote: every `## ` heading that is not one of this script's, in the file's own order
const file = path.join(tex, 'CREDITS.md');
const mine = new Set(L.filter((l) => l.startsWith('## ')));
const kept = [];
if (fs.existsSync(file)) {
  let keep = false;
  for (const line of fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('## ') || line.startsWith('# ')) keep = line.startsWith('## ') && !mine.has(line);
    if (keep) kept.push(line);
  }
  while (kept.length && kept[kept.length - 1] === '') kept.pop();
}
const keptSections = kept.filter((l) => l.startsWith('## ')).length;
fs.writeFileSync(file, L.join('\n') + '\n' + (kept.length ? '\n' + kept.join('\n') + '\n' : ''));

console.log(`kept ${keptSections} sections written elsewhere; before ${before.length} files ${mb(sum(before))} MB; downloaded ${log.length} files ${mb(sum(log))} MB; built ${built.length} files ${mb(sum(built))} MB`);
