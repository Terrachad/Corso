# Corso: the fourth street kit's wheeled and bar sets. The third kit's sources again (licenses/street-kit3.md,
# ../corso-assets/street-kit3/src/<slot>/model.glb), with what the third pass left wrong put right:
#  - each part is unwrapped into a few large charts (xatlas) where the smart projection had left thousands of single
#    triangles: the paint mask no longer blotches when a copy is minified;
#  - what takes a copy's colour is worked out on the picture, part by part, and its small holes closed, so a body is
#    painted evenly with only its own light and dark left;
#  - tyres are rubber; the first bicycle's toy colours are gone; the hired bicycle is modelled here (a sturdy
#    step-through with white mudguards, wheel covers and a front carrier: Milan's BikeMi, with no lettering);
#  - three levels a part: `<name>`, `<name>__far` (to a hard count) and `<name>__far2` (a skin or an outline of some
#    hundred triangles on its own small charts, for the far end of a street).
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/street_kit4.py -- <motor|life> [--only name,name] [--bake 4096] [--out <folder>] [--debug]
#
# Writes <out>/street-kit4-<set>.raw.glb and .base/.fx/.mask.webp (out: ../corso-assets/street-kit4/view; the
# pictures are copied and the mesh packed into public/models/v2 by ../corso-assets/street-kit4/tools/pack.sh):
# fx is occlusion, roughness, metalness; the mask's blue marks paint and cloth, baked near white (0.74 linear) for the
# app to colour copy by copy; its red is 0 (red glows at night in the kits' material).
import bpy, bmesh, os, sys, math, json
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
A = sys.argv[sys.argv.index('--') + 1:]
def opt(k, d): return A[A.index(k) + 1] if k in A else d
SET = A[0]
SRC = opt('--src', os.path.abspath(os.path.join(ROOT, '..', 'corso-assets', 'street-kit3', 'src')))
OUT = opt('--out', os.path.abspath(os.path.join(ROOT, '..', 'corso-assets', 'street-kit4', 'view')))
ONLY = [n for n in opt('--only', '').split(',') if n]
BAKE = int(opt('--bake', '4096'))
DEBUG = '--debug' in A

bpy.ops.wm.read_factory_settings(use_empty=True)
import car_atlas as ca
import kitprims as kp
np = ca.np
SC = bpy.context.scene
SPACE = 5.0

