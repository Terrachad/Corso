// Works out what each building of a map is used for and writes it beside the map (public/data/uses.json,
// src/city/facadeTypes.ts): the type its front is drawn as and how much of its ground floor is shops.
//
//   node node_modules/tsx/dist/cli.mjs tools/world/build-uses.ts
//     MAP_FILE=<city file>   another map (default public/data/milano.json); the file is written beside it
//     GOOGLE=0               OpenStreetMap alone, as on main. With data-raw/google/buildings.json present and
//                            GOOGLE unset the measured looks are used too and the file is uses-google.json: it
//                            holds numbers derived from Google's tiles and stays on this PC (never committed)
//     USES_AS=uses.json      write the measured file under the plain name (a local-only build: never commit it to main)
//     PLACES=1               the count inside the eight proof places as well
//
// Sources: the map's own extract (data-raw/milano.json: the buildings and their tags) and the uses mapped inside
// them (data-raw/uses.json, tools/fetch-uses.mjs: shops, offices, banks, hotels, schools and their grounds). A
// building of the map is matched to its tags by place, not by number, so a map with other buildings (cut, joined,
// added) is served by the same rules: what has no tags and nothing mapped inside it is a house.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { FT, TYPE_NAMES, TYPES, usesKey, type UsesFile } from '../../src/city/facadeTypes';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
const raw = JSON.parse(readFileSync('data-raw/milano.json', 'utf8')) as { elements: any[] };
const usesRaw = JSON.parse(readFileSync('data-raw/uses.json', 'utf8')) as { uses: { id: string; lat: number; lon: number; tags: Record<string, string> }[]; areas: { use: string; name: string | null; ring: number[] }[] };
const GOOGLE = process.env.GOOGLE !== '0' && existsSync('data-raw/google/buildings.json');
const google: Record<string, number[]> = GOOGLE ? JSON.parse(readFileSync('data-raw/google/buildings.json', 'utf8')).buildings : {};

// ---- the map's projection (tools/build-map.mjs): decimetres east and south of the origin
const LAT0 = 45.47, LON0 = 9.19, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat: number, lon: number): [number, number] => [(lon - LON0) * K * COS0 * R * 10, -(lat - LAT0) * K * R * 10];

type Ring = number[]; // x, y, x, y ... (dm)
const inRing = (r: Ring, x: number, y: number) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
};
const ringArea = (r: Ring) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };
const edgeDist = (r: Ring, x: number, y: number) => {
  let best = 1e9;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j], ay = r[j + 1], dx = r[i] - ax, dy = r[i + 1] - ay, L = dx * dx + dy * dy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
};
/** a point inside a ring: its middle, or the middle of the widest span of a line through it */
function inside(r: Ring): [number, number] {
  let cx = 0, cy = 0;
  for (let i = 0; i < r.length; i += 2) { cx += r[i]; cy += r[i + 1]; }
  cx /= r.length / 2; cy /= r.length / 2;
  if (inRing(r, cx, cy)) return [cx, cy];
  const xs: number[] = [];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > cy) !== (r[j + 1] > cy)) xs.push(r[j] + ((cy - r[j + 1]) / (r[i + 1] - r[j + 1])) * (r[i] - r[j]));
  xs.sort((a, b) => a - b);
  let best = cx, w = -1;
  for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > w) { w = xs[k + 1] - xs[k]; best = (xs[k] + xs[k + 1]) / 2; }
  return [best, cy];
}

