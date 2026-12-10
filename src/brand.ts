// The project's name, held in one place: the interface, the page title and the loader read it from here.
export const BRAND = {
  /** the one-word name */
  name: 'Corso',
  /** the small caps beside the wordmark */
  place: 'Milano',
  pitch: 'A small neural network learns to drive the real streets of Milan.',
  /** Piazza del Duomo, the origin of the map */
  coordinates: '45.4642° N, 9.1900° E',
};

/**
 * The mark, drawn in metres: a kerb line that rounds two corners on the 3.5 m radius the map pipeline gives
 * every junction (tools/build-map.mjs, KERB_RADIUS), and the car as a dot on its upper end, where Bodoni puts
 * the ball of an r. The display kerb is 0.28 m wide, a real kerb stone.
 * Three cuts of one drawing: the kerb and the dot grow as the mark gets smaller.
 */
export const MARK = {
  radius: 3.5,
  width: 8.4,
  height: 10.5,
  kerb: 'M6.6 0H3.5A3.5 3.5 0 0 0 0 3.5V7A3.5 3.5 0 0 0 3.5 10.5H8.4',
  car: [6.6, 0] as const,
  cuts: {
    /** 96 px and up */
    display: { kerb: 0.28, car: 0.65 },
    /** 24 to 96 px */
    text: { kerb: 0.75, car: 1.1 },
    /** under 24 px: favicon, tab, toolbar */
    small: { kerb: 1.35, car: 1.9 },
  },
};

export type MarkCut = keyof typeof MARK.cuts;

export function markSvg(cut: MarkCut, className = '') {
  const { kerb, car } = MARK.cuts[cut];
  const pad = Math.max(kerb / 2, car);
  const box = `${-pad} ${-pad} ${MARK.width + pad * 2} ${MARK.height + pad * 2}`;
  return `<svg class="${className}" viewBox="${box}" aria-hidden="true" focusable="false">` +
    `<path d="${MARK.kerb}" fill="none" stroke="currentColor" stroke-width="${kerb}"/>` +
    `<circle cx="${MARK.car[0]}" cy="${MARK.car[1]}" r="${car}" fill="#ff5b14"/></svg>`;
}
