// Ground-floor fronts by business: a restaurant, a bar, a pharmacy, a bank, a boutique... each gets the front of its
// kind in the bay of its building nearest to where OpenStreetMap maps it.
//
//  - tools/world/build-fronts.ts reads the business points (data-raw/uses.json, tools/fetch-uses.mjs), keeps those on
//    the ground floor, gives each a kind and a sign by its tags (`frontOf` below) and the building it opens from, and
//    writes them beside the map (public/data/fronts.json);
//  - the city's worker (src/city/buildingsNext.ts, `frontPlan`) puts each in the nearest free shop bay of its building,
//    the same bays the facade shader draws as shops (src/city/facadeRules.ts, `openingAt`), and leaves out its own
//    fascia and awning there;
//  - the page (src/render/shopfronts.ts) draws the fronts, modelled in Blender, from models/shopfronts/ (kept out of
//    git with the other models). Without those files, or with ?lw=-fronts, nothing changes.
import type { CityFile } from './data';
import { usesKey } from './facadeTypes';

/** the kinds of front, in the order of the file's numbers */
export const FRONT_KINDS = ['ristorante', 'bar', 'take-away', 'farmacia', 'banca', 'moda', 'alimentari', 'bellezza', 'negozio'] as const;
export type FrontKind = (typeof FRONT_KINDS)[number];

/** the sign words of each kind, in the order of the models' sign faces (`sign_<i>`): generic trade words, never names */
export const FRONT_SIGNS: Record<FrontKind, string[]> = {
  ristorante: ['RISTORANTE', 'TRATTORIA', 'PIZZERIA', 'OSTERIA'],
  bar: ['BAR', 'CAFFÈ', 'GELATERIA', 'BAR TABACCHI'],
  'take-away': ['PIZZA AL TAGLIO', 'KEBAB', 'PANINI', 'BURGER', 'TAKE AWAY'],
  farmacia: ['FARMACIA'],
  banca: ['BANCA', 'CAMBIO', 'ASSICURAZIONI'],
  moda: ['MODA', 'CALZATURE', 'GIOIELLERIA', 'PROFUMERIA'],
  alimentari: ['ALIMENTARI', 'PANETTERIA', 'PASTICCERIA', 'FRUTTA E VERDURA', 'MACELLERIA', 'ENOTECA'],
  bellezza: ['PARRUCCHIERE', 'ESTETICA', 'BARBIERE'],
  negozio: ['OTTICA', 'LIBRERIA', 'FIORI', 'TABACCHI', 'EDICOLA', 'IMMOBILIARE', 'VIAGGI', 'ARREDAMENTO', 'TELEFONIA', 'CARTOLERIA',
    'LAVANDERIA', 'FERRAMENTA', 'SPORT', 'GIOCATTOLI', 'ANTIQUARIATO', 'BOTTEGA', 'REGALI'],
};

const words = (s: string) => s.split(' ');
/** OSM value -> [kind, sign word] for the keys read in this order: amenity, shop, healthcare, office */
const BY: Record<string, Record<string, [FrontKind, string]>> = { amenity: {}, shop: {}, healthcare: {}, office: {} };
const put = (kind: FrontKind, sign: string, key: keyof typeof BY, values: string) => { for (const v of words(values)) BY[key][v] = [kind, sign]; };
put('ristorante', 'RISTORANTE', 'amenity', 'restaurant');
put('bar', 'BAR', 'amenity', 'bar pub biergarten');
put('bar', 'CAFFÈ', 'amenity', 'cafe');
put('bar', 'GELATERIA', 'amenity', 'ice_cream');
put('bar', 'CAFFÈ', 'shop', 'coffee tea');
put('take-away', 'TAKE AWAY', 'amenity', 'fast_food food_court');
put('farmacia', 'FARMACIA', 'amenity', 'pharmacy');
put('farmacia', 'FARMACIA', 'healthcare', 'pharmacy');
put('banca', 'BANCA', 'amenity', 'bank');
put('banca', 'CAMBIO', 'amenity', 'bureau_de_change money_transfer');
put('banca', 'ASSICURAZIONI', 'office', 'insurance');
put('moda', 'MODA', 'shop', 'clothes boutique fashion fashion_accessories bag leather');
put('moda', 'CALZATURE', 'shop', 'shoes');
put('moda', 'GIOIELLERIA', 'shop', 'jewelry watches');
put('moda', 'PROFUMERIA', 'shop', 'perfumery cosmetics');
put('alimentari', 'PANETTERIA', 'shop', 'bakery');
put('alimentari', 'PASTICCERIA', 'shop', 'pastry confectionery chocolate');
put('alimentari', 'ALIMENTARI', 'shop', 'convenience deli supermarket general farm cheese frozen_food');
put('alimentari', 'FRUTTA E VERDURA', 'shop', 'greengrocer');
put('alimentari', 'MACELLERIA', 'shop', 'butcher seafood');
put('alimentari', 'ENOTECA', 'shop', 'wine alcohol beverages');
put('bellezza', 'PARRUCCHIERE', 'shop', 'hairdresser');
put('bellezza', 'ESTETICA', 'shop', 'beauty massage nails tattoo');
put('negozio', 'OTTICA', 'shop', 'optician');
put('negozio', 'LIBRERIA', 'shop', 'books');
put('negozio', 'FIORI', 'shop', 'florist garden_centre');
put('negozio', 'TABACCHI', 'shop', 'tobacco e-cigarette');
put('negozio', 'EDICOLA', 'shop', 'newsagent');
put('negozio', 'IMMOBILIARE', 'office', 'estate_agent');
put('negozio', 'VIAGGI', 'shop', 'travel_agency');
put('negozio', 'ARREDAMENTO', 'shop', 'furniture interior_decoration kitchen bathroom_furnishing bed lighting houseware');
put('negozio', 'TELEFONIA', 'shop', 'mobile_phone telecommunication electronics computer');
put('negozio', 'CARTOLERIA', 'shop', 'stationery copyshop');
put('negozio', 'LAVANDERIA', 'shop', 'laundry dry_cleaning');
put('negozio', 'FERRAMENTA', 'shop', 'hardware doityourself paint');
put('negozio', 'SPORT', 'shop', 'sports outdoor bicycle');
put('negozio', 'GIOCATTOLI', 'shop', 'toys');
put('negozio', 'ANTIQUARIATO', 'shop', 'antiques art');
// (what the map gives no trade word for: an old trade's generic word, by the point's own number)
const ANY = ['BOTTEGA', 'REGALI', 'BOTTEGA', 'REGALI'];

