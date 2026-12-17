// Fetches what the railway's stations, the Triennale and the Torre Velasca's shaft are built from, for the sites tools/build-map.mjs gives
// their real forms ("station sites"):
//  - data-raw/stations/dbt.json: the Comune di Milano's topographic database (DBT 2020, "DBGT", CC BY: see
//    licenses/station-sites.txt) round each site: the buildings' volumes with their surveyed heights (020101 unità
//    volumetrica), the railway platforms (020205 manufatto infrastruttura di trasporto, type 12 "banchina /
//    marciapiede ferroviario"), the tracks (010202 elemento ferroviario) and the ground's spot heights (punto quotato,
//    ground only), every vertex in the map's local frame (decimetres east and south of 45.470 N, 9.190 E, as
//    tools/build-map.mjs projects OSM) with its height above sea level in centimetres;
//  - data-raw/stations/osm.json: the stations' platforms as OpenStreetMap maps them (railway=platform areas, ODbL),
//    which the map's extract lacks: the survey draws a platform only where nothing covers it, OSM the whole of it.
// Usage: node tools/fetch-station-sites.mjs
import { writeFileSync, mkdirSync } from 'node:fs';

const SERVICE = 'https://gisportal.comune.milano.it/federated/rest/services/DBGT/Milano_2020_DBGT/FeatureServer';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const UA = { 'User-Agent': 'corso-map-tools/1.0 (station sites for a city map)' };

// the sites, in map metres (x east, y south): the whole yard for its platforms and tracks, and a smaller box round the
// buildings for their volumes
const SITES = {
  cadorna: { yard: [-1700, -420, -1000, 320], volumes: [-1235, 120, -1040, 240] },
  garibaldi: { yard: [-700, -2000, -120, -1500], volumes: [-390, -1690, -150, -1535] },
  centrale: { yard: [950, -2002, 1450, -1600], volumes: [985, -1985, 1315, -1640] },
  triennale: { yard: null, volumes: [-1325, -335, -1190, -195] },
  // (the Triennale's side of the park along Viale Emilio Alemagna: the small houses OSM gives no height)
  alemagna: { yard: null, volumes: [-1400, -360, -1140, 20] },
  // (the Torre Velasca: OSM gives its top, 62 to 90 m, over a core of 297 m2; the survey has the shaft it stands on)
  velasca: { yard: null, volumes: [25, 1095, 85, 1150] },
};
const LAYERS = {
  volumes: [30, '1=1'], // 020101 unità volumetrica
  platforms: [40, "man_tr_ty = '12'"], // 020205 manufatto infrastruttura di trasporto: banchina / marciapiede ferroviario
  tracks: [35, '1=1'], // 010202 tratti minimi dell'elemento ferroviario
  spots: [5, "PT_QUO_SED = '01'"], // punto quotato, on the ground
};

// the map's projection (tools/build-map.mjs)
const LAT0 = 45.470, LON0 = 9.190, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat, lon) => [Math.round((lon - LON0) * K * COS0 * R * 10), Math.round(-(lat - LAT0) * K * R * 10)];
const toLatLon = (x, y) => [LAT0 - y / (K * R), LON0 + x / (K * COS0 * R)];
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
const local = ([E, N, z]) => { const [lat, lon] = utmToLatLon(E, N); return [...project(lat, lon), Math.round(z * 100)]; };
const envelope = ([x0, y0, x1, y1]) => { const [s, w] = toLatLon(x0, y1), [nn, e] = toLatLon(x1, y0); return { xmin: w, ymin: s, xmax: e, ymax: nn, spatialReference: { wkid: 4326 } }; };

