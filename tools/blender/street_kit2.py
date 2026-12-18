# Corso: what stands on Milan's pavements, the second street kit, modelled from code. Read into furniture.py's own
# names (its helpers, MATS, FIN) when that script is run with --kit2:
#
#   "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --factory-startup \
#       --python tools/blender/furniture.py -- --kit2
#
# Writes public/models/v2/street-kit2.glb with street-kit2.base/.fx/.mask.webp, one atlas for every part. A part's
# length lies along +X; it stands on z = 0 and goes 12 cm into the pavement where it has a foot (KIT_Y in the app).
# The mask's blue marks paint and cloth: there the app lays each copy's own colour over the baked white
# (src/render/models/streetKit.ts, `tint`), so one scooter is many scooters.
#
# scooter   a Vespa-like scooter on its centre stand (1.80 m, 10 inch wheels)
# moto      a naked motorbike leaning on its side stand (2.05 m)
# bicycle   a city bicycle with mudguards, a rack and a front basket, leaning on its kickstand
# dock      a BikeMi stand: the low steel post a hired bicycle locks into
# table     a round bistro table on a cast-iron foot;  chair: a bistro chair of bent tube and slats
# parasol   a square market parasol, open (2.6 m);  parasol_shut: the same, furled
# vase      a cotto vase with a clipped box ball;  planter: a long planter with a hedge
# aframe    a folding pavement board;  crates: a greengrocer's stacked crates of produce
# palina    an ATM stop pole with its orange head and timetable
# bench     a Milan park bench, cast-iron ends and painted slats;  vedovella: the green cast-iron drinking fountain

MATS.update({'paint': 0xe2e0da, 'canvas': 0xe6e3da, 'saddle': 0x2b2420, 'tyre': 0x141414, 'chrome': 0xb9bdc1, 'alu': 0x9a9ea2,
             'lightglass': 0xe8e4d6, 'tail': 0x8c1616, 'plate': 0xeceae2, 'rattan': 0xb18b58, 'cotto': 0xa8603f, 'leaf': 0x2d4724,
             'soil': 0x2a2119, 'blackboard': 0x1b1e1d, 'woodraw': 0x9b7b53, 'corten': 0x6b402b, 'atm': 0xe8721c, 'benchgreen': 0x24402e,
             'brass': 0x9a7b3a, 'engine': 0x3b3d3f, 'marbletop': 0xd9d4c8, 'produce': 0xe6e0d0})
FIN.update({'paint': (0.38, 0, 0, 1, 0.1), 'canvas': (0.92, 0, 0, 1, 0.16), 'saddle': (0.6, 0, 0, 1, 0.08), 'tyre': (0.9, 0, 0, 1, 0.12),
            'chrome': (0.2, 0.9, 0, 1, 0.06), 'alu': (0.4, 0.8, 0, 1, 0.1), 'lightglass': (0.1, 0, 0, 1, 0.02), 'tail': (0.2, 0, 0, 1, 0.02),
            'plate': (0.5, 0, 0, 1, 0.06), 'rattan': (0.7, 0, 0, 1, 0.14), 'cotto': (0.85, 0, 0, 1, 0.26), 'leaf': (0.8, 0, 0, 1, 0.22),
            'soil': (1.0, 0, 0, 1, 0.1), 'blackboard': (0.75, 0, 0, 1, 0.1), 'woodraw': (0.75, 0, 0, 1, 0.22), 'corten': (0.8, 0.3, 0, 1, 0.24),
            'atm': (0.45, 0, 0, 1, 0.1), 'benchgreen': (0.5, 0.2, 0, 1, 0.16), 'brass': (0.35, 0.85, 0, 1, 0.1), 'engine': (0.45, 0.7, 0, 1, 0.16),
            'marbletop': (0.3, 0, 0, 1, 0.08), 'produce': (0.6, 0, 0, 1, 0.05)})
MI.update({n: i for i, n in enumerate(MATS)})
KIT2_PAINT = ('paint', 'canvas', 'produce')
DENSITY.update({'scooter': 1.5, 'moto': 1.5, 'bicycle': 1.6, 'table': 1.3, 'chair': 1.5, 'parasol': 0.8, 'aframe': 1.6, 'vedovella': 1.3, 'crates': 1.3, 'bench': 1.2})

