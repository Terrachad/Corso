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
OUT = os.path.join(ROOT, 'public', 'models', 'furniture.glb')
BLEND = os.path.join(ROOT, 'tools', 'blender', 'furniture.blend')

def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

MATS = {'metal': 0x353b39, 'black': 0x15171a, 'white': 0xe8e6df, 'lens': 0x0c0d0f, 'button': 0xd9b628,
        'green': 0x24342b, 'glow': 0xfff1cf, 'glass': 0x9fb4bf, 'steel': 0x6d7378, 'wood': 0x8a6a4a,
        'advert': 0xf1efe8, 'orange': 0xf07c1c}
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
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', profile=0.5)
    return obj_from_bm(name, bm, mat, bevel > 0)

def lathe(name, prof, at, mat, seg=24):
    """Profile of (radius, height) revolved about Z."""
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
    seg, r, depth = 14, 0.13, 0.22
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
    p = [lathe('collar', [(0.0, 0), (0.13, 0), (0.13, 0.08), (0.1, 0.12), (0.085, 0.3), (0.0, 0.3)], (0, 0, 0), 'metal'),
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
    p = [lathe('base', [(0.0, 0), (0.26, 0), (0.26, 0.12), (0.2, 0.16), (0.2, 0.5), (0.15, 0.58), (0.15, 1.05), (0.11, 1.15), (0.0, 1.15)], (0, 0, 0), 'green', 20),
         cyl('pole', 0.1, 0.065, 7.1, (0, 0, 1.15 + 3.55), 'green', 12),
         lathe('ring', [(0.0, 0), (0.1, 0), (0.1, 0.06), (0.0, 0.06)], (0, 0, 8.25), 'green', 12)]
    # swan neck: a bezier curve with a round bevel, converted to mesh
    cu = bpy.data.curves.new('neck', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.05; cu.bevel_resolution = 2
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

bpy.ops.wm.read_factory_settings(use_empty=True)
MAT_LIST = materials()
objs = [signal(), lamp(), shelter()]
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
if PREVIEWS: previews(objs, PREVIEWS)
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_normals=True, export_texcoords=False, export_materials='EXPORT')
print('wrote', OUT)
