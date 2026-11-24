# Milano Autopilot — trees, grown in Blender from code.
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/trees.py -- [--previews DIR]
#
# Each tree is grown as a branching skeleton (trunk → limbs → branches, with lean, phototropism and
# droop), turned into wood with the Skin modifier + subdivision, and dressed with leaf clumps hung on
# the real branch tips: displaced icospheres with baked shading (darker inside the crown and
# underneath, lighter where the sky sees them). Five species, two variants each, three levels of
# detail: near (≈2k triangles), mid (≈400) and far (≈100).
#
# Vertex colours are linear. Z up in Blender; glTF export turns it into Y up. Origin at the foot of
# the trunk. Object names: tree_<species>_<variant>_<lod>.
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix, noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEWS = argv[argv.index('--previews') + 1] if '--previews' in argv else None
OUT = os.path.join(ROOT, 'public', 'models', 'trees.glb')
BLEND = os.path.join(ROOT, 'tools', 'blender', 'trees.blend')

def lin(hex_):
    c = [((hex_ >> s) & 255) / 255 for s in (16, 8, 0)]
    return Vector([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c])

# trunk_h: clear stem; limbs: count range; angle: from vertical (rad); length ranges are metres
SPECIES = {
    # London plane: tall clear stem, few big spreading limbs, broad dome, mottled cream-olive bark
    'plane': dict(trunk_h=(4.4, 5.2), trunk_r=0.3, limbs=(4, 5), angle=(0.5, 0.85), limb_len=(4.6, 6.0), subs=(3, 4), sub_len=(2.2, 3.2),
                  sub_angle=(0.5, 0.9), up=0.35, droop=0.1, clump_r=(1.55, 2.2), clumps_per_tip=1, leader=False,
                  leaf=(0x6a8a3e, 0x7a9a48), bark=(0x9c9478, 0xc9c2a2), mottled=True),
    # small-leaved lime: shorter stem, many upright limbs, dense ovoid crown
    'lime': dict(trunk_h=(2.8, 3.4), trunk_r=0.24, limbs=(5, 6), angle=(0.3, 0.55), limb_len=(4.0, 5.2), subs=(3, 4), sub_len=(1.6, 2.4),
                 sub_angle=(0.45, 0.8), up=0.45, droop=0.05, clump_r=(1.3, 1.8), clumps_per_tip=1, leader=True,
                 leaf=(0x6f9242, 0x80a24c), bark=(0x4e4337, 0x5f5444), mottled=False),
    # Lombardy poplar: a single tall leader with short upswept branches, a narrow column
    'poplar': dict(trunk_h=(1.2, 1.6), trunk_r=0.22, limbs=(9, 11), angle=(0.18, 0.32), limb_len=(2.0, 3.2), subs=(1, 2), sub_len=(0.8, 1.3),
                   sub_angle=(0.25, 0.45), up=0.6, droop=0.0, clump_r=(1.0, 1.35), clumps_per_tip=1, leader=True, column=13.0, near_size=0.95, mid_size=1.5,
                   leaf=(0x587a36, 0x678a40), bark=(0x5a5246, 0x6b6253), mottled=False),
    # ornamental purple-leaf plum: small, round, the red-purple you see along Milan's side streets
    'ornamental': dict(trunk_h=(1.6, 2.0), trunk_r=0.15, limbs=(4, 5), angle=(0.55, 0.9), limb_len=(2.2, 2.8), subs=(2, 3), sub_len=(1.0, 1.5),
                       sub_angle=(0.5, 0.9), up=0.3, droop=0.08, clump_r=(0.9, 1.25), clumps_per_tip=1, leader=False,
                       leaf=(0x7a4244, 0x8c5448), bark=(0x3e332c, 0x4a3d33), mottled=False),
    # stone pine (Parco Sempione, the Giardini): bare trunk, umbrella crown of flat dark clumps
    'pine': dict(trunk_h=(5.5, 6.5), trunk_r=0.28, limbs=(5, 6), angle=(0.7, 1.0), limb_len=(3.4, 4.4), subs=(2, 3), sub_len=(1.4, 2.0),
                 sub_angle=(0.6, 1.0), up=0.6, droop=0.0, clump_r=(1.3, 1.8), clumps_per_tip=1, leader=False, flat=0.45,
                 leaf=(0x46633a, 0x527244), bark=(0x6a4a36, 0x80583e), mottled=False),
}

