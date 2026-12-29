"""Baza trusei: culori, numere pseudo-aleatoare stabile, plase din tablouri numpy, colectii."""
import hashlib
import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

# camera din motor are y in sus si z spre privitor; Blender are z in sus. Singurul loc unde se face trecerea.
Y_UP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def room(x, y, z):
    """punct din camera (x la dreapta, y in sus, z spre privitor, metri) -> Blender"""
    return Vector((x, -z, y))


def srgb(hex_color):
    """#rrggbb (sRGB) -> RGBA liniar"""
    channels = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels] + [1.0]


def rnd(key, index=0):
    """numar stabil in [0, 1) dintr-un text: aceeasi placa arata la fel in toate starile si imaginile"""
    digest = hashlib.blake2b(f'{key}#{index}'.encode('utf8'), digest_size=8).digest()
    return int.from_bytes(digest, 'big') / 2 ** 64


def span(key, index, low, high):
    return low + (high - low) * rnd(key, index)


# conturul fiecarui obiect, pentru schita: dict(thing, kind='box', size, frame) | dict(thing, kind='lines', lines); grilele se recunosc dupa mesh['grila']
shapes = []


def outline(thing, size=None, frame=None, lines=None):
    """noteaza ce ar trasa o mana: muchiile unei cutii [0, size] (in `frame` fata de obiect) sau liniile date"""
    shapes.append({'thing': thing, 'size': None if size is None else np.asarray(size, dtype=np.float64), 'frame': frame or Matrix(), 'lines': lines})
    return thing


def collection(name):
    found = bpy.data.collections.get(name)
    if found is None:
        found = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(found)
    return found


def soup(name, verts, normals=None, material_index=None, attributes=None):
    """plasa din triunghiuri independente (n*3 varfuri), cu normale date: rotunjirile raman netede fara operatori"""
    verts = np.asarray(verts, dtype=np.float32).reshape(-1, 3)
    count = len(verts)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(count)
    mesh.vertices.foreach_set('co', verts.ravel())
    mesh.loops.add(count)
    mesh.loops.foreach_set('vertex_index', np.arange(count, dtype=np.int32))
    mesh.polygons.add(count // 3)
    mesh.polygons.foreach_set('loop_start', np.arange(0, count, 3, dtype=np.int32))
    mesh.polygons.foreach_set('use_smooth', np.ones(count // 3, dtype=bool))
    if material_index is not None:
        mesh.polygons.foreach_set('material_index', np.asarray(material_index, dtype=np.int32))
    for key, (kind, values) in (attributes or {}).items():
        layer = mesh.attributes.new(key, kind, 'POINT')
        values = np.asarray(values, dtype=np.float32)
        layer.data.foreach_set({'FLOAT_VECTOR': 'vector', 'FLOAT': 'value', 'FLOAT_COLOR': 'color'}[kind], values.ravel())
    mesh.update()
    mesh.validate(clean_customdata=False)
    if normals is not None:
        mesh.normals_split_custom_set_from_vertices(np.asarray(normals, dtype=np.float32).reshape(-1, 3))
    return mesh


def grid_mesh(name, points, closed_u=False, closed_v=False, smooth=True, attributes=None):
    """suprafata dintr-o grila de puncte (nu, nv, 3), cu varfuri comune (netezire normala)"""
    points = np.asarray(points, dtype=np.float32)
    nu, nv = points.shape[:2]
    index = np.arange(nu * nv).reshape(nu, nv)
    iu = np.arange(nu if closed_u else nu - 1)
    iv = np.arange(nv if closed_v else nv - 1)
    a = index[np.ix_(iu, iv)]
    b = index[np.ix_((iu + 1) % nu, iv)]
    c = index[np.ix_((iu + 1) % nu, (iv + 1) % nv)]
    d = index[np.ix_(iu, (iv + 1) % nv)]
    faces = np.stack([a, b, c, d], axis=-1).reshape(-1, 4)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(nu * nv)
    mesh.vertices.foreach_set('co', points.reshape(-1))
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.ravel().astype(np.int32))
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, 4, dtype=np.int32))
    mesh.polygons.foreach_set('use_smooth', np.full(len(faces), smooth, dtype=bool))
    for key, (kind, values) in (attributes or {}).items():
        layer = mesh.attributes.new(key, kind, 'POINT')
        layer.data.foreach_set({'FLOAT_VECTOR': 'vector', 'FLOAT': 'value', 'FLOAT_COLOR': 'color'}[kind], np.asarray(values, dtype=np.float32).ravel())
    mesh.update()
    mesh.validate(clean_customdata=False)
    mesh['grila'] = [nu, nv, int(closed_u), int(closed_v)]
    return mesh


