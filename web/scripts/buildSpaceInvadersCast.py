"""Models everybody in the 3D Space Invaders in Blender: both ships, the invaders, the boss's parts, the golden saucer,
the ball of gloom, the parasol her companion saves the town with, and the town itself.
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P web/scripts/buildSpaceInvadersCast.py -- web/public/games/space-invaders-3d/cast.glb [sheet.png]
Everything is written in the game's own directions (x right, y up, z to the camera). Colours and soft shadows sit in the
corners of the shapes, so no pictures are needed; the material's name says how the game should paint it."""
import bpy, bmesh, math, random, sys
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT, *REST = sys.argv[sys.argv.index("--") + 1:]
random.seed(7); PI, TAU = math.pi, math.tau
bpy.ops.wm.read_factory_settings(use_empty=True)
KINDS = {}
def kind(name):
    if name not in KINDS: KINDS[name] = bpy.data.materials.new(name); KINDS[name].use_nodes = True
    return KINDS[name]
def rgb(h):
    def lin(v): v /= 255; return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (lin(h >> 16), lin(h >> 8 & 255), lin(h & 255))
def mix(a, b, k): return tuple(x + (y - x) * k for x, y in zip(a, b))

class Thing:
    """One model: parts are added with a colour and a kind, then joined, shaded in their corners and exported under one name."""
    def __init__(self, name): self.name, self.parts = name, []
    def add(self, bm, color, paint="gloss", at=(0, 0, 0), turn=(0, 0, 0), size=1, smooth=True, bevel=0, steps=2, tint=None):
        m = Matrix.Translation(at) @ Matrix.Rotation(turn[1], 4, "Y") @ Matrix.Rotation(turn[0], 4, "X") @ Matrix.Rotation(turn[2], 4, "Z") @ Matrix.Diagonal((*((size,) * 3 if isinstance(size, (int, float)) else size), 1))
        if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 0.5], offset=bevel, segments=steps, profile=0.6, affect="EDGES", clamp_overlap=True)
        bm.transform(m)
        if m.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        base = rgb(color); layer = bm.loops.layers.float_color.new("Col")
        for f in bm.faces:
            f.smooth = smooth
            for l in f.loops: l[layer] = (*(tint(l.vert.co, base) if tint else base), 1)
        me = bpy.data.meshes.new(self.name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(self.name, me); bpy.context.collection.objects.link(o); me.materials.append(kind(paint)); self.parts.append(o); return self
    def done(self, dark=0.62, reach=0.5, front=False, rays=28):
        bpy.ops.object.select_all(action="DESELECT")
        for o in self.parts: o.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        if len(self.parts) > 1: bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active; o.name = o.data.name = self.name; me = o.data
        if front:  # these always look at the camera: nobody sees their backs
            bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.6], context="FACES"); bm.to_mesh(me); bm.free()
        # soft shadows in the corners
        bm = bmesh.new(); bm.from_mesh(me); tree = BVHTree.FromBMesh(bm); bm.free(); hits = {}
        dirs = []
        for i in range(rays): z = 1 - (i + 0.5) / rays; r = math.sqrt(1 - z * z); a = i * 2.39996; dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
        col = me.color_attributes["Col"].data; solid = {i for i, m in enumerate(me.materials) if m.name not in ("glow", "glass")}
        for poly in me.polygons:
            if poly.material_index not in solid: continue
            for li in poly.loop_indices:
                v = me.loops[li].vertex_index; n = me.loops[li].normal.copy() if poly.use_smooth else poly.normal; key = (v, tuple(round(c, 1) for c in n))
                if key not in hits:
                    q = Vector((0, 0, 1)).rotation_difference(n); p = me.vertices[v].co + n * 0.012 + (poly.center - me.vertices[v].co) * 0.04; hits[key] = sum(1 - (h[3] / reach) for h in (tree.ray_cast(p, q @ d, reach) for d in dirs) if h[0]) / rays
                k = 1 - dark * min(1, hits[key] * 1.5); c = col[li].color; col[li].color = (c[0] * k, c[1] * k * 0.985, min(1, c[2] * (k * 0.9 + 0.1)), 1)
        o["made"] = 1; return o