def rot_towards(v, axis, ang):
    return (Matrix.Rotation(ang, 3, axis) @ v).normalized()

def grow(sp, rng):
    """Skeleton: list of nodes (pos, radius, parent) and branch tips (pos, radius hint, level)."""
    nodes, tips = [], []
    def add(p, r, parent):
        nodes.append((p.copy(), r, parent)); return len(nodes) - 1
    def branch(start, parent, d, length, r0, level):
        n = max(2, int(length / (0.55 if level == 0 else 0.7)))
        pos, prev = start.copy(), parent
        kids = []
        if level == 1: kids = sorted(rng.uniform(0.35, 0.95) for _ in range(rng.randint(*sp['subs'])))
        k = 0; spin = rng.uniform(0, 6.283)
        for i in range(1, n + 1):
            t = i / n
            # phototropism up, a little droop with level, and some wander
            d = (d + Vector((0, 0, sp['up'] / n)) - Vector((0, 0, sp['droop'] * level / n))
                 + Vector((rng.gauss(0, 0.06), rng.gauss(0, 0.06), rng.gauss(0, 0.03)))).normalized()
            pos = pos + d * (length / n)
            r = r0 * (1 - 0.65 * t)
            prev = add(pos, r, prev)
            while k < len(kids) and t >= kids[k]:
                spin += 2.39996  # golden angle round the parent
                side = Vector((math.cos(spin), math.sin(spin), 0))
                axis = d.cross(side).normalized() if d.cross(side).length > 1e-3 else Vector((1, 0, 0))
                cd = rot_towards(d, axis, rng.uniform(*sp['sub_angle']))
                branch(pos, prev, cd, rng.uniform(*sp['sub_len']) * (1.15 - 0.4 * kids[k]), r * 0.55, 2)
                k += 1
        tips.append((pos.copy(), level))
    th = rng.uniform(*sp['trunk_h'])
    lean = Vector((rng.gauss(0, 0.04), rng.gauss(0, 0.04), 1)).normalized()
    root = add(Vector((0, 0, 0)), sp['trunk_r'] * 1.25, -1)
    prev, pos = root, Vector((0, 0, 0))
    n = max(3, int(th / 0.6))
    for i in range(1, n + 1):
        pos = lean * th * i / n + Vector((rng.gauss(0, 0.03), rng.gauss(0, 0.03), 0))
        prev = add(pos, sp['trunk_r'] * (1 - 0.25 * i / n), prev)
    nl = rng.randint(*sp['limbs'])
    if sp.get('column'):
        # poplar: the stem carries on as a leader, branches leave it all the way up
        top, H = pos, sp['column']
        m = int(H / 0.6)
        for i in range(1, m + 1):
            p = top + Vector((rng.gauss(0, 0.04), rng.gauss(0, 0.04), H * i / m))
            prev = add(p, sp['trunk_r'] * 0.75 * (1 - 0.8 * i / m), prev)
            if i % 2 == 0 and i < m - 1:
                a = rng.uniform(0, 6.283)
                d = rot_towards(Vector((0, 0, 1)), Vector((math.cos(a), math.sin(a), 0)).cross(Vector((0, 0, 1))), rng.uniform(*sp['angle']))
                branch(p, prev, d, rng.uniform(*sp['limb_len']) * (1.1 - 0.6 * i / m), sp['trunk_r'] * 0.3, 1)
        tips.append((top + Vector((0, 0, H + 0.6)), 1))
    else:
        base = rng.uniform(0, 6.283)
        for j in range(nl):
            a = base + j * 6.283 / nl + rng.gauss(0, 0.25)
            horiz = Vector((math.cos(a), math.sin(a), 0))
            d = rot_towards(Vector((0, 0, 1)), Vector((0, 0, 1)).cross(horiz).normalized(), rng.uniform(*sp['angle']))
            branch(pos, prev, d, rng.uniform(*sp['limb_len']), sp['trunk_r'] * 0.62, 1)
        if sp['leader']:
            branch(pos, prev, Vector((rng.gauss(0, 0.1), rng.gauss(0, 0.1), 1)).normalized(), rng.uniform(*sp['limb_len']) * 0.9, sp['trunk_r'] * 0.6, 1)
    return nodes, tips

