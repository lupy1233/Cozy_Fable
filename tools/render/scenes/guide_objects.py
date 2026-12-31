"""Obiectele ghidului de schita: foaia, creionul, ruleta, telefonul. Toate fara marca; ce scrie pe ele sunt doar liniute si cifre."""
import math

import bpy
import numpy as np
from mathutils import Matrix

from kit import materials as M
from kit.core import box, collection, grid_mesh, put, room, soup, srgb
from kit.props import plank, rounded

from . import guide_plan as plan

TAU = 2 * math.pi


def target():
    return collection('Decor')


def picture(path, name, glow=0.0, rough=0.9):
    """material cu o imagine intinsa pe piesa (atributul `foaie` = locul in imagine, 0..1); glow > 0 = ecran luminat"""
    image = bpy.data.images.load(path, check_existing=True)
    t = M.Tree(name)
    node = t.nodes.new('ShaderNodeTexImage')
    node.image, node.extension, node.interpolation = image, 'EXTEND', 'Cubic'
    t.links.new(t.attribute('foaie'), node.inputs[0])
    color = node.outputs[0]
    if glow:
        return t.surface(Base_Color=(0.004, 0.004, 0.004, 1), Emission_Color=color, Emission_Strength=glow, Roughness=rough, Specular_IOR_Level=0.35)
    fibre = t.noise(t.object_coords(), scale=2600, detail=2)
    return t.surface(Base_Color=color, Roughness=rough, Specular_IOR_Level=0.18, Normal=t.bump(fibre, 0.00003, 0.4))


# ------------------------------------------------------------------ foaia
class Sheet:
    """foaia de pe masa: mijlocul peretilor din plan sta la `at`, rotita cu `yaw` grade; colturile se ridica putin, ca la hartia adevarata"""
    THICK = 0.00022
    CURL = {(1, 1): (0.0050, 0.085), (0, 0): (0.0022, 0.060), (1, 0): (0.0030, 0.070), (0, 1): (0.0014, 0.050)}       # coltul (x, y) -> cat se ridica, pe ce lungime

    def __init__(self, texture, at=(0.0, 0.0), yaw=0.0):
        x0, y0, w, h = plan.SHEET
        self.place = Matrix.Translation(room(at[0], 0, at[1])) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
        self.yaw = yaw
        u, v = np.meshgrid(np.linspace(0, 1, 161), np.linspace(0, 1, 131), indexing='ij')
        px, py = x0 + u * w, y0 + v * h
        x, z = self.metres(px, py)
        grid = np.stack([x, -z, self.lift(px, py) + self.THICK], axis=-1)
        thing = put('Foaie', grid_mesh('Foaie', grid[:, ::-1], attributes={'foaie': ('FLOAT_VECTOR', np.stack([u, 1 - v, 0 * u], axis=-1)[:, ::-1])}), target(), [picture(texture, 'Hartie cu patratele')], self.place)
        solid = thing.modifiers.new('grosime', 'SOLIDIFY')
        solid.thickness, solid.offset = self.THICK * 0.9, -1
        self.skin = thing.data.materials[0]

    def show(self, texture):
        """alt desen pe aceeasi foaie"""
        next(n for n in self.skin.node_tree.nodes if n.type == 'TEX_IMAGE').image = bpy.data.images.load(texture, check_existing=True)

    @staticmethod
    def metres(px, py):
        """din unitatile planului in metri, fata de mijlocul peretilor"""
        left, top, right, bottom = plan.WALLS
        return (px - (left + right) / 2) * plan.UNIT, (py - (top + bottom) / 2) * plan.UNIT

    @classmethod
    def lift(cls, px, py):
        """cat se ridica hartia de pe masa, in metri"""
        x0, y0, w, h = plan.SHEET
        out = 0.00025 * (np.sin(px / 97 + 1.3) * np.sin(py / 71 + 0.4) + 1)
        for (cx, cy), (rise, reach) in cls.CURL.items():
            dx, dy = np.abs(px - (x0 + cx * w)) * plan.UNIT, np.abs(py - (y0 + cy * h)) * plan.UNIT
            q = np.clip(1 - (dx * 0.62 + dy * 0.78) / reach, 0, 1)
            out = out + rise * q * q
        return out

    def point(self, px, py, up=0.0):
        """un punct din plan, pe foaia de pe masa (sistemul camerei, metri)"""
        x, z = self.metres(px, py)
        p = self.place @ room(x, float(self.lift(px, py)) + self.THICK + up, z)
        return p.x, p.z, -p.y


