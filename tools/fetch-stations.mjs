// Fetches the railway stations inside the map's box from OpenStreetMap (an Overpass instance) into
// data-raw/stations.json: their names and places, which the map's extract lacks. tools/build-map.mjs names the
// station buildings from it. Usage: node tools/fetch-stations.mjs
import { writeFileSync } from 'node:fs';

// (the map's box, as tools/build-map.mjs has it)
const BBOX = { s: 45.452, w: 9.165, n: 45.488, e: 9.215 };
const ENDPOINTS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const box = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const query = `[out:json][timeout:60];(node["railway"~"^(station|halt)$"](${box});way["railway"="station"](${box});relation["railway"="station"](${box}););out center tags;`;

for (const url of ENDPOINTS) {
  try {
    const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'User-Agent': 'corso-map-tools/1.0 (station names for a city map)' } });
    const text = await res.text();
    if (!res.ok || !text.trimStart().startsWith('{')) { console.warn(`${url}: ${res.status} ${text.slice(0, 120)}`); continue; }
    const j = JSON.parse(text);
    if (!Array.isArray(j.elements)) { console.warn(`${url}: ${text.slice(0, 120)}`); continue; }
    const stations = j.elements.map((e) => ({
      id: `${e.type}/${e.id}`, name: e.tags.name ?? null, lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon,
      railway: e.tags.railway, station: e.tags.station ?? null, train: e.tags.train ?? null, subway: e.tags.subway ?? null,
    }));
    writeFileSync('data-raw/stations.json', JSON.stringify({ source: url, fetched: j.osm3s?.timestamp_osm_base ?? null, attribution: 'OpenStreetMap contributors, ODbL', stations }, null, 1) + '\n');
    console.log(`${stations.length} stations from ${url}`);
    process.exit(0);
  } catch (e) {
    console.warn(`${url}: ${e.message}`);
  }
}
console.error('no Overpass instance answered');
process.exit(1);