def wood(name, sp, nodes, detail, rng):
    me = bpy.data.meshes.new(name)
    me.from_pydata([n[0] for n in nodes], [(i, n[2]) for i, n in enumerate(nodes) if n[2] >= 0], [])
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    skin = ob.modifiers.new('skin', 'SKIN')
    me.skin_vertices[0].data[0].use_root = True
    for i, n in enumerate(nodes):
        r = max(n[1], 0.035)
        me.skin_vertices[0].data[i].radius = (r, r)
    if detail:
        sub = ob.modifiers.new('sub', 'SUBSURF'); sub.levels = 1
    apply_all(ob)
    # bark colour: darker at the foot, mottled patches on planes
    b0, b1 = lin(sp['bark'][0]), lin(sp['bark'][1])
    paint(ob, lambda co, nrm: (b0.lerp(b1, max(0, min(1, noise.noise(co * 2.2) * 0.9 + 0.5))) if sp['mottled']
                               else b0.lerp(b1, max(0, min(1, 0.3 + co.z * 0.05 + noise.noise(co * 4) * 0.25)))) * (0.8 + 0.2 * min(1, co.z / 3)))
    return ob

def clump(name, centre, r, subdiv, seed, flat, leaf, stretch=1.0, lumps=0.32):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    off = Vector((seed * 7.1, seed * 3.3, seed * 1.7))
    for v in bm.verts:
        n = v.co.normalized()
        k = 1 + lumps * noise.fractal(n * 1.6 + off, 0.6, 2.0, 3) + 0.1 * noise.noise(n * 5 + off)
        v.co = Vector((n.x * k * r, n.y * k * r, n.z * k * r * stretch * (0.85 - flat * 0.5) - (0.1 * r if n.z < 0 else 0))) + centre
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob

def paint(ob, fn):
    me = ob.data
    attr = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    me.color_attributes.active_color = attr
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index]
            c = fn(v.co, v.normal)
            attr.data[li].color = (c.x, c.y, c.z, 1)

def foliage(name, sp, anchors, crown_c, crown_r, subdiv, count, size, rng):
    objs = []
    leaf0, leaf1 = lin(sp['leaf'][0]), lin(sp['leaf'][1])
    flat = sp.get('flat', 0)
    picked = anchors if len(anchors) <= count else [anchors[int(i * len(anchors) / count)] for i in range(count)]
    for i, p in enumerate(picked):
        r = rng.uniform(*sp['clump_r']) * size
        c = clump(f'{name}_c{i}', p + Vector((rng.gauss(0, 0.15), rng.gauss(0, 0.15), r * 0.2)), r, subdiv, rng.random() * 100, flat, leaf0)
        tint = leaf0.lerp(leaf1, rng.random()) * rng.uniform(0.9, 1.08)
        def col(co, nrm, tint=tint):
            # ambient occlusion: darker towards the crown's heart and underneath; lighter where the sky sees
            depth = max(0.0, 1 - (co - crown_c).length / crown_r)
            sky = 0.5 + 0.5 * nrm.z
            return tint * (0.55 + 0.5 * sky) * (1 - 0.45 * depth)
        paint(c, col)
        objs.append(c)
    return objs

def apply_all(ob):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name; ob.data.name = name
    return ob

def decimate(ob, target):
    n = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if n > target:
        d = ob.modifiers.new('dec', 'DECIMATE'); d.ratio = target / n
        apply_all(ob)

