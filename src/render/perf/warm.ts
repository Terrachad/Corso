import * as THREE from 'three';

// Shader programs made ready behind the loader without holding the page.
//
// A program that is first met in a drawn frame stops the main thread until the browser has compiled and linked it,
// one program after another: on a first visit that was one frame of thirteen seconds. Here every program is asked
// for ahead of the frame that needs it (`renderer.compile`, which does not wait), the browser builds them side by
// side on its own threads (KHR_parallel_shader_compile), and the page goes on parsing models meanwhile. The frame is
// drawn only once every program says it is ready.
//
// A program is found again by its key, and the key carries the state it was asked under: the target drawn into
// (its colour space, tone mapping), the scene's lights, shadows, fog and environment. So each ask is made under
// the state of the pass that will use it. `misses` (the programs a real frame still had to make) is the check.

/** the next task, at once: not a timer, which a hidden page delays by up to a second each */
const queue: (() => void)[] = [];
const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
if (channel) channel.port1.onmessage = () => queue.shift()?.();
export const nextTask = () => new Promise<void>((r) => { if (channel) { queue.push(r); channel.port2.postMessage(0); } else setTimeout(r, 0); });
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** the longest a slice of asking may hold the thread before it yields */
const SLICE_MS = 24;
/** the layer a slice of meshes is put on while its buffers are sent (none of the app's own) */
const LAYER = 30;
/** the side a shadow pass draws a material's faces with (three's PCF shadow maps) */
const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

type Program = { isReady(): boolean; name: string; cacheKey?: string };
type PassLike = { scene?: THREE.Scene | null; camera?: THREE.Camera | null; screen?: THREE.Mesh | null; renderToScreen?: boolean; effects?: unknown[] };

export class ProgramWarmer {
  private tri = new THREE.Mesh(new THREE.BufferGeometry());
  private triScene = new THREE.Scene();
  private triCamera = new THREE.Camera();
  /** programs asked for here, by how many the renderer held after each ask */
  asked = 0;

  constructor(private renderer: THREE.WebGLRenderer, private target: () => THREE.WebGLRenderTarget) {
    // (a triangle that covers the screen, as the full-screen passes draw)
    const g = this.tri.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.tri.frustumCulled = false;
    this.triScene.add(this.tri);
  }

  get count() { return this.renderer.info.programs?.length ?? 0; }

  /** Programs the renderer holds that are still being built. */
  pending(): number {
    let n = 0;
    const now = Math.round(performance.now());
    for (const p of (this.renderer.info.programs ?? []) as unknown as Program[]) {
      // (when each program was first seen and first found built: window.__programTimes, for the load's report)
      let t = this.times.get(p);
      if (!t) this.times.set(p, (t = { name: `${p.name}|${String(p.cacheKey ?? '').split(',').pop()!.slice(0, 48)}`, asked: now, built: -1 }));
      if (t.built < 0 && p.isReady()) t.built = now;
      if (t.built < 0) n++;
    }
    return n;
  }
  /** each program's name, when it was first seen and when first found built (ms since the page began; -1: not yet) */
  private times = new Map<Program, { name: string; asked: number; built: number }>();
  report() { return [...this.times.values()].map((t) => ({ ...t, ms: t.built < 0 ? -1 : t.built - t.asked })).sort((a, b) => b.built - a.built); }

