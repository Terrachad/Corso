# Lays a spot's marks (check-marks.ts with MARKS_ONLY=1: zebras cyan, other paint yellow, kerbs magenta, OSM's
# crossings red) over the aerial picture of the same spot at the same scale (google-look.mjs), beside the aerial
# alone and the plan: python -P -E tools/world/aerial-sheet.py <aerial.png> <marks.png> <plan.png> <out.jpg> [title]
import sys
from PIL import Image, ImageDraw
aer, marks, plan, out = sys.argv[1:5]
title = sys.argv[5] if len(sys.argv) > 5 else ''
A = Image.open(aer).convert('RGB')
M = Image.open(marks).convert('RGB').resize(A.size, Image.NEAREST)
P = Image.open(plan).convert('RGB').resize(A.size, Image.LANCZOS)
O = A.copy()
mp, op = M.load(), O.load()
for j in range(A.size[1]):
    for i in range(A.size[0]):
        c = mp[i, j]
        if c != (0, 0, 0): op[i, j] = c
S = Image.new('RGB', (A.size[0] * 3, A.size[1] + 40), (20, 20, 20))
for k, im in enumerate([A, O, P]): S.paste(im, (k * A.size[0], 40))
d = ImageDraw.Draw(S)
d.text((10, 10), f'{title}   left: aerial (Google)   middle: our paint over it (zebras cyan, lines yellow, kerbs magenta, OSM crossings red)   right: our plan', fill=(240, 240, 240))
S.thumbnail((2400, 900))
S.save(out, quality=88)