def put(name, mesh, target, materials=(), matrix=None):
    """obiect nou din plasa, in colectia data"""
    for material in materials:
        mesh.materials.append(material)
    thing = bpy.data.objects.new(name, mesh)
    if matrix is not None:
        thing.matrix_world = matrix
    target.objects.link(thing)
    return thing


def rounded_box(size, radius, segments=3, faces=None):
    """cutie [0, size] cu muchii rotunjite: varfuri, normale, fata fiecarui triunghi (0..5 = -x +x -y +y -z +z, 6 = rotunjire).

    `faces` = triunghiurile fetelor plane (de ex. cu gauri), deja retrase; None = fete pline."""
    size = np.asarray(size, dtype=np.float64)
    r = min(radius, *(size * 0.49))
    out_v, out_n, out_f = [], [], []

    def quad(p, n, face):
        a, b, c, d = p
        na, nb, nc, nd = n
        flip = np.dot(np.cross(b - a, c - a), na + nb + nc) < 0
        for tri, nor in (((a, b, c), (na, nb, nc)), ((a, c, d), (na, nc, nd))):
            if flip:
                tri, nor = tri[::-1], nor[::-1]
            out_v.extend(tri)
            out_n.extend(nor)
            out_f.append(face)

    if faces is None:
        for axis in range(3):
            b, c = (axis + 1) % 3, (axis + 2) % 3
            for side in (0, 1):
                normal = np.zeros(3)
                normal[axis] = 1 if side else -1
                corners = []
                for lb, lc in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    p = np.zeros(3)
                    p[axis] = size[axis] * side
                    p[b] = size[b] - r if lb else r
                    p[c] = size[c] - r if lc else r
                    corners.append(p)
                quad(corners, [normal] * 4, axis * 2 + side)
    if r > 1e-7:
        steps = [math.pi / 2 * k / segments for k in range(segments + 1)]
        for axis in range(3):
            b, c = (axis + 1) % 3, (axis + 2) % 3
            for sb in (0, 1):
                for sc in (0, 1):
                    def at(end, angle):
                        n = np.zeros(3)
                        n[b] = math.cos(angle) * (1 if sb else -1)
                        n[c] = math.sin(angle) * (1 if sc else -1)
                        p = np.zeros(3)
                        p[axis] = size[axis] - r if end else r
                        p[b] = size[b] - r if sb else r
                        p[c] = size[c] - r if sc else r
                        return p + n * r, n
                    for k in range(segments):
                        pts = [at(0, steps[k]), at(1, steps[k]), at(1, steps[k + 1]), at(0, steps[k + 1])]
                        # fata = codul muchiei: 6 + axa*4 + sb*2 + sc
                        quad([p for p, _ in pts], [n for _, n in pts], 6 + axis * 4 + sb * 2 + sc)
        for sx in (0, 1):
            for sy in (0, 1):
                for sz in (0, 1):
                    sign = np.array([1 if s else -1 for s in (sx, sy, sz)], dtype=np.float64)
                    centre = np.where(np.array([sx, sy, sz]) == 1, size - r, r)

                    def ball(i, j):
                        theta, phi = steps[i], steps[j]
                        n = np.array([math.cos(theta) * math.cos(phi), math.cos(theta) * math.sin(phi), math.sin(theta)]) * sign
                        return centre + n * r, n
                    for i in range(segments):
                        for j in range(segments):
                            pts = [ball(i, j), ball(i, j + 1), ball(i + 1, j + 1), ball(i + 1, j)]
                            quad([p for p, _ in pts], [n for _, n in pts], 18)
    return np.array(out_v), np.array(out_n), np.array(out_f, dtype=np.int32)