# ---------- shapes ----------
def ball(r=1, u=28, v=18): bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r); bm.transform(Matrix.Rotation(-PI / 2, 4, "X")); return bm
def box(x, y, z): bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bm.transform(Matrix.Diagonal((x, y, z, 1))); return bm
def lathe(profile, seg=48, turn=TAU):
    """Turned like pottery around the upright line: (radius, height) from the bottom to the top, on the outside."""
    bm = bmesh.new(); rings = []; whole = abs(turn - TAU) < 1e-6
    for r, h in profile: rings.append([bm.verts.new((0, h, 0))] if r < 1e-5 else [bm.verts.new((r * math.sin(turn * i / seg), h, r * math.cos(turn * i / seg))) for i in range(seg if whole else seg + 1)])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg if whole else i + 1; f = [a[0], b[j], b[i]] if len(a) == 1 else [a[i], a[j], b[0]] if len(b) == 1 else [a[i], a[j], b[j], b[i]]; bm.faces.new(f)
    return bm
def ring(R, r, seg=48, tube=10): return lathe([(R + r * math.cos(TAU * i / tube), r * math.sin(TAU * i / tube)) for i in range(tube + 1)], seg)
def arc(R, r, seg=16):
    """The upper half of a ring, standing up and facing the camera: a frown, or an eye that laughs. Its ends are round."""
    bm = lathe([(R + r * math.cos(TAU * i / 8), r * math.sin(TAU * i / 8)) for i in range(9)], seg, PI); bm.transform(Matrix.Rotation(PI / 2, 4, "Z") @ Matrix.Rotation(-PI / 2, 4, "X"))
    for s in (-1, 1): b = ball(r, 12, 8); b.transform(Matrix.Translation((s * R, 0, 0))); me = bpy.data.meshes.new("e"); b.to_mesh(me); b.free(); bm.from_mesh(me); bpy.data.meshes.remove(me)
    return bm
def slab(points, deep):
    """A flat shape cut out of a board: points go round against the clock, seen from the front."""
    bm = bmesh.new(); a = [bm.verts.new((x, y, deep / 2)) for x, y in points]; b = [bm.verts.new((x, y, -deep / 2)) for x, y in points]; bm.faces.new(a); bm.faces.new(b[::-1]); n = len(points)
    for i in range(n): bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm
def curve(points, n=9):
    """A smooth closed line through a few points."""
    out = []; c = len(points)
    for i in range(c):
        p0, p1, p2, p3 = (points[(i + k) % c] for k in (-1, 0, 1, 2))
        for s in range(n):
            t = s / n; out.append(tuple(0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t ** 3) for a, b, d, e in zip(p0, p1, p2, p3)))
    return out
def star(r, k=0.5, points=5): return [(math.cos(i * PI / points + PI / 2) * (r if i % 2 == 0 else r * k), math.sin(i * PI / points + PI / 2) * (r if i % 2 == 0 else r * k)) for i in range(points * 2)]
def heart(r): return [(r * 0.0625 * 16 * math.sin(a) ** 3, r * 0.0625 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))) for a in (-TAU * i / 40 for i in range(40))]

