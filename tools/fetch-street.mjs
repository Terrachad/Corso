// Fetches what stands on and opens onto the pavements inside the map's box from OpenStreetMap (an Overpass instance)
// into public/data/street.json, in the map's own decimetres (x east, y south): the bars, cafes and restaurants (and
// whether they are mapped with tables outside), the shops by trade, bicycle and motorcycle stands, the BikeMi
// stations, benches, drinking fountains, post boxes and tram stops. src/render/streetScene.ts places the street
// kit by these. The map build does not read it. Usage: node tools/fetch-street.mjs
import { writeFileSync } from 'node:fs';

// (the map's box and projection, as tools/build-map.mjs has them)
const BBOX = { s: 45.452, w: 9.165, n: 45.488, e: 9.215 };
const LAT0 = 45.470, LON0 = 9.190, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat, lon) => [Math.round((lon - LON0) * K * COS0 * R * 10), Math.round(-(lat - LAT0) * K * R * 10)];
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const box = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const query = `[out:json][timeout:180];(
  nwr["amenity"~"^(cafe|bar|pub|restaurant|ice_cream|fast_food|biergarten|bicycle_parking|motorcycle_parking|bicycle_rental|bench|drinking_water|post_box)$"](${box});
  nwr["shop"](${box});
  node["railway"="tram_stop"](${box});
);out center tags;`;

async function ask(q) {
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': 'city-map-tools/1.0' } });
      const text = await res.text();
      if (!res.ok || !text.trimStart().startsWith('{')) { console.warn(`${url}: ${res.status} ${text.slice(0, 120)}`); continue; }
      const j = JSON.parse(text);
      if (Array.isArray(j.elements)) return { url, j };
    } catch (e) { console.warn(`${url}: ${e.message}`); }
  }
  console.error('no Overpass instance answered');
  process.exit(1);
}
const { url, j } = await ask(query);
// food: x, y, kind (0 cafe or bar, 1 restaurant, 2 ice cream, 3 fast food), tables outside (1 mapped yes, 2 mapped no, 0 not said)
// shops: x, y, trade (0 other, 1 greengrocer or grocer, 2 florist, 3 bakery or pastry, 4 books or news, 5 clothes and shoes, 6 bicycles, 7 motorcycles)
// stands: x, y, places (0: not said)
const out = { food: [], shops: [], bikeStands: [], motoStands: [], bikeShare: [], benches: [], fountains: [], postBoxes: [], tramStops: [] };
const FOOD = { cafe: 0, bar: 0, pub: 0, biergarten: 0, restaurant: 1, ice_cream: 2, fast_food: 3 };
const TRADE = [[/^(greengrocer|supermarket|convenience|deli|farm|butcher|seafood|cheese|wine|alcohol)$/, 1], [/^(florist|garden_centre)$/, 2], [/^(bakery|pastry|confectionery|chocolate)$/, 3], [/^(books|newsagent|kiosk|stationery)$/, 4], [/^(clothes|shoes|boutique|fashion|bag|jewelry|tailor)$/, 5], [/^bicycle$/, 6], [/^(motorcycle|scooter)$/, 7]];
for (const e of j.elements) {
  const t = e.tags ?? {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (lat === undefined || lat < BBOX.s || lat > BBOX.n || lon < BBOX.w || lon > BBOX.e) continue;
  const [x, y] = project(lat, lon), a = t.amenity;
  // (what is mapped on an upper floor or under ground opens onto no pavement)
  if (t.level && Number(t.level) !== 0) continue;
  if (a in FOOD) out.food.push(x, y, FOOD[a], t.outdoor_seating === 'no' ? 2 : t.outdoor_seating && t.outdoor_seating !== 'no' ? 1 : 0);
  else if (a === 'bicycle_parking') out.bikeStands.push(x, y, Math.min(60, Number(t.capacity) || 0));
  else if (a === 'motorcycle_parking') out.motoStands.push(x, y, Math.min(60, Number(t.capacity) || 0));
  else if (a === 'bicycle_rental') out.bikeShare.push(x, y, Math.min(60, Number(t.capacity) || 0));
  else if (a === 'bench') out.benches.push(x, y);
  else if (a === 'drinking_water') out.fountains.push(x, y);
  else if (a === 'post_box') out.postBoxes.push(x, y);
  else if (t.railway === 'tram_stop') out.tramStops.push(x, y);
  else if (t.shop && t.shop !== 'vacant') out.shops.push(x, y, (TRADE.find(([re]) => re.test(t.shop)) ?? [0, 0])[1]);
}
const file = { v: 1, attribution: '© OpenStreetMap contributors, ODbL 1.0', extracted: j.osm3s?.timestamp_osm_base, ...out };
writeFileSync('public/data/street.json', JSON.stringify(file));
console.log(url, Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length / (k === 'benches' || k === 'fountains' || k === 'postBoxes' || k === 'tramStops' ? 2 : k === 'food' ? 4 : 3)])));