def pod(name, st, mat, seg=10, axis='X', power=2.0):
    """A closed body through stations (along, cross centre, up centre, half width, half height): a soft-edged
    section at each (power 2 an ellipse, more a rounded box), skinned and capped."""
    bm = bmesh.new(); rings = []
    for (a, c, u, hw, hh) in st:
        ring = []
        for s in range(seg):
            t = 2 * math.pi * s / seg; cs, sn = math.cos(t), math.sin(t)
            q = (abs(cs) ** power + abs(sn) ** power) ** (-1.0 / power)
            y, z = c + hw * cs * q, u + hh * sn * q
            ring.append(bm.verts.new((a, y, z) if axis == 'X' else (y, a, z) if axis == 'Y' else (z, y, a)))
        rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        for s in range(seg): bm.faces.new((A[s], A[(s + 1) % seg], B[(s + 1) % seg], B[s]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mat)

def turned(ob, angle, axis, about=(0, 0, 0)):
    ob.data.transform(Matrix.Translation(Vector(about)) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-Vector(about)))
    return ob

def wheel(name, r, w, at, hub='alu', seg=14, spokes=0):
    """A wheel in the XZ plane: tyre, rim and hub turned about Y."""
    tw = w / 2
    tyre = lathe(name, [(r * 0.62, -tw * 0.7), (r * 0.86, -tw), (r * 0.97, -tw * 0.75), (r, 0), (r * 0.97, tw * 0.75), (r * 0.86, tw), (r * 0.62, tw * 0.7)], (0, 0, 0), 'tyre', seg)
    p = [tyre]
    if spokes:
        p.append(lathe('hub', [(0.0, -tw * 0.5), (r * 0.1, -tw * 0.5), (r * 0.1, tw * 0.5), (0.0, tw * 0.5)], (0, 0, 0), hub, 6))
        for i in range(spokes):
            a = 2 * math.pi * i / spokes
            p.append(tube('spoke', [(r * 0.1 * math.cos(a), r * 0.1 * math.sin(a), tw * 0.4 * (1 if i % 2 else -1)), (r * 0.64 * math.cos(a + 0.5), r * 0.64 * math.sin(a + 0.5), 0)], 0.004, 'chrome'))
    else:
        p.append(lathe('rim', [(0.0, -tw * 0.55), (r * 0.3, -tw * 0.6), (r * 0.62, -tw * 0.45), (r * 0.64, tw * 0.45), (r * 0.3, tw * 0.6), (0.0, tw * 0.55)], (0, 0, 0), hub, seg))
    for o in p:
        turned(o, math.pi / 2, 'X'); o.data.transform(Matrix.Translation(Vector(at)))
    return p

