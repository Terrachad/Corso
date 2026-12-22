import { LOOK, lookTextures } from './look/lookKit';
import * as THREE from 'three';
import type { CityBuild } from '../city/build.worker';
import { TILED } from '../flags';
import { tileRange, tileBoxM, TILE_M } from '../city/mapTiles';
import { Forest, chimney } from './props';
import { tilesFor, runOf } from '../city/tiles';
import { streetMaterial } from './streetMaterial';
import { facadeParts, splitParts } from './perf/facadeParts';
import { type NextKit, facadeInputs, nextFacade, groundDepth, pavements, DetailStream, TILE as NEXT_TILE } from './cityNext';
import { flatSet, photoSet } from './textures';
import { cardTree, leafMaterials } from './cardTrees';
import { CityStream } from './cityStream';

type Uniforms = { uNight: { value: number }; uTime: { value: number }; uFocus: { value: THREE.Vector3 }; uCut: { value: number } };

/**
 * Facade + roof shader on top of MeshStandardMaterial.
 * Walls sample the procedural atlas per bay and storey (ground / typical / top floor rows),
 * fitted to the building's real height; roofs sample tile or gravel textures.
 * Normal detail from the atlas makes frames, shutters and cornices catch the light;
 * the glass mask drives reflections by day and randomly lit rooms at night.
 */