def tris(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    return len(ob.data.polygons)

def build(species, variant):
    sp = SPECIES[species]
    rng = random.Random(hash((species, variant)) & 0xffff)
    nodes, tips = grow(sp, rng)
    pts = [t[0] for t in tips]
    crown_c = sum(pts, Vector()) / len(pts)
    crown_r = max((p - crown_c).length for p in pts) + sp['clump_r'][1]
    stem_top = min(p.z for p in pts) * 0.6
    # leaf anchors: every tip plus the outer stretch of each branch (thin nodes high enough up)
    twigs = [n[0] for n in nodes if n[1] < sp['trunk_r'] * 0.32 and n[0].z > stem_top]
    anchors = pts + twigs[::2]
    rng.shuffle(anchors)
    out = []
    w = wood(f'w_{species}{variant}', sp, nodes, True, rng)
    decimate(w, 520)
    near = join([w] + foliage(f'f_{species}{variant}', sp, anchors, crown_c, crown_r, 2, 32, sp.get('near_size', 0.66), rng), f'tree_{species}_{variant}_near')
    out.append(near)
    w2 = wood(f'w2_{species}{variant}', sp, nodes[: max(6, len(nodes) // 6)], False, rng)
    decimate(w2, 60)
    mid = join([w2] + foliage(f'f2_{species}{variant}', sp, anchors, crown_c, crown_r, 2, 7, sp.get('mid_size', 1.3), random.Random(variant * 17 + 3)), f'tree_{species}_{variant}_mid')
    out.append(mid)
    # far: the stem and one sculpted crown the size and shape of the real one
    w3 = wood(f'w3_{species}{variant}', sp, nodes[: max(4, int(len(nodes) * 0.04))], False, rng)
    decimate(w3, 16)
    zs = [p.z for p in pts]
    height = (max(zs) - min(zs)) / 2 + sp['clump_r'][1]
    spread = max(math.hypot(p.x - crown_c.x, p.y - crown_c.y) for p in pts) + sp['clump_r'][1] * 0.8
    blob = clump(f'f3_{species}{variant}', crown_c, spread, 2, variant * 13 + 5, sp.get('flat', 0), None, stretch=height / spread / 0.85, lumps=0.22)
    leaf0, leaf1 = lin(sp['leaf'][0]), lin(sp['leaf'][1])
    tint = leaf0.lerp(leaf1, 0.5)
    paint(blob, lambda co, nrm: tint * (0.55 + 0.5 * (0.5 + 0.5 * nrm.z)))
    far = join([w3, blob], f'tree_{species}_{variant}_far')
    out.append(far)
    for o in out:
        n = tris(o)
        print(f'{o.name}: {n} triangles, height {max(v.co.z for v in o.data.vertices):.1f} m')
    return out

def previews(objs, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'VERTEX'
    sc.display.shading.show_shadows = True
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 1800, 560
    cam_data = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_data)
    sc.collection.objects.link(cam); sc.camera = cam
    cam_data.lens = 40
    for lod in ('near', 'mid', 'far'):
        row = [o for o in objs if o.name.endswith(lod)]
        for o in objs: o.hide_render = o not in row
        for i, o in enumerate(row): o.location = (i * 11.0, 0, 0)
        cx = (len(row) - 1) * 11.0 / 2
        for view, loc in (('side', (cx, -125, 10)), ('above', (cx, -85, 80))):
            cam.location = Vector(loc)
            d = Vector((cx, 0, 6)) - cam.location
            cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(folder, f'trees_{lod}_{view}.png')
            bpy.ops.render.render(write_still=True)
        for o in row: o.location = (0, 0, 0)

bpy.ops.wm.read_factory_settings(use_empty=True)
trees = []
for species in SPECIES:
    for variant in (0, 1):
        trees += build(species, variant)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
if PREVIEWS: previews(trees, PREVIEWS)
bpy.ops.object.select_all(action='DESELECT')
for o in trees: o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=False, export_materials='NONE', export_vertex_color='ACTIVE')
print('wrote', OUT)
