// Fetches the ground's surveyed heights for the whole map box from the Comune di Milano's topographic database (DBT
// 2020, "DBGT", CC BY: see licenses/DBT-Comune-di-Milano-ground.txt) into data-raw/dbt/ground.json. tools/build-map.mjs
// reads it for the ground the city stands on ("the ground", tools/lib/ground.mjs).
//
// Usage: node tools/fetch-dbt-ground.mjs
//   It takes a while and can be stopped: each page is kept as it arrives (in data-raw/dbt-pages/, or DBT_PAGES=<dir>),
//   and a run after a stop or a failure fetches only the pages it lacks. DBT_FRESH=1 fetches every page again.
//
// What it fetches, each layer queried with the map's box in its native CRS (RDN2008 / UTM 32N, EPSG:7791) with Z, and
// put in the map's frame (decimetres east and south of 45.470 N, 9.190 E, as tools/build-map.mjs projects OSM), heights
// in centimetres above sea level:
//  - the spot heights (punto quotato), with their seat: '01' on the ground;
//  - the surfaces that carry traffic (vehicle, cycle and pedestrian circulation areas, road areas), each vertex with
//    its height, and each surface's level ('01' under something, as a street under a bridge or in an underpass; '02'
//    in the open) and seat ('01' on the ground, '02' on a structure, as a bridge's deck), and a footway's zone ('06' a
//    stepped path, '09' a square, '01' a pavement);
//  - the bridges' outlines, the retaining walls and the railway's tracks (with their level and seat);
//  - the green areas (gardens, lawns, flower beds), each vertex with its height: a park's slopes, a moat's floor;
//  - the architectural details on the ground (the outdoor flights of steps among them) and the yards and open spaces
//    round buildings (a church's forecourt, a square's podium), with their kind and heights;
//  - the buildings' volumes: each one's outline and the height of its foot (the ring's height), its top and its
//    height, and whether it stands over a portico;
//  - the water: the service's layers whose names say water (looked up by name in the service's list; none is fatal).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SERVICE = process.env.DBT_SERVICE ?? 'https://gisportal.comune.milano.it/federated/rest/services/DBGT/Milano_2020_DBGT/FeatureServer';
// (the map's box, tools/build-map.mjs: 45.452 to 45.488 N, 9.165 to 9.215 E)
const BOX = { xmin: 9.165, ymin: 45.452, xmax: 9.215, ymax: 45.488, spatialReference: { wkid: 4326 } };
const PAGES = process.env.DBT_PAGES ?? 'data-raw/dbt-pages';
const FRESH = process.env.DBT_FRESH === '1';
const PAGE = 1000;
const UA = { 'User-Agent': 'corso-map-tools/1.0 (ground heights for a city map)' };

// [layer id, name in the output, kind, what the service names it (checked against its list, a warning if it differs)]
const LAYERS = [
  [5, 'spots', 'point', /punto quotato/i],
  [39, 'veicolare', 'surface', /circolazione veicolare/i],
  [37, 'ciclabile', 'surface', /circolazione ciclabile/i],
  [38, 'pedonale', 'surface', /circolazione pedonale/i],
  [41, 'stradale', 'surface', /area stradale/i],
  [34, 'ponte', 'surface', /ponte|viadotto|cavalcavia/i],
  [49, 'muro', 'surface', /muro/i],
  [36, 'verde', 'surface', /area verde/i],
  [29, 'detail', 'surface', /particolare architettonico/i],
  [44, 'yard', 'surface', /area attrezzata/i],
  [35, 'tracks', 'line', /ferroviari/i],
  [30, 'volumes', 'volume', /volumetric/i],
];
// (the water's layers: found by name, polygons with their heights; a name that also says "line" or "axis" is the
// watercourse's centre line, not its surface)
const WATER = /specchio d.acqua|area bagnata|bacino idrico|invaso/i;

// the map's projection (tools/build-map.mjs)
const LAT0 = 45.470, LON0 = 9.190, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat, lon) => [Math.round((lon - LON0) * K * COS0 * R * 10), Math.round(-(lat - LAT0) * K * R * 10)];
// inverse transverse Mercator, zone 32N (Krueger series to n^4; RDN2008 is ETRF2000, within a metre of WGS84 here)
const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, E0 = 500000, LON_C = 9;
const n = f / (2 - f), A = (a / (1 + n)) * (1 + n * n / 4 + n ** 4 / 64);
const beta = [n / 2 - (2 / 3) * n * n + (37 / 96) * n ** 3 - n ** 4 / 360, n * n / 48 + n ** 3 / 15 - (437 / 1440) * n ** 4, (17 / 480) * n ** 3 - (37 / 840) * n ** 4, (4397 / 161280) * n ** 4];
const delta = [2 * n - (2 / 3) * n * n - 2 * n ** 3 + (116 / 45) * n ** 4, (7 / 3) * n * n - (8 / 5) * n ** 3 - (227 / 45) * n ** 4, (56 / 15) * n ** 3 - (136 / 35) * n ** 4, (4279 / 630) * n ** 4];
const utmToLatLon = (E, N) => {
  const xi = N / (k0 * A), eta = (E - E0) / (k0 * A);
  let xp = xi, ep = eta;
  for (let j = 1; j <= 4; j++) { xp -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); ep -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
  const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
  let phi = chi;
  for (let j = 1; j <= 4; j++) phi += delta[j - 1] * Math.sin(2 * j * chi);
  return [phi / K, LON_C + Math.atan2(Math.sinh(ep), Math.cos(xp)) / K];
};
/** a vertex [E, N, z] in the map's frame: x, y in dm, z in cm (a vertex without a height: NaN, dropped later) */
const local = (q) => { const [lat, lon] = utmToLatLon(q[0], q[1]); return [...project(lat, lon), q.length > 2 && q[2] != null ? Math.round(q[2] * 100) : NaN]; };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (url, what) => {
  let last;
  for (let t = 0; t < 6; t++) {
    try {
      const res = await fetch(url, { headers: UA });
      if (res.status === 403 || res.status === 407) throw Object.assign(new Error(`${what}: HTTP ${res.status} (the server, or a proxy before it, refused: is ${new URL(SERVICE).host} reachable from here?)`), { fatal: true });
      const j = await res.json();
      if (!j.error) return j;
      last = new Error(`${what}: ${JSON.stringify(j.error)}`);
    } catch (e) {
      if (e.fatal) throw e;
      last = e;
    }
    await sleep(2500 * (t + 1));
  }
  throw last;
};
const pick = (attrs, re) => { const k = Object.keys(attrs).find((key) => re.test(key)); return k ? attrs[k] : undefined; };

