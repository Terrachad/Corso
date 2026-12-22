import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, TiltShiftEffect, VignetteEffect, NoiseEffect,
  SMAAEffect, ToneMappingEffect, ToneMappingMode, BloomEffect, BlendFunction, SMAAPreset,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { CloudShadowEffect } from './world/cloudShadows';
import { GpuTimer } from './gpuTimer';
import { FrameStats } from './frameStats';
import { EdgeFadeEffect } from './edgeFade';
import { edgeFogColour } from './edgeFog';
import { GradeEffect, LOOKS, sunVector, type Look } from './looks';
import { NEXT } from '../flags';
import { skyMaterial, AirEffect, streetProbe } from './sky';
import { CULL } from './cull';
import { SkyPanorama, panoramaSky, CITY_GLOW } from './skyBake';
import { atmosphereOf } from './world/atmosphere';
import { FarCity } from './world/farCity';
import { FarGroundLite } from './world/farGroundLite';
import { LAMP_FIELD } from './world/lampField';
import { hyp } from '../sim/fmath';
import { useRenderer } from './ktx2';

/** the street lamps' light: a warm sodium white, and how many times the night's own light a lamp lays under itself (the plain tier's; the redesign's is Stage.nightLevels) */
const LAMP_LIGHT = new THREE.Color(1, 0.66, 0.34), LAMP_GAIN = 14;
/** air too deep to see through at night: the city's own light on its haze */
const NIGHT_AIR = new THREE.Color(0.05, 0.036, 0.025);
/**
 * The night's own light on what no lamp reaches. It was the moon's blue (0x8fa4d8) and a navy sky (0x3b4a70): flat
 * roofs, squares and the ground before the stations read navy, streets beyond the lamps grey dusk. The night is
 * warm like the day: the moon through the city's haze a warm grey, the sky's light the city's own glow given back by
 * its haze, a dark amber; the ground's bounce and the far haze warm blacks. Only the sky itself stays blue-black. How
 * strong each is: Stage.nightLevels (the street still read as dusk while the day's sky lit it through the
 * environment, whatever these were).
 */
const NIGHT_MOON = new THREE.Color(0xb59a82), NIGHT_SKY = new THREE.Color(0x4a3a2e), NIGHT_GROUND = new THREE.Color(0x1d1510), NIGHT_HAZE = new THREE.Color(0x110c09);

/**
 * ?world=shafts: the sun's glow on the air is cut by the shadows near the camera (twelve reads of the shadow map a
 * pixel). Off by default: along an avenue the lit gaps add up to the same gold haze the whole glow gives, and no
 * separate ray was ever seen, so the reads bought nothing (design/WORLD.md). ?world=noshafts is the default now.
 */
const SHAFTS = (new URLSearchParams(location.search).get('world') ?? '').split(',').includes('shafts');
/**
 * (?v=next, desktop) The sun's shadow map from high up is drawn again only when it must: from STILL_FROM m out it
 * covers a kilometre or more, the city in it stands still, and what moves (a car, a tram, a tree's crown) throws a
 * shadow of a few texels at most. It is drawn when its frame moves (the camera's focus by a texel, its reach, the
 * sun), and every MOVING_EVERY frames for what moves; nearer, every frame, as before. ?shadowcache=0: every frame.
 */
const SHADOW_CACHE = new URLSearchParams(location.search).get('shadowcache') !== '0';
const STILL_FROM = 600, MOVING_EVERY = 4;
/** ?world=rays: rays from the sun past crowns and roofs, from the depth on the screen (src/render/sky.ts) */
const RAYS = (new URLSearchParams(location.search).get('world') ?? '').split(',').includes('rays');
/**
 * The night's own light in the air pass: the lamps' light on the darkest ground and in the street's haze, the
 * followed car's headlamps, the city's glow in the sky (design/WORLD.md, sixth sitting). ?world=night1: as before it.
 */
const NIGHT2 = !(new URLSearchParams(location.search).get('world') ?? '').split(',').includes('night1');
/** the headlamps' warm white (how many times the night's own light they lay close in front of the car: Stage.nightLevels) */
const HEAD_LIGHT = new THREE.Color(1, 0.88, 0.7);

