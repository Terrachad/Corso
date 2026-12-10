// Writes src/ui/icons.css from the drawings in public/brand/icons: each icon becomes a mask, so it takes the
// colour of the text beside it. Run after editing a drawing: node tools/brand/icons.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../../public/brand/icons/', import.meta.url);
const names = readdirSync(dir).filter((f) => f.endsWith('.svg')).sort();
const uri = (svg) => `url("data:image/svg+xml,${svg.trim().replace(/"/g, "'").replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`;
const lines = names.map((f) => `  --icon-${f.replace('.svg', '')}: ${uri(readFileSync(new URL(f, dir), 'utf8'))};`);
writeFileSync(new URL('../../src/ui/icons.css', import.meta.url), `/* written by tools/brand/icons.mjs from public/brand/icons */\n.v-next {\n${lines.join('\n')}\n}\n`);
console.log(`${names.length} icons`);