// ---- the map's buildings
interface House { bi: number; ring: Ring; at: [number, number]; area: number; perim: number; h: number; mh: number; kind: number; flags: number }
const houses: House[] = [];
{
  const B = f.buildings;
  let bi = 0;
  for (let i = 0; i < B.rings.length; ) {
    const start = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2];
    const ring = B.coords.slice(start * 2, (start + len) * 2);
    let perim = 0;
    for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) perim += Math.hypot(ring[k] - ring[j], ring[k + 1] - ring[j + 1]);
    houses.push({ bi, ring, at: inside(ring), area: ringArea(ring) / 100, perim: perim / 10, h: (B.height[bi] - B.minHeight[bi]) / 10, mh: B.minHeight[bi] / 10, kind: B.kind[bi] & 7, flags: B.kind[bi] });
    i += 3 + hc; bi++;
  }
}
const CELL = 500; // dm
const grid = new Map<number, House[]>();
const cellKey = (x: number, y: number) => Math.floor(x / CELL) * 100003 + Math.floor(y / CELL);
for (const h of houses) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < h.ring.length; i += 2) { x0 = Math.min(x0, h.ring[i]); x1 = Math.max(x1, h.ring[i]); y0 = Math.min(y0, h.ring[i + 1]); y1 = Math.max(y1, h.ring[i + 1]); }
  for (let gx = Math.floor(x0 / CELL) - 1; gx <= Math.floor(x1 / CELL) + 1; gx++) for (let gy = Math.floor(y0 / CELL) - 1; gy <= Math.floor(y1 / CELL) + 1; gy++) {
    const k = gx * 100003 + gy;
    let a = grid.get(k); if (!a) grid.set(k, (a = []));
    a.push(h);
  }
}
/** the house a point lies in, or the nearest within `reach` dm of its wall (a shop is mapped at its door) */
function houseAt(x: number, y: number, reach: number): House | null {
  const near = grid.get(cellKey(x, y)) ?? [];
  let best: House | null = null, bestA = 1e18;
  for (const h of near) if (h.kind !== 5 && inRing(h.ring, x, y) && h.area < bestA) { best = h; bestA = h.area; }
  if (best || reach <= 0) return best;
  let d = reach;
  for (const h of near) { if (h.kind === 5) continue; const e = edgeDist(h.ring, x, y); if (e < d) { d = e; best = h; } }
  return best;
}

// ---- the extract's buildings with their tags, matched to the map's by place
const nodes = new Map<number, [number, number]>();
const ways = new Map<number, any>();
for (const e of raw.elements) { if (e.type === 'node') nodes.set(e.id, project(e.lat, e.lon)); else if (e.type === 'way') ways.set(e.id, e); }
const wayRing = (w: any): Ring => (w?.nodes ?? []).flatMap((n: number) => nodes.get(n) ?? []);
interface Tagged { id: number; ring: Ring; area: number; tags: Record<string, string>; part: boolean }
const tagged: Tagged[] = [];
for (const e of raw.elements) {
  const t = e.tags;
  if (!t || !(t.building || t['building:part'])) continue;
  const part = !t.building;
  if (e.type === 'way') { const ring = wayRing(e); if (ring.length >= 8) tagged.push({ id: e.id, ring, area: ringArea(ring), tags: t, part }); }
  else if (e.type === 'relation') for (const m of e.members ?? []) if (m.type === 'way' && m.role !== 'inner') { const ring = wayRing(ways.get(m.ref)); if (ring.length >= 8) tagged.push({ id: e.id, ring, area: ringArea(ring), tags: t, part }); }
}
const own = new Map<number, Tagged>();   // the map's building -> the smallest tagged outline (not a part) round its inside point
const tgrid = new Map<number, Tagged[]>();
for (const t of tagged) {
  if (t.part) continue;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < t.ring.length; i += 2) { x0 = Math.min(x0, t.ring[i]); x1 = Math.max(x1, t.ring[i]); y0 = Math.min(y0, t.ring[i + 1]); y1 = Math.max(y1, t.ring[i + 1]); }
  for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
    const k = gx * 100003 + gy;
    let a = tgrid.get(k); if (!a) tgrid.set(k, (a = []));
    a.push(t);
  }
}
// (a roof on posts or a piece raised over the ground, mapped inside a building, is not the building's own outline for
// a house standing on the ground: Palazzo Lombardia's wings took the tags of the glass dome over their court, a roof,
// and stood as flats with shutters under tiles)
const aloft = (t: Tagged) => t.tags.building === 'roof' || Number(t.tags.min_height) > 0 || Number(t.tags['building:min_level']) > 0;
for (const h of houses) {
  let best: Tagged | null = null;
  const grounded = h.kind !== 5 && h.mh === 0;
  for (const t of tgrid.get(cellKey(h.at[0], h.at[1])) ?? []) if (inRing(t.ring, h.at[0], h.at[1]) && !(grounded && aloft(t)) && (!best || t.area < best.area)) best = t;
  if (best) own.set(h.bi, best);
}
// (a part of a building, its own tags as well: a tower or a pavilion mapped as a part of a larger outline)
const partTags = new Map<number, Record<string, string>>();
{
  const pgrid2 = new Map<number, Tagged[]>();
  for (const t of tagged) {
    if (!t.part) continue;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < t.ring.length; i += 2) { x0 = Math.min(x0, t.ring[i]); x1 = Math.max(x1, t.ring[i]); y0 = Math.min(y0, t.ring[i + 1]); y1 = Math.max(y1, t.ring[i + 1]); }
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) { const k = gx * 100003 + gy; let a = pgrid2.get(k); if (!a) pgrid2.set(k, (a = [])); a.push(t); }
  }
  // (a building drawn whole where a part stands over most of it, the Torre dei Carceres' foot, is that part too)
  for (const h of houses) {
    let best: Tagged | null = null;
    for (const t of pgrid2.get(cellKey(h.at[0], h.at[1])) ?? []) if (inRing(t.ring, h.at[0], h.at[1]) && (!best || t.area < best.area)) best = t;
    if (best && ((h.flags & 16) || best.area / 100 >= h.area * 0.5)) partTags.set(h.bi, best.tags);
  }
}

