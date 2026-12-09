# Corso: the avenue trees, grown from code.
#
# Stage 1 (this file; numpy only, runs under Blender's bundled Python, no window, no GPU):
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\4.5\python\bin\python.exe" tools/blender/plane_trees.py [tex] [trees] [--only NAME]
#
#   tex    paints the bark and the leaf atlases                 -> public/models/trees-next/*.png
#   trees  grows every variant, builds three levels of detail  -> trees-near.glb, trees-mid.glb, trees-far.glb, trees.json
#
# Stage 2 is plane_trees_render.py (Blender, Cycles on the CPU): it re-imports the glb files written here,
# renders the review frames and bakes the impostors.
#
# A tree is a skeleton grown by space colonisation (Runions et al.) from a hand-set trunk and a low fork of a
# few limbs, inside a crown envelope that is wider toward the road than toward the house fronts. Radii follow
# the pipe model. The wood is swept tubes; the leaves are folded cards carrying sprays of lobed leaves, hung on
# the twigs. Coordinates are the app's: y up, +x the side of the road, z along the street, metres, origin at
# the foot of the stem.
import os, sys, math, json, struct, zlib, time
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models', 'trees-next')

# ----------------------------------------------------------------------------------------------- small tools

def write_png(path, a):
    """a: H x W x C uint8, C = 1, 3 or 4; row 0 is the top row"""
    h, w, c = a.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), a.reshape(h, w * c)], axis=1).tobytes()
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, {1: 0, 3: 2, 4: 6}[c], 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))

def read_png(path):
    """8-bit, unfiltered or filtered, not interlaced"""
    d = open(path, 'rb').read(); i = 8; idat = b''
    while i < len(d):
        n, t = struct.unpack('>I4s', d[i:i + 8]); c = d[i + 8:i + 8 + n]
        if t == b'IHDR': w, h, bd, ct = struct.unpack('>IIBB', c[:10])
        if t == b'IDAT': idat += c
        i += 12 + n
    ch = {0: 1, 2: 3, 4: 2, 6: 4}[ct]
    raw = np.frombuffer(zlib.decompress(idat), np.uint8).reshape(h, 1 + w * ch)
    out = np.zeros((h, w * ch), np.uint8)
    for y in range(h):
        f = raw[y, 0]; line = raw[y, 1:].astype(np.int32); up = out[y - 1].astype(np.int32) if y else np.zeros(w * ch, np.int32)
        if f == 0: rec = line
        elif f == 2: rec = (line + up) & 255
        elif f == 1:
            rec = np.cumsum(line.reshape(w, ch), axis=0).reshape(-1) & 255
        else:
            rec = np.zeros(w * ch, np.int32)
            for x in range(w * ch):
                a = rec[x - ch] if x >= ch else 0; b = up[x]; c2 = up[x - ch] if x >= ch else 0
                if f == 3: pr = (a + b) >> 1
                else:
                    pp = a + b - c2; pa, pb, pc = abs(pp - a), abs(pp - b), abs(pp - c2)
                    pr = a if pa <= pb and pa <= pc else b if pb <= pc else c2
                rec[x] = (line[x] + pr) & 255
        out[y] = rec
    return out.reshape(h, w, ch)

def u8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

def gblur(a, sigma):
    """periodic gaussian blur"""
    if a.ndim == 3:
        return np.stack([gblur(a[..., i], sigma) for i in range(a.shape[2])], -1)
    h, w = a.shape
    fy = np.fft.fftfreq(h)[:, None]; fx = np.fft.rfftfreq(w)[None, :]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * sigma ** 2 * (fx * fx + fy * fy)), s=(h, w)).astype(np.float32)

def band_noise(rng, h, w, size, f_lo, f_hi, beta=1.0, stretch=(1.0, 1.0)):
    """periodic noise, power-law spectrum between f_lo and f_hi cycles per metre; size = (height, width) in metres.
    stretch (sy, sx) > 1 makes features longer along that axis."""
    fy = np.fft.fftfreq(h)[:, None] * h / size[0] * stretch[0]
    fx = np.fft.rfftfreq(w)[None, :] * w / size[1] * stretch[1]
    k = np.sqrt(fx * fx + fy * fy)
    amp = np.where((k >= f_lo) & (k <= f_hi), 1.0 / np.maximum(k, 1e-6) ** beta, 0.0)
    out = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((h, w))) * amp, s=(h, w))
    return (out / (out.std() + 1e-9)).astype(np.float32)

