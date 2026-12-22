// Lays the ground's height field (tools/lib/ground.mjs) into the city file as it stands, without building the rest of
// the map again: what `npm run map` does at its end ("the ground"), from the map's own decks, tunnels and water. Run it
// after fetching the whole box's survey (node tools/fetch-dbt-ground.mjs), or to try the field's rules.
// Usage: node tools/build-ground.mjs   (MAP_FILE=<file>: another city file; GROUND, GROUND_TEST as for the map)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildGroundField, buildingFeet, sampleLayers } from './lib/ground.mjs';

const FILE = process.env.MAP_FILE ?? 'public/data/milano.json';
const city = JSON.parse(readFileSync(FILE, 'utf8'));
delete city.ground;
if (process.env.GROUND !== '0') {
  const full = existsSync('data-raw/dbt/ground.json') && process.env.GROUND !== 'sample';
  const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
  const layers = full ? read('data-raw/dbt/ground.json').layers : sampleLayers(read('data-raw/dbt/bussa.json'), read('data-raw/stations/dbt.json'));
  // (the decks, the tunnels and the other streets: their roads' segments with half their widths, dm, as the map build
  // gives them)
  const N = city.graph.nodes, R = city.graph.roads, decks = [], tunnels = [], streets = [];
  for (let i = 0; i < R.length; ) {
    const w = R[i + 1], f = R[i + 2], k = R[i + 4];
    const into = f & 2048 ? decks : f & 32 ? tunnels : streets;
    for (let j = 0; j + 1 < k; j++) { const a = R[i + 5 + j], b = R[i + 6 + j]; into.push([N[a * 2], N[a * 2 + 1], N[b * 2], N[b * 2 + 1], (into === streets ? w : Math.max(w, 44)) / 2]); }
    i += 5 + k;
  }
  // (the water: the areas of kind 2, and the canals, the paths of negative width)
  const water = [];
  const A = city.areas;
  for (let i = 0, idx = 0; i < A.rings.length; idx++) {
    const st = A.rings[i], len = A.rings[i + 1], hc = A.rings[i + 2];
    if (A.kind[idx] === 2) { const ring = []; for (let k = 0; k < len; k++) ring.push([A.coords[(st + k) * 2], A.coords[(st + k) * 2 + 1]]); water.push({ rings: [ring] }); }
    i += 3 + hc;
  }
  for (let i = 0; i < city.paths.length; ) {
    const w = city.paths[i], n = city.paths[i + 1];
    if (w < 0) water.push({ line: city.paths.slice(i + 2, i + 2 + n * 2), width: -w / 10 });
    i += 2 + n * 2;
  }
  const test = Number(process.env.GROUND_TEST) || 0;
  const f = buildGroundField({ bounds: city.bounds, layers, decks, tunnels, streets, water, sample: !full, test,
    source: full ? 'Comune di Milano, DBT 2020 (CC BY): the whole box' : 'Comune di Milano, DBT 2020 (CC BY): the Cavalcavia Bussa and the stations only, level elsewhere' });
  if (f) {
    city.ground = f.block;
    // (each building's own foot, as the survey gives it: src/sim/ground.ts footOf)
    const feet = buildingFeet(city.buildings, layers.volumes, f.block.base / 100);
    city.ground.feet = feet.feet;
    console.log('the ground:', JSON.stringify({ ...f.stats, buildingFeet: `${feet.found} of ${feet.of}` }));
    if (test) console.warn(`GROUND_TEST=${test}: a made-up relief is in this map; build it again without it before keeping the map`);
  } else console.log('the ground: no survey, the city is flat');
}
writeFileSync(FILE, JSON.stringify(city));
console.log(`wrote ${FILE}`);
