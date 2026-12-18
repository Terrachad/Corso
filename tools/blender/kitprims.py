# Corso: the fourth street kit's shared tools (street_kit4.py, street_kit4_milano.py): shapes built from code, an
# unwrap that keeps a part in few large charts, the three levels of detail, and the pictures' small repairs.
import bpy, bmesh, math, os, sys, subprocess, glob
import numpy as np
from mathutils import Matrix, Vector

# (xatlas, for Blender's own Python: pip install --target ../corso-assets/street-kit4/py xatlas)
PY = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'corso-assets', 'street-kit4', 'py'))
PYEXE = (glob.glob(os.path.join(os.path.dirname(bpy.app.binary_path), '*', 'python', 'bin', 'python.exe')) + [sys.executable])[0]

SC = lambda: bpy.context.scene

def tri_count(me):
    me.calc_loop_triangles(); return len(me.loop_triangles)

def obj_from_bm(name, bm, mat=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); SC().collection.objects.link(o)
    if mat is not None: me.materials.append(mat if not isinstance(mat, str) else MATS[mat])
    return o

MATS = {}
def flat_mat(name, rgb, rough=0.6, metal=0.0):
    """A plain material (linear colour) for a hand-built source that goes through the bake as a download does."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    MATS[name] = m
    return m

def select(objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]

def join(objs, name):
    objs = [o for o in objs if o is not None]
    select(objs)
    if len(objs) > 1: bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active; j.name = name; j.data.name = name
    return j

def moved(o, at=(0, 0, 0), rot=None, axis='Z', about=(0, 0, 0), scale=None):
    M = Matrix.Translation(Vector(at))
    if rot is not None: M = M @ Matrix.Translation(Vector(about)) @ Matrix.Rotation(rot, 4, axis) @ Matrix.Translation(-Vector(about))
    if scale is not None: M = M @ Matrix.Diagonal((*scale, 1))
    o.data.transform(M)
    if M.determinant() < 0: o.data.flip_normals()
    return o

def box(name, size, at, mat, bevel=0.0, seg=2):
    """A box of `size` (x, y, z) with its middle at `at`, its edges rounded by `bevel` m."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=seg, profile=0.5, affect='EDGES')
    bmesh.ops.translate(bm, vec=Vector(at), verts=bm.verts)
    return obj_from_bm(name, bm, mat)

def lathe(name, prof, mat, seg=24, at=(0, 0, 0), axis='Z', cap=True, sweep=1.0):
    """A profile of (radius, height) turned about the upright (or laid along X or Y)."""
    bm = bmesh.new(); rings = []
    n = seg if sweep >= 1.0 else seg + 1
    for (r, z) in prof:
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * sweep * s / seg), r * math.sin(2 * math.pi * sweep * s / seg), z)) for s in range(n)])
    span = seg if sweep >= 1.0 else seg
    for A, B in zip(rings, rings[1:]):
        for s in range(span):
            t = (s + 1) % n if sweep >= 1.0 else s + 1
            try: bm.faces.new((A[s], A[t], B[t], B[s]))
            except ValueError: pass
    if cap and sweep >= 1.0:
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            if abs(ring[0].co.x) + abs(ring[0].co.y) > 1e-5:
                try: bm.faces.new(ring[::-1] if flip else ring)
                except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    bmesh.ops.translate(bm, vec=Vector(at), verts=bm.verts)
    return obj_from_bm(name, bm, mat)

def tube(name, pts, r, mat, seg=8, smooth=0, cap=True, squash=1.0):
    """A tube through points; `r` one radius or one a point; `smooth`: times the path's corners are rounded."""
    pts = [Vector(p) for p in pts]
    rs = list(r) if hasattr(r, '__len__') else [r] * len(pts)
    for _ in range(smooth):
        q, qr = [pts[0]], [rs[0]]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            q += [a.lerp(b, 0.25), a.lerp(b, 0.75)]; qr += [rs[i] * 0.75 + rs[i + 1] * 0.25, rs[i] * 0.25 + rs[i + 1] * 0.75]
        q.append(pts[-1]); qr.append(rs[-1]); pts, rs = q, qr
    bm = bmesh.new(); rings = []
    up = Vector((0, 0, 1))
    prev = None
    for i, p in enumerate(pts):
        d = ((pts[i + 1] - p) if i == 0 else (p - pts[i - 1]) if i == len(pts) - 1 else (pts[i + 1] - pts[i - 1])).normalized()
        ref = prev if prev is not None else (up if abs(d.z) < 0.95 else Vector((1, 0, 0)))
        u = d.cross(ref).normalized(); v = u.cross(d).normalized(); prev = v
        rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * s / seg) + v * math.sin(2 * math.pi * s / seg) * squash) * rs[i]) for s in range(seg)])
    for A, B in zip(rings, rings[1:]):
        for s in range(seg): bm.faces.new((A[s], A[(s + 1) % seg], B[(s + 1) % seg], B[s]))
    if cap: bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mat)