function buildingMaterial(u: Uniforms, atlas: { albedo: THREE.Texture; detail: THREE.Texture }, roofCalm = 0) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = u.uNight;
    s.uniforms.uFocus = u.uFocus;
    s.uniforms.uCut = u.uCut;
    s.uniforms.uAlbedo = { value: atlas.albedo };
    s.uniforms.uDetail = { value: atlas.detail };
    s.uniforms.uRoofCalm = { value: roofCalm };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 facade;\nvarying vec4 vFacade;\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        uniform vec3 uFocus;
        uniform float uCut;
        uniform sampler2D uAlbedo;
        uniform sampler2D uDetail;
        uniform float uRoofCalm;
        varying vec4 vFacade;
        varying vec3 vWorld;
        float bayer4(vec2 p) {
          vec2 q = mod(floor(p), 4.0);
          float i = q.x + q.y * 4.0;
          return mod(i * 7.0 + floor(i / 4.0) * 5.0, 16.0) / 16.0 + 1.0 / 32.0;
        }
        float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float rhash(vec2 p) { return hash12(p); }
        float rnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(rhash(i), rhash(i + vec2(1, 0)), u.x), mix(rhash(i + vec2(0, 1)), rhash(i + vec2(1, 1)), u.x), u.y);
        }
        // samples one atlas cell with derivatives from the unwrapped coordinate (no seams at cell edges)
        vec4 cellSample(sampler2D t, vec2 cellIdx, vec2 local, vec2 unwrapped) {
          vec2 uv = (cellIdx + 0.01 + fract(local) * 0.98) / 4.0;
          return textureGrad(t, uv, dFdx(unwrapped) / 4.0, dFdy(unwrapped) / 4.0);
        }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        // cutaway: dissolve anything standing between the camera and the car
        if (uCut > 0.5) {
          vec3 seg = uFocus - cameraPosition;
          float L = length(seg);
          vec3 dir = seg / L;
          vec3 rel = vWorld - cameraPosition;
          float t = dot(rel, dir);
          if (t > 0.0 && t < L - 5.0) {
            float d = length(rel - dir * t);
            float r = 5.0 + t * 0.06;
            float rim = smoothstep(r, r - 0.35, d);
            if (bayer4(gl_FragCoord.xy) < rim) discard;
          }
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2)); // sRGB palette -> linear
        float kind = vFacade.w;
        float glassMask = 0.0;
        float lit = 0.0;
        vec3 detailN = vec3(0.0, 0.0, 1.0);
        if (kind < 3.5) {
          // ---- wall: which storey are we on?
          float bh = vFacade.z, v = vFacade.y;
          float groundH = kind > 2.5 ? 0.0 : min(4.4, bh * 0.3);
          float floors = max(1.0, floor((bh - groundH) / 3.3 + 0.5));
          float floorH = (bh - groundH) / floors;
          float row, fy, storey;
          if (v < groundH) { row = 0.0; fy = v / groundH; storey = 0.0; }
          else {
            float k = (v - groundH) / floorH;
            storey = floor(k) + 1.0;
            fy = fract(k);
            row = (storey >= floors && floors > 1.0) ? 2.0 : 1.0;
          }
          vec2 local = vec2(vFacade.x, fy);
          vec2 unwrapped = vec2(vFacade.x, v / floorH);
          vec4 alb = cellSample(uAlbedo, vec2(kind, row), local, unwrapped);
          vec4 det = cellSample(uDetail, vec2(kind, row), local, unwrapped);
          vec3 tint = diffuseColor.rgb;
          diffuseColor.rgb = mix(alb.rgb, alb.rgb * tint * 1.08, alb.a);
          // weathering: walls darken a little toward the street
          diffuseColor.rgb *= 0.82 + 0.18 * smoothstep(0.0, 9.0, v);
          detailN = det.xyz * 2.0 - 1.0;
          glassMask = det.a;
          float h = hash12(vec2(floor(vFacade.x), storey) + bh * 13.1 + vWorld.xz * 0.003);
          lit = glassMask * (row < 0.5 ? 0.9 : step(0.55, h) * (0.55 + 0.45 * hash12(vec2(h, storey))));
        } else if (kind < 29.5) {
          // ---- roofs, fully procedural (no texture cells: no seams, every roof different)
          // 10/11 pitched (x along the eave, y up the slope), 21 flat terracotta, 22 gravel, 23 metal (world xz)
          vec2 c = vFacade.xy;
          float bseed = fract(vFacade.z * 7.31 + vFacade.w * 0.13);
          float weather = 0.84 + 0.22 * rnoise(vWorld.xz * 0.11 + bseed * 37.0) + 0.08 * (rnoise(vWorld.xz * 0.9) - 0.5);
          if (kind < 21.5) {
            // coppi: courses up the slope, rounded channels across it, offset every other course
            float row = c.y / 0.36;
            float col = c.x / 0.24 + floor(row) * 0.5;
            vec2 fw = fwidth(vec2(col, row));
            float detail = 1.0 - smoothstep(0.18, 0.55, max(fw.x, fw.y)); // fades before it can shimmer
            float channel = 0.86 + 0.14 * cos(fract(col) * 6.2832);
            float course = 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.14 + fw.y, fract(row)));
            float lift = mix(1.0, channel * course, detail);
            float tileVar = mix(1.0, 0.9 + 0.2 * rhash(floor(vec2(col, row)) + bseed * 91.0), detail);
            diffuseColor.rgb *= lift * tileVar * weather;
            // patches of newer, brighter tiles on some roofs
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.02, 0.92), smoothstep(0.7, 0.85, rnoise(vWorld.xz * 0.25 + bseed * 11.0)) * 0.5);
          } else if (kind < 22.5) {
            diffuseColor.rgb *= weather * (0.95 + 0.08 * (rnoise(vWorld.xz * 2.7) - 0.5));
          } else {
            float seam = fract(vWorld.x / 0.6);
            float fw2 = fwidth(vWorld.x / 0.6);
            diffuseColor.rgb *= weather * (1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.08 + fw2, seam)) * (1.0 - smoothstep(0.2, 0.5, fw2)));
          }
          // sun-bleached roofs: pulls the tile colour toward a dusty clay (0 leaves it as painted)
          if (uRoofCalm > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.14, 0.96, 0.8), uRoofCalm);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (kind < 29.5) {
          // tangent frame: walls have u along cross(up, n), v up; roofs use world-ish axes
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec3 T = cross(upV, normal);
          if (length(T) < 0.1) T = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          T = normalize(T);
          vec3 Bt = normalize(cross(normal, T));
          normal = normalize(T * detailN.x * 0.9 + Bt * detailN.y * 0.9 + normal * detailN.z);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.18, glassMask);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.35, glassMask * (1.0 - uNight));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // (lamp light, held under the tone curve's clip: at 2.4 every lit pane was a white sheet)
        totalEmissiveRadiance += uNight * lit * vec3(1.0, 0.45, 0.13) * 0.65;`);
  };
  m.customProgramCacheKey = () => 'facade-v3';
  return m;
}

/** Ground shader helpers shared by both ground materials: noise, slab joints, the sett fan and river cobbles. */
export const GROUND_COMMON = `#include <common>
        uniform float uTime;
        uniform vec4 uTile;
        varying float vSurf;
        varying vec2 vXZ;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
        }
        // anti-aliased grid lines (slab joints) that fade out before they can shimmer
        float joints(vec2 p, vec2 size) {
          vec2 g = p / size;
          vec2 f = abs(fract(g) - 0.5);
          vec2 w = fwidth(g);
          float lx = smoothstep(0.5 - w.x * 1.5 - 0.01, 0.5 - 0.005, f.x);
          float ly = smoothstep(0.5 - w.y * 1.5 - 0.01, 0.5 - 0.005, f.y);
          return max(lx, ly) * (1.0 - smoothstep(0.08, 0.3, max(w.x, w.y)));
        }
        // porphyry setts in the Milanese fan ("coda di pavone"): overlapping scales of concentric arcs of
        // 10 cm cubes. Returns colour factor; the pattern fades to the mean where it would alias.
        vec3 setts(vec2 p) {
          const float S = 1.4;                     // scale width (m)
          const float H = 0.49;                    // row spacing (m): rows overlap so every point has a scale
          const float R = 0.86;                    // scale radius (m) > corner distance sqrt((S/2)^2 + H^2)
          float row = floor(p.y / H);
          vec2 best = vec2(0.0); float bestRow = row; float br = -1.0;
          for (int dj = 0; dj >= -2; dj--) {
            float j = row + float(dj);
            float off = mod(j, 2.0) * 0.5;
            float i = floor(p.x / S - off + 0.5);
            vec2 c = vec2((i + off) * S, j * H);
            float r = length(p - c);
            if (r < R && br < 0.0) { bestRow = j; best = c; br = r; }
          }
          if (br < 0.0) { float off = mod(row, 2.0) * 0.5; best = vec2((floor(p.x / S - off + 0.5) + off) * S, row * H); br = length(p - best); }
          float ring = br / 0.1;
          vec2 d = p - best;
          float ang = atan(d.x, d.y);
          float cell = ang * max(br, 0.05) / 0.1 + h21(vec2(floor(ring), bestRow)) * 3.0;
          vec2 id = vec2(floor(ring) + bestRow * 31.0, floor(cell) + best.x * 7.0);
          float hv = h21(id), hv2 = h21(id + 17.3);
          // porphyry: greys, rust reds and violet browns
          vec3 tone = hv < 0.4 ? vec3(0.86, 0.85, 0.86)            // grey porphyry
                    : hv < 0.75 ? vec3(1.12, 0.90, 0.82)           // rust red
                    : vec3(0.98, 0.86, 0.98);                      // violet
          tone = mix(tone, vec3(1.0), 0.25 * hv2);
          tone *= 0.84 + 0.3 * h21(id + 3.1);
          float fw = max(fwidth(ring), fwidth(cell));
          float jr = abs(fract(ring) - 0.5), jc = abs(fract(cell) - 0.5);
          float joint = max(smoothstep(0.43 - fw, 0.5, jr), smoothstep(0.43 - fw, 0.5, jc));
          // the edge of each scale (where the next row starts) is a darker seam, as laid
          float seam = smoothstep(R - 0.05, R, br);
          float detail = 1.0 - smoothstep(0.3, 0.7, fw);
          return mix(vec3(0.98, 0.90, 0.86), tone * (1.0 - 0.38 * max(joint, seam)), detail);
        }
        // rounded river cobbles (ciottoli): a jittered cell pattern with dark joints and lit crowns
        vec3 cobbles(vec2 p) {
          vec2 g = p / 0.13, gi = floor(g);
          float f1 = 9.0, f2 = 9.0; vec2 idc = vec2(0.0);
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
            vec2 c = gi + vec2(x, y);
            vec2 o = c + 0.2 + 0.6 * vec2(h21(c), h21(c + 5.7));
            float dd = length(g - o);
            if (dd < f1) { f2 = f1; f1 = dd; idc = c; } else if (dd < f2) f2 = dd;
          }
          float fw = fwidth(g.x) + fwidth(g.y);
          float joint = 1.0 - smoothstep(0.04, 0.16 + fw, f2 - f1);
          float crown = 1.0 - smoothstep(0.0, 0.55, f1);
          vec3 tone = mix(vec3(0.84, 0.82, 0.80), vec3(1.10, 1.04, 0.96), h21(idc)) * (0.9 + 0.2 * crown);
          float detail = 1.0 - smoothstep(0.3, 0.8, fw);
          return mix(vec3(0.96, 0.93, 0.89), tone * (1.0 - 0.5 * joint), detail);
        }`;

/** Flat paint-ordered ground: triangle order is the layer order. Drawn in tiles, each clipped to its rectangle (uTile). */
function groundMaterial(time: { value: number }, tile: { value: THREE.Vector4 }) {
  // flat layers come from several sources with mixed winding; draw both faces
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.uniforms.uTile = tile;
    s.vertexShader = s.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <common>', '#include <common>\nattribute float surf;\nvarying float vSurf;\nvarying vec2 vXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvXZ = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', GROUND_COMMON)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // a ground tile paints only its own rectangle (it carries every triangle that touches it, in order)
        if (vXZ.x < uTile.x || vXZ.y < uTile.y || vXZ.x >= uTile.z || vXZ.y >= uTile.w) discard;
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2)); // sRGB palette -> linear
        float sid = floor(vSurf + 0.5);
        float big = vnoise(vXZ * 0.035), mid = vnoise(vXZ * 0.21), fine = vnoise(vXZ * 3.1);
        if (sid == 1.0) {        // asphalt: grain and large worn patches
          diffuseColor.rgb *= 0.86 + 0.22 * big + 0.1 * (mid - 0.5) + 0.08 * (fine - 0.5);
        } else if (sid == 2.0) { // lawn: mottled, warmer where it's sun-burnt
          diffuseColor.rgb *= 0.82 + 0.3 * big + 0.12 * (mid - 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.04, 0.82), smoothstep(0.62, 0.9, big) * 0.6);
        } else if (sid == 3.0) { // stone pavement: slab joints, a little tone per slab
          vec2 slab = floor(vXZ / vec2(1.2, 0.8));
          diffuseColor.rgb *= 0.95 + 0.08 * h21(slab) - 0.18 * joints(vXZ, vec2(1.2, 0.8));
        } else if (sid == 4.0) { // water: slow ripples
          float r = vnoise(vXZ * 0.45 + vec2(uTime * 0.25, uTime * 0.12)) * vnoise(vXZ * 0.9 - vec2(uTime * 0.18, 0.0));
          diffuseColor.rgb *= 0.9 + 0.35 * r;
        } else if (sid == 5.0) { // gravel paths
          diffuseColor.rgb *= 0.93 + 0.1 * (fine - 0.5) + 0.08 * big;
        } else if (sid == 6.0) { // porphyry setts (and the stone band of tram tracks)
          diffuseColor.rgb *= setts(vXZ) * (0.92 + 0.12 * big);
        } else if (sid == 7.0) { // river cobbles
          diffuseColor.rgb *= cobbles(vXZ) * (0.92 + 0.1 * big);
        } else if (sid == 8.0) { // granite: slabs in squares, strips under the wheels; salt-and-pepper speckle
          vec2 slab = floor(vXZ / vec2(0.9, 0.6));
          float speck = vnoise(vXZ * 23.0) * vnoise(vXZ * 41.0 + 3.0);
          diffuseColor.rgb *= (0.94 + 0.08 * h21(slab) - 0.16 * joints(vXZ, vec2(0.9, 0.6))) * (0.9 + 0.22 * speck);
        }`)
      // the ground is flat: always light it as facing up, whatever the triangle winding (double-sided would flip it)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => 'ground-v5';
  return m;
}