# ---------- the two ships: an open round boat with a soft seat; the pilot sits in the hole, the camera sees its back ----------
RIM = 0.34
def ship(name, hull, deep, trim, lamp, badge, wing, feather):
    t = Thing(name); lift = lambda dark, light: (lambda p, c: mix(tuple(v * dark for v in c), mix(c, (1, 1, 1), light), max(0, min(1, (p.y + 0.42) / 0.78))))
    t.add(lathe([(0, -0.46), (0.22, -0.455), (0.46, -0.41), (0.7, -0.31)], 56), deep)
    t.add(lathe([(0.7, -0.31), (0.88, -0.19), (1.0, -0.06), (1.05, 0.02)], 56), hull, tint=lift(0.62, 0.05))
    t.add(lathe([(1.05, 0.02), (1.085, 0.05), (1.085, 0.1), (1.05, 0.13)], 56), trim)
    t.add(lathe([(1.05, 0.13), (0.99, 0.2), (0.86, 0.275), (0.76, 0.31)], 56), hull, tint=lift(0.8, 0.12))
    t.add(ring(0.69, 0.075, 56, 12), 0xffffff, at=(0, RIM - 0.025, 0))                                   # a padded edge to lean on
    t.add(lathe([(0.62, RIM - 0.03), (0.58, 0.16), (0.44, 0.09), (0, 0.08)], 40), deep)                    # the seat inside
    for i in range(12):
        a = TAU * (i + 0.5) / 12; t.add(ball(0.05, 14, 10), lamp if i % 2 else 0xffffff, "glow", at=(math.sin(a) * 0.93, 0.255, math.cos(a) * 0.93))
    # a long nose with a stripe, and the round horn that blows stars
    t.add(ball(1, 32, 20), hull, at=(0, 0.02, -0.92), size=(0.42, 0.2, 0.62), tint=lift(0.75, 0.08)); t.add(ball(1, 32, 12), 0xffffff, at=(0, 0.05, -0.93), size=(0.15, 0.195, 0.61))
    t.add(lathe([(0.1, 0), (0.125, 0.14), (0.2, 0.3), (0.225, 0.33), (0.2, 0.345), (0.12, 0.2), (0, 0.14)], 28), 0xffffff, at=(0, 0.16, -1.12), turn=(-1.02, 0, 0)); t.add(ring(0.21, 0.035, 28, 8), lamp, "glow", at=(0, 0.335, -1.405), turn=(-1.02, 0, 0))
    # two engines: a striped pot, a ring of metal and a warm glow inside
    for s in (-1, 1):
        at = (s * 0.44, -0.26, 0.62); T = (PI / 2 + 0.22, 0, 0)
        t.add(ball(0.2, 24, 16), trim, at=(s * 0.44, -0.2, 0.5), size=(1, 1, 1.35)); t.add(lathe([(0.185, -0.08), (0.2, 0.05), (0.19, 0.16)], 28), hull, at=at, turn=T); t.add(ring(0.195, 0.03, 28, 8), 0xffffff, at=(s * 0.44, -0.275, 0.69), turn=T)
        t.add(lathe([(0.17, 0.14), (0.235, 0.33), (0.225, 0.34), (0.15, 0.16), (0, 0.12)], 28), 0xb9c2dd, "metal", at=at, turn=T); t.add(ball(0.13, 20, 12), 0xfff0b8, "glow", at=(s * 0.44, -0.295, 0.8), size=(1, 1, 0.5))
    # wings that sweep back and up, with a little lamp at each tip
    for s in (-1, 1):
        bm = slab(curve(wing), 0.09); bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 1], offset=0.035, segments=3, profile=0.5, affect="EDGES", clamp_overlap=True)
        if s < 0: bm.transform(Matrix.Diagonal((-1, 1, 1, 1))); bmesh.ops.reverse_faces(bm, faces=bm.faces)
        low = min(v.co.x * s for v in bm.verts); span = max(v.co.x * s for v in bm.verts) - low
        t.add(bm, feather, at=(s * 0.86, -0.02, 0.18), turn=(-0.5, s * 0.22, 0), tint=lambda p, c, s=s: mix((1, 1, 1), c, max(0, min(1, (abs(p.x) - 0.95) / 0.4))))
        tip = max(wing, key=lambda q: q[0] + q[1]); a = Vector((s * tip[0], tip[1], 0)); a = Matrix.Rotation(s * 0.22, 4, "Y") @ Matrix.Rotation(-0.5, 4, "X") @ a; t.add(ball(0.07, 16, 12), lamp, "glow", at=(s * 0.86 + a.x, a.y - 0.02, a.z + 0.18))
    # the badge on its back, turned to the child
    t.add(slab(badge, 0.08), 0xffffff, at=(0, -0.09, 0.985), turn=(0.55, 0, 0), size=1.32, bevel=0.018); t.add(slab(badge, 0.1), lamp, "glow", at=(0, -0.09, 1.0), turn=(0.55, 0, 0), size=0.92, bevel=0.012)
    # a small round windscreen in front
    t.add(lathe([(0.7, 0), (0.71, 0.1), (0.66, 0.24), (0.58, 0.33)], 26, PI * 0.8), 0xcdf6ff, "glass", at=(0, RIM + 0.02, 0), turn=(0, PI * 0.6, 0))
    t.done(0.6, 0.55)
ship("ship_child", 0xff4f9f, 0xb31f74, 0xffffff, 0xffe066, star(0.19, 0.52), [(-0.1, -0.12), (0.4, -0.1), (0.86, 0.2), (1.06, 0.62), (0.62, 0.5), (0.2, 0.3), (-0.1, 0.2)], 0xff7fc4)
ship("ship_mate", 0xffb521, 0xc06a0c, 0x35c9ff, 0x9ff6ff, heart(0.19), [(-0.1, -0.1), (0.36, -0.16), (0.8, -0.02), (1.08, 0.34), (0.96, 0.6), (0.72, 0.34), (0.3, 0.26), (-0.1, 0.18)], 0x35c9ff)