def scooter():
    p = wheel('wf', 0.225, 0.11, (0.64, 0, 0.225)) + wheel('wr', 0.225, 0.12, (-0.62, 0, 0.225))
    p += [pod('cowl', [(-0.96, 0, 0.56, 0.05, 0.06), (-0.86, 0, 0.53, 0.16, 0.15), (-0.62, 0, 0.5, 0.235, 0.22), (-0.36, 0, 0.48, 0.22, 0.2), (-0.14, 0, 0.44, 0.16, 0.16), (-0.02, 0, 0.38, 0.12, 0.09)], 'paint', 12, power=2.4),
          pod('seat', [(-0.82, 0, 0.775, 0.08, 0.03), (-0.6, 0, 0.8, 0.15, 0.05), (-0.3, 0, 0.8, 0.15, 0.05), (-0.1, 0, 0.79, 0.12, 0.045), (0.02, 0, 0.76, 0.08, 0.03)], 'saddle', 10, power=2.6),
          pod('floor', [(-0.08, 0, 0.3, 0.14, 0.035), (0.1, 0, 0.29, 0.2, 0.03), (0.36, 0, 0.29, 0.2, 0.03), (0.46, 0, 0.31, 0.19, 0.035)], 'paint', 8, power=4),
          # the leg shield: a plate that curls round the column, wide at the knees
          turned(pod('shield', [(0.3, 0, 0.47, 0.19, 0.02), (0.5, 0, 0.48, 0.235, 0.03), (0.74, 0, 0.47, 0.23, 0.035), (0.92, 0, 0.44, 0.17, 0.03), (1.0, 0, 0.42, 0.11, 0.03)], 'paint', 10, axis='Z', power=3), math.radians(-13), 'Y', (0.47, 0, 0.3)),
          pod('fender', [(0.4, 0, 0.36, 0.045, 0.03), (0.5, 0, 0.45, 0.075, 0.05), (0.64, 0, 0.485, 0.08, 0.04), (0.8, 0, 0.44, 0.075, 0.05), (0.9, 0, 0.34, 0.045, 0.03)], 'paint', 8),
          pod('headset', [(-0.33, 0.5, 1.02, 0.03, 0.028), (-0.2, 0.5, 1.03, 0.06, 0.05), (0, 0.52, 1.04, 0.085, 0.07), (0.2, 0.5, 1.03, 0.06, 0.05), (0.33, 0.5, 1.02, 0.03, 0.028)], 'paint', 8, axis='Y'),
          cyl('lamp', 0.07, 0.075, 0.05, (0.61, 0, 1.04), 'lightglass', 10, 'X'), cyl('lamprim', 0.082, 0.082, 0.03, (0.585, 0, 1.04), 'chrome', 10, 'X'),
          tube('fork', [(0.64, 0.07, 0.225), (0.6, 0.07, 0.5), (0.52, 0, 0.62), (0.5, 0, 0.98)], 0.022, 'alu', 1),
          cyl('gripl', 0.02, 0.02, 0.12, (0.5, 0.39, 1.02), 'tyre', 6, 'Y'), cyl('gripr', 0.02, 0.02, 0.12, (0.5, -0.39, 1.02), 'tyre', 6, 'Y'),
          box('tail', (0.03, 0.1, 0.05), (-0.975, 0, 0.56), 'tail', 0.008), box('plate', (0.012, 0.17, 0.13), (-0.985, 0, 0.42), 'plate'),
          box('mat', (0.36, 0.3, 0.008), (0.22, 0, 0.326), 'tyre'),
          tube('stand', [(-0.1, -0.2, 0.0), (-0.16, -0.12, 0.2), (-0.16, 0.12, 0.2), (-0.1, 0.2, 0.0)], 0.014, 'alu'),
          cyl('exhaust', 0.045, 0.045, 0.34, (-0.6, -0.2, 0.24), 'chrome', 8, 'X')]
    for s in (1, -1):
        p += [tube('mirror', [(0.5, s * 0.28, 1.04), (0.5, s * 0.33, 1.2), (0.48, s * 0.36, 1.24)], 0.007, 'chrome'),
              cyl('glass', 0.055, 0.055, 0.012, (0.475, s * 0.37, 1.27), 'tyre', 8, 'X')]
    return join(p, 'scooter')

