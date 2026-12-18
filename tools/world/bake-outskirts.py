# Paints greater Milan's ground round the mapped centre, from the OpenStreetMap answers that
# tools/world/fetch-outskirts.mjs keeps in the assets store: the ground that goes on past the map's sides
# (src/render/world/farCity.ts lays it under the far city).
#   python tools/world/bake-outskirts.py [in dir] [out dir]
#     in:  D:/v.o-wt/portfolio-projects/corso-assets/outskirts
#     out: public/textures/v2/outskirts
# Two squares on the map's own projection (tools/build-map.mjs: metres, x east, y south, the centre at 45.470 N 9.190 E):
#   milano-near.webp  4096 x 4096, 5,120 m each way (2.5 m a pixel): every roof's outline in its own clay or grey, every
#                     street by its class, rows of planes along the avenues, parks, water, railways.
#   milano-near-height.png  2048 x 2048, the same square: the height of what stands there (2 m a step), for the
#                     shadows the material lays.
#   milano-far.webp   2048 x 2048, 12,288 m each way (12 m a pixel): the land's use, the main roads and railways, the
#                     water, and a fleck of roof for every building.
# Colours are the far city's own (linear in the tables below, written as sRGB). Data (c) OpenStreetMap contributors, ODbL 1.0.
import json, math, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1] if len(sys.argv) > 1 else 'D:/v.o-wt/portfolio-projects/corso-assets/outskirts'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'public/textures/v2/outskirts'
LAT0, LON0, R = 45.470, 9.190, 6371008.8
K = math.pi / 180
COS0 = math.cos(LAT0 * K)
NEAR, FAR = 5120.0, 12288.0
Image.MAX_IMAGE_PIXELS = None


def srgb(c, gain=1.0):
    return tuple(max(0, min(255, round(255 * (max(v * gain, 0.0) ** (1 / 2.2))))) for v in c)


def hx(h):
    return ((h >> 16) & 255, (h >> 8) & 255, h & 255)


def rnd(i, salt=0):
    h = (i * 2654435761 + salt * 40503) & 0xFFFFFFFF
    h ^= h >> 16
    h = (h * 0x45D9F3B) & 0xFFFFFFFF
    h ^= h >> 16
    return h / 4294967296.0


def mixc(a, b, t):
    return tuple(a[k] + (b[k] - a[k]) * t for k in range(3))


# (the far city's own palette, src/render/world/farCityBuild.ts; a roof seen from above through a kilometre of air is
# duller than its paint)
TERRACOTTA = [hx(h) for h in (0xB4603F, 0xA85A3C, 0xBD6C48, 0x9E5540, 0xAE6A4E, 0x93574A, 0xB87A5C, 0xA04A32, 0x8F6152, 0xC27A55)]
FLAT = [hx(h) for h in (0x8F8A82, 0x9B968D, 0x86827C, 0xA39D92, 0x7C7A76, 0xB0AA9E)]
STREET = (0.05, 0.047, 0.043)
PAVING = (0.16, 0.145, 0.12)
LAWN = (0.1, 0.125, 0.04)
WOOD = (0.055, 0.08, 0.028)
WATER = (0.035, 0.06, 0.062)
BALLAST = (0.105, 0.095, 0.085)
TOWN = (0.155, 0.132, 0.1)       # a lot's ground between houses: paving and garden
YARD = (0.15, 0.142, 0.128)      # works, depots, car parks
CROPS = [(0.13, 0.15, 0.055), (0.24, 0.2, 0.1), (0.17, 0.125, 0.075), (0.09, 0.115, 0.045), (0.15, 0.16, 0.06)]
LAND = {
    'residential': TOWN, 'education': TOWN, 'religious': TOWN, 'institutional': TOWN, 'military': TOWN,
    'industrial': YARD, 'commercial': YARD, 'retail': YARD, 'construction': (0.19, 0.17, 0.14), 'brownfield': (0.16, 0.15, 0.11),
    'garages': YARD, 'depot': YARD, 'railway': BALLAST, 'quarry': (0.2, 0.18, 0.14), 'landfill': (0.15, 0.14, 0.1),
    'meadow': (0.11, 0.135, 0.045), 'grass': LAWN, 'village_green': LAWN, 'recreation_ground': LAWN, 'greenfield': LAWN,
    'forest': WOOD, 'cemetery': (0.095, 0.105, 0.06), 'allotments': (0.1, 0.12, 0.05), 'orchard': (0.09, 0.115, 0.04),
    'vineyard': (0.1, 0.12, 0.045), 'plant_nursery': (0.09, 0.115, 0.04), 'greenhouse_horticulture': (0.2, 0.2, 0.19),
    'basin': WATER, 'reservoir': WATER, 'farmyard': YARD,
}
LEISURE = {'park': LAWN, 'garden': LAWN, 'golf_course': (0.1, 0.14, 0.045), 'pitch': (0.11, 0.155, 0.05), 'recreation_ground': LAWN}
NATURAL = {'water': WATER, 'wood': WOOD, 'scrub': (0.075, 0.095, 0.035), 'grassland': (0.115, 0.13, 0.05)}
WIDTH = {'motorway': 12.5, 'trunk': 11, 'primary': 12, 'secondary': 10.5, 'tertiary': 9, 'unclassified': 7, 'residential': 7,
         'living_street': 6, 'pedestrian': 6, 'motorway_link': 7, 'trunk_link': 7, 'primary_link': 6.5, 'secondary_link': 6, 'tertiary_link': 6}


