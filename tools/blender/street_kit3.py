# Corso: the third street kit. What stands on Milan's pavements, taken from modelled sources under a CC licence
# (licenses/street-kit3.md; the files themselves in ../corso-assets/street-kit3/src/<slot>/model.glb, fetched by that
# folder's tools/fetch.mjs), brought to their real size, cut down to what a street needs and baked to one atlas a set.
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/street_kit3.py -- <set> [--src <folder>] [--only name,name] [--bake 4096]
#
# <set> is `motor` (scooters and motorbikes) or `life` (bicycles, a bar's chairs, tables and parasol, crates). Writes
# public/models/v2/street-kit3-<set>.glb and .base/.fx/.mask.webp, the same four files as the kits before it
# (src/render/models/streetKit.ts reads them): fx is occlusion, roughness, metalness; the mask's blue marks paint
# and cloth, baked near white (0.74 linear) for the app to colour copy by copy.
#
# The mesh comes out as street-kit3-<set>.raw.glb; the page reads the packed one:
#   gltfpack -i street-kit3-<set>.raw.glb -o street-kit3-<set>.glb -cc -kn -kv -vpf -vtf
# (meshopt, names and texture coordinates kept, positions and coordinates left as floats). The raw file is kept
# beside the sources (../corso-assets/street-kit3/view) for kit_render.py, which cannot read the packed one.
#
# A part's length lies along +X (its front), it stands on z = 0. Each part is written twice: `<name>` for near the
# camera and `<name>__far`, a tenth of it on the same picture, for the rest of the street.
import bpy, bmesh, os, sys, math, json
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
A = sys.argv[sys.argv.index('--') + 1:]
def opt(k, d): return A[A.index(k) + 1] if k in A else d
SET = A[0]
SRC = opt('--src', os.path.abspath(os.path.join(ROOT, '..', 'corso-assets', 'street-kit3', 'src')))
ONLY = [n for n in opt('--only', '').split(',') if n]
BAKE = int(opt('--bake', '4096'))

# name: slot (the source's folder), size (('L' its length | 'H' its height | 'W' its width, metres)), turn (degrees
# about the upright, after its length is laid along X, so its front looks to +X), lean (degrees onto its side stand),
# near / far (triangles), paint: what takes a copy's colour: ('hue', h, tolerance, least saturation, its value),
# ('mat', names...) or ('light',); drop: materials left out; density: its share of the picture
PARTS = {
    'motor': {
        'scooter_a': dict(slot='scooter_a', turn=180, size=('L', 1.77), near=10000, far=1100, paint=('hue', 0.0, 0.06, 0.45, 0.7)),
        'scooter_b': dict(slot='scooter_b', turn=180, size=('L', 1.77), near=10000, far=1100, paint=('hue', 0.0, 0.06, 0.45, 0.7)),
        'scooter_c': dict(slot='scooter_c', turn=180, size=('L', 1.78), near=9000, far=1100, paint=('mat', 'Paint')),
        'scooter_d': dict(slot='scooter_d', turn=180, size=('L', 1.66), near=10000, far=1100, paint=('hue', 0.5, 0.09, 0.2, 0.75)),
        'moto_a': dict(slot='moto_a', size=('L', 2.07), lean=8, near=15000, far=1500, paint=('hue', 0.0, 0.05, 0.5, 0.7), small=0.035),
        'moto_b': dict(slot='moto_b', size=('L', 2.15), lean=8, near=13000, far=1500),
        'moto_c': dict(slot='moto_c', turn=180, size=('L', 2.12), lean=8, near=13000, far=1500, paint=('hue', 0.99, 0.06, 0.4, 0.35)),
        'moto_e': dict(slot='moto_e', size=('L', 2.02), lean=8, near=13000, far=1500, paint=('hue', 0.13, 0.05, 0.4, 0.7)),
    },
    'life': {
        'bicycle_a': dict(slot='bike_b', size=('L', 1.82), lean=5, near=8000, far=900, paint=('mat', '07_-_Default')),
        'bicycle_b': dict(slot='bike_c', size=('L', 1.78), lean=5, near=9000, far=900, paint=('hue', 0.2, 0.08, 0.25, 0.35)),
        'bicycle_c': dict(slot='bike_e', turn=180, size=('L', 1.84), lean=5, near=9000, far=900, paint=('hue', 0.0, 0.06, 0.45, 0.6)),
        'bikemi': dict(slot='bike_d', turn=180, size=('L', 1.78), near=9000, far=900, paint=('mat', 'rahmen_green'), small=0.03),
        'chair_a': dict(slot='chair_b', turn=180, size=('H', 0.85), near=1400, far=420, paint=('mat', 'material'), density=1.2),
        'table_a': dict(slot='table_a', size=('H', 0.74), near=900, far=160),
        'table_b': dict(slot='table_b', size=('H', 0.74), near=530, far=140),
        'parasol': dict(slot='parasol_a', size=('H', 2.55), near=1650, far=260, paint=('light',), density=0.7),
        'crate': dict(slot='crate_a', size=('L', 0.56), near=556, far=120, density=1.3),
        'crate_fruit': dict(slot='crate_b', size=('L', 0.52), near=2400, far=200, density=1.3),
    },
}[SET]
if ONLY: PARTS = {k: v for k, v in PARTS.items() if k in ONLY}

