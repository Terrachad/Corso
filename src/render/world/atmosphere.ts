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
  /** how fast the haze thins with height (1/m) */
  fall: number;
  /** a low layer that lies in the streets: extinction per metre at the ground, and the height it thins over (m) */
  mist: [number, number];
  /** the sun's glow on the air toward it (0: none), and how fast it builds along a sunlit ray (1/m) */
  sunAir: number; dust: number;
  /** shafts: the glow cut by the shadows of crowns and roofs near the camera */
  shafts: boolean;
  /** the lit air between shadows near the camera, as a share of the glow (the shafts' own strength) */
  beam: number;
  /** deep air away from the sun takes the sky overhead for its colour, not the horizon: the share of it, and that colour's gain */
  veil: [number, number];
  /** the sky's fill light and the sun's, as multiples of the look's own (a look tuned before the computed sky may be too dim under it) */
  fill: number; sunGain: number;
  /** rays from the sun past crowns and roofs, read from the depth on the screen: their strength (0: none) */
  rays: number;
}

// a light wind out of the west-north-west, as on a clear day after the föhn: 9 m/s at the clouds' height
const WIND: [number, number] = [0.0085, 0.003];

const BY_LOOK: Record<string, Partial<Atmosphere>> = {
  // (a closed deck moves as one sheet: slower reads better)
  // (fog: the deck hides the sun, so nothing glows and nothing lays a shaft; the mist lies deep in the streets)
  fog: { wind: [0.004, 0.0015], high: 0.00016, alps: 0, mist: [0.0016, 60], sunAir: 0, shafts: false, rays: 0 },
  // (the last light: a thin glow low in the west, the day's mist settling)
  blue: { alps: 0.7, mist: [0.0005, 35], sunAir: 0.25, dust: 0.0012, veil: [0.9, 3], fill: 5, sunGain: 2 },
  afternoon: { sunAir: 0.3 },
};

export function atmosphereOf(key: string, look: Look): Atmosphere {
  return { cover: look.cloud ?? 0.42, gain: look.skyGain ?? 2, seed: look.cloudSeed ?? [3.7, 1.9], wind: WIND, high: 0.000016, alps: 1, fall: 1 / 140, mist: [0.0011, 11], sunAir: 0.55 * (look.sunGlow ?? 0.6), dust: 0.0028, shafts: true, beam: 1.4, veil: [0, 1], fill: 1, sunGain: 1, rays: 0.9, ...BY_LOOK[key], ...look.atm };
}
