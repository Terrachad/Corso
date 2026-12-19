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

/**
 * The businesses' fronts the workers read beside the map (src/city/shopfronts.ts): fronts.json, none with ?lw=-fronts
 * or without the redesign. The page asks for it only where the fronts' models are there (models/shopfronts/).
 */
export const FRONTS_FILE: string | null = lookSwitch('fronts') ? 'fronts.json' : null;
