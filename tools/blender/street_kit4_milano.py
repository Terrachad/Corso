# Corso: the fourth street kit's Milan set, modelled here: what the city itself sets out on its pavements.
#
#   bin        the grey-green litter bin on its foot, hooded          bollard    the dark green cast-iron post
#   panettone  the concrete dome that keeps cars off a pavement        vedovella  the green drinking fountain, brass dragon's head
#   palina     a stop's pole: orange flag, the lines, the timetable    shelter    a stop's shelter: frame, bench, roof, route board
#   dock       a hire-bicycle stand on its rail                        dock_totem the station's terminal
#   aframe     a bar's chalkboard                                      planter    a cor-ten box with a clipped hedge of box
#   vase       a terracotta pot with a bay tree                        bench      the green slatted bench on cast-iron ends
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/street_kit4_milano.py -- [--only name,name] [--bake 4096] [--out <folder>]
#
# Writes <out>/street-kit4-milano.raw.glb and .base/.fx/.mask.webp (packed into public/models/v2 by
# ../corso-assets/street-kit4/tools/pack.sh). Three levels a part: `<name>`, `<name>__far`, `<name>__far2`.
# A part's front looks to +X (a bench's and a shelter's length lies as the older kits' did: see each); it stands on
# z = 0 and a post goes 12 cm into the pavement. The finishes are worked out in the materials below (paint worn at
# the edges, rain streaks, dirt toward the ground, dust on what faces up) and baked with the occlusion; nothing here
# takes a copy's colour, and the mask's red is 0. The shelter's panes are left out: the kits' material has no glass
# in a batch, and a pane drawn solid reads as a wall.
import bpy, bmesh, os, sys, math, json, random
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
A = sys.argv[sys.argv.index('--') + 1:]
def opt(k, d): return A[A.index(k) + 1] if k in A else d
OUT = opt('--out', os.path.abspath(os.path.join(ROOT, '..', 'corso-assets', 'street-kit4', 'view')))
ONLY = [n for n in opt('--only', '').split(',') if n]
BAKE = int(opt('--bake', '4096'))

bpy.ops.wm.read_factory_settings(use_empty=True)
import car_atlas as ca
import kitprims as kp
np = ca.np
SC = bpy.context.scene
SPACE, ROW = 6.0, 9.0
R = math.radians

# ---- the finishes
def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

