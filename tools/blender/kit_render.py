# Judging render of the street kit (furniture.py --kit): its parts in a row on a pavement, in a low warm sun, with
# the atlas on them as the app's material has it. Cycles on the CPU, low samples.
#   blender -b --factory-startup --python tools/blender/kit_render.py -- <out.png> [--only name,name] [--res 1800] [--samples 32]
#   --tiles 3: each part alone from 3 m, written as <out>_<part>.png; --dist 10: the row from 10 m; --far: the far copies
#   --stem v2/street-kit2: another kit's files; --tint rrggbb: a paint laid where its mask's blue says; --turn 35: every part turned
import bpy, os, sys, math, mathutils

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
A = sys.argv[sys.argv.index('--') + 1:]
OUT = A[0] if os.path.isabs(A[0]) else os.path.join(ROOT, A[0])
def opt(k, d):
    return A[A.index(k) + 1] if k in A else d
ONLY = [n for n in opt('--only', '').split(',') if n]
RES = int(opt('--res', '1800'))
STEM = opt('--stem', 'street-kit'); TINT = opt('--tint', ''); TURN = float(opt('--turn', '0'))
M = os.path.join(ROOT, 'public', 'models')

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = int(opt('--samples', '32')); sc.cycles.use_denoising = True
sc.render.threads_mode = 'FIXED'; sc.render.threads = max(2, (os.cpu_count() or 4) // 2)
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
sky = w.node_tree.nodes.new('ShaderNodeTexSky'); sky.sky_type = 'NISHITA'
sky.sun_elevation = math.radians(28); sky.sun_rotation = math.radians(215); sky.sun_intensity = 0.35
sky.air_density = 1.6; sky.dust_density = 2.2
bg = w.node_tree.nodes['Background']; bg.inputs[1].default_value = 0.22
w.node_tree.links.new(sky.outputs[0], bg.inputs[0])

def flat(name, col, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    return m
bpy.ops.mesh.primitive_plane_add(size=400); bpy.context.active_object.data.materials.append(flat('paving', (0.3, 0.28, 0.25), 0.85))
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 14, 7)); wall = bpy.context.active_object
wall.scale = (200, 0.4, 14); wall.data.materials.append(flat('wall', (0.62, 0.5, 0.33), 0.9))

def image(name, srgb):
    im = bpy.data.images.load(os.path.join(M, f'{STEM}.{name}.webp')); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return im
m = bpy.data.materials.new('kit'); m.use_nodes = True; nt = m.node_tree
b = nt.nodes['Principled BSDF']
base = nt.nodes.new('ShaderNodeTexImage'); base.image = image('base', True)
fx = nt.nodes.new('ShaderNodeTexImage'); fx.image = image('fx', False)
mask = nt.nodes.new('ShaderNodeTexImage'); mask.image = image('mask', False)
sf = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(fx.outputs[0], sf.inputs[0])
sm = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(mask.outputs[0], sm.inputs[0])
ao = nt.nodes.new('ShaderNodeMix'); ao.data_type = 'RGBA'; ao.blend_type = 'MULTIPLY'; ao.inputs[0].default_value = 0.6
nt.links.new(base.outputs[0], ao.inputs[6]); nt.links.new(sf.outputs[0], ao.inputs[7])
last = ao.outputs[2]
if TINT:
    c = [int(TINT[i:i + 2], 16) / 255 for i in (0, 2, 4)]; c = [(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) / 0.74 for v in c]
    tm = nt.nodes.new('ShaderNodeMix'); tm.data_type = 'RGBA'; tm.blend_type = 'MULTIPLY'; tm.inputs[7].default_value = (*c, 1)
    nt.links.new(sm.outputs[2], tm.inputs[0]); nt.links.new(last, tm.inputs[6]); last = tm.outputs[2]