def moto():
    p = wheel('wf', 0.3, 0.12, (0.72, 0, 0.3), 'engine') + wheel('wr', 0.31, 0.16, (-0.7, 0, 0.31), 'engine')
    p += [pod('tank', [(-0.12, 0, 0.82, 0.1, 0.05), (0.02, 0, 0.88, 0.17, 0.11), (0.22, 0, 0.9, 0.18, 0.12), (0.4, 0, 0.86, 0.12, 0.08), (0.47, 0, 0.82, 0.06, 0.04)], 'paint', 10, power=2.4),
          pod('seat', [(-0.72, 0, 0.84, 0.07, 0.03), (-0.5, 0, 0.82, 0.12, 0.045), (-0.25, 0, 0.79, 0.14, 0.05), (-0.1, 0, 0.8, 0.11, 0.045)], 'saddle', 8, power=2.6),
          pod('tailp', [(-0.86, 0, 0.8, 0.03, 0.02), (-0.72, 0, 0.78, 0.09, 0.045), (-0.5, 0, 0.74, 0.12, 0.05), (-0.3, 0, 0.7, 0.1, 0.04)], 'paint', 8),
          box('engine', (0.42, 0.3, 0.3), (0.06, 0, 0.5), 'engine', 0.03), box('sump', (0.3, 0.22, 0.12), (0.02, 0, 0.3), 'engine', 0.02),
          turned(box('head', (0.2, 0.26, 0.2), (0.14, 0, 0.7), 'alu', 0.02), math.radians(-20), 'Y', (0.14, 0, 0.6)),
          box('radiator', (0.04, 0.3, 0.24), (0.36, 0, 0.6), 'tyre'),
          pod('fender', [(0.52, 0, 0.56, 0.04, 0.02), (0.62, 0, 0.63, 0.07, 0.03), (0.74, 0, 0.64, 0.07, 0.025), (0.88, 0, 0.58, 0.05, 0.02)], 'paint', 6),
          pod('hugger', [(-0.92, 0, 0.6, 0.05, 0.02), (-0.78, 0, 0.66, 0.09, 0.025), (-0.6, 0, 0.66, 0.09, 0.025)], 'tyre', 6),
          cyl('lamp', 0.09, 0.07, 0.11, (0.74, 0, 0.93), 'tyre', 10, 'X'), cyl('lens', 0.082, 0.082, 0.012, (0.8, 0, 0.93), 'lightglass', 10, 'X'),
          tube('bars', [(0.5, -0.37, 1.06), (0.52, -0.18, 1.08), (0.56, 0, 1.02), (0.52, 0.18, 1.08), (0.5, 0.37, 1.06)], 0.014, 'tyre', 1),
          tube('exhaust', [(0.2, -0.12, 0.42), (0.1, -0.16, 0.3), (-0.3, -0.18, 0.32), (-0.42, -0.19, 0.4)], 0.028, 'chrome', 1),
          pod('can', [(-0.9, -0.2, 0.58, 0.04, 0.04), (-0.85, -0.2, 0.57, 0.06, 0.06), (-0.45, -0.2, 0.42, 0.055, 0.055), (-0.4, -0.2, 0.4, 0.035, 0.035)], 'chrome', 8),
          tube('swing', [(-0.7, 0.1, 0.31), (-0.2, 0.1, 0.42)], 0.03, 'engine'), tube('swing2', [(-0.7, -0.1, 0.31), (-0.2, -0.1, 0.42)], 0.03, 'engine'),
          tube('frame', [(0.5, 0, 0.95), (0.3, 0.12, 0.7), (-0.15, 0.13, 0.56), (-0.3, 0.1, 0.72)], 0.02, 'engine'), tube('frame2', [(0.5, 0, 0.95), (0.3, -0.12, 0.7), (-0.15, -0.13, 0.56), (-0.3, -0.1, 0.72)], 0.02, 'engine'),
          box('tail', (0.03, 0.12, 0.035), (-0.87, 0, 0.79), 'tail', 0.006), box('plate', (0.012, 0.17, 0.13), (-0.95, 0, 0.62), 'plate'),
          tube('side', [(-0.05, 0.12, 0.3), (-0.12, 0.3, 0.0)], 0.012, 'engine')]
    for s in (1, -1):
        p += [tube('fork', [(0.72, s * 0.09, 0.3), (0.52, s * 0.1, 1.0)], 0.024, 'chrome' if s > 0 else 'chrome', 1),
              tube('mirror', [(0.5, s * 0.3, 1.07), (0.48, s * 0.36, 1.22)], 0.007, 'tyre'), cyl('glass', 0.05, 0.05, 0.012, (0.47, s * 0.37, 1.25), 'tyre', 8, 'X')]
    ob = join(p, 'moto')
    # (on its side stand: leaned over to the left about the line the tyres stand on)
    return turned(ob, math.radians(-9), 'X')

def circle_pts(r, n, at, y=0.0):
    return [(at[0] + r * math.cos(2 * math.pi * i / n), y, at[1] + r * math.sin(2 * math.pi * i / n)) for i in range(n + 1)]

