// Corso's look, camera and street surfaces are the app; ?v=classic still opens the first version for comparison
// (and ?v=next, from older links, is the default anyway).
export const NEXT = new URLSearchParams(location.search).get('v') !== 'classic';
