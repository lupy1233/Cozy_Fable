"""Electrocasnice si obiecte sanitare, forme simple si curate, fara marca. Nu sunt din motor: se aseaza langa placi."""
import math

import numpy as np
from mathutils import Matrix, Vector

from . import materials as M
from .core import Y_UP, box, collection, grid_mesh, outline, put, room, smooth_curve, tube


def target():
    return collection('Electrocasnice')


def _disc(name, at, radius, height, material, axis='y', segments=48, soft=0.0012):
    """cilindru scurt cu muchie moale; `at` = centrul bazei, axis = directia inaltimii in sistemul camerei"""
    rows = [(0.0, 0.0), (radius, 0.0), (radius, height - soft), (radius - soft * 0.3, height - soft * 0.3), (radius - soft, height), (0.0, height)]
    a = np.linspace(0, 2 * math.pi, segments, endpoint=False)
    grid = np.array([[(r * math.cos(t), r * math.sin(t), h) for r, h in rows] for t in a])
    if axis == 'z':          # spre privitor: z local -> -y Blender
        grid = np.stack([grid[..., 0], -grid[..., 2], grid[..., 1]], axis=-1)[::-1]
    mesh = grid_mesh(name, grid, closed_u=True, smooth=True)
    thing = put(name, mesh, target(), [material], Matrix.Translation(room(*at)))
    edge = thing.modifiers.new('muchii', 'EDGE_SPLIT')
    edge.split_angle = math.radians(50)
    return thing


def oven(low, high, time='08:30'):
    """cuptor incorporat: `low` / `high` = golul dintre fronturi, high[2] = fata fronturilor; time = ora de pe afisaj ('' = stins)"""
    glass, bronze, brass = M.black_glass(), M.metal('bronz'), M.metal('alama')
    x0, y0, _ = low
    x1, y1, z = high
    out = [box('Cuptor corp', (x0 + 0.02, y0 + 0.012, low[2]), (x1 - 0.02, y1 - 0.012, z - 0.022), target(), M.metal('inox', 0.42), 0.002)]
    split = y1 - 0.112
    out.append(box('Cuptor panou', (x0, split + 0.0025, z - 0.021), (x1, y1, z), target(), glass, 0.0016))
    out.append(box('Cuptor usa', (x0, y0, z - 0.021), (x1, split, z), target(), glass, 0.0016))
    # geamul: rama serigrafiata, putin mai mata, cu fereastra lucioasa la mijloc
    out.append(box('Cuptor geam', (x0 + 0.062, y0 + 0.075, z - 0.0005), (x1 - 0.062, split - 0.105, z + 0.0006), target(), M.black_glass('geam cuptor', '#17130f', 0.03), 0.0004, 1))
    bar = split - 0.045
    out.append(tube('Cuptor maner', [(x0 + 0.05, bar, z + 0.042), (x1 - 0.05, bar, z + 0.042)], 0.0068, target(), brass, 24))
    for x in (x0 + 0.085, x1 - 0.085):
        out.append(tube('Cuptor montant', [(x, bar, z), (x, bar, z + 0.042)], 0.0048, target(), brass))
    middle = (split + y1) / 2 + 0.001
    for x in (x0 + 0.115, x1 - 0.115):
        out.append(_disc('Cuptor buton', (x, middle, z), 0.021, 0.021, brass, 'z'))
        out.append(_disc('Cuptor inel', (x, middle, z), 0.0245, 0.0016, bronze, 'z'))
    out.append(box('Cuptor afisaj', ((x0 + x1) / 2 - 0.05, middle - 0.013, z - 0.0002), ((x0 + x1) / 2 + 0.05, middle + 0.013, z + 0.0004), target(), M.black_glass('afisaj', '#1d1712', 0.08), 0.0003, 1))
    return out + (clock((x0 + x1) / 2, middle, z + 0.0004, time) if time else [])


SEGMENTS = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg'}


def clock(x, y, z, text, height=0.0135):
    """ceas cu sapte segmente, cald si foarte discret"""
    light, w, t, out = M.glow('ceas', '#ffd6a3', 1.5), height * 0.52, height * 0.10, []
    bars = {'a': (0, w, height - t, height), 'g': (0, w, height / 2 - t / 2, height / 2 + t / 2), 'd': (0, w, 0, t), 'f': (0, t, height / 2, height), 'b': (w - t, w, height / 2, height), 'e': (0, t, 0, height / 2), 'c': (w - t, w, 0, height / 2)}
    step = w * 1.45
    at = x - (sum(step * (0.55 if c == ':' else 1) for c in text) - step + w) / 2
    for c in text:
        cells = [(0, t, height * 0.27, height * 0.27 + t), (0, t, height * 0.67, height * 0.67 + t)] if c == ':' else [bars[k] for k in SEGMENTS[c]]
        for a, b, low, high in cells:
            out.append(box('Ceas', (at + a, y - height / 2 + low, z), (at + b, y - height / 2 + high, z + 0.0002), target(), light, 0, 1))
        at += step * (0.55 if c == ':' else 1)
    return out


