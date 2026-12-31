"""Suprafete moi facute dintr-o grila de puncte (perne, saltele, benzi, snururi) si cadrul comun a doua imagini care se compara."""
import bpy
import numpy as np

from kit.core import put

from .shapes import oblong, target


def ease(x, low, high):
    k = np.clip((x - low) / (high - low), 0, 1)
    return k * k * (3 - 2 * k)


def patch(name, points, material, attributes=None):
    """suprafata dintr-o grila (nu, nv, 3) in sistemul camerei; atributele sunt pe varfuri"""
    nu, nv = points.shape[:2]
    index = np.arange(nu * nv).reshape(nu, nv)
    faces = np.stack([index[:-1, :-1], index[1:, :-1], index[1:, 1:], index[:-1, 1:]], axis=-1).reshape(-1, 4)
    co = points.reshape(-1, 3)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(co))
    mesh.vertices.foreach_set('co', blender(co).astype(np.float32).ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.ravel().astype(np.int32))
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, 4, dtype=np.int32))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    for key, (kind, values) in (attributes or {}).items():
        field = {'FLOAT_VECTOR': 'vector', 'FLOAT': 'value', 'FLOAT_COLOR': 'color'}[kind]
        mesh.attributes.new(key, kind, 'POINT').data.foreach_set(field, np.asarray(values, dtype=np.float32).ravel())
    mesh.update()
    return put(name, mesh, target(), [material])


def blender(points):
    """sistemul camerei (y in sus) -> Blender (z in sus)"""
    return np.stack([points[..., 0], -points[..., 2], points[..., 1]], axis=-1)


def normals(points):
    """normala in fiecare punct al grilei, spre (du x dv)"""
    n = np.cross(np.gradient(points, axis=0), np.gradient(points, axis=1))
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)


def outline(wide, deep, corner, step):
    """dreptunghi rotunjit vazut de sus, la pasi egali: puncte (x, z), normala spre afara si lungimea parcursa. Porneste din spate-stanga, trece prin fata, apoi prin dreapta"""
    ring = oblong(wide, deep, corner, 24, 24) * np.array([[1, -1]])
    ring = np.roll(ring, -int(np.argmin(ring[:, 0] + ring[:, 1] * 0.9)), axis=0)
    ring = np.concatenate([ring, ring[:1]])
    if ring[len(ring) // 4, 1] < ring[-len(ring) // 4, 1]:
        ring = ring[::-1]
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=1))])
    s = np.linspace(0, run[-1], max(8, round(run[-1] / step)) + 1)
    p = np.stack([np.interp(s, run, ring[:, k]) for k in (0, 1)], axis=-1)
    along = np.gradient(p, axis=0)
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    out = np.stack([along[:, 1], -along[:, 0]], axis=1)
    return p, out * np.sign((out * p).sum(axis=1, keepdims=True)), s


def depth(x, z, wide, deep, corner):
    """distanta pana la conturul unui dreptunghi rotunjit: plus inauntru, minus afara"""
    a, b = np.abs(x) - wide / 2 + corner, np.abs(z) - deep / 2 + corner
    return corner - np.hypot(np.maximum(a, 0), np.maximum(b, 0)) - np.minimum(np.maximum(a, b), 0)


def rings(wide, deep, corner, step, away=None):
    """aceeasi suprafata din inele tot mai mici spre mijloc: grila (x, z) si cat de departe de contur e fiecare inel; away = distantele lor, altfel sunt dese langa contur"""
    p, _, _ = outline(wide, deep, corner, step)
    half = min(wide, deep) / 2
    if away is None:
        away = np.concatenate([0.006 * np.linspace(0, 1, 12) ** 2, np.arange(0.006 + step, half - step / 2, step), [half]])
    X, Z = (p[:, None, k] * (1 - away / half)[None] for k in (0, 1))
    return X, Z, np.broadcast_to(away, X.shape)


def cord(ring, height, radius, around=24, away=0.0):
    """snur pe contur: grila (lungime, ocol), cu normala in afara, si lungimile parcurse pe cele doua directii"""
    p, out, s = ring
    a = np.linspace(0, -2 * np.pi, around + 1)
    grid = np.empty((len(p), around + 1, 3))
    for k in (0, 1):
        grid[..., 2 * k] = p[:, None, k] + out[:, None, k] * (away + radius * np.cos(a)[None])
    grid[..., 1] = height + radius * np.sin(a)[None]
    return grid, s, -a * radius


def frame(points):
    """cadrul comun: varfuri fara fete, pe care le vede doar incadrarea; doua imagini cu acelasi cadru au aceeasi camera si aceeasi scara"""
    mesh = bpy.data.meshes.new('Cadru')
    mesh.from_pydata([(x, -z, y) for x, y, z in points], [], [])
    return put('Cadru', mesh, target())
