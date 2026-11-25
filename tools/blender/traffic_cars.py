# Traffic cars from Sketchfab (CC-BY, see models/CREDITS.md): "Generic passenger car pack" by Comrade1280 and
# "Low Poly 1990 Fiat Panda" by 3DShinobi, converted to the app's car convention and written to
# public/models/traffic.glb (loaded after cars.glb, so its names win):
#   car_<type>_body  body without wheels, x forward / y up / z right, wheel centres on the shared layout
#                    (±1.3 m, ±0.79 m, radius 0.33 m), flat colours per material, the body colour named
#                    'paint' so every car can be tinted
#   car_<type>_lo    body + wheels merged and lighter, for far cars
#   wheel_L, wheel_R one shared wheel
# The textures are folded into flat colours (sampled per face, clustered), so traffic costs no texture memory.
#   "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/traffic_cars.py [-- --sheet out.png]
import bpy, bmesh, os, sys, math, mathutils
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PACK = os.path.join(ROOT, 'models', 'generic_passenger_car_pack.glb')
PANDA = os.path.join(ROOT, 'models', 'low_poly_1990_fiat_panda.glb')
OUT = os.path.join(ROOT, 'public', 'models', 'traffic.glb')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SHEET = ARGS[ARGS.index('--sheet') + 1] if '--sheet' in ARGS else None

# app type: (pack body prefix, flip). The forward axis comes from the wheel layout, whose sign is arbitrary;
# `flip` turns a car round. Set by eye on side renders with a forward arrow (2026-11-25), after the cars drove
# backwards in the app: the nose (headlights, sloped bonnet) must point at +x.
PACK_CARS = {
    'hatch': ('Hatchback Body', False),
    'sedan': ('Sedan Body', False),
    'van': ('minivan body', False),
    'taxi': ('Wagon Body', True),
    'compact': ('Compact Body', False),
}
PANDA_FLIP = False
WB, TRACK, WR = 2.6, 1.58, 0.33

def mesh_world_points(o):
    M = o.matrix_world
    return np.array([tuple(M @ v.co) for v in o.data.vertices])

def bake_world(o):
    M = o.matrix_world.copy()
    o.parent = None
    o.data = o.data.copy()
    o.data.transform(M)
    o.matrix_world = mathutils.Matrix.Identity(4)

def face_colours(o):
    """Per-face colour: the material's base texture sampled at each face's UV centre (or its flat colour)."""
    me = o.data
    uv = me.uv_layers.active.data if me.uv_layers.active else None
    cache = {}
    out = []
    for p in me.polygons:
        mat = o.material_slots[p.material_index].material if o.material_slots else None
        col = (0.6, 0.6, 0.6)
        if mat and mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf:
                col = tuple(bsdf.inputs['Base Color'].default_value[:3])
                s = bsdf.inputs['Base Color']
                if s.is_linked and uv is not None:
                    n = s.links[0].from_node
                    while n.type != 'TEX_IMAGE' and any(i.is_linked for i in n.inputs):
                        n = next(i for i in n.inputs if i.is_linked).links[0].from_node
                    if n.type == 'TEX_IMAGE' and n.image:
                        img = n.image
                        if img.name not in cache:
                            w, h = img.size
                            cache[img.name] = (np.array(img.pixels[:]).reshape(h, w, 4), w, h)
                        px, w, h = cache[img.name]
                        acc = np.zeros(3)
                        pts = [uv[li].uv for li in p.loop_indices]
                        cu = sum(q.x for q in pts) / len(pts); cv = sum(q.y for q in pts) / len(pts)
                        for (u, v) in [(cu, cv)] + [((q.x + cu) / 2, (q.y + cv) / 2) for q in pts]:
                            x = int((u % 1) * (w - 1)); y = int((v % 1) * (h - 1))
                            acc += px[y, x, :3]
                        col = tuple(acc / (len(pts) + 1))
                if 'glass' in mat.name.lower():
                    col = (0.035, 0.045, 0.055)
        out.append(col)
    return np.array(out)

