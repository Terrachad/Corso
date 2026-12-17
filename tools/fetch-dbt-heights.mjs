// The real heights of the map's small buildings whose height OSM does not give, from the Comune di Milano's
// topographic database (DBT 2020, "DBGT", CC BY: see licenses/DBT-Comune-di-Milano.txt), into
// data-raw/dbt/heights.json. tools/build-map.mjs reads it (DBT_HEIGHTS=0 leaves it unread).
// Usage: node tools/fetch-dbt-heights.mjs   (DBT_CACHE=<file>: keep the volumes as fetched there, and read them
// back from it on the next run instead of fetching)
//
// A building OSM gives no height or storeys took 17 to 24 m: a kiosk of 8 m2 on Piazza Filippo Meda stood as a
// six-storey tower. The database's volumes (layer 020101 "Unita volumetrica": each part of a building with its own
// height, from the 2020 flight, minor buildings as sheds and kiosks included) are fetched for the map's box in their
// native CRS (RDN2008 / UTM 32N, EPSG:7791) with Z and put in the map's frame (metres east and south of 45.470 N,
// 9.190 E, as tools/build-map.mjs projects OSM). For every OSM building of under SMALL m2 without a height, the
// volumes over it give its height: the one covering the most of it, its top (un_vol_qe) over its foot (the ring's Z),
// and its underside where it stands over a portico (un_vol_por 03: top less un_vol_av). One no volume covers by a
// fifth takes the nearest volume of a like size (a third to three times its area) whose middle lies within NEAR m of
// its own: OSM's outline of a shed or a kiosk lies a few metres off the survey's. Written per OSM way: [height dm,
// underside dm, share of the building the volumes cover (%), the volume's area (m2), and for one taken by its middle
// the distance between the two (dm)]; a building with neither is written [0, 0, share, 0].
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import Clipper from 'clipper-lib';

const SERVICE = 'https://gisportal.comune.milano.it/federated/rest/services/DBGT/Milano_2020_DBGT/FeatureServer';
const LAYER = 30; // 020101 Unita volumetrica (fino a 1:2000)
// (the map's box, tools/build-map.mjs: 45.452 to 45.488 N, 9.165 to 9.215 E)
const BOX = { xmin: 9.165, ymin: 45.452, xmax: 9.215, ymax: 45.488, spatialReference: { wkid: 4326 } };
/** m2: the buildings looked up; m: how far a like volume's middle may lie */
const SMALL = 150, NEAR = 8;

// the map's projection (tools/build-map.mjs), in metres here
const LAT0 = 45.470, LON0 = 9.190, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat, lon) => [(lon - LON0) * K * COS0 * R, -(lat - LAT0) * K * R];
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

