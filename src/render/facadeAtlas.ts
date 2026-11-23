import * as THREE from 'three';

/**
 * Procedural facade atlas, painted once at startup.
 * 4 columns (styles) × 4 rows (ground floor, typical floor, top floor, roof tiles/special).
 * One cell = one bay of one storey. Albedo alpha = "plaster" mask (tinted per building);
 * the detail map carries height-derived normals (rgb) and a window-glass mask (a) for night lighting.
 *
 * Styles: 0 Milanese palazzo, green shutters · 1 palazzo, brown shutters + balconies ·
 *         2 post-war ribbon windows · 3 glass curtain wall
 */
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;
const CELL = 256;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function createFacadeAtlas(renderer: THREE.WebGLRenderer) {
  const W = CELL * ATLAS_COLS, H = CELL * ATLAS_ROWS;
  const albedo = document.createElement('canvas');
  albedo.width = W; albedo.height = H;
  const height = document.createElement('canvas');
  height.width = W; height.height = H;
  const glass = document.createElement('canvas');
  glass.width = W; glass.height = H;
  const a = albedo.getContext('2d')!, h = height.getContext('2d')!, g = glass.getContext('2d')!;
  // plaster everywhere: albedo white (tint applied in shader), height mid-grey, no glass
  a.fillStyle = '#ffffff'; a.fillRect(0, 0, W, H);
  h.fillStyle = '#808080'; h.fillRect(0, 0, W, H);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);

  // cell helpers: (col,row) origin; atlas row 0 is at the bottom in UV space, so flip when painting
  const cell = (col: number, row: number) => ({ x: col * CELL, y: (ATLAS_ROWS - 1 - row) * CELL });
  // paint a rectangle in all three maps. depth: 0..255 height (128 flat); opaque: does not take the plaster tint
  const rect = (x: number, y: number, w: number, hh: number, color: string | null, depth: number | null, isGlass = false) => {
    if (color) { a.fillStyle = color; a.fillRect(x, y, w, hh); }
    if (depth !== null) { h.fillStyle = `rgb(${depth},${depth},${depth})`; h.fillRect(x, y, w, hh); }
    if (isGlass) { g.fillStyle = '#fff'; g.fillRect(x, y, w, hh); }
  };
  const stone = 'rgba(236,228,214,1)';
  const stoneDark = 'rgba(196,186,170,1)';

  // ---- typical floor window with frame, shutters and optional balcony
  const classicWindow = (cx: number, cy: number, shutter: string, balcony: boolean, top: boolean, r: () => number) => {
    const ww = CELL * 0.34, wh = top ? CELL * 0.42 : CELL * 0.58;
    const x = cx + (CELL - ww) / 2, y = cy + CELL * (top ? 0.3 : 0.2);
    // stone surround and sill
    rect(x - 10, y - 12, ww + 20, wh + 22, stone, 150);
    rect(x - 16, y + wh + 6, ww + 32, 10, stoneDark, 165);
    // cornice band at the floor line
    rect(cx, cy + CELL - 10, CELL, 6, stoneDark, 150);
    // glass recess
    rect(x, y, ww, wh, '#2c3237', 70, true);
    // mullion + transom
    rect(x + ww / 2 - 2, y, 4, wh, '#e9e4da', 110);
    rect(x, y + wh * 0.28, ww, 4, '#e9e4da', 110);
    // persiane: louvred shutters, some half-closed
    const closed = r() < 0.35;
    const sw = closed ? ww / 2 : ww * 0.42;
    const louvres = (sx: number) => {
      rect(sx, y, sw, wh, shutter, 150);
      for (let k = 6; k < wh; k += 7) rect(sx + 3, y + k, sw - 6, 2, 'rgba(0,0,0,0.22)', 135);
    };
    if (closed) { louvres(x); louvres(x + ww / 2); }
    else { louvres(x - sw - 12); louvres(x + ww + 12); }
    if (balcony) {
      const by = y + wh - 6;
      rect(x - 22, by, ww + 44, 9, stoneDark, 190);
      rect(x - 22, by - 34, ww + 44, 3, '#2a2724', 185);
      for (let k = x - 20; k < x + ww + 22; k += 9) rect(k, by - 34, 2, 34, '#2a2724', 180);
    }
  };

  const palette = [
    ['#4f6b4a', '#5c7856', '#3f5a40'], // greens
    ['#6b4a35', '#7a5640', '#5a3d2b'], // browns
  ];

  for (let style = 0; style < 2; style++) {
    const r = rng(17 + style * 91);
    const shutter = palette[style][Math.floor(r() * 3)];
    // row 1: typical floor
    {
      const { x, y } = cell(style, 1);
      classicWindow(x, y, shutter, style === 1, false, r);
    }
    // row 2: top floor (attic): smaller windows under the eave cornice
    {
      const { x, y } = cell(style, 2);
      classicWindow(x, y, shutter, false, true, r);
      rect(x, y, CELL, 26, stone, 200);           // eave cornice
      rect(x, y + 26, CELL, 8, stoneDark, 175);
      for (let k = 6; k < CELL; k += 22) rect(x + k, y + 34, 10, 14, stoneDark, 185); // modillions
    }
    // row 0: ground floor: rusticated base with a shopfront arch or doorway
    {
      const { x, y } = cell(style, 0);
      rect(x, y, CELL, CELL, '#cfc4b2', 128);
      for (let k = 18; k < CELL; k += 30) rect(x, y + k, CELL, 3, 'rgba(0,0,0,0.12)', 110); // rustication joints
      const sw = CELL * 0.62, sh = CELL * 0.7;
      const sx = x + (CELL - sw) / 2, sy = y + CELL - sh - 8;
      rect(sx - 8, sy - 8, sw + 16, sh + 8, stoneDark, 150);
      rect(sx, sy, sw, sh, '#1f2427', 60, true);
      rect(sx, sy, sw, 26, style ? '#7a2e24' : '#2e4a3c', 175); // shop sign band
      rect(sx + sw / 2 - 2, sy + 26, 4, sh - 26, '#bdb6a9', 90);
      rect(x, y + CELL - 8, CELL, 8, '#8f877b', 128);
    }
  }

  // style 2: post-war: ribbon windows, flat plaster, no shutters
  {
    const st = 2;
    for (const row of [0, 1, 2]) {
      const { x, y } = cell(st, row);
      if (row === 0) {
        rect(x, y, CELL, CELL, '#d6d2ca', 128);
        rect(x + 10, y + 50, CELL - 20, CELL - 70, '#22282c', 60, true);
        for (let k = x + 10; k < x + CELL; k += 60) rect(k, y + 50, 4, CELL - 70, '#9aa0a3', 100);
      } else {
        rect(x, y + CELL * 0.28, CELL, CELL * 0.44, '#2b3238', 70, true);
        rect(x + CELL / 2 - 3, y + CELL * 0.28, 6, CELL * 0.44, '#8c9397', 110);
        rect(x, y + CELL * 0.72, CELL, 10, '#b9b3a8', 160);
        if (row === 2) rect(x, y, CELL, 18, '#cfc9be', 190);
      }
    }
  }
  // style 3: curtain wall
  {
    const st = 3;
    for (const row of [0, 1, 2]) {
      const { x, y } = cell(st, row);
      rect(x, y, CELL, CELL, '#55666f', 90, true);
      const grad = a.createLinearGradient(x, y, x + CELL, y + CELL);
      grad.addColorStop(0, 'rgba(255,255,255,0.10)');
      grad.addColorStop(1, 'rgba(0,0,0,0.12)');
      a.fillStyle = grad; a.fillRect(x, y, CELL, CELL);
      rect(x, y, 8, CELL, '#a8b0b4', 150);
      rect(x, y + CELL - 8, CELL, 8, '#a8b0b4', 150);
      rect(x + CELL / 2 - 3, y, 6, CELL, '#8e979c', 130);
    }
  }
  // row 3: roof surfaces — col 0 terracotta coppi, col 1 weathered coppi, col 2 gravel, col 3 metal
  {
    // keep every painter inside its own cell so nothing bleeds into the neighbours
    const clip = (col: number, row: number, fn: () => void) => {
      const { x, y } = cell(col, row);
      for (const c of [a, h, g]) { c.save(); c.beginPath(); c.rect(x, y, CELL, CELL); c.clip(); }
      fn();
      for (const c of [a, h, g]) c.restore();
    };
    const tile = (col: number, base: [number, number, number], seed: number) => clip(col, 3, () => {
      const { x, y } = cell(col, 3);
      const r = rng(seed);
      a.fillStyle = `rgb(${base.join(',')})`; a.fillRect(x, y, CELL, CELL);
      const rows = 10, cols = 8;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols + 1; i++) {
          const ox = (j % 2) * (CELL / cols / 2);
          const tx = x + i * (CELL / cols) - ox, ty = y + j * (CELL / rows);
          const v = 0.85 + r() * 0.3;
          a.fillStyle = `rgb(${base.map((c) => Math.min(255, Math.round(c * v))).join(',')})`;
          a.fillRect(tx + 1, ty + 1, CELL / cols - 2, CELL / rows - 2);
          // rounded channel tile: bright crest, dark trough
          h.fillStyle = 'rgb(170,170,170)'; h.fillRect(tx + 4, ty + 1, CELL / cols - 8, CELL / rows - 2);
          h.fillStyle = 'rgb(90,90,90)'; h.fillRect(tx, ty, 3, CELL / rows);
          a.fillStyle = 'rgba(0,0,0,0.18)'; a.fillRect(tx, ty + CELL / rows - 3, CELL / cols, 3);
        }
      }
    });
    tile(0, [176, 98, 70], 5);
    tile(1, [150, 96, 78], 9);
    {
      const { x, y } = cell(2, 3);
      const r = rng(3);
      a.fillStyle = 'rgb(150,146,138)'; a.fillRect(x, y, CELL, CELL);
      for (let k = 0; k < 1800; k++) { const v = 138 + r() * 26; a.fillStyle = `rgb(${v},${v - 3},${v - 8})`; a.fillRect(x + r() * (CELL - 3), y + r() * (CELL - 3), 3, 3); }
      // roof joints / parapet line
      rect(x, y, CELL, 4, '#b4aea3', 170); rect(x, y, 4, CELL, '#b4aea3', 170);
    }
    {
      const { x, y } = cell(3, 3);
      rect(x, y, CELL, CELL, '#8d9295', 128);
      for (let k = 0; k < CELL; k += 32) rect(x + k, y, 4, CELL, '#a9aeb1', 170);
    }
  }
  // plaster tint mask: everything we painted is opaque detail; plaster stays white (alpha 1 = tint)
  // Build alpha: pixels still pure white are plaster.
  const img = a.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const plaster = d[i] === 255 && d[i + 1] === 255 && d[i + 2] === 255;
    d[i + 3] = plaster ? 255 : 0;
    if (plaster) { d[i] = d[i + 1] = d[i + 2] = 255; }
  }
  // the canvas would premultiply transparent pixels to black; ship raw pixels instead
  // canvas rows run top-down; texture rows bottom-up
  const flip = (src: Uint8Array | Uint8ClampedArray) => {
    const out = new Uint8Array(src.length), row = W * 4;
    for (let y = 0; y < H; y++) out.set(src.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    return out;
  };
  const albedoTex = new THREE.DataTexture(flip(d), W, H, THREE.RGBAFormat);
  albedoTex.colorSpace = THREE.SRGBColorSpace;

  // normals from height (Sobel), glass mask in alpha
  const hd = h.getImageData(0, 0, W, H).data;
  const gd = g.getImageData(0, 0, W, H).data;
  const nd = new Uint8Array(W * H * 4);
  const at = (x: number, y: number) => hd[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 3.0;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 3.0;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * W + x) * 4;
      nd[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      nd[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      nd[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      nd[i + 3] = gd[i];
    }
  }
  const detailTex = new THREE.DataTexture(flip(nd), W, H, THREE.RGBAFormat);
  for (const t of [albedoTex, detailTex]) {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
  }
  return { albedo: albedoTex, detail: detailTex };
}
