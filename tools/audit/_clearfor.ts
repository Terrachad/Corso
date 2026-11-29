// @ts-nocheck
// the all-red each controller gets (2 s + its span / 8): how many run long, and where
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const S = w.signals; S.update(0.01);
const cf = Array.from(S.clearFor);
const bins = {};
for (const v of cf) { const k = v < 3 ? '<3' : v < 4 ? '3-4' : v < 5 ? '4-5' : v < 6 ? '5-6' : v < 8 ? '6-8' : '8+'; bins[k] = (bins[k] ?? 0) + 1; }
console.log('controllers', cf.length, JSON.stringify(bins));
const long = cf.map((v, i) => [v, i]).filter(([v]) => v >= 6).sort((a, b) => b[0] - a[0]);
for (const [v, i] of long.slice(0, 20)) console.log(`ctrl ${i} all-red ${v.toFixed(1)} s @${S.ctrlX[i].toFixed(0)},${S.ctrlY[i].toFixed(0)} single ${S.single[i]}`);
