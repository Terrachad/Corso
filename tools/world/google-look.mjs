// Aerial and street pictures of a spot of the map from Google (Maps Static satellite, Street View Static), to check
// what is painted on the roadway and how it is paved against the real street. Every picture is cached and fetched
// once; every request is counted (requests.json in the cache). The key is read from VITE_GOOGLE_MAPS_KEY (the
// environment, or the main checkout's .env.local) and never printed: logged addresses carry key=REDACTED.
//
//   node tools/world/google-look.mjs aerial <name> <x> <z> [zoom=20]     map metres (x east, z south) at the centre
//   node tools/world/google-look.mjs street <name> <x> <z> <heading> [pitch=-20] [fov=90]
//   (CACHE: the cache folder, default F:/corso-google/marks)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const CACHE = process.env.CACHE ?? 'F:/corso-google/marks';
mkdirSync(CACHE, { recursive: true });
const [kind, name, ...rest] = process.argv.slice(2);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const [LAT0, LON0] = city.origin, K = Math.PI / 180, R = 6371008.8, COS0 = Math.cos(LAT0 * K);
/** the map's metres to latitude and longitude (tools/build-map.mjs project, inverted) */
const latLon = (x, z) => [LAT0 - z / (K * R), LON0 + x / (K * COS0 * R)];

const key = (() => {
  if (process.env.VITE_GOOGLE_MAPS_KEY) return process.env.VITE_GOOGLE_MAPS_KEY;
  const f = 'D:/v.o-wt/portfolio-projects/milano-drive/.env.local';
  if (!existsSync(f)) return null;
  const m = readFileSync(f, 'utf8').match(/^VITE_GOOGLE_MAPS_KEY=(.*)$/m);
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
})();
if (!key) { console.error('no VITE_GOOGLE_MAPS_KEY'); process.exit(2); }

const counter = join(CACHE, 'requests.json');
const count = existsSync(counter) ? JSON.parse(readFileSync(counter, 'utf8')) : { static: 0, streetview: 0, metadata: 0 };
const get = async (base, params, what, ext) => {
  const q = new URLSearchParams(params).toString();
  const file = join(CACHE, `${createHash('sha1').update(`${base}?${q}`).digest('hex').slice(0, 16)}.${ext}`);
  if (existsSync(file)) return { file, cached: true };
  const res = await fetch(`${base}?${q}&key=${encodeURIComponent(key)}`);
  count[what]++;
  writeFileSync(counter, JSON.stringify(count));
  if (!res.ok) { console.error(`${what} ${res.status} ${base}?${q}&key=REDACTED`); process.exit(3); }
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return { file, cached: false };
};

if (kind === 'aerial') {
  const [x, z, zoom = 20] = rest.map(Number);
  const [lat, lon] = latLon(x, z);
  const { file, cached } = await get('https://maps.googleapis.com/maps/api/staticmap', { center: `${lat.toFixed(7)},${lon.toFixed(7)}`, zoom: String(zoom), size: '640x640', scale: '2', maptype: 'satellite', format: 'png' }, 'static', 'png');
  // metres a pixel of the 1280 px picture (web mercator at this latitude)
  const mpp = (156543.03392 * Math.cos(lat * K)) / 2 ** zoom / 2;
  console.log(JSON.stringify({ name, file, cached, x, z, zoom, mpp, half: (1280 * mpp) / 2, requests: count }));
} else if (kind === 'street') {
  const [x, z, heading, pitch = -20, fov = 90] = rest.map(Number);
  const [lat, lon] = latLon(x, z);
  const loc = `${lat.toFixed(7)},${lon.toFixed(7)}`;
  const meta = await get('https://maps.googleapis.com/maps/api/streetview/metadata', { location: loc, radius: '30', source: 'outdoor' }, 'metadata', 'json');
  const m = JSON.parse(readFileSync(meta.file, 'utf8'));
  if (m.status !== 'OK') { console.log(JSON.stringify({ name, status: m.status })); process.exit(0); }
  const { file, cached } = await get('https://maps.googleapis.com/maps/api/streetview', { location: loc, radius: '30', source: 'outdoor', size: '640x640', heading: String(heading), pitch: String(pitch), fov: String(fov) }, 'streetview', 'jpg');
  console.log(JSON.stringify({ name, file, cached, date: m.date, pano: m.location, requests: count }));
} else { console.error('usage: aerial|street ...'); process.exit(2); }