def voronoi(rng, h, w, ny, nx, warp=None):
    """periodic cells: distance to the nearest and second seed (in cell units), cell id, the seeds' jitter"""
    jx = rng.random((ny, nx)).astype(np.float32); jy = rng.random((ny, nx)).astype(np.float32)
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    gx = (gx + 0.5) / w * nx; gy = (gy + 0.5) / h * ny
    if warp is not None:
        gx = gx + warp[0]; gy = gy + warp[1]
    ix = np.floor(gx).astype(np.int32); iy = np.floor(gy).astype(np.int32)
    f1 = np.full((h, w), 1e9, np.float32); f2 = np.full((h, w), 1e9, np.float32); idc = np.zeros((h, w), np.int32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx = ix + dx; cy = iy + dy; mx = cx % nx; my = cy % ny
            d = (cx + jx[my, mx] - gx) ** 2 + (cy + jy[my, mx] - gy) ** 2
            closer = d < f1
            f2 = np.where(closer, f1, np.minimum(f2, d)); idc = np.where(closer, my * nx + mx, idc); f1 = np.where(closer, d, f1)
    return np.sqrt(f1), np.sqrt(f2), idc, (jx, jy)

def normal_from_height(hgt, strength):
    """tangent-space normal map (x right, y up, as OpenGL reads it); row 0 is the top"""
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5 * strength
    dv = (np.roll(hgt, 1, 0) - np.roll(hgt, -1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dv, np.ones_like(hgt)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5

# ----------------------------------------------------------------------------------------------------- bark

BARK_W = 1.6   # metres of bark across the plane texture's width; its height is twice that

def bark_plane(rng, h=2048, w=1024):
    """Plane bark: the old grey outer bark comes away in plates and bares younger layers, each paler than the
    last: grey-brown, grey-green, khaki, cream. Built as plates (cells) grouped into larger patches, each plate
    with a peel depth; the depth is a real step in the height, so the normal map carries the plate edges."""
    size = (2 * BARK_W, BARK_W)
    wx = band_noise(rng, h, w, size, 1.0, 9.0, 1.4) * 0.34
    wy = band_noise(rng, h, w, size, 1.0, 9.0, 1.4) * 0.34
    _, _, idb, _ = voronoi(rng, h, w, 8, 5, (wx * 0.35, wy * 0.35))
    NY, NX = 27, 17
    f1, f2, ids, (jx, jy) = voronoi(rng, h, w, NY, NX, (wx, wy))
    low = band_noise(rng, h, w, size, 0.3, 1.6, 1.0)
    rb = rng.random(8 * 5); rs = rng.random(NY * NX)
    sy = ((np.arange(NY)[:, None] + jy) / NY * h).astype(int) % h
    sx = ((np.arange(NX)[None, :] + jx) / NX * w).astype(int) % w
    score = 0.64 * rb[idb[sy, sx]] + 0.19 * rs.reshape(NY, NX) + 0.17 * (0.5 + 0.25 * low[sy, sx])
    lvl_cell = np.digitize(score, np.quantile(score, [0.22, 0.42, 0.75]))
    lvl_i = lvl_cell.reshape(-1)[ids]
    lvl = lvl_i.astype(np.float32)
    edge = f2 - f1
    old = gblur((lvl_i == 0).astype(np.float32), 1.0)
    # height: one unit per layer, a bevel at each step, the upper plate's rim curled outward
    hs = gblur(-lvl, 1.2); wide = gblur(-lvl, 5.0)
    curl = np.clip(hs - wide, 0, 1)
    fine = band_noise(rng, h, w, size, 25, 260, 1.1)
    fibre = band_noise(rng, h, w, size, 5, 70, 1.3, (3.5, 1.0))
    crack = np.clip(edge / 0.07, 0, 1)
    hgt = hs + 0.55 * curl + old * (0.26 * fibre + 0.10 * fine - 0.32 * (1 - crack)) + (1 - old) * (0.05 * fine + 0.05 * fibre)
    # colour
    pal = np.array([[0.385, 0.360, 0.310], [0.515, 0.510, 0.420], [0.650, 0.630, 0.510], [0.760, 0.735, 0.610]], np.float32)
    col = gblur(pal[lvl_i], 0.8)
    tone = (rng.random(NY * NX).astype(np.float32)[ids] - 0.5)
    drift = band_noise(rng, h, w, size, 0.4, 3.0, 1.0)
    streak = band_noise(rng, h, w, size, 1.5, 40, 1.0, (7.0, 1.0))
    col *= (1 + 0.15 * tone + 0.05 * streak + 0.055 * fine)[..., None]
    col += drift[..., None] * np.array([0.008, 0.012, -0.008], np.float32)
    # the old bark is duller and greener in patches (algae), the fresh layers carry small dark lenticels
    algae = np.clip(band_noise(rng, h, w, size, 0.5, 4.0, 1.0) * 0.5 + 0.2, 0, 1) * old
    col = col * (1 - 0.16 * algae[..., None]) + 0.16 * algae[..., None] * np.array([0.36, 0.385, 0.29], np.float32)
    speck = (band_noise(rng, h, w, size, 40, 140, 0.5) > 2.1) & (lvl_i >= 1)
    col[speck] *= 0.72
    col *= (0.80 + 0.20 * crack * 1.0)[..., None] ** old[..., None]
    cav = np.clip(1 + 0.42 * (hgt - gblur(hgt, 4.0)), 0.5, 1.12)
    shade = 1 - 0.38 * np.clip((wide - hs) * 2.2, 0, 1)
    col *= (cav * shade)[..., None]
    return np.clip(col, 0, 1), normal_from_height(hgt, 3.4)

def bark_rough(rng, h=1024, w=1024):
    """The foot of an old stem, and the bark of the lime: grey, ridged, fissured along the grain."""
    size = (BARK_W, BARK_W)
    r1 = band_noise(rng, h, w, size, 2.5, 26, 1.2, (4.5, 1.0))
    r2 = band_noise(rng, h, w, size, 2.0, 14, 1.0, (1.0, 2.6))
    fine = band_noise(rng, h, w, size, 25, 260, 1.1)
    mid = band_noise(rng, h, w, size, 8, 80, 1.2, (2.0, 1.0))
    fiss = np.exp(-(r1 / 0.30) ** 2)
    cross = np.exp(-(r2 / 0.16) ** 2)
    hgt = -1.5 * fiss - 0.55 * cross * (1 - fiss) + 0.32 * mid + 0.12 * fine
    low = band_noise(rng, h, w, size, 0.6, 3.0, 1.0)
    col = np.array([0.345, 0.325, 0.285], np.float32) * (1 + 0.10 * low + 0.07 * fine + 0.06 * mid)[..., None]
    col += low[..., None] * np.array([0.0, 0.012, -0.008], np.float32)
    depth = np.clip(1.5 * fiss + 0.5 * cross * (1 - fiss), 0, 1.5) / 1.5
    col *= (1 - 0.62 * depth ** 0.8)[..., None]
    cav = np.clip(1 + 0.35 * (hgt - gblur(hgt, 5.0)), 0.55, 1.15)
    col *= cav[..., None]
    return np.clip(col, 0, 1), normal_from_height(hgt, 2.6)

# --------------------------------------------------------------------------------------------------- leaves

# half outlines, blade base at the origin, midrib along +y, blade length 1
PLANE_HALF = [(0, 1.00), (0.07, 0.86), (0.19, 0.78), (0.15, 0.70), (0.17, 0.58), (0.34, 0.72), (0.36, 0.66), (0.60, 0.74),
              (0.50, 0.58), (0.56, 0.50), (0.46, 0.44), (0.40, 0.34), (0.56, 0.34), (0.70, 0.22), (0.52, 0.14), (0.50, 0.04),
              (0.36, 0.02), (0.22, -0.05), (0.08, -0.03), (0, 0.02)]
PLANE_VEINS = [  # (from, to, weight)
    ((0, 0.02), (0, 0.97), 1.0), ((0, 0.02), (0.56, 0.72), 0.9), ((0, 0.02), (0.66, 0.22), 0.8),
    ((0, 0.50), (0.17, 0.76), 0.5), ((0, 0.34), (0.15, 0.60), 0.4), ((0, 0.70), (0.08, 0.86), 0.35),
    ((0.26, 0.345), (0.33, 0.70), 0.5), ((0.33, 0.43), (0.53, 0.50), 0.5), ((0.42, 0.55), (0.49, 0.60), 0.3),
    ((0.30, 0.11), (0.53, 0.33), 0.45), ((0.36, 0.13), (0.49, 0.05), 0.4), ((0.14, 0.05), (0.22, -0.03), 0.3),
]

def lime_half():
    # a heart: oblique-cordate base, drawn-out tip, fine teeth
    pts = []
    for i in range(41):
        t = i / 40 * math.pi
        r = 0.50 * (1 - 0.55 * math.cos(t)) * (1 + 0.10 * math.cos(2 * t)) * (1 + 0.028 * math.cos(46 * t))
        x = r * math.sin(t) * 0.98
        y = 0.50 + (-r * math.cos(t) - 0.28) * 1.0
        pts.append((max(0.0, x), y))
    ys = [p[1] for p in pts]; y0, y1 = min(ys), max(ys)
    out = [(x / (y1 - y0), (y - y0) / (y1 - y0)) for x, y in pts]
    out = out[::-1]      # tip first, as the plane's
    out[0] = (0, 1.0)
    out[-1] = (0, 0.06)   # the notch at the stalk
    return out
LIME_VEINS = [((0, 0.06), (0, 0.97), 1.0)] + [((0, 0.08 + 0.12 * i), (0.36 - 0.045 * i, 0.30 + 0.115 * i), 0.5) for i in range(6)] + [((0, 0.07), (0.34, 0.14), 0.5)]

CAN_W, CAN_H = 520, 406           # the canonical leaf: x in [-0.8, 0.8], y in [-0.15, 1.1]
CAN_X0, CAN_X1, CAN_Y0, CAN_Y1 = -0.8, 0.8, -0.15, 1.10

def seg_dist(px, py, a, b):
    ax, ay = a; bx, by = b
    dx, dy = bx - ax, by - ay
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy + 1e-12), 0, 1)
    return np.hypot(px - ax - dx * t, py - ay - dy * t), t

def canonical_leaf(kind, rng):
    half = PLANE_HALF if kind == 'plane' else lime_half()
    veins = PLANE_VEINS if kind == 'plane' else LIME_VEINS
    xs = 0.90 if kind == 'plane' else 1.0
    poly = [(x * xs, y) for x, y in half] + [(-x * xs, y) for x, y in half[-2:0:-1]]
    S = 2
    yy, xx = np.mgrid[0:CAN_H * S, 0:CAN_W * S].astype(np.float32)
    X = CAN_X0 + (xx + 0.5) / (CAN_W * S) * (CAN_X1 - CAN_X0)
    Y = CAN_Y1 - (yy + 0.5) / (CAN_H * S) * (CAN_Y1 - CAN_Y0)
    inside = np.zeros(X.shape, bool)
    n = len(poly)
    for i in range(n):
        x0, y0 = poly[i]; x1, y1 = poly[(i + 1) % n]
        if y0 == y1: continue
        c = ((y0 > Y) != (y1 > Y)) & (X < (x1 - x0) * (Y - y0) / (y1 - y0) + x0)
        inside ^= c
    m = inside.astype(np.float32)
    # round the sinuses and the teeth a little, keep the points
    mb = gblur(m, 2.2 * S)
    m = np.clip((mb - 0.5) * 6 + 0.5, 0, 1)
    vein = np.zeros_like(m); dmin = np.full(m.shape, 9.0, np.float32)
    for a, b, wgt in veins:
        for sgn in (1, -1):
            if sgn == -1 and a[0] == 0 and b[0] == 0: continue
            d, t = seg_dist(X, Y, (a[0] * xs * sgn, a[1]), (b[0] * xs * sgn, b[1]))
            wd = 0.011 * wgt * (1 - 0.7 * t) + 0.003
            vein = np.maximum(vein, np.clip(1.2 - d / wd, 0, 1) * (0.55 + 0.45 * wgt))
            dmin = np.minimum(dmin, d)
    net = band_noise(rng, CAN_H * S, CAN_W * S, (1.25, 1.6), 14, 60, 0.6)
    vein = np.maximum(vein, np.clip(1 - np.abs(net) / 0.10, 0, 1) * 0.16)
    hgt = 0.55 * np.clip(dmin / 0.07, 0, 1) ** 0.7 + 0.9 * np.abs(X) + 0.03 * net
    def down(a):
        return a.reshape(CAN_H, S, CAN_W, S).mean(axis=(1, 3))
    m, vein, hgt = down(m), down(vein), down(hgt)
    gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5 * (CAN_W / 1.6)
    gy = (np.roll(hgt, 1, 0) - np.roll(hgt, -1, 0)) * 0.5 * (CAN_H / 1.25)
    mott = band_noise(rng, CAN_H, CAN_W, (1.25, 1.6), 1.5, 14, 1.2)
    rim = 1 - np.clip((gblur(m, 5.0) - 0.5) * 2.4, 0, 1)   # 1 at the margin of the blade, 0 inside
    return dict(m=m.astype(np.float32), vein=vein.astype(np.float32), gx=-gx.astype(np.float32) * 0.16, gy=-gy.astype(np.float32) * 0.16,
                mott=mott, rim=(rim * m).astype(np.float32))

def twig(rng, out, start, ang, length, leaf_l, n, depth, width):
    pts = [np.array(start, np.float64)]
    a = ang; bend = rng.normal(0, 0.28)
    steps = 8
    angs = []
    for _ in range(steps):
        a += bend / steps + rng.normal(0, 0.05)
        angs.append(a)
        pts.append(pts[-1] + (length / steps) * np.array([math.sin(a), math.cos(a)]))
    pts = np.array(pts)
    out['stems'].append((pts, width))
    side = rng.choice([-1, 1])
    for i in range(n):
        last = i == n - 1
        t = 1.0 if last else min(0.97, (i + 0.55 + rng.uniform(-0.2, 0.2)) / n)
        f = t * steps; k = min(steps - 1, int(f)); pos = pts[k] + (pts[k + 1] - pts[k]) * (f - k); ta = angs[k]
        if depth > 0 and not last and 0.14 < t < 0.9 and rng.random() < 0.8:
            twig(rng, out, pos, ta + side * rng.uniform(0.55, 1.0), length * rng.uniform(0.34, 0.52) * (1.15 - 0.5 * t), leaf_l,
                 max(4, int(n * 0.7)), depth - 1, width * 0.6)
        else:
            pa = ta + (0.0 if last else side * rng.uniform(0.65, 1.3)) + rng.normal(0, 0.16)
            pl = leaf_l * rng.uniform(0.28, 0.5)
            pe = pos + pl * np.array([math.sin(pa), math.cos(pa)])
            out['petioles'].append((pos, pe))
            la = pa + rng.normal(0, 0.32) - (0 if last else side * 0.22)
            out['leaves'].append(dict(o=pe, ang=la, L=leaf_l * rng.uniform(0.72, 1.15) * (1 - 0.22 * t),
                                      sx=rng.uniform(0.58, 1.0), sy=rng.uniform(0.62, 1.0), tx=rng.choice([-1, 1]), ty=rng.choice([-1, 1])))
        side = -side

def spray(rng, bough):
    """a twig with its leaves, in a unit cell: x in [-0.5, 0.5], y in [0, 1], the cut end at the bottom centre"""
    out = dict(stems=[], petioles=[], leaves=[])
    if bough:
        twig(rng, out, (0, 0.015), rng.uniform(-0.12, 0.12), 0.80, 0.088, 13, 1, 0.0035)
        twig(rng, out, (0, 0.015), rng.uniform(-0.75, -0.42), 0.62, 0.088, 11, 1, 0.003)
        twig(rng, out, (0, 0.015), rng.uniform(0.42, 0.75), 0.62, 0.088, 11, 1, 0.003)
        twig(rng, out, (0, 0.12), rng.uniform(-0.35, -0.1), 0.5, 0.088, 9, 1, 0.0025)
        twig(rng, out, (0, 0.2), rng.uniform(0.1, 0.35), 0.5, 0.088, 9, 1, 0.0025)
    else:
        twig(rng, out, (0, 0.015), rng.uniform(-0.15, 0.15), rng.uniform(0.60, 0.70), 0.21, int(rng.integers(11, 15)), 0, 0.0055)
        s = rng.choice([-1, 1])
        twig(rng, out, (0, 0.06), s * rng.uniform(0.5, 0.8), rng.uniform(0.38, 0.5), 0.20, int(rng.integers(6, 9)), 0, 0.004)
        twig(rng, out, (0, 0.16), -s * rng.uniform(0.5, 0.85), rng.uniform(0.32, 0.45), 0.20, int(rng.integers(5, 8)), 0, 0.004)
    # fit the cell, scaling about the cut end
    ext = [l['o'] + 0.55 * l['L'] * np.array([math.sin(l['ang']), math.cos(l['ang'])]) for l in out['leaves']]
    rad = [0.66 * l['L'] for l in out['leaves']]
    mx = max(abs(e[0]) + r for e, r in zip(ext, rad)); my = max(e[1] + r for e, r in zip(ext, rad))
    lo = min(0.0, min(e[1] - r for e, r in zip(ext, rad)))
    # the spray fills its cell; how many metres the cell then stands for follows from the leaf's true size
    s = min(0.488 / mx, 0.976 / (my - lo))
    lift = 0.012 - lo * s
    out['scale'] = s
    def T(p): return np.array([p[0] * s, p[1] * s + lift])
    out['stems'] = [(np.array([T(p) for p in pts]), wd * s) for pts, wd in out['stems']]
    out['petioles'] = [(T(a), T(b)) for a, b in out['petioles']]
    for l in out['leaves']:
        l['o'] = T(l['o']); l['L'] *= s
    return out

def leaf_tint(rng, kind, warm):
    g = rng.random()
    u = rng.random()
    if kind == 'plane':
        if g < 0.74 - 0.3 * warm: c = np.array([0.185, 0.315, 0.090]) * (1 - u) + np.array([0.290, 0.420, 0.135]) * u
        elif g < 0.92 - 0.1 * warm: c = np.array([0.36, 0.45, 0.14]) * (1 - u) + np.array([0.46, 0.50, 0.16]) * u
        elif g < 0.985: c = np.array([0.60, 0.53, 0.17]) * (1 - u) + np.array([0.66, 0.50, 0.15]) * u
        else: c = np.array([0.44, 0.33, 0.14])
    else:
        if g < 0.86: c = np.array([0.150, 0.300, 0.085]) * (1 - u) + np.array([0.235, 0.390, 0.120]) * u
        else: c = np.array([0.33, 0.44, 0.14]) * (1 - u) + np.array([0.48, 0.50, 0.16]) * u
    return c.astype(np.float32)

def compose_cell(rng, px, kind, can, bough, warm):
    """paint one spray into a px x px cell at twice the size; returns colour, alpha, normal xy, translucency"""
    S = 2; N = px * S
    sp = spray(rng, bough)
    col = np.zeros((N, N, 3), np.float32); alp = np.zeros((N, N), np.float32)
    nxy = np.zeros((N, N, 2), np.float32); trn = np.zeros((N, N), np.float32)
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    X = (xx + 0.5) / N - 0.5; Y = 1 - (yy + 0.5) / N       # cell coordinates, y up
    def stroke(pts, wd, c):
        d = np.full((N, N), 9.0, np.float32)
        lo = pts.min(0) - wd * 3; hi = pts.max(0) + wd * 3
        c0 = max(0, int((lo[0] + 0.5) * N)); c1 = min(N, int((hi[0] + 0.5) * N) + 2)
        r0 = max(0, int((1 - hi[1]) * N)); r1 = min(N, int((1 - lo[1]) * N) + 2)
        if c1 <= c0 or r1 <= r0: return
        sx_, sy_ = X[r0:r1, c0:c1], Y[r0:r1, c0:c1]
        dd = np.full(sx_.shape, 9.0, np.float32)
        for i in range(len(pts) - 1):
            di, _ = seg_dist(sx_, sy_, pts[i], pts[i + 1]); dd = np.minimum(dd, di)
        a = np.clip((wd - dd) * N * 0.7 + 0.5, 0, 1)
        shade = 0.75 + 0.25 * np.clip(dd / wd, 0, 1)
        for ch in range(3):
            col[r0:r1, c0:c1, ch] = col[r0:r1, c0:c1, ch] * (1 - a) + c[ch] * shade * a
        alp[r0:r1, c0:c1] = np.maximum(alp[r0:r1, c0:c1], a)
        trn[r0:r1, c0:c1] *= (1 - a)
    for pts, wd in sp['stems']:
        stroke(pts, wd, (0.27, 0.235, 0.15))
    for a, b in sp['petioles']:
        stroke(np.array([a, b]), 0.0042 if not bough else 0.0026, (0.42, 0.46, 0.21))
    order = rng.permutation(len(sp['leaves']))
    sh_dx, sh_dy = int(0.006 * N) + 1, int(0.008 * N) + 1
    for li in order:
        l = sp['leaves'][li]
        ca, sa = math.cos(l['ang']), math.sin(l['ang'])
        ax = np.array([ca, -sa]); ay = np.array([sa, ca])       # leaf x and y axes in the cell
        L = l['L']; sx, sy = l['sx'], l['sy']
        cs = [l['o'] + ax * (u * L * sx) + ay * (v * L * sy) for u in (CAN_X0, CAN_X1) for v in (CAN_Y0, CAN_Y1)]
        cs = np.array(cs)
        c0 = max(0, int((cs[:, 0].min() + 0.5) * N) - 1); c1 = min(N, int((cs[:, 0].max() + 0.5) * N) + 2)
        r0 = max(0, int((1 - cs[:, 1].max()) * N) - 1); r1 = min(N, int((1 - cs[:, 1].min()) * N) + 2)
        if c1 <= c0 or r1 <= r0: continue
        dx = X[r0:r1, c0:c1] - l['o'][0]; dy = Y[r0:r1, c0:c1] - l['o'][1]
        lx = (dx * ax[0] + dy * ax[1]) / (L * sx); ly = (dx * ay[0] + dy * ay[1]) / (L * sy)
        ix = ((lx - CAN_X0) / (CAN_X1 - CAN_X0) * CAN_W).astype(np.int32)
        iy = ((CAN_Y1 - ly) / (CAN_Y1 - CAN_Y0) * CAN_H).astype(np.int32)
        ok = (ix >= 0) & (ix < CAN_W) & (iy >= 0) & (iy < CAN_H)
        ix = np.clip(ix, 0, CAN_W - 1); iy = np.clip(iy, 0, CAN_H - 1)
        a = can['m'][iy, ix] * ok
        if a.max() <= 0: continue
        vein = can['vein'][iy, ix]; mott = can['mott'][iy, ix]; rim = can['rim'][iy, ix]
        tint = leaf_tint(rng, kind, warm)
        under = rng.random() < 0.2
        if under:
            tint = tint * 0.45 + np.array([0.43, 0.50, 0.29], np.float32) * 0.55
        vcol = tint * 0.5 + np.array([0.55, 0.60, 0.30], np.float32) * 0.5
        # the margin of a tired leaf browns
        edge_brown = rng.random() < 0.22
        tone = 1 + 0.10 * mott + rng.uniform(-0.08, 0.08)
        lc = np.empty(a.shape + (3,), np.float32)
        for ch in range(3):
            base = tint[ch] * tone
            if edge_brown:
                base = base * (1 - 0.6 * rim ** 2) + 0.6 * rim ** 2 * (0.40, 0.30, 0.13)[ch]
            lc[..., ch] = base * (1 - vein * (0.75 if under else 0.55)) + vcol[ch] * vein * (0.75 if under else 0.55)
        # shade toward the stalk, where the leaves above lie over it
        lc *= (0.80 + 0.20 * np.clip(ly * 1.4, 0, 1))[..., None]
        # the shadow this leaf throws on what is already painted under it
        rr0, rr1 = min(N, r0 + sh_dy), min(N, r1 + sh_dy); cc0, cc1 = min(N, c0 + sh_dx), min(N, c1 + sh_dx)
        if rr1 > rr0 and cc1 > cc0:
            sa_ = a[:rr1 - rr0, :cc1 - cc0]
            col[rr0:rr1, cc0:cc1] *= (1 - 0.36 * sa_)[..., None]
        # the leaf's own normal: its tilt, and the relief of the blade
        tx = l['tx'] * math.sqrt(max(0.0, 1 - sx * sx)) * 0.8; ty = l['ty'] * math.sqrt(max(0.0, 1 - sy * sy)) * 0.8
        gx = can['gx'][iy, ix] + tx; gy = can['gy'][iy, ix] + ty
        wx_ = gx * ax[0] + gy * ay[0]; wy_ = gx * ax[1] + gy * ay[1]
        a3 = a[..., None]
        col[r0:r1, c0:c1] = col[r0:r1, c0:c1] * (1 - a3) + lc * a3
        prev = alp[r0:r1, c0:c1]
        trn[r0:r1, c0:c1] = trn[r0:r1, c0:c1] * (1 - a) + a * (1 - 0.5 * vein) * (1 - 0.45 * np.clip(prev, 0, 1))
        nxy[r0:r1, c0:c1, 0] = nxy[r0:r1, c0:c1, 0] * (1 - a) + wx_ * a
        nxy[r0:r1, c0:c1, 1] = nxy[r0:r1, c0:c1, 1] * (1 - a) + wy_ * a
        alp[r0:r1, c0:c1] = np.maximum(prev, a)
    def down(a):
        return a.reshape(px, S, px, S, -1).mean(axis=(1, 3)) if a.ndim == 3 else a.reshape(px, S, px, S).mean(axis=(1, 3))
    # colour was painted unmultiplied; average it weighted by coverage
    cw = down(col * alp[..., None]); aw = down(alp)
    c = cw / np.maximum(aw[..., None], 1e-4)
    return c, aw, down(nxy), down(trn), len(sp['leaves']), sp['scale']

def dilate(rgb, alpha, iters):
    """spread the colour of covered texels into the empty ones, so mip levels and filtering find no dark fringe"""
    m = (alpha > 0.03).astype(np.float32); c = rgb * m[..., None]
    mean = c.reshape(-1, 3).sum(0) / max(1.0, m.sum())
    def box(a):
        return a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)
    for _ in range(iters):
        mb = box(m); cb = np.stack([box(c[..., i]) for i in range(3)], -1)
        new = (m == 0) & (mb > 0)
        if not new.any(): break
        c[new] = cb[new] / mb[new][:, None]; m[new] = 1
    c[m == 0] = mean
    return c

