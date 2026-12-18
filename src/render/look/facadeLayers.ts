// Written by tools/look/build-textures.mjs facade: the layers of the typed fronts' array, in file order.
import type { LayerInfo } from './lookLayers';
export const FACADE_LAYERS: LayerInfo[] = [
  { name: 'travertine', metres: 2, mean: [0.7408, 0.6011, 0.4146], rough: 0.037 },
  { name: 'limestone_slabs', metres: 1.5, mean: [0.4431, 0.3379, 0.1945], rough: 0.506 },
  { name: 'ashlar', metres: 3, mean: [0.1237, 0.1138, 0.0906], rough: 0.796 },
  { name: 'tiles', metres: 2, mean: [0.0982, 0.0928, 0.0788], rough: 0.934 },
  { name: 'brick', metres: 2, mean: [0.2513, 0.1463, 0.0958], rough: 0.816 },
  { name: 'panels', metres: 8, mean: [0.3174, 0.2358, 0.1654], rough: 0.949 },
];