# ---------- the invaders: the squares of the first game, as shiny toy bricks round a soft body ----------
DRAWN = [  # crab, squid, horned one; two drawings each
    (["..X.....X..", "X..X...X..X", "X.XXXXXXX.X", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", "..XX...XX..", ".XX.....XX."], ["..X.....X..", "...X...X...", "..XXXXXXX..", ".XXXXXXXXX.", "XXXXXXXXXXX", "XXXXXXXXXXX", "X.XX...XX.X", "...XX.XX..."]),
    (["....XXX....", "..XXXXXXX..", ".XXXXXXXXX.", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", ".X.XX.XX.X.", "X...X.X...X"], ["....XXX....", "..XXXXXXX..", ".XXXXXXXXX.", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", "..XX.X.XX..", "..X..X..X.."]),
    ([".X.......X.", ".XX.....XX.", "..XXXXXXX..", ".XXXXXXXXX.", ".XXXXXXXXX.", ".XXXXXXXXX.", "..XXXXXXX..", ".XX.XXX.XX."], ["X.........X", ".XX.....XX.", "..XXXXXXX..", ".XXXXXXXXX.", ".XXXXXXXXX.", ".XXXXXXXXX.", "..XXXXXXX..", "..XX...XX.."])]
PIX = 0.132
def bricks(name, rows, fine):
    t = Thing(name); h, w = len(rows), len(rows[0]); on = lambda j, i: 0 <= j < h and 0 <= i < w and rows[j][i] == "X"
    for j in range(h):
        for i in range(w):
            if not on(j, i): continue
            near = sum(on(j + b, i + a) for a in range(-2, 3) for b in range(-2, 3)); deep = PIX * (1.1 + near / 25 * 3.4); edge = sum(on(j + b, i + a) for a, b in ((0, 1), (1, 0), (0, -1), (-1, 0)))
            x, y = (i - (w - 1) / 2) * PIX, ((h - 1) / 2 - j) * PIX; tone = 0xffffff if edge == 1 else 0xe9e9f2 if edge < 4 else 0xf6f6ff  # tips are lightest
            up = lambda p, c, y=y: mix(tuple(v * 0.78 for v in c), c, max(0, min(1, (p.y + 0.5) / 0.85)))
            t.add(box(PIX * 0.985, PIX * 0.985, deep), tone, at=(x, y, 0), bevel=PIX * 0.12 if fine else 0, steps=1, smooth=False, tint=up)
    t.done(0.38, 0.2, front=True, rays=20)
for k, pair in enumerate(DRAWN):
    for f, rows in enumerate(pair): bricks(f"inv{k}{'ab'[f]}", rows, True); bricks(f"far{k}{'ab'[f]}", rows, False)
def face(name, eyes, happy):
    t = Thing(name); z = PIX * 2.0; one = eyes == 1; r = 0.225 if one else 0.158; ink = 0x2a1248
    for s in ((0,) if one else (-1, 1)):
        x, y = s * 0.235, 0.06
        t.add(ball(1, 24, 16), 0xffffff, "eye", at=(x, y, z), size=(r, r * 1.08, r * 0.55))
        if happy: t.add(arc(r * 0.52, r * 0.17), ink, "eye", at=(x, y - r * 0.2, z + r * 0.52))
        else:
            t.add(ball(1, 20, 12), 0xff3f7f if one else 0x5a2fc0, "eye", at=(x - s * 0.02, y - 0.03, z + r * 0.3), size=(r * 0.66, r * 0.7, r * 0.3)); t.add(ball(1, 18, 12), ink, "eye", at=(x - s * 0.02, y - 0.035, z + r * 0.42), size=(r * 0.44, r * 0.5, r * 0.24)); t.add(ball(r * 0.17, 10, 8), 0xffffff, "eye", at=(x - s * 0.02 + 0.035, y + 0.025, z + r * 0.64))
        for k in ((-1, 1) if one else (s,)):
            if happy: t.add(ball(1, 14, 10), 0xff7fa8, "eye", at=(k * 0.3 if one else x + s * 0.14, y - 0.17, z), size=(0.075, 0.045, 0.03))
            else: t.add(box(r * 1.25 if one else r * 2.2, r * 0.46, 0.085), ink, "eye", at=(k * r * 0.52 if one else x, y + r * 0.92, z + r * 0.46), turn=(0, 0, k * 0.36), bevel=0.022)
    if happy:
        half = [(0.1 * math.cos(-PI * i / 14), 0.1 * math.sin(-PI * i / 14)) for i in range(15)]; t.add(slab(half, 0.05), 0x8f1f5a, "eye", at=(0, -0.115, z + 0.0), bevel=0.01); t.add(ball(1, 14, 10), 0xff8fb0, "eye", at=(0, -0.185, z + 0.02), size=(0.045, 0.022, 0.02))
    else:
        t.add(arc(0.075, 0.022), ink, "eye", at=(0, -0.235, z + 0.02))
    o = t.done(0.25, 0.1, rays=12)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.3], context="FACES"); bm.to_mesh(o.data); bm.free()
