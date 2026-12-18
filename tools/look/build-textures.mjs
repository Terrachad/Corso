// Packs the photographed material sets into the textures the look work reads (public/textures/look/):
//
//   <name>_c.ktx2  array, sRGB    rgb = colour, a = height (0 low .. 1 high); decals: rgb = colour times
//                                 coverage (premultiplied), a = coverage
//   <name>_n.ktx2  array, linear  r,g = normal x,y (OpenGL, z rebuilt in the shader), b = roughness,
//                                 a = occlusion (materials) or metalness (decals)
//   grime.ktx2     2D, linear     r,g = rain streaks running down (two hands), b = damp rising from the foot
//                                 of a wall, a = blotched staining; r,g,b repeat sideways, a both ways
//   look.json      per layer: name, index, size of one repeat in metres, mean colour (linear), mean roughness
//
// Every file carries its own mip chain, made here: colour is averaged in linear light; normals are averaged as
// vectors, and what the averaging loses in length is added to the roughness of that level (so a field of
// roof tiles or setts far away turns matt instead of glittering). UASTC with Zstandard; a desktop transcodes
// it to BC7 (1 byte a texel).
//
// The encoder (Khronos `ktx`) and the image library (`sharp`) live outside the repository, in the folder
// LOOK_TOOLS (default ../_milano-look-tools): <LOOK_TOOLS>/ktx/bin/ktx(.exe) and <LOOK_TOOLS>/node_modules/sharp.
//   node tools/look/build-textures.mjs [ground|building|decal|grime ...]
// Run it at idle priority (Windows: cmd /c "start /LOW /B /WAIT node tools/look/build-textures.mjs").
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const TOOLS = process.env.LOOK_TOOLS ?? path.resolve(root, '../_milano-look-tools');
const sharp = createRequire(path.join(TOOLS, 'package.json'))('sharp');
const KTX = path.join(TOOLS, 'ktx/bin', process.platform === 'win32' ? 'ktx.exe' : 'ktx');
// (TEXTURES_SRC: a further folder of downloaded sets, looked in first)
const SRC = [...(process.env.TEXTURES_SRC ? [path.resolve(process.env.TEXTURES_SRC)] : []), path.join(root, 'models/textures-src'), path.join(root, 'public/textures')];
const OUT = path.join(root, 'public/textures/look'), OUT_LOOK = OUT;
const OUT_FACADE = path.join(root, 'public/textures/v2/facades');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'look-tex-'));
fs.mkdirSync(OUT, { recursive: true });

