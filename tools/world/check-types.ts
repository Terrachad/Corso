// The buildings whose own tags or mapped uses say they are no home, drawn all the same as a house: a palazzo with
// shutters and balconies or a post-war front with balconies (src/city/buildingsNext.ts `prep`, the type
// src/city/facadeTypes.ts). Reads the map, its uses beside it and the extracts as tools/world/build-uses.ts does.
//   node node_modules/tsx/dist/cli.mjs tools/world/check-types.ts [--list] [--all]
//     MAP_FILE=<city file>   another map (default public/data/milano.json; the uses beside it)
//     --list                 every such building, one a line (else the counts and the first of each kind)
//     --all                  what every non-residential building is drawn as, by its tag (not only the houses)
import './pageEnv';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CityFile } from '../../src/city/data';
import { frontsCensus } from '../../src/city/buildingsNext';
import { TYPE_NAMES, USE_STRIDE, usesKey, type UsesFile } from '../../src/city/facadeTypes';
import { TYPE_RULES } from '../../src/city/facadeRules';

const file = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(file, 'utf8'));
const u = JSON.parse(readFileSync(join(dirname(file), 'uses.json'), 'utf8')) as UsesFile;
if (u.key !== usesKey(f) || u.use.length !== f.buildings.height.length * USE_STRIDE) throw new Error('uses.json is not this map\'s (npm run uses first)');
f.buildings.use = u.use;
const raw = JSON.parse(readFileSync('data-raw/milano.json', 'utf8')) as { elements: any[] };
const usesRaw = JSON.parse(readFileSync('data-raw/uses.json', 'utf8')) as { uses: { lat: number; lon: number; tags: Record<string, string> }[]; areas: { use: string; ring: number[] }[] };

// ---- as tools/world/build-uses.ts: the projection, a building's inside point, its own tagged outline
const LAT0 = 45.47, LON0 = 9.19, R = 6371008.8, K = Math.PI / 180, COS0 = Math.cos(LAT0 * K);
const project = (lat: number, lon: number): [number, number] => [(lon - LON0) * K * COS0 * R * 10, -(lat - LAT0) * K * R * 10];
type Ring = number[];
const inRing = (r: Ring, x: number, y: number) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
};
const ringArea = (r: Ring) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };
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
const at: [number, number][] = [], grounded: boolean[] = [];
{
  const B = f.buildings;
  for (let i = 0; i < B.rings.length; ) { const s = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2]; grounded.push((B.kind[at.length] & 7) !== 5 && B.minHeight[at.length] === 0); at.push(inside(B.coords.slice(s * 2, (s + len) * 2))); i += 3 + hc; }
}
const nodes = new Map<number, [number, number]>(), ways = new Map<number, any>();
for (const e of raw.elements) { if (e.type === 'node') nodes.set(e.id, project(e.lat, e.lon)); else if (e.type === 'way') ways.set(e.id, e); }
const wayRing = (w: any): Ring => (w?.nodes ?? []).flatMap((n: number) => nodes.get(n) ?? []);
interface Tagged { id: string; ring: Ring; area: number; tags: Record<string, string>; part: boolean }
const CELL = 500;
const tgrid = new Map<number, Tagged[]>();
for (const e of raw.elements) {
  const t = e.tags;
  if (!t || !(t.building || t['building:part'])) continue;
  const rings = e.type === 'way' ? [wayRing(e)] : e.type === 'relation' ? (e.members ?? []).filter((m: any) => m.type === 'way' && m.role !== 'inner').map((m: any) => wayRing(ways.get(m.ref))) : [];
  for (const ring of rings) {
    if (ring.length < 8) continue;
    const g: Tagged = { id: `${e.type[0]}${e.id}`, ring, area: ringArea(ring), tags: t, part: !t.building };
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
      const k = gx * 100003 + gy;
      let a = tgrid.get(k); if (!a) tgrid.set(k, (a = []));
      a.push(g);
    }
  }
}
const cellKey = (x: number, y: number) => Math.floor(x / CELL) * 100003 + Math.floor(y / CELL);
/** the smallest outline (and, apart, the smallest part) round a building's inside point */
const tagsOf = (bi: number): { own: Tagged | null; part: Tagged | null } => {
  let own: Tagged | null = null, part: Tagged | null = null;
  const [x, y] = at[bi];
  // (as build-uses: a roof on posts or a raised piece is not a grounded building's own outline)
  for (const t of tgrid.get(cellKey(x, y)) ?? []) if (inRing(t.ring, x, y) && !(grounded[bi] && (t.tags.building === 'roof' || Number(t.tags.min_height) > 0 || Number(t.tags['building:min_level']) > 0))) {
    if (t.part) { if (!part || t.area < part.area) part = t; } else if (!own || t.area < own.area) own = t;
  }
  // (a part counts for a building drawn as a part, or one it stands over half of: as build-uses)
  if (part && !(f.buildings.kind[bi] & 16) && part.area < ringArea(rings[bi]) * 0.5) part = null;
  return { own, part };
};
// what is mapped inside each building that is no shop on its ground floor (filled in below, once the map's rings are known)
const STREET = /^(restaurant|cafe|bar|pub|fast_food|ice_cream|pharmacy|bank|nightclub|bureau_de_change|money_transfer|post_office|cinema|car_rental|driving_school|biergarten|food_court)$/;
const within = new Map<number, Record<string, string>[]>();
const rings: Ring[] = [], bgrid = new Map<number, number[]>();
const near = (x: number, y: number) => bgrid.get(cellKey(x, y)) ?? [];

