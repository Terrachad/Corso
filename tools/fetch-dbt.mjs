// Fetches the Comune di Milano's topographic database (DBT 2020, "DBGT", CC BY: see licenses/DBT-Comune-di-Milano.txt)
// around the Cavalcavia Eugenio Bussa into data-raw/dbt/bussa.json: the surfaces that carry traffic (vehicle, cycle
// and pedestrian circulation areas, road areas), the bridge's outline and the retaining walls, each vertex with its
// height above sea level. tools/build-map.mjs reads it for the deck's real heights (see "raised roads": the deck's
// heights from the DBT). Usage: node tools/fetch-dbt.mjs
//
// The service is the city's own: each layer queried with the box below, in its native CRS (RDN2008 / UTM 32N,
// EPSG:7791) with Z, every attribute; the vertices are then put in the map's local frame (decimetres east and south of
// 45.470 N, 9.190 E, as tools/build-map.mjs projects OSM) and the heights in centimetres.
import { writeFileSync, mkdirSync } from 'node:fs';

const SERVICE = 'https://gisportal.comune.milano.it/federated/rest/services/DBGT/Milano_2020_DBGT/FeatureServer';
// (the Bussa, its two ramps and the slab beside it, with 40 m round them: x -510..-80, y -1810..-1480 in map metres)
const BOX = { xmin: 9.18346, ymin: 45.48331, xmax: 9.18897, ymax: 45.48628, spatialReference: { wkid: 4326 } };
const LAYERS = [
  [34, 'ponte'], // 020301 ponte / viadotto / cavalcavia
  [39, 'veicolare'], // 010101 area di circolazione veicolare
  [37, 'ciclabile'], // 010103 area di circolazione ciclabile
  [38, 'pedonale'], // 010102 area di circolazione pedonale
  [41, 'stradale'], // 010104 area stradale
  [49, 'muro'], // 020401 muro di sostegno e ritenuta del terreno
];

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

const out = { source: SERVICE, licence: 'CC BY, Comune di Milano (DBT 2020)', fetched: new Date().toISOString().slice(0, 10), frame: 'x, y: dm east and south of 45.470 N, 9.190 E; z: cm above sea level', layers: {} };
for (const [id, name] of LAYERS) {
  const p = new URLSearchParams({
    geometry: JSON.stringify(BOX), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
    where: '1=1', outFields: '*', returnGeometry: 'true', returnZ: 'true', outSR: '7791', orderByFields: 'OBJECTID', f: 'json',
  });
  let j;
  for (let t = 0; t < 4; t++) {
    try { j = await (await fetch(`${SERVICE}/${id}/query?${p}`, { headers: { 'User-Agent': 'corso-map-tools/1.0' } })).json(); if (!j.error) break; } catch (e) { j = { error: String(e) }; }
    await new Promise((r) => setTimeout(r, 2000 * (t + 1)));
  }
  if (j.error) throw new Error(`${name}: ${JSON.stringify(j.error)}`);
  if (j.exceededTransferLimit) throw new Error(`${name}: more features than one page`);
  // (each feature: its id, its level and seat codes where the layer has them, its rings as x, y, z triples)
  const pick = (attrs, re) => { const k = Object.keys(attrs).find((key) => re.test(key)); return k ? attrs[k] : undefined; };
  out.layers[name] = j.features.map((ft) => {
    const at = ft.attributes;
    const rings = (ft.geometry?.rings ?? []).map((ring) => ring.flatMap(([E, N, z]) => { const [lat, lon] = utmToLatLon(E, N); return [...project(lat, lon), Math.round(z * 100)]; }));
    return { id: at.OBJECTID, liv: pick(at, /_liv$/i), sed: pick(at, /_sed$/i), ty: pick(at, /_ty_d$/i), rings };
  });
  console.log(`${name} (layer ${id}): ${j.features.length} features`);
}
mkdirSync('data-raw/dbt', { recursive: true });
writeFileSync('data-raw/dbt/bussa.json', JSON.stringify(out) + '\n');
console.log('wrote data-raw/dbt/bussa.json');
