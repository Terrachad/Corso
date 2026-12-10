# Traffic and parked cars on one atlas a car: every level of detail is one draw (two at the near level, where the
# glass is see-through). Reads the same sources as modern_cars.py (models/*.glb, see models/CREDITS.md) and writes
#   public/models/cars/<name>.atlas.glb        geometry only, one UV set
#   public/models/cars/<name>.base.webp        colour (sRGB), 1024 (and .base2k.webp at 2048); fx 1024; mask 512
#   public/models/cars/<name>.fx.webp          R ambient occlusion, G roughness, B metalness
#   public/models/cars/<name>.mask.webp        R paint (takes the car's colour, lacquered), G lamp (1 head, 0.65 tail)
#   public/models/cars/<name>.mid.{base,fx,mask}.webp   the mid copy's own set (512), baked from the near copy
#   public/models/cars/<name>.far.{base,fx,mask}.webp   the far copy's own small set, baked from the near copy
#   public/models/cars/<name>.{mid,far}p.{base,fx,mask}.webp   the same two sets with their gutters filled (pad_lods.py)
# The classic files (cars/<name>.glb) are not touched.
#
# Nodes in the GLB (x forward, y up, z right in three.js):
#   near_body      everything opaque: panels, lamps behind their lenses, the cabin, the underbody
#   near_window    the windows (drawn see-through over the cabin)
#   near_lens      clear lamp lenses; near_red: red lamp lenses
#   wheel_FL/FR/RL/RR   one wheel mesh at four axles (the renderer rolls and steers them in the vertex shader)
#   mid_body, mid_wheel_*   the same on fewer triangles, glass opaque, on its own unwrap and textures (a body
#                  simplified on the near copy's many small charts smears its picture across their borders)
#   far            one mesh under 2,500 triangles with its own textures; also the shadow stand-in
#
# The finish is set here by what a part is (read from its material's name, as src/render/carLamps.ts does), not by
# what the source file says: the sources are chalk (the Punto: every roughness 1) or mirrors (the Fiat's paint: 0).
#
#   blender -b --factory-startup --python tools/blender/car_atlas.py -- [name ...] [--size 2048] [--keep-blend]
# Cycles on the CPU only (the bakes are emission look-ups; only the occlusion pass traces rays).
import bpy, bmesh, os, sys, math, re, struct, zlib, time, mathutils
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'cars')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def opt(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default
SIZE = opt('--size', 2048)          # the bake's side; the files are written at OUT_BASE / OUT_FX
OUT_BASE = opt('--base', 2048)
OUT_FX = opt('--fx', 1024)
OUT_MASK = opt('--mask', 512)
MID_SIZE = opt('--mid', 512)
FAR_SIZE = opt('--far', 256)
# the far copy's bake: how far out its rays start and how far they reach to find the near copy (m), and the angle its
# unwrap splits islands at. A bake at 0.12 / 0.6 / 80 degrees left the far copies' dark patches as they were (they are
# holes in the simplified shell and parts the mask misses, not missed rays: design/PERF.md), so these stay as they were
FAR_CAGE = opt('--far-cage', 0.03)
FAR_RAY = opt('--far-ray', 0.3)
FAR_ANGLE = opt('--far-angle', 70.0)
AO_SAMPLES = opt('--ao', 128)
ONLY = [a for a in ARGS if not a.startswith('--') and not a.isdigit()]

# name: (source, real length m, drop parts whose name contains any of these, turn about up so the nose is +x,
# the name fragment of the tyres: the car stands on them)
CARS = {
    'fiat_500': ('fiat_abarth_500.glb', 3.66, ('INT_', 'rimblur', 'damage', 'DAMAGE', 'BLUR'), 90, 'Gomma'),
    'punto': ('2011_fiat_punto.glb', 4.07, ('Interno',), 90, 'Pneu'),
    'prius': ('toyota_prius_2012.glb', 4.48, (), 270, 'Wheel'),
}
WHEEL_PARTS = {
    'fiat_500': ('Gomma', 'Cerchione', 'DiscoFreni'),
    'punto': ('Pneu', 'Roda'),
    'prius': ('Wheel0021', 'Rims'),  # 'Wheel1Mtl' is the steering wheel
}
# number plates where the source has none: (front height, rear height) of the plate's centre over the road, and
# the number (invented). Rear 520 x 110 mm, front 360 x 110 mm.
PLATES = {
    'punto': (0.40, 0.47, 'FK 284LM'),
    'prius': (0.40, 0.78, 'GD 615RT'),
}
# sources whose rear lamps are clear lenses over a grey housing: the lenses behind the rear axle are baked red
RED_REAR = ('prius',)
MAX_TRIS = 36000      # near, body
MID_TRIS = 7000       # mid, body
FAR_TRIS = 2400       # far, whole car
UNDER = ('Sottoscocca', 'underbody', 'Underbody', 'chassis', 'Chassis', 'Pianale')
SMALL = ('Loghi', 'logo', 'Logo', 'badge', 'Badge', 'Pinza', 'caliper', 'Caliper', 'Scarico', 'exhaust', 'Exhaust',
         'Griglia', 'side_lights')

# ---- what a part is, by its material's name (kept in step with src/render/carLamps.ts) ---------------------------
LENS = re.compile(r'vetro_fanali|light_?glass|lightglass|headlamp_glass|^light\d', re.I)
RED_LENS = re.compile(r'vidros_vermelh|rear_red', re.I)
HEAD = re.compile(r'fari_?ant|headlight|head_light|headlamp_refl|farol', re.I)
TAIL = re.compile(r'luci_?poster|brake|rearlight|spoilerlight|vermelho_?1$', re.I)
WINDOW = re.compile(r'glass|vetro|vidro|window|windscreen|finestr|cristal', re.I)
UNLIT = re.compile(r'indic|indiact|blinker|reverse', re.I)
PAINT = re.compile(r'livrea|pintura|color\.0|body', re.I)
CHROME = re.compile(r'cromado|chrome|specchio|mirror|guong|scarico|loghi', re.I)
RIM = re.compile(r'cerchione|roda|rims', re.I)
TYRE = re.compile(r'gomma|pneu|wheel0021', re.I)
DISC = re.compile(r'disco|pinza', re.I)
PLASTIC = re.compile(r'plastic|preto|griglia', re.I)
PLATE = re.compile(r'plate|targa', re.I)

def principled(mat):
    return next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat and mat.use_nodes else None

def source_of(mat):
    """(image or None, colour factor rgb, alpha, has alpha from a texture) of a material as imported."""
    b = principled(mat)
    if not b:
        return None, (0.6, 0.6, 0.6), 1.0, False
    s = b.inputs['Base Color']
    img, factor = None, tuple(s.default_value[:3])
    if s.is_linked:
        n = s.links[0].from_node
        factor = (1.0, 1.0, 1.0)
        # the importer puts a factor in a mix node between the texture and the shader
        seen = 0
        while n and n.type != 'TEX_IMAGE' and seen < 6:
            seen += 1
            nxt = None
            for i in n.inputs:
                if i.is_linked:
                    nxt = i.links[0].from_node
                elif i.type == 'RGBA' and n.type in ('MIX', 'MIX_RGB') and i.enabled:
                    factor = tuple(i.default_value[:3])
            n = nxt
        if n and n.type == 'TEX_IMAGE':
            img = n.image
    a = b.inputs['Alpha']
    return img, factor, (1.0 if a.is_linked else a.default_value), a.is_linked

def part_of(mat):
    n = mat.name
    img, _, alpha, tex_alpha = source_of(mat)
    see = tex_alpha or alpha < 0.99
    if UNLIT.search(n):
        return 'lens' if see else 'other'
    if RED_LENS.search(n): return 'redLens'
    if LENS.search(n): return 'lens'
    if HEAD.search(n): return 'head'
    if TAIL.search(n): return 'tail'
    if WINDOW.search(n): return 'window'
    if see:
        return 'cutout' if img else 'window'
    return 'other'

def lum(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

def finish_of(mat, part, wheel):
    """What is baked for a material: dict(base=('tex'|'const'|'paintTex', ...), rough, metal, paint, lamp, density)."""
    n = mat.name
    img, factor, alpha, tex_alpha = source_of(mat)
    f = dict(img=img, factor=factor, cut=False, rough=0.6, metal=0.0, paint=0.0, lamp=0.0, density=1.0, white=False)
    if part == 'window':
        f.update(img=None, factor=(0.012, 0.014, 0.017), rough=0.04, density=0.35)
    elif part == 'redLens':
        f.update(img=None, factor=(0.45, 0.012, 0.01), rough=0.08, lamp=0.65, density=1.6)
    elif part == 'head':
        f.update(rough=0.16, metal=0.85 if not img else 0.3, lamp=1.0, density=2.2)
        if not img: f['factor'] = (0.78, 0.78, 0.76)
    elif part == 'tail':
        f.update(rough=0.2, lamp=0.65, density=2.2)
        if not img and factor[0] > 0.9 and factor[1] < 0.1: f['factor'] = (0.55, 0.012, 0.01)
    elif part == 'cutout':
        f.update(cut=True, rough=0.5, density=1.8)
    elif PAINT.search(n) and lum(factor) > 0.02:
        # the tint is the colour: a flat paint is baked white, a painted livery keeps its decals and its shading
        f.update(rough=0.42, metal=0.0, paint=1.0, density=0.8, white=True)
    elif TYRE.search(n):
        f.update(rough=0.86, density=0.6)
        if not img: f['factor'] = (0.03, 0.03, 0.032)
    elif RIM.search(n):
        f.update(rough=0.3, metal=0.9, density=1.6)
    elif DISC.search(n):
        f.update(rough=0.45, metal=0.7)
    elif CHROME.search(n):
        f.update(rough=0.08, metal=1.0, density=1.6)
        if not img: f['factor'] = (0.82, 0.82, 0.82)
    elif PLATE.search(n):
        f.update(rough=0.4, density=4.5)
    elif any(u in n for u in UNDER):
        f.update(rough=0.95, density=0.3)
    elif PLASTIC.search(n):
        f.update(rough=0.62)
    elif n.startswith('cabin'):
        f.update(rough=0.9, density=0.25)
    else:
        b = principled(mat)
        r = b.inputs['Roughness'].default_value if b else 0.6
        f.update(rough=min(0.9, max(0.3, r)))
    if wheel and f['density'] > 1.0:
        f['density'] = 1.3
    return f

# ---- small helpers -----------------------------------------------------------------------------------------------
def bounds(objs):
    lo = mathutils.Vector((1e18,) * 3); hi = -lo
    for o in objs:
        for v in o.data.vertices:
            lo = mathutils.Vector(map(min, lo, v.co)); hi = mathutils.Vector(map(max, hi, v.co))
    return lo, hi

def face_bounds(objs):
    """The bounds of the vertices that faces use: a split by faces leaves the others behind as loose points."""
    lo = mathutils.Vector((1e18,) * 3); hi = -lo
    for o in objs:
        vs = o.data.vertices
        for p in o.data.polygons:
            for i in p.vertices:
                lo = mathutils.Vector(map(min, lo, vs[i].co)); hi = mathutils.Vector(map(max, hi, vs[i].co))
    return lo, hi

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

def has(o, keys):
    return any(k in o.name or any(k in (m.name if m else '') for m in o.data.materials) for k in keys)

def select(objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]

def join(objs, name):
    objs = [o for o in objs if o and o.name in bpy.data.objects]
    if not objs:
        return None
    select(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    return j

def copy_of(o, name):
    c = o.copy(); c.data = o.data.copy(); c.name = name
    bpy.context.scene.collection.objects.link(c)
    return c

def decimate(o, ratio):
    if ratio >= 1 or len(o.data.polygons) < 40:
        return
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = max(ratio, 0.01)
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier='dec')

def split_by(o, pick, name):
    """Moves the faces whose material passes `pick` into a new object (None when there are none)."""
    idx = {i for i, m in enumerate(o.data.materials) if m and pick(m)}
    if not idx or not any(p.material_index in idx for p in o.data.polygons):
        return None
    c = copy_of(o, name)
    for obj, keep in ((c, True), (o, False)):
        bm = bmesh.new(); bm.from_mesh(obj.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.material_index in idx) != keep], context='FACES')
        bm.to_mesh(obj.data); bm.free()
    return c