def bicycle(name='bicycle'):
    R = 0.34
    p = []
    for x in (0.53, -0.53):
        p += [tube('tyre', circle_pts(R - 0.02, 18, (x, R)), 0.02, 'tyre', 1), tube('rim', circle_pts(R - 0.045, 18, (x, R)), 0.008, 'alu'),
              cyl('hub', 0.022, 0.022, 0.1, (x, 0, R), 'alu', 6, 'Y')]
        for i in range(9):
            a = 2 * math.pi * i / 9 + (0.2 if x > 0 else 0)
            p.append(tube('spoke', [(x, 0.03 * (1 if i % 2 else -1), R), (x + (R - 0.05) * math.cos(a), 0, R + (R - 0.05) * math.sin(a))], 0.0035, 'chrome'))
        # mudguard: over the upper back of each wheel
        p.append(tube('guard', [(x + (R + 0.025) * math.cos(a), 0, R + (R + 0.025) * math.sin(a)) for a in [math.radians(d) for d in (range(20, 185, 15) if x < 0 else range(40, 170, 15))]], 0.024, 'paint'))
    bb, seat, head, headlow = (-0.06, 0, 0.29), (-0.2, 0, 0.86), (0.36, 0, 0.9), (0.4, 0, 0.72)
    p += [tube('seatt', [bb, seat, (-0.23, 0, 0.98)], 0.016, 'paint', 1), tube('down', [bb, headlow], 0.018, 'paint', 1),
          tube('top', [(-0.16, 0, 0.7), (0.38, 0, 0.8)], 0.015, 'paint', 1), tube('headt', [headlow, head, (0.34, 0, 1.04)], 0.016, 'paint', 1),
          tube('bars', [(0.2, -0.27, 1.06), (0.3, -0.24, 1.06), (0.34, 0, 1.04), (0.3, 0.24, 1.06), (0.2, 0.27, 1.06)], 0.011, 'chrome', 1),
          cyl('gripl', 0.016, 0.016, 0.1, (0.2, 0.27, 1.06), 'tyre', 6, 'X'), cyl('gripr', 0.016, 0.016, 0.1, (0.2, -0.27, 1.06), 'tyre', 6, 'X'),
          pod('saddle', [(-0.37, 0, 0.985, 0.07, 0.02), (-0.27, 0, 0.995, 0.085, 0.03), (-0.14, 0, 0.99, 0.045, 0.022), (-0.08, 0, 0.985, 0.02, 0.015)], 'saddle', 8),
          box('guardc', (0.36, 0.012, 0.09), (-0.2, -0.06, 0.3), 'tyre', 0.01), cyl('ring', 0.09, 0.09, 0.008, (-0.06, -0.055, 0.29), 'chrome', 10, 'Y'),
          tube('crank', [(-0.06, -0.075, 0.29), (-0.06, -0.085, 0.12), (-0.06, -0.15, 0.12)], 0.008, 'alu'), tube('crank2', [(-0.06, 0.07, 0.29), (-0.06, 0.08, 0.46), (-0.06, 0.15, 0.46)], 0.008, 'alu'),
          tube('rack', [(-0.25, 0.06, 0.74), (-0.78, 0.06, 0.74), (-0.78, -0.06, 0.74), (-0.25, -0.06, 0.74)], 0.007, 'tyre'), tube('racks', [(-0.7, 0.06, 0.74), (-0.53, 0.06, R)], 0.006, 'tyre'), tube('racks2', [(-0.7, -0.06, 0.74), (-0.53, -0.06, R)], 0.006, 'tyre'),
          tube('kick', [(-0.3, 0.04, 0.3), (-0.34, 0.2, 0.0)], 0.008, 'alu'),
          # the front basket: a woven box, open
          box('basket', (0.26, 0.34, 0.02), (0.56, 0, 0.82), 'rattan'), box('bf', (0.015, 0.34, 0.2), (0.69, 0, 0.92), 'rattan'), box('bb', (0.015, 0.34, 0.2), (0.43, 0, 0.92), 'rattan'),
          box('bl', (0.26, 0.015, 0.2), (0.56, 0.17, 0.92), 'rattan'), box('br', (0.26, 0.015, 0.2), (0.56, -0.17, 0.92), 'rattan')]
    for s in (0.05, -0.05):
        p += [tube('fork', [(0.53, s, R), (0.44, s * 0.6, 0.62), headlow], 0.011, 'paint'), tube('chain', [(-0.53, s, R), bb], 0.01, 'paint'), tube('stay', [(-0.53, s, R), (-0.19, s * 0.4, 0.8)], 0.009, 'paint')]
    ob = join(p, name)
    return turned(ob, math.radians(-7), 'X')

def dock():
    p = [box('post', (0.16, 0.12, 0.78), (0, 0, 0.27), 'steel', 0.02), box('head', (0.2, 0.14, 0.12), (0, 0, 0.7), 'paint', 0.03),
         box('slot', (0.21, 0.05, 0.06), (0, 0, 0.7), 'tyre'), box('rail', (1.5, 0.1, 0.05), (0, 0, 0.005), 'steel', 0.01)]
    return join(p, 'dock')

