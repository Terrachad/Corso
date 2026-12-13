// @ts-nocheck — The lights' phase groups, map-wide, as the app builds them (setupLikeApp): how many groups each
// controller has, the pairs of approaches in one group whose ways cross (45 to 135 degrees apart, and 25 to 155), and
// the tram crossings under lights whose tram shares its group with a car approach that crosses its tracks (both green
// at once). SIG_CONFLICT=0 shows the groups as they were (one axis per controller).
//   npx tsx tools/audit/lights-check.ts            env: SHOW=1 lists the controllers with crossing pairs
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, new Brain(), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const sig = w.signals, S = w.streets;
const nC = sig.ctrlX.length;
const deg = (a, b) => { let d = Math.abs(((a - b) * 180) / Math.PI) % 360; if (d > 180) d = 360 - d; return d; };
const groups = {};
let strongCtrl = 0, weakCtrl = 0, strongPairs = 0, weakPairs = 0, tramOwn = 0;
const show = [];
for (let c = 0; c < nC; c++) {
  const ap = sig.approaches.filter((a) => a.ctrl === c);
  const n = (sig as any).ncar?.[c] ?? (new Set(ap.map((a) => a.group)).size);
  groups[n] = (groups[n] ?? 0) + 1;
  if (((sig as any).ngrp?.[c] ?? n) > n) tramOwn++;
  let s = 0, wk = 0;
  for (let i = 0; i < ap.length; i++) for (let k = i + 1; k < ap.length; k++) {
    if (ap[i].group !== ap[k].group) continue;
    const d = deg(Math.atan2(ap[i].dy, ap[i].dx), Math.atan2(ap[k].dy, ap[k].dx));
    if (d >= 45 && d <= 135) s++;
    if (d >= 25 && d <= 155) wk++;
  }
  if (s) { strongCtrl++; strongPairs += s; show.push(`ctrl ${c} @${Math.round(sig.ctrlX[c])},${Math.round(sig.ctrlY[c])}: ${s} crossing pairs`); }
  if (wk) { weakCtrl++; weakPairs += wk; }
}
// tram crossings under lights
const tr = w.trams as any;
const L = tr.lights ?? [];
let tramCross = 0, tramSame = 0;
const sameAt = {};
const p = { x: 0, y: 0, hx: 0, hy: 0 };
L.forEach((list, li) => {
  for (const c of list) {
    tramCross++;
    tr.point(tr.lines[li], (c.sMin + c.sMax) / 2, p);
    const b = Math.atan2(p.hy, p.hx);
    const clash = sig.approaches.some((a) => a.ctrl === c.ctrl && a.group === c.group && Math.abs(Math.cos(Math.atan2(a.dy, a.dx) - b)) < 0.82);
    if (clash) { tramSame++; const k = `${Math.round(sig.ctrlX[c.ctrl])},${Math.round(sig.ctrlY[c.ctrl])}`; sameAt[k] = (sameAt[k] ?? 0) + 1; }
  }
});
console.log(JSON.stringify({ conflictGroups: process.env.SIG_CONFLICT !== '0', controllers: nC, carGroups: groups, withTramOwnGroup: tramOwn, ctrlCrossing45to135: strongCtrl, pairs45to135: strongPairs, ctrl25to155: weakCtrl, pairs25to155: weakPairs, tramLightCrossings: tramCross, tramGreenWithCrossingCar: tramSame }));
if (process.env.SHOW === '1') { for (const l of show) console.log(l); console.log('tram with a crossing car at', JSON.stringify(sameAt)); }
