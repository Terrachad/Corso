// Converts the raw Overpass extract (data-raw/milano.json) into the compact
// city file the app loads (public/data/milano.json).
// Coordinates: local equirectangular metres, x east, y south, stored as
// integer decimetres in flat arrays.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import Clipper from 'clipper-lib';
import { redrawStreets, widenWalks } from './lib/streets.mjs';
import { buildGroundField, buildingFeet, sampleLayers } from './lib/ground.mjs';

const RAW = 'data-raw/milano.json';
const OUT = process.env.MAP_OUT ?? 'public/data/milano.json';
const BBOX = { s: 45.452, w: 9.165, n: 45.488, e: 9.215 };
const LAT0 = 45.470, LON0 = 9.190, R = 6371008.8;
const K = Math.PI / 180;
const COS0 = Math.cos(LAT0 * K);

const project = (lat, lon) => [
  Math.round((lon - LON0) * K * COS0 * R * 10),
  Math.round(-(lat - LAT0) * K * R * 10),
];

const raw = JSON.parse(readFileSync(RAW, 'utf8'));
const nodes = new Map();
const ways = new Map();
const rels = [];
for (const e of raw.elements) {
  if (e.type === 'node') {
    const prev = nodes.get(e.id);
    if (!prev || e.tags) nodes.set(e.id, e);
  } else if (e.type === 'way') {
    const prev = ways.get(e.id);
    if (!prev || e.tags) ways.set(e.id, e);
  } else rels.push(e);
}

// the towers' district: Piazza Gae Aulenti (dm)
const GAE = project(45.4838, 9.1886);
// the railway stations' names and places (tools/fetch-stations.mjs; the extract has no station nodes): a station
// building takes the name of the nearest station of the railway (not the underground's) within 250 m
const STATIONS = existsSync('data-raw/stations.json') ? JSON.parse(readFileSync('data-raw/stations.json', 'utf8')).stations
  .filter((s) => s.name && s.subway !== 'yes' && s.station !== 'subway' && s.lat != null)
  .map((s) => ({ name: s.name.replace(/\s*\(.*\)\s*$/, ''), p: project(s.lat, s.lon) })) : [];
const stationName = (ring) => {
  let cx = 0, cy = 0;
  for (const [x, y] of ring) { cx += x; cy += y; }
  cx /= ring.length; cy /= ring.length;
  let best = null, bd = 2500;
  for (const s of STATIONS) { const d = Math.hypot(s.p[0] - cx, s.p[1] - cy); if (d < bd) { bd = d; best = s.name; } }
  return best;
};

const P = new Map(); // node id -> [x,y] dm
const pt = (id) => {
  let p = P.get(id);
  if (!p) {
    const n = nodes.get(id);
    if (!n) return null;
    p = project(n.lat, n.lon);
    P.set(id, p);
  }
  return p;
};
const inBox = (n) => n && n.lat >= BBOX.s && n.lat <= BBOX.n && n.lon >= BBOX.w && n.lon <= BBOX.e;
const anyInBox = (ids) => ids.some((id) => inBox(nodes.get(id)));
const num = (v) => {
  if (v == null) return NaN;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
};
const hash = (n) => {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------- rings ----------
const ringFromWay = (w) => {
  const r = w.nodes.map(pt);
  if (r.some((p) => !p)) return null;
  if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) return null;
  r.pop();
  return r.length >= 3 ? r : null;
};
// joins member ways into closed rings
const assemble = (memberWays) => {
  const segs = memberWays.map((w) => w.nodes.slice()).filter((s) => s.length > 1);
  const rings = [];
  while (segs.length) {
    let cur = segs.shift();
    let guard = 0;
    while (cur[0] !== cur[cur.length - 1] && guard++ < 500) {
      const end = cur[cur.length - 1];
      let idx = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (idx < 0) break;
      let s = segs.splice(idx, 1)[0];
      if (s[0] !== end) s = s.reverse();
      cur = cur.concat(s.slice(1));
    }
    if (cur[0] === cur[cur.length - 1] && cur.length > 3) {
      const r = cur.slice(0, -1).map(pt);
      if (!r.some((p) => !p)) rings.push(r);
    }
  }
  return rings;
};
const area2 = (r) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a;
};
const orient = (r, ccw) => ((area2(r) > 0) === ccw ? r : r.slice().reverse());
const inside = (p, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const centroid = (r) => {
  let x = 0, y = 0;
  for (const p of r) { x += p[0]; y += p[1]; }
  return [x / r.length, y / r.length];
};
const bboxOf = (r) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of r) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
};
// drop near-duplicate vertices (< 15 cm) to keep meshes clean
const clean = (r) => {
  const o = [];
  for (const p of r) {
    const q = o[o.length - 1];
    if (!q || Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) > 1.5) o.push(p);
  }
  if (o.length > 1) {
    const a = o[0], z = o[o.length - 1];
    if (Math.abs(a[0] - z[0]) + Math.abs(a[1] - z[1]) <= 1.5) o.pop();
  }
  return o.length >= 3 ? o : null;
};

// ---------- colour handling ----------
const NAMED = {
  white: '#efebe2', beige: '#dccaa6', yellow: '#e0bd6a', brown: '#8a5a3c', red: '#b5523b', grey: '#9a978f', gray: '#9a978f',
  orange: '#d68a4a', pink: '#d9a39a', cream: '#ece0c2', tan: '#c9a87a', darkgray: '#6c6a66', lightgrey: '#c8c4bb', black: '#3a3836',
  silver: '#b9bcc0', blue: '#7f97ad', green: '#88a07a', ivory: '#efe8d4', maroon: '#7c3b2e', sandybrown: '#d79b62',
};
const colour = (v) => {
  if (!v) return null;
  v = String(v).trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + v.slice(1).split('').map((c) => c + c).join('');
  return NAMED[v.replace(/[\s_-]/g, '')] || null;
};
const toInt = (hex) => (hex ? parseInt(hex.slice(1), 16) : -1);

// ---------- buildings ----------
const heightOf = (t, id) => {
  let h = num(t.height);
  const lv = num(t['building:levels']);
  const roofLv = num(t['roof:levels']);
  let est = false;
  if (!(h > 0)) {
    if (lv > 0) h = lv * 3.3 + (roofLv > 0 ? roofLv * 2.4 : 1.2);
    else {
      est = true;
      const b = t.building || t['building:part'];
      const base = {
        church: 24, cathedral: 45, garage: 4, garages: 3.5, shed: 3, roof: 5, kiosk: 3, hut: 3, service: 5, transformer_tower: 6,
        // (a station hall: a long low block, three rows of windows at most, as Porta Garibaldi's is in street-level
        // photographs; 22 m drew a six-storey house there)
        train_station: 10, house: 10, retail: 12, construction: 14,
      }[b];
      h = base ?? 17 + hash(id) * 7;
    }
  }
  let mh = num(t.min_height);
  if (!(mh > 0)) {
    const ml = num(t['building:min_level']);
    mh = ml > 0 ? ml * 3.3 : 0;
  }
  h = Math.min(Math.max(h, 2.5), 240);
  if (mh >= h) mh = 0;
  return { h, mh, est };
};

const buildingPolys = []; // {outer, holes, tags, id, part}
for (const w of ways.values()) {
  const t = w.tags;
  if (!t) continue;
  const isB = t.building && t.building !== 'no';
  const isP = !!t['building:part'] && t['building:part'] !== 'no';
  if (!isB && !isP) continue;
  if (t.location === 'underground' || t.layer && num(t.layer) < 0) continue;
  if (!anyInBox(w.nodes)) continue;
  const r = ringFromWay(w);
  if (!r) continue;
  buildingPolys.push({ outer: r, holes: [], tags: t, id: w.id, part: isP && !isB });
}
for (const rel of rels) {
  const t = rel.tags;
  if (!t || !t.building || t.type !== 'multipolygon') continue;
  const outerW = [], innerW = [];
  for (const m of rel.members) {
    if (m.type !== 'way') continue;
    const w = ways.get(m.ref);
    if (!w) continue;
    (m.role === 'inner' ? innerW : outerW).push(w);
  }
  const outers = assemble(outerW);
  const inners = assemble(innerW);
  if (!outers.length) continue;
  if (!outers.some((r) => r.some((p) => Math.abs(p[0]) < 22000 && Math.abs(p[1]) < 22000))) continue;
  for (const o of outers) {
    const holes = inners.filter((h) => inside(h[0], o));
    buildingPolys.push({ outer: o, holes, tags: { ...t }, id: rel.id + 1e10, part: false });
  }
}
// ---------- the houses the air shows and OSM lacks ----------
// data-raw/google/extra-buildings.json (tools/google/missing-buildings.mjs; local only, GOOGLE=0 or EXTRA=0 leaves it
// unread): outlines from the height raster with their eaves. Taken: those not shut in among other houses' walls (a
// light well the mesh filled), scored 0.6 or more, and standing 4.5 m or more off every street's centre line (a
// wrong one there would cut the roadway). They come last, so every other house keeps its place and its look.
// (data-raw/google/extra-drop.json, local too: the ones looked at and found doubtful, by a point within them or 15 m)
const extraLog = { read: 0, taken: 0, enclosed: 0, weak: 0, byStreet: 0, dropped: 0 };
if (process.env.GOOGLE !== '0' && process.env.EXTRA !== '0' && existsSync('data-raw/google/extra-buildings.json')) {
  const G = 400, grid = new Map(), put = (k, s) => { let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(s); };
  for (const w of ways.values()) {
    const t = w.tags;
    if (!t || !/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$/.test(t.highway ?? '') || t.area === 'yes' || !anyInBox(w.nodes)) continue;
    for (let k = 0; k + 1 < w.nodes.length; k++) {
      if (!nodes.get(w.nodes[k]) || !nodes.get(w.nodes[k + 1])) continue;
      const a = pt(w.nodes[k]), b = pt(w.nodes[k + 1]), s = [a[0], a[1], b[0], b[1]];
      for (let cx = Math.floor((Math.min(a[0], b[0]) - 45) / G); cx <= Math.floor((Math.max(a[0], b[0]) + 45) / G); cx++) for (let cy = Math.floor((Math.min(a[1], b[1]) - 45) / G); cy <= Math.floor((Math.max(a[1], b[1]) + 45) / G); cy++) put(cx * 100000 + cy, s);
    }
  }
  const byStreet = (x, y) => (grid.get(Math.floor(x / G) * 100000 + Math.floor(y / G)) ?? []).some(([ax, ay, bx, by]) => { const ux = bx - ax, uy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1))); return Math.hypot(ax + ux * t - x, ay + uy * t - y) < 45; });
  const dropAt = existsSync('data-raw/google/extra-drop.json') ? JSON.parse(readFileSync('data-raw/google/extra-drop.json', 'utf8')).drop : [];
  JSON.parse(readFileSync('data-raw/google/extra-buildings.json', 'utf8')).buildings.forEach((e, k) => {
    extraLog.read++;
    if (dropAt.length) { const cx = e.ring.reduce((t, p) => t + p[0], 0) / e.ring.length / 10, cy = e.ring.reduce((t, p) => t + p[1], 0) / e.ring.length / 10; if (dropAt.some(([x, y]) => Math.hypot(x - cx, y - cy) < 15)) { extraLog.dropped++; return; } }
    if (e.enclosed) { extraLog.enclosed++; return; }
    if (e.score < 0.6) { extraLog.weak++; return; }
    const r = e.ring;
    let near = false;
    for (let j = 0; j < r.length && !near; j++) { const a = r[j], b = r[(j + 1) % r.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20)); for (let q = 0; q < n && !near; q++) near = byStreet(a[0] + ((b[0] - a[0]) * q) / n, a[1] + ((b[1] - a[1]) * q) / n); }
    if (near) { extraLog.byStreet++; return; }
    const outer = clean(r.map(([x, y]) => [x, y]));
    if (!outer) return;
    buildingPolys.push({ outer, holes: (e.holes ?? []).map((h) => clean(h.map(([x, y]) => [x, y]))).filter(Boolean), tags: { building: 'yes', height: String(Math.max(3, Math.round(e.h * 10) / 10)) }, id: 3e10 + k, part: false, fromAir: true });
    extraLog.taken++;
  });
  console.log('houses from the air:', extraLog);
}
// outlines with parts are hidden (Simple 3D Buildings convention)
const parts = buildingPolys.filter((b) => b.part || b.tags['building:part']);
const partIdx = parts.map((p) => ({ c: centroid(p.outer), b: bboxOf(p.outer), a: Math.abs(area2(p.outer)) }));
let hiddenOutlines = 0;
// parts standing inside a church inherit it: pinnacles and bell towers become sacred, the Duomo's become marble
const isDuomo = (t) => /^Duomo di Milano$|Cattedrale metropolitana/i.test(t.name || '');
// castles and historic monuments pass their character to their parts too (towers are not glass skyscrapers)
const historicHosts = buildingPolys.filter((b) => !b.part && (/castle|fort|tower/.test(b.tags.building || '') || b.tags.historic === 'castle' || /castle|fort/.test(b.tags.historic || '')))
  .map((b) => ({ b, bb: bboxOf(b.outer) }));
const sacredHosts = buildingPolys.filter((b) => !b.part && (/church|cathedral|basilica|chapel/.test(b.tags.building || '') || b.tags.amenity === 'place_of_worship'))
  .map((b) => ({ b, bb: bboxOf(b.outer) }));
for (const b of buildingPolys) {
  if (!(b.part || b.tags['building:part'])) continue;
  const c = centroid(b.outer);
  for (const h of historicHosts) {
    if (c[0] < h.bb[0] || c[0] > h.bb[2] || c[1] < h.bb[1] || c[1] > h.bb[3] || !inside(c, h.b.outer)) continue;
    b.historicPart = true;
    break;
  }
  for (const h of sacredHosts) {
    if (c[0] < h.bb[0] || c[0] > h.bb[2] || c[1] < h.bb[1] || c[1] > h.bb[3] || !inside(c, h.b.outer)) continue;
    b.sacredPart = true;
    if (isDuomo(h.b.tags)) b.duomoPart = true;
    break;
  }
}
const keptHosts = [];
for (const b of buildingPolys) {
  if (b.part || b.tags['building:part']) continue;
  keptHosts.push({ b, bb: bboxOf(b.outer) });
}
for (const b of buildingPolys) {
  if (!(b.part || b.tags['building:part'])) continue;
  const c = centroid(b.outer);
  for (const h of keptHosts) {
    if (c[0] < h.bb[0] || c[0] > h.bb[2] || c[1] < h.bb[1] || c[1] > h.bb[3] || !inside(c, h.b.outer)) continue;
    b.insideHost = h.b;
    break;
  }
}
// ---------- small buildings' heights from the city's survey ----------
// A building OSM gives no height or storeys took 17 to 24 m (heightOf): a kiosk of 8 m2 on Piazza Filippo Meda stood
// alone at the corner of the junction as a six-storey tower, two windows wide. One under 150 m2 takes its height from
// the Comune di Milano's topographic database (DBT 2020, its building volumes: tools/fetch-dbt-heights.mjs,
// data-raw/dbt/heights.json), and its underside where it stands over a portico; its height stays marked a guess for
// the rules that weigh guesses (one under a deck is lowered), and it is given only once the duplicates and the houses
// hidden in others have gone, by the heights as they were: a lower height hid more of them, and every house after one
// that went took another's place in the list and the look seeded by it. One standing on
// its own that the survey has no volume for, under TINY m2, is a kiosk, a shaft or a stair house: TINY_H high and
// flat-roofed (not a part of a building, nor a church's, a tower's or a historic one's); and so is one under LONE m2
// that the survey has nothing over or near (none of a like size within 8 m): no such house stood in 2020.
// A newsagent's kiosk (OSM's shop=newsagent or kiosk, or building=kiosk with no other use), and an untagged house seen
// to be one (SEEN_EDICOLE), is a candidate edicola: one standing free by a street is drawn as the city's edicola (see
// "the edicole" below). DBT_HEIGHTS=0: as before.
const DBT_HEIGHTS = process.env.DBT_HEIGHTS !== '0' && existsSync('data-raw/dbt/heights.json') ? JSON.parse(readFileSync('data-raw/dbt/heights.json', 'utf8')).buildings : null;
const TINY = 20, LONE = 50, TINY_H = 3; // m2, m2, m
const surveyLog = { surveyed: 0, lower: 0, higher: 0, portico: 0, low: 0 };
/** the heights to give, by OSM id (below, "small buildings' heights, given") */
const surveyed = new Map();
/** the candidate edicole and the low flat-roofed houses, by OSM id; the untagged houses seen to be edicole (Piazza
 *  Filippo Meda's, 8 m2, in the owner's Earth view of 2026-12-16: a flat-roofed newsstand at the corner) */
const newsstands = new Set(), lowFlat = new Set(), SEEN_EDICOLE = new Set([1441837122]);
const surveyHeight = (b, outer, hm) => {
  if (!DBT_HEIGHTS || !hm.est) return hm;
  const s = DBT_HEIGHTS[b.id], a = Math.abs(area2(outer)) / 200, shop = b.tags.shop;
  const own = !b.part && !b.tags['building:part'] && !b.insideHost && !b.sacredPart && !b.historicPart && !b.tags.historic
    && !/^(tower|bell_tower|church|chapel|cathedral|castle)$/.test(b.tags.building || '');
  if (own && a >= 4 && a < TINY && (shop === 'newsagent' || shop === 'kiosk' || (b.tags.building === 'kiosk' && !shop && !b.tags.amenity) || SEEN_EDICOLE.has(b.id))) newsstands.add(b.id);
  if (s && s[0] > 0) {
    const h = Math.min(Math.max(s[0] / 10, 2.5), 240), mh = s[1] > 0 && s[1] / 10 < h - 2.5 ? s[1] / 10 : 0;
    surveyed.set(b.id, { h, mh });
    return hm;
  }
  if (own && (a < TINY || (s && a < LONE))) { lowFlat.add(b.id); surveyed.set(b.id, { h: Math.min(hm.h, TINY_H), mh: hm.mh }); }
  return hm;
};
const buildings = [];
for (const b of buildingPolys) {
  if (!b.part && !b.tags['building:part']) {
    const bb = bboxOf(b.outer);
    // hide the outline only when its parts really model the building (cover >= 45% of it);
    // the Duomo, for instance, maps only its spires as parts.
    let covered = 0;
    for (const p of partIdx) {
      if (p.c[0] < bb[0] || p.c[0] > bb[2] || p.c[1] < bb[1] || p.c[1] > bb[3]) continue;
      if (inside(p.c, b.outer)) covered += p.a;
    }
    const hasPart = covered >= Math.abs(area2(b.outer)) * 0.45;
    if (hasPart) { hiddenOutlines++; continue; }
    // outline kept although parts stand inside it: those parts get inset so walls never coincide (z-fighting)
    if (covered > 0) b.keptWithParts = true;
  }
  const outer = clean(b.outer);
  if (!outer) continue;
  const holes = b.holes.map(clean).filter(Boolean);
  let { h, mh, est } = surveyHeight(b, outer, heightOf(b.tags, b.id));
  // (a grand station hall, 10,000 m2 and more, its levels given and no height: its storeys are halls of 7.5 m, not a
  // house's 3.3; the Centrale's four drew a 14 m block where its front stands some 30 m)
  if ((b.tags.building || b.tags['building:part']) === 'train_station' && !(num(b.tags.height) > 0) && num(b.tags['building:levels']) > 0
    && Math.abs(area2(outer)) / 200 >= 10000) h = Math.max(h, num(b.tags['building:levels']) * 7.5);
  // the roof's shape (flag 64: flat): as OSM gives it; without it, flat for a large block of offices, shops or
  // transport (1,500 m2 and more: Porta Garibaldi's halls by the Cavalcavia Bussa read as tiled roofs where
  // the aerial reference shows flat ones) and for a station building in service or of unknown height (one the
  // railway no longer serves, as Porta Genova's of the 1870s, keeps its roof)
  const roofShape = b.tags['roof:shape'], use = b.tags.building || b.tags['building:part'] || '';
  // (not a historic building: a palazzo used as offices keeps its tiles; nor works or stores, whose old sheds in town,
  // the Fabbrica del Vapore's, are pitched)
  const flatRoof = lowFlat.has(b.id) || (roofShape ? roofShape === 'flat'
    : !b.tags.historic && !b.tags.heritage && !b.historicPart && !b.sacredPart
      && ((/^(office|commercial|retail|train_station|transportation)$/.test(use) && Math.abs(area2(outer)) / 200 >= 1500) || (use === 'train_station' && (est || stationName(outer)))));
  buildings.push({
    outer: orient(outer, true),
    holes: holes.map((r) => orient(r, false)),
    h, mh, est,
    wall: isDuomo(b.tags) || b.duomoPart ? 0xece6dc : toInt(colour(b.tags['building:colour'])),
    roof: toInt(colour(b.tags['roof:colour'])),
    kind: b.sacredPart ? 'church' : b.historicPart || b.tags.historic || /^(tower|castle|fort)$/.test(b.tags.building || b.tags['building:part'] || '')
      // (the old gates by their whole name: "Porta Nuova - Edificio E1 E2", a glass office block, and a hotel named
      // for the district stood as fortresses of bare brick over Gae Aulenti and Via Manzoni)
      || /Torrion|Rocchetta|Torre di Bona|Torre del Filarete|Corte Ducale|Pusterla|^Porta (Nuova|Ticinese|Garibaldi)$/i.test(b.tags.name || '') ? 'castle' : b.tags.building || b.tags['building:part'],
    duomoPart: !!b.duomoPart,
    isPart: !!(b.part || b.tags['building:part']),
    host: b.insideHost || null,
    canopy: (b.tags.building || b.tags['building:part']) === 'roof',
    name: b.tags.name,
    id: b.id,
    flatRoof,
    // a station building of the railway, and the name it bears (null: none found)
    station: use === 'train_station' ? stationName(outer) : undefined,
    // a modern office (flag 128: glass walls, src/city/buildingsNext.ts): an office, shop or commercial block in glass,
    // steel or metal, 40 m and more, named for Porta Nuova or Varesine, or in the towers' district (within 350 m of
    // Piazza Gae Aulenti), where the palazzo's bays, balconies and awnings read wrong
    modern: /^(office|commercial|retail)$/.test(use) && !b.tags.historic
      && (/glass|steel|metal/.test(b.tags['building:material'] || '') || num(b.tags.height) >= 40 || /Porta Nuova|Varesine/i.test(b.tags.name || '')
        || Math.hypot(...((p) => [p[0] - GAE[0], p[1] - GAE[1]])(outer[0])) < 3500),
    // a grand station hall, 10,000 m2 and more, or one of its wings (below)
    grand: use === 'train_station' && Math.abs(area2(outer)) / 200 >= 10000,
    use,
  });
}

// A grand station hall's wings: buildings standing against it (a quarter of their corners within 3 m of its outline)
// with no use of their own (building=yes) are part of it, as the Centrale's front and side blocks are: they bear its
// name, stand its height where they have none, and are flat-roofed
{
  const near = (p, ring) => {
    let best = Infinity;
    for (let k = 0; k < ring.length; k++) {
      const [ax, ay] = ring[k], [bx, by] = ring[(k + 1) % ring.length], vx = bx - ax, vy = by - ay;
      const t = Math.max(0, Math.min(1, ((p[0] - ax) * vx + (p[1] - ay) * vy) / (vx * vx + vy * vy || 1)));
      best = Math.min(best, Math.hypot(ax + vx * t - p[0], ay + vy * t - p[1]));
    }
    return best;
  };
  const box = (r) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
  const wingLog = [];
  for (const hall of buildings.filter((b) => b.grand)) {
    const hb = box(hall.outer);
    for (const b of buildings) {
      if (b === hall || b.station !== undefined || b.mh > 0 || b.use !== 'yes') continue;
      const bb = box(b.outer);
      if (bb[0] > hb[2] + 15 || bb[2] < hb[0] - 15 || bb[1] > hb[3] + 15 || bb[3] < hb[1] - 15) continue;
      if (b.outer.filter((p) => near(p, hall.outer) < 30).length * 4 < b.outer.length) continue;
      b.station = hall.station; b.grand = true; b.flatRoof = true;
      if (b.est) b.h = hall.h;
      wingLog.push(`${b.id} ${b.h} m`);
    }
  }
  console.log('grand station halls\' wings:', wingLog.join(', ') || 'none');
}

// The buildings as first read, for the tools that measure them (tools/google/): FOOTPRINTS_OUT=<file> writes each
// one's OSM id, outline and holes (dm), height, underside and whether the height is a guess, before anything is cut.
if (process.env.FOOTPRINTS_OUT) writeFileSync(process.env.FOOTPRINTS_OUT, JSON.stringify(buildings.map((b) => ({ id: b.id, outer: b.outer, holes: b.holes, h: b.h, mh: b.mh, est: b.est, kind: b.kind, part: b.isPart, canopy: b.canopy, flat: b.flatRoof, wall: b.wall }))));

// ---------- the buildings as measured from the air ----------
// data-raw/google/buildings.json (tools/google/measure-buildings.mjs; GOOGLE=0 leaves it unread): each building's
// eave over the ground, its ridge, the kind of its roof and its facade's colour brought into the warm palette, by OSM
// id. An ordinary house takes them: its wall top is the measured eave (OSM's height is the roof's top where it is
// given at all, and a guess of 17 to 24 m where it is not), its plaster its own colour where OSM gives none
// (its roof's kind only on GOOGLE_ROOFS=1). Left as they are: parts, raised volumes, roofs on posts, churches, castles, stations
// and their wings, outlines drawn with their parts, the towers whose height OSM gives (their crowns are not eaves), and anything seen under half.
const GOOGLE = process.env.GOOGLE !== '0' && existsSync('data-raw/google/buildings.json') ? JSON.parse(readFileSync('data-raw/google/buildings.json', 'utf8')) : null;
if (GOOGLE) {
  const log = { measured: 0, heights: 0, lower: 0, higher: 0, meanChange: 0, flat: 0, colours: 0, courtyards: 0, courtyardArea: 0 }, nth = new Map();
  for (const b of buildings) {
    // (several pieces may bear one OSM id: id, id:1, id:2, ... in the list's order, as the measuring tool counts them)
    const n = nth.get(b.id) ?? 0; nth.set(b.id, n + 1);
    const g = GOOGLE.buildings[n ? `${b.id}:${n}` : b.id];
    if (!g) continue;
    log.measured++;
    const special = b.isPart || b.canopy || b.duomoPart || b.host || b.mh > 0 || b.grand || b.station !== undefined
      || /church|cathedral|basilica|chapel|castle|palace|historic|fort|tower/.test(b.kind || '') || (!b.est && b.h > 45) || b.keptWithParts;
    if (special || g[6] < 50 || g[0] < 25) continue;
    const eave = Math.min(g[0] / 10, 240);
    log.heights++; log.meanChange += Math.abs(eave - b.h); if (eave < b.h) log.lower++; else log.higher++;
    b.h = eave; b.ridge = Math.max(g[1] / 10, eave); b.roofForm = g[2];
    // The roof stays flat or pitched by the map's own rules: the measured mix has many more flat roofs than the
    // rules give, as the city has, and from above that trades terracotta for gravel (the owner: the warm look
    // before the real roofs). GOOGLE_ROOFS=1 takes the measured kind instead, never un-flattening what OSM or the
    // rules call flat. The measured ridge and kind are written either way (buildings.ridge, buildings.roofForm).
    if (process.env.GOOGLE_ROOFS === '1' && g[2] === 0 && !b.flatRoof) { b.flatRoof = true; log.flat++; }
    if (b.wall === -1 && !b.modern && g[9] >= 0 && g[9] !== 0xece6dc) { b.wall = g[9]; log.colours++; }
    // the courtyards OSM does not draw (60 m2 and more, their outlines straightened to 1.5 m): holes in the outline
    for (const flat of GOOGLE.courtyards[n ? `${b.id}:${n}` : b.id] ?? []) {
      const pts = []; for (let k = 0; k < flat.length; k += 2) pts.push([flat[k], flat[k + 1]]);
      const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
      const rec = (i, j) => { let m = -1, md = 15; const [ax, ay] = pts[i], [bx, by] = pts[j], l = Math.hypot(bx - ax, by - ay) || 1; for (let k = i + 1; k < j; k++) { const d = Math.abs((pts[k][0] - ax) * (by - ay) - (pts[k][1] - ay) * (bx - ax)) / l; if (d > md) { md = d; m = k; } } if (m > 0) { keep[m] = 1; rec(i, m); rec(m, j); } };
      rec(0, pts.length - 1);
      const ring = clean(pts.filter((_, k) => keep[k]));
      if (!ring || ring.length < 4 || Math.abs(area2(ring)) / 200 < 60) continue;
      b.holes.push(orient(ring, false)); log.courtyards++; log.courtyardArea += Math.round(Math.abs(area2(ring)) / 200);
    }
  }
  log.meanChange = +(log.meanChange / (log.heights || 1)).toFixed(2);
  console.log('buildings as measured from the air:', log);
}

// ---------- roads ----------
const DRIVE = {
  motorway: [0, 11], trunk: [0, 10], primary: [1, 10], secondary: [2, 9], tertiary: [3, 8],
  motorway_link: [1, 6], trunk_link: [1, 6], primary_link: [1, 6], secondary_link: [2, 6], tertiary_link: [3, 6],
  unclassified: [4, 6.5], residential: [4, 6.5], living_street: [5, 5], service: [6, 4.5], road: [4, 6],
};
const PATH = { pedestrian: 6, footway: 2.4, path: 2, cycleway: 2.2, steps: 2.4, track: 3, bridleway: 2, corridor: 2 };

const nodeIndex = new Map();
const gNodes = [];
const gi = (id) => {
  let i = nodeIndex.get(id);
  if (i === undefined) {
    i = gNodes.length / 2;
    const p = pt(id);
    gNodes.push(p[0], p[1]);
    nodeIndex.set(id, i);
  }
  return i;
};
const names = [];
const nameIx = new Map();
const nameId = (n) => {
  if (!n) return -1;
  let i = nameIx.get(n);
  if (i === undefined) { i = names.length; names.push(n); nameIx.set(n, i); }
  return i;
};
const roads = [];
/** the OSM way of each road (for the turn bans) */
const roadWay = [];
/**
 * The road rules (research/driving/plan/world-rules-build.md), on by default; RULES=0 builds the world of tag world-v1.
 * Extra road flag bits: 64 limited access (no through traffic), 128 no cars, 256 one lane taken in turn (two-way),
 * 512 a bus lane on the right going the cars' way, 1024 a bus lane coming the other way (contraflow); bits 16-23 the
 * speed limit in km/h (0: untagged, Italy's urban 50).
 */
const RULES = process.env.RULES !== '0';
const LIMITED = /^(destination|customers|delivery|private|permit|residents)$/;
const NO_CARS = /^(no|psv|bus)$/;
const ruleFlags = (t, oneway) => {
  let f = 0;
  // the most specific access tag for a private car
  const acc = t.motorcar ?? t.motor_vehicle ?? t.vehicle ?? t.access ?? '';
  if (NO_CARS.test(acc)) f |= t.taxi === 'yes' || t.taxi === 'designated' ? 64 : 128;
  else if (LIMITED.test(acc)) f |= 64;
  if (!oneway && t.junction !== 'roundabout' && t.lanes === '1') f |= 256;
  if (oneway) {
    const back = t['oneway:psv'] === 'no' || t['oneway:bus'] === 'no' || num(t['lanes:psv:backward']) > 0 || num(t['lanes:bus:backward']) > 0 ||
      /designated/.test(t['psv:lanes:backward'] ?? t['bus:lanes:backward'] ?? '');
    const fwd = t['busway:right'] === 'lane' || t.busway === 'lane' || num(t['lanes:psv:forward']) > 0 || num(t['lanes:bus:forward']) > 0 ||
      /designated/.test(t['psv:lanes'] ?? t['bus:lanes'] ?? t['psv:lanes:forward'] ?? t['bus:lanes:forward'] ?? '');
    if (fwd) f |= 512;
    if (back) f |= 1024;
  }
  const kmh = num(t.maxspeed);
  if (kmh > 0 && kmh < 256) f |= Math.round(kmh) << 16;
  return f;
};
// street surface per road, by the OSM surface tag: 0 asphalt, 1 porphyry setts, 2 cobbles, 3 stone slabs
const roadSurf = [];
const roadMeta = [];
// the pavements a street has, 0 to 2: OSM's sidewalk=both|left|right|no and sidewalk:both|left|right=yes|no|separate (a
// pavement drawn as a footway of its own is still a pavement); a side nothing is said of has one, as nearly every
// street in Milan does
const walksOf = (t) => {
  const no = (v) => v !== undefined && /^(no|none)$/.test(v);
  const both = t['sidewalk:both'], s = t.sidewalk || '';
  const side = (k) => t[`sidewalk:${k}`] ?? both ?? (/^(no|none)$/.test(s) || (s === 'left' && k === 'right') || (s === 'right' && k === 'left') ? 'no' : undefined);
  return (no(side('left')) ? 0 : 1) + (no(side('right')) ? 0 : 1);
};
// the rows of cars parked along it, 0 to 2: parking:both|left|right (and the older parking:lane:*) = no|separate|
// no_parking|no_stopping|fire_lane: none that side; any other value, or none given, a row (Milan parks along nearly
// every street)
const rowsOf = (t) => {
  const none = (v) => v !== undefined && /^(no|separate|no_parking|no_stopping|fire_lane)$/.test(v);
  const side = (k) => t[`parking:${k}`] ?? t['parking:both'] ?? t[`parking:lane:${k}`] ?? t['parking:lane:both'];
  return (none(side('left')) ? 0 : 1) + (none(side('right')) ? 0 : 1);
};
const surfKind = (v) => (v === 'sett' ? 1 : /cobblestone/.test(v || '') ? 2 : /^(paving_stones|stone|granite)$/.test(v || '') ? 3 : 0);
const paths = [];
// (the pedestrian streets among them with no width of their own: widened to their facades later)
const pedestrianPaths = [];
const trams = [];
const platforms = [];
const areas = []; // {kind, outer, holes}
const AREA = { plaza: 0, park: 1, water: 2, parking: 3, pitch: 4, garden: 5 };

for (const w of ways.values()) {
  const t = w.tags;
  if (!t || !anyInBox(w.nodes)) continue;
  const tunnel = t.tunnel && t.tunnel !== 'no' || num(t.layer) < 0 || t.covered === 'yes';
  if (t.highway && DRIVE[t.highway] && t.area !== 'yes') {
    // (a street only `covered` runs under something at street level: a bridge's deck, a station's gallery, an upper
    // storey. In a flat city that is drawn at grade, so the street is drawn too: as a tunnel it was driven out of
    // sight with the pavement and its kerb drawn across it, as Via Giuseppe Ferrari under the Cavalcavia Eugenio
    // Bussa. Where it runs inside a house that stands on the ground, the passage rule hides that piece.)
    const tunnel = t.tunnel && t.tunnel !== 'no' || num(t.layer) < 0;
    // tunnels are real roads (the underpasses, the ramp under Torre UniCredit): driven, but out of sight. TUNNELS=0
    // drops them as before 2026-11-28, when the ramps down into them were left as dead ends
    if (tunnel && process.env.TUNNELS === '0') continue;
    if (t.service && /parking_aisle|driveway|drive-through|emergency_access/.test(t.service)) continue;
    // (closed service roads stay out, but not the drop-off loops open to taxis: the one at the foot of Torre UniCredit
    // is where its ramp leads, and without it the ramp ended at nothing)
    if (/^(no|private)$/.test(t.access || '') && t.highway === 'service' && t.taxi !== 'yes') continue;
    if (w.nodes.some((n) => !pt(n))) continue;
    const [cls, defW] = DRIVE[t.highway];
    let width = num(t.width);
    const lanes = num(t.lanes);
    if (!(width > 2 && width < 40)) width = lanes > 0 ? Math.max(lanes * 3.1 + 1, defW * 0.8) : defW;
    let oneway = 0;
    if (/^(yes|1|true)$/.test(t.oneway || '') || t.junction === 'roundabout' || t.highway === 'motorway') oneway = 1;
    if (t.oneway === '-1') oneway = 2;
    let flags = oneway | (t.bridge && t.bridge !== 'no' ? 4 : 0) | (t.junction === 'roundabout' ? 8 : 0) | (t.highway === 'living_street' ? 16 : 0) | (tunnel ? 32 : 0);
    if (RULES) flags |= ruleFlags(t, oneway);
    roads.push([cls, Math.round(width * 10), flags, nameId(t.name), w.nodes.map(gi)]);
    roadWay.push(w.id);
    roadSurf.push(surfKind(t.surface));
    roadMeta.push({ tagged: num(t.width) > 2 && num(t.width) < 40, lanes, sidewalk: t.sidewalk || '', walks: walksOf(t), rows: rowsOf(t), highway: t.highway, tunnel, bridge: !!(t.bridge && t.bridge !== 'no'),
      raised: !tunnel && ((t.bridge && t.bridge !== 'no') || t.embankment === 'yes' || num(t.layer) > 0), incline: !!t.incline, layer: num(t.layer) || 0 });
  } else if (t.highway && PATH[t.highway] && t.area !== 'yes') {
    if (tunnel || t.indoor === 'yes') continue;
    const pts = w.nodes.map(pt);
    if (pts.some((p) => !p)) continue;
    const width = num(t.width) > 0 && num(t.width) < 30 ? num(t.width) : PATH[t.highway];
    paths.push([Math.round(width * 10), pts.flat()]);
    if (t.highway === 'pedestrian' && !(num(t.width) > 0)) pedestrianPaths.push(paths.length - 1);
  }
  // railway platforms: where a rail yard lies (the extract has no main-line tracks), for the clearance over it
  if (t.railway === 'platform' && !tunnel) {
    const pts = w.nodes.map(pt);
    if (!pts.some((p) => !p)) platforms.push(pts.flat());
  }
  // running track only: depot sidings and yards are not where trams run in service
  if (t.railway === 'tram' && !tunnel && !t.service) {
    const pts = w.nodes.map(pt);
    if (!pts.some((p) => !p)) trams.push(pts.flat());
  }
  // areas
  let kind = -1;
  if ((t.highway === 'pedestrian' || t.highway === 'footway') && t.area === 'yes') kind = AREA.plaza;
  else if (t['area:highway']) kind = /pedestrian|footway|cycleway/.test(t['area:highway']) ? AREA.plaza : -1;
  else if (t.place === 'square') kind = AREA.plaza;
  else if (t.leisure === 'park' || /grass|recreation_ground|village_green/.test(t.landuse || '') || /wood|scrub/.test(t.natural || '')) kind = AREA.park;
  else if (t.leisure === 'garden') kind = AREA.garden;
  else if (t.leisure === 'pitch') kind = AREA.pitch;
  else if (t.landuse === 'cemetery') kind = AREA.park;
  else if (t.natural === 'water' || (t.waterway && w.nodes[0] === w.nodes[w.nodes.length - 1] && t.area === 'yes')) kind = AREA.water;
  else if (t.amenity === 'parking' && !(t.parking && /underground|multi-storey/.test(t.parking))) kind = AREA.parking;
  if (kind >= 0 && !tunnel) {
    const r = ringFromWay(w);
    const c = r && clean(r);
    if (c) areas.push({ kind, outer: orient(c, true), holes: [] });
  }
  if (t.waterway && /canal|river/.test(t.waterway) && !tunnel && w.nodes[0] !== w.nodes[w.nodes.length - 1]) {
    const pts = w.nodes.map(pt);
    if (!pts.some((p) => !p)) paths.push([-Math.round((num(t.width) > 0 ? num(t.width) : 14) * 10), pts.flat()]); // negative width = water ribbon
  }
}
for (const rel of rels) {
  const t = rel.tags;
  if (!t || t.type !== 'multipolygon') continue;
  let kind = -1;
  if (t.leisure === 'park' || t.landuse === 'grass') kind = AREA.park;
  else if (t.natural === 'water') kind = AREA.water;
  else if (t.highway === 'pedestrian' || t.place === 'square' || t['area:highway']) kind = AREA.plaza;
  if (kind < 0) continue;
  const outerW = [], innerW = [];
  for (const m of rel.members) {
    const w = m.type === 'way' && ways.get(m.ref);
    if (w) (m.role === 'inner' ? innerW : outerW).push(w);
  }
  for (const o of assemble(outerW)) {
    const c = clean(o);
    if (!c) continue;
    const holes = assemble(innerW).filter((h) => inside(h[0], o)).map(clean).filter(Boolean);
    areas.push({ kind, outer: orient(c, true), holes: holes.map((h) => orient(h, false)) });
  }
}

