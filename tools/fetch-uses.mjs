// Fetches what the houses inside the map's box are used for from OpenStreetMap (an Overpass instance) into
// data-raw/uses.json: every shop, office, bank, hotel, school, church, museum and the like, as a point (a node, or a
// way's or relation's middle) with its tags, and the grounds of schools, universities, hospitals and works as
// outlines. The map's extract (data-raw/milano.json) holds the buildings and their own tags, but none of the points
// mapped inside them. tools/world/build-uses.mjs reads both. Usage: node tools/fetch-uses.mjs
import { writeFileSync } from 'node:fs';

// (the map's box, as tools/build-map.mjs has it)
const BBOX = { s: 45.452, w: 9.165, n: 45.488, e: 9.215 };
const ENDPOINTS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const box = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const KEYS = ['shop', 'office', 'amenity', 'tourism', 'healthcare', 'government', 'craft', 'leisure'];
// (benches, bins, parking and the street's own furniture are no use of a house)
const SKIP = /^(bench|waste_basket|bicycle_parking|parking|parking_space|parking_entrance|motorcycle_parking|bicycle_rental|drinking_water|fountain|telephone|post_box|vending_machine|recycling|taxi|charging_station|atm|clock|toilets|shelter|waste_disposal|information|artwork|picnic_table|playground|park|garden|pitch|dog_park|outdoor_seating|car_sharing|kick-scooter_rental|scooter_rental|parcel_locker|letter_box|compressed_air|bicycle_repair_station|water_point|grit_bin|hunting_stand|viewpoint|attraction|yes)$/;
const points = KEYS.map((k) => `nwr["${k}"](${box});`).join('');
const grounds = `way["amenity"~"^(school|university|college|hospital|kindergarten|clinic)$"](${box});relation["amenity"~"^(school|university|college|hospital|kindergarten|clinic)$"](${box});way["landuse"~"^(industrial|commercial|retail|railway|military|religious|education)$"](${box});relation["landuse"~"^(industrial|commercial|retail|railway|military|religious|education)$"](${box});`;
const KEEP = ['name', 'brand', 'operator', 'building', 'building:levels', 'cuisine', 'religion', 'denomination', 'stars', 'rooms', 'level', 'addr:street', 'addr:housenumber', 'isced:level', 'landuse', 'start_date', 'architect'];

async function ask(query) {
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'User-Agent': 'corso-map-tools/1.0 (building uses for a city map)' } });
      const text = await res.text();
      if (!res.ok || !text.trimStart().startsWith('{')) { console.warn(`${url}: ${res.status} ${text.slice(0, 120)}`); continue; }
      const j = JSON.parse(text);
      if (Array.isArray(j.elements)) return { url, j };
    } catch (e) { console.warn(`${url}: ${e.message}`); }
  }
  console.error('no Overpass instance answered');
  process.exit(1);
}
const round = (v) => Math.round(v * 1e7) / 1e7;
const a = await ask(`[out:json][timeout:180];(${points});out center tags;`);
const b = await ask(`[out:json][timeout:180];(${grounds});out geom tags;`);
const uses = [];
for (const e of a.j.elements) {
  const t = e.tags ?? {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (lat === undefined) continue;
  const tags = {};
  for (const k of KEYS) if (t[k] && !SKIP.test(t[k])) tags[k] = t[k];
  if (!Object.keys(tags).length) continue;
  for (const k of KEEP) if (t[k]) tags[k] = t[k];
  uses.push({ id: `${e.type}/${e.id}`, lat: round(lat), lon: round(lon), tags });
}
const areas = [];
for (const e of b.j.elements) {
  const t = e.tags ?? {};
  const rings = e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry);
  for (const g of rings) {
    if (!g || g.length < 4) continue;
    areas.push({ id: `${e.type}/${e.id}`, use: t.amenity ?? t.landuse, name: t.name ?? null, ring: g.flatMap((p) => [round(p.lat), round(p.lon)]) });
  }
}
writeFileSync('data-raw/uses.json', JSON.stringify({ source: a.url, fetched: a.j.osm3s?.timestamp_osm_base ?? null, attribution: 'OpenStreetMap contributors, ODbL', uses, areas }) + '\n');
console.log(`${uses.length} uses, ${areas.length} grounds from ${a.url}`);