def pod(name, st, mat, seg=12, axis='X', power=2.0):
    """A closed body through stations (along, cross centre, up centre, half width, half height)."""
    bm = bmesh.new(); rings = []
    for (a, c, u, hw, hh) in st:
        ring = []
        for s in range(seg):
            t = 2 * math.pi * s / seg; cs, sn = math.cos(t), math.sin(t)
            q = (abs(cs) ** power + abs(sn) ** power) ** (-1.0 / power)
            y, z = c + hw * cs * q, u + hh * sn * q
            ring.append(bm.verts.new((a, y, z) if axis == 'X' else (y, a, z) if axis == 'Y' else (z, y, a)))
        rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        for s in range(seg): bm.faces.new((A[s], A[(s + 1) % seg], B[(s + 1) % seg], B[s]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mat)

def plate(name, outline, thick, mat, plane='XZ', at=(0, 0, 0), bevel=0.0):
    """A flat shape (2D outline) of a thickness, standing in a plane; its middle sheet at the plane."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, -thick / 2, z) if plane == 'XZ' else (x, z, -thick / 2) if plane == 'XY' else (-thick / 2, x, z)) for (x, z) in outline]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    d = Vector((0, thick, 0)) if plane == 'XZ' else Vector((0, 0, thick)) if plane == 'XY' else Vector((thick, 0, 0))
    bmesh.ops.translate(bm, vec=d, verts=[e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES')
    bmesh.ops.translate(bm, vec=Vector(at), verts=bm.verts)
    return obj_from_bm(name, bm, mat)

def arc_strip(name, r, a0, a1, width, thick, mat, centre=(0, 0, 0), seg=14, crown=0.012):
    """A mudguard: a strip bent round a wheel's middle in the XZ plane, from angle a0 to a1 (radians, 0 = +X, up
    positive), slightly crowned across."""
    bm = bmesh.new(); rings = []
    sec = [(-width / 2, 0.0), (-width / 4, crown * 0.75), (0, crown), (width / 4, crown * 0.75), (width / 2, 0.0)]
    for i in range(seg + 1):
        a = a0 + (a1 - a0) * i / seg
        ring = []
        for (y, c) in sec: ring.append(bm.verts.new((centre[0] + (r + c + thick) * math.cos(a), centre[1] + y, centre[2] + (r + c + thick) * math.sin(a))))
        for (y, c) in reversed(sec): ring.append(bm.verts.new((centre[0] + (r + c) * math.cos(a), centre[1] + y, centre[2] + (r + c) * math.sin(a))))
        rings.append(ring)
    n = len(rings[0])
    for A, B in zip(rings, rings[1:]):
        for s in range(n): bm.faces.new((A[s], A[(s + 1) % n], B[(s + 1) % n], B[s]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mat)

def leaves(name, centres, normals, size, mat, seed=1, lift=0.0, variants=12, jitter=0.6):
    """Leaf cards: a small kite a point, laid near its normal's plane and turned by chance. A card is two triangles
    tagged `share`: the unwrap gives each tag one chart, so a thousand leaves take a dozen leaves' room."""
    import random
    rng = random.Random(seed)
    bm = bmesh.new(); tags = []
    for c, n in zip(centres, normals):
        n = (Vector(n) + Vector((rng.uniform(-jitter, jitter), rng.uniform(-jitter, jitter), rng.uniform(-jitter * 0.7, jitter)))).normalized()
        u = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized(); v = n.cross(u)
        a = rng.uniform(0, 2 * math.pi); u, v = u * math.cos(a) + v * math.sin(a), v * math.cos(a) - u * math.sin(a)
        s = size * rng.uniform(0.7, 1.25); c = Vector(c) + n * lift
        p = [bm.verts.new(q) for q in (c - u * s * 0.5, c + v * s * 0.3 + n * s * 0.08, c + u * s * 0.5, c - v * s * 0.3 + n * s * 0.08)]
        k = rng.randrange(variants)
        for t, tri in enumerate(((p[0], p[1], p[2]), (p[0], p[2], p[3]))):
            f = bm.faces.new(tri); tags.append(1 + k * 2 + t)
    o = obj_from_bm(name, bm, mat)
    a = o.data.attributes.new('share', 'INT', 'FACE'); a.data.foreach_set('value', tags)
    return o
    return obj_from_bm(name, bm, mat)