def box(name, low, high, target, material, radius=0.0015, segments=3, attributes=None, grain=None):
    """cutie dreapta in sistemul camerei (low / high in metri, y in sus), cu muchii rotunjite.
    grain = axa fibrei ('x', 'y', 'z') pentru piesele de lemn: fiecare e taiata din alt loc al trunchiului; fara el, `lemn` = pozitia in camera"""
    low, high = np.minimum(low, high), np.maximum(low, high)
    v, n, _ = rounded_box(high - low, radius, segments)
    if grain:
        u = 'xyz'.index(grain)
        key = f'{name}/{low[0]:.3f}/{low[1]:.3f}/{low[2]:.3f}'
        middle = v - (high - low) / 2
        lemn = np.stack([v[:, u] + span(key, 1, 0, 40), middle[:, (u + 1) % 3] + span(key, 2, -0.03, 0.03), middle[:, (u + 2) % 3] + span(key, 3, 0.05, 0.10)], axis=-1)
    else:
        lemn = v + low
    mesh = soup(name, v, n, attributes={'lemn': ('FLOAT_VECTOR', lemn), **(attributes or {})})
    thing = put(name, mesh, target, [material], Y_UP @ Matrix.Translation(Vector(low)))
    if grain:
        thing.color = (rnd(key, 5), rnd(key, 6), rnd(key, 7), 1)
    return outline(thing, high - low)


def lathe(name, profile, target, material, at=(0, 0, 0), segments=96, resample=True, wobble=0.0, seed='rot'):
    """corp de rotatie: profil [(raza, inaltime)] in metri, asezat cu baza la `at` (sistemul camerei)"""
    pts = np.array(profile, dtype=np.float64)
    if resample:
        pts = smooth_curve(pts, 14)
    angles = np.linspace(0, 2 * math.pi, segments, endpoint=False)
    ring = np.stack([np.cos(angles), np.sin(angles)], axis=-1)
    grid = np.zeros((segments, len(pts), 3))
    for j, (r, h) in enumerate(pts):
        k = 1.0
        if wobble:
            phase = rnd(seed, 1) * 6.28
            k = 1 + wobble * (np.sin(angles * 2 + phase + h * 9) + 0.5 * np.sin(angles * 3 + h * 23 + phase * 2))
        grid[:, j, 0] = r * k * ring[:, 0]
        grid[:, j, 1] = r * k * ring[:, 1]
        grid[:, j, 2] = h
    mesh = grid_mesh(name, grid, closed_u=True)
    return put(name, mesh, target, [material], Matrix.Translation(room(*at)))


def smooth_curve(points, steps=12, closed=False):
    """Catmull-Rom centripet prin puncte (n, d); punctele duble raman colturi ascutite"""
    p = np.asarray(points, dtype=np.float64)
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        p0 = p[(i - 1) % n] if closed or i > 0 else p[i]
        p1, p2 = p[i], p[(i + 1) % n]
        p3 = p[(i + 2) % n] if closed or i + 2 < n else p2
        if np.allclose(p1, p2):
            out.append(p1)
            continue
        for k in range(steps):
            t = k / steps
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    if not closed:
        out.append(p[-1])
    return np.array(out)


def tube(name, path, radius, target, material, sides=20, taper=None, caps=True):
    """teava pe o curba (puncte in sistemul camerei, metri); `taper(t)` = factorul razei"""
    pts = np.array([list(room(*p)) for p in path], dtype=np.float64)
    tangent = np.gradient(pts, axis=0)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-12)
    normal = np.zeros_like(pts)
    seed = np.array([0.0, 0.0, 1.0]) if abs(tangent[0][2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    normal[0] = np.cross(tangent[0], seed)
    normal[0] /= np.linalg.norm(normal[0])
    for i in range(1, len(pts)):
        n = normal[i - 1] - tangent[i] * np.dot(normal[i - 1], tangent[i])
        normal[i] = n / max(np.linalg.norm(n), 1e-12)
    binormal = np.cross(tangent, normal)
    angles = np.linspace(0, 2 * math.pi, sides, endpoint=False)
    t = np.linspace(0, 1, len(pts))
    r = radius * (np.array([taper(x) for x in t]) if taper else np.ones(len(pts)))
    grid = pts[None, :, :] + r[None, :, None] * (np.cos(angles)[:, None, None] * normal[None] + np.sin(angles)[:, None, None] * binormal[None])
    if caps:
        first, last = np.repeat(pts[None, :1], sides, axis=0), np.repeat(pts[None, -1:], sides, axis=0)
        grid = np.concatenate([first, grid[:, :1], grid, grid[:, -1:], last], axis=1)
    mesh = grid_mesh(name, grid, closed_u=True)
    return put(name, mesh, target, [material])
