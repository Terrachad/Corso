// Written by tools/look/build-textures.mjs: the layers of the packed material arrays, in file order.
export interface LayerInfo { name: string; metres: number; mean: [number, number, number]; rough: number }
export const GROUND_LAYERS: LayerInfo[] = [
  { name: 'tarmac_fine', metres: 2.05, mean: [0.0849, 0.0575, 0.0404], rough: 0.79 },
  { name: 'tarmac_worn', metres: 2, mean: [0.0647, 0.042, 0.0289], rough: 0.875 },
  { name: 'tarmac_cracked', metres: 3, mean: [0.1121, 0.1102, 0.098], rough: 0.77 },
  { name: 'tarmac_fresh', metres: 2, mean: [0.0174, 0.0135, 0.0125], rough: 0.831 },
  { name: 'pavement_asphalt', metres: 3, mean: [0.31, 0.2688, 0.2149], rough: 0.574 },
  { name: 'yard_concrete', metres: 2.1, mean: [0.1042, 0.1036, 0.0879], rough: 0.862 },
  { name: 'setts_porphyry', metres: 1.45, mean: [0.1478, 0.1178, 0.1021], rough: 0.696 },
  { name: 'setts_grey', metres: 1.55, mean: [0.1937, 0.1828, 0.163], rough: 0.725 },
  { name: 'slabs_granite', metres: 2.4, mean: [0.3608, 0.3367, 0.2777], rough: 0.527 },
  { name: 'granite_grain', metres: 1, mean: [0.4902, 0.469, 0.4437], rough: 0.023 },
  { name: 'lawn_worn', metres: 2, mean: [0.082, 0.0493, 0.0086], rough: 0.943 },
  { name: 'gravel_path', metres: 2, mean: [0.2917, 0.1616, 0.076], rough: 0.788 },
];
export const BUILDING_LAYERS: LayerInfo[] = [
  { name: 'render_smooth', metres: 3, mean: [0.3404, 0.2622, 0.1879], rough: 0.621 },
  { name: 'render_old', metres: 2, mean: [0.1369, 0.0979, 0.0575], rough: 0.882 },
  { name: 'render_painted', metres: 2, mean: [0.4074, 0.3663, 0.351], rough: 0.919 },
  { name: 'render_fallen', metres: 1.8, mean: [0.1838, 0.1565, 0.1125], rough: 0.971 },
  { name: 'render_stained', metres: 3, mean: [0.634, 0.499, 0.3587], rough: 0.619 },
  { name: 'stone_base', metres: 1.8, mean: [0.1323, 0.1072, 0.0871], rough: 0.9 },
  { name: 'shutter_roller', metres: 2, mean: [0.2177, 0.2313, 0.2423], rough: 0.633 },
  { name: 'shutter_roller_dark', metres: 1.37, mean: [0.0565, 0.0474, 0.0382], rough: 0.73 },
  { name: 'wood', metres: 1, mean: [0.1899, 0.0689, 0.0194], rough: 0.852 },
  { name: 'coppi', metres: 2.5, mean: [0.3108, 0.0864, 0.0269], rough: 0.915 },
  { name: 'coppi_old', metres: 4, mean: [0.2556, 0.1873, 0.1307], rough: 0.752 },
];
export const DECAL_LAYERS: LayerInfo[] = [
  { name: 'cover_round_cast', metres: 0.8, mean: [0.1309, 0.1024, 0.0935], rough: 0.528 },
  { name: 'cover_round_filled', metres: 0.8, mean: [0.1835, 0.16, 0.2095], rough: 0.391 },
  { name: 'cover_square_filled', metres: 0.8, mean: [0.1923, 0.1727, 0.1558], rough: 0.614 },
  { name: 'cover_double', metres: 1.2, mean: [0.2593, 0.2497, 0.241], rough: 0.623 },
  { name: 'drain_grate', metres: 0.75, mean: [0.2079, 0.1796, 0.1687], rough: 0.478 },
  { name: 'break_a', metres: 0.9, mean: [0.2144, 0.1895, 0.1125], rough: 0.505 },
  { name: 'break_b', metres: 0.9, mean: [0.3037, 0.2465, 0.1341], rough: 0.514 },
  { name: 'break_c', metres: 0.9, mean: [0.2539, 0.2043, 0.1103], rough: 0.513 },
  { name: 'break_d', metres: 0.9, mean: [0.3352, 0.2583, 0.1329], rough: 0.511 },
];
