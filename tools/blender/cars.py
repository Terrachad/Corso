# Milano Autopilot — car models, built in Blender from code.
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/cars.py -- [--previews DIR]
#
# Each body is box-modelled the way you would by hand, only driven by numbers: a low control cage
# lofted from cross-sections (sill, shoulder, glasshouse with tumblehome, roof), crease loops on the
# shoulder, roof edge and bumpers, Catmull-Clark subdivision, boolean wheel arches, glass and lamps
# inset into real frames, lathed tyres and spoked rims, mirrors, handles and plates.
#
# Conventions shared with the app (src/render/vehicles.ts): nose towards +X, Z up, origin on the
# ground midway between the axles (±1.3 m), footprint 4.3 × 1.85 m. glTF export turns Z-up into Y-up.
# Material names are the contract: the app tints only "paint".
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEWS = argv[argv.index('--previews') + 1] if '--previews' in argv else None
OUT = os.path.join(ROOT, 'public', 'models', 'cars.glb')
BLEND = os.path.join(ROOT, 'tools', 'blender', 'cars.blend')

# ------------------------------------------------------------------ materials (name → base colour)
MATS = {
    'paint': (0.92, 0.92, 0.92), 'glass': (0.035, 0.045, 0.055), 'trim': (0.03, 0.032, 0.035),
    'tyre': (0.018, 0.018, 0.02), 'rim': (0.55, 0.57, 0.6), 'hub': (0.08, 0.085, 0.09),
    'lamp': (0.42, 0.47, 0.52), 'tail': (0.5, 0.03, 0.02), 'arch': (0.008, 0.008, 0.01),
    'plate': (0.85, 0.85, 0.82), 'chrome': (0.7, 0.72, 0.75), 'sign': (0.95, 0.93, 0.86),
    'sensor': (0.06, 0.065, 0.07), 'lens': (0.12, 0.2, 0.26),
}
MAT_ORDER = list(MATS)
MI = {n: i for i, n in enumerate(MAT_ORDER)}

def make_materials():
    out = []
    for name, col in MATS.items():
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.diffuse_color = (*col, 1)
        m.use_nodes = True
        b = m.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = (*col, 1)
        b.inputs['Roughness'].default_value = {'glass': 0.08, 'paint': 0.3, 'chrome': 0.15, 'rim': 0.3, 'tyre': 0.85}.get(name, 0.5)
        b.inputs['Metallic'].default_value = {'chrome': 1.0, 'rim': 0.8}.get(name, 0.0)
        out.append(m)
    return out

# ------------------------------------------------------------------ curves
def curve(t):
    """Monotone cubic through (x, y) keys sorted by x."""
    n = len(t); xs = [p[0] for p in t]; ys = [p[1] for p in t]
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [0.0] * n; m[0] = d[0]; m[-1] = d[-1]
    for i in range(1, n - 1): m[i] = 0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) / 2
    for i in range(n - 1):
        if d[i] == 0: m[i] = m[i + 1] = 0; continue
        a, b = m[i] / d[i], m[i + 1] / d[i]; s = a * a + b * b
        if s > 9: k = 3 / math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]
    def f(x):
        if x <= xs[0]: return ys[0]
        if x >= xs[-1]: return ys[-1]
        i = 0
        while x > xs[i + 1]: i += 1
        h = xs[i + 1] - xs[i]; u = (x - xs[i]) / h; u2 = u * u; u3 = u2 * u
        return (2*u3 - 3*u2 + 1)*ys[i] + (u3 - 2*u2 + u)*h*m[i] + (-2*u3 + 3*u2)*ys[i+1] + (u3 - u2)*h*m[i+1]
    return f