def load(name):
    p = f'{SRC}/{name}.json'
    if not os.path.exists(p):
        print(f'  (no {name})')
        return []
    with open(p, encoding='utf8') as f:
        return json.load(f).get('elements', [])


def xy(g):
    return ((g['lon'] - LON0) * K * COS0 * R, -(g['lat'] - LAT0) * K * R)


def stitch(parts):
    """closed rings out of ways that share end points"""
    rings, open_ = [], [list(p) for p in parts if len(p) > 1]
    while open_:
        cur = open_.pop()
        grew = True
        while cur[0] != cur[-1] and grew:
            grew = False
            for i, o in enumerate(open_):
                if o[0] == cur[-1]:
                    cur += o[1:]
                elif o[-1] == cur[-1]:
                    cur += o[-2::-1]
                elif o[-1] == cur[0]:
                    cur = o[:-1] + cur
                elif o[0] == cur[0]:
                    cur = o[::-1][:-1] + cur
                else:
                    continue
                open_.pop(i)
                grew = True
                break
        if len(cur) >= 4 and cur[0] == cur[-1]:
            rings.append(cur)
    return rings


def shapes(els):
    """each element as (tags, id, outer rings, inner rings) in metres; an open way is no shape"""
    for e in els:
        tags = e.get('tags', {})
        if e['type'] == 'way':
            g = e.get('geometry')
            if not g or len(g) < 4 or g[0] != g[-1]:
                continue
            yield tags, e['id'], [[xy(p) for p in g]], []
        elif e['type'] == 'relation':
            outer = stitch([[(p['lon'], p['lat']) for p in m['geometry']] for m in e.get('members', []) if m.get('type') == 'way' and m.get('role') != 'inner' and m.get('geometry')])
            inner = stitch([[(p['lon'], p['lat']) for p in m['geometry']] for m in e.get('members', []) if m.get('type') == 'way' and m.get('role') == 'inner' and m.get('geometry')])
            cv = lambda r: [xy({'lon': p[0], 'lat': p[1]}) for p in r]
            if outer:
                yield tags, e['id'], [cv(r) for r in outer], [cv(r) for r in inner]


def area(r):
    return abs(sum(r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1] for k in range(len(r) - 1))) / 2