// ---- the layers. `m`: metres one repeat covers (Poly Haven states it; `est` marks sizes read off the picture);
// `flat`: the picture's own light and dark patches (anything broader than a sixteenth of it) are levelled, so a
// field of repeats shows no grid of smudges; tone at that scale is the shader's to give, differently everywhere
const GROUND = [
  { name: 'tarmac_fine', set: 'asphalt_03', m: 2.05, flat: true },
  { name: 'tarmac_worn', set: 'worn_asphalt', m: 2.0, flat: true },
  { name: 'tarmac_cracked', set: 'asphalt_02', m: 3.0 },
  { name: 'tarmac_fresh', set: 'asphalt_track', m: 2.0, flat: true },
  { name: 'pavement_asphalt', set: 'asphalt_06', m: 3.0, flat: true },
  { name: 'yard_concrete', set: 'gravel_concrete_03', m: 2.1 },
  { name: 'setts_porphyry', set: 'PavingStones050', m: 1.45, est: true, flat: true },
  { name: 'setts_grey', set: 'PavingStones048', m: 1.55, est: true, flat: true },
  { name: 'slabs_granite', set: 'PavingStones128', m: 2.4, est: true },
  { name: 'granite_grain', set: 'Granite002A', m: 1.0, est: true, flat: true },
  { name: 'lawn_worn', set: 'sparse_grass', m: 2.0, est: true, flat: true },
  { name: 'gravel_path', set: 'gravelly_sand', m: 2.0, est: true, flat: true },
];
const BUILDING = [
  { name: 'render_smooth', set: 'beige_wall_001', m: 3.0 },
  { name: 'render_old', set: 'yellow_plaster_02', m: 2.0 },
  { name: 'render_painted', set: 'painted_plaster_wall', m: 2.0 },
  { name: 'render_fallen', set: 'worn_plaster_wall', m: 1.8 },
  { name: 'render_stained', set: 'concrete_wall_003', m: 3.0 },
  { name: 'stone_base', set: 'granite_tile_03', m: 1.8 },
  { name: 'shutter_roller', set: 'painted_metal_shutter', m: 2.0 },
  { name: 'shutter_roller_dark', set: 'worn_shutter', m: 1.37 },
  { name: 'wood', set: 'wood_shutter', m: 1.0 },
  { name: 'coppi', set: 'clay_roof_tiles_02', m: 2.5 },
  { name: 'coppi_old', set: 'roof_09', m: 4.0 },
];
// The typed fronts' stone, brick and cladding (src/city/facadeTypes.ts, src/render/look/typesGlsl.ts): an array of
// their own, written only when asked for by name (`facade`) into public/textures/v2/facades with its own list
// (facades.json there, src/render/look/facadeLayers.ts here). Sources: tools/look/facades.json.
const FACADE = [
  { name: 'travertine', set: 'Travertine009', m: 2.0, est: true, flat: true },
  { name: 'limestone_slabs', set: 'marble_01', m: 1.5 },
  // (the middle of a wall's picture, between its plinth and its cornice: twice as wide as high)
  { name: 'ashlar', set: 'large_sandstone_blocks', m: 3.0, crop: [0, 0.2, 1, 0.5] },
  { name: 'tiles', set: 'rectangular_facade_tiles', m: 2.0, flat: true },
  { name: 'brick', set: 'church_bricks_02', m: 2.0, flat: true },
  { name: 'panels', set: 'concrete_panels', m: 8.0 },
];
// (crop: x, y, w, h as fractions of the source, for sheets that hold several pieces)
const DECAL = [
  { name: 'cover_round_cast', set: 'ManholeCover001', m: 0.8, est: true },
  { name: 'cover_round_filled', set: 'ManholeCover008', m: 0.8, est: true },
  { name: 'cover_square_filled', set: 'ManholeCover011', m: 0.8, est: true },
  { name: 'cover_double', set: 'ManholeCover007', m: 1.2, est: true },
  { name: 'drain_grate', set: 'Grate002', m: 0.75, est: true },
  { name: 'break_a', set: 'AsphaltDamageSet002', crop: [0, 0, 0.5, 0.5], m: 0.9, est: true },
  { name: 'break_b', set: 'AsphaltDamageSet002', crop: [0.5, 0, 0.5, 0.5], m: 0.9, est: true },
  { name: 'break_c', set: 'AsphaltDamageSet002', crop: [0, 0.5, 0.5, 0.5], m: 0.9, est: true },
  { name: 'break_d', set: 'AsphaltDamageSet002', crop: [0.5, 0.5, 0.5, 0.5], m: 0.9, est: true },
];

