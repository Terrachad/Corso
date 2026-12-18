// Corso's look, camera and street surfaces are the app; ?v=classic still opens the first version for comparison
// (and ?v=next, from older links, is the default anyway).
export const NEXT = new URLSearchParams(location.search).get('v') !== 'classic';

/**
 * A switch of the look work that is read before the look's own kit loads (the build's workers take it in their
 * request): on under ?v=next unless ?lw= turns it off (?lw=-roofs), names others only (?lw=setts), or is none.
 */
export function lookSwitch(key: string) {
  const asked = new Set((new URLSearchParams(location.search).get('lw') ?? '').split(',').filter(Boolean));
  const named = [...asked].some((k) => !k.startsWith('-') && k !== 'hotb');
  return NEXT && !asked.has('none') && !asked.has('-' + key) && (asked.has('all') || !named || asked.has(key));
}
