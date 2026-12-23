import './styles.css';
import '@fontsource/bodoni-moda/400.css';
import '@fontsource/bodoni-moda/400-italic.css';
import '@fontsource/bodoni-moda/500.css';
import '@fontsource/schibsted-grotesk/400.css';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/600.css';
import * as THREE from 'three';
import { Stage } from './render/stage';
import { createCity } from './render/city';
import { placeLandmarks } from './render/landmarks';
import { createModelCard } from './ui/modelCard';
import { ParkedCars } from './render/parkedCars';
import { ModelFleet } from './render/modelFleet';
import { TramView } from './render/tramView';
import { setupLikeApp, tramLines } from './sim/appSetup';
import { createFacadeAtlas } from './render/facadeAtlas';
import { CameraRig } from './render/cameraRig';
import { CameraClear } from './render/cameraClear';
import { kit4Sinks, kitBatches, loadKit, loadStreetKit, streetKit, type LodBatch } from './render/models/streetKit';
import { newSceneStats, streetSceneSteps, type SceneStats, type StreetData } from './render/streetScene';
import { Fleet, heroMesh, loadCarModels, loadHeroModel, poseBody, poseDriveWheels, poseWheels, WHEEL_R } from './render/vehicles';
import { setCarNight } from './render/carLamps';
import { loadTreeModels } from './render/props';
import { RouteLine, Rays, Beacon, Halo } from './render/overlays';
import { SkidMarks } from './render/skidMarks';
import { drivePostsFrom } from './render/drivePostsFrom';
import { DriveFx } from './render/driveFx';
import { KnockedProps } from './render/knockedProps';
import type { CityBuild, CityMap, WorkerMsg } from './city/build.worker';
import type { DetailMesh } from './city/buildingsNext';
import { World, STEP, type Mode, type Destination, type WorldEvent } from './sim/world';
import { SimLink } from './sim/link';
import { CAR } from './sim/vehicle';
import { DRIVE_STEP, Sway, stickCurve } from './sim/handling';
import { Veil } from './ui/veil';
import { PARKED_IDS } from './sim/parking';
import { DRIVE_SETUPS, PRESETS } from './sim/carPhysics';
import { Brain, useInputs } from './sim/brain';
import { RAY_ANGLES, RAY_LEN, Fate, SENSORS } from './sim/agent';
import type { Route } from './sim/route';
import { buildHud, fmtDistance } from './ui/hud';
import { planOnLoader } from './ui/loaderPlan';
import { NetworkView } from './ui/networkView';
import { LAMPS } from './render/facadeMaterial';
import { streetLamps, Headlights } from './render/nightLights';
import { StreetFurniture } from './render/streetFurniture';
import { InstanceCuller } from './render/instanceCuller';
import { RegionGround } from './city/regionGround';
import { tileRange, TILE_M } from './city/mapTiles';
import { keepBuildTiles } from './city/tiles';
import { BRAND } from './brand';
import { NEXT, HERO_START } from './flags';
import { LOOKS } from './render/looks';
import { tramOverhead } from './render/tramWires';
import { avenueTrees, AvenueRows, treeFeet } from './render/avenueTrees';
import { Footprints, placementRaster, type Crown } from './city/placement';
import { Decks, withDecks, deckGround, DeckSolids } from './city/decks';
import { ON_STREET } from './sim/surface';
import { auditPlacements } from './render/world/placementAudit';
import { dressPits } from './render/world/treePits';
import { loadPlaneTrees, type PlaneTrees } from './render/planeTrees';
import { streetLife, mappedEdicole } from './render/streetLife';
import { Pigeons, FLOCK_SITES } from './render/pigeons';
import { photoSetsReady } from './render/textures';
import { lookTextures } from './render/look/lookKit';
import { assetsReady } from './render/look/assets';
import { ROAD } from './render/streetMaterial';
import { facadeInputs, nextFacade, type NextKit } from './render/cityNext';
import { RoadLayer } from './render/roadLayer';
import { CULL, View } from './render/cull';
import { mark, markOnce } from './loadMarks';
import { early, startBuild, tilesNear } from './loadEarly';
import { LOAD_PROBE, loadReport, longTasks } from './render/perf/loadProbe';
import { ProgramWarmer, nextTask } from './render/perf/warm';
import { drawCensus } from './render/perf/drawCensus';
import { flatBlended, singlePass } from './render/perf/singlePass';
import { hyp } from './sim/fmath';
import { facadeParts, showParts } from './render/perf/facadeParts';
import { FlatBatches } from './render/perf/flatBatches';
import { slabLast, slabLastTake } from './render/perf/slabLast';
import { joinTiles } from './render/perf/joinTiles';
import { UPLOADS } from './render/perf/uploads';
import { poolTest } from './render/poolTest';
import type { PieceField } from './render/pieceField';
import { ktx2Loader, gltfLoader } from './render/ktx2';
import { wayOf, soonness } from './city/streamFocus';
import { PERF } from './render/perf/registry';
import { FrameGovernor, FramePacer, GOVERN, PACE_MS } from './render/perf/governor';
import { lodSheet, type Rung } from './render/perf/lodSheet';
import { FarHide } from './render/perf/farHide';
import { standIns } from './render/perf/cellUpload';
import { HouseDistricts } from './render/perf/districts';
import { CAR_FAR_FROM } from './render/parkedCars';

/** the slope of the road under a car on its route (rad, + = climbing): on a ramp, the car is drawn pitched with it */
const rampPitch = (r: { zAt(s: number): number; length: number } | null | undefined, s: number) =>
  r ? Math.atan((r.zAt(Math.min(r.length, s + 1)) - r.zAt(Math.max(0, s - 1))) / 2) : 0;
const ACCENT = 0xff5b14;
// bump whenever network inputs or the road surface change, so an old saved brain can't override a retrain
const SAVED_KEY = 'milano-autopilot:brain:v4';
// drone-style follow: high enough to clear Milan's ~25 m cornices
// (?v=next: a low follow a few metres above the street, the road and the sky ahead of the car)
const CHASE = NEXT ? { d: 19, p: 1.33 } : { d: 140, p: 0.7 };
// (?v=next: Drive's chase camera, right behind the car: src/render/cameraRig.ts chase)
const DRIVE_CAM = NEXT ? { d: 9.5, p: 1.3 } : { d: 60, p: 0.95 };
const EVO_CAM = { d: 170, p: 0.68 };
const CITY_CAM = { d: 2700, p: 0.6 };
/** how far past the map's side a view's target may be moved (m) */
const EDGE_ROAM = 400;

mark('script');
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = buildHud(document.getElementById('app')!);
const stage = new Stage(canvas);
mark('stage built');
/** how many shader programs the renderer holds: a load mark that carries it says which stage made them */
const programCount = () => `programs ${stage.renderer.info.programs?.length ?? 0}`;
(window as any).__loadReport = () => loadReport(stage.renderer.info.programs as any, (window as any).__loadMarks);
// (?perf=load) every file three's loaders fetch is marked as it arrives: the last one in is what the loader waited for
if (LOAD_PROBE) {
  const manager = THREE.DefaultLoadingManager, itemEnd = manager.itemEnd.bind(manager);
  manager.itemEnd = (url: string) => { mark(`file in: ${url.slice(url.lastIndexOf('/') + 1).slice(0, 60)}`); itemEnd(url); };
}
if (NEXT) {
  document.body.classList.add('v-next');
  document.title = `${BRAND.name} · ${BRAND.place}`;
}
// ?still skips the intro motion; ?cam=x,z,distance,tilt,azimuthDeg pins the camera (for review shots)
const params = new URLSearchParams(location.search);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || params.has('still') || params.has('cam');
if (params.has('still') || params.has('cam')) document.body.classList.add('review');
// lighting look (src/render/looks.ts): ?look=golden | fog | blue (afternoon by default). Set now, while the city is
// built: its sky is prefiltered and the full-screen passes take their final form before any program is asked for
const lookParam = params.get('look');
if (lookParam) stage.setLook(lookParam);
else if (NEXT) stage.setLook('sera');
mark('look set', stage.lookName);

// ------------------------------------------------------------------ boot
let shown = 0;
const setLoad = (text: string, v: number) => {
  ui.loadStage.textContent = text;
  ui.loadBar.style.transform = `scaleX(${v})`;
  const target = Math.round(v * 100);
  const tick = () => { if (shown < target) { shown++; ui.loadPct.textContent = String(shown); requestAnimationFrame(tick); } };
  tick();
};

// ?brain=name drives with brains/name.json instead (a network from a training run, to watch before it is promoted);
// it takes the wheel over one saved in this browser without touching it
const previewBrain = /^[a-z0-9-]{1,40}$/.test(params.get('brain') ?? '') ? params.get('brain')! : null;
/** an asset the start waits for: marked when it has arrived (or failed), so a load that waits says for what */
const awaited = <T>(name: string, p: Promise<T>) => p.finally(() => mark(`asset ${name}`));
const brainPromise = awaited('brain', fetch(new URL(`brains/${previewBrain ?? 'milano'}.json`, document.baseURI)).then((r) => r.json()).catch(() => null));
// Blender-modelled cars; the procedural ones stand in if the file can't be loaded
const carsPromise = awaited('cars', loadCarModels(new URL('models/cars.glb', document.baseURI).href).catch(() => 0));
const furniturePromise = awaited('furniture', loadCarModels(new URL('models/furniture.glb', document.baseURI).href).catch(() => 0));
// (?v=next) Milan's street furniture on one atlas; without it (?kit=0, or its files missing) the older props stand in
// (what stands on the pavements: the finer kit's three sets and the map's bars, shops and stands. On by default on a
// desktop's card; ?scene=0 leaves the pavements to the first kit alone. The lite tier never draws it, so never asks)
const scenePromise = NEXT && !stage.lite && params.get('kit') !== '0' && params.get('scene') !== '0'
  ? Promise.all([Promise.all(['motor', 'life', 'milano'].map((set) => loadKit(new URL('models/v2/', document.baseURI).href, `street-kit4-${set}`, 8))).then(([motor, life, milano]) => ({ motor, life, milano })),
    fetch(new URL('data/street.json', document.baseURI).href).then((r) => (r.ok ? (r.json() as Promise<StreetData>) : null)).catch(() => null)])
  : null;
const kitPromise = NEXT && params.get('kit') !== '0' ? awaited('street kit', loadStreetKit(new URL('models/', document.baseURI).href)) : null;
const heroPromise = awaited('hero', loadHeroModel(new URL('models/hero.glb', document.baseURI).href).catch(() => false));
const treesPromise = awaited('trees', loadTreeModels(new URL('models/trees.glb', document.baseURI).href).catch(() => 0));
// (?v=next on a desktop GPU: the worker also builds the redesign's facades and pavements, and stays to stream relief)
const nextCity = NEXT && !stage.lite;
// (the build was started by src/loadEarly.ts before this code had loaded. Where the GPU turned out weak (the lite
// tier builds the classic city) those workers are let go and the classic build is started here)
const crew = early.next === nextCity ? early.crew : (early.crew.forEach((m) => m.worker.terminate()), mark('build started again', nextCity ? 'redesign' : 'lite tier'), startBuild(nextCity, early.split));
/** the worker that stays after the build, to stream relief (?v=next) */
const worker = crew[0].worker;
// (the classic house blocks' painted atlas, drawn now while the workers build; the redesign's fronts do not read it)
const facadeAtlas = nextCity ? { albedo: new THREE.Texture(), detail: new THREE.Texture() } : createFacadeAtlas(stage.renderer);
// (the look's packed arrays are asked for now, so they download and transcode while the worker builds the city)
if (nextCity) lookTextures(stage.renderer);
// (?v=next on a desktop GPU: shader programs are asked for ahead of the frames that need them and built by the
// browser beside the page, src/render/perf/warm.ts; no frame is drawn behind the loader until they are ready.
// The full-screen passes' programs are asked for now, while the worker builds the city. ?warm=0: as it was)
const warmer = nextCity && params.get('warm') !== '0' ? new ProgramWarmer(stage.renderer, () => stage.post.inputBuffer) : null;
// (each program's build, timed from when it is first seen to when it is first found built: __programTimes(); watched
// every 50 ms for the load's first minute)
if (warmer) { const watch = setInterval(() => warmer.pending(), 50); setTimeout(() => clearInterval(watch), 60000); }
(window as any).__programTimes = () => warmer?.report() ?? null;
warmer?.passes(stage.post.passes as any).then((n) => mark('programs asked for: full-screen passes', `${n} new, ${programCount()}`));
// (the house fronts' program takes the browser about six seconds to build, longer than anything else: it is asked
// for now, on a stand-in drawn as a house block is, with a material from the same function; the city's own finds it
// by its key. Its look is the city's: the same flags, the look already set)
if (warmer) {
  const kit = { u: stage.uniforms, renderer: stage.renderer, sunDir: stage.sunUniform, wet: stage.wet } as unknown as NextKit;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(9), 3, true));
  g.setAttribute('facade', new THREE.BufferAttribute(new Float32Array(12), 4));
  const fm = nextFacade(kit, facadeInputs(kit));
  const front = new THREE.Mesh(g, facadeParts(fm) ?? fm);
  front.castShadow = true;
  warmer.early([front], stage.scene, stage.camera).then((n) => mark('programs asked for: house fronts, early', `${n} new, ${programCount()}`));
}
// (?v=next) the avenue plane trees grown in Blender (public/models/trees-next): their manifest first, for the
// crown sizes the rows are fitted to; the meshes follow and take over from the card trees near the camera
type PlaneManifest = { variants: { name: string; habit: number; footRadius: number; extent: { back: number; front: number; side: number; bottomMin: number } }[] };
let planeManifest: PlaneManifest | null = null;
const planeManifestPromise = nextCity
  ? awaited('plane tree manifest', fetch(new URL('models/trees-next/trees.json', document.baseURI).href).then((r) => r.json() as Promise<PlaneManifest>).then((j) => { planeManifest = j; }).catch(() => {}))
  : Promise.resolve();
let onDetail: ((mesh: DetailMesh) => void) | null = null;
const shares: Partial<CityBuild>[] = [];
/** (the map in tiles, src/city/mapTiles.ts) a piece of the build: the tiles it was built for */
type Piece = CityBuild & { region: [number, number][] };
/** each piece's shares as they come, the tiles built so far, the pieces built after the start's (taken by the city
 *  once it stands) */
const pieceShares = new Map<string, Partial<CityBuild>[]>();
let piecesBuilt = 0;
const laterPieces: Piece[] = [];
let takePiece: ((b: Piece) => void) | null = null;
let loadShown = 0;
// (the simulation's world is built from the map alone: it is built as soon as the map is read, while the workers
// build the city, and the start takes it over when the city is in)
let gotMap!: (map: CityMap) => void;
const mapIn = new Promise<CityMap>((r) => { gotMap = r; });
const worldIn = mapIn.then(startWorld);
// (the far city, src/render/world/farCity.ts, needs only the map's bounds: begun when the map is read, its worker
// builds beside the city's, and its program, asked for on a stand-in, beside theirs. Begun at the boot, as it was,
// its buffers came in after the other programs were ready and the load then waited 1.2-1.8 s more on its program.
// ?farwarm=0 as before)
const farEarly = (map: CityMap) => {
  if (params.get('farwarm') === '0') return;
  const [bx0, by0, bx1, by1] = map.meta.bounds.map((v) => v / 10);
  stage.startFar([bx0, by0, bx1, by1]);
  const s = warmer ? stage.farStandIn() : null;
  if (s) warmer!.early([s], stage.scene, stage.camera).then((n) => mark('programs asked for: far city, early', `${n} new, ${programCount()}`));
};
const onWorker = (from: Worker, tag: string) => async (e: MessageEvent<WorkerMsg>) => {
  const m = e.data;
  // (the workers report side by side: the loader shows the furthest of them and never steps back)
  if (m.type === 'progress') { mark(`worker${tag}: ${m.stage}`); if (m.value >= loadShown) { loadShown = m.value; setLoad(m.stage, m.value); } }
  else if (m.type === 'part') mark(`worker${tag} part: ${m.name}`, `${m.ms} ms`);
  else if (m.type === 'error') { mark('worker failed', m.message); setLoad(`Could not load the map: ${m.message}`, 1); ui.loader.classList.add('failed'); }
  else if (m.type === 'detail') onDetail?.(m.mesh);
  else if (m.type === 'map') {
    mark('map in'); gotMap(m.map); farEarly(m.map);
    // (?v=next: the city's plan drawn on the loader, out from where the car starts)
    if (NEXT) { try { planOnLoader(m.map, [HERO_START[0], HERO_START[1]], stage.phone, ui.loader, ui.loadBar); } catch (e) { console.error(e); } }
  }
  else if (m.region) {
    // (the map in tiles: a piece's shares, put together once every worker has sent its own)
    if (m.last && (from !== worker || !nextCity)) from.terminate();
    const key = m.region.map((t) => t.join(',')).join(';'), list = pieceShares.get(key) ?? [];
    list.push(m.build); pieceShares.set(key, list);
    if (list.length < crew.length) return;
    pieceShares.delete(key);
    const build = Object.assign({}, await mapIn, ...list, { stats: Object.assign({}, ...list.map((b) => b.stats)), tiles: Object.assign({}, ...list.map((b) => b.tiles)), region: m.region }) as Piece;
    keepBuildTiles(build);
    piecesBuilt += m.region.length;
    if (m.seq !== 0) { mark('tile built', `${key}: ${piecesBuilt} of ${early.tileCount} tiles`); if (takePiece) takePiece(build); else laterPieces.push(build); return; }
    mark('worker done', `the start's ${m.region.length} tiles of ${early.tileCount}`);
    await startWith(build);
  }
  else {
    if (from !== worker || !nextCity) from.terminate();
    if (m.share) { mark(`worker${tag} done`); shares.push(m.build); if (shares.length < crew.length) return; }
    // (the pieces of one build: each key comes from one worker; the counts are added together)
    const pieces = m.share ? shares : [m.build];
    const build = Object.assign({}, await mapIn, ...pieces, { stats: Object.assign({}, ...pieces.map((b) => b.stats)), tiles: Object.assign({}, ...pieces.map((b) => b.tiles)) }) as CityBuild;
    // (the flat layers' tiles, split by the workers: the city takes them up by their index, src/city/tiles.ts)
    keepBuildTiles(build);
    mark('worker done');
    await startWith(build);
  }
};
/** the city's build is in (the whole map's, or the tiles round the start): the assets, then the start */
async function startWith(build: CityBuild) {
  {
    setLoad('Starting the engine', 0.97);
    const [brainFile] = await Promise.all([brainPromise, carsPromise, treesPromise, furniturePromise, heroPromise, planeManifestPromise, kitPromise]);
    mark('assets in');
    if (LOAD_PROBE && params.get('perf')!.split(',').includes('hash')) mark('build hash', buildHash(build));
    await boot(build, brainFile, await worldIn);
  }
}
for (const m of crew) m.take(onWorker(m.worker, m.only && m.only !== 'buildings' ? ` (${m.only})` : ''));

/** (?perf=load,hash) every buffer and list of a build in one figure, to show that a build shared between workers is the build of one */
function buildHash(build: CityBuild) {
  let h = 0x811c9dc5, bytes = 0;
  const eat = (u: Uint8Array) => { for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); bytes += u.length; };
  const text = new TextEncoder();
  const walk = (v: unknown, key: string) => {
    eat(text.encode(key));
    if (ArrayBuffer.isView(v)) eat(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    else if (Array.isArray(v) && (v.length === 0 || typeof v[0] !== 'object')) eat(text.encode(JSON.stringify(v)));
    else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) walk((v as Record<string, unknown>)[k], k);
    else eat(text.encode(String(v)));
  };
  walk(build, '');
  return `${(h >>> 0).toString(16)} over ${bytes} bytes`;
}

function loadPilot(file: any): { brain: Brain; source: 'saved' | 'shipped' | 'preview' | 'none' } {
  if (previewBrain) {
    // (a network trained on the honest sensors, 45 inputs or more, drives with them on, as it was trained:
    // research/driving/PLAN.md 3.1, tools/session-env.mjs stage B arm b2)
    const ni = file?.brain?.layout?.[0];
    if (typeof ni === 'number' && ni >= 45) { useInputs(ni); SENSORS.honest = true; SENSORS.radar = 'path'; }
    const b = file ? Brain.fromJSON(file.brain) : null;
    return b ? { brain: b, source: 'preview' } : { brain: new Brain(), source: 'none' };
  }
  try {
    const s = localStorage.getItem(SAVED_KEY);
    const b = s ? Brain.fromJSON(JSON.parse(s)) : null;
    if (b) return { brain: b, source: 'saved' };
  } catch { /* storage unavailable */ }
  const b = file ? Brain.fromJSON(file.brain) : null;
  return b ? { brain: b, source: 'shipped' } : { brain: new Brain(), source: 'none' };
}

/**
 * The simulation's world: its streets, traffic, trams and the car's first trip, from the map alone. The calls and
 * their order are the start's own, so a seed gives the same world. What the world says meanwhile (the first trip's
 * route) is kept and given to the start when it listens.
 */