# ---- the hired bicycle, modelled here
def bikemi():
    F = kp.flat_mat
    paint = F('bm_paint', (0.74, 0.74, 0.74), 0.42); white = F('bm_white', (0.78, 0.78, 0.75), 0.5); black = F('bm_black', (0.02, 0.02, 0.022), 0.6)
    tyre = F('bm_tyre', (0.016, 0.016, 0.016), 0.9); alu = F('bm_alu', (0.62, 0.63, 0.64), 0.38, 0.9); steel = F('bm_steel', (0.12, 0.12, 0.13), 0.5, 0.7)
    red = F('bm_red', (0.45, 0.012, 0.01), 0.3); lens = F('bm_lens', (0.8, 0.78, 0.7), 0.15); grey = F('bm_grey', (0.2, 0.21, 0.22), 0.55)
    R = 0.335; rear = (-0.56, 0.0, R); front = (0.56, 0.0, R)
    p = []
    def ring(name, prof, mat, c, seg=28):
        return kp.lathe(name, prof + [prof[0]], mat, seg, c, 'Y', cap=False)
    def wheel(c, drum):
        o = [ring('tyre', [(R - 0.05, -0.014), (R - 0.03, -0.024), (R - 0.008, -0.02), (R, 0), (R - 0.008, 0.02), (R - 0.03, 0.024), (R - 0.05, 0.014)], tyre, c),
             ring('rim', [(R - 0.066, -0.011), (R - 0.048, -0.013), (R - 0.048, 0.013), (R - 0.066, 0.011)], alu, c),
             kp.lathe('hub', [(0.0, -0.055), (0.014, -0.055), (drum, -0.03), (drum, 0.03), (0.014, 0.055), (0.0, 0.055)], steel if drum > 0.04 else alu, 12, c, 'Y')]
        for i in range(28):
            a = 2 * math.pi * i / 28; s = 1 if i % 2 else -1; b = a + 0.42 * (1 if (i // 2) % 2 else -1)
            o.append(kp.tube('spoke', [(c[0] + drum * math.cos(a), s * 0.03, c[2] + drum * math.sin(a)), (c[0] + (R - 0.064) * math.cos(b), s * 0.004, c[2] + (R - 0.064) * math.sin(b))], 0.0016, alu, 3, cap=False))
        return o
    p += wheel(rear, 0.06) + wheel(front, 0.045)
    # the frame: one stout tube from the head down to the cranks, the saddle's tube, the stays
    p += [kp.tube('main', [(0.385, 0, 0.87), (0.27, 0, 0.6), (0.08, 0, 0.39), (-0.14, 0, 0.31)], [0.036, 0.04, 0.04, 0.036], paint, 12, 2, squash=1.15),
          kp.tube('head', [(0.425, 0, 0.73), (0.34, 0, 1.0)], 0.026, paint, 12),
          kp.tube('seat', [(-0.14, 0, 0.31), (-0.265, 0, 0.8)], 0.022, paint, 10),
          kp.tube('brace', [(-0.2, 0, 0.55), (-0.02, 0, 0.36)], 0.014, paint, 8),
          kp.lathe('bb', [(0, -0.045), (0.03, -0.045), (0.03, 0.045), (0, 0.045)], paint, 12, (-0.14, 0, 0.31), 'Y'),
          kp.tube('post', [(-0.265, 0, 0.8), (-0.3, 0, 0.935)], 0.014, alu, 8),
          kp.lathe('clamp', [(0.024, -0.012), (0.03, -0.012), (0.03, 0.012), (0.024, 0.012)], black, 10, (-0.266, 0, 0.803), 'Z'),
          kp.pod('saddle', [(-0.45, 0, 0.955, 0.06, 0.02), (-0.4, 0, 0.965, 0.105, 0.032), (-0.3, 0, 0.965, 0.09, 0.03), (-0.22, 0, 0.958, 0.045, 0.024), (-0.16, 0, 0.95, 0.025, 0.016)], black, 12, power=2.6),
          kp.tube('stem', [(0.34, 0, 1.0), (0.325, 0, 1.08), (0.3, 0, 1.115)], 0.016, black, 8, 1),
          kp.tube('bars', [(0.06, -0.3, 1.125), (0.2, -0.285, 1.135), (0.3, -0.14, 1.118), (0.3, 0, 1.115), (0.3, 0.14, 1.118), (0.2, 0.285, 1.135), (0.06, 0.3, 1.125)], 0.011, alu, 8, 2),
          kp.pod('guard', [(-0.61, -0.078, 0.335, 0.011, 0.045), (-0.52, -0.078, 0.33, 0.014, 0.075), (-0.16, -0.078, 0.312, 0.014, 0.112), (-0.05, -0.078, 0.31, 0.011, 0.07)], white, 10, power=2.6),
          kp.tube('stand', [(-0.22, 0.05, 0.3), (-0.3, 0.17, 0.005)], 0.009, steel, 6),
          kp.box('lock', (0.07, 0.06, 0.09), (0.45, 0, 0.69), grey, 0.008)]
    for s in (1, -1):
        p += [kp.tube('fork', [(0.425, s * 0.02, 0.73), (0.47, s * 0.052, 0.6), (0.56, s * 0.052, R)], [0.016, 0.014, 0.011], paint, 8, 1),
              kp.tube('chainstay', [(-0.14, s * 0.04, 0.31), (-0.56, s * 0.062, R)], 0.011, paint, 8),
              kp.tube('seatstay', [(-0.25, s * 0.028, 0.74), (-0.56, s * 0.062, R)], 0.009, paint, 8),
              kp.tube('grip', [(0.06, s * 0.3, 1.125), (-0.05, s * 0.305, 1.118)], 0.015, black, 8),
              kp.tube('lever', [(0.12, s * 0.29, 1.12), (0.06, s * 0.33, 1.1), (-0.02, s * 0.335, 1.1)], 0.004, alu, 4),
              kp.tube('crank', [(-0.14, s * 0.055, 0.31), (-0.14 + s * 0.12, s * 0.085, 0.31 - s * 0.11)], 0.009, alu, 6),
              kp.box('pedal', (0.09, 0.08, 0.02), (-0.14 + s * 0.12, s * 0.13, 0.31 - s * 0.11), black, 0.004),
              # the rear wheel's covers
              kp.plate('cover', [(rear[0] + r * math.cos(a), rear[2] + r * math.sin(a)) for (r, a) in
                                 [(0.33, math.radians(20 + 14 * k)) for k in range(11)] + [(0.11, math.radians(160 - 28 * k)) for k in range(6)]], 0.004, white, 'XZ', (0, s * 0.05, 0)),
              kp.tube('stay_r', [(-0.56, s * 0.065, R), (-0.56 + 0.36 * math.cos(math.radians(195)), s * 0.03, R + 0.36 * math.sin(math.radians(195)))], 0.0035, alu, 4),
              kp.tube('stay_f', [(0.56, s * 0.058, R), (0.56 + 0.36 * math.cos(math.radians(205)), s * 0.03, R + 0.36 * math.sin(math.radians(205)))], 0.0035, alu, 4)]
    p += [kp.arc_strip('mud_r', 0.348, math.radians(8), math.radians(205), 0.066, 0.003, white, rear, 16),
          kp.arc_strip('mud_f', 0.348, math.radians(40), math.radians(212), 0.062, 0.003, white, front, 14)]
    # the front carrier: a tray on the head, a rail round it, a panel at its front
    p += [kp.box('tray', (0.3, 0.33, 0.018), (0.62, 0, 0.915), black, 0.006),
          kp.tube('rail', [(0.47, -0.165, 1.0), (0.77, -0.165, 1.0), (0.77, 0.165, 1.0), (0.47, 0.165, 1.0), (0.47, -0.165, 1.0)], 0.008, paint, 6),
          kp.box('panel', (0.012, 0.32, 0.13), (0.776, 0, 0.955), white, 0.004),
          kp.tube('strut', [(0.5, 0, 0.905), (0.4, 0, 0.82)], 0.012, paint, 6), kp.tube('strut2', [(0.72, 0, 0.905), (0.43, 0, 0.75)], 0.009, paint, 6),
          kp.lathe('lamp', [(0, -0.03), (0.032, -0.03), (0.036, 0.02), (0, 0.02)], black, 10, (0.5, 0, 0.845), 'X'),
          kp.lathe('lens', [(0, 0.02), (0.03, 0.02), (0.02, 0.03), (0, 0.032)], lens, 10, (0.5, 0, 0.845), 'X'),
          kp.box('tail', (0.02, 0.05, 0.035), (rear[0] + 0.352 * math.cos(math.radians(172)), 0, rear[2] + 0.352 * math.sin(math.radians(172))), red, 0.005),
          kp.lathe('bell', [(0, 0), (0.022, 0), (0.02, 0.018), (0.01, 0.026), (0, 0.027)], alu, 10, (0.22, 0.2, 1.14), 'Z')]
    for (x, y) in ((0.47, -0.165), (0.77, -0.165), (0.77, 0.165), (0.47, 0.165)):
        p.append(kp.tube('rpost', [(x, y, 0.92), (x, y, 1.0)], 0.006, paint, 5))
    return p

# name: slot (the source's folder) or make (built here), size, turn, lean, near / far (triangles), far2: how the
# furthest copy is made ('hull' a skin, 'card' an outline with sheets across, 'dec' cut down) and its count;
# paint: what takes a copy's colour: ('hue', h, tolerance, least saturation, its value), ('mat', names...) or
# ('light',); close: texels the paint's holes are closed over; recolour: a source material's colour set anew;
# rubber: materials whose unmetalled part is tyre; drop: materials left out; density: its share of the picture
MOTO2, BIKE2, FURN2 = ('solid', 120), ('card', 120), ('dec', 60)
# (a bicycle cut down loses its wheels and tubes: its far copy is its outline too, finer, with sheets across)
CARD = True
PARTS = {
    'motor': {
        'scooter_a': dict(farsolid=True, slot='scooter_a', turn=180, size=('L', 1.77), near=10000, far=900, far2=MOTO2, paint=('hue', 0.0, 0.075, 0.3, 0.7), close=14),
        'scooter_b': dict(farsolid=True, slot='scooter_b', turn=180, size=('L', 1.77), near=10000, far=900, far2=MOTO2, paint=('hue', 0.0, 0.06, 0.46, 0.7), close=14),
        'scooter_c': dict(slot='scooter_c', turn=180, size=('L', 1.78), near=9000, far=900, far2=MOTO2, paint=('mat', 'Paint')),
        'scooter_d': dict(farsolid=True, slot='scooter_d', turn=180, size=('L', 1.66), near=10000, far=900, far2=MOTO2, paint=('hue', 0.5, 0.09, 0.2, 0.75), close=6),
        'moto_a': dict(farsolid=True, slot='moto_a', size=('L', 2.07), lean=8, near=15000, far=900, far2=MOTO2, paint=('hue', 0.0, 0.05, 0.5, 0.7), small=0.035),
        'moto_b': dict(slot='moto_b', size=('L', 2.15), lean=8, near=13000, far=900, far2=MOTO2),
        'moto_c': dict(farsolid=True, slot='moto_c', turn=180, size=('L', 2.12), lean=8, near=13000, far=900, far2=MOTO2, paint=('hue', 0.99, 0.06, 0.4, 0.35), close=6, rubber=('MTA_Llanta',), tyres=(0.335, 0.125)),
        'moto_e': dict(farsolid=True, slot='moto_e', size=('L', 2.02), lean=8, near=13000, far=900, far2=MOTO2, paint=('hue', 0.13, 0.05, 0.4, 0.7), close=6),
    },
    'life': {
        'bicycle_a': dict(farcard=CARD, slot='bike_b', size=('L', 1.82), lean=5, near=8000, far=600, far2=BIKE2, paint=('mat', '07_-_Default'),
                          recolour={'08_-_Default': (0.02, 0.02, 0.022), 'heel': (0.03, 0.03, 0.03), '15_-_Default': (0.03, 0.03, 0.035), '09_-_Default': (0.09, 0.05, 0.03), '14_-_Default': (0.3, 0.02, 0.02)}),
        'bicycle_b': dict(farcard=CARD, slot='bike_c', size=('L', 1.78), lean=5, near=9000, far=600, far2=BIKE2, paint=('hue', 0.2, 0.08, 0.25, 0.35), close=6),
        'bicycle_c': dict(farcard=CARD, slot='bike_e', turn=180, size=('L', 1.84), lean=5, near=9000, far=600, far2=BIKE2, paint=('hue', 0.0, 0.06, 0.45, 0.6), close=6),
        'bikemi': dict(farcard=CARD, make=bikemi, size=('L', 1.79), near=9000, far=600, far2=BIKE2, paint=('mat', 'bm_paint')),
        'chair_a': dict(farsolid=True, slot='chair_b', turn=180, size=('H', 0.85), near=1400, far=250, far2=('solid', 60), paint=('mat', 'material'), density=1.2),
        'table_a': dict(slot='table_a', size=('H', 0.74), near=900, far=160, far2=FURN2),
        'table_b': dict(slot='table_b', size=('H', 0.74), near=530, far=140, far2=FURN2),
        'parasol': dict(slot='parasol_a', size=('H', 2.55), near=1650, far=250, far2=('shade', 60), paint=('light',), density=0.7),
        'crate': dict(slot='crate_a', size=('L', 0.56), near=556, far=120, far2=('solid', 40), density=1.3),
        'crate_fruit': dict(slot='crate_b', size=('L', 0.52), near=2400, far=200, far2=('dec', 50), density=1.3),
    },
}[SET]
if ONLY: PARTS = {k: v for k, v in PARTS.items() if k in ONLY}

def bring(name, P, x0):
    """The source as two objects at x0: `high` (as it came, at its size) and `low` (welded, cut to P['near'])."""
    meshes = []
    if 'make' in P:
        meshes = [o for o in P['make']() if o is not None]
    else:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, P['slot'], 'model.glb'))
        bpy.context.view_layer.update()
        new = [o for o in bpy.data.objects if o not in before]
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
    for o in meshes:
        for m in o.data.materials:
            if m and m.name in P.get('recolour', {}):
                b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
                for l in list(b.inputs['Base Color'].links): m.node_tree.links.remove(l)
                b.inputs['Base Color'].default_value = (*P['recolour'][m.name], 1)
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
    n = kp.tri_count(low.data)
    ca.decimate(low, P['near'] / max(n, 1))
    high = ca.join(meshes, name + '_high')
    print(f'KIT4 {name}: {n} -> {kp.tri_count(low.data)} triangles, {hi[0] - lo[0]:.2f} x {hi[1] - lo[1]:.2f} x {hi[2] - lo[2]:.2f} m', flush=True)
    return high, low, (hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])