// ---- reading
function find(set, kinds) {
  for (const dir of SRC) for (const d of [path.join(dir, set), dir]) {
    if (!fs.existsSync(d)) continue;
    const files = fs.readdirSync(d).filter((f) => f.startsWith(set + '_'));
    for (const k of kinds) {
      const hit = files.filter((f) => new RegExp(`_${k}(_[124]k)?\\.(jpg|png)$`, 'i').test(f)).sort().pop();   // (the 2K file where there is one)
      if (hit) return path.join(d, hit);
    }
  }
  return null;
}
/** One map as floats 0..1, `ch` channels, at size n (cropped first if asked). Missing map: null. */
async function read(set, kinds, n, ch, crop) {
  const file = find(set, kinds);
  if (!file) return null;
  let img = sharp(file);
  if (crop) {
    const meta = await img.metadata();
    img = img.extract({ left: Math.round(crop[0] * meta.width), top: Math.round(crop[1] * meta.height), width: Math.round(crop[2] * meta.width), height: Math.round(crop[3] * meta.height) });
  }
  img = img.resize(n, n, { kernel: 'lanczos3', fit: 'fill' });
  img = ch === 1 ? img.greyscale() : img.removeAlpha().toColourspace('srgb');
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const f = new Float32Array(n * n * ch);
  for (let i = 0, j = 0; i < n * n; i++, j += info.channels) for (let c = 0; c < ch; c++) f[i * ch + c] = data[j + c] / 255;
  return f;
}
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const q = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** A layer as two float images: C = linear r,g,b + height; N = unit-or-shorter normal x,y,z + roughness + aux. */
async function layer(L, n, decal) {
  const col = await read(L.set, ['diff', 'Color'], n, 3, L.crop);
  if (!col) throw new Error(`no colour map for ${L.set}`);
  const nor = await read(L.set, ['nor_gl', 'NormalGL'], n, 3, L.crop);
  const arm = await read(L.set, ['arm'], n, 3, L.crop);
  const rough = arm ? null : await read(L.set, ['Roughness'], n, 1, L.crop);
  const ao = arm ? null : await read(L.set, ['AmbientOcclusion'], n, 1, L.crop);
  const metal = arm ? null : await read(L.set, ['Metalness'], n, 1, L.crop);
  const disp = await read(L.set, ['disp', 'Displacement'], n, 1, L.crop);
  const alpha = decal ? await read(L.set, ['Opacity'], n, 1, L.crop) : null;
  const C = new Float32Array(n * n * 4), N = new Float32Array(n * n * 5);
  // height: stretched to the range the set uses, so every layer blends on the same footing
  let lo = 1, hi = 0;
  if (disp) for (const v of disp) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const mean = [0, 0, 0]; let mr = 0, w = 0;
  for (let i = 0; i < n * n; i++) {
    const r = toLin(col[i * 3]), g = toLin(col[i * 3 + 1]), b = toLin(col[i * 3 + 2]);
    C[i * 4] = r; C[i * 4 + 1] = g; C[i * 4 + 2] = b;
    C[i * 4 + 3] = decal ? (alpha ? alpha[i] : 1) : disp ? (disp[i] - lo) / Math.max(hi - lo, 1e-3) : 0.5;
    let x = 0, y = 0, z = 1;
    if (nor) { x = nor[i * 3] * 2 - 1; y = nor[i * 3 + 1] * 2 - 1; z = Math.max(nor[i * 3 + 2] * 2 - 1, 0.05); const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l; }
    N[i * 5] = x; N[i * 5 + 1] = y; N[i * 5 + 2] = z;
    const ro = arm ? arm[i * 3 + 1] : rough ? rough[i] : 0.8;
    N[i * 5 + 3] = ro;
    N[i * 5 + 4] = decal ? (arm ? arm[i * 3 + 2] : metal ? metal[i] : 0) : arm ? arm[i * 3] : ao ? ao[i] : 1;
    const k = decal ? C[i * 4 + 3] : 1;
    mean[0] += r * k; mean[1] += g * k; mean[2] += b * k; mr += ro * k; w += k;
  }
  if (L.flat && !decal) {
    const G = 16, cell = n / G, low = new Float32Array(G * G);
    for (let i = 0; i < n * n; i++) { const x = i % n, y = (i / n) | 0; low[((y / cell) | 0) * G + ((x / cell) | 0)] += 0.2126 * C[i * 4] + 0.7152 * C[i * 4 + 1] + 0.0722 * C[i * 4 + 2]; }
    let all = 0;
    for (let k = 0; k < G * G; k++) { low[k] /= cell * cell; all += low[k] / (G * G); }
    for (let i = 0; i < n * n; i++) {
      // the coarse grid read back smoothly, wrapping at the edges as the picture does
      const gx = (i % n) / cell - 0.5, gy = ((i / n) | 0) / cell - 0.5;
      const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
      const at = (x, y) => low[((y + G) % G) * G + ((x + G) % G)];
      const l = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      const k = Math.min(1.7, Math.max(0.6, all / Math.max(l, 1e-4)));
      C[i * 4] *= k; C[i * 4 + 1] *= k; C[i * 4 + 2] *= k;
    }
  }
  return { C, N, mean: mean.map((v) => +(v / w).toFixed(4)), rough: +(mr / w).toFixed(3) };
}