// ---- the service's own list of layers: the names checked, the water's layers found
const list = await get(`${SERVICE}?f=json`, 'the service');
const names = new Map((list.layers ?? []).map((l) => [l.id, l.name]));
for (const [id, name, , re] of LAYERS) {
  const said = names.get(id);
  if (said === undefined) console.warn(`layer ${id} (${name}) is not in the service's list`);
  else if (!re.test(said)) console.warn(`layer ${id} (${name}) is named "${said}" in the service`);
}
const water = [...names].filter(([, nm]) => WATER.test(nm) && !/linea|asse/i.test(nm));
for (const [id, nm] of water) LAYERS.push([id, `water-${id}`, 'surface', WATER, nm]);
if (!water.length) console.warn('no water layer found by name: the canals keep their level from their banks');

// ---- each layer, page by page
const envelope = { geometry: JSON.stringify(BOX), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', where: '1=1' };
mkdirSync(PAGES, { recursive: true });
const shapeOf = (kind, ft) => {
  const at = ft.attributes ?? {}, g = ft.geometry ?? {};
  if (kind === 'point') return g.x === undefined ? null : { id: at.OBJECTID, sed: pick(at, /_sed$/i), p: local([g.x, g.y, g.z]) };
  const lines = (g.rings ?? g.paths ?? []).map((l) => l.flatMap(local));
  if (!lines.length) return null;
  if (kind === 'volume') {
    // (the foot: the lowest height of the outline's vertices, which the survey gives all alike)
    const zs = lines[0].filter((_, i) => i % 3 === 2 && Number.isFinite(lines[0][i]));
    return { id: at.OBJECTID, foot: zs.length ? Math.min(...zs) : null, qe: at.un_vol_qe != null ? Math.round(at.un_vol_qe * 100) : null, av: at.un_vol_av != null ? Math.round(at.un_vol_av * 100) : null, por: at.un_vol_por,
      ring: lines[0].filter((_, i) => i % 3 !== 2) };
  }
  const out = { id: at.OBJECTID, liv: pick(at, /_liv$/i), sed: pick(at, /_sed$/i) };
  // (a footway's zone, '09' a square; a detail's, a yard's or a wall's kind: '02' an outdoor flight of steps, '03' a
  // generic open space round a building, a retaining wall or a made bank)
  const zon = pick(at, /_zon$/i); if (zon != null) out.zon = zon;
  const ty = pick(at, /_ty$/i); if (ty != null) out.ty = ty;
  if (kind === 'line') out.paths = lines; else out.rings = lines;
  return out;
};
const result = {
  source: SERVICE, licence: 'CC BY, Comune di Milano (DBT 2020)', fetched: new Date().toISOString().slice(0, 10),
  frame: 'x, y: dm east and south of 45.470 N, 9.190 E; z: cm above sea level', box: BOX, layers: {},
};
for (const [id, name, kind, , label] of LAYERS) {
  const total = (await get(`${SERVICE}/${id}/query?${new URLSearchParams({ ...envelope, returnCountOnly: 'true', f: 'json' })}`, `${name}: count`)).count ?? 0;
  const feats = [];
  for (let off = 0; off < total; ) {
    const file = join(PAGES, `${name}-${id}-${off}.json`);
    let page = !FRESH && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!page) {
      const q = { ...envelope, outFields: '*', returnGeometry: 'true', returnZ: 'true', outSR: '7791', orderByFields: 'OBJECTID', resultOffset: String(off), resultRecordCount: String(PAGE), f: 'json' };
      const j = await get(`${SERVICE}/${id}/query?${new URLSearchParams(q)}`, `${name}: features ${off}`);
      page = { n: j.features.length, features: j.features.map((ft) => shapeOf(kind, ft)).filter(Boolean) };
      writeFileSync(file, JSON.stringify(page));
    }
    feats.push(...page.features);
    if (!page.n) break;
    off += page.n;
    process.stdout.write(`\r${name} (layer ${id}${label ? `, ${label}` : ''}): ${Math.min(off, total)} of ${total}   `);
  }
  process.stdout.write('\n');
  result.layers[name] = feats;
}

// ---- written compactly: the spots as flat arrays, the rest as the features themselves (vertices x, y, z flat)
const spots = result.layers.spots;
result.layers.spots = { sed: spots.map((s) => s.sed ?? null), p: spots.flatMap((s) => s.p) };
mkdirSync('data-raw/dbt', { recursive: true });
writeFileSync('data-raw/dbt/ground.json', JSON.stringify(result) + '\n');
const count = Object.entries(result.layers).map(([k, v]) => `${k} ${Array.isArray(v) ? v.length : v.sed.length}`).join(', ');
console.log(`wrote data-raw/dbt/ground.json: ${count}`);