# atlas layout (shared by every species): eight sprays of 512 px over two boughs of 1024 px, in a 2048 square
LEAF_M = dict(plane=0.19, lime=0.10)     # blade length, metres
LEAF_CELL = (0.21, 0.088)                # nominal blade length in a spray cell and in a bough cell, before the fit
def atlas_cells():
    cells = []
    for r in range(2):
        for c in range(4):
            cells.append(dict(x=c * 512, y=r * 512, s=512, bough=False))
    for c in range(2):
        cells.append(dict(x=c * 1024, y=1024, s=1024, bough=True))
    return cells

def leaf_atlas(rng, kind):
    can = canonical_leaf(kind, rng)
    A = np.zeros((2048, 2048, 4), np.float32); B = np.zeros((2048, 2048, 4), np.float32)
    B[..., 0:2] = 0.5; B[..., 2] = 1      # rgb: the leaves' normal; alpha: how much light comes through
    fill = []; metres = []
    for i, cell in enumerate(atlas_cells()):
        warm = 0.0 if cell['bough'] else (0.9 if i == 7 else 0.45 if i == 6 else 0.0)
        c, a, n, t, count, sc = compose_cell(rng, cell['s'], kind, can, cell['bough'], warm)
        metres.append(round(LEAF_M[kind] / (LEAF_CELL[1 if cell['bough'] else 0] * sc), 3))
        c = dilate(c, a, 40)
        y, x, s = cell['y'], cell['x'], cell['s']
        A[y:y + s, x:x + s, :3] = c; A[y:y + s, x:x + s, 3] = a
        n = np.clip(n, -0.85, 0.85)
        nz = np.sqrt(np.clip(1 - (n ** 2).sum(-1), 0.05, 1))
        n3 = np.dstack([n, nz]); n3 /= np.linalg.norm(n3, axis=-1, keepdims=True)
        B[y:y + s, x:x + s, :3] = dilate(n3 * 0.5 + 0.5, a, 40)
        B[y:y + s, x:x + s, 3] = t
        fill.append(round(float((a > 0.5).mean()), 3))
        print('  cell', i, 'leaves', count, 'fill', fill[-1], 'metres', metres[-1], flush=True)
    return A, B, metres

