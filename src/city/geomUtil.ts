// Small geometry helpers for the redesign's builders (facade relief, pavements). Plain functions, no state.

export const hex = (h: number): [number, number, number] => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

export const rand = (n: number) => {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export class F32 {
  a = new Float32Array(1 << 14); n = 0;
  private room(k: number) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  p2(x: number, y: number) { this.room(2); const a = this.a; a[this.n++] = x; a[this.n++] = y; }
  p3(x: number, y: number, z: number) { this.room(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  p4(x: number, y: number, z: number, w: number) { this.room(4); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; a[this.n++] = w; }
  out() { return this.a.slice(0, this.n); }
}
export class U8 {
  a = new Uint8Array(1 << 14); n = 0;
  private room(k: number) { if (this.n + k > this.a.length) { const b = new Uint8Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  push3(c: ArrayLike<number>) { this.room(3); this.a[this.n++] = c[0]; this.a[this.n++] = c[1]; this.a[this.n++] = c[2]; }
  p4(x: number, y: number, z: number, w: number) { this.room(4); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; a[this.n++] = w; }
  out() { return this.a.slice(0, this.n); }
}
export class U32 {
  a = new Uint32Array(1 << 14); n = 0;
  private room(k: number) { if (this.n + k > this.a.length) { const b = new Uint32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  p1(x: number) { this.room(1); this.a[this.n++] = x; }
  p3(x: number, y: number, z: number) { this.room(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  quad(a0: number, a1: number, a2: number, a3: number) { this.p3(a0, a1, a2); this.p3(a0, a2, a3); }
  out() { return this.a.slice(0, this.n); }
}

export type Ring = { x: number[]; z: number[] };

export const signedArea = (r: Ring) => {
  let a = 0;
  for (let i = 0, n = r.x.length; i < n; i++) { const j = (i + 1) % n; a += r.x[i] * r.z[j] - r.x[j] * r.z[i]; }
  return a / 2;
};

/** Offset a ring along its outward normals by d (negative = inward). Mitred, clamped. */
export function offsetRing(r: Ring, outwardSign: number, d: number): Ring {
  const n = r.x.length;
  const ox: number[] = [], oz: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const e1x = r.x[i] - r.x[p], e1z = r.z[i] - r.z[p];
    const e2x = r.x[q] - r.x[i], e2z = r.z[q] - r.z[i];
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    const n1x = (outwardSign * e1z) / l1, n1z = (-outwardSign * e1x) / l1;
    const n2x = (outwardSign * e2z) / l2, n2z = (-outwardSign * e2x) / l2;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = Math.max(0.35, mx * n1x + mz * n1z);
    ox.push(r.x[i] + (mx * d) / cos);
    oz.push(r.z[i] + (mz * d) / cos);
  }
  return { x: ox, z: oz };
}

function segsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
  const d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** True if any edges of the rings cross (self-intersection or rings touching each other). */
export function ringsTangle(rings: Ring[]) {
  const E: number[] = [];
  for (const r of rings) for (let i = 0, n = r.x.length; i < n; i++) { const j = (i + 1) % n; E.push(r.x[i], r.z[i], r.x[j], r.z[j]); }
  const m = E.length / 4;
  if (m > 400) return true;
  for (let a = 0; a < m; a++) for (let b = a + 2; b < m; b++) {
    if (segsCross(E[a * 4], E[a * 4 + 1], E[a * 4 + 2], E[a * 4 + 3], E[b * 4], E[b * 4 + 1], E[b * 4 + 2], E[b * 4 + 3])) return true;
  }
  return false;
}

/** Pushes earcut triangles so they face +y. */
export function pushUp(idx: U32, tri: number[], flat: ArrayLike<number>, base: number) {
  for (let k = 0; k < tri.length; k += 3) {
    const t0 = tri[k], t1 = tri[k + 1], t2 = tri[k + 2];
    const e1x = flat[t1 * 2] - flat[t0 * 2], e1z = flat[t1 * 2 + 1] - flat[t0 * 2 + 1];
    const e2x = flat[t2 * 2] - flat[t0 * 2], e2z = flat[t2 * 2 + 1] - flat[t0 * 2 + 1];
    if (e1z * e2x - e1x * e2z > 0) idx.p3(base + t0, base + t1, base + t2);
    else idx.p3(base + t0, base + t2, base + t1);
  }
}