def box(w, h, d, x, y, z, tilt=0.0):
    """A box in the car's frame as three.js has it (x forward, y up, z right), returned as Blender coordinates."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    if tilt:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(tilt, 3, 'Z'), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(x, y, z), verts=bm.verts)
    for v in bm.verts:
        v.co = (v.co.x, -v.co.z, v.co.y)   # three (x, y, z) -> Blender (x, -z, y)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

def mesh_from(bms, name, mat):
    me = bpy.data.meshes.new(name)
    out = bmesh.new()
    for b in bms:
        tmp = bpy.data.meshes.new('tmp'); b.to_mesh(tmp); b.free()
        out.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    out.to_mesh(me); out.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o

def flat_material(name, colour):
    m = bpy.data.materials.new(name); m.use_nodes = True
    principled(m).inputs['Base Color'].default_value = (*colour, 1.0)
    return m

def cabin(glass_pts):
    """A cabin fitted inside the glasshouse (the Python twin of cabinFor in carLamps.ts): a dark lining seen from
    inside only, two front seats, a rear bench, a dashboard and the wheel on the left. Points are in three's frame."""
    if len(glass_pts) < 12:
        return []
    P = np.array(glass_pts)
    cz = (P[:, 2].max() + P[:, 2].min()) / 2; roof = P[:, 1].max()
    top_band = P[P[:, 1] >= roof - 0.12]
    xr, xf = top_band[:, 0].min(), top_band[:, 0].max(); zt = np.abs(top_band[:, 2] - cz).max()
    if xf - xr < 0.4:
        return []
    side = P[(P[:, 0] > xr + 0.1) & (P[:, 0] < xf - 0.1)]
    if not len(side):
        return []
    belt = side[:, 1].min()
    if roof - belt < 0.25:
        return []
    K = P[(P[:, 1] >= belt - 0.03) & (P[:, 0] > xr - 1.0) & (P[:, 0] < xf + 1.2)]
    gx0, gx1 = K[:, 0].min(), K[:, 0].max(); half_belt = (K[:, 2].max() - K[:, 2].min()) / 2
    top = roof - 0.07; floor = belt - 0.55
    x0, x1 = gx0 + 0.06, gx1 - 0.08; L = x1 - x0
    wb = half_belt * 0.86; wt = min(zt * 0.84, wb)
    xr2 = min(xr + 0.07, (x0 + x1) / 2 - 0.2); xf2 = max(xf - 0.07, xr2 + 0.4)
    # the lining: a hull of twelve points, its faces turned inward
    pts = []
    for s in (-1, 1):
        pts += [(x0, floor, cz + s * wb), (x1, floor, cz + s * wb), (x0, belt, cz + s * wb), (x1, belt, cz + s * wb),
                (xr2, top, cz + s * wt), (xf2, top, cz + s * wt)]
    bm = bmesh.new()
    for x, y, z in pts:
        bm.verts.new((x, -z, y))
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    lining = mesh_from([bm], 'cabin_lining', flat_material('cabin-lining', (0.023, 0.021, 0.019)))
    def ceil(x):
        if x < xr2: return belt + (top - belt) * max(0, (x - x0) / max(0.05, xr2 - x0))
        if x > xf2: return belt + (top - belt) * max(0, (x1 - x) / max(0.05, x1 - xf2))
        return top
    cushion = belt - 0.33; seat_w = min(0.5, wb * 0.8)
    front, rear = x0 + 0.47 * L, x0 + 0.18 * L
    back_f = min(belt + 0.2, ceil(front) - 0.22); rest_f = min(belt + 0.38, ceil(front - 0.09) - 0.05)
    back_r = min(belt + 0.16, ceil(rear) - 0.18); rest_r = min(belt + 0.32, ceil(rear - 0.05) - 0.05)
    seats = []
    for s in (-1, 1):
        z = cz + s * wb * 0.5
        seats.append(box(0.5, 0.14, seat_w, front + 0.22, cushion - 0.07, z))
        seats.append(box(0.12, back_f - cushion, seat_w * 0.92, front - 0.04, (cushion + back_f) / 2, z, 0.18))
        if rest_f - back_f > 0.08:
            seats.append(box(0.1, rest_f - back_f - 0.02, seat_w * 0.55, front - 0.09, (back_f + rest_f) / 2 + 0.01, z, 0.1))
        if rest_r - back_r > 0.08:
            seats.append(box(0.1, rest_r - back_r - 0.02, seat_w * 0.5, rear - 0.05, (back_r + rest_r) / 2 + 0.01, z, 0.12))
    seats.append(box(0.45, 0.14, wb * 1.8, rear + 0.24, cushion - 0.07, cz))
    seats.append(box(0.12, back_r - cushion, wb * 1.8, rear, (cushion + back_r) / 2, cz, 0.2))
    seat_o = mesh_from(seats, 'cabin_seats', flat_material('cabin-seat', (0.026, 0.025, 0.024)))
    dash_top = min(belt + 0.02, ceil(x1 - 0.06) - 0.03)
    dash = [box(0.34, dash_top - floor - 0.2, wb * 1.96, x1 - 0.23, (dash_top + floor + 0.2) / 2, cz)]
    ring = bmesh.new()
    bmesh.ops.create_circle(ring, segments=18, radius=0.18)
    # the steering wheel as a flat ring of quads, raked, on the left
    geom = bmesh.ops.extrude_edge_only(ring, edges=ring.edges)
    inner = [v for v in geom['geom'] if isinstance(v, bmesh.types.BMVert)]
    for v in inner:
        v.co *= 0.78
    bmesh.ops.rotate(ring, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.radians(90 - 26), 3, 'Y'), verts=ring.verts)
    bmesh.ops.translate(ring, vec=(x1 - 0.47, cz + wb * 0.5, belt - 0.02), verts=ring.verts)  # Blender +y is the left
    # both sides of the ring are seen
    bmesh.ops.solidify(ring, geom=ring.faces[:], thickness=0.02)
    dash_o = mesh_from(dash + [ring], 'cabin_dash', flat_material('cabin-dash', (0.006, 0.006, 0.006)))
    return [lining, seat_o, dash_o]