def cluster(cols, areas, k):
    k = min(k, len(cols))
    rng = np.random.default_rng(1)
    c = cols[rng.choice(len(cols), k, replace=False)]
    for _ in range(25):
        d = ((cols[:, None, :] - c[None]) ** 2).sum(-1)
        lab = d.argmin(1)
        for j in range(k):
            m = lab == j
            if m.any():
                c[j] = (cols[m] * areas[m, None]).sum(0) / areas[m].sum()
    return lab, c

def recolour(o, k=7, paint=True, tag=''):
    """Replaces the object's materials with flat colours. With `paint`, every face in the body's own colour
    (same hue; or, for a grey car, same lightness) goes to 'paint', so the app can tint the whole body;
    the rest (trim, lamps, grille, glass) is clustered into up to k colours."""
    import colorsys
    cols = face_colours(o)
    areas = np.array([p.area for p in o.data.polygons]) + 1e-9
    hsv = np.array([colorsys.rgb_to_hsv(*c) for c in np.clip(cols, 0, 1)])
    is_paint = np.zeros(len(cols), bool)
    if paint:
        sat = (hsv[:, 1] > 0.25) & (hsv[:, 2] > 0.12)
        seen = areas[hsv[:, 2] > 0.03].sum()  # black underside/interior faces don't count
        if areas[sat].sum() > 0.3 * seen:
            hist, edges = np.histogram(hsv[sat, 0], bins=24, range=(0, 1), weights=areas[sat])
            h0 = (edges[hist.argmax()] + edges[hist.argmax() + 1]) / 2
            dh = np.minimum(abs(hsv[:, 0] - h0), 1 - abs(hsv[:, 0] - h0))
            is_paint = sat & (dh < 0.07)
        # a pale or grey body: everything light and not strongly coloured. Whichever reading covers more
        # of the body is the paint
        light = (hsv[:, 1] < 0.35) & (hsv[:, 2] > 0.35)
        if areas[light].any():
            v0 = np.average(hsv[light, 2], weights=areas[light])
            pale = light & (abs(hsv[:, 2] - v0) < 0.25)
            if areas[pale].sum() > areas[is_paint].sum():
                is_paint = pale
    o.data.materials.clear()
    rest = ~is_paint
    lab = np.full(len(cols), -1)
    cent = np.zeros((0, 3))
    if rest.any():
        l2, cent = cluster(cols[rest], areas[rest], k)
        lab[rest] = l2
    for j, cc in enumerate(cent):
        m = bpy.data.materials.new(f'{tag}c{j}')
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*cc, 1)
        o.data.materials.append(m)
    pi = len(cent)
    if is_paint.any():
        m = bpy.data.materials.get('paint') or bpy.data.materials.new('paint')
        m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (1, 1, 1, 1)
        o.data.materials.append(m)
    for p, l, isp in zip(o.data.polygons, lab, is_paint):
        p.material_index = pi if isp else int(l)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    return j

def decimate(o, ratio):
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier='dec')

def normalise(objs, wheels, front_neg):
    """Moves a car (body parts + its wheel objects) into app space; returns the wheel radius after scaling."""
    W = np.array([mesh_world_points(w).mean(0) for w in wheels])
    centre = W.mean(0)
    # the long axis of the four wheel centres is the car's forward axis
    xy = W[:, :2] - centre[:2]
    u, s, vt = np.linalg.svd(xy)
    fwd = vt[0]
    # make the SVD sign deterministic (it is otherwise arbitrary): forward has a positive x, or positive y
    if fwd[0] < -1e-6 or (abs(fwd[0]) <= 1e-6 and fwd[1] < 0):
        fwd = -fwd
    if front_neg:
        fwd = -fwd
    yaw = math.atan2(fwd[1], fwd[0])
    R = mathutils.Matrix.Rotation(-yaw, 4, 'Z') @ mathutils.Matrix.Translation(-mathutils.Vector(centre))
    for o in objs + wheels:
        o.data.transform(R)
    W2 = np.array([mesh_world_points(w).mean(0) for w in wheels])
    wb = np.ptp(W2[:, 0]); track = np.ptp(W2[:, 1])
    sx, sy = WB / wb, TRACK / track
    sz = (sx + sy) / 2
    S = mathutils.Matrix.Diagonal((sx, sy, sz, 1))
    for o in objs + wheels:
        o.data.transform(S)
    wr = np.ptp(mesh_world_points(wheels[0])[:, 2]) / 2
    ground = min(mesh_world_points(w)[:, 2].min() for w in wheels)
    T = mathutils.Matrix.Translation((0, 0, -ground))
    for o in objs + wheels:
        o.data.transform(T)
    return wr