class Sheet:
    def __init__(self, half, size, ss, height=False):
        self.half, self.n, self.size = half, size * ss, size
        self.s = self.n / (2 * half)
        self.img = Image.new('RGB', (self.n, self.n), srgb(TOWN))
        self.d = ImageDraw.Draw(self.img)
        self.h = Image.new('L', (self.n, self.n), 0) if height else None
        self.dh = ImageDraw.Draw(self.h) if height else None
        # (where nothing is painted yet, and where the land is farmed: both are laid with fields at the end)
        self.bare, self.farm = Image.new('L', (self.n, self.n), 255), Image.new('L', (self.n, self.n), 0)
        self.db, self.df = ImageDraw.Draw(self.bare), ImageDraw.Draw(self.farm)

    def px(self, r):
        return [((x + self.half) * self.s, (y + self.half) * self.s) for x, y in r]

    def seen(self, r, pad=0.0):
        return any(abs(x) < self.half + pad and abs(y) < self.half + pad for x, y in r)

    def poly(self, r, col, h=None, farm=False):
        if len(r) >= 3 and self.seen(r):
            q = self.px(r)
            self.d.polygon(q, fill=col)
            self.db.polygon(q, fill=0)
            self.df.polygon(q, fill=255 if farm else 0)
            if h is not None and self.dh:
                self.dh.polygon(self.px(r), fill=h)

    def line(self, r, w, col):
        if self.seen(r, 50):
            q, wd = self.px(r), max(1, round(w * self.s))
            self.d.line(q, fill=col, width=wd, joint='curve')
            self.db.line(q, fill=0, width=wd)
            self.df.line(q, fill=0, width=wd)

    def dot(self, x, y, rad, col, h=None):
        if abs(x) < self.half and abs(y) < self.half:
            cx, cy, q = (x + self.half) * self.s, (y + self.half) * self.s, rad * self.s
            self.d.ellipse((cx - q, cy - q, cx + q, cy + q), fill=col)
            self.db.ellipse((cx - q, cy - q, cx + q, cy + q), fill=0)
            self.df.ellipse((cx - q, cy - q, cx + q, cy + q), fill=0)
            if h is not None and self.dh:
                self.dh.ellipse((cx - q, cy - q, cx + q, cy + q), fill=h)

    def fields(self):
        """the plain's fields in strips, each its own crop (after the far city's rule, src/render/world/farCity.ts, squarer), linear"""
        n = self.size
        ax = (np.arange(n, dtype=np.float32) + 0.5) / n * 2 * self.half - self.half
        X, Y = np.meshgrid(ax, ax)
        px = X + 150 * (np.sin(Y / 1300 + 2) + 0.6 * np.sin(X / 2100))
        py = Y + 150 * (np.sin(X / 1700) + 0.6 * np.sin(Y / 900 + 4))
        qx, qy = (0.94 * px + 0.34 * py) / 520, (-0.34 * px + 0.94 * py) / 230
        row = np.floor(qy).astype(np.int64)
        hsh = lambda v: ((((v * 2654435761) & 0xFFFFFFFF) ^ (((v * 2654435761) & 0xFFFFFFFF) >> 15)) * 0x45D9F3B & 0xFFFFFFFF) / 4294967296.0
        qx = qx * (0.7 + 0.6 * hsh(row * 131 + 7)) + hsh(row * 313 + 3)
        cell = np.floor(qx).astype(np.int64) * 911 + row * 577
        crop, tone = hsh(cell + 5), 0.82 + 0.36 * hsh(cell * 7 + 9)
        pal = np.array([(0.13, 0.15, 0.055), (0.24, 0.2, 0.1), (0.17, 0.125, 0.075), (0.09, 0.115, 0.045)], dtype=np.float32)
        idx = np.where(crop < 0.45, 0, np.where(crop < 0.7, 1, np.where(crop < 0.88, 2, 3)))
        return pal[idx] * tone[..., None].astype(np.float32)

    def out(self, dense):
        """`dense`: how built-up each place is, 0 to 1 (an image of any size over this sheet's square)"""
        n = self.size
        img = np.asarray(self.img.resize((n, n), Image.LANCZOS), dtype=np.float32) / 255
        bare = np.asarray(self.bare.resize((n, n), Image.BOX), dtype=np.float32)[..., None] / 255
        farm = np.asarray(self.farm.resize((n, n), Image.BOX), dtype=np.float32)[..., None] / 255
        d = np.asarray(dense.resize((n, n), Image.BICUBIC), dtype=np.float32)[..., None] / 255
        f = self.fields() ** (1 / 2.2)
        town = np.array(srgb(TOWN), dtype=np.float32) / 255
        # (unpainted ground is the town's between houses, and open fields where no houses stand)
        open_ = f * (1 - d) + town * d
        res = img * (1 - bare - farm) + f * farm + open_ * bare
        return Image.fromarray(np.clip(res * 255 + 0.5, 0, 255).astype(np.uint8), 'RGB')