export interface CityMeshes {
  group: THREE.Group;
  buildingMaterial: THREE.Material;
  forest: Forest;
  chimneys: THREE.InstancedMesh;
  /** ?v=next: facade relief streamed around the camera */
  detail?: DetailStream;
  /** ?v=next: the house blocks held in cells around the camera */
  stream?: CityStream;
  /** ?v=next: the leaf-card tree kit (geometry maker and materials), shared with the avenue rows */
  cards?: { make: (species: string, variant: number, lod: number) => THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material };
  /** a piece of the build made after the start (tiles of the map, src/city/mapTiles.ts) laid out as the first was:
   *  its ground, contact shadows, pavements, house blocks, relief cells, trees; its chimneys, for the page's culler */
  addRegion(build: CityBuild): { chimneys: THREE.InstancedMesh; replaced: THREE.InstancedMesh | null; blocks: THREE.Mesh[] };
}

/**
 * (the map in tiles) The ground's clip read from each vertex's tile, not from a rectangle a material: every ground
 * tile, of every piece, is drawn by the one material, and once every tile is in their buffers are joined
 * (src/render/perf/joinTiles.ts), so from above the ground is one draw, as a whole build's is. A vertex shared by two
 * tiles is copied into each, with its tile.
 */
function clipByTile(m: THREE.Material, range: [number, number, number, number]) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.defines = { ...m.defines, CLIP_BY_TILE: '', TILE_SIDE: TILE_M.toFixed(1) };
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.uTileRange = { value: new THREE.Vector4(...range) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 tile;\nuniform vec4 uTileRange;\nflat varying vec4 vRect;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // (a tile at the map's edge reaches out without end: src/city/mapTiles.ts tileBoxM)
        vRect = vec4(tile.x <= uTileRange.x ? -1e9 : tile.x * TILE_SIDE, tile.y <= uTileRange.y ? -1e9 : tile.y * TILE_SIDE,
          tile.x >= uTileRange.z ? 1e9 : (tile.x + 1.0) * TILE_SIDE, tile.y >= uTileRange.w ? 1e9 : (tile.y + 1.0) * TILE_SIDE);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying vec4 vRect;')
      .replace('if (vXZ.x < uTile.x || vXZ.y < uTile.y || vXZ.x >= uTile.z || vXZ.y >= uTile.w) discard;', 'if (vXZ.x < vRect.x || vXZ.y < vRect.y || vXZ.x >= vRect.z || vXZ.y >= vRect.w) discard;');
  };
  m.customProgramCacheKey = () => `${key.call(m)}|clip-by-tile`;
  return m;
}