def bounds(objs):
    lo = Vector((1e18,) * 3); hi = -lo
    for o in objs:
        for v in o.data.vertices:
            lo = Vector(map(min, lo, v.co)); hi = Vector(map(max, hi, v.co))
    return lo, hi

def copy_of(o, name):
    c = o.copy(); c.data = o.data.copy(); c.name = name; c.data.name = name
    SC().collection.objects.link(c)
    return c

# ---- the unwrap: xatlas keeps a cut-down model in tens of charts where the smart projection leaves thousands of
# single triangles (the third kit's pictures were confetti: a copy's paint mask blotched as soon as it was minified)
def unwrap(o, density=1.0, name='atlas'):
    """A new UV layer: charts at one scale, `density` times a square metre to a UV unit squared."""
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    nv, nf = len(me.vertices), len(me.polygons)
    pos = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', pos); pos = pos.reshape(-1, 3)
    idx = np.empty(nf * 3, np.int32); me.polygons.foreach_get('vertices', idx); idx = idx.reshape(-1, 3).astype(np.uint32)
    # (faces tagged `share` with one number lie on one chart: only the first of each goes to the unwrap)
    share = np.zeros(nf, np.int32)
    if 'share' in me.attributes: me.attributes['share'].data.foreach_get('value', share)
    first = {}
    for f in np.nonzero(share)[0]: first.setdefault(int(share[f]), int(f))
    send = np.array([f for f in range(nf) if share[f] == 0 or first[int(share[f])] == f], np.int64)
    # (in a process of its own: under Blender's own runtime library xatlas faults)
    work = os.path.join(PY, '..', 'work'); os.makedirs(work, exist_ok=True)
    fin, fout = os.path.join(work, f'xa-{os.getpid()}-in.npz'), os.path.join(work, f'xa-{os.getpid()}-out.npz')
    np.savez(fin, pos=pos, idx=idx[send])
    subprocess.run([PYEXE, os.path.join(PY, '..', 'tools', 'xa.py'), fin, fout], check=True)
    with np.load(fout) as d: ind, uvs, charts = d['ind'].copy(), d['uvs'].copy(), int(d['charts'])
    os.remove(fin); os.remove(fout)
    # (the faces come back in their order, each corner a new point: its UV goes to that face's loop)
    part = uvs[ind.reshape(-1)].astype(np.float32).reshape(-1, 3, 2)
    uv3 = np.zeros((nf, 3, 2), np.float32); uv3[send] = part
    for f in np.nonzero(share)[0]: uv3[f] = uv3[first[int(share[f])]]
    uv = uv3.reshape(-1, 2)
    idx_all = idx; idx = idx[send]; uv_sent = part.reshape(-1, 2)
    # one scale for all: area in UV over area in space
    tri = pos[idx]; a3 = float(np.sum(np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)) / 2)
    t2 = uv_sent.reshape(-1, 3, 2); a2 = float(np.sum(np.abs((t2[:, 1, 0] - t2[:, 0, 0]) * (t2[:, 2, 1] - t2[:, 0, 1]) - (t2[:, 2, 0] - t2[:, 0, 0]) * (t2[:, 1, 1] - t2[:, 0, 1]))) / 2)
    uv *= math.sqrt(a3 / max(a2, 1e-12)) * density
    layer = me.uv_layers.new(name=name)
    # (after the triangulation a polygon's loops are its three corners in order)
    ls = np.empty(nf, np.int32); me.polygons.foreach_get('loop_start', ls)
    out = np.empty(len(me.loops) * 2, np.float32).reshape(-1, 2)
    out[(ls[:, None] + np.arange(3)[None, :]).reshape(-1)] = uv
    layer.data.foreach_set('uv', out.ravel())
    return charts

def decimate(o, ratio):
    if ratio >= 1 or len(o.data.polygons) < 8: return
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = max(ratio, 0.002)
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier='dec')