def table():
    p = [lathe('top', [(0.0, 0.7), (0.3, 0.7), (0.31, 0.71), (0.31, 0.735), (0.3, 0.74), (0.0, 0.74)], (0, 0, 0), 'marbletop', 16),
         lathe('edge', [(0.305, 0.705), (0.318, 0.705), (0.318, 0.738), (0.305, 0.738)], (0, 0, 0), 'brass', 16),
         lathe('foot', [(0.0, 0.0), (0.21, 0.0), (0.21, 0.02), (0.1, 0.045), (0.035, 0.08), (0.028, 0.3), (0.04, 0.34), (0.028, 0.38), (0.028, 0.66), (0.08, 0.7), (0.0, 0.7)], (0, 0, 0), 'castiron', 10)]
    return join(p, 'table')

def chair():
    p = [lathe('seat', [(0.0, 0.44), (0.19, 0.44), (0.2, 0.45), (0.19, 0.465), (0.0, 0.465)], (0, 0, 0), 'paint', 10)]
    for sx, sy in ((1, 1), (1, -1)):
        p.append(tube('front', [(0.2, sy * 0.19, 0.0), (0.15, sy * 0.15, 0.44)], 0.011, 'alu'))
    # the back legs run up into the back's hoop
    p.append(tube('hoop', [(-0.22, 0.2, 0.0), (-0.15, 0.16, 0.44), (-0.2, 0.17, 0.75), (-0.22, 0.1, 0.86), (-0.225, 0, 0.88), (-0.22, -0.1, 0.86), (-0.2, -0.17, 0.75), (-0.15, -0.16, 0.44), (-0.22, -0.2, 0.0)], 0.011, 'alu', 1))
    for z in (0.62, 0.71, 0.8):
        p.append(box('slat', (0.012, 0.3 if z < 0.75 else 0.22, 0.055), (-0.2 - (z - 0.62) * 0.1, 0, z), 'paint', 0.004))
    p.append(tube('ring', [(0.14 * math.cos(a), 0.14 * math.sin(a), 0.2) for a in [2 * math.pi * i / 8 for i in range(9)]], 0.006, 'alu'))
    return join(p, 'chair')

