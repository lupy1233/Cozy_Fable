"""Obiecte de decor, facute procedural: ceramica, ramuri, carti, tocatoare, textile, lampa. Putine si linistite."""
import math

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

from . import materials as M
from .core import box, collection, grid_mesh, lathe, outline, put, rnd, room, smooth_curve, soup, span, tube


def target():
    return collection('Decor')


def _turn(things, pivot, yaw):
    """roteste obiectele in jurul verticalei din `pivot` (sistemul camerei), grade"""
    p = room(*pivot)
    turn = Matrix.Translation(p) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Translation(-p)
    for thing in things:
        thing.matrix_world = turn @ thing.matrix_world
    return things


# ------------------------------------------------------------------ ceramica
def vase(at, height=0.27, girth=0.088, color='#d9cdb9', seed='vaza'):
    h, g = height, girth
    profile = [(0, 0), (0, 0), (g * 0.58, 0), (g * 0.62, 0.004), (g * 0.92, h * 0.22), (g, h * 0.42), (g * 0.80, h * 0.66), (g * 0.43, h * 0.83), (g * 0.37, h * 0.92), (g * 0.44, h * 0.995),
               (g * 0.42, h), (g * 0.39, h * 0.992), (g * 0.32, h * 0.92), (g * 0.37, h * 0.83), (g * 0.70, h * 0.64), (0, h * 0.30)]
    return lathe('Vaza', profile, target(), M.ceramic(('vaza ' if color < '#a0' else 'ceramica ') + seed, color, 0.62, 0.45, '#c9b79c' if color < '#a0' else '#7d6248'), at, 96, wobble=0.004, seed=seed)


def bowl(at, radius=0.135, height=0.07, material=None, seed='bol'):
    r, h, t = radius, height, 0.006
    profile = [(0, 0), (0, 0), (r * 0.36, 0), (r * 0.38, 0.003), (r * 0.40, 0.010), (r * 0.72, h * 0.36), (r * 0.94, h * 0.78), (r, h - 0.002), (r - t * 0.5, h), (r - t, h - 0.003), (r * 0.90, h * 0.74),
               (r * 0.66, h * 0.38), (r * 0.3, h * 0.2), (0, h * 0.17)]
    return lathe('Bol', profile, target(), material or M.ceramic('bol', '#e8dfd1', 0.42, 0.3), at, 96, wobble=0.003, seed=seed)


def cup(at, radius=0.038, height=0.075, color='#e3d8c6', handle=True, yaw=30, seed='cana'):
    r, h = radius, height
    profile = [(0, 0), (0, 0), (r * 0.72, 0), (r * 0.80, 0.003), (r * 0.98, h * 0.35), (r, h * 0.98), (r - 0.0015, h), (r - 0.0035, h * 0.97), (r * 0.84, h * 0.3), (0, h * 0.12)]
    clay = M.ceramic('cana ' + color, color, 0.45, 0.25)
    out = [lathe('Cana', profile, target(), clay, at, 64, wobble=0.003, seed=seed)]
    if handle:
        a = math.radians(yaw)
        ux, uz = math.cos(a), math.sin(a)
        pts = [(r * 0.96, h * 0.80), (r + 0.018, h * 0.78), (r + 0.025, h * 0.52), (r + 0.014, h * 0.28), (r * 0.92, h * 0.24)]
        path = smooth_curve([(at[0] + d * ux, at[1] + y, at[2] + d * uz) for d, y in pts], 8)
        out.append(tube('Toarta', path, 0.0042, target(), clay, 14))
    return out


def plates(at, count=5, radius=0.125, color='#e6ddce', step=0.0085):
    out = []
    for i in range(count):
        r = radius * (1 - 0.004 * i)
        profile = [(0, 0), (0, 0), (r * 0.58, 0), (r * 0.62, 0.002), (r * 0.94, 0.0125), (r, 0.0155), (r - 0.001, 0.0175), (r * 0.93, 0.0155), (r * 0.60, 0.0050), (0, 0.0042)]
        out.append(lathe('Farfurie', profile, target(), M.ceramic('farfurie', color, 0.35, 0.25), (at[0] + span('farfurie', i, -0.0015, 0.0015), at[1] + i * step, at[2]), 80, seed=f'f{i}'))
    return out


def bowls(at, count=3, radius=0.072, color='#cdbfa9'):
    return [bowl((at[0], at[1] + i * 0.0165, at[2]), radius, 0.052, M.ceramic('boluri', color, 0.5, 0.4), f'bol{i}') for i in range(count)]