// ---- what is mapped inside each house, and the grounds it stands in
const STREET = /^(restaurant|cafe|bar|pub|fast_food|ice_cream|pharmacy|bank|nightclub|bureau_de_change|money_transfer|post_office|cinema|car_rental|driving_school|biergarten|food_court)$/;
interface Inside { shops: number; street: number; offices: number; hotels: number; banks: number; finance: number; all: Record<string, string>[] }
const within = new Map<number, Inside>();
const points: [number, number][] = [];
for (const u of usesRaw.uses) {
  const [x, y] = project(u.lat, u.lon), t = u.tags;
  const streetUse = !!t.shop || !!t.craft || STREET.test(t.amenity ?? '');
  // (a point with a building's own tags is the building, wherever its middle falls; a shop may stand at its door)
  const h = houseAt(x, y, streetUse ? 60 : 25);
  if (streetUse) points.push([x, y]);
  if (!h) continue;
  let w = within.get(h.bi); if (!w) within.set(h.bi, (w = { shops: 0, street: 0, offices: 0, hotels: 0, banks: 0, finance: 0, all: [] }));
  w.all.push(t);
  if (t.shop) w.shops++;
  if (streetUse) w.street++;
  if (t.office) w.offices++;
  if (t.tourism === 'hotel') w.hotels++;
  if (t.amenity === 'bank') w.banks++;
  if (/^(financial|insurance)$/.test(t.office ?? '')) w.finance++;
}
const pgrid = new Map<number, number>();
for (const [x, y] of points) pgrid.set(cellKey(x, y), (pgrid.get(cellKey(x, y)) ?? 0) + 1);
/** street uses mapped within about 75 m of a point: how busy its street is */
const busy = (x: number, y: number) => { let n = 0; for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) n += pgrid.get(cellKey(x + gx * CELL, y + gy * CELL)) ?? 0; return n; };
const grounds = usesRaw.areas.map((a) => { const ring: Ring = []; for (let i = 0; i < a.ring.length; i += 2) ring.push(...project(a.ring[i], a.ring[i + 1])); return { use: a.use, ring }; });
const groundOf = (h: House) => { for (const g of grounds) if (inRing(g.ring, h.at[0], h.at[1])) return g.use; return ''; };

