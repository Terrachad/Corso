# Corso: the avenue trees, stage 2. Review frames and impostors, Cycles on the CPU only.
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup --python tools/blender/plane_trees_render.py -- SHOT [--fast] [--only]
#
#   SHOT: single | fork | bark | limbs | row | lods | species | impostor-a | impostor-n | webp      [--strip k/n]
#
# The frames are rendered from the glb files plane_trees.py wrote, re-imported, with the same textures the app
# loads and the leaves cut out by an alpha test as the app cuts them: what is judged is the asset.
# The run refuses to start, and stops, when the machine's commit headroom is under the floor (no page file).
import bpy, os, sys, math, json, ctypes, threading, time
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import plane_trees as PT

ROOT = PT.ROOT; OUT = PT.OUT
REVIEW = os.path.join(ROOT, 'review')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SHOT = argv[0] if argv else 'single'
FAST = '--fast' in argv
ONLY = '--only' in argv
FLOOR_GB = 6.0
NEED_GB = float(argv[argv.index('--need') + 1]) if '--need' in argv else 1.5

class MEMSTAT(ctypes.Structure):
    _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong), ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong), ('ullTotalVirtual', ctypes.c_ulonglong),
                ('ullAvailVirtual', ctypes.c_ulonglong), ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
def headroom():
    m = MEMSTAT(); m.dwLength = ctypes.sizeof(m); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ullAvailPageFile / 2 ** 30
class PMC(ctypes.Structure):
    _fields_ = [('cb', ctypes.c_ulong), ('PageFaultCount', ctypes.c_ulong)] + [(n, ctypes.c_size_t) for n in (
        'PeakWorkingSetSize', 'WorkingSetSize', 'QuotaPeakPagedPoolUsage', 'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage',
        'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage', 'PrivateUsage')]
ctypes.windll.kernel32.GetCurrentProcess.restype = ctypes.c_void_p
ctypes.windll.psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
def own():
    """this process's peak commit, GB"""
    m = PMC(); m.cb = ctypes.sizeof(m)
    ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(m), m.cb)
    return m.PeakPagefileUsage / 2 ** 30
LOW = [99.0]
def own_now():
    m = PMC(); m.cb = ctypes.sizeof(m)
    ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(m), m.cb)
    return m.PrivateUsage / 2 ** 30
def guard():
    k = 0
    while True:
        h = headroom(); LOW[0] = min(LOW[0], h)
        k += 1
        if '--memlog' in argv and k % 10 == 0: print('mem: headroom %.2f own %.2f' % (h, own_now()), flush=True)
        if h < FLOOR_GB:
            print('STOP: commit headroom %.2f GB under the floor (this process peaked at %.2f GB)' % (h, own()), flush=True); os._exit(7)
        time.sleep(0.5)
h0 = headroom()
print('commit headroom at start: %.2f GB' % h0, flush=True)
if SHOT != 'webp' and h0 < FLOOR_GB + NEED_GB:
    print('NOT STARTED: needs %.1f GB over the %.1f GB floor' % (NEED_GB, FLOOR_GB), flush=True); os._exit(6)
threading.Thread(target=guard, daemon=True).start()
ctypes.windll.kernel32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)   # below normal

S = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)