made = []

# ---------------- the pack
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=PACK)
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    bake_world(o)
    o.parent = None
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH':
        bpy.data.objects.remove(o)
wheel_src = None
for typ, (prefix, front_neg) in PACK_CARS.items():
    parts = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(prefix)]
    body_pts = np.concatenate([mesh_world_points(o) for o in parts])
    c = body_pts.mean(0)
    all_wheels = [o for o in bpy.context.scene.objects if o.type == 'MESH' and (o.name.startswith('Wheel_') or o.name.startswith('Cylinder'))]
    # wheels may be split into tyre + rim objects: take every wheel object under the car's footprint
    lo2, hi2 = body_pts[:, :2].min(0), body_pts[:, :2].max(0)
    near = [w for w in all_wheels if np.all(mesh_world_points(w).mean(0)[:2] > lo2 - 0.3) and np.all(mesh_world_points(w).mean(0)[:2] < hi2 + 0.3)]
    hubs = {}
    for w in near:
        k = tuple(np.round(mesh_world_points(w).mean(0)[:2] / 0.25).astype(int))
        hubs.setdefault(k, []).append(w)
    print(typ, 'wheel objects', len(near), 'hubs', len(hubs), [np.round(mesh_world_points(ws[0]).mean(0), 2) for ws in hubs.values()])
    wheel_objs = [join(ws, f'{typ}_wheel{i}') for i, ws in enumerate(hubs.values())]
    wr = normalise(parts, wheel_objs, front_neg)
    for o in parts:
        recolour(o, 7, paint='Body' in o.name and 'Glass' not in o.name, tag=f'{typ}_{o.name[-8:]}_')
    body = join(parts, f'car_{typ}_body')
    lo = body.copy(); lo.data = body.data.copy(); bpy.context.scene.collection.objects.link(lo)
    for w in wheel_objs:
        recolour(w, 3, paint=False, tag=f'{typ}_w_')
    if wheel_src is None:
        wheel_src = wheel_objs[0]
        keep = wheel_objs[0].copy(); keep.data = wheel_objs[0].data.copy(); bpy.context.scene.collection.objects.link(keep)
        keep.name = 'wheel_src'
    far = join([lo] + [w for w in wheel_objs], f'car_{typ}_lo')
    decimate(far, 0.5)
    made += [body.name, far.name]
    print(f'CAR {typ}: body {len(body.data.polygons)} faces, far {len(far.data.polygons)}, wheel r {wr:.3f}')

# shared wheel: centred, axle along y (three z), radius WR; the right one is the mirror image
src = bpy.data.objects['wheel_src']
P = mesh_world_points(src)
ctr = (P.min(0) + P.max(0)) / 2
src.data.transform(mathutils.Matrix.Translation(-mathutils.Vector(ctr)))
P = mesh_world_points(src)
ext = np.ptp(P, 0)
axle = int(np.argmin(ext))
if axle != 1:
    src.data.transform(mathutils.Matrix.Rotation(math.radians(90), 4, 'Z' if axle == 0 else 'X'))
r = np.ptp(mesh_world_points(src)[:, 2]) / 2
src.data.transform(mathutils.Matrix.Scale(WR / r, 4))
src.name = 'wheel_L'
wr_obj = src.copy(); wr_obj.data = src.data.copy(); bpy.context.scene.collection.objects.link(wr_obj)
wr_obj.data.transform(mathutils.Matrix.Scale(-1, 4, (0, 1, 0)))
wr_obj.data.flip_normals()
wr_obj.name = 'wheel_R'
made += ['wheel_L', 'wheel_R']

