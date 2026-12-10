# The lighter copies' pictures with their gutters filled (the mid and far sets of tools/blender/car_atlas.py).
#
# A far copy is unwrapped into a few hundred small islands on a 256 px picture, the mid copy on 512 px, and the bake
# leaves black between them. Seen from 40 m and more the card reads those pictures three or four levels down their
# mip chain, where every island is averaged with the black round it: the cars went dark and blotched, white ones
# scribbled, and the paint mask faded with them (the paint is only laid where the mask says). Here every texel no
# island covers is filled from the islands round it (pull the covered texels down a pyramid, push the means back up
# into the gaps), so a coarser level holds the car's own colours. The islands' own texels are kept as they were.
#
#   python tools/blender/pad_lods.py [name ...]     reads public/models/cars/<name>.atlas.glb and the .mid/.far
#                                                  sets, writes the .midp/.farp sets beside them
# car_atlas.py calls `fill` on the bake's own arrays before it writes them.
import json, os, struct, sys
import numpy as np

def coverage(uv, tris, size, grow=1):
    """Texels the triangles cover (uv in 0..1, top row first), grown by `grow` texels: a size x size bool array."""
    m = np.zeros((size, size), bool)
    p = uv * size
    for a, b, c in tris:
        A, B, C = p[a], p[b], p[c]
        x0, x1 = int(max(0, np.floor(min(A[0], B[0], C[0])) - grow)), int(min(size - 1, np.ceil(max(A[0], B[0], C[0])) + grow))
        y0, y1 = int(max(0, np.floor(min(A[1], B[1], C[1])) - grow)), int(min(size - 1, np.ceil(max(A[1], B[1], C[1])) + grow))
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
        if abs(d) < 1e-12:
            continue
        l1 = ((B[1] - C[1]) * (xs - C[0]) + (C[0] - B[0]) * (ys - C[1])) / d
        l2 = ((C[1] - A[1]) * (xs - C[0]) + (A[0] - C[0]) * (ys - C[1])) / d
        l3 = 1 - l1 - l2
        # (a texel counts when its centre lies within `grow` texels of the triangle: the barycentric margin per texel)
        e = grow / max(1e-6, np.sqrt(abs(d)))
        inside = (l1 >= -e) & (l2 >= -e) & (l3 >= -e)
        m[y0:y1 + 1, x0:x1 + 1] |= inside
    return m

def fill(img, mask):
    """`img` (H x W x C float) with every texel outside `mask` filled from the covered ones round it (push-pull)."""
    levels = [(img * mask[..., None], mask.astype(np.float32))]
    while levels[-1][1].shape[0] > 1:
        c, w = levels[-1]
        h2, w2 = c.shape[0] // 2, c.shape[1] // 2
        cs = c[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2, -1).sum(axis=(1, 3))
        ws = w[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2).sum(axis=(1, 3))
        levels.append((cs, ws))
    # mean colour at each level where anything is covered
    means = [c / np.maximum(w, 1e-9)[..., None] for c, w in levels]
    out = means[-1]
    for k in range(len(levels) - 2, -1, -1):
        up = np.repeat(np.repeat(out, 2, axis=0), 2, axis=1)[: means[k].shape[0], : means[k].shape[1]]
        have = levels[k][1] > 0
        out = np.where(have[..., None], means[k], up)
    return np.where(mask[..., None], img, out)

def read_glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack_from('<I', b, 12)[0]
    j = json.loads(b[20:20 + n])
    bin_ = b[20 + n + 8:]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
        comps = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(bin_, dt, a['count'] * comps, off).reshape(a['count'], comps) if comps > 1 else np.frombuffer(bin_, dt, a['count'], off)
    def node(name):
        nd = next(x for x in j['nodes'] if x['name'] == name)
        p = j['meshes'][nd['mesh']]['primitives'][0]
        return acc(p['attributes']['TEXCOORD_0']).astype(np.float64), acc(p['indices']).reshape(-1, 3)
    return node, [x['name'] for x in j['nodes']]

def pad_set(stem, src, dst, parts, node):
    from PIL import Image
    size = Image.open(f'{stem}.{src}.base.webp').size[0]
    mask = np.zeros((size, size), bool)
    for name in parts:
        uv, tris = node(name)
        mask |= coverage(uv, tris, size, grow=1)
    for kind in ('base', 'fx', 'mask'):
        im = np.asarray(Image.open(f'{stem}.{src}.{kind}.webp').convert('RGB'), np.float32) / 255
        out = fill(im, mask)
        Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{stem}.{dst}.{kind}.webp', quality=92, method=6)
    return int(mask.sum()), size * size

if __name__ == '__main__':
    root = os.environ.get('CARS_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'cars')
    for name in [a for a in sys.argv[1:] if not a.startswith('-')] or ['fiat_500', 'punto', 'prius']:
        stem = os.path.join(root, name)
        node, names = read_glb(stem + '.atlas.glb')
        far = pad_set(stem, 'far', 'farp', ['far'], node)
        mid = pad_set(stem, 'mid', 'midp', ['mid_body', 'mid_wheel_FL'], node)
        print(f'{name}: far covers {far[0]} of {far[1]} texels, mid {mid[0]} of {mid[1]}')