def pear(at, size=0.040, lean=(0, 0), seed='para', yaw=None):
    """para: corp de rotatie usor stramb, cu codita"""
    s = size
    profile = [(0, 0.004), (s * 0.30, 0), (s * 0.80, s * 0.32), (s * 0.98, s * 0.95), (s * 0.86, s * 1.55), (s * 0.55, s * 2.1), (s * 0.40, s * 2.5), (s * 0.24, s * 2.78), (0, s * 2.80)]
    t = M.once(_pear_skin)()
    thing = lathe('Para', profile, target(), t, (0, 0, 0), 48, wobble=0.012, seed=seed)
    stem = tube('Codita', smooth_curve([(0, s * 2.72, 0), (0.001, s * 3.0, 0.002), (0.006, s * 3.42, 0.004)], 6), 0.0013, target(), M.paint('codita', '#5a4028', 0.8), 8)
    place = Matrix.Translation(room(*at)) @ Euler((math.radians(lean[0]), math.radians(lean[1]), rnd(seed) * 6 if yaw is None else math.radians(yaw))).to_matrix().to_4x4()
    for o in (thing, stem):
        o.matrix_world = place @ o.matrix_world
    return [thing, stem]


def fruit_bowl(at, seed='pere'):
    """bol cu trei pere: una in picioare, doua culcate; asezarea e calculata (perele se sprijina pe bol, nu trec prin el si nici una prin alta)"""
    x, y, z = at
    out = [bowl(at, 0.125, 0.066, seed=seed + '-bol')]
    for i, (dx, dy, dz, tilt, turn, yaw) in enumerate(((-0.0521, 0.0212, -0.0002, -4.7, 5.5, 199.8), (-0.0187, 0.0550, -0.0459, -88.8, 0, -94.4), (-0.0057, 0.0543, 0.0579, -86.8, 0, -63.7))):
        out += pear((x + dx, y + dy, z + dz), lean=(tilt, turn), seed=f'{seed}{i}', yaw=yaw)
    return out


def _pear_skin():
    from .core import srgb
    t = M.Tree('Para')
    at = t.object_coords()
    blush = t.smooth(t.noise(at, scale=14, detail=3), 0.40, 0.68)
    freckles = t.smooth(t.noise(at, scale=330, detail=1), 0.64, 0.74)
    color = t.mix(blush, srgb('#8e8650'), srgb('#96713f'))
    color = t.mix(t.math('MULTIPLY', freckles, 0.4), color, srgb('#6f5a2c'))
    return t.surface(Base_Color=color, Roughness=0.42, Specular_IOR_Level=0.45, Subsurface_Weight=0.08, Subsurface_Scale=0.01)


