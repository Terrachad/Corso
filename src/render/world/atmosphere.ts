import type { Look } from '../looks';

/**
 * The sky and the air of each look, as the world sets them (?v=next). The looks themselves (sun, grade, the
 * light's colours) are in ../looks.ts; what is here adds to a look by its key and is read by the stage alone.
 */
export interface Atmosphere {
  /** share of the sky under cumulus, the sky's brightness, and which clouds */
  cover: number; gain: number; seed: [number, number];
  /** where the wind carries the cumulus (km a second: x east, z south) */
  wind: [number, number];
  /** the clear air above the haze, which takes the far city and the plain: extinction per metre */
  high: number;
  /** how plainly the Alps stand north of the city (0: not at all) */
  alps: number;
}

// a light wind out of the west-north-west, as on a clear day after the föhn: 9 m/s at the clouds' height
const WIND: [number, number] = [0.0085, 0.003];

const BY_LOOK: Record<string, Partial<Atmosphere>> = {
  // (a closed deck moves as one sheet: slower reads better)
  fog: { wind: [0.004, 0.0015], high: 0.00016, alps: 0 },
  blue: { alps: 0.7 },
};

export function atmosphereOf(key: string, look: Look): Atmosphere {
  return { cover: look.cloud ?? 0.42, gain: look.skyGain ?? 2, seed: look.cloudSeed ?? [3.7, 1.9], wind: WIND, high: 0.000016, alps: 1, ...BY_LOOK[key] };
}