/** a ground's triangles, `lists`, in a buffer of their own: only the vertices they use, each list's copied once
 *  for it (with its tile, `ij`, where given) */
function compactGround(G: CityBuild['ground'], lists: { list: ArrayLike<number>; ij?: [number, number] }[]) {
  const nv = G.position.length / 3, at = new Int32Array(nv), seen = new Int32Array(nv);
  let n = 0, stamp = 0;
  for (const { list } of lists) { stamp++; for (let k = 0; k < list.length; k++) { const v = list[k]; if (seen[v] !== stamp) { seen[v] = stamp; n++; } } }
  const P = new Float32Array(n * 3), C = new (G.color.constructor as Uint8ArrayConstructor)(n * 3), S = new (G.surf.constructor as Float32ArrayConstructor)(n);
  const A = G.aux ? new (G.aux.constructor as Uint8ArrayConstructor)(n) : null, T = lists.some((l) => l.ij) ? new Int8Array(n * 2) : null;
  const index: (Uint16Array | Uint32Array)[] = [];
  let w = 0;
  seen.fill(0); stamp = 0;
  for (const { list, ij } of lists) {
    stamp++;
    const I = n > 65535 ? new Uint32Array(list.length) : new Uint16Array(list.length);
    for (let k = 0; k < list.length; k++) {
      const v = list[k];
      if (seen[v] !== stamp) {
        seen[v] = stamp; at[v] = w;
        P[w * 3] = G.position[v * 3]; P[w * 3 + 1] = G.position[v * 3 + 1]; P[w * 3 + 2] = G.position[v * 3 + 2];
        C[w * 3] = G.color[v * 3]; C[w * 3 + 1] = G.color[v * 3 + 1]; C[w * 3 + 2] = G.color[v * 3 + 2];
        S[w] = G.surf[v];
        if (A) A[w] = G.aux![v];
        if (T && ij) { T[w * 2] = ij[0]; T[w * 2 + 1] = ij[1]; }
        w++;
      }
      I[k] = at[v];
    }
    index.push(I);
  }
  return { position: new THREE.BufferAttribute(P, 3), color: new THREE.BufferAttribute(C, 3, true), surf: new THREE.BufferAttribute(S, 1), aux: A ? new THREE.BufferAttribute(A, 1) : null, tile: T ? new THREE.BufferAttribute(T, 2) : null, index };
}