def setup(w, h, samples):
    S.render.engine = 'CYCLES'
    S.cycles.device = 'CPU'
    S.cycles.samples = max(8, samples // 4) if FAST else samples
    S.cycles.use_adaptive_sampling = True; S.cycles.adaptive_threshold = 0.02
    S.cycles.use_denoising = False
    S.cycles.max_bounces = 5; S.cycles.diffuse_bounces = 2; S.cycles.glossy_bounces = 2; S.cycles.transmission_bounces = 3
    S.cycles.transparent_max_bounces = 48
    S.cycles.caustics_reflective = False; S.cycles.caustics_refractive = False
    S.cycles.sample_clamp_indirect = 6.0
    S.render.threads_mode = 'FIXED'; S.render.threads = 8
    S.render.resolution_x = w // 2 if FAST else w; S.render.resolution_y = h // 2 if FAST else h; S.render.resolution_percentage = 100
    S.render.image_settings.file_format = 'PNG'
    S.cycles.use_auto_tile = True; S.cycles.tile_size = 512

def img(name, colorspace):
    path = os.path.join(OUT, name)
    if not os.path.exists(path): path = path.replace('.png', '.webp')
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = colorspace
    return im

def bark_material(kind):
    m = bpy.data.materials.new('bark_' + kind); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    bsdf = N['Principled BSDF']
    uv = N.new('ShaderNodeTexCoord')
    # the app lays the bark twice over the uv (planeTrees.ts: repeat 2, 2); so does this
    twice = N.new('ShaderNodeVectorMath'); twice.operation = 'SCALE'; twice.inputs['Scale'].default_value = 2.0
    L.new(uv.outputs['UV'], twice.inputs[0])
    def tex(name, cs):
        t = N.new('ShaderNodeTexImage'); t.image = img(name, cs); L.new(twice.outputs[0], t.inputs['Vector']); return t
    ra, rn = tex('bark-rough.png', 'sRGB'), tex('bark-rough-n.png', 'Non-Color')
    if kind == 'plane':
        pa, pn = tex('bark-plane.png', 'sRGB'), tex('bark-plane-n.png', 'Non-Color')
        # the foot of the stem keeps its rough grey bark; it breaks up into the plates between 0.5 and 2 m
        # (heights in the tree's own space, as the app's shader reads them: a baked tree lies turned on its side)
        sep = N.new('ShaderNodeSeparateXYZ'); L.new(uv.outputs['Object'], sep.inputs[0])
        noise = N.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 2.2; noise.inputs['Detail'].default_value = 3
        L.new(uv.outputs['Object'], noise.inputs['Vector'])
        add = N.new('ShaderNodeMath'); add.operation = 'MULTIPLY_ADD'; add.inputs[1].default_value = 1.6; add.inputs[2].default_value = -0.8
        L.new(noise.outputs['Fac'], add.inputs[0])
        h = N.new('ShaderNodeMath'); h.operation = 'ADD'; L.new(sep.outputs['Z'], h.inputs[0]); L.new(add.outputs[0], h.inputs[1])
        mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.5; mr.inputs['From Max'].default_value = 1.9
        L.new(h.outputs[0], mr.inputs['Value'])
        mixa = N.new('ShaderNodeMixRGB'); mixn = N.new('ShaderNodeMixRGB')
        for mx, a, b in ((mixa, ra, pa), (mixn, rn, pn)):
            L.new(mr.outputs[0], mx.inputs['Fac']); L.new(a.outputs['Color'], mx.inputs['Color1']); L.new(b.outputs['Color'], mx.inputs['Color2'])
        ca, cn = mixa.outputs[0], mixn.outputs[0]
    else:
        ca, cn = ra.outputs['Color'], rn.outputs['Color']
    nm = N.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
    L.new(cn, nm.inputs['Color']); L.new(nm.outputs[0], bsdf.inputs['Normal'])
    L.new(ca, bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.86
    bsdf.inputs['Specular IOR Level'].default_value = 0.25
    return m

def leaf_material(kind):
    m = bpy.data.materials.new('leaf_' + kind); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    bsdf = N['Principled BSDF']; out = N['Material Output']
    ta = N.new('ShaderNodeTexImage'); ta.image = img('leaf-%s.png' % kind, 'sRGB')
    tb = N.new('ShaderNodeTexImage'); tb.image = img('leaf-%s-n.png' % kind, 'Non-Color')
    tb.image.alpha_mode = 'CHANNEL_PACKED'
    nm = N.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.8; L.new(tb.outputs['Color'], nm.inputs['Color'])
    L.new(ta.outputs['Color'], bsdf.inputs['Base Color']); L.new(nm.outputs[0], bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = 0.48; bsdf.inputs['Specular IOR Level'].default_value = 0.35
    # light through the blade: yellower than the light off it
    tr = N.new('ShaderNodeBsdfTranslucent')
    tint = N.new('ShaderNodeMixRGB'); tint.blend_type = 'MULTIPLY'; tint.inputs['Fac'].default_value = 1.0; tint.inputs['Color2'].default_value = (1.5, 1.35, 0.45, 1)
    L.new(ta.outputs['Color'], tint.inputs['Color1']); L.new(tint.outputs[0], tr.inputs['Color']); L.new(nm.outputs[0], tr.inputs['Normal'])
    fac = N.new('ShaderNodeMath'); fac.operation = 'MULTIPLY'; fac.inputs[1].default_value = 0.42; L.new(tb.outputs['Alpha'], fac.inputs[0])
    mix = N.new('ShaderNodeMixShader'); L.new(fac.outputs[0], mix.inputs[0]); L.new(bsdf.outputs[0], mix.inputs[1]); L.new(tr.outputs[0], mix.inputs[2])
    # the alpha test, as the app cuts the cards
    cut = N.new('ShaderNodeMath'); cut.operation = 'GREATER_THAN'; cut.inputs[1].default_value = 0.5; L.new(ta.outputs['Alpha'], cut.inputs[0])
    tp = N.new('ShaderNodeBsdfTransparent')
    mix2 = N.new('ShaderNodeMixShader'); L.new(cut.outputs[0], mix2.inputs[0]); L.new(tp.outputs[0], mix2.inputs[1]); L.new(mix.outputs[0], mix2.inputs[2])
    L.new(mix2.outputs[0], out.inputs['Surface'])
    return m

def normal_material(kind, leaf):
    """emits the object-space normal as a colour, cut out like the leaves"""
    m = bpy.data.materials.new('nrm_%s_%d' % (kind, leaf)); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    out = N['Material Output']; N.remove(N['Principled BSDF'])
    tc = N.new('ShaderNodeTexCoord')
    mad = N.new('ShaderNodeVectorMath'); mad.operation = 'MULTIPLY_ADD'; mad.inputs[1].default_value = (0.5, 0.5, 0.5); mad.inputs[2].default_value = (0.5, 0.5, 0.5)
    # (a card seen from behind is handed its normal turned to the eye: turn it back, the app lights by the card's own)
    geo = N.new('ShaderNodeNewGeometry')
    sign = N.new('ShaderNodeMath'); sign.operation = 'MULTIPLY_ADD'; sign.inputs[1].default_value = -2.0; sign.inputs[2].default_value = 1.0
    L.new(geo.outputs['Backfacing'], sign.inputs[0])
    own_n = N.new('ShaderNodeVectorMath'); own_n.operation = 'SCALE'
    L.new(tc.outputs['Normal'], own_n.inputs[0]); L.new(sign.outputs[0], own_n.inputs['Scale'])
    L.new(own_n.outputs[0], mad.inputs[0])
    em = N.new('ShaderNodeEmission'); L.new(mad.outputs[0], em.inputs['Color'])
    if leaf:
        ta = N.new('ShaderNodeTexImage'); ta.image = img('leaf-%s.png' % kind, 'sRGB')
        cut = N.new('ShaderNodeMath'); cut.operation = 'GREATER_THAN'; cut.inputs[1].default_value = 0.5; L.new(ta.outputs['Alpha'], cut.inputs[0])
        tp = N.new('ShaderNodeBsdfTransparent'); mix = N.new('ShaderNodeMixShader')
        L.new(cut.outputs[0], mix.inputs[0]); L.new(tp.outputs[0], mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs['Surface'])
    else:
        L.new(em.outputs[0], out.inputs['Surface'])
    return m

MATS = {}
def mats(kind):
    if kind not in MATS: MATS[kind] = (bark_material(kind), leaf_material(kind))
    return MATS[kind]

LIB = {}
def load(lod):
    """imports one level of detail; returns {variant: (wood object, leaf object)} hidden from render, to be copied"""
    if lod in LIB: return LIB[lod]
    name = (['only-near.glb', 'only-mid.glb', 'only-far.glb'] if ONLY else ['trees-near.glb', 'trees-mid.glb', 'trees-far.glb'])[lod]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, name))
    got = {}
    for o in set(bpy.data.objects) - before:
        if o.type != 'MESH': continue
        base = o.name.rsplit('_', 1)[0]; part = o.name.rsplit('_', 1)[1][:4]
        kind = 'lime' if base.startswith('lime') else 'plane'
        o.data.materials.clear(); o.data.materials.append(mats(kind)[0 if part == 'wood' else 1])
        for p in o.data.polygons: p.use_smooth = True
        got.setdefault(base, {})[part] = o
        o.hide_render = True; o.hide_viewport = True
    LIB[lod] = got
    return got

def place(lod, variant, x, y, rot=0.0, scale=1.0, matrix=None, parts=('wood', 'leaf')):
    out = []
    for part in parts:
        src = load(lod)[variant].get(part)
        if src is None: continue
        o = src.copy(); S.collection.objects.link(o); o.hide_render = False; o.hide_viewport = False
        if matrix is not None: o.matrix_world = matrix @ src.matrix_world
        else: o.matrix_world = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Scale(scale, 4) @ src.matrix_world
        out.append(o)
    return out

def box(name, lo, hi, color, rough=0.9):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object; o.name = name
    o.scale = (hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); o.location = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    o.data.materials.append(m)
    return o, m

def grain(m, scale, amount):
    """breaks a flat colour up a little, so the ground is not a card"""
    nt = m.node_tree; N = nt.nodes; L = nt.links; b = N['Principled BSDF']
    n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6
    geo = N.new('ShaderNodeNewGeometry'); L.new(geo.outputs['Position'], n.inputs['Vector'])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 1 - amount; mr.inputs['To Max'].default_value = 1 + amount
    L.new(n.outputs['Fac'], mr.inputs['Value'])
    mul = N.new('ShaderNodeMixRGB'); mul.blend_type = 'MULTIPLY'; mul.inputs['Fac'].default_value = 1; mul.inputs['Color1'].default_value = b.inputs['Base Color'].default_value
    L.new(mr.outputs[0], mul.inputs['Color2']); L.new(mul.outputs[0], b.inputs['Base Color'])

def sky(elev_deg, rot_deg, exposure=-3.4):
    w = bpy.data.worlds.new('sky'); S.world = w; w.use_nodes = True
    nt = w.node_tree; N = nt.nodes; L = nt.links
    t = N.new('ShaderNodeTexSky'); t.sky_type = 'NISHITA'
    t.sun_elevation = math.radians(elev_deg); t.sun_rotation = math.radians(rot_deg)
    t.air_density = 1.0; t.dust_density = 1.4; t.ozone_density = 1.0; t.sun_size = math.radians(0.9); t.sun_intensity = 1.0
    L.new(t.outputs[0], N['Background'].inputs['Color']); N['Background'].inputs['Strength'].default_value = 1.0
    S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = exposure

def camera(pos, target, lens, ortho=None):
    c = bpy.data.cameras.new('cam'); o = bpy.data.objects.new('cam', c); S.collection.objects.link(o); S.camera = o
    o.location = pos
    d = Vector(target) - Vector(pos)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    c.lens = lens; c.clip_end = 2000
    if ortho: c.type = 'ORTHO'; c.ortho_scale = ortho
    return o

def car(x, y, rot=0.0):
    o, m = box('car', (-0.8, -1.8, 0.0), (0.8, 1.8, 1.5), (0.05, 0.22, 0.08), 0.35)
    o.location = (x, y, 0.75); o.rotation_euler = (0, 0, rot)

def street(length0, length1, half_road=10.0, pavement=5.0, walls=True):
    _, m = box('road', (-half_road, length0, -0.3), (half_road, length1, 0.0), (0.045, 0.045, 0.048), 0.85); grain(m, 0.6, 0.25)
    for s in (-1, 1):
        a, b = sorted((s * half_road, s * (half_road + pavement)))
        _, m = box('pave', (a, length0, -0.3), (b, length1, 0.15), (0.30, 0.29, 0.27), 0.9); grain(m, 1.5, 0.12)
        if walls:
            y = length0; k = 0
            cols = [(0.62, 0.47, 0.25), (0.66, 0.60, 0.48), (0.58, 0.40, 0.24), (0.70, 0.62, 0.44)]
            while y < length1:
                wd = 16 + (k * 7) % 9; ht = 19 + (k * 5) % 5
                a, b = sorted((s * (half_road + pavement), s * (half_road + pavement + 12)))
                box('house', (a, y, 0), (b, min(length1, y + wd), ht), cols[(k + (s > 0)) % 4], 0.9)
                y += wd; k += 1

STRIP = [int(x) for x in argv[argv.index('--strip') + 1].split('/')] if '--strip' in argv else None
STRIPS = os.path.join(REVIEW, '_strips')

def render(name):
    """the whole frame, or with --strip k/n one horizontal band of it (bands are joined by plane_trees.py merge):
    a band is short enough to finish inside the windows of free memory this machine has"""
    path = os.path.join(REVIEW, name + ('-fast' if FAST else '') + '.png')
    if STRIP:
        k, n = STRIP
        os.makedirs(STRIPS, exist_ok=True)
        S.render.use_border = True; S.render.use_crop_to_border = True
        S.render.border_min_x = 0; S.render.border_max_x = 1; S.render.border_min_y = k / n; S.render.border_max_y = (k + 1) / n
        path = os.path.join(STRIPS, '%s-%d-%d.png' % (name, k, n))
    S.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    print('rendered %s in %.0f s, lowest headroom %.2f GB, own peak %.2f GB' % (path, time.time() - t0, LOW[0], own()), flush=True)

# ---------------------------------------------------------------------------------------------------- shots
# glTF's +x is Blender's +x, its z (along the street) Blender's -y: a tree's road side is +x here too.

def shot_single(variant='plane_free_a'):
    setup(1200, 1350, 112)
    sky(25, 128)
    _, m = box('ground', (-80, -80, -0.3), (80, 80, 0.0), (0.16, 0.15, 0.13), 0.9); grain(m, 0.8, 0.2)
    place(0, variant, 0, 0)
    car(6.0, -2.5, math.pi / 2 + 0.1)
    camera((7.0, -36.0, 1.7), (1.4, 0, 10.0), 48)
    render('trees-single' if variant == 'plane_free_a' else 'trees-single-' + variant)

def shot_fork():
    setup(1280, 960, 96)
    sky(25, 128)
    _, m = box('ground', (-80, -80, -0.3), (80, 80, 0.0), (0.16, 0.15, 0.13), 0.9); grain(m, 0.8, 0.2)
    place(0, 'plane_free_a', 0, 0)
    car(4.6, 1.0, 0.1)
    camera((4.4, -8.6, 1.7), (0.4, 0, 4.7), 24)
    render('trees-fork')

def shot_bark():
    """the stem from three metres, at eye height: the frame the bark is judged on"""
    setup(1100, 1400, 96)
    sky(25, 128)
    _, m = box('ground', (-80, -80, -0.3), (80, 80, 0.0), (0.16, 0.15, 0.13), 0.9); grain(m, 0.8, 0.2)
    place(0, 'plane_free_a', 0, 0)
    camera((1.5, -3.1, 1.6), (0.05, 0, 1.75), 30)
    render('trees-bark')

def shot_limbs(variant='plane_free_a'):
    """the bare wood about the thickest elbow of the scaffold, from four metres: the frame the limbs are judged on"""
    setup(1280, 960, 96)
    _, m = box('ground', (-80, -80, -0.3), (80, 80, 0.0), (0.16, 0.15, 0.13), 0.9); grain(m, 0.8, 0.2)
    place(0, variant, 0, 0, parts=('wood',))
    V = [v for v in PT.VARIANTS if v['name'] == variant][0]
    T = PT.grow(V, np.random.default_rng(V['seed']))
    k = max((i for i in np.nonzero(T['kink'])[0] if i < T['n_scaf']), key=lambda i: T['r'][i])
    p = T['P'][k]; t = Vector((p[0], -p[2], p[1]))          # the app's y up -> Blender's z up
    out = Vector((p[0], -p[2], 0)); out = out.normalized() if out.length > 0.3 else Vector((0.3, -1, 0)).normalized()
    side = Vector((-out.y, out.x, 0))
    camera(t + side * 4.2 + out * 1.6 + Vector((0, 0, -1.6)), t + Vector((0, 0, 0.5)), 32)
    # (the sun over the camera's shoulder: the wood is lit, not a silhouette)
    sun = side * 1.0 + out * 1.4
    sky(38, math.degrees(math.atan2(sun.x, sun.y)))
    render('trees-limbs' if variant == 'plane_free_a' else 'trees-limbs-' + variant)

def shot_row():
    setup(1600, 748, 72)
    # (the sun over the camera's shoulder and high enough to reach the roadway between the crowns)
    sky(44, 166, -3.0)
    street(-60, 240)
    names = ['plane_lean_a', 'plane_lean_b', 'plane_over_a', 'plane_lean_b', 'plane_lean_a', 'plane_over_b']
    k = 0
    for i in range(14):
        y = -8 + 10.5 * i
        lod = 0 if i < 6 else 1 if i < 12 else 2
        for s in (-1, 1):
            v = names[(i * 2 + (s > 0) + (i // 3)) % len(names)] if not ONLY else list(load(0).keys())[0]
            sc = 0.96 + 0.2 * ((k * 0.618) % 1.0); k += 1
            place(lod, v, s * 11.2, y, 0.0 if s < 0 else math.pi, sc)
    car(1.8, 0, 0.0)
    camera((1.8, -19, 6.0), (1.2, 9.0, 1.6), 22)
    render('trees-row')

def shot_lods():
    setup(1800, 700, 64)
    sky(25, 128)
    _, m = box('ground', (-200, -200, -0.3), (200, 200, 0.0), (0.16, 0.15, 0.13), 0.9); grain(m, 0.8, 0.2)
    v = 'plane_free_a'
    for lod in range(3):
        place(lod, v, (lod - 1) * 23.0, 0)
    camera((0, -86, 3.0), (0, 0, 10.2), 50)
    render('trees-lods')

def shot_species():
    setup(1800, 800, 64)
    sky(25, 128)
    _, m = box('ground', (-200, -200, -0.3), (200, 200, 0.0), (0.16, 0.15, 0.13), 0.9); grain(m, 0.8, 0.2)
    names = [n for n in ('plane_free_b', 'plane_over_a', 'plane_young', 'lime_a', 'lime_b') if n in load(0)]
    x = -42
    for n in names:
        place(0, n, x, 0); car(x + 4.5, -3.0, 0.1); x += 21
    camera((0, -84, 2.2), (0, 0, 9.6), 40)
    render('trees-species')

def shot_impostor(normals):
    """every variant from eight sides and from above, one orthographic frame; a second frame of normals"""
    variants = sorted(load(0).keys())
    FR = 192; CELL = 24.0; HC = 11.5; ELEV = math.radians(12)
    nv = len(variants); cols = 3; rows = (nv + cols - 1) // cols
    W = cols * 3; Hh = rows * 3
    setup(W * FR, Hh * FR, 96)
    S.render.resolution_x = W * FR; S.render.resolution_y = Hh * FR
    S.render.film_transparent = True
    S.cycles.filter_width = 1.0
    w = bpy.data.worlds.new('flat'); S.world = w; w.use_nodes = True
    # (an even white sky, 2.2 times over: deep in a crown a leaf sees a quarter of it, and the baked colour is used as
    # the card's own colour under the app's sun; at 1.0 the cards stood four times darker than the far level's leaves)
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0 if normals else 2.2
    S.view_settings.view_transform = 'Standard'; S.view_settings.look = 'None'; S.view_settings.exposure = 0
    frames = []
    objs = []
    for vi, v in enumerate(variants):
        bx = (vi % cols) * 3; by = (vi // cols) * 3
        fr = []
        for k in range(9):
            cx = (bx + k % 3 + 0.5) * CELL; cy = -(by + k // 3 + 0.5) * CELL      # image rows run down
            if k < 8:
                phi = k * math.pi / 4
                b = Vector((math.cos(phi) * math.cos(ELEV), math.sin(phi) * math.cos(ELEV), math.sin(ELEV)))
                r = Vector((0, 0, 1)).cross(b).normalized(); u = b.cross(r)
            else:
                b = Vector((0, 0, 1)); r = Vector((1, 0, 0)); u = Vector((0, 1, 0))
            R = Matrix((r, u, b)).to_4x4()
            centre = Vector((0, 0, HC)) if k < 8 else Vector((0, 0, 0))
            M = Matrix.Translation((cx, cy, 0)) @ R @ Matrix.Translation(-centre)
            objs += place(0, v, 0, 0, matrix=M)
            fr.append(dict(u=(bx + k % 3) / W, v=(by + k // 3) / Hh))
        frames.append(dict(name=v, frames=fr))
    camera((W * CELL / 2, -Hh * CELL / 2, 200), (W * CELL / 2, -Hh * CELL / 2, 0), 50, ortho=max(W, Hh) * CELL)
    S.camera.rotation_euler = (0, 0, 0)
    S.render.image_settings.color_mode = 'RGBA'
    os.makedirs(STRIPS, exist_ok=True)
    json.dump(dict(W=W, H=Hh, frame=FR, metres=CELL, centreHeight=HC, variants=frames), open(os.path.join(STRIPS, 'impostor-layout.json'), 'w'))
    if normals:
        nm = {}
        for parts in load(0).values():
            for part, src in parts.items():
                kind = 'lime' if src.name.startswith('lime') else 'plane'
                key = (kind, part == 'leaf')
                if key not in nm: nm[key] = normal_material(*key)
                src.data.materials.clear(); src.data.materials.append(nm[key])
        S.view_settings.view_transform = 'Raw'
        S.cycles.samples = 24
    render('impostor-n' if normals else 'impostor-a')

def shot_webp():
    for n in ('bark-plane', 'bark-plane-n', 'bark-rough', 'bark-rough-n'):
        im = bpy.data.images.load(os.path.join(OUT, n + '.png'))
        im.file_format = 'WEBP'
        im.save(filepath=os.path.join(OUT, n + '.webp'), quality=92)
        print(n, os.path.getsize(os.path.join(OUT, n + '.webp')) // 1024, 'KB', flush=True)

if SHOT.startswith('single'):
    shot_single(argv[argv.index('--variant') + 1] if '--variant' in argv else 'plane_free_a')
else:
    dict(fork=shot_fork, bark=shot_bark, limbs=lambda: shot_limbs(argv[argv.index('--variant') + 1] if '--variant' in argv else 'plane_free_a'), row=shot_row, lods=shot_lods, species=shot_species, webp=shot_webp, **{'impostor-a': lambda: shot_impostor(False), 'impostor-n': lambda: shot_impostor(True)})[SHOT]()
print('done, lowest commit headroom %.2f GB' % LOW[0], flush=True)
