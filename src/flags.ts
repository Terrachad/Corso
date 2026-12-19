// Corso's look, camera and street surfaces are the app; ?v=classic still opens the first version for comparison
// (and ?v=next, from older links, is the default anyway).
export const NEXT = new URLSearchParams(location.search).get('v') !== 'classic';

/**
 * A switch of the look work that is read before the look's own kit loads (the build's workers take it in their
 * request): on unless ?lw= turns it off (?lw=-roofs), names others only (?lw=setts), or is none.
 */
export function lookSwitch(key: string) {
  const asked = new Set((new URLSearchParams(location.search).get('lw') ?? '').split(',').filter(Boolean));
  const named = [...asked].some((k) => !k.startsWith('-') && k !== 'hotb');
  return NEXT && !asked.has('none') && !asked.has('-' + key) && (asked.has('all') || !named || asked.has(key));
}

/**
 * The file of the buildings' uses the workers read beside the map (src/city/facadeTypes.ts): none with ?lw=-types
 * or without the redesign; ?uses=<name> names another file there (a build with measured looks kept on this PC).
 */
export const USES_FILE: string | null = lookSwitch('types') ? ((/^[a-z0-9-]+$/.exec(new URLSearchParams(location.search).get('uses') ?? '') ?? ['uses'])[0] + '.json') : null;

/** where the drive opens: Bastioni di Porta Volta, heading south (x, z, dx, dz); the map's tiles round it load first */
export const HERO_START = [-634, -1160, -0.23, 0.97];

/**
 * The map in tiles (src/city/mapTiles.ts): the core and the tiles round the start first, the rest nearest the car
 * first, each built as it comes. On with ?tiles=1 while it is finished (the ground of the tiles built after the start
 * is not drawn yet); without it the whole map loads as one file as before. Never for the lighter tier (?lite=1) or one
 * worker (?split=0).
 */
export const TILED = (() => {
  const p = new URLSearchParams(location.search);
  return NEXT && p.get('tiles') === '1' && p.get('split') !== '0' && p.get('lite') !== '1';
})();