bpy.ops.wm.read_factory_settings(use_empty=True)
import car_atlas as ca
np = ca.np
SC = bpy.context.scene
SPACE = 5.0

def tri_count(me):
    me.calc_loop_triangles(); return len(me.loop_triangles)

def prune(o, least):
    """Takes out of a mesh the loose pieces smaller than `least` m across (bolts, cables' ends): cutting down cannot."""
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

def bring(name, P, x0):
    """The source as two objects at x0: `high` (as it came, at its size) and `low` (welded, cut to P['near'])."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, P['slot'], 'model.glb'))
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    meshes = []
    drop = P.get('drop', ())
    for o in new:
        if o.type != 'MESH' or not o.data.polygons: continue
        me = o.data.copy(); me.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0: me.flip_normals()
        c = bpy.data.objects.new(name + '_src', me); SC.collection.objects.link(c)
        if drop:
            bm = bmesh.new(); bm.from_mesh(me)
            gone = [f for f in bm.faces if me.materials[f.material_index] and me.materials[f.material_index].name in drop]
            if gone: bmesh.ops.delete(bm, geom=gone, context='FACES')
            bm.to_mesh(me); bm.free()
        if me.polygons: meshes.append(c)
        else: bpy.data.objects.remove(c)
    for o in new: bpy.data.objects.remove(o)
    # its size and its stand: length along X, on the ground, its middle over the origin
    lo, hi = ca.bounds(meshes)
    d = [hi[i] - lo[i] for i in range(3)]
    M = Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    if d[1] > d[0] * 1.05: M = Matrix.Rotation(-math.pi / 2, 4, 'Z') @ M; d = [d[1], d[0], d[2]]
    kind, metres = P['size']
    s = metres / {'L': d[0], 'W': d[1], 'H': d[2]}[kind]
    M = Matrix.Rotation(math.radians(P.get('turn', 0)), 4, 'Z') @ Matrix.Scale(s, 4) @ M
    if P.get('lean'): M = Matrix.Rotation(math.radians(-P['lean']), 4, 'X') @ M
    for o in meshes: o.data.transform(M)
    lo, hi = ca.bounds(meshes)
    for o in meshes: o.data.transform(Matrix.Translation((x0, -(lo[1] + hi[1]) / 2 if P.get('lean') else 0, -lo[2])))
    # the near copy: what is big enough to be seen, welded (the file's seams split its points), cut down
    small = P.get('small', 0.0)
    keep = []
    for o in meshes:
        l2, h2 = ca.bounds([o])
        if small and len(meshes) > 12 and math.dist(l2, h2) < small: continue
        keep.append(ca.copy_of(o, name + '_l'))
    low = ca.join(keep, name)
    bm = bmesh.new(); bm.from_mesh(low.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(low.data); bm.free()
    n = tri_count(low.data)
    ca.decimate(low, P['near'] / max(n, 1))
    high = ca.join(meshes, name + '_high')
    print(f'KIT3 {name}: {n} -> {tri_count(low.data)} triangles, {hi[0] - lo[0]:.2f} x {hi[1] - lo[1]:.2f} x {hi[2] - lo[2]:.2f} m')
    return high, low

# ---- what a source's material says, as an emission for the bake
def sources(mat):
    """(node tree, the output's surface socket, base colour, roughness, metalness): each a socket, or a value"""
    nt = mat.node_tree
    b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    def of(name, default):
        if not b: return default
        i = b.inputs[name]
        return i.links[0].from_socket if i.is_linked else (tuple(i.default_value[:3]) if hasattr(i.default_value, '__len__') else float(i.default_value))
    return nt, of('Base Color', (0.5, 0.5, 0.5)), of('Roughness', 0.6), of('Metallic', 0.0)

def feed(nt, sock, value):
    if isinstance(value, bpy.types.NodeSocket): nt.links.new(value, sock)
    elif isinstance(value, tuple): sock.default_value = (*value, 1.0)
    else: sock.default_value = value

def math_node(nt, op, a, b=None, c=None):
    n = nt.nodes.new('ShaderNodeMath'); n.operation = op
    for i, v in enumerate((a, b, c)):
        if v is not None: feed(nt, n.inputs[i], v)
    return n.outputs[0]

def ramp(nt, v, lo, hi, a=0.0, b=1.0):
    n = nt.nodes.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP'
    feed(nt, n.inputs[0], v); n.inputs[1].default_value = lo; n.inputs[2].default_value = hi; n.inputs[3].default_value = a; n.inputs[4].default_value = b
    return n.outputs[0]

def paint_of(nt, mat, colour, rule):
    """(how far this is paint, 0 to 1; the paint's own light and dark about 1): sockets or values"""
    if not rule: return 0.0, 1.0
    sep = nt.nodes.new('ShaderNodeSeparateColor'); sep.mode = 'HSV'
    if isinstance(colour, tuple):
        rgb = nt.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*colour, 1.0); colour = rgb.outputs[0]
    nt.links.new(colour, sep.inputs[0])
    h, s, v = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    if rule[0] == 'mat':
        if mat.name not in rule[1:]: return 0.0, 1.0
        return 1.0, 1.0
    if rule[0] == 'light':
        return math_node(nt, 'MULTIPLY', ramp(nt, v, 0.4, 0.65), ramp(nt, s, 0.2, 0.35, 1.0, 0.0)), math_node(nt, 'DIVIDE', v, 0.85)
    _, h0, tol, smin, pv = rule
    dh = math_node(nt, 'ABSOLUTE', math_node(nt, 'SUBTRACT', math_node(nt, 'FRACT', math_node(nt, 'ADD', math_node(nt, 'SUBTRACT', h, h0), 0.5)), 0.5))
    m = math_node(nt, 'MULTIPLY', ramp(nt, dh, tol, tol * 1.6, 1.0, 0.0), ramp(nt, s, smin, smin + 0.15))
    m = math_node(nt, 'MULTIPLY', m, ramp(nt, v, 0.03, 0.1))
    shade = nt.nodes.new('ShaderNodeClamp'); feed(nt, shade.inputs[0], math_node(nt, 'DIVIDE', v, pv)); shade.inputs[1].default_value = 0.3; shade.inputs[2].default_value = 1.25
    return m, shade.outputs[0]