def parasol(open_=True):
    p = [box('base', (0.5, 0.5, 0.09), (0, 0, 0.045), 'concrete', 0.015), cyl('sleeve', 0.035, 0.035, 0.3, (0, 0, 0.22), 'steel', 8),
         cyl('pole', 0.024, 0.024, 2.55, (0, 0, 1.3), 'woodraw', 8)]
    if open_:
        bm = bmesh.new(); h = 1.3; top = bm.verts.new((0, 0, 2.62)); n = 8
        ring = [bm.verts.new((h * (1.0 if i % 2 == 0 else 0.76) * math.cos(math.pi / 4 + 2 * math.pi * i / n) * math.sqrt(2) * (1 if i % 2 == 0 else 1), h * (1.0 if i % 2 == 0 else 0.76) * math.sin(math.pi / 4 + 2 * math.pi * i / n) * math.sqrt(2), 2.12 if i % 2 == 0 else 2.16)) for i in range(n)]
        low = [bm.verts.new((v.co.x, v.co.y, v.co.z - 0.14)) for v in ring]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((top, ring[i], ring[j])); bm.faces.new((ring[i], low[i], low[j], ring[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        cv = obj_from_bm('cloth', bm, 'canvas', False)
        # (seen from under as well: the same cloth turned inside out, a hand lower)
        bm = bmesh.new(); bm.from_mesh(cv.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, -0.012))
        inner = obj_from_bm('under', bm, 'canvas', False)
        p += [cv, inner]
        for i in range(0, n, 2):
            a = math.pi / 4 + 2 * math.pi * i / n
            p.append(tube('rib', [(0, 0, 2.58), (h * math.sqrt(2) * math.cos(a), h * math.sqrt(2) * math.sin(a), 2.1)], 0.01, 'woodraw'))
            p.append(tube('strut', [(0, 0, 1.75), (h * 0.75 * math.cos(a), h * 0.75 * math.sin(a), 2.26)], 0.008, 'woodraw'))
        p.append(cyl('finial', 0.03, 0.012, 0.09, (0, 0, 2.65), 'woodraw', 6))
    else:
        p.append(lathe('furled', [(0.0, 1.05), (0.075, 1.08), (0.095, 1.5), (0.07, 2.2), (0.035, 2.56), (0.0, 2.6)], (0, 0, 0), 'canvas', 8))
        p.append(lathe('tie', [(0.098, 1.56), (0.104, 1.58), (0.098, 1.6)], (0, 0, 0), 'saddle', 8))
    return join(p, 'parasol' if open_ else 'parasol_shut')

def bush(name, at, r, mat='leaf', squash=1.0, sub=2, long=1.0, rough=0.14):
    """A clipped ball of leaves (or a fruit): an icosphere lumped by hand and shaded round, `long` times as long along X."""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    import random; rnd = random.Random(int(r * 1000) + int(at[0] * 97))
    for v in bm.verts:
        n = v.co.normalized()
        k = 1.0 + rough * (math.sin(n.x * 9.0 * long + at[0] * 5) * math.sin(n.y * 8.0 + 1.3) * math.sin(n.z * 7.0 + 2.1) + (rnd.random() - 0.5) * 0.5)
        v.co = Vector((v.co.x * k * long + at[0], v.co.y * k + at[1], v.co.z * k * squash + at[2]))
    return obj_from_bm(name, bm, mat, True)

def vase():
    p = [lathe('pot', [(0.0, 0.0), (0.2, 0.0), (0.21, 0.03), (0.26, 0.3), (0.3, 0.46), (0.33, 0.5), (0.335, 0.55), (0.3, 0.56), (0.28, 0.52), (0.0, 0.52)], (0, 0, 0), 'cotto', 12),
         lathe('band', [(0.268, 0.33), (0.283, 0.345), (0.276, 0.37)], (0, 0, 0), 'cotto', 12),
         lathe('soil', [(0.0, 0.5), (0.285, 0.5)], (0, 0, 0), 'soil', 12), cyl('stem', 0.02, 0.016, 0.3, (0, 0, 0.64), 'woodraw', 5), bush('ball', (0, 0, 1.0), 0.34, sub=3, rough=0.1)]
    return join(p, 'vase')

def planter():
    p = [box('trough', (1.2, 0.42, 0.46), (0, 0, 0.23), 'corten', 0.012), box('soil', (1.14, 0.36, 0.02), (0, 0, 0.455), 'soil')]
    # a clipped box hedge: square in section, its faces a little uneven from shears and growth
    import random; rnd = random.Random(7)
    p.append(pod('hedge', [(-0.57, 0, 0.7, 0.1, 0.16)] + [(-0.52 + i * 0.13, rnd.uniform(-0.008, 0.008), 0.72 + rnd.uniform(-0.01, 0.012), 0.185 + rnd.uniform(-0.012, 0.012), 0.27 + rnd.uniform(-0.015, 0.015)) for i in range(9)] + [(0.57, 0, 0.7, 0.1, 0.16)], 'leaf', 12, power=5))
    return join(p, 'planter')

def aframe():
    p = []
    for s in (1, -1):
        b = box('board', (0.03, 0.56, 0.92), (0, 0, 0.46), 'blackboard'); fr = [box('fr', (0.036, 0.04, 0.96), (0, y, 0.48), 'woodraw', 0.004) for y in (0.3, -0.3)] + [box('fr', (0.036, 0.6, 0.04), (0, 0, z), 'woodraw', 0.004) for z in (0.04, 0.94)]
        # chalk: a few pale rules where the day's dishes are written
        ch = [box('chalk', (0.004, 0.36 - 0.07 * i, 0.012), (0.017, -0.02 * i, 0.74 - i * 0.11), 'plate') for i in range(5)]
        for o in [b] + fr + ch:
            turned(o, math.radians(16 * s), 'Y', (0, 0, 0.96))
            if s < 0: turned(o, math.pi, 'Z')
            p.append(o)
    return join(p, 'aframe')

def crates():
    p = []
    def crate(at, turn, full=True):
        o = [box('c', (0.56, 0.36, 0.02), (0, 0, 0.01), 'woodraw')]
        for y in (0.17, -0.17):
            for z in (0.08, 0.2): o.append(box('s', (0.56, 0.014, 0.075), (0, y, z), 'woodraw'))
        for x in (0.27, -0.27):
            for z in (0.08, 0.2): o.append(box('s', (0.014, 0.34, 0.075), (x, 0, z), 'woodraw'))
        if full:
            import random; rnd = random.Random(int(at[0] * 100 + at[2] * 1000))
            for i in range(5):
                for j in range(3): o.append(bush('fruit', (-0.2 + i * 0.1 + rnd.uniform(-0.01, 0.01), -0.1 + j * 0.1, 0.22 + rnd.uniform(0, 0.02)), 0.052, 'produce', sub=1, rough=0.0))
        for q in o:
            turned(q, turn, 'Z'); q.data.transform(Matrix.Translation(Vector(at))); p.append(q)
    crate((0, 0, 0), 0.0, False); crate((0.02, 0.01, 0.26), 0.06); crate((0.62, 0.0, 0), -0.05, False); crate((0.6, 0.02, 0.26), 0.03, False); crate((0.63, 0.0, 0.52), -0.08)
    crate((-0.6, 0.03, 0), 0.1)
    return join(p, 'crates')

def palina():
    p = [lathe('foot', [(0.0, -0.12), (0.06, -0.12), (0.06, 0.02), (0.035, 0.05), (0.0, 0.05)], (0, 0, 0), 'galv', 8), cyl('pole', 0.03, 0.03, 3.0, (0, 0, 1.5), 'galv', 8),
         box('head', (0.07, 0.56, 0.4), (0, 0.25, 2.78), 'atm', 0.012), box('band', (0.074, 0.56, 0.1), (0, 0.25, 2.63), 'plate'),
         box('times', (0.03, 0.34, 0.5), (0.03, 0, 1.55), 'plate', 0.006), box('timesb', (0.034, 0.38, 0.54), (0.026, 0, 1.55), 'galv', 0.006)]
    return join(p, 'palina')

def bench():
    p = []
    for y in (0.78, -0.78):
        p += [tube('leg', [(0.24, y, -0.12), (0.22, y, 0.38), (0.2, y, 0.43), (-0.14, y, 0.43), (-0.2, y, 0.4), (-0.3, y, -0.12)], 0.02, 'castiron', 1),
              tube('backp', [(-0.16, y, 0.42), (-0.24, y, 0.62), (-0.3, y, 0.86)], 0.02, 'castiron', 1),
              tube('arm', [(0.2, y, 0.43), (0.2, y, 0.62), (-0.24, y, 0.64)], 0.016, 'castiron', 1)]
    for x, z in ((0.16, 0.455), (0.07, 0.46), (-0.02, 0.46), (-0.11, 0.455)):
        p.append(box('slat', (0.075, 1.7, 0.028), (x, 0, z), 'benchgreen', 0.006))
    for x, z in ((-0.225, 0.62), (-0.26, 0.72), (-0.295, 0.82)):
        p.append(turned(box('slat', (0.028, 1.7, 0.075), (x, 0, z), 'benchgreen', 0.006), math.radians(-18), 'Y', (x, 0, z)))
    return join(p, 'bench')

def vedovella():
    p = [box('plinth', (0.4, 0.4, 0.16), (0, 0, -0.02), 'benchgreen', 0.02), box('shaft', (0.27, 0.27, 1.1), (0, 0, 0.6), 'benchgreen', 0.025),
         box('collar', (0.33, 0.33, 0.06), (0, 0, 0.3), 'benchgreen', 0.015), box('cap', (0.36, 0.36, 0.07), (0, 0, 1.18), 'benchgreen', 0.02),
         lathe('pine', [(0.0, 1.2), (0.11, 1.21), (0.14, 1.3), (0.12, 1.4), (0.07, 1.48), (0.03, 1.52), (0.0, 1.53)], (0, 0, 0), 'benchgreen', 8),
         # the dragon's head the water runs from, in brass, and the basin it falls into
         tube('spout', [(0.13, 0, 0.9), (0.24, 0, 0.92), (0.3, 0, 0.88), (0.32, 0, 0.83)], 0.022, 'brass', 1),
         lathe('basin', [(0.0, 0.02), (0.2, 0.02), (0.26, 0.06), (0.27, 0.12), (0.24, 0.12), (0.2, 0.07), (0.0, 0.07)], (0.36, 0, 0), 'benchgreen', 10),
         box('arms', (0.02, 0.16, 0.2), (0.14, 0, 0.62), 'brass', 0.006)]
    return join(p, 'vedovella')

def KIT2_PARTS(pics):
    return [scooter(), moto(), bicycle(), dock(), table(), chair(), parasol(True), parasol(False), vase(), planter(), aframe(), crates(), palina(), bench(), vedovella()]
