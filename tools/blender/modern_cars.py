# Modern textured cars from Sketchfab (CC-BY, see models/CREDITS.md) made web-ready with their own materials:
# real length, nose at +x (three: x forward, y up, z right), wheels on the ground, interior dropped,
# triangles capped, textures at most 1024 px WebP. Writes public/models/cars/<name>.glb.
#   "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/modern_cars.py
import bpy, os, sys, math, mathutils

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'cars')

# name: (source, real length m, drop objects whose name contains any of these, turn degrees about up so the nose
# is +x, a name fragment that marks the tyres: the car stands on them)
CARS = {
    'fiat_500': ('fiat_abarth_500.glb', 3.66, ('INT_', 'rimblur', 'damage', 'DAMAGE'), 90, 'Gomma'),
    'punto': ('2011_fiat_punto.glb', 4.07, ('Interno',), 90, 'Pneu'),
    'prius': ('toyota_prius_2012.glb', 4.48, (), 270, 'Wheel'),
}
# parts that turn with the wheels (tyres, rims, discs), by object or material name
WHEEL_PARTS = {
    'fiat_500': ('Gomma', 'Cerchione', 'DiscoFreni'),
    'punto': ('Pneu', 'Roda'),
    'prius': ('Wheel0021', 'Rims'),  # 'Wheel1Mtl' is the steering wheel
}
MID_TRIS = 8000
FAR_TRIS = 3500
# names are matched against object names and their material names
# tried and dropped: the Alfa Romeo Giulietta (garbled game-rip textures, a door left open)
MAX_TRIS = 36000
TEX = 1024

def bounds(objs):
    lo = mathutils.Vector((1e18,) * 3); hi = -lo
    for o in objs:
        for v in o.data.vertices:
            lo = mathutils.Vector(map(min, lo, v.co)); hi = mathutils.Vector(map(max, hi, v.co))
    return lo, hi

