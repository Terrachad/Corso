# Milano Autopilot — street furniture, modelled in Blender from code.
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/furniture.py -- [--previews DIR]
#
# signal   traffic signal: tapered pole with collar, three-aspect head with hooded visors and a black
#          backplate with a white border, push-button box. Lenses face -X at x = -0.2 and heights
#          3.78 / 3.45 / 3.12 m, where the app's live red/amber/green lamps sit (streetFurniture.ts).
# lamp     Milanese street lamp: stepped cast base, tapered pole, swan-neck arm to a bell lantern
#          over x = +1.9 m, glass bowl at ~8.55 m (the app's night glow pools sit under it).
# shelter  ATM bus shelter facing -Z (the road): steel frame, glass back and end, sloped canopy,
#          slatted bench, illuminated advert panel.
# Z up in Blender (glTF Y up). Materials are named; the app keeps their colours as vertex colours.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEWS = argv[argv.index('--previews') + 1] if '--previews' in argv else None
# (the kit's parts are drawn many at a time from one mesh: rounder than needed costs every copy)
LIGHT = '--kit' in argv or '--kit2' in argv
OUT = os.path.join(ROOT, 'public', 'models', 'furniture.glb')
BLEND = os.path.join(ROOT, 'tools', 'blender', 'furniture.blend')

def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

MATS = {'metal': 0x353b39, 'black': 0x15171a, 'white': 0xe8e6df, 'lens': 0x0c0d0f, 'button': 0xd9b628,
        'green': 0x24342b, 'glow': 0xfff1cf, 'glass': 0x9fb4bf, 'steel': 0x6d7378, 'wood': 0x8a6a4a,
        'advert': 0xf1efe8, 'orange': 0xf07c1c,
        # the street kit's own (below)
        'iron': 0x39423d, 'castiron': 0x1d2420, 'galv': 0x8a9094, 'concrete': 0xa39f94, 'amsa': 0x1f5a38,
        'signback': 0x7d8387, 'edgreen': 0x1e3a2c, 'edroof': 0x2c3531, 'picture': 0xffffff}
MI = {n: i for i, n in enumerate(MATS)}

def materials():
    out = []
    for n, h in MATS.items():
        m = bpy.data.materials.new(n); m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*lin(h), 1)
        m.diffuse_color = (*lin(h), 1)
        out.append(m)
    return out

def obj_from_bm(name, bm, mat, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in MAT_LIST: me.materials.append(m)
    for p in me.polygons: p.material_index = MI[mat]; p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob

def cyl(name, r0, r1, h, at, mat, seg=16, axis='Z'):
    if LIGHT: seg = min(seg, 10)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=h)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    if axis == 'Y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(at))
    return obj_from_bm(name, bm, mat)

def box(name, size, at, mat, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, verts=bm.verts, vec=Vector(size))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(at))
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1 if LIGHT else 2, affect='EDGES', profile=0.5)
    return obj_from_bm(name, bm, mat, bevel > 0)

