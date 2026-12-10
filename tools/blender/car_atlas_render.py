# Judging renders of the atlas cars (car_atlas.py) in a warm, low sun like the app's `sera`: near, mid and far
# side by side, or one level close, beside the classic file for comparison. Cycles on the CPU, low samples.
#   blender -b --factory-startup --python tools/blender/car_atlas_render.py -- <name> <out.png> [--view side|front|rear|top|lods] [--tint r,g,b] [--classic] [--res 1280] [--faces]
# --faces paints back faces magenta: the app draws these cars single-sided, so any magenta seen from outside is a hole.
import bpy, os, sys, math, mathutils

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
A = sys.argv[sys.argv.index('--') + 1:]
NAME, OUT = A[0], A[1]
if not os.path.isabs(OUT):
    OUT = os.path.join(ROOT, OUT)
def opt(k, d):
    return A[A.index(k) + 1] if k in A else d
VIEW = opt('--view', 'lods')
TINT = tuple(float(v) for v in opt('--tint', '0.55,0.06,0.05').split(','))
RES = int(opt('--res', '1280'))
CLASSIC = '--classic' in A
FACES = '--faces' in A
CARS = os.path.join(ROOT, 'public', 'models', 'cars')

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = int(opt('--samples', '48')); sc.cycles.use_denoising = True
sc.render.threads_mode = 'FIXED'; sc.render.threads = max(2, (os.cpu_count() or 4) // 2)
sc.render.resolution_x = RES; sc.render.resolution_y = int(RES * 0.5)
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'

# a low, warm winter sun and a clear sky
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
sky = w.node_tree.nodes.new('ShaderNodeTexSky'); sky.sky_type = 'NISHITA'
sky.sun_elevation = math.radians(22); sky.sun_rotation = math.radians(float(opt('--sun', '215'))); sky.sun_intensity = 0.35
sky.air_density = 1.6; sky.dust_density = 2.2; sky.ozone_density = 1.0
bg = w.node_tree.nodes['Background']; bg.inputs[1].default_value = 0.22
w.node_tree.links.new(sky.outputs[0], bg.inputs[0])

# the street: worn tarmac, a kerb and a pale wall behind, so paint and glass have something to mirror
def flat(name, col, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    return m
bpy.ops.mesh.primitive_plane_add(size=200); bpy.context.active_object.data.materials.append(flat('tarmac', (0.055, 0.055, 0.058), 0.85))
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 9, 7)); wall = bpy.context.active_object
wall.scale = (120, 0.4, 14); wall.data.materials.append(flat('wall', (0.62, 0.5, 0.33), 0.9))
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -16, 7)); wall2 = bpy.context.active_object
wall2.scale = (120, 0.4, 14); wall2.data.materials.append(flat('wall2', (0.5, 0.42, 0.34), 0.9))
wall2.visible_camera = False

def image(path, srgb):
    p = path + '.webp' if os.path.exists(path + '.webp') else path + '.png'
    im = bpy.data.images.load(p); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return im

def paint(stem, coat):
    """The app's car material (src/render/models/atlasCar.ts) as closely as Cycles has it."""
    m = bpy.data.materials.new('paint'); m.use_nodes = True; nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    base = nt.nodes.new('ShaderNodeTexImage'); base.image = image(stem + '.base', True)
    fx = nt.nodes.new('ShaderNodeTexImage'); fx.image = image(stem + '.fx', False)
    mask = nt.nodes.new('ShaderNodeTexImage'); mask.image = image(stem + '.mask', False)
    sf = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(fx.outputs[0], sf.inputs[0])
    sm = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(mask.outputs[0], sm.inputs[0])
    tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'
    nt.links.new(sm.outputs[0], tint.inputs[0]); nt.links.new(base.outputs[0], tint.inputs[6]); tint.inputs[7].default_value = (*TINT, 1)
    # occlusion darkens the ambient only in the app; here it is laid lightly into the colour
    ao = nt.nodes.new('ShaderNodeMix'); ao.data_type = 'RGBA'; ao.blend_type = 'MULTIPLY'; ao.inputs[0].default_value = 0.35
    nt.links.new(tint.outputs[2], ao.inputs[6]); nt.links.new(sf.outputs[0], ao.inputs[7])
    nt.links.new(ao.outputs[2], b.inputs['Base Color'])
    nt.links.new(sf.outputs[1], b.inputs['Roughness']); nt.links.new(sf.outputs[2], b.inputs['Metallic'])
    if coat:
        cw = nt.nodes.new('ShaderNodeMath'); cw.operation = 'MULTIPLY'; cw.inputs[1].default_value = 0.6
        nt.links.new(sm.outputs[0], cw.inputs[0]); nt.links.new(cw.outputs[0], b.inputs['Coat Weight']); b.inputs['Coat Roughness'].default_value = 0.22
    nt.links.new(base.outputs[0], b.inputs['Emission Color'])
    k = nt.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = 0.04
    nt.links.new(sm.outputs[1], k.inputs[0]); nt.links.new(k.outputs[0], b.inputs['Emission Strength'])
    if not FACES:
        # the app draws these cars single-sided: a face seen from behind is not there (the cabin's lining is seen
        # from inside only, through the glass)
        geo = nt.nodes.new('ShaderNodeNewGeometry'); mix = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent')
        nt.links.new(geo.outputs['Backfacing'], mix.inputs[0]); nt.links.new(b.outputs[0], mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], nt.nodes['Material Output'].inputs[0])
    if FACES:
        geo = nt.nodes.new('ShaderNodeNewGeometry'); mix = nt.nodes.new('ShaderNodeMixShader'); em = nt.nodes.new('ShaderNodeEmission')
        em.inputs[0].default_value = (1, 0, 1, 1); em.inputs[1].default_value = 3
        nt.links.new(geo.outputs['Backfacing'], mix.inputs[0]); nt.links.new(b.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], nt.nodes['Material Output'].inputs[0])
    return m

