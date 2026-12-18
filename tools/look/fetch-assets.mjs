// Downloads the CC0 material sets named in assets.json into models/textures-src/<id>/ (kept out of the
// repository and out of the build) and writes models/textures-src/downloads.json: one record per file with its
// source URL, licence and size. Poly Haven files are checked against the md5 its index gives.
//   node tools/look/fetch-assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
// (TEXTURES_SRC: another folder for the sources; ASSETS: another list in assets.json's format)
const out = process.env.TEXTURES_SRC ? path.resolve(process.env.TEXTURES_SRC) : path.join(root, 'models/textures-src');
const UA = 'texture-fetch/1.0';
const list = JSON.parse(fs.readFileSync(process.env.ASSETS ? path.resolve(process.env.ASSETS) : path.join(here, 'assets.json'), 'utf8'));
const logFile = path.join(out, 'downloads.json');
fs.mkdirSync(out, { recursive: true });
const log = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : [];
const have = new Set(log.map((r) => r.url));
const save = () => fs.writeFileSync(logFile, JSON.stringify(log, null, 1));

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Entries of a zip (stored or deflated), read from its central directory. */
function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const files = [];
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(start, start + csize);
    if (!name.endsWith('/')) files.push({ name, data: method === 0 ? raw : zlib.inflateRawSync(raw) });
    p += 46 + nl + xl + cl;
  }
  return files;
}

const PH_MAPS = ['Diffuse', 'nor_gl', 'arm', 'Displacement'];
for (const a of list.polyhaven ?? []) {
  const index = JSON.parse((await get(`https://api.polyhaven.com/files/${a.id}`)).toString('utf8'));
  for (const map of a.maps ?? PH_MAPS) {
    const f = index[map]?.[a.res]?.jpg ?? index[map]?.[a.res]?.png;
    if (!f) { console.warn(`no ${map} ${a.res} for ${a.id}`); continue; }
    if (have.has(f.url)) continue;
    const data = await get(f.url);
    if (crypto.createHash('md5').update(data).digest('hex') !== f.md5) throw new Error(`md5 mismatch ${f.url}`);
    const dir = path.join(out, a.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, path.basename(f.url)), data);
    log.push({ set: a.id, file: `${a.id}/${path.basename(f.url)}`, url: f.url, page: `https://polyhaven.com/a/${a.id}`, source: 'Poly Haven', licence: 'CC0 1.0', bytes: data.length, use: a.use });
    have.add(f.url); save();
    console.log(a.id, map, data.length);
  }
}
for (const a of list.ambientcg ?? []) {
  const url = `https://ambientcg.com/get?file=${a.id}_${a.res}.zip`;
  if (have.has(url)) continue;
  const zip = await get(url);
  const dir = path.join(out, a.id);
  fs.mkdirSync(dir, { recursive: true });
  const kept = [];
  for (const f of unzip(zip)) {
    // images only: material definitions and scene files in the archive are not kept (its small preview picture is)
    if (!/\.(jpg|png)$/i.test(f.name) || /(^|[_/])(PREVIEW|NormalDX)/i.test(f.name) || f.name.includes('/')) continue;
    fs.writeFileSync(path.join(dir, path.basename(f.name)), f.data);
    kept.push(path.basename(f.name));
  }
  log.push({ set: a.id, file: `${a.id}/ (${kept.length} maps from the archive)`, kept, url, page: `https://ambientcg.com/a/${a.id}`, source: 'ambientCG', licence: 'CC0 1.0', bytes: zip.length, use: a.use });
  have.add(url); save();
  console.log(a.id, zip.length, kept.join(' '));
}
console.log('files', log.length, 'MB', (log.reduce((s, r) => s + r.bytes, 0) / 1048576).toFixed(1));
