// Outlines the wordmark so the brand files need no installed font. Writes tools/brand/wordmark.json.
// Needs fontkit and the variable files of the two families (not project dependencies): run it from a folder
// that has them installed, e.g.
//   npm i fontkit @fontsource-variable/bodoni-moda @fontsource-variable/schibsted-grotesk
//   node <project>/tools/brand/outline-wordmark.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const require = createRequire(pathToFileURL(`${process.cwd()}/`));
const fontkit = require('fontkit');
const file = (pkg, name) => require.resolve(`@fontsource-variable/${pkg}/files/${name}`);

function outline(font, text, tracking = 0) {
  const run = font.layout(text);
  const s = 1000 / font.unitsPerEm;
  let x = 0;
  const parts = [];
  run.glyphs.forEach((g, i) => {
    parts.push(g.path.scale(s, -s).translate(x * s, 0).toSVG());
    x += run.positions[i].xAdvance + tracking * font.unitsPerEm;
  });
  return { d: parts.join(''), advance: Math.round(x * s), capHeight: font.capHeight * s, xHeight: font.xHeight * s };
}

const bodoni = fontkit.openSync(file('bodoni-moda', 'bodoni-moda-latin-opsz-italic.woff2'));
const grotesk = fontkit.openSync(file('schibsted-grotesk', 'schibsted-grotesk-latin-wght-normal.woff2'));
const out = {
  note: 'Units per em: 1000, baseline at y = 0, y down. Corso: Bodoni Moda italic 400, tracking -0.02 em, at two optical sizes. Milano: Schibsted Grotesk 500.',
  display: outline(bodoni.getVariation({ opsz: 96, wght: 400 }), 'Corso', -0.02),
  text: outline(bodoni.getVariation({ opsz: 28, wght: 400 }), 'Corso', -0.02),
  place: outline(grotesk.getVariation({ wght: 500 }), 'Milano'),
};
writeFileSync(new URL('./wordmark.json', import.meta.url), `${JSON.stringify(out)}\n`);
console.log(out.display.advance, out.text.advance, out.place.advance, out.place.capHeight);