/**
 * Renderer + the "maquette" look: soft ambient occlusion, tilt-shift focus,
 * AgX tone mapping, a little grain and vignette. Quality adapts to the GPU.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 1, 12000);
  readonly sun = new THREE.DirectionalLight(0xffe7c9, 3.9);
  readonly hemi = new THREE.HemisphereLight(0xd8e0e7, 0xa69882, 1.95);
  readonly sky: THREE.Mesh;
  readonly uniforms = { uNight: { value: 0 }, uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() }, uCut: { value: 1 } };
  readonly focus = new THREE.Vector3();
  readonly gpu: GpuTimer;
  /** (?v=next, desktop tier) GPU time, draw calls and triangles pass by pass */
  stats: FrameStats | null = null;
  /** called round the shadow pass (true before it, false after): the city swaps in what may cast a shadow into view */
  shadowHook: ((on: boolean) => void) | null = null;
  private sunDir = new THREE.Vector3(-0.72, 0.5, -0.36).normalize();
  /** the redesign (?v=next): its sky, air, shadow fit and reflections */
  readonly next = NEXT;
  /** unit vector towards the sun, shared with the materials that shade their own relief */
  readonly sunUniform = { value: this.sunDir };
  private air: AirEffect | null = null;
  /** (?v=next) the drifting clouds' shadows, in the air pass */
  clouds: CloudShadowEffect | null = null;
  private look: Look = LOOKS.afternoon;
  private grade = new GradeEffect();
  private skyU = {
    uHorizon: { value: new THREE.Color().setRGB(0.93, 0.87, 0.78, THREE.LinearSRGBColorSpace) }, uZenith: { value: new THREE.Color().setRGB(0.42, 0.58, 0.74, THREE.LinearSRGBColorSpace) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0xffffff) }, uGlow: { value: 0 },
    uAlps: { value: 0 }, uGroundAir: { value: 0 }, uNightAir: { value: NIGHT_AIR },
  };
  /** (?v=next) what stands beyond the held city and beyond the map (src/render/world/farCity.ts) */
  private far: FarCity | null = null;
  /** (the lite tier) the painted ground alone past the map */
  private farLite: FarGroundLite | null = null;
  private streamEdge = 0;
  /** how strongly the street takes the computed sky as its fill light (the sky is physically dimmer than the painted one the materials were tuned under) */
  private get fill() { return this.pano ? 2.2 : 1; }
  /** the redesign's computed sky, one panorama per look (src/render/skyBake.ts) */
  private pano: SkyPanorama | null = null;
  /**
   * (the redesign) The night's own light; review sessions move it from the console (stage.nightLevels). The moon's
   * strength, the city's glow given back by the sky (the hemisphere's), how many times that light the street lamps
   * and the headlamps lay under themselves, the lamps' light on its own on the darkest ground, and the share of it
   * the street's haze gives back a metre. With the day's sky gone from the night's environment (pickEnv) the sky's
   * glow is the fill a street away from its lamps has: 0.6, warm. The moon is low, 0.08 for 0.34: at 0.34 it lit
   * every front that faced it and the half of the roadway beside them evenly, a dusk in which no lamp's pool read.
   */
  readonly nightLevels = { moon: 0.08, sky: 0.6, lamp: 30, head: 24, pool: 0.016, haze: 0.000025 };
  /**
   * The street's captures, one lit by the day and one by the night, each kept until the next of its kind: the night
   * uses its own and the day, and a change between them, the day's. (With one capture, the night's dark street lit
   * the morning for the two seconds until the day's was taken, and the city went dim and came back.)
   */
  private dayEnv: THREE.WebGLRenderTarget | null = null;
  private nightEnv: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer;
  /** the post chain, for the load's program warming (src/render/perf/warm.ts): its passes and the buffer the scene is drawn into */
  get post() { return this.composer; }
  private ao: any;
  private tilt: TiltShiftEffect;
  private bloom: BloomEffect;
  private tone: ToneMappingEffect;
  private edge: EdgeFadeEffect | null = null;
  private edgePass: EffectPass | null = null;
  private fogNow = new THREE.Color();
  private dprCap: number;
  private dpr: number;
  private frameAvg = 12;
  private lastAdapt = 0;
  /** shortest frame interval seen (the display's refresh), for devices without a GPU timer */
  private refresh = 16.7;
  private dprFloor: number;
  /** a phone or tablet: touch-first, small screen (starts lighter, never renders below 1×) */
  readonly phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
  private grain!: NoiseEffect;
  /** 4 full · 3 AO half-res · 2 no AO · 1 one cloud layer, no grain · 0 no bloom — resolution goes last */
  private quality = 4;
  /**
   * Lite tier for weak GPUs (phones, integrated graphics): the scene is drawn straight to the screen with the
   * renderer's own tone mapping, no post-processing chain (its full-screen passes cost more than the city on
   * such GPUs). Chosen from the GPU's name, or switched on at run time when even the lowest quality is slow.
   * ?lite=1 / ?lite=0 force it.
   */
  lite = false;
  readonly gpuName: string;
  private slowSince = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    // (pictures that stay compressed on the card: the model loaders read KTX2 from here on, ./ktx2.ts)
    useRenderer(this.renderer);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    // phones: hard-edged 1k shadows (soft 2k shadows cost more than the whole city does)
    this.renderer.shadowMap.type = this.phone ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.gpu = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext);
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuName = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    const weak = /adreno|mali|powervr|uhd graphics|hd graphics|iris|intel\(r\) graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|swiftshader|llvmpipe|software/i.test(this.gpuName)
      && !/arc/i.test(this.gpuName);
    const forced = new URLSearchParams(location.search).get('lite');
    // (phones and weak graphics run the whole redesign too, the full map and its light: the lighter tier still builds
    // the first version's city, so it is only taken when asked for, ?lite=1, until it carries the redesign)
    this.lite = forced === '1';
    // phones: their GPUs are a fraction of a desktop's, and every pixel goes through several post passes
    this.dprCap = Math.min(window.devicePixelRatio || 1, this.phone ? 1.6 : 1.5);
    this.dpr = this.phone ? Math.min(this.dprCap, 1.25) : this.lite || weak ? 1 : this.dprCap;
    this.dprFloor = this.phone ? Math.min(1, this.dprCap) : 0.75;

    this.sun.castShadow = true;
    // (?v=next: a low sun stretches every shadow texel along the street, so desktops get a finer map)
    const fine = !this.phone && !this.lite && NEXT;
    this.sun.shadow.mapSize.setScalar(this.phone ? 1024 : fine ? 4096 : 2048);
    this.sun.shadow.bias = -0.0003;
    if (fine) { this.sun.shadow.bias = -0.00012; this.sun.shadow.normalBias = 0.05; }
    this.scene.add(this.sun, this.sun.target, this.hemi);

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uNight: this.uniforms.uNight, ...this.skyU },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        uniform float uNight; uniform vec3 uHorizon; uniform vec3 uZenith; varying vec3 vDir;
        uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow;
        void main() {
          float y = clamp(vDir.y, 0.0, 1.0);
          vec3 day = mix(uHorizon, uZenith, pow(y, 0.5));
          if (uGlow > 0.0) {
            // the sun's glow: a wide warm veil around it, a tight bright core, and a band of haze on the horizon
            vec3 d = normalize(vDir);
            float s = max(dot(d, uSunDir), 0.0);
            day = mix(day, uHorizon * 1.08, (1.0 - smoothstep(0.0, 0.1, d.y)) * 0.5 * uGlow);
            // high cirrus: long thin streaks, brighter toward the sun
            vec2 q = d.xz / (d.y + 0.12);
            float n1 = sin(q.x * 1.7 + sin(q.y * 0.9) * 1.4) * sin(q.y * 0.55 + 1.3) * 0.5 + 0.5;
            float n2 = sin(q.x * 4.1 - q.y * 0.7 + 2.0) * 0.5 + 0.5;
            float cirrus = smoothstep(0.5, 0.95, n1 * (0.6 + 0.4 * n2)) * smoothstep(0.0, 0.12, d.y);
            day = mix(day, mix(uHorizon, vec3(1.0), 0.45) * (1.0 + 0.5 * pow(s, 4.0)), cirrus * 0.3 * uGlow);
            day += uSunCol * uGlow * (0.22 * pow(s, 6.0) + 0.9 * pow(s, 90.0) + 6.0 * pow(s, 1800.0));
          }
          vec3 night = mix(vec3(0.085, 0.09, 0.12), vec3(0.015, 0.02, 0.04), pow(y, 0.5));
          gl_FragColor = vec4(mix(day, night, uNight), 1.0);
        }`,
    });
    if (this.next && !this.lite) this.pano = new SkyPanorama(this.renderer);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), this.pano ? panoramaSky({ uNight: this.uniforms.uNight, ...this.skyU, ...this.pano.uniforms }) : this.next ? skyMaterial({ uNight: this.uniforms.uNight, ...this.skyU, uTime: this.uniforms.uTime }) : skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    // (the redesign's haze is drawn after the scene, from depth: src/render/sky.ts)
    this.scene.fog = this.next && !this.lite ? null : new THREE.Fog(0xe6dccd, 600, 4000);

    // ---- post-processing chain
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new N8AOPostPass(this.scene, this.camera, 1, 1);
    Object.assign(this.ao.configuration, {
      aoRadius: 5, distanceFalloff: 1.2, intensity: 1.55, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10,
      halfRes: false, depthAwareUpsampling: true, gammaCorrection: false, color: new THREE.Color(0x2b2118),
    });
    // (?v=next: the occlusion pass otherwise draws every blended mesh of the scene again, each frame, to keep
    // occlusion off them: the road layer, the skirts and the gutters lie on the ground and take the ground's)
    if (this.next && CULL.post) { (this.ao as any).autoDetectTransparency = false; this.ao.configuration.transparencyAware = false; }
    this.composer.addPass(this.ao);
    if (this.next) {
      this.air = new AirEffect(this.camera);
      // (the clouds' shadows go in the same pass, before the haze: ./world/cloudShadows.ts)
      this.clouds = new CloudShadowEffect(this.camera, this.sunUniform, this.uniforms.uTime, this.uniforms.uNight);
      this.composer.addPass(new EffectPass(this.camera, this.clouds, this.air));
    }
    this.tilt = new TiltShiftEffect({ offset: 0.04, focusArea: 0.7, feather: 0.3, kernelSize: 2 });
    // (the redesign blooms only what is far brighter than a sunlit wall: the sun's disc, its glint on glass, rails and paint)
    this.bloom = new BloomEffect({ intensity: 0, luminanceThreshold: this.next ? 2.6 : 0.92, luminanceSmoothing: this.next ? 0.5 : 0.2, mipmapBlur: true, radius: this.next ? 0.72 : 0.6 });
    const tone = this.tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
    const vignette = new VignetteEffect({ offset: 0.38, darkness: this.next ? 0.42 : 0.3 });
    const grain = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SCREEN });
    grain.blendMode.opacity.value = 0.035;
    this.grain = grain;
    this.composer.addPass(new EffectPass(this.camera, this.bloom, tone, this.grade, vignette, grain)); // no tilt-shift: kept sharp
    this.composer.addPass(new EffectPass(this.camera, new SMAAEffect({ preset: this.phone ? SMAAPreset.MEDIUM : SMAAPreset.HIGH })));

    // ?v=next: a slightly wider lens for the low follow view
    if (NEXT) this.camera.fov = 42;
    this.resize();
    // a resize clears the canvas: it waits for the start of the next frame, which then draws straight into the
    // new buffer (resizing between frames showed the page through the cleared canvas: a white flash on phones,
    // whose address bar resizes the window as it slides)
    window.addEventListener('resize', () => { this.resizePending = true; });
    // a phone that runs out of GPU memory drops the WebGL context: start again rather than stay blank
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }, false);
    canvas.addEventListener('webglcontextrestored', () => location.reload(), false);
    this.setQuality(this.phone ? 2 : 4);
    if (this.lite) this.applyLite();
    if (this.next && !this.lite) this.measure();
    LAMP_FIELD.inAir = this.next && !this.lite;
  }

  /** Cuts the frame into timed segments: the shadow pass, the scene, and each full-screen pass by name. */
  private measure() {
    const stats = this.stats = new FrameStats(this.renderer.getContext() as WebGL2RenderingContext, this.renderer.info);
    const sm = this.renderer.shadowMap;
    const drawShadows = sm.render.bind(sm);
    sm.render = (lights, scene, camera) => {
      // (nothing is drawn unless the map is due: leave the running segment alone)
      if (!sm.enabled || (!sm.autoUpdate && !sm.needsUpdate) || lights.length === 0) return drawShadows(lights, scene, camera);
      const was = stats.current;
      stats.mark('shadow');
      this.shadowHook?.(true);
      drawShadows(lights, scene, camera);
      this.shadowHook?.(false);
      stats.mark(was);
    };
    this.timePasses();
  }
  private timePasses() {
    const stats = this.stats;
    if (!stats) return;
    const names = new Map<string, number>();
    for (const pass of this.composer.passes as any[]) {
      let name: string = pass === this.ao ? 'ao' : pass === this.edgePass ? 'edge' : pass instanceof RenderPass ? 'scene' : pass.effects?.some((e: unknown) => e === this.air) ? 'air' : pass.effects?.some((e: unknown) => e === this.bloom) ? 'grade' : 'smaa';
      const n = names.get(name) ?? 0;
      names.set(name, n + 1);
      if (n) name += n;
      if (pass.__timed) { pass.__timed.name = name; continue; }
      const tag = pass.__timed = { name };
      const render = pass.render.bind(pass);
      pass.render = (...a: unknown[]) => { stats.mark(tag.name); render(...a); };
    }
  }

  /** Lite: tone mapping moves into the materials (no post chain to do it); every material recompiles once. */
  private applyLite() {
    this.renderer.toneMapping = this.lite ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    if (this.lite && !this.scene.fog) this.scene.fog = new THREE.Fog(0xe6dccd, 600, 4000);
    this.scene.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (mm) for (const m of Array.isArray(mm) ? mm : [mm]) m.needsUpdate = true;
    });
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Picks a lighting look (src/render/looks.ts); night mode then blends from it. */
  setLook(name: string) {
    this.look = LOOKS[name] ?? LOOKS.afternoon;
    sunVector(this.look, this.sunDir);
    const mode = this.look.filmic ? ToneMappingMode.AGX : ToneMappingMode.NEUTRAL;
    if (this.tone.mode !== mode) this.tone.mode = mode;
    this.skyU.uSunDir.value.copy(this.sunDir);
    this.skyU.uSunCol.value.setHex(this.look.sun);
    this.skyU.uGlow.value = this.look.sunGlow ?? 0;
    if (this.pano) {
      this.air?.setPanorama(this.pano.show(this.lookName, this.skyParams(this.lookName, this.look)).air.texture);
      const atm = atmosphereOf(this.lookName, this.look);
      this.skyU.uAlps.value = atm.alps;
      if (this.far?.mesh) this.air?.setFar(atm.high);
      this.air?.setLayers(atm.fall, atm.mist, atm.dust, atm.beam, atm.veil);
    }
    this.reflectSky(this.look.reflect ?? 0);
    this.skyU.uHorizon.value.setRGB(...this.look.horizon, THREE.LinearSRGBColorSpace);
    this.skyU.uZenith.value.setRGB(...this.look.zenith, THREE.LinearSRGBColorSpace);
    this.ao.configuration.color = new THREE.Color(this.look.aoColor);
    this.air?.set(this.sunDir, new THREE.Color().setRGB(...this.look.horizon, THREE.LinearSRGBColorSpace).multiplyScalar(1.5), new THREE.Color(this.look.sun), this.look.airDensity ?? 0.0011, this.look.sunGlow ?? 0);
    this.setNight(this.uniforms.uNight.value as number);
  }
  /**
   * Reflections of the sky (car paint, window glass, polished stone and rails): the sky dome alone is rendered
   * into a small prefiltered environment map, once per look. Off (strength 0) unless the look asks for it.
   */
  private skyEnv: THREE.Texture | null = null;
  private probeCam: THREE.CubeCamera | null = null;
  private probeRT: THREE.WebGLCubeRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  /**
   * The day's street light is faded from one capture to the next, never cut: every capture (one each 12 m of a
   * drive) lights the whole city, and a cut made the light jump. `fadeRT` holds the light as it stands, the new
   * capture is laid over it a little each frame (`fadeLeft` seconds to go), and the prefilter is run from it.
   */
  private fadeRT: THREE.WebGLCubeRenderTarget | null = null;
  /** the capture being faded in, kept apart: the next capture is drawn into the probe's own cube meanwhile */
  private comingRT: THREE.WebGLCubeRenderTarget | null = null;
  private fadeCam: THREE.CubeCamera | null = null;
  private comingCam: THREE.CubeCamera | null = null;
  private fadeScene: THREE.Scene | null = null;
  private fadeMat: THREE.ShaderMaterial | null = null;
  private fadeLeft = 0;
  private fadeFrame = 0;
  /** street surfaces after rain (0 dry, 1 wet): an optional mood, ?wet */
  readonly wet = { value: 0 };
  /**
   * The redesign's reflections: the street itself, seen from (x, y, z), rendered into a cube and prefiltered as
   * the scene's environment. Glass, paint, rails and polished stone then mirror the real house fronts, sky and
   * roadway around the car instead of a generic probe. `hide`: what must not appear in it (the car itself).
   */
  private probeFace = -1;
  /** a capture is part way through its six faces */
  get probeBusy() { return this.probeFace >= 0; }
  /**
   * One call renders one face of the cube (six frames for a capture, then the prefilter), so a drive never pays
   * for six views of the street in one frame. `whole`: all six now (review frames, a change of look).
   */
  updateProbe(x: number, y: number, z: number, hide: THREE.Object3D[], whole = false) {
    if (!this.next || this.lite) return;
    const first = !this.probeCam;
    if (!this.probeCam) {
      this.probeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      // (with the culling on: 350 m of street; what stands further off is behind the houses or in the haze)
      this.probeCam = new THREE.CubeCamera(0.3, CULL.probe ? 350 : 900, this.probeRT);
      this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    }
    if (whole || this.probeFace < 0) {
      this.probeCam.position.set(x, y, z);
      this.probeCam.updateMatrixWorld(true);
      this.probeFace = 0;
    }
    if (this.far?.mesh) hide = [...hide, this.far.mesh];
    if (this.farLite) hide = [...hide, this.farLite.mesh];
    const vis = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    this.sky.position.copy(this.probeCam.position);
    const auto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    // (the street is captured lit by the sky's own environment, never by the last capture: light must not feed on itself.
    // That environment is the day's sky, so the night's street is captured without it: lit by the day's sky it lit
    // the whole street again at night, a grey dusk with every front in view)
    const envNow = this.scene.environment, strengthNow = this.scene.environmentIntensity;
    const night = this.uniforms.uNight.value as number;
    this.scene.environment = this.skyEnv;
    this.scene.environmentIntensity = (this.look.reflect ?? 0) * 0.5 * this.fill * (1 - night);
    const target = this.renderer.getRenderTarget();
    this.stats?.mark('probe');
    if (first) { this.probeCam.update(this.renderer, this.scene); this.probeFace = 6; }
    else do {
      this.renderer.setRenderTarget(this.probeRT, this.probeFace);
      this.renderer.render(this.scene, this.probeCam.children[this.probeFace] as THREE.Camera);
      this.probeFace++;
    } while (whole && this.probeFace < 6);
    this.stats?.mark('');
    this.renderer.setRenderTarget(target);
    this.renderer.shadowMap.autoUpdate = auto;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    this.scene.environment = envNow; this.scene.environmentIntensity = strengthNow;
    if (this.probeFace < 6) return;
    this.probeFace = -1;
    if (night < 0.5 && !whole && this.dayEnv) { this.fadeIn(); return; }
    const env = this.pmrem!.fromCubemap(this.probeRT!.texture);
    if (night < 0.5) { this.dayEnv?.dispose(); this.dayEnv = env; this.fadeTo(1); } else { this.nightEnv?.dispose(); this.nightEnv = env; }
    this.pickEnv(this.uniforms.uNight.value as number);
  }

  /** the faded light: made the first time, then laid over with the capture coming in by `share` (1: all of it) */
  private fadeTo(share: number, from: THREE.CubeTexture = this.comingRT?.texture ?? this.probeRT!.texture, into: 'fade' | 'coming' = 'fade') {
    if (!this.fadeRT) {
      this.fadeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      this.comingRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      this.fadeCam = new THREE.CubeCamera(0.1, 10, this.fadeRT);
      this.comingCam = new THREE.CubeCamera(0.1, 10, this.comingRT);
      this.fadeMat = new THREE.ShaderMaterial({
        uniforms: { tCube: { value: null }, uShare: { value: 1 } },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform samplerCube tCube; uniform float uShare; varying vec3 vDir; void main() { gl_FragColor = vec4(textureCube(tCube, vDir).rgb, uShare); }',
        side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.NormalBlending, toneMapped: false,
      });
      this.fadeScene = new THREE.Scene();
      this.fadeScene.add(new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), this.fadeMat));
      share = 1;
    }
    if (into === 'fade' && share >= 1) from = this.probeRT!.texture;
    this.fadeMat!.uniforms.tCube.value = from;
    this.fadeMat!.uniforms.uShare.value = share;
    const clear = this.renderer.autoClear, target = this.renderer.getRenderTarget();
    this.renderer.autoClear = share >= 1;
    (into === 'fade' ? this.fadeCam! : this.comingCam!).update(this.renderer, this.fadeScene!);
    this.renderer.autoClear = clear;
    this.renderer.setRenderTarget(target);
  }

  /** a new day's capture: faded in over about a second and a half, from the next frames on (longer than a capture
   *  takes to come at driving speed, so the light follows the street as a running mean, never a step) */
  private fadeIn() { this.fadeTo(1, this.probeRT!.texture, 'coming'); this.fadeLeft = 1.4; this.fadeFrame = 0; }

  /** each frame while a capture fades in: a share of it laid over the light, the prefilter run every third frame */
  private stepFade(dt: number) {
    if (this.fadeLeft <= 0 || !this.fadeRT || !this.pmrem) return;
    const k = Math.min(1, dt / 0.45);
    this.fadeLeft -= dt;
    this.fadeTo(this.fadeLeft <= 0 ? 1 : k);
    if (this.fadeLeft > 0 && this.fadeFrame++ % 3) return;
    this.dayEnv = this.pmrem.fromCubemap(this.fadeRT.texture, this.dayEnv);
    this.pickEnv(this.uniforms.uNight.value as number);
  }

  /**
   * The scene's environment at night `t`, and how strongly it is taken. Full night: the night's capture (the street
   * under the night's own light: its lit windows, dark fronts) at a small share, for the glints of lit rooms in glass
   * and paint. (At 0.15 its share of the light depended on what the capture held: a night reached from the day came
   * out a third brighter than one opened at night, fronts back at dusk.) Otherwise the day's capture, or the sky's
   * own dome before there is one, fading out as the night comes: the day's sky gives no light at night (at 0.15 it
   * was most of the night's light, and a cool daylight). The two meet at nothing, so the change from one to the
   * other is never seen.
   */
  private pickEnv(t: number) {
    if (!this.skyEnv) return;
    const base = (this.look.reflect ?? 0) * this.fill;
    if (!this.pano) { this.scene.environmentIntensity = base * (1 - 0.85 * t); return; }
    // (the day's fades out by nine tenths of the way to night, the night's fades in over the last tenth)
    const night = t >= 0.9 && this.nightEnv;
    const tex = night ? this.nightEnv!.texture : (this.dayEnv?.texture ?? this.skyEnv);
    if (this.scene.environment !== tex) this.scene.environment = tex;
    this.scene.environmentIntensity = night ? base * 0.025 * THREE.MathUtils.smoothstep(t, 0.9, 1) : base * (1 - 0.85 * t) * (1 - t) * (1 - THREE.MathUtils.smoothstep(t, 0.8, 0.9));
  }

  private reflectSky(strength: number) {
    this.skyEnv?.dispose(); this.skyEnv = null;
    this.dayEnv?.dispose(); this.dayEnv = null; this.nightEnv?.dispose(); this.nightEnv = null; this.probeFace = -1; this.fadeLeft = 0;
    this.scene.environment = null;
    if (strength <= 0 || this.lite) return;
    const night = this.uniforms.uNight.value;
    this.uniforms.uNight.value = 0;
    const dome = new THREE.Scene();
    const sky = new THREE.Mesh(this.sky.geometry, this.sky.material);
    sky.frustumCulled = false;
    dome.add(sky);
    if (this.next) dome.add(streetProbe(this.sunDir, new THREE.Color(this.look.sun)));
    // (one prefilter for the sky and the street's probe, kept: its programs are made once, src/render/perf/warm.ts)
    const pmrem = this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.skyEnv = pmrem.fromScene(dome, 0, 1, 12000).texture;
    this.uniforms.uNight.value = night;
    this.scene.environmentIntensity = strength * this.fill;
  }

  /**
   * (the load's program warming, src/render/perf/warm.ts) The probe's prefilter asks for its program now, drawn as
   * it will be into a render target, so the street's first capture waits for no program.
   */
  prepareProbe(target: THREE.WebGLRenderTarget) {
    if (!this.next || this.lite) return;
    const pmrem = this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    const held = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(target);
    pmrem.compileCubemapShader();
    this.renderer.setRenderTarget(held);
  }

  /** Bakes a look's sky ahead of its first use (behind the loader), so a cut to it costs nothing. */
  warmSky(name: string) {
    const L = LOOKS[name];
    if (!this.pano || !L) return;
    this.pano.get(name, this.skyParams(name, L));
  }
  private skyParams(name: string, L: Look) {
    return { sunDir: sunVector(L, new THREE.Vector3()), sunColor: new THREE.Color(L.sun), sunIntensity: L.sunIntensity, ...atmosphereOf(name, L) };
  }
  /** Review: the cumulus carried on by `seconds` of wind at once, any bake under way finished (a frame of a later moment). */
  skyAdvance(seconds: number) {
    for (let t = 0; t < seconds && this.pano; t += 0.25) this.pano.update(Math.min(0.25, seconds - t), true, true);
  }
  /** Review: the cumulus held where they are (frames that must repeat), or let go. */
  skyStill(on: boolean) { if (this.pano) this.pano.still = on; }

  get lookName() { return Object.keys(LOOKS).find((k) => LOOKS[k] === this.look) ?? 'afternoon'; }

  /** 0 = the look's daylight, 1 = night. Moves light, sky, fog and bloom together. */
  setNight(t: number) {
    const L = this.look;
    this.uniforms.uNight.value = t;
    const d = 1 - t;
    const atm0 = this.pano ? atmosphereOf(this.lookName, L) : null;
    const N = this.nightLevels;
    this.sun.intensity = L.sunIntensity * (atm0?.sunGain ?? 1) * d + (this.pano ? N.moon : 0.25) * t;
    this.sun.color.setHex(L.sun).lerp(NIGHT_MOON, t);
    this.hemi.intensity = L.hemiIntensity * (atm0?.fill ?? 1) * d + (this.pano ? N.sky : 0.22) * t;
    this.hemi.color.setHex(L.sky).lerp(NIGHT_SKY, t);
    this.hemi.groundColor.setHex(L.ground).lerp(NIGHT_GROUND, t);
    const hazeNow = new THREE.Color(L.haze).lerp(NIGHT_HAZE, t);
    (this.scene.fog as THREE.Fog | null)?.color.copy(hazeNow);
    if (this.air) { this.air.uniforms.get('uPanoMix')!.value = this.pano ? d : 0; this.air.uniforms.get('uGlow')!.value = (L.sunGlow ?? 0) * d; (this.air.uniforms.get('uHaze')!.value as THREE.Color).setRGB(...L.horizon, THREE.LinearSRGBColorSpace).multiplyScalar(1.5).lerp(this.far?.mesh ? NIGHT_AIR : NIGHT_HAZE, t); this.air.setLamps(LAMP_FIELD.texture, LAMP_FIELD.box, this.lampNow.copy(LAMP_LIGHT).multiplyScalar((this.pano ? N.lamp : LAMP_GAIN) * t)); }
    // (the fog bank where the map ends: golden by day at the brightness of the look's own haze, dark amber at night)
    if (this.edge) this.edge.light(edgeFogColour(this.fogNow, hazeNow, t), this.sunDir);
    if (this.air) this.air.edgeFogLight(edgeFogColour(this.fogNow, this.air.uniforms.get('uHaze')!.value as THREE.Color, t), this.sunDir);
    this.bloom.intensity = this.bloomAllowed ? Math.max(t, L.name === 'Ora blu' ? 0.6 : 0, L.glare ?? 0) * 1.4 : 0;
    this.ao.configuration.intensity = L.aoIntensity * d + 1.2 * t;
    this.grade.set(L.grade, t, this.next);
    if (this.pano && this.air) {
      // (the sun's glow on the air is the sun's colour deepened: warm, and gone with the day)
      const atm = atm0!, c = new THREE.Color(L.sun);
      this.air.setSunAir(c.lerp(c.clone().multiply(c), 0.5), atm.sunAir * (SHAFTS ? 1 : 1.6) * d * L.sunIntensity / 7);
      this.air.setRays(RAYS ? atm.rays * d : 0);
      this.air.setLampAir(NIGHT2 ? N.pool : 0, NIGHT2 ? N.haze : 0);
      CITY_GLOW.value = NIGHT2 ? 1 : 0;
      this.air.setHeadlamps(this.headNow.copy(HEAD_LIGHT).multiplyScalar(NIGHT2 ? N.head * t : 0), NIGHT2 ? 0.0003 : 0);
      this.shafts = atm.shafts && t < 0.5;
      this.far?.setShade(this.sun, this.hemi, t);
    }
    this.pickEnv(t);
  }

  /** Tilt-shift band strength: subtle when chasing, stronger in the miniature city view. */
  setFocusStyle(cameraDistance: number) {
    const far = THREE.MathUtils.smoothstep(cameraDistance, 150, 1500);
    // no tilt-shift blur: the whole frame stays sharp; the cloud bank hides the map's edge instead
    this.tilt.focusArea = 2;
    this.tilt.feather = 0.01;
    void far;
    // AO radius follows the scale of what's on screen
    // (the redesign's street views: a tighter radius, so the occlusion sits in the corners: wall to pavement, under a car, under a balcony)
    this.ao.configuration.aoRadius = THREE.MathUtils.clamp(cameraDistance * 0.035, this.next ? 1.5 : 2.5, 22);
    this.ao.configuration.distanceFalloff = THREE.MathUtils.clamp(cameraDistance * 0.012, 1, 8);
  }

  /** (?v=next) where the held city ends, from the camera: the air closes over the last quarter of it */
  setStreamEdge(reach: number) {
    this.streamEdge = reach;
    // (with the far city behind it the held city needs no curtain: the air closes only where the far ground ends)
    if (this.far?.mesh) this.air?.setEdge(20000, 27000); else this.air?.setEdge(reach * 0.72, reach * 0.96);
  }

  private mapSet = false;

  /**
   * (?v=next) the redesign: the far city goes on past the map, the fog bank between. Begun as soon as the map's
   * bounds are known, well before the boot, so its worker and its program build beside the city's; setMapBounds
   * begins it otherwise
   */
  startFar(b: [number, number, number, number]) {
    if (this.far || !this.pano || !this.air) return;
    this.far = new FarCity(this.scene, b, this.sunDir, () => {
      this.skyU.uGroundAir.value = 1;
      this.air!.setFar(atmosphereOf(this.lookName, this.look).high);
      this.far!.setShade(this.sun, this.hemi, this.uniforms.uNight.value as number);
      if (this.streamEdge) this.setStreamEdge(this.streamEdge);
    });
  }

  /** (?v=next) a stand-in for the far city, to ask for its program before its buffers come (null without it) */
  farStandIn() { return this.far && !this.far.mesh ? this.far.standIn() : null; }

  /** (?v=next) draws the sky after everything solid (true), so it is shaded only where it shows; or first, as it was */
  skyLast(on: boolean) { this.sky.renderOrder = on ? 1 : -10; }

  /** Dissolve the world where the mapped area ends (bounds in metres: minX, minZ, maxX, maxZ); `keep`: the named places (x, z) the haze stands off from. */
  setMapBounds(b: [number, number, number, number], keep: readonly (readonly [number, number])[] = []) {
    if (this.edgePass || this.mapSet) return;
    this.mapSet = true;
    // (the warm fog bank that hides where the map ends: ./edgeFog.ts, in the air pass or a pass of its own)
    this.air?.setEdgeFog(b, keep);
    if (this.pano && this.air) { this.startFar(b); return; }
    // (the lite tier, phones and weak cards: the painted ground alone goes on past its map, ./world/farGroundLite.ts,
    // and the scene's own fog takes it with distance: it draws without the air pass, so the mist is not on it)
    if (this.air) { this.farLite = new FarGroundLite(this.scene, b); return; }
    this.edge = new EdgeFadeEffect(this.camera, b, keep);
    this.edge.light(edgeFogColour(this.fogNow, new THREE.Color(this.look.haze).lerp(NIGHT_HAZE, this.uniforms.uNight.value as number), this.uniforms.uNight.value as number), this.sunDir);
    this.edgePass = new EffectPass(this.camera, this.edge);
    // right after ambient occlusion, before tone mapping
    this.composer.addPass(this.edgePass, 2);
    this.timePasses();
    this.resize();
  }

  private placeLights() {
    const dist = this.camera.position.distanceTo(this.focus);
    // the redesign's street views: one fine map over the stretch of street ahead of the camera (about 40 m behind
    // it to 260 m in front), with a short depth range so the bias can be centimetres
    const street = this.next && !this.lite && dist < 160;
    const extent = street ? 150 : THREE.MathUtils.clamp(dist * 0.95, 80, 2600);
    const cam = this.sun.shadow.camera;
    const reach = street ? 420 : 1500;
    if (cam.right !== extent) {
      cam.left = -extent; cam.right = extent; cam.top = extent; cam.bottom = -extent;
      cam.near = 10; cam.far = street ? 900 : 4000;
      cam.updateProjectionMatrix();
    }
    let cx = this.focus.x, cz = this.focus.z;
    if (street) {
      this.camera.getWorldDirection(this.tmp);
      const l = hyp(this.tmp.x, this.tmp.z) || 1;
      cx = this.camera.position.x + (this.tmp.x / l) * 110; cz = this.camera.position.z + (this.tmp.z / l) * 110;
    }
    const texel = (extent * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(cx / texel) * texel;
    const fz = Math.round(cz / texel) * texel;
    // (the map's frame: once it has moved a texel, grown or shrunk by 2%, or the sun has moved, the map is drawn again.
    // Until then the map and the matrix it is read with are both the last drawn ones, so they agree)
    this.shadowFar = this.shadowCache && this.next && !this.lite && dist >= STILL_FROM;
    const sun = `${this.sunDir.x.toFixed(5)},${this.sunDir.y.toFixed(5)},${this.sunDir.z.toFixed(5)}`, at = this.shadowAt;
    if (sun !== at.sun || Math.abs(extent - at.extent) > extent * 0.02 || Math.abs(fx - at.x) >= texel || Math.abs(fz - at.z) >= texel) this.shadowDue = true;
    this.shadowNow = { extent, x: fx, z: fz, sun };
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + this.sunDir.x * reach, this.sunDir.y * reach, fz + this.sunDir.z * reach);
    this.sun.shadow.normalBias = street ? 0.05 : 0.2 + extent / 1000;
    this.sun.shadow.bias = street ? -0.00012 : -0.0003;
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.near = dist * 2.2 + (this.look.hazeNear ?? 400);
      fog.far = dist * 4.5 + (this.look.hazeFar ?? 2600);
    }
    this.sky.position.copy(this.camera.position);
    // (the prisms stand everywhere, inside the real blocks too, which cover them. They are left out only where the
    // roofs are cut away between the camera and the car: with a hole as wide as the held city, a cell that had
    // not arrived yet stood as bare ground)
    const cut = this.uniforms.uCut.value ? Math.min(this.streamEdge * 0.8, hyp(this.camera.position.x - this.uniforms.uFocus.value.x, this.camera.position.z - this.uniforms.uFocus.value.z) + 60) : 0;
    this.far?.setHole(this.camera.position.x, this.camera.position.z, cut);
    // (shafts only where the shadow map is the fine one of the street views: from high up a ray never stays in it)
    this.air?.setShadow(this.shafts && street && SHAFTS ? this.sun : null);
  }

  private tmp = new THREE.Vector3();
  /** (SHADOW_CACHE) the camera stands far enough out for the map to be kept; its frame; whether it is due */
  private shadowFar = false; private shadowDue = true; private shadowAge = 0;
  private shadowAt = { extent: 0, x: 0, z: 0, sun: '' }; private shadowNow = { extent: 0, x: 0, z: 0, sun: '' };
  /** shadow maps drawn (for the measurements) */
  shadowDraws = 0;
  /** (SHADOW_CACHE) the map from high up kept until it must be drawn again; proofs flip it while the app runs */
  shadowCache = SHADOW_CACHE;
  private lampNow = new THREE.Color();
  private headNow = new THREE.Color();
  /** (?v=next) the look lays shafts: the air reads the sun's shadow map in street views */
  private shafts = false;
  private resizePending = false;
  private frameNo = 0;

  private instanced: THREE.InstancedMesh[] = [];
  private instancedAt = -1e9;
  /**
   * Instanced meshes with no copies right now (a car type's unused level of detail, a wheel set, props out of
   * range) still cost a full material setup and an empty draw call in three.js, in the shadow pass too: on a
   * phone that was ~250 of them, every frame. They are hidden while empty (and shown again once they're not).
   */
  private hideEmpty() {
    if (this.frameNo - this.instancedAt > 120) {
      this.instanced = [];
      this.scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) this.instanced.push(o as THREE.InstancedMesh); });
      this.instancedAt = this.frameNo;
    }
    for (const m of this.instanced) {
      if (m.count === 0) { if (m.visible) { m.visible = false; m.userData.emptyHidden = true; } }
      else if (m.userData.emptyHidden) { m.visible = true; m.userData.emptyHidden = false; }
    }
  }

  render(dt: number) {
    if (this.resizePending) { this.resizePending = false; this.resize(); }
    this.stepFade(dt);
    this.hideEmpty();
    this.uniforms.uTime.value += dt;
    this.placeLights();
    // (the far city and the plain reach to 30 km; the rig keeps the far plane where the held city ends, which is
    // what the city's own culling is taken against, so it is moved out here, for the drawing alone)
    if ((this.far?.mesh || this.farLite) && this.camera.far < 40000) { this.camera.far = 40000; this.camera.updateProjectionMatrix(); }
    if (this.pano) {
      // (the next moment of the cumulus: a strip of it, never in a frame that draws a face of the reflection probe)
      const timed = this.stats && this.pano.baking && !this.probeBusy ? this.stats : null, was = timed?.current;
      timed?.mark('sky');
      this.pano.update(dt, !this.probeBusy);
      timed?.mark(was ?? '');
    }
    // phones at reduced quality: the shadow map is redrawn every other frame (it follows the car, half the cost)
    this.frameNo++;
    const sm = this.renderer.shadowMap;
    // (lite at its lowest settings: every third frame)
    const every = this.lite && this.quality <= 1 ? 3 : (this.phone || this.lite) && this.quality <= 2 ? 2 : 1;
    if (every > 1) { sm.autoUpdate = false; if (this.frameNo % every === 0) sm.needsUpdate = true; }
    else if (this.shadowFar) {
      // (from high up: when the frame has moved, and every few frames for what moves)
      sm.autoUpdate = false;
      if (this.shadowDue || ++this.shadowAge >= MOVING_EVERY) sm.needsUpdate = true;
    } else sm.autoUpdate = true;
    if (sm.autoUpdate || sm.needsUpdate) { this.shadowDue = false; this.shadowAge = 0; this.shadowDraws++; this.shadowAt = this.shadowNow; }
    if (this.stats && !this.lite) {
      const t0 = performance.now();
      this.composer.render(dt);
      this.drawMs = performance.now() - t0;
      this.stats.cpu('draw', this.drawMs);
      this.stats.endFrame();
      this.gpu.ms = this.stats.ms;
    } else {
      this.gpu.begin();
      if (this.lite) this.renderer.render(this.scene, this.camera);
      else this.composer.render(dt);
      this.gpu.end();
    }
    const timed = this.gpu.supported && this.gpu.ms > 0;
    if (!this.governed) this.adapt(timed ? this.gpu.ms * 1.15 : dt * 1000, timed);
  }

  /** (src/render/perf/governor.ts) the frame governor sets the drawing buffer's scale: the step-down above is not used */
  governed = false;
  /** the main thread's time in the last frame's drawing (ms) */
  drawMs = 0;
  /** the drawing buffer at `scale` of the full resolution (the governor's; a resize at the start of the next frame) */
  setRenderScale(scale: number) {
    const dpr = Math.max(this.dprFloor, this.dprCap * scale);
    if (dpr !== this.dpr) { this.dpr = dpr; this.resizePending = true; }
  }

  /**
   * Steps quality down when frames run long and back up when there's headroom. With a GPU timer the
   * budget is GPU time; without one (most phones) it is the frame interval measured against the display's
   * own refresh, so a 60 Hz screen running smoothly is never mistaken for a slow one.
   * Effects go first; resolution only once they are all gone, and never below the floor.
   */
  private adapt(ms: number, timed: boolean) {
    if (ms > 80 || document.hidden) return;
    if (!timed && ms > 4) this.refresh = Math.min(this.refresh * 1.0005, ms); // creeps up if the display slows
    this.frameAvg += (ms - this.frameAvg) * 0.05;
    const now = performance.now();
    if (now - this.lastAdapt < 1500) return;
    const slow = timed ? this.frameAvg > 15 : this.frameAvg > this.refresh * 1.3;
    const fast = timed ? this.frameAvg < 9 : this.frameAvg < this.refresh * 1.06;
    // nothing left to give up and still slow (well under 30 fps) for 4 s: switch to the lite tier
    if (!this.lite && slow && this.quality === 0 && this.dpr <= this.dprFloor + 1e-3 && this.frameAvg > 33) {
      if (!this.slowSince) this.slowSince = now;
      else if (now - this.slowSince > 4000) { this.lite = true; this.applyLite(); this.lastAdapt = now; this.slowSince = 0; return; }
    } else this.slowSince = 0;
    if (slow) {
      this.lastAdapt = now;
      if (this.quality > 0) this.setQuality(this.quality - 1);
      else if (this.dpr > this.dprFloor) { this.dpr = Math.max(this.dprFloor, this.dpr - 0.15); this.resizePending = true; this.dprDropped = now; }
    } else if (fast && now - this.lastAdapt > 4000) {
      this.lastAdapt = now;
      // phones: resolution doesn't bounce back up straight after it had to drop (each change re-allocates every
      // render target; frame timing without a GPU timer is noisy)
      const settled = !this.phone || now - this.dprDropped > 30000;
      if (this.dpr < this.dprCap && settled) { this.dpr = Math.min(this.dprCap, this.dpr + 0.1); this.resizePending = true; }
      else if (this.quality < 4 && (!this.phone || this.quality < 3)) this.setQuality(this.quality + 1);
    }
  }

  private setQuality(q: number) {
    this.quality = q;
    this.ao.enabled = q >= 3;
    this.ao.configuration.halfRes = q === 3;
    this.grain.blendMode.opacity.value = q >= 2 ? 0.035 : 0;
    this.bloomAllowed = q >= 1;
    this.setNight(this.uniforms.uNight.value as number);
  }
  private bloomAllowed = true;
  private dprDropped = -1e9;

  get pixelRatio() { return this.dpr; }
  get qualityLevel() { return this.quality; }
  get frameMs() { return this.frameAvg; }
}