def stage_tex(kinds):
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    if 'bark' in kinds:
        c, n = bark_plane(np.random.default_rng(7))
        write_png(os.path.join(OUT, 'bark-plane.png'), u8(c)); write_png(os.path.join(OUT, 'bark-plane-n.png'), u8(n))
        c, n = bark_rough(np.random.default_rng(8))
        write_png(os.path.join(OUT, 'bark-rough.png'), u8(c)); write_png(os.path.join(OUT, 'bark-rough-n.png'), u8(n))
        print('bark', round(time.time() - t0, 1), 's', flush=True)
    cells_path = os.path.join(OUT, 'leaf-cells.json')
    fills = json.load(open(cells_path)) if os.path.exists(cells_path) else {}
    for kind in ('plane', 'lime'):
        if kind not in kinds: continue
        A, B, fill = leaf_atlas(np.random.default_rng(31 if kind == 'plane' else 47), kind)
        write_png(os.path.join(OUT, 'leaf-%s.png' % kind), u8(A)); write_png(os.path.join(OUT, 'leaf-%s-n.png' % kind), u8(B))
        fills[kind] = fill
        print('leaf', kind, round(time.time() - t0, 1), 's', flush=True)
    json.dump(fills, open(cells_path, 'w'))
    return fills

# ------------------------------------------------------------------------------------------------ the trees

# back / front / side: how far the crown's envelope reaches toward the wall, over the road, along the street (m);
# base: the crown's underside at the stem; lean: how far the stem has moved toward the road at the fork;
# bias: how strongly the limbs turn toward the road.
VARIANTS = [
    dict(name='plane_free_a', species='plane', habit=0, seed=11, H=20.5, fork=3.4, dbh=0.93, back=5.4, front=8.0, side=6.9, base=6.3, lean=0.15, bias=0.10, limbs=4),
    dict(name='plane_free_b', species='plane', habit=0, seed=23, H=19.2, fork=2.8, dbh=0.84, back=5.2, front=8.2, side=6.6, base=6.1, lean=0.25, bias=0.14, limbs=3),
    dict(name='plane_lean_a', species='plane', habit=1, seed=37, H=19.8, fork=3.6, dbh=0.88, back=3.0, front=8.8, side=6.8, base=6.3, lean=0.30, bias=0.40, limbs=4),
    dict(name='plane_lean_b', species='plane', habit=1, seed=41, H=18.6, fork=3.0, dbh=0.80, back=2.8, front=8.6, side=6.5, base=6.1, lean=0.40, bias=0.46, limbs=3),
    dict(name='plane_over_a', species='plane', habit=2, seed=53, H=19.2, fork=3.8, dbh=0.86, back=1.4, front=9.4, side=6.7, base=6.4, lean=0.55, bias=0.70, limbs=3),
    dict(name='plane_over_b', species='plane', habit=2, seed=67, H=18.2, fork=3.2, dbh=0.78, back=1.3, front=9.2, side=6.4, base=6.2, lean=0.65, bias=0.76, limbs=3),
    dict(name='plane_young', species='plane', habit=3, seed=71, H=12.4, fork=3.1, dbh=0.39, back=2.9, front=3.6, side=3.3, base=5.2, lean=0.10, bias=0.08, limbs=3, cards=(1900, 300, 70)),
]
LIMES = [
    dict(name='lime_a', species='lime', habit=4, seed=83, H=14.5, fork=3.4, dbh=0.50, back=3.4, front=4.2, side=3.9, base=5.0, lean=0.10, bias=0.06, limbs=4, cards=(3000, 430, 100)),
    dict(name='lime_b', species='lime', habit=4, seed=97, H=13.2, fork=3.0, dbh=0.44, back=3.2, front=3.9, side=3.6, base=4.8, lean=0.15, bias=0.08, limbs=4, cards=(2700, 400, 90)),
]
CARDS_DEFAULT = (4800, 720, 160)
# recommended switch distances, metres from the camera's ground point: near | mid | far | impostor
LOD_DISTANCES = [45, 130, 320]

