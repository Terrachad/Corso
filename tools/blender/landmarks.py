# Landmark models from Sketchfab (CC-BY, see models/CREDITS.md) made web-ready: transforms baked, ground at
# y = 0, centred on the footprint, triangles and textures capped, WebP. Placement (position, turn, scale on
# the map) lives in src/city/landmarkSites.ts.
#   "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/landmarks.py [-- name]
import bpy, os, sys, mathutils

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'landmarks')

# name: (source file, max triangles, max texture px, drop objects whose name starts with any of these,
#        keep the source's own x/y origin (True) or centre on the bounding box (False),
#        crop: (cx, cy, half x, half y) in source units: scan scatter outside the box is cut away, the
#        model is centred on (cx, cy) and stood on the densest low ground; None = no crop)
JOBS = {
    # owner 2026-11-25: no photo scans in the city (the Arco and Galleria scans were tried and dropped)
    # the shaft stands on the source origin; the low podium beside it would pull a bbox centre off it
    'torre_velasca': ('torre_velasca.glb', 60000, 1024, (), True),
}

def bounds(objs):
    lo = mathutils.Vector((1e18,) * 3); hi = -lo
    for o in objs:
        for v in o.data.vertices:
            lo = mathutils.Vector(map(min, lo, v.co)); hi = mathutils.Vector(map(max, hi, v.co))
    return lo, hi

def run(name, src, max_tris, tex, drop, keep_origin=False, crop=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'models', src))
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in meshes:
        o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.parent = None
        o.matrix_world = mathutils.Matrix.Identity(4)
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH' or o.name.startswith(drop):
            bpy.data.objects.remove(o)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if crop:
        import bmesh
        cx, cy, hx, hy = crop
        zs = []
        for o in meshes:
            zs += [v.co.z for v in o.data.vertices if abs(v.co.x - cx) < hx and abs(v.co.y - cy) < hy]
        zs.sort()
        ground = zs[len(zs) // 200]
        for o in meshes:
            bm = bmesh.new(); bm.from_mesh(o.data)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if abs(v.co.x - cx) > hx or abs(v.co.y - cy) > hy or v.co.z < ground - 0.05], context='VERTS')
            bm.to_mesh(o.data); bm.free()
        for o in meshes:
            o.data.transform(mathutils.Matrix.Translation((-cx, -cy, -ground)))
        meshes = [o for o in meshes if len(o.data.vertices)]
        keep_origin, lo = True, mathutils.Vector((0, 0, 0))
    lo, hi = bounds(meshes)
    if crop:
        lo.z = 0
    shift = mathutils.Matrix.Translation((0, 0, -lo.z) if keep_origin else (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
    for o in meshes:
        o.data.transform(shift)
    total = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    if total > max_tris:
        for o in meshes:
            m = o.modifiers.new('dec', 'DECIMATE')
            m.ratio = max_tris / total
            with bpy.context.temp_override(object=o, active_object=o):
                bpy.ops.object.modifier_apply(modifier='dec')
    for img in bpy.data.images:
        if img.size[0] > tex:
            img.scale(tex, tex * img.size[1] // img.size[0])
    tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    lo, hi = bounds(meshes)
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='WEBP', export_yup=True)
    print(f'LANDMARK {name}: {tris} tris, size {tuple(round(v, 1) for v in (hi - lo))}, {os.path.getsize(out) // 1024} kB')

only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for name, job in JOBS.items():
    if not only or name in only:
        run(name, *job)
