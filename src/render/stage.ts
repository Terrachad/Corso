import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, TiltShiftEffect, VignetteEffect, NoiseEffect,
  SMAAEffect, ToneMappingEffect, ToneMappingMode, BloomEffect, BlendFunction, SMAAPreset,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GpuTimer } from './gpuTimer';
import { EdgeFadeEffect } from './edgeFade';
import { GradeEffect, LOOKS, sunVector, type Look } from './looks';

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
  private sunDir = new THREE.Vector3(-0.72, 0.5, -0.36).normalize();
  private look: Look = LOOKS.afternoon;
  private grade = new GradeEffect();
  private skyU = {
    uHorizon: { value: new THREE.Color().setRGB(0.93, 0.87, 0.78, THREE.LinearSRGBColorSpace) }, uZenith: { value: new THREE.Color().setRGB(0.42, 0.58, 0.74, THREE.LinearSRGBColorSpace) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0xffffff) }, uGlow: { value: 0 },
  };
  private composer: EffectComposer;
  private ao: any;
  private tilt: TiltShiftEffect;
  private bloom: BloomEffect;
  private tone: ToneMappingEffect;
  private edge: EdgeFadeEffect | null = null;
  private edgePass: EffectPass | null = null;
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
    this.lite = forced === '1' ? true : forced === '0' ? false : this.phone || weak;
    // phones: their GPUs are a fraction of a desktop's, and every pixel goes through several post passes
    this.dprCap = Math.min(window.devicePixelRatio || 1, this.phone ? 1.6 : 1.5);
    this.dpr = this.phone ? Math.min(this.dprCap, 1.25) : this.lite ? 1 : this.dprCap;
    this.dprFloor = this.phone ? Math.min(1, this.dprCap) : 0.75;

    this.sun.castShadow = true;
    // (?v=next: a low sun stretches every shadow texel along the street, so desktops get a finer map)
    const fine = !this.phone && !this.lite && new URLSearchParams(location.search).get('v') === 'next';
    this.sun.shadow.mapSize.setScalar(this.phone ? 1024 : fine ? 4096 : 2048);
    this.sun.shadow.bias = -0.0003;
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
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xe6dccd, 600, 4000);

    // ---- post-processing chain
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new N8AOPostPass(this.scene, this.camera, 1, 1);
    Object.assign(this.ao.configuration, {
      aoRadius: 5, distanceFalloff: 1.2, intensity: 1.55, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10,
      halfRes: false, depthAwareUpsampling: true, gammaCorrection: false, color: new THREE.Color(0x2b2118),
    });
    this.composer.addPass(this.ao);
    this.tilt = new TiltShiftEffect({ offset: 0.04, focusArea: 0.7, feather: 0.3, kernelSize: 2 });
    this.bloom = new BloomEffect({ intensity: 0, luminanceThreshold: 0.92, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.6 });
    const tone = this.tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
    const vignette = new VignetteEffect({ offset: 0.38, darkness: 0.3 });
    const grain = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SCREEN });
    grain.blendMode.opacity.value = 0.035;
    this.grain = grain;
    this.composer.addPass(new EffectPass(this.camera, this.bloom, tone, this.grade, vignette, grain)); // no tilt-shift: kept sharp
    this.composer.addPass(new EffectPass(this.camera, new SMAAEffect({ preset: this.phone ? SMAAPreset.MEDIUM : SMAAPreset.HIGH })));

    // ?v=next: a slightly wider lens for the low follow view
    if (new URLSearchParams(location.search).get('v') === 'next') this.camera.fov = 42;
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
  }

  /** Lite: tone mapping moves into the materials (no post chain to do it); every material recompiles once. */
  private applyLite() {
    this.renderer.toneMapping = this.lite ? THREE.NeutralToneMapping : THREE.NoToneMapping;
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
    this.reflectSky(this.look.reflect ?? 0);
    this.skyU.uHorizon.value.setRGB(...this.look.horizon, THREE.LinearSRGBColorSpace);
    this.skyU.uZenith.value.setRGB(...this.look.zenith, THREE.LinearSRGBColorSpace);
    this.ao.configuration.color = new THREE.Color(this.look.aoColor);
    this.setNight(this.uniforms.uNight.value as number);
  }
  /**
   * Reflections of the sky (car paint, window glass, polished stone and rails): the sky dome alone is rendered
   * into a small prefiltered environment map, once per look. Off (strength 0) unless the look asks for it.
   */
  private reflectSky(strength: number) {
    this.scene.environment?.dispose();
    this.scene.environment = null;
    if (strength <= 0 || this.lite) return;
    const night = this.uniforms.uNight.value;
    this.uniforms.uNight.value = 0;
    const dome = new THREE.Scene();
    const sky = new THREE.Mesh(this.sky.geometry, this.sky.material);
    sky.frustumCulled = false;
    dome.add(sky);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(dome, 0, 1, 12000).texture;
    pmrem.dispose();
    this.uniforms.uNight.value = night;
    this.scene.environmentIntensity = strength;
  }

  get lookName() { return Object.keys(LOOKS).find((k) => LOOKS[k] === this.look) ?? 'afternoon'; }

  /** 0 = the look's daylight, 1 = night. Moves light, sky, fog and bloom together. */
  setNight(t: number) {
    const L = this.look;
    this.uniforms.uNight.value = t;
    const d = 1 - t;
    this.sun.intensity = L.sunIntensity * d + 0.25 * t;
    this.sun.color.setHex(L.sun).lerp(new THREE.Color(0x8fa4d8), t);
    this.hemi.intensity = L.hemiIntensity * d + 0.22 * t;
    this.hemi.color.setHex(L.sky).lerp(new THREE.Color(0x3b4a70), t);
    this.hemi.groundColor.setHex(L.ground).lerp(new THREE.Color(0x15141a), t);
    (this.scene.fog as THREE.Fog).color.setHex(L.haze).lerp(new THREE.Color(0x0c0e14), t);
    if (this.edge) this.edge.haze = (this.scene.fog as THREE.Fog).color;
    this.bloom.intensity = this.bloomAllowed ? Math.max(t, L.name === 'Ora blu' ? 0.6 : 0, L.glare ?? 0) * 1.4 : 0;
    this.ao.configuration.intensity = L.aoIntensity * d + 1.2 * t;
    this.grade.set(L.grade, t);
    if (this.scene.environment) this.scene.environmentIntensity = (L.reflect ?? 0) * (1 - 0.85 * t);
  }

  /** Tilt-shift band strength: subtle when chasing, stronger in the miniature city view. */
  setFocusStyle(cameraDistance: number) {
    const far = THREE.MathUtils.smoothstep(cameraDistance, 150, 1500);
    // no tilt-shift blur: the whole frame stays sharp; the cloud bank hides the map's edge instead
    this.tilt.focusArea = 2;
    this.tilt.feather = 0.01;
    void far;
    // AO radius follows the scale of what's on screen
    this.ao.configuration.aoRadius = THREE.MathUtils.clamp(cameraDistance * 0.035, 2.5, 22);
    this.ao.configuration.distanceFalloff = THREE.MathUtils.clamp(cameraDistance * 0.012, 1, 8);
  }

  /** Dissolve the world where the mapped area ends (bounds in metres: minX, minZ, maxX, maxZ). */
  setMapBounds(b: [number, number, number, number]) {
    if (this.edgePass) return;
    this.edge = new EdgeFadeEffect(this.camera, b);
    this.edge.setLayers(this.quality >= 2 ? 3 : 1);
    this.edgePass = new EffectPass(this.camera, this.edge);
    // right after ambient occlusion, before tone mapping
    this.composer.addPass(this.edgePass, 2);
    this.resize();
  }

  private placeLights() {
    const dist = this.camera.position.distanceTo(this.focus);
    const extent = THREE.MathUtils.clamp(dist * 0.95, 80, 2600);
    const cam = this.sun.shadow.camera;
    if (cam.right !== extent) {
      cam.left = -extent; cam.right = extent; cam.top = extent; cam.bottom = -extent;
      cam.near = 10; cam.far = 4000;
      cam.updateProjectionMatrix();
    }
    const texel = (extent * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(this.focus.x / texel) * texel;
    const fz = Math.round(this.focus.z / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + this.sunDir.x * 1500, this.sunDir.y * 1500, fz + this.sunDir.z * 1500);
    this.sun.shadow.normalBias = 0.2 + extent / 1000;
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist * 2.2 + (this.look.hazeNear ?? 400);
    fog.far = dist * 4.5 + (this.look.hazeFar ?? 2600);
    this.sky.position.copy(this.camera.position);
  }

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
    this.hideEmpty();
    this.uniforms.uTime.value += dt;
    this.placeLights();
    // phones at reduced quality: the shadow map is redrawn every other frame (it follows the car, half the cost)
    this.frameNo++;
    const sm = this.renderer.shadowMap;
    // (lite at its lowest settings: every third frame)
    const every = this.lite && this.quality <= 1 ? 3 : (this.phone || this.lite) && this.quality <= 2 ? 2 : 1;
    if (every > 1) { sm.autoUpdate = false; if (this.frameNo % every === 0) sm.needsUpdate = true; }
    else sm.autoUpdate = true;
    this.gpu.begin();
    if (this.lite) this.renderer.render(this.scene, this.camera);
    else this.composer.render(dt);
    this.gpu.end();
    const timed = this.gpu.supported && this.gpu.ms > 0;
    this.adapt(timed ? this.gpu.ms * 1.15 : dt * 1000, timed);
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
    this.edge?.setLayers(q >= 2 ? 3 : 1);
    this.bloomAllowed = q >= 1;
    this.setNight(this.uniforms.uNight.value as number);
  }
  private bloomAllowed = true;
  private dprDropped = -1e9;

  get pixelRatio() { return this.dpr; }
  get qualityLevel() { return this.quality; }
  get frameMs() { return this.frameAvg; }
}