def glass(col, alpha):
    m = bpy.data.materials.new('glass'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = 0.03; b.inputs['Alpha'].default_value = alpha
    return m

def top(o):
    while o.parent: o = o.parent
    return o

def load(level, x):
    """One level of the atlas car at x along the street; returns its objects."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CARS, NAME + ('.glb' if CLASSIC else '.atlas.glb')))
    objs = [o for o in bpy.data.objects if o not in before]
    stem = os.path.join(CARS, NAME)
    near_m, mid_m, far_m = (None, None, None) if CLASSIC else (paint(stem, True), paint(stem + '.mid', True), paint(stem + '.far', False))
    for o in objs:
        if o.type != 'MESH':
            continue
        n = top(o).name if CLASSIC else o.name
        if CLASSIC:
            show = (n == 'far') if level == 'far' else (n == 'mid' or n.startswith('wheel_')) if level == 'mid' else n not in ('mid', 'far')
        else:
            show = n.startswith('far') if level == 'far' else n.startswith('mid_') if level == 'mid' else (n.startswith('near_') or n.startswith('wheel_'))
        if not show:
            o.hide_render = True; continue
        if not CLASSIC:
            o.data.materials.clear()
            if n.startswith('near_window'): o.data.materials.append(glass((0.0033, 0.0048, 0.006), 0.6))
            elif n.startswith('near_lens'): o.data.materials.append(glass((1, 1, 1), 0.2))
            elif n.startswith('near_red'): o.data.materials.append(glass((0.27, 0.006, 0.006), 0.6))
            else: o.data.materials.append(far_m if level == 'far' else mid_m if level == 'mid' else near_m)
        else:
            for m in o.data.materials:
                b = m.node_tree.nodes.get('Principled BSDF') if m and m.use_nodes else None
                if b and re_paint.search(m.name):
                    b.inputs['Base Color'].default_value = (*TINT, 1) if not b.inputs['Base Color'].is_linked else b.inputs['Base Color'].default_value
    for o in objs:
        if not o.parent:
            o.location.x += x
    return objs

import re
re_paint = re.compile(r'livrea|pintura|color\.0|paint|body', re.I)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
def look(frm, to, lens):
    cam.location = frm; cam.data.lens = lens
    cam.rotation_euler = (mathutils.Vector(to) - mathutils.Vector(frm)).to_track_quat('-Z', 'Y').to_euler()

if VIEW == 'lods':
    for i, lv in enumerate(('near', 'mid', 'far')):
        load(lv, (i - 1) * 5.2)
    look((2.5, -17.5, 2.6), (0, 0, 0.6), 44)
elif VIEW == 'lods-rear':
    for i, lv in enumerate(('near', 'mid', 'far')):
        load(lv, (i - 1) * 5.2)
    look((-11.5, -14.5, 2.6), (0, 0, 0.6), 44)
else:
    load(opt('--level', 'near'), 0)
    d = float(opt('--dist', '6'))
    frm = {'side': (0.6, -d, 1.5), 'front': (d * 0.8, -d * 0.55, 1.5), 'rear': (-d * 0.8, -d * 0.55, 1.6), 'top': (0.5, -d * 0.5, d * 0.8), 'left': (0.6, d, 1.5), 'low': (d * 0.7, -d * 0.7, 0.5)}[VIEW]
    look(frm, (0, 0, 0.65), float(opt('--lens', '42')))
    if VIEW == 'left':
        wall.hide_render = True
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('rendered', OUT)
