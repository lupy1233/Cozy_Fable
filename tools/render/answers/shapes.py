"""Forme de care au nevoie mai multe imagini: muchii moi, semne din dungi groase, vase cu contur dreptunghiular rotunjit, sectiuni. Restul vine din kit."""
import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

from kit import props
from kit.core import collection, grid_mesh, put, room


def target():
    return collection('Raspuns')


def soften(thing):
    """fetele plate raman plate langa muchiile rotunjite (normale dupa arie)"""
    bm = bmesh.new()
    bm.from_mesh(thing.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.smooth = True
    bm.to_mesh(thing.data)
    bm.free()
    if 'normale' not in thing.modifiers:
        thing.modifiers.new('normale', 'WEIGHTED_NORMAL').keep_sharp = False
    return thing


def flat(name, contour, thick, material, at=(0, 0, 0), yaw=0.0, radius=0.003, grain='y', holes=()):
    """piesa plata cu contur liber, culcata: contur = [(x, y)] vazut de sus (y = departe de privitor), `at` = locul originii conturului, pe fata de jos"""
    thing = soften(props.plank(name, contour, list(holes), thick, material, radius, grain))
    thing.matrix_world = Matrix.Translation(room(at[0], at[1] + thick / 2, at[2])) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    return thing


def stroke(path, width, caps=14):
    """conturul unei dungi de latime data in jurul unei linii (n, 2), cu capete rotunde"""
    p = np.asarray(path, dtype=np.float64)
    along = np.gradient(p, axis=0)
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    side = np.stack([-along[:, 1], along[:, 0]], axis=1) * width / 2

    def cap(centre, start):
        a = np.linspace(0, math.pi, caps)[1:-1]
        c, s = np.cos(-a)[:, None], np.sin(-a)[:, None]
        return centre + start * c + np.array([[-start[1], start[0]]]) * s
    return np.concatenate([p + side, cap(p[-1], side[-1]), (p - side)[::-1], cap(p[0], -side[0])])


def oblong(wide, deep, corner, arc=12, side=10):
    """dreptunghi rotunjit in jurul originii, cu acelasi numar de puncte la orice marime: inelele unui vas se leaga punct cu punct"""
    x, y, r = wide / 2, deep / 2, min(corner, wide / 2 - 1e-4, deep / 2 - 1e-4)
    out = []
    for cx, cy, start in ((x - r, y - r, 0), (-x + r, y - r, 90), (-x + r, -y + r, 180), (x - r, -y + r, 270)):
        a = np.radians(start + 90 * np.arange(arc + 1) / arc)
        out.append(np.stack([cx + r * np.cos(a), cy + r * np.sin(a)], axis=1))
    ring = []
    for i, bend in enumerate(out):
        after = out[(i + 1) % 4][0]
        ring += [bend, bend[-1] + (after - bend[-1]) * (np.arange(1, side) / side)[:, None]]
    return np.concatenate(ring)


def vessel(name, wide, deep, corner, profile, material, at=(0, 0, 0), drain_at=(0, 0)):
    """vas cu grosime: `profile` = [(cat iese fata de contur, inaltimea)] pe toata coaja, de la buza pana la fund si inapoi pe dedesubt;
    un punct (None, inaltime, raza) e un cerc in jurul scurgerii: fundul e plan de la perete pana la primul cerc, apoi coboara lin spre ea"""
    rings, base = [], None
    for spot in profile:
        if spot[0] is None:
            _, height, radius = spot
            angle = np.arctan2(base[:, 1] - drain_at[1], base[:, 0] - drain_at[0])
            flat_ring = np.stack([drain_at[0] + radius * np.cos(angle), drain_at[1] + radius * np.sin(angle)], axis=1)
        else:
            grow, height = spot
            flat_ring = base = oblong(wide + 2 * grow, deep + 2 * grow, max(corner + grow, 0.004))
        rings.append(np.concatenate([flat_ring, np.full((len(flat_ring), 1), height)], axis=1))
    mesh = grid_mesh(name, np.stack(rings, axis=1), closed_u=True, closed_v=True)
    return put(name, mesh, target(), [material], Matrix.Translation(room(*at)))


def cut(thing, z, section=None, soft=0.0):
    """taie obiectul cu un plan vertical paralel cu privitorul si arunca partea din fata; sectiunea se inchide cu materialul ei (None = al obiectului)"""
    back = thing.matrix_world.inverted()
    here, front = back @ room(0, 0, z), (back.to_3x3() @ Vector((0, -1, 0))).normalized()
    bm = bmesh.new()
    bm.from_mesh(thing.data)
    made = bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], dist=1e-7, plane_co=here, plane_no=front, clear_outer=True)
    rim = [e for e in made['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    for e in rim:
        e.smooth = False
    faces = [f for f in bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=rim, normal=front)['geom'] if isinstance(f, bmesh.types.BMFace)]
    if section is not None:
        thing.data.materials.append(section)
    for f in faces:
        f.smooth = False
        f.material_index = len(thing.data.materials) - 1 if section is not None else f.material_index
        if f.normal.dot(front) < 0:
            f.normal_flip()
    if soft:
        bmesh.ops.bevel(bm, geom=rim, offset=soft, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    bm.to_mesh(thing.data)
    bm.free()
    if 'normale' in thing.modifiers:
        thing.modifiers['normale'].keep_sharp = True
    return thing