/** Halves a float image (box filter). */
function half(a, n, ch) {
  const h = n >> 1, o = new Float32Array(h * h * ch);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < ch; c++) {
    const i = (2 * y * n + 2 * x) * ch + c;
    o[(y * h + x) * ch + c] = 0.25 * (a[i] + a[i + ch] + a[i + n * ch] + a[i + n * ch + ch]);
  }
  return o;
}
function pngC(C, n, file) {
  const b = Buffer.alloc(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    b[i * 4] = q(toSrgb(C[i * 4])); b[i * 4 + 1] = q(toSrgb(C[i * 4 + 1])); b[i * 4 + 2] = q(toSrgb(C[i * 4 + 2])); b[i * 4 + 3] = q(C[i * 4 + 3]);
  }
  return sharp(b, { raw: { width: n, height: n, channels: 4 } }).png({ compressionLevel: 3 }).toFile(file);
}
function pngN(N, n, file) {
  const b = Buffer.alloc(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = N[i * 5], y = N[i * 5 + 1], z = N[i * 5 + 2], len = Math.max(Math.hypot(x, y, z), 1e-4);
    b[i * 4] = q(x / len * 0.5 + 0.5); b[i * 4 + 1] = q(y / len * 0.5 + 0.5);
    // what the mean normal lost in length is the spread of the normals under this texel: it widens the highlight
    const a = N[i * 5 + 3] * N[i * 5 + 3], spread = Math.min((1 - len) / len, 0.25);
    b[i * 4 + 2] = q(Math.sqrt(Math.sqrt(a * a + spread)));
    b[i * 4 + 3] = q(N[i * 5 + 4]);
  }
  return sharp(b, { raw: { width: n, height: n, channels: 4 } }).png({ compressionLevel: 3 }).toFile(file);
}

function encode(inputs, out, { srgb, layers, levels, normal }) {
  const args = ['create', '--format', srgb ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM', '--assign-tf', srgb ? 'srgb' : 'linear'];
  if (layers) args.push('--layers', String(layers));
  // (two threads unless LOOK_THREADS says otherwise: the encoder otherwise takes every core, and other work shares this machine)
  args.push('--levels', String(levels), '--encode', 'uastc', '--uastc-quality', '3', '--uastc-rdo', '--uastc-rdo-l', normal ? '0.5' : '1.0', '--zstd', '18', '--threads', process.env.LOOK_THREADS ?? '2');
  execFileSync(KTX, [...args, ...inputs, out], { stdio: ['ignore', 'inherit', 'inherit'] });
  execFileSync(KTX, ['validate', out], { stdio: ['ignore', 'inherit', 'inherit'] });
  return fs.statSync(out).size;
}

async function array(name, list, n, decal = false, OUT = OUT_LOOK) {
  const levels = Math.log2(n) + 1;
  const filesC = [], filesN = [], info = [];
  const mips = [];   // [layer][level]
  for (let li = 0; li < list.length; li++) {
    let { C, N, mean, rough } = await layer(list[li], n, decal);
    // (a decal's colour is stored times its coverage, in linear light: filtered and averaged that way its edge
    // never takes the colour of what was cut away, and the shader lays it as  under * (1 - a) + rgb)
    if (decal) for (let i = 0; i < n * n; i++) { const a = C[i * 4 + 3]; C[i * 4] *= a; C[i * 4 + 1] *= a; C[i * 4 + 2] *= a; }
    const chain = [];
    for (let l = 0, s = n; l < levels; l++, s >>= 1) {
      const fc = path.join(TMP, `${name}_c_${l}_${li}.png`), fn = path.join(TMP, `${name}_n_${l}_${li}.png`);
      await pngC(C, s, fc); await pngN(N, s, fn);
      chain.push([fc, fn]);
      if (s > 1) { C = half(C, s, 4); N = half(N, s, 5); }
    }
    mips.push(chain);
    info.push({ name: list[li].name, index: li, set: list[li].set, metres: list[li].m, ...(list[li].est ? { metresEstimated: true } : {}), mean, rough });
    console.log(name, li, list[li].name, 'mean', mean.join(' '), 'rough', rough);
  }
  // (the encoder takes its pictures level by level, each level's layers in order)
  for (let l = 0; l < levels; l++) for (let li = 0; li < list.length; li++) { filesC.push(mips[li][l][0]); filesN.push(mips[li][l][1]); }
  const bc = encode(filesC, path.join(OUT, `${name}_c.ktx2`), { srgb: true, layers: list.length, levels });
  const bn = encode(filesN, path.join(OUT, `${name}_n.ktx2`), { srgb: false, layers: list.length, levels, normal: true });
  return { size: n, layers: info, files: { [`${name}_c.ktx2`]: bc, [`${name}_n.ktx2`]: bn } };
}

/** The wall masks. Streak and damp pictures do not repeat sideways as downloaded: their ends are cross-faded. */
async function grime(n) {
  const wrapX = (a) => {
    const o = new Float32Array(n * n), band = Math.round(n * 0.16), w = n - band;   // (the output repeats every n - band texels, stretched back to n below)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const sx = x * w / n, x0 = Math.floor(sx), t = x0 < band ? x0 / band : 1;
      const smooth = t * t * (3 - 2 * t);
      o[y * n + x] = t < 1 ? a[y * n + x0] * smooth + a[y * n + x0 + w] * (1 - smooth) : a[y * n + x0];
    }
    return o;
  };
  const r = wrapX(await read('Leaking001', ['Opacity'], n, 1));
  const g = wrapX(await read('Leaking004', ['Opacity'], n, 1));
  const b = wrapX(await read('Leaking007', ['Opacity'], n, 1));
  // blotches: where the stained wall is darker than its own average, spread to the full range
  const col = await read('concrete_wall_003', ['diff'], n, 3);
  const lum = new Float32Array(n * n);
  let mean = 0;
  for (let i = 0; i < n * n; i++) { lum[i] = 0.2126 * toLin(col[i * 3]) + 0.7152 * toLin(col[i * 3 + 1]) + 0.0722 * toLin(col[i * 3 + 2]); mean += lum[i]; }
  mean /= n * n;
  const a = lum.map((v) => Math.max(0, Math.min(1, (mean - v) / mean * 1.6)));
  const levels = Math.log2(n) + 1, files = [];
  let ch = [r, g, b, a];
  for (let l = 0, s = n; l < levels; l++, s >>= 1) {
    const buf = Buffer.alloc(s * s * 4);
    for (let i = 0; i < s * s; i++) for (let c = 0; c < 4; c++) buf[i * 4 + c] = q(ch[c][i]);
    const f = path.join(TMP, `grime_${l}.png`);
    await sharp(buf, { raw: { width: s, height: s, channels: 4 } }).png().toFile(f);
    files.push(f);
    if (s > 1) ch = ch.map((x) => half(x, s, 1));
  }
  return { size: n, channels: { r: 'streaks down, Leaking001', g: 'streaks down, Leaking004', b: 'rising damp, Leaking007', a: 'blotches, concrete_wall_003' }, files: { 'grime.ktx2': encode(files, path.join(OUT, 'grime.ktx2'), { srgb: false, levels }) } };
}