# ------------------------------------------------------------------ creionul
def _rod(name, stations, around, material, place, attributes=None):
    """corp tras in lungul lui x: stations = [x], around(x, unghiuri) = razele; capetele se inchid"""
    a = np.linspace(0, TAU, 96, endpoint=False)
    rows = [np.stack([np.full(96, x), np.cos(a) * r, np.sin(a) * r], axis=-1) for x, r in ((x, around(x, a)) for x in stations)]
    first, last = rows[0].copy(), rows[-1].copy()
    first[:, 1:], last[:, 1:] = 0, 0
    grid = np.stack([first, *rows, last], axis=1)
    values = None
    if attributes:
        spots = [stations[0], *stations, stations[-1]]
        values = {key: ('FLOAT_VECTOR', np.stack([np.stack([f(x, a)] * 3, axis=-1) for x in spots], axis=1)) for key, f in attributes.items()}
    return put(name, grid_mesh(name, grid, closed_u=True, attributes=values), target(), [material], place)


def _pencil_skin(paint):
    """un singur material: vopsea unde e prisma, lemn unde a trecut ascutitoarea, mina la varf"""
    t = M.Tree('Creion ' + paint)
    at = t.object_coords()
    along = t.new('ShaderNodeSeparateXYZ', [t.attribute('varf')])
    bare = t.smooth(t.new('ShaderNodeSeparateXYZ', [t.attribute('ascutit')]), -0.00003, 0.00003)
    streak = t.noise(t.scaled(at, 60, 2600, 2600), detail=2)
    ragged = t.math('ADD', along, t.math('MULTIPLY', t.math('SUBTRACT', t.noise(at, scale=900, detail=1), 0.5), 0.0016))
    lead = t.math('SUBTRACT', 1.0, t.smooth(ragged, 0.0056, 0.0060))
    wood = t.mix(t.smooth(streak, 0.35, 0.65), srgb('#e2bd8c'), srgb('#cd9f69'))
    color = t.mix(lead, t.mix(bare, srgb(paint), wood), srgb('#2f2c2b'))
    rough = t.mix(lead, t.mix(bare, (0.30,) * 3, (0.72,) * 3), (0.42,) * 3)
    return t.surface(Base_Color=color, Roughness=t.new('ShaderNodeSeparateColor', [rough]), Specular_IOR_Level=0.45)