  /**
   * Asks for the programs of everything in `scene`, hidden or not: as the scene pass draws it (into the post
   * chain's buffer, as the reflection probe does too), and every shadow caster as the shadow pass draws it.
   * Yields between slices; does not wait for the programs. Returns how many were new.
   */
  async scene(scene: THREE.Scene, camera: THREE.Camera): Promise<number> {
    const before = this.count;
    const drawn: THREE.Object3D[] = [];
    // (an object already asked for with the material it has now is passed over)
    scene.traverse((o) => {
      if (!((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite)) return;
      const m = (o as THREE.Mesh).material;
      if (this.askedWith.get(o) === m) return;
      this.askedWith.set(o, m);
      drawn.push(o);
    });
    await this.ask(drawn, scene, camera);
    await this.ask(this.casters(drawn), scene, camera);
    this.asked += this.count - before;
    return this.count - before;
  }

  /**
   * Stand-ins for the shadow pass's draws: each caster with the material three's shadow map gives it
   * (`WebGLShadowMap.getDepthMaterial`: its own depth material, or the shared one carrying the caster's side,
   * maps and cut-out). A stand-in inherits everything else from the caster (instancing, its colours, morphs),
   * which is what the program depends on. One stand-in per kind of draw.
   */
  private casters(drawn: THREE.Object3D[]): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const kinds = new Set<string>();
    for (const o of drawn) {
      const mesh = o as THREE.Mesh;
      if (!mesh.castShadow || !mesh.isMesh) continue;
      const im = o as THREE.InstancedMesh;
      const geo = mesh.geometry;
      const shape = `${im.isInstancedMesh ? 1 : 0}${im.isInstancedMesh && im.instanceColor ? 1 : 0}${im.isInstancedMesh && im.morphTexture ? 1 : 0}${(o as THREE.SkinnedMesh).isSkinnedMesh ? 1 : 0}${(o as THREE.BatchedMesh).isBatchedMesh ? 1 : 0}${Object.keys(geo.morphAttributes).join('.')}`;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!m) continue;
        // (three gives the shadow pass's material, its own or the shared one, the caster's side, maps and cut-out
        // at each draw: a variant a combination, the caster's own depth material standing behind its variants)
        const side = m.shadowSide ?? SHADOW_SIDE[m.side];
        const s = m as THREE.MeshStandardMaterial;
        const cut = m.alphaTest > 0, dm = !!s.displacementMap && s.displacementScale !== 0;
        const own = mesh.customDepthMaterial;
        const key = `${own ? own.uuid : 'shared'}|${side}|${s.map ? s.map.channel : -1}|${s.alphaMap ? s.alphaMap.channel : -1}|${cut}|${dm}|${s.wireframe}`;
        let depth = this.depths.get(key);
        if (!depth) {
          const v = own ? Object.create(own) as THREE.Material : new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
          Object.assign(v, {
            side, map: s.map ?? null, alphaMap: s.alphaMap ?? null, alphaTest: m.alphaTest, wireframe: s.wireframe ?? false,
            displacementMap: dm ? s.displacementMap : null, displacementScale: s.displacementScale ?? 1, displacementBias: s.displacementBias ?? 0,
          });
          this.depths.set(key, (depth = v));
        }
        const kind = `${shape}|${key}`;
        if (kinds.has(kind)) continue;
        kinds.add(kind);
        const stand = Object.create(o) as THREE.Mesh;
        stand.material = depth;
        stand.children = [];
        out.push(stand);
      }
    }
    return out;
  }

  /** each object asked for, with the material it was asked for with */
  private askedWith = new WeakMap<THREE.Object3D, unknown>();

  /**
   * Asks for the programs of stand-ins made before the city: a mesh drawn as the city's will be, with a material
   * from the same function. Their programs are found again by their keys when the city's own materials ask.
   */
  async early(meshes: THREE.Mesh[], scene: THREE.Scene, camera: THREE.Camera): Promise<number> {
    const before = this.count;
    await this.ask(meshes, scene, camera);
    await this.ask(this.casters(meshes), scene, camera);
    return this.count - before;
  }

  /** the shadow pass's own depth materials, one per kind (kept: a program is let go with its last material) */
  private depths = new Map<string, THREE.Material>();

  /**
   * `renderer.compile` over a list of objects, a slice at a time: each call gathers the scene's lights once (the
   * program depends on them) and asks for the objects' materials under them, drawn into a render target (every
   * target gives the same program: no tone mapping, linear output).
   */
  private async ask(list: THREE.Object3D[], scene: THREE.Scene, camera: THREE.Camera) {
    let at = 0;
    while (at < list.length) {
      // (the slice ends when its time is up: a new material's program can take tens of milliseconds to ask for)
      const t0 = performance.now();
      const holder = { traverse: (f: (o: THREE.Object3D) => void) => { while (at < list.length) { f(list[at++]); if (performance.now() - t0 > SLICE_MS) break; } }, traverseVisible: () => {} };
      const held = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.target());
      this.renderer.compile(holder as unknown as THREE.Object3D, camera, scene);
      this.renderer.setRenderTarget(held);
      if (at < list.length) await nextTask();
    }
  }

  /**
   * Asks for the programs of the full-screen passes: each pass's own material, and every shader material its
   * effects keep (blur steps, edge and weight passes), found by looking through them. The last pass draws to the
   * screen, the others into a buffer: the key differs.
   */
  async passes(passes: PassLike[]): Promise<number> {
    const before = this.count;
    let t0 = performance.now();
    const seen = new Set<unknown>();
    const ask = (m: THREE.Material, toScreen: boolean) => {
      if (seen.has(m)) return;
      seen.add(m);
      const held = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(toScreen ? null : this.target());
      this.tri.material = m;
      this.renderer.compile(this.triScene, this.triCamera);
      this.renderer.setRenderTarget(held);
    };
    const look = (o: unknown, depth: number, toScreen: boolean) => {
      if (!o || typeof o !== 'object' || seen.has(o)) return;
      if ((o as THREE.Material).isMaterial) { if ((o as THREE.ShaderMaterial).isShaderMaterial) ask(o as THREE.Material, toScreen); return; }
      seen.add(o);
      // (a pass's own screen mesh is met at any depth: an effect keeps its passes two or three levels down)
      if ((o as THREE.Mesh).isMesh) { look((o as THREE.Mesh).material, 0, toScreen); return; }
      if (depth <= 0 || ArrayBuffer.isView(o) || (o as THREE.Object3D).isObject3D || (o as THREE.Texture).isTexture || (o as THREE.WebGLRenderTarget).isWebGLRenderTarget || o instanceof THREE.WebGLRenderer || o instanceof Element) return;
      for (const v of o instanceof Map || o instanceof Set ? o.values() : Object.values(o as object)) look(v, depth - 1, toScreen);
    };
    for (const pass of passes) {
      if (pass.screen?.material) ask(pass.screen.material as THREE.Material, !!pass.renderToScreen);
      // (what a pass keeps inside draws into buffers of its own)
      look(pass, 6, false);
      if (performance.now() - t0 > SLICE_MS) { await nextTask(); t0 = performance.now(); }
    }
    this.tri.material = new THREE.MeshBasicMaterial();
    this.asked += this.count - before;
    return this.count - before;
  }

  /**
   * Sends the scene's buffers to the card a slice of meshes at a time: three sends a mesh's attributes and index the
   * first time it draws it, so each slice is drawn once, with one plain material, into a one-pixel target that
   * nothing shows (the shadow map is left alone). A slice is put on a layer of its own with the lights, which the
   * camera alone sees. The plain material's own programs are made first and waited for: they are small. Queued
   * behind the textures; returns how many meshes were drawn.
   */
  buffers(scene: THREE.Scene): Promise<number> {
    const run = async () => {
      const R = this.renderer;
      const list: THREE.Object3D[] = [];
      // (a mesh whose buffers went up before is passed over; an instanced one is drawn again, its copies change)
      scene.traverse((o) => {
        if (!(((o as THREE.Mesh).isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) && o.visible)) return;
        const g = (o as THREE.Mesh).geometry;
        if (g && this.sentGeo.has(g) && !(o as THREE.InstancedMesh).isInstancedMesh) return;
        if (g) this.sentGeo.add(g);
        list.push(o);
      });
      // (the plain material's programs: one per kind of object, asked for and waited on)
      const kinds = new Map<string, THREE.Object3D>();
      for (const o of list) {
        const im = o as THREE.InstancedMesh;
        const k = `${im.isInstancedMesh ? 1 : 0}${im.isInstancedMesh && im.instanceColor ? 1 : 0}${(o as THREE.Points).isPoints ? 1 : 0}${(o as THREE.Line).isLine ? 1 : 0}${Object.keys((o as THREE.Mesh).geometry?.morphAttributes ?? {}).join('.')}`;
        if (!kinds.has(k)) { const s = Object.create(o) as THREE.Mesh; s.material = this.plain; s.children = []; kinds.set(k, s); }
      }
      // (the lights are on the layer throughout: the programs depend on them, and the main camera still sees them)
      const lights: THREE.Object3D[] = [];
      scene.traverse((o) => { if ((o as THREE.Light).isLight && !o.layers.isEnabled(LAYER)) { lights.push(o); o.layers.enable(LAYER); } });
      await this.ask([...kinds.values()], scene, this.cam);
      const plainReady = () => { for (const p of (R.properties.get(this.plain) as { programs?: Map<string, Program> }).programs?.values() ?? []) if (!p.isReady()) return false; return true; };
      for (let i = 0; i < 2000 && !plainReady(); i++) await pause(4);
      const sm = R.shadowMap;
      let at = 0, per = 4, drawn = 0;
      while (at < list.length) {
        const t0 = performance.now();
        const slice = list.slice(at, at + per);
        at += slice.length;
        const culled = slice.map((o) => o.frustumCulled);
        for (const o of slice) { o.layers.enable(LAYER); o.frustumCulled = false; }
        const held = R.getRenderTarget(), auto = sm.autoUpdate, due = sm.needsUpdate, over = scene.overrideMaterial;
        sm.autoUpdate = false; sm.needsUpdate = false; scene.overrideMaterial = this.plain;
        R.setRenderTarget(this.pixel);
        R.render(scene, this.cam);
        R.setRenderTarget(held);
        sm.autoUpdate = auto; sm.needsUpdate = due; scene.overrideMaterial = over;
        slice.forEach((o, i) => { o.layers.disable(LAYER); o.frustumCulled = culled[i]; });
        drawn += slice.length;
        const ms = performance.now() - t0;
        per = Math.max(1, Math.min(256, Math.round(per * (ms > SLICE_MS / 2 ? 0.5 : 1.5))));
        await nextTask();
      }
      for (const l of lights) l.layers.disable(LAYER);
      return drawn;
    };
    return this.queue(run);
  }
  private plain = new THREE.MeshBasicMaterial();
  /** geometries whose buffers were sent */
  private sentGeo = new WeakSet<THREE.BufferGeometry>();
  private pixel = new THREE.WebGLRenderTarget(1, 1);
  private cam = (() => { const c = new THREE.PerspectiveCamera(); c.layers.set(LAYER); return c; })();

  private uploads: Promise<unknown> = Promise.resolve();
  /** runs `job` after the uploads queued before it; a job that fails is reported and the queue goes on */
  private queue(job: () => Promise<number>): Promise<number> {
    const p = this.uploads.then(job).catch((e) => { console.warn('warming: an upload failed', e); return 0; });
    this.uploads = p;
    return p;
  }
  /** textures already sent */
  private sent = new WeakSet<THREE.Texture>();
  /**
   * Sends every texture the scene's materials hold (their maps and their uniforms) to the graphics card, a few at a
   * time (`renderer.initTexture`), so the first frame does not take them all up in one task. One not yet loaded
   * (no picture) is left for its first frame. Returns how many were sent.
   */
  textures(scene: THREE.Scene): Promise<number> {
    const found = new Set<THREE.Texture>();
    const take = (v: unknown) => {
      const t = v as THREE.Texture;
      if (t && t.isTexture && !(t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture && !(t as THREE.DepthTexture).isDepthTexture && t.version > 0 && !this.sent.has(t)) found.add(t);
    };
    scene.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (!mm) return;
      for (const m of Array.isArray(mm) ? mm : [mm]) {
        for (const v of Object.values(m)) take(v);
        const u = (m as THREE.ShaderMaterial).uniforms;
        if (u) for (const k in u) { const v = u[k]?.value; if (Array.isArray(v)) v.forEach(take); else take(v); }
      }
    });
    const run = async () => {
      let t0 = performance.now(), n = 0;
      for (const t of found) {
        this.renderer.initTexture(t);
        this.sent.add(t);
        n++;
        if (performance.now() - t0 > SLICE_MS) { await nextTask(); t0 = performance.now(); }
      }
      return n;
    };
    return this.queue(run);
  }

  /**
   * Resolves when no program is still being built, or after `limitMs` (a driver that never reports must not hold
   * the loader). Asking is free: the browser answers without waiting for the build.
   */
  async settled(limitMs = 30000, scene?: THREE.Scene, camera?: THREE.Camera): Promise<{ ms: number; left: number; late: number }> {
    // (the main thread is free while the browser builds: the textures go to the card meanwhile)
    await this.uploads;
    const t0 = performance.now();
    let left = this.pending(), late = 0, looked = t0;
    // (what is added to the scene meanwhile, the far city say, is asked for as it comes: a look every quarter second)
    while (left > 0 && performance.now() - t0 < limitMs) {
      await pause(8);
      if (scene && camera && performance.now() - looked > 250) { late += await this.scene(scene, camera); looked = performance.now(); }
      left = this.pending();
    }
    return { ms: Math.round(performance.now() - t0), left, late };
  }
}