# ---- what a source's material says, as an emission for the bake
def sources(mat):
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

def emit(mat, what):
    nt, base, rough, metal = SRCS[mat.name]
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(em.outputs[0], out.inputs[0])
    if what == 'base': feed(nt, em.inputs[0], base); return
    if what == 'pos':
        g = nt.nodes.new('ShaderNodeNewGeometry'); nt.links.new(g.outputs['Position'], em.inputs[0]); return
    c = nt.nodes.new('ShaderNodeCombineColor')
    if what == 'props': c.inputs[0].default_value = 1.0; feed(nt, c.inputs[1], rough); feed(nt, c.inputs[2], metal)
    else: c.inputs[0].default_value = 1.0 if mat.name in PAINT_MATS else 0.0; c.inputs[1].default_value = 1.0 if mat.name in RUBBER_MATS else 0.0; c.inputs[2].default_value = 1.0
    nt.links.new(c.outputs[0], em.inputs[0])

# ---- the parts, side by side: each cut down, unwrapped, and given its furthest copy on charts of its own
ca.setup_cycles()
names = list(PARTS)
highs, lows, far2s, far1s, DIMS = [], [], [], [], {}
PAINT_MATS, RUBBER_MATS, TYRES = set(), set(), {}
for i, name in enumerate(names):
    P = PARTS[name]
    high, low, DIMS[name] = bring(name, P, i * SPACE)
    for m in high.data.materials:
        if not m: continue
        if P.get('paint', ('',))[0] == 'mat' and m.name in P['paint'][1:]: PAINT_MATS.add(m.name)
        if m.name in P.get('rubber', ()): RUBBER_MATS.add(m.name)
    me = low.data
    me.materials.clear()
    for a in [a for a in me.attributes if a.domain == 'CORNER' and a.data_type in ('BYTE_COLOR', 'FLOAT_COLOR')]: me.attributes.remove(a)
    charts = kp.unwrap(low, P.get('density', 1.0))
    how, cap = P['far2']
    lo, hi = kp.bounds([low]); L = hi[0] - lo[0]
    # (sheets across a bicycle's outline: its handlebars, its saddle, its tyres seen end on)
    cross = ((lo[0] + L * 0.72, 0.26, hi[2] - 0.1, hi[2] - 0.02), (lo[0] + 0.02, 0.025, 0.05, 0.62), (hi[0] - 0.02, 0.025, 0.05, 0.62))
    if how == 'solid': f2 = kp.solid_of(low, name + '__far2', cap, 0.04 if P['size'][1] > 1.2 else 0.025)
    elif how == 'card': f2 = kp.card_of(low, name + '__far2', cap, cross=cross[:1])
    elif how == 'shade':
        # (a parasol cut down loses its cloth: its furthest copy is a cone of eight sides on a pole)
        cx, cy = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2; r = (hi[0] - lo[0]) / 2 * 0.96; zt = hi[2] - 0.04; zr = hi[2] - 0.42
        f2 = kp.join([kp.lathe('cone', [(r, zr), (0.0, zt)], None, 8, (cx, cy, 0), cap=False), kp.lathe('pole', [(0.03, 0.02), (0.03, zr)], None, 4, (cx, cy, 0), cap=False),
                      kp.lathe('foot', [(0.0, 0.07), (0.22, 0.05), (0.24, 0.0)], None, 6, (cx, cy, 0), cap=False)], name + '__far2')
    elif how == 'plain':
        f2 = kp.copy_of(low, name + '__far2')
        for _ in range(6):
            if kp.tri_count(f2.data) <= cap: break
            kp.decimate(f2, cap * 0.96 / kp.tri_count(f2.data))
        while f2.data.uv_layers: f2.data.uv_layers.remove(f2.data.uv_layers[0])
    else:
        f2 = kp.far_of(low, name + '__far2', cap)
        while f2.data.uv_layers: f2.data.uv_layers.remove(f2.data.uv_layers[0])
    f2.data.materials.clear()
    kp.unwrap(f2, P.get('density', 1.0) * 0.3)
    extra = [f2]
    if P.get('farcard'):
        f1 = kp.card_of(low, name + '__far', P['far'], cell=0.014, cross=cross)
        kp.unwrap(f1, P.get('density', 1.0) * 0.6); extra.append(f1); far1s.append(f1)
    if P.get('farsolid'):
        f1 = kp.solid_of(low, name + '__far', P['far'], 0.025 if P['size'][1] > 1.2 else 0.016)
        kp.unwrap(f1, P.get('density', 1.0) * 0.6); extra.append(f1); far1s.append(f1)
    if P.get('tyres'): TYRES[i] = ((lo[0] + P['tyres'][0], hi[0] - P['tyres'][0]), P['tyres'][0], P['tyres'][1])
    for o in [low] + extra:
        if 'owner' in o.data.attributes: o.data.attributes.remove(o.data.attributes['owner'])
        tag = o.data.attributes.new('owner', 'INT', 'FACE'); tag.data.foreach_set('value', [i] * len(o.data.polygons))
    print(f'KIT4 {name}: {charts} charts, far2 {kp.tri_count(f2.data)} triangles ({how})', flush=True)
    highs.append(high); lows.append(low); far2s.append(f2)