# ------------------------------------------------------------------ ramuri
def branch(at, height=0.55, stems=4, seed='ramura', leaf_size=(0.052, 0.0135), spread=0.32, density=17, lean=(0.0, 0.0)):
    """ramuri de maslin: tulpini subtiri si frunze inguste, asezate pe rand"""
    wood = M.paint('coaja', '#6a5a45', 0.85)
    verts, tones, out, edges = [], [], [], []
    for s in range(stems):
        k = f'{seed}/{s}'
        a = span(k, 1, 0, 2 * math.pi)
        reach = spread * span(k, 2, 0.45, 1.0)
        tall = height * span(k, 3, 0.68, 1.0)
        dx, dz = math.cos(a) * reach + lean[0], math.sin(a) * reach * 0.8 + lean[1]
        pts = smooth_curve([(at[0], at[1], at[2]), (at[0] + dx * 0.10, at[1] + tall * 0.34, at[2] + dz * 0.10), (at[0] + dx * 0.42, at[1] + tall * 0.72, at[2] + dz * 0.40), (at[0] + dx, at[1] + tall * span(k, 4, 0.88, 1.02), at[2] + dz)], 12)
        out.append(tube('Tulpina', pts, 0.0021, target(), wood, 8, taper=lambda t: 1 - 0.72 * t))
        twigs = [pts[len(pts) // 3:]]
        for b in range(2):
            i = int(len(pts) * span(k, 20 + b, 0.38, 0.72))
            d = np.array([math.cos(a + (2.1 if b else -1.7)), span(k, 30 + b, 0.5, 1.0), math.sin(a + (2.1 if b else -1.7))]) * tall * 0.26
            twig = smooth_curve([pts[i], pts[i] + d * 0.5 + np.array([0, 0.012, 0]), pts[i] + d], 9)
            out.append(tube('Ramurica', twig, 0.0013, target(), wood, 7, taper=lambda t: 1 - 0.6 * t))
            twigs.append(twig)
        for n, twig in enumerate(twigs):
            count = density if n == 0 else density // 2
            for j in range(count):
                q = f'{k}/{n}/{j}'
                f = (j + 0.6) / count
                at_i = min(int(f * (len(twig) - 1)), len(twig) - 2)
                base = twig[at_i]
                axis = twig[at_i + 1] - twig[at_i]
                axis = axis / max(np.linalg.norm(axis), 1e-9)
                side = np.cross(axis, [0.3, 0.1, 1.0])
                side /= max(np.linalg.norm(side), 1e-9)
                other = np.cross(axis, side)
                phi = (j % 2) * math.pi + span(q, 1, -0.7, 0.7) + j * 0.35
                out_dir = side * math.cos(phi) + other * math.sin(phi)
                direction = axis * span(q, 2, 0.45, 0.95) + out_dir * span(q, 3, 0.6, 1.0) + np.array([0, -0.22, 0])
                direction /= np.linalg.norm(direction)
                across = np.cross(direction, out_dir + np.array([0, 0.4, 0]))
                across /= max(np.linalg.norm(across), 1e-9)
                normal = np.cross(across, direction)
                L, W = leaf_size[0] * span(q, 4, 0.65, 1.12) * (1 - 0.35 * f), leaf_size[1] * span(q, 5, 0.8, 1.15)
                rows = []
                for u in np.linspace(0, 1, 7):
                    half = W * 0.5 * math.sin(math.pi * min(1, u * 0.96 + 0.02)) ** 0.75
                    mid = base + direction * L * u + normal * (-0.10 * L * u * u)
                    rows.append([mid - across * half + normal * half * 0.35, mid, mid + across * half + normal * half * 0.35])
                rows = np.array(rows)
                ring = np.concatenate([rows[:, 0], rows[::-1, 2]])
                edges.append(np.stack([ring[:, 0], -ring[:, 2], ring[:, 1]], axis=-1))
                for r in range(6):
                    for c in range(2):
                        p0, p1, p2, p3 = rows[r, c], rows[r, c + 1], rows[r + 1, c + 1], rows[r + 1, c]
                        verts += [p0, p1, p2, p0, p2, p3]
                        tones += [rnd(q, 9)] * 6
    v = np.array(verts)
    v = np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=-1)
    out.append(outline(put('Frunze', soup('Frunze', v, attributes={'ton': ('FLOAT', tones)}), target(), [M.leaf()]), lines=edges))
    return out


# ------------------------------------------------------------------ carti, tocatoare, borcan
def books(at, specs, yaw=12):
    """carti culcate: specs = [(latime, adancime, grosime, culoare, rotire)] de jos in sus"""
    out, y = [], at[1]
    for i, (w, d, t, color, turn) in enumerate(specs):
        cover, pages = M.linen(f'coperta {color}', color, scale=2400.0), M.paint('pagini', '#e9ddc6', 0.9)
        c = 0.0022
        low, high = (at[0] - w / 2, y, at[2] - d / 2), (at[0] + w / 2, y + t, at[2] + d / 2)
        parts = [box('Coperta', low, (high[0], y + c, high[2]), target(), cover, 0.0009), box('Coperta', (low[0], high[1] - c, low[2]), high, target(), cover, 0.0009),
                 box('Cotor', low, (low[0] + c, high[1], high[2]), target(), cover, 0.0011), box('Pagini', (low[0] + c, y + c, low[2] + 0.004), (high[0] - 0.005, high[1] - c, high[2] - 0.004), target(), pages, 0.0006)]
        for p in parts:
            tag_cloth(p)
        out += _turn(parts, at, yaw + turn)
        y += t
    return out


def standing_books(at, specs, lean=0.0):
    """carti in picioare, cu cotorul spre privitor"""
    out, x = [], at[0]
    for i, (t, h, d, color) in enumerate(specs):
        cover, pages, c = M.linen(f'coperta {color}', color, scale=2400.0), M.paint('pagini', '#e9ddc6', 0.9), 0.002
        low, high = (x, at[1], at[2] - d), (x + t, at[1] + h, at[2])
        parts = [box('Coperta', low, (x + c, high[1], high[2]), target(), cover, 0.0008), box('Coperta', (high[0] - c, low[1], low[2]), high, target(), cover, 0.0008),
                 box('Cotor', (x, low[1], high[2] - c), high, target(), cover, 0.0011), box('Pagini', (x + c, low[1] + 0.003, low[2] + 0.004), (high[0] - c, high[1] - 0.003, high[2] - c), target(), pages, 0.0004)]
        for p in parts:
            tag_cloth(p)
        out += parts
        x += t + 0.0008
    return out


def tag_cloth(thing):
    """coordonatele tesaturii pentru cutii (din pozitia varfurilor)"""
    mesh = thing.data
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    layer = mesh.attributes.new('tesut', 'FLOAT_VECTOR', 'POINT')
    layer.data.foreach_set('vector', np.stack([co[:, 0] + co[:, 2] * 0.37, co[:, 1] + co[:, 2] * 0.61, co[:, 2]], axis=-1).ravel())


def plank(name, outline_points, holes, thickness, material, radius=0.003, grain='y'):
    """placa subtire cu contur liber (tocator): contur [(x, y)] in metri, gauri, muchii rotunjite; culcata in planul XY local"""
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions, curve.fill_mode = '2D', 'BOTH'
    curve.extrude, curve.bevel_depth, curve.bevel_resolution = thickness / 2 - radius, radius, 3
    curve.offset = -radius
    for ring in [outline_points, *holes]:
        spline = curve.splines.new('POLY')
        spline.points.add(len(ring) - 1)
        for p, (x, y) in zip(spline.points, ring):
            p.co = (x, y, 0, 1)
        spline.use_cyclic_u = True
    temp = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(temp)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(temp)
    bpy.data.curves.remove(curve)
    mesh.materials.clear()
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    g = np.stack([co[:, 1], co[:, 0], co[:, 2]], axis=-1) if grain == 'y' else co.copy()
    g += np.array([span(name, 1, 0, 40), span(name, 2, -0.04, 0.04), span(name, 3, 0.02, 0.06)])
    mesh.attributes.new('lemn', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', g.astype(np.float32).ravel())
    thing = put(name, mesh, target(), [material])
    thing.color = (rnd(name, 5), rnd(name, 6), rnd(name, 7), 1)
    rings = [np.array([(x, y, thickness / 2) for x, y in [*ring, ring[0]]]) for ring in [outline_points, *holes]]
    return outline(thing, lines=rings)


def rounded(w, h, r, x=0.0, y=0.0, steps=8):
    pts = []
    for cx, cy, a in ((w / 2 - r, h - r, 0), (-w / 2 + r, h - r, 90), (-w / 2 + r, r, 180), (w / 2 - r, r, 270)):
        pts += [(x + cx + r * math.cos(math.radians(a + 90 * k / steps)), y + cy + r * math.sin(math.radians(a + 90 * k / steps))) for k in range(steps + 1)]
    return pts


def circle(r, x, y, n=40):
    return [(x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def board_with_handle(name, w, h, neck, material, thickness=0.018):
    """tocator cu maner: corp rotunjit + gat"""
    r, nw = 0.035, 0.046
    pts = []
    for cx, cy, a in ((-w / 2 + r, r, 180), (w / 2 - r, r, 270)):
        pts += [(cx + r * math.cos(math.radians(a + 90 * k / 8)), cy + r * math.sin(math.radians(a + 90 * k / 8))) for k in range(9)]
    pts += [(w / 2 - r + r * math.cos(math.radians(90 * k / 8)), h - r + r * math.sin(math.radians(90 * k / 8))) for k in range(9)]
    c = 0.022
    pts += [(nw / 2 + c - c * math.sin(math.radians(90 * k / 6)), h + c - c * math.cos(math.radians(90 * k / 6))) for k in range(7)]
    pts += [(nw / 2 * math.cos(math.radians(180 * k / 12)), h + neck - nw / 2 + nw / 2 * math.sin(math.radians(180 * k / 12))) for k in range(13)]
    pts += [(-nw / 2 - c + c * math.cos(math.radians(90 * k / 6)), h + c - c * math.sin(math.radians(90 * k / 6))) for k in range(7)]
    pts += [(-w / 2 + r - r * math.sin(math.radians(90 * k / 8)), h - r + r * math.cos(math.radians(90 * k / 8))) for k in range(9)]
    return plank(name, pts, [circle(0.0095, 0, h + neck - 0.026)], thickness, material)


def lean_on_wall(thing, x, y, z_wall, angle, thickness=0.018, roll=0.0):
    """sprijina o placa de perete: baza pe blat, varful pe perete"""
    tilt = math.radians(90 - angle)
    height = max(v.co.y for v in thing.data.vertices)
    out = math.sin(math.radians(angle)) * height + thickness
    thing.matrix_world = Matrix.Translation(room(x, y + 0.001, z_wall + out)) @ Matrix.Rotation(math.radians(roll), 4, 'Y') @ Matrix.Rotation(tilt, 4, 'X')
    return thing


def utensils(at, seed='ustensile'):
    """borcan de ceramica cu linguri de lemn"""
    r, h = 0.054, 0.142
    profile = [(0, 0), (0, 0), (r * 0.9, 0), (r * 0.98, 0.004), (r, 0.02), (r, h - 0.012), (r * 1.03, h - 0.004), (r * 1.01, h), (r * 0.94, h - 0.003), (r * 0.92, h * 0.5), (0, h * 0.2)]
    out = [lathe('Borcan', profile, target(), M.ceramic('borcan', '#cfc1ab', 0.6, 0.5), at, 80, wobble=0.003, seed=seed)]
    for i, (lx, lz, tall, head) in enumerate(((0.034, 0.012, 0.300, 0.027), (-0.030, 0.020, 0.275, 0.031), (0.004, -0.032, 0.315, 0.022))):
        wood = M.wood('stejar' if i != 1 else 'nuc', 'obiect')
        base, tip = np.array([at[0] - lx * 0.5, at[1] + 0.03, at[2] - lz * 0.5]), np.array([at[0] + lx * 1.35, at[1] + tall, at[2] + lz * 1.35])
        out.append(tube('Coada', [tuple(base + (tip - base) * k / 10) for k in range(11)], 0.0056, target(), wood, 14, taper=lambda t: 0.85 + 0.25 * abs(t - 0.4)))
        ball = bpy.data.meshes.new('Lingura')
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=16, radius=1)
        bm.to_mesh(ball)
        bm.free()
        ball.polygons.foreach_set('use_smooth', [True] * len(ball.polygons))
        spoon = put('Lingura', ball, target(), [wood])
        direction = Vector(room(*tip)) - Vector(room(*base))
        spoon.matrix_world = Matrix.Translation(room(*(tip + (tip - base) / np.linalg.norm(tip - base) * head * 1.1))) @ direction.to_track_quat('Z', 'Y').to_matrix().to_4x4() @ Matrix.Diagonal((head * 0.78, head * 0.26, head * 1.35, 1))
        out.append(spoon)
    return out


def bottle(at, height=0.27, radius=0.034, color='#20261a', seed='sticla'):
    r, h = radius, height
    profile = [(0, 0), (0, 0), (r * 0.93, 0), (r, 0.006), (r, h * 0.56), (r * 0.94, h * 0.64), (r * 0.42, h * 0.76), (r * 0.35, h * 0.80), (r * 0.35, h * 0.93), (r * 0.44, h * 0.935), (r * 0.44, h * 0.955), (r * 0.36, h * 0.96), (0, h * 0.96)]
    glass = M.black_glass(f'sticla {color}', color, 0.05)
    out = [lathe('Sticla', profile, target(), glass, at, 64, seed=seed)]
    cork = [(0, h * 0.95), (r * 0.30, h * 0.95), (r * 0.33, h * 1.02), (r * 0.31, h * 1.03), (0, h * 1.03)]
    out.append(lathe('Dop', cork, target(), M.raw_edge(), at, 32))
    return out


# ------------------------------------------------------------------ textile
def cloth_strip(name, path, width, material, axis, ripple=0.006, seed='panza', stripes=(), thickness=0.0016, nu=90, flare=0.0):
    """fasie de panza pe un traseu (puncte in camera); latimea pe `axis` ('x' sau 'z'); cutele cresc spre capete"""
    pts = smooth_curve(path, 16)
    n = len(pts)
    tangent = np.gradient(pts, axis=0)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-9)
    side = np.array([1.0, 0, 0]) if axis == 'x' else np.array([0, 0, 1.0])
    normal = np.cross(side, tangent)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    u = np.linspace(-0.5, 0.5, nu)
    grid, weave, band = np.zeros((nu, n, 3)), np.zeros((nu, n, 3)), np.zeros((nu, n))
    phase = rnd(seed, 1) * 6
    for j in range(n):
        free = np.abs(j / (n - 1) - 0.5) * 2
        amp = ripple * (0.25 + 0.75 * free)
        wave = np.sin(u * 15 + phase + 1.2 * free) + 0.45 * np.sin(u * 31 + phase * 2 - free * 2.0)
        w = width * (1 + flare * free)
        p = pts[j][None] + side[None] * (u * w)[:, None] + normal[j][None] * (wave * amp)[:, None]
        grid[:, j] = np.stack([p[:, 0], -p[:, 2], p[:, 1]], axis=-1)
        weave[:, j, 0], weave[:, j, 1] = u * width, length[j]
        for a, b in stripes:
            band[:, j] = np.maximum(band[:, j], ((length[j] > a) & (length[j] < b)) * 1.0)
    mesh = grid_mesh(name, grid, attributes={'tesut': ('FLOAT_VECTOR', weave), 'dunga': ('FLOAT', band)})
    thing = put(name, mesh, target(), [material])
    solid = thing.modifiers.new('grosime', 'SOLIDIFY')
    solid.thickness, solid.offset = thickness, 0
    sub = thing.modifiers.new('neted', 'SUBSURF')
    sub.levels = sub.render_levels = 1
    return thing


def towel(x, y, z, width=0.24, front=0.40, back=0.27, seed='prosop', color='#e3d6c0', stripe='#8a5f3d'):
    """prosop de in peste o bara orizontala aflata la (y, z)"""
    r = 0.011
    path = [(x, y - back, z - r - 0.005), (x, y - back * 0.4, z - r - 0.002), (x, y - 0.004, z - r), (x, y + r, z), (x, y - 0.004, z + r), (x, y - front * 0.4, z + r + 0.004), (x, y - front, z + r + 0.008)]
    total = front + back + 0.02
    return cloth_strip('Prosop', path, width, M.linen('prosop', color, stripe, 1300.0), 'x', 0.0055, seed, ((total - 0.075, total - 0.060), (total - 0.052, total - 0.046)), 0.0022, flare=0.05)


def table_runner(z, width, x_from, edge, y, drop=0.26, seed='traversa', color='#d9cab0'):
    """traversa de in de-a lungul mesei, care cade peste capatul din dreapta (`edge` = marginea blatului); cutele se vad pe partea care atarna"""
    r = 0.012
    flat = [(x, y + 0.0014, z) for x in np.linspace(x_from, edge - r, 34)]
    bend = [(edge - r + r * math.sin(a), y + 0.0014 - r * (1 - math.cos(a)), z) for a in np.linspace(0.2, math.pi / 2, 7)]
    fall = [(edge + 0.002 + 0.006 * math.sin(k * 2.2), y - r - drop * k, z) for k in np.linspace(0.04, 1, 26)]
    pts = np.array(flat + bend + fall)
    n, nu = len(pts), 150
    tangent = np.gradient(pts, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.cross(np.array([0, 0, 1.0]), tangent)
    normal *= np.sign(normal[0, 1])
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    hang = np.clip((run - run[len(flat)]) / drop, 0, 1)
    u, p = np.linspace(-0.5, 0.5, nu), rnd(seed) * 6
    grid, weave = np.zeros((nu, n, 3)), np.zeros((nu, n, 3))
    for j in range(n):
        folds = 0.5 + 0.5 * np.sin(u * 11 + p + 0.6 * hang[j]) + 0.22 * np.sin(u * 23 + p * 2)
        rest = 0.5 + 0.5 * np.sin(run[j] * 9 + u * 3 + p) * np.sin(u * 8 + p)          # cute abia vizibile pe masa
        crease = np.exp(-((u - 0.17) / 0.006) ** 2) + np.exp(-((u + 0.17) / 0.006) ** 2)  # urma impaturirii
        lift = 0.0022 * rest * (1 - hang[j]) + 0.0016 * crease * (1 - 0.6 * hang[j]) + (0.002 + 0.017 * hang[j] ** 1.3) * folds * (hang[j] > 0)
        w = width * (1 - 0.055 * hang[j])
        q = pts[j][None] + np.array([0, 0, 1.0])[None] * (u * w + 0.003 * np.sin(run[j] * 7 + p))[:, None] + normal[j][None] * lift[:, None]
        grid[:, j] = np.stack([q[:, 0], -q[:, 2], q[:, 1]], axis=-1)
        weave[:, j, 0], weave[:, j, 1] = u * width, run[j]
    cloth = M.linen('traversa', color, scale=1300.0, slub=0.7)
    thing = put('Traversa', grid_mesh('Traversa', grid, attributes={'tesut': ('FLOAT_VECTOR', weave)}), target(), [cloth])
    solid = thing.modifiers.new('grosime', 'SOLIDIFY')
    solid.thickness, solid.offset = 0.0018, 0
    sub = thing.modifiers.new('neted', 'SUBSURF')
    sub.levels = sub.render_levels = 1
    return thing


def rug(x0, z0, x1, z1, color='#b9a487', stripe='#5d4634', seed='covor'):
    """covor ingust, tesut gros, cu doua dungi si franjuri"""
    nx, nz = 420, 130
    xs, zs = np.linspace(x0, x1, nx), np.linspace(z0, z1, nz)
    X, Z = np.meshgrid(xs, zs, indexing='ij')
    p = rnd(seed) * 6
    y = 0.0085 + 0.0016 * np.sin(X * 3.1 + p) * np.sin(Z * 7 + p) + 0.0010 * np.sin(X * 11 + Z * 4)
    edge = np.minimum(np.minimum(X - x0, x1 - X), np.minimum(Z - z0, z1 - Z))
    y *= np.clip(edge / 0.006, 0.12, 1)
    Zw = Z + 0.0035 * np.sin(X * 6 + p)
    grid = np.stack([X, -Zw, y], axis=-1)
    band = np.zeros_like(X)
    for a, b in ((0.085, 0.102), (0.119, 0.170), (0.187, 0.204)):
        band = np.maximum(band, (((X - x0) > a) & ((X - x0) < b)) | (((x1 - X) > a) & ((x1 - X) < b)))
    mesh = grid_mesh('Covor', grid[:, ::-1], attributes={'tesut': ('FLOAT_VECTOR', np.stack([X, Z, 0 * X], axis=-1)[:, ::-1]), 'dunga': ('FLOAT', band[:, ::-1].astype(np.float32))})
    wool = M.wool('covor', color, stripe)
    out = [put('Covor', mesh, target(), [wool])]
    verts = []
    for end, sign in ((x0, -1), (x1, 1)):
        for k in range(120):
            z = z0 + (z1 - z0) * (k + 0.5) / 120
            q = f'{seed}{end}{k}'
            a, b = np.array([end, -(z + 0.0035 * math.sin(end * 6 + p)), 0.004]), np.array([end + sign * span(q, 1, 0.035, 0.05), -(z + span(q, 2, -0.008, 0.008)), 0.0015])
            h = np.array([0, 0.0019, 0])
            verts += [a - h, a + h, b + h, a - h, b + h, b - h]
    out.append(put('Franjuri covor', soup('Franjuri covor', np.array(verts), attributes={'tesut': ('FLOAT_VECTOR', np.zeros((len(verts), 3)))}), target(), [wool]))
    return out


# ------------------------------------------------------------------ scaun
def chair(at, yaw=0.0, wood='nuc', seat='#cbb997', seed='scaun'):
    """scaun simplu de lemn: picioare strunjite, spatar curbat, sezut imbracat in in. `at` = mijlocul sezutului pe podea; yaw = incotro priveste (0 = spre privitor)"""
    out, material = [], M.wood(wood, 'obiect')
    W, D, H, top = 0.45, 0.42, 0.445, 0.80
    fx, fz, bx, bz = W / 2 - 0.022, D / 2 - 0.022, W / 2 - 0.040, -D / 2 + 0.028
    for s in (-1, 1):
        out.append(tube('Picior scaun', [(s * (fx + 0.012 * (1 - k)), H * k, fz + 0.012 * (1 - k)) for k in np.linspace(0, 1, 12)], 0.0165, target(), material, 24, taper=lambda t: 0.66 + 0.34 * min(1, t * 1.25)))
        back = smooth_curve([(s * (bx + 0.010), 0, bz - 0.055), (s * bx, H * 0.55, bz - 0.008), (s * bx, H, bz), (s * (bx + 0.002), H + 0.16, bz - 0.022), (s * (bx + 0.006), top - 0.012, bz - 0.070)], 10)
        out.append(tube('Picior spate', back, 0.0165, target(), material, 24, taper=lambda t: 0.66 + 0.34 * min(1, t * 2.2) - 0.14 * max(0, t - 0.6) / 0.4))
        out.append(tube('Legatura', [(s * (fx + 0.006), H * 0.42, fz + 0.006), (s * (bx + 0.001), H * 0.42, bz - 0.022)], 0.0085, target(), material, 16))
    out.append(tube('Legatura', [(-(fx + bx) / 2 - 0.003, H * 0.42, 0), ((fx + bx) / 2 + 0.003, H * 0.42, 0)], 0.0085, target(), material, 16))
    for z, w in ((fz, fx), (bz, bx)):
        out.append(tube('Rama', [(-w, H - 0.035, z), (w, H - 0.035, z)], 0.0125, target(), material, 18))
    for s in (-1, 1):
        out.append(tube('Rama', [(s * fx, H - 0.035, fz), (s * bx, H - 0.035, bz)], 0.0125, target(), material, 18))
    # sezut: perna subtire, cu margini rotunde si putin lasata la mijloc
    n = 72
    u, v = np.linspace(-1, 1, n), np.linspace(-1, 1, n)
    grid, weave = np.zeros((n, n, 3)), np.zeros((n, n, 3))
    for i, a in enumerate(u):
        for j, b in enumerate(v):
            half = (fx if b > 0 else bx) + 0.018 if abs(b) > 0.999 else bx + (fx - bx) * (b + 1) / 2 + 0.018
            r = max(abs(a), abs(b))
            corner = (abs(a) ** 7 + abs(b) ** 7) ** (1 / 7)
            k = r / corner if corner > 1e-9 else 1
            edge = max(0.0, 1 - corner ** 5)
            y = H - 0.012 + 0.038 * edge ** 0.42 - 0.009 * (1 - a * a) * (1 - b * b)
            grid[i, j] = (a * k * half, -(b * k * (D / 2 + 0.006)), y)
            weave[i, j] = (a * half, b * D / 2, 0)
    out.append(put('Sezut', grid_mesh('Sezut', grid, attributes={'tesut': ('FLOAT_VECTOR', weave)}), target(), [M.linen('sezut', seat, scale=900.0, slub=0.8)]))
    # spatar: scandura curbata
    nu, ring = 60, []
    for k in range(20):
        a = 2 * math.pi * k / 20
        c, s = math.cos(a), math.sin(a)
        ring.append((0.0078 * math.copysign(abs(c) ** 0.6, c), 0.052 * math.copysign(abs(s) ** 0.55, s)))
    slab = np.zeros((nu, len(ring), 3))
    for i, t in enumerate(np.linspace(-1, 1, nu)):
        x = t * (bx + 0.030)
        z = bz - 0.052 - 0.050 * (1 - t * t)
        close = 1 - max(0, abs(t) - 0.94) / 0.06 * 0.55
        for j, (dz, dy) in enumerate(ring):
            slab[i, j] = (x, -(z + dz * close - (dy * close) * 0.22), top - 0.040 + dy * close * (1 - 0.10 * t * t))
    out.append(put('Spatar', grid_mesh('Spatar', slab, closed_v=True), target(), [material]))
    spin = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    for thing in out:
        thing.matrix_world = spin @ thing.matrix_world
    return out


# ------------------------------------------------------------------ lampa, tablou
def pendant(x, y, z, ceiling, radius=0.19, color=None, power=10.0):
    """lampa suspendata: clopot larg de metal, alama la interior; y = marginea de jos"""
    from .light import area
    r, h = radius, radius * 0.72
    outer = [(0.018, h), (0.030, h * 0.985), (r * 0.30, h * 0.90), (r * 0.66, h * 0.62), (r * 0.90, h * 0.28), (r, 0.004), (r - 0.001, 0), (r - 0.003, 0.003), (r * 0.885, h * 0.28), (r * 0.645, h * 0.605), (r * 0.29, h * 0.88), (0.014, h * 0.955)]
    shell = color or M.lacquer('lampa', '#e9dfce', 0.36)
    out = [lathe('Abajur', outer, target(), shell, (x, y, z), 96)]
    out.append(lathe('Capac lampa', [(0, h + 0.05), (0.010, h + 0.05), (0.017, h + 0.044), (0.019, h), (0.031, h - 0.002), (0.0, h - 0.004)], target(), M.metal('alama'), (x, y, z), 48))
    out.append(tube('Cablu', [(x, y + h + 0.045, z), (x, ceiling - 0.01, z)], 0.0028, target(), M.paint('cablu', '#4b3a2a', 0.8), 10))
    out.append(lathe('Rozeta', [(0, 0), (0.045, 0), (0.05, 0.004), (0.05, 0.02), (0, 0.02)], target(), M.metal('alama'), (x, ceiling - 0.02, z), 48))
    bulb = lathe('Bec', [(0, 0), (0.018, 0.004), (0.030, 0.026), (0.026, 0.050), (0.014, 0.072), (0, 0.074)], target(), M.glow('bec', '#ffcf94', 14.0), (x, y + h * 0.30, z), 32)
    out.append(bulb)
    if power:
        out.append(area('Lumina lampa', (x, y + h * 0.28, z), (0, -1, 0), (radius * 1.1, radius * 1.1), power, '#ffcf98', 150))
    return out


def picture(x, y, width, height, seed='tablou', wood='nuc', depth=0.022, z=0.0):
    """tablou pe peretele din spate: rama subtire de lemn, paspartu lat si o ramura presata"""
    f, out, material = 0.013, [], M.wood(wood)
    for grain, low, high in (('y', (x, y, z), (x + f, y + height, z + depth)), ('y', (x + width - f, y, z), (x + width, y + height, z + depth)),
                             ('x', (x + f, y, z), (x + width - f, y + f, z + depth)), ('x', (x + f, y + height - f, z), (x + width - f, y + height, z + depth))):
        out.append(box('Rama', low, high, target(), material, 0.001, grain=grain))
    out.append(box('Foaie', (x + f, y + f, z + 0.002), (x + width - f, y + height - f, z + 0.008), target(), M.paint('foaie tablou', '#f1eadd', 0.95), 0))
    cx, foot, tall, front = x + width / 2, y + height * 0.17, height * 0.64, z + 0.0084
    stem = smooth_curve([(cx - width * 0.05, foot), (cx - width * 0.015, foot + tall * 0.36), (cx + width * 0.02, foot + tall * 0.70), (cx + width * 0.065, foot + tall)], 12)
    verts, tones, edges = [], [], []

    def blade(base, angle, length, wide, key):
        ca, sa = math.cos(angle), math.sin(angle)
        lift = front + 0.00012 * len(edges)          # frunzele se suprapun: fiecare sta putin peste cea dinainte
        left, right = [], []
        for t in np.linspace(0, 1, 9):
            half, bend = wide * 0.5 * math.sin(math.pi * min(1, t * 0.95 + 0.03)) ** 0.8, 0.10 * length * t * t * (1 if ca > 0 else -1)
            px, py = base[0] + ca * length * t - sa * bend, base[1] + sa * length * t + ca * bend
            left.append((px - sa * half, py + ca * half))
            right.append((px + sa * half, py - ca * half))
        for i in range(8):
            for tri in ((left[i], right[i], right[i + 1]), (left[i], right[i + 1], left[i + 1])):
                verts.extend((p[0], -lift, p[1]) for p in tri)
                tones.extend([rnd(key, 9)] * 3)
        edges.append(np.array([(p[0], -lift, p[1]) for p in [*left, *right[::-1]]]))
    for i in range(1, len(stem) - 1, 2):
        up = math.atan2(stem[i + 1][1] - stem[i - 1][1], stem[i + 1][0] - stem[i - 1][0])
        k, t = f'{seed}/{i}', i / len(stem)
        for s in (-1, 1):
            if rnd(k, s + 5) < 0.86:
                blade(stem[i], up + s * span(k, s + 1, 0.62, 0.98), height * span(k, s + 3, 0.125, 0.165) * (1 - 0.45 * t), height * 0.036 * (1 - 0.3 * t), f'{k}/{s}')
    blade(stem[-1], math.atan2(stem[-1][1] - stem[-3][1], stem[-1][0] - stem[-3][0]), height * 0.10, height * 0.028, seed)
    pressed = M.leaf('frunza presata', '#a3a582', '#a3a582')
    out.append(outline(put('Frunze presate', soup('Frunze presate', np.array(verts), attributes={'ton': ('FLOAT', tones)}), target(), [pressed]), lines=edges))
    out.append(tube('Tulpina presata', [(px, py, front + 0.0002) for px, py in stem], 0.0011, target(), M.paint('tulpina presata', '#6b6247', 0.85), 6))
    return out