def land(sheets, els):
    todo = []
    for tags, i, outer, inner in shapes(els):
        lu, le, na, ae = tags.get('landuse'), tags.get('leisure'), tags.get('natural'), tags.get('aeroway')
        col = None
        if lu == 'farmland':
            col = (0.15, 0.15, 0.07)
        elif lu in LAND:
            col = LAND[lu]
        elif le in LEISURE:
            col = LEISURE[le]
        elif na in NATURAL:
            col = NATURAL[na]
        elif ae:
            col = (0.14, 0.135, 0.125)
        if col is None:
            continue
        # (order: the broad use of the land first, then what lies on it, parks and woods, water last; larger first)
        rank = 0 if lu else 1 if (le or ae) else 3 if na == 'water' else 2
        if lu in ('basin', 'reservoir'):
            rank = 3
        todo.append((rank, -sum(area(r) for r in outer), col, outer, inner, lu == 'farmland'))
    todo.sort(key=lambda t: (t[0], t[1]))
    for rank, _, col, outer, inner, farm in todo:
        for s in sheets:
            for r in outer:
                s.poly(r, srgb(col), farm=farm)
            # (a hole in a wood or a park is the town's ground again; in the town's own use it is whatever was painted before: left)
            if rank >= 1:
                for r in inner:
                    s.poly(r, srgb(TOWN))
    print(f'  land: {len(todo)} shapes')


def roads(sheets, els, near):
    ways = []
    for e in els:
        g, tags = e.get('geometry'), e.get('tags', {})
        if e['type'] != 'way' or not g or len(g) < 2 or tags.get('tunnel') in ('yes', 'building_passage') and tags.get('highway') in ('motorway', 'trunk', 'primary', 'secondary'):
            continue
        ways.append((tags, e['id'], [xy(p) for p in g]))
    order = list(WIDTH)[::-1]
    # water and rail first, then every street's pavement, then the roadways, the widest last
    for tags, i, r in ways:
        ww = tags.get('waterway')
        if ww:
            for s in sheets:
                s.line(r, 14 if ww == 'river' else 9, srgb(WATER))
    for tags, i, r in ways:
        if tags.get('railway') and tags.get('tunnel') != 'yes':
            for s in sheets:
                s.line(r, 7.5 if near else 10, srgb(BALLAST))
    if near:
        for tags, i, r in ways:
            hw = tags.get('highway')
            if hw in WIDTH and not hw.startswith('motorway') and tags.get('tunnel') != 'yes':
                for s in sheets:
                    s.line(r, WIDTH[hw] + 5.5, srgb(PAVING))
    planted = 0
    for hw in order:
        for tags, i, r in ways:
            if tags.get('highway') != hw or tags.get('tunnel') == 'yes':
                continue
            try:
                w = max(WIDTH[hw], float(tags.get('lanes', 0)) * 3.2 + 1.5)
            except ValueError:
                w = WIDTH[hw]
            col = srgb(PAVING, 1.1) if hw == 'pedestrian' else srgb(STREET, 1.25 if hw.startswith('motorway') or hw == 'trunk' else 1.0)
            for s in sheets:
                s.line(r, w if near else max(w, 9), col)
    # plane trees along most of the avenues: a crown every 9 m on both sides (the near sheet alone resolves them)
    if near:
        for tags, i, r in ways:
            if tags.get('highway') not in ('primary', 'secondary', 'tertiary') or tags.get('tunnel') == 'yes' or tags.get('bridge') == 'yes' or rnd(i, 7) > 0.55:
                continue
            w = WIDTH[tags['highway']] / 2 + 2.6
            carry = 4.0
            for k in range(len(r) - 1):
                (ax, ay), (bx, by) = r[k], r[k + 1]
                L = math.hypot(bx - ax, by - ay)
                if L < 0.5:
                    continue
                ux, uy = (bx - ax) / L, (by - ay) / L
                t = carry
                while t < L:
                    for side in (-1, 1):
                        cx, cy = ax + ux * t - uy * w * side, ay + uy * t + ux * w * side
                        for s in sheets:
                            s.dot(cx, cy, 3.6 + 1.2 * rnd(planted, 3), srgb(mixc(WOOD, LAWN, 0.25 + 0.35 * rnd(planted, 5))), 7)
                        planted += 1
                    t += 9.0
                carry = t - L
    print(f'  ways: {len(ways)}, crowns: {planted}')