whole = ca.join(lows, 'kit') if len(lows) > 1 else lows[0]
whole2 = ca.join(far2s, 'kit2') if len(far2s) > 1 else far2s[0]
whole3 = (ca.join(far1s, 'kit3') if len(far1s) > 1 else far1s[0]) if far1s else None
EXTRA = [w for w in (whole2, whole3) if w]
high = ca.join(highs, 'kit_high') if len(highs) > 1 else highs[0]
kp.select([whole] + EXTRA, whole)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
SC.tool_settings.use_uv_select_sync = True
bpy.ops.uv.pack_islands(rotate=True, margin=0.004, scale=True)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.mesh.primitive_plane_add(size=400, location=(60, 0, -0.004)); floor = bpy.context.active_object

one = bpy.data.materials.new('street_kit4'); one.use_nodes = True
nt1 = one.node_tree
target = nt1.nodes.new('ShaderNodeTexImage'); nt1.nodes.active = target
att = nt1.nodes.new('ShaderNodeAttribute'); att.attribute_name = 'owner'
idm = nt1.nodes.new('ShaderNodeMath'); idm.operation = 'MULTIPLY_ADD'; nt1.links.new(att.outputs['Fac'], idm.inputs[0]); idm.inputs[1].default_value = 1 / 64; idm.inputs[2].default_value = 1 / 64
em1 = nt1.nodes.new('ShaderNodeEmission'); nt1.links.new(idm.outputs[0], em1.inputs[0])
nt1.links.new(em1.outputs[0], next(n for n in nt1.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0])
for w in [whole] + EXTRA:
    w.data.materials.clear(); w.data.materials.append(one)
    w.data.polygons.foreach_set('material_index', [0] * len(w.data.polygons))