def write_png(path, arr):
    """arr: H x W x 3 uint8, top row first."""
    h, w, _ = arr.shape
    raw = b''.join(b'\x00' + arr[y].tobytes() for y in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))

def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)

def resized(a, size):
    """Box filter from the bake's side down to `size` (a whole divisor)."""
    k = a.shape[0] // size
    if k <= 1:
        return a
    return a.reshape(size, k, size, k, a.shape[2]).mean(axis=(1, 3))

def filled_set(obj, out, size, path_noext):
    """The set again with the gutters between `obj`'s islands filled from the islands (tools/blender/pad_lods.py), as
    <path>p.{base,fx,mask}: the lighter copies are seen far down their mip chain, where black gutters darkened them."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import pad_lods
    me = obj.data; uvl = me.uv_layers.active.data
    uv = np.array([tuple(d.uv) for d in uvl], np.float64)
    tris = [(p.loop_indices[0], p.loop_indices[i], p.loop_indices[i + 1]) for p in me.polygons for i in range(1, len(p.loop_indices) - 1)]
    # (rows bottom first, as Blender holds the pictures and as its UVs count)
    mask = pad_lods.coverage(uv, tris, size, grow=1)
    sizes = {}
    for nm, srgb_ in (('base', True), ('fx', False), ('mask', False)):
        sizes[nm] = save_texture(f'{path_noext}p.{nm}', pad_lods.fill(resized(out[nm], size), mask), srgb_)
    return sizes

def save_texture(path_noext, rgb, encode_srgb):
    """Writes <path>.webp from a float H x W x 3 array (bottom row first, as Blender holds it): the values go into
    a byte image as they are, so no colour management touches them. A .png is the fallback."""
    a = srgb(rgb) if encode_srgb else np.clip(rgb, 0, 1)
    h, w, _ = a.shape
    img = bpy.data.images.new('out', w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'sRGB' if encode_srgb else 'Non-Color'
    px = np.ones((h, w, 4), np.float32); px[:, :, :3] = a
    img.pixels.foreach_set(px.ravel())
    try:
        img.filepath_raw = path_noext + '.webp'; img.file_format = 'WEBP'
        img.save(quality=92)
        ok = os.path.getsize(path_noext + '.webp') > 0
    except Exception as e:
        print('  webp not written:', e); ok = False
    bpy.data.images.remove(img)
    if not ok:
        write_png(path_noext + '.png', (a[::-1] * 255 + 0.5).astype(np.uint8))
    return os.path.getsize(path_noext + ('.webp' if ok else '.png'))

# ---- number plates ------------------------------------------------------------------------------------------------
# A source's plate picture carries its origin's lettering. Its white field is repainted as an Italian plate
# (two letters, three digits, two letters; an invented number), the blue bands left as they are.
GLYPHS = {
    'G': ('01110', '10001', '10000', '10111', '10001', '10001', '01110'),
    'A': ('01110', '10001', '10001', '11111', '10001', '10001', '10001'),
    'Z': ('11111', '00001', '00010', '00100', '01000', '10000', '11111'),
    'N': ('10001', '11001', '10101', '10011', '10001', '10001', '10001'),
    '5': ('11111', '10000', '11110', '00001', '00001', '10001', '01110'),
    '2': ('01110', '10001', '00001', '00010', '00100', '01000', '11111'),
    '7': ('11111', '00001', '00010', '00100', '01000', '01000', '01000'),
}
def italian_plate(img, text='GA 527 ZN'):
    w, h = img.size
    px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
    # the white field: the columns between the two blue bands, found on the middle row
    mid = px[h // 2]
    white = np.where((mid[:, 0] > 0.6) & (mid[:, 2] > 0.6) & (np.abs(mid[:, 0] - mid[:, 2]) < 0.15))[0]
    blue = np.where((mid[:, 2] > mid[:, 0] + 0.25))[0]
    if not len(white) or not len(blue):
        return False
    left = blue[blue < w // 2].max() + 3 if (blue < w // 2).any() else 4
    right = blue[blue > w // 2].min() - 3 if (blue > w // 2).any() else w - 4
    y0, y1 = int(h * 0.1), int(h * 0.9)
    px[y0:y1, left:right, :3] = 0.93
    k = max(1, int(min((right - left) / 54.0, (y1 - y0) / 9.5)))       # 7 glyphs of 5, six gaps, two wide gaps
    total = sum((5 * k + k) if c != ' ' else 2 * k for c in text) - k
    x = left + (right - left - total) // 2
    top = (y0 + y1) // 2 - (7 * k) // 2
    for c in text:
        if c == ' ':
            x += 2 * k; continue
        for r, row in enumerate(GLYPHS[c]):
            for q, bit in enumerate(row):
                if bit == '1':
                    # (the picture is stored upside down, as the source has it: a glyph's top row is the lowest here)
                    px[top + r * k: top + (r + 1) * k, x + q * k: x + (q + 1) * k, :3] = 0.02
        x += 6 * k
    img.pixels.foreach_set(px.ravel())
    return True

def plate_picture(text, w_mm, name):
    """An Italian plate drawn as flat shapes and read back as a picture: white field, the blue bands (twelve stars
    and I on the left, a ring and MI on the right), black characters in the built-in font. Returns an image whose
    width is the plate's."""
    W, H, band = w_mm / 1000.0, 0.110, 0.040
    def rect(x0, y0, x1, y1, z):
        bm = bmesh.new()
        bm.faces.new([bm.verts.new(c) for c in ((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z))])
        return bm
    def disc(x, y, r, z, seg=10):
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=True, segments=seg, radius=r)
        bmesh.ops.translate(bm, vec=(x, y, z), verts=bm.verts)
        return bm
    def lettering(body, height, max_w, cx, cy, z, bold=0.0):
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = body; cu.offset = bold; cu.space_character = 1.06
        o = bpy.data.objects.new('t', cu); bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(o); bpy.data.curves.remove(cu)
        bm = bmesh.new(); bm.from_mesh(me); bpy.data.meshes.remove(me)
        xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]
        k = height / (max(ys) - min(ys)); kx = min(k, max_w / (max(xs) - min(xs)))
        for v in bm.verts:
            v.co = (cx + (v.co.x - (min(xs) + max(xs)) / 2) * kx, cy + (v.co.y - (min(ys) + max(ys)) / 2) * k, z)
        return bm
    white, black, blue, yellow = (0.80, 0.80, 0.78), (0.015, 0.015, 0.015), (0.0, 0.06, 0.36), (0.85, 0.62, 0.02)
    layers = [
        ([rect(-W / 2, -H / 2, W / 2, H / 2, 0.0)], white),
        ([rect(-W / 2, -H / 2, -W / 2 + band, H / 2, 0.001), rect(W / 2 - band, -H / 2, W / 2, H / 2, 0.001)], blue),
        ([lettering(text, 0.072, W - 2 * band - 0.02, 0.0, 0.0, 0.002, bold=0.022)], black),
        ([disc(-W / 2 + band / 2 + 0.011 * math.cos(a * math.pi / 6), 0.022 + 0.011 * math.sin(a * math.pi / 6), 0.0022, 0.002, 6) for a in range(12)]
         + [disc(W / 2 - band / 2, 0.024, 0.013, 0.002, 20)], yellow),
        ([disc(W / 2 - band / 2, 0.024, 0.0105, 0.003, 20)], blue),
        ([lettering('I', 0.026, 0.02, -W / 2 + band / 2, -0.026, 0.002, bold=0.02), lettering('MI', 0.02, 0.03, W / 2 - band / 2, -0.026, 0.002, bold=0.02)],
         (0.8, 0.8, 0.8)),
    ]
    px_w, px_h = int(w_mm * 4), 440
    target = bpy.data.images.new(name + '_bake', px_w, px_h, alpha=False, float_buffer=True)
    target.colorspace_settings.name = 'Non-Color'
    highs = []
    for i, (bms, col) in enumerate(layers):
        m = bpy.data.materials.new(f'{name}_l{i}')
        emit_tree(m, target, colour=col)
        highs.append(mesh_from(bms, f'{name}_l{i}', m))
    high = join(highs, name + '_high')
    tm = bpy.data.materials.new(name + '_t')
    emit_tree(tm, target, colour=(0, 0, 0))
    low = mesh_from([rect(-W / 2, -H / 2, W / 2, H / 2, 0.0)], name + '_low', tm)
    uv = low.data.uv_layers.new(name='UVMap')
    for l, c in zip(low.data.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[l.index].uv = c
    run_bake(low, selected_to_active=high, margin=2)
    a = pixels(target)
    a = a.reshape(px_h // 2, 2, px_w // 2, 2, 3).mean(axis=(1, 3))
    img = bpy.data.images.new(name, px_w // 2, px_h // 2, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    out = np.ones((px_h // 2, px_w // 2, 4), np.float32); out[:, :, :3] = a
    img.pixels.foreach_set(out.ravel())
    bpy.data.images.remove(target)
    bpy.data.objects.remove(high); bpy.data.objects.remove(low)
    return img

def plate_part(body, img, w_mm, z0, rear, name):
    """A plate on the car's centre line, front or rear: found by casting at the body, stood 4 mm proud of the
    furthest point it covers and leant as the body leans there. A face and four sides (the plate on its holder)."""
    from mathutils.bvhtree import BVHTree
    W, H, depth = w_mm / 1000.0, 0.110, 0.014
    s = -1.0 if rear else 1.0
    bm = bmesh.new(); bm.from_mesh(body.data)
    tree = BVHTree.FromBMesh(bm)
    hits = {}
    for iy, y in enumerate((-W * 0.45, 0.0, W * 0.45)):
        for iz, z in enumerate((z0 - H / 2, z0, z0 + H / 2)):
            loc = tree.ray_cast(mathutils.Vector((s * 6.0, y, z)), mathutils.Vector((-s, 0, 0)))[0]
            if loc is not None:
                hits[(iy, iz)] = s * loc.x          # as a distance forward (rear: backward) of the car's middle
    bm.free()
    if (1, 0) not in hits or (1, 2) not in hits:
        return None
    lean = max(-0.12, min(0.4, math.atan2(hits[(1, 0)] - hits[(1, 2)], H)))   # + : the top leans toward the car
    t = math.tan(lean)
    zs = (z0 - H / 2, z0, z0 + H / 2)
    xc = max(x + (zs[iz] - z0) * t for (iy, iz), x in hits.items()) + 0.004
    n = mathutils.Vector((s * math.cos(lean), 0, math.sin(lean)))
    u = mathutils.Vector((0, s, 0))                      # the reader's right
    v = mathutils.Vector((-s * math.sin(lean), 0, math.cos(lean)))
    c = mathutils.Vector((s * xc, 0, z0))
    pm = bmesh.new()
    front = [pm.verts.new(c + u * (a * W / 2) + v * (b * H / 2)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    back = [pm.verts.new(p.co - n * depth) for p in front]
    uvl = pm.loops.layers.uv.new('UVMap')
    f = pm.faces.new(front)
    for l, q in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uvl].uv = q
    for i in range(4):
        j = (i + 1) % 4
        side = pm.faces.new((front[j], front[i], back[i], back[j]))
        for l in side.loops:
            l[uvl].uv = (0.3, 0.04)                      # the white field
    m = bpy.data.materials.new(name); m.use_nodes = True
    tex = m.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = img
    m.node_tree.links.new(tex.outputs['Color'], principled(m).inputs['Base Color'])
    o = mesh_from([pm], name, m)
    print(f'  {name}: at {s * xc:.3f} m, {z0} m up, lean {math.degrees(lean):.0f} deg, hits {len(hits)}')
    return o

# ---- bake -----------------------------------------------------------------------------------------------------------
def bake_image(name, size):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    return img

def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)[:, :, :3].copy()

def emit_tree(mat, target, colour=None, image=None, factor=(1, 1, 1), src_uv='UVMap', cut=False, white=False):
    """Rebuilds a material as an emission of a constant or of its own texture, with `target` as the bake's image."""
    mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    if image is not None:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = image
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = src_uv
        nt.links.new(uv.outputs[0], tex.inputs[0])
        mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1.0
        nt.links.new(tex.outputs['Color'], mul.inputs[6]); mul.inputs[7].default_value = (*factor, 1.0)
        last = mul.outputs[2]
        if cut:
            # a cut-out over the dark behind it
            m2 = nt.nodes.new('ShaderNodeMix'); m2.data_type = 'RGBA'
            nt.links.new(tex.outputs['Alpha'], m2.inputs[0]); m2.inputs[6].default_value = (0.01, 0.01, 0.01, 1)
            nt.links.new(last, m2.inputs[7]); last = m2.outputs[2]
        nt.links.new(last, em.inputs[0])
    else:
        em.inputs[0].default_value = (*colour, 1.0)
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = target
    nt.nodes.active = t; t.select = True

def paint_mask_tree(mat, target, image, src_uv='UVMap'):
    """A painted livery: paint where the picture is light and unsaturated (its decals and dark recesses keep
    their own colour)."""
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = image
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = src_uv
    nt.links.new(uv.outputs[0], tex.inputs[0])
    sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tex.outputs['Color'], sep.inputs[0])
    mn = nt.nodes.new('ShaderNodeMath'); mn.operation = 'MINIMUM'
    nt.links.new(sep.outputs[0], mn.inputs[0]); nt.links.new(sep.outputs[1], mn.inputs[1])
    mn2 = nt.nodes.new('ShaderNodeMath'); mn2.operation = 'MINIMUM'
    nt.links.new(mn.outputs[0], mn2.inputs[0]); nt.links.new(sep.outputs[2], mn2.inputs[1])
    ramp = nt.nodes.new('ShaderNodeMapRange'); ramp.interpolation_type = 'SMOOTHSTEP'
    ramp.inputs[1].default_value = 0.08; ramp.inputs[2].default_value = 0.35   # linear values
    nt.links.new(mn2.outputs[0], ramp.inputs[0])
    comb = nt.nodes.new('ShaderNodeCombineColor'); nt.links.new(ramp.outputs[0], comb.inputs[0])
    nt.links.new(comb.outputs[0], em.inputs[0])
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = target
    nt.nodes.active = t; t.select = True

def run_bake(obj, kind='EMIT', margin=16, selected_to_active=None, cage=0.03, ray=0.3):
    sc = bpy.context.scene
    if selected_to_active:
        select([selected_to_active, obj], obj)
    else:
        select([obj])
    sc.render.bake.use_selected_to_active = bool(selected_to_active)
    sc.render.bake.cage_extrusion = cage
    sc.render.bake.max_ray_distance = ray
    sc.render.bake.margin = margin
    sc.render.bake.margin_type = 'EXTEND'
    sc.render.bake.use_clear = True
    bpy.ops.object.bake(type=kind)

def setup_cycles():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 1
    sc.cycles.use_denoising = False
    sc.render.threads_mode = 'FIXED'; sc.render.threads = max(2, (os.cpu_count() or 4) // 2)
    if not sc.world:
        sc.world = bpy.data.worlds.new('w')

def build(name):
    t0 = time.time()
    src, length, drop, turn, tyre = CARS[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'models', src))
    setup_cycles()
    for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        M = o.matrix_world.copy(); o.parent = None
        o.data = o.data.copy()
        # the source's own normals, corner by corner, kept as plain numbers: Blender holds a custom normal relative
        # to the faces round its vertex, so every cut, weld and join below would bend the ones along its border
        # (dents round the lamps, the windows and wherever two finishes met)
        me = o.data
        n = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', n)
        n = n.reshape(-1, 3) @ np.array(M.to_3x3().inverted().transposed()).T
        me.attributes.new('srcn', 'FLOAT_VECTOR', 'CORNER').data.foreach_set('vector', n.astype(np.float32).ravel())
        o.data.transform(M); o.matrix_world = mathutils.Matrix.Identity(4)
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH' or any(d in o.name or any(d in (m.name if m else '') for m in o.data.materials) for d in drop):
            bpy.data.objects.remove(o)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    lo, hi = bounds(meshes); ext = hi - lo
    s = length / max(ext.x, ext.y)
    T = mathutils.Matrix.Rotation(math.radians(turn if ext.y > ext.x else turn - 90), 4, 'Z') @ mathutils.Matrix.Scale(s, 4) @ mathutils.Matrix.Translation(-(lo + hi) / 2)
    NT = np.array(T.to_3x3().inverted().transposed()).T
    for o in meshes:
        o.data.transform(T)
        a = o.data.attributes['srcn']
        n = np.empty(len(o.data.loops) * 3, np.float32); a.data.foreach_get('vector', n)
        n = n.reshape(-1, 3) @ NT
        n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
        a.data.foreach_set('vector', n.astype(np.float32).ravel())
    tyres = [o for o in meshes if tyre in o.name or any(tyre in (m.name if m else '') for m in o.data.materials)] or meshes
    ground = bounds(tyres)[0].z
    for o in meshes:
        o.data.transform(mathutils.Matrix.Translation((0, 0, -ground)))
        # faces with no material (a stray helper in the Abarth source) are not part of the car
        bm = bmesh.new(); bm.from_mesh(o.data)
        mats = o.data.materials
        bad = [f for f in bm.faces if f.material_index >= len(mats) or mats[f.material_index] is None]
        if bad:
            bmesh.ops.delete(bm, geom=bad, context='FACES')
        bm.to_mesh(o.data); bm.free()
        # one name for every source UV set, so it survives the joins
        if o.data.uv_layers:
            o.data.uv_layers[0].name = 'UVMap'
            while len(o.data.uv_layers) > 1:
                o.data.uv_layers.remove(o.data.uv_layers[1])
        else:
            o.data.uv_layers.new(name='UVMap')
    meshes = [o for o in meshes if len(o.data.polygons)]

    # ---- wheels: the front left one stands for all four
    wheel_src = [o for o in meshes if has(o, WHEEL_PARTS.get(name, (tyre,)))]
    body_src = [o for o in meshes if o not in wheel_src]
    quads = {'FL': (1, 1), 'FR': (1, -1), 'RL': (-1, 1), 'RR': (-1, -1)}
    pivots, fl = {}, []
    for q, (sx, sy) in quads.items():
        lo_q = mathutils.Vector((1e18,) * 3); hi_q = -lo_q
        for o in wheel_src:
            for v in o.data.vertices:
                if v.co.x * sx > 0 and v.co.y * sy > 0:
                    lo_q = mathutils.Vector(map(min, lo_q, v.co)); hi_q = mathutils.Vector(map(max, hi_q, v.co))
        pivots[q] = (lo_q + hi_q) / 2
    for o in wheel_src:
        c = copy_of(o, o.name + '_FL')
        bm = bmesh.new(); bm.from_mesh(c.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x < 0 or v.co.y < 0], context='VERTS')
        bm.to_mesh(c.data); bm.free()
        fl.append(c) if len(c.data.polygons) else bpy.data.objects.remove(c)
    for o in wheel_src:
        bpy.data.objects.remove(o)
    wheel = join(fl, 'wheel')
    radius = (bounds([wheel])[1].z - bounds([wheel])[0].z) / 2
    wheel_tris = tris(wheel)
    if wheel_tris > 2400:
        decimate(wheel, 2400 / wheel_tris)

    # ---- body: capped, then split by what a part is
    total = sum(tris(o) for o in body_src)
    if total > MAX_TRIS:
        r = MAX_TRIS / total
        for o in body_src:
            if len(o.data.polygons) >= 300:
                decimate(o, r)
    body = join(body_src, 'body')
    if name in RED_REAR:
        # clear lenses behind the rear axle become red ones (a material of their own, named as a red lens)
        me = body.data
        for i, m in enumerate(list(me.materials)):
            if m and LENS.search(m.name) and not UNLIT.search(m.name):
                rear_faces = [p for p in me.polygons if p.material_index == i and p.center.x < -length * 0.3]
                if rear_faces:
                    r = m.copy(); r.name = 'rear_red_' + m.name
                    me.materials.append(r)
                    for p in rear_faces:
                        p.material_index = len(me.materials) - 1
    plates = []
    if name in PLATES:
        zf, zr, number = PLATES[name]
        for which, z0, w_mm, rear in (('targa_front', zf, 360, False), ('targa_rear', zr, 520, True)):
            pl = plate_part(body, plate_picture(number, w_mm, f'{name}_{which}'), w_mm, z0, rear, which)
            if pl:
                plates.append(pl)
    plate = join(plates, 'plates') if plates else None
    parts = {m.name: part_of(m) for m in body.data.materials if m}
    # a small red or chrome part on the car's centre line is a badge, not a lamp
    badge = set()
    for i, m in enumerate(body.data.materials):
        if m and parts[m.name] in ('head', 'tail'):
            vs = [body.data.vertices[v].co for p in body.data.polygons if p.material_index == i for v in p.vertices]
            if vs:
                lo_b = mathutils.Vector(map(min, *vs)) if len(vs) > 1 else vs[0]; hi_b = mathutils.Vector(map(max, *vs)) if len(vs) > 1 else vs[0]
                if abs((lo_b.y + hi_b.y) / 2) < 0.2 and max(hi_b - lo_b) < 0.2:
                    badge.add(m.name); parts[m.name] = 'other'
    print(f'  {name}: parts', {k: v for k, v in parts.items() if v != "other"}, 'badges', sorted(badge))
    lens = split_by(body, lambda m: parts[m.name] == 'lens', 'near_lens')
    red = split_by(body, lambda m: parts[m.name] == 'redLens', 'near_red')
    window = split_by(body, lambda m: parts[m.name] == 'window', 'near_window')
    glass_pts = [(v.co.x, v.co.z, -v.co.y) for v in window.data.vertices] if window else []
    cab = cabin(glass_pts)
    for c in cab:
        c.data.uv_layers.new(name='UVMap')
    print(f'  {name}: body {tris(body)} tris, wheel {tris(wheel)} (of {wheel_tris}), radius {radius:.3f}, cabin {"yes" if cab else "NO"}; pivots', {q: tuple(round(v, 3) for v in p) for q, p in pivots.items()})

    # ---- the atlas: every baked part unwrapped on its own at one density, scaled by how much it shows, packed once
    fin = {}
    atlas_parts = [(body, False), (wheel, True)] + [(c, False) for c in cab] + ([(window, False)] if window else []) + ([(red, False)] if red else []) + ([(plate, False)] if plate else [])
    for o, is_wheel in atlas_parts:
        for m in o.data.materials:
            if m and m.name not in fin:
                p = parts.get(m.name, 'other')
                fin[m.name] = finish_of(m, p, is_wheel)
    names = [o.name for o, _ in atlas_parts]
    by_density = {}
    for o, _ in atlas_parts:
        used = {o.data.materials[p.material_index].name for p in o.data.polygons}
        ds = sorted({fin[n]['density'] for n in used})
        for d in ds:
            piece = split_by(o, lambda m, d=d: fin[m.name]['density'] == d, o.name + f'@{d}') if len(ds) > 1 else o
            if piece and len(piece.data.polygons):
                by_density.setdefault(d, []).append((piece, o))
    # (pieces split off for the unwrap are joined back to their owners afterwards; the owner is found by a face tag)
    tagged = []
    for d, pairs in by_density.items():
        for piece, owner in pairs:
            me = piece.data
            tag = me.attributes.get('owner') or me.attributes.new('owner', 'INT', 'FACE')
            oid = [o for o, _ in atlas_parts].index(owner)
            tag.data.foreach_set('value', [oid] * len(me.polygons))
            me.uv_layers.new(name='atlas'); me.uv_layers.active = me.uv_layers['atlas']; me.uv_layers['atlas'].active_render = True
            # (the sources come with every triangle on its own vertices: welded, so that a chart is a connected sheet
            # and the pack moves it whole, not triangle by triangle)
            bmw = bmesh.new(); bmw.from_mesh(me)
            bmesh.ops.remove_doubles(bmw, verts=bmw.verts, dist=0.00005)
            bmw.to_mesh(me); bmw.free()
            select([piece])
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
            bpy.ops.object.mode_set(mode='OBJECT')
            # one density everywhere, times the part's share
            uvs = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['atlas'].data.foreach_get('uv', uvs); uvs = uvs.reshape(-1, 2)
            a3 = sum(p.area for p in me.polygons); a2 = 0.0
            for p in me.polygons:
                q = uvs[p.loop_start:p.loop_start + p.loop_total]
                a2 += 0.5 * abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]))
            k = math.sqrt(a3 / max(a2, 1e-12)) * d
            me.uv_layers['atlas'].data.foreach_set('uv', (uvs * k).ravel())
            tagged.append(piece)
    whole = join(tagged, 'atlas')
    select([whole])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    # (with the selections in step, the pack takes the selected faces; without it nothing counts as selected here)
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    bpy.ops.uv.pack_islands(rotate=True, margin=0.004, scale=True, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    print(f'  {name}: atlas of {tris(whole)} tris unwrapped and packed, {time.time() - t0:.0f} s')

    # ---- the passes. The three other wheels stand in their places for the occlusion pass only.
    stand_ins = []
    for q in ('FR', 'RL', 'RR'):
        w = copy_of(whole, 'occluder_' + q)
        bm = bmesh.new(); bm.from_mesh(w.data)
        lay = bm.faces.layers.int['owner']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != 1], context='FACES')
        bm.to_mesh(w.data); bm.free()
        M = mathutils.Matrix.Translation(pivots[q]) @ (mathutils.Matrix.Rotation(math.pi, 4, 'Z') if q.endswith('R') else mathutils.Matrix.Identity(4)) @ mathutils.Matrix.Translation(-pivots['FL'])
        w.data.transform(M)
        stand_ins.append(w)
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, -0.005))
    floor = bpy.context.active_object; floor.name = 'floor'
    originals = {m.name: fin[m.name] for m in whole.data.materials if m}
    img_base, img_props, img_mask, img_ao = (bake_image(n, SIZE) for n in ('base', 'props', 'mask', 'ao'))
    # occlusion first, while the materials are still the imported ones
    sc = bpy.context.scene
    sc.cycles.samples = AO_SAMPLES
    sc.world.light_settings.distance = 0.9
    for m in whole.data.materials:
        nt = m.node_tree
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img_ao; nt.nodes.active = t
    run_bake(whole, 'AO')
    print(f'  {name}: occlusion baked, {time.time() - t0:.0f} s')
    sc.cycles.samples = 1
    for m in whole.data.materials:
        f = originals[m.name]
        if PLATE.search(m.name) and f['img'] is not None and not m.name.startswith('targa'):
            print(f'  {name}: plate {m.name} repainted:', italian_plate(f['img']))
        white = f['white'] and f['img'] is None
        emit_tree(m, img_base, colour=(1, 1, 1) if white else f['factor'], image=f['img'], factor=(1, 1, 1) if f['white'] else f['factor'], cut=f['cut'])
    run_bake(whole)
    for m in whole.data.materials:
        f = originals[m.name]
        emit_tree(m, img_props, colour=(f['rough'], f['metal'], f['lamp']))
    run_bake(whole)
    for m in whole.data.materials:
        f = originals[m.name]
        if f['paint'] and f['img'] is not None:
            paint_mask_tree(m, img_mask, f['img'])
        else:
            emit_tree(m, img_mask, colour=(f['paint'], 0, 0))
    run_bake(whole)
    base, props, mask, ao = pixels(img_base), pixels(img_props), pixels(img_mask), pixels(img_ao)
    for o in stand_ins + [floor]:
        bpy.data.objects.remove(o)
    fx = np.dstack([ao[:, :, 0], props[:, :, 0], props[:, :, 1]])
    msk = np.dstack([mask[:, :, 0], props[:, :, 2], np.zeros_like(ao[:, :, 0])])
    os.makedirs(OUT_DIR, exist_ok=True)
    sizes = {}
    sizes['base'] = save_texture(os.path.join(OUT_DIR, name + '.base'), resized(base, min(1024, OUT_BASE)), True)
    if OUT_BASE > 1024:
        sizes['base2k'] = save_texture(os.path.join(OUT_DIR, name + '.base2k'), resized(base, OUT_BASE), True)
    sizes['fx'] = save_texture(os.path.join(OUT_DIR, name + '.fx'), resized(fx, OUT_FX), False)
    sizes['mask'] = save_texture(os.path.join(OUT_DIR, name + '.mask'), resized(msk, OUT_MASK), False)
    print(f'  {name}: near set baked and written, {time.time() - t0:.0f} s')

    # ---- the baked set back on the near mesh as plain images: the far copy is baked from it
    keep = {}
    for nm, arr in (('base', base), ('fx', fx), ('mask', msk)):
        im = bake_image('near_' + nm, SIZE)
        px = np.ones((SIZE, SIZE, 4), np.float32); px[:, :, :3] = arr
        im.pixels.foreach_set(px.ravel()); keep[nm] = im
    one = bpy.data.materials.new('car_atlas'); one.use_nodes = True; one.use_backface_culling = True
    me = whole.data
    owner = np.empty(len(me.polygons), np.int32); me.attributes['owner'].data.foreach_get('value', owner)
    me.materials.clear(); me.materials.append(one)
    me.polygons.foreach_set('material_index', [0] * len(me.polygons))
    me.uv_layers.remove(me.uv_layers['UVMap'])
    # split back into its owners (the order of atlas_parts)
    pieces = {}
    for i, nm in enumerate(names):
        c = copy_of(whole, 'piece_' + nm)
        bm = bmesh.new(); bm.from_mesh(c.data)
        lay = bm.faces.layers.int['owner']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != i], context='FACES')
        bm.to_mesh(c.data); bm.free()
        pieces[nm] = c
    bpy.data.objects.remove(whole)
    for p in pieces.values():
        p.data.attributes.remove(p.data.attributes['owner'])
    body_only = pieces['body']
    wheel = pieces['wheel']; wheel.name = 'wheel'
    win = pieces.get('near_window'); redp = pieces.get('near_red'); platep = pieces.get('plates')
    glass_mat = bpy.data.materials.new('car_glass'); glass_mat.use_nodes = True
    if lens:
        lens.data.materials.clear(); lens.data.materials.append(glass_mat)
        lens.data.polygons.foreach_set('material_index', [0] * len(lens.data.polygons))

    def wheels(src, prefix):
        out = []
        for q in quads:
            w = bpy.data.objects.new(f'{prefix}_{q}', src.data); bpy.context.scene.collection.objects.link(w)
            w.location = pivots[q]
            if q.endswith('R'):
                w.rotation_euler = (0, 0, math.pi)
            out.append(w)
        return out
    wheel.data.transform(mathutils.Matrix.Translation(-pivots['FL']))
    near_wheels = wheels(wheel, 'wheel')
    bpy.data.objects.remove(wheel)

    # ---- mid: the body without its cabin and underbody, the glass closed, fewer triangles; lighter wheels
    mid = copy_of(body_only, 'mid_body')
    # (the underbody is found by where it is: facing down under the sills)
    bm = bmesh.new(); bm.from_mesh(mid.data)
    low = [f for f in bm.faces if f.normal.z < -0.75 and f.calc_center_median().z < 0.32]
    bmesh.ops.delete(bm, geom=low, context='FACES')
    bm.to_mesh(mid.data); bm.free()
    extra = [copy_of(o, 'x') for o in (win, redp) if o]
    r = MID_TRIS / max(1, tris(mid))
    decimate(mid, r)
    for e in extra:
        decimate(e, 0.5)
    # (the plates are not simplified: a dozen triangles, and their corners must stay where they are)
    mid = join([mid] + extra + ([copy_of(platep, 'xp')] if platep else []), 'mid_body')
    mw = bpy.data.objects.new('mw', near_wheels[0].data.copy()); bpy.context.scene.collection.objects.link(mw)
    decimate(mw, 0.16)

    # ---- far: one mesh, its own unwrap, baked from the near copy
    high_parts = [copy_of(body_only, 'h0')] + [copy_of(o, 'h') for o in (win, redp, platep) if o]
    for w in near_wheels:
        c = copy_of(w, 'hw'); c.data.transform(w.matrix_basis); c.matrix_basis = mathutils.Matrix.Identity(4)
        high_parts.append(c)
    bpy.context.view_layer.update()
    # the far body: only the car's large shells, each simplified as a connected sheet (small loose parts collapse into
    # slivers and spikes, and are not seen from 40 m), no underside
    shell = join([copy_of(body_only, 'f0')] + [copy_of(o, 'f') for o in (win, redp) if o], 'far_shell')
    bm = bmesh.new(); bm.from_mesh(shell.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.6 and f.calc_center_median().z < 0.35], context='FACES')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    # loose parts by flood fill; a part under 0.45 m in every direction is dropped
    seen, drop_faces = set(), []
    for f0 in bm.faces:
        if f0 in seen:
            continue
        stack, part = [f0], []
        seen.add(f0)
        while stack:
            f = stack.pop(); part.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g not in seen:
                        seen.add(g); stack.append(g)
        cs = [v.co for f in part for v in f.verts]
        size = max(max(c[i] for c in cs) - min(c[i] for c in cs) for i in range(3))
        if size < 0.45:
            drop_faces += part
    bmesh.ops.delete(bm, geom=drop_faces, context='FACES')
    bm.to_mesh(shell.data); bm.free()
    wr = radius
    # (the tyre's own width, from its faces: the Punto's wheel kept loose points of the plates after the split by
    # parts, and the far copy's wheels were built 1.4 m wide, standing 0.4 m out of the body on either side)
    wb_lo, wb_hi = face_bounds([high_parts[-1]])
    width = wb_hi.y - wb_lo.y
    far_wheels = []
    for q in quads:
        bmw = bmesh.new()
        bmesh.ops.create_cone(bmw, cap_ends=True, cap_tris=True, segments=14, radius1=wr, radius2=wr, depth=width)
        bmesh.ops.rotate(bmw, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.pi / 2, 3, 'X'), verts=bmw.verts)
        bmesh.ops.translate(bmw, vec=pivots[q], verts=bmw.verts)
        me_w = bpy.data.meshes.new('fw'); bmw.to_mesh(me_w); bmw.free()
        ow = bpy.data.objects.new('fw', me_w); bpy.context.scene.collection.objects.link(ow)
        far_wheels.append(ow)
    budget = FAR_TRIS - sum(tris(w) for w in far_wheels)
    decimate(shell, budget / max(1, tris(shell)))
    high = join(high_parts, 'high')
    hm = bpy.data.materials.new('high'); hm.use_nodes = True
    high.data.materials.clear(); high.data.materials.append(hm)
    high.data.polygons.foreach_set('material_index', [0] * len(high.data.polygons))

    # ---- mid: its own unwrap and its own small set, baked from the near copy (one wheel stands for the four)
    mw.data.transform(mathutils.Matrix.Translation(pivots['FL']))
    for o, tag_v in ((mid, 0), (mw, 1)):
        tag = o.data.attributes.new('mpart', 'INT', 'FACE')
        tag.data.foreach_set('value', [tag_v] * len(o.data.polygons))
    mid = join([mid, mw], 'mid_bake')
    mm = bpy.data.materials.new('car_atlas_mid'); mm.use_nodes = True; mm.use_backface_culling = True
    mid.data.materials.clear(); mid.data.materials.append(mm)
    mid.data.polygons.foreach_set('material_index', [0] * len(mid.data.polygons))
    while mid.data.uv_layers:
        mid.data.uv_layers.remove(mid.data.uv_layers[0])
    mid.data.uv_layers.new(name='atlas')
    select([mid])
    # (simplifying leaves the corners' own normals askew: they are worked out again, creased where panels meet)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.006, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    mid_out = {}
    for nm in ('base', 'fx', 'mask'):
        target = bake_image('mid_' + nm, MID_SIZE * 2)
        emit_tree(hm, target, image=keep[nm], src_uv='atlas')
        emit_tree(mm, target, colour=(0, 0, 0))
        run_bake(mid, selected_to_active=high, margin=8)
        mid_out[nm] = pixels(target)
    sizes['mid.base'] = save_texture(os.path.join(OUT_DIR, name + '.mid.base'), resized(mid_out['base'], MID_SIZE), True)
    sizes['mid.fx'] = save_texture(os.path.join(OUT_DIR, name + '.mid.fx'), resized(mid_out['fx'], MID_SIZE), False)
    sizes['mid.mask'] = save_texture(os.path.join(OUT_DIR, name + '.mid.mask'), resized(mid_out['mask'], MID_SIZE), False)
    sizes['midp'] = filled_set(mid, mid_out, MID_SIZE, os.path.join(OUT_DIR, name + '.mid'))
    mw = copy_of(mid, 'mw')
    for o, keep_v in ((mid, 0), (mw, 1)):
        bm = bmesh.new(); bm.from_mesh(o.data)
        lay = bm.faces.layers.int['mpart']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != keep_v], context='FACES')
        bm.to_mesh(o.data); bm.free()
        o.data.attributes.remove(o.data.attributes['mpart'])
    mid.name = 'mid_body'
    mw.data.transform(mathutils.Matrix.Translation(-pivots['FL']))
    mid_wheels = wheels(mw, 'mid_wheel')
    bpy.data.objects.remove(mw)
    print(f'  {name}: mid set baked, {time.time() - t0:.0f} s')

    far = join([shell] + far_wheels, 'far')
    for p in far.data.polygons:
        p.use_smooth = True
    fm = bpy.data.materials.new('car_atlas_far'); fm.use_nodes = True; fm.use_backface_culling = True
    far.data.materials.clear(); far.data.materials.append(fm)
    far.data.polygons.foreach_set('material_index', [0] * len(far.data.polygons))
    select([far])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(FAR_ANGLE), island_margin=0.012, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    far_out = {}
    for nm in ('base', 'fx', 'mask'):
        target = bake_image('far_' + nm, FAR_SIZE * 2)
        emit_tree(hm, target, image=keep[nm], src_uv='atlas')
        emit_tree(fm, target, colour=(0, 0, 0))
        run_bake(far, selected_to_active=high, margin=8, cage=FAR_CAGE, ray=FAR_RAY)
        far_out[nm] = pixels(target)
    bpy.data.objects.remove(high)
    sizes['far.base'] = save_texture(os.path.join(OUT_DIR, name + '.far.base'), resized(far_out['base'], FAR_SIZE), True)
    sizes['far.fx'] = save_texture(os.path.join(OUT_DIR, name + '.far.fx'), resized(far_out['fx'], FAR_SIZE), False)
    sizes['far.mask'] = save_texture(os.path.join(OUT_DIR, name + '.far.mask'), resized(far_out['mask'], FAR_SIZE), False)
    sizes['farp'] = filled_set(far, far_out, FAR_SIZE, os.path.join(OUT_DIR, name + '.far'))
    print(f'  {name}: far set baked, {time.time() - t0:.0f} s')

    # ---- export: geometry and names only
    near_body = join([body_only] + [pieces[n] for n in names if n.startswith('cabin') or n == 'plates'], 'near_body')
    for o in (win, redp):
        if o:
            o.data.materials.clear(); o.data.materials.append(glass_mat)
    if win: win.name = 'near_window'
    if redp: redp.name = 'near_red'
    if lens: lens.name = 'near_lens'
    for m in (one, mm, fm, glass_mat):
        m.node_tree.nodes.clear()
        out = m.node_tree.nodes.new('ShaderNodeOutputMaterial'); b = m.node_tree.nodes.new('ShaderNodeBsdfPrincipled')
        m.node_tree.links.new(b.outputs[0], out.inputs[0])
    keepers = [near_body, mid, far] + near_wheels + mid_wheels + [o for o in (win, redp, lens) if o]
    for o in list(bpy.context.scene.objects):
        if o not in keepers:
            bpy.data.objects.remove(o)
    for o in keepers:
        for l in list(o.data.uv_layers):
            if l.name == 'UVMap' and len(o.data.uv_layers) > 1:
                o.data.uv_layers.remove(l)
    # the near copy wears the source's normals again (parts made here keep their own)
    for me in {o.data for o in [near_body] + near_wheels + [o for o in (win, redp, lens) if o]}:
        a = me.attributes.get('srcn')
        if a:
            n = np.empty(len(me.loops) * 3, np.float32); a.data.foreach_get('vector', n); n = n.reshape(-1, 3)
            own = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', own); own = own.reshape(-1, 3)
            ln = np.linalg.norm(n, axis=1); made = ln < 0.5
            n[~made] /= ln[~made, None]; n[made] = own[made]
            me.attributes.remove(a)
            me.normals_split_custom_set([tuple(float(c) for c in v) for v in n])
    for o in keepers:
        a = o.data.attributes.get('srcn')
        if a:
            o.data.attributes.remove(a)
    out = os.path.join(OUT_DIR, name + '.atlas.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_image_format='NONE', export_apply=True,
                              export_animations=False, export_skins=False, export_morph=False)
    sizes['glb'] = os.path.getsize(out)
    if '--keep-blend' in ARGS:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'review', f'car-atlas-{name}.blend'))
    counts = dict(near=tris(near_body) + sum(tris(o) for o in (win, redp, lens) if o) + 4 * tris(near_wheels[0]),
                  mid=tris(mid) + 4 * tris(mid_wheels[0]), far=tris(far))
    print(f'CAR {name}: triangles {counts}; bytes {sizes}; {time.time() - t0:.0f} s')

if __name__ == '__main__':
    for car in CARS:
        if ONLY and car not in ONLY:
            continue
        build(car)