class Env:
    """the crown's envelope; e(p) < 1 inside, about 1 at the surface"""
    def __init__(self, V, rng):
        self.V = V
        self.cx = (V['front'] - V['back']) / 2; self.a = (V['front'] + V['back']) / 2; self.b = V['side']
        self.H = V['H']; self.base = V['base']; self.rise = 0.12
        self.round = 0.42 if V['species'] == 'plane' else 0.72
        self.pw = 3.0 if V['species'] == 'plane' else 2.3     # the lime's crown is a taller oval
        d = rng.normal(size=(8, 3)); d[:, 1] = np.abs(d[:, 1]) * 0.8
        self.ld = d / np.linalg.norm(d, axis=1, keepdims=True); self.la = rng.uniform(-1, 1, 8)
        self.centre = np.array([self.cx, self.base + 0.45 * (self.H - self.base), 0.0])
    def parts(self, P):
        rr = np.hypot(P[:, 0], P[:, 2])
        yb = self.base + self.rise * rr
        hh = (P[:, 1] - yb) / np.maximum(self.H - yb, 0.5)
        dx = (P[:, 0] - self.cx) / self.a; dz = P[:, 2] / self.b
        return hh, dx, dz
    def e(self, P):
        hh, dx, dz = self.parts(P)
        q = np.hypot(dx, dz)
        hc = np.clip(hh, 0, 1)
        prof = np.minimum(1.0, 0.5 + hc * 3.2) * np.clip(1 - hc ** self.pw, 0, 1) ** self.round
        d = np.stack([dx, (hh - 0.4) * 1.3, dz], 1); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
        lob = np.zeros(len(P))
        for i in range(len(self.la)):
            lob += self.la[i] * np.exp(-((d - self.ld[i]) ** 2).sum(1) / (2 * 0.42 ** 2))
        prof = prof * (1 + 0.17 * np.clip(lob, -1, 1))
        e = q / np.maximum(prof, 1e-3)
        e[(hh <= 0) | (hh >= 1)] = 9.0
        return e
    def normal(self, P):
        n = (P - self.centre) / np.array([self.a, (self.H - self.base) * 0.5, self.b])
        n[:, 1] += 0.25
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)

def grow(V, rng):
    env = Env(V, rng)
    H = V['H']; big = H > 16
    # attraction points: most of them in the outer shell, where the light is
    N = int(3300 * (env.a * env.b * (H - env.base)) / (7.0 * 7.0 * 14.0)) + 300
    A = np.zeros((0, 3))
    while len(A) < N:
        P = np.stack([rng.uniform(-V['back'] - 1.5, V['front'] + 1.5, 6000), rng.uniform(env.base, H, 6000), rng.uniform(-V['side'] - 1.5, V['side'] + 1.5, 6000)], 1)
        e = env.e(P)
        P = P[(e < 1) & ((e > 0.62) | (rng.random(6000) < 0.24))]
        A = np.concatenate([A, P])
    A = A[:N]
    pos, par, dirs = [], [], []
    def add(p, parent, d):
        pos.append(np.array(p, float)); par.append(parent); dirs.append(np.array(d, float) / (np.linalg.norm(d) + 1e-9)); return len(pos) - 1
    # the stem: a slight sweep, a lean toward the road
    fork = V['fork']; nT = int(math.ceil(fork / 0.42))
    sw = rng.uniform(-0.12, 0.12, 2); ph = rng.uniform(0, 6.28)
    last = -1
    for i in range(nT + 1):
        t = i / nT
        p = (V['lean'] * t ** 1.7 + sw[0] * math.sin(math.pi * t + ph) * t, fork * t - 0.35 * (i == 0), sw[1] * math.sin(math.pi * t * 0.8 + ph) * t)
        last = add(p, last, (0, 1, 0))
    n_trunk = len(pos)
    # the fork: a few limbs rising steeply, then arching out (a vase)
    D = 0.55 if big else 0.42
    nl = V['limbs']; phi0 = rng.uniform(0, 6.28)
    limb_roots = []
    for i in range(nl):
        phi = phi0 + 6.283 * i / nl + rng.uniform(-0.3, 0.3)
        th = rng.uniform(0.42, 0.68)
        d = np.array([math.cos(phi) * math.sin(th) + V['bias'], math.cos(th), math.sin(phi) * math.sin(th)])
        d /= np.linalg.norm(d)
        start = n_trunk - 1 - min(nT - 4, [0, 2, 1, 3, 0][i % 5])
        cur = start
        steps = int(rng.integers(6, 9)) if big else int(rng.integers(4, 6))
        for k in range(steps):
            hd = np.array([d[0], 0, d[2]]); hd /= (np.linalg.norm(hd) + 1e-9)
            d = d + 0.075 * hd - 0.012 * np.array([0, 1, 0]) + rng.normal(0, 0.085, 3) + np.array([V['bias'] * 0.03, 0, 0])
            d /= np.linalg.norm(d)
            cur = add(pos[cur] + d * D, cur, d)
            if k == 0: limb_roots.append(cur)
    # colonisation
    di, dk = (6.0, 0.72) if big else (4.5, 0.6)
    Dg = 0.5 if big else 0.4
    for it in range(260):
        if len(A) == 0 or len(pos) > 6000: break
        Pn = np.array(pos[n_trunk - 1:])
        A32 = A.astype(np.float32); P32 = Pn.astype(np.float32)
        d2 = (A32 ** 2).sum(1)[:, None] + (P32 ** 2).sum(1)[None, :] - 2.0 * (A32 @ P32.T)
        near = d2.argmin(1); dmin = np.sqrt(np.maximum(d2[np.arange(len(A)), near], 0.0))
        keep = dmin > dk
        act = keep & (dmin < di)
        if not act.any():
            A = A[keep]; break
        v = A[act] - Pn[near[act]]
        v /= np.linalg.norm(v, axis=1, keepdims=True)
        acc = np.zeros_like(Pn); np.add.at(acc, near[act], v)
        cnt = np.bincount(near[act], minlength=len(Pn))
        grew = 0
        allP = np.array(pos)
        new_pts = []
        for j in np.nonzero(cnt)[0]:
            gi = j + n_trunk - 1
            if gi < n_trunk: continue        # the stem itself throws no shoots
            d = acc[j] / (np.linalg.norm(acc[j]) + 1e-9) + 0.42 * dirs[gi] + np.array([0, 0.05, 0]) + rng.normal(0, 0.06, 3)
            d /= np.linalg.norm(d)
            p = pos[gi] + d * Dg
            if ((allP - p) ** 2).sum(1).min() < (0.42 * Dg) ** 2: continue
            if new_pts and ((np.array(new_pts) - p) ** 2).sum(1).min() < (0.42 * Dg) ** 2: continue
            add(p, gi, d); new_pts.append(p); grew += 1
        A = A[keep]
        if grew == 0: break
    P = np.array(pos); par = np.array(par)
    n = len(P)
    kids = [[] for _ in range(n)]
    for i in range(1, n): kids[par[i]].append(i)
    # radii: the pipe model, scaled so the stem below the fork has its girth
    s = np.zeros(n)
    for i in range(n - 1, -1, -1):
        s[i] = max(s[i], 1.0) if not kids[i] else s[i]
        if par[i] >= 0: s[par[i]] += s[i]
    r_dbh = V['dbh'] / 2; r_tip = 0.013
    # the exponent that carries the twig's radius up to the stem's girth (between 1.6 and 2.4 for these trees)
    pw = max(2.0, math.log(s[0]) / math.log(r_dbh * 0.93 / r_tip))
    r_tip = r_dbh * 0.93 / s[0] ** (1 / pw)
    r = r_tip * s ** (1 / pw)
    # the stem: its own taper and a flared foot
    for i in range(n_trunk):
        y = max(0.0, P[i, 1])
        r[i] = r_dbh * (1.0 + 0.50 * math.exp(-y / 0.42)) * (1.0 - 0.07 * min(1.0, y / max(fork, 1.3))) * (1.0 + 0.10 * max(0.0, (y - fork + 0.9) / 0.9))
    # main child = the thickest: the chain continues through it
    main = np.full(n, -1)
    for i in range(n):
        if kids[i]: main[i] = max(kids[i], key=lambda c: r[c])
    # smooth the kinks colonisation leaves, the stem and the forks' feet stay
    for _ in range(2):
        Q = P.copy()
        for i in range(n_trunk, n):
            if main[i] >= 0 and par[i] >= n_trunk - 1:
                Q[i] = 0.5 * P[i] + 0.25 * (P[par[i]] + P[main[i]])
        P = Q
    # thin wood sags a little toward its end
    plen = np.zeros(n)
    for i in range(1, n): plen[i] = plen[par[i]] + np.linalg.norm(P[i] - P[par[i]])
    # per-node wind data
    limb = np.full(n, -1); lroot = {lr: k for k, lr in enumerate(limb_roots)}
    for i in range(n):
        if i in lroot: limb[i] = lroot[i]
        elif par[i] >= 0 and limb[par[i]] >= 0: limb[i] = limb[par[i]]
    llen = np.zeros(n); lmax = np.ones(len(limb_roots))
    for i in range(n):
        if limb[i] >= 0:
            llen[i] = plen[i] - plen[par[limb_roots[limb[i]]]]
            lmax[limb[i]] = max(lmax[limb[i]], llen[i])
    w_limb = np.where(limb >= 0, (llen / lmax[np.maximum(limb, 0)]) ** 1.3, 0.0)
    broot = np.zeros(n, int); blen = np.zeros(n)
    for i in range(n):
        if r[i] >= 0.06 or par[i] < 0: broot[i] = i
        else:
            broot[i] = broot[par[i]]; blen[i] = plen[i] - plen[broot[i]]
    w_branch = np.clip(blen / 3.0, 0, 1)
    limb_phase = rng.random(len(limb_roots) + 1)
    return dict(pw=pw, r_tip=r_tip, V=V, env=env, P=P, par=par, kids=kids, main=main, r=r, n_trunk=n_trunk, limb=limb, w_limb=w_limb, w_branch=w_branch,
                limb_phase=limb_phase, broot=broot, attract_left=len(A))