// ---------- raised roads: bridges, their ramps, the decks over the rail yards and the streets ----------
// A flat city drew every bridge at grade: the Cavalcavia Eugenio Bussa, a deck over Porta Garibaldi's tracks, ran into
// the station and across Via Giuseppe Ferrari, which passes under it (seen on 2026-12-10). Now a raised
// road keeps its height: a bridge, an embankment or a way on a layer above the street, and a ramp joined to one, is a
// deck. Its height comes from what passes under it (a rail yard, a street, a tram line, water: the clearance each
// needs), held over that and falling toward where it meets the street at no more than DECK_GRADE; one with nothing
// under it is a street again. The heights are per graph node (the ways' own), `graph.lift`;
// deck roads carry flag 2048; their surface is `asphalt.deck`, driven on its own level (src/sim/surface.ts).
// DECKS=0: as before.
// (a ramp climbs at no more than RAMP_GRADE; between two things that need height the deck eases at DECK_GRADE)
const RAMP_GRADE = 0.12, DECK_GRADE = 0.06, DECK_MIN = 0.8; // rise a metre run, m
// m: the deck's top over each. A bridge with nothing known under it (the extract has no main-line tracks: the
// Cavalcavia Bussa's yard, Via Carlo Farini's) clears what a bridge of its layer spans: a street at layer 1, rails above.
// A bridge over a canal stays level, as the Navigli's are (water needs no height). A building under a deck does not
// lift it: the deck spans the yard, and a station hall whose height is a guess is lowered to stand under it (see
// "the roadway yields to the houses")
const CLEAR = { rail: 6.8, tram: 6.8, street: 5.6, water: 0, layer1: 5.6, layer2: 6.8 };
const deckRoad = new Uint8Array(roads.length);
const lift = new Map(); // graph node -> height (m)
const deckLog = { roads: 0, flat: 0, maxLift: 0 };
if (process.env.DECKS !== '0') {
  const roadsAt = new Map();
  roads.forEach((r, i) => { for (const id of r[4]) { let l = roadsAt.get(id); if (!l) roadsAt.set(id, (l = [])); if (!l.includes(i)) l.push(i); } });
  roads.forEach((r, i) => { if (roadMeta[i].raised) deckRoad[i] = 1; });
  // (a ramp: a way tagged with an incline that meets a deck; garage driveways going down are not)
  for (let grew = true; grew; ) {
    grew = false;
    roads.forEach((r, i) => {
      if (deckRoad[i] || !roadMeta[i].incline || roadMeta[i].tunnel) return;
      if (r[4].some((id) => (roadsAt.get(id) ?? []).some((j) => deckRoad[j]))) { deckRoad[i] = 1; grew = true; }
    });
  }
  // (the heights stay on the ways' own nodes, straight between them, as a ramp climbs: a node added along a deck
  // renumbered every street piece after it, and the lamps, which alternate sides by that number, moved city-wide)
  // where a deck meets the street: its height there is 0
  const onStreet = (id) => (roadsAt.get(id) ?? []).some((j) => !deckRoad[j] && !(roads[j][2] & 32));
  // what passes under, in a grid of 20 m: street segments (not decks, not tunnels), tram and platform segments, water
  const G = 200, grid = new Map();
  const put = (x0, y0, x1, y1, item) => { for (let gx = Math.floor(Math.min(x0, x1) / G); gx <= Math.floor(Math.max(x0, x1) / G); gx++) for (let gy = Math.floor(Math.min(y0, y1) / G); gy <= Math.floor(Math.max(y0, y1) / G); gy++) { const k = gx * 100000 + gy; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(item); } };
  roads.forEach((r, i) => {
    if (deckRoad[i] || r[2] & 32) return;
    const ids = r[4];
    for (let k = 0; k + 1 < ids.length; k++) put(gNodes[ids[k] * 2], gNodes[ids[k] * 2 + 1], gNodes[ids[k + 1] * 2], gNodes[ids[k + 1] * 2 + 1], { kind: 'street', a: ids[k], b: ids[k + 1], hw: Math.max(r[1], 44) / 2 });
  });
  for (const [kind, lines, hw] of [['tram', trams, 15], ['rail', platforms, 40]]) for (const l of lines) for (let k = 0; k + 3 < l.length; k += 2) put(l[k], l[k + 1], l[k + 2], l[k + 3], { kind, ax: l[k], ay: l[k + 1], bx: l[k + 2], by: l[k + 3], hw });
  for (const [w, pts] of paths) if (w < 0) for (let k = 0; k + 3 < pts.length; k += 2) put(pts[k], pts[k + 1], pts[k + 2], pts[k + 3], { kind: 'water', ax: pts[k], ay: pts[k + 1], bx: pts[k + 2], by: pts[k + 3], hw: -w / 2 });
  const polys = [];
  for (const b of buildingPolys) if ((b.tags.building || b.tags['building:part']) === 'roof') polys.push({ kind: 'rail', ring: b.outer });
  for (const a of areas) if (a.kind === AREA.water) polys.push({ kind: 'water', ring: a.outer });
  for (const p of polys) { const bb = bboxOf(p.ring); p.bb = bb; put(bb[0], bb[1], bb[2], bb[3], p); }
  const segDist = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y); };
  // metres of a way's centre line with a tram line along it (within its half width, within 30 degrees)
  const tramAlong = (ids, hw) => {
    let run = 0;
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], bx = gNodes[ids[k + 1] * 2], by = gNodes[ids[k + 1] * 2 + 1];
      const L = Math.hypot(bx - ax, by - ay);
      for (let d = 10; d < L; d += 20) {
        const x = ax + ((bx - ax) * d) / L, y = ay + ((by - ay) * d) / L;
        const on = (grid.get(Math.floor(x / G) * 100000 + Math.floor(y / G)) ?? []).some((it) => it.kind === 'tram' && segDist(x, y, it.ax, it.ay, it.bx, it.by) < hw &&
          Math.abs(((it.bx - it.ax) * (bx - ax) + (it.by - it.ay) * (by - ay)) / ((Math.hypot(it.bx - it.ax, it.by - it.ay) * L) || 1)) >= 0.87);
        if (on) run += 2;
      }
    }
    return run;
  };
  // the clearance each deck node must have: the most any sample of its ways near it needs
  const need = new Map(), wet = new Uint8Array(roads.length), kinds = [];
  roads.forEach((r, i) => {
    if (!deckRoad[i]) return;
    const ids = r[4], hw = Math.max(r[1], 44) / 2;
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], bx = gNodes[ids[k + 1] * 2], by = gNodes[ids[k + 1] * 2 + 1];
      const L = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d <= L; d += 20) {
        const x = ax + ((bx - ax) * d) / (L || 1), y = ay + ((by - ay) * d) / (L || 1);
        let h = 0;
        for (const it of grid.get(Math.floor(x / G) * 100000 + Math.floor(y / G)) ?? []) {
          let under = false;
          if (it.kind === 'street') {
            // (a street the deck itself meets is not under it, nor one running along it, within 30 degrees)
            if (ids.includes(it.a) || ids.includes(it.b) || onStreet(it.a) && (roadsAt.get(it.a) ?? []).some((j) => deckRoad[j]) || onStreet(it.b) && (roadsAt.get(it.b) ?? []).some((j) => deckRoad[j])) continue;
            const sx = gNodes[it.b * 2] - gNodes[it.a * 2], sy = gNodes[it.b * 2 + 1] - gNodes[it.a * 2 + 1];
            if (Math.abs((sx * (bx - ax) + sy * (by - ay)) / ((Math.hypot(sx, sy) * L) || 1)) >= 0.87) continue;
            under = segDist(x, y, gNodes[it.a * 2], gNodes[it.a * 2 + 1], gNodes[it.b * 2], gNodes[it.b * 2 + 1]) < it.hw;
          } else if (it.ring) under = x >= it.bb[0] && x <= it.bb[2] && y >= it.bb[1] && y <= it.bb[3] && inside([x, y], it.ring);
          else {
            // (a tram or a platform running along the deck, within 30 degrees of it, is on or beside it, not under it)
            const vx = it.bx - it.ax, vy = it.by - it.ay, cos = Math.abs((vx * (bx - ax) + vy * (by - ay)) / ((Math.hypot(vx, vy) * L) || 1));
            under = cos < 0.87 && segDist(x, y, it.ax, it.ay, it.bx, it.by) < it.hw + hw * 0.5;
          }
          if (under) { h = Math.max(h, it.clear ?? CLEAR[it.kind]); if (it.kind === 'water') wet[i] = 1; (kinds[i] ??= new Set()).add(it.kind); }
        }
        if (!h) continue;
        const id = d < L / 2 ? ids[k] : ids[k + 1];
        need.set(id, Math.max(need.get(id) ?? 0, h));
      }
    }
  });
  // a bridge with nothing known under it but water: what a bridge of its layer spans
  roads.forEach((r, i) => {
    if (!deckRoad[i] || !roadMeta[i].bridge || wet[i]) return;
    const h = roadMeta[i].layer >= 2 ? CLEAR.layer2 : CLEAR.layer1;
    for (const id of r[4]) need.set(id, Math.max(need.get(id) ?? 0, h));
  });
  // along the decks: the height falls from each need at DECK_GRADE, and rises from each street end at no more
  for (let round = 0; round < 6; round++) {
  lift.clear();
  const adj = new Map();
  const link = (a, b) => { const l = Math.hypot(gNodes[a * 2] - gNodes[b * 2], gNodes[a * 2 + 1] - gNodes[b * 2 + 1]) / 10; for (const [u, v] of [[a, b], [b, a]]) { let x = adj.get(u); if (!x) adj.set(u, (x = [])); x.push([v, l]); } };
  roads.forEach((r, i) => { if (deckRoad[i]) for (let k = 0; k + 1 < r[4].length; k++) link(r[4][k], r[4][k + 1]); });
  const spread = (seed, better) => {
    // (a label-correcting walk: few hundred nodes)
    const val = new Map(seed), queue = [...seed.keys()];
    while (queue.length) {
      const u = queue.pop(), vu = val.get(u);
      for (const [v, l] of adj.get(u) ?? []) { const c = better(vu, l); const cur = val.get(v); if (cur === undefined || (better === up ? c < cur : c > cur)) { val.set(v, c); queue.push(v); } }
    }
    return val;
  };
  const up = (h, l) => h + RAMP_GRADE * l, down = (h, l) => h - DECK_GRADE * l;
  const ends = new Map();
  for (const u of adj.keys()) if (onStreet(u)) ends.set(u, 0);
  const cap = spread(ends, up), peak = spread(need, down);
  for (const u of adj.keys()) {
    // (a deck that never comes down to a street has nowhere to climb from: it stays at grade)
    const h = Math.max(0, Math.min(cap.get(u) ?? 0, peak.get(u) ?? 0));
    if (h > 0.05) lift.set(u, h);
  }
  // a deck nothing passes under is a street again; so is one whose approaches cannot lift it to three quarters of what
  // it must clear (what it crosses lies in a cutting: a flat city keeps the road at grade over it). Then again, as the
  // decks that leaned on it have lost their height
  deckLog.list = [];
  let demoted = 0;
  roads.forEach((r, i) => {
    if (!deckRoad[i]) return;
    const top = Math.max(...r[4].map((id) => lift.get(id) ?? 0)), want = Math.max(...r[4].map((id) => need.get(id) ?? 0));
    const cut = want > 0 && top < 0.75 * want;
    // (a bridge that carries a tram line, along it, stays at grade with its tracks, wires and trams: Via Carlo Farini
    // over the Farini yard, which is not in the map, so nothing passes under it there)
    // (within 4 m of its edge: a tram in the middle of a divided road runs between its two carriageways)
    const tram = tramAlong(r[4], Math.max(r[1], 44) / 2 + 40) > 20;
    const line = `${names[r[3]] ?? '-'} (road ${i}, way ${roadWay[i]}): top ${top.toFixed(1)} m, needs ${want.toFixed(1)} over ${[...(kinds[i] ?? [])].join('+') || (roadMeta[i].bridge ? (wet[i] ? 'water' : 'a span') : 'nothing')}`;
    if (top < DECK_MIN || cut || tram) {
      demoted++; deckRoad[i] = 0; deckLog.flat++;
      (deckLog.atGrade ??= []).push(`${line}: at grade (${tram ? 'carries the tram' : cut ? 'a cutting' : wet[i] ? 'a canal bridge, level' : 'nothing to clear'})`);
      for (const id of r[4]) if (!(roadsAt.get(id) ?? []).some((j) => j !== i && deckRoad[j])) { lift.delete(id); need.delete(id); }
      return;
    }
    deckLog.list.push(line);
  });
  if (!demoted) break;
  }
  roads.forEach((r, i) => { if (!deckRoad[i]) return; deckLog.roads++; r[2] |= 2048; roadSurf[i] = 0; });
  for (const h of lift.values()) deckLog.maxLift = Math.max(deckLog.maxLift, Math.round(h * 10) / 10);
}
console.log('raised roads:', { ...deckLog, list: undefined, atGrade: undefined });
for (const l of deckLog.list ?? []) console.log('  deck', l);
for (const l of deckLog.atGrade ?? []) console.log('  bridge', l);

// ---------- street paving by block ----------
// A street is paved one way from junction to junction: the ways of a block (joined end to end at nodes no other way
// meets) take the paving that covers most of its length, so a block is never a patchwork of setts and asphalt and a
// change of paving falls at a junction. A short stone block (under 90 m) of a street that goes on straight as asphalt
// past both its ends is asphalt too: no stone patch in an asphalt street.
const blockSurf = (() => {
  const deg = new Map(), ends = new Map();
  const link = (a, b) => { if (a === b) return; (deg.get(a) ?? deg.set(a, new Set()).get(a)).add(b); (deg.get(b) ?? deg.set(b, new Set()).get(b)).add(a); };
  roads.forEach(([, , , , ids]) => { for (let k = 0; k + 1 < ids.length; k++) link(ids[k], ids[k + 1]); });
  const up = roads.map((_, i) => i);
  const root = (i) => (up[i] === i ? i : (up[i] = root(up[i])));
  roads.forEach(([, , f, , ids], i) => { if (f & 32) return; for (const e of [ids[0], ids[ids.length - 1]]) (ends.get(e) ?? ends.set(e, []).get(e)).push(i); });
  for (const [e, l] of ends) if (l.length === 2 && deg.get(e)?.size === 2) up[root(l[0])] = root(l[1]);
  const len = new Map();
  roads.forEach(([, , f, , ids], i) => {
    if (f & 32) return;
    let d = 0;
    for (let k = 0; k + 1 < ids.length; k++) d += Math.hypot(gNodes[ids[k + 1] * 2] - gNodes[ids[k] * 2], gNodes[ids[k + 1] * 2 + 1] - gNodes[ids[k] * 2 + 1]) / 10;
    const r = root(i), m = len.get(r) ?? [0, 0, 0, 0];
    m[roadSurf[i]] += d; len.set(r, m);
  });
  const kind = new Map();
  for (const [r, m] of len) kind.set(r, m.indexOf(Math.max(...m)));
  // (each block's two ends: the nodes where it meets other ways)
  const endsOf = new Map();
  roads.forEach(([, , f, , ids], i) => {
    if (f & 32) return;
    const r = root(i);
    for (const e of [ids[0], ids[ids.length - 1]]) if (!(ends.get(e)?.length === 2 && deg.get(e)?.size === 2)) (endsOf.get(r) ?? endsOf.set(r, []).get(r)).push(e);
  });
  // (the street goes on past a block's end as asphalt: a block of asphalt leaves that node within 35 degrees of the
  // way the block arrives)
  const nodeRoads = new Map();
  roads.forEach(([, , f, , ids], i) => { if (!(f & 32)) for (const id of ids) (nodeRoads.get(id) ?? nodeRoads.set(id, []).get(id)).push(i); });
  const at = (id) => [gNodes[id * 2], gNodes[id * 2 + 1]];
  const unit = (a, b) => { const [ax, az] = at(a), [bx, bz] = at(b), l = Math.hypot(bx - ax, bz - az) || 1; return [(bx - ax) / l, (bz - az) / l]; };
  const asphaltBeyond = (r, e) => {
    const arrive = [];
    for (const i of nodeRoads.get(e) ?? []) {
      if (root(i) !== r) continue;
      const ids = roads[i][4];
      if (ids[ids.length - 1] === e && ids.length > 1) arrive.push(unit(ids[ids.length - 2], e));
      if (ids[0] === e && ids.length > 1) arrive.push(unit(ids[1], e));
    }
    for (const j of nodeRoads.get(e) ?? []) {
      if (root(j) === r || kind.get(root(j)) !== 0 || roads[j][0] > 5) continue;
      const ids = roads[j][4];
      for (let k = 0; k < ids.length; k++) {
        if (ids[k] !== e) continue;
        for (const n of [ids[k - 1], ids[k + 1]]) if (n !== undefined && n !== e) {
          const [ux, uz] = unit(e, n);
          if (arrive.some(([ax, az]) => ax * ux + az * uz > 0.82)) return true;
        }
      }
    }
    return false;
  };
  let shortStone = 0;
  for (const [r, m] of len) {
    const total = m[0] + m[1] + m[2] + m[3];
    if (kind.get(r) === 0 || total >= 90) continue;
    const es = endsOf.get(r) ?? [];
    if (es.length === 2 && es.every((e) => asphaltBeyond(r, e))) { kind.set(r, 0); shortStone++; }
  }
  let changed = 0;
  const out = roads.map((rd, i) => {
    if (rd[2] & 32) return roadSurf[i];
    const k = kind.get(root(i));
    if (k !== roadSurf[i]) changed++;
    return k;
  });
  console.log('street paving by block:', { waysChanged: changed, shortStoneBlocksToAsphalt: shortStone });
  // DRY_PAVING=x,z,r (metres): the blocks there, their paving as mapped and as chosen, and stop
  if (process.env.DRY_PAVING) {
    const [px, pz, pr] = process.env.DRY_PAVING.split(',').map(Number);
    const seen = new Set();
    roads.forEach(([cls, , f, name, ids], i) => {
      const near = ids.some((id) => Math.hypot(gNodes[id * 2] / 10 - px, gNodes[id * 2 + 1] / 10 - pz) < pr);
      if (!near || f & 32) return;
      const r = root(i);
      console.log(`  way ${roadWay[i]} cls ${cls} ${names[name] ?? '-'}: mapped ${roadSurf[i]} -> ${out[i]} (block ${r}, ${len.get(r).map((v) => Math.round(v)).join('/')} m by kind)`);
      seen.add(r);
    });
    process.exit(0);
  }
  return out;
})();

// ---------- the decks' real heights, from the city's topographic database ----------
// The rules above give a deck the clearance a bridge of its kind needs and climb to it from each foot at RAMP_GRADE:
// the Cavalcavia Eugenio Bussa stood 5.6 to 6.8 m up on ramps of 58 and 67 m. The Comune di Milano's topographic
// database (DBT 2020, data-raw/dbt/bussa.json, tools/fetch-dbt.mjs) surveys the road surfaces in 3D: the deck lies at
// 127.7 to 127.9 m, its east foot at 123.4 m (Via Pietro Borsieri) and its west foot at 123.0 m (Via Maurizio
// Quadrio), so it stands 4.4 to 4.8 m over its feet, on ramps of about 95 and 85 m. Each deck node takes the height of
// the surveyed surface round it over the street at its feet (their two heights blended along the deck, by the
// distance to each foot), the ways' own nodes, straight between them as before.
// In a flat city what passes under the deck stands on the street's ground, while in Milan Via Giuseppe Ferrari runs
// under the Bussa 1.6 m below its west foot and the rail yard 2.3 to 3 m below it. So the deck keeps over a tram line
// the clearance the database gives over the street it runs in (6.5 m over Via Ferrari: the tram's contact wire hangs
// 5.5 m up and the deck is 1 m deep), never more than a tram's own (CLEAR.tram), and over a street the room a car needs
// under its 1 m depth (4.5 m: CAR_CLEAR below); each node nearest such a crossing is raised to hold it, and the deck
// comes back down to its surveyed height along its next segment. BUSSA_DBT=0: the rules' heights, as before.
const dbt = (() => {
  // (the whole box's survey where it has been fetched, tools/fetch-dbt-ground.mjs: every deck that has its surfaces in
  // it takes its surveyed heights; otherwise the Bussa's own box)
  const file = existsSync('data-raw/dbt/ground.json') && process.env.GROUND !== 'sample' ? 'data-raw/dbt/ground.json' : 'data-raw/dbt/bussa.json';
  if (process.env.BUSSA_DBT === '0' || !deckLog.roads || !existsSync(file)) return null;
  const src = JSON.parse(readFileSync(file, 'utf8')).layers;
  // (each surface: its rings in dm, its vertices' heights in m; the road surfaces carry traffic, the bridge's outline
  // its deck; level '01' is a surface in an underpass, under something, '02' the rest)
  const polys = [];
  const RANK = { veicolare: 0, ciclabile: 1, pedonale: 2, ponte: 3, stradale: 4 };
  for (const [layer, rank] of Object.entries(RANK)) for (const ft of src[layer] ?? []) {
    const rings = ft.rings.map((r) => { const out = []; for (let k = 0; k + 2 < r.length; k += 3) out.push([r[k], r[k + 1], r[k + 2] / 100]); return out; }).filter((r) => r.length >= 3);
    if (!rings.length) continue;
    polys.push({ layer, rank, id: ft.id, under: ft.liv === '01', rings, bb: bboxOf(rings[0]) });
  }
  const G = 400, grid = new Map();
  polys.forEach((p, i) => { for (let gx = Math.floor(p.bb[0] / G); gx <= Math.floor(p.bb[2] / G); gx++) for (let gy = Math.floor(p.bb[1] / G); gy <= Math.floor(p.bb[3] / G); gy++) { const k = gx * 100000 + gy; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); } });
  // the surface's height at (x, y) (dm): of the most specific surface of that level that covers the point, its six
  // nearest vertices weighted by their nearness (a ramp's outline has its vertices along both edges); a point on none
  // takes the nearest vertex within `near` dm of the most specific surface of that level that has one, or null
  const at = (x, y, under, near = 0) => {
    let best = null, bestV = null, bd = Infinity, br = Infinity;
    for (const i of grid.get(Math.floor(x / G) * 100000 + Math.floor(y / G)) ?? []) {
      const p = polys[i];
      if (p.under !== under) continue;
      if (x >= p.bb[0] && x <= p.bb[2] && y >= p.bb[1] && y <= p.bb[3] && inside([x, y], p.rings[0]) && !p.rings.slice(1).some((h) => inside([x, y], h)) && (!best || p.rank < best.rank)) best = p;
      if (near) for (const r of p.rings) for (const v of r) { const d = Math.hypot(v[0] - x, v[1] - y); if (d < near && (p.rank < br || (p.rank === br && d < bd))) { bd = d; br = p.rank; bestV = v; } }
    }
    if (!best) return bestV ? bestV[2] : null;
    const vs = [];
    for (const r of best.rings) for (const v of r) vs.push([Math.hypot(v[0] - x, v[1] - y), v[2]]);
    vs.sort((a, b) => a[0] - b[0]);
    let sw = 0, sz = 0;
    for (const [d, z] of vs.slice(0, 6)) { const w = 1 / ((d / 10) ** 2 + 1); sw += w; sz += w * z; }
    return sz / sw;
  };
  return { polys, top: (x, y, near = 30) => at(x, y, false, near), under: (x, y, near = 0) => at(x, y, true, near) };
})();
const dbtLog = { decks: 0, nodes: 0, floored: [], feet: [] };
if (dbt) {
  const CLEAR_CAR = 4.5; // m: a car's 3.5 m under the deck's 1 m (CAR_CLEAR + DECK_DEPTH_M, "the roadway yields")
  const isDeck = (i) => !!(roads[i][2] & 2048);
  const at = new Map();
  roads.forEach((r, i) => { for (const id of r[4]) { let l = at.get(id); if (!l) at.set(id, (l = [])); if (!l.includes(i)) l.push(i); } });
  const nx = (id) => gNodes[id * 2], ny = (id) => gNodes[id * 2 + 1];
  // (the decks, road by road, joined where they share a node; a foot is a deck node a street meets)
  const seen = new Set();
  roads.forEach((r0, i0) => {
    if (!isDeck(i0) || seen.has(i0)) return;
    const comp = [], stack = [i0];
    seen.add(i0);
    while (stack.length) { const i = stack.pop(); comp.push(i); for (const id of roads[i][4]) for (const j of at.get(id) ?? []) if (isDeck(j) && !seen.has(j)) { seen.add(j); stack.push(j); } }
    const adj = new Map(), link = (a, b) => { const l = Math.hypot(nx(a) - nx(b), ny(a) - ny(b)) / 10; for (const [u, v] of [[a, b], [b, a]]) { let x = adj.get(u); if (!x) adj.set(u, (x = [])); x.push([v, l]); } };
    for (const i of comp) for (let k = 0; k + 1 < roads[i][4].length; k++) link(roads[i][4][k], roads[i][4][k + 1]);
    const feet = [...adj.keys()].filter((id) => (at.get(id) ?? []).some((j) => !isDeck(j) && !(roads[j][2] & 32)));
    const zFeet = feet.map((f) => dbt.top(nx(f), ny(f)));
    if (feet.length < 2 || zFeet.some((z) => z === null) || [...adj.keys()].some((id) => dbt.top(nx(id), ny(id)) === null)) return;
    // (the distance along the deck from each foot)
    const dist = feet.map((f) => {
      const d = new Map([[f, 0]]), q = [f];
      while (q.length) { q.sort((a, b) => d.get(b) - d.get(a)); const u = q.pop(); for (const [v, l] of adj.get(u) ?? []) if (!d.has(v) || d.get(u) + l < d.get(v)) { d.set(v, d.get(u) + l); q.push(v); } }
      return d;
    });
    const h = new Map();
    for (const id of adj.keys()) {
      if (feet.includes(id)) { h.set(id, 0); continue; }
      let sw = 0, sz = 0;
      feet.forEach((f, k) => { const w = 1 / Math.max(1e-3, dist[k].get(id) ?? Infinity); sw += w; sz += w * zFeet[k]; });
      h.set(id, Math.max(0, dbt.top(nx(id), ny(id)) - sz / sw));
    }
    // what passes under: tram tracks and streets (within their half width) crossing the deck's line at more than 30
    // degrees, sampled every metre along it; not the streets that meet the deck at its feet
    const mine = new Set(adj.keys());
    const segs = [];
    roads.forEach((r, i) => { if (isDeck(i) || r[2] & 32 || r[4].some((id) => mine.has(id))) return; for (let k = 0; k + 1 < r[4].length; k++) segs.push({ ax: nx(r[4][k]), ay: ny(r[4][k]), bx: nx(r[4][k + 1]), by: ny(r[4][k + 1]), hw: Math.max(r[1], 44) / 2, tram: false }); });
    // (a tram's contact wire hangs over the track's middle: the deck holds its height where the track crosses it)
    for (const l of trams) for (let k = 0; k + 3 < l.length; k += 2) segs.push({ ax: l[k], ay: l[k + 1], bx: l[k + 2], by: l[k + 3], hw: 6, tram: true });
    const needs = [];
    for (const i of comp) {
      const ids = roads[i][4];
      for (let k = 0; k + 1 < ids.length; k++) {
        const a = ids[k], b = ids[k + 1], L = Math.hypot(nx(b) - nx(a), ny(b) - ny(a));
        for (let d = 0; d <= L; d += 10) {
          const t = d / (L || 1), x = nx(a) + (nx(b) - nx(a)) * t, y = ny(a) + (ny(b) - ny(a)) * t;
          let need = 0;
          for (const s of segs) {
            if (Math.min(s.ax, s.bx) - s.hw > x || Math.max(s.ax, s.bx) + s.hw < x || Math.min(s.ay, s.by) - s.hw > y || Math.max(s.ay, s.by) + s.hw < y) continue;
            const vx = s.bx - s.ax, vy = s.by - s.ay, vl = Math.hypot(vx, vy) || 1, u = Math.max(0, Math.min(1, ((x - s.ax) * vx + (y - s.ay) * vy) / (vl * vl)));
            if (Math.hypot(s.ax + vx * u - x, s.ay + vy * u - y) > s.hw || Math.abs((vx * (nx(b) - nx(a)) + vy * (ny(b) - ny(a))) / (vl * (L || 1))) >= 0.87) continue;
            // (the database draws a tramway's own bed apart from the street's surfaces: under a track, the street's
            // surface nearest it, within 10 m)
            const zu = dbt.under(x, y, s.tram ? 100 : 0), room = zu === null ? Infinity : dbt.top(x, y) - zu;
            need = Math.max(need, s.tram ? Math.min(CLEAR.tram, room) : Math.min(CLEAR_CAR, room));
          }
          if (need > 0) needs.push([a, b, t, need]);
        }
      }
    }
    // (no steeper than a ramp may climb, RAMP_GRADE, between two of the ways' nodes: the surveyed surface sampled at
    // two nodes a few decimetres apart can differ by more than the road does)
    // (as the map stores them, to the decimetre, with a fifth to spare, and two nodes under 2 m apart level: a foot's
    // first nodes are moved up to 1.5 m off the street beside it afterwards, "a street that leaves a deck's foot")
    const dm = (v) => Math.round(v * 10) / 10;
    for (let pass = 0; pass < 8; pass++) for (const [u, l] of adj) for (const [v, len] of l) { const cap = dm(h.get(u)) + (len < 2 ? 0 : Math.floor(RAMP_GRADE * len * 8) / 10); if (dm(h.get(v)) > cap) h.set(v, cap); }
    const surveyed = new Map(h);
    for (let pass = 0; pass < 20; pass++) {
      let raised = false;
      for (const [a, b, t, need] of needs) {
        const ha = h.get(a), hb = h.get(b), short = need - (ha + (hb - ha) * t);
        if (short <= 0.005) continue;
        const [n, w] = t >= 0.5 ? [b, t] : [a, 1 - t];
        h.set(n, h.get(n) + short / w + 0.001); raised = true;
      }
      if (!raised) break;
    }
    for (const [id, v] of h) {
      if (Math.abs(v - (lift.get(id) ?? 0)) > 0.05) dbtLog.nodes++;
      if (v > 0.05) lift.set(id, v); else lift.delete(id);
      if (v > surveyed.get(id) + 0.05) dbtLog.floored.push(`node ${id} (${(nx(id) / 10).toFixed(0)}, ${(ny(id) / 10).toFixed(0)}): ${v.toFixed(2)} m, surveyed ${surveyed.get(id).toFixed(2)} m`);
    }
    dbtLog.decks++;
    dbtLog.feet.push(...feet.map((f, k) => `node ${f} (${(nx(f) / 10).toFixed(0)}, ${(ny(f) / 10).toFixed(0)}) at ${zFeet[k].toFixed(2)} m`));
    for (const i of comp) {
      const ids = roads[i][4];
      let len = 0, top = 0, steep = 0;
      for (let k = 0; k + 1 < ids.length; k++) { const l = Math.hypot(nx(ids[k + 1]) - nx(ids[k]), ny(ids[k + 1]) - ny(ids[k])) / 10; len += l; if (l > 0.5) steep = Math.max(steep, Math.abs(h.get(ids[k + 1]) - h.get(ids[k])) / l); }
      for (const id of ids) top = Math.max(top, h.get(id));
      dbtLog.roads = (dbtLog.roads ?? []).concat(`${names[roads[i][3]] ?? '-'} (road ${i}, way ${roadWay[i]}): ${len.toFixed(0)} m, ${h.get(ids[0]).toFixed(2)} to ${h.get(ids[ids.length - 1]).toFixed(2)} m, top ${top.toFixed(2)} m, steepest ${(steep * 100).toFixed(1)} %`);
    }
  });
}
if (dbt) {
  console.log('deck heights from the DBT:', { decks: dbtLog.decks, nodes: dbtLog.nodes }, '\n  feet:', dbtLog.feet.join('; '), '\n  held over what passes under:', dbtLog.floored.join('; '));
  for (const l of dbtLog.roads ?? []) console.log('  deck', l);
}

// ---------- trees ----------
const trees = [];
for (const n of nodes.values()) {
  if (n.tags && n.tags.natural === 'tree' && inBox(n)) {
    const p = project(n.lat, n.lon);
    trees.push(p[0], p[1]);
  }
}

// (the mapped trees' sizes as measured from the air, data-raw/google/trees.json: the nearest measured crown within 4 m
// gives each its height against the median tree's, 0.6 to 1.5, in hundredths; 0 where none was seen)
let treeScale = null;
if (process.env.GOOGLE !== '0' && existsSync('data-raw/google/trees.json')) {
  const T = JSON.parse(readFileSync('data-raw/google/trees.json', 'utf8')).trees, G = 80, grid = new Map(), hs = [];
  for (let k = 0; k < T.length; k += 5) { const key = Math.floor(T[k] / G) * 100003 + Math.floor(T[k + 1] / G); let l = grid.get(key); if (!l) grid.set(key, (l = [])); l.push(k); hs.push(T[k + 2]); }
  const mid = hs.sort((p, q) => p - q)[hs.length >> 1] || 120;
  treeScale = [];
  let sized = 0;
  for (let t = 0; t < trees.length; t += 2) {
    let best = -1, bd = 40;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of grid.get((Math.floor(trees[t] / G) + i) * 100003 + Math.floor(trees[t + 1] / G) + j) ?? []) { const d = Math.hypot(T[k] - trees[t], T[k + 1] - trees[t + 1]); if (d < bd) { bd = d; best = k; } }
    treeScale.push(best < 0 ? 0 : Math.round(100 * Math.min(1.5, Math.max(0.6, T[best + 2] / mid))));
    if (best >= 0) sized++;
  }
  console.log(`mapped trees sized from the air: ${sized} of ${trees.length / 2} (the median tree ${mid / 10} m)`);
}

