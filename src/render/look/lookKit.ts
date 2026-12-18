import * as THREE from 'three';
import { NEXT } from '../../flags';
import { trackPending } from '../textures';
import { GROUND_LAYERS, BUILDING_LAYERS, type LayerInfo } from './lookLayers';
import { FACADE_LAYERS } from './facadeLayers';

/**
 * The look work's switches and its shared textures (?v=next only; the classic app never reads them).
 *   Under ?v=next every switch is on unless the address says otherwise:
 *   ?lw=-walls,-park        all but those (a minus turns one off)
 *   ?lw=setts,tarmac        only those (any of values, hot, setts, tarmac, paving, stone, park, decals, walls, blind, roofs, trees)
 *   ?lw=all                 all, as with no ?lw at all;  ?lw=none  none: the look as it was before the look work
 *   `hot` is the grade that follows `values` (the low warm light kept, the crush gone) and wins over it when
 *   both are on; ?lw=hotb is its second take (hue held, warmth by balance), only by name
 *   (?look= is taken: it names a lighting look)
 * Each switch moves one thing onto the new values or the packed material arrays, so a frame can be taken with
 * and without it. What a switch does is said where it is read.
 */
const asked = new Set((new URLSearchParams(location.search).get('lw') ?? '').split(',').filter(Boolean));
const named = [...asked].some((k) => !k.startsWith('-') && k !== 'hotb');
const every = asked.has('all') || !named;
const on = (k: string) => NEXT && !asked.has('none') && !asked.has('-' + k) && (every || asked.has(k));
const on2 = (k: string) => NEXT && !asked.has('none') && asked.has(k);
export const LOOK = {
  values: on('values'), hot: on('hot') || on2('hotb'), hotb: on2('hotb'), setts: on('setts'), tarmac: on('tarmac'), paving: on('paving'), stone: on('stone'), park: on('park'), decals: on('decals'), walls: on('walls'), roofs: on('roofs'), trees: on('trees'),
  // (the roof lights painted in the slopes, only by name, ?lw=rooflights: from a moving camera they shimmered like
  // windows fighting the roof)
  rooflights: on2('rooflights'),
  // (what each building is, src/city/facadeTypes.ts: read by the workers through src/flags.ts, USES_FILE; here for the list)
  types: on('types'),
  // (walls without openings are part of the wall shader: nothing without it)
  blind: on('blind') && on('walls'),
};
export const LOOK_ARRAYS = LOOK.setts || LOOK.tarmac || LOOK.paving || LOOK.stone || LOOK.park || LOOK.decals || LOOK.walls;

/** A stand-in array: one texel a layer. A layer that has not arrived reads as its own mean, never as a foreign grey. */
function stand(texels: number[][], srgb: boolean) {
  const t = new THREE.DataArrayTexture(new Uint8Array(texels.flat()), 1, 1, texels.length);
  t.format = THREE.RGBAFormat;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}
function stand2D() {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}
const toByte = (linear: number) => Math.round(255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055));
/** each layer's mean colour (the shaders divide by it: the stand-in is then the palette's own colour) at mid height */
const meansC = (layers: LayerInfo[]) => layers.map((l) => [toByte(l.mean[0]), toByte(l.mean[1]), toByte(l.mean[2]), 128]);
/** flat, at the layer's own roughness, unoccluded */
const meansN = (layers: LayerInfo[]) => layers.map((l) => [128, 128, Math.round(l.rough * 255), 255]);

/** Uniform slots: stand-ins at each layer's mean until the files have loaded, then the arrays (the slots are shared by every material). */
export const LOOK_TEX = {
  groundC: { value: stand(meansC(GROUND_LAYERS), true) as THREE.Texture }, groundN: { value: stand(meansN(GROUND_LAYERS), false) as THREE.Texture },
  buildingC: { value: stand(meansC(BUILDING_LAYERS), true) as THREE.Texture }, buildingN: { value: stand(meansN(BUILDING_LAYERS), false) as THREE.Texture },
  decalC: { value: stand([[0, 0, 0, 0]], true) as THREE.Texture }, decalN: { value: stand([[128, 128, 200, 0]], false) as THREE.Texture },
  grime: { value: stand2D() as THREE.Texture },
  // (the typed fronts' stone, brick and cladding: src/render/look/typesGlsl.ts)
  facadeC: { value: stand(meansC(FACADE_LAYERS), true) as THREE.Texture }, facadeN: { value: stand(meansN(FACADE_LAYERS), false) as THREE.Texture },
};
let started = false;
/** Starts the load once (no-op unless a switch needs the arrays). */
export function lookTextures(renderer: THREE.WebGLRenderer) {
  if (started || !LOOK_ARRAYS) return LOOK_TEX;
  started = true;
  // (fetched as its own piece of the build, so the app without a switch never carries the loader)
  trackPending(import('./lookTextures').then((m) => m.loadLookTextures(renderer)).then((t) => {
    const put = (slot: { value: THREE.Texture }, tex: THREE.Texture) => { const old = slot.value; slot.value = tex; old.dispose(); };
    put(LOOK_TEX.groundC, t.ground.c); put(LOOK_TEX.groundN, t.ground.n);
    put(LOOK_TEX.buildingC, t.building.c); put(LOOK_TEX.buildingN, t.building.n);
    put(LOOK_TEX.decalC, t.decal.c); put(LOOK_TEX.decalN, t.decal.n);
    put(LOOK_TEX.grime, t.grime);
    if (t.facade) { put(LOOK_TEX.facadeC, t.facade.c); put(LOOK_TEX.facadeN, t.facade.n); }
  }).catch((e) => console.warn('look textures not loaded', e)));
  return LOOK_TEX;
}