// ---- the rules
const rand = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const NAME_BANK = /\b(banca|banco|credito|cassa di risparmio|mediobanca|unicredit|intesa|generali|assicurazioni|borsa|bank)\b/i;
// Milan's churches of bare Lombard brick (the Romanesque basilicas and the brick Gothic and its revivals): by name,
// since the map's tags give a material to three of them. The others are stone or plaster, or a stone front on brick.
const NAME_BRICK = /basilica di sant.ambrogio|sant.eustorgio|san simpliciano|\bsan marco\b|santa maria del carmine|santa maria delle grazie$|san nazaro|san babila|san vincenzo in prato|san calimero|sant.eufemia|san sepolcro|santa maria incoronata|san pietro in gessate|santa maria della pace|chiesa di san celso|san bernardino alle monache|sacro cuore di ges|san gregorio magno|san cristoforo/i;
const NAME_STORE = /\b(rinascente|coin|upim|oviesse|ovs|standa|esselunga|galleria|mercato|centro commerciale)\b/i;
// A stadium's ring: the outline round every building of a stadium's stands (tagged grandstand, stadium or sports
// centre) within 200 m of a stadium mapped as a point, 6 m wider. A building in it that says nothing of itself, the
// Arena's grass-roofed bank, its Carceri and their towers, its gates, is the stadium's own.
const STANDS_TAG = /^(stadium|grandstand|sports_centre|sports_hall|riding_hall)$/;
const rings: Ring[] = [];
for (const p of usesRaw.uses) {
  if (p.tags.leisure !== 'stadium') continue;
  const [sx, sy] = project(p.lat, p.lon), pts: [number, number][] = [];
  for (const h of houses) {
    if (Math.hypot(h.at[0] - sx, h.at[1] - sy) > 2000 || !STANDS_TAG.test(own.get(h.bi)?.tags.building ?? '')) continue;
    for (let i = 0; i < h.ring.length; i += 2) pts.push([h.ring[i], h.ring[i + 1]]);
  }
  if (pts.length < 3) continue;
  // (the hull, Andrew's monotone chain, then each corner pushed 60 dm out from the middle)
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], hi: number[][] = [];
  for (const q of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...pts].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  const hull = [...lo.slice(0, -1), ...hi.slice(0, -1)];
  let cx = 0, cy = 0; for (const q of hull) { cx += q[0]; cy += q[1]; } cx /= hull.length; cy /= hull.length;
  rings.push(hull.flatMap(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return [x + ((x - cx) / d) * 60, y + ((y - cy) / d) * 60]; }));
}
const stationAt = new Set((f.buildings.stations ?? []).filter((q) => q.name || q.grand).map((q) => q.b));   // (as `prep` draws them)
const inStadium = (h: House) => rings.some((r) => inRing(r, h.at[0], h.at[1]));
// Porta Nuova, Milan's district of today (2009 to 2015, and Gioia's offices since): its towers draw as glass already;
// every other building in it is modern too, whatever OSM calls it: the podiums round Piazza Gae Aulenti, Torri
// Garibaldi's complex and the residences on Via De Castillia; the Varesine with its towers, villas and pavilions;
// Bosco Verticale and the Casa della Memoria; Palazzo Lombardia's wings; the towers of offices on Via Melchiorre Gioia
// and Via Pirelli with their podiums. Metres east and south, as the map's; old Isola, Garibaldi and the Guardia di
// Finanza's barracks are left out. A historic building in them stays what it is.
const PORTA_NUOVA: number[][][] = [
  // Gae Aulenti, the Torri Garibaldi, Corso Como's new court
  [[-255, -1745], [-45, -1745], [55, -1640], [205, -1525], [235, -1440], [120, -1395], [30, -1420], [-45, -1382], [-115, -1378], [-125, -1440], [-205, -1505], [-265, -1600]],
  // the Varesine
  [[195, -1395], [300, -1420], [530, -1300], [505, -1185], [420, -1178], [300, -1213], [225, -1255], [185, -1330]],
  // Bosco Verticale and the Casa della Memoria
  [[-20, -1800], [120, -1860], [140, -1800], [60, -1735], [0, -1730]],
  // Via Melchiorre Gioia's offices: the Comune's tower and its podium, Gioia 20, the Giardini d'Inverno
  [[330, -1645], [565, -1650], [565, -1500], [380, -1500]],
  // Palazzo Lombardia
  [[400, -1995], [545, -1995], [545, -1760], [470, -1735], [400, -1790]],
].map((poly) => poly.map(([x, z]) => [x * 10, z * 10]));
const inPortaNuova = (h: House) => PORTA_NUOVA.some((poly) => inRing(poly.flat(), h.at[0], h.at[1]));
/** the year a building was begun, as OSM gives it (0: not given) */
const begun = (t: Record<string, string>) => { const m = /^(?:c\.?\s*)?(\d{4})/.exec(t.start_date ?? ''); return m ? +m[1] : 0; };
// a use that fills a house when it is the only one mapped inside it (shops on its ground floor aside)
const FILLS: [RegExp, number][] = [
  [/^(sports_hall|sports_centre|swimming_pool|ice_rink|stadium)$/, FT.Sports],
  [/^(hotel)$/, FT.Hotel],
  [/^(school|kindergarten|college|childcare)$/, FT.School],
  [/^(hospital|clinic)$/, FT.Hospital],
  [/^(university|museum|gallery|theatre|cinema|library|arts_centre|community_centre|events_venue|conference_centre|social_facility|monastery)$/, FT.Institution],
  [/^(courthouse|townhall|police|fire_station|prison)$/, FT.Civic],
  [/^(fuel)$/, FT.Works],
];
const fillOf = (p: Record<string, string>) => {
  for (const k of ['leisure', 'amenity', 'tourism', 'healthcare'] as const) { const v = p[k]; if (v) for (const [re, ty] of FILLS) if (re.test(v)) return ty; }
  return -1;
};
let brickChurches = 0;
const census = new Array(TYPES).fill(0), why: Record<string, number> = {};
const use: number[] = [];
const typeAt: number[] = [];
for (const h of houses) {
  const o = own.get(h.bi), w = within.get(h.bi), g = groundOf(h);
  // (a part's own use and name over its outline's: never its building key, which a part has not)
  const pt = partTags.get(h.bi), t: Record<string, string> = pt ? { ...(o?.tags ?? {}), ...Object.fromEntries(Object.entries(pt).filter(([k]) => /^(amenity|man_made|tower:type|name|start_date|historic|leisure|tourism)$/.test(k))) } : o?.tags ?? {};
  const gm = o ? google[String(o.id)] : undefined;
  const fam = gm && gm[12] !== 255 ? gm[12] : -1, glassShare = gm ? gm[11] : -1, baseDiffers = gm ? gm[13] === 1 : false;
  const b = t.building ?? '', am = t.amenity ?? '', name = t.name ?? '';
  const all = w?.all ?? [];
  const tallGlass = h.kind === 3 || (h.flags & 128) !== 0 || h.h > 45;
  let type: number = FT.House, by = '';
  const set = (ty: number, reason: string) => { if (!by) { type = ty; by = reason; } };
  // (what the city's builder already draws its own way keeps it: stations, roofs on posts, kiosks, towers, fortresses)
  const home = /^(apartments|residential|house|detached|semidetached_house|terrace|dormitory)$/.test(b);
  // (a stadium's stands are low by their nature, and a stand mapped as a part is the stadium's all the same)
  const sports = h.kind !== 1 && h.kind !== 4 && !home && (STANDS_TAG.test(b) || /^(stadium|sports_centre|sports_hall|swimming_pool|ice_rink)$/.test(t.leisure ?? '') || inStadium(h));
  // (a station building the railway's sites do not draw as one, Porta Genova's of the 1870s, is a public building)
  if (h.kind === 2 && !stationAt.has(h.bi)) set(FT.Institution, 'institution: a station\'s building');
  else if (h.kind === 2 || h.kind === 5 || h.kind === 6) set(FT.House, 'special or low');
  else if (sports) set(FT.Sports, STANDS_TAG.test(b) || t.leisure ? 'sports: tagged' : 'sports: in a stadium\'s ring');
  else if (h.h < 4.5) set(FT.House, 'special or low');
  else if (h.kind === 1 || /^(church|chapel|cathedral|basilica|synagogue|temple)$/.test(b) || (am === 'place_of_worship' && !/^(apartments|residential|house)$/.test(b))) set(FT.Church, 'church');
  else if (h.kind === 4 && h.h > 30) set(FT.House, 'special or low');
  if (!by) {
    if (b === 'hotel' || /^(hotel|hostel)$/.test(t.tourism ?? '')) set(FT.Hotel, 'hotel: tagged');
    else if (/^(school|kindergarten|college)$/.test(b) || /^(school|kindergarten|college)$/.test(am)) set(FT.School, 'school: tagged');
    else if (/^(hospital)$/.test(b) || /^(hospital|clinic)$/.test(am) || t.healthcare === 'hospital') set(FT.Hospital, 'hospital: tagged');
    else if (b === 'university' || am === 'university' || /^(museum|theatre|library)$/.test(b) || /^(museum|gallery)$/.test(t.tourism ?? '') || /^(theatre|library|arts_centre|cinema|community_centre|conference_centre|events_venue|music_school|college)$/.test(am)) set(FT.Institution, 'institution: tagged');
    else if (/^(public|civic|government|fire_station|barracks|prison|guardhouse)$/.test(b) || /^(townhall|courthouse|police|fire_station|post_office|prison|public_building)$/.test(am) || t.office === 'government' || t.government) set(FT.Civic, 'civic: tagged');
    else if (am === 'bank' || NAME_BANK.test(name)) set(FT.Bank, 'bank: tagged or named');
    else if (/^(retail|supermarket|mall|department_store)$/.test(b) || /^(department_store|mall|supermarket)$/.test(t.shop ?? '') || am === 'marketplace' || NAME_STORE.test(name) && b !== 'apartments') set(FT.Store, 'store: tagged');
    else if (/^(garages|garage|industrial|warehouse|service|parking|hangar|transformer_tower|depot|manufacture)$/.test(b) || am === 'fuel') set(FT.Works, 'works: tagged');
    // (what OSM says of the building itself that none of the above reads: a parish's halls, a convent, a charity's or a
    // religious order's house; a kiosk, or a café or a restaurant that is a pavilion of its own; a station's building
    // the railway's sites do not draw; a bell tower or an old tower; the Monumentale's buildings; one being built)
    else if (!home && (b === 'parish' || /^(social_facility|monastery)$/.test(am) || /^(ngo|religion|association|foundation)$/.test(t.office ?? ''))) set(FT.Institution, 'institution: tagged');
    else if (b === 'kiosk' || (!home && /^(cafe|restaurant|bar|pub|fast_food|ice_cream|biergarten)$/.test(am))) set(FT.Store, 'store: a kiosk or a pavilion');
    else if (/^(train_station|transportation)$/.test(b)) set(FT.Institution, 'institution: a station\'s building');
    else if (!home && (/^(tower|bell_tower|campanile)$/.test(b) || (t.man_made === 'tower' && t['tower:type'] !== 'communication') || /^campanile\b/i.test(name))) set(FT.Church, 'church: a bell tower or an old tower');
    else if (/^(cimitero|famedio)\b/i.test(name)) set(FT.Church, 'church: a cemetery\'s monument');
    else if (b === 'construction') set(FT.Modern, 'modern: being built');
  }
  if (!by && !tallGlass) {
    const plain = /^(yes|commercial|office|)$/.test(b), notHome = !/^(apartments|residential|house|detached|dormitory)$/.test(b);
    // the grounds a house stands in
    if (notHome && /^(school|kindergarten|education)$/.test(g)) set(FT.School, 'school: its grounds');
    else if (notHome && /^(hospital|clinic)$/.test(g)) set(FT.Hospital, 'hospital: its grounds');
    else if (notHome && /^(university|college)$/.test(g)) set(FT.Institution, 'institution: its grounds');
    else if (notHome && g === 'military') set(FT.Civic, 'civic: its grounds');
    else if (plain && /^(industrial|railway)$/.test(g) && h.h < 14) set(FT.Works, 'works: its grounds');
    // what is mapped inside it
    else if (all.some((p) => /^(department_store|mall)$/.test(p.shop ?? '')) && notHome) set(FT.Store, 'store: a department store inside');
    else if (w && w.hotels > 0 && notHome && all.length <= 6 + w.hotels) set(FT.Hotel, 'hotel: a hotel inside');
    else if (w && all.some((p) => /^(school|kindergarten|college|university)$/.test(p.amenity ?? '')) && plain && w.street <= 1) set(all.some((p) => p.amenity === 'university') ? FT.Institution : FT.School, 'school: one inside');
    else if (w && all.some((p) => /^(museum)$/.test(p.tourism ?? '') || /^(theatre|library|courthouse|townhall)$/.test(p.amenity ?? '')) && plain && w.street <= 2 && h.area > 500) set(all.some((p) => /^(courthouse|townhall)$/.test(p.amenity ?? '')) ? FT.Civic : FT.Institution, 'institution: one inside');
    else if (w && (w.banks > 0 || w.finance > 0) && notHome && h.area >= 700 && w.shops <= 2 && (w.banks + w.finance) * 2 >= all.length) set(FT.Bank, 'bank: a bank fills it');
    else if (w && w.shops >= 6 && /^(retail|commercial)$/.test(g) && plain && w.shops >= all.length * 0.7) set(FT.Store, 'store: a hall of shops');
    // (one use mapped inside that fills a building, a sports hall, a school, a clinic, a theatre, a fire station, and
    // nothing else inside but a few shops: the building is that)
    // (an arts centre, a gallery, a hall for events is a floor of a palazzo unless the building is a large one)
    else if (w && notHome) {
      const uses = all.filter((p) => !p.shop && !p.craft && !STREET.test(p.amenity ?? ''));
      const ty = uses.length ? fillOf(uses[0]) : -1;
      const hall = uses.some((p) => /^(arts_centre|community_centre|events_venue|conference_centre|gallery)$/.test(p.amenity ?? p.tourism ?? ''));
      // (in a building that says nothing of itself: one tagged as offices is offices with a gym in it; a sports hall is
      // no tower)
      if (ty >= 0 && /^(yes|)$/.test(b) && uses.every((p) => fillOf(p) === ty) && (!hall || h.area > 500) && (ty !== FT.Sports || h.h <= 30)) set(ty, 'one use fills it');
    }
  }
  if (!by) {
    // offices: tagged so, or a plain building in a business district, or one measured as glass or as grey stone with
    // much glass and offices mapped inside
    const office = /^(office|commercial)$/.test(b), plain = /^(yes|)$/.test(b);
    const glassy = /glass|steel|metal/.test(t['building:material'] ?? '') || fam === 4;
    if (!tallGlass && (office || (plain && g === 'commercial' && fam !== 0) || (plain && fam === 5 && glassShare >= 40 && (w?.offices ?? 0) >= 1) || (plain && glassy))) {
      const r = rand(h.bi * 3 + 1);
      if (glassy) set(FT.Glass, 'office: glass');
      else if (glassShare >= 0 ? glassShare >= 52 || (glassShare >= 42 && h.h > 26) : h.h > 30 || r < 0.3) set(FT.OfficeRibbon, 'office: ribbon');
      else set(FT.OfficeGrid, 'office: grid');
    }
  }
  if (!by) by = 'house';
  // ---- Porta Nuova's buildings, and those begun since 1990, are modern (what is drawn its own way, a church, a glass
  // block, a stadium and a historic building aside)
  // (a listed office or shop of the modern movement, Gio Ponti's Montedoria, is modern too: a listed palazzo of offices
  // stays a palazzo)
  if (h.kind === 4 && h.h >= 4.5 && h.h <= 30 && begun(t) >= 1930 && (type === FT.OfficeGrid || type === FT.OfficeRibbon || type === FT.Store)) { type = FT.Modern; by = 'modern: listed, begun since 1930'; }
  else if (h.kind !== 1 && h.kind !== 2 && h.kind !== 4 && h.kind !== 5 && h.kind !== 6 && h.h >= 4.5 && type !== FT.Church && type !== FT.Glass && type !== FT.Sports) {
    if (inPortaNuova(h)) { type = FT.Modern; by = 'modern: Porta Nuova'; }
    else if (begun(t) >= 1990 && (type === FT.House || type === FT.OfficeGrid || type === FT.OfficeRibbon)) { type = FT.Modern; by = 'modern: begun since 1990'; }
  }
  // ---- the ground floor's shops: by what is mapped at the house's doors, and by how busy its street is
  const bays = Math.max(2, (h.perim * 0.5) / 3.3);
  const street = w?.street ?? 0, round = busy(h.at[0], h.at[1]);
  let share = street > 0 ? Math.min(1, 0.34 + (street * 1.7) / bays) : round >= 12 ? 0.5 : round >= 4 ? 0.34 : 0.2;
  if (type === FT.Bank || type === FT.Civic || type === FT.School || type === FT.Hospital || type === FT.Institution || type === FT.Works || type === FT.Church || type === FT.Sports) share = street >= 3 && type !== FT.Church ? Math.min(share, 0.35) : 0;
  if (type === FT.Store) share = 1;
  const shops = Math.round(share * 15);
  let look = GOOGLE && fam >= 0 ? (fam + 1) | (baseDiffers ? 8 : 0) | (Math.max(0, Math.min(15, Math.round((glassShare / 100) * 15))) << 4) : 0;
  // (a church's brick is known by its name or its tag, with or without a measured look: family 3)
  // (and its variant of brick or stone by its name, so a church and its tower are of one stuff: the high four bits)
  if (type === FT.Church) { let hn = 0x811c9dc5; for (const ch of name || String(o?.id ?? h.bi)) hn = Math.imul(hn ^ ch.charCodeAt(0), 0x01000193); look = (look & 15) | (((hn >>> 8) & 15) << 4); }
  if (type === FT.Church) { const isBrick = /brick/.test(t['building:material'] ?? '') || NAME_BRICK.test(name); if (isBrick) { look = (look & ~7) | 4; brickChurches++; } }
  use.push(type, shops, look);
  typeAt.push(type);
  census[type]++;
  why[by] = (why[by] ?? 0) + 1;
}

