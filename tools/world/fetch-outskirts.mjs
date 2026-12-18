// Fetches greater Milan round the mapped centre from OpenStreetMap (Overpass), for the ground that goes on past the
// map's sides (tools/world/bake-outskirts.py paints it). Raw answers go to the assets store, outside the checkout:
//   node tools/world/fetch-outskirts.mjs [out dir]      (default D:/v.o-wt/portfolio-projects/corso-assets/outskirts)
// Two squares on the map's own projection (tools/build-map.mjs): the near one, 5,120 m each way from the centre, with
// every building's outline and every street; the far one, 12,288 m each way, with the main roads, the railways, the
// land's use, the water, and a point for every building. Data (c) OpenStreetMap contributors, ODbL 1.0.
import { writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';

const OUT = process.argv[2] ?? 'D:/v.o-wt/portfolio-projects/corso-assets/outskirts';
const LAT0 = 45.470, LON0 = 9.190, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
/** the square `half` metres each way from the centre, cut `n` by `n`: each part as south, west, north, east */
const boxes = (half, n) => {
  const out = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x0 = -half + (2 * half * i) / n, x1 = -half + (2 * half * (i + 1)) / n, y0 = -half + (2 * half * j) / n, y1 = -half + (2 * half * (j + 1)) / n;
    out.push([LAT0 - y1 / (K * R), LON0 + x0 / (K * COS0 * R), LAT0 - y0 / (K * R), LON0 + x1 / (K * COS0 * R)].map((v) => v.toFixed(6)).join(','));
  }
  return out;
};
const NEAR = 5120, FAR = 12288;
const STREETS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const MAIN = 'motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link';
const jobs = [];
boxes(NEAR, 4).forEach((b, i) => jobs.push([`near-roofs-${i}`, `(way["building"](${b});relation["building"](${b}););out geom qt;`]));
jobs.push(['near-streets', `way["highway"~"^(${STREETS})$"](${boxes(NEAR, 1)[0]});out geom qt;`]);
jobs.push(['far-roads', `(way["highway"~"^(${MAIN})$"](${boxes(FAR, 1)[0]});way["railway"~"^(rail|light_rail)$"](${boxes(FAR, 1)[0]});way["waterway"~"^(river|canal)$"](${boxes(FAR, 1)[0]}););out geom qt;`]);
boxes(FAR, 2).forEach((b, i) => jobs.push([`far-land-${i}`, `(way["landuse"](${b});relation["landuse"](${b});way["leisure"~"^(park|garden|pitch|golf_course|sports_centre|stadium|recreation_ground|nature_reserve)$"](${b});relation["leisure"~"^(park|garden|nature_reserve|golf_course)$"](${b});way["natural"~"^(water|wood|scrub|grassland)$"](${b});relation["natural"~"^(water|wood)$"](${b});way["aeroway"~"^(runway|taxiway|apron)$"](${b}););out geom qt;`]));
boxes(FAR, 3).forEach((b, i) => jobs.push([`far-building-points-${i}`, `way["building"](${b});out ids center qt;`]));

const ENDPOINTS = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
mkdirSync(OUT, { recursive: true });
for (const [name, q] of jobs) {
  const file = `${OUT}/${name}.json`;
  if (existsSync(file) && statSync(file).size > 1000) { console.log(`${name}: kept`); continue; }
  let done = false;
  for (let turn = 0; turn < 8 && !done; turn++) {
    const url = ENDPOINTS[turn % ENDPOINTS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'city-ground-bake/1.0' }, body: 'data=' + encodeURIComponent(`[out:json][timeout:600][maxsize:1500000000];${q}`) });
      const text = await res.text();
      if (!res.ok || !text.trimEnd().endsWith('}') || /"remark":\s*"runtime error/.test(text.slice(-600))) throw new Error(`${res.status} ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
      writeFileSync(file, text);
      console.log(`${name}: ${(text.length / 1048576).toFixed(1)} MB from ${new URL(url).host}`);
      done = true;
    } catch (e) { console.log(`${name}: ${new URL(url).host} failed: ${String(e.message).slice(0, 160)}`); await new Promise((r) => setTimeout(r, 15000)); }
  }
  if (!done) console.log(`${name}: NOT FETCHED`);
}
