# The network's car: "Fiat 500 x Outlaw" by Subin (Sketchfab, CC-BY 4.0, see models/CREDITS.md),
# made web-ready: real-world scale that fits the simulator's car box, x forward / y up / z right in
# three.js, ~70k triangles, 512 px WebP textures, wheels split out with their pivots on the axles.
#   "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/hero_outlaw.py
import bpy, bmesh, math, os, mathutils

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'models', 'fiat_500_x_outlaw.glb')
OUT = os.path.join(ROOT, 'public', 'models', 'hero.glb')
WIDTH = 1.80          # body width (m): the simulator's car is 1.85 m wide and 4.3 m long
TARGET_TRIS = 70000
TEX = 512

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']

# bake every transform into the meshes, drop the empties
for o in meshes:
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world = mathutils.Matrix.Identity(4)
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH':
        bpy.data.objects.remove(o)

def bounds(objs):
    lo = mathutils.Vector((1e18,) * 3); hi = -lo
    for o in objs:
        for v in o.data.vertices:
            lo = mathutils.Vector(map(min, lo, v.co)); hi = mathutils.Vector(map(max, hi, v.co))
    return lo, hi

body = [o for o in meshes if o.name.startswith('CarBody_Body')]
blo, bhi = bounds(body)
scale = WIDTH / (bhi.x - blo.x)
# nose is at -Y in the source: turn it to +X (glTF export maps Blender X->x, Z->y, -Y->z)
rot = mathutils.Matrix.Rotation(math.radians(90), 4, 'Z')
for o in meshes:
    o.data.transform(rot @ mathutils.Matrix.Scale(scale, 4))
lo, hi = bounds(meshes)
# wheels on the ground, car centred on its wheelbase
wheels = {o.name: o for o in meshes if o.name.startswith(('WheelFL', 'WheelFR', 'WheelR_'))}
wlo, whi = bounds(list(wheels.values()))
cx = (wlo.x + whi.x) / 2
shift = mathutils.Matrix.Translation((-cx, -(lo.y + hi.y) / 2, -wlo.z))
for o in meshes:
    o.data.transform(shift)

# decimate: big meshes harder than small ones, so badges and lamps keep their shape
total = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
ratio = TARGET_TRIS / total
for o in meshes:
    n = len(o.data.polygons)
    if n < 400:
        continue
    r = min(1.0, max(ratio * (1.6 if n < 5000 else 1.0), 0.06))
    m = o.modifiers.new('dec', 'DECIMATE')
    m.ratio = r
    bpy.context.view_layer.objects.active = o
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier='dec')

# group: body (everything else) and the three wheel sets, each with its pivot on the axle
def join(name, objs):
    objs = [o for o in objs if o.name in bpy.data.objects]
    if not objs:
        return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    return j

groups = {'hero_wheel_FL': 'WheelFL', 'hero_wheel_FR': 'WheelFR', 'hero_wheel_R': 'WheelR_'}
made = {}
for name, pre in groups.items():
    made[name] = join(name, [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith(pre)])
rest = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in groups]
made['hero_body'] = join('hero_body', rest)
for name in groups:
    o = made[name]
    if not o:
        continue
    lo, hi = bounds([o])
    c = (lo + hi) / 2
    o.data.transform(mathutils.Matrix.Translation(-c))
    o.location = c

# textures: 512 px
for img in bpy.data.images:
    if img.size[0] > TEX:
        img.scale(TEX, TEX * img.size[1] // img.size[0])

tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
lo, hi = bounds([o for o in bpy.data.objects if o.type == 'MESH'])
print('HERO tris', tris, 'size', tuple(round(v, 2) for v in (hi - lo)), 'scale', scale)
for o in bpy.data.objects:
    print('  ', o.name, len(o.data.polygons), tuple(round(v, 3) for v in o.location))

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_image_format='WEBP', export_apply=True,
                          export_yup=True, export_draco_mesh_compression_enable=False)
print('wrote', OUT, os.path.getsize(OUT))