// ---- what says a building is no home
const HOME = /^(apartments|residential|house|detached|semidetached_house|terrace|dormitory|yes|roof|)$/;
/** the use its tags give it ('' for a home or nothing said) */
function tagUse(t: Record<string, string>): string {
  const b = t.building ?? t['building:part'] ?? '';
  if (!HOME.test(b) && b !== 'part') return `building=${b}`;
  for (const k of ['leisure', 'amenity', 'tourism', 'office', 'railway', 'public_transport', 'healthcare', 'man_made', 'military', 'government'] as const) {
    const v = t[k];
    if (!v || /^(apartments|residential)$/.test(b)) continue;
    if (k === 'amenity' && /^(parking_entrance|bench|bicycle_parking|vending_machine|waste_basket|shelter|fountain|drinking_water|toilets|atm|post_box|recycling|telephone|clock|loading_dock|charging_station|motorcycle_parking|parking_space)$/.test(v)) continue;
    if (k === 'tourism' && /^(attraction|artwork|viewpoint|information|apartment|guest_house)$/.test(v)) continue;
    if (k === 'leisure' && /^(park|garden|playground|picnic_table|outdoor_seating)$/.test(v)) continue;
    if (k === 'public_transport' && v !== 'station') continue;
    if (k === 'railway' && !/^(station|halt)$/.test(v)) continue;
    return `${k}=${v}`;
  }
  if (t.shop && /^(department_store|mall|supermarket)$/.test(t.shop)) return `shop=${t.shop}`;
  return '';
}
/** what is mapped inside that fills a building, never a home's (a school, a museum, a church) */
const FILLS = /^(school|kindergarten|college|university|hospital|clinic|theatre|cinema|library|arts_centre|museum|townhall|courthouse|police|fire_station|place_of_worship|prison|community_centre|conference_centre|events_venue|stadium|sports_centre|sports_hall|swimming_pool|ice_rink|station|hotel|department_store|mall|parking|fuel)$/;
const fillOf = (t: Record<string, string>) => { for (const k of ['amenity', 'leisure', 'tourism', 'railway', 'public_transport', 'healthcare', 'shop'] as const) if (t[k] && FILLS.test(t[k])) return `${k}=${t[k]}`; return ''; };
/** a use mapped inside a building not tagged as a home: 'inside X' where X is all that is mapped in it (its shops and
 *  cafés aside), 'mixed: X' where other uses share it (offices, other amenities: a floor of it, not the building) */
function insideUse(bi: number): string {
  const all = within.get(bi) ?? [];
  const first = all.map(fillOf).find(Boolean);
  if (!first) return '';
  return all.every((p) => fillOf(p) === first || (!fillOf(p) && /^(hotel|apartment|guest_house)$/.test(p.tourism ?? '') === false && !p.office && !p.amenity && !p.leisure && !p.healthcare)) ? `inside ${first}` : `mixed: ${first}`;
}

// ---- run
const S = frontsCensus(f);
{
  const B = f.buildings;
  for (let i = 0; i < B.rings.length; ) {
    const s = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2], bi = rings.length, ring = B.coords.slice(s * 2, (s + len) * 2);
    rings.push(ring);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]); x1 = Math.max(x1, ring[k]); y0 = Math.min(y0, ring[k + 1]); y1 = Math.max(y1, ring[k + 1]); }
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) { const k = gx * 100003 + gy; let a = bgrid.get(k); if (!a) bgrid.set(k, (a = [])); a.push(bi); }
    i += 3 + hc;
  }
}
// (the uses mapped inside)
for (const p of usesRaw.uses) {
  if (!!p.tags.shop && !/^(department_store|mall|supermarket)$/.test(p.tags.shop)) continue;
  if (!!p.tags.craft || STREET.test(p.tags.amenity ?? '')) continue;
  const [x, y] = project(p.lat, p.lon);
  let best = -1, bestA = 1e18;
  for (const bi of near(x, y)) { const r = rings[bi]; if (inRing(r, x, y)) { const a = ringArea(r); if (a < bestA) { bestA = a; best = bi; } } }
  if (best >= 0) { let w = within.get(best); if (!w) within.set(best, (w = [])); w.push(p.tags); }
}