for k in range(3): face(f"sad{k}", DRAWN and (1 if k == 2 else 2), False); face(f"glad{k}", 1 if k == 2 else 2, True)

# ---------- the boss: its brick, the frame of its eye, brows, horns, claws and the crown ----------
Thing("brick").add(box(0.97, 0.97, 2), 0xffffff, bevel=0.13, steps=2, smooth=False, tint=lambda p, c: mix(tuple(v * 0.45 for v in c), c, max(0, min(1, (p.z + 0.3) / 1.2)))).done(0, front=True)
t = Thing("boss_eye"); t.add(ring(1.16, 0.2, 64, 14), 0xffc02e, "metal", turn=(PI / 2, 0, 0)); t.add(ring(1.39, 0.09, 64, 10), 0x4a2290, "gloss", at=(0, 0, -0.06), turn=(PI / 2, 0, 0))
for i in range(12): a = TAU * i / 12; t.add(ball(0.085, 14, 10), 0xfff4c0 if i % 3 else 0xff5fae, "glow" if i % 3 == 0 else "metal", at=(math.cos(a) * 1.16, math.sin(a) * 1.16, 0.18))
t.done(0.6, 0.4)
Thing("boss_brow").add(slab(curve([(-0.86, -0.12), (0.1, -0.2), (0.86, -0.16), (0.95, 0.08), (0.2, 0.26), (-0.8, 0.2)], 6), 0.6), 0x2c1270, "matte", bevel=0.08, steps=3).done(0.3, 0.3)
t = Thing("boss_horn")
for i in range(6): k = i / 6; r = 0.36 * (1 - k * 0.8); t.add(lathe([(0, -0.17), (r * 0.86, -0.17), (r, -0.1), (r * 0.93, 0.1), (r * 0.76, 0.17), (0, 0.17)], 24), 0xffe9c4 if i % 2 else 0xffb95a, at=(0.62 * k * k, i * 0.3, 0), turn=(0, 0, -k * 0.75))
t.add(ball(0.085, 16, 10), 0xfff4e0, at=(0.62, 1.66, 0)); t.done(0.6, 0.4)
t = Thing("boss_claw"); t.add(ball(0.42, 28, 18), 0x6a35d8, at=(0, 0, 0)); t.add(ring(0.4, 0.07, 32, 8), 0xffc02e, "metal", at=(0, -0.12, 0), turn=(0.1, 0, 0))
for s in (-1, 1): t.add(slab(curve([(s * 0.06, -0.12), (s * 0.5, -0.2), (s * 0.74, -0.72), (s * 0.46, -1.2), (s * 0.1, -1.34), (s * 0.3, -0.92), (s * 0.24, -0.6)][::s], 7), 0.42), 0x8a4bf0, bevel=0.09, steps=3, tint=lambda p, c: mix(c, (1, 0.3, 0.62), max(0, min(1, (-p.y - 0.6) / 0.7))))
t.done(0.6, 0.4)
def crown():
    t = Thing("crown"); t.add(lathe([(0.39, -0.1), (0.43, -0.1), (0.45, -0.06), (0.44, 0.02), (0.46, 0.1), (0.42, 0.1), (0.39, 0.0), (0.39, -0.1)], 48), 0xffc62e, "metal"); t.add(ring(0.445, 0.03, 48, 8), 0xffe27a, "metal", at=(0, -0.08, 0)); t.add(lathe([(0, 0.02), (0.38, 0.05), (0.4, -0.02)], 32), 0xd22a78, "matte")
    for i in range(6):
        a = TAU * i / 6; c, s = math.sin(a), math.cos(a); gem = (0xff4f9a, 0x35d8ff, 0x7dff8a)[i % 3]
        t.add(slab(curve([(-0.17, 0), (0.17, 0), (0.1, 0.2), (0, 0.42), (-0.1, 0.2)], 5), 0.05), 0xffc62e, "metal", at=(c * 0.435, 0.07, s * 0.435), turn=(0.12, a, 0), bevel=0.012); t.add(ball(0.07, 18, 12), gem, "glow", at=(c * 0.485, 0.51, s * 0.485)); t.add(ball(1, 16, 10), gem, "glow", at=(c * 0.475, 0.16, s * 0.475), size=0.05)
    t.done(0.55, 0.25)
crown()