async function startWorld(map: CityMap) {
  const brainFile = await brainPromise;
  const names = map.meta.names;
  const landmarks: Destination[] = map.meta.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
  const pilot = loadPilot(brainFile);
  // (?seed=N: the simulation's seed, to replay a start; otherwise from the clock)
  const seedParam = Number(params.get('seed'));
  const seed = params.has('seed') && Number.isInteger(seedParam) ? seedParam & 0xffff : Date.now() & 0xffff;
  mark('world', `seed ${seed}`);
  const world = new World(map.graph, map.asphalt, map.furniture, names, pilot.brain, landmarks, seed, map.meta.bounds.map((v) => v / 10) as [number, number, number, number]);
  let said: WorldEvent[] | null = [];
  world.on((e) => said?.push(e));
  await nextTask();
  mark('world: traffic, trams, parking');
  // denser traffic and trams on the real lines (src/sim/appSetup.ts: the measuring tools use the same setup)
  // weak GPUs (lite tier): a little less traffic and fewer trams in the bubble around the car
  const tramCount = Number(params.get('trams') ?? (stage.lite ? 8 : 10)), cars = stage.lite ? (stage.phone ? 55 : 95) : undefined;
  setupLikeApp(world, map.trams, stage.phone, tramCount, cars);
  // (trams spaced as a timetable spaces them, not nose to tail: src/sim/trams.ts)
  if (world.trams) world.trams.headway = 180;
  // (the honest sensors' sat-nav knows the tram tracks, as in training: tools/train-world.ts)
  if (SENSORS.honest && world.trams) { const t = world.trams; SENSORS.nearTrack = (x, y) => t.nearTrack(x, y, 2.0); }
  // (two route searches a simulation step for traffic, the rest wait a step: a step stays a few milliseconds in a
  // frame instead of 10 to 30 when a car tries goal after goal; ?plans=N, 0 for as many as needed)
  const plans = Number(params.get('plans') ?? 2);
  world.traffic.planBudget = plans || Infinity;
  await nextTask();
  // --- the first trip: from the Castello to the Duomo
  const byName = (s: string) => landmarks.find((l) => l.label.includes(s)) ?? landmarks[0];
  mark('world: first trip');
  const begin: [number, number] = [landmarks.indexOf(byName('Castello')), landmarks.indexOf(byName('Duomo'))];
  world.begin(landmarks[begin[0]], landmarks[begin[1]]);
  mark('world: trip set');
  // (the simulation in its own thread, src/sim/link.ts: the page's world becomes its mirror; ?simworker=0 as before)
  const sim = params.get('simworker') !== '0' && typeof Worker !== 'undefined'
    ? new SimLink(world, {
      graph: map.graph, asphalt: map.asphalt, furniture: map.furniture, names, landmarks, bounds: world.bounds as [number, number, number, number], seed,
      pilot: pilot.brain.toJSON(), inputs: SENSORS.honest ? pilot.brain.layout[0] : 0,
      sensors: { honest: SENSORS.honest, radar: SENSORS.radar, leadScale: SENSORS.leadScale, nearTrack: !!SENSORS.nearTrack },
      trams: map.trams, phone: stage.phone, tramCount, cars, headway: world.trams ? world.trams.headway : 0, plans, begin,
    })
    : null;
  /** the start listens from here on: what the world said before, to be said again where the first trip was set */
  const listen = () => { const s = said ?? []; said = null; return s; };
  return { world, names, landmarks, pilot, listen, sim };
}