def roof(i, tags, a):
    """a roof's colour and the height of its eaves (m)"""
    kind = tags.get('building', 'yes')
    works = kind in ('industrial', 'warehouse', 'retail', 'commercial', 'office', 'hangar', 'supermarket', 'parking', 'garages', 'garage', 'shed', 'service', 'train_station', 'transportation', 'hospital', 'school', 'university', 'stadium', 'sports_hall', 'roof')
    flat = works or a > 2600 or tags.get('roof:shape') == 'flat' or rnd(i, 1) < (0.5 if a > 1200 else 0.2)
    pal = FLAT if flat else TERRACOTTA
    c = pal[int(rnd(i, 2) * len(pal))]
    lin = tuple(((v / 255) ** 2.2) * (0.62 + 0.26 * rnd(i, 3)) for v in c)
    try:
        h = float(str(tags.get('height', '')).replace('m', '').strip() or 0)
    except ValueError:
        h = 0
    if not h:
        try:
            h = float(tags.get('building:levels', 0)) * 3.2 + (1.5 if tags.get('building:levels') else 0)
        except ValueError:
            h = 0
    if not h:
        h = 5 + 3 * rnd(i, 4) if kind in ('garage', 'garages', 'shed', 'roof', 'service', 'hut') or a < 60 else (7 + 5 * rnd(i, 4) if works else 11 + 11 * rnd(i, 4))
    return srgb(lin), h, flat


# the mapped centre's own sides (tools/build-map.mjs), in metres: a building with any corner inside is the map's
BOX = ((9.165 - LON0) * K * COS0 * R, -(45.488 - LAT0) * K * R, (9.215 - LON0) * K * COS0 * R, -(45.452 - LAT0) * K * R)


def rim_house(rim, i, r, h, col, level):
    """
    The houses that stand round the map as solids (milano-rim.bin, read by src/render/world/farCityBuild.ts): every
    building of 70 m2 and more wholly outside the map and within 1,400 to 1,900 m of its side, the line between in
    broad bays, thinned out over the last 500 m so that no line shows where they end: further than any view the
    camera is allowed sees unveiled. A record: corners (1 byte), height in metres (1),
    the roof's colour (3), a wall's number with 128 added for a level roof (1), then x and z of each corner in quarter metres (2 bytes each).
    """
    r = r[:-1] if r[0] == r[-1] else r
    if any(BOX[0] <= x <= BOX[2] and BOX[1] <= y <= BOX[3] for x, y in r):
        return
    cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
    d = math.hypot(max(BOX[0] - cx, 0, cx - BOX[2]), max(BOX[1] - cy, 0, cy - BOX[3]))
    bay = 0.6 * (0.5 + 0.5 * math.sin(cx * 0.0031 + 0.9) * math.sin(cy * 0.0027 + 2.3)) + 0.4 * (0.5 + 0.5 * math.sin((cx + cy) * 0.0017 + 4.1) * math.sin((cx - cy) * 0.0021 + 1.3))
    reach = 1900 - 500 * bay
    t = min(1, max(0, (d - (reach - 500)) / 500))
    if d > reach or rnd(i, 11) < t * t * (3 - 2 * t):
        return
    q = []
    for p in r:
        if not q or math.hypot(p[0] - q[-1][0], p[1] - q[-1][1]) > 2.0:
            q.append(p)
    if len(q) > 3 and math.hypot(q[0][0] - q[-1][0], q[0][1] - q[-1][1]) < 1.2:
        q.pop()
    if len(q) < 3 or len(q) > 80 or area(q + [q[0]]) < 70:
        return
    rim.append(struct.pack('<6B', len(q), max(3, min(255, round(h))), col[0], col[1], col[2], int(rnd(i, 12) * 127) | (128 if level else 0)) + b''.join(struct.pack('<2h', round(x * 4), round(y * 4)) for x, y in q))