def hob(centre, y, z_front, width=0.78, depth=0.51):
    """plita de sticla pe blat: centrul pe x, fata blatului z_front"""
    glass = M.black_glass('plita', '#0c0b0b', 0.07)
    x0, z1 = centre - width / 2, z_front - 0.048
    out = [box('Plita', (x0, y, z1 - depth), (x0 + width, y + 0.0055, z1), target(), glass, 0.0022)]
    ring = M.paint('cercuri plita', '#6d675f', 0.4)
    for fx, fz, r in ((0.24, 0.30, 0.088), (0.24, 0.72, 0.105), (0.72, 0.30, 0.105), (0.72, 0.72, 0.088)):
        cx, cz = x0 + width * fx, z1 - depth + depth * fz
        a = np.linspace(0, 2 * math.pi, 96, endpoint=False)
        grid = np.array([[(cx + rr * math.cos(t), -(cz + rr * math.sin(t)), y + 0.0057) for rr in (r, r + 0.0016)] for t in a])
        out.append(put('Cerc plita', grid_mesh('Cerc plita', grid, closed_u=True), target(), [ring]))
    return out


def hood(low, high):
    """hota incorporata: placa subtire sub corpul de sus, cu doua lumini mici"""
    out = [box('Hota', low, high, target(), M.metal('bronz', 0.42), 0.002)]
    for k in (0.27, 0.73):
        x = low[0] + (high[0] - low[0]) * k
        out.append(_disc('Lumina hota', (x, low[1] - 0.0012, (low[2] + high[2]) / 2 + 0.03), 0.028, 0.0014, M.glow('hota', '#ffd7a3', 5.0)))
    return out


def sink(centre, y, z_front, width=0.52, depth=0.38, deep=0.19):
    """cuva montata sub blat; intoarce si golul de taiat in blat (x0, x1, z0, z1)"""
    z1 = z_front - 0.085
    hole = (centre - width / 2, centre + width / 2, z1 - depth, z1)
    steel, out, e = M.metal('inox', 0.36), [], 0.004
    x0, x1, z0, z1 = hole
    top, floor = y - 0.038, y - 0.038 - deep
    out.append(box('Cuva fund', (x0 - e, floor - e, z0 - e), (x1 + e, floor, z1 + e), target(), steel, 0.001))
    for a, b in (((x0 - 0.012, floor, z0 - 0.012), (x0, top, z1 + 0.012)), ((x1, floor, z0 - 0.012), (x1 + 0.012, top, z1 + 0.012)), ((x0, floor, z0 - 0.012), (x1, top, z0)), ((x0, floor, z1), (x1, top, z1 + 0.012))):
        out.append(box('Cuva perete', a, b, target(), steel, 0.0008))
    return out, hole


def tap(x, y, z):
    """baterie inalta, alama satinata: gat arcuit spre cuva si o maneta"""
    brass, out = M.metal('alama', 0.24), []
    out.append(_disc('Baterie talpa', (x, y, z), 0.026, 0.006, brass))
    out.append(_disc('Baterie corp', (x, y + 0.006, z), 0.0185, 0.105, brass))
    path = smooth_curve([(x, y + 0.10, z), (x, y + 0.24, z), (x, y + 0.315, z + 0.022), (x, y + 0.352, z + 0.085), (x, y + 0.338, z + 0.155), (x, y + 0.29, z + 0.184), (x, y + 0.235, z + 0.188)], 14)
    out.append(tube('Baterie gat', path, 0.0118, target(), brass, 28))
    out.append(tube('Baterie duza', [(x, y + 0.244, z + 0.188), (x, y + 0.212, z + 0.188)], 0.0142, target(), brass, 28))
    out.append(tube('Baterie maneta', [(x + 0.016, y + 0.082, z), (x + 0.042, y + 0.086, z), (x + 0.092, y + 0.108, z)], 0.0052, target(), brass, 18))
    return out


def worktop(low, high, look, hole=None, radius=0.0022):
    """blatul (o singura placa pe sir), cu golul cuvei taiat curat; coordonatele pietrei sunt ale camerei, deci fara rosturi"""
    material = M.stone('blat') if look == 'piatra' else M.wood(look.replace('blat-', ''), 'lamele')
    if not hole:
        return [box('Blat', low, high, target(), material, radius)]
    import bmesh
    import bpy
    x0, x1, z0, z1 = hole
    bm = bmesh.new()
    corner = 0.018
    outer = [(low[0], low[2]), (high[0], low[2]), (high[0], high[2]), (low[0], high[2])]
    inner = []
    for cx, cz, start in ((x1 - corner, z1 - corner, 0), (x0 + corner, z1 - corner, 90), (x0 + corner, z0 + corner, 180), (x1 - corner, z0 + corner, 270)):
        inner += [(cx + corner * math.cos(math.radians(start + k * 15)), cz + corner * math.sin(math.radians(start + k * 15))) for k in range(7)]
    rings = []
    for y in (low[1], high[1]):
        loops = [[bm.verts.new((px, -pz, y)) for px, pz in ring] for ring in (outer, inner)]
        edges = [bm.edges.new((loop[i], loop[(i + 1) % len(loop)])) for loop in loops for i in range(len(loop))]
        bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=edges)
        rings.append(loops)
    for a, b in zip(rings[0], rings[1]):
        for i in range(len(a)):
            j = (i + 1) % len(a)
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.8]
    bmesh.ops.bevel(bm, geom=sharp, offset=radius, segments=3, profile=0.5, affect='EDGES', clamp_overlap=True)
    mesh = bpy.data.meshes.new('Blat')
    bm.to_mesh(mesh)
    bm.free()
    layer = mesh.attributes.new('lemn', 'FLOAT_VECTOR', 'POINT')
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    layer.data.foreach_set('vector', np.stack([co[:, 0], co[:, 2], -co[:, 1]], axis=-1).ravel())
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    thing = put('Blat', mesh, target(), [material])
    thing.modifiers.new('normale', 'WEIGHTED_NORMAL').keep_sharp = False
    return [outline(thing, [b - a for a, b in zip(low, high)], Y_UP @ Matrix.Translation(Vector(low)))]

