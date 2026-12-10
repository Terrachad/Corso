import * as THREE from 'three';

// Levels of detail, looked at: one object photographed from a ladder of distances, each frame cropped round it and
// enlarged to one size (pixel for pixel, no smoothing), so what the app shows at each distance stands side by side
// at the size it is seen. A ladder can also hold the distance and force a level at each rung (`setup`), to set the
// levels against each other at one size. Saved as one sheet, review/<name>.jpg.

export interface SheetContext {
  stage: { camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer };
  rig: { following: boolean; distance: number; polar: number; jumpTo(x: number, z: number): void; frame(d: number, p: number): void; setAzimuth(a: number): void };
  /** draws one held frame (the app's `advance(0)`) */
  draw(): void;
}

export interface Rung {
  /** the camera's distance from the object (m) */
  d: number;
  label: string;
  /** called before the frame (force a level, say); `undo` after it */
  setup?: () => void;
  undo?: () => void;
}

/**
 * `at`: the object (x, y, z); `box`: the width of world round it each cell shows (m); `polar`, `azimuthDeg`: the
 * camera's angle (from straight down; round from +x). Returns what each rung showed: the object's size on screen.
 */
export async function lodSheet(ctx: SheetContext, name: string, at: [number, number, number], rungs: Rung[], box = 10, polar = 1.2, azimuthDeg = 30, cell = 280) {
  const canvas = ctx.stage.renderer.domElement, cam = ctx.stage.camera;
  const sheet = document.createElement('canvas');
  const cols = Math.min(rungs.length, 6), rows = Math.ceil(rungs.length / cols);
  sheet.width = cols * cell; sheet.height = rows * (cell + 22);
  const g = sheet.getContext('2d')!;
  g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height);
  g.imageSmoothingEnabled = false;
  const v = new THREE.Vector3(), out: { label: string; d: number; px: number }[] = [];
  for (let i = 0; i < rungs.length; i++) {
    const r = rungs[i];
    ctx.rig.following = false;
    ctx.rig.jumpTo(at[0], at[2]);
    ctx.rig.distance = r.d; ctx.rig.polar = polar;
    ctx.rig.frame(r.d, polar);
    ctx.rig.setAzimuth((azimuthDeg * Math.PI) / 180);
    r.setup?.();
    // (twice: the first takes the view and sorts the copies, the second draws them)
    ctx.draw(); ctx.draw(); ctx.draw();
    // the crop: `box` metres of world at the object's distance, about its point on the screen
    v.set(at[0], at[1], at[2]).project(cam);
    const W = canvas.width, H = canvas.height;
    const sx = ((v.x + 1) / 2) * W, sy = ((1 - v.y) / 2) * H;
    const dist = cam.position.distanceTo(new THREE.Vector3(...at));
    const perPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / H;
    const side = Math.max(4, box / perPx);
    const x = (i % cols) * cell, y = Math.floor(i / cols) * (cell + 22);
    g.drawImage(canvas, sx - side / 2, sy - side / 2, side, side, x, y, cell, cell);
    g.fillStyle = '#eee'; g.font = '13px sans-serif';
    g.fillText(`${r.label} · ${Math.round(dist)} m · ${Math.round(side)} px`, x + 6, y + cell + 15);
    r.undo?.();
    out.push({ label: r.label, d: Math.round(dist), px: Math.round(side) });
  }
  const blob = await new Promise<Blob | null>((res) => sheet.toBlob(res, 'image/jpeg', 0.92));
  const saved = await fetch(`/__capture/${name.toLowerCase()}.jpg`, { method: 'POST', body: blob });
  return { name, saved: await saved.text(), rungs: out };
}