// ---------- no tree on a playing field ----------
// A pitch, a running track, a stadium's field and the ground inside the ring of its stands are open ground: no mapped
// tree stands there, and the parks the city's worker scatters trees in (src/city/build.worker.ts) are cut round them
// (the Arena Civica's field in Parco Sempione was a wood). The field inside a ring of stands that no pitch covers is
// drawn as a pitch. FIELDS=0: as before.
if (process.env.FIELDS !== '0') {
  const P = (r) => r.map(([x, y]) => ({ X: x, Y: y }));
  const run = (type, a, b) => { const c = new Clipper.Clipper(); c.AddPaths(a, Clipper.PolyType.ptSubject, true); if (b.length) c.AddPaths(b, Clipper.PolyType.ptClip, true); const o = new Clipper.Paths(); c.Execute(type, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return o; };
  const fields = [];
  for (const a of areas) if (a.kind === AREA.pitch) fields.push(P(a.outer), ...a.holes.map(P));
  for (const w of ways.values()) {
    const t = w.tags;
    if (!t || !/^(stadium|track)$/.test(t.leisure ?? '') || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    const r = ringFromWay(w), c = r && clean(r);
    if (c) fields.push(P(orient(c, true)));
  }
  // (a stadium's stands: the ground within their ring, less the stands themselves)
  const stands = buildingPolys.filter((b) => /^(grandstand|stadium)$/.test(b.tags.building ?? b.tags['building:part'] ?? ''));
  const groups = [];
  for (const s of stands) {
    const c = centroid(s.outer), g = groups.find((q) => q.some((o) => Math.hypot(centroid(o.outer)[0] - c[0], centroid(o.outer)[1] - c[1]) < 1500));
    if (g) g.push(s); else groups.push([s]);
  }
  const inner = [];
  for (const g of groups) {
    if (g.length < 2) continue;
    const pts = g.flatMap((s) => s.outer).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    // (the hull round the stands, by the monotone chain)
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.slice().reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const hull = [...lo.slice(0, -1), ...hi.slice(0, -1)];
    inner.push(...run(Clipper.ClipType.ctDifference, [P(hull)], g.map((s) => P(s.outer))));
  }
  fields.push(...inner);
  const field = run(Clipper.ClipType.ctUnion, fields, []);
  const inField = (x, y) => field.some((r) => Clipper.Clipper.PointInPolygon({ X: x, Y: y }, r) !== 0) && (() => { let n = 0; for (const r of field) if (Clipper.Clipper.PointInPolygon({ X: x, Y: y }, r) !== 0) n += Clipper.Clipper.Orientation(r) ? 1 : -1; return n > 0; })();
  const log = { fields: field.length, trees: 0, parksCut: 0, parkArea: 0, fieldsDrawn: 0 };
  // the mapped trees on a field
  for (let t = trees.length - 2; t >= 0; t -= 2) if (inField(trees[t], trees[t + 1])) { trees.splice(t, 2); treeScale?.splice(t / 2, 1); log.trees++; }
  // the parks and gardens cut round the fields
  const bb = (ps) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of ps) for (const q of p) { a = Math.min(a, q.X); c = Math.max(c, q.X); b = Math.min(b, q.Y); d = Math.max(d, q.Y); } return [a, b, c, d]; };
  const fb = field.map((r) => bb([r]));
  for (let k = areas.length - 1; k >= 0; k--) {
    const a = areas[k];
    if (a.kind !== AREA.park && a.kind !== AREA.garden) continue;
    const ap = [P(a.outer), ...a.holes.map(P)], b = bb(ap);
    const near = field.filter((_, i) => fb[i][0] <= b[2] && fb[i][2] >= b[0] && fb[i][1] <= b[3] && fb[i][3] >= b[1]);
    if (!near.length) continue;
    const before = run(Clipper.ClipType.ctUnion, ap, []).reduce((s, r) => s + Clipper.Clipper.Area(r), 0);
    const c = new Clipper.Clipper(); c.AddPaths(ap, Clipper.PolyType.ptSubject, true); c.AddPaths(near, Clipper.PolyType.ptClip, true);
    const tree = new Clipper.PolyTree(); c.Execute(Clipper.ClipType.ctDifference, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const parts = [];
    const walk = (nd) => { for (const ch of nd.Childs()) { if (ch.IsHole()) { walk(ch); continue; } const outer = clean(ch.Contour().map((q) => [q.X, q.Y])); if (outer) parts.push({ kind: a.kind, outer: orient(outer, true), holes: ch.Childs().map((h) => clean(h.Contour().map((q) => [q.X, q.Y]))).filter(Boolean).map((h) => orient(h, false)) }); for (const h of ch.Childs()) walk(h); } };
    walk(tree);
    const after = parts.reduce((s, q) => s + Math.abs(area2(q.outer)) / 2 - q.holes.reduce((u, h) => u + Math.abs(area2(h)) / 2, 0), 0);
    if (Math.abs(before) - after < 100) continue; // (dm2: under a square metre cut, as it was)
    areas.splice(k, 1, ...parts); log.parksCut++; log.parkArea += Math.round((Math.abs(before) - after) / 100);
  }
  // (the ground inside a ring of stands that no pitch covers: a pitch)
  const pitches = areas.filter((a) => a.kind === AREA.pitch).flatMap((a) => [P(a.outer), ...a.holes.map(P)]);
  for (const r of run(Clipper.ClipType.ctDifference, inner, pitches)) {
    const c = clean(r.map((q) => [q.X, q.Y]));
    if (c && Math.abs(area2(c)) / 200 >= 50) { areas.push({ kind: AREA.pitch, outer: orient(c, true), holes: [] }); log.fieldsDrawn++; }
  }
  console.log('no tree on a playing field:', log);
}

// ---------- landmarks ----------
const LANDMARKS = [
  ['Duomo di Milano', /^Duomo di Milano$|Cattedrale metropolitana/i, 45.4642, 9.1916],
  ['Castello Sforzesco', /^Castello Sforzesco$/i, 45.4705, 9.1795],
  ['Galleria Vittorio Emanuele II', /^Galleria Vittorio Emanuele II$/i, 45.4659, 9.19],
  ['Teatro alla Scala', /Teatro alla Scala/i, 45.4674, 9.1895],
  ['Pinacoteca di Brera', /Palazzo di Brera|Pinacoteca di Brera/i, 45.472, 9.1879],
  ['Arco della Pace', /^Arco della Pace$/i, 45.4757, 9.1724],
  ['Stazione Centrale', /Milano Centrale/i, 45.4861, 9.2045],
  ['Bosco Verticale', /Bosco Verticale/i, 45.4855, 9.1903],
  ['Torre UniCredit', /UniCredit/i, 45.4838, 9.19],
  ['Porta Garibaldi', /^Porta Garibaldi$|Arco di Porta Garibaldi/i, 45.4786, 9.1846],
  ["Sant'Ambrogio", /Basilica di Sant'Ambrogio|Sant'Ambrogio$/i, 45.4624, 9.1758],
  ['Colonne di San Lorenzo', /Colonne di San Lorenzo|San Lorenzo Maggiore/i, 45.4582, 9.1817],
  ['Darsena', /^Darsena$/i, 45.4535, 9.1778],
  ['Porta Venezia', /Porta Venezia|Caselli daziari di Porta Venezia/i, 45.4745, 9.2051],
  ['Giardini Montanelli', /Giardini Pubblici|Indro Montanelli/i, 45.4733, 9.2003],
  ['Piazza Gae Aulenti', /Gae Aulenti/i, 45.4838, 9.1886],
  ['Parco Sempione', /^Parco Sempione$/i, 45.4727, 9.1754],
  ['Piazza San Babila', /San Babila/i, 45.4664, 9.1981],
];
const named = [];
for (const w of ways.values()) if (w.tags?.name) named.push([w.tags.name, w]);
for (const r of rels) if (r.tags?.name) named.push([r.tags.name, r]);
const landmarks = LANDMARKS.map(([label, re, lat, lon]) => {
  const [fx, fy] = project(lat, lon);
  let best = null, bestD = 1e12;
  for (const [n, e] of named) {
    if (!re.test(n)) continue;
    let c;
    if (e.type === 'way') { const r = e.nodes.map(pt).filter(Boolean); if (!r.length) continue; c = centroid(r); }
    else {
      const r = [];
      for (const m of e.members || []) { const w = m.type === 'way' && ways.get(m.ref); if (w) for (const id of w.nodes) { const p = pt(id); if (p) r.push(p); } }
      if (!r.length) continue;
      c = centroid(r);
    }
    const d = Math.hypot(c[0] - fx, c[1] - fy);
    if (d < bestD && d < 6000) { bestD = d; best = c; }
  }
  const p = best || [fx, fy];
  return [label, Math.round(p[0]), Math.round(p[1])];
});

// ---------- street surface: buffered centrelines, unioned, with rounded kerb corners ----------
// Clipper works in integer units; we use centimetres.
const CM = 10; // dm -> cm
const offsetPaths = (paths, delta, closed) => {
  const co = new Clipper.ClipperOffset(2, 20);
  co.AddPaths(paths, Clipper.JoinType.jtRound, closed ? Clipper.EndType.etClosedPolygon : Clipper.EndType.etOpenRound);
  const out = new Clipper.Paths();
  co.Execute(out, delta);
  return out;
};
const unionPaths = (paths) => {
  const c = new Clipper.Clipper();
  c.AddPaths(paths, Clipper.PolyType.ptSubject, true);
  const out = new Clipper.Paths();
  c.Execute(Clipper.ClipType.ctUnion, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return out;
};
// returns [{outer, holes}] with rings as [[x,y]...] in dm
const toPolygons = (paths) => {
  const c = new Clipper.Clipper();
  c.AddPaths(paths, Clipper.PolyType.ptSubject, true);
  const tree = new Clipper.PolyTree();
  c.Execute(Clipper.ClipType.ctUnion, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  const polys = [];
  const walk = (node) => {
    for (const ch of node.Childs()) {
      if (!ch.IsHole()) {
        const ring = (pts) => pts.map((q) => [Math.round(q.X / CM), Math.round(q.Y / CM)]);
        const outer = ring(ch.Contour());
        const holes = ch.Childs().map((h) => ring(h.Contour()));
        if (outer.length >= 3) polys.push({ outer, holes: holes.filter((h) => h.length >= 3) });
        for (const h of ch.Childs()) walk(h);
      }
    }
  };
  walk(tree);
  return polys;
};
// ---------- real street widths, from the buildings along them ----------
// OSM gives a width on 66 of 6,304 drivable ways; the rest were guessed from the class (6.5 m for any residential
// street) or the lane count (lanes * 3.1 + 1). Milan's streets run between continuous facades, so the width is
// measured: across the street every 10 m, facade to facade (up to 30 m each side), pooled along each street, less
// the pavements (see below). Streets without facades close on both sides (boulevards, parks, squares) keep the old
// value, and so do ways with a width tag, service roads, tunnels and bridges. WIDTHS=0: as before.
const widthLog = { measured: 0, kept: 0, tagged: 0, narrower: 0, wider: 0 };
const LANE_CAP = process.env.LANE_CAP !== '0', PAVE_ON = process.env.PAVE !== '0';
// OSM's sidewalk=no is kept in the old city, within the Cerchia dei Navigli (OLD_TOWN: about 900 m round the Duomo) and
// between facades under 8 m apart, where the lanes have none (Via San Maurilio, Via dei Piatti, Via Borgospesso).
// Elsewhere it is taken for a slip of the map (Via Arnolfo di Cambio, Via Piero della Francesca, Via Monte Asolone,
// Via Chizzolini): the street has the pavements any street of its kind has. PAVE=0: kept everywhere, as before.
const OLD_TOWN = [1180, 6470, 9000]; // dm: the Duomo, and the reach round it
const inOldTown = (ids) => { const v = ids[ids.length >> 1]; return Math.hypot(gNodes[v * 2] - OLD_TOWN[0], gNodes[v * 2 + 1] - OLD_TOWN[1]) < OLD_TOWN[2]; };
const keepsNoWalk = (ids, corridor) => !PAVE_ON || (inOldTown(ids) && (corridor ?? 0) < 8);
// (how each road's width came about, for WIDTH_REPORT=<file>: a list by road, written with the map)
const widthHow = [];
// (the first facade along a ray, dm, for the kerb lines below: set with the width rule's grid of facades)
let facadeRay = null;
if (process.env.WIDTHS !== '0') {
  const CELLW = 200; // dm
  const grid = new Map();
  const key = (cx, cy) => cx * 100000 + cy;
  const segs = [];
  for (const b of buildingPolys) {
    if (b.part || (b.tags.building || '') === 'roof') continue;
    const r = b.outer;
    for (let k = 0; k < r.length; k++) {
      const a = r[k], c = r[(k + 1) % r.length];
      const si = segs.length; segs.push(a[0], a[1], c[0], c[1]);
      const x0 = Math.floor(Math.min(a[0], c[0]) / CELLW), x1 = Math.floor(Math.max(a[0], c[0]) / CELLW);
      const y0 = Math.floor(Math.min(a[1], c[1]) / CELLW), y1 = Math.floor(Math.max(a[1], c[1]) / CELLW);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const kk = key(cx, cy); let l = grid.get(kk); if (!l) grid.set(kk, (l = [])); l.push(si); }
    }
  }
  // distance (dm) along a ray to the first facade, or Infinity within max
  const rayHit = (x, y, dx, dy, max) => {
    let best = Infinity;
    const seen = new Set();
    for (let d = 0; d <= max + CELLW; d += CELLW / 2) {
      const l = grid.get(key(Math.floor((x + dx * d) / CELLW), Math.floor((y + dy * d) / CELLW)));
      if (l) for (const si of l) {
        if (seen.has(si)) continue;
        seen.add(si);
        const ax = segs[si], ay = segs[si + 1], ux = segs[si + 2] - ax, uy = segs[si + 3] - ay;
        const den = dx * uy - dy * ux;
        if (Math.abs(den) < 1e-9) continue;
        const wx = ax - x, wy = ay - y, t = (wx * uy - wy * ux) / den, u = (wx * dy - wy * dx) / den;
        if (u >= 0 && u <= 1 && t > 0 && t < best) best = t;
      }
      if (best < d) break;
    }
    return best <= max ? best : Infinity;
  };
  facadeRay = rayHit;
  // junction nodes: samples keep 12 m off them, where the cross street opens the row of facades
  const uses = new Map();
  for (const [, , , , ids] of roads) for (const id of ids) uses.set(id, (uses.get(id) ?? 0) + 1);
  // the corridor samples of each way, then pooled along each street: a way too short to measure (OSM splits a
  // street at every crossing) takes the samples of the connected pieces of the same street
  const samples = roads.map(() => null);
  roads.forEach((r, i) => {
    const m = roadMeta[i];
    // (nor a deck: the facades across a ramp are those of the street beside it, not its own)
    if (m.tagged || m.tunnel || m.bridge || r[2] & 2048) return;
    const ids = r[4], P = ids.map((id) => [gNodes[id * 2], gNodes[id * 2 + 1]]);
    const junction = ids.map((id, k) => k === 0 || k === ids.length - 1 || (uses.get(id) ?? 0) > 1);
    const vals = [], near = [], shift = [];
    let total = 0;
    for (let k = 0; k + 1 < P.length; k++) {
      const [ax, ay] = P[k], [bx, by] = P[k + 1], L = Math.hypot(bx - ax, by - ay);
      if (L < 1) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L;
      for (let d = 50; d < L; d += 100) {
        if ((junction[k] && d < 120) || (junction[k + 1] && L - d < 120)) continue;
        total++;
        const x = ax + ux * d, y = ay + uy * d;
        const l = rayHit(x, y, -uy, ux, 300), rr = rayHit(x, y, uy, -ux, 300);
        if (l < Infinity && rr < Infinity) { vals.push(l + rr); near.push(Math.min(l, rr)); shift.push((rr - l) / 2); }
      }
    }
    samples[i] = { vals, near, shift, total };
  });
  // pieces of one street: same name, sharing a node
  const byNode = new Map();
  roads.forEach((r, i) => { if (r[3] >= 0) for (const id of [r[4][0], r[4][r[4].length - 1]]) { let l = byNode.get(id); if (!l) byNode.set(id, (l = [])); l.push(i); } });
  const street = new Int32Array(roads.length).fill(-1);
  roads.forEach((r, i) => {
    if (street[i] >= 0 || r[3] < 0) return;
    const stack = [i];
    street[i] = i;
    while (stack.length) {
      const j = stack.pop();
      for (const id of [roads[j][4][0], roads[j][4][roads[j][4].length - 1]]) for (const k of byNode.get(id) ?? []) {
        if (street[k] < 0 && roads[k][3] === r[3] && (roads[k][2] & 32) === (r[2] & 32)) { street[k] = i; stack.push(k); }
      }
    }
  });
  const pooled = new Map();
  roads.forEach((r, i) => {
    if (!samples[i] || street[i] < 0 || roadMeta[i].highway === 'service') return;
    let p = pooled.get(street[i]);
    if (!p) pooled.set(street[i], (p = { vals: [], near: [], total: 0 }));
    p.vals.push(...samples[i].vals); p.near.push(...samples[i].near); p.total += samples[i].total;
  });
  // (the mapped trees within d (dm) of a way's centre line)
  const treeGrid = new Map(), TG = 200;
  for (let k = 0; k + 1 < trees.length; k += 2) { const kk = key(Math.floor(trees[k] / TG), Math.floor(trees[k + 1] / TG)); let l = treeGrid.get(kk); if (!l) treeGrid.set(kk, (l = [])); l.push(k); }
  const treesNear = (ids, d) => {
    const seen = new Set();
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], bx = gNodes[ids[k + 1] * 2], by = gNodes[ids[k + 1] * 2 + 1], ux = bx - ax, uy = by - ay, L2 = ux * ux + uy * uy || 1;
      for (let cx = Math.floor((Math.min(ax, bx) - d) / TG); cx <= Math.floor((Math.max(ax, bx) + d) / TG); cx++) for (let cy = Math.floor((Math.min(ay, by) - d) / TG); cy <= Math.floor((Math.max(ay, by) + d) / TG); cy++) {
        for (const t of treeGrid.get(key(cx, cy)) ?? []) {
          if (seen.has(t)) continue;
          const u = Math.max(0, Math.min(1, ((trees[t] - ax) * ux + (trees[t + 1] - ay) * uy) / L2));
          if (Math.hypot(ax + ux * u - trees[t], ay + uy * u - trees[t + 1]) < d) seen.add(t);
        }
      }
    }
    return seen.size;
  };
  // (the carriageways of divided roads: a one-way way with a twin of its name running the other way within 40 m)
  const twin = new Uint8Array(roads.length);
  {
    const byName = new Map();
    roads.forEach((r, i) => { if (r[3] >= 0 && r[2] & 3 && !(r[2] & (32 | 2048))) { if (!byName.has(r[3])) byName.set(r[3], []); byName.get(r[3]).push(i); } });
    const dir = (r) => { const ids = r[4], a = ids[0], b = ids[ids.length - 1], s = r[2] & 2 ? -1 : 1; const dx = (gNodes[b * 2] - gNodes[a * 2]) * s, dy = (gNodes[b * 2 + 1] - gNodes[a * 2 + 1]) * s, l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
    for (const list of byName.values()) for (const i of list) {
      const ids = roads[i][4], mid = ids[ids.length >> 1], x = gNodes[mid * 2], y = gNodes[mid * 2 + 1], [ux, uy] = dir(roads[i]);
      for (const j of list) {
        if (j === i) continue;
        const [vx, vy] = dir(roads[j]);
        if (ux * vx + uy * vy > -0.5) continue;
        const o = roads[j][4];
        let near = false;
        for (let k = 0; k + 1 < o.length && !near; k++) {
          const ax = gNodes[o[k] * 2], ay = gNodes[o[k] * 2 + 1], bx = gNodes[o[k + 1] * 2] - ax, by = gNodes[o[k + 1] * 2 + 1] - ay;
          const t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)));
          near = Math.hypot(ax + bx * t - x, ay + by * t - y) < 400;
        }
        if (near) { twin[i] = 1; break; }
      }
    }
  }
  // the rings the simulation finds (Streets.findRings): roundabouts, and gyratories, a compact loop of one-way ways of
  // one name round a piazza (under 1.5 km round and 420 m across); their carriageway circulates, and the lane cap
  // leaves it as mapped (Piazza Oberdan's ring was cut from 24 m to 7.4 m and a turn's exit ran off it)
  const ring = new Uint8Array(roads.length);
  {
    const byName = new Map();
    roads.forEach((r, i) => {
      if (r[2] & 8) { ring[i] = 1; return; }
      if (!(r[2] & 3) || r[3] < 0) return;
      for (let k = 0; k + 1 < r[4].length; k++) {
        const [a, b] = r[2] & 2 ? [r[4][k + 1], r[4][k]] : [r[4][k], r[4][k + 1]];
        if (!byName.has(r[3])) byName.set(r[3], []);
        byName.get(r[3]).push([a, b, i]);
      }
    });
    for (const list of byName.values()) {
      if (list.length < 3) continue;
      const out = new Map();
      for (const e of list) { if (!out.has(e[0])) out.set(e[0], []); out.get(e[0]).push(e); }
      const index = new Map(), low = new Map(), on = new Set(), st = [], comp = new Map();
      let idx = 0, nc = 0;
      const visit = (v) => {
        index.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v);
        for (const [, w] of out.get(v) ?? []) {
          if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
        }
        if (low.get(v) === index.get(v)) { let w; do { w = st.pop(); on.delete(w); comp.set(w, nc); } while (w !== v); nc++; }
      };
      for (const v of out.keys()) if (!index.has(v)) visit(v);
      const size = new Map(), len = new Map(), box = new Map();
      for (const c of comp.values()) size.set(c, (size.get(c) ?? 0) + 1);
      for (const [a, b] of list) if (comp.get(a) !== undefined && comp.get(a) === comp.get(b)) len.set(comp.get(a), (len.get(comp.get(a)) ?? 0) + Math.hypot(gNodes[b * 2] - gNodes[a * 2], gNodes[b * 2 + 1] - gNodes[a * 2 + 1]) / 10);
      for (const [v, c] of comp) { const bb = box.get(c) ?? [Infinity, Infinity, -Infinity, -Infinity]; bb[0] = Math.min(bb[0], gNodes[v * 2]); bb[1] = Math.min(bb[1], gNodes[v * 2 + 1]); bb[2] = Math.max(bb[2], gNodes[v * 2]); bb[3] = Math.max(bb[3], gNodes[v * 2 + 1]); box.set(c, bb); }
      for (const [a, b, i] of list) {
        const c = comp.get(a);
        if (c === undefined || c !== comp.get(b) || size.get(c) < 3 || (len.get(c) ?? 0) > 1500) continue;
        const bb = box.get(c);
        if (Math.max(bb[2] - bb[0], bb[3] - bb[1]) / 10 > 420) continue;
        ring[i] = 1;
      }
    }
  }
  roads.forEach((r, i) => {
    const m = roadMeta[i];
    m.twin = twin[i];
    if (m.tagged) { widthLog.tagged++; widthHow[i] = { how: 'tagged' }; return; }
    if (!samples[i]) { widthLog.kept++; widthHow[i] = { how: m.tunnel ? 'tunnel' : m.bridge || r[2] & 2048 ? 'bridge' : m.highway === 'service' ? 'service' : 'kept' }; return; }
    let { vals, near, total } = samples[i];
    if ((vals.length < 2 || vals.length < total * 0.4) && street[i] >= 0 && m.highway !== 'service') ({ vals, near, total } = pooled.get(street[i]));
    if (vals.length < 2 || vals.length < total * 0.4) { widthLog.kept++; widthHow[i] = { how: 'unmeasured', got: vals.length, of: total }; return; }
    // (the 40th percentile: a facade set back behind a forecourt or a gap opening onto a square makes a few
    // samples far too wide, never too narrow)
    vals = vals.slice().sort((p, q) => p - q);
    const corridor = vals[Math.floor(vals.length * 0.4)] / 10;
    // the pavements: in Milan about a fifth of the space between the facades each side (1.4 m in an 8 m street,
    // 2.5 m in a 14 m one), at least 1 m, at most 4 m; none where OSM says there is none, one side for left/right
    const side = Math.max(1, Math.min(4, corridor * 0.18));
    // (a covered way, through a house, keeps OSM's word on its pavements, given back nowhere: the passage keeps the
    // width its corridor has, as Via Anselmo Ronchetti's 8.4 m, nor does the divided road's rule below take the facades
    // it is measured by under the house for its own, which made Ronchetti's 3 m)
    const covered = ways.get(roadWay[i])?.tags?.covered === 'yes';
    const sw = /^(no|none)$/.test(m.sidewalk) ? (covered || keepsNoWalk(r[4], corridor) ? 0 : 2) : /^(left|right)$/.test(m.sidewalk) ? 1 : 2;
    m.corridor = corridor;
    // never narrower than its driving lanes (3 m each) nor 3 m; at most 24 m
    const rule = (room) => Math.min(Math.max(24, m.lanes > 0 ? m.lanes * 3.5 : 0), Math.max(room, m.lanes > 0 ? m.lanes * 3 : 3, 3));
    const whole = rule(corridor - side * sw);
    // (the old city's lanes are the streets this rule makes 4.1 m or narrower by OSM's own sidewalk tag: a street that
    // gets back the pavements OSM forgot does not become one)
    const lane = /^(no|none)$/.test(m.sidewalk) && sw ? rule(corridor) : whole;
    // a carriageway of a divided road reaches no nearer its own facades than their pavement: it is drawn the same width
    // either side of its way, and its corridor took the median and the other carriageway (Viale Monte Nero's, 23-24 m
    // each, ran to the facades). PAVE=0: as before
    m.near = near.slice().sort((p, q) => p - q)[Math.floor(near.length * 0.4)] / 10;
    let w = m.twin && PAVE_ON && !covered ? rule(Math.min(corridor - side * sw, 2 * (m.near - side))) : whole;
    // with its lanes given, no wider than they, its bus lanes and a row of parked cars each side need (3.5 m a lane,
    // 2 m a row: Piazzale Baiamonti's one-lane ways were 24 m and ran over the kiosks' islands). LANE_CAP=0: as before
    // Not where mapped trees stand within the carriageway the cap leaves (and 1.5 m): a street with a row of trees down
    // its middle (Via Castel Morrone, two lanes) or along its old carriageway would have its lanes moved in under their
    // crowns
    const bus = (r[2] & 512 ? 1 : 0) + (r[2] & 1024 ? 1 : 0);
    if (m.lanes > 0 && LANE_CAP && !covered && (m.lanes + bus) * 3.5 + m.rows * 2 < w) {
      const cap = (m.lanes + bus) * 3.5 + m.rows * 2;
      // (a roundabout, or a piazza's loop by its name: Via Cenisio's and Via Melzi d'Eril's carriageways make loops too,
      // and are streets)
      if (ring[i] && (r[2] & 8 || /^(Piazza|Piazzale|Piazzetta|Largo)\b/.test(names[r[3]] ?? ''))) (widthLog.capRing ??= []).push(`${names[r[3]] ?? '-'} (way ${roadWay[i]})`);
      else if (treesNear(r[4], (cap / 2 + 1.5) * 10) < 2) w = cap; else widthLog.capKept = (widthLog.capKept ?? 0) + 1;
    }
    // (kept for the houses' cut: the street's pavement, from its ways' samples pooled, so it does not step where OSM
    // splits the street; and the width by the whole corridor, which says what is one of the old city's lanes and how
    // far a narrowed street's tram tracks keep their ground. A service road keeps its class's width)
    const pool = street[i] >= 0 && m.highway !== 'service' ? pooled.get(street[i]) : null;
    const streetCorridor = pool && pool.vals.length >= 2 && pool.vals.length >= pool.total * 0.4 ? pool.vals.slice().sort((p, q) => p - q)[Math.floor(pool.vals.length * 0.4)] / 10 : corridor;
    m.side = Math.max(1, Math.min(4, streetCorridor * 0.18));
    if (m.highway !== 'service' || PAVE_ON) m.w0 = Math.round(lane * 10);
    widthHow[i] = { how: m.highway === 'service' ? 'service' : 'measured', corridor: Math.round(corridor * 10) / 10, near: Math.round(m.near * 10) / 10, side: Math.round(m.side * 10) / 10, sw, w0: Math.round(lane * 10) / 10, twin: m.twin, narrowed: w < whole - 0.05 };
    if (m.highway === 'service') return;
    if (w < whole - 0.05) m.wasW = Math.round(whole * 10);
    const was = r[1] / 10;
    if (w < was - 0.5) widthLog.narrower++; else if (w > was + 0.5) widthLog.wider++;
    r[1] = Math.round(w * 10);
    widthLog.measured++;
  });
  // A street that leaves a deck's foot beside it (Via Maurizio Quadrio beside the Cavalcavia Bussa's west ramp: OSM
  // draws the two from one node, 1 to 6 m apart, and the facades measured across the street stood beyond the ramp, so
  // its 10 m roadway ran under the ramp's embankment): where the deck beside it has risen off the street (its mouth,
  // DECK_MOUTH), the street's centre line is moved to the middle of the room left between the deck's edge and the
  // facades on its other side, and its width becomes that room
  const sib = { moved: 0, narrowed: [] }, besideDeck = new Set();
  const usesN = new Map();
  roads.forEach((r) => { for (const id of r[4]) usesN.set(id, (usesN.get(id) ?? 0) + 1); });
  const nearestOn = (x, y, ids) => {
    let best = Infinity, px = 0, py = 0, h = 0;
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], ux = gNodes[ids[k + 1] * 2] - ax, uy = gNodes[ids[k + 1] * 2 + 1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1)));
      const d = Math.hypot(ax + ux * t - x, ay + uy * t - y);
      if (d < best) { best = d; px = ax + ux * t; py = ay + uy * t; h = (lift.get(ids[k]) ?? 0) + ((lift.get(ids[k + 1]) ?? 0) - (lift.get(ids[k]) ?? 0)) * t; }
    }
    return { d: best, px, py, h };
  };
  roads.forEach((D, di) => {
    if (!(D[2] & 2048)) return;
    const hwD = Math.max(D[1], 44) / 2 + 4; // dm: its half width and the margin its foot is cut with (HOUSE_MARGIN)
    for (const v of [D[4][0], D[4][D[4].length - 1]]) {
      if ((lift.get(v) ?? 0) > 0.6) continue;
      roads.forEach((S, si) => {
        if (si === di || S[2] & (2048 | 32)) return;
        const at = S[4].indexOf(v);
        if (at !== 0 && at !== S[4].length - 1) return;
        const seq = at === 0 ? S[4] : [...S[4]].reverse();
        const hwS = Math.max(S[1], 44) / 2, moves = [];
        let along = 0, room = Infinity;
        // (first the deck's own first nodes, within 15 m of the foot, eased up to 1.5 m off the street where the two
        // overlap, so the street has room at the fork itself)
        const dseq = D[4][0] === v ? D[4] : [...D[4]].reverse();
        let dalong = 0;
        for (let k = 1; k + 1 < dseq.length; k++) {
          const u = dseq[k], x = gNodes[u * 2], y = gNodes[u * 2 + 1];
          dalong += Math.hypot(x - gNodes[dseq[k - 1] * 2], y - gNodes[dseq[k - 1] * 2 + 1]);
          if (dalong > 150) break;
          if ((usesN.get(u) ?? 0) > 1) continue;
          const { d, px, py } = nearestOn(x, y, S[4]);
          const need = Math.min(15, hwD + hwS - d);
          if (need <= 0 || d < 1) continue;
          gNodes[u * 2] = Math.round(x + ((x - px) / d) * need); gNodes[u * 2 + 1] = Math.round(y + ((y - py) / d) * need); sib.moved++;
        }
        for (let k = 1; k + 1 < seq.length; k++) {
          const u = seq[k], x = gNodes[u * 2], y = gNodes[u * 2 + 1];
          along += Math.hypot(x - gNodes[seq[k - 1] * 2], y - gNodes[seq[k - 1] * 2 + 1]);
          if (along > 600) break;
          if ((usesN.get(u) ?? 0) > 1) continue;
          const { d, px, py, h } = nearestOn(x, y, D[4]);
          // (from where the deck has begun to rise: its cut starts at DECK_MOUTH a few metres on, and the street's
          // roadway reaches along to it)
          if (h < 0.25 || d - hwS >= hwD) continue;
          const ax = (x - px) / (d || 1), ay = (y - py) / (d || 1);
          // (the room: from the deck's edge to the facades on the other side, or the street's own edge where none
          // stands within 12 m; the move at most 3 m)
          const wall = rayHit(x, y, ax, ay, 120), far = d + (wall < Infinity ? wall : Math.max(hwS, hwD + hwS - d));
          if (far - hwD < 30) continue;
          const nd = Math.min(d + 30, (hwD + far) / 2);
          moves.push([u, x + ax * (nd - d), y + ay * (nd - d)]);
          room = Math.min(room, far - hwD);
        }
        for (const [u, nx, ny] of moves) { gNodes[u * 2] = Math.round(nx); gNodes[u * 2 + 1] = Math.round(ny); sib.moved++; }
        if (moves.length) besideDeck.add(si);
        if (moves.length && room < S[1]) { sib.narrowed.push(`${names[S[3]] ?? '-'} (way ${roadWay[si]}): ${(S[1] / 10).toFixed(1)} m to ${(room / 10).toFixed(1)} m`); S[1] = Math.round(room); }
      });
    }
  });
  widthLog.besideDeck = sib;
  // A way drawn off its street's middle (a third of the streets whose facades stood on the asphalt, 33 km of them):
  // the roadway is drawn the same width either side of the way, so it ran to the nearer facades and left the far ones
  // a wide pavement. Such a way is moved to the middle of its facades (each sample's offset from the middle, the
  // median, when 70% of the samples lie off it the same way by 0.3 m or more; at most OFF_MOST), its nodes with it; a
  // node it shares with other streets moves as all of them ask, sliding along a street that stays. Not a carriageway of
  // a divided road (its middle is the median's), an old city's lane, a service road, a street with tram tracks within
  // 8 m of its line (the tracks are where they are), nor anything on a deck, a bridge or in a tunnel. A moved line runs
  // into no building and across no street it did not cross before: a street that would stays. OFF_MIDDLE=0 or PAVE=0:
  // as before
  const OFF_LEAST = 6, OFF_MOST = 40; // dm
  const offLog = { ways: 0, nodes: 0, most: 0 };
  if (PAVE_ON && process.env.OFF_MIDDLE !== '0') {
    const tramGrid = new Map();
    for (let t = 0; t < trams.length; t++) { const l = trams[t]; for (let k = 0; k + 1 < l.length; k += 2) { const kk = key(Math.floor(l[k] / TG), Math.floor(l[k + 1] / TG)); let g = tramGrid.get(kk); if (!g) tramGrid.set(kk, (g = [])); g.push(t * 100000 + k); } }
    const tramNear = (ids) => {
      for (let k = 0; k + 1 < ids.length; k++) {
        const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], bx = gNodes[ids[k + 1] * 2], by = gNodes[ids[k + 1] * 2 + 1], ux = bx - ax, uy = by - ay, L2 = ux * ux + uy * uy || 1;
        for (let cx = Math.floor((Math.min(ax, bx) - 80) / TG); cx <= Math.floor((Math.max(ax, bx) + 80) / TG); cx++) for (let cy = Math.floor((Math.min(ay, by) - 80) / TG); cy <= Math.floor((Math.max(ay, by) + 80) / TG); cy++) {
          for (const code of tramGrid.get(key(cx, cy)) ?? []) {
            const l = trams[Math.floor(code / 100000)], q = code % 100000, x = l[q], y = l[q + 1];
            const u = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / L2));
            if (Math.hypot(ax + ux * u - x, ay + uy * u - y) < 80) return true;
          }
        }
      }
      return false;
    };
    const want = new Float64Array(roads.length);
    roads.forEach((r, i) => {
      const m = roadMeta[i], sm = samples[i];
      if (!sm || sm.shift.length < 3 || sm.shift.length < sm.total * 0.4 || m.twin || m.highway === 'service' || m.tagged || m.tunnel || m.bridge || m.raised || r[2] & (32 | 2048)) return;
      const sorted = sm.shift.slice().sort((p, q) => p - q), med = sorted[sorted.length >> 1];
      m.off = Math.round(med) / 10;
      if (Math.abs(med) < OFF_LEAST) return;
      // (41 dm: the old city's lanes, LANE_W below)
      if ((m.w0 ?? r[1]) <= 41) { m.offWhy = 'lane'; return; }
      if (besideDeck.has(i)) { m.offWhy = 'deck'; return; }
      if (tramNear(r[4])) { m.offWhy = 'tram'; return; }
      if (sm.shift.filter((d) => Math.sign(d) === Math.sign(med) && Math.abs(d) >= 3).length < sm.shift.length * 0.7) { m.offWhy = 'mixed'; return; }
      if (Math.abs(med) > OFF_MOST) m.offWhy = 'limited';
      want[i] = Math.sign(med) * Math.min(OFF_MOST, Math.abs(med));
    });
    // per node: what every street through it asks (its offset along its normal there; 0 for one that stays), solved
    // for the least-squares move; a node on a deck, a bridge or a tunnel stays
    const ask = new Map(), stay = new Set();
    roads.forEach((r, i) => {
      const ids = r[4], m = roadMeta[i], fixed = r[2] & (32 | 2048) || m.bridge || m.tunnel || m.raised;
      for (let k = 0; k < ids.length; k++) {
        if (fixed || lift.has(ids[k])) { stay.add(ids[k]); continue; }
        const a = ids[Math.max(0, k - 1)], b = ids[Math.min(ids.length - 1, k + 1)];
        let ux = gNodes[b * 2] - gNodes[a * 2], uy = gNodes[b * 2 + 1] - gNodes[a * 2 + 1];
        const L = Math.hypot(ux, uy);
        if (L < 1) continue;
        ux /= L; uy /= L;
        let e = ask.get(ids[k]);
        if (!e) ask.set(ids[k], (e = { xx: 0, xy: 0, yy: 0, bx: 0, by: 0, any: false }));
        // (the samples' offset runs along (uy, -ux))
        const nx = uy, ny = -ux, d = want[i];
        e.xx += nx * nx; e.xy += nx * ny; e.yy += ny * ny; e.bx += nx * d; e.by += ny * d;
        if (d) e.any = true;
      }
    });
    // (each node's move, as the streets through it ask; a street that wants none keeps its line across it)
    const solve = () => {
      const out = new Map();
      for (const [v, e] of ask) {
        if (!e.any || stay.has(v)) continue;
        const eps = 0.05 * (e.xx + e.yy), a11 = e.xx + eps, a22 = e.yy + eps, det = a11 * a22 - e.xy * e.xy;
        if (Math.abs(det) < 1e-9) continue;
        let dx = (a22 * e.bx - e.xy * e.by) / det, dy = (a11 * e.by - e.xy * e.bx) / det;
        const len = Math.hypot(dx, dy);
        if (len > OFF_MOST * 1.5) { dx *= (OFF_MOST * 1.5) / len; dy *= (OFF_MOST * 1.5) / len; }
        if (Math.hypot(dx, dy) >= 1) out.set(v, [Math.round(gNodes[v * 2] + dx), Math.round(gNodes[v * 2 + 1] + dy)]);
      }
      return out;
    };
    // (a moved line may not run into a building, nor across a street it did not cross before; a street that would is
    // left where it is, and the moves are solved again)
    const at = (mv, v) => mv.get(v) ?? [gNodes[v * 2], gNodes[v * 2 + 1]];
    const crosses = (p1, p2, p3, p4) => {
      const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      return o(p1, p2, p3) * o(p1, p2, p4) < 0 && o(p3, p4, p1) * o(p3, p4, p2) < 0;
    };
    const flat = []; // at-grade road pieces: a, b
    roads.forEach((r, i) => { const m = roadMeta[i]; if (r[2] & (32 | 2048) || m.tunnel || m.bridge || m.raised) return; for (let k = 0; k + 1 < r[4].length; k++) flat.push(r[4][k], r[4][k + 1], i); });
    const flatGrid = new Map();
    const cellsOf = (a, b, pad, fn) => { for (let cx = Math.floor((Math.min(a[0], b[0]) - pad) / CELLW); cx <= Math.floor((Math.max(a[0], b[0]) + pad) / CELLW); cx++) for (let cy = Math.floor((Math.min(a[1], b[1]) - pad) / CELLW); cy <= Math.floor((Math.max(a[1], b[1]) + pad) / CELLW); cy++) fn(key(cx, cy)); };
    let mv = new Map();
    for (let round = 0; round < 4; round++) {
      mv = solve();
      flatGrid.clear();
      for (let f = 0; f < flat.length; f += 3) { const a = at(mv, flat[f]), b = at(mv, flat[f + 1]); cellsOf(a, b, 0, (kk) => { let l = flatGrid.get(kk); if (!l) flatGrid.set(kk, (l = [])); l.push(f); }); }
      const bad = new Set();
      roads.forEach((r, i) => {
        const ids = r[4];
        if (!ids.some((v) => mv.has(v))) return;
        for (let k = 0; k + 1 < ids.length && !bad.has(i); k++) {
          const a = at(mv, ids[k]), b = at(mv, ids[k + 1]), a0 = [gNodes[ids[k] * 2], gNodes[ids[k] * 2 + 1]], b0 = [gNodes[ids[k + 1] * 2], gNodes[ids[k + 1] * 2 + 1]];
          cellsOf(a, b, 0, (kk) => {
            if (bad.has(i)) return;
            for (const si of grid.get(kk) ?? []) if (crosses(a, b, [segs[si], segs[si + 1]], [segs[si + 2], segs[si + 3]]) && !crosses(a0, b0, [segs[si], segs[si + 1]], [segs[si + 2], segs[si + 3]])) { bad.add(i); return; }
            for (const f of flatGrid.get(kk) ?? []) {
              const u = flat[f], w = flat[f + 1];
              if (u === ids[k] || u === ids[k + 1] || w === ids[k] || w === ids[k + 1]) continue;
              if (crosses(a, b, at(mv, u), at(mv, w)) && !crosses(a0, b0, [gNodes[u * 2], gNodes[u * 2 + 1]], [gNodes[w * 2], gNodes[w * 2 + 1]])) { bad.add(i); return; }
            }
          });
        }
      });
      if (!bad.size) break;
      // (a street that wanted to move stays; one that was only dragged by a shared node holds its nodes)
      for (const i of bad) { if (want[i]) { want[i] = 0; roadMeta[i].offWhy = 'refused'; offLog.refused = (offLog.refused ?? 0) + 1; } else for (const v of roads[i][4]) stay.add(v); }
      for (const e of ask.values()) { e.xx = e.xy = e.yy = e.bx = e.by = 0; e.any = false; }
      roads.forEach((r, i) => {
        const ids = r[4];
        for (let k = 0; k < ids.length; k++) {
          const e = ask.get(ids[k]);
          if (!e) continue;
          const a = ids[Math.max(0, k - 1)], b = ids[Math.min(ids.length - 1, k + 1)];
          let ux = gNodes[b * 2] - gNodes[a * 2], uy = gNodes[b * 2 + 1] - gNodes[a * 2 + 1];
          const L = Math.hypot(ux, uy);
          if (L < 1) continue;
          ux /= L; uy /= L;
          const nx = uy, ny = -ux, d = want[i];
          e.xx += nx * nx; e.xy += nx * ny; e.yy += ny * ny; e.bx += nx * d; e.by += ny * d;
          if (d) e.any = true;
        }
      });
    }
    const moved = new Set();
    for (const [v, [x, y]] of mv) { offLog.most = Math.max(offLog.most, Math.round(Math.hypot(x - gNodes[v * 2], y - gNodes[v * 2 + 1])) / 10); gNodes[v * 2] = x; gNodes[v * 2 + 1] = y; moved.add(v); }
    offLog.ways = want.filter((d) => d !== 0).length; offLog.nodes = moved.size;
  }
  widthLog.offMiddle = offLog;
}
console.log('street widths:', JSON.stringify(widthLog));