def emit(mat, what, rule):
    nt, base, rough, metal = SRCS[mat.name]
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(em.outputs[0], out.inputs[0])
    if what == 'props':
        c = nt.nodes.new('ShaderNodeCombineColor'); c.inputs[0].default_value = 1.0; feed(nt, c.inputs[1], rough); feed(nt, c.inputs[2], metal)
        nt.links.new(c.outputs[0], em.inputs[0]); return
    m, shade = paint_of(nt, mat, base, rule)
    if what == 'mask':
        c = nt.nodes.new('ShaderNodeCombineColor'); c.inputs[0].default_value = 0.0; c.inputs[1].default_value = 1.0; feed(nt, c.inputs[2], m)
        nt.links.new(c.outputs[0], em.inputs[0]); return
    white = nt.nodes.new('ShaderNodeCombineColor')
    g = math_node(nt, 'MULTIPLY', shade, 0.74)
    for i in range(3): feed(nt, white.inputs[i], g)
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    feed(nt, mix.inputs[0], m); feed(nt, mix.inputs[6], base); nt.links.new(white.outputs[0], mix.inputs[7])
    nt.links.new(mix.outputs[2], em.inputs[0])

# ---- the parts, side by side
ca.setup_cycles()
names = list(PARTS)
highs, lows, RULE = [], [], {}
for i, name in enumerate(names):
    P = PARTS[name]
    high, low = bring(name, P, i * SPACE)
    for m in high.data.materials:
        if m: RULE[m.name] = P.get('paint')
    me = low.data
    me.materials.clear()
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    for a in [a for a in me.attributes if a.domain == 'CORNER' and a.data_type in ('BYTE_COLOR', 'FLOAT_COLOR')]: me.attributes.remove(a)
    tag = me.attributes.new('owner', 'INT', 'FACE'); tag.data.foreach_set('value', [i] * len(me.polygons))
    me.uv_layers.new(name='atlas')
    ca.select([low])
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    uvs = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['atlas'].data.foreach_get('uv', uvs); uvs = uvs.reshape(-1, 2)
    a3 = sum(p.area for p in me.polygons); a2 = 0.0
    for p in me.polygons:
        q = uvs[p.loop_start:p.loop_start + p.loop_total]
        a2 += 0.5 * abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]))
    me.uv_layers['atlas'].data.foreach_set('uv', (uvs * math.sqrt(a3 / max(a2, 1e-12)) * P.get('density', 1.0)).ravel())
    highs.append(high); lows.append(low)