nt.links.new(last, b.inputs['Base Color'])
nt.links.new(sf.outputs[1], b.inputs['Roughness']); nt.links.new(sf.outputs[2], b.inputs['Metallic'])
nt.links.new(sm.outputs[1], b.inputs['Alpha'])
nt.links.new(base.outputs[0], b.inputs['Emission Color'])
k = nt.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = 0.12
nt.links.new(sm.outputs[0], k.inputs[0]); nt.links.new(k.outputs[0], b.inputs['Emission Strength'])

bpy.ops.import_scene.gltf(filepath=os.path.join(M, STEM + '.glb'))
parts = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in ('Plane', 'Cube')]
if ONLY:
    for o in parts:
        if o.name not in ONLY: bpy.data.objects.remove(o)
    parts = [o for o in bpy.data.objects if o.type == 'MESH' and o.name in ONLY]
FAR = '--far' in A
if not ONLY:
    for o in parts:
        if o.name.endswith('__far') != FAR: bpy.data.objects.remove(o)
    parts = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in ('Plane', 'Cube')]
parts.sort(key=lambda o: o.name)
order = ['bollard', 'panettone', 'bin', 'rack', 'sign_stop', 'sign_precedenza', 'sign_sosta', 'sign_pedoni', 'sign_trenta', 'sign_dritto', 'signal', 'edicola', 'shelter', 'tram_pole', 'lampione', 'hung_lamp']
parts.sort(key=lambda o: order.index(o.name) if o.name in order else 99)
x = 0.0
for o in parts:
    o.data.materials.clear(); o.data.materials.append(m)
    lo = min((o.matrix_world @ mathutils.Vector(c)).x for c in o.bound_box); hi = max((o.matrix_world @ mathutils.Vector(c)).x for c in o.bound_box)
    o.location.x += x - lo
    if o.name == 'hung_lamp': o.location.z += 6.5
    # (the signs and the signal show their faces to the camera)
    if TURN: o.rotation_mode = 'XYZ'; o.rotation_euler.z += math.radians(TURN)
    if o.name.startswith('sign') or o.name == 'signal': o.rotation_mode = 'XYZ'; o.rotation_euler.z += math.radians(70)
    x += (hi - lo) + 0.9
TILES = float(opt('--tiles', '0')); DIST = float(opt('--dist', '0'))
if TILES:
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 36; sc.render.resolution_x = RES; sc.render.resolution_y = int(RES * 0.7)
    for o in parts: o.hide_render = True
    for o in parts:
        o.hide_render = False
        bb = [o.matrix_world @ mathutils.Vector(c) for c in o.bound_box]
        to = mathutils.Vector((sum(v.x for v in bb) / 8, sum(v.y for v in bb) / 8, min(1.0, max(v.z for v in bb) * 0.5)))
        frm = to + mathutils.Vector((-0.42, -0.86, 0.0)) * TILES; frm.z = 1.25
        cam.location = frm; cam.rotation_euler = (to - frm).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.splitext(OUT)[0] + '_' + o.name + '.png'
        bpy.ops.render.render(write_still=True)
        o.hide_render = True
    sys.exit(0)
tall = any(o.name in ('tram_pole', 'lampione', 'hung_lamp') for o in parts)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
h = 9.5 if tall else 3.2
d = max(x * 0.8, h * 1.5) + 3
frm = mathutils.Vector((x / 2 - d * 0.12, -d, h * 0.42 + 1.0)); to = mathutils.Vector((x / 2, 0, h * 0.42))
if DIST: frm = mathutils.Vector((x / 2 - DIST * 0.3, -DIST, 1.25)); to = mathutils.Vector((x / 2, 0, 0.6))
cam.location = frm; cam.data.lens = 40
cam.rotation_euler = (to - frm).to_track_quat('-Z', 'Y').to_euler()
sc.render.resolution_x = RES; sc.render.resolution_y = int(RES * (0.6 if tall else 0.36))
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('rendered', OUT)
