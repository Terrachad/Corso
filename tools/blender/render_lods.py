# Renders each LOD of a car GLB (near = everything not 'mid'/'far', mid + wheels, far) from a 3/4 view, to check them.
#   blender -b --factory-startup --python tools/blender/render_lods.py -- public/models/cars/fiat_500.glb OUTDIR
import bpy, sys, os, math, mathutils
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
name = os.path.splitext(os.path.basename(src))[0]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
def top(o):
    while o.parent: o = o.parent
    return o.name
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
sc.render.resolution_x = 640; sc.render.resolution_y = 400
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (5.5, -6.5, 2.6)
cam.rotation_euler = (mathutils.Vector((0, 0, 0.6)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
w = bpy.data.worlds.new('w'); sc.world = w
for lod in ('near', 'mid', 'far'):
    for o in objs:
        t = top(o)
        show = (t == lod) if lod == 'far' else (t == 'mid' or t.startswith('wheel_')) if lod == 'mid' else (t not in ('mid', 'far'))
        o.hide_render = not show
    sc.render.filepath = os.path.join(out, f'{name}_{lod}.png')
    bpy.ops.render.render(write_still=True)
print('top nodes', sorted({top(o) for o in objs}))