# ---------------- the Panda (no textures: its own named materials are flat colours already)
before = set(bpy.data.objects.keys())
bpy.ops.import_scene.gltf(filepath=PANDA)
new = [bpy.data.objects[n] for n in set(bpy.data.objects.keys()) - before]
meshes = [o for o in new if o.type == 'MESH']
for o in meshes:
    bake_world(o); o.parent = None
for o in new:
    if o.type != 'MESH':
        bpy.data.objects.remove(o)
pw = [o for o in meshes if o.data.materials and o.data.materials[0].name in ('Tyre', 'Metal') and np.ptp(mesh_world_points(o)[:, 0]) > 0.9 and np.ptp(mesh_world_points(o)[:, 2]) < 0.5]
# the Panda's axles are single objects spanning both wheels: split each into left and right halves
wheel_parts = []
for o in pw:
    P = mesh_world_points(o)
    for side in (-1, 1):
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x * side < 0], context='VERTS')
        me = bpy.data.meshes.new(o.name + str(side)); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(o.name + ('R' if side > 0 else 'L'), me)
        for m in o.data.materials:
            me.materials.append(m)
        bpy.context.scene.collection.objects.link(ob)
        wheel_parts.append(ob)
hubs = {}
for w in wheel_parts:
    k = tuple(np.round(mesh_world_points(w).mean(0)[:2], 1))
    hubs.setdefault(k, []).append(w)
pwheels = [join(ws, f'panda_wheel{i}') for i, ws in enumerate(hubs.values())]
# the file's display ground is a big flat plane: not part of the car
pbody = [o for o in meshes if o not in pw and np.ptp(mesh_world_points(o)[:, 0]) < 6]
wr = normalise(pbody, pwheels, PANDA_FLIP)
for o in pbody:
    for i, m in enumerate(o.data.materials):
        if m and m.name.startswith('Carpaint'):
            o.data.materials[i] = bpy.data.materials['paint']
body = join(pbody, 'car_panda_body')
lo = body.copy(); lo.data = body.data.copy(); bpy.context.scene.collection.objects.link(lo)
far = join([lo] + pwheels, 'car_panda_lo')
made += [body.name, far.name]
print(f'CAR panda: body {len(body.data.polygons)} faces, far {len(far.data.polygons)}, wheel r {wr:.3f}')

for o in list(bpy.data.objects):
    if o.name not in made:
        bpy.data.objects.remove(o)

# a white taxi wears a roof sign
taxi = bpy.data.objects['car_taxi_body']
P = mesh_world_points(taxi)
roof = P[:, 2].max()
bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.25, 0, roof + 0.07))
sign = bpy.context.active_object
sign.scale = (0.22, 0.55, 0.13)
bpy.ops.object.transform_apply(scale=True)
sm = bpy.data.materials.new('taxi_sign'); sm.use_nodes = True
sm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.95, 0.78, 0.18, 1)
sign.data.materials.append(sm)
join([taxi, sign], 'car_taxi_body')

if SHEET:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.color_type = 'MATERIAL'
    sc.render.resolution_x = 1400; sc.render.resolution_y = 500
    names = [n for n in made if n.endswith('_body')]
    for i, n in enumerate(names):
        bpy.data.objects[n].location = (0, i * 2.6 - len(names) * 1.3, 0)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = len(names) * 2.7
    cam.location = (14, -14, 9); cam.rotation_euler = (math.radians(62), 0, math.radians(45))
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sc.render.filepath = SHEET
    bpy.ops.render.render(write_still=True)
    for n in names:
        bpy.data.objects[n].location = (0, 0, 0)
    bpy.data.objects.remove(cam)

bpy.ops.object.select_all(action='DESELECT')
for n in made:
    bpy.data.objects[n].select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_materials='EXPORT')
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'kB')
