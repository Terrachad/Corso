// Landmarks modelled by people (Sketchfab, CC-BY: see models/CREDITS.md and the About panel) that stand in
// for the plain extruded OSM blocks at their real spots. Positions are metres: x east, z south.
// Shared by the build worker (which leaves the replaced blocks out) and the renderer (which places the models).
import type { CityFile } from './data';

export interface LandmarkSite {
  name: string;
  /** file under public/models/landmarks/ (tools/blender/landmarks.py) */
  file: string;
  x: number;
  z: number;
  /** turn about the vertical (rad), applied to the model's own x/z */
  rotY: number;
  scale: number;
  /** multiplies the model's own colours, to sit in the city's palette (optional) */
  tint?: number;
  /** OSM blocks to leave out: centroid within `r` m of (x, z) and at least `minHeight` m tall */
  replace: { r: number; minHeight: number };
  credit: { title: string; author: string; url: string };
}

export const LANDMARK_SITES: LandmarkSite[] = [
  {
    name: 'Torre Velasca',
    file: 'torre_velasca.glb',
    x: 54.4, z: 1125.2, rotY: 0.806, scale: 1, tint: 0xeedfd2, // the real tower is a warm rosy concrete
    replace: { r: 32, minHeight: 30 },
    credit: { title: 'Torre Velasca', author: 'fox_emperor', url: 'https://sketchfab.com/3d-models/torre-velasca-be109e894acc462caa901ea35d8c9d23' },
  },
];

/** Indices of the OSM buildings a modelled landmark replaces. */
export function replacedBuildings(f: CityFile): Set<number> {
  const out = new Set<number>();
  const B = f.buildings, C = B.coords;
  let bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    i += 3 + hc;
    let cx = 0, cz = 0;
    for (let k = 0; k < outerLen; k++) { cx += C[(start + k) * 2]; cz += C[(start + k) * 2 + 1]; }
    cx /= outerLen * 10; cz /= outerLen * 10;
    for (const s of LANDMARK_SITES) {
      if (Math.hypot(cx - s.x, cz - s.z) < s.replace.r && B.height[bi] / 10 >= s.replace.minHeight) out.add(bi);
    }
  }
  return out;
}