// ---------- passages: streets that run through a house at street level ----------
// A street that runs through a house at street level, under its upper storeys (Milan's voltoni and androni: the Vicolo
// San Giovanni sul Muro under the house on Via San Giovanni sul Muro, Via Melchiorre Gioia, the arch of the Porta
// Ticinese), is mapped as a tunnel (tunnel=building_passage, or tunnel=yes with covered=yes) or only as covered. A
// tunnel was driven out of sight, and so was a covered street's piece inside a house (the passage rule, below): its
// cars drove into the facade and were gone, and the house stood whole across the street (seen on 2026-12-16 at the
// Vicolo). Such a piece is now a passage: drawn as street, its cars seen, the house over it opened (see "the houses
// open over the passages"). It keeps, or takes, flag 32, a covered road's: nothing is parked, lit, painted or planted
// along it (src/sim/parking.ts, src/render/nightLights.ts), and its cars meet the street's at its mouths
// (Streets.levelAt). Real underpasses stay tunnels: a ramp, and a way below the street (layer < 0), unless its run is
// short, touches a house and meets streets at grade at both ends with no ramp (Via Agnello's, layer -1 through a
// palazzo and its courtyard, with no way down to it). PASSAGES=0 (or HOUSES=0): as before.
const PASSAGES = process.env.PASSAGES !== '0' && process.env.HOUSES !== '0';
const PASSAGE_RUN = 400; // dm: the longest run below the street still taken to be at grade
/** per road: 1 a tunnel at grade, 2 a covered street through a house (passages), 3 a ramp into a house; 0 none */
const passageRoad = new Uint8Array(roads.length);
const passageLog = [];
/** the houses opened over a passage: { b, rings (the passage's floor within the house, dm), clear (m, as tagged) } */
const passageOpen = [];
if (PASSAGES) {
  const tagsOf = (i) => ways.get(roadWay[i])?.tags ?? {};
  const lenOf = (ids) => { let L = 0; for (let k = 1; k < ids.length; k++) L += Math.hypot(gNodes[ids[k] * 2] - gNodes[ids[k - 1] * 2], gNodes[ids[k] * 2 + 1] - gNodes[ids[k - 1] * 2 + 1]); return L; };
  // the houses standing on the ground (as the roadway's cut below takes them: GROUND_CLEAR, no canopy), in cells of 20 m
  const G = 200, grid = new Map();
  for (const b of buildings) {
    if (!(b.mh < 4.5) || b.canopy) continue;
    const bb = bboxOf(b.outer);
    for (let gx = Math.floor(bb[0] / G); gx <= Math.floor(bb[2] / G); gx++) for (let gy = Math.floor(bb[1] / G); gy <= Math.floor(bb[3] / G); gy++) {
      const k = gx * 100000 + gy; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push({ b, bb });
    }
  }
  const houseAt = (x, y) => {
    for (const { b, bb } of grid.get(Math.floor(x / G) * 100000 + Math.floor(y / G)) ?? []) {
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
      if (inside([x, y], b.outer) && !b.holes.some((h) => inside([x, y], h))) return b;
    }
    return null;
  };
  // how much of a road's centre line runs inside houses (dm), and which
  const inHouses = (ids) => {
    let len = 0;
    const hs = new Set();
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], bx = gNodes[ids[k + 1] * 2], by = gNodes[ids[k + 1] * 2 + 1];
      const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 2.5));
      for (let q = 0; q < n; q++) { const t = (q + 0.5) / n, h = houseAt(ax + (bx - ax) * t, ay + (by - ay) * t); if (h) { len += L / n; hs.add(h); } }
    }
    return { len, hs };
  };
  // the runs of tunnel roads joined end to end, and their mouths: the nodes they share with roads in the open
  const roadsAt = new Map();
  roads.forEach((r, i) => { for (const id of r[4]) { let l = roadsAt.get(id); if (!l) roadsAt.set(id, (l = [])); if (!l.includes(i)) l.push(i); } });
  const runOf = new Int32Array(roads.length).fill(-1), runs = [];
  roads.forEach((r, i) => {
    if (!(r[2] & 32) || runOf[i] >= 0) return;
    const run = { roads: [], mouths: new Set() }, stack = [i];
    runOf[i] = runs.length; runs.push(run);
    while (stack.length) {
      const j = stack.pop();
      run.roads.push(j);
      for (const id of roads[j][4]) for (const k of roadsAt.get(id)) {
        if (roads[k][2] & 32) { if (runOf[k] < 0) { runOf[k] = runOf[i]; stack.push(k); } } else run.mouths.add(id);
      }
    }
  });
  // (a run below the street at grade: short, no ramp in it, touching a house, and at two mouths or more a street at
  // grade with no ramp)
  const atGrade = runs.map((run) => {
    if (run.roads.some((j) => roadMeta[j].incline) || run.roads.reduce((t, j) => t + lenOf(roads[j][4]), 0) > PASSAGE_RUN) return false;
    if (!run.roads.some((j) => inHouses(roads[j][4]).len >= 5)) return false;
    let level = 0;
    for (const id of run.mouths) if (roadsAt.get(id).some((k) => !(roads[k][2] & (32 | 2048)) && roadMeta[k].layer === 0 && !roadMeta[k].incline)) level++;
    return level >= 2;
  });
  roads.forEach((r, i) => {
    const t = tagsOf(i), m = roadMeta[i];
    let kind = 0, why = '';
    if (r[2] & 32) {
      if (m.incline) return;
      if (t.tunnel === 'building_passage') { kind = 1; why = 'building_passage'; }
      else if (!(m.layer < 0) && t.tunnel && t.tunnel !== 'no') { kind = 1; why = `tunnel=${t.tunnel} at layer ${m.layer}`; }
      else if (atGrade[runOf[i]]) { kind = 1; why = `layer ${m.layer}, its run at grade`; }
    } else if (t.covered === 'yes' && !(r[2] & 2048) && m.layer === 0 && !m.incline && inHouses(r[4]).len >= 5) { kind = 2; why = 'covered, through a house'; }
    else if (!(r[2] & 2048) && (m.incline || m.layer !== 0 || (num(t.level) || 0) !== 0)) {
      // (a ramp that ends inside a house: down to its garage, up to a car park on its roof, a way on an upper level.
      // The flat city has none of them: such a way is closed to cars (flag 128), so no trip begins or ends at its end
      // inside the house, where a car stood in the wall and drove out of it; the passage rule still hides its piece)
      const end = r[4].find((id, k) => (k === 0 || k === r[4].length - 1) && roadsAt.get(id).length === 1 && houseAt(gNodes[id * 2], gNodes[id * 2 + 1]));
      if (end !== undefined && inHouses(r[4]).len >= 5) { kind = 3; why = 'a ramp into a house, closed to cars'; }
    }
    if (!kind) return;
    passageRoad[i] = kind;
    const { len, hs } = inHouses(r[4]);
    passageLog.push({ way: roadWay[i], name: names[r[3]] ?? '', why, m: Math.round(lenOf(r[4])) / 10, inHouse: Math.round(len) / 10, houses: [...hs].map((b) => `${b.id} ${b.h} m`).join(', ') });
  });
  console.log('passages:', passageLog.length, 'roads,', passageLog.filter((p) => p.inHouse > 0).length, 'through houses');
  for (const p of passageLog) console.log(`  passage way ${p.way} ${p.name || '-'}: ${p.why}, ${p.m} m, ${p.inHouse} m in ${p.houses || 'no house'}`);
}

const buffered = [];
const bufferedTunnel = [];
const bufferedDeck = [];
{
  const byWidth = new Map(), byWidthT = new Map(), byWidthD = new Map();
  for (const [, w, f, , ids] of roads) {
    if (f & 2048) {
      const key = Math.round(Math.max(w / 10, 4.4) * 2) / 2;
      if (!byWidthD.has(key)) byWidthD.set(key, []);
      byWidthD.get(key).push(ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM })));
      continue;
    }
    if (f & 32) {
      const key = Math.round(Math.max(w / 10, 4.4) * 2) / 2;
      if (!byWidthT.has(key)) byWidthT.set(key, []);
      byWidthT.get(key).push(ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM })));
      continue;
    }
    const width = Math.max(w / 10, 4.4);
    const key = Math.round(width * 2) / 2;
    if (!byWidth.has(key)) byWidth.set(key, []);
    byWidth.get(key).push(ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM })));
  }
  for (const [w, paths] of byWidth) buffered.push(...offsetPaths(paths, (w / 2) * 100, false));
  for (const [w, paths] of byWidthT) bufferedTunnel.push(...offsetPaths(paths, (w / 2) * 100, false));
  for (const [w, paths] of byWidthD) bufferedDeck.push(...offsetPaths(paths, (w / 2) * 100, false));
}
const KERB_RADIUS = 350; // cm: rounded inside corners at junctions, like real kerbs
// (the roadway as the buffered streets give it; the houses cut it later, once they are final: see `layRoadway`)
let roadwayPaths = offsetPaths(offsetPaths(unionPaths(buffered), KERB_RADIUS, true), -KERB_RADIUS, true);
// A street the width rule narrows keeps its ground under the tram tracks it carries, as far as its width reached before:
// the tracks in a viale's middle (Viale Monte Nero, Viale Regina Margherita) ran on the asphalt of carriageways drawn
// over the whole corridor, and stay on the street's ground, a track's width (TRAM_HALF each side of it), the two tracks
// of a line as one.
const TRAM_HALF = 140; // cm
const narrowedGround = new Clipper.Paths(), giveBack = new Clipper.Paths(), kerbLog = {};
// (the houses' cut, before the pavement's, and the lanes' and turns' bands: what the outline's smoothing keeps to)
let houseCut = null, laneBand = null;
// (what the streets' redrawing needs of the pavement's rule: tools/lib/streets.mjs)
let streetCtx = null;
{
  const old = [];
  roads.forEach(([, , f, , ids], i) => { if (roadMeta[i].wasW && !(f & (32 | 2048))) old.push(...offsetPaths([ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }))], (Math.max(roadMeta[i].wasW / 10, 4.4) / 2) * 100, false)); });
  const track = offsetPaths(trams.map((l) => { const o = []; for (let k = 0; k + 1 < l.length; k += 2) o.push({ X: l[k] * CM, Y: l[k + 1] * CM }); return o; }), TRAM_HALF, false);
  if (old.length && track.length) {
    const c = new Clipper.Clipper();
    c.AddPaths(offsetPaths(offsetPaths(unionPaths(track), 100, true), -100, true), Clipper.PolyType.ptSubject, true);
    c.AddPaths(unionPaths(old), Clipper.PolyType.ptClip, true);
    const tramGround = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctIntersection, tramGround, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    roadwayPaths = unionPaths([...roadwayPaths, ...tramGround]);
  }
  // (and the rest of a narrowed street's old ground, for the lanes' and the turns' band: see `giveBack`)
  if (old.length) {
    const c = new Clipper.Clipper();
    c.AddPaths(unionPaths(old), Clipper.PolyType.ptSubject, true);
    c.AddPaths(roadwayPaths, Clipper.PolyType.ptClip, true);
    c.Execute(Clipper.ClipType.ctDifference, narrowedGround, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  }
}
const SIDEWALK = 260; // cm of pavement along every street
// cut into 250 m tiles: small polygons triangulate fast and rasterise independently
const tiled = (paths) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of paths) for (const q of p) { if (q.X < minX) minX = q.X; if (q.X > maxX) maxX = q.X; if (q.Y < minY) minY = q.Y; if (q.Y > maxY) maxY = q.Y; }
  const T = 25000; // cm
  const out = [];
  // only hand each tile the rings that can touch it; a ring that encloses the tile entirely
  // (outer boundary around it) still overlaps its bbox, so this stays exact
  const boxes = paths.map((p) => {
    let a = Infinity, b = Infinity, c2 = -Infinity, d = -Infinity;
    for (const q of p) { if (q.X < a) a = q.X; if (q.X > c2) c2 = q.X; if (q.Y < b) b = q.Y; if (q.Y > d) d = q.Y; }
    return [a, b, c2, d];
  });
  for (let x = Math.floor(minX / T) * T; x < maxX; x += T) {
    for (let y = Math.floor(minY / T) * T; y < maxY; y += T) {
      const c = new Clipper.Clipper();
      const near = paths.filter((_, i) => boxes[i][0] <= x + T && boxes[i][2] >= x && boxes[i][1] <= y + T && boxes[i][3] >= y);
      if (!near.length) continue;
      c.AddPaths(near, Clipper.PolyType.ptSubject, true);
      c.AddPath([{ X: x, Y: y }, { X: x + T, Y: y }, { X: x + T, Y: y + T }, { X: x, Y: y + T }], Clipper.PolyType.ptClip, true);
      const tree = new Clipper.PolyTree();
      c.Execute(Clipper.ClipType.ctIntersection, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
      const sol = Clipper.Clipper.PolyTreeToPaths(tree);
      if (sol.length) out.push(...toPolygons(sol));
    }
  }
  return out;
};
// the drawn roadway and what follows from it: the asphalt (tiled), the tunnels' and passages' surface where it is not
// the street's, the stone streets cut to the asphalt, the pavement band along it
const layRoadway = (asphaltPaths, passagePaths, carved = []) => {
  const asphalt = tiled(asphaltPaths);
  // tunnels: driven, never drawn. Their surface where it isn't the street above (the ramps and the tunnel itself), so
  // the simulation's road includes it and the renderer can tell a car underground
  const under = (() => {
    if (!bufferedTunnel.length && !passagePaths.length) return [];
    const c = new Clipper.Clipper();
    c.AddPaths(unionPaths([...bufferedTunnel, ...passagePaths]), Clipper.PolyType.ptSubject, true);
    c.AddPaths(asphaltPaths, Clipper.PolyType.ptClip, true);
    const out = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctDifference, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    return tiled(out);
  })();
  // stone streets: the same buffers, per surface kind, cut to the asphalt outline (rendering only: the car
  // drives on `asphalt`, which this does not touch). Square ends: a change of paving is a straight seam.
  const surfaces = [];
  for (const kind of [1, 2, 3]) {
    const byW = new Map();
    roads.forEach(([, w, f, , ids], i) => {
      if (blockSurf[i] !== kind || f & 32) return;
      const key = Math.round(Math.max(w / 10, 4.4) * 2) / 2;
      if (!byW.has(key)) byW.set(key, []);
      byW.get(key).push(ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM })));
    });
    if (!byW.size) continue;
    const buf = [];
    for (const [w, ps] of byW) {
      const co = new Clipper.ClipperOffset(2, 20);
      co.AddPaths(ps, Clipper.JoinType.jtRound, Clipper.EndType.etOpenButt);
      const o = new Clipper.Paths(); co.Execute(o, (w / 2) * 100 + 40); buf.push(...o);
    }
    // close the seams (grow 6 m, shrink 6 m): stone areas get clean edges at junctions instead of cut-off corners
    const closed = offsetPaths(offsetPaths(unionPaths(buf), 600, true), -600, true);
    const c = new Clipper.Clipper();
    c.AddPaths(closed, Clipper.PolyType.ptSubject, true);
    c.AddPaths(asphaltPaths, Clipper.PolyType.ptClip, true);
    const inter = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctIntersection, inter, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    // a stone patch smaller than ~a stretch of street is an OSM fragment, not a stone street: leave it asphalt
    const big = inter.filter((r) => Math.abs(Clipper.Clipper.Area(r)) > 260 * 1e4 || Clipper.Clipper.Area(r) < 0);
    for (const p of tiled(big)) surfaces.push({ kind, ...p });
  }
  // (with the pavement carved into it, the band's outline is cleaned of points that lie on the line between their
  // neighbours: drawn, such a point made a sliver of a triangle, its top a hair below level)
  const sidewalk = tiled(carved.length ? Clipper.Clipper.CleanPolygons(unionPaths([...offsetPaths(asphaltPaths, SIDEWALK, true), ...carved]), 10) : offsetPaths(asphaltPaths, SIDEWALK, true));
  return { asphalt, under, surfaces, sidewalk };
};
// footways, pedestrian streets, park paths: one clean network the same way (no per-segment joins)
// (a pedestrian street paved from wall to wall: tools/lib/streets.mjs. STREETS=0: 6 m, as before)
if (process.env.STREETS !== '0' && facadeRay) { const log = { widened: 0, metres: 0 }; widenWalks(paths, pedestrianPaths, facadeRay, log, trees); console.log('pedestrian streets widened to their facades:', log); }
const footPaths = (() => {
  const byW = new Map();
  for (const [wdm, pts] of paths) {
    if (wdm < 0) continue; // canals are drawn as water
    const key = Math.round(Math.max(1.6, wdm / 10) * 2) / 2;
    if (!byW.has(key)) byW.set(key, []);
    const ring = [];
    for (let k = 0; k < pts.length; k += 2) ring.push({ X: pts[k] * CM, Y: pts[k + 1] * CM });
    byW.get(key).push(ring);
  }
  const buf = [];
  for (const [w, ps] of byW) buf.push(...offsetPaths(ps, (w / 2) * 100, false));
  // soften junctions a little, like worn paths
  return offsetPaths(offsetPaths(unionPaths(buf), 120, true), -120, true);
})();
const footways = tiled(footPaths);
const packPolys = (polys) => {
  const coords = [], rings = [];
  for (const { outer, holes } of polys) {
    const start = coords.length / 2;
    coords.push(...outer.flat());
    for (const h of holes) coords.push(...h.flat());
    rings.push(start, outer.length, holes.length, ...holes.map((h) => h.length));
  }
  return { coords, rings };
};

// ---------- street furniture from OSM: signals, stop and give-way signs, crossings ----------
// Only nodes that sit on the drivable graph are kept (their graph index is stored).
// A crossing's second number says how it is controlled and what is painted on it: 1 lights; 2 nothing painted (OSM's
// crossing=unmarked|informal or crossing:markings=no); 4 a cycle crossing's own marks only, no zebra. Read from the
// node and from the footway or cycleway crossing through it (most of the city's crossings carry their tags on the way).
const furniture = { signals: [], stops: [], giveWays: [], crossings: [], busStops: [] };
const crossingWaysAt = new Map();
for (const w of ways.values()) {
  const t = w.tags;
  if (!t || !(t.footway === 'crossing' || t.cycleway === 'crossing' || (t.crossing && /^(footway|cycleway|path)$/.test(t.highway ?? '')))) continue;
  for (const id of w.nodes) { if (!crossingWaysAt.has(id)) crossingWaysAt.set(id, []); crossingWaysAt.get(id).push(t); }
}
const crossingPaint = (node, through) => {
  const all = [node, ...through];
  const get = (k) => { for (const t of all) if (t[k] !== undefined) return t[k]; return undefined; };
  const cr = get('crossing'), mk = get('crossing:markings'), ref = get('crossing_ref');
  if (mk === 'no' || cr === 'unmarked' || cr === 'informal' || cr === 'no') return 2;
  if (ref === 'zebra' || mk === 'zebra' || cr === 'zebra' || mk === 'yes') return 0;
  const foot = through.some((t) => t.footway === 'crossing' || t.highway === 'footway');
  if (mk && /^(dots|dashes|pictograms|lines)$/.test(mk) && !foot) return 4;
  if (!foot && through.length && through.every((t) => t.cycleway === 'crossing' || t.highway === 'cycleway')) return 4;
  return 0;
};
{
  const fr = JSON.parse(readFileSync('data-raw/furniture.json', 'utf8'));
  for (const e of fr.elements) {
    if (e.tags.highway === 'bus_stop' && inBox(e)) {
      const p = project(e.lat, e.lon);
      furniture.busStops.push(p[0], p[1]);
      continue;
    }
    const gi2 = nodeIndex.get(e.id);
    if (gi2 === undefined) continue;
    const hw = e.tags.highway, cr = e.tags.crossing;
    if (hw === 'traffic_signals' || (cr === 'traffic_signals' && hw !== 'crossing')) furniture.signals.push(gi2);
    else if (hw === 'stop') furniture.stops.push(gi2);
    else if (hw === 'give_way') furniture.giveWays.push(gi2);
    if (hw === 'crossing' || (cr && cr !== 'no')) furniture.crossings.push(gi2, (cr === 'traffic_signals' ? 1 : 0) | crossingPaint(e.tags, crossingWaysAt.get(e.id) ?? []));
  }
}

// ---------- nothing floats: a raised part with nothing standing under it is extended to the ground ----------
{
  const idx = buildings.map((b) => ({ b, bb: bboxOf(b.outer), c: centroid(b.outer) }));
  let grounded = 0;
  for (const p of idx) {
    if (!(p.b.mh > 0)) continue;
    const base = p.b.mh;
    let supported = false;
    for (const q of idx) {
      if (q === p || q.b.h < base - 1.5 || q.b.mh > base - 0.5) continue;
      if (p.c[0] < q.bb[0] || p.c[0] > q.bb[2] || p.c[1] < q.bb[1] || p.c[1] > q.bb[3]) continue;
      if (inside(p.c, q.b.outer)) { supported = true; break; }
    }
    if (!supported) { p.b.mh = 0; grounded++; }
  }
  console.log('grounded floating parts', grounded);
}

// ---------- Porta Nuova: no house holds a tower ----------
// In the towers' district north of Porta Garibaldi (a box from Torri Garibaldi to Via Melchiorre Gioia, from Torre
// Diamante to Palazzo Lombardia) a tower (60 m and more, its height mapped) stands on its own ground. What stood in or
// under them:
//  - OSM's way 195142669, "building=office" and nothing else, 10,217 m2 from Torre Garibaldi B to Torre UniCredit: a
//    slab 19.4 m high (a guess) with Torre Garibaldi A inside it; and as it held the Garibaldi Complex (four storeys,
//    mapped) whole, that one was taken for hidden and dropped. The city's survey (DBT 2020) has no such slab.
//  - Palazzo Lombardia's wings, mapped 30 m high, held its 161 m tower whole; its helipad, mapped from 32 to 33 m on
//    them, was grounded ("nothing floats" looks 1.5 m under a base) and stood 33 m high from the ground through them.
//  - Piazza Alvar Aalto, the raised square among Torri Varesine and Torre Solaria, is mapped as a building
//    (`highway=pedestrian`, `building=yes`, 1.89 m): a slab the towers rose out of.
//  - Porta Garibaldi's station building, cut along the survey's volumes (10.2, 15.5, 18.9 m), stood as blocks on the
//    long low hall the owner had approved.
//  - The towers' own low parts, mapped inside their outlines (Torre UniCredit A, B and C's of 10 m "approximate to
//    Piazza Aulenti", Torre Solaria's, Solea's and Aria's of two storeys), stood at their feet as houses of plaster
//    and tiles, one beside the drop-off loop under Torre UniCredit.
// So, in the district: a house of a guessed height holding half a tower or more goes, sharing no space while the
// coincident houses are weighed, so what it hid stands as OSM maps it; a square mapped as a building and a part under
// 20 m of a tower (an outline whose tallest part is 45 m or more) go
// (they share no space while the coincident houses are weighed, so what they hid stands as OSM maps it); any other lower
// house running into a tower has the tower cut out of it; a raised piece grounded over a roof at most 3 m under its base
// rests on that roof; Porta Garibaldi is not cut along the survey. A house's look is seeded by its place in the list,
// so places are kept: a house that goes gives its place to one it had hidden, or else, once the list is complete, to
// the last house (until then it stands as before for the steps after this one), and a second piece of a cut house goes
// to the end of the list. PORTA_NUOVA=0: as before.
const portaNuova = (() => {
  const on = process.env.PORTA_NUOVA !== '0';
  const none = { after() {}, late() {}, keepsCut: () => true };
  if (!on) return none;
  const BOX = [-3000, -20000, 7200, -11800];
  const inBox = (r) => { const c = centroid(r); return c[0] >= BOX[0] && c[0] <= BOX[2] && c[1] >= BOX[1] && c[1] <= BOX[3]; };
  const tagsOf = new Map(buildingPolys.map((b) => [b.id, b.tags]));
  const toP = (r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }));
  const polyP = (b) => [b.outer, ...b.holes].map(toP).map((r, i) => (Clipper.Clipper.Orientation(r) === (i === 0) ? r : r.slice().reverse()));
  const m2 = (paths) => paths.reduce((t, q) => t + Clipper.Clipper.Area(q), 0) / (CM * CM * 100);
  const meet = (a, b) => { const k = new Clipper.Clipper(); k.AddPaths(a, Clipper.PolyType.ptSubject, true); k.AddPaths(b, Clipper.PolyType.ptClip, true); const o = new Clipper.Paths(); k.Execute(Clipper.ClipType.ctIntersection, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return o; };
  const named = (b) => `${b.id}${b.name ? ` (${b.name})` : ''}`;
  const towersOf = () => buildings.filter((b) => b.h >= 60 && !b.est && inBox(b.outer));
  const into = (b, towers) => { const bp = polyP(b), out = []; for (const t of towers) if (t !== b && t.h > b.h) { const a = m2(meet(bp, polyP(t))); if (a >= 0.5) out.push({ t, a }); } return out; };
  // (before the coincident houses are weighed: a guessed house holding a tower shares no space with anything there; the
  // others that go are weighed as before, and leave at the end if still there)
  const gone = new Map(), late = [], lastOut = [];
  const towers = towersOf();
  const top = new Map();
  for (const b of buildings) if (b.isPart && b.host) top.set(b.host, Math.max(top.get(b.host) ?? 0, b.h));
  for (const b of buildings) {
    if (!inBox(b.outer) || b.h >= 60) continue;
    const square = tagsOf.get(b.id)?.highway === 'pedestrian';
    const foot = b.isPart && b.host && b.h < 20 && top.get(b.host) >= 45;
    const held = b.est ? into(b, towers).filter(({ t, a }) => a >= 0.5 * Math.abs(area2(t.outer)) / 200) : [];
    if (!square && !foot && !held.length) continue;
    gone.set(b, { h: b.h, mh: b.mh, a: Math.abs(area2(b.outer)) / 200, holds: held.length > 0 });
    console.log(`Porta Nuova: ${named(b)}, ${b.h} m${held.length ? `, a guess, held ${held.map(({ t }) => named(t)).join(', ')}` : square ? ', a square' : `, a low part of ${b.host.tags.name || b.host.id}`}: goes`);
    if (held.length) { b.h = 0; b.mh = 0; }
  }
  return {
    // after the coincident houses are weighed
    after() {
      // (the houses a gone one would have hidden, as that pass hides: most of one inside it, a guess under a mapped
      // one, or alike in height, or wholly in it and no taller)
      const back = new Map();
      for (const [g, w] of gone) {
        if (!w.holds) continue;
        const gp = polyP(g);
        for (const s of buildings) {
          if (s === g || gone.has(s) || s.h >= 60) continue;
          const sa = Math.abs(area2(s.outer)) / 200;
          if (sa > w.a || Math.min(s.h, w.h) - Math.max(s.mh, w.mh) <= 0.3) continue;
          const inter = m2(meet(polyP(s), gp));
          if (inter < 0.6 * sa) continue;
          const similar = Math.abs(s.h - w.h) <= 1.5 && Math.abs(s.mh - w.mh) <= 1.5, hidden = inter >= 0.9 * sa && s.h <= w.h + 0.3 && s.mh >= w.mh - 0.3;
          if ((s.est && !g.est) || similar || hidden) { if (!back.has(g)) back.set(g, []); back.get(g).push(s); console.log(`Porta Nuova: ${named(s)}, ${s.h} m, hidden by it before: stands`); }
        }
      }
      for (let k = 0; k < buildings.length; k++) {
        const g = buildings[k];
        if (!gone.has(g)) continue;
        const s = back.get(g)?.shift();
        if (s) { const j = buildings.indexOf(s); buildings.splice(j, 1); if (j < k) k--; buildings[k] = s; continue; }
        const w = gone.get(g);
        g.h = w.h; g.mh = w.mh;
        lastOut.push(g);
      }
      // (a raised piece grounded over a roof at most 3 m under its base rests on it)
      for (const b of buildings) {
        const base = num(tagsOf.get(b.id)?.min_height);
        if (!(base > 0) || b.mh > 0 || gone.has(b) || !inBox(b.outer)) continue;
        const c = centroid(b.outer);
        let roof = null;
        for (const q of buildings) if (q !== b && q.mh === 0 && q.h < base && q.h >= base - 3 && inside(c, q.outer) && (!roof || q.h > roof.h)) roof = q;
        if (!roof) continue;
        console.log(`Porta Nuova: ${named(b)}, mapped from ${base} to ${b.h} m, rests on ${named(roof)}'s roof at ${roof.h} m`);
        b.h = Math.round((roof.h + b.h - base) * 10) / 10; b.mh = roof.h;
      }
      // (the towers cut out of the lower houses that run into them)
      const tw = towersOf();
      for (let k = 0, n = buildings.length; k < n; k++) {
        const b = buildings[k];
        if (b.h >= 60 || gone.has(b) || !inBox(b.outer)) continue;
        const held = into(b, tw);
        if (!held.length) continue;
        const tree = new Clipper.PolyTree(), c = new Clipper.Clipper();
        c.AddPaths(polyP(b), Clipper.PolyType.ptSubject, true); c.AddPaths(unionPaths(held.flatMap(({ t }) => polyP(t))), Clipper.PolyType.ptClip, true);
        c.Execute(Clipper.ClipType.ctDifference, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
        const ring = (q) => clean(q.Contour().map((v) => [Math.round(v.X / CM), Math.round(v.Y / CM)]));
        const pieces = [];
        const walk = (node) => { for (const ch of node.Childs()) { if (ch.IsHole()) { walk(ch); continue; } const outer = ring(ch); if (outer && Math.abs(area2(outer)) / 200 >= 4) pieces.push({ outer: orient(outer, true), holes: ch.Childs().map(ring).filter(Boolean).map((r) => orient(r, false)) }); for (const h of ch.Childs()) walk(h); } };
        walk(tree);
        pieces.sort((p, q) => Math.abs(area2(q.outer)) - Math.abs(area2(p.outer)));
        console.log(`Porta Nuova: ${named(b)}, ${b.h} m, ran ${held.map(({ t, a }) => `${a.toFixed(0)} m2 into ${named(t)}`).join(', ')}: cut, ${pieces.length} piece(s)`);
        if (!pieces.length) continue;
        Object.assign(b, pieces[0]);
        for (const p of pieces.slice(1)) { const q = { ...b, ...p }; buildings.push(q); late.push(q); }
      }
    },
    // the station sites: Porta Garibaldi is not cut along the survey
    keepsCut: ([site]) => site !== 'garibaldi',
    // before the list is numbered: what goes and had no house to give its place to gives it to the last house, and the
    // second pieces go last
    late() {
      for (const g of lastOut) { const k = buildings.indexOf(g); if (k < 0) continue; const last = buildings.pop(); if (k < buildings.length) buildings[k] = last; }
      for (const q of late) { const i = buildings.indexOf(q); if (i >= 0) { buildings.splice(i, 1); buildings.push(q); } }
    },
  };
})();