SIDES = [(0.33, 16), (0.20, 12), (0.11, 9), (0.06, 7), (0.035, 5), (0.02, 4), (0.0, 3)]
SIDES_LOD = [{16: 16, 12: 12, 9: 9, 7: 7, 5: 5, 4: 4, 3: 3}, {16: 10, 12: 8, 9: 6, 7: 5, 5: 4, 4: 3, 3: 3}, {16: 6, 12: 5, 9: 4, 7: 3, 5: 3, 4: 3, 3: 3}]
def sides_for(rad, lod):
    for lim, s in SIDES:
        if rad >= lim: return SIDES_LOD[lod][s]
    return 3

class Mesh:
    def __init__(self):
        self.pos, self.nrm, self.uv, self.wind, self.tree, self.idx = [], [], [], [], [], []
        self.count = 0
    def add(self, pos, nrm, uv, wind, tree, idx):
        self.pos.append(pos); self.nrm.append(nrm); self.uv.append(uv); self.wind.append(wind); self.tree.append(tree)
        self.idx.append(np.asarray(idx, np.int64) + self.count); self.count += len(pos)
    def done(self):
        if not self.pos:
            return dict(pos=np.zeros((0, 3), np.float32), nrm=np.zeros((0, 3), np.float32), uv=np.zeros((0, 2), np.float32),
                        wind=np.zeros((0, 4), np.float32), tree=np.zeros((0, 4), np.float32), idx=np.zeros((0,), np.uint32))
        return dict(pos=np.concatenate(self.pos).astype(np.float32), nrm=np.concatenate(self.nrm).astype(np.float32),
                    uv=np.concatenate(self.uv).astype(np.float32), wind=np.concatenate(self.wind).astype(np.float32),
                    tree=np.concatenate(self.tree).astype(np.float32), idx=np.concatenate(self.idx).astype(np.uint32))

def build_wood(T, lod, rng):
    V = T['V']; P = T['P']; r = T['r']; par = T['par']; main = T['main']; kids = T['kids']; env = T['env']
    rmin = [0.0, 0.034, 0.085][lod]            # chains thinner than this at their foot are left to the leaf cards
    rcut = [0.0, 0.024, 0.050][lod]
    segf = [1.0, 1.8, 3.2][lod]
    H = V['H']
    M = Mesh()
    nl = int(rng.integers(4, 7)); fph = rng.uniform(0, 6.28, 3)
    starts = [0] + [c for i in range(len(P)) for c in kids[i] if c != main[i]]
    ao_node = np.clip(0.45 + 0.55 * np.clip((env.e(P) - 0.3) / 0.6, 0, 1), 0, 1)
    ao_node[P[:, 1] < V['base']] = 1.0
    for s0 in starts:
        chain = [s0]
        while main[chain[-1]] >= 0: chain.append(main[chain[-1]])
        if r[s0] < rmin: continue
        is_trunk = s0 == 0
        ids = chain if is_trunk else [par[s0]] + chain
        pts = P[ids].copy(); rad = r[ids].copy()
        if not is_trunk:
            rad[0] = rad[1] * 1.12                       # a collar where it leaves its parent
        # truncate thin ends at lower detail
        if rcut > 0:
            m = len(rad)
            for k in range(1, len(rad)):
                if rad[k] < rcut: m = k + 1; break
            pts, rad, ids = pts[:m], rad[:m], ids[:m]
        if len(pts) < 2: continue
        # resample
        keep = [0]; acc = 0.0
        for k in range(1, len(pts)):
            acc += np.linalg.norm(pts[k] - pts[k - 1])
            if acc >= max(0.24, 2.3 * rad[k]) * segf or k == len(pts) - 1:
                keep.append(k); acc = 0.0
        pts, rad = pts[keep], rad[keep]; nid = [ids[k] for k in keep]
        m = len(pts)
        tan = np.zeros_like(pts)
        tan[1:-1] = pts[2:] - pts[:-2]; tan[0] = pts[1] - pts[0]; tan[-1] = pts[-1] - pts[-2]
        tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-9)
        ref = np.cross(tan[0], [0.0, 0.0, 1.0])
        if np.linalg.norm(ref) < 0.2: ref = np.cross(tan[0], [1.0, 0.0, 0.0])
        n1 = ref / np.linalg.norm(ref)
        wraps = max(1, int(round(2 * math.pi * rad[0] / BARK_W)))
        u0 = rng.random(); v = rng.random() * 3
        cur_s = sides_for(rad[0], lod)
        prev_base = None
        vbuf_pos, vbuf_n, vbuf_uv, vbuf_w, vbuf_t, ibuf = [], [], [], [], [], []
        vcount = 0
        def ring(k, sides, vv):
            nonlocal vcount
            t = tan[k]
            a1 = n1; a2 = np.cross(t, a1)
            th = np.arange(sides + 1) / sides * 2 * math.pi
            rr = np.full(sides + 1, rad[k])
            y = pts[k][1]
            if is_trunk:
                rr = rr * (1 + 0.15 * math.exp(-max(0, y) / 0.5) * np.cos(nl * th + fph[0]) + 0.05 * math.exp(-max(0, y) / 0.3) * np.cos((2 * nl + 1) * th + fph[1]))
            if rad[k] > 0.09:
                sl = pts[k][1] * 1.3 + pts[k][0] * 0.9
                rr = rr * (1 + 0.06 * np.sin(2 * th + 0.9 * sl + fph[2]) + 0.04 * np.sin(3 * th - 1.3 * sl + 1.0) + 0.03 * np.sin(5 * th + 2.1 * sl + fph[1]) + 0.035 * math.sin(2.3 * sl + fph[0]))
            dirs = np.cos(th)[:, None] * a1[None, :] + np.sin(th)[:, None] * a2[None, :]
            pos = pts[k][None, :] + dirs * rr[:, None]
            uv = np.stack([u0 + wraps * np.arange(sides + 1) / sides, np.full(sides + 1, vv)], 1)
            ni = nid[k]
            lb = T['limb'][ni]
            wind = np.tile([min(1.0, max(0.0, y) / H) ** 1.5, T['w_limb'][ni], T['limb_phase'][lb + 1], 0.0], (sides + 1, 1))
            thin = 1 - min(1.0, max(0.0, (rad[k] - 0.02) / 0.10))
            tree = np.tile([T['w_branch'][ni], (T['broot'][ni] * 0.618) % 1.0, ao_node[ni], thin], (sides + 1, 1))
            vbuf_pos.append(pos); vbuf_n.append(dirs); vbuf_uv.append(uv); vbuf_w.append(wind); vbuf_t.append(tree)
            base = vcount; vcount += sides + 1
            return base
        for k in range(m):
            if k > 0:
                ds = np.linalg.norm(pts[k] - pts[k - 1])
                circ = max(2 * math.pi * 0.5 * (rad[k] + rad[k - 1]), 0.30)
                v += ds * wraps / (2 * circ)
                # parallel transport
                n1 = n1 - tan[k] * np.dot(n1, tan[k]); n1 /= np.linalg.norm(n1)
            want = sides_for(rad[k], lod)
            b = ring(k, cur_s, v)
            if prev_base is not None:
                for j in range(cur_s):
                    a0, a1_ = prev_base + j, prev_base + j + 1; b0, b1 = b + j, b + j + 1
                    ibuf += [a0, a1_, b1, a0, b1, b0]
            prev_base = b
            if want < cur_s and k < m - 1:
                cur_s = want
                prev_base = ring(k, cur_s, v)
        M.add(np.concatenate(vbuf_pos), np.concatenate(vbuf_n), np.concatenate(vbuf_uv), np.concatenate(vbuf_w), np.concatenate(vbuf_t), ibuf)
    return M.done()