# ---------- the golden saucer, with somebody in it ----------
t = Thing("saucer"); t.add(lathe([(0, -0.3), (0.3, -0.3), (0.42, -0.24), (0.95, -0.08), (1.22, 0.02)], 56), 0xe08a10, "metal"); t.add(lathe([(1.22, 0.02), (1.27, 0.06), (1.22, 0.11)], 56), 0xffffff); t.add(lathe([(1.22, 0.11), (0.9, 0.21), (0.6, 0.3), (0.54, 0.34)], 56), 0xffc62e, "metal"); t.add(ring(0.55, 0.05, 40, 8), 0xffffff, at=(0, 0.33, 0)); t.add(lathe([(0.3, -0.36), (0.36, -0.34), (0.32, -0.28)], 32), 0x7dff8a, "glow")
for i in range(12): a = TAU * i / 12; t.add(ball(0.085, 16, 10), (0xff5fae, 0x35d8ff, 0x7dff8a, 0xa57bff)[i % 4], "glow", at=(math.sin(a) * 0.98, 0.2, math.cos(a) * 0.98))
t.add(ball(1, 24, 16), 0x8dff9a, at=(0, 0.5, 0), size=(0.26, 0.3, 0.24))
for s in (-1, 1): t.add(ball(1, 16, 12), 0x20123c, "eye", at=(s * 0.1, 0.54, 0.2), size=(0.055, 0.085, 0.04)); t.add(lathe([(0.018, 0), (0.014, 0.22)], 8), 0x8dff9a, at=(s * 0.09, 0.76, 0), turn=(0, 0, -s * 0.4)); t.add(ball(0.05, 12, 8), 0xffe066, "glow", at=(s * 0.18, 0.98, 0))
t.done(0.6, 0.4); Thing("saucer_dome").add(lathe([(0.52, 0.34), (0.55, 0.5), (0.52, 0.72), (0.42, 0.95), (0.26, 1.08), (0, 1.13)], 40), 0xaef4ff, "glass").done(0)

# ---------- the ball of gloom, and the parasol that stops it ----------
t = Thing("gloom"); lumps = [(0, 0, 0, 1.0)] + [(*(Vector((math.cos(i * 2.4) * math.sqrt(1 - z * z), z, math.sin(i * 2.4) * math.sqrt(1 - z * z))) * 0.72), 0.48 + 0.14 * math.sin(i * 1.9)) for i, z in ((i, 1 - (i + 0.5) / 11) for i in range(22))]
bm = bmesh.new()
for x, y, z, r in lumps: b = ball(r, 20, 14); b.transform(Matrix.Translation((x, y, z))); me = bpy.data.meshes.new("l"); b.to_mesh(me); b.free(); bm.from_mesh(me); bpy.data.meshes.remove(me)
me = bpy.data.meshes.new("gloomball"); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new("gloomball", me); bpy.context.collection.objects.link(o); m = o.modifiers.new("r", "REMESH"); m.mode = "VOXEL"; m.voxel_size = 0.085; m = o.modifiers.new("s", "SMOOTH"); m.factor = 0.6; m.iterations = 5; dg = bpy.context.evaluated_depsgraph_get(); bm = bmesh.new(); bm.from_object(o, dg); bpy.data.objects.remove(o)
t.add(bm, 0x46248c, "matte", tint=lambda p, c: mix(tuple(v * 0.45 for v in c), mix(c, (0.62, 0.3, 0.95), 0.35), max(0, min(1, (p.y + 1) / 2))))
for s in (-1, 1):
    t.add(ball(1, 24, 16), 0xffffff, "eye", at=(s * 0.4, 0.12, 1.12), size=(0.25, 0.29, 0.14)); t.add(ball(1, 18, 12), 0x22103c, "eye", at=(s * 0.36, 0.06, 1.24), size=(0.12, 0.15, 0.06)); t.add(ball(0.04, 10, 8), 0xffffff, "eye", at=(s * 0.36 + 0.05, 0.13, 1.3)); t.add(box(0.62, 0.15, 0.16), 0x22103c, "eye", at=(s * 0.4, 0.44, 1.2), turn=(0, 0, s * 0.42), bevel=0.05)