// ---- the volumes: [outer ring in cm, foot (m above sea), top (m), height (m), portico code]
let vols;
const CACHE = process.env.DBT_CACHE;
if (CACHE && existsSync(CACHE)) vols = JSON.parse(readFileSync(CACHE, 'utf8'));
else {
  vols = [];
  const base = { geometry: JSON.stringify(BOX), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', where: '1=1' };
  const get = async (p) => {
    for (let t = 0; t < 5; t++) {
      try { const j = await (await fetch(`${SERVICE}/${LAYER}/query?${new URLSearchParams(p)}`, { headers: { 'User-Agent': 'corso-map-tools/1.0' } })).json(); if (!j.error) return j; } catch {}
      await new Promise((r) => setTimeout(r, 3000 * (t + 1)));
    }
    throw new Error(`layer ${LAYER}: the service did not answer`);
  };
  const total = (await get({ ...base, returnCountOnly: 'true', f: 'json' })).count;
  for (let off = 0; off < total; off += 2000) {
    const j = await get({ ...base, outFields: 'OBJECTID,un_vol_av,un_vol_qe,un_vol_por', returnGeometry: 'true', returnZ: 'true', outSR: '7791', orderByFields: 'OBJECTID', resultOffset: String(off), resultRecordCount: '2000', f: 'json' });
    for (const ft of j.features) {
      const ring = ft.geometry?.rings?.[0];
      if (!ring || ring.length < 3) continue;
      const at = ft.attributes;
      const outer = ring.map(([E, N]) => { const [lat, lon] = utmToLatLon(E, N); const [x, y] = project(lat, lon); return { X: Math.round(x * 100), Y: Math.round(y * 100) }; });
      vols.push([outer, Math.min(...ring.map((p) => p[2])), at.un_vol_qe, at.un_vol_av, at.un_vol_por]);
    }
    console.log(`volumes ${Math.min(off + 2000, total)} of ${total}`);
  }
  if (CACHE) writeFileSync(CACHE, JSON.stringify(vols));
}

// ---- the OSM buildings without a height, under SMALL m2
const raw = JSON.parse(readFileSync('data-raw/milano.json', 'utf8'));
const nodes = new Map();
for (const e of raw.elements) if (e.type === 'node') nodes.set(e.id, e);
const num = (v) => (v == null ? NaN : parseFloat(String(v).replace(',', '.')));
const small = [];
for (const e of raw.elements) {
  if (e.type !== 'way' || !e.tags) continue;
  const t = e.tags, b = t.building ?? t['building:part'];
  if (!b || b === 'no' || num(t.height) > 0 || num(t['building:levels']) > 0) continue;
  const pts = e.nodes.map((id) => nodes.get(id)).filter(Boolean).map((nd) => project(nd.lat, nd.lon));
  if (pts.length < 4) continue;
  const ring = pts.map(([x, y]) => ({ X: Math.round(x * 100), Y: Math.round(y * 100) }));
  const area = Math.abs(Clipper.Clipper.Area(ring)) / 1e4;
  if (area > 0 && area < SMALL) small.push({ id: e.id, ring, area });
}

// ---- each one's volumes
const CELL = 2000; // cm
const grid = new Map();
const box = (r) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { x0 = Math.min(x0, p.X); y0 = Math.min(y0, p.Y); x1 = Math.max(x1, p.X); y1 = Math.max(y1, p.Y); } return [x0, y0, x1, y1]; };
vols.forEach((v, i) => {
  const [x0, y0, x1, y1] = box(v[0]);
  for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
    const k = gx * 100000 + gy;
    let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i);
  }
});
const overlap = (p, q) => {
  const c = new Clipper.Clipper();
  c.AddPath(p, Clipper.PolyType.ptSubject, true); c.AddPath(q, Clipper.PolyType.ptClip, true);
  const o = new Clipper.Paths();
  c.Execute(Clipper.ClipType.ctIntersection, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return o.reduce((t, r) => t + Math.abs(Clipper.Clipper.Area(r)), 0) / 1e4;
};
const out = {};
let found = 0;
for (const s of small) {
  const [x0, y0, x1, y1] = box(s.ring), seen = new Set();
  let cover = 0, best = null, bestA = 0;
  for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
    for (const i of grid.get(gx * 100000 + gy) ?? []) {
      if (seen.has(i)) continue;
      seen.add(i);
      const [vx0, vy0, vx1, vy1] = box(vols[i][0]);
      if (vx0 > x1 || vx1 < x0 || vy0 > y1 || vy1 < y0) continue;
      const o = overlap(s.ring, vols[i][0]);
      cover += o;
      if (o > bestA) { bestA = o; best = vols[i]; }
    }
  }
  const share = Math.min(100, Math.round((cover / s.area) * 100));
  let far = 0;
  if (!best || share < 20) {
    // (the nearest volume of a like size by its middle)
    best = null;
    const mid = (r) => [r.reduce((t, p) => t + p.X, 0) / r.length, r.reduce((t, p) => t + p.Y, 0) / r.length];
    const [cx, cy] = mid(s.ring);
    let bd = NEAR * 100;
    for (let gx = Math.floor((x0 - NEAR * 100) / CELL); gx <= Math.floor((x1 + NEAR * 100) / CELL); gx++) for (let gy = Math.floor((y0 - NEAR * 100) / CELL); gy <= Math.floor((y1 + NEAR * 100) / CELL); gy++) {
      for (const i of grid.get(gx * 100000 + gy) ?? []) {
        const v = vols[i], va = Math.abs(Clipper.Clipper.Area(v[0])) / 1e4;
        if (va < s.area / 3 || va > s.area * 3) continue;
        const [vx, vy] = mid(v[0]), dd = Math.hypot(vx - cx, vy - cy);
        if (dd < bd) { bd = dd; best = v; }
      }
    }
    if (!best) { out[s.id] = [0, 0, share, 0]; continue; }
    far = Math.round(bd / 10);
  }
  const [ring, foot, top, av, por] = best;
  const h = top - foot, mh = por === '03' ? Math.max(0, top - av - foot) : 0;
  out[s.id] = [Math.round(h * 10), Math.round(mh * 10), share, Math.round(Math.abs(Clipper.Clipper.Area(ring)) / 1e4), ...(far ? [far] : [])];
  found++;
}
mkdirSync('data-raw/dbt', { recursive: true });
writeFileSync('data-raw/dbt/heights.json', JSON.stringify({
  source: `${SERVICE}/${LAYER}`, licence: 'CC BY, Comune di Milano (DBT 2020)', fetched: new Date().toISOString().slice(0, 10),
  note: `OSM buildings under ${SMALL} m2 without a height: [height dm, underside dm, share covered %, covering volume m2]`, buildings: out,
}) + '\n');
console.log(`${vols.length} volumes; ${small.length} OSM buildings under ${SMALL} m2 without a height, ${found} given one; wrote data-raw/dbt/heights.json`);
