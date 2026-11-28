// debug: the raw OSM ways (drivable highways and tram rails) with a node within R m of a map point (metres), and their tags
import { readFileSync } from 'node:fs';
const [X, Y, R] = process.argv.slice(2).map(Number);
const LAT0 = 45.470, LON0 = 9.190, RE = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const raw = JSON.parse(readFileSync('data-raw/milano.json', 'utf8'));
const nodes = new Map();
for (const e of raw.elements) if (e.type === 'node') nodes.set(e.id, e);
for (const e of raw.elements) {
  if (e.type !== 'way' || !e.tags || !(e.tags.highway || e.tags.railway)) continue;
  let best = 1e9;
  for (const id of e.nodes) { const n = nodes.get(id); if (!n) continue; const x = (n.lon - LON0) * K * COS0 * RE, y = -(n.lat - LAT0) * K * RE; best = Math.min(best, Math.hypot(x - X, y - Y)); }
  if (best < R) console.log(`way ${e.id} (${best.toFixed(0)} m): ${Object.entries(e.tags).filter(([k]) => !/^(name:|source|wikidata|wikipedia)/.test(k)).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