img = {n: ca.bake_image(n, BAKE) for n in ('ao', 'base', 'props', 'flags', 'owner', 'pos')}

def bake_all(kind, s2a):
    ca.run_bake(whole, kind, selected_to_active=high if s2a else None, cage=0.012, ray=0.05)
    SC.render.bake.use_clear = False
    for w in EXTRA:
        kp.select([high, w], w) if s2a else kp.select([w])
        SC.render.bake.use_selected_to_active = bool(s2a); SC.render.bake.cage_extrusion = 0.1; SC.render.bake.max_ray_distance = 0.4
        bpy.ops.object.bake(type=kind)
    SC.render.bake.use_clear = True

target.image = img['owner']
high.hide_render = True; floor.hide_render = True
bake_all('EMIT', False)
high.hide_render = False
mats = [m for m in high.data.materials if m]
for m in mats: m.use_nodes = True
SRCS = {m.name: sources(m) for m in mats}
SC.cycles.samples = 48; SC.world.light_settings.distance = 0.5
target.image = img['ao']
floor.hide_render = False
bake_all('AO', True)
SC.cycles.samples = 1
for what in ('base', 'props', 'flags') + (('pos',) if TYRES else ()):
    for m in mats: emit(m, what)
    target.image = img[what]
    bake_all('EMIT', True)