/** `next`: the redesigned street surfaces and calmer roofs (?v=next); without it everything is as before. */
export function createCity(build: CityBuild, u: Uniforms, atlas: { albedo: THREE.Texture; detail: THREE.Texture }, next = false, kit?: NextKit): CityMeshes {
  const group = new THREE.Group();
  // (the look work: with the roadway, the setts and the paving all on the packed arrays, no branch that is drawn
  // reads the three older sets, so they are not fetched)
  const packed = LOOK.setts && LOOK.tarmac && LOOK.paving;
  const photos = next && kit ? (packed ? { asphalt: flatSet(), setts: flatSet(), fine: flatSet(), wet: kit.wet }
    : { asphalt: photoSet('worn_asphalt', kit.renderer), setts: photoSet('patterned_cobblestone', kit.renderer), fine: photoSet('asphalt_03', kit.renderer), wet: kit.wet }) : undefined;
  if (next && kit) lookTextures(kit.renderer);
  const groundMat = next ? (time: { value: number }, tile: { value: THREE.Vector4 }) => streetMaterial(time, tile, photos) : groundMaterial;

  // the ground in 800 m tiles, so frustum culling skips what is off screen. Every tile shares the one vertex
  // buffer and carries, in the original paint order, every triangle whose box touches it; the shader clips each
  // tile to its own rectangle, so layering across tile edges is exactly that of the single mesh.
  // (?v=next: 200 m tiles, each entered in the view, so a tile behind the house fronts is not drawn either)
  const view = next ? kit?.view : undefined;
  const TILE = view ? NEXT_TILE : 800;
  const skirtMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const inputs = next && kit ? facadeInputs(kit, build.stationNames) : null;
  const bm = inputs && kit ? nextFacade(kit, inputs) : buildingMaterial(u, atlas, next ? 0.22 : 0);
  // (the house fronts' program in two parts built side by side: src/render/perf/facadeParts.ts)
  const parts = inputs ? facadeParts(bm) : null;
  const cards = next && kit ? { make: cardTree, ...leafMaterials(kit.sunDir, kit.u.uTime) } : undefined;
  const chimMat = new THREE.MeshLambertMaterial({ vertexColors: true }), chimGeo = chimney();
  let detail: DetailStream | undefined, stream: CityStream | undefined, forest: Forest | undefined;
  /** (the map in tiles) the one material every ground tile is drawn with, made with the first piece */
  let tileGround: THREE.Material | null = null;

  /** a build's own meshes (the whole map's, or a piece of it): `first`, the piece the start is made with */
  const region = (build: CityBuild, first: boolean) => {
  const G = build.ground, GP = G.position, GI = G.index;
  const pos = new THREE.BufferAttribute(GP, 3), col = new THREE.BufferAttribute(G.color, 3, true), surf = new THREE.BufferAttribute(G.surf, 1);
  // (?v=next) what the map knows about a vertex beyond its surface: 1 = a footpath through a park
  const aux = photos ? new THREE.BufferAttribute(G.aux ?? new Uint8Array(G.surf.length), 1) : null;
  const tiles = new Map<string, number[]>();
  // the base slab (the first, kilometres-wide triangles, under everything) is one background mesh of its own
  let lead = 0;
  if (first) for (; lead < GI.length; lead += 3) {
    const a = GI[lead] * 3, b = GI[lead + 1] * 3, c = GI[lead + 2] * 3;
    if (Math.max(GP[a], GP[b], GP[c]) - Math.min(GP[a], GP[b], GP[c]) < 2000 && Math.max(GP[a + 2], GP[b + 2], GP[c + 2]) - Math.min(GP[a + 2], GP[b + 2], GP[c + 2]) < 2000) break;
  }
  if (lead) {
    const g = new THREE.BufferGeometry();
    if (TILED) {
      // (the slab's few triangles in a buffer of their own: the piece's ground buffer is let go once its tiles have theirs)
      const c = compactGround(G, [{ list: GI.subarray(0, lead) }]);
      g.setAttribute('position', c.position); g.setAttribute('color', c.color); g.setAttribute('surf', c.surf);
      if (aux && c.aux) g.setAttribute('aux', c.aux);
      g.setIndex(new THREE.BufferAttribute(c.index[0], 1));
    } else {
      g.setAttribute('position', pos); g.setAttribute('color', col); g.setAttribute('surf', surf);
      if (aux) g.setAttribute('aux', aux);
      g.setIndex(new THREE.BufferAttribute(GI.slice(0, lead), 1));
    }
    const slab = new THREE.Mesh(g, groundMat(u.uTime, { value: new THREE.Vector4(-1e9, -1e9, 1e9, 1e9) }));
    slab.receiveShadow = true; slab.renderOrder = -6; slab.frustumCulled = false; slab.matrixAutoUpdate = false;
    slab.userData.groundSlab = true;
    group.add(slab);
  }
  // (split by the worker where it sent the split, src/city/tiles.ts: the same tiles in the same order)
  const preGround = tilesFor(GI, TILE, lead);
  const groundTiles: [number, number, ArrayLike<number>][] = [];
  if (preGround) for (let n = 0; n < preGround.keys.length / 2; n++) groundTiles.push([preGround.keys[n * 2], preGround.keys[n * 2 + 1], runOf(preGround, n)]);
  else for (let t = lead; t < GI.length; t += 3) {
    const a = GI[t] * 3, b = GI[t + 1] * 3, c = GI[t + 2] * 3;
    const x0 = Math.floor(Math.min(GP[a], GP[b], GP[c]) / TILE), x1 = Math.floor(Math.max(GP[a], GP[b], GP[c]) / TILE);
    const z0 = Math.floor(Math.min(GP[a + 2], GP[b + 2], GP[c + 2]) / TILE), z1 = Math.floor(Math.max(GP[a + 2], GP[b + 2], GP[c + 2]) / TILE);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = `${i},${j}`;
      let list = tiles.get(k);
      if (!list) tiles.set(k, (list = []));
      list.push(GI[t], GI[t + 1], GI[t + 2]);
    }
  }
  for (const [k, list] of tiles) { const [i, j] = k.split(',').map(Number); groundTiles.push([i, j, list]); }
  // (the map in tiles, src/city/mapTiles.ts: a tile at the map's edge reaches out without end)
  const range = TILED ? tileRange(build.meta.bounds) : null, far = (v: number) => Math.max(-1e9, Math.min(1e9, v));
  const own = range ? compactGround(G, groundTiles.map(([i, j, list]) => ({ list, ij: [i, j] as [number, number] }))) : null;
  if (range && !tileGround) tileGround = clipByTile(groundMat(u.uTime, { value: new THREE.Vector4(-1e9, -1e9, 1e9, 1e9) }), range);
  groundTiles.forEach(([i, j, list], n) => {
    const g = new THREE.BufferGeometry();
    if (own) {
      g.setAttribute('position', own.position); g.setAttribute('color', own.color); g.setAttribute('surf', own.surf); g.setAttribute('tile', own.tile!);
      if (aux && own.aux) g.setAttribute('aux', own.aux);
      g.setIndex(new THREE.BufferAttribute(own.index[n], 1));
    } else {
      g.setAttribute('position', pos); g.setAttribute('color', col); g.setAttribute('surf', surf);
      if (aux) g.setAttribute('aux', aux);
      g.setIndex(new THREE.BufferAttribute(GP.length / 3 > 65535 ? new Uint32Array(list) : new Uint16Array(list), 1));
    }
    const b = range ? tileBoxM(i, j, range).map(far) : [i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE];
    // bounds of the tile itself (its triangles may reach further, but nothing outside it is drawn); an edge tile's, what
    // it holds
    if (b[2] - b[0] > TILE * 2 || b[3] - b[1] > TILE * 2) g.computeBoundingSphere();
    else g.boundingSphere = new THREE.Sphere(new THREE.Vector3((i + 0.5) * TILE, 0, (j + 0.5) * TILE), TILE * 0.75);
    const rect = new THREE.Vector4(b[0], b[1], b[2], b[3]);
    // one material per tile (same program, its own rectangle); in tiles, one for all, the rectangle a vertex's
    const gm = tileGround ?? groundMat(u.uTime, { value: rect });
    const ground = new THREE.Mesh(g, gm);
    ground.receiveShadow = true;
    ground.renderOrder = -5;
    ground.userData.groundTile = true;
    ground.matrixAutoUpdate = false;
    group.add(ground);
    view?.add(ground, rect.x, rect.y, rect.z, rect.w, 0.3);
  });

  // the decks (src/city/decks.ts): their top in the street's own material, at their heights, written into depth (the
  // ground is paint laid in order and does not), and their edges, undersides, piers and railings; both cast shadows
  if (build.deckTop && build.deckTop.index.length) {
    const T = build.deckTop, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(T.position, 3));
    g.setAttribute('color', new THREE.BufferAttribute(T.color, 3, true));
    g.setAttribute('surf', new THREE.BufferAttribute(T.surf, 1));
    if (aux) g.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array(T.surf.length), 1));
    g.setIndex(new THREE.BufferAttribute(T.index, 1));
    g.computeBoundingSphere();
    const m = groundMat(u.uTime, { value: new THREE.Vector4(-1e9, -1e9, 1e9, 1e9) });
    m.depthWrite = true;
    const top = new THREE.Mesh(g, m);
    top.receiveShadow = true; top.castShadow = true; top.matrixAutoUpdate = false;
    group.add(top);
  }
  if (build.decks && build.decks.index.length) {
    const D = build.decks, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(D.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(D.normal, 3));
    // (its colours are written as sRGB, as seen; a vertex colour is read as linear, so they are converted once here: read
    // as given they came out a pale near-white)
    const lin = Array.from({ length: 256 }, (_, v) => { const c = v / 255; return Math.round(255 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); });
    const col = new Uint8Array(D.color.length);
    for (let i = 0; i < col.length; i++) col[i] = lin[D.color[i]];
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.setIndex(new THREE.BufferAttribute(D.index, 1));
    g.computeBoundingSphere();
    const deck = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide }));
    deck.receiveShadow = true; deck.castShadow = true; deck.matrixAutoUpdate = false;
    group.add(deck);
  }

  // contact shadows: dark falloff where walls meet the pavement. In tiles like the ground (each strip goes to the
  // tile of its centre; soft darkening doesn't depend on draw order), so what is off screen is skipped
  const SP = build.skirt.position, SI = build.skirt.index;
  const spos = new THREE.BufferAttribute(SP, 3), scol = new THREE.BufferAttribute(build.skirt.alpha, 4, true);
  const strips = new Map<string, number[]>();
  const preSkirt = tilesFor(SI, TILE);
  if (!preSkirt) for (let t = 0; t < SI.length; t += 3) {
    const a = SI[t] * 3, b = SI[t + 1] * 3, c = SI[t + 2] * 3;
    const k = `${Math.floor((SP[a] + SP[b] + SP[c]) / 3 / TILE)},${Math.floor((SP[a + 2] + SP[b + 2] + SP[c + 2]) / 3 / TILE)}`;
    let list = strips.get(k);
    if (!list) strips.set(k, (list = []));
    list.push(SI[t], SI[t + 1], SI[t + 2]);
  }
  const skirtTiles: ArrayLike<number>[] = preSkirt ? Array.from({ length: preSkirt.keys.length / 2 }, (_, n) => runOf(preSkirt, n)) : [...strips.values()];
  skirtTiles.forEach((list, n) => {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', spos); sg.setAttribute('color', scol);
    sg.setIndex(new THREE.BufferAttribute(new Uint32Array(list), 1));
    // bounds from its own vertices (the shared buffer would give the whole city's; the worker's split carries them)
    const box = new THREE.Box3(), v = new THREE.Vector3();
    if (preSkirt?.box) { const b = preSkirt.box; box.min.set(b[n * 6], b[n * 6 + 1], b[n * 6 + 2]); box.max.set(b[n * 6 + 3], b[n * 6 + 4], b[n * 6 + 5]); }
    else for (let q = 0; q < list.length; q++) { const i = list[q]; box.expandByPoint(v.set(SP[i * 3], SP[i * 3 + 1], SP[i * 3 + 2])); }
    sg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const skirt = new THREE.Mesh(sg, skirtMat);
    skirt.renderOrder = -4.5;
    skirt.matrixAutoUpdate = false;
    group.add(skirt);
    view?.add(skirt, box.min.x, box.min.z, box.max.x, box.max.z, box.max.y + 0.3);
  });

  if (inputs && kit) {
    if (first) group.add(groundDepth(build.meta.bounds));
    group.add(pavements(build, kit));
    if (!detail) { detail = new DetailStream(kit.worker, build.detailCells ?? [], kit, inputs); group.add(detail.group); }
    else detail.addCells(build.detailCells ?? []);
  }
  const blocks: THREE.Mesh[] = [];
  for (const c of build.buildings) {
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(c.position, 3));
    bg.setAttribute('normal', new THREE.BufferAttribute(c.normal, 3));
    bg.setAttribute('color', new THREE.BufferAttribute(c.color, 3, true));
    bg.setAttribute('facade', new THREE.BufferAttribute(c.facade, 4));
    if (c.fac2) bg.setAttribute('fac2', new THREE.BufferAttribute(c.fac2, 4));
    bg.setIndex(new THREE.BufferAttribute(c.index, 1));
    bg.computeBoundingSphere();
    if (parts) splitParts(bg);
    const mesh = new THREE.Mesh(bg, parts ?? bm);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    blocks.push(mesh);
  }
  if (inputs && kit) { if (stream) stream.add(blocks); else stream = new CityStream(blocks, view); }

  if (forest) forest.add(build.trees, build.streetTrees);
  else { forest = new Forest(build.trees, build.streetTrees, cards); group.add(forest.group); }

  // chimney stacks on the pitched roofs: one mesh for the whole city, a tile built after the start adding its own to it
  const C = chimneyList = chimneyList ? cat(chimneyList, build.chimneys) : build.chimneys;
  const chim = new THREE.InstancedMesh(chimGeo, chimMat, Math.max(1, C.length / 8));
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < C.length / 8; i++) {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -C[i * 8 + 4]);
      p.set(C[i * 8], C[i * 8 + 1], C[i * 8 + 2]);
      sc.set(1, C[i * 8 + 3], 1);
      chim.setMatrixAt(i, m4.compose(p, q, sc));
    }
    chim.count = C.length / 8;
  }
  chim.castShadow = true;
  group.add(chim);
  const was = chimneys;
  if (was) { group.remove(was); was.dispose(); }
  chimneys = chim;
  out.chimneys = chim;
  return { chimneys: chim, replaced: was, blocks };
  };

  let chimneyList: Float32Array | null = null, chimneys: THREE.InstancedMesh | null = null;
  const cat = (a: Float32Array, b: Float32Array) => { const c = new Float32Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };
  const out = { group, buildingMaterial: bm, forest: null as unknown as Forest, chimneys: null as unknown as THREE.InstancedMesh, detail, stream, cards, addRegion: (b: CityBuild) => region(b, false) } as CityMeshes;
  region(build, true);
  Object.assign(out, { forest: forest!, detail, stream });
  group.matrixAutoUpdate = false;
  return out;
}
