"""Placile din motor: forma exacta (cu gauri), muchii rotunjite, fibra pe lungime, locul montat si locul desfacut."""
import math

import numpy as np
from mathutils import Matrix, Vector

from .core import Y_UP, collection, outline, put, rnd, room, rounded_box, soup, span

FACE, BAND, RAW, BORE = 0, 1, 2, 3
FRONTS = {'DOOR', 'DRAWER_FRONT', 'FLAP', 'SLIDING_DOOR', 'PULLOUT_FRONT', 'APPLIANCE_FRONT', 'END_PANEL', 'FILLER'}


def radius_of(board):
    """raza muchiei (m): lac 1,1 mm, cant gros 1 mm, cant subtire 0,6 mm, HDF taiat drept"""
    if board['look'].startswith('lac'):
        return 0.0011
    if board['look'] == 'hdf':
        return 0.0003
    return 0.001 if '2' in board['edges'].values() else 0.0006


def shape_of(shape, radius, segments=3):
    """varfuri, normale, zona fiecarui triunghi; fetele cu gauri vin din vizualizator, rotunjirile se adauga aici"""
    size = np.array(shape['size'])
    tri = np.array(shape['position'], dtype=np.float64).reshape(-1, 3, 3)
    zones = np.array(shape['zones'], dtype=np.int32)
    r = min(radius, *(size * 0.49))
    normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-15)
    flat = zones != BORE
    axis = np.argmax(np.abs(normal), axis=1)
    moved = tri.copy()
    for k in range(3):
        across = flat & (axis != k)
        value = moved[across, :, k]
        value = np.where(value < 2e-5, r, value)
        value = np.where(value > size[k] - 2e-5, size[k] - r, value)
        moved[across, :, k] = value
    # zona fiecarei fete plane, ca rotunjirea dintre doua fete sa stie daca e cantuita
    side_zone = {}
    for k in range(3):
        for s in (0, 1):
            on = flat & (axis == k) & ((normal[:, k] > 0) == bool(s))
            side_zone[(k, s)] = int(zones[on][0]) if on.any() else RAW
    rv, rn, rf = rounded_box(size, r, segments, faces=())
    codes = np.empty(len(rf), dtype=np.int32)
    for code in np.unique(rf):
        if code == 18:
            zone = BAND if BAND in side_zone.values() else RAW
        else:
            e = code - 6
            k, sb, sc = e // 4, (e // 2) % 2, e % 2
            pair = {side_zone[((k + 1) % 3, sb)], side_zone[((k + 2) % 3, sc)]}
            zone = BAND if BAND in pair else RAW if RAW in pair else FACE
        codes[rf == code] = zone
    verts = np.concatenate([moved.reshape(-1, 3), rv])
    normals = np.concatenate([np.repeat(normal, 3, axis=0), rn])
    return verts, normals, np.concatenate([zones, codes])


def grain_coords(board, size, verts, normals, zones):
    """locul fiecarui punct intr-un bustean imaginar: x pe lungimea fibrei, (y, z) fata de inima lemnului.

    Fiecare placa e alta taietura; fronturile aceluiasi corp vin din aceeasi foaie, deci desenul curge de la unul la altul."""
    key = board['key']
    tri_zone = np.repeat(zones, 3)
    coords = verts.copy()
    matrix = np.array(board['matrix']).reshape(3, 4)
    if board['kind'] in FRONTS and abs(matrix[1, 2]) < 0.5:      # un front culcat pe banc se poarta ca orice placa
        sheet = f"{board['cabinet']}/{'panou' if board['kind'] == 'END_PANEL' else 'fronturi'}/{board.get('column', 0)}"
        world = verts @ matrix[:, :3].T + matrix[:, 3]
        along, across = (int(np.argmax(np.abs(matrix[:, i]))) for i in (0, 1))       # axele camerei pe care cad lungimea fibrei si latimea placii (corpul poate fi rotit)
        coords[:, 0], coords[:, 1] = world[:, along], world[:, across]
        coords[:, 2] = verts[:, 2]
        centre = 0.5 * (coords[:, 1].min() + coords[:, 1].max())
        coords[:, 1] -= centre
        spread = 0.13
    else:
        sheet = key
        coords[:, 1] -= size[1] / 2
        spread = 0.6 * size[1] / 2 + 0.03
    # capetele cantuite: fasia de cant are fibra pe lungimea ei, nu lemn de capat
    ends = (tri_zone == BAND) & (np.abs(normals[:, 0]) > 0.7)
    coords[ends] = np.stack([verts[ends, 1], verts[ends, 2] + 0.2, verts[ends, 0]], axis=-1)
    coords[:, 0] += span(sheet, 1, 0, 60)
    coords[:, 1] += span(sheet, 2, -spread, spread)
    near = (0.010, 0.060) if board['kind'] in FRONTS else (0.022, 0.085)
    coords[:, 2] += span(sheet, 3, *near)
    return coords