def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# ------------------------------------------------------------------ body specs (metres)
HATCH = dict(
    # modern compact hatch: short overhangs, big wheels, rising beltline, shallow glasshouse
    hl=2.07, wheel_r=0.33,
    y0=[(-2.07, 0.42), (-1.95, 0.3), (-1.65, 0.21), (1.65, 0.21), (1.95, 0.29), (2.07, 0.38)],
    yb=[(-2.07, 0.93), (-1.96, 1.04), (-1.6, 1.07), (-1.0, 1.05), (0, 1.01), (0.85, 0.975), (1.4, 0.9), (1.82, 0.8), (2.0, 0.7), (2.07, 0.62)],
    yr=[(-2.07, 0.96), (-1.99, 1.09), (-1.84, 1.2), (-1.58, 1.38), (-1.32, 1.45), (-0.6, 1.48), (-0.12, 1.46), (0.35, 1.21), (0.86, 0.995), (1.4, 0.92), (1.82, 0.82), (2.0, 0.72), (2.07, 0.64)],
    w=[(-2.07, 0.72), (-2.0, 0.85), (-1.85, 0.895), (-1.3, 0.91), (-0.6, 0.895), (0.4, 0.895), (1.3, 0.91), (1.78, 0.89), (1.97, 0.83), (2.07, 0.7)],
    tumble=0.24, screen=(-0.12, 0.86), rear=(-1.84, -1.32), side=(-1.62, 0.66), pillars=[(-0.46, -0.36), (-1.36, -1.2)],
    doors=[0.7, -0.41, -1.18],
    stations=[-2.07, -2.03, -1.96, -1.84, -1.72, -1.62, -1.5, -1.36, -1.32, -1.2, -0.9, -0.46, -0.36, -0.12, 0.25, 0.66, 0.86, 1.1, 1.42, 1.72, 1.9, 2.0, 2.05, 2.07],
)
SEDAN = dict(
    hl=2.13, wheel_r=0.33,
    y0=[(-2.13, 0.42), (-2.0, 0.3), (-1.7, 0.21), (1.7, 0.21), (2.0, 0.29), (2.13, 0.38)],
    yb=[(-2.13, 0.9), (-2.03, 1.02), (-1.75, 1.04), (-1.2, 1.03), (0, 0.99), (0.9, 0.965), (1.45, 0.9), (1.85, 0.8), (2.05, 0.7), (2.13, 0.62)],
    yr=[(-2.13, 0.93), (-2.04, 1.05), (-1.8, 1.08), (-1.45, 1.1), (-1.18, 1.27), (-0.85, 1.41), (-0.3, 1.45), (0.05, 1.43), (0.45, 1.21), (0.9, 0.985), (1.45, 0.92), (1.85, 0.82), (2.05, 0.72), (2.13, 0.64)],
    w=[(-2.13, 0.74), (-2.06, 0.86), (-1.9, 0.9), (-1.3, 0.91), (-0.6, 0.895), (0.4, 0.895), (1.3, 0.91), (1.8, 0.89), (2.0, 0.83), (2.13, 0.7)],
    tumble=0.24, screen=(0.03, 0.9), rear=(-1.42, -0.88), side=(-1.25, 0.72), pillars=[(-0.38, -0.28)],
    doors=[0.76, -0.33, -1.2],
    stations=[-2.13, -2.09, -2.02, -1.8, -1.58, -1.42, -1.25, -0.88, -0.6, -0.38, -0.28, 0.03, 0.4, 0.72, 0.9, 1.15, 1.45, 1.75, 1.93, 2.04, 2.1, 2.13],
)
VAN = dict(
    hl=2.13, wheel_r=0.33,
    y0=[(-2.13, 0.42), (-2.0, 0.31), (-1.75, 0.24), (1.7, 0.24), (2.0, 0.3), (2.13, 0.38)],
    yb=[(-2.13, 0.98), (-2.05, 1.04), (0.4, 1.02), (1.1, 0.97), (1.6, 0.9), (1.98, 0.8), (2.13, 0.7)],
    yr=[(-2.13, 1.74), (-2.08, 1.82), (-1.9, 1.86), (0.15, 1.86), (0.45, 1.76), (1.08, 1.04), (1.6, 0.95), (1.98, 0.84), (2.13, 0.72)],
    w=[(-2.13, 0.86), (-2.06, 0.9), (-1.85, 0.915), (-1.3, 0.92), (0, 0.91), (1.3, 0.92), (1.8, 0.9), (2.0, 0.84), (2.13, 0.72)],
    tumble=0.08, screen=(0.2, 1.08), rear=None, side=(-0.1, 0.8), pillars=[], doors=[0.86, -0.12, -0.6],
    stations=[-2.13, -2.09, -2.02, -1.8, -1.2, -0.6, -0.1, 0.2, 0.5, 0.8, 1.08, 1.35, 1.65, 1.9, 2.04, 2.1, 2.13],
)