def lathe(name, prof, at, mat, seg=24):
    """Profile of (radius, height) revolved about Z."""
    if LIGHT: seg = min(seg, 12)
    bm = bmesh.new()
    rings = [[bm.verts.new((at[0] + r * math.cos(2 * math.pi * s / seg), at[1] + r * math.sin(2 * math.pi * s / seg), at[2] + z)) for r, z in prof] for s in range(seg)]
    for s in range(seg):
        A, B = rings[s], rings[(s + 1) % seg]
        for i in range(len(prof) - 1): bm.faces.new((A[i], A[i + 1], B[i + 1], B[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mat)

def visor(name, y, mat):
    """Hood over a lens: the upper ~240° of a short tube sticking out towards -X."""
    bm = bmesh.new()
    seg, r, depth = (8 if LIGHT else 14), 0.13, 0.22
    a0, a1 = math.radians(-30), math.radians(210)
    outer = [(math.cos(a0 + (a1 - a0) * i / seg), math.sin(a0 + (a1 - a0) * i / seg)) for i in range(seg + 1)]
    v = [[bm.verts.new((-0.18 - depth * k, c * r * rr, y + s_ * r * rr)) for (c, s_) in outer] for k in (0, 1) for rr in (1.0,)]
    vi = [[bm.verts.new((-0.18 - depth * k, c * r * 0.9, y + s_ * r * 0.9)) for (c, s_) in outer] for k in (0, 1)]
    for i in range(seg):
        bm.faces.new((v[0][i], v[0][i + 1], v[1][i + 1], v[1][i]))
        bm.faces.new((vi[1][i], vi[1][i + 1], vi[0][i + 1], vi[0][i]))
        bm.faces.new((v[1][i], v[1][i + 1], vi[1][i + 1], vi[1][i]))
    return obj_from_bm(name, bm, mat)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name; ob.data.name = name
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    ob.data.set_sharp_from_angle(angle=math.radians(40))
    print(f'{name}: {len(ob.data.polygons)} triangles')
    return ob

def signal():
    p = [lathe('collar', [(0.0, -0.12), (0.13, -0.12), (0.13, 0.08), (0.1, 0.12), (0.085, 0.3), (0.0, 0.3)], (0, 0, 0), 'metal'),
         cyl('pole', 0.075, 0.062, 3.0, (0, 0, 1.65), 'metal', 14),
         cyl('cap', 0.07, 0.04, 0.06, (0, 0, 3.98), 'metal', 14),
         box('bracket', (0.12, 0.1, 0.9), (0.02, 0, 3.45), 'metal', 0.01),
         box('housing', (0.24, 0.32, 1.02), (-0.06, 0, 3.45), 'black', 0.03),
         box('backplate', (0.025, 0.58, 1.2), (0.075, 0, 3.45), 'black', 0.01)]
    # white border round the backplate (four thin strips just proud of it)
    for z, w, h in ((4.04, 0.58, 0.03), (2.86, 0.58, 0.03)):
        p.append(box('border', (0.028, w, h), (0.077, 0, z), 'white'))
    for yy in (-0.28, 0.28):
        p.append(box('border', (0.028, 0.03, 1.2), (0.077, yy, 3.45), 'white'))
    for z in (3.78, 3.45, 3.12):
        p.append(cyl('lens', 0.105, 0.105, 0.02, (-0.183, 0, z), 'lens', 20, 'X'))
        p.append(visor('visor', z, 'black'))
    p.append(box('button', (0.1, 0.12, 0.2), (-0.09, 0, 1.15), 'button', 0.015))
    p.append(box('button_plate', (0.01, 0.08, 0.08), (-0.142, 0, 1.18), 'black'))
    return join(p, 'signal')

def lamp():
    p = [lathe('base', [(0.0, -0.12), (0.26, -0.12), (0.26, 0.12), (0.2, 0.16), (0.2, 0.5), (0.15, 0.58), (0.15, 1.05), (0.11, 1.15), (0.0, 1.15)], (0, 0, 0), 'green', 20),
         cyl('pole', 0.1, 0.065, 7.1, (0, 0, 1.15 + 3.55), 'green', 12),
         lathe('ring', [(0.0, 0), (0.1, 0), (0.1, 0.06), (0.0, 0.06)], (0, 0, 8.25), 'green', 12)]
    # swan neck: a bezier curve with a round bevel, converted to mesh
    cu = bpy.data.curves.new('neck', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.05; cu.bevel_resolution = 1 if LIGHT else 2; cu.resolution_u = 8 if LIGHT else 12
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(1)
    a, b = sp.bezier_points
    a.co = (0, 0, 8.25); a.handle_left = (0, 0, 7.9); a.handle_right = (0, 0, 9.35)
    b.co = (1.9, 0, 8.95); b.handle_left = (1.25, 0, 9.55); b.handle_right = (2.2, 0, 8.7)
    ob = bpy.data.objects.new('neck', cu); bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.view_layer.objects.active
    for m in MAT_LIST: ob.data.materials.append(m)
    for poly in ob.data.polygons: poly.material_index = MI['green']; poly.use_smooth = True
    p.append(ob)
    p.append(lathe('hood', [(0.0, 0.32), (0.06, 0.32), (0.1, 0.26), (0.36, 0.08), (0.44, 0.0), (0.42, -0.03), (0.0, -0.03)], (1.9, 0, 8.6), 'green', 24))
    p.append(lathe('bowl', [(0.0, -0.03), (0.38, -0.03), (0.33, -0.12), (0.2, -0.18), (0.0, -0.2)], (1.9, 0, 8.6), 'glow', 24))
    return join(p, 'lamp')

def shelter():
    p = []
    for x in (-1.55, 1.55):
        for z in (0.62, -0.55):
            p.append(box('post', (0.07, 0.07, 2.55), (x, z, 1.27), 'steel'))
    roof = box('canopy', (3.35, 1.55, 0.07), (0, 0.04, 2.6), 'steel', 0.02)
    for v in roof.data.vertices: v.co.z += (v.co.y - 0.04) * 0.08
    p.append(roof)
    p.append(box('fascia', (3.35, 0.03, 0.18), (0, -0.74, 2.52), 'orange'))
    p.append(box('back_glass', (3.0, 0.02, 2.05), (0, 0.62, 1.25), 'glass'))
    p.append(box('end_glass', (0.02, 1.0, 2.05), (-1.55, 0.06, 1.25), 'glass'))
    p.append(box('advert', (0.12, 1.0, 1.75), (1.55, 0.06, 1.15), 'advert', 0.01))
    p.append(box('advert_frame', (0.14, 1.04, 0.05), (1.55, 0.06, 2.05), 'steel'))
    for i in range(4):
        p.append(box('slat', (2.0, 0.09, 0.035), (-0.1, 0.22 + i * 0.1, 0.48), 'wood', 0.008))
    for x in (-0.95, 0.75):
        p.append(box('bench_leg', (0.05, 0.36, 0.46), (x, 0.36, 0.23), 'steel'))
    p.append(cyl('stop_pole', 0.04, 0.04, 2.9, (1.95, -0.5, 1.45), 'steel', 10))
    p.append(box('stop_sign', (0.04, 0.5, 0.38), (1.95, -0.5, 2.75), 'orange', 0.01))
    p.append(box('stop_label', (0.042, 0.4, 0.12), (1.95, -0.5, 2.8), 'white'))
    ob = join(p, 'shelter')
    # the app wants the open side towards -Z, which is Blender +Y: mirror the shelter across Y
    ob.data.transform(Matrix.Scale(-1, 4, (0, 1, 0)))
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    return ob

def previews(objs, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_shadows = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700
    cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    for i, o in enumerate(objs): o.location = (i * 5.0, 0, 0)
    cam.location = Vector((5.0, -13, 6.5))
    cam.rotation_euler = (Vector((5.0, 0, 3.2)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(folder, 'furniture.png')
    bpy.ops.render.render(write_still=True)
    for o in objs: o.location = (0, 0, 0)


# ---- the street kit (?v=next): Milan's street furniture on one atlas -------------------------------------------------
# Writes public/models/street-kit.glb (geometry, one UV set, one mesh a part) and street-kit.{base,fx,mask}.webp
# (base: colour; fx: R occlusion, G roughness, B metalness; mask: R glow, G opacity). The app draws the parts
# from two instanced meshes that hold several parts each (src/render/models/streetKit.ts). Parts stand on z = 0.
#   tram_pole   7 m tapered steel pole of the tram overhead: cast base, collar, clamp ring, finial
#   hung_lamp   the lantern hung from a span wire (its top at z = 0, hanging down)
#   lampione, signal, shelter   the three models above, textured
#   bollard     the cast-iron post; panettone: the concrete dome; bin: the green litter bin; rack: five bike hoops
#   edicola     a newspaper kiosk (its counter faces -y)
#   sign_*      Italian signs on a galvanised pole, the face toward -x: stop, precedenza, sosta (no parking),
#               pedoni (crossing), trenta (30 limit), dritto (ahead only)
# Every part that stands on a pavement goes 12 cm into it: where the pavement ramps down to a crossing nothing floats.
# The bake's helpers are the car atlas's (car_atlas.py).
KIT = '--kit' in argv
FIN = {  # material: (roughness, metalness, glow, opacity, grime)
    'metal': (0.5, 0.5, 0, 1, 0.12), 'black': (0.45, 0.2, 0, 1, 0.08), 'white': (0.6, 0, 0, 1, 0.1), 'lens': (0.12, 0, 0, 1, 0),
    'button': (0.5, 0, 0, 1, 0.1), 'green': (0.5, 0.45, 0, 1, 0.14), 'glow': (0.25, 0, 1, 1, 0), 'glass': (0.06, 0, 0, 0.32, 0.05),
    'steel': (0.38, 0.75, 0, 1, 0.1), 'wood': (0.7, 0, 0, 1, 0.2), 'advert': (0.5, 0, 0.25, 1, 0.05), 'orange': (0.5, 0, 0, 1, 0.1),
    'iron': (0.52, 0.55, 0, 1, 0.16), 'castiron': (0.58, 0.5, 0, 1, 0.18), 'galv': (0.42, 0.8, 0, 1, 0.14), 'concrete': (0.92, 0, 0, 1, 0.3),
    'amsa': (0.5, 0.25, 0, 1, 0.14), 'signback': (0.5, 0.6, 0, 1, 0.1), 'edgreen': (0.5, 0.2, 0, 1, 0.14), 'edroof': (0.55, 0.4, 0, 1, 0.2),
    'picture': (0.45, 0, 0, 1, 0.04),
}
DENSITY = {'edicola': 1.1, 'shelter': 0.9, 'tram_pole': 0.7, 'lampione': 0.7, 'signal': 1.2, 'panettone': 1.3, 'bin': 1.4, 'bollard': 1.2}

def tram_pole():
    p = [lathe('base', [(0.0, -0.12), (0.2, -0.12), (0.2, 0.06), (0.17, 0.1), (0.165, 0.55), (0.185, 0.6), (0.185, 0.66), (0.14, 0.74), (0.125, 0.95), (0.0, 0.95)], (0, 0, 0), 'iron', 12),
         cyl('lower', 0.11, 0.1, 3.0, (0, 0, 2.45), 'iron', 12),
         lathe('collar', [(0.0, 0), (0.125, 0), (0.13, 0.035), (0.125, 0.07), (0.0, 0.07)], (0, 0, 3.93), 'iron', 12),
         cyl('upper', 0.092, 0.075, 3.02, (0, 0, 5.49), 'iron', 10),
         lathe('clamp', [(0.0, 0), (0.098, 0), (0.098, 0.07), (0.0, 0.07)], (0, 0, 6.7), 'castiron', 10),
         lathe('finial', [(0.0, 0), (0.085, 0), (0.085, 0.03), (0.05, 0.06), (0.07, 0.1), (0.075, 0.14), (0.05, 0.19), (0.0, 0.21)], (0, 0, 7.0), 'iron', 10)]
    return join(p, 'tram_pole')

def hung_lamp():
    p = [box('clamp', (0.1, 0.06, 0.06), (0, 0, -0.02), 'castiron', 0.008),
         cyl('stem', 0.018, 0.018, 0.34, (0, 0, -0.21), 'castiron', 6),
         lathe('cap', [(0.0, 0.0), (0.07, 0.0), (0.1, -0.04), (0.1, -0.1), (0.0, -0.1)], (0, 0, -0.36), 'green', 12),
         lathe('hood', [(0.0, 0.0), (0.1, 0.0), (0.16, -0.05), (0.36, -0.13), (0.39, -0.17), (0.37, -0.185), (0.0, -0.185)], (0, 0, -0.45), 'green', 16),
         lathe('bowl', [(0.0, -0.185), (0.32, -0.185), (0.28, -0.25), (0.16, -0.3), (0.0, -0.31)], (0, 0, -0.45), 'glow', 16)]
    return join(p, 'hung_lamp')

def bollard():
    prof = [(0.0, -0.12), (0.085, -0.12), (0.085, 0.05), (0.066, 0.1), (0.052, 0.2), (0.045, 0.78), (0.06, 0.8), (0.06, 0.83), (0.038, 0.87),
            (0.06, 0.93), (0.07, 0.985), (0.06, 1.04), (0.03, 1.07), (0.0, 1.075)]
    return join([lathe('post', prof, (0, 0, 0), 'castiron', 8)], 'bollard')

def panettone():
    prof = [(0.0, -0.12), (0.27, -0.12), (0.276, 0.04), (0.27, 0.14), (0.25, 0.26), (0.21, 0.36), (0.15, 0.43), (0.07, 0.47), (0.0, 0.48)]
    return join([lathe('dome', prof, (0, 0, 0), 'concrete', 12)], 'panettone')

def litter_bin():
    p = [lathe('foot', [(0.0, -0.12), (0.12, -0.12), (0.12, 0.02), (0.035, 0.04), (0.035, 0.24), (0.0, 0.24)], (0, 0, 0), 'steel', 8),
         lathe('body', [(0.0, 0.22), (0.17, 0.22), (0.19, 0.26), (0.2, 0.95), (0.212, 0.97), (0.2, 0.99), (0.185, 0.97), (0.175, 0.32), (0.0, 0.32)], (0, 0, 0), 'amsa', 12),
         lathe('hood', [(0.0, 1.2), (0.1, 1.19), (0.2, 1.14), (0.232, 1.1), (0.22, 1.09), (0.0, 1.09)], (0, 0, 0), 'amsa', 12),
         box('label', (0.006, 0.13, 0.09), (0.2, 0, 0.72), 'white')]
    for a in (60, 180, 300):
        p.append(box('stay', (0.02, 0.02, 0.14), (0.2 * math.cos(math.radians(a)), 0.2 * math.sin(math.radians(a)), 1.03), 'amsa'))
    return join(p, 'bin')

def tube(name, pts, r, mat, res=0):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = res
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for q, c in zip(sp.points, pts): q.co = (*c, 1)
    ob = bpy.data.objects.new(name, cu); bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.view_layer.objects.active
    for m in MAT_LIST: ob.data.materials.append(m)
    for poly in ob.data.polygons: poly.material_index = MI[mat]; poly.use_smooth = True
    return ob

def rack():
    p = []
    for i in range(5):
        x = (i - 2) * 0.7
        p.append(tube('hoop', [(x, -0.375, -0.12), (x, -0.375, 0.64), (x, -0.31, 0.77), (x, -0.2, 0.8), (x, 0.2, 0.8), (x, 0.31, 0.77), (x, 0.375, 0.64), (x, 0.375, -0.12)], 0.024, 'galv', 1))
    return join(p, 'rack')

def quad_yz(name, x, w, h, zc, mat, face=-1, yc=0.0):
    """A quad in the yz plane facing -x (face = -1) or +x, with UVMap over the whole picture as a reader sees it."""
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    cs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    f = bm.faces.new([bm.verts.new((x, yc + face * a * w / 2, zc + b * h / 2)) for a, b in cs])
    for l, (a, b) in zip(f.loops, cs): l[uvl].uv = (a * 0.5 + 0.5, b * 0.5 + 0.5)
    return obj_from_bm(name, bm, mat, False)

def quad_xz(name, y, w, h, zc, mat, face=-1, xc=0.0):
    """The same in the xz plane, facing -y (face = -1) or +y."""
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    cs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    f = bm.faces.new([bm.verts.new((xc - face * a * w / 2, y, zc + b * h / 2)) for a, b in cs])
    for l, (a, b) in zip(f.loops, cs): l[uvl].uv = (a * 0.5 + 0.5, b * 0.5 + 0.5)
    return obj_from_bm(name, bm, mat, False)

def edicola(pics):
    p = [box('plinth', (2.7, 2.1, 0.24), (0, 0, 0.0), 'castiron'),
         box('body', (2.6, 2.0, 2.2), (0, 0, 1.22), 'edgreen', 0.02),
         box('eave', (3.0, 2.4, 0.1), (0, 0, 2.37), 'edgreen', 0.015),
         box('shelf', (2.4, 0.34, 0.05), (0, -1.15, 0.86), 'edgreen', 0.008),
         box('fascia', (2.3, 0.05, 0.32), (0, -1.02, 2.12), 'edgreen'),
         lathe('finial', [(0.0, 0), (0.06, 0), (0.03, 0.1), (0.05, 0.16), (0.0, 0.24)], (0, 0, 2.94), 'edroof', 8)]
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=1.72, radius2=0.22, depth=0.52)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 8, 3, 'Z'))
    bmesh.ops.scale(bm, verts=bm.verts, vec=Vector((1.0, 0.82, 1.0)))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((0, 0, 2.42 + 0.26)))
    p.append(obj_from_bm('roof', bm, 'edroof', False))
    aw = box('awning', (2.8, 0.95, 0.03), (0, 0, 0), 'edgreen')
    aw.data.transform(Matrix.Translation((0, -1.42, 2.16)) @ Matrix.Rotation(math.radians(14), 4, 'X'))
    p.append(aw)
    for o, pic in ((quad_xz('counter', -1.004, 2.2, 1.12, 1.46, 'picture'), 'covers'), (quad_xz('name', -1.047, 2.2, 0.26, 2.12, 'picture'), 'edicola'),
                   (quad_yz('side_l', -1.304, 1.5, 1.4, 1.35, 'picture'), 'covers'), (quad_yz('side_r', 1.304, 1.5, 1.4, 1.35, 'picture', 1), 'covers')):
        o['pic'] = pic; p.append(o)
    return join_pics(p, 'edicola', pics)

def sign(kind, outline, pics):
    """A sign on its pole: `outline` is the face's corners as a reader sees them (m, about its centre)."""
    zc, x = 2.5, -0.045
    p = [cyl('pole', 0.03, 0.03, 3.07, (0, 0, 1.415), 'galv', 8), box('clip', (0.04, 0.1, 0.06), (-0.015, 0, zc), 'galv')]
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    f = bm.faces.new([bm.verts.new((x, -u, zc + v)) for u, v in outline])
    for l, (u, v) in zip(f.loops, outline): l[uvl].uv = (u + 0.5, v + 0.5)
    face = obj_from_bm('face', bm, 'picture', False); face['pic'] = kind
    bm = bmesh.new()
    back = [bm.verts.new((x + 0.008, -u, zc + v)) for u, v in outline]
    front = [bm.verts.new((x, -u, zc + v)) for u, v in outline]
    bm.faces.new(list(reversed(back)))
    n = len(outline)
    for i in range(n):
        bm.faces.new((front[i], back[i], back[(i + 1) % n], front[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    p += [face, obj_from_bm('back', bm, 'signback', False)]
    return join_pics(p, 'sign_' + kind, pics)

def join_pics(objs, name, pics):
    """join() that remembers which picture each 'picture' face shows (a face attribute, read at the bake)."""
    for o in objs:
        a = o.data.attributes.new('pic', 'INT', 'FACE')
        a.data.foreach_set('value', [pics.index(o['pic']) + 1 if 'pic' in o else 0] * len(o.data.polygons))
    return join(objs, name)

def kit_pictures():
    """The sign faces and the kiosk's pictures, each on a 1 m canvas (the kiosk's on their own), drawn as flat shapes."""
    import car_atlas as ca
    red, blue, white, black = (0.46, 0.012, 0.012), (0.0, 0.065, 0.33), (0.72, 0.72, 0.7), (0.02, 0.02, 0.02)
    def poly(pts, z):
        bm = bmesh.new(); bm.faces.new([bm.verts.new((x, y, z)) for x, y in pts]); return bm
    def ring(r, n, z, turn=0.0, sx=1.0, sy=1.0, cx=0.0, cy=0.0):
        return poly([(cx + sx * r * math.cos(turn + 2 * math.pi * i / n), cy + sy * r * math.sin(turn + 2 * math.pi * i / n)) for i in range(n)], z)
    def rect(x0, y0, x1, y1, z, turn=0.0):
        c, s = math.cos(turn), math.sin(turn)
        return poly([(x * c - y * s, x * s + y * c) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))], z)
    def text(body, h, max_w, cx, cy, z, bold=0.02):
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = body; cu.offset = bold
        o = bpy.data.objects.new('t', cu); bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(o); bpy.data.curves.remove(cu)
        bm = bmesh.new(); bm.from_mesh(me); bpy.data.meshes.remove(me)
        xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]
        k = h / (max(ys) - min(ys)); kx = min(k, max_w / (max(xs) - min(xs)))
        mx, my = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        for v in bm.verts: v.co = (cx + (v.co.x - mx) * kx, cy + (v.co.y - my) * k, z)
        return bm
    tri = lambda r, z, up=False: poly([(-0.866 * r, (-0.5 if up else 0.5) * r), (0.866 * r, (-0.5 if up else 0.5) * r), (0, (1 if up else -1) * r)][::1 if up else -1], z)
    import random
    rnd = random.Random(7)
    covers = [([rect(-0.5, -0.5, 0.5, 0.5, 0)], (0.03, 0.03, 0.03))]
    for r in range(4):
        for c in range(11):
            x0 = -0.49 + c * 0.089; y0 = -0.47 + r * 0.24
            col = tuple(min(1, max(0, v)) for v in (rnd.choice((0.7, 0.5, 0.08, 0.6, 0.75)), rnd.choice((0.65, 0.1, 0.3, 0.5, 0.7)), rnd.choice((0.6, 0.1, 0.45, 0.2, 0.7))))
            covers.append(([rect(x0, y0, x0 + 0.08, y0 + 0.21, 0.001)], col))
            covers.append(([rect(x0 + 0.008, y0 + 0.15, x0 + 0.072, y0 + 0.195, 0.002)], rnd.choice((white, black, red, (0.7, 0.6, 0.05)))))
    P = {
        'stop': [([ring(0.5, 8, 0, math.pi / 8)], white), ([ring(0.325 / 0.9239 * 0.93, 8, 0.001, math.pi / 8)], red), ([text('STOP', 0.2, 0.46, 0, 0, 0.002, 0.03)], white)],
        'precedenza': [([rect(-0.5, -0.5, 0.5, 0.5, 0)], red), ([tri(0.33, 0.001)], white)],
        'sosta': [([rect(-0.5, -0.5, 0.5, 0.5, 0)], red), ([ring(0.235, 32, 0.001)], blue), ([rect(-0.3, -0.038, 0.3, 0.038, 0.002, -math.pi / 4)], red)],
        'pedoni': [([rect(-0.5, -0.5, 0.5, 0.5, 0)], blue), ([tri(0.24, 0.001, True)], white), ([ring(0.03, 10, 0.002, cx=0.0, cy=0.085)], black),
                   ([rect(-0.022, -0.045, 0.022, 0.05, 0.002), rect(-0.012, -0.13, 0.012, -0.04, 0.002, 0.3), rect(-0.012, -0.13, 0.012, -0.04, 0.002, -0.3)], black)],
        'trenta': [([rect(-0.5, -0.5, 0.5, 0.5, 0)], red), ([ring(0.235, 32, 0.001)], white), ([text('30', 0.2, 0.34, 0, 0, 0.002, 0.03)], black)],
        'dritto': [([rect(-0.5, -0.5, 0.5, 0.5, 0)], blue), ([rect(-0.035, -0.2, 0.035, 0.08, 0.001), poly([(-0.11, 0.06), (0.11, 0.06), (0, 0.22)], 0.001)], white)],
        'covers': covers,
        'edicola': [([rect(-0.5, -0.5, 0.5, 0.5, 0)], (0.014, 0.045, 0.028)), ([text('EDICOLA', 0.5, 0.62, 0, 0, 0.001, 0.02)], (0.8, 0.74, 0.5))],
    }
    out = {}
    for name, layers in P.items():
        target = bpy.data.images.new(name + '_bake', 512, 512, alpha=False, float_buffer=True); target.colorspace_settings.name = 'Non-Color'
        highs = []
        for i, (bms, col) in enumerate(layers):
            m = bpy.data.materials.new(f'{name}_l{i}'); ca.emit_tree(m, target, colour=col)
            highs.append(ca.mesh_from(bms, f'{name}_l{i}', m))
        high = ca.join(highs, name + '_high')
        tm = bpy.data.materials.new(name + '_t'); ca.emit_tree(tm, target, colour=(0, 0, 0))
        low = ca.mesh_from([rect(-0.5, -0.5, 0.5, 0.5, 0)], name + '_low', tm)
        uv = low.data.uv_layers.new(name='UVMap')
        for l, c in zip(low.data.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[l.index].uv = c
        ca.run_bake(low, selected_to_active=high, margin=2)
        a = ca.pixels(target).reshape(256, 2, 256, 2, 3).mean(axis=(1, 3))
        img = bpy.data.images.new(name, 256, 256, alpha=False, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
        px = ca.np.ones((256, 256, 4), ca.np.float32); px[:, :, :3] = a
        img.pixels.foreach_set(px.ravel())
        bpy.data.images.remove(target); bpy.data.objects.remove(high); bpy.data.objects.remove(low)
        out[name] = img
    return out

def kit_emit(mat, target, colour, grime, images=None):
    """A material as an emission for the bake: its colour (or, on picture faces, the picture its face names),
    weathered: blotches of grime in the object's own space and a darker foot."""
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(em.outputs[0], out.inputs[0])
    if images:
        last = None
        att = nt.nodes.new('ShaderNodeAttribute'); att.attribute_name = 'pic'
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
        for i, img in enumerate(images):
            tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img; tex.extension = 'EXTEND'; nt.links.new(uv.outputs[0], tex.inputs[0])
            if last is None:
                last = tex.outputs[0]; continue
            eq = nt.nodes.new('ShaderNodeMath'); eq.operation = 'COMPARE'; eq.inputs[1].default_value = i + 1; eq.inputs[2].default_value = 0.1
            nt.links.new(att.outputs['Fac'], eq.inputs[0])
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
            nt.links.new(eq.outputs[0], mix.inputs[0]); nt.links.new(last, mix.inputs[6]); nt.links.new(tex.outputs[0], mix.inputs[7])
            last = mix.outputs[2]
    else:
        rgb = nt.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*colour, 1); last = rgb.outputs[0]
    if grime:
        co = nt.nodes.new('ShaderNodeTexCoord')
        noise = nt.nodes.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 5.0; noise.inputs['Detail'].default_value = 5.0
        nt.links.new(co.outputs['Object'], noise.inputs['Vector'])
        ramp = nt.nodes.new('ShaderNodeMapRange'); ramp.inputs[1].default_value = 0.35; ramp.inputs[2].default_value = 0.7
        ramp.inputs[3].default_value = 1.0 - grime; ramp.inputs[4].default_value = 1.0
        nt.links.new(noise.outputs['Fac'], ramp.inputs[0])
        sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(co.outputs['Object'], sep.inputs[0])
        foot = nt.nodes.new('ShaderNodeMapRange'); foot.inputs[1].default_value = 0.0; foot.inputs[2].default_value = 0.35
        foot.inputs[3].default_value = 1.0 - grime * 1.2; foot.inputs[4].default_value = 1.0
        nt.links.new(sep.outputs[2], foot.inputs[0])
        mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; nt.links.new(ramp.outputs[0], mul.inputs[0]); nt.links.new(foot.outputs[0], mul.inputs[1])
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1.0
        nt.links.new(last, mx.inputs[6]); nt.links.new(mul.outputs[0], mx.inputs[7]); last = mx.outputs[2]
    nt.links.new(last, em.inputs[0])
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = target; nt.nodes.active = t; t.select = True

def build_kit(make=None, stem='street-kit', paint=()):
    """`make`: another kit's parts (tools/blender/street_kit2.py), written under `stem`; `paint`: the materials whose
    faces the mask's blue marks, for the app to colour copy by copy."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import car_atlas as ca
    np = ca.np
    ca.setup_cycles()
    pictures = kit_pictures()
    pics = list(pictures)
    def sq(s): return [(-s, -s), (s, -s), (s, s), (-s, s)]
    def ngon(r, n, turn=0.0): return [(r * math.cos(turn + 2 * math.pi * i / n), r * math.sin(turn + 2 * math.pi * i / n)) for i in range(n)]
    lampione = lamp(); lampione.name = 'lampione'
    parts = make(pics) if make else [tram_pole(), hung_lamp(), lampione, signal(), shelter(), bollard(), panettone(), litter_bin(), rack(), edicola(pics),
             sign('stop', ngon(0.325 / 0.9239, 8, math.pi / 8), pics), sign('precedenza', [(0.45, 0.26), (-0.45, 0.26), (0.0, -0.52)], pics),
             sign('sosta', ngon(0.3, 16), pics), sign('pedoni', sq(0.3), pics), sign('trenta', ngon(0.3, 16), pics), sign('dritto', ngon(0.3, 16), pics)]
    names = [o.name for o in parts]
    SIZE = 2048
    for i, o in enumerate(parts):
        me = o.data
        if 'pic' not in me.attributes:
            me.attributes.new('pic', 'INT', 'FACE')
        if not me.uv_layers: me.uv_layers.new(name='UVMap')
        me.uv_layers[0].name = 'UVMap'
        tag = me.attributes.new('owner', 'INT', 'FACE'); tag.data.foreach_set('value', [i] * len(me.polygons))
        me.uv_layers.new(name='atlas'); me.uv_layers.active = me.uv_layers['atlas']; me.uv_layers['atlas'].active_render = True
        ca.select([o])
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        uvs = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['atlas'].data.foreach_get('uv', uvs); uvs = uvs.reshape(-1, 2)
        a3 = sum(p.area for p in me.polygons); a2 = 0.0
        for p in me.polygons:
            q = uvs[p.loop_start:p.loop_start + p.loop_total]
            a2 += 0.5 * abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]))
        d = 3.0 if o.name.startswith('sign_') else DENSITY.get(o.name, 1.0)
        me.uv_layers['atlas'].data.foreach_set('uv', (uvs * math.sqrt(a3 / max(a2, 1e-12)) * d).ravel())
        # (apart, so no part shades another in the occlusion pass; the hung lamp is lifted off the floor)
        o.data.transform(Matrix.Translation((i * 9.0, 0, 9.0 if o.name == 'hung_lamp' else 0)))
    whole = ca.join(parts, 'kit')
    ca.select([whole])
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    bpy.ops.uv.pack_islands(rotate=True, margin=0.003, scale=True, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.mesh.primitive_plane_add(size=400, location=(60, 0, -0.004)); floor = bpy.context.active_object
    img_base, img_props, img_mask, img_ao = (ca.bake_image(n, SIZE) for n in ('base', 'props', 'mask', 'ao'))
    sc = bpy.context.scene
    sc.cycles.samples = 96; sc.world.light_settings.distance = 0.7
    mats = [m for m in whole.data.materials if m]
    for m in mats:
        m.use_nodes = True
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img_ao; m.node_tree.nodes.active = t
    ca.run_bake(whole, 'AO')
    sc.cycles.samples = 1
    imgs = [pictures[n] for n in pics]
    for m in mats:
        r, me_, glow, op, grime = FIN[m.name]
        kit_emit(m, img_base, lin(MATS[m.name]), grime, imgs if m.name == 'picture' else None)
    ca.run_bake(whole)
    for m in mats:
        r, me_, glow, op, grime = FIN[m.name]; ca.emit_tree(m, img_props, colour=(1.0, r, me_))
    ca.run_bake(whole)
    for m in mats:
        r, me_, glow, op, grime = FIN[m.name]; ca.emit_tree(m, img_mask, colour=(glow, op, 1.0 if m.name in paint else 0.0))
    ca.run_bake(whole)
    base, props, mask, ao = (ca.pixels(i) for i in (img_base, img_props, img_mask, img_ao))
    bpy.data.objects.remove(floor)
    out_dir = os.path.join(ROOT, 'public', 'models')
    os.makedirs(os.path.dirname(os.path.join(out_dir, stem)), exist_ok=True)
    sizes = {
        'base': ca.save_texture(os.path.join(out_dir, stem + '.base'), ca.resized(base, 1024), True),
        'fx': ca.save_texture(os.path.join(out_dir, stem + '.fx'), ca.resized(np.dstack([ao[:, :, 0], props[:, :, 1], props[:, :, 2]]), 512), False),
        'mask': ca.save_texture(os.path.join(out_dir, stem + '.mask'), ca.resized(mask, 256), False),
    }
    one = bpy.data.materials.new('street_kit'); one.use_nodes = True
    me = whole.data
    me.materials.clear(); me.materials.append(one); me.polygons.foreach_set('material_index', [0] * len(me.polygons))
    me.uv_layers.remove(me.uv_layers['UVMap'])
    keep = []
    for i, nm in enumerate(names):
        c = whole.copy(); c.data = whole.data.copy(); c.name = nm; c.data.name = nm; bpy.context.scene.collection.objects.link(c)
        bm = bmesh.new(); bm.from_mesh(c.data)
        lay = bm.faces.layers.int['owner']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != i], context='FACES')
        bm.to_mesh(c.data); bm.free()
        c.data.transform(Matrix.Translation((-i * 9.0, 0, -9.0 if nm == 'hung_lamp' else 0)))
        for a in ('owner', 'pic'):
            if a in c.data.attributes: c.data.attributes.remove(c.data.attributes[a])
        keep.append(c)
        print(f'KIT {nm}: {len(c.data.polygons)} triangles')
    bpy.data.objects.remove(whole)
    bpy.ops.object.select_all(action='DESELECT')
    for o in keep: o.select_set(True)
    out = os.path.join(out_dir, stem + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_normals=True, export_texcoords=True, export_image_format='NONE', export_materials='EXPORT')
    sizes['glb'] = os.path.getsize(out)
    print('KIT bytes', sizes)

KIT2 = '--kit2' in argv
if KIT2: exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'street_kit2.py'), encoding='utf8').read())
bpy.ops.wm.read_factory_settings(use_empty=True)
MAT_LIST = materials()
if KIT2:
    build_kit(KIT2_PARTS, 'v2/street-kit2', KIT2_PAINT)
    sys.exit(0)
if KIT:
    build_kit()
    sys.exit(0)
objs = [signal(), lamp(), shelter()]
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
if PREVIEWS: previews(objs, PREVIEWS)
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=False, export_materials='EXPORT')
print('wrote', OUT)