OUTS = {}
def finish(name, col, rough, metal=0.0, col2=None, wear=0.0, chip=((0.16, 0.09, 0.05), 0.8, 0.0), grime=0.5, streak=0.3, mottle=0.12, spots=0.0, spotcol=(0.2, 0.1, 0.04), dust=0.14, grain=None):
    """A material whose colour, roughness and metalness are worked out from where a point is: mottled, streaked down
    its uprights, dirty toward the ground, dusty on top, its paint chipped at the edges (`wear`) to `chip`.
    `grain`: (x, y, z) scales of a second, drawn-out mottle (wood, brushed steel)."""
    col = lin(col) if isinstance(col, int) else col; col2 = (lin(col2) if isinstance(col2, int) else col2) or tuple(c * 0.8 for c in col)
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    N = nt.nodes.new; L = nt.links.new
    def val(v):
        if isinstance(v, bpy.types.NodeSocket): return v
        n = N('ShaderNodeValue') if not isinstance(v, tuple) else N('ShaderNodeRGB')
        n.outputs[0].default_value = v if not isinstance(v, tuple) else (*v, 1); return n.outputs[0]
    def mth(op, a, b=None, c=None):
        n = N('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None: continue
            if isinstance(v, bpy.types.NodeSocket): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[0]
    def ss(v, lo, hi, a=0.0, b=1.0):
        n = N('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP'; L(v, n.inputs[0])
        n.inputs[1].default_value = lo; n.inputs[2].default_value = hi; n.inputs[3].default_value = a; n.inputs[4].default_value = b
        return n.outputs[0]
    def mix(f, a, b):
        n = N('ShaderNodeMix'); n.data_type = 'RGBA'
        if isinstance(f, bpy.types.NodeSocket): L(f, n.inputs[0])
        else: n.inputs[0].default_value = f
        L(val(a), n.inputs[6]); L(val(b), n.inputs[7]); return n.outputs[2]
    def noise(scale, detail=3.0, vec=None, rough=0.55):
        n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
        L(vec or pos, n.inputs['Vector']); return n.outputs['Fac']
    geo = N('ShaderNodeNewGeometry'); pos = geo.outputs['Position']
    sep = N('ShaderNodeSeparateXYZ'); L(pos, sep.inputs[0])
    sepn = N('ShaderNodeSeparateXYZ'); L(geo.outputs['Normal'], sepn.inputs[0])
    big, fine, mid = noise(3.2, 3), noise(52, 4), noise(15, 3)
    sm = N('ShaderNodeVectorMath'); sm.operation = 'MULTIPLY'; L(pos, sm.inputs[0]); sm.inputs[1].default_value = (26, 26, 1.1)
    run = noise(1.0, 2, sm.outputs[0])
    c = mix(ss(big, 0.35, 0.68), col, col2)
    c = mix(ss(fine, 0.2, 0.8, 0.0, mottle * 2.2), c, (0.02, 0.018, 0.015))
    if grain:
        gm = N('ShaderNodeVectorMath'); gm.operation = 'MULTIPLY'; L(pos, gm.inputs[0]); gm.inputs[1].default_value = grain
        g = noise(1.0, 4, gm.outputs[0], 0.7)
        c = mix(ss(g, 0.3, 0.75, 0.0, 0.55), c, tuple(v * 0.45 for v in col))
    # rain's streaks, on what stands upright
    up = mth('ABSOLUTE', sepn.outputs[2])
    c = mix(mth('MULTIPLY', ss(run, 0.52, 0.8, 0.0, streak), ss(up, 0.3, 0.7, 1.0, 0.0)), c, tuple(v * 0.3 for v in col))
    if spots:
        c = mix(ss(noise(7.5, 5, None, 0.7), 0.66, 0.76, 0.0, spots), c, spotcol)
    # the edges: a rounded normal against the face's own says where one is
    rough_s, metal_s = val(rough), val(metal)
    if wear:
        bev = N('ShaderNodeBevel'); bev.samples = 6; bev.inputs['Radius'].default_value = 0.009
        dot = N('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; L(bev.outputs[0], dot.inputs[0]); L(geo.outputs['Normal'], dot.inputs[1])
        edge = ss(dot.outputs['Value'], 0.93, 0.995, 1.0, 0.0)
        ch = mth('MULTIPLY', edge, ss(noise(38, 3), 0.4, 0.56, 0.0, min(1.0, wear * 2.2)))
        ch = mth('MAXIMUM', ch, ss(mth('MULTIPLY', fine, mid), 0.5 - wear * 0.12, 0.56 - wear * 0.1, 0.0, wear))
        c = mix(ch, c, chip[0]); rough_s = mix(ch, rough_s, chip[1]); metal_s = mix(ch, metal_s, chip[2])
    # dirt toward the ground and in the splash of the pavement, dust on what faces up
    low = mth('MULTIPLY', ss(sep.outputs[2], 0.0, 0.5, 1.0, 0.0), ss(big, 0.2, 0.9, 0.35, 1.0))
    low = mth('MULTIPLY', low, grime)
    c = mix(low, c, (0.085, 0.07, 0.055))
    top = mth('MULTIPLY', ss(sepn.outputs[2], 0.55, 0.95), dust)
    c = mix(mth('MULTIPLY', top, ss(mid, 0.2, 0.8, 0.4, 1.0)), c, (0.3, 0.27, 0.23))
    rough_s = mth('MINIMUM', mth('ADD', mth('ADD', rough_s, mth('MULTIPLY', mth('SUBTRACT', fine, 0.5), 0.22)), mth('MULTIPLY', mth('ADD', low, top), 0.3)), 1.0)
    metal_s = mth('MULTIPLY', metal_s, mth('SUBTRACT', 1.0, mth('MULTIPLY', mth('ADD', low, top), 0.6)))
    em = N('ShaderNodeEmission'); out = N('ShaderNodeOutputMaterial'); L(em.outputs[0], out.inputs[0])
    props = N('ShaderNodeCombineColor'); props.inputs[0].default_value = 1.0; L(rough_s, props.inputs[1]); L(metal_s, props.inputs[2])
    OUTS[name] = (nt, em, c, props.outputs[0])
    kp.MATS[name] = m
    return m

GREEN = 0x1f3a2a   # the cast iron's dark green
finish('iron', GREEN, 0.5, 0.0, 0x183024, wear=0.5, chip=((0.1, 0.055, 0.035), 0.85, 0.0), streak=0.35, spots=0.5)
finish('amsa', 0x5d6a5e, 0.5, 0.0, 0x56645a, wear=0.4, chip=((0.3, 0.3, 0.29), 0.5, 0.0), streak=0.5, grime=0.7)
finish('bag', 0x0e0e0f, 0.45, 0.0, grime=0.0, streak=0.0, dust=0.0)
finish('label', 0xdcd9cf, 0.6, 0.0, 0xc9c5b8, wear=0.25, chip=((0.3, 0.33, 0.3), 0.6, 0.0), streak=0.5)
finish('concrete', 0x9b968c, 0.92, 0.0, 0x868077, wear=0.7, chip=((0.42, 0.4, 0.37), 0.95, 0.0), streak=0.7, grime=0.9, mottle=0.2, spots=0.7, spotcol=(0.1, 0.11, 0.07))
finish('brass', 0xa98a45, 0.35, 0.92, 0x7d6a3a, wear=0.3, chip=((0.12, 0.2, 0.16), 0.8, 0.0), streak=0.3, grime=0.2, spots=0.6, spotcol=(0.08, 0.17, 0.14))
finish('granite', 0x8d8a86, 0.7, 0.0, 0x77736f, streak=0.4, grime=0.9, mottle=0.3, spots=0.5, spotcol=(0.09, 0.1, 0.07))
finish('wet', 0x1a1c1b, 0.15, 0.0, grime=0.0, streak=0.0, dust=0.0)
finish('galv', 0x9a9d9f, 0.45, 0.85, 0x85898c, streak=0.4, grime=0.5, mottle=0.2, spots=0.25, spotcol=(0.25, 0.13, 0.06))
finish('steel', 0x3a3f41, 0.5, 0.0, 0x33383a, wear=0.35, chip=((0.45, 0.45, 0.45), 0.45, 0.85), streak=0.4)
finish('atm', 0xe8721c, 0.45, 0.0, 0xdf6a18, wear=0.25, chip=((0.5, 0.5, 0.5), 0.5, 0.8), streak=0.35, grime=0.3)
finish('white', 0xe6e3da, 0.5, 0.0, 0xd8d4c8, wear=0.15, chip=((0.4, 0.4, 0.4), 0.5, 0.6), streak=0.45, grime=0.4)
finish('ink', 0x17191b, 0.6, 0.0, streak=0.1, grime=0.2, dust=0.1)
finish('screen', 0x0b0d10, 0.08, 0.0, streak=0.05, grime=0.1, dust=0.05, mottle=0.02)
finish('paper', 0xe9e4d4, 0.75, 0.0, 0xddd6c2, streak=0.5, grime=0.3, spots=0.2, spotcol=(0.5, 0.42, 0.28))
finish('roof', 0x4a4f50, 0.6, 0.0, 0x3f4445, streak=0.2, grime=0.2, dust=0.8, spots=0.5, spotcol=(0.2, 0.2, 0.13))
finish('wood', 0x8a6a45, 0.72, 0.0, 0x70532f, wear=0.3, chip=((0.5, 0.42, 0.3), 0.85, 0.0), streak=0.3, grain=(3, 60, 60))
finish('woodv', 0x8a6a45, 0.72, 0.0, 0x70532f, wear=0.3, chip=((0.5, 0.42, 0.3), 0.85, 0.0), streak=0.3, grain=(60, 60, 3))
finish('slat', 0x2a4a35, 0.55, 0.0, 0x234030, wear=0.75, chip=((0.36, 0.27, 0.17), 0.85, 0.0), streak=0.2, grain=(70, 3, 70))
finish('board', 0x121514, 0.8, 0.0, 0x191c1b, streak=0.1, grime=0.3, mottle=0.2, spots=0.6, spotcol=(0.12, 0.12, 0.115), dust=0.0)
finish('chalk', 0xe8e5dc, 0.9, 0.0, 0xcfcbc0, grime=0.1, streak=0.0, mottle=0.3)
finish('chalk2', 0xe6b34a, 0.9, 0.0, 0xd89f3a, grime=0.1, streak=0.0, mottle=0.3)
finish('corten', 0x6e3f26, 0.88, 0.0, 0x4f2c1c, streak=0.8, grime=0.5, mottle=0.3, spots=0.9, spotcol=(0.5, 0.2, 0.06))
finish('cotto', 0xa9603c, 0.85, 0.0, 0x94502f, wear=0.4, chip=((0.55, 0.36, 0.25), 0.9, 0.0), streak=0.6, grime=0.6, mottle=0.2, spots=0.7, spotcol=(0.6, 0.55, 0.47))
finish('soil', 0x2a2119, 0.95, 0.0, 0x1d1712, streak=0.0, grime=0.0, mottle=0.4, dust=0.0)
finish('leaf', 0x2f4a22, 0.6, 0.0, 0x1f3618, streak=0.0, grime=0.0, mottle=0.3, dust=0.12, spots=0.5, spotcol=(0.18, 0.3, 0.08))
finish('leafmid', 0x223a1a, 0.75, 0.0, 0x182c13, streak=0.0, grime=0.0, mottle=0.4, dust=0.0)
finish('leafdark', 0x142410, 0.8, 0.0, 0x0e1a0b, streak=0.0, grime=0.0, dust=0.0)
finish('bark', 0x4a3a2a, 0.85, 0.0, 0x372a1e, streak=0.4, grime=0.2, grain=(50, 50, 4))
finish('rubber', 0x151515, 0.85, 0.0, streak=0.1, grime=0.3)
finish('led', 0x2f9a4a, 0.3, 0.0, grime=0.0, streak=0.0, dust=0.0)

B, T, LA, PL, POD = kp.box, kp.tube, kp.lathe, kp.plate, kp.pod

def tilt(objs, ang, axis, about):
    for o in objs: kp.moved(o, rot=ang, axis=axis, about=about)
    return objs

def roughen(o, amount, seed=1, dents=0, dent_r=0.05, dent_d=0.012, sub=0):
    """A cast or poured surface is not a turned one: its points pushed about a little, a few knocks taken out of it."""
    rng = random.Random(seed)
    bm = bmesh.new(); bm.from_mesh(o.data)
    if sub: bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=sub, use_grid_fill=True)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * rng.uniform(-amount, amount)
    vs = list(bm.verts)
    for _ in range(dents):
        c = rng.choice(vs).co.copy(); r = dent_r * rng.uniform(0.6, 1.3); d = dent_d * rng.uniform(0.5, 1.2)
        for v in vs:
            k = (v.co - c).length / r
            if k < 1: v.co -= v.normal * d * (1 - k * k)
    bm.to_mesh(o.data); bm.free()
    return o

# ---- the parts
def bin_(far=False):
    seg = 12 if far else 28
    p = [LA('foot', [(0, -0.12), (0.11, -0.12), (0.11, 0.012), (0.1, 0.022), (0.045, 0.03), (0.04, 0.05), (0.04, 0.26), (0, 0.26)], 'steel', 8 if far else 16),
         # the drum: a rolled foot, three pressed bands, a rolled rim, and its inside
         LA('drum', [(0, 0.235), (0.165, 0.235), (0.185, 0.25), (0.193, 0.28), (0.196, 0.4), (0.203, 0.408), (0.203, 0.422), (0.196, 0.43), (0.198, 0.58), (0.205, 0.588), (0.205, 0.602), (0.198, 0.61),
                     (0.2, 0.775), (0.207, 0.783), (0.207, 0.797), (0.2, 0.805), (0.2, 0.86), (0.208, 0.872), (0.208, 0.886), (0.198, 0.892), (0.188, 0.886), (0.186, 0.6)], 'amsa', seg, cap=False),
         LA('bag', [(0.187, 0.6), (0.186, 0.56), (0, 0.54)], 'bag', seg, cap=False),
         # the hood on its three stays, a lip round it
         LA('hood', [(0.176, 1.0), (0.236, 1.0), (0.243, 1.008), (0.243, 1.024), (0.236, 1.034), (0.2, 1.07), (0.14, 1.098), (0.07, 1.112), (0.0, 1.115)], 'amsa', seg, cap=False),
         LA('under', [(0.0, 1.085), (0.13, 1.072), (0.19, 1.046), (0.2, 1.0)], 'bag', seg, cap=False)]
    for k in range(3):
        a = R(30 + 120 * k)
        p.append(kp.moved(B('stay', (0.006, 0.045, 0.15), (0.197, 0, 0.945), 'amsa', 0.002), rot=a, axis='Z'))
    if not far:
        p += [kp.moved(B('label', (0.004, 0.13, 0.17), (0.2, 0, 0.69), 'label', 0.001), rot=R(-25), axis='Z'),
              kp.moved(B('labelband', (0.0045, 0.13, 0.04), (0.2, 0, 0.745), 'atm', 0.001), rot=R(-25), axis='Z'),
              kp.moved(B('ash', (0.03, 0.09, 0.12), (0.215, 0, 0.82), 'galv', 0.006), rot=R(95), axis='Z'),
              kp.moved(B('ashtop', (0.034, 0.094, 0.01), (0.215, 0, 0.882), 'steel', 0.003), rot=R(95), axis='Z'),
              LA('knob', [(0, 1.113), (0.018, 1.113), (0.022, 1.125), (0.012, 1.14), (0, 1.142)], 'amsa', 10)]
        for k in range(8):
            a = R(45 * k + 10); p.append(LA('rivet', [(0, 0), (0.006, 0), (0.004, 0.004), (0, 0.005)], 'amsa', 6, (0.2 * math.cos(a), 0.2 * math.sin(a), 0.84), 'X' if abs(math.cos(a)) > 0.7 else 'Y'))
    return p

def bollard(far=False):
    prof = [(0, -0.12), (0.082, -0.12), (0.082, 0.03), (0.076, 0.045), (0.066, 0.055), (0.062, 0.09), (0.054, 0.11), (0.052, 0.19), (0.058, 0.2), (0.058, 0.225), (0.05, 0.235),
            (0.044, 0.72), (0.052, 0.73), (0.057, 0.745), (0.052, 0.76), (0.04, 0.775), (0.033, 0.8), (0.04, 0.825), (0.056, 0.85), (0.064, 0.885), (0.062, 0.92), (0.05, 0.952), (0.028, 0.972), (0, 0.978)]
    o = LA('post', prof, 'iron', 8 if far else 20)
    if far: return [o]
    p = [roughen(o, 0.0012, 3, dents=3, dent_r=0.025, dent_d=0.004)]
    # the flutes of the casting: eight ribs up the shaft
    for k in range(8):
        a = R(45 * k)
        p.append(T('rib', [(0.049 * math.cos(a), 0.049 * math.sin(a), 0.25), (0.043 * math.cos(a), 0.043 * math.sin(a), 0.7)], 0.006, 'iron', 5))
    return p

def panettone(far=False):
    prof = [(0, -0.12), (0.286, -0.12), (0.286, 0.0), (0.292, 0.02), (0.294, 0.08), (0.288, 0.16), (0.272, 0.24), (0.245, 0.31), (0.205, 0.37), (0.155, 0.415), (0.1, 0.445), (0.045, 0.46), (0.03, 0.455), (0, 0.452)]
    o = LA('dome', prof, 'concrete', 10 if far else 28)
    if far: return [o]
    roughen(o, 0.0012, 5, dents=7, dent_r=0.05, dent_d=0.007, sub=1)
    # the lifting eye cast into its top
    eye = LA('eye', [(0.02, -0.006), (0.026, 0), (0.02, 0.006), (0.014, 0), (0.02, -0.006)], 'galv', 10, (0, 0, 0.47), 'Y', cap=False)
    return [o, eye]

def vedovella(far=False):
    p = [B('plinth', (0.44, 0.44, 0.3), (0, 0, 0.03), 'iron', 0.012), B('step', (0.38, 0.38, 0.07), (0, 0, 0.21), 'iron', 0.018),
         B('shaft', (0.29, 0.29, 0.84), (0, 0, 0.66), 'iron', 0.012), B('neck', (0.33, 0.33, 0.045), (0, 0, 1.1), 'iron', 0.014), B('cornice', (0.39, 0.39, 0.05), (0, 0, 1.145), 'iron', 0.018),
         kp.moved(LA('cap', [(0.265, 1.17), (0.25, 1.2), (0.16, 1.27), (0.085, 1.3), (0.06, 1.31), (0, 1.31)], 'iron', 4), rot=R(45), axis='Z'),
         # the basin: a granite kerb round a grate, wet below it
         B('wet', (0.34, 0.34, 0.02), (0.42, 0, 0.03), 'wet')]
    for (sx, sy, x, y) in ((0.5, 0.08, 0.42, 0.21), (0.5, 0.08, 0.42, -0.21), (0.08, 0.34, 0.63, 0), (0.08, 0.34, 0.21, 0)):
        p.append(B('kerb', (sx, sy, 0.13), (x, y, 0.065), 'granite', 0.012))
    if far:
        p += [T('spout', [(0.14, 0, 0.8), (0.3, 0, 0.8), (0.35, 0, 0.72)], 0.03, 'brass', 5), LA('pine', [(0, 1.3), (0.06, 1.33), (0.07, 1.4), (0.03, 1.5), (0, 1.52)], 'iron', 6)]
        return p
    for k in range(6): p.append(B('bar', (0.34, 0.014, 0.012), (0.42, -0.125 + k * 0.05, 0.1), 'iron', 0.003))
    # each face: a moulded frame, and on the front and back the city's shield
    for k in range(4):
        fr = [B('fr', (0.012, 0.2, 0.02), (0.146, 0, z), 'iron', 0.004) for z in (0.33, 1.0)] + [B('fr', (0.012, 0.02, 0.69), (0.146, y, 0.665), 'iron', 0.004) for y in (0.1, -0.1)]
        if k % 2 == 0:
            fr += [PL('shield', [(-0.055, 0.5), (0.055, 0.5), (0.055, 0.42), (0.035, 0.37), (0, 0.345), (-0.035, 0.37), (-0.055, 0.42)], 0.012, 'iron', 'YZ', (0.148, 0, 0.0), 0.003),
                   B('cross', (0.008, 0.022, 0.13), (0.157, 0, 0.428), 'iron', 0.002), B('cross', (0.008, 0.09, 0.022), (0.157, 0, 0.445), 'iron', 0.002)]
        else:
            fr += [LA('rose', [(0, 0), (0.04, 0), (0.035, 0.008), (0.018, 0.014), (0, 0.016)], 'iron', 10, (0.146, 0, 0.66), 'X')]
        for o in fr: kp.moved(o, rot=R(90 * k), axis='Z')
        p += fr
    # the pine cone on the cap
    cone = roughen(LA('pine', [(0, 1.3), (0.035, 1.3), (0.03, 1.32), (0.05, 1.345), (0.066, 1.385), (0.066, 1.43), (0.05, 1.475), (0.028, 1.505), (0, 1.518)], 'iron', 12), 0.006, 8)
    p.append(cone)
    # the dragon's head the water runs from: a neck out of a rosette, a brow, a jaw, a crest
    p += [LA('boss', [(0, 0), (0.06, 0), (0.055, 0.012), (0.04, 0.022), (0, 0.024)], 'brass', 14, (0.146, 0, 0.8), 'X'),
          T('neck', [(0.15, 0, 0.8), (0.22, 0, 0.815), (0.29, 0, 0.8), (0.33, 0, 0.765)], [0.026, 0.028, 0.03, 0.03], 'brass', 10, 1),
          POD('head', [(0.3, 0, 0.775, 0.03, 0.03), (0.33, 0, 0.765, 0.04, 0.036), (0.37, 0, 0.74, 0.034, 0.028), (0.405, 0, 0.715, 0.022, 0.016), (0.42, 0, 0.705, 0.012, 0.008)], 'brass', 10, power=2.4),
          POD('jaw', [(0.33, 0, 0.735, 0.026, 0.012), (0.37, 0, 0.712, 0.024, 0.01), (0.4, 0, 0.695, 0.012, 0.006)], 'brass', 8),
          PL('crest', [(0.24, 0.84), (0.27, 0.865), (0.29, 0.845), (0.31, 0.86), (0.33, 0.83), (0.35, 0.835), (0.36, 0.8), (0.3, 0.8)], 0.008, 'brass', 'XZ', (0, 0, 0)),
          T('tap', [(0.385, 0, 0.7), (0.39, 0, 0.675)], 0.007, 'brass', 6)]
    for s in (1, -1): p.append(LA('eye', [(0, 0), (0.008, 0), (0.005, 0.005), (0, 0.006)], 'brass', 6, (0.345, s * 0.034, 0.775), 'Y'))
    return p

def text_lines(n, w, x, y0, z0, dz, mat, seed, face='X', h=0.012, short=0.5):
    """Rules standing for lines of print on a face."""
    rng = random.Random(seed); o = []
    for i in range(n):
        ww = w * rng.uniform(short, 1.0)
        o.append(B('line', (0.003, ww, h) if face == 'X' else (ww, 0.003, h), (x, y0 - (w - ww) / 2, z0 - i * dz) if face == 'X' else (y0 - (w - ww) / 2, x, z0 - i * dz), mat))
    return o

def palina(far=False):
    p = [LA('foot', [(0, -0.12), (0.07, -0.12), (0.07, 0.015), (0.06, 0.03), (0.036, 0.045), (0.034, 0.06)], 'galv', 6 if far else 14, cap=False),
         LA('pole', [(0.03, 0.05), (0.03, 2.98), (0.022, 2.995), (0, 3.0)], 'galv', 6 if far else 14, cap=False),
         # the flag, out over the pavement's edge: orange, the stop's name across it, the lines below
         B('flag', (0.05, 0.56, 0.36), (0, 0.31, 2.76), 'atm', 0.012), B('lines', (0.046, 0.56, 0.2), (0, 0.31, 2.47), 'white', 0.01),
         B('times', (0.028, 0.36, 0.52), (0.045, 0, 1.52), 'galv', 0.008)]
    if far: return p
    for s in (1, -1):
        p += [B('name', (0.004, 0.5, 0.085), (s * 0.026, 0.31, 2.83), 'white', 0.001), B('pict', (0.004, 0.11, 0.11), (s * 0.026, 0.12, 2.685), 'white', 0.02)]
        p += text_lines(2, 0.34, s * 0.027, 0.38, 2.7, 0.045, 'white', 11 + s, h=0.016)
        for i in range(4): p.append(B('no', (0.004, 0.09, 0.06), (s * 0.024, 0.11 + i * 0.125, 2.5), 'atm' if i % 2 else 'ink', 0.008))
        p += text_lines(3, 0.46, s * 0.024, 0.3, 2.435, 0.022, 'ink', 21 + s, h=0.008)
    p += [B('sheet', (0.004, 0.31, 0.46), (0.06, 0, 1.52), 'paper', 0.002), B('head', (0.005, 0.31, 0.05), (0.0605, 0, 1.725), 'atm')]
    p += text_lines(13, 0.26, 0.0625, 0.0, 1.67, 0.03, 'ink', 5, h=0.007, short=0.6)
    for (y, z) in ((0.14, 1.27), (-0.14, 1.27), (0.14, 1.77), (-0.14, 1.77)): p.append(LA('bolt', [(0, 0), (0.008, 0), (0.006, 0.004), (0, 0.005)], 'steel', 6, (0.059, y, z), 'X'))
    for z in (1.36, 1.68, 2.42, 2.62, 2.9): p.append(LA('clamp', [(0.031, -0.02), (0.037, -0.02), (0.037, 0.02), (0.031, 0.02)], 'steel', 12, (0, 0, z), cap=False))
    return p

def shelter(far=False):
    # (as the first kit's: 3.35 m along X, its back to -Y, open to +Y, the route board at the +X end, 12 cm of root)
    p = []
    for x in (-1.6, 0.0, 1.6): p.append(B('post', (0.07, 0.07, 2.47), (x, -0.62, 1.115), 'steel', 0.008))
    for x in (-1.6, 1.6): p.append(B('postf', (0.06, 0.06, 2.4), (x, 0.42, 1.08), 'steel', 0.008))
    roof = B('roof', (3.5, 1.7, 0.05), (0, 0.0, 2.44), 'roof', 0.012, 1)
    for v in roof.data.vertices: v.co.z += -v.co.y * 0.07 - (v.co.x * v.co.x) * 0.0
    p += [roof, B('gutter', (3.5, 0.07, 0.09), (0, -0.84, 2.46), 'steel', 0.012), B('fascia', (3.5, 0.03, 0.13), (0, 0.845, 2.37), 'steel', 0.006), B('stripe', (3.5, 0.034, 0.035), (0, 0.846, 2.39), 'atm', 0.004),
          B('railt', (3.2, 0.045, 0.045), (0, -0.62, 2.2), 'steel', 0.006), B('railm', (3.2, 0.04, 0.04), (0, -0.62, 1.02), 'steel', 0.006), B('railb', (3.2, 0.045, 0.045), (0, -0.62, 0.22), 'steel', 0.006),
          # the board at the end: the lines' map on one face, a poster's blank on the other
          B('boardfr', (0.09, 1.1, 1.86), (1.6, -0.1, 1.2), 'steel', 0.012), B('map', (0.094, 1.0, 1.7), (1.6, -0.1, 1.2), 'paper', 0.004),
          # the bench: four slats on two brackets
          B('name', (1.3, 0.03, 0.16), (0, 0.8, 2.2), 'ink', 0.006), B('namebar', (1.0, 0.034, 0.05), (0, 0.8, 2.21), 'white', 0.004)]
    for i in range(4): p.append(B('slat', (2.2, 0.085, 0.03), (-0.2, -0.5 + i * 0.1, 0.47), 'wood', 0.007))
    for x in (-1.1, 0.7): p += [B('brk', (0.05, 0.42, 0.05), (x, -0.4, 0.43), 'steel', 0.008), B('brkleg', (0.05, 0.05, 0.43), (x, -0.25, 0.215), 'steel', 0.008)]
    if far: return p
    for x in (-1.6, 0.0, 1.6): p.append(B('shoe', (0.16, 0.16, 0.012), (x, -0.62, 0.006), 'steel', 0.003))
    for x in (-1.6, 1.6): p += [B('shoe', (0.14, 0.14, 0.012), (x, 0.42, 0.006), 'steel', 0.003), B('arm', (0.05, 1.5, 0.06), (x, -0.05, 2.36), 'steel', 0.008)]
    p.append(B('arm', (0.05, 1.5, 0.06), (0, -0.05, 2.36), 'steel', 0.008))
    # the map: an orange and a dark line with their stops, the key under them
    for s in (1, -1):
        x = 1.6 + s * 0.049
        p += [B('head', (0.004, 0.96, 0.16), (x, -0.1, 1.94), 'atm' if s < 0 else 'ink'), B('headbar', (0.005, 0.6, 0.05), (x + s * 0.001, -0.22, 1.94), 'white')]
        if s < 0:
            p += [T('l1', [(x, -0.5, 1.7), (x, -0.25, 1.45), (x, 0.1, 1.42), (x, 0.3, 1.1)], 0.009, 'atm', 5, 1), T('l2', [(x, 0.3, 1.72), (x, 0.05, 1.5), (x, -0.2, 1.2), (x, -0.5, 1.05)], 0.009, 'ink', 5, 1)]
            for (y, z) in ((-0.5, 1.7), (-0.25, 1.45), (0.1, 1.42), (0.3, 1.1), (0.3, 1.72), (0.05, 1.5), (-0.2, 1.2), (-0.5, 1.05)): p.append(LA('stop', [(0, -0.003), (0.02, -0.003), (0.02, 0.003), (0, 0.003)], 'white', 8, (x, y, z), 'X'))
            p += text_lines(9, 0.8, x, -0.1, 0.92, 0.05, 'ink', 31, h=0.012)
        else:
            p += text_lines(4, 0.7, x, -0.1, 1.6, 0.16, 'ink', 41, h=0.06) + text_lines(10, 0.8, x, -0.1, 0.95, 0.05, 'ink', 43, h=0.012)
    return p

def dock(far=False):
    # (the rail along X, as the second kit's; the bicycle's wheel comes in from +Y)
    p = [B('rail', (0.8, 0.13, 0.06), (0, 0, 0.03), 'galv', 0.01),
         PL('post', [(-0.085, 0.05), (0.085, 0.05), (0.07, 0.6), (0.085, 0.69), (0.04, 0.78), (-0.085, 0.72)], 0.13, 'steel', 'YZ', (0, 0, 0), 0.012),
         B('cap', (0.134, 0.1, 0.02), (0, 0.062, 0.735), 'galv', 0.005)]
    kp.moved(p[-1], rot=R(-62), axis='X', about=(0, 0.062, 0.735))
    if far: return p
    p += [B('slot', (0.04, 0.02, 0.1), (0, 0.082, 0.62), 'bag', 0.004), B('band', (0.136, 0.14, 0.05), (0, 0, 0.5), 'atm', 0.004), B('no', (0.07, 0.004, 0.07), (0, -0.087, 0.6), 'white', 0.008),
          LA('led', [(0, 0), (0.009, 0), (0.006, 0.004), (0, 0.005)], 'led', 8, (0.035, 0.08, 0.7), 'Y'),
          B('plate', (0.24, 0.2, 0.012), (0, 0, 0.066), 'galv', 0.004)]
    for (x, y) in ((0.09, 0.07), (-0.09, 0.07), (0.09, -0.07), (-0.09, -0.07), (0.36, 0), (-0.36, 0)): p.append(LA('bolt', [(0, 0), (0.011, 0), (0.009, 0.006), (0, 0.007)], 'steel', 6, (x, y, 0.072 if abs(x) < 0.2 else 0.06)))
    return p

def dock_totem(far=False):
    # (its face to +X)
    p = [B('base', (0.3, 0.6, 0.06), (0, 0, 0.03), 'galv', 0.01), B('body', (0.17, 0.5, 2.16), (0, 0, 1.14), 'steel', 0.02), B('headb', (0.19, 0.52, 0.42), (0, 0, 2.03), 'atm', 0.02),
         B('screen', (0.012, 0.3, 0.22), (0.086, 0, 1.42), 'screen', 0.004), B('map', (0.01, 0.4, 0.52), (0.086, 0, 0.82), 'paper', 0.003)]
    if far: return p
    p += [B('bezel', (0.02, 0.36, 0.28), (0.08, 0, 1.42), 'galv', 0.01), B('hood', (0.07, 0.38, 0.02), (0.11, 0, 1.58), 'steel', 0.006),
          B('pad', (0.016, 0.12, 0.15), (0.085, -0.09, 1.17), 'galv', 0.006), B('slot', (0.02, 0.1, 0.012), (0.086, 0.1, 1.2), 'bag'), B('reader', (0.03, 0.1, 0.07), (0.09, 0.1, 1.13), 'ink', 0.008),
          B('mapfr', (0.014, 0.44, 0.56), (0.082, 0, 0.82), 'galv', 0.008), B('maphead', (0.012, 0.4, 0.06), (0.0865, 0, 1.05), 'atm')]
    for i in range(4):
        for j in range(3): p.append(B('key', (0.006, 0.026, 0.026), (0.093, -0.125 + j * 0.035, 1.225 - i * 0.035), 'steel', 0.004))
    p += text_lines(10, 0.34, 0.092, 0, 0.98, 0.038, 'ink', 51, h=0.009)
    # a bicycle drawn on the head, both faces: two rings and a frame
    for s in (1, -1):
        x = s * 0.097
        for y in (-0.1, 0.1): p.append(LA('ring', [(0.05, -0.003), (0.062, -0.003), (0.062, 0.003), (0.05, 0.003), (0.05, -0.003)], 'white', 14, (x, y, 1.99), 'X', cap=False))
        p += [T('fr', [(x, -0.1, 1.99), (x, -0.03, 2.09), (x, 0.07, 2.09), (x, 0.1, 1.99)], 0.006, 'white', 4), T('fr2', [(x, -0.03, 2.09), (x, 0.0, 1.99), (x, 0.07, 2.09)], 0.006, 'white', 4),
              T('bar', [(x, 0.06, 2.12), (x, 0.1, 2.13)], 0.006, 'white', 4), T('sad', [(x, -0.06, 2.11), (x, -0.01, 2.11)], 0.008, 'white', 4),
              B('word', (0.004, 0.3, 0.035), (x, 0, 2.185), 'white', 0.002)]
    return p

def aframe(far=False):
    # (its two faces to +X and -X)
    p = []
    rng = random.Random(4)
    for s in (1, -1):
        o = [B('panel', (0.012, 0.5, 0.82), (0, 0, 0.5), 'board')]
        o += [B('st', (0.03, 0.045, 1.0), (0, y, 0.5), 'woodv', 0.004) for y in (0.27, -0.27)] + [B('rl', (0.028, 0.5, 0.045), (0, 0, z), 'wood', 0.004) for z in (0.07, 0.93)]
        if not far:
            # the day's dishes in chalk: a heading, a rule, lines of a hand that wavers, a cup drawn below
            def scrawl(z, w, mat, r=0.0035, y0=0.0):
                pts = []; n = int(w / 0.012)
                for i in range(n + 1):
                    y = y0 - w / 2 + w * i / n
                    pts.append((0.0085, y, z + 0.011 * math.sin(i * 1.9 + z * 40) * (0.4 + rng.random()) + (0.006 if (i // 5) % 3 == 2 else 0)))
                # (words: the line broken at spaces)
                out = []; run = []
                for i, q in enumerate(pts):
                    if rng.random() < 0.09 and len(run) > 4: out.append(run); run = []
                    else: run.append(q)
                if len(run) > 1: out.append(run)
                return [T('ch', r_, r, mat, 4, cap=False, squash=1.0) for r_ in out if len(r_) > 1]
            o += scrawl(0.84, 0.3, 'chalk2', 0.009)
            o.append(B('rule', (0.003, 0.36, 0.006), (0.0075, 0, 0.79), 'chalk'))
            for i in range(5): o += scrawl(0.72 - i * 0.075, 0.4 - 0.05 * (i % 2), 'chalk', 0.006, 0.02 * (i % 2))
            o += [LA('cup', [(0.05, -0.002), (0.056, -0.002), (0.056, 0.002), (0.05, 0.002), (0.05, -0.002)], 'chalk', 12, (0.008, -0.1, 0.25), 'X', cap=False, sweep=0.5),
                  T('price', [(0.0085, 0.05, 0.27), (0.0085, 0.09, 0.23), (0.0085, 0.13, 0.27), (0.0085, 0.17, 0.23)], 0.004, 'chalk2', 4, cap=False)]
            kp.moved(o[-2], rot=R(180), axis='X', about=(0.008, -0.1, 0.25))
            o += [LA('hinge', [(0, -0.02), (0.012, -0.02), (0.012, 0.02), (0, 0.02)], 'galv', 6, (0, y, 0.985), 'Y') for y in (0.2, -0.2)]
        for q in o:
            kp.moved(q, rot=R(-12), axis='Y', about=(0, 0, 1.0))
            kp.moved(q, at=(0.0, 0, 0))
            if s < 0: kp.moved(q, rot=math.pi, axis='Z')
        p += o
    if not far: p.append(T('chain', [(0.14, 0.26, 0.4), (0, 0.262, 0.36), (-0.14, 0.26, 0.4)], 0.003, 'galv', 4))
    return p

def shrub_points(n, fn, seed):
    rng = random.Random(seed); cs, ns = [], []
    for _ in range(n):
        c, nrm = fn(rng); cs.append(c); ns.append(nrm)
    return cs, ns

def planter(far=False):
    p = [B('box', (0.6, 0.6, 0.58), (0, 0, 0.29), 'corten', 0.006), B('lip', (0.64, 0.64, 0.03), (0, 0, 0.585), 'corten', 0.006), B('soil', (0.54, 0.54, 0.02), (0, 0, 0.595), 'soil'),
         B('feet', (0.5, 0.5, 0.03), (0, 0, 0.0), 'steel')]
    hx, hz, zc = 0.27, 0.24, 0.87
    core = B('core', (hx * 2 - 0.03, hx * 2 - 0.03, hz * 2 - 0.02), (0, 0, zc), 'leafmid' if not far else 'leaf', 0.05, 2)
    roughen(core, 0.012 if not far else 0.02, 2, sub=0 if far else 1)
    p.append(core)
    if far: return p
    def pt(rng):
        f = rng.choice((0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4))
        a, b = rng.uniform(-1, 1), rng.uniform(-1, 1)
        if f == 4: return (a * hx, b * hx, zc + hz), (0, 0, 1)
        nx, ny = ((1, 0), (-1, 0), (0, 1), (0, -1))[f]
        return (nx * hx + ny * a * hx, ny * hx + nx * a * hx, zc + b * hz), (nx, ny, 0)
    cs, ns = shrub_points(2600, pt, 6)
    p.append(kp.leaves('leaves', cs, ns, 0.04, 'leaf', 9, lift=0.006, jitter=0.45))
    return p

def vase(far=False):
    seg = 10 if far else 28
    p = [LA('pot', [(0, 0), (0.17, 0), (0.18, 0.012), (0.185, 0.03), (0.2, 0.05), (0.235, 0.3), (0.265, 0.44), (0.27, 0.455), (0.29, 0.46), (0.3, 0.475), (0.3, 0.51), (0.29, 0.525), (0.265, 0.525), (0.258, 0.5), (0.25, 0.47)], 'cotto', seg, cap=False),
         LA('soil', [(0.252, 0.475), (0.12, 0.485), (0, 0.49)], 'soil', seg, cap=False),
         T('trunk', [(0, 0, 0.47), (0.012, 0.004, 0.7), (-0.006, 0.01, 0.95), (0.004, 0, 1.15)], [0.024, 0.02, 0.018, 0.016], 'bark', 5 if far else 8)]
    cz, r = 1.38, 0.33
    ball = LA('ball', [(r * math.sin(math.pi * i / 8) + (0.0 if 0 < i < 8 else 0.0), cz - r * 0.95 * math.cos(math.pi * i / 8)) for i in range(9)], 'leaf' if far else 'leafmid', 10 if far else 14)
    if far: roughen(ball, 0.03, 4); p.append(ball); return p
    ball.data.transform(Matrix.Translation((0, 0, cz)) @ Matrix.Scale(0.95, 4) @ Matrix.Translation((0, 0, -cz)))
    p += [ball, LA('band', [(0.243, 0.33), (0.253, 0.34), (0.256, 0.36), (0.25, 0.372)], 'cotto', seg, cap=False)]
    def pt(rng):
        z = rng.uniform(-1, 1); a = rng.uniform(0, 2 * math.pi); q = math.sqrt(1 - z * z); k = rng.uniform(0.94, 1.04)
        return (r * q * math.cos(a) * k, r * q * math.sin(a) * k, cz + r * 0.95 * z * k), (q * math.cos(a), q * math.sin(a), z)
    cs, ns = shrub_points(2200, pt, 12)
    p.append(kp.leaves('leaves', cs, ns, 0.05, 'leaf', 13, lift=0.008, jitter=0.45))
    return p

def bench(far=False):
    # (as the second kit's: its length along Y, its seat to +X; cast-iron ends, painted slats)
    p = []
    for y in (0.82, -0.82):
        p += [T('legf', [(0.26, y, -0.12), (0.25, y, 0.2), (0.22, y, 0.4), (0.2, y, 0.44)], [0.022, 0.02, 0.018, 0.018], 'iron', 6 if far else 8, 0 if far else 1),
              T('legb', [(-0.3, y, -0.12), (-0.24, y, 0.25), (-0.17, y, 0.44)], [0.022, 0.02, 0.018], 'iron', 6 if far else 8, 0 if far else 1),
              T('seatr', [(0.22, y, 0.43), (-0.17, y, 0.44)], 0.018, 'iron', 6), T('back', [(-0.17, y, 0.44), (-0.24, y, 0.66), (-0.3, y, 0.9)], [0.018, 0.017, 0.014], 'iron', 6 if far else 8, 0 if far else 1)]
        if not far:
            p += [T('arm', [(0.22, y, 0.43), (0.24, y, 0.56), (0.2, y, 0.65), (-0.1, y, 0.66), (-0.245, y, 0.67)], 0.014, 'iron', 8, 2),
                  T('scroll', [(0.2, y, 0.65), (0.25, y, 0.66), (0.265, y, 0.62), (0.24, y, 0.6)], 0.011, 'iron', 6, 1),
                  T('brace', [(0.24, y, 0.2), (0.0, y, 0.3), (-0.25, y, 0.22)], 0.012, 'iron', 6, 1)]
    for x, z in ((0.18, 0.465), (0.085, 0.47), (-0.01, 0.47), (-0.105, 0.465)): p.append(B('slat', (0.078, 1.78, 0.03), (x, 0, z), 'slat', 0.007))
    for x, z in ((-0.215, 0.6), (-0.245, 0.7), (-0.275, 0.8)):
        p.append(kp.moved(B('slat', (0.03, 1.78, 0.078), (x, 0, z), 'slat', 0.007), rot=R(-17), axis='Y', about=(x, 0, z)))
    if not far:
        for y in (0.82, -0.82):
            for x, z in ((0.18, 0.482), (0.085, 0.487), (-0.01, 0.487), (-0.105, 0.482)): p.append(LA('bolt', [(0, 0), (0.008, 0), (0.006, 0.004), (0, 0.005)], 'iron', 6, (x, y, z)))
        p.append(T('tie', [(0.0, -0.82, 0.3), (0.0, 0.82, 0.3)], 0.01, 'iron', 6))
    return p

# name: (its builder, near's share of the picture, far count, far2 count)
PARTS = {'bin': (bin_, 1.3, 250, 60), 'bollard': (bollard, 1.4, 250, 60), 'panettone': (panettone, 1.1, 250, 60), 'vedovella': (vedovella, 1.2, 250, 60), 'palina': (palina, 1.5, 250, 60),
         'shelter': (shelter, 0.55, 500, 120), 'dock': (dock, 1.3, 250, 60), 'dock_totem': (dock_totem, 1.0, 250, 60), 'aframe': (aframe, 1.2, 250, 60), 'planter': (planter, 0.9, 250, 60),
         'vase': (vase, 0.9, 250, 60), 'bench': (bench, 1.0, 250, 60)}
if ONLY: PARTS = {k: v for k, v in PARTS.items() if k in ONLY}

def cut_to(o, cap):
    for least in (0.0, 0.02, 0.04, 0.07, 0.1, 0.14):
        if least: kp.prune(o, least)
        for _ in range(5):
            n = kp.tri_count(o.data)
            if n <= cap: return o
            kp.decimate(o, cap * 0.96 / n)
    return o

ca.setup_cycles()
names = list(PARTS); levels = []
for i, name in enumerate(names):
    fn, dens, capf, capf2 = PARTS[name]
    near = kp.join(fn(False), name)
    bm = bmesh.new(); bm.from_mesh(near.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(near.data); bm.free()
    far = cut_to(kp.join(fn(True), name + '__far'), capf)
    far2 = cut_to(kp.copy_of(far, name + '__far2'), capf2)
    lo, hi = kp.bounds([near])
    info = dict(near=kp.tri_count(near.data), far=kp.tri_count(far.data), far2=kp.tri_count(far2.data), radius=round(max(abs(lo[0]), hi[0], abs(lo[1]), hi[1]), 2), height=round(hi[2], 2),
                size=[round(hi[k] - lo[k], 2) for k in range(3)])
    for lvl, (o, d) in enumerate(((near, dens), (far, dens * 0.5), (far2, dens * 0.22))):
        for p in o.data.polygons: p.use_smooth = True
        o.data.set_sharp_from_angle(angle=R(38))
        kp.unwrap(o, d)
        o.data.transform(Matrix.Translation((i * SPACE, lvl * ROW, 0)))
        levels.append((name, lvl, o))
    PARTS[name] = info
    print(f'KIT4 {name}: {json.dumps(info)}', flush=True)

objs = [o for (_, _, o) in levels]
for k, o in enumerate(objs):
    tag = o.data.attributes.new('owner', 'INT', 'FACE'); tag.data.foreach_set('value', [k] * len(o.data.polygons))
whole = kp.join(objs, 'kit')
kp.select([whole])
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
SC.tool_settings.use_uv_select_sync = True
bpy.ops.uv.pack_islands(rotate=True, margin=0.003, scale=True)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.mesh.primitive_plane_add(size=600, location=(60, 10, -0.125)); floor = bpy.context.active_object
bpy.ops.mesh.primitive_plane_add(size=600, location=(60, 10, 0.0)); pave = bpy.context.active_object

img = {n: ca.bake_image(n, BAKE) for n in ('ao', 'base', 'props')}
def target(image):
    for m in whole.data.materials:
        nt = m.node_tree
        t = nt.nodes.get('target') or nt.nodes.new('ShaderNodeTexImage'); t.name = 'target'; t.image = image
        for n in nt.nodes: n.select = False
        nt.nodes.active = t; t.select = True
SC.cycles.samples = 64; SC.world.light_settings.distance = 0.6
target(img['ao'])
# (the pavement shades the foot of what stands on it; its own level is left out where a root goes through it)
floor.hide_render = True
ca.run_bake(whole, 'AO', margin=12)
pave.hide_render = True
SC.cycles.samples = 8
for what in ('base', 'props'):
    for name, (nt, em, c, pr) in OUTS.items():
        for l in list(em.inputs[0].links): nt.links.remove(l)
        nt.links.new(c if what == 'base' else pr, em.inputs[0])
    target(img[what])
    ca.run_bake(whole, 'EMIT', margin=12)
base, props, ao = (ca.pixels(img[n]) for n in ('base', 'props', 'ao'))
bpy.data.objects.remove(floor); bpy.data.objects.remove(pave)
# (dirt gathers where the occlusion is deep: the colour goes down with it a little)
a = ao[:, :, :1]
base = base * (0.72 + 0.28 * np.clip(a * 1.25, 0, 1))
mask = np.dstack([np.zeros(base.shape[:2], np.float32), np.ones(base.shape[:2], np.float32), np.zeros(base.shape[:2], np.float32)])

os.makedirs(OUT, exist_ok=True)
stem = os.path.join(OUT, 'street-kit4-milano')
sizes = {
    'base': ca.save_texture(stem + '.base', ca.resized(base, BAKE // 2), True),
    'fx': ca.save_texture(stem + '.fx', ca.resized(np.dstack([ao[:, :, 0], props[:, :, 1], props[:, :, 2]]), BAKE // 4), False),
    'mask': ca.save_texture(stem + '.mask', ca.resized(mask, 64 if BAKE >= 64 else BAKE), False),
}
keep = []
for k, (name, lvl, _) in enumerate(levels):
    nm = name + ('', '__far', '__far2')[lvl]
    c = whole.copy(); c.data = whole.data.copy(); c.name = nm; c.data.name = nm; SC.collection.objects.link(c)
    bm = bmesh.new(); bm.from_mesh(c.data)
    lay = bm.faces.layers.int['owner']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != k], context='FACES')
    bm.to_mesh(c.data); bm.free()
    c.data.transform(Matrix.Translation((-names.index(name) * SPACE, -lvl * ROW, 0)))
    c.data.attributes.remove(c.data.attributes['owner'])
    c.data.materials.clear()
    c.data.validate()
    keep.append(c)
bpy.data.objects.remove(whole)
bpy.ops.object.select_all(action='DESELECT')
for o in keep: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=stem + '.raw.glb', export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=True, export_image_format='NONE', export_materials='EXPORT')
sizes['glb'] = os.path.getsize(stem + '.raw.glb')
json.dump(PARTS, open(stem + '.parts.json', 'w'), indent=1)
print('KIT4 bytes', json.dumps(sizes))