only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for name, (src, length, drop, turn, tyre) in CARS.items():
    if only and name not in only:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'models', src))
    for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        M = o.matrix_world.copy(); o.parent = None
        o.data = o.data.copy(); o.data.transform(M); o.matrix_world = mathutils.Matrix.Identity(4)
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH' or any(d in o.name or any(d in (m.name if m else '') for m in o.data.materials) for d in drop):
            bpy.data.objects.remove(o)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    lo, hi = bounds(meshes)
    ext = hi - lo
    # the long horizontal axis is the car's length
    s = length / max(ext.x, ext.y)
    T = mathutils.Matrix.Rotation(math.radians(turn if ext.y > ext.x else turn - 90), 4, 'Z') @ mathutils.Matrix.Scale(s, 4) @ mathutils.Matrix.Translation(-(lo + hi) / 2)
    for o in meshes:
        o.data.transform(T)
    tyres = [o for o in meshes if tyre in o.name or any(tyre in (m.name if m else '') for m in o.data.materials)] or meshes
    ground = bounds(tyres)[0].z
    for o in meshes:
        o.data.transform(mathutils.Matrix.Translation((0, 0, -ground)))
    total = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    if total > MAX_TRIS:
        r = MAX_TRIS / total
        for o in meshes:
            if len(o.data.polygons) < 300:
                continue
            m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = r
            with bpy.context.temp_override(object=o, active_object=o):
                bpy.ops.object.modifier_apply(modifier='dec')
    for img in bpy.data.images:
        if img.size[0] > TEX:
            img.scale(TEX, max(1, TEX * img.size[1] // img.size[0]))
    # ---- structure for the traffic renderer: body parts joined per material, four wheels on their axles,
    # and a light 'far' copy of the whole car
    import bmesh
    def has(o, keys):
        return any(k in o.name or any(k in (m.name if m else '') for m in o.data.materials) for k in keys)
    def join(objs, newname):
        objs = [o for o in objs if o and o.name in bpy.data.objects]
        if not objs:
            return None
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        j.name = newname
        return j
    wheel_src = [o for o in meshes if has(o, WHEEL_PARTS.get(name, (tyre,)))]
    body_src = [o for o in meshes if o not in wheel_src]
    quads = {'FL': (1, 1), 'FR': (1, -1), 'RL': (-1, 1), 'RR': (-1, -1)}
    pieces = {q: [] for q in quads}
    for o in wheel_src:
        for q, (sx, sy) in quads.items():
            bm = bmesh.new(); bm.from_mesh(o.data)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x * sx < 0 or v.co.y * sy < 0], context='VERTS')
            if not bm.verts:
                bm.free(); continue
            me = bpy.data.meshes.new(f'{o.name}_{q}'); bm.to_mesh(me); bm.free()
            for m in o.data.materials:
                me.materials.append(m)
            ob = bpy.data.objects.new(me.name, me); bpy.context.scene.collection.objects.link(ob)
            pieces[q].append(ob)
        bpy.data.objects.remove(o)
    wheels = []
    for q in quads:
        w = join(pieces[q], f'wheel_{q}')
        if not w:
            continue
        wl, wh = bounds([w])
        c = (wl + wh) / 2
        w.data.transform(mathutils.Matrix.Translation(-c))
        w.location = c
        wheels.append(w)
    groups = {}
    for o in body_src:
        key = tuple(sorted(m.name for m in o.data.materials if m))
        groups.setdefault(key, []).append(o)
    bodies = [join(objs, f'body_{i}') for i, objs in enumerate(groups.values())]
    # lighter copies. 'mid' is the body only (its wheels stay separate and keep rolling); 'far' is that same mid
    # body plus simplified wheels. The underbody is left out of both (never seen, and simplifying it collapsed
    # into a grey slab under the car), and so are parts too small to read at a distance.
    UNDER = ('Sottoscocca', 'underbody', 'Underbody', 'chassis', 'Chassis', 'Pianale')
    def size(o):
        a, b = bounds([o]); return max(b - a)
    keep = [o for o in bodies if o and not has(o, UNDER) and size(o) > 0.12]
    body_tris = sum(len(p.vertices) - 2 for o in keep for p in o.data.polygons)
    def lod_copy(src, ratio, floor=600):
        c = src.copy(); c.data = src.data.copy(); bpy.context.scene.collection.objects.link(c)
        c.data.transform(c.matrix_world); c.matrix_world = mathutils.Matrix.Identity(4)
        # big panels only: small parts keep their shape (simplifying them shreds them)
        if ratio < 1 and len(c.data.polygons) > floor:
            m = c.modifiers.new('dec', 'DECIMATE'); m.ratio = max(ratio, floor / len(c.data.polygons))
            with bpy.context.temp_override(object=c, active_object=c):
                bpy.ops.object.modifier_apply(modifier='dec')
        return c
    ratio = min(1.0, MID_TRIS / max(body_tris, 1))
    mid_parts = [lod_copy(o, ratio) for o in keep]
    # far: details too small to read beyond ~110 m go (badges, calipers, exhaust, plates, grilles, side repeaters)
    SMALL = ('Loghi', 'logo', 'Logo', 'badge', 'Badge', 'Pinza', 'caliper', 'Caliper', 'Scarico', 'exhaust', 'Exhaust',
             'PLATE', 'plate', 'Plate', 'Griglia', 'grill', 'Grill', 'side_lights', 'Targa')
    far_src = [o for o in mid_parts if not has(o, SMALL) and size(o) > 0.5]
    far_parts = [lod_copy(o, 1.0) for o in far_src] + [lod_copy(w, 0.4) for w in wheels]
    lods = {'mid': join(mid_parts, 'mid'), 'far': join(far_parts, 'far')}
    # faces with no material (a stray helper sphere in the Abarth source) are not part of the car
    for j in lods.values():
        bm = bmesh.new(); bm.from_mesh(j.data)
        mats = j.data.materials
        bad = [f for f in bm.faces if f.material_index >= len(mats) or mats[f.material_index] is None]
        if bad:
            bmesh.ops.delete(bm, geom=bad, context='FACES')
            print(f'  {name} {j.name}: dropped {len(bad)} faces without a material')
        bm.to_mesh(j.data); bm.free()
    far = lods['far']
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name not in ('far', 'mid')]
    lo, hi = bounds([o for o in meshes if not o.name.startswith('wheel_')])
    tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    print(f'  {name}: {len(bodies)} body parts, wheels {[w.name for w in wheels]} at {[tuple(round(v, 2) for v in w.location) for w in wheels]}, mid {len(lods["mid"].data.polygons)} / far {len(far.data.polygons)} faces')
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, name + '.glb')
    # WebP where Blender can write it; a model whose textures won't convert keeps its own formats
    try:
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='WEBP', export_yup=True)
        import struct
        ok = True
    except Exception:
        ok = False
    if not ok or name in ('punto',):
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='AUTO', export_yup=True)
    print(f'CAR {name}: {tris} tris, size {tuple(round(v, 2) for v in (hi - lo))}, {os.path.getsize(out) // 1024} kB')
