# The tram: "Kaohsiung Circular Light Rail CAF Urbos 3" by JoTrain (Sketchfab Free Standard licence, see
# models/CREDITS.md), repainted in Milan's ATM orange and split into its five modules so it can bend through
# curves (src/sim/trams.ts lays each module on the track). Writes public/models/tram.glb with nodes
# module_0 (front, +x) .. module_4, each centred on its own module, x forward, y up.
#   "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/tram.py
import bpy, os, math, colorsys, mathutils
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'models', 'kaohsiung_circular_light_rail_caf_urbos_3.glb')
OUT = os.path.join(ROOT, 'public', 'models', 'tram.glb')
# module centres along x in the source (m), front first; boundaries halfway between them
CENTRES = [12.7, 5.8, 0.0, -5.8, -12.7]
MAX_TRIS = 48000
TEX = 1024
ATM_ORANGE_HUE = 0.075   # ATM's tram orange

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in meshes:
    M = o.matrix_world.copy(); o.parent = None
    o.data = o.data.copy(); o.data.transform(M); o.matrix_world = mathutils.Matrix.Identity(4)
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH':
        bpy.data.objects.remove(o)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']

# repaint: the livery's green becomes ATM orange in the base-colour textures of the body and doors
def base_images():
    out = set()
    for m in bpy.data.materials:
        if not m.use_nodes or not ('exterior' in m.name or 'door' in m.name):
            continue
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b and b.inputs['Base Color'].is_linked:
            n = b.inputs['Base Color'].links[0].from_node
            if n.type == 'TEX_IMAGE' and n.image:
                out.add(n.image)
    return out
for img in base_images():
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    rgb = px[:, :3]
    mx, mn = rgb.max(1), rgb.min(1)
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    # hue in [0,1)
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    d = np.maximum(mx - mn, 1e-6)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    green = (hue > 0.18) & (hue < 0.5) & (sat > 0.25) & (mx > 0.05)
    if green.any():
        v = mx[green]; s = np.minimum(1.0, sat[green] * 1.3)
        hh = np.full_like(v, ATM_ORANGE_HUE)
        # hsv -> rgb for the constant hue
        i = np.floor(hh * 6).astype(int) % 6; f = hh * 6 - np.floor(hh * 6)
        p_, q_, t_ = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
        out = np.stack([v, t_, p_], 1)  # hue in [0, 1/6): (v, t, p)
        # orange reads lighter than the dark green it replaces
        out = np.clip(out * 1.75, 0, 0.97)
        rgb[green] = out
        px[:, :3] = rgb
        img.pixels[:] = px.ravel().tolist()
        img.update(); img.pack()  # repack, or the export would ship the original packed bytes
        print('repainted', img.name, int(green.sum()), 'px')

# five modules
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    return j
groups = [[] for _ in CENTRES]
for o in meshes:
    xs = [v.co.x for v in o.data.vertices]
    cx = (min(xs) + max(xs)) / 2
    groups[min(range(len(CENTRES)), key=lambda k: abs(CENTRES[k] - cx))].append(o)
total = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
ratio = min(1.0, MAX_TRIS / total)
for i, objs in enumerate(groups):
    if ratio < 1:
        for o in objs:
            if len(o.data.polygons) > 400:
                m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio
                with bpy.context.temp_override(object=o, active_object=o):
                    bpy.ops.object.modifier_apply(modifier='dec')
    j = join(objs, f'module_{i}')
    j.data.transform(mathutils.Matrix.Translation((-CENTRES[i], 0, 0)))
    j.location = (CENTRES[i], 0, 0)
for img in bpy.data.images:
    if img.size[0] > TEX:
        img.scale(TEX, TEX * img.size[1] // img.size[0])
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
# AUTO, not WebP: Blender fails to write the window texture as WebP and would drop it
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_image_format='AUTO', export_yup=True)
print('TRAM', tris, 'tris', os.path.getsize(OUT) // 1024, 'kB')