// (USES_AS=uses.json: the measured file under the plain name, for a build kept on this PC whose map is the measured one)
const out = join(dirname(file), process.env.USES_AS ?? (GOOGLE ? 'uses-google.json' : 'uses.json'));
const body: UsesFile = { key: usesKey(f), source: `OpenStreetMap contributors, ODbL${GOOGLE ? '; looks measured in Google Photorealistic 3D Tiles (local only)' : ''}`, use };
writeFileSync(out, JSON.stringify(body) + '\n');
console.log(`${out}: ${houses.length} buildings, key ${body.key.toString(16)}${GOOGLE ? ', with the measured looks' : ', OpenStreetMap alone'}`);
console.log('type'.padEnd(26) + 'now'.padStart(7) + 'before'.padStart(8));
for (let k = 0; k < TYPES; k++) console.log(TYPE_NAMES[k].padEnd(26) + String(census[k]).padStart(7) + String(k === 0 ? houses.length : 0).padStart(8));
console.log(Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${v} ${k}`).join('\n'));
const lv = new Array(16).fill(0); for (let i = 1; i < use.length; i += 3) lv[use[i]]++;
console.log(`churches of brick: ${brickChurches}`);
console.log('ground floors by share of shops (sixteenths):', lv.join(' '));

if (process.env.PLACES) {
  // the eight proof places: what stands within 160 m of each
  const PLACES: [string, number, number][] = [['Corso Vittorio Emanuele', 45.4655, 9.1935], ['Piazza Cordusio', 45.4655, 9.1862], ['Piazza San Babila', 45.4665, 9.1975], ['Corso Buenos Aires', 45.4775, 9.2075], ['Brera, the schools', 45.4720, 9.1880], ['Piazza della Repubblica', 45.4800, 9.1985], ['Via Melchiorre Gioia', 45.4850, 9.1975], ['Policlinico and the University', 45.4600, 9.1950]];
  for (const [name, lat, lon] of PLACES) {
    const [x, y] = project(lat, lon), c = new Array(TYPES).fill(0);
    for (const h of houses) if (Math.hypot(h.at[0] - x, h.at[1] - y) < 1600) c[typeAt[h.bi]]++;
    console.log(`${name} [${Math.round(x / 10)}, ${Math.round(y / 10)}]: ` + c.map((n, k) => (n ? `${n} ${TYPE_NAMES[k]}` : '')).filter(Boolean).join(', '));
  }
}