// ---------- no coincident volumes: duplicates and hidden buildings go, partial overlaps are trimmed ----------
// Two OSM buildings that share space at the same heights draw their walls and roofs on top of each
// other and flicker (z-fighting). An exact or near duplicate keeps the larger one; a building with a
// guessed height under a mapped one goes; one entirely inside a taller volume is invisible and goes;
// where two plain buildings only partly overlap, the overlap is cut out of the smaller footprint.
{
  const toPath = (r) => r.map(([x, y]) => ({ X: x, Y: y }));
  const fromPath = (p) => p.map((q) => [q.X, q.Y]);
  const clip = (a, b, type) => {
    const c = new Clipper.Clipper();
    c.AddPath(toPath(a), Clipper.PolyType.ptSubject, true);
    c.AddPath(toPath(b), Clipper.PolyType.ptClip, true);
    const out = new Clipper.Paths();
    c.Execute(type, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    return out;
  };
  const areaOf = (r) => Math.abs(Clipper.Clipper.Area(toPath(r)));
  const items = buildings.map((b) => ({ b, bb: bboxOf(b.outer), a: areaOf(b.outer) }));
  const CELL = 800, grid = new Map();
  items.forEach((it, i) => {
    for (let gx = Math.floor(it.bb[0] / CELL); gx <= Math.floor(it.bb[2] / CELL); gx++)
      for (let gy = Math.floor(it.bb[1] / CELL); gy <= Math.floor(it.bb[3] / CELL); gy++) {
        const k = gx * 100000 + gy;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
  });
  const seen = new Set(), drop = new Set();
  let trimmed = 0;
  for (const list of grid.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const i = list[x], j = list[y], key = i < j ? i * 1e6 + j : j * 1e6 + i;
    if (seen.has(key)) continue;
    seen.add(key);
    const p = items[i], q = items[j];
    if (drop.has(p) || drop.has(q)) continue;
    if (p.bb[2] <= q.bb[0] || q.bb[2] <= p.bb[0] || p.bb[3] <= q.bb[1] || q.bb[3] <= p.bb[1]) continue;
    if (Math.min(p.b.h, q.b.h) - Math.max(p.b.mh, q.b.mh) <= 0.3) continue; // stacked, not sharing space
    const inter = clip(p.b.outer, q.b.outer, Clipper.ClipType.ctIntersection).reduce((t, r) => t + Math.abs(Clipper.Clipper.Area(r)), 0);
    const [s, l] = p.a <= q.a ? [p, q] : [q, p];
    if (inter < 0.05 * s.a) continue;
    const similar = Math.abs(s.b.h - l.b.h) <= 1.5 && Math.abs(s.b.mh - l.b.mh) <= 1.5;
    const hidden = inter >= 0.9 * s.a && s.b.h <= l.b.h + 0.3 && s.b.mh >= l.b.mh - 0.3;
    if (inter >= 0.6 * s.a && ((s.b.est && !l.b.est) || similar || hidden)) { drop.add(s); continue; }
    if (!s.b.isPart && !l.b.isPart && inter < 0.6 * s.a) {
      const rest = clip(s.b.outer, l.b.outer, Clipper.ClipType.ctDifference);
      let best = null, ba = 0;
      for (const r of rest) { const a = Math.abs(Clipper.Clipper.Area(r)); if (a > ba) { ba = a; best = r; } }
      if (best && ba > 0.3 * s.a && best.length >= 3) {
        s.b.outer = orient(fromPath(best), true);
        s.b.holes = [];
        s.bb = bboxOf(s.b.outer); s.a = ba;
        trimmed++;
      }
    }
  }
  for (let k = buildings.length - 1; k >= 0; k--) if (drop.has(items[k])) buildings.splice(k, 1);
  console.log('coincident buildings removed', drop.size, 'partial overlaps trimmed', trimmed);
}
portaNuova.after();

// ---------- small buildings' heights, given ----------
// (see "small buildings' heights from the city's survey". A roof on posts keeps its own height: the survey draws no
// roofs on posts, and the volume it has there is the building the roof stands against or over, so one along the
// south-west front of Porta Garibaldi's station stood 15.5 m up, level with the hall's tallest volume, and others 22 to
// 32 m up over courtyards; only the rule for the smallest, a shelter's 3 m, still holds for them. ROOF_HEIGHTS=0: as
// before.)
const ROOF_HEIGHTS = process.env.ROOF_HEIGHTS !== '0';
if (surveyed.size) {
  for (const b of buildings) {
    const s = surveyed.get(b.id);
    if (!s) continue;
    if (ROOF_HEIGHTS && b.canopy && !lowFlat.has(b.id)) { surveyLog.roofsKept = (surveyLog.roofsKept ?? 0) + 1; continue; }
    if (lowFlat.has(b.id)) surveyLog.low++;
    else { surveyLog.surveyed++; if (s.h < b.h) surveyLog.lower++; else if (s.h > b.h) surveyLog.higher++; if (s.mh > 0) surveyLog.portico++; }
    b.h = s.h; b.mh = s.mh;
  }
  console.log('small buildings, heights from the survey:', surveyLog);
}

// ---------- the roadway yields to the houses, the houses to the bridges ----------
// OSM draws the buildings precisely; the roadway is each street's centre line buffered by a width that is measured
// or guessed, and on 1,574 houses it ran into their walls: parked cars, lamps, bins and kerbs stood inside them, and
// lanes clipped their corners. So the houses that stand on the ground cut the roadway, with HOUSE_MARGIN to spare
// (the car drives on a 0.5 m raster that reads a cell by its centre). Two exceptions:
//  - a deck (see "raised roads"): it is not on the ground and nothing cuts it; a house standing where it passes gives
//    way to it (Porta Garibaldi's station hall under the Cavalcavia Eugenio Bussa);
//  - a passage: where a street's centre line itself runs inside a house, that piece of street is driven out of sight,
//    like a tunnel (a gateway into a courtyard, a street under a building).
// HOUSES=0: as before.
// The old city's lanes, mapped LANE_W or narrower (Via Bagnera, Via Ciovassino, Via Cornaggia, Via Medici): no
// pavement, the roadway runs to the walls, and 0.4 m off each wall left Via Bagnera 1.2 m where its houses stand 2 m
// apart. Within such a lane's own roadway the houses cut with LANE_MARGIN; everywhere else, and wherever a wider
// street's roadway meets it, with HOUSE_MARGIN. LANE_MARGIN=40: as before.
const GROUND_CLEAR = 4.5; // m: a building whose underside is lower stands on the ground (src/city/placement.ts)
const HOUSE_MARGIN = 40, BRIDGE_MARGIN = 50; // cm
const LANE_W = 41, LANE_MARGIN = Number(process.env.LANE_MARGIN ?? 10); // dm, cm
const houseLog = { bridgeCut: 0, bridgePieces: 0, lowered: [], cut: [], lowDeck: 0, passages: 0, asphaltBefore: 0, asphaltAfter: 0 };
const DECK_DEPTH_M = 1.0; // the deck's depth under its top (src/city/decks.ts DECK_DEPTH)
// m: below DECK_MOUTH a deck is its street's ground (src/city/decks.ts); a car needs CAR_CLEAR under a deck's underside
const DECK_MOUTH = 0.6, CAR_CLEAR = 3.5;
let asphaltPaths = roadwayPaths, passagePaths = [];
const carvedPaths = new Clipper.Paths();
/** per road: how much narrower its roadway is drawn than before the streets were redrawn (dm; graph.narrowed), null: not redrawn */
let roadNarrowed = null;
if (process.env.HOUSES !== '0') {
  const toP = (r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }));
  const fromP = (p) => p.map((q) => [Math.round(q.X / CM), Math.round(q.Y / CM)]);
  const ground = (b) => b.mh < GROUND_CLEAR && !b.canopy;
  const boxP = (ps) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of ps) for (const q of p) { if (q.X < a) a = q.X; if (q.X > c) c = q.X; if (q.Y < b) b = q.Y; if (q.Y > d) d = q.Y; } return [a, b, c, d]; };
  const meet = (p, q) => !(p[2] < q[0] || q[2] < p[0] || p[3] < q[1] || q[3] < p[1]);
  const areaP = (ps) => ps.reduce((t, r) => t + Clipper.Clipper.Area(r), 0) / 1e4;
  // (outer rings counter-clockwise to Clipper, courtyards clockwise, as offsets and fills expect)
  const rings = (b) => [toP(b.outer), ...b.holes.map(toP)].map((r, i) => (Clipper.Clipper.Orientation(r) === (i === 0) ? r : r.slice().reverse()));
  const polysOf = (tree) => {
    const out = [];
    const walk = (node) => { for (const ch of node.Childs()) if (!ch.IsHole()) { out.push({ outer: fromP(ch.Contour()), holes: ch.Childs().map((h) => fromP(h.Contour())) }); for (const h of ch.Childs()) walk(h); } };
    walk(tree);
    return out.map((p) => ({ outer: clean(p.outer), holes: p.holes.map(clean).filter(Boolean) })).filter((p) => p.outer);
  };
  // 1) the houses standing where a deck passes give way to it
  const deck = [];
  for (const [, w, f, , ids] of roads) if (f & 2048) deck.push(...offsetPaths([ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }))], (Math.max(w / 10, 4.4) / 2) * 100 + BRIDGE_MARGIN, false));
  const decks = unionPaths(deck), deckBox = decks.map((d) => boxP([d]));
  // (a house cut in two keeps its place in the list, so every other house keeps its own and the looks seeded by it;
  // the further pieces go at the end)
  const extra = [];
  // (the deck's height near a point: its nearest deck node's)
  const deckNodes = [];
  for (const [, , f, , ids] of roads) if (f & 2048) for (const id of ids) deckNodes.push(id);
  // (the deck's lowest height over a box: its nodes within 12 m of it)
  const deckOver = (bb) => { let h = Infinity; for (const id of deckNodes) { const x = gNodes[id * 2] * CM, y = gNodes[id * 2 + 1] * CM; if (x > bb[0] - 1200 && x < bb[2] + 1200 && y > bb[1] - 1200 && y < bb[3] + 1200) h = Math.min(h, lift.get(id) ?? 0); } return h === Infinity ? 0 : h; };
  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    if (!ground(b)) continue;
    const rs = rings(b), bb = boxP(rs);
    const hit = decks.filter((_, j) => meet(bb, deckBox[j]));
    if (!hit.length) continue;
    // a house lower than the deck's underside over it stands under the deck: kept whole; one whose height is a guess
    // (no height in OSM) is lowered to stand under it, as the deck says it must (Porta Garibaldi's hall 251066029,
    // under the Cavalcavia Bussa); one whose height is known and reaches the deck gives way to it
    const under = deckOver(bb) - DECK_DEPTH_M - 0.4;
    if (b.h <= under) continue;
    if (b.est && under >= 3) { houseLog.lowered.push(`${b.id} ${b.kind} ${b.h} m -> ${under.toFixed(1)} m`); b.h = Math.round(under * 10) / 10; continue; }
    const c = new Clipper.Clipper();
    c.AddPaths(rs, Clipper.PolyType.ptSubject, true);
    c.AddPaths(hit, Clipper.PolyType.ptClip, true);
    const tree = new Clipper.PolyTree();
    c.Execute(Clipper.ClipType.ctDifference, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const rest = polysOf(tree).filter((p) => Math.abs(area2(p.outer)) / 200 > 2);
    const after = rest.reduce((t, p) => t + Math.abs(area2(p.outer)) / 200 - p.holes.reduce((u, h) => u + Math.abs(area2(h)) / 200, 0), 0);
    if (after > areaP(rs) - 0.5) continue;
    houseLog.bridgeCut++; houseLog.bridgePieces += rest.length; houseLog.cut.push(`${b.id} ${b.kind} ${b.h} m${b.est ? ' (guessed)' : ''}`);
    const pieces = rest.map((p) => ({ ...b, outer: orient(p.outer, true), holes: p.holes.map((h) => orient(h, false)) }));
    if (pieces.length) { buildings[i] = pieces[0]; extra.push(...pieces.slice(1)); } else buildings.splice(i, 1);
  }
  buildings.push(...extra);
  // ---------- the houses open over the passages ----------
  // (see "passages") A passage's street is laid with the roadway here, as its own way's width (a tunnel's surface was
  // kept apart, out of sight; the roadway's union and kerbs elsewhere are left as they were). A house a passage runs
  // through is opened over it: the city draws its walls with the passage's mouths cut out of them up to its first
  // storey, and the passage's own walls and ceiling inside (`openings`, written with the houses;
  // src/city/buildingsNext.ts), and the house keeps its footprint, its roof and its look. For the roadway it stands here
  // as if the passage were cut out of it (its corridor: the street's width, HOUSE_MARGIN either side, PASSAGE_END past
  // its ends), so the cut below leaves the passage its street and the passage rule takes it for no street run into a
  // house; it is whole again before it is written. A house too low for a storey over the passage (under PASSAGE_LOW:
  // one storey, a shed) is cut open instead; a canopy needs neither.
  const PASSAGE_LOW = 7, PASSAGE_END = 150; // m, cm
  // (m: the room beside a car's half width the band its cars drive in keeps; cm: a passage's own wall's thickness along
  // a wall of the house that stands)
  const PASSAGE_LANE = 0.8, PASSAGE_WALL = 20;
  if (PASSAGES && passageRoad.some(Boolean)) {
    const passageBufs = [];
    roads.forEach(([, w, f, , ids], i) => {
      if (passageRoad[i] === 3) { roads[i][2] = f | 128; return; }
      if (!passageRoad[i]) return;
      roads[i][2] = f | 32;
      const key = Math.round(Math.max(w / 10, 4.4) * 2) / 2;
      const buf = offsetPaths([ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }))], (key / 2) * 100, false);
      roadwayPaths.push(...buf); passageBufs.push(buf);
    });
    // (a gap under 1.2 m left between a passage's street and the roadway beside it is closed: a kerb drawn along it
    // stood in the carriageway. The Centrale's three lanes on Piazza Luigi di Savoia, two of them under its canopies,
    // lay 0.3 to 0.45 m apart, a kerb down each gap)
    {
      const GAP = 60, M = 300; // cm: half the widest gap closed; the room round a passage it is looked for in
      const boxes = roadwayPaths.map((p) => boxP([p])), fill = [];
      const op = (a, b, type) => { const c = new Clipper.Clipper(); c.AddPaths(a, Clipper.PolyType.ptSubject, true); c.AddPaths(b, Clipper.PolyType.ptClip, true); const o = new Clipper.Paths(); c.Execute(type, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return o; };
      for (const buf of passageBufs) {
        const [x0, y0, x1, y1] = boxP(buf), box = [x0 - M, y0 - M, x1 + M, y1 + M];
        const near = op(roadwayPaths.filter((p, k) => meet(boxes[k], box)), [[{ X: box[0], Y: box[1] }, { X: box[2], Y: box[1] }, { X: box[2], Y: box[3] }, { X: box[0], Y: box[3] }]], Clipper.ClipType.ctIntersection);
        const gap = op(offsetPaths(offsetPaths(near, GAP, true), -GAP, true), near, Clipper.ClipType.ctDifference);
        // (a gap between two carriageways: roadway round three quarters of it or more; not the round of a corner where
        // the passage's street meets a kerb, which the closing fills too)
        for (const p of op(gap, offsetPaths(buf, 2 * GAP, true), Clipper.ClipType.ctIntersection)) {
          if (Clipper.Clipper.Area(p) < 100) continue;
          const ring = op(offsetPaths([p], 15, true), [p], Clipper.ClipType.ctDifference);
          if (areaP(op(ring, near, Clipper.ClipType.ctIntersection)) >= 0.75 * areaP(ring)) fill.push(p);
        }
      }
      if (fill.length) { roadwayPaths.push(...fill); console.log(`  gaps beside the passages closed: ${fill.length}, ${areaP(unionPaths(fill)).toFixed(1)} m2`); }
    }
    // each passage's corridor, by the houses its centre line runs through
    const byHouse = new Map();
    const hits = [];
    for (const b of buildings) if (ground(b)) hits.push({ b, bb: bboxOf(b.outer) });
    roads.forEach((r, i) => {
      if (!passageRoad[i] || passageRoad[i] === 3) return;
      const ids = r[4], hw = (Math.max(r[1] / 10, 4.4) / 2) * 100 + HOUSE_MARGIN;
      const P = ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }));
      const out = (a, b) => { const l = Math.hypot(a.X - b.X, a.Y - b.Y) || 1; return { X: Math.round(a.X + ((a.X - b.X) / l) * (hw + PASSAGE_END)), Y: Math.round(a.Y + ((a.Y - b.Y) / l) * (hw + PASSAGE_END)) }; };
      const line = [out(P[0], P[1]), ...P, out(P[P.length - 1], P[P.length - 2])];
      const co = new Clipper.ClipperOffset(2, 20), corridor = new Clipper.Paths();
      co.AddPath(line, Clipper.JoinType.jtRound, Clipper.EndType.etOpenButt);
      co.Execute(corridor, hw);
      const t = ways.get(roadWay[i])?.tags ?? {}, clear = num(t.maxheight) > 0 ? num(t.maxheight) : 0;
      const bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (const q of P) { bb[0] = Math.min(bb[0], q.X / CM); bb[1] = Math.min(bb[1], q.Y / CM); bb[2] = Math.max(bb[2], q.X / CM); bb[3] = Math.max(bb[3], q.Y / CM); }
      for (const { b, bb: hb } of hits) {
        if (hb[0] > bb[2] || hb[2] < bb[0] || hb[1] > bb[3] || hb[3] < bb[1]) continue;
        // (only a house the centre line itself runs through, half a metre or more)
        let run = 0;
        for (let k = 0; k + 1 < ids.length; k++) {
          const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], bx = gNodes[ids[k + 1] * 2], by = gNodes[ids[k + 1] * 2 + 1];
          const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 2.5));
          for (let q = 0; q < n; q++) { const s = (q + 0.5) / n, p = [ax + (bx - ax) * s, ay + (by - ay) * s]; if (inside(p, b.outer) && !b.holes.some((h) => inside(p, h))) run += L / n; }
        }
        if (run < 5) continue;
        let e = byHouse.get(b);
        if (!e) byHouse.set(b, (e = { corridors: [], clear: 0, ways: [], lines: [] }));
        e.corridors.push(...corridor); e.clear = Math.max(e.clear, clear); e.ways.push(roadWay[i]);
        // (the band its cars drive in: the lane's offset, the network's, src/sim/route.ts laneOffset, half a car and PASSAGE_LANE)
        const lw = r[1] / 10, two = !(r[2] & 3), off = !two ? 0 : lw >= 5.5 ? Math.max(0, Math.min(lw / 4, lw / 2 - 1.6, 3.2)) : Math.max(0, Math.min(0.95, lw / 2 - 1.3));
        // (and its street as laid with the roadway above)
        const key = Math.round(Math.max(lw, 4.4) * 2) / 2;
        e.lines.push({ P, band: (off + 0.9 + PASSAGE_LANE) * 100, half: (key / 2) * 100 });
      }
    });
    const clip = (subject, clipBy, type) => {
      const c = new Clipper.Clipper();
      c.AddPaths(subject, Clipper.PolyType.ptSubject, true);
      c.AddPaths(clipBy, Clipper.PolyType.ptClip, true);
      const tree = new Clipper.PolyTree();
      c.Execute(type, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
      return polysOf(tree).filter((p) => Math.abs(area2(p.outer)) / 200 > 1);
    };
    const opened = { open: [], cut: [], stand: [] };
    for (const [b, e] of byHouse) {
      const rs = rings(b), corridor = unionPaths(e.corridors);
      let mouth = clip(rs, corridor, Clipper.ClipType.ctIntersection), standing = [];
      if (!mouth.length) continue;
      // a wall of the house that runs along its passage, outside the band its cars drive in, stands to the ground: the
      // passage keeps PASSAGE_WALL clear of it, its own wall there, and the house is carried on it (Via Anselmo Ronchetti,
      // the house over its lane, which enters and leaves by the house's ends). Under one the lane runs under, it is opened
      const along = [];
      for (const ring of rs) for (let k = 0; k < ring.length; k++) {
        const a = ring[k], c = ring[(k + 1) % ring.length], L = Math.hypot(c.X - a.X, c.Y - a.Y);
        if (L < 100) continue;
        let near = Infinity, par = 0;
        for (const { P, band } of e.lines) for (let q = 0; q + 1 < P.length; q++) {
          const u = P[q], v = P[q + 1], lv = Math.hypot(v.X - u.X, v.Y - u.Y) || 1;
          const cos = Math.abs(((c.X - a.X) * (v.X - u.X) + (c.Y - a.Y) * (v.Y - u.Y)) / (L * lv));
          // (the least distance between the wall and the centre line, less the band: the wall clear of the cars if > 0)
          const d = Math.min(...[[a, u, v], [c, u, v], [u, a, c], [v, a, c]].map(([p, s, t]) => { const dx = t.X - s.X, dy = t.Y - s.Y, w = Math.max(0, Math.min(1, ((p.X - s.X) * dx + (p.Y - s.Y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(s.X + dx * w - p.X, s.Y + dy * w - p.Y); })) - band;
          if (d < near) { near = d; par = cos; }
        }
        if (par > 0.87 && near > 0) along.push([a, c]);
      }
      if (along.length && b.h >= PASSAGE_LOW) {
        const co = new Clipper.ClipperOffset(2, 20), strip = new Clipper.Paths();
        co.AddPaths(along, Clipper.JoinType.jtSquare, Clipper.EndType.etOpenSquare);
        co.Execute(strip, PASSAGE_WALL);
        const kept = clip(mouth.map((p) => [toP(p.outer)]).flat(), strip, Clipper.ClipType.ctDifference);
        const areaOf = (ps) => ps.reduce((t, q) => t + Math.abs(area2(q.outer)) / 200, 0);
        if (kept.length && areaOf(kept) < areaOf(mouth) - 0.5) {
          opened.stand.push(`${b.id} ${b.h} m (${(areaOf(mouth) - areaOf(kept)).toFixed(1)} m2)`); mouth = kept;
          // (and for the roadway, the house stands there too: its street stops at the wall. What of the passage's street
          // lies past the wall, outside the house, is no carriageway either, but pavement: Via Anselmo Ronchetti is tagged
          // 8.4 m wide, 2.2 m of it past the wall, and that strip of road ran beside the passage with a kerb between)
          const past = [];
          for (const [a, c] of along) {
            const L = Math.hypot(c.X - a.X, c.Y - a.Y), mx = (a.X + c.X) / 2, my = (a.Y + c.Y) / 2;
            let nx = -(c.Y - a.Y) / L, ny = (c.X - a.X) / L, best = Infinity, side = 0, R = 0;
            for (const { P, half } of e.lines) {
              R = Math.max(R, 2 * half + 200);
              for (let q = 0; q + 1 < P.length; q++) {
                const u = P[q], v = P[q + 1], dx = v.X - u.X, dy = v.Y - u.Y, w = Math.max(0, Math.min(1, ((mx - u.X) * dx + (my - u.Y) * dy) / (dx * dx + dy * dy || 1)));
                const px = u.X + dx * w, py = u.Y + dy * w, d = Math.hypot(mx - px, my - py);
                if (d < best) { best = d; side = nx * (mx - px) + ny * (my - py); }
              }
            }
            if (side < 0) { nx = -nx; ny = -ny; }
            past.push([a, c, { X: Math.round(c.X + nx * R), Y: Math.round(c.Y + ny * R) }, { X: Math.round(a.X + nx * R), Y: Math.round(a.Y + ny * R) }]);
          }
          const lanes = unionPaths(e.lines.flatMap(({ P, half }) => offsetPaths([P], half, false)));
          const beyond = clip(clip(past, lanes, Clipper.ClipType.ctIntersection).map((p) => toP(p.outer)), rs, Clipper.ClipType.ctDifference);
          standing = [...clip(rs, strip, Clipper.ClipType.ctIntersection), ...beyond];
          opened.stand[opened.stand.length - 1] += beyond.length ? `, ${areaOf(beyond).toFixed(1)} m2 of its street past the wall paved` : '';
        }
      }
      const rest = clip(rs, corridor, Clipper.ClipType.ctDifference).filter((p) => Math.abs(area2(p.outer)) / 200 > 2);
      rest.sort((p, q) => Math.abs(area2(q.outer)) - Math.abs(area2(p.outer)));
      const pieces = rest.map((p) => ({ outer: orient(p.outer, true), holes: p.holes.map((h) => orient(h, false)) }));
      if (b.h < PASSAGE_LOW) {
        // cut open: the largest piece keeps the house's place in the list, the others go at the end
        opened.cut.push(`${b.id} ${b.h} m (ways ${e.ways.join(' ')}): ${pieces.length} pieces`);
        // (one the corridor takes whole stands over the street as a roof on posts)
        if (!pieces.length) { b.canopy = true; continue; }
        Object.assign(b, pieces[0]);
        buildings.push(...pieces.slice(1).map((p) => ({ ...b, ...p })));
        continue;
      }
      opened.open.push(`${b.id} ${b.h} m (ways ${e.ways.join(' ')})${e.clear ? `, ${e.clear} m tagged` : ''}`);
      passageOpen.push({ b, rings: mouth.map((p) => p.outer), clear: e.clear });
      b.passageWhole = { outer: b.outer, holes: b.holes, mh: b.mh };
      const temp = (p) => ({ ...b, outer: orient(p.outer, true), holes: p.holes.map((h) => orient(h, false)), passageWhole: undefined, passagePiece: true });
      buildings.push(...standing.map(temp));
      if (!pieces.length) { b.mh = GROUND_CLEAR; continue; }
      Object.assign(b, pieces[0]);
      buildings.push(...pieces.slice(1).map((p) => ({ ...b, ...p, passageWhole: undefined, passagePiece: true })));
    }
    houseLog.passagesOpened = opened.open.length; houseLog.passagesCut = opened.cut.length;
    for (const l of opened.open) console.log('  opened over a passage:', l);
    for (const l of opened.cut) console.log('  cut open by a passage:', l);
    if (opened.stand.length) console.log('  walls along a passage kept standing:', opened.stand.join(', '));
  }
  // 2) the houses standing on the ground cut the roadway, grown by the margin
  const own = [];
  for (const b of buildings) if (ground(b)) own.push(...rings(b));
  const houses = unionPaths(own);
  const grown = offsetPaths(houses, HOUSE_MARGIN, true);
  // (what cuts the roadway: the grown houses, but within a narrow lane's roadway the houses grown by LANE_MARGIN; the
  // passages below keep to `grown`)
  let cut = grown;
  if (LANE_MARGIN !== HOUSE_MARGIN) {
    const lane = [];
    // (square ends at the lane's end nodes: the cross street beyond keeps HOUSE_MARGIN)
    for (const [i, [, w, f, , ids]] of roads.entries()) {
      if ((roadMeta[i].w0 ?? w) > LANE_W || f & (32 | 2048)) continue;
      const co = new Clipper.ClipperOffset(2, 20), o = new Clipper.Paths();
      co.AddPath(ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM })), Clipper.JoinType.jtRound, Clipper.EndType.etOpenButt);
      co.Execute(o, (Math.max(w / 10, 4.4) / 2) * 100);
      lane.push(...o);
    }
    if (lane.length) {
      const c = new Clipper.Clipper();
      c.AddPaths(grown, Clipper.PolyType.ptSubject, true);
      c.AddPaths(unionPaths(lane), Clipper.PolyType.ptClip, true);
      const out = new Clipper.Paths();
      c.Execute(Clipper.ClipType.ctDifference, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
      cut = unionPaths([...out, ...offsetPaths(houses, LANE_MARGIN, true)]);
      houseLog.lanes = lane.length; houseLog.laneArea = Math.round(areaP(unionPaths(lane)));
    }
  }
  // ... and so does a deck where it is too low for a car to pass under it, above its foot: its embankment or its low
  // span stands there (Via Maurizio Quadrio runs beside the Cavalcavia Bussa's west ramp, their centre lines 4 m apart:
  // its kerbside cars stood in the embankment). Where the deck meets the street at grade it is the street's ground.
  const lowDeck = [];
  for (const [, w, f, , ids] of roads) {
    if (!(f & 2048)) continue;
    const hw = (Math.max(w / 10, 4.4) / 2) * 100 + HOUSE_MARGIN;
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2] * CM, ay = gNodes[ids[k] * 2 + 1] * CM, bx = gNodes[ids[k + 1] * 2] * CM, by = gNodes[ids[k + 1] * 2 + 1] * CM;
      const ha = lift.get(ids[k]) ?? 0, hb = lift.get(ids[k + 1]) ?? 0, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 100));
      let run = null;
      for (let q = 0; q <= n; q++) {
        const t = q / n, h = ha + (hb - ha) * t, P = { X: Math.round(ax + (bx - ax) * t), Y: Math.round(ay + (by - ay) * t) };
        if (h >= DECK_MOUTH && h < CAR_CLEAR + DECK_DEPTH_M) (run ??= []).push(P);
        else if (run) { if (run.length > 1) lowDeck.push(...offsetPaths([run], hw, false)); run = null; }
      }
      if (run && run.length > 1) lowDeck.push(...offsetPaths([run], hw, false));
    }
  }
  if (lowDeck.length) { const low = unionPaths(lowDeck); grown.push(...low); if (cut !== grown) cut.push(...low); houseLog.lowDeck = Math.round(areaP(low)); }
  // ... and leave each street its pavement: within a street's roadway and the rounded corners beside it (1.5 m), square
  // at its ends, the houses cut it back by the street's pavement (`side`, the width rule's for its street: a fifth of
  // the room between its facades, 1 to 4 m; a street never measured, a quarter of its width), so where the roadway ran
  // to its facades (a way drawn off its street's middle, as a viale's carriageways are; a width the rule kept from the
  // street's class; a facade nearer than the street's usual) a pavement lies between. Never where the cars drive: the
  // band the street's lanes need and its junctions (`core`), where HOUSE_MARGIN holds and the pavement narrows; never in
  // the old city's lanes (LANE_W) nor in a street OSM gives no pavement either side. The cut is opened by PAVE_ROUND,
  // so its corners round and its slivers go. PAVE=0: as before.
  const PAVE_ROUND = 50; // cm
  if (PAVE_ON) {
    const pts = (ids) => ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }));
    const butt = (ids, d) => { const co = new Clipper.ClipperOffset(2, 20), o = new Clipper.Paths(); co.AddPath(pts(ids), Clipper.JoinType.jtRound, Clipper.EndType.etOpenButt); co.Execute(o, d); return o; };
    // (the carriageway a street's lanes need: its lane lines where the simulation draws them, both ways or kept right
    // (src/sim/route.ts laneOffset), and a car's half width and LANE_ROOM beyond; at a junction, the turns a car makes
    // there, each the arcs its lane line may take round the corner, as the routes fit them (tangent to the two lanes,
    // 6.5 m turning right and 10 m left at the widest), with TURN_ROOM either side, so the pavement runs to the corner
    // and its kerb rounds it outside the turn; and the tram tracks, a tram's width and 0.5 m)
    // (the room beside the body: how far the cars run off their lines, the reference driver's and the app's network
    // on the sampled trips (simworld-drive.ts, |lateral|): on a straight, 1 in 1,000 moving steps goes 1.1-1.2 m off,
    // and 0.1 m more; in a turn the furthest, 2.0 m for the network, and 0.1 m more: 1 in 1,000 (1.55-1.65 m) left
    // the network's car on the kerb coming out of the right turn into Via San Luca)
    const LANE_ROOM = Number(process.env.LANE_ROOM ?? 1.3), TURN_ROOM = Number(process.env.TURN_ROOM ?? 2.1); // m
    const laneOff = (w) => (w >= 5.5 ? Math.max(0, Math.min(w / 4, w / 2 - 1.6, 3.2)) : Math.max(0, Math.min(0.95, w / 2 - 1.3)));
    const core = [], zones = new Map(), ways = new Map();
    // (where the simulation draws a piece's car lane, as an offset right of the line (m): a two-way street's right of
    // its line, laneOffset; a one-way street's on its line, but kept right like half a two-way street on a divided
    // road's carriageway (a one-way way of a name with another of its name running the other way 1.5 to 16 m off,
    // Streets.findTwins) and on the carriageways at a fork 7 m wide or more (Streets.markForks); and on a street with
    // tram tracks along it, up to 2.2 m beyond the track's centre, as Streets.markTramLanes moves a lane off the
    // oncoming trams' track, and 1.1 m off the roadway's edge at the most)
    const laneAt = new Map(), rightAt = new Set(), tramAt = new Map();
    {
      const P = (v) => [gNodes[v * 2] / 10, gNodes[v * 2 + 1] / 10];
      const segs1 = []; // one-way pieces in the way cars take them: a, b, road
      roads.forEach(([, , f, , ids], i) => { if (!(f & 3) || f & (32 | 2048)) return; for (let k = 0; k + 1 < ids.length; k++) segs1.push(f & 2 ? [ids[k + 1], ids[k], i] : [ids[k], ids[k + 1], i]); });
      const grid1 = new Map(), at = (x, y) => (Math.floor(x / 20) + 5000) * 10000 + Math.floor(y / 20) + 5000;
      segs1.forEach(([a, b], e) => { const [ax, ay] = P(a), [bx, by] = P(b), l = Math.hypot(bx - ax, by - ay); for (let d = 0; d <= l; d += 8) { const t = l ? d / l : 0, k = at(ax + (bx - ax) * t, ay + (by - ay) * t); let g = grid1.get(k); if (!g) grid1.set(k, (g = [])); if (g[g.length - 1] !== e) g.push(e); } });
      const kept = (a, b, r) => { rightAt.add(`${a}>${b}`); laneAt.set(`${a}>${b}`, Math.max(laneAt.get(`${a}>${b}`) ?? 0, laneOff(roads[r][1] / 10))); };
      // divided roads' carriageways
      segs1.forEach(([a, b, r], e) => {
        if (roads[r][3] < 0) return;
        const [ax, ay] = P(a), [bx, by] = P(b), ux = bx - ax, uy = by - ay, l = Math.hypot(ux, uy);
        if (l < 1) return;
        const mx = (ax + bx) / 2, my = (ay + by) / 2, cx = Math.floor(mx / 20), cy = Math.floor(my / 20);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) for (const f of grid1.get((gx + 5000) * 10000 + gy + 5000) ?? []) {
          const [c, d, q] = segs1[f];
          if (f === e || roads[q][3] !== roads[r][3]) continue;
          const [px, py] = P(c), [qx, qy] = P(d), vx = qx - px, vy = qy - py, m = Math.hypot(vx, vy);
          if (m < 1 || (ux * vx + uy * vy) / (l * m) > -0.8) continue;
          const t = Math.max(0, Math.min(1, ((mx - px) * vx + (my - py) * vy) / (m * m))), dist = Math.hypot(px + vx * t - mx, py + vy * t - my);
          if (dist > 1.5 && dist < 16) kept(a, b, r);
        }
      });
      // forks: a node with one two-way street and one-way carriageways 7 m wide or more out and in, leaving on its far
      // side close together
      const at1 = new Map();
      roads.forEach(([, w, f, , ids], i) => { if (f & 8) return; for (let k = 0; k < ids.length; k++) for (const j of [k - 1, k + 1]) { if (j < 0 || j >= ids.length) continue; if (!at1.has(ids[k])) at1.set(ids[k], []); at1.get(ids[k]).push({ nb: ids[j], i, two: !(f & 3), out: !(f & 3) || (j > k ? !(f & 2) : !(f & 1)), wide: w >= 70 }); } });
      const unit = (v, n) => { const [ax, ay] = P(v), [bx, by] = P(n), l = Math.hypot(bx - ax, by - ay) || 1; return [(bx - ax) / l, (by - ay) / l]; };
      for (const [v, list] of at1) {
        const two = list.filter((x) => x.two), outs = list.filter((x) => !x.two && x.wide && x.out), ins = list.filter((x) => !x.two && x.wide && !x.out);
        if (two.length !== 1 || !outs.length || !ins.length) continue;
        const [tx, ty] = unit(v, two[0].nb);
        for (const o of outs) for (const n of ins) {
          if (o.nb === n.nb) continue;
          const [ox, oy] = unit(v, o.nb), [ix, iy] = unit(v, n.nb);
          if (ox * tx + oy * ty > -0.5 || ix * tx + iy * ty > -0.5 || ox * ix + oy * iy < 0.34) continue;
          kept(v, o.nb, o.i); kept(n.nb, v, n.i);
        }
      }
      // tram tracks by a lane (Streets.markTramLanes): on two of a piece's quarter points, a track along it within 2.2 m
      // of where the lane usually runs; the lane may then run 2.2 m to either side of the track, to 1.1 m off the
      // roadway's edge. Taken each way a car may go, the track's offset signed right of travel
      const tramGrid1 = new Map(), at10 = (x, y) => (Math.floor(x / 10) + 5000) * 10000 + Math.floor(y / 10) + 5000;
      trams.forEach((l, li) => { for (let k = 0; k + 3 < l.length; k += 2) { const kk = at10((l[k] + l[k + 2]) / 20, (l[k + 1] + l[k + 3]) / 20); let g = tramGrid1.get(kk); if (!g) tramGrid1.set(kk, (g = [])); g.push(li, k); } });
      roads.forEach(([, w, f, , ids]) => {
        if (f & (32 | 2048)) return;
        const room = w / 20 - 1.1;
        for (let k = 0; k + 1 < ids.length; k++) for (const [a, b] of [[ids[k], ids[k + 1]], [ids[k + 1], ids[k]]]) {
          if (f & 3 && (b === ids[k + 1]) === !!(f & 2)) continue; // (not against a one-way)
          const [ax, ay] = P(a), [bx, by] = P(b), ux = bx - ax, uy = by - ay, l = Math.hypot(ux, uy);
          if (l < 4) continue;
          const nx = -uy / l, ny = ux / l; // right of travel
          const base = !(f & 3) || rightAt.has(`${a}>${b}`) ? laneOff(w / 10) : 0;
          let hits = 0, sum = 0;
          for (const t of [0.25, 0.5, 0.75]) {
            const x = ax + ux * t, y = ay + uy * t, gx0 = Math.floor(x / 10), gy0 = Math.floor(y / 10);
            const found = [];
            for (let gx = gx0 - 1; gx <= gx0 + 1; gx++) for (let gy = gy0 - 1; gy <= gy0 + 1; gy++) {
              const g = tramGrid1.get((gx + 5000) * 10000 + gy + 5000) ?? [];
              for (let n = 0; n < g.length; n += 2) {
                const tl = trams[g[n]], q = g[n + 1], px = tl[q] / 10, py = tl[q + 1] / 10, vx = tl[q + 2] / 10 - px, vy = tl[q + 3] / 10 - py, m = Math.hypot(vx, vy);
                if (m < 0.5 || Math.abs((ux * vx + uy * vy) / (l * m)) < 0.9) continue;
                const tt = Math.max(0, Math.min(1, ((x - px) * vx + (y - py) * vy) / (m * m)));
                const s2 = (px + vx * tt - x) * nx + (py + vy * tt - y) * ny;
                if (Math.abs(s2) < w / 20 + 0.5) found.push(s2);
              }
            }
            // (a double track keeps right, as Trams.keepRight reads it: of two tracks within 6 m of each other, the
            // oncoming trams run on the left one; a single track may carry them either way)
            found.sort((p, q) => p - q);
            const onc = found.filter((t, j) => !found.some((u, k) => k !== j && u < t - 0.5 && t - u < 6));
            let best = 2.2, lat = 0;
            for (const t of onc) if (Math.abs(t - base) < best) { best = Math.abs(t - base); lat = t; }
            if (best < 2.2) { hits++; sum += lat; }
          }
          if (hits < 2) continue;
          const track = sum / hits, offs = [track + 2.2, track - 2.2].map((o) => Math.max(-room, Math.min(room, o)));
          const key = `${a}>${b}`;
          laneAt.set(key, Math.max(laneAt.get(key) ?? 0, base, ...offs.map(Math.abs)));
          tramAt.set(key, offs.map((o) => Math.round(o * 10)));
        }
      });
    }
    // (the lane line's offset on a piece taken from a toward b, dm: as far right as the simulation may draw it, for the
    // band; and every offset it may take there, for the turns: its usual one, and on a street with tram tracks moved off
    // the track to either side)
    // (and a one-way street 9 m or wider with a bus lane on one side: the car keeps off it, the lane moved up to 1.6 m
    // from the line, right of it with the bus lane on its left, left with it on its right: src/sim/route.ts)
    const busOff = (w, f, a, b) => {
      const bus = (f & 512 ? 1 : 0) | (f & 1024 ? 2 : 0);
      if (!(f & 3) || rightAt.has(`${a}>${b}`) || w < 90 || (bus !== 1 && bus !== 2)) return 0;
      const sh = Math.min(1.6, w / 20 - 3.3);
      return bus === 2 ? sh : -sh;
    };
    const offOn = (w, f, a, b) => Math.max(!(f & 3) ? laneOff(w / 10) : 0, Math.abs(busOff(w, f, a, b)), laneAt.get(`${a}>${b}`) ?? 0) * 10;
    const offsOn = (w, f, a, b) => { const base = !(f & 3) || rightAt.has(`${a}>${b}`) ? laneOff(w / 10) * 10 : busOff(w, f, a, b) * 10; return [base, ...(tramAt.get(`${a}>${b}`) ?? [])]; };
    // (each node's ways out: toward which neighbour, whether a car may leave or arrive by it, and the lane line's
    // offset leaving and arriving)
    roads.forEach(([, w, f, , ids]) => {
      if (f & (32 | 2048)) return;
      for (let k = 0; k < ids.length; k++) for (const j of [k - 1, k + 1]) {
        if (j < 0 || j >= ids.length) continue;
        const ahead = j > k, leave = ahead ? !(f & 2) : !(f & 1), arrive = ahead ? !(f & 1) : !(f & 2);
        if (!ways.has(ids[k])) ways.set(ids[k], []);
        ways.get(ids[k]).push({ nb: ids[j], offsOut: offsOn(w, f, ids[k], ids[j]), offsIn: offsOn(w, f, ids[j], ids[k]), leave, arrive });
      }
    });
    // (a turn's arc is fitted from the widest the corner allows down, so its widest, at the junction radius, and the
    // fan between it and the corner of the two lane lines hold every arc a route may take there)
    const turns = [], fans = [], probeTags = [];
    for (const [v, list] of ways) {
      // (a junction, or a way bending a third of a right angle or more: the routes fit an arc there too)
      if (list.length < 2) continue;
      const vx = gNodes[v * 2], vy = gNodes[v * 2 + 1];
      for (const p of list) if (p.arrive) for (const q of list) {
        if (q === p || !q.leave || q.nb === p.nb) continue;
        let dix = vx - gNodes[p.nb * 2], diy = vy - gNodes[p.nb * 2 + 1], dox = gNodes[q.nb * 2] - vx, doy = gNodes[q.nb * 2 + 1] - vy;
        const li = Math.hypot(dix, diy), lo = Math.hypot(dox, doy);
        if (li < 1 || lo < 1) continue;
        dix /= li; diy /= li; dox /= lo; doy /= lo;
        const phi = Math.acos(Math.max(-1, Math.min(1, dix * dox + diy * doy)));
        if (phi < (list.length < 3 ? 0.5 : 0.15) || phi > 2.7) continue;
        const cr = dix * doy - diy * dox, side = cr > 0 ? 1 : -1;
        const tan = Math.tan(phi / 2), R = side > 0 ? 65 : 100, T = R * tan;
        for (const oi of p.offsIn) for (const oo of q.offsOut) {
          // (the two lane lines, right of travel, and where they meet)
          const ix = vx - diy * oi, iy = vy + dix * oi, ox = vx - doy * oo, oy = vy + dox * oo;
          const t = ((ox - ix) * doy - (oy - iy) * dox) / cr, cx = ix + dix * t, cy = iy + diy * t;
          const sx = cx - dix * T, sy = cy - diy * T, ex = cx + dox * T, ey = cy + doy * T;
          const ccx = sx - diy * R * side, ccy = sy + dix * R * side, a0 = Math.atan2(sy - ccy, sx - ccx);
          const arc = [];
          for (let n = 0; n <= 8; n++) { const a = a0 + (phi * side * n) / 8; arc.push({ X: Math.round((ccx + Math.cos(a) * R) * CM), Y: Math.round((ccy + Math.sin(a) * R) * CM) }); }
          turns.push([{ X: Math.round((sx - dix * 20) * CM), Y: Math.round((sy - diy * 20) * CM) }, ...arc, { X: Math.round((ex + dox * 20) * CM), Y: Math.round((ey + doy * 20) * CM) }]);
          probeTags.push(`turn at ${v}: from ${p.nb} to ${q.nb}, lanes ${(oi / 10).toFixed(1)} / ${(oo / 10).toFixed(1)} m`);
          // (wound the way Clipper takes for an outer ring, or its offset would shrink it as a hole)
          const fan = [...arc, { X: Math.round(cx * CM), Y: Math.round(cy * CM) }];
          fans.push(Clipper.Clipper.Orientation(fan) ? fan : fan.reverse());
        }
      }
    }
    core.push(...offsetPaths(turns, (0.925 + TURN_ROOM) * 100, false), ...offsetPaths(fans, (0.925 + TURN_ROOM) * 100, true));
    houseLog.turns = turns.length;
    // (the kerb, KERB_LINES: a straight line each side of a way, parallel to its lanes, not the facades' every jog. Its
    // offset: the facades on that side, the nearest tenth of them sampled every 2 m clear of the junctions, less the
    // street's pavement, never into the lanes' band, never past the roadway's edge; a side with facades on under 40%
    // of its samples keeps its roadway. The pavement is the strip from the kerb to the roadway's edge, less the other
    // ways' carriageways and the lanes' and turns' bands. KERB_LINES=0: within the pavement's width of the facades.)
    const KERB_LINES = process.env.KERB_LINES !== '0' && !!facadeRay;
    const strips = [], carriageways = [], bodies = [], walkWays = [];
    kerbLog.lines = 0; kerbLog.kept = 0;
    // (a strip between two offsets of a way's line, m, right of travel positive: mitred at its bends, square at its ends)
    const strip = (P, a, b) => {
      const n = P.length, seg = [];
      for (let k = 0; k + 1 < n; k++) { const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dy) || 1; seg.push([dy / l, -dx / l]); }
      const nrm = P.map((_, j) => {
        const p = seg[Math.max(0, j - 1)], q = seg[Math.min(seg.length - 1, j)], x = p[0] + q[0], y = p[1] + q[1], l = Math.hypot(x, y) || 1;
        const c = Math.max(0.5, (x / l) * q[0] + (y / l) * q[1]);
        return [x / l / c, y / l / c];
      });
      const ring = [...P.map((p, j) => ({ X: Math.round((p[0] + nrm[j][0] * a) * 100), Y: Math.round((p[1] + nrm[j][1] * a) * 100) })),
        ...P.map((p, j) => ({ X: Math.round((p[0] + nrm[j][0] * b) * 100), Y: Math.round((p[1] + nrm[j][1] * b) * 100) })).reverse()];
      return Clipper.Clipper.SimplifyPolygon(Clipper.Clipper.Orientation(ring) ? ring : ring.reverse(), Clipper.PolyFillType.pftNonZero);
    };
    const usesK = new Map();
    roads.forEach(([, , , , ids]) => { for (const v of ids) usesK.set(v, (usesK.get(v) ?? 0) + 1); });
    // (a passage, a street through a house at street level, keeps its street as laid with the roadway, out to its
    // mouths: no kerb line, pavement round a facade or rounding takes it, and a street it opens on draws its kerb round
    // it as round a side street, not across its mouth)
    const passageWays = [];
    roads.forEach(([, w, , , ids], i) => { if (passageRoad[i] === 1 || passageRoad[i] === 2) passageWays.push(...offsetPaths([pts(ids)], (Math.max(w / 10, 4.4) / 2) * 100, false)); });
    core.push(...passageWays);
    // (where one way runs on into the next at a node of theirs alone and the lanes' bands differ there, the wider band
    // narrows to the other's over 1 in 6 and ends square at the node: its round end held the kerb that much nearer the
    // facades for a few metres, an S in a kerb that runs straight, as at the corner of Viale Monte Nero and Via
    // Bergamo, 0.82 m. Never under its lane's body and 0.3 m: such a node keeps its bands, and is logged)
    const segBand = (w, f, a, b) => Math.max(1.5, Math.max(offOn(w, f, a, b), offOn(w, f, b, a)) / 10 + 0.925 + LANE_ROOM);
    const segOff = (w, f, a, b) => Math.max(offOn(w, f, a, b), offOn(w, f, b, a)) / 10;
    const endsAt = new Map();
    roads.forEach(([, w, f, , ids], i) => {
      if (f & (32 | 2048) || ids.length < 2) return;
      const n = ids.length;
      for (const [v, a, b] of [[ids[0], ids[0], ids[1]], [ids[n - 1], ids[n - 2], ids[n - 1]]]) {
        if (!endsAt.has(v)) endsAt.set(v, []);
        endsAt.get(v).push({ i, band: segBand(w, f, a, b), off: segOff(w, f, a, b) });
      }
    });
    const narrowAt = new Map(); // `${road}:${node}` -> the band to narrow to (m)
    kerbLog.bandsNarrowed = 0;
    for (const [v, l] of endsAt) {
      if (l.length !== 2 || usesK.get(v) !== 2 || l[0].i === l[1].i) continue;
      const [p, q] = l[0].band >= l[1].band ? l : [l[1], l[0]];
      if (p.band - q.band < 0.05) continue;
      if (q.band < p.off + 0.925 + 0.3) { (kerbLog.bandsKept ??= []).push(`${names[roads[p.i][3]] ?? '-'} / ${names[roads[q.i][3]] ?? '-'} at ${Math.round(gNodes[v * 2] / 10)},${Math.round(gNodes[v * 2 + 1] / 10)}`); continue; }
      narrowAt.set(`${p.i}:${v}`, q.band); kerbLog.bandsNarrowed++;
    }
    // (a segment's band: round at both ends as before, or narrowing to `to` at its end b over 1 in 6, square there)
    const bandOf = (a, b, band, to) => {
      if (to === undefined) return offsetPaths([pts([a, b])], band * 100, false);
      const ax = gNodes[a * 2] * CM, ay = gNodes[a * 2 + 1] * CM, bx = gNodes[b * 2] * CM, by = gNodes[b * 2 + 1] * CM;
      const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
      const L = Math.min(len, (band - to) * 600), mx = bx - ux * L, my = by - uy * L;
      const P = (x, y, o) => ({ X: Math.round(x + nx * o * 100), Y: Math.round(y + ny * o * 100) });
      const ring = [P(mx, my, band), P(bx, by, to), P(bx, by, -to), P(mx, my, -band)];
      const out = [Clipper.Clipper.Orientation(ring) ? ring : ring.reverse()];
      // (the full band from a up to where the narrowing starts, square there, and round at a as before)
      if (len - L > 1) { const co = new Clipper.ClipperOffset(2, 20), o = new Clipper.Paths(); co.AddPath([{ X: Math.round(ax), Y: Math.round(ay) }, { X: Math.round(mx), Y: Math.round(my) }], Clipper.JoinType.jtRound, Clipper.EndType.etOpenButt); co.Execute(o, band * 100); out.push(...o); }
      out.push(...offsetPaths([[{ X: Math.round(ax), Y: Math.round(ay) }, { X: Math.round(ax + ux * 10), Y: Math.round(ay + uy * 10) }]], band * 100, false));
      return out;
    };
    roads.forEach(([, w, f, , ids], i) => {
      if (f & (32 | 2048)) return;
      const m = roadMeta[i];
      let band = 1.5;
      for (let k = 0; k + 1 < ids.length; k++) {
        const off = Math.max(offOn(w, f, ids[k], ids[k + 1]), offOn(w, f, ids[k + 1], ids[k])) / 10;
        band = Math.max(band, off + 0.925 + LANE_ROOM);
        const sb = Math.max(1.5, off + 0.925 + LANE_ROOM);
        const toEnd = k + 2 === ids.length ? narrowAt.get(`${i}:${ids[k + 1]}`) : undefined, toStart = k === 0 ? narrowAt.get(`${i}:${ids[0]}`) : undefined;
        const lb = toStart !== undefined ? bandOf(ids[k + 1], ids[k], sb, toStart) : bandOf(ids[k], ids[k + 1], sb, toEnd);
        core.push(...lb); bodies.push(...lb);
      }
      const H = Math.max(w / 10, 4.4) / 2, P = ids.map((v) => [gNodes[v * 2] / 10, gNodes[v * 2 + 1] / 10]);
      const walks = !((m.w0 ?? w) <= LANE_W || (m.walks === 0 && keepsNoWalk(ids, m.corridor)));
      if (walks) walkWays.push(...offsetPaths([pts(ids)], (H + 1) * 100, false));
      const side = Math.round(Math.max(1, Math.min(4, m.side ?? (w / 10) * 0.25)) * 2) / 2;
      if (!KERB_LINES) {
        if (!walks) return;
        if (!zones.has(side)) zones.set(side, []);
        zones.get(side).push(...butt(ids, (H * 100) + 150));
        return;
      }
      const kerb = [H, H];
      if (walks) for (const [si, sg] of [[0, 1], [1, -1]]) {
        let d = [], total = 0;
        // (a way too short to sample clear of its junctions, a link between two of them, is sampled all along: its
        // facades are the corner houses)
        for (const [clear, step] of [[6, 2], [0, 1]]) {
          d = []; total = 0;
          for (let k = 0; k + 1 < P.length; k++) {
            const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], L = Math.hypot(dx, dy);
            if (L < 1) continue;
            const ux = dx / L, uy = dy / L, endA = k === 0 || usesK.get(ids[k]) > 1, endB = k + 2 === P.length || usesK.get(ids[k + 1]) > 1;
            for (let t = step / 2; t < L; t += step) {
              if ((endA && t < clear) || (endB && L - t < clear)) continue;
              total++;
              const h = facadeRay((P[k][0] + ux * t) * 10, (P[k][1] + uy * t) * 10, uy * sg, -ux * sg, (H + side + 3) * 10);
              if (h < Infinity) d.push(h / 10);
            }
          }
          if (total >= 3) break;
        }
        if (total < 3 || d.length < 0.4 * total) continue;
        d.sort((p, q) => p - q);
        kerb[si] = Math.min(H, Math.max(band, d[Math.floor(0.1 * (d.length - 1))] - side));
        if (kerb[si] < H - 0.05) { strips.push(...strip(P, sg * kerb[si], sg * (H + 1))); kerbLog.lines++; } else kerbLog.kept++;
      }
      carriageways.push(...strip(P, -kerb[1], kerb[0]));
    });
    core.push(...offsetPaths(trams.map((l) => { const o = []; for (let k = 0; k + 1 < l.length; k += 2) o.push({ X: l[k] * CM, Y: l[k + 1] * CM }); return o; }), TRAM_HALF + 50, false));
    const pave = [...strips];
    if (strips.length) core.push(...carriageways);
    // (PROBE=x,y;x,y (m): what keeps the asphalt at each point, to the log)
    if (process.env.PROBE) for (const q of process.env.PROBE.split(';')) {
      const [px, py] = q.split(',').map(Number), P0 = { X: Math.round(px * 100), Y: Math.round(py * 100) };
      const dist = (path, closed) => { let best = Infinity; for (let k = 0; k + (closed ? 0 : 1) < path.length; k++) { const a = path[k], b = path[(k + 1) % path.length], vx = b.X - a.X, vy = b.Y - a.Y, l2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((P0.X - a.X) * vx + (P0.Y - a.Y) * vy) / l2)); best = Math.min(best, Math.hypot(a.X + vx * t - P0.X, a.Y + vy * t - P0.Y)); } return best; };
      const hits = [];
      turns.forEach((t, k) => { if (dist(t, false) <= (0.925 + TURN_ROOM) * 100) hits.push(probeTags[k]); });
      fans.forEach((f, k) => { if (Clipper.Clipper.PointInPolygon(P0, f) || dist(f, true) <= (0.925 + TURN_ROOM) * 100) hits.push('fan of the ' + probeTags[k]); });
      roads.forEach(([, w, f, n, ids]) => { if (f & (32 | 2048)) return; for (let k = 0; k + 1 < ids.length; k++) { const off = Math.max(offOn(w, f, ids[k], ids[k + 1]), offOn(w, f, ids[k + 1], ids[k])) / 10, r = Math.max(1.5, off + 0.925 + LANE_ROOM) * 100; if (dist(pts([ids[k], ids[k + 1]]), false) <= r) hits.push(`band of ${names[n] ?? '-'} ${ids[k]}>${ids[k + 1]}: lane ${off.toFixed(1)} m, ${(r / 100).toFixed(2)} m wide each side`); } });
      trams.forEach((l, li) => { const o = []; for (let k = 0; k + 1 < l.length; k += 2) o.push({ X: l[k] * CM, Y: l[k + 1] * CM }); if (dist(o, false) <= TRAM_HALF + 50) hits.push(`tram track ${li}`); });
      carriageways.forEach((c) => { if (Clipper.Clipper.PointInPolygon(P0, c)) hits.push('a carriageway between its kerb lines'); });
      console.log(`probe ${q}:`, hits.length ? [...new Set(hits)].join(' | ') : 'nothing');
    }
    for (const [side, zone] of zones) {
      const c = new Clipper.Clipper();
      c.AddPaths(offsetPaths(houses, side * 100, true), Clipper.PolyType.ptSubject, true);
      c.AddPaths(unionPaths(zone), Clipper.PolyType.ptClip, true);
      const out = new Clipper.Paths();
      c.Execute(Clipper.ClipType.ctIntersection, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
      pave.push(...out);
    }
    const c = new Clipper.Clipper();
    c.AddPaths(unionPaths(pave), Clipper.PolyType.ptSubject, true);
    c.AddPaths(unionPaths(core), Clipper.PolyType.ptClip, true);
    const out = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctDifference, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    // (a facade of a street with pavements stands behind 1.5 m of pavement at the least, carried round its corners: there
    // the pavement comes before the room kept round the turns, though never into a lane's band, a tram's way or a
    // turning car's body on any arc a route may fit, the widest or a tighter one in its fan, and 0.3 m; the routes fit
    // their turns to the asphalt left. The kerb lines leave a side with facades on under 40% of it its roadway: a
    // house alone there, as the pavilions by Porta Garibaldi on Piazza Venticinque Aprile, stood 0.4 m off the asphalt,
    // the houses' margin, and at a junction a corner house behind no more than the turns left)
    let facadeZone = null;
    if (KERB_LINES && walkWays.length) {
      const op = (type, a, b) => { const c = new Clipper.Clipper(); c.AddPaths(a, Clipper.PolyType.ptSubject, true); c.AddPaths(b, Clipper.PolyType.ptClip, true); const r = new Clipper.Paths(); c.Execute(type, r, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return r; };
      const tramWay = offsetPaths(trams.map((l) => { const o = []; for (let k = 0; k + 1 < l.length; k += 2) o.push({ X: l[k] * CM, Y: l[k + 1] * CM }); return o; }), TRAM_HALF + 50, false);
      const zone = op(Clipper.ClipType.ctIntersection, offsetPaths(houses, 150, true), unionPaths(walkWays));
      const add = op(Clipper.ClipType.ctDifference, zone, unionPaths([...bodies, ...passageWays, ...tramWay, ...offsetPaths(turns, (0.925 + 0.3) * 100, false), ...offsetPaths(fans, (0.925 + 0.3) * 100, true)]));
      kerbLog.facadeArea = Math.round(areaP(op(Clipper.ClipType.ctDifference, add, out)));
      out.push(...add);
      facadeZone = zone;
    }
    streetCtx = { offOn, LANE_ROOM, turns, fans, facadeZone };
    const opened = offsetPaths(offsetPaths(unionPaths(out), -PAVE_ROUND, true), PAVE_ROUND, true);
    // (what the pavement takes from the roadway is drawn as pavement: `carved`, to layRoadway)
    const before = new Clipper.Clipper();
    before.AddPaths(roadwayPaths, Clipper.PolyType.ptSubject, true);
    before.AddPaths(cut, Clipper.PolyType.ptClip, true);
    const was = new Clipper.Paths();
    before.Execute(Clipper.ClipType.ctDifference, was, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const take = new Clipper.Clipper();
    take.AddPaths(was, Clipper.PolyType.ptSubject, true);
    take.AddPaths(opened, Clipper.PolyType.ptClip, true);
    take.Execute(Clipper.ClipType.ctIntersection, carvedPaths, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    houseCut = cut;
    cut = unionPaths([...cut, ...opened]);
    houseLog.pavement = Math.round(areaP(carvedPaths));
    // where the width rule narrowed a street (the lane cap, a divided road's carriageway), its old ground comes back
    // within the band its lanes and turns need: the cars' misses, not the rule, set how much asphalt a corner keeps
    if (narrowedGround.length) {
      const g = new Clipper.Clipper();
      g.AddPaths(narrowedGround, Clipper.PolyType.ptSubject, true);
      g.AddPaths((laneBand = unionPaths(core)), Clipper.PolyType.ptClip, true);
      g.Execute(Clipper.ClipType.ctIntersection, giveBack, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
      houseLog.givenBack = Math.round(areaP(giveBack));
    }
  }
  {
    const c = new Clipper.Clipper();
    c.AddPaths(giveBack.length ? unionPaths([...roadwayPaths, ...giveBack]) : roadwayPaths, Clipper.PolyType.ptSubject, true);
    c.AddPaths(cut, Clipper.PolyType.ptClip, true);
    const out = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctDifference, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    // (the cut, the give-back and the lanes' bands meet at shallow angles and left slivers: a spike of pavement into the
    // asphalt, a wedge of asphalt into the pavement, drawn as a kerb that zigzags. The outline is closed and then opened
    // by SLIVER, so neither is narrower than twice that, but never into a house, and the lanes' and turns' bands keep
    // all the asphalt they had; only round what the pavement took or the give-back brought, elsewhere the outline is
    // the houses' and the simulation fits its lanes to it)
    const SLIVER = 75; // cm: no lobe or notch under 1.5 m
    let smooth = out;
    if (PAVE_ON && laneBand && houseCut) {
      const op = (type, a, b) => { const c = new Clipper.Clipper(); c.AddPaths(a, Clipper.PolyType.ptSubject, true); c.AddPaths(b, Clipper.PolyType.ptClip, true); const r = new Clipper.Paths(); c.Execute(type, r, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return r; };
      const closed = op(Clipper.ClipType.ctDifference, offsetPaths(offsetPaths(out, SLIVER, true), -SLIVER, true), houseCut);
      const opened = offsetPaths(offsetPaths(closed, -SLIVER, true), SLIVER, true);
      const near = offsetPaths(unionPaths([...carvedPaths, ...giveBack]), 2 * SLIVER, true);
      const rounded = unionPaths([...opened, ...op(Clipper.ClipType.ctIntersection, out, laneBand)]);
      smooth = unionPaths([...op(Clipper.ClipType.ctDifference, out, near), ...op(Clipper.ClipType.ctIntersection, rounded, near)]);
    }
    // (an island the asphalt leaves, under 6 m2 or under 1.2 m at its widest, with no house in it, is no island a
    // street builds: it goes back to asphalt)
    // (the convex hull of a ring, cm)
    const hull = (p) => {
      const s = p.slice().sort((a, b) => a.X - b.X || a.Y - b.Y), cr = (o, a, b) => (a.X - o.X) * (b.Y - o.Y) - (a.Y - o.Y) * (b.X - o.X);
      const lo = [], hi = [];
      for (const q of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
      for (const q of s.reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
      const h = lo.slice(0, -1).concat(hi.slice(0, -1));
      return Clipper.Clipper.Orientation(h) ? h : h.reverse();
    };
    // (Douglas-Peucker on a closed ring, cm)
    const dp = (ring, tol) => {
      if (ring.length < 4) return ring;
      const keep = new Uint8Array(ring.length); keep[0] = 1;
      let far = 0, fd = -1;
      for (let k = 1; k < ring.length; k++) { const d = Math.hypot(ring[k].X - ring[0].X, ring[k].Y - ring[0].Y); if (d > fd) { fd = d; far = k; } }
      keep[far] = 1;
      const go = (a, b) => {
        const A = ring[a], B = ring[b % ring.length], vx = B.X - A.X, vy = B.Y - A.Y, l = Math.hypot(vx, vy) || 1;
        let best = -1, bi = -1;
        for (let k = a + 1; k < b; k++) { const P = ring[k % ring.length], d = Math.abs((P.X - A.X) * vy - (P.Y - A.Y) * vx) / l; if (d > best) { best = d; bi = k; } }
        if (best > tol) { keep[bi % ring.length] = 1; go(a, bi); go(bi, b); }
      };
      go(0, far); go(far, ring.length);
      const out = ring.filter((_, k) => keep[k]);
      return out.length >= 3 ? out : ring;
    };
    if (PAVE_ON && houseCut) {
      const c = new Clipper.Clipper();
      c.AddPaths(smooth, Clipper.PolyType.ptSubject, true);
      const tree = new Clipper.PolyTree();
      c.Execute(Clipper.ClipType.ctUnion, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
      const fill = [];
      // (the houses' cut, by 20 m cells of its boxes, to test a hole against the few near it)
      const HC = 2000, hGrid = new Map(), boxOf = (p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of p) { x0 = Math.min(x0, q.X); y0 = Math.min(y0, q.Y); x1 = Math.max(x1, q.X); y1 = Math.max(y1, q.Y); } return [x0, y0, x1, y1]; };
      houseCut.forEach((p, k) => { const b = boxOf(p); for (let gx = Math.floor(b[0] / HC); gx <= Math.floor(b[2] / HC); gx++) for (let gy = Math.floor(b[1] / HC); gy <= Math.floor(b[3] / HC); gy++) { const kk = gx * 100000 + gy; if (!hGrid.has(kk)) hGrid.set(kk, new Set()); hGrid.get(kk).add(k); } });
      const housesNear = (r) => { const b = boxOf(r), got = new Set(); for (let gx = Math.floor(b[0] / HC); gx <= Math.floor(b[2] / HC); gx++) for (let gy = Math.floor(b[1] / HC); gy <= Math.floor(b[3] / HC); gy++) for (const k of hGrid.get(gx * 100000 + gy) ?? []) got.add(k); return [...got].map((k) => houseCut[k]); };
      const walk = (n) => { for (const ch of n.Childs()) { if (ch.IsHole()) {
        const h = ch.Contour().slice(), r = Clipper.Clipper.Orientation(h) ? h : h.reverse();
        const small = Math.abs(Clipper.Clipper.Area(r)) < 6e4, thin = !offsetPaths([r], -60, true).length;
        const t = new Clipper.Clipper(), o = new Clipper.Paths();
        t.AddPath(r, Clipper.PolyType.ptSubject, true); t.AddPaths(housesNear(r), Clipper.PolyType.ptClip, true);
        t.Execute(Clipper.ClipType.ctIntersection, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
        if (o.length) { /* a house's: as it is */ } else if (small || thin) { fill.push(r); kerbLog.islandsFilled = (kerbLog.islandsFilled ?? 0) + 1; } else {
          // (an island a street builds is a simple shape, its tips rounded: its outline simplified to 0.4 m and drawn in
          // as much, so it stays within the old one and out of the lanes, then rounded, tips and lobes, to the most of
          // 1.5 m and under half its width; what it gives up is asphalt)
          let lo = 0, hi = 3000;
          while (hi - lo > 10) { const mid = (lo + hi) / 2; if (offsetPaths([r], -mid, true).length) lo = mid; else hi = mid; }
          const rr = Math.max(30, Math.min(150, 0.45 * 2 * lo));
          // (and a piece the rounding leaves too small or thin for an island goes too)
          let shape = offsetPaths(offsetPaths([dp(r, 40)], -(40 + rr), true), rr, true).filter((q) => Clipper.Clipper.Orientation(q) && Math.abs(Clipper.Clipper.Area(q)) >= 6e4 && offsetPaths([q], -60, true).length);
          // (an island up to 2,000 m2 is drawn as a street draws one, a simple convex shape: its outline's hull, shrunk
          // about its middle until it lies within the island drawn in by 0.4 m, its corners rounded as above; kept when
          // it holds half the island or more, for a crescent between two turns has no such shape)
          const A0 = Math.abs(Clipper.Clipper.Area(r));
          if (A0 <= 2e7) {
            const H = hull(r), inner = offsetPaths([dp(r, 40)], -40, true);
            let cx = 0, cy = 0; for (const q of H) { cx += q.X; cy += q.Y; } cx /= H.length; cy /= H.length;
            const at = (k) => H.map((q) => ({ X: Math.round(cx + (q.X - cx) * k), Y: Math.round(cy + (q.Y - cy) * k) }));
            const fits = (k) => { const c = new Clipper.Clipper(), o = new Clipper.Paths(); c.AddPath(at(k), Clipper.PolyType.ptSubject, true); c.AddPaths(inner, Clipper.PolyType.ptClip, true); c.Execute(Clipper.ClipType.ctDifference, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return Math.abs(o.reduce((a, q) => a + Clipper.Clipper.Area(q), 0)) < 1e3; };
            let klo = 0, khi = 1;
            if (fits(1)) klo = 1; else for (let n = 0; n < 12; n++) { const mid = (klo + khi) / 2; if (fits(mid)) klo = mid; else khi = mid; }
            if (klo > 0) {
              const conv = offsetPaths(offsetPaths([at(klo)], -rr, true), rr, true).filter((q) => Clipper.Clipper.Orientation(q));
              const ca = conv.reduce((a, q) => a + Math.abs(Clipper.Clipper.Area(q)), 0);
              if (ca >= 0.5 * A0 && ca >= 6e4) { shape = conv; kerbLog.islandsConvex = (kerbLog.islandsConvex ?? 0) + 1; }
            }
          }
          const d = new Clipper.Clipper(), give = new Clipper.Paths();
          d.AddPath(r, Clipper.PolyType.ptSubject, true); d.AddPaths(shape, Clipper.PolyType.ptClip, true);
          d.Execute(Clipper.ClipType.ctDifference, give, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
          if (give.length) { fill.push(...give); kerbLog.islandsShaped = (kerbLog.islandsShaped ?? 0) + 1; }
        }
      } walk(ch); } };
      walk(tree);
      if (fill.length) smooth = unionPaths([...smooth, ...fill]);
    }
    houseLog.asphaltBefore = Math.round(areaP(roadwayPaths)); houseLog.asphaltAfter = Math.round(areaP(smooth)); houseLog.slivers = Math.round(areaP(out) - areaP(smooth));
    console.log('kerbs:', kerbLog);
    asphaltPaths = smooth;
    // the streets redrawn: straight kerbs from junction to junction, square ends (tools/lib/streets.mjs). STREETS=0: as before
    if (process.env.STREETS !== '0' && streetCtx && houseCut) {
      const turning = new Set();
      for (const [id, e] of nodes) if (e.tags && /^turning_(circle|loop)$/.test(e.tags.highway ?? '')) { const v = nodeIndex.get(id); if (v !== undefined) turning.add(v); }
      const log = { turningCircles: 0, endsToWall: 0, endsSquare: 0, endsAtEdge: 0, lanesKept: 0, parkHad: 0, parkGiven: 0, parkNoRoom: 0 };
      // (the rows of parked cars a way has: OSM's, none in the old city's lanes nor along a street with no pavement)
      const rowsOf = (i) => (process.env.PARK_ROWS === '0' || (roadMeta[i].w0 ?? roads[i][1]) <= LANE_W || roadMeta[i].highway === 'service' ? 0 : roadMeta[i].rows ?? 0);
      // (the rows OSM leaves a way, the old city's lanes among them; and where the cars stood before the kerbs were drawn
      // in, tools/lib/parked-before.json: a row is given back only there. PARK_REF='' for the rule without the list)
      const rowsTag = (i) => (process.env.PARK_ROWS === '0' || roadMeta[i].highway === 'service' ? 0 : roadMeta[i].rows ?? 0);
      const refFile = process.env.PARK_REF ?? 'tools/lib/parked-before.json', parkedRef = refFile && existsSync(refFile) ? JSON.parse(readFileSync(refFile, 'utf8')).cars : null;
      // (and the row trees that stood before the kerbs were drawn in, tools/lib/trees-before.json: the kerbs keep off
      // them as off the mapped trees. ROWS_REF='' for the rule without the list)
      const rowsFile = process.env.ROWS_REF ?? 'tools/lib/trees-before.json', rowTrees = rowsFile && existsSync(rowsFile) ? JSON.parse(readFileSync(rowsFile, 'utf8')).rows : null;
      // (STREETS_DUMP=<file>: what the redrawing is given, to run it again alone: tools/lib/streets-run.mjs)
      if (process.env.STREETS_DUMP) writeFileSync(process.env.STREETS_DUMP, JSON.stringify({ A0: smooth, roads, gNodes, passageRoad: [...passageRoad], houseCut, trams, TRAM_HALF, KERB_RADIUS, bounds: [...project(BBOX.n, BBOX.w), ...project(BBOX.s, BBOX.e)], LANE_ROOM: streetCtx.LANE_ROOM, turns: streetCtx.turns, fans: streetCtx.fans, facadeZone: streetCtx.facadeZone, turning: [...turning], busStops: furniture.busStops, trees, rowTrees, rows: roads.map((_, i) => rowsOf(i)), rowsTag: roads.map((_, i) => rowsTag(i)), offs: roads.map(([, w, f, , ids]) => ids.slice(1).map((b, k) => [streetCtx.offOn(w, f, ids[k], b), streetCtx.offOn(w, f, b, ids[k])])), facades: buildingPolys.filter((b) => !b.part && (b.tags.building || '') !== 'roof').map((b) => b.outer) }));
      const re = redrawStreets(Clipper, { ...streetCtx, A0: smooth, roads, gNodes, passageRoad, houseCut, trams, TRAM_HALF, turning, facadeRay, KERB_RADIUS, rowsOf, rowsTag, parkedRef, busStops: furniture.busStops, trees, rowTrees, keepSpots: existsSync(process.env.STREETS_KEEP ?? 'tools/lib/streets-keep.json') ? JSON.parse(readFileSync(process.env.STREETS_KEEP ?? 'tools/lib/streets-keep.json', 'utf8')).spots : [], bounds: [...project(BBOX.n, BBOX.w), ...project(BBOX.s, BBOX.e)], log });
      asphaltPaths = re.asphalt;
      carvedPaths.push(...re.carved);
      roadNarrowed = re.narrowed;
      console.log('streets redrawn:', log);
    }
  }
  // 3) a street's centre line inside a house: that piece is a passage, its surface the street's width round it, within
  // the grown house (so it meets the cut roadway at the facade)
  const byW = new Map();
  for (const [, w, f, , ids] of roads) {
    if (f & (32 | 2048)) continue;
    const key = Math.round(Math.max(w / 10, 4.4) * 2) / 2;
    if (!byW.has(key)) byW.set(key, []);
    byW.get(key).push(ids.map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM })));
  }
  const pass = [];
  for (const [w, lines] of byW) {
    const c = new Clipper.Clipper();
    for (const l of lines) c.AddPath(l, Clipper.PolyType.ptSubject, false);
    c.AddPaths(houses, Clipper.PolyType.ptClip, true);
    const tree = new Clipper.PolyTree();
    c.Execute(Clipper.ClipType.ctIntersection, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const inside = Clipper.Clipper.OpenPathsFromPolyTree(tree).filter((p) => p.length > 1 && Math.hypot(p[p.length - 1].X - p[0].X, p[p.length - 1].Y - p[0].Y) >= 50);
    houseLog.passages += inside.length;
    if (inside.length) pass.push(...offsetPaths(inside, (w / 2) * 100, false));
  }
  if (pass.length) {
    const c = new Clipper.Clipper();
    c.AddPaths(unionPaths(pass), Clipper.PolyType.ptSubject, true);
    c.AddPaths(grown, Clipper.PolyType.ptClip, true);
    const out = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctIntersection, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    passagePaths = out;
  }
}
console.log('houses and the roadway:', houseLog);
const { asphalt, under, surfaces, sidewalk } = layRoadway(asphaltPaths, passagePaths, carvedPaths);
// ---------- the streets no car gets through ----------
// Where a street's ground (its asphalt, or a passage's surface, as the map has them) is narrower than a car and 0.3 m
// each side (1.85 m + 0.6 m) for a metre or more, no car passes: Via Bagnera, 2 m between its houses at its narrowest.
// Such a street is closed to cars (flag 128, as OSM's motor_vehicle=no: no trip begins or ends on it, routes take it
// only where there is no other way), and drawn as before. Measured every 0.5 m along the centre line, straight across
// it: the widest stretch of ground within the street's own width of the line (so a kiosk on the centre line of a
// piazza is passed beside); a metre of stations in a row with some ground, all too little, is a piece no car passes.
// A road is closed when every piece of it between junctions is. Tunnels and decks are not cut, so not measured.
// NARROW=0: none closed; NARROW=list: listed, none closed.
const PASS = 245, CROSS = 300, STEP = 50, PINCH = 3; // cm, cm, cm, stations (1 m)
const narrowLog = { measured: 0, stations: 0, noGround: 0, closed: [], partly: [] };
if (process.env.NARROW !== '0') {
  const ringsOf = (polys) => polys.flatMap((p) => [p.outer, ...p.holes].map((r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }))));
  const drive = unionPaths([...ringsOf(asphalt), ...ringsOf(under)]);
  const uses = new Map();
  for (const [, , , , ids] of roads) { for (const id of ids) uses.set(id, (uses.get(id) ?? 0) + 1); uses.set(ids[0], (uses.get(ids[0]) ?? 0) + 1); uses.set(ids[ids.length - 1], (uses.get(ids[ids.length - 1]) ?? 0) + 1); }
  // the stations: per 250 m tile, the cross lines of every street's centre line, with where they belong
  const T = 25000, tiles = new Map();
  roads.forEach(([, w, f, , ids], ri) => {
    if (f & (32 | 2048)) return;
    narrowLog.measured++;
    const half = (Math.max(w / 10, 4.4) / 2) * 100;
    let piece = 0, n = 0;
    for (let k = 0; k + 1 < ids.length; k++) {
      if (k > 0 && (uses.get(ids[k]) ?? 0) > 1) piece++;
      const ax = gNodes[ids[k] * 2] * CM, ay = gNodes[ids[k] * 2 + 1] * CM, bx = gNodes[ids[k + 1] * 2] * CM, by = gNodes[ids[k + 1] * 2 + 1] * CM;
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 1) continue;
      const nx = -(by - ay) / L, ny = (bx - ax) / L;
      for (let d = 0; d < L; d += STEP) {
        const x = ax + ((bx - ax) * d) / L, y = ay + ((by - ay) * d) / L;
        const key = `${Math.floor(x / T)},${Math.floor(y / T)}`;
        let t = tiles.get(key);
        if (!t) tiles.set(key, (t = []));
        t.push({ x, y, nx, ny, ri, piece, n: n++, half, w: 0 });
      }
    }
  });
  const boxes = drive.map((p) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const q of p) { if (q.X < a) a = q.X; if (q.X > c) c = q.X; if (q.Y < b) b = q.Y; if (q.Y > d) d = q.Y; } return [a, b, c, d]; });
  const all = [];
  for (const [key, list] of tiles) {
    const [tx, ty] = key.split(',').map(Number), x0 = tx * T - CROSS - 100, y0 = ty * T - CROSS - 100, x1 = (tx + 1) * T + CROSS + 100, y1 = (ty + 1) * T + CROSS + 100;
    const c = new Clipper.Clipper();
    for (const s of list) c.AddPath([{ X: Math.round(s.x - s.nx * CROSS), Y: Math.round(s.y - s.ny * CROSS) }, { X: Math.round(s.x + s.nx * CROSS), Y: Math.round(s.y + s.ny * CROSS) }], Clipper.PolyType.ptSubject, false);
    c.AddPaths(drive.filter((_, i) => boxes[i][0] <= x1 && boxes[i][2] >= x0 && boxes[i][1] <= y1 && boxes[i][3] >= y0), Clipper.PolyType.ptClip, true);
    const tree = new Clipper.PolyTree();
    c.Execute(Clipper.ClipType.ctIntersection, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    // (each stretch back to its cross line: the station whose line both its ends lie on, within 3 cm; several streets'
    // lines cross at a shared node)
    const grid = new Map(), G = 300;
    list.forEach((s, i) => { const k = `${Math.floor(s.x / G)},${Math.floor(s.y / G)}`; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
    const runs = list.map(() => []);
    for (const p of Clipper.Clipper.OpenPathsFromPolyTree(tree)) {
      if (p.length < 2) continue;
      const A = p[0], B = p[p.length - 1], mx = (A.X + B.X) / 2, my = (A.Y + B.Y) / 2;
      let best = -1, bd = 3;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const si of grid.get(`${Math.floor(mx / G) + i},${Math.floor(my / G) + j}`) ?? []) {
        const s = list[si], off = Math.max(Math.abs((A.X - s.x) * s.ny - (A.Y - s.y) * s.nx), Math.abs((B.X - s.x) * s.ny - (B.Y - s.y) * s.nx));
        if (off < bd && Math.abs((mx - s.x) * s.nx + (my - s.y) * s.ny) <= CROSS) { bd = off; best = si; }
      }
      if (best < 0) continue;
      const s = list[best], ta = (A.X - s.x) * s.nx + (A.Y - s.y) * s.ny, tb = (B.X - s.x) * s.nx + (B.Y - s.y) * s.ny;
      runs[best].push([Math.min(ta, tb), Math.max(ta, tb)]);
    }
    list.forEach((s, i) => {
      for (const [lo, hi] of runs[i]) if (hi > -s.half && lo < s.half && hi - lo > s.w) s.w = hi - lo;
      all.push(s);
    });
  }
  narrowLog.stations = all.length;
  // per road and piece: the longest run of stations in a row too narrow, and the narrowest of them
  all.sort((p, q) => p.ri - q.ri || p.n - q.n);
  const byRoad = new Map();
  for (let i = 0; i < all.length; ) {
    if (all[i].w >= PASS) { i++; continue; }
    let j = i, least = all[i], some = all[i].w > 0 ? 1 : 0;
    while (j + 1 < all.length && all[j + 1].ri === all[i].ri && all[j + 1].piece === all[i].piece && all[j + 1].n === all[j].n + 1 && all[j + 1].w < PASS) { j++; if (all[j].w > 0) some++; if (all[j].w < least.w) least = all[j]; }
    // (a stretch with no ground across the line at all is no street to close: a kiosk or a monument a piazza's ways
    // are drawn through, `building.roadThrough` in the map check)
    if (!some) narrowLog.noGround++;
    if (some >= PINCH) {
      let r = byRoad.get(all[i].ri);
      if (!r) byRoad.set(all[i].ri, (r = new Map()));
      const p = r.get(all[i].piece);
      if (!p || least.w < p.least.w) r.set(all[i].piece, { least, len: (j - i + 1) * STEP });
    }
    i = j + 1;
  }
  for (const [ri, pieces] of byRoad) {
    const [, w, f, n, ids] = roads[ri];
    let count = 0;
    for (let k = 1; k + 1 < ids.length; k++) if ((uses.get(ids[k]) ?? 0) > 1) count++;
    const worst = [...pieces.values()].sort((p, q) => p.least.w - q.least.w)[0];
    const line = `${names[n] ?? '-'} (road ${ri}, way ${roadWay[ri]}, ${(w / 10).toFixed(1)} m): ${(worst.least.w / 100).toFixed(2)} m at ${Math.round(worst.least.x / 100)},${Math.round(worst.least.y / 100)} for ${(worst.len / 100).toFixed(1)} m, ${pieces.size} of ${count + 1} pieces`;
    if (pieces.size === count + 1) { narrowLog.closed.push(line); if (process.env.NARROW !== 'list') roads[ri][2] = f | 128; }
    else narrowLog.partly.push(`${line} (pieces ${[...pieces.keys()].join(' ')})`);
  }
}
console.log('streets no car gets through:', JSON.stringify(narrowLog, null, 1));
// the decks' surface: their buffers, with rounded inside corners like the street's, whole (not in tiles: its edges are
// the deck's edges). Where a deck comes down to the street it lies over the street's own surface at its foot, at the
// street's height there, and is drawn over it. Beside it, what OSM puts on the deck that is not driven: a car park on
// the bridge, its aisles, the footways and cycleways along it (the Cavalcavia Bussa is one wide slab with parking and a
// pavement behind a kerb, in aerial and street-level photographs): `asphalt.deckSide`, drawn and walked, not driven
const deckDrivePaths = bufferedDeck.length ? offsetPaths(offsetPaths(unionPaths(bufferedDeck), KERB_RADIUS, true), -KERB_RADIUS, true) : [];
const deckAsphalt = deckDrivePaths.length ? toPolygons(deckDrivePaths) : [];
// the slab's parts: its footways and cycle tracks (as OSM maps them on the bridge), and the car park (the rest: asphalt
// with its bays, `deckBays`, below)
const deckWalkPaths = [], deckCyclePaths = [];
const deckSide = (() => {
  if (!deckDrivePaths.length) return [];
  const raisedWay = (t) => !(t.tunnel && t.tunnel !== 'no') && ((t.bridge && t.bridge !== 'no') || num(t.layer) > 0);
  const side = [];
  for (const w of ways.values()) {
    const t = w.tags;
    if (!t || !raisedWay(t)) continue;
    const pts = w.nodes.map(pt);
    if (pts.some((q) => !q)) continue;
    const P = pts.map(([x, y]) => ({ X: x * CM, Y: y * CM }));
    const closed = w.nodes[0] === w.nodes[w.nodes.length - 1];
    if (t.amenity === 'parking' && closed) side.push(P);
    else if (t.highway === 'footway' || t.highway === 'cycleway' || t.highway === 'path' || t.highway === 'pedestrian') {
      const band = offsetPaths([P], 150, false);
      side.push(...band);
      (t.highway === 'cycleway' ? deckCyclePaths : deckWalkPaths).push(...band);
    } else if (t.highway === 'service' && t.service === 'parking_aisle') side.push(...offsetPaths([P], 300, false));
  }
  if (!side.length) return [];
  // (only what touches a deck: within 3 m of its carriageway)
  const near = offsetPaths(deckDrivePaths, 300, true);
  const c = new Clipper.Clipper();
  c.AddPaths(unionPaths(side), Clipper.PolyType.ptSubject, true);
  c.AddPaths(near, Clipper.PolyType.ptClip, true);
  const touching = new Clipper.Paths();
  c.Execute(Clipper.ClipType.ctIntersection, touching, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  if (!touching.length) return [];
  // the whole pieces that touch, rounded like the street, less the carriageway
  const keep = unionPaths(side).filter((ring) => touching.some((q) => q.some((pq) => Clipper.Clipper.PointInPolygon(pq, ring) !== 0)));
  // (one slab: the gaps narrower than DECK_GAP between its pieces, the carriageway included, are deck too, as the
  // Bussa is one wide deck from parapet to parapet, not ribbons with the yard showing between them)
  const DECK_GAP = 1200; // cm
  const d = new Clipper.Clipper();
  d.AddPaths(offsetPaths(offsetPaths(unionPaths([...keep, ...deckDrivePaths]), DECK_GAP / 2, true), -DECK_GAP / 2, true), Clipper.PolyType.ptSubject, true);
  d.AddPaths(deckDrivePaths, Clipper.PolyType.ptClip, true);
  const out = new Clipper.Paths();
  d.Execute(Clipper.ClipType.ctDifference, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return toPolygons(out).filter((p) => Math.abs(area2(p.outer.map(([x, y]) => [x, y]))) / 200 > 4);
})();
// (each part cut to the slab, the carriageway out of it)
const clipTo = (subject, clip, type) => {
  const c = new Clipper.Clipper();
  c.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  c.AddPaths(clip, Clipper.PolyType.ptClip, true);
  const out = new Clipper.Paths();
  c.Execute(type, out, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return out;
};
const sidePaths = deckSide.flatMap((p) => [p.outer, ...p.holes].map((r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }))));
const deckCycle = deckCyclePaths.length && sidePaths.length ? toPolygons(clipTo(unionPaths(deckCyclePaths), sidePaths, Clipper.ClipType.ctIntersection)) : [];
const deckWalk = deckWalkPaths.length && sidePaths.length ? toPolygons(clipTo(clipTo(unionPaths(deckWalkPaths), sidePaths, Clipper.ClipType.ctIntersection), unionPaths(deckCyclePaths), Clipper.ClipType.ctDifference)) : [];
// With the database's heights (BUSSA_DBT, "the decks' real heights"), what is drawn beside and round the deck follows
// the place too:
//  - the span: the bridge's own outline in the database (020301 ponte, 127.7 to 128.0 m, from 12 m past OSM's bridge
//    at its west end to 18 m short of it at its east end) is where the deck is a structure over the yard and Via
//    Ferrari, with its fascia, parapet and piers (`graph.deckSpan`). Off it the deck is a ramp on an earth bank
//    (src/city/decks.ts), and its slab is no longer one piece from parapet to parapet: there the footways and the
//    cycle track keep their own bands, as the cycle path beside the east ramp runs on its own bank;
//  - the slab beside the carriageway takes the surveyed height at its own place: the carriageway's height at the
//    nearest point of its line, plus how far the database's surface there lies above or below that point's (the
//    cycle path's bank comes down to Via Borsieri on its own, short of the ramp). `graph.liftField`, on a 2 m grid;
//  - at a foot, where the deck has risen off the street, it gives way to the carriageway of every street that meets it
//    there: Via Guglielmo Pepe leaves the Bussa's east foot from its node, beside the ramp, and the ramp's edge, its
//    wall and the car parked on it stood in Pepe's lane (the owner's frame of 2026-12-16);
//  - the houses whose height is only a guess and that stand under the deck (the platform canopies in the yard, the
//    station's hall) are lowered to stand under its underside, as the lowered deck says they must.
let liftField = null, deckSpanPolys = null;
const deckEdgeLog = {};
if (dbt && deckAsphalt.length) {
  const toP = (r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }));
  const pathsOf = (polys) => polys.flatMap((p) => [p.outer, ...p.holes].map(toP));
  const replace = (arr, items) => { arr.length = 0; arr.push(...items); };
  const deckSegs = [];
  roads.forEach((r) => { if (!(r[2] & 2048)) return; for (let k = 0; k + 1 < r[4].length; k++) { const a = r[4][k], b = r[4][k + 1]; deckSegs.push([gNodes[a * 2], gNodes[a * 2 + 1], gNodes[b * 2], gNodes[b * 2 + 1], lift.get(a) ?? 0, lift.get(b) ?? 0, Math.max(r[1], 44) / 2]); } });
  // (the nearest point of the decks' lines to (x, y) dm, and their height there: the lines within 6 m of the nearest
  // weighted by their nearness, as src/city/decks.ts blends them, so two lines at different heights meet in a slope)
  const nearestLine = (x, y) => {
    let best = Infinity, px = x, py = y, hw = 0;
    const near = [];
    for (const [ax, ay, bx, by, ha, hb, w] of deckSegs) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      near.push([d, ha + (hb - ha) * t]);
      if (d < best) { best = d; px = ax + dx * t; py = ay + dy * t; hw = w; }
    }
    let sw = 0, sh = 0;
    // (each weight fading to nothing 6 m past the nearest, so the height runs on smoothly as the lines change)
    for (const [d, h] of near) if (d < best + 60) { const w = (1 - (d - best) / 60) / ((d / 10) ** 2 + 1); sw += w; sh += w * h; }
    return { d: best, h: sh / sw, px, py, hw };
  };
  // the height of the deck's surface at (x, y) dm: its lines' there, and off the span the surveyed difference between
  // the surface there and at the nearest point of its line (a bank's surface may lie up to 1.5 m off its ramp's; more
  // is another surface's, a street's beside it). On the span the slab is the bridge's own deck, level across with its
  // carriageway (the database's cross-fall there is a few centimetres, and its surfaces change at their seams)
  let onSpanAt = () => false;
  const slabAt = (x, y) => {
    const n = nearestLine(x, y);
    if (onSpanAt(x, y)) return Math.max(0, n.h);
    const z = dbt.top(x, y, 20), z0 = dbt.top(n.px, n.py, 30);
    if (z === null || z0 === null || Math.abs(z - z0) > 1.5) return Math.max(0, n.h);
    // (the difference comes in from 1 to 4 m off the span and from 0.5 to 3.5 m past the carriageway's edge, so the
    // bank's slab meets the bridge's and its own carriageway's without a step)
    let near = 40;
    for (let r = 10; r < near; r += 10) for (let k = 0; k < 8 && near === 40; k++) if (onSpanAt(x + r * Math.cos((k * Math.PI) / 4), y + r * Math.sin((k * Math.PI) / 4))) near = r;
    const f = Math.min((near - 10) / 30, Math.max(0, Math.min(1, (n.d - n.hw - 5) / 30)));
    return Math.max(0, n.h + (z - z0) * f);
  };
  // 0) a cycle track that runs on from the deck's own, off the bridge, down beside a ramp to its foot (the Bussa's
  // cycle path, on its own bank from the deck to Via Borsieri: OSM tags it a bridge only on the deck) is the slab's
  // too: each cycleway that shares a node with one already taken, bears the deck's name or none, and lies within 25 m
  // of a deck's line all along
  {
    const deckNames = new Set();
    roads.forEach((r) => { if (r[2] & 2048 && names[r[3]]) deckNames.add(names[r[3]]); });
    const sideWay = (t) => t?.highway === 'cycleway' && !(t.tunnel && t.tunnel !== 'no') && !(num(t.layer) < 0);
    const raisedWay = (t) => (t.bridge && t.bridge !== 'no') || num(t.layer) > 0;
    const byNode = new Map(), taken = new Set();
    for (const w of ways.values()) {
      if (!sideWay(w.tags)) continue;
      for (const n of w.nodes) { let l = byNode.get(n); if (!l) byNode.set(n, (l = [])); l.push(w); }
      if (raisedWay(w.tags)) taken.add(w);
    }
    const nearDeck = (w) => w.nodes.every((n) => { const q = pt(n); return q && nearestLine(q[0], q[1]).d < 250; });
    const added = [];
    for (let grew = true; grew; ) {
      grew = false;
      for (const w of [...taken]) for (const n of w.nodes) for (const v of byNode.get(n) ?? []) {
        if (taken.has(v) || v.tags.highway !== w.tags.highway || (v.tags.name && !deckNames.has(v.tags.name)) || !nearDeck(v)) continue;
        taken.add(v); added.push(v); grew = true;
      }
    }
    for (const w of added) {
      const band = offsetPaths([w.nodes.map(pt).map(([x, y]) => ({ X: x * CM, Y: y * CM }))], 150, false);
      sidePaths.push(...band);
      deckCyclePaths.push(...band);
    }
    if (added.length) { replace(deckSide, toPolygons(clipTo(unionPaths(sidePaths), deckDrivePaths, Clipper.ClipType.ctDifference))); replace(sidePaths, pathsOf(deckSide)); }
    deckEdgeLog.pathsOnBanks = added.map((w) => `${w.id} ${w.tags.highway}`);
  }
  // 1) the span
  const outline = () => unionPaths([...deckDrivePaths, ...sidePaths]);
  const spanRings = dbt.polys.filter((p) => p.layer === 'ponte' && !p.under).flatMap((p) => p.rings.map((r) => toP(r.map(([x, y]) => [x, y]))));
  // (grown 2 m, so the deck's own edges along it, where OSM draws it a little wider, are the structure's too)
  const span = spanRings.length ? clipTo(offsetPaths(unionPaths(spanRings), 200, true), offsetPaths(outline(), 300, true), Clipper.ClipType.ctIntersection) : [];
  deckSpanPolys = toPolygons(span);
  onSpanAt = (x, y) => { let n = 0; for (const r of span) if (Clipper.Clipper.PointInPolygon({ X: x * CM, Y: y * CM }, r) !== 0) n++; return n % 2 === 1; };
  // off the span the slab keeps only its footways' and cycle track's own bands
  if (sidePaths.length) {
    const bands = unionPaths([...deckWalkPaths, ...deckCyclePaths]);
    const onSpan = clipTo(sidePaths, offsetPaths(span, 100, true), Clipper.ClipType.ctIntersection);
    const offSpan = clipTo(clipTo(sidePaths, offsetPaths(span, 100, true), Clipper.ClipType.ctDifference), bands, Clipper.ClipType.ctIntersection);
    const kept = toPolygons(unionPaths([...onSpan, ...offSpan])).filter((p) => Math.abs(area2(p.outer)) / 200 > 4);
    deckEdgeLog.slabOffSpan = Math.round((deckSide.reduce((t, p) => t + Math.abs(area2(p.outer)) / 200, 0) - kept.reduce((t, p) => t + Math.abs(area2(p.outer)) / 200, 0)));
    replace(deckSide, kept);
  }
  // 2) at a foot, the carriageways of the streets that meet the deck there, past the foot's own mouth (4 m round
  // its node), where the deck has risen 0.15 m or more: cut from the deck, so its edge runs along the street's
  const feet = new Set();
  roads.forEach((r) => { if (r[2] & 2048) for (const id of [r[4][0], r[4][r[4].length - 1]]) if ((lift.get(id) ?? 0) < 0.05) feet.add(id); });
  const streetCut = [], mouths = [];
  roads.forEach((r) => {
    if (r[2] & (2048 | 32) || !r[4].some((id) => feet.has(id))) return;
    streetCut.push(...offsetPaths([r[4].map((id) => ({ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }))], (Math.max(r[1] / 10, 4.4) / 2) * 100, false));
  });
  for (const id of feet) mouths.push(...offsetPaths([[{ X: gNodes[id * 2] * CM, Y: gNodes[id * 2 + 1] * CM }]], 400, false));
  // (as far as the street's asphalt itself reaches there: where a low deck has taken the street's ground, the street
  // has yielded to it already, see "the roadway yields to the houses", and the deck stays)
  const zone = streetCut.length ? clipTo(clipTo(unionPaths(streetCut), asphaltPaths, Clipper.ClipType.ctIntersection), unionPaths(mouths), Clipper.ClipType.ctDifference) : [];
  if (zone.length) {
    const risen = (paths) => {
      // (each piece of the deck in the zone, cut if any of its points stands 0.15 m up)
      const pieces = clipTo(paths, zone, Clipper.ClipType.ctIntersection);
      return pieces.filter((ring) => { const [sx, sy] = ring.reduce(([a, b], q) => [a + q.X, b + q.Y], [0, 0]); return [...ring, { X: sx / ring.length, Y: sy / ring.length }].some((q) => slabAt(q.X / CM, q.Y / CM) >= 0.15); });
    };
    const cutDrive = risen(deckDrivePaths), cutSide = sidePaths.length ? risen(sidePaths) : [];
    const area = (ps) => Math.round(ps.reduce((t, r) => t + Math.abs(Clipper.Clipper.Area(r)), 0) / 1e4);
    deckEdgeLog.cutAtFeet = { carriageway: area(cutDrive), slab: area(cutSide) };
    if (cutDrive.length) { const kept = clipTo(deckDrivePaths, cutDrive, Clipper.ClipType.ctDifference); replace(deckDrivePaths, kept); replace(deckAsphalt, toPolygons(kept)); }
    if (cutSide.length) replace(deckSide, toPolygons(clipTo(pathsOf(deckSide), cutSide, Clipper.ClipType.ctDifference)).filter((p) => Math.abs(area2(p.outer)) / 200 > 1));
  }
  // (the slab's parts again, on what is left of it)
  replace(sidePaths, pathsOf(deckSide));
  replace(deckCycle, deckCyclePaths.length && sidePaths.length ? toPolygons(clipTo(unionPaths(deckCyclePaths), sidePaths, Clipper.ClipType.ctIntersection)) : []);
  replace(deckWalk, deckWalkPaths.length && sidePaths.length ? toPolygons(clipTo(clipTo(unionPaths(deckWalkPaths), sidePaths, Clipper.ClipType.ctIntersection), unionPaths(deckCyclePaths), Clipper.ClipType.ctDifference)) : []);
  // 3) the slab's heights, on a 2 m grid over the deck and 2 m round it: [step dm, then rows: iy, ix0, n, n heights cm].
  // Over a street's carriageway the slab holds the room a car needs under it, as its carriageway does ("the decks' real
  // heights"); over a tram track it is held by its carriageway's height there, which holds the tram's
  const deckNodes = new Set();
  roads.forEach((r) => { if (r[2] & 2048) for (const id of r[4]) deckNodes.add(id); });
  const below = [];
  roads.forEach((r) => { if (r[2] & (2048 | 32) || r[4].some((id) => deckNodes.has(id))) return; for (let k = 0; k + 1 < r[4].length; k++) below.push([gNodes[r[4][k] * 2], gNodes[r[4][k] * 2 + 1], gNodes[r[4][k + 1] * 2], gNodes[r[4][k + 1] * 2 + 1], Math.max(r[1], 44) / 2, 0]); });
  const heldAt = (x, y) => {
    let need = 0;
    for (const [ax, ay, bx, by, hw] of below) {
      if (Math.min(ax, bx) - hw > x || Math.max(ax, bx) + hw < x || Math.min(ay, by) - hw > y || Math.max(ay, by) + hw < y) continue;
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) > hw) continue;
      const zu = dbt.under(x, y, 30), zt = dbt.top(x, y, 30), room = zu === null || zt === null ? Infinity : zt - zu;
      need = Math.max(need, Math.min(4.5, room));
    }
    return need;
  };
  {
    const STEP = 20, all = offsetPaths(outline(), 200, true);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of all) for (const q of r) { x0 = Math.min(x0, q.X / CM); x1 = Math.max(x1, q.X / CM); y0 = Math.min(y0, q.Y / CM); y1 = Math.max(y1, q.Y / CM); }
    const inAll = (x, y) => { let n = 0; for (const r of all) if (Clipper.Clipper.PointInPolygon({ X: x * CM, Y: y * CM }, r) !== 0) n++; return n % 2 === 1; };
    const inZone = (x, y) => { let n = 0; for (const r of zone) if (Clipper.Clipper.PointInPolygon({ X: x * CM, Y: y * CM }, r) !== 0) n++; return n % 2 === 1; };
    liftField = [STEP];
    let points = 0;
    for (let iy = Math.floor(y0 / STEP); iy <= Math.ceil(y1 / STEP); iy++) {
      let run = null;
      const flush = () => { if (run) { liftField.push(iy, run.ix0, run.h.length, ...run.h); points += run.h.length; run = null; } };
      for (let ix = Math.floor(x0 / STEP); ix <= Math.ceil(x1 / STEP); ix++) {
        if (!inAll(ix * STEP, iy * STEP)) { flush(); continue; }
        // (on the carriageway of a street that meets the deck at its foot, past the foot's mouth: the street's level)
        const h = inZone(ix * STEP, iy * STEP) ? 0 : slabAt(ix * STEP, iy * STEP);
        (run ??= { ix0: ix, h: [] }).h.push(Math.round((h > 0.6 ? Math.max(h, heldAt(ix * STEP, iy * STEP)) : h) * 100));
      }
      flush();
    }
    deckEdgeLog.fieldPoints = points;
  }
  // 4) the houses with a guessed height under the deck, lowered to stand under its underside
  {
    const all = outline();
    const inAll = (x, y) => { let n = 0; for (const r of all) if (Clipper.Clipper.PointInPolygon({ X: x * CM, Y: y * CM }, r) !== 0) n++; return n % 2 === 1; };
    deckEdgeLog.lowered = [];
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const r of all) for (const q of r) { bx0 = Math.min(bx0, q.X / CM); bx1 = Math.max(bx1, q.X / CM); by0 = Math.min(by0, q.Y / CM); by1 = Math.max(by1, q.Y / CM); }
    for (const b of buildings) {
      if (!b.est && !b.canopy) continue;
      const bb = bboxOf(b.outer);
      if (bb[2] < bx0 || bb[0] > bx1 || bb[3] < by0 || bb[1] > by1) continue;
      // (a canopy along a platform, wherever the deck passes over it; a house whose middle stands under the deck)
      const [cx, cy] = centroid(b.outer);
      if (!b.canopy && !inAll(cx, cy)) continue;
      let low = Infinity;
      for (const [x, y] of [...b.outer, [cx, cy]]) if (inAll(x, y)) low = Math.min(low, slabAt(x, y));
      if (low === Infinity) continue;
      const under = Math.round((low - DECK_DEPTH_M - 0.4) * 10) / 10;
      if (b.h <= under) continue;
      deckEdgeLog.lowered.push(`${b.id} ${b.canopy ? 'canopy' : b.kind} ${b.h} m -> ${Math.max(2.5, under)} m`);
      b.h = Math.max(2.5, under); b.mh = Math.min(b.mh, b.h - 0.5);
    }
  }
}
if (dbt) console.log('deck edges and slab from the DBT:', JSON.stringify({ ...deckEdgeLog, span: deckSpanPolys?.length ?? 0 }));
// The car park's bays, as the aerial reference of the Bussa from straight above shows them: rows along the deck beside
// its carriageway, the bays 2.5 by 5 m square to it, a row against the carriageway's side and one along the far parapet
// with the aisle between (below); a bay is kept where all of it lies on the car park (the slab less its footways and
// cycle track). Full at the south end, by Via Ferrari, a few cars in the north half (below). `deckBays`: x, z (dm),
// the bay's axis (milliradians), how often it is taken (per mille). A zebra across the carriageway a third of the way
// from its north end (`deckZebras`: x, z, heading, half width). The bay's axis points the way its car faces: nose to
// the aisle.
const deckBays = [], deckZebras = [];
if (sidePaths.length) {
  // (the car park held 0.6 m in from the slab's outer edge: clear of the parapet's kerb and railing, the lamp posts'
  // line there; against a footway it runs to the footway's kerb)
  const parkWhole = clipTo(sidePaths, unionPaths([...deckWalkPaths, ...deckCyclePaths]), Clipper.ClipType.ctDifference);
  const slab = unionPaths([...sidePaths, ...deckAsphalt.flatMap((p) => [p.outer, ...p.holes].map((r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }))))]);
  const shrink = new Clipper.ClipperOffset(2, 25);
  shrink.AddPaths(slab, Clipper.JoinType.jtMiter, Clipper.EndType.etClosedPolygon);
  const slabIn = new Clipper.Paths();
  shrink.Execute(slabIn, -60);
  const park = clipTo(parkWhole, slabIn, Clipper.ClipType.ctIntersection);
  const inPark = (x, y) => { let n = 0; for (const ring of park) if (Clipper.Clipper.PointInPolygon({ X: Math.round(x), Y: Math.round(y) }, ring) !== 0) n++; return (n & 1) === 1; };
  const bays = [];
  for (const [, w, f, , ids] of roads) {
    if (!(f & 2048)) continue;
    const e = (Math.max(w / 10, 4.4) / 2) * 100; // cm from the centre line to the carriageway's edge
    for (let k = 0; k + 1 < ids.length; k++) {
      const ax = gNodes[ids[k] * 2] * CM, ay = gNodes[ids[k] * 2 + 1] * CM, bx = gNodes[ids[k + 1] * 2] * CM, by = gNodes[ids[k + 1] * 2 + 1] * CM;
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 500) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy, ny = ux;
      // (the rows across the car park where it lies at each point along the deck, every 2.5 m)
      for (const sd of [1, -1]) for (let t = 125; t + 125 <= L; t += 250) {
        const px = ax + ux * t, py = ay + uy * t;
        // (the car park's stretches across, past the slivers left between a footway and the carriageway)
        const runs = [];
        let s0 = -1;
        for (let o = e; o <= e + 6025; o += 25) {
          const isIn = o <= e + 6000 && inPark(px + nx * sd * o, py + ny * sd * o);
          if (isIn && s0 < 0) s0 = o;
          if (!isIn && s0 >= 0) { if (o - 25 - s0 >= 500) runs.push([s0, o - 25]); s0 = -1; }
        }
        // (as the aerial reference has them: 15.5 m across and more, a row along each side and the aisle between; 32 m
        // and more, two rows back to back between them too, with an aisle each side of the pair; narrower, one row
        // against the carriageway's side and the aisle beyond it)
        // (each row with the way its cars face: nose to the aisle, out from the carriageway (1) or back towards it (-1))
        const rows = [];
        for (const [r0, r1] of runs) {
          const W = r1 - r0, mid = (r0 + r1) / 2;
          if (W >= 3200) rows.push([r0 + 250, 1], [mid - 250, -1], [mid + 250, 1], [r1 - 250, -1]);
          else if (W >= 1550) rows.push([r0 + 250, 1], [r1 - 250, -1]);
          else rows.push([r0 + 250, 1]);
        }
        for (const [row, face] of rows) {
          const cx = px + nx * sd * row, cy = py + ny * sd * row;
          let ok = true;
          for (const [p, q] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (!inPark(cx + ux * 120 * p + nx * 245 * q, cy + uy * 120 * p + ny * 245 * q)) { ok = false; break; }
          if (!ok || bays.some(([x, y]) => Math.hypot(x - cx, y - cy) < 230)) continue;
          bays.push([cx, cy, Math.atan2(ny * sd * face, nx * sd * face)]);
        }
      }
    }
  }
  // (south full, north sparse, as in the aerial reference: some 55 cars in the south half, fullest at its south end,
  // and a handful, 6, in the north half; by where the bay lies between the car park's south and north ends)
  const ys = bays.map((b) => b[1]), yS = Math.max(...ys), yN = Math.min(...ys);
  const along = (y) => (yS - y) / (yS - yN || 1), south = bays.filter((b) => along(b[1]) < 0.5), north = bays.length - south.length;
  const k = 55 / (south.reduce((s, b) => s + 1 - 1.2 * along(b[1]), 0) || 1);
  for (const [x, y, h] of bays) {
    const f = along(y), p = f < 0.5 ? Math.min(0.97, k * (1 - 1.2 * f)) : 6 / (north || 1);
    deckBays.push(Math.round(x / CM), Math.round(y / CM), Math.round(h * 1000), Math.round(p * 1000));
  }
  // the zebra: on the longest deck road, a third of its length from its north end
  let best = null;
  roads.forEach((r) => {
    if (!(r[2] & 2048)) return;
    let len = 0;
    for (let k = 0; k + 1 < r[4].length; k++) len += Math.hypot(gNodes[r[4][k + 1] * 2] - gNodes[r[4][k] * 2], gNodes[r[4][k + 1] * 2 + 1] - gNodes[r[4][k] * 2 + 1]);
    if (!best || len > best.len) best = { r, len };
  });
  if (best) {
    const ids = best.r[4], north = gNodes[ids[0] * 2 + 1] < gNodes[ids[ids.length - 1] * 2 + 1] ? ids : [...ids].reverse();
    let want = best.len / 3;
    for (let k = 0; k + 1 < north.length; k++) {
      const ax = gNodes[north[k] * 2], ay = gNodes[north[k] * 2 + 1], bx = gNodes[north[k + 1] * 2], by = gNodes[north[k + 1] * 2 + 1], L = Math.hypot(bx - ax, by - ay);
      if (want <= L) { deckZebras.push(Math.round(ax + ((bx - ax) * want) / L), Math.round(ay + ((by - ay) * want) / L), Math.round(Math.atan2(by - ay, bx - ax) * 1000), Math.round(Math.max(best.r[1], 44) / 2)); break; }
      want -= L;
    }
  }
}
console.log('deck surface:', { carriageway: deckAsphalt.length, side: deckSide.length, walk: deckWalk.length, cycle: deckCycle.length, bays: deckBays.length / 4, carsExpected: Math.round(deckBays.reduce((s, v, i) => s + (i % 4 === 3 ? v / 1000 : 0), 0)), zebras: deckZebras.length / 4 });