def ring_half(sp, f, x):
    """Half cross-section, bottom centre → roof centre (13 points) as (lateral, up)."""
    a, b, r, W = f['y0'](x), f['yb'](x), max(f['yr'](x), f['yb'](x) + 0.015), f['w'](x)
    cabin_from = sp['rear'][0] if sp['rear'] else -sp['hl'] + 0.1
    cabin_to = sp['screen'][1]
    inset = 0.08 + (sp['tumble'] - 0.08) * smooth(cabin_to + 0.05, cabin_to - 0.35, x) * smooth(cabin_from - 0.05, cabin_from + 0.35, x)
    gb, gt = W - 0.07, W - inset
    h = b - a
    return [(0, a), (W * 0.8, a), (W * 0.93, a + 0.035), (W * 0.955, a + 0.12), (W * 0.995, a + 0.62 * h),
            (W, a + 0.7 * h), (W - 0.045, b), (gb, b + 0.01), (gb + (gt - gb) * 0.55, b + (r - b) * 0.55),
            (gt, r - 0.04), (gt * 0.92, r - 0.008), (gt * 0.5, r), (0, r + 0.005)]

def material_for(sp, f, x, j, up):
    """Which material a cage face gets: j is the half-ring band (0 underside … 11 roof centre)."""
    hl = sp['hl']
    if j <= 2: return 'trim'
    if 4 <= j <= 6 and x > hl - 0.3 and up > f['yb'](x) - 0.15: return 'lamp'
    if 4 <= j <= 6 and x < -hl + 0.24 and up > f['yb'](x) - 0.16: return 'tail'
    if j in (7, 8):
        s0, s1 = sp['side']
        if s0 < x < s1:
            return 'trim' if any(p0 < x < p1 for p0, p1 in sp['pillars']) else 'glass'
        return 'paint'
    if j >= 10:
        if sp['screen'][0] < x < sp['screen'][1]: return 'glass'
        if sp['rear'] and sp['rear'][0] < x < sp['rear'][1]: return 'glass'
    return 'paint'

def body(name, sp, level=2):
    f = {k: curve(sp[k]) for k in ('y0', 'yb', 'yr', 'w')}
    xs = sp['stations']
    bm = bmesh.new()
    crease = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
    N = 24
    rings = []
    for x in xs:
        h = ring_half(sp, f, x)
        full = h + [(-p[0], p[1]) for p in reversed(h[1:12])]
        rings.append([bm.verts.new((x, p[0], p[1])) for p in full])
    band = lambda i: i if i < 12 else 23 - i
    for k in range(len(xs) - 1):
        for i in range(N):
            a, b = rings[k][i], rings[k][(i + 1) % N]
            c, d = rings[k + 1][(i + 1) % N], rings[k + 1][i]
            face = bm.faces.new((a, d, c, b))
            xm = (xs[k] + xs[k + 1]) / 2
            up = (a.co.z + b.co.z) / 2
            face.material_index = MI[material_for(sp, f, xm, band(i), up)]
    # end caps: concentric rings to an n-gon, with lamps / grille / plate zones
    def cap(k, front):
        x = xs[k]; base = rings[k]
        cy = sum(v.co.z for v in base) / N
        prev = base
        for s in (0.72, 0.4):
            dx = (1 if front else -1) * (1 - s) * 0.035
            cur = [bm.verts.new((x + dx, v.co.y * s, cy + (v.co.z - cy) * s)) for v in base]
            for i in range(N):
                a, b, c, d = prev[i], prev[(i + 1) % N], cur[(i + 1) % N], cur[i]
                face = bm.faces.new((a, b, c, d) if front else (a, d, c, b))
                face.material_index = MI['paint']
            prev = cur
        centre = bm.faces.new(prev if front else list(reversed(prev)))
        centre.material_index = MI['paint']
        return base
    cap(len(xs) - 1, True)
    cap(0, False)
    bm.edges.ensure_lookup_table()
    # crease loops: shoulder, roof edge, the outer ring of each end (bumper edge)
    for k in range(len(xs) - 1):
        # half-ring point h sits at full-ring index h and, mirrored, at 24 - h
        for i, c in ((6, 0.85), (18, 0.85), (7, 0.6), (17, 0.6), (9, 0.5), (15, 0.5), (2, 0.4), (22, 0.4), (5, 0.75), (19, 0.75), (4, 0.3), (20, 0.3)):
            e = bm.edges.get((rings[k][i], rings[k + 1][i]))
            if e: e[crease] = c
    for k in (0, len(xs) - 1):
        for i in range(N):
            e = bm.edges.get((rings[k][i], rings[k][(i + 1) % N]))
            if e: e[crease] = 0.55
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    for m in MAT_LIST: me.materials.append(m)
    sub = ob.modifiers.new('subdivide', 'SUBSURF'); sub.levels = level; sub.render_levels = level
    apply_all(ob)
    # wheel arches: a cylinder through the body at each axle, faces it leaves behind are 'arch'
    for ax in (1.3, -1.3):
        cut = cylinder('arch_cut', sp['wheel_r'] + 0.04, 2.6, (ax, 0, sp['wheel_r'] + 0.015), 'arch', 48)
        mod = ob.modifiers.new('arch', 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = cut; mod.solver = 'EXACT'
        mod.material_mode = 'TRANSFER'
        apply_all(ob)
        bpy.data.objects.remove(cut, do_unlink=True)
    # glass and lamps sit in real frames
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for mat, thick, depth in (('glass', 0.034, -0.014),):
        faces = [fc for fc in bm.faces if fc.material_index == MI[mat]]
        if not faces: continue
        res = bmesh.ops.inset_region(bm, faces=faces, thickness=thick, depth=depth, use_even_offset=True)
        for fc in res['faces']: fc.material_index = MI['trim']
    bm.to_mesh(ob.data); bm.free()
    return ob

# ------------------------------------------------------------------ small parts
def cylinder(name, r, length, centre, mat, seg=24):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=length)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(centre))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in MAT_LIST: me.materials.append(m)
    for p in me.polygons: p.material_index = MI[mat]
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob

def lathe(name, profile, mats, centre, seg=28, flip=False):
    """Revolves a (radius, axial offset) profile about the lateral axis; mats per profile segment."""
    bm = bmesh.new()
    rings = []
    for s in range(seg):
        a = 2 * math.pi * s / seg
        rings.append([bm.verts.new((centre[0] + r * math.cos(a), centre[1] + (-y if flip else y), centre[2] + r * math.sin(a))) for r, y in profile])
    for s in range(seg):
        A, B = rings[s], rings[(s + 1) % seg]
        for i in range(len(profile) - 1):
            fc = bm.faces.new((A[i], B[i], B[i + 1], A[i + 1]))
            fc.material_index = MI[mats[i]]
            fc.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in MAT_LIST: me.materials.append(m)
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob

def box(name, size, centre, mat, bevel=0.0, rot_z=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, verts=bm.verts, vec=Vector(size))
    if rot_z: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot_z, 3, 'Z'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(centre))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', profile=0.5)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in MAT_LIST: me.materials.append(m)
    for p in me.polygons: p.material_index = MI[mat]; p.use_smooth = bevel > 0
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob

def wheel(name, x, side, r, seg=28, spokes=True, zc=0.8, cz=None):
    """Tyre with rounded shoulders and a bulging sidewall, a deep-dish rim with five twin spokes."""
    w = 0.22
    cz = r if cz is None else cz
    tyre = [(r * 0.7, -w / 2), (r * 0.9, -w / 2 - 0.006), (r * 0.975, -w / 2 + 0.018), (r, -w / 2 + 0.05), (r, w / 2 - 0.05),
            (r * 0.975, w / 2 - 0.018), (r * 0.9, w / 2 + 0.006), (r * 0.7, w / 2)]
    parts = [lathe(name + '_tyre', tyre, ['tyre'] * 7, (x, side * zc, cz), seg, flip=side < 0)]
    rim = [(r * 0.7, w / 2 - 0.002), (r * 0.68, w / 2 - 0.016), (r * 0.2, w / 2 - 0.05), (r * 0.16, w / 2 - 0.012), (0.0, w / 2 - 0.01)]
    parts.append(lathe(name + '_rim', rim, ['rim', 'arch', 'hub', 'hub'], (x, side * zc, cz), seg, flip=side < 0))
    for s in range(10 if spokes else 0):
        a = 2 * math.pi * (s // 2) / 5 + (0.12 if s % 2 else -0.12) + 0.3
        cx, cz_spoke = math.cos(a) * r * 0.43, math.sin(a) * r * 0.43
        sp = box(name + f'_spoke{s}', (0.03, 0.03, r * 0.5), (0, 0, 0), 'rim')
        # long axis (z) turned to point along the spoke's radius, then moved into place
        c = Vector((x + cx, side * (zc + w / 2 - 0.03), cz + cz_spoke))
        sp.data.transform(Matrix.Translation(c) @ Matrix.Rotation(math.pi / 2 - a, 4, 'Y'))
        parts.append(sp)
    return parts

def details(sp, f, objs):
    hl = sp['hl']
    body_ob = objs[0]
    # mirrors on short stalks just behind the A-pillar base
    mx = sp['screen'][1] - 0.1
    for s in (1, -1):
        W = f['w'](mx)
        objs.append(box('mirror', (0.13, 0.18, 0.11), (mx, s * (W + 0.08), f['yb'](mx) + 0.1), 'paint', 0.03))
        objs.append(box('mirror_glass', (0.01, 0.14, 0.075), (mx - 0.067, s * (W + 0.085), f['yb'](mx) + 0.1), 'chrome'))
        objs.append(box('stalk', (0.06, 0.09, 0.03), (mx + 0.01, s * (W - 0.0), f['yb'](mx) + 0.05), 'trim'))
        for hx in ((0.2, -0.85) if sp['rear'] else (0.3,)):
            objs.append(side_decal('handle', body_ob, s, lambda u, v, hx=hx: (hx - 0.08 + 0.16 * u, f['yb'](hx) - 0.12 + 0.03 * v), 'trim', 0.006, 4, 1))
        # door shut lines and black arch mouldings, wrapped onto the flanks
        for dx in sp['doors']:
            z1 = f['yb'](dx) - 0.015
            objs.append(side_decal('shut', body_ob, s, lambda u, v, dx=dx, z1=z1: (dx - 0.006 + 0.012 * u, f['y0'](dx) + 0.13 + (z1 - f['y0'](dx) - 0.13) * v), 'trim', 0.0015, 1, 8))
        for ax in (1.3, -1.3):
            r = sp['wheel_r']
            objs.append(side_decal('arch_trim', body_ob, s, lambda u, v, ax=ax, r=r: (ax + (r + 0.045 + 0.05 * v) * math.cos(math.pi * (0.04 + 0.92 * u)),
                                                                                       r + 0.015 + (r + 0.045 + 0.05 * v) * math.sin(math.pi * (0.04 + 0.92 * u))), 'trim', 0.003, 16, 1))
    # nose: a dark band joins the lamps, a big lower intake, the plate; tail: plate and diffuser
    zb, z0 = f['yb'](hl - 0.05), f['y0'](hl - 0.05)
    objs.append(decal('grille', body_ob, True, 0.5, zb - 0.13, zb - 0.045, 'trim', 0.006))
    objs.append(decal('intake', body_ob, True, 0.58, z0 + 0.04, z0 + 0.19, 'trim', 0.008))
    objs.append(decal('plate_f', body_ob, True, 0.26, z0 + 0.21, z0 + 0.32, 'plate', 0.012))
    zr, zr0 = f['yb'](-hl + 0.05), f['y0'](-hl + 0.05)
    objs.append(decal('plate_r', body_ob, False, 0.26, zr - 0.36, zr - 0.25, 'plate', 0.01))
    objs.append(decal('diffuser', body_ob, False, 0.6, zr0 + 0.02, zr0 + 0.13, 'trim', 0.008))
    ax = (sp['rear'][1] if sp['rear'] else -hl + 0.3) + 0.14
    fin = box('antenna', (0.16, 0.05, 0.06), (ax, 0, f['yr'](ax) + 0.03), 'trim', 0.02)
    for v in fin.data.vertices:
        if v.co.x < ax: v.co.z -= (ax - v.co.x) * 0.4
    objs.append(fin)
    if sp['rear'] and sp['rear'][0] < -1.6:
        # hatchback roof spoiler over the rear glass
        x = sp['rear'][1] - 0.06
        spl = box('spoiler', (0.3, 1.1, 0.04), (x, 0, f['yr'](sp['rear'][1]) - 0.008), 'paint', 0.015)
        for v in spl.data.vertices:
            if v.co.x < x: v.co.z -= (x - v.co.x) * 0.35
        objs.append(spl)

def side_decal(name, target, side, uv, mat, offset, nu, nv):
    """A grid laid out in the X-Z plane by uv(u, v) → (x, z), projected onto the flank along Y."""
    bm = bmesh.new()
    y = 4.0 * side
    grid = [[bm.verts.new((uv(i / nu, k / nv)[0], y, uv(i / nu, k / nv)[1])) for k in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for k in range(nv):
            q = (grid[i][k], grid[i + 1][k], grid[i + 1][k + 1], grid[i][k + 1])
            bm.faces.new(q if side < 0 else tuple(reversed(q)))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in MAT_LIST: me.materials.append(m)
    for pl in me.polygons: pl.material_index = MI[mat]; pl.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    sw = ob.modifiers.new('wrap', 'SHRINKWRAP')
    sw.target = target; sw.wrap_method = 'PROJECT'; sw.use_project_y = True
    sw.use_negative_direction = side > 0; sw.use_positive_direction = side < 0
    sw.offset = offset
    apply_all(ob)
    return prune(ob, lambda co: abs(co.y) > 1.3)

def prune(ob, missed):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bad = [v for v in bm.verts if missed(v.co)]
    if bad: bmesh.ops.delete(bm, geom=bad, context='VERTS')
    bm.to_mesh(ob.data); bm.free()
    return ob

def decal(name, target, front, half_w, z_lo, z_hi, mat, offset):
    """A grid in the Y-Z plane projected onto the body's nose (front) or tail along X (shrinkwrap)."""
    y_lo, y_hi = (-half_w, half_w) if not isinstance(half_w, tuple) else (min(half_w), max(half_w))
    nx, nz = 12, 3
    bm = bmesh.new()
    x = 4.0 if front else -4.0
    grid = [[bm.verts.new((x, y_lo + (y_hi - y_lo) * i / nx, z_lo + (z_hi - z_lo) * k / nz)) for k in range(nz + 1)] for i in range(nx + 1)]
    for i in range(nx):
        for k in range(nz):
            q = (grid[i][k], grid[i + 1][k], grid[i + 1][k + 1], grid[i][k + 1])
            bm.faces.new(q if front else tuple(reversed(q)))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in MAT_LIST: me.materials.append(m)
    for pl in me.polygons: pl.material_index = MI[mat]; pl.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    sw = ob.modifiers.new('wrap', 'SHRINKWRAP')
    sw.target = target; sw.wrap_method = 'PROJECT'; sw.use_project_x = True
    sw.use_negative_direction = front; sw.use_positive_direction = not front
    sw.offset = offset
    apply_all(ob)
    return prune(ob, lambda co: abs(co.x) > 2.6)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name; ob.data.name = name
    return ob

def apply_all(ob):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def finish(ob):
    me = ob.data
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(38))
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.set_sharp_from_angle(angle=math.radians(38))
    me.validate(clean_customdata=False)
    return len(me.polygons)

def build_car(name, sp, extras=None, level=1, seg=22, spokes=True, target=None, wheels=True):
    f = {k: curve(sp[k]) for k in ('y0', 'yb', 'yr', 'w')}
    objs = [body(name, sp, level)]
    for ax in ((1.3, -1.3) if wheels else ()):
        for s in (1, -1):
            objs += wheel(f'{name}_w', ax, s, sp['wheel_r'], seg, spokes)
    details(sp, f, objs)
    if extras: extras(sp, f, objs)
    ob = join(objs, name)
    if target:
        n = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if n > target:
            dec = ob.modifiers.new('lod', 'DECIMATE'); dec.ratio = target / n; dec.use_collapse_triangulate = True
            apply_all(ob)
    tris = finish(ob)
    print(f'{name}: {tris} triangles')
    return ob

def taxi_sign(sp, f, objs):
    x = -0.35; z = f['yr'](x)
    objs.append(box('taxi_sign', (0.22, 0.56, 0.13), (x, 0, z + 0.085), 'sign', 0.02))
    objs.append(box('taxi_base', (0.26, 0.6, 0.025), (x, 0, z + 0.015), 'trim'))

def sensor_kit(sp, f, objs):
    """The network's car: roof lidar on a low plinth, a camera bar over the windscreen, corner radars."""
    x = -0.55; z = f['yr'](x)
    objs.append(lathe('lidar', [(0.0, 0), (0.27, 0), (0.27, 0.03), (0.2, 0.06)], ['trim', 'trim', 'trim'], (x, 0, z), 32))
    for o in objs[-1:]:
        o.data.transform(Matrix.Translation((x, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Translation((-x, 0, -z)))
    objs.append(cylinder('lidar_body', 0.15, 0.12, (0, 0, 0), 'sensor', 32))
    objs[-1].data.transform(Matrix.Translation((x, 0, z + 0.12)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    objs.append(cylinder('lidar_window', 0.153, 0.04, (0, 0, 0), 'lens', 32))
    objs[-1].data.transform(Matrix.Translation((x, 0, z + 0.135)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    objs.append(cylinder('lidar_cap', 0.13, 0.025, (0, 0, 0), 'trim', 32))
    objs[-1].data.transform(Matrix.Translation((x, 0, z + 0.195)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    bx = sp['screen'][0] + 0.03
    objs.append(box('camera_bar', (0.09, 1.0, 0.05), (bx, 0, f['yr'](bx) + 0.03), 'sensor', 0.015))
    for s in (1, -1):
        objs.append(box('radar', (0.05, 0.1, 0.06), (sp['hl'] - 0.05, s * 0.6, f['y0'](sp['hl']) + 0.3), 'sensor', 0.01))

# ------------------------------------------------------------------ previews
def previews(objs, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.show_cavity = True
    sc.display.shading.show_shadows = True
    sc.render.resolution_x, sc.render.resolution_y = 960, 640
    sc.render.film_transparent = False
    world = sc.world or bpy.data.worlds.new('w'); sc.world = world
    cam_data = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_data)
    sc.collection.objects.link(cam); sc.camera = cam
    for i, ob in enumerate(objs):
        for o in objs: o.hide_render = o is not ob
        if ob.name.endswith('_lo'): continue
        for view, loc in (('34', (5.2, -4.4, 2.6)), ('top', (0.01, 0, 9)), ('side', (0, -7.5, 0.9)), ('rear34', (-5.0, -4.0, 2.4))):
            cam.location = Vector(loc) + ob.location
            target = ob.location + Vector((0, 0, 0.7))
            d = target - cam.location
            cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
            cam_data.type = 'ORTHO' if view in ('top', 'side') else 'PERSP'
            cam_data.ortho_scale = 5.2
            cam_data.lens = 50
            sc.render.filepath = os.path.join(folder, f'{ob.name}_{view}.png')
            bpy.ops.render.render(write_still=True)

# ------------------------------------------------------------------ main
bpy.ops.wm.read_factory_settings(use_empty=True)
MAT_LIST = make_materials()
def wheel_obj(name, side, seg):
    """A loose wheel centred on the origin, axle along Y, rim facing +Y (side 1) or -Y (side -1)."""
    ob = join(wheel(name, 0, side, 0.33, seg, True, zc=0, cz=0), name)
    finish(ob)
    return ob

cars = [
    # near bodies without wheels: the app spins and steers loose wheels on them
    build_car('car_hatch_body', HATCH, wheels=False),
    build_car('car_sedan_body', SEDAN, wheels=False),
    build_car('car_van_body', VAN, wheels=False),
    build_car('car_taxi_body', SEDAN, taxi_sign, wheels=False),
    build_car('car_hero_body', HATCH, sensor_kit, level=2, wheels=False),
    wheel_obj('wheel_L', 1, 22), wheel_obj('wheel_R', -1, 22),
    wheel_obj('wheel_hero_L', 1, 32), wheel_obj('wheel_hero_R', -1, 32),
    # far versions for traffic beyond ~70 m
    build_car('car_hatch_lo', HATCH, level=1, seg=12, spokes=False, target=1400),
    build_car('car_sedan_lo', SEDAN, level=1, seg=12, spokes=False, target=1400),
    build_car('car_van_lo', VAN, level=1, seg=12, spokes=False, target=1300),
    build_car('car_taxi_lo', SEDAN, taxi_sign, level=1, seg=12, spokes=False, target=1450),
]
# spread them out in the .blend so the owner can look at them side by side
for i, ob in enumerate(cars): ob.location = (0, i * 3.0, 0)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
if PREVIEWS: previews(cars, PREVIEWS)
for ob in cars: ob.location = (0, 0, 0)
bpy.ops.object.select_all(action='DESELECT')
for ob in cars: ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=False, export_materials='EXPORT', export_extras=False)
print('wrote', OUT)