/** a point's tags on the ground floor: OSM's `level` absent, or one of its levels 0 */
export const onGround = (t: Record<string, string>) => t.level === undefined || t.level.split(/[;,]/).some((l) => l.trim() === '0');

/**
 * The front a business's tags ask for and the word over it (null: none: a kiosk, a department store, a vacant shop,
 * an office, a school ...). `n`: the point's own number, for the generic word of a trade the map names no word for.
 */
export function frontOf(t: Record<string, string>, n = 0): { kind: number; sign: number } | null {
  let hit: [FrontKind, string] | null = null;
  for (const key of ['amenity', 'shop', 'healthcare', 'office'] as const) { const v = t[key]; if (v && BY[key][v]) { hit = BY[key][v]; break; } }
  if (!hit && ((t.shop && !/^(vacant|kiosk|department_store|mall|no)$/.test(t.shop)) || t.craft)) hit = ['negozio', ANY[n & 3]];
  if (!hit) return null;
  let [kind, sign] = hit;
  // (the word by what the map says of the place: its cuisine, the word in its name)
  const name = (t.name ?? '').toLowerCase(), cuisine = (t.cuisine ?? '').toLowerCase();
  if (kind === 'ristorante') sign = /\btrattoria\b/.test(name) ? 'TRATTORIA' : /\bosteria\b/.test(name) ? 'OSTERIA' : /pizz/.test(name + cuisine) ? 'PIZZERIA' : 'RISTORANTE';
  if (kind === 'take-away') sign = /pizz/.test(cuisine + name) ? 'PIZZA AL TAGLIO' : /kebab/.test(cuisine + name) ? 'KEBAB' : /burger/.test(cuisine + name) ? 'BURGER' : /sandwich|panin|piadin/.test(cuisine + name) ? 'PANINI' : 'TAKE AWAY';
  if (kind === 'bar' && sign === 'BAR' && t.shop === 'tobacco') sign = 'BAR TABACCHI';
  if (kind === 'bellezza' && /barb/.test(name)) sign = 'BARBIERE';
  const k = FRONT_KINDS.indexOf(kind);
  return { kind: k, sign: Math.max(0, FRONT_SIGNS[kind].indexOf(sign)) };
}

/** numbers per business in the file: the building's index, x and z (dm, the map's), kind, sign word */
export const FRONT_STRIDE = 5;
export interface FrontsFile { key: number; source: string; kinds: string[]; fronts: number[] }

/**
 * Reads the fronts beside the map into `f.buildings.fronts`: nothing where there is no file, where it is another
 * map's, or where the fronts' models are not there (`models`: their manifest; without them no bay may lose its own
 * sign and awning to a front that is never drawn).
 */
export async function attachFronts(f: CityFile, mapUrl: string, name: string | null | undefined, models?: string | null): Promise<void> {
  if (!name || !models) return;
  try {
    const [res, man] = await Promise.all([fetch(new URL(name, mapUrl).href), fetch(models, { method: 'HEAD' })]);
    if (!res.ok || !man.ok) return;
    const u = (await res.json()) as FrontsFile;
    if (u.key === usesKey(f) && u.kinds.join() === FRONT_KINDS.join()) f.buildings.fronts = u.fronts;
    else console.warn(`${name} is not this map's or this code's: no fronts by business`);
  } catch { /* no file: none */ }
}

/**
 * What the worker sends the page per front placed (src/city/buildingsNext.ts `frontPlan`): the middle of its opening at
 * the wall's foot (x, y, z), the way out of the wall (nx, nz), the opening's width and its top over the wall's foot
 * (the facade's own shop opening there), the room its jambs may take each side, kind, sign, and a number of its own.
 */
export const PLACE_STRIDE = 11;
export const enum PL { X = 0, Y = 1, Z = 2, NX = 3, NZ = 4, W = 5, H = 6, ROOM = 7, KIND = 8, SIGN = 9, SEED = 10 }