def pencil(tip, heading, rise=0.0, paint='#4a2d1c', length=0.138):
    """creion hexagonal ascutit; `tip` = varful minei (sistemul camerei), heading = incotro se intinde corpul (0 = dreapta, 90 = spre fundal), rise = cat e ridicat"""
    flat, round_ = 0.0035, 0.0009                                     # jumatatea distantei dintre fete, rotunjirea muchiilor
    slope, blunt = 0.186, 0.00028

    def prism(x, a):
        near = (a + math.pi / 6) % (math.pi / 3) - math.pi / 6            # fetele hexagonului, cu muchiile tesite
        return np.minimum(flat / np.cos(near), flat / math.cos(math.pi / 6) - round_ * 0.35)

    def cone(x, a):
        return np.full_like(a, blunt + x * slope)
    place = Matrix.Translation(room(*tip)) @ Matrix.Rotation(math.radians(heading), 4, 'Z') @ Matrix.Rotation(math.radians(-rise), 4, 'Y')
    end = length - 0.012
    xs = [0.0, 0.00012, *np.linspace(0.0005, 0.0160, 24), *np.linspace(0.0163, 0.0215, 60), *np.linspace(0.023, end, 10)]
    out = [_rod('Creion', xs, lambda x, a: np.minimum(prism(x, a), cone(x, a)) * (0.55 if x == 0 else 1), _pencil_skin(paint), place,
                {'varf': lambda x, a: np.full_like(a, x), 'ascutit': lambda x, a: prism(x, a) - cone(x, a)})]
    r = flat * 1.10
    rings = [(end - 0.0004, r * 0.97), (end, r * 1.03), (end + 0.0012, r * 1.03), (end + 0.0016, r * 0.99), (end + 0.0048, r * 0.99), (end + 0.0052, r * 1.03), (end + 0.0064, r * 1.03), (end + 0.0068, r * 0.98)]
    out.append(_rod('Inel creion', [x for x, _ in rings], lambda x, a, table=dict(rings): np.full_like(a, table[x]), M.metal('alama'), place))
    cap = [(end + 0.0066, r * 0.93), (length - 0.0016, r * 0.93), (length - 0.0004, r * 0.80), (length, r * 0.55)]
    out.append(_rod('Capat creion', [x for x, _ in cap], lambda x, a, table=dict(cap): np.full_like(a, table[x]), M.paint('capat creion ' + paint, paint, 0.32, 0.5), place))
    return out


def lying_pencil(sheet, tip, heading, **more):
    """creion culcat: `tip` in unitatile planului; corpul se sprijina pe o fata a lui"""
    x, y, z = sheet.point(*tip)
    return pencil((x, y + 0.0036, z), heading, 0.0, **more)


# ------------------------------------------------------------------ telefonul
def _card(name, points, up, material, place):
    """o foita plana cu contur rotunjit; atributul `foaie` o acopera de la un colt la altul"""
    ring = np.asarray(points, dtype=np.float64)
    low, high = ring.min(axis=0), ring.max(axis=0)
    centre, after = (low + high) / 2, np.roll(ring, -1, axis=0)
    flat = np.stack([np.repeat(centre[None], len(ring), axis=0), ring, after], axis=1).reshape(-1, 2)
    verts = np.concatenate([flat, np.full((len(flat), 1), up)], axis=1)
    return put(name, soup(name, verts, np.tile([0.0, 0.0, 1.0], (len(verts), 1)), attributes={'foaie': ('FLOAT_VECTOR', np.concatenate([(flat - low) / (high - low), 0 * flat[:, :1]], axis=1))}), target(), [material], place)


PHONE = (0.152, 0.0745, 0.0082)                   # lungime, latime, grosime
SCREEN = (PHONE[0] - 0.0062, PHONE[1] - 0.0062)