src, props, flags, ao, own = (ca.pixels(img[n]) for n in ('base', 'props', 'flags', 'ao', 'owner'))
bpy.data.objects.remove(floor); bpy.data.objects.remove(high)

# ---- the pictures: who owns a texel, where a ray found the source, what is paint
owner = np.rint(own[:, :, 0] * 64).astype(np.int32) - 1
hit = flags[:, :, 2] > 0.5
# (a far copy's skin stands off the source: where its ray found nothing it takes its neighbours' colour)
known = hit | (owner < 0)
if not known.all():
    src = kp.fill_from(src, known); props = kp.fill_from(props, known); ao = kp.fill_from(ao, known)
    flags = kp.fill_from(flags, known)
h, s, v = kp.hsv(src)
mask = np.zeros(src.shape[:2], np.float32); shade = np.ones(src.shape[:2], np.float32)
k = BAKE / 4096
for i, name in enumerate(names):
    P = PARTS[name]; rule = P.get('paint'); mine = owner == i
    if rule and mine.any():
        if rule[0] == 'mat': m = flags[:, :, 0].copy(); sh = np.ones_like(m)
        elif rule[0] == 'light': m = kp.sstep(v, 0.4, 0.65) * (1 - kp.sstep(s, 0.2, 0.35)); sh = v / 0.85
        else:
            _, h0, tol, smin, pv = rule
            dh = np.abs((h - h0 + 0.5) % 1.0 - 0.5)
            m = (1 - kp.sstep(dh, tol, tol * 1.6)) * kp.sstep(s, smin, smin + 0.15) * kp.sstep(v, 0.03, 0.1)
            sh = np.clip(v / pv, 0.3, 1.2)
        m = np.where(mine, m, 0)
        r = int(round(P.get('close', 0) * k))
        if r:
            # (holes closed: what the rule left out inside a painted body, its scratches and dirt, is paint too;
            # metal and rubber stay out)
            body = kp.spread(kp.spread(m, r, np.maximum), r, np.minimum)
            body = np.where((props[:, :, 2] < 0.5) | (m > 0.5), body, m)
            # (a filled hole's own light and dark is not the paint's: it takes the body's around it)
            w = kp.blur(m, r) + 1e-4; near_sh = kp.blur(sh * m, r) / w
            sh = np.where(m > 0.5, sh, near_sh)
            m = np.maximum(m, body)
        m = kp.sstep(kp.blur(m, max(1, int(round(k)))), 0.25, 0.75)
        mask = np.where(mine, m, mask); shade = np.where(mine, sh, shade)