def prune(o, least):
    """Takes out the loose pieces smaller than `least` m across."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    seen = set(); gone = []
    for v0 in bm.verts:
        if v0.index in seen: continue
        stack = [v0]; seen.add(v0.index); isle = []
        while stack:
            v = stack.pop(); isle.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w.index not in seen: seen.add(w.index); stack.append(w)
        lo = [min(v.co[i] for v in isle) for i in range(3)]; hi = [max(v.co[i] for v in isle) for i in range(3)]
        if math.dist(lo, hi) < least: gone += isle
    if gone and len(gone) < len(bm.verts): bmesh.ops.delete(bm, geom=gone, context='VERTS')
    bm.to_mesh(o.data); bm.free()

def far_of(o, name, cap):
    """The far copy: the same picture, at most `cap` triangles (small loose pieces go first)."""
    far = copy_of(o, name)
    for least in (0.0, 0.04, 0.08, 0.12, 0.18, 0.26, 0.4):
        if least: prune(far, least)
        for _ in range(5):
            n = tri_count(far.data)
            if n <= cap: break
            decimate(far, cap * 0.97 / n)
        if tri_count(far.data) <= cap: break
    return far

def hull_of(o, name, cap, voxel=0.05):
    """The furthest copy of something solid: its skin without its inside, at most `cap` triangles. Its own charts."""
    h = copy_of(o, name)
    while h.data.uv_layers: h.data.uv_layers.remove(h.data.uv_layers[0])
    for a in [a for a in h.data.attributes if a.name == 'owner']: h.data.attributes.remove(a)
    m = h.modifiers.new('vox', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel; m.adaptivity = 0.0
    with bpy.context.temp_override(object=h, active_object=h): bpy.ops.object.modifier_apply(modifier='vox')
    prune(h, 0.25)
    for _ in range(4):
        n = tri_count(h.data)
        if n <= cap: break
        decimate(h, cap * 0.96 / n)
    return h

def solid_of(o, name, cap, cell=0.03):
    """A far copy of something of many loose and open shells (a scooter, a motorbike): the solid it fills, skinned.
    Points strewn over its faces mark the cells of a grid it touches; what the outside cannot reach is inside."""
    me = o.data
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', tri); tri = co[tri.reshape(-1, 3)]
    lo = tri.reshape(-1, 3).min(0); hi = tri.reshape(-1, 3).max(0)
    dims = ((hi - lo) / cell).astype(np.int32) + 5
    rng = np.random.default_rng(5)
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2
    k = np.maximum(1, (area / (cell * cell) * 8).astype(np.int32))
    rep = np.repeat(np.arange(len(tri)), k)
    u = rng.random(len(rep)); v = rng.random(len(rep)); f = u + v > 1; u[f] = 1 - u[f]; v[f] = 1 - v[f]
    p = tri[rep, 0] + (tri[rep, 1] - tri[rep, 0]) * u[:, None] + (tri[rep, 2] - tri[rep, 0]) * v[:, None]
    ijk = ((p - lo) / cell).astype(np.int32) + 2
    occ = np.zeros(dims, bool); occ[ijk[:, 0], ijk[:, 1], ijk[:, 2]] = True
    out = np.zeros(dims, bool); out[0] = True; out[-1] = True; out[:, 0] = True; out[:, -1] = True; out[:, :, -1] = True
    while True:
        grow = out.copy()
        for ax in (0, 1, 2):
            grow[tuple(slice(1, None) if a == ax else slice(None) for a in range(3))] |= out[tuple(slice(None, -1) if a == ax else slice(None) for a in range(3))]
            grow[tuple(slice(None, -1) if a == ax else slice(None) for a in range(3))] |= out[tuple(slice(1, None) if a == ax else slice(None) for a in range(3))]
        grow &= ~occ
        if (grow == out).all(): break
        out = grow
    solid = ~out
    bm = bmesh.new(); vs = {}
    def vert(i, j, kk):
        if (i, j, kk) not in vs: vs[(i, j, kk)] = bm.verts.new((lo[0] + (i - 2) * cell, lo[1] + (j - 2) * cell, lo[2] + (kk - 2) * cell))
        return vs[(i, j, kk)]
    Q = {(1, 0, 0): ((1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)), (-1, 0, 0): ((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)), (0, 1, 0): ((0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)),
         (0, -1, 0): ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)), (0, 0, 1): ((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)), (0, 0, -1): ((0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0))}
    for d, quad in Q.items():
        nb = np.zeros_like(solid)
        src = tuple(slice(max(0, d[a]), solid.shape[a] + min(0, d[a])) for a in range(3)); dst = tuple(slice(max(0, -d[a]), solid.shape[a] + min(0, -d[a])) for a in range(3))
        nb[dst] = solid[src]
        for (i, j, kk) in np.argwhere(solid & ~nb):
            try: bm.faces.new([vert(i + a, j + b, kk + c) for (a, b, c) in quad])
            except ValueError: pass
    bmesh.ops.triangulate(bm, faces=bm.faces)
    h = obj_from_bm(name, bm)
    # (cells that touch at an edge leave a skin no cutting-down will take: skinned again as one closed surface, its
    # steps smoothed away and drawn in by part of a cell, since the grid holds whatever touches a cell)
    m = h.modifiers.new('vox', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = cell * 0.9; m.adaptivity = 0.0
    with bpy.context.temp_override(object=h, active_object=h): bpy.ops.object.modifier_apply(modifier='vox')
    prune(h, 0.2)
    bm = bmesh.new(); bm.from_mesh(h.data)
    for _ in range(4): bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    for v_ in bm.verts: v_.co -= v_.normal * cell * 0.3
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(h.data); bm.free()
    for _ in range(6):
        n = tri_count(h.data)
        if n <= cap: break
        decimate(h, cap * 0.96 / n)
    print(f'KIT solid {name}: {tri_count(h.data)} of {cap}', flush=True)
    return h

def card_of(o, name, cap, cell=0.03, plane='XZ', cross=()):
    """The furthest copy of something thin (a bicycle): its outline cut from one upright sheet through its middle,
    with a few sheets across it (`cross`: (x, half width, z0, z1)) so it does not vanish seen end on."""
    me = o.data
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', tri); tri = co[tri.reshape(-1, 3)]
    lo = co.min(0); hi = co.max(0)
    y0 = float((lo[1] + hi[1]) / 2)
    nx, nz = int((hi[0] - lo[0]) / cell) + 3, int((hi[2] - lo[2]) / cell) + 3
    occ = np.zeros((nz, nx), np.float32)
    # (points strewn over every triangle: what the model covers of each cell of the sheet)
    rng = np.random.default_rng(3)
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2
    k = np.maximum(1, (area / (cell * cell) * 6).astype(np.int32))
    rep = np.repeat(np.arange(len(tri)), k)
    u = rng.random(len(rep)); v = rng.random(len(rep)); f = u + v > 1; u[f] = 1 - u[f]; v[f] = 1 - v[f]
    p = tri[rep, 0] + (tri[rep, 1] - tri[rep, 0]) * u[:, None] + (tri[rep, 2] - tri[rep, 0]) * v[:, None]
    ix = ((p[:, 0] - lo[0]) / cell + 1).astype(np.int32); iz = ((p[:, 2] - lo[2]) / cell + 1).astype(np.int32)
    np.add.at(occ, (iz, ix), 1.0)
    on = occ >= 5
    bm = bmesh.new(); vs = {}
    def vert(i, j):
        if (i, j) not in vs: vs[(i, j)] = bm.verts.new((lo[0] + (i - 1) * cell, y0, lo[2] + (j - 1) * cell))
        return vs[(i, j)]
    for j in range(nz):
        for i in range(nx):
            if on[j, i]: bm.faces.new((vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)))
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    c = obj_from_bm(name, bm)
    budget = cap - 2 * len(cross)
    for _ in range(4):
        n = tri_count(c.data)
        if n <= budget: break
        decimate(c, budget * 0.95 / n)
    if cross:
        bm = bmesh.new(); bm.from_mesh(c.data)
        for (x, hw, z0, z1) in cross:
            bm.faces.new([bm.verts.new(q) for q in ((x, y0 - hw, z0), (x, y0 + hw, z0), (x, y0 + hw, z1), (x, y0 - hw, z1))])
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(c.data); bm.free()
    return c

# ---- the pictures' repairs
def hsv(rgb):
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) / 6
    return np.where(d < 1e-6, 0, h), s, mx

def sstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def spread(a, r, fn):
    """`fn` (np.maximum or np.minimum) over a square of 2r + 1."""
    for ax in (0, 1):
        out = a.copy()
        for k in range(1, r + 1):
            out = fn(out, np.roll(a, k, ax)); out = fn(out, np.roll(a, -k, ax))
        a = out
    return a

def blur(a, r):
    for ax in (0, 1):
        acc = a.copy()
        for k in range(1, r + 1): acc += np.roll(a, k, ax) + np.roll(a, -k, ax)
        a = acc / (2 * r + 1)
    return a

def fill_from(img, known, rounds=24):
    """Texels not `known` take the mean of their known neighbours, round after round (the gutters between charts)."""
    img = img.copy(); known = known.copy()
    for _ in range(rounds):
        if known.all(): break
        acc = np.zeros_like(img); cnt = np.zeros(known.shape, np.float32)
        for ax in (0, 1):
            for k in (1, -1):
                acc += np.roll(img * known[..., None], k, ax); cnt += np.roll(known, k, ax)
        new = (~known) & (cnt > 0)
        img[new] = acc[new] / cnt[new][:, None]
        known |= new
    return img