const query = async (id, where, box) => {
  const feats = [];
  for (let off = 0; ; off += 1000) {
    const p = new URLSearchParams({
      geometry: JSON.stringify(envelope(box)), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      where, outFields: '*', returnGeometry: 'true', returnZ: 'true', outSR: '7791', orderByFields: 'OBJECTID', resultOffset: String(off), resultRecordCount: '1000', f: 'json',
    });
    let j;
    for (let t = 0; t < 4; t++) {
      try { j = await (await fetch(`${SERVICE}/${id}/query?${p}`, { headers: UA })).json(); if (!j.error) break; } catch (e) { j = { error: String(e) }; }
      await new Promise((r) => setTimeout(r, 2000 * (t + 1)));
    }
    if (j.error) throw new Error(`layer ${id}: ${JSON.stringify(j.error)}`);
    feats.push(...j.features);
    if (!j.exceededTransferLimit && j.features.length < 1000) break;
  }
  return feats;
};
// (each feature: its id, the attributes the build reads, its rings, paths or point as x, y, z triples, flat)
const shape = (layer, ft) => {
  const at = ft.attributes, g = ft.geometry ?? {};
  const lines = g.rings ?? g.paths ?? (g.x !== undefined ? [[[g.x, g.y, g.z]]] : []);
  const geom = lines.map((l) => l.flatMap((q) => local(q)));
  if (layer === 'volumes') return { id: at.OBJECTID, av: at.un_vol_av, qe: at.un_vol_qe, por: at.un_vol_por, ed: at.cediuv, rings: geom };
  if (layer === 'platforms') return { id: at.OBJECTID, rings: geom };
  if (layer === 'tracks') return { id: at.OBJECTID, liv: at.el_fer_liv, sed: at.el_fer_sed, paths: geom };
  return { id: at.OBJECTID, p: geom[0] };
};

const dbt = { source: SERVICE, licence: 'CC BY, Comune di Milano (DBT 2020)', fetched: new Date().toISOString().slice(0, 10), frame: 'x, y: dm east and south of 45.470 N, 9.190 E; z: cm above sea level', sites: {} };
for (const [name, site] of Object.entries(SITES)) {
  const out = (dbt.sites[name] = { yard: site.yard, volumesBox: site.volumes });
  for (const [layer, [id, where]] of Object.entries(LAYERS)) {
    const box = layer === 'volumes' ? site.volumes : site.yard;
    if (!box) continue;
    const feats = await query(id, where, box);
    out[layer] = feats.map((ft) => shape(layer, ft));
    console.log(`${name} ${layer} (layer ${id}): ${feats.length}`);
  }
}

mkdirSync('data-raw/stations', { recursive: true });
writeFileSync('data-raw/stations/dbt.json', JSON.stringify(dbt) + '\n');

// the stations' platforms in OpenStreetMap: railway=platform areas in the yards (closed ways), not the tram's or the
// buses' (lines along the kerb), nor the underground's
let osm = null;
const bbox = (b) => { const [s, w] = toLatLon(b[0], b[3]), [nn, e] = toLatLon(b[2], b[1]); return `${s.toFixed(6)},${w.toFixed(6)},${nn.toFixed(6)},${e.toFixed(6)}`; };
const ql = `[out:json][timeout:90];(${Object.values(SITES).filter((s) => s.yard).map((s) => `way["railway"="platform"](${bbox(s.yard)});`).join('')});out body geom;`;
for (const url of OVERPASS) {
  try {
    const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: ql }), headers: UA });
    const text = await res.text();
    if (!res.ok || !text.trimStart().startsWith('{')) { console.warn(`${url}: ${res.status} ${text.slice(0, 120)}`); continue; }
    const j = JSON.parse(text);
    const platforms = j.elements.filter((e) => e.type === 'way' && e.nodes?.length > 3 && e.nodes[0] === e.nodes[e.nodes.length - 1] && !e.tags?.subway && !e.tags?.tram && !e.tags?.bus && e.tags?.tunnel !== 'yes' && !(Number(e.tags?.layer) < 0))
      .map((e) => ({ id: e.id, tags: Object.fromEntries(Object.entries(e.tags).filter(([k]) => /^(ref|covered|layer|level|area|name|railway|public_transport|access)$/.test(k))), ring: e.geometry.slice(0, -1).flatMap((g) => project(g.lat, g.lon)) }));
    osm = { source: url, fetched: j.osm3s?.timestamp_osm_base ?? null, attribution: 'OpenStreetMap contributors, ODbL 1.0', platforms };
    console.log(`${platforms.length} platforms from ${url}`);
    break;
  } catch (e) {
    console.warn(`${url}: ${e.message}`);
  }
}
console.log('wrote data-raw/stations/dbt.json');
// (OSM is fetched on its own terms: with no instance answering, the platforms fetched before stay)
if (!osm) { console.error('no Overpass instance answered: data-raw/stations/osm.json left as it was'); process.exit(1); }
writeFileSync('data-raw/stations/osm.json', JSON.stringify(osm) + '\n');
console.log('wrote data-raw/stations/osm.json');