base = src * (1 - mask[..., None]) + (0.74 * shade * mask)[..., None]
rub = (flags[:, :, 1] > 0.5) & (props[:, :, 2] < 0.35)
if TYRES:
    # (a wheel's outer band is its tyre, whatever the source's picture says of it)
    pos = ca.pixels(img['pos']); rub = np.zeros_like(rub)
    for i, (xs, R_, band) in TYRES.items():
        d = np.minimum(*[np.hypot(pos[:, :, 0] - x, pos[:, :, 2] - R_) for x in xs])
        rub |= (owner == i) & (d > R_ - band) & (d < R_ + 0.012)
if rub.any():
    g = np.clip(base.mean(-1) * 0.6, 0.012, 0.04)
    base = np.where(rub[..., None], g[..., None], base)
    props[:, :, 1] = np.where(rub, 0.88, props[:, :, 1]); props[:, :, 2] = np.where(rub, 0.0, props[:, :, 2])
    mask = np.where(rub, 0, mask)
covered = owner >= 0
base = kp.fill_from(base, covered, 6)
maskrgb = np.dstack([np.zeros_like(mask), np.ones_like(mask), mask])

os.makedirs(OUT, exist_ok=True)
stem = os.path.join(OUT, f'street-kit4-{SET}')
sizes = {
    'base': ca.save_texture(stem + '.base', ca.resized(base, BAKE // 2), True),
    'fx': ca.save_texture(stem + '.fx', ca.resized(np.dstack([ao[:, :, 0], props[:, :, 1], props[:, :, 2]]), BAKE // 4), False),
    'mask': ca.save_texture(stem + '.mask', ca.resized(maskrgb, BAKE // 4), False),
}

# ---- each part alone again: near, far, furthest
keep = []; counts = {}
for i, name in enumerate(names):
    def alone(src_obj, nm):
        c = src_obj.copy(); c.data = src_obj.data.copy(); c.name = nm; c.data.name = nm; SC.collection.objects.link(c)
        bm = bmesh.new(); bm.from_mesh(c.data)
        lay = bm.faces.layers.int['owner']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != i], context='FACES')
        bm.to_mesh(c.data); bm.free()
        c.data.transform(Matrix.Translation((-i * SPACE, 0, 0)))
        c.data.attributes.remove(c.data.attributes['owner'])
        return c
    c = alone(whole, name)
    far = alone(whole3, name + '__far') if PARTS[name].get('farcard') or PARTS[name].get('farsolid') else kp.far_of(c, name + '__far', PARTS[name]['far'])
    f2 = alone(whole2, name + '__far2')
    for o in (c, far, f2):
        o.data.validate()
        o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
        o.data.set_sharp_from_angle(angle=math.radians(42))
        keep.append(o)
    lo, hi = ca.face_bounds([c]); lo = Vector(lo); hi = Vector(hi)
    counts[name] = dict(near=kp.tri_count(c.data), far=kp.tri_count(far.data), far2=kp.tri_count(f2.data), radius=round(max(abs(lo[0]), hi[0], abs(lo[1]), hi[1]), 2), height=round(hi[2], 2), size=[round(x, 2) for x in DIMS[name]])
    print(f'KIT4 {name}: {json.dumps(counts[name])}', flush=True)
for w in [whole] + EXTRA: bpy.data.objects.remove(w)
bpy.ops.object.select_all(action='DESELECT')
for o in keep: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=stem + '.raw.glb', export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=True, export_image_format='NONE', export_materials='EXPORT')
sizes['glb'] = os.path.getsize(stem + '.raw.glb')
json.dump(counts, open(stem + '.parts.json', 'w'), indent=1)
print('KIT4 bytes', json.dumps(sizes))