whole = ca.join(lows, 'kit') if len(lows) > 1 else lows[0]
high = ca.join(highs, 'kit_high') if len(highs) > 1 else highs[0]
ca.select([whole])
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
SC.tool_settings.use_uv_select_sync = True
bpy.ops.uv.pack_islands(rotate=True, margin=0.0025, scale=True)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.mesh.primitive_plane_add(size=400, location=(60, 0, -0.004)); floor = bpy.context.active_object

one = bpy.data.materials.new('street_kit3'); one.use_nodes = True
whole.data.materials.clear(); whole.data.materials.append(one)
whole.data.polygons.foreach_set('material_index', [0] * len(whole.data.polygons))
target = one.node_tree.nodes.new('ShaderNodeTexImage'); one.node_tree.nodes.active = target
img = {n: ca.bake_image(n, BAKE) for n in ('ao', 'base', 'props', 'mask')}
CAGE, RAY = 0.012, 0.05

mats = [m for m in high.data.materials if m]
for m in mats: m.use_nodes = True
SRCS = {m.name: sources(m) for m in mats}
SC.cycles.samples = 48; SC.world.light_settings.distance = 0.5
target.image = img['ao']
floor.hide_render = False
ca.run_bake(whole, 'AO', selected_to_active=high, cage=CAGE, ray=RAY)
SC.cycles.samples = 1
for what in ('base', 'props', 'mask'):
    for m in mats: emit(m, what, RULE.get(m.name))
    target.image = img[what]
    ca.run_bake(whole, selected_to_active=high, cage=CAGE, ray=RAY)
base, props, mask, ao = (ca.pixels(img[n]) for n in ('base', 'props', 'mask', 'ao'))
bpy.data.objects.remove(floor); bpy.data.objects.remove(high)

out_dir = os.path.join(ROOT, 'public', 'models', 'v2')
stem = os.path.join(out_dir, f'street-kit3-{SET}')
sizes = {
    'base': ca.save_texture(stem + '.base', ca.resized(base, BAKE // 2), True),
    'fx': ca.save_texture(stem + '.fx', ca.resized(np.dstack([ao[:, :, 0], props[:, :, 1], props[:, :, 2]]), BAKE // 4), False),
    'mask': ca.save_texture(stem + '.mask', ca.resized(mask, BAKE // 8), False),
}

# ---- each part alone again, near and far
me = whole.data
keep = []
for i, name in enumerate(names):
    c = whole.copy(); c.data = whole.data.copy(); c.name = name; c.data.name = name; SC.collection.objects.link(c)
    bm = bmesh.new(); bm.from_mesh(c.data)
    lay = bm.faces.layers.int['owner']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != i], context='FACES')
    bm.to_mesh(c.data); bm.free()
    c.data.transform(Matrix.Translation((-i * SPACE, 0, 0)))
    c.data.attributes.remove(c.data.attributes['owner'])
    far = ca.copy_of(c, name + '__far'); far.data.name = name + '__far'
    want = PARTS[name]['far']
    for least in (0.0, 0.06, 0.12, 0.2, 0.3):
        if least: prune(far, least)
        ca.decimate(far, want / max(tri_count(far.data), 1))
        if tri_count(far.data) <= want * 1.35: break
    for o in (c, far):
        o.data.validate()
        o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
        o.data.set_sharp_from_angle(angle=math.radians(42))
        keep.append(o)
    print(f'KIT3 {name}: near {tri_count(c.data)}, far {tri_count(far.data)}')
bpy.data.objects.remove(whole)
bpy.ops.object.select_all(action='DESELECT')
for o in keep: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=stem + '.raw.glb', export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=True, export_image_format='NONE', export_materials='EXPORT')
sizes['glb'] = os.path.getsize(stem + '.raw.glb')
print('KIT3 bytes', json.dumps(sizes))