def build(data, materials, only=None, radius_scale=1.0):
    """creeaza placile; intoarce lista de (obiect, matrice montat, deplasare desfacut in Blender)"""
    target, cache, made = collection('Placi'), {}, []
    for board in data['boards']:
        if only and not only(board):
            continue
        shape, size = data['shapes'][board['part']], np.array(data['shapes'][board['part']]['size'])
        radius = radius_of(board) * radius_scale
        key = (board['part'], radius)
        if key not in cache:
            cache[key] = shape_of(shape, radius)
        verts, normals, zones = cache[key]
        look = board['look']
        coords = grain_coords(board, size, verts, normals, zones)
        # materialele pe zone: fata, cant, muchie bruta, gaura
        mesh = soup(board['key'], verts, normals, material_index=zones, attributes={'lemn': ('FLOAT_VECTOR', coords)})
        rest = Y_UP @ Matrix([board['matrix'][0:4], board['matrix'][4:8], board['matrix'][8:12], (0, 0, 0, 1)])
        thing = put(board['key'], mesh, target, [materials(look, 'fata'), materials(look, 'cant'), materials(look, 'muchie'), materials(look, 'gaura')], rest)
        # fronturile sunt alese din furnir potrivit: aproape aceeasi nuanta; restul placilor variaza liber
        calm = 0.42 if board['kind'] in FRONTS else 1.0
        thing.color = (*(0.5 + (rnd(board['key'], k) - 0.5) * calm for k in (11, 12, 13)), 1)
        outline(thing, size)
        ox, oy, oz = board['offset']
        made.append((thing, rest, Vector((ox, -oz, oy)), board))
    return made


def swing(turn, amount=1.0):
    """rotirea unui front deschis (pivot, axa si unghi in sistemul camerei), ca matrice in Blender"""
    if not turn or not amount:
        return Matrix.Identity(4)
    pivot, axis = Vector(room(*turn['pivot'])), Vector(room(*turn['axis']))
    return Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(turn['angle'] * amount), 4, axis) @ Matrix.Translation(-pivot)


def measure(made, data, amount=0.0):
    """colturile fiecarei placi, asa cum sta acum in scena, fata de motor (cota si loc; la desfacere se adauga deplasarea data): abaterea maxima (mm)"""
    worst = 0.0
    for thing, _, _, board in made:
        co = np.empty(len(thing.data.vertices) * 3, dtype=np.float32)
        thing.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        world = np.array(thing.matrix_world)
        want = np.array(board['matrix']).reshape(3, 4)
        size = np.array(data['shapes'][board['part']]['size'])
        opened = np.array(swing(board.get('swing'), amount))
        for corner in np.ndindex(2, 2, 2):
            pick = np.array(corner, dtype=bool)
            local = np.where(pick, co.max(axis=0), co.min(axis=0))
            x, y, z = world[:3, :3] @ local + world[:3, 3]
            mounted = want[:, :3] @ np.where(pick, size, 0) + want[:, 3]
            turned = opened[:3, :3] @ np.array(room(*mounted)) + opened[:3, 3]
            expected = turned + np.array(room(*board['offset'])) * amount
            worst = max(worst, float(np.abs(np.array([x, y, z]) - expected).max()) * 1000)
    return worst