const want = process.argv.slice(2);
const on = (k) => !want.length || want.includes(k);
if (want.includes('facade')) {
  fs.mkdirSync(OUT_FACADE, { recursive: true });
  const fm = await array('facade', FACADE, 1024, false, OUT_FACADE);
  fs.writeFileSync(path.join(OUT_FACADE, 'facades.json'), JSON.stringify(fm, null, 1));
  const row = (l) => `  { name: '${l.name}', metres: ${l.metres}, mean: [${l.mean.join(', ')}], rough: ${l.rough} },`;
  fs.writeFileSync(path.join(root, 'src/render/look/facadeLayers.ts'), `// Written by tools/look/build-textures.mjs facade: the layers of the typed fronts' array, in file order.\nimport type { LayerInfo } from './lookLayers';\nexport const FACADE_LAYERS: LayerInfo[] = [\n${fm.layers.map(row).join('\n')}\n];\n`);
  for (const [f, b] of Object.entries(fm.files)) console.log(f, (b / 1048576).toFixed(2), 'MB');
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(0);
}
const manifestFile = path.join(OUT, 'look.json');
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
if (on('ground')) manifest.ground = await array('ground', GROUND, 1024);
if (on('building')) manifest.building = await array('building', BUILDING, 1024);
if (on('decal')) manifest.decal = await array('decal', DECAL, 512, true);
if (on('grime')) manifest.grime = await grime(1024);
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
// the same table for the shaders, which are built before any file is fetched
{
  const row = (l) => `  { name: '${l.name}', metres: ${l.metres}, mean: [${l.mean.join(', ')}], rough: ${l.rough} },`;
  const block = (k) => `export const ${k.toUpperCase()}_LAYERS: LayerInfo[] = [\n${manifest[k].layers.map(row).join('\n')}\n];`;
  fs.writeFileSync(path.join(root, 'src/render/look/lookLayers.ts'), `// Written by tools/look/build-textures.mjs: the layers of the packed material arrays, in file order.\n`
    + `export interface LayerInfo { name: string; metres: number; mean: [number, number, number]; rough: number }\n`
    + ['ground', 'building', 'decal'].filter((k) => manifest[k]).map(block).join('\n') + '\n');
}
fs.rmSync(TMP, { recursive: true, force: true });
let total = 0;
for (const k of Object.keys(manifest)) for (const [f, b] of Object.entries(manifest[k].files)) { total += b; console.log(f, (b / 1048576).toFixed(2), 'MB'); }
console.log('total', (total / 1048576).toFixed(1), 'MB');