def build_leaves(T, lod, rng):
    V = T['V']; P = T['P']; r = T['r']; par = T['par']; kids = T['kids']; env = T['env']
    total = V.get('cards', CARDS_DEFAULT)[lod]
    rmax = T['r_tip'] * [2.2, 3.4, 4.6][lod]
    cand = np.array([i for i in range(T['n_trunk'], len(P)) if r[i] < rmax])
    tip = np.array([len(kids[i]) == 0 for i in cand])
    e = env.e(P[cand])
    # the leaves are where the light is: fewer inside the crown
    wgt = np.where(tip, 3.0, 1.2) * np.clip((e - 0.15) / 0.6, 0.12, 1.0)
    pick = rng.choice(len(cand), size=total, p=wgt / wgt.sum())
    ni = cand[pick]
    p = P[ni]; pp = P[par[ni]]
    tw = p - pp; tw /= np.maximum(np.linalg.norm(tw, axis=1, keepdims=True), 1e-9)
    anchor = p - (p - pp) * rng.random((total, 1)) * np.where(tip[pick], 0.25, 1.0)[:, None]
    outv = anchor - env.centre; outv[:, 1] *= 0.6; outv /= np.maximum(np.linalg.norm(outv, axis=1, keepdims=True), 1e-9)
    rnd = rng.normal(size=(total, 3)); rnd /= np.linalg.norm(rnd, axis=1, keepdims=True)
    k_tw = np.where(tip[pick], 0.5, 0.22)[:, None]
    a = k_tw * tw + 0.42 * outv + [0.55, 0.42, 0.3][lod] * rnd + np.array([0, -0.2, 0])
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    cells = atlas_cells()
    ci = rng.integers(0, 8, total) if lod == 0 else rng.integers(8, 10, total)
    metres = np.array(json.load(open(os.path.join(OUT, 'leaf-cells.json')))[V['species']])[ci]
    size = metres * [rng.uniform(0.92, 1.22, total), rng.uniform(0.95, 1.22, total), rng.uniform(1.55, 1.95, total)][lod]
    if V['H'] < 16: size = size * (1.0 if lod == 0 else 0.8)
    # the larger cards of the lower levels are set back along their own axis, so the crown keeps its outline
    anchor = anchor - a * (size * [0.0, 0.34, 0.40][lod])[:, None]
    up = np.array([0.0, 1.0, 0.0])
    n0 = up[None, :] - a * a[:, 1:2]
    bad = np.linalg.norm(n0, axis=1) < 0.15
    n0[bad] = np.array([1.0, 0, 0]) - a[bad] * a[bad, 0:1]
    n0 /= np.linalg.norm(n0, axis=1, keepdims=True)
    roll = rng.uniform(-1.25, 1.25, total)
    w0 = np.cross(a, n0)
    n = n0 * np.cos(roll)[:, None] + w0 * np.sin(roll)[:, None]
    w = np.cross(a, n)
    fold = rng.uniform(0.22, 0.42, total)[:, None]
    half = (size * 0.5)[:, None]
    Lv = (-w * np.cos(fold) + n * np.sin(fold)) * half
    Rv = (w * np.cos(fold) + n * np.sin(fold)) * half
    top = a * size[:, None]
    droop = -n * (size * rng.uniform(0.02, 0.10, total))[:, None]
    M0 = anchor; M1 = anchor + top + droop
    L0 = anchor + Lv; L1 = L0 + top + droop * 1.4; R0 = anchor + Rv; R1 = R0 + top + droop * 1.4
    pos = np.stack([M0, M1, L0, L1, R0, R1], 1)                     # card x 6 x 3
    cn = env.normal(anchor + top * 0.5)
    nc = np.where(((n * cn).sum(1) > 0)[:, None], n, -n)
    kc = [0.55, 0.68, 0.8][lod]
    vn = kc * cn + (1 - kc) * nc; vn /= np.linalg.norm(vn, axis=1, keepdims=True)
    nrm = np.repeat(vn[:, None, :], 6, 1)
    # uv: the cell, the cut end at the bottom centre; half the cards mirrored
    cx = np.array([c['x'] for c in cells])[ci] / 2048.0; cy = np.array([c['y'] for c in cells])[ci] / 2048.0; cs = np.array([c['s'] for c in cells])[ci] / 2048.0
    inset = 0.5 / 2048.0
    ul = cx + inset; ur = cx + cs - inset; um = cx + cs / 2
    mir = rng.random(total) < 0.5
    ul, ur = np.where(mir, ur, ul), np.where(mir, ul, ur)
    vb = cy + cs - inset; vt = cy + inset        # glTF: v runs down the image
    uv = np.stack([np.stack([um, vb], 1), np.stack([um, vt], 1), np.stack([ul, vb], 1), np.stack([ul, vt], 1), np.stack([ur, vb], 1), np.stack([ur, vt], 1)], 1)
    H = V['H']
    lb = T['limb'][ni]
    flut = np.array([0.0, 0.85, 0.45, 1.0, 0.45, 1.0])
    wind = np.zeros((total, 6, 4))
    wind[:, :, 0] = np.clip(pos[:, :, 1] / H, 0, 1) ** 1.5
    wind[:, :, 1] = T['w_limb'][ni][:, None]
    wind[:, :, 2] = T['limb_phase'][lb + 1][:, None]
    wind[:, :, 3] = flut[None, :]
    ec = env.e(anchor + top * 0.5)
    ao = np.clip(0.32 + 0.68 * np.clip((ec - 0.3) / 0.6, 0, 1), 0, 1) * (0.78 + 0.22 * np.clip((anchor[:, 1] - V['base']) / (0.5 * (H - V['base'])), 0, 1))
    tree = np.zeros((total, 6, 4))
    tree[:, :, 0] = T['w_branch'][ni][:, None]
    tree[:, :, 1] = rng.random(total)[:, None]
    tree[:, :, 2] = ao[:, None]
    tree[:, :, 3] = rng.random(total)[:, None]
    quad = np.array([2, 0, 1, 2, 1, 3, 0, 4, 5, 0, 5, 1])
    idx = (np.arange(total)[:, None] * 6 + quad[None, :]).reshape(-1)
    return dict(pos=pos.reshape(-1, 3).astype(np.float32), nrm=nrm.reshape(-1, 3).astype(np.float32), uv=uv.reshape(-1, 2).astype(np.float32),
                wind=wind.reshape(-1, 4).astype(np.float32), tree=tree.reshape(-1, 4).astype(np.float32), idx=idx.astype(np.uint32))

# ----------------------------------------------------------------------------------------------------- glb

class Glb:
    def __init__(self):
        self.bin = bytearray(); self.views = []; self.acc = []; self.meshes = []; self.nodes = []
    def view(self, data, target=None, stride=None):
        while len(self.bin) % 4: self.bin.append(0)
        v = dict(buffer=0, byteOffset=len(self.bin), byteLength=len(data))
        if target: v['target'] = target
        if stride: v['byteStride'] = stride
        self.bin += data; self.views.append(v); return len(self.views) - 1
    def accessor(self, arr, ctype, type_, normalized=False, target=34962, stride=None, minmax=False, count=None):
        a = dict(bufferView=self.view(arr.tobytes(), target, stride), componentType=ctype, count=count if count is not None else len(arr), type=type_)
        if normalized: a['normalized'] = True
        if minmax:
            a['min'] = [float(x) for x in arr.min(0)]; a['max'] = [float(x) for x in arr.max(0)]
        self.acc.append(a); return len(self.acc) - 1
    def mesh(self, name, g, material):
        if len(g['pos']) == 0: return
        n8 = np.zeros((len(g['nrm']), 4), np.int8); n8[:, :3] = np.round(np.clip(g['nrm'], -1, 1) * 127)
        attrs = dict(
            POSITION=self.accessor(g['pos'].astype('<f4'), 5126, 'VEC3', minmax=True),
            NORMAL=self.accessor(n8, 5120, 'VEC3', normalized=True, stride=4),
            TEXCOORD_0=self.accessor(g['uv'].astype('<f4'), 5126, 'VEC2'),
            _WIND=self.accessor(u8(g['wind']), 5121, 'VEC4', normalized=True),
            _TREE=self.accessor(u8(g['tree']), 5121, 'VEC4', normalized=True))
        if len(g['pos']) < 65536: ia = self.accessor(g['idx'].astype('<u2'), 5123, 'SCALAR', target=34963)
        else: ia = self.accessor(g['idx'].astype('<u4'), 5125, 'SCALAR', target=34963)
        self.meshes.append(dict(name=name, primitives=[dict(attributes=attrs, indices=ia, material=material)]))
        self.nodes.append(dict(name=name, mesh=len(self.meshes) - 1))
    def write(self, path):
        while len(self.bin) % 4: self.bin.append(0)
        doc = dict(asset=dict(version='2.0', generator='Corso plane_trees.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'],
                   scene=0, scenes=[dict(nodes=list(range(len(self.nodes))))], nodes=self.nodes, meshes=self.meshes,
                   materials=[dict(name='bark', pbrMetallicRoughness=dict(baseColorFactor=[0.4, 0.38, 0.3, 1], metallicFactor=0, roughnessFactor=0.9)),
                              dict(name='leaf', doubleSided=True, pbrMetallicRoughness=dict(baseColorFactor=[0.2, 0.33, 0.1, 1], metallicFactor=0, roughnessFactor=0.6))],
                   accessors=self.acc, bufferViews=self.views, buffers=[dict(byteLength=len(self.bin))])
        js = json.dumps(doc, separators=(',', ':')).encode()
        while len(js) % 4: js += b' '
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(self.bin)))
            f.write(struct.pack('<I4s', len(js), b'JSON') + js)
            f.write(struct.pack('<I4s', len(self.bin), b'BIN\x00') + bytes(self.bin))