t.add(arc(0.2, 0.055), 0x22103c, "eye", at=(0, -0.5, 1.2)); t.done(0.6, 0.5)
RAINBOW = [0xff5f8f, 0xff9f43, 0xffe14d, 0x6fe37a, 0x4fd2ff, 0x9a7bff, 0xff8fe0, 0xffffff]
t = Thing("parasol"); n = 8
for i in range(n):  # eight sails, each a little hollow between its ribs, with a round hem
    bm = bmesh.new(); grid = []; U, W = 9, 10
    for a in range(U + 1):
        row = []
        for b in range(W + 1):
            u, v = a / U, b / W; ang = TAU * (i + u) / n; sag = math.sin(u * PI); r = 1.75 * math.sin(v * 1.28) / math.sin(1.28) * (1 - 0.045 * sag * v); h = 0.92 * math.cos(v * 1.42) - 0.05 * sag * v + (0.1 * sag if b == W else 0); row.append(bm.verts.new((math.sin(ang) * r, h, math.cos(ang) * r)))
        grid.append(row)
    for a in range(U):
        for b in range(W): bm.faces.new((grid[a][b], grid[a][b + 1], grid[a + 1][b + 1], grid[a + 1][b]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    t.add(bm, RAINBOW[i], "sail"); ang = TAU * i / n
    t.add(ball(0.06, 12, 8), 0xffffff, "gloss", at=(math.sin(ang) * 1.76, 0.14, math.cos(ang) * 1.76))
t.add(slab(star(0.24, 0.5), 0.12), 0xffd23d, "metal", at=(0, 1.14, 0), bevel=0.03); t.add(lathe([(0.035, -0.75), (0.035, 0.95)], 12), 0xffffff); t.done(0.35, 0.3)

# ---------- the town: cottages, a clock tower and a fountain ----------
def shingles(t, w, d, h, color, y):
    """A roof of rounded tiles in overlapping rows, on both sides."""
    slope = math.atan2(h, d / 2); long = math.hypot(h, d / 2); rows = 5
    for s in (-1, 1):
        for r in range(rows):
            k = (r + 0.5) / rows; n = 7
            for i in range(n):
                shade = 0.86 + 0.14 * ((i * 7 + r * 5) % 3) / 2; t.add(box(w / n * 0.97, 0.075, long / rows * 1.3), color, "matte", at=((i + 0.5 - n / 2) * w / n, y + h * (1 - k) + 0.03, s * d / 2 * k), turn=(s * slope + s * 0.07, 0, 0), bevel=0.025, steps=1, tint=lambda p, c, q=shade: tuple(v * q for v in c))
def cottage(name, wall, roof, door):
    t = Thing(name); w, d, h = 1.5, 1.25, 0.95
    t.add(box(w + 0.12, 0.16, d + 0.12), 0xb9a9c6, "matte", at=(0, 0.04, 0), bevel=0.04, smooth=False); t.add(box(w, h, d), wall, "matte", at=(0, 0.1 + h / 2, 0), bevel=0.05)
    gable = slab([(-d / 2, 0), (d / 2, 0), (0, 0.72)], w * 0.98); t.add(gable, wall, "matte", at=(0, 0.1 + h - 0.02, 0), turn=(0, PI / 2, 0), smooth=False); shingles(t, w + 0.3, d + 0.34, 0.86, roof, 0.1 + h - 0.12)
    for x in (-0.72, 0.72): t.add(box(0.1, h, 0.1), 0x8a5a3c, "matte", at=(x, 0.1 + h / 2, d / 2 + 0.01), bevel=0.02)
    arch = [(-0.17, 0), (0.17, 0), (0.17, 0.36)] + [(0.17 * math.cos(PI * i / 10), 0.36 + 0.17 * math.sin(PI * i / 10)) for i in range(1, 10)] + [(-0.17, 0.36)]
    t.add(slab(arch, 0.08), 0xffffff, "matte", at=(-0.3, 0.12, d / 2 + 0.02), size=(1.28, 1.14, 1)); t.add(slab(arch, 0.12), door, "matte", at=(-0.3, 0.12, d / 2 + 0.03)); t.add(ball(0.03, 10, 8), 0xffd23d, "matte", at=(-0.2, 0.36, d / 2 + 0.11)); t.add(box(0.5, 0.07, 0.2), 0xcfc3dc, "matte", at=(-0.3, 0.09, d / 2 + 0.14), bevel=0.02)
    for x, y, r, z, ry in ((0.34, 0.62, 0.17, d / 2, 0), (0, 1.32, 0.12, None, 0)):
        if z is None: continue
        t.add(ball(1, 24, 12), 0xffffff, "matte", at=(x, y, z), size=(r * 1.24, r * 1.24, 0.06)); t.add(ball(1, 24, 12), 0xffd66b, "glow", at=(x, y, z + 0.035), size=(r, r, 0.05)); t.add(box(0.03, r * 2, 0.03), 0xffffff, "matte", at=(x, y, z + 0.08)); t.add(box(r * 2, 0.03, 0.03), 0xffffff, "matte", at=(x, y, z + 0.08))
        t.add(box(0.44, 0.1, 0.13), 0x8a5a3c, "matte", at=(x, y - r - 0.09, z + 0.07), bevel=0.02)
        for i in range(5): t.add(ball(0.055, 10, 8), (0xff7fb0, 0xffd84f, 0xb592ff)[i % 3], "matte", at=(x - 0.17 + i * 0.085, y - r - 0.01, z + 0.09))
    for s in (-1, 1): t.add(box(0.05, 0.34, 0.34), 0xffd66b, "glow", at=(s * (w / 2 + 0.005), 0.62, 0), bevel=0.02); t.add(box(0.08, 0.05, 0.42), 0xffffff, "matte", at=(s * (w / 2 + 0.02), 0.42, 0))
    t.add(box(0.24, 0.62, 0.24), 0xc9788a, "matte", at=(0.42, 0.1 + h + 0.62, -0.16), bevel=0.03); t.add(box(0.32, 0.09, 0.32), 0xffffff, "matte", at=(0.42, 0.1 + h + 0.95, -0.16), bevel=0.03); t.done(0.6, 0.45, rays=20)
cottage("house0", 0xfff0d8, 0xff6f91, 0x3fb7c9); cottage("house1", 0xe6f4ff, 0x4a8fe8, 0xff9f43); cottage("house2", 0xffe3ef, 0x8a62d8, 0x5fc46a)
t = Thing("tower"); t.add(lathe([(0.75, 0), (0.75, 0.16), (0.6, 0.18), (0.52, 1.9), (0.56, 1.96)], 8), 0xfff0d8, "matte", smooth=False); t.add(box(1.02, 0.84, 1.02), 0xfff7ea, "matte", at=(0, 2.36, 0), bevel=0.06)
for a in (0, PI / 2, -PI / 2): c, s = math.sin(a), math.cos(a); t.add(ball(1, 32, 12), 0xffc62e, "matte", at=(c * 0.5, 2.38, s * 0.5), turn=(0, a, 0), size=(0.36, 0.36, 0.08)); t.add(ball(1, 32, 12), 0xfff6cf, "glow", at=(c * 0.53, 2.38, s * 0.53), turn=(0, a, 0), size=(0.3, 0.3, 0.07)); t.add(box(0.035, 0.22, 0.03), 0x3a2560, "matte", at=(c * 0.61, 2.47, s * 0.61), turn=(0, a, 0)); t.add(box(0.16, 0.035, 0.03), 0x3a2560, "matte", at=(c * 0.61 + (0.07 if a == 0 else 0), 2.38, s * 0.61), turn=(0, a, 0))
t.add(lathe([(0.86, 2.74), (0.88, 2.8), (0.5, 3.2), (0.2, 3.75), (0, 4.0)], 8), 0x35b7c9, "matte", smooth=False); t.add(slab(star(0.2, 0.5), 0.09), 0xffd23d, "glow", at=(0, 4.1, 0), bevel=0.02); t.add(slab([(-0.19, 0), (0.19, 0), (0.19, 0.5), (0.1, 0.62), (0, 0.67), (-0.1, 0.62), (-0.19, 0.5)], 0.1), 0xff7f5f, "matte", at=(0, 0.16, 0.58)); t.add(ball(1, 20, 10), 0xffd66b, "glow", at=(0, 1.25, 0.53), size=(0.13, 0.18, 0.05)); t.done(0.6, 0.45, rays=20)
t = Thing("fountain"); t.add(lathe([(0.95, 0), (0.95, 0.24), (0.86, 0.28), (0.8, 0.24), (0.78, 0.12)], 32), 0xe9e2f4, "matte"); t.add(lathe([(0.8, 0.17), (0, 0.2)], 32), 0x5fd6ff, "glow"); t.add(lathe([(0.12, 0.1), (0.08, 0.6), (0.36, 0.76), (0.36, 0.8), (0, 0.74)], 28), 0xe9e2f4, "matte"); t.add(ball(1, 24, 14), 0x9ff0ff, "glow", at=(0, 0.8, 0), size=(0.3, 0.2, 0.3)); t.done(0.6, 0.4)

# ---------- out ----------
turn = Matrix.Rotation(PI / 2, 4, "X"); tris = 0
for o in list(bpy.context.scene.objects):
    if "made" not in o: bpy.data.objects.remove(o); continue
    del o["made"]; o.data.transform(turn); o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles); o.data.color_attributes.active_color = o.data.color_attributes["Col"]; o.data.color_attributes.render_color_index = 0
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=False, export_animations=False)
print(f" 🎮 [space-invaders-3d] [cast] [built] models={len(bpy.context.scene.objects)} triangles={tris}")