// ------------------------------------------------------------------ app
async function boot(build: CityBuild, brainFile: any, started: Awaited<ReturnType<typeof startWorld>>) {
  // (with the programs warmed ahead, the start is cut into tasks at its stages, so the loader keeps moving and the
  // models that arrive meanwhile are parsed between them; otherwise it is one task, as it was)
  const breathe = warmer ? nextTask : () => undefined;
  // what the ground looks like everywhere (stone streets, tram corridors, parking, water as well as asphalt):
  // trees, poles and lamps are kept off anything that reads as roadway
  mark('boot');
  // (the map in tiles, src/city/mapTiles.ts: the build is the start's piece, and the rest comes in piece by piece)
  const startTiles = (build as Partial<Piece>).region;
  const groundMap = new RegionGround(startTiles ? tileRange(build.meta.bounds) : undefined);
  groundMap.add(build.ground, startTiles);
  /** a piece's trees off anything that reads as roadway (a tree's ground is its own tile's, so a piece's are the
   *  whole map's) */
  const keepTrees = (b: CityBuild) => {
    const T = b.trees, keep: number[] = [];
    let street = 0;
    for (let i = 0; i < T.length; i += 4) {
      if (groundMap.roadLike(T[i], T[i + 1]) || groundMap.roadLike(T[i] + 0.6, T[i + 1]) || groundMap.roadLike(T[i] - 0.6, T[i + 1]) || groundMap.roadLike(T[i], T[i + 1] + 0.6) || groundMap.roadLike(T[i], T[i + 1] - 0.6)) continue;
      keep.push(T[i], T[i + 1], T[i + 2], T[i + 3]);
      if (i / 4 < b.streetTrees) street++;
    }
    b.trees = Float32Array.from(keep);
    b.streetTrees = street;
  };
  keepTrees(build);
  // (?v=next) what is in sight from the camera: nothing outside the view or behind the house fronts is drawn
  const view = nextCity && build.occluders ? new View(build.occluders) : null;
  /** ?pool=1: the pool's pieces at their planned counts over every tile (src/render/poolTest.ts), once laid */
  let pool: PieceField | null = null;
  if (view) stage.shadowHook = (on) => view.show(on);
  // (weak GPUs keep the lighter ground under ?v=next too)
  await breathe();
  mark('boot: view');
  const city = createCity(build, stage.uniforms, facadeAtlas, nextCity, nextCity ? { u: stage.uniforms, renderer: stage.renderer, sunDir: stage.sunUniform, worker, wet: stage.wet, view: view ?? undefined } : undefined);
  city.forest.view = view;
  if (city.detail) onDetail = (mesh) => city.detail!.accept(mesh);
  stage.scene.add(city.group);
  await breathe();
  // (?v=next) what lies on the roadway: lane lines, wear, covers, zebras, arrows, bays
  const roadLayer = nextCity && build.roadMarks ? new RoadLayer(build.roadMarks, stage.renderer, view ?? undefined) : null;
  if (roadLayer) stage.scene.add(roadLayer.group);
  // (the map in tiles) a piece built after the start's, taken into the city as it stands: its ground, houses, trees,
  // marks and walls, and its lists added to the start's build, which the placement rules read
  let piecesTaken = startTiles?.length ?? 0;
  const cat = <A extends Float32Array>(a: A | undefined, b: A | undefined) => { if (!a || !b?.length) return a ?? b; const c = new Float32Array(a.length + b.length); c.set(a); c.set(b, a.length); return c as A; };
  /** what the later parts of the start hook on (the culler, the house districts, the follow camera) */
  let tookLate: ((b: Piece, chimneys: THREE.InstancedMesh, replaced: THREE.InstancedMesh | null, blocks: THREE.Mesh[]) => void) | null = null;
  const takeIn = (b: Piece) => {
    groundMap.add(b.ground, b.region);
    keepTrees(b);
    const { chimneys, replaced, blocks } = city.addRegion(b);
    // (the new ground writes its depth as the first did: the slab, laid after it, then leaves it be)
    slabLastTake(city.group);
    if (b.occluders?.length) { view?.addWalls(b.occluders); pool?.addWalls(b.occluders); }
    if (roadLayer && b.roadMarks) roadLayer.addMarks(b.roadMarks);
    // (the start's build becomes the whole map's: street trees first, then the parks')
    const ns = build.streetTrees, bs = b.streetTrees, T = new Float32Array(build.trees.length + b.trees.length);
    T.set(build.trees.subarray(0, ns * 4)); T.set(b.trees.subarray(0, bs * 4), ns * 4);
    T.set(build.trees.subarray(ns * 4), (ns + bs) * 4); T.set(b.trees.subarray(bs * 4), (ns + bs) * 4 + (build.trees.length - ns * 4));
    build.trees = T; build.streetTrees = ns + bs;
    build.walls = cat(build.walls, b.walls); build.occluders = cat(build.occluders, b.occluders);
    if (build.passageCam && b.passageCam) build.passageCam = { walls: cat(build.passageCam.walls, b.passageCam.walls)!, rooms: cat(build.passageCam.rooms, b.passageCam.rooms)! };
    if (build.roadMarks && b.roadMarks) build.roadMarks.crossings = build.roadMarks.crossings.concat(b.roadMarks.crossings);
    if (b.houses) build.houses = b.houses;
    // (every piece counts the whole map's houses; its own trees)
    build.stats = { ...build.stats, trees: build.stats.trees + b.stats.trees };
    piecesTaken += b.region.length;
    tookLate?.(b, chimneys, replaced, blocks);
  };
  // (the pieces that were built while the start waited on its assets: taken now, before the placement rules run)
  for (const b of laterPieces.splice(0)) { takeIn(b); await breathe(); }
  const allTaken = () => !startTiles || piecesTaken >= (early.tileCount ?? 0);
  if (startTiles) mark('boot: pieces taken', `${piecesTaken} of ${early.tileCount} tiles`);
  // (?v=next) the flat blended layers on the roadway drawn in one pass, both faces at once, not three's two passes
  // (src/render/perf/singlePass.ts): 0 pixels differ at A, S, H, M, Z, T, D and A at night (design/PERF-LOG.md);
  // ?single=0 as before
  const flatLayers = nextCity ? flatBlended(stage.scene) : [];
  singlePass(flatLayers, params.get('single') !== '0');
  // (the city's programs are asked for now, while the rest of the start runs: they are most of them)
  warmer?.scene(stage.scene, stage.camera).then((n) => mark('programs asked for: the city', `${n} new, ${programCount()}`)).catch((e) => mark('warming failed', String((e as Error)?.stack ?? e).slice(0, 1500)));
  await breathe();
  mark('boot: city and road layer');
  // modelled landmarks stream in after the first frame
  const landmarks3d = placeLandmarks(stage.scene);
  landmarks3d.update(HERO_START[0], HERO_START[1]);
  const { world, names, landmarks, pilot, sim } = started;

  ui.nBuildings.textContent = build.stats.buildings.toLocaleString('en');
  ui.nStreets.textContent = world.streets.roadWidth.length.toLocaleString('en');
  ui.nTrees.textContent = (Math.round(build.stats.trees / 100) * 100).toLocaleString('en');
  ui.nStreetTrees && (ui.nStreetTrees.textContent = build.streetTrees.toLocaleString('en'));

  // --- scene objects
  const hero = heroMesh(ACCENT);
  stage.scene.add(hero);
  // the rubber the car you drive leaves where its tyres slide (one draw)
  const skids = new SkidMarks();
  stage.scene.add(skids.mesh);
  // what the car you drive throws off: tyre smoke, sparks, chips (?fx=0: none; the car drives the same without them)
  const fx = params.get('fx') === '0' ? null : new DriveFx(stage.uniforms.uNight);
  if (fx) stage.scene.add(fx.group);
  // cars parked along the kerbs (render only), loaded after the first frame
  const crossingPts: number[] = [];
  for (let i = 0; i < build.furniture.crossings.length; i += 2) { const n = build.furniture.crossings[i]; crossingPts.push(world.streets.x[n], world.streets.y[n]); }
  const parked = new ParkedCars();
  stage.scene.add(parked.group);
  // modern textured cars (tools/blender/modern_cars.py): moving traffic and parked cars; until they load,
  // the earlier Blender cars stand in
  const CAR_MODELS: Record<string, string> = Object.fromEntries(['fiat_500', 'punto', 'prius'].map((n) => [n, new URL(`models/cars/${n}.glb`, document.baseURI).href]));
  // (?v=next, culling on: every car's shadow from one mesh a model, drawn into the shadow map alone)
  const carCasters = !!view && CULL.casters && CULL.lod;
  if (carCasters) parked.castWith(view!.shadowOnly);
  if (stage.lite) parked.setLite();
  parked.load(CAR_MODELS).catch((e) => console.warn('parked cars not loaded', e));
  const modelTraffic = new ModelFleet(160, true);
  if (carCasters) modelTraffic.castWith(view!.shadowOnly);
  if (nextCity && CULL.lod) { modelTraffic.nearFrom = 24; modelTraffic.farFrom = 42; modelTraffic.flatFrom = 60; }
  // (the far copies' pictures and shells show holes and stray dark patches at 40 to 150 m, review/lod-*.jpg: the mid
  // copy, clean at every distance, stands in out to 200 m, where a car is under 25 px; design/PERF.md)
  if (nextCity && CULL.lod && CAR_FAR_FROM) modelTraffic.farFrom = CAR_FAR_FROM;
  Promise.all(Object.entries(CAR_MODELS).map(([t, u]) => modelTraffic.load(t, u))).then(() => stage.scene.add(modelTraffic.mesh)).catch((e) => console.warn('traffic models not loaded', e));
  // a Milan mix: Fiats everywhere, white Prius taxis
  const modelOf = (t: number) => { const u = (t * 7.31) % 1; return u < 0.42 ? 'fiat_500' : u < 0.8 ? 'punto' : 'prius'; };
  const colourOf = (t: number) => (modelOf(t) === 'prius' && (t * 13.7) % 1 < 0.7 ? 0xf4f3ef : Fleet.colorFor(t));
  await breathe();
  mark('boot: street furniture');
  if (world.parked) parked.setSpots(world.parked.spots);
  // (the car you drive shoves parked cars, which then stand where they stop, and gives the traffic's cars a push
  // along their way: src/sim/handling.ts)
  world.manual.onShove = (id, x, y, h) => {
    const sp = world.parked?.spots[id - PARKED_IDS];
    if (sp) { sp.x = x; sp.z = y; sp.h = h; parked.moved(sp); }
  };
  world.manual.onPush = (id, dv) => {
    const c = world.traffic.cars.find((t) => t.id === id);
    if (c) c.car.v = Math.max(0, c.car.v + dv);
  };
  // (bays are painted on the street's ground: a car parked on a deck has none drawn under it)
  if (roadLayer && world.parked) roadLayer.setBays(world.parked.spots.filter((s) => !s.lvl), (x, z, dx, dz, max) => world.surface.ray(x, z, dx, dz, max, ON_STREET));
  // (?v=next: from above, one draw a flat layer in place of one a tile, src/render/perf/flatBatches.ts; ?batches=0 as before)
  // (the map in tiles: the ground's tiles share one material and clip by each vertex's tile, src/render/city.ts
  // clipByTile; a piece's are batched as the other layers are, and joined with the rest once every tile is in)
  let batches = nextCity && params.get('batches') !== '0' ? new FlatBatches([city.group, roadLayer?.group], startTiles ? undefined : build.ground.index) : null;
  PERF.batches = batches;
  if (batches && params.get('batches') === 'all') batches.always = true;
  // (the ground's base slab laid last, where nothing covers it, src/render/perf/slabLast.ts; ?slab=0 as before)
  if (nextCity) slabLast(city.group, params.get('slab') !== '0');
  PERF.slabLast = (on: boolean) => slabLast(city.group, on);
  // (?v=next: from the city view, a draw a district of house cells in place of one a cell, src/render/perf/districts.ts;
  // ?districts=0 as before)
  const districts = city.stream && params.get('districts') !== '0' ? new HouseDistricts(city.group, city.stream.meshes) : null;
  PERF.districts = districts;
  // (?facadeproof=1: the house blocks drawn in parts or whole, src/render/perf/facadeParts.ts)
  PERF.facadeParts = (on: boolean, sorted = false) => showParts(city.stream?.meshes ?? [], city.buildingMaterial, on, sorted);
  // (?v=next&farhide=1: from high up, the network's own car's small parts and the trams' interiors are left out,
  // src/render/perf/farHide.ts. Off: at 1,200 m the trams' windows showed the street through them, 1,285 px changed by
  // up to 34 levels, for 22 calls in a frame that already holds its beat with room to spare)
  const farHideOn = nextCity && params.get('farhide') === '1';
  const heroFar = farHideOn ? new FarHide(320, 260) : null, tramFar = farHideOn ? new FarHide(420, 360) : null;
  heroFar?.take(hero, (o) => { const b = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); return Math.max(b.x, b.y, b.z) < 0.8; });
  let tramsTaken = false;
  PERF.farHide = { hero: heroFar, trams: tramFar };
  const tramView = new TramView(12);
  // (the trams' places before each step of the simulation, kept by their view, which draws them between those and
  // where the step leaves them, as the cars are drawn; the simulation itself is untouched)
  const stepWorld = world.step.bind(world);
  world.step = (dt?: number) => { tramView.keep(world.trams); return stepWorld(dt); };
  tramView.view = view;
  tramView.load(new URL('models/tram.glb', document.baseURI).href).then(() => stage.scene.add(tramView.group)).catch((e) => console.warn('tram not loaded', e));
  // phones: fewer cars around, lighter levels of detail sooner
  if (stage.phone) { city.forest.nearR = 90; city.forest.midR = 300; city.forest.cull = 650; }
  // (new geometry to the graphics card a frame, src/render/perf/uploads.ts; ?upf=<MB>)
  UPLOADS.perFrame = Number(params.get('upf') ?? (stage.phone || stage.lite ? 1.5 : 6)) * 1048576;
  // weak GPUs are vertex-bound (a Redmi Note 9S drew 1.8 M tree triangles a frame with shadows): lighter trees
  // sooner, fewer far ones, shadows from the near ones only
  if (stage.lite) { city.forest.nearR = 45; city.forest.midR = 180; city.forest.cull = 480; city.forest.setShadowLods(1); }
  const traffic = new Fleet(140, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.18 }), true, ['hatch', 'sedan', 'van', 'taxi'], true);
  if (stage.phone) { traffic.farFrom = 45; modelTraffic.nearFrom = 22; modelTraffic.farFrom = 70; }
  stage.scene.add(traffic.mesh);
  const ghosts = new Fleet(260, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.38, depthWrite: false }), false);
  ghosts.mesh.renderOrder = 3;
  stage.scene.add(ghosts.mesh);
  const routeLine = new RouteLine(ACCENT, stage.uniforms.uTime);
  stage.scene.add(routeLine.mesh);
  const rays = new Rays(RAY_ANGLES.length, stage.uniforms.uTime, ACCENT);
  stage.scene.add(rays.lines);
  const beacon = new Beacon(ACCENT, stage.uniforms.uTime);
  stage.scene.add(beacon.group);
  const halo = new Halo(ACCENT);
  stage.scene.add(halo.mesh);
  // The placement rules' work (street furniture, the tram overhead, lamps, tree rows, street life, the street scene,
  // pigeons, the posts the car meets): made once at the start. With the map in tiles and some still coming, it is made
  // over the tiles in hand (nothing stands on a tile not built yet), and made again over the whole map once all are in.
  let houses!: Footprints, placeOn!: ReturnType<typeof placementRaster>, kit: ReturnType<typeof kitBatches> | undefined;
  let kit4: NonNullable<Awaited<typeof scenePromise>>[0] | null = null, streetData: NonNullable<Awaited<typeof scenePromise>>[1] | null = null;
  let fine: ReturnType<typeof kit4Sinks> | null = null, furniture!: StreetFurniture, overhead: ReturnType<typeof tramOverhead> | null = null;
  let lamps!: ReturnType<typeof streetLamps>['pools'], lampPosts!: ReturnType<typeof streetLamps>['posts'], culler!: InstanceCuller;
  let planeTrees: PlaneTrees | null = null, planeTreesIn: Promise<PlaneTrees> | null = null;
  let avenue: AvenueRows | null = null, avenueStats: ReturnType<typeof avenueTrees>['stats'] | null = null, avenueCrowns: Crown[][] | undefined;
  let trunks: number[] = [];
  /** the avenue rows' trees, for the posts the car you drive meets */
  let avenueTreesAt: readonly { x: number; z: number; scale: number }[] = [];
  let life: ReturnType<typeof streetLife> | null = null;
  let sceneStats: SceneStats | null = null, sceneLod: LodBatch[] = [], sceneSteps: Generator<void, SceneStats> | null = null, sceneStart: (() => void) | null = null;
  let pigeons: Pigeons | null = null, kitTall: THREE.InstancedMesh | null = null, kitKerb: THREE.InstancedMesh | null = null;
  let drivePosts!: ReturnType<typeof drivePostsFrom>['grid'], postSources!: ReturnType<typeof drivePostsFrom>['sources'], knocked!: KnockedProps;
  /** whether the placement was made over the whole map */
  let placedWhole = false;
  const placeAll = async () => {
  placedWhole = allTaken();
  // (the placement rules, src/city/placement.ts: every foot off the roadway and out of the houses; crowns, arms and
  // spans clear of the walls at their height)
  // (the houses, and the decks as solids from the ground to above their railings: nothing stands under a deck's edge)
  houses = new Footprints(withDecks(build.houses, build.asphalt.deck, new Decks(build.graph), build.asphalt.deckSide, build.deckTop));
  placeOn = placementRaster(groundMap.raster(world.surface), houses);
  kit = nextCity && streetKit() ? kitBatches(streetKit()!, stage.uniforms.uNight, stage.uniforms.uFocus) : undefined;
  // (the finer kit: Milan's own bin, iron post, panettone and shelter take the first kit's places where its set loaded)
  [kit4, streetData] = (nextCity && build.walls && scenePromise ? await scenePromise : null) ?? [null, null];
  fine = kit4 && (kit4.motor || kit4.life || kit4.milano) ? kit4Sinks(kit4, stage.uniforms.uNight) : null;
  if (kit && fine) kit.fine = kit.kerb.fine = fine;
  await breathe();
  // (models: the house fronts, so a shelter never stands in a house)
  furniture = new StreetFurniture(world.streets, world.signals, placeOn, build.furniture.busStops ?? [], kit, nextCity ? build.walls : undefined);
  stage.scene.add(furniture.group);
  await breathe();
  // (?v=next) the tram overhead: wires over every track, poles on the pavements beside them, lanterns on the spans
  overhead = nextCity ? tramOverhead(tramLines(build.trams), placeOn, furniture.poles, kit, houses) : null;
  await breathe();
  ({ pools: lamps, posts: lampPosts } = streetLamps(world.streets, stage.uniforms.uNight, placeOn, world.signals.degree, furniture.poles, kit, overhead?.lamps, houses, build.deckLamps, build.deckSoffit));
  stage.scene.add(lamps, lampPosts);
  // static instanced props are drawn only near the camera (three.js culls an InstancedMesh as one block)
  culler = new InstanceCuller();
  culler.view = view;
  parked.view = view;
  if (stage.phone) culler.scale = 0.6;
  furniture.cullWith(culler);
  culler.add(lampPosts); culler.add(lamps); culler.add(city.chimneys, 0.8);
  if (overhead) { stage.scene.add(overhead.group); if (!kit) culler.add(overhead.poles); }
  // (?v=next) the tree rows of the viali and wide streets, fitted between kerb and house fronts
  await breathe();
  mark('boot: tree rows');
  avenue = null; avenueStats = null; avenueCrowns = undefined;
  trunks = [];
  /** the avenue rows' trees, for the posts the car you drive meets */
  avenueTreesAt = [];
  if (nextCity && city.cards && build.walls) {
    const xz = (mesh: THREE.InstancedMesh, out: number[]) => { const a = mesh.instanceMatrix.array; for (let i = 0; i < mesh.count; i++) out.push(a[i * 16 + 12], a[i * 16 + 14]); };
    const poles: number[] = furniture.poles.flat(), tall: number[] = [];
    xz(lampPosts as THREE.InstancedMesh, tall);
    if (overhead) xz(overhead.poles, tall);
    const mapped: number[] = [];
    for (let i = 0; i < build.streetTrees; i++) mapped.push(build.trees[i * 4], build.trees[i * 4 + 1]);
    // fitted to the grown plane trees' crowns where their manifest arrived (per habit, the larger of its two variants)
    const pv = planeManifest?.variants.filter((v) => v.habit <= 2) ?? [];
    const extents = pv.length ? [0, 1, 2].map((h) => {
      const vs = pv.filter((v) => v.habit === h);
      return { back: Math.max(...vs.map((v) => v.extent.back)), front: Math.max(...vs.map((v) => v.extent.front)), side: Math.max(...vs.map((v) => v.extent.side)), bottom: Math.min(...vs.map((v) => v.extent.bottomMin)) };
    }) : undefined;
    const rows = avenueTrees({
      roads: build.graph.roads, narrowed: build.graph.narrowed, nodeX: world.streets.x, nodeY: world.streets.y, degree: world.signals.degree, names,
      raster: placeOn, surfAt: (x, z) => groundMap.surfAt(x, z), walls: build.walls, mapped, poles, lamps: tall, crossings: crossingPts,
      extents, foot: pv.length ? Math.max(...pv.map((v) => v.footRadius)) : undefined, footprints: houses,
    });
    avenue = new AvenueRows(rows.trees, city.cards);
    dressPits(avenue.pits, treeFeet(rows.trees));
    if (view) avenue.useView(view);
    avenueStats = rows.stats; avenueCrowns = rows.crowns;
    stage.scene.add(avenue.group);
    if (extents) {
      const rowsRef = avenue;
      // (loaded once: the park trees take them once, the rows of each laying out)
      planeTreesIn ??= loadPlaneTrees({ base: new URL('models/trees-next/', document.baseURI).href, anisotropy: stage.renderer.capabilities.getMaxAnisotropy(), uniforms: { uTime: stage.uniforms.uTime, uSunDir: stage.sunUniform } })
        .then((pt) => { mark('plane trees in'); planeTrees = pt; city.forest.usePlaneTrees(pt); return pt; });
      planeTreesIn.then((pt) => { if (avenue === rowsRef) rowsRef.usePlaneTrees(pt); }).catch((e) => console.warn('plane trees not loaded', e));
    }
    culler.add(avenue.pits, 0.6);
    for (const t of rows.trees) trunks.push(t.x, t.z);
    avenueTreesAt = rows.trees;
  }
  // (?v=next) bollards and bins on the pavements
  await breathe();
  mark('boot: street life');
  // (models: the ground's surface and the bus stops, so a kiosk stands on paving and clear of a shelter)
  life = nextCity ? streetLife(world.streets, placeOn, trunks, kit, build.walls, (x, z) => groundMap.surfAt(x, z), build.furniture.busStops, mappedEdicole(build.houses, (x, z) => placeOn.isRoad(x, z))) : null;
  if (life) { stage.scene.add(life.group); for (const mesh of life.meshes) culler.add(mesh, 0.55); }
  // (what makes the pavements lived in: scooters, bicycles, the bars' tables, vases, benches)
  // Laid out between frames once the page is up (the placing asks every bar, shop and 15 m of kerb in the city of its
  // pavement: seconds of work, and the opening looks down from the air meanwhile), so it adds nothing to the load.
  sceneStats = null; sceneLod = []; sceneSteps = null; sceneStart = null;
  const sceneOut = { dx: 0, dz: 0, k: -1 };
  if (fine) {
    mark('boot: street scene');
    // (every set's pictures go to the card now: the scene's own batches are built seconds after the page is up)
    for (const k of [kit4!.motor, kit4!.life, kit4!.milano]) if (k) for (const t of [k.base, k.fx, k.mask]) stage.renderer.initTexture(t);
    for (const [i, b] of fine.lod.entries()) furniture.group.add(b.build(`kit4-${i}`));
    // (what the first kit handed over is drawn from the start; the scene's own copies come in a second batch each)
    sceneLod = [...fine.lod];
    // (the map in tiles: laid out once every tile is in, over the whole map)
    if (streetData && build.walls && allTaken()) {
      const rest = kit4Sinks(kit4!, stage.uniforms.uNight);
      const stats = sceneStats = newSceneStats();
      sceneSteps = streetSceneSteps(world.streets, placeOn, rest, streetData, {
        walls: build.walls, surfAt: (x, z) => groundMap.surfAt(x, z), trunks, taken: life?.taken, busStops: build.furniture.busStops, crossings: build.roadMarks?.crossings,
        wallOut: (x, z, max) => { const d = houses.wallDist(x, z, max, 0, undefined, sceneOut); return Math.abs(d) >= max || sceneOut.k < 0 ? null : { x: x - sceneOut.dx * d, z: z - sceneOut.dz * d, nx: sceneOut.dx, nz: sceneOut.dz }; },
      }, stats);
      const steps = sceneSteps;
      const laid = () => {
        for (const [i, b] of rest.lod.entries()) { furniture.group.add(b.build(`kit4-scene-${i}`)); sceneLod.push(b); }
        mark('street scene laid', `${stats.ms} ms of placing`);
      };
      // (6 ms of placing a turn, a frame's breath between turns; ?scene=now lays it all out before the page is up)
      const turn = () => { const t = performance.now(); for (;;) { const r = steps.next(); if (r.done) { Object.assign(stats, r.value); laid(); return; } if (performance.now() - t > 6) break; } setTimeout(turn, 4); };
      if (params.get('scene') === 'now') { for (;;) { const r = steps.next(); if (r.done) { Object.assign(stats, r.value); laid(); break; } } } else sceneStart = () => setTimeout(turn, 300);
    }
  }
  // (pigeons on a few of the squares: one draw, near the view only)
  pigeons = nextCity ? new Pigeons(FLOCK_SITES, placeOn) : null;
  if (pigeons) stage.scene.add(pigeons.mesh);
  // (the kit's two draws: what stands tall, what stands at the kerb)
  kitTall = null; kitKerb = null;
  if (kit) { const tall = (kitTall = kit.tall.build('kit-tall')), kerb = (kitKerb = kit.kerb.build('kit-kerb')); furniture.group.add(tall, kerb); culler.add(tall); culler.add(kerb, 0.55); }
  // the posts the car you drive meets as solids: the kit's posts, bollards and bins, and the trees' trunks
  ({ grid: drivePosts, sources: postSources } = drivePostsFrom({ tall: kitTall, kerb: kitKerb, poles: furniture.poles, lampPosts, trees: build.trees, avenue: avenueTreesAt, built: (m) => culler.all(m), under: (x, y) => world.surface.isUnder(x, y) }));
  // (the bins, bollards and signs it knocks over, flung and left lying: the world's, so drawn with the effects off too)
  const groundAt = { h: 0, nx: 0, ny: 0 };
  knocked = new KnockedProps(culler, postSources, (x, z) => { const g = world.manual.ground; if (!g) return 0; g.wheel(x, z, 1, 0, 0.02, 0.02, groundAt); return groundAt.h; });
  mark('boot: posts for the car you drive', `${drivePosts.count}`);
  };
  await placeAll();
  /** the placement's work taken out of the scene, to be made again */
  const unplace = () => {
    for (const o of [furniture.group, lamps, lampPosts, overhead?.group, avenue?.group, life?.group, pigeons?.mesh]) {
      if (!o) continue;
      stage.scene.remove(o);
      o.traverse((x) => { if ((x as THREE.InstancedMesh).isInstancedMesh) (x as THREE.InstancedMesh).dispose(); });
    }
  };
  // (?v=next) the hero's contact shadow: a soft dark pool under the car, so it sits on the street in sun and in shade
  let contact: THREE.Mesh | null = null;
  if (nextCity) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 6, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.82)'); grad.addColorStop(0.55, 'rgba(0,0,0,0.5)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    contact = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 2.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, color: 0x000000 }));
    contact.renderOrder = -4.3;
    stage.scene.add(contact);
    // the Outlaw's paint: a clear coat over the colour, chrome that mirrors the street
    hero.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | THREE.MeshPhysicalMaterial[] | undefined;
      if (!mm) return;
      for (const mat of Array.isArray(mm) ? mm : [mm]) {
        if (/Body_Paint|Fenders|Bumpers/.test(mat.name)) {
          if ('clearcoat' in mat) { mat.clearcoat = 1; mat.clearcoatRoughness = 0.07; }
          // (the model's paint is pure metal, which is only as green as what it mirrors: here it is paint under lacquer)
          mat.metalness = Math.min(mat.metalness, 0.25);
          mat.roughness = Math.min(mat.roughness, 0.45); mat.envMapIntensity = 1.5; mat.needsUpdate = true;
        } else if (/Chrome|Metal$/.test(mat.name)) { mat.metalness = 1; mat.roughness = Math.max(mat.roughness, 0.06); mat.envMapIntensity = 1.8; }
      }
    });
  }
  const probe = { x: 1e9, y: 0, z: 1e9, force: true };
  // (the reflection probe draws the street: house fronts, ground, trees and sky. Its furniture is too small to
  // read in a reflection and is left out of it)
  const probeSet = () => {
    const probeSkips: THREE.Object3D[] = [parked.group, modelTraffic.mesh, traffic.mesh, tramView.group, furniture.group, lampPosts, lamps];
    if (city.detail) probeSkips.push(city.detail.group);
    if (overhead) probeSkips.push(overhead.group);
    if (life) probeSkips.push(life.group);
    if (pigeons) probeSkips.push(pigeons.mesh);
    // (what the car you drive throws off is never in it: a cloud of tyre smoke round the car turned the whole city's
    // light white, as the probe stands at the car)
    return [hero, skids.mesh, halo.mesh, routeLine.mesh, rays.lines, beacon.group, ...(contact ? [contact] : []), ...(fx ? [fx.group] : []), ...(CULL.probe ? probeSkips : [])];
  };
  /** what the probe leaves out, gathered once (not an array a face), and again when the placement is made again */
  let probeHides: THREE.Object3D[] = probeSet();
  /** house blocks before the ground, the sky after everything solid (or as it was) */
  const applyOrder = (on: boolean) => {
    if (!city.stream) return;
    city.stream.setOrder(on ? -7 : 0);
    stage.skyLast(on);
  };
  applyOrder(CULL.order);
  const sunSeen = new THREE.Vector3();
  let pickLook: () => void = () => {};
  if (params.has('wet')) stage.wet.value = 1;
  const beams = new Headlights(220, stage.uniforms.uNight);
  stage.scene.add(beams.mesh);

  await breathe();
  mark('boot: camera, interface');
  const rig = new CameraRig(stage.camera, canvas);
  // (the follow camera keeps out of the houses: their walls, as for the view)
  if (nextCity && build.occluders) rig.clear = new CameraClear(build.occluders, build.passageCam);
  // (the drive camera over the bus shelters' roofs, never in them: 0.4 m over a roof, asked within a metre of it)
  {
    const B = furniture.shelterBoxes, grid = new Map<number, number[]>(), key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
    for (let n = 0; n < B.length; n += 5) {
      const i = Math.floor(B[n] / 8), j = Math.floor(B[n + 1] / 8);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const k = key(i + di, j + dj); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(n); }
    }
    rig.propTop = (x, z) => {
      const l = grid.get(key(Math.floor(x / 8), Math.floor(z / 8)));
      let top = 0;
      if (l) for (const n of l) {
        const dx = x - B[n], dz = z - B[n + 1], a = dx * B[n + 2] + dz * B[n + 3], b = dx * B[n + 3] - dz * B[n + 2];
        if (a > -1.75 && a < 1.85 && b > -2.9 && b < 2.9) top = Math.max(top, B[n + 4] + 0.4);
      }
      return top;
    };
  }
  if (NEXT) {
    rig.lift = 1.7;
    // foliage sits in the late light as dusty olive, not as fresh paint
    if (!nextCity) city.forest.group.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined; if (mm?.color) mm.color.setRGB(0.6, 0.64, 0.5); });
    routeLine.fine = true;
  }
  const [bx0, by0, bx1, by1] = build.meta.bounds.map((v) => v / 10);
  stage.setMapBounds([bx0, by0, bx1, by1], landmarks.map((l) => [l.x, l.y] as const));
  // (the facade relief near the camera: its programs were made at the first frame, which waited on them; asked for
  // now on a stand-in, they build beside the rest. ?farwarm=0 as before)
  if (warmer && city.detail && params.get('farwarm') !== '0') warmer.early([city.detail.standIn()], stage.scene, stage.camera).then((n) => mark('programs asked for: facade relief, early', `${n} new, ${programCount()}`));
  // (the camera may be moved on into the fog bank past the map's edge, ./render/edgeFog.ts, a few hundred metres)
  rig.bounds = { minX: bx0 - EDGE_ROAM, maxX: bx1 + EDGE_ROAM, minZ: by0 - EDGE_ROAM, maxZ: by1 + EDGE_ROAM };

  // (the map in tiles) a piece taken from now on: one a frame (src/main.ts frame), its chimneys to the culler, its
  // house cells to the districts, its walls to the follow camera; once every tile is in, the districts are joined again
  // and the placement made again over the whole map where it was made over a part
  const pieceQueue: Piece[] = [];
  let finishing = false;
  const finish = async () => {
    if (finishing) return;
    finishing = true;
    mark('map: every tile in', `${piecesTaken} tiles`);
    // (the flat layers that came in pieces joined, each into one set of buffers, and batched again: from above, one
    // draw a layer, src/render/perf/joinTiles.ts)
    if (batches) {
      const always = batches.always;
      batches.undo();
      const joined = joinTiles([city.group, roadLayer?.group]);
      batches = new FlatBatches([city.group, roadLayer?.group]);
      batches.always = always;
      PERF.batches = batches;
      mark('map: flat layers joined', `${joined} tiles, ${batches.stats.layers} layers`);
      // (the joined layers' whole lists sent behind the drive: the first climb to the city view sent them all in one
      // frame, 40 MB and more)
      if (warmer) { const wholes = batches.layers.map((l) => l.whole); void warmer.buffers(standIns(wholes)).then(() => mark('map: whole layers sent', `${wholes.length} layers`)); }
      await nextTask();
    }
    // (the districts are built and sent as the camera climbs, and let go once it has stayed down: the frame below;
    // ?districts=keep builds and sends them all now and keeps them, as a whole build does)
    if (districts && (params.get('districts') === 'keep' || !warmer)) {
      while (districts.buildOne()) await nextTask();
      const dm = districts.meshes, d = districts;
      if (warmer) void warmer.buffers(standIns(dm)).then(() => { d.sentAll(); mark('house districts sent', `${dm.length} districts, ${d.stats.MB} MB`); });
      else districts.sentAll();
    } else if (districts) districtsOnDemand = true;
    if (!placedWhole) {
      const t0 = performance.now();
      unplace();
      await placeAll();
      probeHides = probeSet();
      driveHouses = null;
      // (the street scene is laid over the whole map only: after the reveal, now)
      if (document.body.classList.contains('ready')) { sceneStart?.(); startPool(); }
      mark('map: placement made again over the whole map', `${Math.round(performance.now() - t0)} ms`);
    }
  };
  tookLate = (b, chimneys, replaced, blocks) => {
    // (the city's chimneys in one mesh, grown by the piece's)
    if (replaced) culler.remove(replaced);
    culler.add(chimneys, 0.8);
    if (districts) districts.addCells(blocks);
    if (b.occluders?.length || b.passageCam) rig.clear?.add(b.occluders ?? new Float32Array(0), b.passageCam);
    ui.nBuildings.textContent = build.stats.buildings.toLocaleString('en');
    ui.nTrees.textContent = (Math.round(build.stats.trees / 100) * 100).toLocaleString('en');
    if (allTaken()) void finish();
  };
  if (startTiles) { takePiece = (b) => { pieceQueue.push(b); }; if (allTaken()) void finish(); }
  /** the tile the car was last in, for the order of the tiles still to build */
  let heroTile = '';
  /** (the map in tiles) the districts built and sent as the camera climbs, let go 20 s after it came down */
  let districtsOnDemand = false, lowSince = 0;
  /** (?pool=1) the pool test is laid once, for the budget */
  let poolStarted = false;
  const startPool = () => {
    if (params.get('pool') !== '1' || poolStarted) return;
    poolStarted = true;
    const r = tileRange(build.meta.bounds), all: [number, number][] = [];
    for (let i = r[0]; i <= r[2]; i++) for (let j = r[1]; j <= r[3]; j++) all.push([i, j]);
    void poolTest(new URL('pool-test/', document.baseURI).href, all, build.walls ?? new Float32Array(0), (x, z) => placeOn.isRoad(x, z)).then((t) => {
      pool = t.field; stage.scene.add(t.field.group);
      // (the copies behind the house fronts left out, off the page: ?sight=0 draws them)
      t.field.sight = !!view && CULL.occlusion && params.get('sight') !== '0';
      if (build.occluders) t.field.addWalls(build.occluders);
      // (out of the reflection probe, as the street's furniture is: too small to read in a reflection)
      if (CULL.probe) probeHides.push(t.field.group);
      (window as unknown as { __pool: typeof t }).__pool = t;
      mark('pool pieces laid', `${t.models} pieces, ${t.copies} copies, ${t.perTile} a tile, ${Math.round(t.bytes / 1048576)} MB of geometry`);
    }).catch((e) => mark('pool pieces failed', String(e)));
  };
  /** where the city is wanted next (src/city/streamFocus.ts): the car's way, along its route where Autopilot drives
   *  it; and the view's centre, where the camera looks away from the car */
  const streamWays = (): Float64Array[] => {
    const h = world.hero;
    const list = [wayOf({ x: h.x, z: h.y, vx: h.v * Math.cos(h.h), vz: h.v * Math.sin(h.h), route: world.mode !== 'drive' ? h.route : null, progress: h.progress })];
    if (hyp(rig.target.x - h.x, rig.target.z - h.y) > 150) list.push(wayOf({ x: rig.target.x, z: rig.target.z, vx: 0, vz: 0 }));
    return list;
  };
  /** what a piece sends to the graphics card when it is taken in (its house blocks wait for the stream) */
  const pieceBytes = (b: Piece) => {
    let n = 0;
    const walk = (v: unknown, depth: number) => {
      if (!v || typeof v !== 'object') return;
      if (ArrayBuffer.isView(v)) { n += v.byteLength; return; }
      if (depth > 3) return;
      for (const x of Object.values(v as object)) walk(x, depth + 1);
    };
    for (const part of [b.ground, b.skirt, b.pavement, b.roadMarks, b.decks, b.deckTop]) walk(part, 0);
    return n;
  };

  const net = new NetworkView();
  ui.netHost.append(net.canvas);

  // --- destination index, west to east like reading the map
  const stops = landmarks.slice().sort((a, b) => a.x - b.x);
  const stopButtons = new Map<string, HTMLButtonElement>();
  for (const d of stops) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.textContent = d.label;
    b.addEventListener('click', () => sendTo(d));
    li.append(b);
    ui.line.append(li);
    stopButtons.set(d.label, b);
  }
  ui.whereCount.textContent = `${stops.length} places`;

  // narrow screens: a toggle for the network card
  const brainToggle = document.createElement('button');
  brainToggle.innerHTML = '<i></i>Network';
  brainToggle.setAttribute('aria-pressed', 'false');
  brainToggle.addEventListener('click', () => setPressed(brainToggle, document.body.classList.toggle('show-brain')));
  ui.overview.parentElement!.append(brainToggle);
  const narrow = matchMedia('(max-width: 760px)');
  const syncNarrow = () => { brainToggle.hidden = !narrow.matches; };
  narrow.addEventListener('change', syncNarrow);
  syncNarrow();

  let currentRoute: Route | null = null;
  const heard = started.listen();
  const onWorld = (e: WorldEvent) => {
    if (e.type === 'route') {
      pickLook();
      currentRoute = e.route;
      routeLine.set(e.route);
      const end = e.route.size - 1;
      beacon.place(e.route.x[end], e.route.y[end]);
    } else if (e.type === 'arrived') {
      caption(`Arrived at ${e.label}`, `${fmtDistance(e.metres)} in ${formatTime(e.seconds)}`);
    } else if (e.type === 'crashed') {
      const what = e.reason === 'collision' ? 'Touched another car' : e.reason === 'signal' ? 'Ran a red light' : e.reason === 'stalled' ? 'Got stuck' : 'Clipped the kerb';
      caption(what, 'The car restarts nearby; every incident is counted', true);
    } else if (e.type === 'generation') {
      ui.adopt.toggleAttribute('disabled', false);
    }
    markStops();
  };
  world.on(onWorld);

  function markStops() {
    for (const [label, b] of stopButtons) b.setAttribute('aria-current', String(world.mode !== 'evolve' && world.destination?.label === label));
  }

  function sendTo(d: Destination) {
    if (world.mode === 'evolve') setMode('autopilot');
    if (!world.goTo(d)) { caption('No drivable route there', 'Try a spot on a street', true); return; }
    caption(`To ${d.label}`, `${fmtDistance(world.hero.route.length - world.hero.progress)} by road`);
    markStops();
  }

  // --- picking a destination by clicking the city
  function streetAt(x: number, y: number) {
    const n = world.streets.nearest(x, y, 60);
    if (n < 0) return null;
    let name = -1;
    for (let e = world.streets.off[n]; e < world.streets.off[n + 1] && name < 0; e++) name = world.streets.roadName[world.streets.edgeRoad[e]];
    return { n, label: name >= 0 ? names[name] : 'this corner' };
  }
  // --- placing the car by hand: arm the toggle, then click a street
  let placing = false;
  const setPlacing = (v: boolean) => { placing = v; setPressed(ui.place, v); document.body.classList.toggle('placing', v); };
  ui.place.addEventListener('click', () => {
    if (world.mode === 'evolve') { caption('Not while evolving', 'Switch to Autopilot or Drive first', true); return; }
    setPlacing(!placing);
    if (placing) caption('Place the car', 'Click a street; it faces the way you are looking');
  });
  rig.onClickGround = (x, z) => {
    if (world.mode === 'evolve') return;
    if (placing) {
      // face along the street the way the camera looks
      const fx = rig.target.x - stage.camera.position.x, fz = rig.target.z - stage.camera.position.z;
      const name = world.placeHero(x, z, fx, fz);
      if (!name) { caption('No street there', 'Click closer to a road', true); return; }
      setPlacing(false);
      rig.follow(); setPressed(ui.follow, true);
      caption(`Placed on ${name}`, world.mode === 'drive' ? 'Your wheel: arrow keys or WASD' : `Driving on to ${world.destination?.label ?? 'the next stop'}`);
      return;
    }
    const s = streetAt(x, z);
    if (!s) { caption('No street there', 'Click closer to a road', true); return; }
    sendTo({ x: world.streets.x[s.n], y: world.streets.y[s.n], label: s.label });
  };
  rig.onDetach = () => setPressed(ui.follow, false);

  // hover tip: says what a click would do
  let tipQueued = false;
  let tipEvent: PointerEvent | null = null;
  canvas.addEventListener('pointermove', (e) => {
    tipEvent = e;
    if (tipQueued) return;
    tipQueued = true;
    requestAnimationFrame(() => {
      tipQueued = false;
      const ev = tipEvent!;
      if (ev.buttons || world.mode === 'evolve' || ev.pointerType !== 'mouse') { ui.tip.classList.remove('show'); return; }
      const p = rig.groundAt(ev.clientX, ev.clientY);
      const s = p && streetAt(p.x, p.z);
      if (!s) { ui.tip.classList.remove('show'); document.body.classList.remove('picking'); return; }
      ui.tip.innerHTML = `<b>${placing ? 'Place car on' : 'Drive to'}</b>${s.label}`;
      ui.tip.style.transform = `translate(${ev.clientX + 16}px, ${ev.clientY + 14}px)`;
      ui.tip.classList.add('show');
      document.body.classList.add('picking');
    });
  });
  canvas.addEventListener('pointerleave', () => { ui.tip.classList.remove('show'); document.body.classList.remove('picking'); });

  // --- opening shot: high above the Castello, sweeping down to the car
  // (the first trip was set when the world was built, src/main.ts startWorld: what it said is heard here)
  for (const e of heard) onWorld(e);
  rig.jumpTo(world.hero.x, world.hero.y);
  rig.azimuth = world.hero.h - 1.2;
  rig.distance = reduceMotion ? CHASE.d : 1900;
  rig.polar = reduceMotion ? CHASE.p : 0.42;
  rig.frame(CHASE.d, CHASE.p);
  rig.ease = reduceMotion ? 6 : 1.1; // slow, cinematic first descent
  // (the descent eases slowly for its first four seconds on screen: from the hand-over when no frame is drawn
  // behind the loader, from here when frames run behind it as they did)
  const quicken = () => setTimeout(() => { rig.ease = 6; }, 4200);
  if (!warmer) quicken();

  function setPressed(b: HTMLElement, v: boolean) { b.setAttribute('aria-pressed', String(v)); }

  // (the lighting look was set at the start, lookParam above)
  // (?v=next) the director's light: of the two suns, the one that lies closer to the axis of the street the car
  // is on, so it rakes one side and runs along the roadway. Chosen when a trip starts or the car is placed: a cut,
  // never a blend while driving
  pickLook = () => {
    if (!nextCity || lookParam) return;
    const h = world.hero.h;
    const axis = ((Math.atan2(Math.cos(h), -Math.sin(h)) * 180) / Math.PI + 360) % 180;
    const off = (name: string) => Math.abs((((LOOKS[name].sunAzimuth - axis) % 180) + 270) % 180 - 90);
    const want = off('vespro') < off('sera') ? 'vespro' : 'sera';
    if (stage.lookName !== want) { stage.setLook(want); probe.force = true; }
  };
  // ?at=x,z,dx,dz puts the car on the street nearest (x, z), facing (dx, dz): a fixed subject for review shots
  const at = params.get('at')?.split(',').map(Number);
  if (at && at.length >= 2 && at.every(Number.isFinite)) world.placeHero(at[0], at[1], at[2] ?? 1, at[3] ?? 0);
  // (?v=next) the piece opens on a tree-lined bastione, facing the low sun: a street the map has right
  else if (nextCity) world.placeHero(HERO_START[0], HERO_START[1], HERO_START[2], HERO_START[3]);
  const pinned = params.get('cam')?.split(',').map(Number);
  if (pinned && pinned.length >= 2) {
    const [px, pz, pd = 120, pp = 0.3, pa = -90] = pinned;
    rig.following = false;
    rig.jumpTo(px, pz);
    rig.distance = pd; rig.polar = pp; rig.azimuth = (pa * Math.PI) / 180;
    rig.frame(pd, pp);
    rig.setAzimuth((pa * Math.PI) / 180);
    setPressed(ui.follow, false);
  }

  // --- modes
  function moveInk() {
    const active = ui.modes.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (!active) return;
    ui.modesInk.style.width = `${active.offsetWidth}px`;
    ui.modesInk.style.transform = `translateX(${active.offsetLeft}px)`;
  }
  /** when the keys and the pad were last used (the later one drives) */
  let keyAt = 0, padAt = -1;
  // the car you drive: its ground (the street's kerbs from the asphalt's outline, the decks' tops) and the houses'
  // walls, at a car's height over the road it stands on (Footprints.wallDist: negative inside one). The houses alone:
  // the placers' set holds the decks as slabs from the ground (withDecks), which walled a ramp off from the car on it;
  // the car meets a deck's railings, fascia and banks as they are built (DeckSolids)
  const wallOut = { dx: 0, dz: 0, k: -1 };
  let driveHouses: Footprints | null = null;
  const driveSolids = build.deckSolids?.length ? new DeckSolids(build.deckSolids) : null;
  const walls = (x: number, y: number, out: { d: number; nx: number; ny: number }, z = 0) => {
    driveHouses ??= new Footprints(build.houses);
    out.d = driveHouses.wallDist(x, y, 1.2, z + 0.1, z + 1.6, wallOut); out.nx = wallOut.dx; out.ny = wallOut.dz;
  };
  /** the houses' walls near the car you drive, each a segment with its normal out of the house, and the decks': the
   *  body meets them as solids, their corners included (src/sim/handling.ts) */
  const wallSegs = (x: number, y: number, r: number, fn: (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => void, z = 0) => {
    driveHouses ??= new Footprints(build.houses);
    driveHouses.segmentsNear(x, y, r, z + 0.1, z + 1.6, fn);
    driveSolids?.near(x, y, r + 0.5, z + 0.1, z + 1.6, fn);
  };
  const DRIVE_KEYS = new Set(['w', 'a', 's', 'd', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
  /** the sound of the car you drive and the tuning panel: loaded on entering Drive (?tune=1 for the panel) */
  let sound: import('./render/driveAudio').DriveAudio | null = null;
  let soundMuted = false;
  let tune: import('./ui/tunePanel').TunePanel | null = null;
  async function driveExtras() {
    if (!sound) { const { DriveAudio } = await import('./render/driveAudio'); sound ??= new DriveAudio(); sound.muted = soundMuted; }
    if (params.has('tune') && !tune) { const { TunePanel } = await import('./ui/tunePanel'); tune ??= new TunePanel(world.manual, rig, document.body); }
  }
  /** ?rec=1 on the dev server: the car you drive logged frame by frame to review/drive-logs/ (never in a build) */
  const driveLog = import.meta.env.DEV && params.has('rec') ? new (await import('./dev/driveLog')).DriveLog() : null;
  /** the next of the car's setups on T: G, F, C (the panel reaches the rest) */
  function nextPreset() {
    const i = (Math.max(0, world.manual.preset) + 1) % DRIVE_SETUPS;
    world.manual.setSpec(PRESETS[i], i);
    tune?.sync();
    showSetup();
    caption(PRESETS[i].name, 'T for the next setup');
  }
  /** the setup the car you drive is in, small in the corner (Drive only) */
  const setupTag = document.createElement('div');
  setupTag.className = 'c-setup';
  setupTag.style.cssText = 'position:fixed;right:14px;bottom:6px;z-index:30;font:500 11px/1 "Schibsted Grotesk",Arial,sans-serif;letter-spacing:.02em;color:rgba(251,244,230,.72);pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.45)';
  document.body.append(setupTag);
  function showSetup() { setupTag.hidden = world.mode !== 'drive'; setupTag.textContent = setupText(); }
  /** the label: the setup, and with ?rec=1 whether the drive is being written */
  function setupText() { return world.manual.car.spec.name + (driveLog ? (driveLog.ok ? ' \u00b7 rec' : ' \u00b7 rec failed') : ''); }
  const notes: Record<Mode, string> = {
    autopilot: 'Seven rays measure free road ahead; two inputs aim at the route. Lines are weights: orange positive, blue negative.',
    evolve: 'Each ghost car carries its own mutated copy of this network. After every generation the best become the parents of the next.',
    drive: 'You have the wheel. The network still reads every sensor, and its output bars show what it would do right now.',
  };
  function setMode(m: Mode) {
    const prev = world.mode;
    // into Drive, your car takes the network's over as it is going; out of it, the network's car takes yours back
    // where it is, at a speed it knows (no reverse, nothing past its top) and with its wheel within its own lock
    if (m === 'drive' && prev !== 'drive') {
      world.manual.useGround(build.asphalt, world.surface, walls, wallSegs, drivePosts.near, deckGround(build.graph, build.asphalt.deck, build.asphalt.deckSide));
      // (past the map's edge the car you drive goes on over the plain ground under the fog)
      if (world.manual.ground) world.manual.ground.beyond = build.meta.bounds.map((v) => v / 10) as [number, number, number, number];
      world.manual.take(world.hero, world.time);
      void driveExtras();
    }
    if (prev === 'drive' && m !== 'drive') {
      const c = world.hero.car;
      c.v = Math.max(0, Math.min(CAR.vmax, c.v));
      c.wheel = Math.max(-0.62, Math.min(0.62, c.wheel));
      c.px = c.x; c.py = c.y; c.ph = c.h;
      // (the network drives on from its lane: left across a kerb, sideways or between lanes it would run off the road in
      // its first seconds, so it is put on the street nearest, facing the way the car pointed)
      world.placeHero(c.x, c.y, Math.cos(c.h), Math.sin(c.h));
      sound?.stop();
    }
    world.setMode(m);
    rig.drive = m === 'drive';
    ui.modes.querySelectorAll('button').forEach((b) => setPressed(b, b.dataset.mode === m));
    moveInk();
    ui.evoBox.hidden = m !== 'evolve';
    ui.driveHud.hidden = m === 'evolve';
    ui.driveHelp.hidden = m !== 'drive';
    if (ui.sound) ui.sound.hidden = m !== 'drive';
    showSetup();
    ui.where.classList.toggle('muted', m === 'evolve');
    document.body.dataset.mode = m;
    ui.netLabel.textContent = m === 'drive' ? 'Neural network · riding along' : m === 'evolve' ? 'Neural network · leading car' : 'Neural network · live';
    ui.netNote.textContent = notes[m];
    if (m === 'evolve') {
      routeLine.set(world.evoTrip);
      currentRoute = world.evoTrip;
      ui.adopt.toggleAttribute('disabled', world.generation < 2);
      rig.follow();
      setPressed(ui.follow, true);
      setPressed(ui.overview, false);
      rig.frame(EVO_CAM.d, EVO_CAM.p);
    } else {
      currentRoute = world.hero.route;
      routeLine.set(currentRoute);
      if (currentRoute) beacon.place(currentRoute.x[currentRoute.size - 1], currentRoute.y[currentRoute.size - 1]);
      if (prev !== m && !rig.zoomedOut) rig.frame(m === 'drive' ? DRIVE_CAM.d : CHASE.d, m === 'drive' ? DRIVE_CAM.p : CHASE.p);
      speed = 1;
      ui.speedSeg.querySelectorAll('button').forEach((b) => setPressed(b, b.dataset.speed === '1'));
    }
    markStops();
  }
  ui.modes.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.mode) setMode(b.dataset.mode as Mode);
  });
  ui.netNote.textContent = notes.autopilot;
  window.addEventListener('resize', moveInk);
  document.fonts.ready.then(moveInk);

  let speed = 1;
  ui.speedSeg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b?.dataset.speed) return;
    speed = Number(b.dataset.speed);
    ui.speedSeg.querySelectorAll('button').forEach((x) => setPressed(x, x === b));
  });
  ui.nextGen.addEventListener('click', () => world.endGeneration());
  const restart = (scratch: boolean) => {
    world.startEvolution(scratch);
    routeLine.set(world.evoTrip);
    ui.adopt.toggleAttribute('disabled', true);
    caption(scratch ? 'A new population of random brains' : 'A new population, mutated from the trained network');
  };
  ui.restartScratch.addEventListener('click', () => restart(true));
  ui.restartPilot.addEventListener('click', () => restart(false));
  // an adopted network replaces the shipped one in this browser; this puts the shipped one back
  const shipped = brainFile ? Brain.fromJSON(brainFile.brain) : null;
  let pilotIsCustom = pilot.source === 'saved';
  const syncRestore = () => { ui.restore.hidden = !(shipped && pilotIsCustom); };
  ui.restore.addEventListener('click', () => {
    if (!shipped) return;
    try { localStorage.removeItem(SAVED_KEY); } catch { /* storage unavailable */ }
    world.adopt(shipped);
    pilotIsCustom = false;
    syncRestore();
    setMode('autopilot');
    caption('The trained network is back at the wheel');
  });
  syncRestore();
  ui.adopt.addEventListener('click', () => {
    if (!world.evoBest) return;
    world.adopt(world.evoBest.clone());
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(world.pilot.toJSON())); } catch { /* private mode */ }
    pilotIsCustom = true;
    syncRestore();
    setMode('autopilot');
    caption('Your network has the wheel', `From generation ${world.generation - 1} · saved in this browser`);
  });

  // --- view toggles
  ui.follow.addEventListener('click', () => {
    rig.follow(); setPressed(ui.follow, true);
    if (rig.zoomedOut) { rig.frame(world.mode === 'evolve' ? EVO_CAM.d : CHASE.d, CHASE.p); setPressed(ui.overview, false); }
  });
  ui.overview.addEventListener('click', () => {
    const out = !rig.zoomedOut;
    if (out) {
      rig.frame(CITY_CAM.d, CITY_CAM.p);
      rig.northUp();
      rig.following = false;
      rig.panTo(world.hero.x * 0.35, world.hero.y * 0.35);
      setPressed(ui.follow, false);
    } else {
      rig.follow(); setPressed(ui.follow, true);
      rig.frame(world.mode === 'evolve' ? EVO_CAM.d : CHASE.d, CHASE.p);
    }
    setPressed(ui.overview, out);
  });
  ui.home.addEventListener('click', (e) => { e.preventDefault(); ui.follow.click(); });
  // (?night: the piece opens at night and stays there: for review frames and the live harness)
  let nightGoal = params.has('night') ? 1 : 0, night = nightGoal;
  LAMPS.value = nightGoal;
  ui.night.addEventListener('click', () => {
    nightGoal = nightGoal ? 0 : 1;
    setPressed(ui.night, !!nightGoal);
    document.body.classList.toggle('night', !!nightGoal);
  });
  if (nightGoal) { setPressed(ui.night, true); document.body.classList.add('night'); }
  // (?v=next opens on the street itself; the sensor fan is one click away)
  let showSensors = !NEXT;
  setPressed(ui.sensors, showSensors);
  ui.sensors.addEventListener('click', () => { showSensors = !showSensors; setPressed(ui.sensors, showSensors); });
  ui.aboutBtn.addEventListener('click', () => (ui.about as HTMLDialogElement).showModal());
  const modelCard = createModelCard(document.body);
  ui.modelBtn.addEventListener('click', () => void modelCard.open());

  // --- keyboard and touch driving
  const keys = new Set<string>();
  const touch = { left: false, right: false, gas: false, brake: false };
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).closest('input, textarea, select, dialog[open]')) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (DRIVE_KEYS.has(k)) keyAt = performance.now();
    if (world.mode === 'drive' && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    // (the car's sound starts with the first key in Drive: a page may only play once it has been touched)
    if (world.mode === 'drive' && DRIVE_KEYS.has(k)) sound?.start();
    if (e.repeat) return;
    if (world.mode === 'drive') {
      if (k === 'r') { resetCar(); return; }
      if (k === 'm') { toggleSound(); return; }
      if (k === 't') { nextPreset(); return; }
    }
    if (k === '1') setMode('autopilot');
    else if (k === '2') setMode('evolve');
    else if (k === '3') setMode('drive');
    else if (k === 'f') ui.follow.click();
    else if (k === 'c') ui.overview.click();
    else if (k === 'n') ui.night.click();
    else if (k === 'p') ui.place.click();
    else if (k === 'p') paused = !paused;
    else if (k === '`') ui.perf.hidden = !ui.perf.hidden;
  });
  window.addEventListener('keyup', (e) => { keys.delete(e.key.toLowerCase()); keyAt = performance.now(); });
  window.addEventListener('blur', () => keys.clear());
  ui.touchPad.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    const k = b.dataset.k as keyof typeof touch;
    const on = (v: boolean) => (e: Event) => { e.preventDefault(); touch[k] = v; keyAt = performance.now(); if (v) sound?.start(); };
    b.addEventListener('pointerdown', on(true));
    b.addEventListener('pointerup', on(false));
    b.addEventListener('pointerleave', on(false));
    b.addEventListener('pointercancel', on(false));
  });
  /**
   * The wheel and pedals for the car you drive (src/sim/handling.ts), from whichever was used last. Keys and the touch
   * pad go in as they are: a steering key turns the wheel at the hands' own speed and holds it, let go the tyres turn
   * it back; W or up is the gas, S or down the brake (held at a standstill, reverse), space the handbrake. A gamepad
   * (standard mapping) stays analogue: the left stick steers, the right trigger is the gas, the left the brake, A the
   * handbrake.
   */
  function readManual() {
    const inp = world.manual.input;
    // (a review helper's driver works the keys itself: drivePlay `move`)
    if (probeDriver) { probeDriver(inp); return; }
    const left = keys.has('a') || keys.has('arrowleft') || touch.left;
    const right = keys.has('d') || keys.has('arrowright') || touch.right;
    const gas = keys.has('w') || keys.has('arrowup') || touch.gas;
    const brake = keys.has('s') || keys.has('arrowdown') || touch.brake;
    const pad = readPad();
    if (pad && pad.active) { padAt = performance.now(); sound?.start(); }
    if (pad && padAt > keyAt) {
      inp.steer = pad.steer; inp.gas = pad.gas; inp.brake = pad.brake; inp.handbrake = pad.handbrake; inp.held = true; inp.keys = false;
    } else {
      inp.steer = (right ? 1 : 0) - (left ? 1 : 0); inp.gas = gas ? 1 : 0; inp.brake = brake ? 1 : 0;
      inp.handbrake = keys.has(' '); inp.held = left || right; inp.keys = true;
    }
  }
  /** the first standard-mapped pad's stick, triggers and A button (null: none connected) */
  function readPad() {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const x = p.axes[0] ?? 0, g = p.buttons[7]?.value ?? 0, b = p.buttons[6]?.value ?? 0, hb = !!p.buttons[0]?.pressed;
      return { steer: stickCurve(x), gas: g < 0.04 ? 0 : g, brake: b < 0.04 ? 0 : b, handbrake: hb, active: Math.abs(x) > 0.12 || g > 0.05 || b > 0.05 || hb };
    }
    return null;
  }
  /** the pad's rumble: a hit's blow, a kerb's knock (or a bin's), a scrape's buzz (a pad that has a rumble) */
  let rumbleAt = 0;
  function rumble(ev: import('./sim/handling').DriveEvents) {
    let knock = 0;
    for (let i = 6; i < ev.knocks.length; i += 8) knock = Math.max(knock, ev.knocks[i]);
    const hit = Math.min(1, ev.impact / 12), kerb = Math.min(0.6, Math.max(ev.kerb, knock * 0.4) / 8), scrape = ev.scrape > 0.6 ? Math.min(0.35, Math.sqrt(ev.scrape * ev.scrapeForce) / 700) : 0;
    const strong = Math.max(hit, kerb * 0.7), weak = Math.max(hit * 0.6, kerb, scrape), now = performance.now();
    if (strong + weak < 0.05 || (now - rumbleAt < 70 && hit < 0.3)) return;
    rumbleAt = now;
    for (const p of navigator.getGamepads?.() ?? []) {
      const a = (p as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null)?.vibrationActuator;
      if (p?.connected && a?.playEffect) { a.playEffect('dual-rumble', { duration: hit > 0.05 ? 200 : 90, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {}); break; }
    }
  }
  /** a review helper's driver (drivePlay `move`): sets the inputs each frame in place of the keys and the pad */
  let probeDriver: ((inp: import('./sim/carPhysics').CarInput) => void) | null = null;
  const veil = new Veil();
  /** R in Drive: a stuck car back on the street nearest it, facing the way it pointed */
  function resetCar() {
    const c = world.hero.car;
    if (world.placeHero(c.x, c.y, Math.cos(c.h), Math.sin(c.h))) { world.manual.take(world.hero, world.time); caption('Back on the street'); }
  }
  function toggleSound() {
    soundMuted = !soundMuted;
    if (sound) sound.muted = soundMuted;
    if (ui.sound) setPressed(ui.sound, !soundMuted);
  }
  ui.sound?.addEventListener('click', () => { if (!sound) void driveExtras().then(() => sound?.start()); else sound.start(); toggleSound(); });

  // --- captions (film-subtitle style)
  let captionTimer = 0;
  function caption(title: string, sub = '', warn = false) {
    ui.toast.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`;
    ui.toast.classList.toggle('warn', warn);
    ui.toast.classList.remove('show');
    void ui.toast.offsetWidth;
    ui.toast.classList.add('show');
    clearTimeout(captionTimer);
    captionTimer = window.setTimeout(() => ui.toast.classList.remove('show'), 3400);
  }

  // --- landmark labels
  const labelEls = landmarks.map((l) => {
    const d = document.createElement('div');
    d.className = 'map-label';
    d.textContent = l.label;
    ui.labels.append(d);
    return d;
  });
  const v3 = new THREE.Vector3();
  // labels never sit under interface panels
  const panels = [ui.where, ui.brain, ui.hud, ui.modes, ui.home, ui.overview.parentElement!];
  let blocked: DOMRect[] = [];
  let blockedAt = 0;
  const isBlocked = (x: number, y: number) => blocked.some((r) => x > r.left - 70 && x < r.right + 70 && y > r.top - 16 && y < r.bottom + 30);
  // (the canvas's size is read with the panels, twice a second, not each frame: a read after the last frame's writes
  // makes the browser lay the page out again; a label is written only when it moves by a pixel or shows or hides)
  let labelW = 0, labelH = 0;
  // (a name hangs above its point by its own height and spreads either side of it: it shows only where none of it
  // touches the top bar's brand, modes or links, which on a turned phone reach far down the picture)
  const topBar = ui.modes.closest('.c-top');
  let tops: DOMRect[] = [], rise = 0;
  const halfW = new Float32Array(landmarks.length);
  const underTop = (i: number, x: number, y: number) => !tops.some((r) => x + halfW[i] > r.left - 8 && x - halfW[i] < r.right + 8 && y - rise < r.bottom + 6 && y > r.top);
  const labelAt = new Float64Array(landmarks.length * 2).fill(NaN), labelOn = new Uint8Array(landmarks.length);
  function placeLabels() {
    const now = performance.now();
    if (now - blockedAt > 500) { blockedAt = now; labelW = canvas.clientWidth; labelH = canvas.clientHeight; blocked = panels.map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0); tops = topBar ? [...topBar.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0) : []; rise = labelEls[0]?.offsetHeight ?? 0; labelEls.forEach((e, i) => { halfW[i] = e.offsetWidth / 2; }); }
    const w = labelW, h = labelH;
    const far = rig.distance > 160;
    for (let i = 0; i < landmarks.length; i++) {
      const l = landmarks[i], e = labelEls[i];
      const d = hyp(l.x - stage.camera.position.x, l.y - stage.camera.position.z);
      const show = far ? d < rig.distance * 2.6 : d < 520 && d > 50;
      if (show) {
        v3.set(l.x, far ? 40 : 44, l.y).project(stage.camera);
        const sx = ((v3.x + 1) / 2) * w, sy = ((1 - v3.y) / 2) * h;
        if (v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05 && underTop(i, sx, sy) && !isBlocked(sx, sy)) {
          if (!labelOn[i]) { labelOn[i] = 1; e.style.opacity = '1'; }
          if (!(Math.abs(sx - labelAt[i * 2]) < 0.5 && Math.abs(sy - labelAt[i * 2 + 1]) < 0.5)) {
            labelAt[i * 2] = sx; labelAt[i * 2 + 1] = sy;
            e.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
          }
          continue;
        }
      }
      if (labelOn[i] || e.style.opacity !== '0') { labelOn[i] = 0; e.style.opacity = '0'; }
    }
  }

  // --- drawing the cars, interpolated between simulation steps
  const lerpAngle = (a: number, b: number, t: number) => {
    let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return a + d * t;
  };
  const deadCol = new THREE.Color(0x8b857c);
  const ghostCol = new THREE.Color(ACCENT);
  const ghostSpots = new Map<number, number>();
  const arrivedCol = new THREE.Color(0xfff2e0);
  // the modelled car keeps its own paint (a crash dulls it); the procedural one wears the accent
  const heroMat = (hero.userData.paint ?? hero.material) as THREE.MeshStandardMaterial;
  const heroBase = (heroMat.userData.base as THREE.Color | undefined) ?? new THREE.Color(ACCENT);
  const crashedTint = new THREE.Color(0x8b5a3a);

  const sway = new Sway();
  function drawCars(alpha: number) {
    tramView.update(world.trams, alpha);
    parked.update(stage.uniforms.uTime.value as number, rig.target.x, rig.target.z, stage.camera.position);
    const f = world.focus;
    const c = f.car;
    const x = c.px + (c.x - c.px) * alpha, z = c.py + (c.y - c.py) * alpha, h = lerpAngle(c.ph, c.h, alpha);
    // (on a deck: at its height, and the camera that follows the car stands that much higher)
    const hy = f.route ? f.route.zAt(f.progress) : 0;
    if (rig.following) rig.raise += (hy - rig.raise) * 0.2;
    // (the car drawn at its setup's size, in Drive and in the city alike, and the chase camera with it)
    const size = world.manual.car.spec.size;
    if (hero.scale.x !== size[0] || hero.scale.y !== size[1] || hero.scale.z !== size[2]) { hero.scale.set(size[0], size[1], size[2]); rig.driveScale = size[0]; }
    if (world.mode === 'drive' && f === world.hero) {
      // the car you drive, as its own rigid body is between its last two steps: where it stands, how it is turned,
      // pitched and rolled, its wheels each spun, steered and dropped on its spring
      const P = world.manual.pose(drivePose);
      hero.position.set(P[0], P[2], P[1]);
      // (the simulation's ground is x, y with z up, the scene's x, z with y up: one is the other mirrored, so the
      // turn's axis is mirrored and its sense reversed)
      hero.quaternion.set(-P[4], -P[6], -P[5], P[3]);
      poseDriveWheels(hero, world.manual.car, 0.12, size[1]);
      // (the springs lean the whole car; the body on its wheels leans a little more, the setup's bodyLean and bodyPitch
      // a g, so a turn and a stop read from behind: out of a turn, nose down braking, squatting as it pulls)
      const kk = world.manual.car, DEG = Math.PI / 180;
      const gx = Math.max(-1.2, Math.min(1.2, kk.ax / 9.81)), gy = Math.max(-1.2, Math.min(1.2, kk.ay / 9.81));
      poseBody(hero, kk.spec.bodyPitch * DEG * gx, -kk.spec.bodyLean * DEG * gy, 0);
      skids.update(world.manual.car);
      const k = world.manual.car;
      return finishCars(P[0], P[1], k.heading, P[2], alpha);
    }
    hero.position.set(x, hy, z);
    // (pitched with the road on a ramp: about its own across axis, after its heading)
    hero.rotation.set(0, -h, rampPitch(f.route, f.progress));
    poseWheels(hero, c.odo, c.wheel);
    // the body on its springs: the network's car sways with its speed and turn
    sway.feed(c); poseBody(hero, sway.pitch, sway.roll, 0);
    return finishCars(x, z, h, hy, alpha);
  }
  const drivePose = new Float64Array(7);
  /** the body's own lean on its wheels a g, on top of the springs' (rad): src/render/vehicles.ts poseBody */
  function finishCars(x: number, z: number, h: number, hy: number, alpha: number) {
    const f = world.focus;
    // in a tunnel the car is out of sight: only a faint outline shows where it is under the street
    const underground = !!f.under;
    hero.visible = !underground;
    heroMat.color.copy(f.fate === Fate.Crashed ? crashedTint : heroBase);

    const lit = stage.uniforms.uNight.value > 0.01;
    lamps.visible = lit;
    beams.mesh.visible = lit;
    beams.begin();
    if (lit && !underground) beams.add(x, z, h, true, hy);
    const real = modelTraffic.ready;
    traffic.begin(stage.camera.position);
    modelTraffic.begin(stage.camera.position);
    if (world.mode !== 'evolve') {
      for (const t of world.traffic.cars) {
        // (a car in a tunnel is out of sight)
        if (!t.active || t.under) continue;
        const k = t.car;
        const tx = k.px + (k.x - k.px) * alpha, tz = k.py + (k.y - k.py) * alpha, th = lerpAngle(k.ph, k.h, alpha);
        const ty = t.route ? t.route.zAt(t.progress) : 0, tp = rampPitch(t.route, t.progress);
        // (out of sight, and its shadow too: not drawn; round the hero the reflection probe still sees it)
        if (view && (tx - x) ** 2 + (tz - z) ** 2 > 900 && !view.sees(tx, tz, 2.6, 1.7 + ty) && !view.shadowSeen(tx, tz, 2.6, 1.7 + ty)) continue;
        if (real) modelTraffic.add(tx, tz, th, colourOf(t.tint), modelOf(t.tint), k.odo, k.wheel, ty, tp);
        else traffic.add(tx, tz, th, Fleet.colorFor(t.tint), Fleet.typeFor(t.tint), 1, k.odo / WHEEL_R, k.wheel, ty, tp);
        if (lit) beams.add(tx, tz, th, false, ty);
      }
    }
    traffic.end();
    modelTraffic.end();
    beams.end();

    ghosts.begin(stage.camera.position);
    if (underground) ghosts.add(x, z, h, ghostCol);
    if (world.mode === 'evolve') {
      // (ghosts standing on one another, as a generation sets off together, are drawn two to a spot of 2.5 m: thirty
      // translucent cars summed to an opaque pile in a still; and none on the car the camera follows)
      ghostSpots.clear();
      for (const a of world.population) {
        if (a === f) continue;
        const k = a.car, gx = k.px + (k.x - k.px) * alpha, gz = k.py + (k.y - k.py) * alpha;
        if (hyp(gx - x, gz - z) < 2.5) continue;
        const spot = Math.round(gx / 2.5) * 4099 + Math.round(gz / 2.5), n = ghostSpots.get(spot) ?? 0;
        if (n >= 2) continue;
        ghostSpots.set(spot, n + 1);
        ghosts.add(gx, gz, lerpAngle(k.ph, k.h, alpha), a.alive ? ghostCol : a.fate === Fate.Arrived ? arrivedCol : deadCol, 'hatch', 1, 0, 0, a.route ? a.route.zAt(a.progress) : 0);
      }
    }
    ghosts.end();

    rays.lines.visible = showSensors && f.alive && !underground && rig.distance < 400;
    if (rays.lines.visible) rays.update(x, z, h, RAY_ANGLES, f.rays, RAY_LEN, hy);
    routeLine.progress(f.progress);
    return { x, z, h };
  }

  // --- HUD text, ~12 times a second
  const chart = ui.chart as HTMLCanvasElement;
  function updateHud() {
    // (the setup's label follows a change made on the tuning panel too)
    if (world.mode === 'drive' && setupTag.textContent !== setupText()) showSetup();
    const f = world.focus;
    // (the car you drive reverses and has a real car's top speed: the figure is the speed either way, an R says
    // reverse, and the street's limit stays a rule beside it)
    const driving = world.mode === 'drive';
    ui.speed.textContent = String(Math.round(Math.abs(f.v) * 3.6));
    // (the gear the car you drive is in: R in the accent colour, the forward gears as figures)
    const k = world.manual.car;
    ui.gear.textContent = driving ? `gear ${k.reversing ? 'R' : k.gear}` : '';
    ui.gear.classList.toggle('fwd', driving && !k.reversing);
    const r = f.route;
    if (driving && r) {
      const lim = r.vlim[r.sampleAt(Math.min(r.length, f.progress + CAR.length / 2))];
      ui.limit.textContent = `limit ${Math.round((lim * 3.6) / 5) * 5}`;
      ui.limit.classList.toggle('over', Math.abs(f.v) > lim + 5 / 3.6);
    }
    ui.limit.hidden = !(driving && r);
    let street = '—';
    if (r) {
      const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(f.progress, 0) - 1));
      const road = world.streets.roadBetween(r.nodes[k], r.nodes[k + 1]);
      const ni = road >= 0 ? world.streets.roadName[road] : -1;
      street = ni >= 0 ? names[ni] : 'Unnamed street';
    }
    if (world.mode !== 'evolve') {
      ui.street.textContent = street;
      if (r) {
        const left = Math.max(0, r.length - f.progress);
        const arrived = f.fate === Fate.Arrived;
        ui.dest.textContent = world.destination?.label ?? '—';
        ui.remain.textContent = arrived ? 'arrived' : fmtDistance(left);
        ui.eta.textContent = arrived ? '' : `~${formatTime(left / 8)}`;
        ui.etaSep.hidden = arrived;
        ui.tripBar.style.transform = `scaleX(${Math.min(1, f.progress / r.length)})`;
      }
      ui.trips.textContent = String(world.stats.trips);
      ui.km.textContent = `${(world.stats.metres / 1000).toFixed(1)} km`;
      ui.crashes.textContent = String(world.stats.crashes);
    } else {
      ui.gen.textContent = String(world.generation);
      ui.alive.textContent = `${world.evoAlive} of ${world.population.length}`;
      ui.evoTrip.textContent = `${world.evoTripIndex}, ${fmtDistance(world.evoTrip?.length ?? 0)}`;
      ui.evoClock.textContent = `${Math.floor(world.evoElapsed)} of ${Math.floor(world.evoTimeLimit)} s`;
      drawChart();
    }
    if (!ui.perf.hidden) ui.perf.textContent = `GPU ${stage.gpu.ms.toFixed(1)} ms · sim ${perf.simMs.toFixed(1)} ms · ${fps.toFixed(0)} fps · ${stage.pixelRatio.toFixed(2)}× · Q${stage.qualityLevel}`;
  }

  function drawChart() {
    const r = chart.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (chart.width !== Math.round(r.width * dpr)) { chart.width = Math.round(r.width * dpr); chart.height = Math.round(r.height * dpr); }
    const c = chart.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, r.width, r.height);
    const ink = getComputedStyle(document.body).color;
    const H = world.history.slice(-48);
    const bw = r.width / 48;
    c.globalAlpha = 0.2;
    c.fillStyle = ink;
    c.fillRect(0, r.height - 1, r.width, 1);
    H.forEach((g, i) => {
      const h = Math.max(2, g.best * (r.height - 2));
      c.fillStyle = g.arrived ? '#ff5b14' : ink;
      c.globalAlpha = g.arrived ? 1 : 0.35;
      c.fillRect(i * bw, r.height - h, Math.max(1, bw - 2), h);
    });
    c.globalAlpha = 1;
  }

  function formatTime(s: number) {
    s = Math.max(0, Math.round(s));
    return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}` : `${s} s`;
  }

  // --- main loop: fixed-step simulation, interpolated rendering
  let acc = 0;
  let last = performance.now();
  let paused = false;
  let fps = 60;
  const perf = { simMs: 0, frameMs: 16.7 };
  let hudClock = 0, netClock = 0;
  // Compile every shader behind the loader so nothing hitches the first time it appears
  // (halo, ghost fleet, headlights, lamps, beacon...). Then reveal.
  const warm: [THREE.Object3D, boolean][] = [halo.mesh, beacon.group, lamps, beams.mesh, rays.lines, ghosts.mesh, traffic.mesh].map((o) => [o, o.visible]);
  for (const [o] of warm) o.visible = true;
  ghosts.warm(1); beams.mesh.count = 1; traffic.warm(1); modelTraffic.warm(1);
  setLoad('Warming up shaders', 0.99);
  const reveal = () => {
    mark('reveal');
    // one frame of the entire city from high above, so every building chunk, tree and chimney buffer
    // is uploaded to the GPU now rather than on the first visit to City view
    const saved = { p: stage.camera.position.clone(), q: stage.camera.quaternion.clone(), far: stage.camera.far };
    // (?v=next: the house blocks are held in cells around the car, src/render/cityStream.ts; this frame draws
    // the cells round the start only, so the shaders compile and the rest is uploaded as the car comes to it)
    if (city.stream) { city.stream.update(world.hero.x, world.hero.y, 0); city.stream.flush(); }
    mark('reveal: cells asked for');
    stage.camera.position.set(0, 3200, 2400);
    stage.camera.lookAt(0, 0, 0);
    stage.camera.far = 12000;
    stage.camera.updateProjectionMatrix();
    // (?v=next) the other sun's sky is computed now, behind the loader, so the director's cut to it costs nothing
    if (nextCity && !lookParam) for (const name of ['sera', 'vespro']) { stage.warmSky(name); mark(`reveal: sky ${name}`); }
    city.forest.update(0, 0, 3000);
    culler.update(0, 0, 800, true); // a wide set, so every prop buffer is uploaded now too
    stage.focus.set(0, 0, 0);
    // nothing may be culled in this frame: every material must compile in its post-processing variant
    const culled: THREE.Object3D[] = [];
    stage.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    mark('reveal: warm-up frame');
    stage.render(0);
    mark('reveal: warm-up frame drawn', programCount());
    for (const o of culled) o.frustumCulled = true;
    stage.camera.position.copy(saved.p);
    stage.camera.quaternion.copy(saved.q);
    stage.camera.far = saved.far;
    stage.camera.updateProjectionMatrix();
    for (const [o, v] of warm) o.visible = v;
    ghosts.warm(0); beams.mesh.count = 0;
    stage.render(0);
    mark('reveal: first frame drawn');
    setLoad('Ready', 1);
    (window as any).__readyAt = performance.now(); // time to interactive, for the perf readout
    live = true;
    if (warmer) quicken();
    revealUi();
  };
  // the warm-up frame inside reveal() compiles and uploads everything through the real post chain;
  // a timer (not rAF / compileAsync polling) keeps this working in background tabs
  // (the picture is not handed over on stand-ins: the warm-up frame and the first frame wait for the look's arrays,
  // the photo sets, the leaves and the models, and the street is captured for the ground's light once they are in)
  mark('boot: done, waiting for textures and models', programCount());
  // (the scene's programs are asked for now, and build while the models arrive and are parsed; the relief round
  // the start is asked of the worker now too, so it stands when the opening comes down to the street)
  if (warmer) { city.detail?.update(world.hero.x, world.hero.y, 0); stage.prepareProbe(stage.post.inputBuffer); }
  const askedAtBoot = warmer?.scene(stage.scene, stage.camera).then((n) => { mark('programs asked for: the scene', `${n} new, ${programCount()}`); warmer.textures(stage.scene); }).catch((e) => mark('warming failed', String((e as Error)?.stack ?? e).slice(0, 1500)));
  // (the classic app and the lite tier draw from the palette and hand over as they did)
  (nextCity ? assetsReady() : Promise.resolve(true)).then(async (inTime) => {
    mark(inTime ? 'assets in, reveal queued' : 'assets late, reveal queued');
    // (a warming that fails is marked and the start goes on: the first frame then makes what is missing)
    if (warmer) try {
      // (what arrived since: car, tram and tree models, the landmark, relief)
      await askedAtBoot;
      const late = await warmer.scene(stage.scene, stage.camera) + await warmer.passes(stage.post.passes as any);
      mark('programs asked for: the models', `${late} new, ${programCount()}`);
      warmer.textures(stage.scene).then((n) => mark('textures sent', String(n)));
      // (?bufs=0: the buffers go up with the first frame, as they did)
      if (params.get('bufs') !== '0') warmer.buffers(stage.scene).then((n) => mark('buffers sent', `${n} meshes`));
      // (every house cell's buffers too, kept on the card from now on: src/render/perf/cellUpload.ts; ?keepcells=0 as before)
      // (the map in tiles: the cells come and go with the car, ?keepcells=1 keeps them all, as a whole build does)
      if (city.stream && params.get('bufs') !== '0' && params.get('keepcells') !== '0') { const cs = city.stream; warmer.buffers(standIns(cs.meshes)).then((n) => { cs.allUp(); if (startTiles && params.get('keepcells') !== '1') cs.keepAll = false; mark('house cells sent', `${n} cells`); }); }
      // (the districts joined while the programs build, then sent the same way)
      if (districts) { while (districts.buildOne()) await nextTask(); const dm = districts.meshes; warmer.buffers(standIns(dm)).then(() => { districts.sentAll(); mark('house districts sent', `${dm.length} districts, ${districts.stats.MB} MB`); }); }
      const s = await warmer.settled(30000, stage.scene, stage.camera);
      mark('programs ready', `${programCount()}, waited ${s.ms} ms, ${s.left} still building, ${s.late} asked for meanwhile`);
      // (what arrived while they built, the trees' pictures say, goes up now, a few at a time, not with the first frame)
      const lateTex = await warmer.textures(stage.scene), lateBuf = params.get('bufs') !== '0' ? await warmer.buffers(stage.scene) : 0;
      mark('late uploads sent', `${lateTex} textures, ${lateBuf} meshes`);
      // (what came in during the wait, the far city say: asked for and waited on in turn)
      const again = await warmer.scene(stage.scene, stage.camera) + await warmer.passes(stage.post.passes as any);
      if (again) { const s2 = await warmer.settled(); mark('programs ready again', `${again} new, waited ${s2.ms} ms`); }
    } catch (e) { mark('warming failed', String((e as Error)?.stack ?? e).slice(0, 1500)); }
    probe.force = true;
    if (!inTime) photoSetsReady().then(() => { probe.force = true; });
    if (warmer) {
      // (the first frame, in a task of its own: the street as the camera stands, its reflection capture taken)
      await nextTask();
      city.detail?.drain();
      const pose = drawCars(1);
      // (the opening's descent runs behind the loader, as it did when frames were drawn there: twelve seconds of the
      // camera's easing, the slow ease for its first 4.2, so the picture is handed over on the chase view behind the car)
      for (let t = 0; t < 12; t += 1 / 60) { if (t >= 4.2) rig.ease = 6; rig.update(1 / 60, pose.x, pose.z, pose.h); }
      present(pose, 0);
      mark('first frame drawn', `${programCount()}, camera ${Math.round(rig.distance)} m from the car`);
      await nextTask();
    }
    setTimeout(reveal, 30);
  });

  const revealUi = () => setTimeout(() => {
    if (params.has('cam') || params.has('still')) ui.loader.style.display = 'none';
    ui.loader.classList.add('done');
    document.body.classList.add('ready');
    sceneStart?.();
    if (allTaken()) startPool();
    { const lt = longTasks(0); mark('ready', `${programCount()}; long tasks ${lt.n}, over 200 ms ${lt.over200}, worst ${lt.worst} ms, sum ${lt.sum} ms`); }
    if (pilot.source === 'none') caption('No trained network found', 'Use Evolve to train one', true);
    else if (pilot.source === 'saved') caption('Driving with your evolved network', 'Saved in this browser');
    else if (pilot.source === 'preview') caption(`Driving with the training run's network from generation ${brainFile?.generation ?? '?'}`, 'A preview: the app keeps its own network');
    setTimeout(() => ui.loader.remove(), 1400);
  }, reduceMotion ? 0 : 450);

  /** the first frame drawn is marked stage by stage (src/loadMarks.ts); after it nothing here builds a mark */
  let starting = true;
  /** this frame sorts nothing (see present), and how many frames the waiting work has waited */
  let calm = true, calmWait = 0;
  let lapAt = 0;
  /** main-thread time since the last call, under `name` (while a measurement records) */
  const lap = (name: string) => { const n = performance.now(); stage.stats!.cpu(name, n - lapAt); lapAt = n; };
  /** Everything a frame does once the cars and the camera are placed: focus, cutaway, light, overlays, draw. */
  const present = (pose: { x: number; z: number }, dt: number) => {
    stage.focus.copy(rig.target);
    stage.uniforms.uFocus.value.set(pose.x, 1.5, pose.z);
    stage.uniforms.uCut.value = rig.following && rig.distance < 420 ? 1 : 0;
    stage.setFocusStyle(rig.distance);
    stage.setNight(night);
    setCarNight(night);
    routeLine.width = NEXT ? Math.max(0.24, rig.distance * 0.0045) : Math.max(1.6, rig.distance * 0.0075);
    halo.update(pose.x, pose.z, rig.distance);
    beacon.tick();
    furniture.update();
    if (starting) mark('present: overlays placed', `dt ${dt}, camera ${stage.camera.position.toArray().join(', ')}, distance ${rig.distance}`);
    if (view) {
      if (!sunSeen.equals(stage.sunUniform.value)) view.setSun(sunSeen.copy(stage.sunUniform.value));
      stage.camera.updateMatrixWorld();
      const tc = performance.now();
      view.update(stage.camera, stage.uniforms.uCut.value ? stage.uniforms.uFocus.value : null, false, rig.farPlane);
      stage.stats?.cpu('view', performance.now() - tc);
    }
    if (starting) mark('present: view taken');
    const tp = performance.now();
    const st = stage.stats?.detail ? stage.stats : null;
    lapAt = tp;
    // (a frame that sorts nothing: a cell's upload, a probe face and the read-outs wait for one, eight frames at
    // most, and only in the street view: from higher up the whole city is coming in and nothing is sorted by copy)
    calm = !view || rig.distance >= 400 || view.age > 3 || ++calmWait > 8;
    if (calm) calmWait = 0;
    // (models: the eye, so the park trees hand over by a cross-fade as the rows do)
    city.forest.update(rig.target.x, rig.target.z, rig.distance, stage.camera.position);
    if (starting) mark('present: park trees sorted');
    if (st) lap('parkTrees');
    avenue?.update(rig.target.x, rig.target.z, rig.distance, stage.camera.position);
    if (starting) mark('present: tree rows sorted');
    if (st) lap('rows');
    city.detail?.update(rig.target.x, rig.target.z, rig.distance, stage.camera.position);
    if (starting) mark('present: relief asked for');
    if (st) lap('relief');
    if (city.stream) {
      // (a cell's buffers go to the graphics card in a frame that sorts nothing)
      city.stream.perFrame = rig.distance >= 400 ? 2 : 1;
      city.stream.update(rig.target.x, rig.target.z, rig.distance, !calm || (!city.stream.keepAll && !!districts?.on), streamWays());
      // (measured from the camera: it stands behind the view's centre, so the edge is that much nearer to it)
      stage.setStreamEdge(Math.max(600, city.stream.reachFor(rig.distance) - hyp(stage.camera.position.x - rig.target.x, stage.camera.position.z - rig.target.z)));
    }
    if (st) lap('stream');
    landmarks3d.update(rig.target.x, rig.target.z, rig.distance * 3);
    if (pool) {
      const c = stage.camera.position;
      // (with the cutaway's corridor to the car kept open, as the view keeps it)
      pool.update(c, [rig.target.x - c.x || 1e-6, rig.target.z - c.z], stage.uniforms.uCut.value ? stage.uniforms.uFocus.value : null, Math.abs(world.hero.v));
    }
    batches?.update(stage.camera.position.y);
    if (districtsOnDemand && districts) {
      // (wanted from 300 m up, where the climb to the city view begins: one district a time, sent behind the frames)
      if (rig.distance > 300) { lowSince = 0; if (warmer) districts.sendNext((m) => warmer.buffers(standIns([m]))); }
      else if (!lowSince) lowSince = performance.now();
      else if (performance.now() - lowSince > 20000 && districts.letGo()) mark('house districts let go', 'the camera stayed down');
    }
    // (cells let go behind, the map in tiles: from high up the districts stand in for them once they are on the card,
    // whether or not every cell is)
    districts?.update(!!city.stream && (city.stream.stats.shown === city.stream.stats.cells || (!city.stream.keepAll && districts.ready)), rig.distance > 600);
    if (tramFar && !tramsTaken && tramView.group.children.length) { tramsTaken = true; tramFar.take(tramView.group, (o) => /^caf_urbos_100_interior/.test((o.material as THREE.Material).name)); }
    heroFar?.update(rig.distance); tramFar?.update(rig.distance);
    if (contact) { contact.position.set(hero.position.x, hero.position.y + 0.014, hero.position.z); contact.rotation.y = hero.rotation.y; contact.visible = rig.distance < 400; }
    // (?v=next) reflections: the street around the car, re-rendered every 12 m of travel
    // (a face a frame, and never in a frame that sorts the view or one of its followers)
    // (the first frame of a load and a change of look take it at once, from however high: until the street has been
    // captured the ground is lit by the bare sky, which is cooler, and the opening descent showed a blue street)
    if (nextCity && (probe.force || (rig.distance < 400 && calm)) && (probe.force || stage.probeBusy || hyp(hero.position.x - probe.x, hero.position.z - probe.z) > 12)) {
      if (probe.force || !stage.probeBusy) { probe.x = hero.position.x; probe.y = hero.position.y; probe.z = hero.position.z; }
      // (the car and the interface's own marks are not part of the street)
      // (it looks all round the car: every cell held is in it, in sight of the camera or not)
      view?.all();
      // (over the road the car is on: a deck's height on a bridge)
      stage.updateProbe(probe.x, probe.y + 1.6, probe.z, probeHides, probe.force);
      view?.show(false);
      probe.force = false;
      if (st) lap('probe');
    }
    if (starting) mark('present: cells and probe', programCount());
    culler.update(rig.target.x, rig.target.z, rig.distance);
    for (const b of sceneLod) b.update(stage.camera, culler.scale);
    if (starting) mark('present: props sorted', `camera ${stage.camera.position.toArray().map((v) => Math.round(v)).join(',')} distance ${Math.round(rig.distance)}`);
    stage.stats?.cpu('sort', performance.now() - tp);
    if (st) {
      lap('props');
      // what the graphics card holds and what was taken again this frame: a frame that runs long says why
      const info = stage.renderer.info;
      st.cpu('n.programs', info.programs?.length ?? 0); st.cpu('n.geometries', info.memory.geometries); st.cpu('n.textures', info.memory.textures);
      if (view) { st.cpu('n.view', view.version); st.cpu('n.horizon', view.horizon.version); }
      if (city.stream) st.cpu('n.cells', city.stream.stats.held);
      const mem = (performance as any).memory;
      if (mem) st.cpu('n.heapMB', mem.usedJSHeapSize / 1048576);
    }
    pigeons?.update(stage.uniforms.uTime.value, pose.x, pose.z, rig.target.x, rig.target.z, rig.distance, night);
    if (planeTrees) { const sc = stage.sun.shadow.camera; planeTrees.uniforms.uShadowSpan.value = sc.far - sc.near; }
    stage.render(dt);
    if (starting) { mark('present: drawn', programCount()); starting = false; }
    view?.drawn();
    placeLabels();
    keepExposure();
  };

  /** the light rule of the model repository (streams/LIGHT.md, "The game"): one exposure a look, set from the grey card
   *  (`card`, below) ten frames after the look changes, so the card facing the sun reads the look's `card` value
   *  before tone mapping (?exposure=<reading> sets one for every look, for tests). A look without one keeps 1 */
  const exposureWant = Number(params.get('exposure')) || 0;
  let exposureLook = '', exposureWait = 0;
  const keepExposure = () => {
    if (!nextCity) return;
    if (stage.lookName !== exposureLook) { exposureLook = stage.lookName; exposureWait = 10; return; }
    if (exposureWait > 0 && --exposureWait === 0) {
      const want = exposureWant || LOOKS[stage.lookName]?.card || 0;
      stage.renderer.toneMappingExposure = want ? card(want).exposureFor.exposure : 1;
    }
  };
  /** a measurement is stepping the frames itself */
  let stepping = false;
  /** frames are drawn (with the programs warmed ahead, none is drawn behind the loader before they are ready) */
  let live = !warmer;
  // (?v=next, desktop tier: a frame on every blank of the display and a governor that keeps their cost under 16.7 ms,
  // src/render/perf/governor.ts; ?pace=16 draws on a fixed beat instead, ?govern=0 keeps the old step-down)
  const pacer = stage.stats ? new FramePacer(PACE_MS) : null;
  let governor: FrameGovernor | null = null;
  if (stage.stats && GOVERN) {
    let base: number[] | null = null, carBase: number[] | null = null;
    governor = new FrameGovernor({
      lod: (b) => {
        // (the distances as the start set them, taken the first time the bias moves, and given back at 1)
        // (the cars' only once their models are in: the parked cars' distances are set when they load)
        base ??= [culler.scale, city.forest.nearR, city.forest.midR, avenue?.nearR ?? 0, avenue?.midR ?? 0, city.detail?.castWithin ?? 0];
        carBase ??= modelTraffic.ready && parked.fleet.ready ? [modelTraffic.nearFrom, modelTraffic.farFrom, modelTraffic.flatFrom, parked.fleet.nearFrom, parked.fleet.farFrom] : null;
        const [cs, fn, fm, an, am, rc] = base;
        culler.scale = cs * b; city.forest.nearR = fn * b; city.forest.midR = fm * b;
        if (avenue) { avenue.nearR = an * b; avenue.midR = am * b; }
        if (city.detail) city.detail.castWithin = rc * b;
        if (carBase) {
          const [tn, tfar, tfl, pn, pf] = carBase;
          modelTraffic.nearFrom = tn * b; modelTraffic.farFrom = tfar * b; modelTraffic.flatFrom = tfl * b;
          parked.fleet.nearFrom = pn * b; parked.fleet.farFrom = pf * b;
        }
      },
      resolution: (scale) => stage.setRenderScale(scale),
    }, () => (pacer?.budgetMs && pacer.interval ? pacer.interval : 16.7));
    stage.governed = true;
  }
  PERF.pacer = pacer; PERF.governor = governor;
  /** the frame's helpers that pin the stage for a still or a measurement (`stage.adapt` replaced) hold the governor too */
  const stagePinned = () => Object.prototype.hasOwnProperty.call(stage, 'adapt');
  /** what the car you drive met this frame, for the camera's weight */
  const met = { yawRate: 0, impact: 0, kerb: 0, scrape: 0, scrapeForce: 0 };
  const frame = (now: number) => {
    const tf = performance.now();
    if (starting) markOnce('frame: first', `frame time ${now.toFixed(0)}, clock ${performance.now().toFixed(0)}, last ${last.toFixed(0)}`);
    if (stepping || !live) { pacer?.skip(now); last = now; requestAnimationFrame(frame); return; }
    if (pacer?.skip(now)) { requestAnimationFrame(frame); return; }
    // (never negative: a frame's time is when the browser began it, which can lie seconds before the clock read at
    // the end of a long start or on coming back to the tab; a negative step sent the camera's easing to 1e144 m and
    // the load never finished)
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    UPLOADS.frame();
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    perf.frameMs += (dt * 1000 - perf.frameMs) * 0.05;

    if (world.mode === 'drive') readManual();
    // (the map in tiles: a piece a frame taken in; the car waits on a tile not built yet, and the tiles round it and
    // ahead of it are asked for first)
    const waitTile = !!startTiles && !allTaken() && !groundMap.loaded(world.hero.x, world.hero.y);
    if (startTiles && !allTaken()) {
      // (the piece the car will reach soonest first: the one it waits on, if it waits; where this frame has room for
      // its buffers, src/render/perf/uploads.ts, unless the car waits on it)
      if (pieceQueue.length) {
        const w = streamWays();
        let best = 0, bd = Infinity;
        pieceQueue.forEach((p, n) => { const d = Math.min(...p.region.map(([i, j]) => soonness(i * TILE_M, j * TILE_M, (i + 1) * TILE_M, (j + 1) * TILE_M, w))); if (d < bd) { bd = d; best = n; } });
        if (UPLOADS.take(pieceBytes(pieceQueue[best]), waitTile && bd === 0)) takeIn(pieceQueue.splice(best, 1)[0]);
      }
      // (the tiles still to build in the order the car will reach them: asked again each 250 m, or on a new route)
      const k = `${Math.floor(world.hero.x / 250)},${Math.floor(world.hero.y / 250)},${world.mode},${world.hero.route?.length ?? 0}`;
      if (k !== heroTile) { heroTile = k; tilesNear(streamWays()); }
    }
    if (waitTile) acc = 0;
    if (!paused && !waitTile) {
      const turbo = world.mode === 'evolve' && speed >= 999;
      acc += dt * (world.mode === 'evolve' ? (turbo ? 0 : speed) : 1);
      // the car you drive moves with the frame, not with the simulation's 30 Hz step: what you do shows in the frame
      // it is read in (the world's steps below only read it: src/sim/handling.ts)
      if (world.mode === 'drive') {
        try { world.manual.drive(dt, world.hero, world.surface, world.obstacles); } catch (e) { console.error(e); world.manual.fail(); }
        world.manual.clock = world.time + acc;
        // (a car lost to a bad hit, a launch or two seconds on its roof stands still where it was last sound: a dip to
        // dark, and it is back on the nearest lane, facing along it)
        if (world.manual.lost) veil.dip(resetCar);
      }
      const t0 = performance.now();
      let steps = 0;
      if (turbo) {
        // Max: spend most of the frame simulating (≈150× real time on a desktop), keep ~4 ms for drawing
        // (with the simulation in its own thread it runs flat out there, and each frame shows its latest step)
        if (sim) sim.turbo();
        else while (performance.now() - t0 < 11 && steps < 2000) { world.step(STEP); steps++; }
      } else {
        while (acc >= STEP) {
          // (the simulation's own thread has not sent this step yet: drawn as it stands, tried again next frame)
          if (!world.step(STEP)) { acc = Math.min(acc, STEP * 1.999); break; }
          acc -= STEP;
          steps++;
          // never let the simulation starve a frame; drop backlog instead of spiralling. (Only the whole steps left are
          // dropped: the part of a step already run keeps the cars drawn where they were, never snapped back a step,
          // which beside the car you drive, drawn where it is now, showed as the traffic jumping)
          if (performance.now() - t0 > 6 || steps > 120) { acc = Math.min(acc, STEP * 0.999); break; }
        }
      }
      perf.simMs += (performance.now() - t0 - perf.simMs) * 0.05;
      stage.stats?.cpu('sim', performance.now() - t0);
    }
    const tcars = performance.now();
    const pose = drawCars(paused ? 1 : Math.min(1, acc / STEP));
    stage.stats?.cpu('cars', performance.now() - tcars);
    if (world.mode === 'evolve' && world.evoTrip && currentRoute !== world.evoTrip) {
      currentRoute = world.evoTrip;
      routeLine.set(currentRoute);
      const e = currentRoute.size - 1;
      beacon.place(currentRoute.x[e], currentRoute.y[e]);
    }

    if (rig.drive && world.mode === 'drive') {
      const k = world.manual.car;
      const ev = world.manual.events;
      met.yawRate = k.yawRate; met.impact = ev.impact; met.kerb = ev.kerb; met.scrape = ev.scrape; met.scrapeForce = ev.scrapeForce;
      // (a bin or a bollard knocked over jolts the view a little, as a kerb does)
      for (let i = 6; i < ev.knocks.length; i += 8) met.kerb = Math.max(met.kerb, ev.knocks[i] * 0.3);
      rig.updateDrive(dt, pose.x, pose.z, pose.h, k.vx, k.vy, k.reversing, k.ax, world.manual.hit + world.manual.jolt, met);
    } else rig.update(dt, pose.x, pose.z, pose.h);
    if (world.mode === 'drive') {
      sound?.update(world.manual.car, world.manual.hit, world.manual.jolt, world.manual.events); tune?.update();
      if (fx) { fx.setPaint(heroBase); fx.update(dt, world.manual.car, world.manual.events, stage.camera, canvas.height, hero.position.y); }
      if (padAt > keyAt) rumble(world.manual.events);
      const kn = world.manual.events.knocks, kc = world.manual.car;
      for (let i = 0; i + 7 < kn.length; i += 8) { drivePosts.knock(kn[i]); knocked.knock(kn[i], kn[i + 4], kn[i + 5], kn[i + 6], kc.vx, kc.vy); }
      // (heard, shown and felt once: a paused frame drives nothing and shows nothing again)
      world.manual.clearEvents();
      driveLog?.push(world.manual.car, world.manual.car.spec.name, keys, world.manual.input);
    }
    knocked.update(dt);
    night += (nightGoal - night) * Math.min(1, dt * (reduceMotion ? 20 : 1.8));
    // (the rooms' lamps follow the night on a slower clock: on one after another through nine seconds of dusk, out in two)
    LAMPS.value = reduceMotion ? nightGoal : Math.max(0, Math.min(1, LAMPS.value + (nightGoal ? dt / 9 : -dt / 2)));
    // (the street's reflections are taken again once the night, or the day, has fully come: a capture from before it lit the street with the other's light)
    if (night !== nightGoal && Math.abs(night - nightGoal) < 0.002) { night = nightGoal; probe.force = true; }
    if (starting) markOnce('frame: first simulated', `${perf.simMs.toFixed(0)} ms`);
    const rec = stage.stats?.open_, wasStarting = starting;
    present(pose, dt);
    if (rec) rec.cpu.frame = performance.now() - tf;
    if (wasStarting) mark('frame: first drawn');

    hudClock += dt; netClock += dt;
    // (after the frame is drawn: counted in the next frame's record)
    const thud = performance.now();
    // (the read-outs wait for a frame that sorts nothing, and take one each)
    if (hudClock > 0.08 && calm) { hudClock = 0; updateHud(); }
    else if (netClock > 1 / 24 && calm) { netClock = 0; net.draw(world.focus.brain); }
    stage.stats?.cpu('hud', performance.now() - thud);
    if (governor) {
      // (held for the first eight seconds on screen, while what came in last settles, and while a helper pins the stage)
      const hold = stagePinned() || performance.now() - ((window as any).__readyAt ?? Infinity) < 8000;
      if (hold !== governor.held) governor.hold(hold);
      governor.frame(performance.now() - tf, dt * 1000, stage.gpu.ms);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  document.addEventListener('visibilitychange', () => { last = performance.now(); acc = 0; });
  /** Review helper: advance the simulation by `seconds` without waiting for animation frames, then draw once. */
  const advance = (seconds: number) => {
    UPLOADS.frame();
    for (let t = 0; t < seconds; t += STEP) world.step(STEP);
    const p = drawCars(1);
    for (let i = 0; i < 30; i++) rig.update(1 / 30, p.x, p.z, p.h);
    // the same frame the running app draws (a still doesn't wait for the night blend)
    night = nightGoal; LAMPS.value = nightGoal;
    present(p, 1 / 60);
    updateHud();
    net.draw(world.focus.brain);
    return { x: Math.round(p.x), z: Math.round(p.z), kmh: Math.round(world.hero.v * 3.6), crashes: world.stats.crashes, trips: world.stats.trips };
  };
  /** Review helper: freezes (or releases) the simulation, so two stills taken one after the other show the same moment. */
  const hold = (v: boolean) => { paused = v; };
  /** Review helper (dev server only): pins the full desktop tier, waits for textures and facade relief, draws, and saves the canvas to review/<name>.jpg. */
  let reviewLook: string | null = null;
  const capture = async (name: string, scale = 1) => {
    const s = stage as any;
    s.adapt = () => {}; s.dpr = 1; s.setQuality(4); stage.resize();
    if (!reviewLook) pickLook();
    // (the simulation's own thread has answered what the helper did, a car put down, before the picture)
    await sim?.flush();
    await photoSetsReady();
    advance(0);
    probe.force = true;
    if (city.stream) { advance(0); city.stream.flush(); }
    for (let i = 0; i < 150 && city.detail && !city.detail.settled; i++) await new Promise((r) => setTimeout(r, 100));
    advance(0); probe.force = true; advance(0); advance(0);
    let shot: HTMLCanvasElement = canvas;
    if (scale < 1) {
      // (a smaller copy, for quick comparisons)
      shot = document.createElement('canvas');
      shot.width = Math.round(canvas.width * scale); shot.height = Math.round(canvas.height * scale);
      shot.getContext('2d')!.drawImage(canvas, 0, 0, shot.width, shot.height);
    }
    const blob = await new Promise<Blob | null>((r) => shot.toBlob(r, 'image/jpeg', 0.93));
    // (the review server takes lower-case names only: a view's letter, as in 'tour-day-A-st', is saved lower-cased)
    const file = name.toLowerCase();
    const res = await fetch(`/__capture/${file}.jpg`, { method: 'POST', body: blob });
    const said = res.ok ? await res.text() : `NOT SAVED (${res.status}${res.status === 403 ? ': a name of a-z, 0-9 and -, 61 at most' : ''})`;
    return `${canvas.width}x${canvas.height} ${said} as ${file}.jpg gpu ${stage.gpu.ms.toFixed(1)} ms`;
  };
  /** Review helper: the acceptance views by name (design/DIRECTION.md, section 6) and a shot of one of them, or of any { at, cam | follow }. */
  const VIEWS: Record<string, { at?: number[]; cam?: number[]; follow?: { d: number; p: number; az?: number } }> = {
    A: { at: HERO_START }, S: { at: [-410, 134, 1, -0.27], cam: [-409, 139, 14, 1.36, -4] },
    H: { at: [1208, 1372, -0.35, 0.94], cam: [1209.3, 1372.5, 12, 1.36, 123.1] }, D: { cam: [-936, 96, 140, 0.7, -19] },
    // (a street in open shade seen from the drive camera, and a zebra junction from close)
    M: { at: [-470, -864, 0.96, 0.27], follow: { d: 40, p: 0.8 } },
    Z: { at: [-446, -858, 0.96, 0.27], follow: { d: 13, p: 1.22 } },
    // (one tree beside the car, from the pavement's height)
    T: { at: HERO_START, follow: { d: 15, p: 1.5, az: 1.25 } },
  };
  /** `look`: a look by name (looks.ts) held for this and later shots; '' hands the choice back to the director */
  const shot = async (name: string, view: string | (typeof VIEWS)[string], scale = 1, look?: string) => {
    paused = true;
    if (look !== undefined) { reviewLook = look || null; if (look) { stage.setLook(look); probe.force = true; } }
    const h = place(view);
    advance(0);
    return `${name} ${await capture(name, scale)} look ${stage.lookName} hero ${h.x.toFixed(0)},${h.y.toFixed(0)}${typeof view !== 'string' && view.at && world.placeFail ? ` (not placed: ${world.placeFail})` : ''}`;
  };
  /** puts the car and the camera where a named view has them */
  const place = (view: string | (typeof VIEWS)[string]) => {
    const v = typeof view === 'string' ? VIEWS[view] : view;
    if (v.at && !world.placeHero(v.at[0], v.at[1], v.at[2] ?? 1, v.at[3] ?? 0)) console.warn(`the car was not placed at ${v.at[0]}, ${v.at[1]}: ${world.placeFail}`);
    const h = world.hero;
    if (v.cam) {
      // (a sixth value: the height the view stands at, a deck's)
      const [px, pz, pd = 120, pp = 0.3, pa = -90, py = 0] = v.cam;
      rig.following = false; rig.jumpTo(px, pz); rig.distance = pd; rig.polar = pp; rig.frame(pd, pp); rig.setAzimuth((pa * Math.PI) / 180);
      rig.raise = py;
    } else {
      rig.raise = h.route ? h.route.zAt(h.progress) : 0;
      const f = v.follow ?? CHASE;
      rig.follow(); rig.jumpTo(h.x, h.y); rig.distance = f.d; rig.polar = f.p; rig.frame(f.d, f.p); rig.setAzimuth(h.h + (v.follow?.az ?? 0)); rig.follow();
      // (a view from the side holds its own azimuth: the follow camera swings back behind the car)
      if (v.follow?.az) { rig.following = false; rig.jumpTo(h.x, h.y); rig.setAzimuth(h.h + v.follow.az); }
    }
    return h;
  };
  /**
   * Diagnosis: the recorded frames that ran longest (by `key`: 'dt', the interval on screen, or 'frame', the main
   * thread's time), each with where its main-thread time went and what changed on the graphics card since the
   * frame before (programs compiled, geometries and textures taken up, the view sorted, the horizon taken, cells
   * handed over, the heap falling: a collection).
   */
  const worstFrames = (key: 'dt' | 'frame' = 'dt', n = 14) => {
    const F = stage.stats?.frames ?? [];
    const val = (f: (typeof F)[number]) => (key === 'dt' ? f.dt : f.cpu.frame ?? 0);
    return F.map((f, i) => ({ f, i })).sort((a, b) => val(b.f) - val(a.f)).slice(0, n).map(({ f, i }) => {
      const p = F[i - 1]?.cpu ?? f.cpu, c = f.cpu;
      const parts = Object.keys(c).filter((k) => !k.startsWith('n.') && k !== 'frame' && k !== 'sort' && c[k] >= 0.4).sort((a, b) => c[b] - c[a]).map((k) => `${k} ${c[k].toFixed(1)}`).join(', ');
      const d = (k: string) => Math.round((c[k] ?? 0) - (p[k] ?? 0));
      const news = [['programs', 'n.programs'], ['geometries', 'n.geometries'], ['textures', 'n.textures'], ['sorts', 'n.view'], ['horizon', 'n.horizon'], ['cells', 'n.cells'], ['heapMB', 'n.heapMB']].map(([l, k]) => [l, d(k)] as const).filter(([, v]) => v !== 0).map(([l, v]) => `${l} ${v > 0 ? '+' : ''}${v}`).join(', ');
      const calls = Object.values(f.calls).reduce((a, b) => a + b, 0);
      return `#${i} dt ${f.dt.toFixed(1)} cpu ${(c.frame ?? 0).toFixed(1)} gpu ${f.total.toFixed(1)}${f.gpu.probe ? ` (+probe ${f.gpu.probe.toFixed(1)})` : ''} calls ${calls} | ${parts} | ${news}`;
    });
  };
  /** median, 95th, 99th percentile and largest of each main-thread part, of the frame's whole and of its interval */
  const spreadOf = () => {
    const F = stage.stats?.frames ?? [];
    const out: Record<string, string> = {};
    if (!F.length) return out;
    const q = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    const row = (a: number[]) => { a.sort((x, y) => x - y); return [0.5, 0.95, 0.99, 1].map((p) => q(a, p).toFixed(1)).join(' / '); };
    const keys = new Set<string>();
    for (const f of F) for (const k in f.cpu) if (!k.startsWith('n.')) keys.add(k);
    for (const k of keys) out[k] = row(F.map((f) => f.cpu[k] ?? 0));
    out.gpu = row(F.map((f) => f.total));
    out.dt = row(F.map((f) => f.dt));
    return out;
  };
  /**
   * Measurement helper: the full desktop tier held (as for a still), `settle` seconds of frames let go by, then
   * `seconds` of frames recorded: GPU time per pass (timer queries), draw calls and triangles per pass, frame
   * intervals. `view`: a named view, held still; `drive`: the network drives on from there.
   * The frames are stepped here, one every 15 ms or slower at a sixtieth of a second of driving each (never
   * uncapped), so it measures the same in a pane that is hidden; `live` leaves them to the page's own loop
   * instead, for real frame intervals, and records nothing unless the pane is on screen.
   */
  const bench = async (opts: { seconds?: number; settle?: number; view?: string; drive?: boolean; live?: boolean; hud?: boolean; governed?: boolean } = {}) => {
    const st = stage.stats;
    if (!st) return { error: 'no frame statistics on this tier' };
    const s = stage as any;
    // (`governed`: the app as it runs, the governor and the beat at work; otherwise pinned at full detail)
    if (opts.governed) delete s.adapt; else { s.adapt = () => {}; s.dpr = 1; s.setQuality(4); stage.resize(); }
    await photoSetsReady();
    if (opts.view) { place(opts.view); pickLook(); probe.force = true; }
    st.detail = true;
    // (with neither a view nor a drive asked for, the app is measured as it stands: the opening descent, say)
    if (opts.view || opts.drive !== undefined) paused = !opts.drive;
    const wait = (sec: number) => new Promise((r) => setTimeout(r, sec * 1000));
    let from = { x: world.hero.x, y: world.hero.y, crashes: world.stats.crashes };
    const run = async (sec: number) => {
      if (opts.live) return wait(sec);
      stepping = true;
      let a = 0;
      for (let f = 0; f < sec * 60; f++) {
        const t0 = performance.now();
        if (!paused) { a += 1 / 60; while (a >= STEP) { world.step(STEP); a -= STEP; } }
        const t1 = performance.now();
        const pose = drawCars(paused ? 1 : a / STEP);
        const t2 = performance.now();
        rig.update(1 / 60, pose.x, pose.z, pose.h);
        stage.stats?.cpu('sim', t1 - t0); stage.stats?.cpu('cars', t2 - t1);
        // (the whole of the frame's main-thread time: entered before the frame is closed by its draw)
        const whole = stage.stats ? ((rec) => () => { rec.cpu.frame = performance.now() - t0; })(stage.stats.open_) : null;
        present(pose, 1 / 60);
        whole?.();
        if (opts.hud) { const th = performance.now(); updateHud(); net.draw(world.focus.brain); stage.stats?.cpu('hud', performance.now() - th); }
        await new Promise((r) => setTimeout(r, 15));
      }
      stepping = false;
    };
    await run(opts.settle ?? 4);
    for (let i = 0; i < 100 && city.detail && !city.detail.settled; i++) await wait(0.1);
    await run(0.5);
    st.clear();
    from = { x: world.hero.x, y: world.hero.y, crashes: world.stats.crashes };
    await run(opts.seconds ?? 10);
    await wait(0.3);
    const sum = st.summary();
    st.detail = false;
    return {
      worst: worstFrames(opts.live ? 'dt' : 'frame'), spread: spreadOf(),
      view: opts.view ?? null, drive: !!opts.drive, hidden: document.hidden, size: `${canvas.width}x${canvas.height}`, gpuName: stage.gpuName,
      look: stage.lookName, metres: Math.round(hyp(world.hero.x - from.x, world.hero.y - from.y)), crashes: world.stats.crashes - from.crashes,
      ...sum, stream: city.stream ? { ...city.stream.stats } : null, reliefTris: city.detail?.tris ?? 0,
      cull: { ...CULL }, sight: view ? { ...view.stats, horizon: { ...view.horizon.stats } } : null, rows: avenue ? { ...avenue.stats } : null, props: culler.drawn,
    };
  };
  /**
   * Proof helper: the same held moment drawn with the view's culling on and off (occlusion, frustum, shadow
   * casters), and the two pictures compared pixel by pixel. Culling is right only if nothing changes. Grain off,
   * time held, the reflection probe taken once. Returns the count of pixels that differ by more than `tol` of
   * 255 in any channel, the largest difference and where; saves review/<name>-diff.jpg when any do.
   */
  /**
   * Proof helper: the culling's allowances along a drive. The network drives on, stepped; every `every` frames
   * the frame as it was just drawn (with whatever the view last took, up to a metre and three degrees stale, cars
   * sorted a frame late) is compared with the same moment drawn with culling off. Returns each sample's count of
   * differing pixels and where the car was. `toggle`, as for `ab`: one change to compare in place of the culling
   * switches, given false for the second picture and true to put it back.
   */
  const abDrive = async (seconds = 20, every = 20, tol = 6, toggle?: (on: boolean) => void, name = 'c2-drive') => {
    if (!view) return { error: 'no view' };
    const s = stage as any;
    s.adapt = () => {}; s.dpr = 1; s.setQuality(4); stage.resize();
    s.grain.blendMode.opacity.value = 0;
    paused = false; stepping = true;
    CULL.proof = true;
    const w = canvas.width, h = canvas.height;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    // (`levels`: whether the rows' trees stood at the same levels of detail in both pictures; where they did not,
    // a tree changed level between the two sorts and the difference is that, not the culling)
    const out: { x: number; z: number; differ: number; max: number; levels: boolean }[] = [];
    const lv = () => (avenue ? `${avenue.stats.near},${avenue.stats.mid},${avenue.stats.far}` : '');
    let a = 0, saved = 0;
    for (let f = 0; f < seconds * 60; f++) {
      a += 1 / 60;
      while (a >= STEP) { world.step(STEP); a -= STEP; }
      const pose = drawCars(a / STEP);
      rig.update(1 / 60, pose.x, pose.z, pose.h);
      // (the probe is left as it is: its faces are drawn over several frames and would differ for that alone)
      probe.x = hero.position.x; probe.z = hero.position.z;
      present(pose, 0);
      if (f % every === every - 1) {
        g.drawImage(canvas, 0, 0);
        const A = g.getImageData(0, 0, w, h).data;
        const lvOn = lv();
        const was = { o: CULL.occlusion, f: CULL.frustum, c: CULL.casters };
        if (toggle) toggle(false); else CULL.occlusion = CULL.frustum = CULL.casters = false;
        let p2 = drawCars(a / STEP);
        present(p2, 0); p2 = drawCars(a / STEP); present(p2, 0); present(p2, 0);
        g.drawImage(canvas, 0, 0);
        const B = g.getImageData(0, 0, w, h).data;
        const lvB = lv();
        if (toggle) toggle(true); else { CULL.occlusion = was.o; CULL.frustum = was.f; CULL.casters = was.c; }
        p2 = drawCars(a / STEP); present(p2, 0); p2 = drawCars(a / STEP); present(p2, 0);
        let n = 0, max = 0;
        for (let i = 0; i < A.length; i += 4) {
          const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
          if (d > max) max = d;
          if (d > tol) n++;
        }
        if (n > 100 && saved < 4) {
          // (the picture with culling on, the pixels that differ marked: to see what it was)
          const img = new ImageData(w, h);
          for (let i = 0; i < A.length; i += 4) {
            const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
            img.data[i] = d > tol ? 255 : A[i] >> 1; img.data[i + 1] = d > tol ? 40 : A[i + 1] >> 1; img.data[i + 2] = d > tol ? 200 : A[i + 2] >> 1; img.data[i + 3] = 255;
          }
          g.putImageData(img, 0, 0);
          const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
          await fetch(`/__capture/${name.toLowerCase()}-diff-${saved++}.jpg`, { method: 'POST', body: blob });
        }
        out.push({ x: Math.round(pose.x), z: Math.round(pose.z), differ: n, max, levels: lvOn === lvB });
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    s.grain.blendMode.opacity.value = 0.035;
    stepping = false; paused = true;
    CULL.proof = false;
    return out;
  };
  // (`toggle`: any change to compare in place of the culling switches, given true for the change and false for as it was:
  // a merge of draws, say, whose picture must not differ)
  /**
   * Review helper (the light rule of the model repository, streams/LIGHT.md, "The game"): an 18% matte card facing the
   * sun, 6 m in front of the camera and lit as anything there is (sun, sky, the street's reflections; its own shadow
   * map left as it is), drawn alone into a float target: what the card reads before tone mapping, the light on it
   * that reading implies (E = reading x pi / 0.18), and the exposure that brings the card to `want`.
   */
  function card(want = 0.72) {
    const r = stage.renderer, cam = stage.camera, sun = stage.sunUniform.value as THREE.Vector3;
    const geo = new THREE.PlaneGeometry(1, 1), mat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.18, 0.18, 0.18, THREE.LinearSRGBColorSpace), roughness: 1, metalness: 0 });
    const m = new THREE.Mesh(geo, mat);
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    m.position.copy(cam.position).addScaledVector(dir, 6);
    m.lookAt(m.position.clone().add(sun));
    m.receiveShadow = false; m.castShadow = false;
    const target = new THREE.WebGLRenderTarget(64, 64, { type: THREE.FloatType });
    const solo = new THREE.Scene();
    solo.environment = stage.scene.environment; solo.environmentIntensity = stage.scene.environmentIntensity;
    for (const l of [stage.sun, stage.hemi]) { const c = l.clone(); c.castShadow = false; solo.add(c); }
    solo.add(m);
    const look = new THREE.PerspectiveCamera(10, 1, 0.1, 50);
    look.position.copy(m.position).addScaledVector(sun, 3); look.lookAt(m.position);
    const was = r.toneMapping; r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(target); r.clear(); r.render(solo, look); r.setRenderTarget(null);
    r.toneMapping = was;
    const px = new Float32Array(4);
    r.readRenderTargetPixels(target, 32, 32, 1, 1, px);
    target.dispose(); geo.dispose(); mat.dispose();
    const reading = (px[0] + px[1] + px[2]) / 3;
    return { look: stage.lookName, reading: +reading.toFixed(4), rgb: [...px.slice(0, 3)].map((v) => +v.toFixed(4)), light: +(reading * Math.PI / 0.18).toFixed(3), sun: +stage.sun.intensity.toFixed(3), sky: +stage.hemi.intensity.toFixed(3), exposureFor: { want, exposure: +(want / reading).toFixed(3) }, toneMappingExposure: r.toneMappingExposure };
  }
  const ab = async (name: string, viewName?: string, tol = 6, which = 'ofcr', stale = false, toggle?: (on: boolean) => void) => {
    if (!view) return { error: 'no view' };
    const s = stage as any;
    s.adapt = () => {}; s.dpr = 1; s.setQuality(4); stage.resize();
    s.grain.blendMode.opacity.value = 0;
    paused = true; stepping = true;
    // (with the allowances under test, levels of detail are held out of it)
    CULL.proof = stale;
    if (viewName) { place(viewName); pickLook(); }
    await sim?.flush();
    await photoSetsReady();
    advance(0); probe.force = true;
    if (city.stream) { advance(0); city.stream.flush(); }
    for (let i = 0; i < 150 && city.detail && !city.detail.settled; i++) await new Promise((r) => setTimeout(r, 100));
    advance(0); advance(0);
    const was = { o: CULL.occlusion, f: CULL.frustum, c: CULL.casters, r: CULL.order };
    const w = canvas.width, h = canvas.height;
    const grab = (on: boolean) => {
      // (`which`: the switches under test, by letter; the others stay as they are)
      const sw = (letter: string, v: boolean) => (which.includes(letter) && !toggle ? on && v : v);
      CULL.occlusion = sw('o', was.o); CULL.frustum = sw('f', was.f); CULL.casters = sw('c', was.c); CULL.order = sw('r', was.r);
      applyOrder(CULL.order);
      toggle?.(on);
      // (the cars are sorted by the view of the frame before: once to take the view, again to sort and upload, then the picture)
      let pose = drawCars(1);
      present(pose, 0);
      pose = drawCars(1);
      present(pose, 0); present(pose, 0);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(canvas, 0, 0);
      const st = stage.stats?.last;
      return { px: g.getImageData(0, 0, w, h), calls: st ? { ...st.calls } : null, tris: st ? { ...st.tris } : null, levels: avenue ? `${avenue.stats.near},${avenue.stats.mid},${avenue.stats.far}` : '' };
    };
    let off: ReturnType<typeof grab>, on: ReturnType<typeof grab>, staleKept: boolean | null = null;
    if (stale) {
      // (the allowances: a fresh take here, then the camera moved by just under what makes the view take again,
      // 0.6 and 0.3 m on the plan, 0.35 m up and 2.9 degrees round, and the picture drawn from the old answers)
      grab(true);
      const hv = view.horizon.version, vv = view.version;
      const cam = stage.camera;
      cam.position.x += 0.6; cam.position.z += 0.3; cam.position.y += 0.35;
      cam.rotateOnWorldAxis(THREE.Object3D.DEFAULT_UP, (2.9 * Math.PI) / 180);
      cam.updateMatrixWorld(true);
      on = grab(true);
      staleKept = view.horizon.version === hv && view.version === vv;
      off = grab(false);
    } else { off = grab(false); on = grab(true); }
    CULL.occlusion = was.o; CULL.frustum = was.f; CULL.casters = was.c; CULL.order = was.r;
    toggle?.(false);
    applyOrder(CULL.order);
    s.grain.blendMode.opacity.value = 0.035;
    stepping = false;
    CULL.proof = false;
    const A = off.px.data, B = on.px.data;
    let n = 0, max = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    const out = new ImageData(w, h);
    for (let i = 0; i < A.length; i += 4) {
      const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
      out.data[i] = B[i] >> 2; out.data[i + 1] = B[i + 1] >> 2; out.data[i + 2] = B[i + 2] >> 2; out.data[i + 3] = 255;
      if (d > max) max = d;
      if (d > tol) {
        n++;
        const x = (i / 4) % w, y = Math.floor(i / 4 / w);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        out.data[i] = 255; out.data[i + 1] = 40; out.data[i + 2] = 200;
      }
    }
    if (n) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d')!.putImageData(out, 0, 0);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
      // (the capture endpoint takes lower-case names only)
      await fetch(`/__capture/${name.toLowerCase()}-diff.jpg`, { method: 'POST', body: blob });
    }
    return { name, view: viewName ?? null, stale: staleKept, levels: off.levels === on.levels, differ: n, max, box: n ? [x0, y0, x1, y1] : null, off: { calls: off.calls, tris: off.tris }, on: { calls: on.calls, tris: on.tris }, sight: { ...view.stats } };
  };
  /**
   * Measurement helper: GPU readings drift by several milliseconds from one minute to the next on this machine,
   * so one setting is never timed against another in two long runs. The settings are taken in turn, `rounds`
   * times over, `seconds` each at the held moment, and the medians of the rounds compared.
   * `setups`: one function per setting, each leaving the scene as that setting wants it.
   */
  const trial = async (setups: (() => void)[], rounds = 5, seconds = 1.2) => {
    const st = stage.stats;
    if (!st) return null;
    const s = stage as any;
    s.adapt = () => {}; s.dpr = 1; s.setQuality(4); stage.resize();
    paused = true; stepping = true;
    const got: number[][][] = setups.map(() => []);
    const run = async (sec: number) => {
      for (let f = 0; f < sec * 60; f++) {
        const pose = drawCars(1);
        present(pose, 1 / 60);
        await new Promise((r) => setTimeout(r, 15));
      }
    };
    for (let r = 0; r < rounds; r++) for (let k = 0; k < setups.length; k++) {
      setups[k]();
      await run(0.35);
      st.clear();
      await run(seconds);
      await new Promise((res) => setTimeout(res, 120));
      const u = st.summary();
      got[k].push([u.gpu.scene ?? 0, u.gpu.shadow ?? 0, u.gpu.ao ?? 0, u.gpuTotal.p50, u.calls.scene ?? 0, u.calls.shadow ?? 0, (u.tris.scene ?? 0) / 1000, u.cpu.draw ?? 0]);
    }
    stepping = false;
    const med = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return Math.round(b[Math.floor(b.length / 2)] * 100) / 100; };
    // per setting: scene, shadow, occlusion pass, frame total (ms), scene and shadow draw calls, scene triangles (thousands), draw CPU ms
    return got.map((rows) => rows[0].map((_, c) => med(rows.map((row) => row[c]))));
  };
  /** Measurement helper: what is drawn in the main pass right now, by kind (material): draw calls and triangles, largest first. */
  const census = () => {
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(stage.camera.projectionMatrix, stage.camera.matrixWorldInverse));
    const by = new Map<string, { calls: number; tris: number; shadowTris: number }>();
    const walk = (o: THREE.Object3D, kind = '') => {
      if (!o.visible) return;
      kind = (o.userData.kind as string | undefined) ?? kind;
      const m = o as THREE.Mesh;
      if ((m.isMesh || (o as THREE.LineSegments).isLineSegments) && m.geometry) {
        const im = o as THREE.InstancedMesh;
        const n = im.isInstancedMesh ? im.count : 1;
        const g = m.geometry, range = g.drawRange;
        const count = Math.min(range.count, (g.index ? g.index.count : g.attributes.position?.count ?? 0) - range.start);
        const tris = (Math.max(0, count) / 3) * n;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
        const key = kind || (o.name || mat.name || mat.customProgramCacheKey?.() || mat.type).slice(0, 40) + (im.isInstancedMesh ? ' (instanced)' : '');
        const e = by.get(key) ?? { calls: 0, tris: 0, shadowTris: 0 };
        if (n > 0 && (!o.frustumCulled || fr.intersectsObject(m))) { e.calls++; e.tris += tris; }
        if (n > 0 && m.castShadow) e.shadowTris += tris;
        by.set(key, e);
      }
      for (const c of o.children) walk(c, kind);
    };
    parked.group.userData.kind = 'parked cars'; modelTraffic.mesh.userData.kind = 'traffic cars'; hero.userData.kind = 'hero car'; tramView.group.userData.kind = 'trams';
    walk(stage.scene);
    return [...by].sort((a, b) => b[1].tris - a[1].tris).slice(0, 16).map(([k, v]) => `${k}: ${v.calls} calls, ${Math.round(v.tris / 1000)}k tris, casts ${Math.round(v.shadowTris / 1000)}k`);
  };
  // (levels of detail side by side, held at full detail, src/render/perf/lodSheet.ts: window.__perf.lodSheet)
  PERF.lodSheet = async (name: string, at: [number, number, number], rungs: Rung[], box?: number, polar?: number, az?: number) => {
    const s = stage as any;
    s.adapt = () => {}; s.dpr = 1; s.setQuality(4); stage.resize();
    paused = true;
    await photoSetsReady();
    return lodSheet({ stage, rig, draw: () => { advance(0); } }, name, at, rungs, box, polar, az);
  };
  /** one frame's draw calls as the renderer makes them, by pass and kind (src/render/perf/drawCensus.ts) */
  const draws = () => drawCensus(stage.renderer, () => stage.stats?.current ?? '', () => { advance(0); });
  /** the flat layers' passes, for a comparison: `flat(true)` one pass, `flat(false)` three's two */
  const flat = (on: boolean) => singlePass(flatLayers, on);
  /** the placement rules' check of everything placed, as drawn (src/render/world/placementAudit.ts) */
  const audit = () => {
    const box = (m: THREE.InstancedMesh) => { const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox!; return b.max.x - b.min.x; };
    const plain = furniture.instanced.filter((m) => !(m.geometry instanceof THREE.SphereGeometry));
    return auditPlacements({
      // (the roadway as drawn: not the tunnels' surface, which trees and lamps may stand over)
      houses, road: { isRoad: (x: number, y: number) => world.surface.isRoad(x, y) && !world.surface.isUnder(x, y) }, forest: city.forest, avenue, avenueCrowns,
      all: (m) => culler.all(m),
      kit: kit ? [kit.tall.mesh, kit.kerb.mesh] : [],
      meshes: [
        { part: 'lampione', mesh: lampPosts as THREE.InstancedMesh, foot: 0.25 },
        { part: 'tram_pole', mesh: overhead?.poles, foot: 0.3 },
        ...(life?.meshes ?? []).map((m, i) => ({ part: i ? 'bin' : 'bollard', mesh: m, foot: i ? 0.3 : 0.12 })),
        ...plain.map((m) => (box(m) > 2.5 ? { part: 'shelter', mesh: m, foot: 0, box: [3.7, 1.6] as [number, number] } : { part: 'signal or sign', mesh: m, foot: 0.2 })),
      ],
      // (the finer kit's copies, every one as built)
      fine: sceneLod.flatMap((b) => b.all()),
      wires: overhead?.wires ?? null, parked: world.parked?.spots, parkedHouses: new Footprints(build.houses),
    });
  };
  /**
   * Review helper (Drive): plays a timeline of key presses (`keys`: [second, key, down]) or of a virtual pad
   * (`pad`: [second, steer, gas, brake], held until the next row) and records, every frame, the car as drawn and as
   * simulated: [ms, drawn x, drawn z, drawn heading, x, y, heading, speed, wheel, lateral m/s2, crashes]. `at`
   * ([x, y, dx, dy]) starts it there, stopped (`dest`: on the way to the landmark of that name); `clear` takes the
   * traffic off the streets first. A key row with a fourth value of 1 is timed from the moment the car first reaches
   * `mark` km/h. `bot` drives the virtual pad along the route at up to `kmh`, slowing for the bends (from `from`
   * seconds on). `watch` adds the nearest traffic car as drawn: [id, x, z, heading, outlines overlapping (0/1)], then
   * the simulation's time and the part of a step drawn ahead of it.
   */
  let probeHeard: ((e: WorldEvent) => void) | null = null;
  let DriverC: typeof import('./sim/driveMoves').Driver | null = null;
  world.on((e) => probeHeard?.(e));
  /** do two car outlines (CAR's length and width) at these poses overlap? (separating axes) */
  const boxesOverlap = (ax: number, ay: number, ah: number, bx: number, by: number, bh: number) => {
    const hl = CAR.length / 2, hw = CAR.width / 2;
    const axes = [ah, ah + Math.PI / 2, bh, bh + Math.PI / 2];
    const corners = (x: number, y: number, h: number) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([l, w]) => [x + Math.cos(h) * hl * l - Math.sin(h) * hw * w, y + Math.sin(h) * hl * l + Math.cos(h) * hw * w]);
    const A = corners(ax, ay, ah), B = corners(bx, by, bh);
    for (const a of axes) {
      const ux = Math.cos(a), uy = Math.sin(a);
      const pa = A.map(([x, y]) => x * ux + y * uy), pb = B.map(([x, y]) => x * ux + y * uy);
      if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
    }
    return true;
  };
  const drivePlay = (o: { at?: number[]; put?: number[]; move?: string; simKeys?: [number, string, boolean][]; simUntil?: number; clear?: boolean; seconds: number; mark?: number; dest?: string; bot?: { kmh: number; from?: number }; watch?: boolean; keys?: [number, string, boolean, number?][]; pad?: [number, number, number, number][] }) : Promise<{ rows: number[][]; placed: string | null; markMs: number; events: (number | string | boolean)[][]; simAt?: number[] | null }> =>
    // (the review drivers load only when a manoeuvre asks for them)
    o.move && !DriverC ? import('./sim/driveMoves').then((m) => { DriverC = m.Driver; return drivePlay(o); }) : new Promise<{ rows: number[][]; placed: string | null; markMs: number; events: (number | string | boolean)[][]; simAt?: number[] | null }>((done) => {
    let placed: string | null = null;
    if (o.dest) world.destination = landmarks.find((l) => l.label.includes(o.dest!)) ?? world.destination;
    if (o.at) placed = world.placeHero(o.at[0], o.at[1], o.at[2] ?? 1, o.at[3] ?? 0);
    if (o.clear) world.traffic.setCount(0);
    setMode('drive');
    // (`put`: [x, y, heading, km/h] the car set down there as it is, anywhere, an open square included)
    if (o.put) {
      // (a null x: where the car stands, as `at` put it)
      const k = world.manual.car, gh = { h: 0, nx: 0, ny: 0 };
      const px = o.put[0] ?? world.hero.x, py = o.put[1] ?? world.hero.y, ph = o.put[2] ?? world.hero.h, kmh = o.put[3] ?? 0;
      world.manual.ground?.wheel(px, py, Math.cos(ph), Math.sin(ph), 0.34, 0.2, gh);
      k.place(px + Math.cos(ph) * k.cgx, py + Math.sin(ph) * k.cgx, ph, gh.h, kmh / 3.6);
      world.manual.settle(world.hero);
      rig.snapDrive(world.hero.x, world.hero.y, world.hero.h);
    }
    // (`move`: a manoeuvre driven as a person on keys would, 0.2 s behind what the car does: src/sim/driveMoves.ts)
    const mv = o.move && DriverC ? new DriverC(o.move) : null;
    probeDriver = mv ? (inp) => mv.drive((performance.now() - t0) / 1000, world.manual.car, inp, world.hero) : null;
    // (`simKeys`: keys pressed and let go by the car's own clock, step by step, whatever the frame rate; the car as
    // it is at `simUntil` seconds of it is kept: frame rates compared on the same simulated moment)
    let simAt: number[] | null = null;
    if (o.simKeys) {
      const sk = o.simKeys, held = new Set<string>(), s0 = world.manual.steps * DRIVE_STEP;
      let si = 0;
      probeDriver = () => {};
      world.manual.stepHook = (ts) => {
        const t = ts - s0, inp = world.manual.input;
        while (si < sk.length && sk[si][0] <= t + 1e-9) { if (sk[si][2]) held.add(sk[si][1]); else held.delete(sk[si][1]); si++; }
        inp.steer = (held.has('d') ? 1 : 0) - (held.has('a') ? 1 : 0); inp.held = held.has('a') || held.has('d');
        inp.gas = held.has('w') ? 1 : 0; inp.brake = held.has('s') ? 1 : 0; inp.handbrake = held.has(' '); inp.keys = true;
        if (!simAt && o.simUntil !== undefined && t >= o.simUntil) { const k = world.manual.car; simAt = [t, k.px, k.py, k.heading, k.forward, k.yawRate, k.steer]; }
      };
    }
    const press = (key: string, down: boolean) => document.body.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key, bubbles: true }));
    const keys = (o.keys ?? []).filter((e) => !e[3]), later = (o.keys ?? []).filter((e) => e[3]), pad = o.pad ?? [];
    const events: (number | string | boolean)[][] = [];
    // (what the world says meanwhile: crashes and their reason, arrivals)
    probeHeard = (e) => events.push([Math.round(performance.now() - t0), rows.length, e.type, e.type === 'crashed' ? e.reason : e.type === 'arrived' ? e.label : '']);
    let markT = Infinity, li = 0;
    const getPads = navigator.getGamepads?.bind(navigator);
    const fake = { id: 'probe', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    if (pad.length || o.bot) (navigator as any).getGamepads = () => [fake];
    const aim = { x: 0, y: 0 }, a3 = { x: 0, y: 0 }, b3 = { x: 0, y: 0 };
    const bot = (t: number) => {
      const h = world.hero, r = h.route, m = world.manual.car;
      if (!r || !o.bot || t < (o.bot.from ?? 0)) return;
      const u = Math.max(0, m.forward);
      // pure pursuit on the lane line, a look-ahead growing with the speed
      const look = 3 + u * 0.3;
      r.at(h.progress + look, aim, h.idx);
      let a = Math.atan2(aim.y - h.y, aim.x - h.x) - h.h;
      while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
      const ld = Math.max(2, Math.hypot(aim.x - h.x, aim.y - h.y));
      // (the stick that asks for that road-wheel angle, through the stick's own curve: stickCurve)
      const want = Math.max(-1, Math.min(1, Math.atan((2 * m.spec.wheelbase * Math.sin(a)) / ld) / m.spec.lock));
      let st = want;
      for (let i = 0; i < 6; i++) { const f = stickCurve(st) - want; st -= f / 0.9; st = Math.max(-1, Math.min(1, st)); }
      const steer = st;
      // the speed every bend in the next 50 m allows (0.45 g across, braking at 0.5 g to it)
      let vt = o.bot.kmh / 3.6;
      for (let d = 2; d < 50; d += 2) {
        r.at(h.progress + d - 3, a3, h.idx); r.at(h.progress + d, aim, h.idx); r.at(h.progress + d + 3, b3, h.idx);
        const area = Math.abs((aim.x - a3.x) * (b3.y - a3.y) - (aim.y - a3.y) * (b3.x - a3.x));
        if (area < 1e-4) continue;
        const R = (Math.hypot(aim.x - a3.x, aim.y - a3.y) * Math.hypot(b3.x - aim.x, b3.y - aim.y) * Math.hypot(a3.x - b3.x, a3.y - b3.y)) / (2 * area);
        vt = Math.min(vt, Math.sqrt(0.45 * 9.81 * R + 2 * 4.9 * Math.max(0, d - 4)));
      }
      // behind the car ahead on the way: 1.2 s and 3 m back, and able to stop behind it
      if (h.leadGap < 60) { const room = Math.max(0, h.leadGap - 3), lv = Math.max(0, h.leadV); vt = Math.min(vt, room / 1.2, Math.sqrt(lv * lv + 2 * 4 * room)); }
      fake.axes[0] = steer;
      const g = Math.max(0, Math.min(1, (vt - u) * 0.6)), b = Math.max(0, Math.min(1, (u - vt) * 0.5));
      fake.buttons[7].value = g; fake.buttons[7].pressed = g > 0.1; fake.buttons[6].value = b; fake.buttons[6].pressed = b > 0.1; fake.timestamp++;
    };
    const rows: number[][] = [];
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    let ki = 0, pi = 0;
    const t0 = performance.now();
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      if (markT === Infinity && o.mark !== undefined && Math.abs(world.hero.v) * 3.6 >= o.mark) markT = t;
      while (ki < keys.length && keys[ki][0] <= t) { press(keys[ki][1], keys[ki][2]); events.push([Math.round((performance.now() - t0) * 10) / 10, rows.length, keys[ki][1], keys[ki][2]]); ki++; }
      while (li < later.length && markT + later[li][0] <= t) { press(later[li][1], later[li][2]); events.push([Math.round((performance.now() - t0) * 10) / 10, rows.length, later[li][1], later[li][2]]); li++; }
      while (pi < pad.length && pad[pi][0] <= t) {
        const [, s, g, b] = pad[pi++];
        events.push([Math.round((performance.now() - t0) * 10) / 10, rows.length, 'pad', s, g, b]);
        fake.axes[0] = s; fake.buttons[7].value = g; fake.buttons[7].pressed = g > 0.1; fake.buttons[6].value = b; fake.buttons[6].pressed = b > 0.1; fake.timestamp++;
      }
      bot(t);
      const c = world.hero.car;
      const lat = world.mode === 'drive' ? world.manual.car.ay : (c.v * c.v * Math.tan(c.wheel)) / CAR.wheelbase;
      const row = [Math.round(performance.now() - t0), r3(hero.position.x), r3(hero.position.z), r3(-hero.rotation.y), r3(c.x), r3(c.y), r3(c.h), r3(c.v), r3(c.wheel), r3(lat), world.stats.crashes];
      if (o.watch) {
        // the nearest traffic car as drawn this frame (the same interpolation drawCars uses), and whether the two
        // outlines overlap as drawn
        let best: (typeof world.traffic.cars)[number] | null = null, bd = 30;
        for (const tc of world.traffic.cars) { if (!tc.active) continue; const d = Math.hypot(tc.car.x - c.x, tc.car.y - c.y); if (d < bd) { bd = d; best = tc; } }
        if (best) {
          const k = best.car, al = paused ? 1 : acc / STEP;
          const tx = k.px + (k.x - k.px) * al, tz = k.py + (k.y - k.py) * al, th = lerpAngle(k.ph, k.h, al);
          row.push(best.id, r3(tx), r3(tz), r3(th), boxesOverlap(hero.position.x, hero.position.z, -hero.rotation.y, tx, tz, th) ? 1 : 0);
        } else row.push(0, 0, 0, 0, 0);
        // (the simulation's clock and how far into its next step the frame is drawn)
        row.push(r3(world.time), r3(acc));
      }
      // (the car you drive: its slide, yaw rate, revs, gear, pedals and each tyre's slip)
      if (world.mode === 'drive') {
        const k = world.manual.car, inp = world.manual.input;
        row.push(r3(k.beta * 57.2958), r3(k.yawRate), Math.round(k.rpm), k.reversing ? -1 : k.gear, r3(k.steer * 57.2958), inp.steer, inp.gas, inp.brake, inp.handbrake ? 1 : 0, ...k.wheels.map((w) => r3(w.slip)), r3(world.manual.hit), r3(k.ax));
      }
      rows.push(row);
      if (t < o.seconds) { requestAnimationFrame(tick); return; }
      probeDriver = null; world.manual.stepHook = null;
      for (const k of new Set([...keys, ...later].map((e) => e[1]))) press(k, false);
      if (pad.length || o.bot) (navigator as any).getGamepads = getPads;
      probeHeard = null;
      done({ rows, placed, markMs: Math.round(markT * 1000), events, simAt });
    };
    requestAnimationFrame(tick);
  });
  (window as any).__milano = { sim, ktx2: ktx2Loader, gltf: gltfLoader, card, districts, draws, flat, flatLayers, cull: CULL, view, world, stage, rig, city, build, perf, setMode, ui, advance, hold, capture, shot, place, bench, census, ab, abDrive, trial, worstFrames, spreadOf, audit, avenueRows: avenue, hero, THREE_: THREE, VIEWS, ROAD, roadLayer, LOOKS, overhead, life, parked, modelTraffic, tramView, groundMap, furniture, lampPosts, culler, avenue, avenueStats, drivePlay, driveSound: () => sound, driveExtras, houses, drivePosts, driveFx: fx, knocked, skids, pigeons, sceneStats, sceneLod };
}