def main():
    os.makedirs(OUT, exist_ok=True)
    near, far = Sheet(NEAR, 4096, 2, True), Sheet(FAR, 2048, 4)
    print('land')
    land([near, far], [e for q in range(4) for e in load(f'far-land-{q}')])
    print('far roads')
    main_roads = load('far-roads')
    roads([far], main_roads, False)
    print('near streets')
    roads([near], [e for e in main_roads if e.get('tags', {}).get('railway') or e.get('tags', {}).get('waterway')] + load('near-streets'), True)
    print('building points')
    n = 0
    # (how built-up the land is: buildings counted over 96 m squares, six to a square is town; spread over 300 m)
    G = 256
    count = np.zeros((G, G), dtype=np.float32)
    for q in range(9):
        for e in load(f'far-building-points-{q}'):
            c = e.get('center')
            if not c:
                continue
            x, y = xy(c)
            i = e['id']
            gx, gy = int((x + FAR) / (2 * FAR) * G), int((y + FAR) / (2 * FAR) * G)
            if 0 <= gx < G and 0 <= gy < G:
                count[gy, gx] += 1
            pal = TERRACOTTA if rnd(i, 1) > 0.3 else FLAT
            col = srgb(tuple(((v / 255) ** 2.2) * (0.62 + 0.26 * rnd(i, 3)) for v in pal[int(rnd(i, 2) * len(pal))]))
            hw = 4.5 + 5 * rnd(i, 6)
            if abs(x) < far.half and abs(y) < far.half:
                cx, cy = (x + far.half) * far.s, (y + far.half) * far.s
                far.d.rectangle((cx - hw * far.s, cy - hw * far.s, cx + hw * far.s, cy + hw * far.s), fill=col)
                n += 1
    print(f'  {n} flecks')
    print('buildings')
    n = 0
    rim = []
    seen = set()
    for q in range(16):
        for tags, i, outer, inner in shapes(load(f'near-roofs-{q}')):
            if i in seen or tags.get('building') in (None, 'no') or tags.get('location') == 'underground':
                continue
            seen.add(i)
            col, h, level = roof(i, tags, sum(area(r) for r in outer))
            for r in outer:
                rim_house(rim, i, r, h, col, level)
            hv = max(1, min(255, round(h / 2)))
            for r in outer:
                near.poly(r, col, hv)
                far.poly(r, col)
            # (a court: the lot's ground again, at no height)
            for r in inner:
                near.poly(r, srgb(mixc(PAVING, LAWN, 0.35 * rnd(i, 8))), 0)
            n += 1
    print(f'  {n} roofs')
    with open(f'{OUT}/milano-rim.bin', 'wb') as f:
        f.write(struct.pack('<I', len(rim)))
        f.write(b''.join(rim))
    print(f'  {len(rim)} houses stand round the map')
    dense = Image.fromarray(np.clip(count / 6 * 255, 0, 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(2.2))
    k = NEAR / FAR * G / 2
    a = near.out(dense.crop((round(G / 2 - k), round(G / 2 - k), round(G / 2 + k), round(G / 2 + k))))
    a.save(f'{OUT}/milano-near.webp', quality=86, method=6)
    # (the lite tier's: half the size each way, src/render/world/farGroundLite.ts)
    a.resize((2048, 2048), Image.LANCZOS).save(f'{OUT}/milano-near-2k.webp', quality=86, method=6)
    near.h.resize((2048, 2048), Image.BOX).save(f'{OUT}/milano-near-height.png', optimize=True)
    b = far.out(dense)
    b.save(f'{OUT}/milano-far.webp', quality=88, method=6)
    b.resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/milano-far-1k.webp', quality=88, method=6)
    a.convert('RGB').resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/../../../../review/air/near-preview.jpg', quality=88) if os.path.isdir(f'{OUT}/../../../../review/air') else None
    for f in ('milano-near.webp', 'milano-near-2k.webp', 'milano-near-height.png', 'milano-far.webp', 'milano-far-1k.webp', 'milano-rim.bin'):
        print(f, round(os.path.getsize(f'{OUT}/{f}') / 1048576, 2), 'MB')


main()