const drawn = (c: (typeof S)[number]) => (f.buildings.kind[c.bi] & 7) === 5 ? 'roof on posts' : (f.buildings.kind[c.bi] & 7) === 6 ? 'newsstand' : c.church ? 'church' : c.style === 3 ? (c.tall ? 'tower or glass' : 'plain modern (station, brick)') : c.style === 30 ? 'plain wall' : c.type ? TYPE_NAMES[c.type] : c.style === 2 ? 'house, post-war (balconies)' : 'house, palazzo (shutters)';
const bad: { bi: number; why: string; note: string; id: string; name: string; h: number; drawn: string; xz: [number, number] }[] = [];
const byWhy = new Map<string, Map<string, number>>();
for (const c of S) {
  const { own, part } = tagsOf(c.bi);
  const t = { ...(own?.tags ?? {}), ...(part?.tags ?? {}) };
  const homeTag = HOME.test(own?.tags.building ?? '') && (own?.tags.building ?? '') !== 'yes' && (own?.tags.building ?? '') !== '' && (own?.tags.building ?? '') !== 'roof';
  let why = (part ? tagUse(part.tags) : '') || (own ? tagUse(own.tags) : '') || (homeTag ? '' : insideUse(c.bi));
  if (!why) continue;
  const d = drawn(c);
  const k7 = f.buildings.kind[c.bi] & 7;
  const house = c.style < 3 && !c.type && !c.church && k7 !== 5 && k7 !== 6;
  if (process.argv.includes('--all')) { let m = byWhy.get(why); if (!m) byWhy.set(why, (m = new Map())); m.set(d, (m.get(d) ?? 0) + 1); }
  // (why it may stand so: a listed palazzo whose use has no classic front of its own, offices or shops, is drawn as the
  // palazzo it is, src/city/buildingsNext.ts `prep`; a congregation's rooms, a gallery or a hall mapped as a point in
  // a house of other uses is a floor of it)
  // (a clinic, a gym, a club, a hall, a charity's rooms or a nursery mapped as a point in an untagged house is a tenant
  // on a floor of it: build-uses.ts types a house by a use that fills it, a school, a theatre, a museum, a pool)
  const tenant = why.startsWith('inside ') && (/=(clinic|childcare|arts_centre|community_centre|events_venue|conference_centre|social_facility|sports_centre|fitness_centre)$/.test(why) || (/=sports_hall$/.test(why) && c.h - c.mh > 20));
  const note = k7 === 4 && !TYPE_RULES[c.use]?.classic ? `a listed building drawn as the palazzo it is (${why})` : /place_of_worship$/.test(why) && why.startsWith('inside') ? 'a congregation\'s rooms in an untagged house' : tenant ? 'a tenant on a floor of an untagged house (a clinic, a gym, a club, a hall, a nursery; a sports hall over 20 m)' : '';
  if (house) bad.push({ bi: c.bi, why, note, id: (part ?? own)?.id ?? '-', name: t.name ?? '', h: c.h - c.mh, drawn: d, xz: [Math.round(at[c.bi][0] / 10), Math.round(at[c.bi][1] / 10)] });
}
// Justified: a use that shares its building with others (a floor of it, a hotel among offices and flats), and the
// buildings by OSM id whose house front stands on its own grounds (below)
const JUSTIFIED: Record<string, string> = {
  w162825962: 'the submarine Enrico Toti on its stand at the Museo della Scienza: a hull, mapped as a building (a model, not a type)',
  w260829898: 'building=collapsed: a ruin mapped as a building, drawn as the block it stood as',
};
const BRIDGE = 'a bridge mapped as a building (building=bridge, man_made=bridge): the map\'s matter';
const justified = bad.filter((b) => b.why.startsWith('mixed: ') || JUSTIFIED[b.id] || b.note || /=bridge$/.test(b.why));
const left = bad.filter((b) => !justified.includes(b));
const counts = new Map<string, number>();
for (const b of left) counts.set(b.why, (counts.get(b.why) ?? 0) + 1);
console.log(`${file}: ${S.length} buildings drawn; ${bad.length} whose tags or uses say they are no home drawn as a house with shutters or balconies: ${left.length} to fix, ${justified.length} justified`);
const jc = new Map<string, number>();
for (const b of justified) { const k = JUSTIFIED[b.id] ?? (/=bridge$/.test(b.why) ? BRIDGE : b.note ? (b.note.startsWith('a tenant') ? `${b.note}` : b.note) : `${b.why} (shares its building with other uses)`); jc.set(k, (jc.get(k) ?? 0) + 1); }
for (const [k, n] of [...jc].sort((a, b) => b[1] - a[1])) console.log(`  justified ${String(n).padStart(4)} ${k}`);
for (const [k, n] of [...counts].sort((a, b) => b[1] - a[1])) {
  const ex = bad.filter((b) => b.why === k).slice(0, process.argv.includes('--list') ? 1e9 : 3);
  console.log(`  ${String(n).padStart(4)} ${k}`);
  for (const b of ex) console.log(`         bi ${b.bi} ${b.id} ${b.name ? `"${b.name}" ` : ''}${b.h.toFixed(1)} m at [${b.xz.join(', ')}]: ${b.drawn}`);
}
if (process.argv.includes('--all')) for (const [k, m] of [...byWhy].sort((a, b) => [...b[1].values()].reduce((x, y) => x + y) - [...a[1].values()].reduce((x, y) => x + y)))
  console.log(`${k}: ` + [...m].sort((a, b) => b[1] - a[1]).map(([d, n]) => `${n} ${d}`).join(', '));