def stage_trees(only):
    os.makedirs(OUT, exist_ok=True)
    glbs = [Glb(), Glb(), Glb()]
    manifest_path = os.path.join(OUT, 'trees.json')
    variants = []
    for V in VARIANTS + LIMES:
        if only and V['name'] not in only: continue
        t0 = time.time()
        rng = np.random.default_rng(V['seed'])
        T = grow(V, rng)
        info = dict(name=V['name'], species=V['species'], habit=V['habit'], height=V['H'], forkHeight=V['fork'], trunkRadius=round(V['dbh'] / 2, 3), tris={})
        for lod in range(3):
            wood = build_wood(T, lod, np.random.default_rng(V['seed'] * 7 + lod))
            leaf = build_leaves(T, lod, np.random.default_rng(V['seed'] * 13 + lod))
            glbs[lod].mesh('%s_wood' % V['name'], wood, 0)
            glbs[lod].mesh('%s_leaf' % V['name'], leaf, 1)
            info['tris'][('near', 'mid', 'far')[lod]] = dict(wood=int(len(wood['idx']) // 3), leaf=int(len(leaf['idx']) // 3))
            if lod == 0:
                lp = leaf['pos']
                over_road = lp[lp[:, 0] > 2.0]
                ext = dict(back=float(-lp[:, 0].min()), front=float(lp[:, 0].max()), side=float(np.abs(lp[:, 2]).max()),
                           bottom=float(np.percentile(over_road[:, 1], 1.0)), bottomMin=float(lp[:, 1].min()), top=float(max(lp[:, 1].max(), wood['pos'][:, 1].max())))
                info['extent'] = {k: round(v, 2) for k, v in ext.items()}
                info['crownRadius'] = round((ext['back'] + ext['front']) / 2, 2)
                info['lean'] = round((ext['front'] - ext['back']) / 2, 2)
                info['stemLean'] = V['lean']
                info['footRadius'] = round(float(np.hypot(wood['pos'][wood['pos'][:, 1] < 0.2][:, 0], wood['pos'][wood['pos'][:, 1] < 0.2][:, 2]).max()), 3)
        info['nodes'] = int(len(T['P']))
        variants.append(info)
        print(V['name'], 'pw', round(T['pw'], 2), 'nodes', len(T['P']), 'unreached', T['attract_left'], info['tris'], info['extent'], round(time.time() - t0, 1), 's', flush=True)
    names = ['trees-near.glb', 'trees-mid.glb', 'trees-far.glb']
    if only:
        names = ['only-near.glb', 'only-mid.glb', 'only-far.glb']
    for g, nme in zip(glbs, names):
        g.write(os.path.join(OUT, nme))
        print(nme, round(os.path.getsize(os.path.join(OUT, nme)) / 1e6, 2), 'MB', flush=True)
    if only: return
    cells = [dict(u=c['x'] / 2048, v=c['y'] / 2048, s=c['s'] / 2048, bough=c['bough']) for c in atlas_cells()]
    old = {}
    if os.path.exists(manifest_path):
        try: old = json.load(open(manifest_path))
        except Exception: old = {}
    man = dict(version=1, units='metres, y up, +x toward the road, origin at the foot of the stem',
               lods=dict(files=names, distances=LOD_DISTANCES),
               bark=dict(plane=['bark-plane.png', 'bark-plane-n.png'], rough=['bark-rough.png', 'bark-rough-n.png'], metresAcross=BARK_W),
               leaves=dict(plane=['leaf-plane.png', 'leaf-plane-n.png'], lime=['leaf-lime.png', 'leaf-lime-n.png'], cells=cells,
                           metres=json.load(open(os.path.join(OUT, 'leaf-cells.json')))),
               wind=dict(_WIND=['stem sway weight', 'limb sway weight', 'limb phase', 'leaf flutter weight'],
                         _TREE=['branch sway weight', 'card or branch phase', 'ambient occlusion', 'leaf: tint variation; wood: 1 on thin young wood']),
               variants=variants, impostor=old.get('impostor'))
    json.dump(man, open(manifest_path, 'w'), indent=1)

REVIEW = os.path.join(ROOT, 'review')
STRIPS = os.path.join(REVIEW, '_strips')

def merge(name, n, dest=None):
    """joins the n bands plane_trees_render.py --strip wrote, top band last in Blender's count"""
    parts = [read_png(os.path.join(STRIPS, '%s-%d-%d.png' % (name, k, n))) for k in range(n - 1, -1, -1)]
    a = np.concatenate(parts, 0)
    path = os.path.join(dest or REVIEW, name + '.png')
    write_png(path, a)
    print('merged', path, a.shape, flush=True)
    return a

def stage_impostor():
    """packs the two baked frames into the impostor atlases: colour bled under the cut-out edge frame by frame"""
    lay = json.load(open(os.path.join(STRIPS, 'impostor-layout.json')))
    A = read_png(os.path.join(STRIPS, 'impostor-a.png')).astype(np.float32) / 255; Nn = read_png(os.path.join(STRIPS, 'impostor-n.png')).astype(np.float32) / 255
    FR = lay['frame']; W = lay['W']; Hh = lay['H']
    alpha = A[..., 3]
    n3 = Nn[..., :3] * 2 - 1
    napp = np.stack([n3[..., 0], n3[..., 2], -n3[..., 1]], -1)       # Blender's object space -> the app's (y up)
    ln = np.linalg.norm(napp, axis=-1, keepdims=True)
    napp = np.where(ln > 1e-3, napp / np.maximum(ln, 1e-3), np.array([0, 1, 0], np.float32))
    out = np.zeros_like(A); nout = np.zeros_like(A)
    for j in range(Hh):
        for i in range(W):
            sl = (slice(j * FR, (j + 1) * FR), slice(i * FR, (i + 1) * FR))
            a = alpha[sl]
            if a.max() <= 0.03: continue
            # (the render is premultiplied by coverage at the edge: divide it out before bleeding)
            rgb = A[sl][..., :3] / np.maximum(a[..., None], 0.05) * (a[..., None] > 0.03)
            out[sl][..., :3] = dilate(np.clip(rgb, 0, 1), a, 24); out[sl][..., 3] = a
            nout[sl][..., :3] = dilate(napp[sl] * 0.5 + 0.5, Nn[sl][..., 3], 24); nout[sl][..., 3] = a
    write_png(os.path.join(OUT, 'impostor.png'), u8(out)); write_png(os.path.join(OUT, 'impostor-n.png'), u8(nout))
    man = json.load(open(os.path.join(OUT, 'trees.json')))
    man['impostor'] = dict(files=['impostor.png', 'impostor-n.png'], size=[W * FR, Hh * FR], frame=FR, frameU=1 / W, frameV=1 / Hh,
                           metres=lay['metres'], centreHeight=lay['centreHeight'], elevationDeg=12,
                           note="frames 0..7: seen from azimuth k*45 deg, the camera standing at (cos, ., -sin) of the tree in the tree's own space; frame 8: from above, image right = +x, image up = -z. Normals in the tree's own space, y up.",
                           variants=lay['variants'])
    json.dump(man, open(os.path.join(OUT, 'trees.json'), 'w'), indent=1)
    print('impostor atlas', W * FR, Hh * FR, flush=True)

if __name__ == '__main__':
    args = sys.argv[1:]
    only = args[args.index('--only') + 1].split(',') if '--only' in args else None
    kinds = args[args.index('--kinds') + 1].split(',') if '--kinds' in args else ['bark', 'plane', 'lime']
    if 'tex' in args: stage_tex(kinds)
    if 'trees' in args: stage_trees(only)
    if 'merge' in args: merge(args[args.index('merge') + 1], int(args[args.index('merge') + 2]), STRIPS if args[args.index('merge') + 1].startswith('impostor') else None)
    if 'impostor' in args: stage_impostor()