def phone(centre, yaw, image, glow=1.0):
    """telefon simplu, culcat, cu ecranul in sus: rama subtire inchisa, sticla, ecran luminat; `centre` = mijlocul spatelui lui (sistemul camerei)"""
    w, h, t = PHONE
    place = Matrix.Translation(room(*centre)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    middle = lambda points, tall: [(x, y - tall / 2) for x, y in points]  # noqa: E731
    out = [plank('Rama telefon', middle(rounded(w, h, 0.0115, steps=14), h), [], t, M.metal('negru', 0.32), 0.0022)]
    g = 0.0013
    out.append(plank('Sticla telefon', middle(rounded(w - 2 * g, h - 2 * g, 0.0103, steps=14), h - 2 * g), [], 0.0007, M.black_glass('sticla telefon', '#0c0b0b', 0.10), 0.00025))
    out[0].matrix_world, out[1].matrix_world = place @ Matrix.Translation((0, 0, t / 2)), place @ Matrix.Translation((0, 0, t + 0.00015))
    sw, sh = SCREEN
    out.append(_card('Ecran telefon', middle(rounded(sw, sh, 0.0082, steps=14), sh), t + 0.00056, picture(image, 'Ecran telefon', glow, 0.14), place))
    for x0, x1 in ((0.018, 0.030), (0.034, 0.046)):          # butoanele de volum, pe latura din spate
        button = box('Buton telefon', (x0, 0, 0), (x1, 0.0022, 0.0009), target(), M.metal('negru', 0.34), 0.0004)
        button.matrix_world = place @ Matrix.Translation((0, h / 2 - 0.0002, t / 2 - 0.0011)) @ button.matrix_world
        out.append(button)
    return out


VIEW = (2180, round(2180 * SCREEN[1] / SCREEN[0]))          # ecranul in pixeli
SHOT = (0.040, 0.040 + 3 / 2 * VIEW[1] / VIEW[0])          # intre ce margini ale ecranului (stanga, dreapta) sta poza 3:2; langa ea, butonul


def viewfinder(photo):
    """ecranul aparatului foto: poza, patru colturi albe la marginile ei, butonul rotund in dreapta; fara cuvinte si fara simboluri"""
    height, width = photo.shape[:2]
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    left, right = SHOT[0] * width, SHOT[1] * width
    out = np.where(((x < left) | (x > right))[..., None], np.array([0.105, 0.090, 0.078], dtype=np.float32), photo)
    arm, half, inset = 0.150 * height, 0.0105 * height, 0.034 * height
    mark = np.zeros((height, width), dtype=np.float32)
    for cx, sx in ((left + inset, 1), (right - inset, -1)):
        for cy, sy in ((inset, 1), (height - inset, -1)):
            for ax, ay in ((arm * sx, 0), (0, arm * sy)):
                t = np.clip(((x - cx) * ax + (y - cy) * ay) / (ax * ax + ay * ay), 0, 1)
                mark = np.maximum(mark, np.clip(half + 0.5 - np.hypot(x - cx - ax * t, y - cy - ay * t), 0, 1))
    r, d = 0.125 * height, np.hypot(x - (right + width) / 2 + 0.012 * width, y - height / 2)           # butonul: disc alb intr-un inel
    mark = np.maximum(mark, np.clip(r + 0.5 - d, 0, 1) - np.clip(r * 0.86 + 0.5 - d, 0, 1) + np.clip(r * 0.74 + 0.5 - d, 0, 1))
    return out * (1 - mark[..., None]) + np.array([1.0, 0.965, 0.905], dtype=np.float32) * mark[..., None]


# ------------------------------------------------------------------ ruleta
BLADE = 0.028                                    # latimea benzii


def _dish(across):
    """banda ruletei e putin adancita la mijloc; across = -1..1"""
    return 0.0026 * across ** 2


def blade(path, reading, place, yellow='#e9bd55'):
    """banda gradata de-a lungul unui traseu (s, inaltime): liniute si cifre puse pe ea, nu desenate intr-o imagine.
    reading(s) = cati milimetri sunt pana la carlig"""
    s, up = np.asarray(path, dtype=np.float64).T
    q = np.linspace(-1, 1, 13)
    level = lambda along: np.interp(along, s, up)  # noqa: E731
    skin = M.paint('banda ruleta', yellow, 0.42, 0.45)
    grid = np.stack([np.repeat(s[:, None], 13, axis=1), np.repeat(q[None] * BLADE / 2, len(s), axis=0), level(s)[:, None] + _dish(q)[None]], axis=-1)
    strip = put('Banda ruleta', grid_mesh('Banda ruleta', grid), target(), [skin], place)
    strip.modifiers.new('grosime', 'SOLIDIFY').thickness = 0.00022
    out, ink = [strip], M.paint('cerneala ruleta', '#2b221b', 0.6)
    start, end = float(s[0]), float(s[-1])
    verts = []

    def quad(a, b, y0, y1):
        steps = np.linspace(y0, y1, 4)
        for c, d in zip(steps[:-1], steps[1:]):
            p = [(x, y, level(x) + _dish(y / (BLADE / 2)) + 0.00016) for x, y in ((a, c), (b, c), (b, d), (a, d))]
            verts.extend([p[0], p[1], p[2], p[0], p[2], p[3]])
    first, last = sorted((reading(start), reading(end)))
    along = lambda mm: start + (mm - reading(start)) / (reading(end) - reading(start)) * (end - start)  # noqa: E731
    for mm in range(math.ceil(first), math.floor(last) + 1):
        tall, thick = (0.0105, 0.00062) if mm % 10 == 0 else (0.0072, 0.00042) if mm % 5 == 0 else (0.0046, 0.00026)
        x = along(mm)
        for side in (-1, 1):
            y0, y1 = side * (BLADE / 2 - 0.0002), side * (BLADE / 2 - tall * (1.0 if side < 0 else 0.55))
            quad(x - thick / 2, x + thick / 2, min(y0, y1), max(y0, y1))
    out.append(put('Liniute ruleta', soup('Liniute ruleta', verts), target(), [ink], place))
    return out, along, level


def digits(text, height, material, bend, place):
    """cifre cu font neutru (cel din Blender), ca plasa asezata pe o suprafata: bend(x, y) = inaltimea ei"""
    curve = bpy.data.curves.new('Cifre', 'FONT')
    curve.body, curve.size, curve.align_x, curve.align_y, curve.resolution_u = text, height / 0.70, 'CENTER', 'CENTER', 3
    temp = bpy.data.objects.new('Cifre', curve)
    bpy.context.scene.collection.objects.link(temp)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(temp)
    bpy.data.curves.remove(curve)
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    co[:, 2] = bend(co[:, 0], co[:, 1])
    mesh.vertices.foreach_set('co', co.ravel())
    mesh.update()
    mesh.materials.clear()
    return put('Cifre', mesh, target(), [material], place)


def _outline(corners):
    """contur inchis din colturi rotunjite: corners = [(x, y, raza)], in sens trigonometric"""
    out, n = [], len(corners)
    for i, (x, y, r) in enumerate(corners):
        p, a, b = np.array([x, y]), np.array(corners[i - 1][:2]), np.array(corners[(i + 1) % n][:2])
        u, v = (a - p) / np.linalg.norm(a - p), (b - p) / np.linalg.norm(b - p)
        half = math.acos(float(np.clip(u @ v, -1, 1))) / 2
        centre = p + (u + v) / np.linalg.norm(u + v) * r / math.sin(half)
        start, turn = math.atan2(*(p + u * r / math.tan(half) - centre)[::-1]), math.pi - 2 * half
        out += [tuple(centre + r * np.array([math.cos(start + turn * k / 12), math.sin(start + turn * k / 12)])) for k in range(13)]
    return out


def tape(mouth, yaw, pulled, reading=lambda s, pulled: (pulled - s) * 1000, shell='#4a2f20', band='#2a211b', label='#e9dfcc'):
    """ruleta de buzunar, in picioare, cu banda trasa: `mouth` = gura ei pe podea (sistemul camerei), yaw = incotro iese banda (0 = dreapta), pulled = cat e trasa (m)"""
    place = Matrix.Translation(room(*mouth)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    stand = lambda side: place @ Matrix.Translation((0, side, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')  # noqa: E731
    long, tall, wide = 0.084, 0.080, 0.046
    out = []

    def slab(name, grow, side, thick, material, soft):
        """o felie din carcasa: acelasi profil, putin mai mare sau mai mic"""
        g = grow
        ring = _outline([(-long - g, 0.0, 0.010), (0.0 + g, 0.0, 0.006), (0.0 + g, tall * 0.60, 0.020), (-long * 0.36, tall + g, 0.024), (-long - g, tall + g, 0.030)])
        thing = plank(name, ring, [], thick, material, soft)
        thing.matrix_world = stand(side)
        out.append(thing)
    body = M.lacquer('carcasa ruleta', shell, 0.42)
    slab('Carcasa ruleta', 0.0, 0.0, wide, body, 0.0050)
    slab('Cauciuc ruleta', 0.0013, 0.0, wide * 0.42, M.paint('cauciuc ruleta', band, 0.75, 0.3), 0.0016)
    # eticheta rotunda, goala, cu un inel de alama si surubul din mijloc
    cx, cz, face = -long * 0.55, tall * 0.50, wide / 2
    for name, r, thick, material in (('Inel ruleta', 0.0275, 0.0012, M.metal('alama')), ('Eticheta ruleta', 0.0255, 0.0016, M.lacquer('eticheta ruleta', label, 0.5)), ('Treapta ruleta', 0.0175, 0.0024, M.lacquer('eticheta ruleta', label, 0.5)), ('Surub ruleta', 0.0042, 0.0034, M.metal('alama'))):
        ring = [(cx + r * math.cos(TAU * k / 72), cz + r * math.sin(TAU * k / 72)) for k in range(72)]
        for side in (-1, 1):
            disc = plank(name, ring, [], thick, material, 0.0005)
            disc.matrix_world = stand(side * face)
            out.append(disc)
    # opritorul benzii, pe muchia din fata, si gura
    stop = box('Opritor ruleta', (-0.009, -0.0024, -0.008), (0.009, 0.0034, 0.008), target(), M.metal('alama'), 0.0022)
    a, b = np.array([0.0, tall * 0.60]), np.array([-long * 0.36, tall])
    middle, lean = a * 0.42 + b * 0.58, math.atan2(*(b - a)[::-1])
    stop.matrix_world = place @ Matrix.Translation((middle[0], 0, middle[1])) @ Matrix.Rotation(math.pi - lean, 4, 'Y') @ stop.matrix_world
    out.append(stop)
    lip = box('Gura ruleta', (-0.004, 0.0012, -BLADE / 2 - 0.0035), (0.0042, 0.0150, BLADE / 2 + 0.0035), target(), M.paint('cauciuc ruleta', band, 0.75, 0.3), 0.0016)
    lip.matrix_world = place @ lip.matrix_world
    out.append(lip)
    # banda: iese pe la 7 mm, se lasa pe podea, se ridica putin la carlig
    s = np.concatenate([np.linspace(0.001, 0.14, 40), np.linspace(0.15, pulled - 0.10, 60), np.linspace(pulled - 0.095, pulled, 30)])
    up = 0.0006 + 0.0066 * np.clip(1 - s / 0.14, 0, 1) ** 2 + 0.0070 * np.clip(1 - (pulled - s) / 0.10, 0, 1) ** 2
    made, along, level = blade(np.stack([s, up], axis=1), lambda x: reading(x, pulled), place)
    out += made
    first, last = sorted((reading(0.001, pulled), reading(pulled, pulled)))
    ink = M.paint('cerneala ruleta', '#2b221b', 0.6)
    for cm in range(math.ceil(first / 10) + 1, math.floor(last / 10)):
        x = float(along(cm * 10))
        # cifrele stau drept pentru cine priveste din camera, deci cresc spre dreapta lui
        spot = place @ Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(math.pi, 4, 'Z')
        big = cm % 10 == 0
        out.append(digits(str(cm), 0.0080 if big else 0.0058, ink, lambda u, v, x=x: level(x - u) + _dish((v - 0.0) / (BLADE / 2)) + 0.00018, spot))
    # carligul: placuta de otel cu doua nituri si buza ei
    steel = M.metal('zinc')
    end = float(up[-1])
    for low, high in (((pulled - 0.012, end + 0.0014, -BLADE / 2 + 0.0015), (pulled + 0.0012, end + 0.0026, BLADE / 2 - 0.0015)), ((pulled + 0.0004, end - 0.0072, -BLADE / 2 + 0.0015), (pulled + 0.0016, end + 0.0026, BLADE / 2 - 0.0015))):
        part = box('Carlig ruleta', low, high, target(), steel, 0.0005)
        part.matrix_world = place @ part.matrix_world
        out.append(part)
    return out