// ---------- the stations' sites: their buildings' surveyed forms, their platforms and roofs; the Triennale ----------
// The railway's station buildings stood as one block each at a guessed height (Cadorna's hall 4.5 m for its "one
// level", Porta Garibaldi's 10 m), the stations' platforms are not in the extract at all, and the Triennale (the
// Palazzo dell'Arte, 1933, in exposed brick) stood as a block of flats. The Comune di Milano's topographic database
// (DBT 2020, data-raw/stations/dbt.json, tools/fetch-station-sites.mjs) surveys each building as the volumes it is
// made of (020101 unità volumetrica), each with the height of its top:
//  - a station building, its tower and the Triennale are cut along the volumes of the survey's own building under
//    them, each piece the height of its volume's top over the building's ground (the base of its volumes on the
//    ground), a volume over a portico raised to the portico's ceiling; what of the outline no volume covers keeps its
//    height. The largest piece keeps the building's place in the list, the others go at the end (every look is seeded
//    by it). Cadorna: its hall 4 to 14 m and its office tower 39 to 42 m (OSM: 4.5 and 37.5 m), the tower drawn as
//    the station's (teal panels between bands of windows); Porta Garibaldi: 10.2, 15.5 and 18.9 m (OSM: 10 m guessed); its second hall stands under the
//    Cavalcavia Bussa on its own volumes (3.8 and 4.1 m), and a piece a deck passes over stands under its underside;
//  - the Triennale: its main block 21 to 23.6 m (OSM: 20), its lower drum in the apse 10.7 m, its loggia over the
//    garden a volume over a portico 3.5 to 10.2 m. Its pieces are flat-roofed and listed as exposed brick, the loggia
//    as white stone (`stationSites.brick`, `stone`: src/city/stationSites.ts);
//  - a house whose height is a guess, or that stands under a roof on posts, in the boxes fetched round Cadorna, Porta
//    Garibaldi and the Triennale, takes the survey's height; the Arena Civica's stands, mapped as sloping roofs over
//    nothing, are solid (src/city/canopies.ts counts what holds every slab up);
//  - the platforms: OpenStreetMap's (data-raw/stations/osm.json; the survey draws a platform only where nothing roofs
//    it) at Cadorna and Porta Garibaldi; the Centrale's stand under its shed, which is left as it is. Their top over the
//    track bed is the survey's where it resolves one, else the national standard's 0.55 m (both surveys lay platforms
//    and tracks in one plane); the bed under the station's floor goes with them for a yard sunk to its height
//    (`yardGround`);
//  - the roofs over the platforms take their station's shape: Porta Garibaldi's butterflies, Cadorna's flat roofs with
//    a deep fascia, and Cadorna's canopy over its square (Gae Aulenti's) glazed ridges on red columns
//    (`stationSites.profiles`).
// STATIONS=0: as before.
let stationSites = null;
if (process.env.STATIONS !== '0' && existsSync('data-raw/stations/dbt.json') && existsSync('data-raw/stations/osm.json')) {
  const sites = JSON.parse(readFileSync('data-raw/stations/dbt.json', 'utf8')).sites;
  const osmPlatforms = JSON.parse(readFileSync('data-raw/stations/osm.json', 'utf8')).platforms;
  const triples = (flat) => { const o = []; for (let k = 0; k + 2 < flat.length; k += 3) o.push([flat[k], flat[k + 1], flat[k + 2] / 100]); return o; };
  const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s.length ? s[s.length >> 1] : NaN; };
  const toP = (r) => r.map(([x, y]) => ({ X: x * CM, Y: y * CM }));
  const pathsOf = (outer, holes) => [outer, ...holes].map(toP).map((r, i) => (Clipper.Clipper.Orientation(r) === (i === 0) ? r : r.slice().reverse()));
  const clipped = (subject, clip, type) => {
    const c = new Clipper.Clipper();
    c.AddPaths(subject, Clipper.PolyType.ptSubject, true);
    c.AddPaths(clip, Clipper.PolyType.ptClip, true);
    const tree = new Clipper.PolyTree();
    c.Execute(type, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const out = [];
    const walk = (node) => { for (const ch of node.Childs()) if (!ch.IsHole()) { out.push({ outer: clean(ch.Contour().map((q) => [Math.round(q.X / CM), Math.round(q.Y / CM)])), holes: ch.Childs().map((h) => clean(h.Contour().map((q) => [Math.round(q.X / CM), Math.round(q.Y / CM)]))).filter(Boolean) }); for (const h of ch.Childs()) walk(h); } };
    walk(tree);
    return out.filter((p) => p.outer && Math.abs(area2(p.outer)) / 200 >= 8);
  };
  const areaOf = (p) => (Math.abs(area2(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(area2(h)), 0)) / 200;
  const log = { pieces: [], platforms: [], loggia: null };
  // (where a deck passes over a piece: its lowest top over it, so the piece stands under its underside)
  const deckSegs = [];
  for (const [, w, f, , ids] of roads) if (f & 2048) for (let k = 0; k + 1 < ids.length; k++) deckSegs.push([gNodes[ids[k] * 2], gNodes[ids[k] * 2 + 1], gNodes[ids[k + 1] * 2], gNodes[ids[k + 1] * 2 + 1], lift.get(ids[k]) ?? 0, lift.get(ids[k + 1]) ?? 0, (Math.max(w / 10, 4.4) / 2) * 10]);
  const deckOverPiece = (outer) => {
    let h = Infinity;
    for (const [ax, ay, bx, by, ha, hb, hw] of deckSegs) {
      const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 20));
      for (let q = 0; q <= n; q++) {
        const t = q / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
        if (inside([x, y], outer) || outer.some((p) => Math.hypot(p[0] - x, p[1] - y) < hw)) h = Math.min(h, ha + (hb - ha) * t);
      }
    }
    return h;
  };
  // 1) the buildings, cut along the survey's volumes: the site, the OSM way (or relation + 1e10), and the survey's
  // building(s) under it (cediuv): a part first, so the outline it stands in keeps the volumes the part does not take
  const CUTS = [
    ['cadorna', 752732742, /^EDIFC_1897$/, 'Cadorna, its tower'],
    ['cadorna', 291667903, /^EDIFC_1897$/, 'Cadorna, its hall'],
    ['garibaldi', 27638654, /^EDIFC_14436$/, 'Porta Garibaldi, its station building'],
    ['garibaldi', 251066029, /^EDIFC_14436$/, 'Porta Garibaldi, its hall under the Bussa'],
    ['triennale', 7828254 + 1e10, /^EDIFC_13467$/, 'the Triennale'],
    ['triennale', 18237421 + 1e10, /^EDIFC_13467$/, 'the Triennale, its loggia'],
  ].filter(portaNuova.keepsCut);
  const taken = new Set();
  const brick = new Set(), stone = new Set();
  for (const [site, id, ed, label] of CUTS) {
    const S = sites[site];
    const own = buildings.filter((b) => b.id === id);
    if (!S || !own.length) { log.pieces.push(`${label}: not found`); continue; }
    for (const b of own) {
      const bb = bboxOf(b.outer);
      // (the Triennale's loggia takes only the volume over its portico: its outline in OSM runs into the main block)
      const vols = S.volumes.filter((v) => ed.test(v.ed) && !taken.has(v.id) && (id !== 18237421 + 1e10 || v.por !== '01')).map((v) => ({ ...v, rs: v.rings.map(triples) }))
        .filter((v) => v.rs[0].length >= 3 && v.rs[0].some(([x, y]) => x >= bb[0] - 10 && x <= bb[2] + 10 && y >= bb[1] - 10 && y <= bb[3] + 10));
      if (!vols.length) { log.pieces.push(`${label}: no volume of the survey under it`); continue; }
      const ground = median(vols.filter((v) => v.por === '01').map((v) => v.rs[0][0][2]));
      const g = Number.isFinite(ground) ? ground : median(vols.map((v) => v.rs[0][0][2]));
      const whole = pathsOf(b.outer, b.holes);
      const pieces = [];
      let rest = [{ outer: b.outer, holes: b.holes }];
      for (const v of vols) {
        const vp = pathsOf(v.rs[0].map(([x, y]) => [x, y]), v.rs.slice(1).map((r) => r.map(([x, y]) => [x, y])));
        const got = clipped(whole, vp, Clipper.ClipType.ctIntersection);
        if (!got.length) continue;
        // (a part takes the volumes it stands on for itself: the outline it stands in is not cut along them again)
        if (b.isPart && got.reduce((t, p) => t + areaOf(p), 0) >= 0.5 * Math.abs(area2(v.rs[0])) / 200) taken.add(v.id);
        // (its top over the building's ground; a volume on the ground stands on it, the ground falling 2 m across
        // the Triennale's site, and one over a portico or cantilevered out from its own base)
        const h = Math.round((v.qe - g) * 10) / 10, mh = v.por === '01' ? 0 : Math.max(0, Math.round((v.qe - v.av - g) * 10) / 10);
        for (const p of got) pieces.push({ ...p, h, mh: mh >= 1 ? mh : 0, vol: v.id });
        rest = clipped(rest.flatMap((p) => pathsOf(p.outer, p.holes)), vp, Clipper.ClipType.ctDifference);
      }
      if (!pieces.length) continue;
      for (const p of rest) pieces.push({ ...p, h: b.h, mh: b.mh, vol: 0 });
      pieces.sort((p, q) => areaOf(q) - areaOf(p));
      const before = `${b.h} m${b.est ? ' (guessed)' : ''}`;
      const made = pieces.map((p, k) => {
        let h = p.h;
        const cap = deckOverPiece(p.outer) - DECK_DEPTH_M - 0.4;
        if (h > cap && cap >= 3) h = Math.round(cap * 10) / 10;
        const piece = k === 0 ? b : { ...b };
        Object.assign(piece, { outer: orient(p.outer, true), holes: p.holes.map((r) => orient(r, false)), h: Math.max(h, p.mh + 2.5), mh: p.mh, est: p.vol ? false : b.est });
        // (a piece of a roof on posts the survey has a volume under is a building: on the ground, or over a portico from
        // the portico's ceiling)
        if (p.vol && piece.canopy) piece.canopy = false;
        // (the Triennale's brick; its loggia over the garden is an arcade of white stone)
        if (site === 'triennale') { piece.flatRoof = true; if (id === 18237421 + 1e10) { piece.wall = 0xe4ddd0; stone.add(piece); } else brick.add(piece); }
        // (Cadorna's tower is the station's own, teal panels between its bands of windows over a glazed hall: drawn as
        // the station, not as a block of flats with shutters)
        if (id === 752732742) piece.station = buildings.find((q) => q.id === 291667903)?.station ?? piece.station;
        return piece;
      });
      buildings.push(...made.slice(1));
      log.pieces.push(`${label} ${b.id}: ${before} -> ${made.map((p) => `${p.mh ? `${p.mh}-` : ''}${p.h} m`).join(', ')} (${made.length} pieces, ground ${g.toFixed(2)} m)`);
    }
  }
  // 1a) a "roof" part that is a slope from the ground (a skillion whose roof is most of its height, no min_height):
  // the Arena Civica's stands, 24 parts of 5 m with a roof 4 m high, stood as a ring of flat slabs at 5 m. They are the
  // stands themselves: solid, at their mean height
  {
    const stands = [];
    for (const w of ways.values()) {
      const t = w.tags;
      if (!t || (t['building:part'] ?? t.building) !== 'roof' || t['roof:shape'] !== 'skillion' || num(t.min_height) > 0) continue;
      const hh = num(t.height), rh = num(t['roof:height']);
      if (hh > 0 && rh >= 0.6 * hh) stands.push([w.id, hh - rh / 2]);
    }
    let n = 0;
    for (const [id, h] of stands) for (const b of buildings) if (b.id === id && b.canopy) { b.canopy = false; b.h = Math.round(h * 10) / 10; b.mh = 0; b.flatRoof = true; n++; }
    if (n) log.pieces.push(`stands drawn as slopes of roof: ${n}, now solid at their mean height`);
  }
  // 1c) a house whose height is a guess, or that stands under a roof on posts, within the boxes the survey was fetched
  // for, takes the height of the survey's volumes in it (the tallest of those it holds half of, over their own ground):
  // a kiosk on Viale Emilio Alemagna, "retail" of 50 m2, stood 12 m tall beside the Triennale, a little tower in the
  // park; a shed of 4.5 m under Cadorna's canopy over its square (the survey's 3.5 m) put its tiles through the glass
  {
    // (not round the Centrale, whose grand hall is left as it stands)
    const near = ['cadorna', 'garibaldi', 'triennale', 'alemagna'].map((k) => sites[k]).filter(Boolean);
    const boxes = near.map((S) => S.volumesBox?.map((v) => v * 10)).filter(Boolean);
    const vols = near.flatMap((S) => (S.volumes ?? []).filter((v) => v.por === '01').map((v) => ({ v, r: triples(v.rings[0]) }))).filter(({ r }) => r.length >= 3);
    const roofs = buildings.filter((q) => q.canopy).map((q) => ({ q, bb: bboxOf(q.outer) }));
    const underRoof = (b, bb) => {
      const over = roofs.filter(({ bb: r }) => r[0] < bb[2] && r[2] > bb[0] && r[1] < bb[3] && r[3] > bb[1]);
      if (!over.length) return false;
      const got = clipped(pathsOf(b.outer, b.holes), unionPaths(over.flatMap(({ q }) => pathsOf(q.outer, q.holes))), Clipper.ClipType.ctIntersection);
      return got.reduce((t, p) => t + areaOf(p), 0) >= 0.3 * areaOf({ outer: b.outer, holes: b.holes });
    };
    for (const b of buildings) {
      if (b.canopy || b.mh > 0 || b.station !== undefined) continue;
      const bb = bboxOf(b.outer), c = centroid(b.outer);
      if (!boxes.some((x) => c[0] >= x[0] && c[0] <= x[2] && c[1] >= x[1] && c[1] <= x[3])) continue;
      const roofed = !b.est && underRoof(b, bb);
      if (!b.est && !roofed) continue;
      let best = 0;
      for (const { v, r } of vols) {
        if (!r.some(([x, y]) => x >= bb[0] - 5 && x <= bb[2] + 5 && y >= bb[1] - 5 && y <= bb[3] + 5)) continue;
        const got = clipped(pathsOf(b.outer, b.holes), pathsOf(r.map(([x, y]) => [x, y]), []), Clipper.ClipType.ctIntersection);
        if (got.reduce((t, p) => t + areaOf(p), 0) >= 0.5 * Math.abs(area2(r)) / 200) best = Math.max(best, v.av);
      }
      if (best >= 2.5) { log.pieces.push(`a ${roofed ? 'house under a roof on posts' : 'guessed house'} ${b.id} (${b.use || b.kind}): ${b.h} m -> ${best.toFixed(1)} m, the survey's`); b.h = Math.round(best * 10) / 10; b.est = false; }
    }
  }
  // 2) the platforms at Cadorna and Porta Garibaldi
  const platformsOut = [], platformRings = {};
  for (const site of ['cadorna', 'garibaldi']) {
    const S = sites[site];
    if (!S?.tracks) continue;
    const track = [];
    for (const t of S.tracks) for (const p of t.paths) track.push(...triples(p));
    const nearTrack = (x, y, d) => { let best = null, bd = d; for (const q of track) { const e = Math.hypot(q[0] - x, q[1] - y); if (e < bd) { bd = e; best = q; } } return best; };
    // (the survey's platforms against its tracks: each platform vertex less the nearest track point within 6 m)
    const diffs = [];
    for (const p of S.platforms) for (const r of p.rings) for (const [x, y, z] of triples(r)) { const q = nearTrack(x, y, 60); if (q) diffs.push(z - q[2]); }
    const surveyed = median(diffs);
    const top = surveyed >= 0.2 && surveyed <= 1.2 ? Math.round(surveyed * 100) / 100 : 0.55;
    const floor = median(S.volumes.filter((v) => v.por === '01' && (site === 'cadorna' ? v.ed === 'EDIFC_1897' : v.ed === 'EDIFC_14436')).map((v) => triples(v.rings[0])[0][2]));
    // (the map's ground there: the survey's spot heights on the ground round the yard, the streets' level)
    const datum = median(S.spots.map((q) => q.p[2] / 100));
    const [x0, y0, x1, y1] = S.yard.map((v) => v * 10);
    let n = 0;
    const bedsAll = [];
    const siteRings = (platformRings[site] = []);
    for (const p of osmPlatforms) {
      const r = [];
      for (let k = 0; k + 1 < p.ring.length; k += 2) r.push([p.ring[k], p.ring[k + 1]]);
      const c = centroid(r);
      if (c[0] < x0 || c[0] > x1 || c[1] < y0 || c[1] > y1) continue;
      const ring = clean(orient(r, true));
      if (!ring) continue;
      siteRings.push(ring);
      const beds = ring.map(([x, y]) => nearTrack(x, y, 120)).filter(Boolean).map((q) => q[2]);
      const bed = Math.round(median(beds) * 100);
      bedsAll.push(bed / 100);
      // (its top in bands, each a set of polygons in cm: the white edge 0.4 m wide, the yellow line 0.12 m wide 0.9 m
      // in, the paving between; and its outline, for its sides)
      const outline = pathsOf(ring, []);
      const inset = (d) => offsetPaths(outline, -d * 100, true);
      const cut = (a, b) => { const c = new Clipper.Clipper(); c.AddPaths(a, Clipper.PolyType.ptSubject, true); c.AddPaths(b, Clipper.PolyType.ptClip, true); const o = new Clipper.Paths(); c.Execute(Clipper.ClipType.ctDifference, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero); return o; };
      const line = cut(inset(0.9), inset(1.02));
      const bands = [[0, outline], [1, cut(inset(0.4), line)], [2, cut(outline, inset(0.4))], [3, line]];
      platformsOut.push(Math.round(top * 100), Number.isFinite(bed) ? bed : 0, Math.round(datum * 100), bands.length);
      for (const [kind, paths] of bands) {
        // (as polygons: each outer ring with the holes inside it)
        const c = new Clipper.Clipper();
        c.AddPaths(paths, Clipper.PolyType.ptSubject, true);
        const tree = new Clipper.PolyTree();
        c.Execute(Clipper.ClipType.ctUnion, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
        const polys = [];
        const walk = (node) => { for (const ch of node.Childs()) if (!ch.IsHole()) { polys.push([ch.Contour(), ...ch.Childs().map((h) => h.Contour())].filter((r) => r.length >= 3)); for (const h of ch.Childs()) walk(h); } };
        walk(tree);
        const kept = polys.filter((rs) => rs.length && Math.abs(Clipper.Clipper.Area(rs[0])) >= 0.05 * 1e4);
        platformsOut.push(kind, kept.length);
        for (const rs of kept) { platformsOut.push(rs.length); for (const r of rs) platformsOut.push(r.length, ...r.flatMap((q) => [q.X, q.Y])); }
      }
      n++;
    }
    log.platforms.push(`${site}: ${n} platforms, ${top} m over the bed (${Number.isFinite(surveyed) ? `the survey's ${surveyed.toFixed(2)} m` : 'none surveyed'}${top === 0.55 ? ', the standard taken' : ''}), the track bed by them at ${median(bedsAll).toFixed(2)} m, the station's floor at ${floor.toFixed(2)} m, the streets round at ${datum.toFixed(2)} m`);
  }
  // 3) the roofs' shapes (src/city/canopies.ts, Profile): a roof on posts over a station's platforms (a quarter of it
  // or more) is its platform roof, at Porta Garibaldi a butterfly (1), at Cadorna flat with a deep fascia (2); Cadorna's
  // canopy over its square (Gae Aulenti's, 2000) glazed ridges on red columns (3)
  const profiled = [];
  for (const b of buildings) {
    if (!b.canopy) continue;
    if (b.id === 234309657) { profiled.push([b, 3]); continue; }
    for (const site of ['garibaldi', 'cadorna']) {
      const yard = sites[site]?.yard, rs = platformRings[site] ?? [];
      const c = centroid(b.outer);
      if (!yard || !rs.length || c[0] < yard[0] * 10 || c[0] > yard[2] * 10 || c[1] < yard[1] * 10 || c[1] > yard[3] * 10) continue;
      const over = clipped(pathsOf(b.outer, b.holes), unionPaths(rs.flatMap((r) => pathsOf(r, []))), Clipper.ClipType.ctIntersection);
      if (over.reduce((t, p) => t + areaOf(p), 0) >= 0.25 * areaOf({ outer: b.outer, holes: b.holes })) { profiled.push([b, site === 'garibaldi' ? 1 : 2]); break; }
    }
  }
  log.platforms.push(`roofs shaped: ${profiled.filter((p) => p[1] === 1).length} butterflies at Porta Garibaldi, ${profiled.filter((p) => p[1] === 2).length} platform roofs at Cadorna, ${profiled.filter((p) => p[1] === 3).length} glazed canopy`);
  // (the buildings by themselves: their indices are taken when the list is final, at the output)
  stationSites = { platforms: platformsOut, brick, stone, profiled };
  console.log('the stations\' sites:');
  for (const l of [...log.pieces, ...log.platforms]) console.log('  ' + l);
}

// ---------- what OSM maps as a building and is none ----------
// (an advertising screen mapped as a building, building=service with advertising=screen, relation 9386691, stood as a
// house of 5 m, tiled and eight-sided, on the island in the drop-off loop under Torre UniCredit, the stop of the trips
// to it; the city's survey (DBT 2020) has no volume there, though it has the kiosks and sheds. A screen is not a house,
// so it is not drawn as one: it goes, and the last house in the list takes its place, so no other house's look, seeded
// by its place in the list, changes. SCREENS=0: as before.)
if (process.env.SCREENS !== '0') {
  const screens = new Set(buildingPolys.filter((b) => b.tags.advertising).map((b) => b.id));
  for (let k = buildings.length - 1; k >= 0; k--) {
    if (!screens.has(buildings[k].id)) continue;
    console.log(`not a house: ${buildings[k].id} at ${centroid(buildings[k].outer).map((v) => (v / 10).toFixed(0)).join(',')}, an advertising screen`);
    const last = buildings.pop();
    if (k < buildings.length) buildings[k] = last;
  }
}

portaNuova.late();

// (the houses opened over the passages stand whole again, and their openings are written with them: per opening, the
// house's index, the clearance tagged (dm, 0 none), and the passage's floor within the house, a ring of dm points)
const passageOut = [];
if (passageOpen.length) {
  for (let k = buildings.length - 1; k >= 0; k--) if (buildings[k].passagePiece) buildings.splice(k, 1);
  for (const { b } of passageOpen) if (b.passageWhole) { Object.assign(b, b.passageWhole); delete b.passageWhole; }
  const at = new Map(buildings.map((b, i) => [b, i]));
  for (const { b, rings, clear } of passageOpen) {
    const i = at.get(b);
    if (i === undefined) { console.log('  a passage\'s house was lost:', b.id); continue; }
    for (const r of rings) passageOut.push(i, Math.round(clear * 10), r.length, ...r.flat());
  }
}

// ---------- the edicole ----------
// A candidate edicola (see "small buildings' heights from the city's survey") that stands free, no other house within
// 0.6 m of it, and by a street, its middle within 8 m of a drivable street's side, is drawn as the city's edicola, the
// street kit's (src/render/streetLife.ts), in place of a box: kind 6, TINY_H high, flat. Piazza Filippo Meda's, at the
// corner of the crossings, is one (an untagged house of 8 m2 the survey has no volume for).
if (newsstands.size) {
  const near = (p, ring) => {
    let best = Infinity;
    for (let k = 0; k < ring.length; k++) {
      const [ax, ay] = ring[k], [bx, by] = ring[(k + 1) % ring.length], vx = bx - ax, vy = by - ay;
      const t = Math.max(0, Math.min(1, ((p[0] - ax) * vx + (p[1] - ay) * vy) / (vx * vx + vy * vy || 1)));
      best = Math.min(best, Math.hypot(ax + vx * t - p[0], ay + vy * t - p[1]));
    }
    return best;
  };
  const ground = buildings.filter((b) => b.mh < 4.5 && !b.canopy).map((b) => ({ b, bb: bboxOf(b.outer) }));
  const drawn = [];
  for (const b of buildings) {
    if (!newsstands.has(b.id) || b.mh >= 4.5) continue;
    const bb = bboxOf(b.outer), c = centroid(b.outer);
    // (dm: 0.6 m)
    const free = !ground.some((o) => o.b !== b && o.bb[0] <= bb[2] + 6 && o.bb[2] >= bb[0] - 6 && o.bb[1] <= bb[3] + 6 && o.bb[3] >= bb[1] - 6
      && (b.outer.some((p) => near(p, o.b.outer) < 6 || inside(p, o.b.outer)) || o.b.outer.some((p) => near(p, b.outer) < 6 || inside(p, b.outer))));
    let street = false;
    for (const [, w, f, , ids] of roads) {
      if (street || f & (32 | 2048)) continue;
      for (let k = 0; k + 1 < ids.length && !street; k++) {
        const ax = gNodes[ids[k] * 2], ay = gNodes[ids[k] * 2 + 1], vx = gNodes[ids[k + 1] * 2] - ax, vy = gNodes[ids[k + 1] * 2 + 1] - ay;
        const t = Math.max(0, Math.min(1, ((c[0] - ax) * vx + (c[1] - ay) * vy) / (vx * vx + vy * vy || 1)));
        if (Math.hypot(ax + vx * t - c[0], ay + vy * t - c[1]) - w / 2 <= 80) street = true;
      }
    }
    if (!free || !street) continue;
    b.edicola = true; b.h = Math.min(b.h, TINY_H); b.flatRoof = true;
    drawn.push(`${b.id} ${centroid(b.outer).map((v) => (v / 10).toFixed(1)).join(',')} ${b.use}`);
  }
  console.log(`edicole: ${drawn.length} of ${newsstands.size} candidates stand free by a street`);
  for (const l of drawn) console.log('  edicola', l);
}

// ---------- no two buildings' walls in one plane ----------
// Two buildings whose walls run on one line, facing the same way, for a metre or more at heights both stand at, draw
// those walls on top of each other and they flicker (a glass front over another's plaster, in patches). The pass
// before this one takes out what is a duplicate by its area; walls alone it does not see: a part laid along its
// building's outline, a block drawn over another's corner, an outline and the part that is all of it but taller.
// Of each such pair: one that stands wholly inside the other's volume (nine tenths of its footprint, no taller, no
// lower) is hidden and goes, its place given to the last building (as Porta Nuova's do: a house's look is seeded by its
// place); otherwise the one more inside the other has its walls drawn 8 cm in (flag 32, as a part inside an outline
// that is still drawn), so its own stand just behind the other's. A pair one of which is already drawn in is apart.
// COPLANAR=0: as before.
{
  const TOL = 0.3, MIN = 10, ANG = Math.sin((1.5 * Math.PI) / 180); // dm, dm
  const items = buildings.map((b) => ({ b, inset: !!(b.isPart && b.host && b.host.keptWithParts), a: Math.abs(area2(b.outer)) / 2 }));
  const G = 80, grid = new Map();
  let wallId = 0;
  items.forEach((it, n) => {
    for (const ring of [it.b.outer, ...it.b.holes]) for (let k = 0; k < ring.length; k++) {
      const [ax, ay] = ring[k], [bx, by] = ring[(k + 1) % ring.length];
      if (Math.hypot(bx - ax, by - ay) < MIN) continue;
      const s = [n, ax, ay, bx, by, wallId++];
      for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++) for (let gy = Math.floor(Math.min(ay, by) / G); gy <= Math.floor(Math.max(ay, by) / G); gy++) { const key = gx * 100003 + gy; let l = grid.get(key); if (!l) grid.set(key, (l = [])); l.push(s); }
    }
  });
  const pairs = new Map(), met = new Set();
  for (const l of grid.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const p = l[i], q = l[j];
    if (p[0] === q[0]) continue;
    // (a pair of walls once, however many cells they share)
    const pk = p[5] < q[5] ? p[5] * 1e7 + q[5] : q[5] * 1e7 + p[5];
    if (met.has(pk)) continue;
    met.add(pk);
    const A = items[p[0]].b, B = items[q[0]].b;
    if (Math.min(A.h, B.h) - Math.max(A.mh, B.mh) <= 0.3) continue;
    const dx = p[3] - p[1], dy = p[4] - p[2], L = Math.hypot(dx, dy), ex = q[3] - q[1], ey = q[4] - q[2], M = Math.hypot(ex, ey);
    const ux = dx / L, uy = dy / L;
    // (one line, one way round: both buildings on the same side of it, outer rings and courtyards as they wind)
    if (Math.abs(ux * (ey / M) - uy * (ex / M)) > ANG || ux * ex + uy * ey <= 0) continue;
    if (Math.abs((q[1] - p[1]) * -uy + (q[2] - p[2]) * ux) > TOL || Math.abs((q[3] - p[1]) * -uy + (q[4] - p[2]) * ux) > TOL) continue;
    const t1 = (q[1] - p[1]) * ux + (q[2] - p[2]) * uy, t2 = (q[3] - p[1]) * ux + (q[4] - p[2]) * uy;
    const lap = Math.min(L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
    if (lap < MIN) continue;
    const key = Math.min(p[0], q[0]) * 1e6 + Math.max(p[0], q[0]);
    pairs.set(key, (pairs.get(key) ?? 0) + lap);
  }
  const log = { pairs: 0, apart: 0, hidden: 0, drawnIn: 0, both: 0 };
  const gone = new Set();
  if (process.env.COPLANAR !== '0') for (const [key, lap] of pairs) {
    const ia = Math.floor(key / 1e6), ib = key % 1e6, A = items[ia], B = items[ib];
    log.pairs++;
    if (gone.has(A) || gone.has(B)) continue;
    if (A.inset !== B.inset) { log.apart++; continue; }
    const c = new Clipper.Clipper();
    c.AddPath(A.b.outer.map(([x, y]) => ({ X: x, Y: y })), Clipper.PolyType.ptSubject, true);
    c.AddPath(B.b.outer.map(([x, y]) => ({ X: x, Y: y })), Clipper.PolyType.ptClip, true);
    const o = new Clipper.Paths();
    c.Execute(Clipper.ClipType.ctIntersection, o, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    const inter = o.reduce((t, r) => t + Math.abs(Clipper.Clipper.Area(r)), 0);
    const fa = inter / (A.a || 1), fb = inter / (B.a || 1);
    // (the one more inside the other, and that other; of two on one footprint, the lower)
    const [X, Y, fx] = fa >= 0.9 && fb >= 0.9 ? (A.b.h <= B.b.h ? [A, B, fa] : [B, A, fb]) : fa >= fb ? [A, B, fa] : [B, A, fb];
    if (fx >= 0.9 && X.b.h <= Y.b.h + 0.3 && X.b.mh >= Y.b.mh - 0.3 && !X.b.station && !X.b.canopy) { gone.add(X); log.hidden++; console.log(`coplanar walls: ${X.b.id} ${X.b.h} m inside ${Y.b.id} ${Y.b.h} m (${Math.round(lap / 10)} m of wall): hidden, goes`); continue; }
    if (X.inset) { log.both++; continue; }
    X.inset = true; X.b.drawnIn = true; log.drawnIn++;
    console.log(`coplanar walls: ${X.b.id} ${X.b.h} m along ${Y.b.id} ${Y.b.h} m (${Math.round(lap / 10)} m of wall, ${Math.round(fx * 100)} % of it inside): drawn 8 cm in`);
  }
  for (let k = buildings.length - 1; k >= 0; k--) if (gone.has(items[k])) { const last = buildings.pop(); if (k < buildings.length) buildings[k] = last; }
  console.log('buildings with walls in one plane:', log);
}

// ---------- serialise ----------
const flatRing = (r) => r.flat();
const bOut = { c: [], o: [], h: [], m: [], w: [], r: [], k: [], n: [] };
// b.o: per building: [vertexStart, outerCount, holeCount, ...holeCounts] encoded as separate arrays
const bRings = [];
// the station buildings: their index among the buildings and the name they bear
const stationsOut = [];
for (const b of buildings) {
  if (b.station !== undefined) stationsOut.push({ b: bOut.h.length, name: b.station, ...(b.grand ? { grand: true } : {}) });
  const start = bOut.c.length / 2;
  bOut.c.push(...flatRing(b.outer));
  const hc = [];
  for (const h of b.holes) { bOut.c.push(...flatRing(h)); hc.push(h.length); }
  bRings.push(start, b.outer.length, hc.length, ...hc);
  bOut.h.push(Math.round(b.h * 10));
  bOut.m.push(Math.round(b.mh * 10));
  bOut.w.push(b.wall);
  bOut.r.push(b.roof);
  const kind = b.edicola ? 6 : b.canopy ? 5 : /church|cathedral|basilica|chapel/.test(b.kind) ? 1 : /castle|palace|historic|fort/.test(b.kind) ? 4 : /train_station|transportation/.test(b.kind) ? 2 : b.h > 60 ? 3 : 0;
  // bit 32: walls drawn 8 cm in: a part standing inside an outline that is still drawn, or a building whose walls would
  // lie in one plane with another's (above)
  bOut.k.push(kind + (b.est ? 8 : 0) + (b.isPart ? 16 : 0) + ((b.isPart && b.host && b.host.keptWithParts) || b.drawnIn ? 32 : 0) + (b.flatRoof ? 64 : 0) + (b.modern ? 128 : 0));
}
// (the measured ridge over the ground, dm, and the roof's kind as seen: 0 flat, 1 mono, 2 gable, 3 hip, 4 pitched and
// many-winged, 5 dome; 0 and 255 where a building was not measured or keeps its own rules)
const bRidge = GOOGLE ? buildings.map((b) => (b.ridge ? Math.round(b.ridge * 10) : 0)) : null, bRoofForm = GOOGLE ? buildings.map((b) => b.roofForm ?? 255) : null;
const aOut = { k: [], c: [], rings: [] };
for (const a of areas) {
  aOut.k.push(a.kind);
  const start = aOut.c.length / 2;
  aOut.c.push(...flatRing(a.outer));
  const hc = [];
  for (const h of a.holes) { aOut.c.push(...flatRing(h)); hc.push(h.length); }
  aOut.rings.push(start, a.outer.length, hc.length, ...hc);
}
const rOut = [];
for (const [cls, w, f, n, ids] of roads) rOut.push(cls, w, f, n, ids.length, ...ids);
// ---------- turn bans: [fromRoad, viaNode, toRoad, only] (only = 1 for only_* turns) ----------
const bans = [];
const banLog = { relations: 0, kept: 0, viaWay: 0, conditional: 0, notInMap: 0, notAtVia: 0 };
if (RULES) {
  const rel = JSON.parse(readFileSync('data-raw/restrictions/restrictions.json', 'utf8')).elements;
  const roadsOfWay = new Map();
  roadWay.forEach((id, i) => { const l = roadsOfWay.get(id); if (l) l.push(i); else roadsOfWay.set(id, [i]); });
  for (const r of rel) {
    banLog.relations++;
    const t = r.tags ?? {};
    const kind = t.restriction ?? t['restriction:motorcar'];
    if (!kind || !/^(no|only)_/.test(kind)) { banLog.conditional++; continue; }
    const via = r.members.filter((m) => m.role === 'via'), from = r.members.filter((m) => m.role === 'from'), to = r.members.filter((m) => m.role === 'to');
    if (via.length !== 1 || via[0].type !== 'node') { banLog.viaWay++; continue; }
    const v = nodeIndex.get(via[0].ref);
    if (v === undefined) { banLog.notInMap++; continue; }
    let any = false;
    for (const f of from) for (const tt of to) {
      for (const fr of roadsOfWay.get(f.ref) ?? []) for (const tr of roadsOfWay.get(tt.ref) ?? []) {
        // both ways must touch the via node
        if (!roads[fr][4].includes(v) || !roads[tr][4].includes(v)) { banLog.notAtVia++; continue; }
        bans.push(fr, v, tr, kind.startsWith('only_') ? 1 : 0); any = true;
      }
    }
    if (any) banLog.kept++; else banLog.notInMap++;
  }
  const lim = { limited: 0, noCars: 0, oneLane: 0, busFwd: 0, busBack: 0, at30: 0, at50: 0, untagged: 0 };
  for (const [, , f] of roads) {
    if (f & 64) lim.limited++; if (f & 128) lim.noCars++; if (f & 256) lim.oneLane++; if (f & 512) lim.busFwd++; if (f & 1024) lim.busBack++;
    const k = (f >> 16) & 255; if (!k) lim.untagged++; else if (k <= 30) lim.at30++; else lim.at50++;
  }
  console.log('road rules:', lim, 'turn bans:', banLog, 'entries', bans.length / 4);
}
const pOut = [];
for (const [w, pts] of paths) pOut.push(w, pts.length / 2, ...pts);
const tOut = [];
for (const pts of trams) tOut.push(pts.length / 2, ...pts);

const [minX, minY] = project(BBOX.n, BBOX.w);
const [maxX, maxY] = project(BBOX.s, BBOX.e);

// ---------- the ground: the city's real heights (tools/lib/ground.mjs) ----------
// Milan is not flat: it falls gently from north to south, its streets dip under bridges and into underpasses, its
// canals lie below their banks. The Comune di Milano's topographic database (DBT 2020) surveys all of it in 3D, and
// the city stands on a field of those heights (`ground`): its streets, kerbs, tram beds and squares lie on it, its
// houses stand on it, each on a plinth down to its lowest corner, and its cars drive on it (src/sim/ground.ts). The
// whole box's survey is data-raw/dbt/ground.json (node tools/fetch-dbt-ground.mjs); without it the field is built from
// what the repository holds of the survey, the Cavalcavia Bussa's box and the stations' sites, and is level elsewhere.
// The decks and the tunnels are levels of their own: the survey is kept off them. Along the other streets the ground
// is held to the street's own level. GROUND=0: a flat city, as before;
// GROUND=sample: the repository's survey even where the whole box's is fetched; GROUND_TEST=<m>: a made-up relief of
// that amplitude on top, for reviewing the drawing on slopes, never for a map that is kept.
let ground = null, groundVolumes = null;
if (process.env.GROUND !== '0') {
  const full = existsSync('data-raw/dbt/ground.json') && process.env.GROUND !== 'sample';
  const layers = full ? JSON.parse(readFileSync('data-raw/dbt/ground.json', 'utf8')).layers
    : sampleLayers(existsSync('data-raw/dbt/bussa.json') ? JSON.parse(readFileSync('data-raw/dbt/bussa.json', 'utf8')) : null, existsSync('data-raw/stations/dbt.json') ? JSON.parse(readFileSync('data-raw/stations/dbt.json', 'utf8')) : null);
  // (a road's segments with half its width, dm: the decks and the tunnels at least 4.4 m wide; flag 0, the other streets)
  const segs = (flag) => {
    const o = [];
    roads.forEach(([, w, f, , ids]) => { if (flag ? !(f & flag) : f & (2048 | 32)) return; for (let k = 0; k + 1 < ids.length; k++) o.push([gNodes[ids[k] * 2], gNodes[ids[k] * 2 + 1], gNodes[ids[k + 1] * 2], gNodes[ids[k + 1] * 2 + 1], (flag ? Math.max(w, 44) : w) / 2]); });
    return o;
  };
  const water = [
    ...areas.filter((a) => a.kind === AREA.water).map((a) => ({ rings: [a.outer] })),
    ...paths.filter(([w]) => w < 0).map(([w, pts]) => ({ line: pts, width: -w / 10 })),
  ];
  const test = Number(process.env.GROUND_TEST) || 0;
  const f = buildGroundField({ bounds: [minX, minY, maxX, maxY], layers, decks: segs(2048), tunnels: segs(32), streets: segs(0), water, sample: !full, test,
    source: full ? 'Comune di Milano, DBT 2020 (CC BY): the whole box' : 'Comune di Milano, DBT 2020 (CC BY): the Cavalcavia Bussa and the stations only, level elsewhere' });
  if (f) {
    ground = f.block;
    groundVolumes = layers.volumes;
    console.log('the ground:', JSON.stringify(f.stats));
    if (test) console.warn(`GROUND_TEST=${test}: a made-up relief is in this map; rebuild without it before keeping the map`);
  } else console.log('the ground: no survey, the city is flat');
}

const out = {
  v: 1,
  attribution: '© OpenStreetMap contributors, ODbL 1.0',
  extracted: raw.osm3s?.timestamp_osm_base,
  origin: [LAT0, LON0],
  bounds: [minX, minY, maxX, maxY],
  names,
  graph: { ...(RULES ? { nodes: gNodes, roads: rOut, bans } : { nodes: gNodes, roads: rOut }), lift: [...lift].flatMap(([id, h]) => [id, Math.round(h * 10)]), ...(liftField ? { liftField } : {}), ...(deckSpanPolys ? { deckSpan: packPolys(deckSpanPolys) } : {}), ...(roadNarrowed ? { narrowed: roadNarrowed } : {}) },
  buildings: { coords: bOut.c, rings: bRings, height: bOut.h, minHeight: bOut.m, wall: bOut.w, roof: bOut.r, kind: bOut.k, stations: stationsOut },
  areas: { kind: aOut.k, coords: aOut.c, rings: aOut.rings },
  furniture,
  asphalt: { ...packPolys(asphalt), under: packPolys(under), deck: packPolys(deckAsphalt), deckSide: packPolys(deckSide), deckWalk: packPolys(deckWalk), deckCycle: packPolys(deckCycle), deckBays, deckZebras },
  sidewalk: packPolys(sidewalk),
  footways: packPolys(footways),
  paths: pOut,
  trams: tOut,
  surfaces: (() => { const k = [], pk = packPolys(surfaces); for (const p of surfaces) k.push(p.kind); return { kind: k, coords: pk.coords, rings: pk.rings }; })(),
  trees,
  landmarks,
  ...(ground ? { ground } : {}),
};
// (each building's own foot, as the survey gives it: src/sim/ground.ts footOf)
if (ground) ground.feet = buildingFeet(out.buildings, groundVolumes, ground.base / 100).feet;
if (passageOut.length) out.buildings.openings = passageOut;
if (bRidge) { out.buildings.ridge = bRidge; out.buildings.roofForm = bRoofForm; }
if (treeScale) out.treeScale = treeScale;
if (stationSites) {
  const at = new Map(buildings.map((b, i) => [b, i])), ix = (set) => [...set].map((b) => at.get(b)).filter((i) => i !== undefined).sort((p, q) => p - q);
  out.stationSites = { platforms: stationSites.platforms, brick: ix(stationSites.brick), stone: ix(stationSites.stone), profiles: stationSites.profiled.map(([b, k]) => [at.get(b), k]).filter(([i]) => i !== undefined).sort((p, q) => p[0] - q[0]).flat() };
}
mkdirSync('public/data', { recursive: true });
const s = JSON.stringify(out);
writeFileSync(OUT, s);
if (process.env.WIDTH_REPORT) writeFileSync(process.env.WIDTH_REPORT, JSON.stringify(roads.map(([cls, w, f, n, ids], i) => ({ road: i, way: roadWay[i], name: names[n] ?? null, cls, highway: roadMeta[i].highway, w: w / 10, lanes: roadMeta[i].lanes, sidewalk: roadMeta[i].sidewalk, flags: f, off: roadMeta[i].off, offWhy: roadMeta[i].offWhy ?? (roadMeta[i].off !== undefined && Math.abs(roadMeta[i].off) >= 0.6 ? 'moved' : undefined), ...(widthHow[i] ?? { how: 'kept' }) }))));
console.log({
  buildings: buildings.length, hiddenOutlines, parts: parts.length, roads: roads.length, graphNodes: gNodes.length / 2,
  signals: furniture.signals.length, stopSigns: furniture.stops.length, giveWays: furniture.giveWays.length, crossings: furniture.crossings.length / 2, busStops: furniture.busStops.length / 2,
  paths: paths.length, trams: trams.length, stoneStreets: surfaces.length, asphaltPolys: asphalt.length, sidewalkPolys: sidewalk.length, areas: areas.length, trees: trees.length, bytes: s.length,
  landmarks: landmarks.map((l) => l[0] + ' ' + (l[1] / 10).toFixed(0) + ',' + (l[2] / 10).toFixed(0)).join(' | '),
});

// ---------- what each building of this map is used for (tools/world/build-uses.ts; USES=0: not now), then ----------
// ---------- the roofs of this map, worked out once and kept beside it (tools/world/bake-roofs.ts; ROOFS=0: not now) ----------
// (the uses first: a roof follows what its house is, and the uses' key is this map's outlines)
if (process.env.USES !== '0') {
  const { spawnSync } = await import('node:child_process');
  const used = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tools/world/build-uses.ts'], { stdio: 'inherit', env: { ...process.env, MAP_FILE: OUT } });
  if (used.status !== 0) { console.error('the uses were not written: every front is a house until `npm run uses` succeeds'); process.exitCode = 1; }
}
if (process.env.ROOFS !== '0') {
  const { spawnSync } = await import('node:child_process');
  const baked = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tools/world/bake-roofs.ts'], { stdio: 'inherit', env: { ...process.env, MAP_FILE: OUT } });
  if (baked.status !== 0) { console.error('the roofs were not written: the page will work every roof out itself until `npm run roofs` succeeds'); process.exitCode = 1; }
}
