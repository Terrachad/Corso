import * as THREE from 'three';

// What one frame really draws, call by call. A count of the meshes in sight misses what the renderer does with
// them: a blended two-sided material is drawn twice (its back faces, then its front), a mesh with material groups
// once a group, and every caster again in the shadow pass. This counts the calls themselves, by pass and by kind.

export interface DrawRow { pass: string; kind: string; calls: number; tris: number; twice: number }

/**
 * Draws one frame through `frame` and returns its draw calls by pass (the frame statistics' segment: shadow, scene,
 * probe...) and by kind (the nearest `userData.kind` above the object, else its name, its material's name or key).
 * `twice`: calls that drew an object a second time in the same pass (the two-sided blend).
 */
export function drawCensus(renderer: THREE.WebGLRenderer, pass: () => string, frame: () => void): { total: number; rows: DrawRow[] } {
  const real = renderer.renderBufferDirect;
  const by = new Map<string, DrawRow>();
  const seen = new Set<string>();
  let total = 0;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    let kind = '';
    for (let o: THREE.Object3D | null = object; o && !kind; o = o.parent) kind = (o.userData.kind as string | undefined) ?? '';
    if (!kind) kind = (object.name || material.name || material.customProgramCacheKey?.() || material.type).slice(0, 48);
    const im = object as THREE.InstancedMesh;
    if (im.isInstancedMesh) kind += ' (instanced)';
    const p = pass() || '(none)';
    const key = `${p} | ${kind}`;
    const row = by.get(key) ?? { pass: p, kind, calls: 0, tris: 0, twice: 0 };
    const range = geometry.drawRange, all = geometry.index ? geometry.index.count : geometry.attributes.position?.count ?? 0;
    // (a multi-draw, src/render/perf/flatBatches.ts: the ranges it draws this time, not its whole buffer)
    const multi = object as unknown as { isBatchedMesh?: boolean; _multiDrawCounts?: Int32Array; _multiDrawCount?: number };
    let count = group ? group.count : Math.max(0, Math.min(range.count, all - range.start));
    if (multi.isBatchedMesh && multi._multiDrawCounts) { count = 0; for (let k = 0; k < (multi._multiDrawCount ?? 0); k++) count += multi._multiDrawCounts[k]; }
    row.calls++; total++;
    row.tris += (count / 3) * (im.isInstancedMesh ? im.count : 1);
    const id = `${p}/${object.id}/${material.id}/${group ? group.start : -1}`;
    if (seen.has(id)) row.twice++; else seen.add(id);
    by.set(key, row);
    return real.call(this, camera, scene, geometry, material, object, group);
  };
  try { frame(); } finally { renderer.renderBufferDirect = real; }
  const rows = [...by.values()].sort((a, b) => b.calls - a.calls);
  for (const r of rows) r.tris = Math.round(r.tris);
  return { total, rows };
}
