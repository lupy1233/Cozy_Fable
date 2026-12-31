"""Camera: pereti cu goluri (fereastra sau usa), podea in spic sau de piatra, tavan, plinta, perdea sau stor."""
import math

import numpy as np

from . import materials as M
from .core import box, collection, grid_mesh, outline, put, rnd, rounded_box, smooth_curve, soup, span, tube

SOLID = 0.28   # grosimea peretilor exteriori


class Side:
    """peretele cu fereastra: totul se scrie ca pentru cel din stanga (x = 0) si se oglindeste cand motorul il are in dreapta"""

    def __init__(self, data):
        self.width = data['room']['walls'][0]['x1']
        self.right = data['room']['walls'][1]['x0'] > self.width / 2

    def x(self, value):
        return self.width - value if self.right else value

    def box(self, name, low, high, *rest):
        a, b = sorted((self.x(low[0]), self.x(high[0])))
        return box(name, (a, *low[1:]), (b, *high[1:]), *rest)

    def tube(self, name, path, *rest):
        return tube(name, [(self.x(p[0]), *p[1:]) for p in path], *rest)


def walls(data, style, depth):
    """peretii din motor (cu golurile lor), restul camerei inchis in jurul privitorului; style.back = alta culoare pe peretele din spate.
    Intoarce golurile din peretele lateral, de la colt spre privitor"""
    target, plaster, side = collection('Camera'), M.plaster(color=style.get('wall', '#efe6d7')), Side(data)
    back, lit = data['room']['walls'][0], data['room']['walls'][1]
    width, height = back['x1'], back['height']
    ceiling = M.plaster('tavan', style.get('ceiling', '#f3ece0'))
    openings = sorted((o for o in data['room']['openings'] if o['wall'] == lit['id']), key=lambda o: o['offset'])
    behind = M.plaster('perete spate', style['back'], style.get('back_rough', 0.92)) if 'back' in style else plaster
    box('Perete spate', (-SOLID, 0, -SOLID), (width + SOLID, height, 0), target, behind, 0)
    pieces, start = [], 0
    for o in openings:
        z0, z1, y0, y1 = o['offset'], o['offset'] + o['width'], o['sill'], o['sill'] + o['height']
        pieces += [((-SOLID, 0, start), (0, height, z0)), ((-SOLID, 0, z0), (0, y0, z1)), ((-SOLID, y1, z0), (0, height, z1))]
        start = z1
    for low, high in (*pieces, ((-SOLID, 0, start), (0, height, depth))):
        if high[1] - low[1] > 0.001:
            side.box('Perete stanga', low, high, target, plaster, 0)
    side.box('Perete dreapta', (width, 0, 0), (width + SOLID, height, depth), target, plaster, 0)
    box('Perete privitor', (-SOLID, 0, depth), (width + SOLID, height, depth + SOLID), target, plaster, 0)
    box('Tavan', (-SOLID, height, -SOLID), (width + SOLID, height + 0.2, depth + SOLID), target, ceiling, 0)
    return openings


def skirting(runs, style):
    """plinta de perete: segmente (x0, z0, x1, z1) de-a lungul peretilor"""
    material = M.lacquer('plinta', style.get('skirting', '#efe8dc'), 0.42)
    for x0, z0, x1, z1 in runs:
        along_x = abs(x1 - x0) > abs(z1 - z0)
        low, high = (min(x0, x1), 0, min(z0, z1)), (max(x0, x1), 0.085, max(z0, z1))
        if along_x:
            high = (high[0], high[1], low[2] + 0.015)
        else:
            high = (low[0] + 0.015, high[1], high[2])
        box('Plinta perete', low, high, collection('Camera'), material, 0.003)


def herringbone(x0, z0, x1, z1, plank=0.11, ratio=5, angle=45.0, gap=0.0007, bevel=0.0009):
    """parchet in spic: scanduri separate (muchie tesita, fibra pe lungime, nuanta proprie)"""
    length, w = plank * ratio, plank
    cx, cz, reach = (x0 + x1) / 2, (z0 + z1) / 2, math.hypot(x1 - x0, z1 - z0) / 2 + length
    a = math.radians(angle)
    ca, sa = math.cos(a), math.sin(a)
    n = ratio
    span_k = int(reach / w) + n + 2
    base_v, base_n, _ = rounded_box((length - gap, w - gap, 0.014), bevel, 1)
    keep = base_n[:, 2] > -0.5
    tri = keep.reshape(-1, 3).all(axis=1)
    base_v, base_n = base_v.reshape(-1, 3, 3)[tri].reshape(-1, 3), base_n.reshape(-1, 3, 3)[tri].reshape(-1, 3)
    verts, normals, grain, tone, edges = [], [], [], [], []
    for k in range(-span_k, span_k + 1):
        for j in range(-span_k // n - 1, span_k // n + 2):
            for flat in (True, False):
                px, py = (k + 2 * n * j, k) if flat else (k + n + 2 * n * j, k - n + 1)
                mx, my = (px + (n if flat else 1) / 2) * w, (py + (1 if flat else n) / 2) * w
                gx, gz = cx + mx * ca - my * sa, cz + mx * sa + my * ca
                if not (x0 - length * 0.6 < gx < x1 + length * 0.6 and z0 - length * 0.6 < gz < z1 + length * 0.6):
                    continue
                turn = a if flat else a + math.pi / 2
                ct, st = math.cos(turn), math.sin(turn)
                local = base_v - np.array([(length - gap) / 2, (w - gap) / 2, 0.014])
                key = f'scandura/{k}/{j}/{flat}'
                # camera: x, z in plan; Blender: x, -z
                bx = gx + local[:, 0] * ct - local[:, 1] * st
                bz = gz + local[:, 0] * st + local[:, 1] * ct
                dip = (rnd(key, 5) - 0.5) * 0.0003
                verts.append(np.stack([bx, -bz, local[:, 2] + dip], axis=-1))
                nx = base_n[:, 0] * ct - base_n[:, 1] * st
                nz = base_n[:, 0] * st + base_n[:, 1] * ct
                normals.append(np.stack([nx, -nz, base_n[:, 2]], axis=-1))
                grain.append(np.stack([base_v[:, 0] + span(key, 1, 0, 60), base_v[:, 1] - w / 2 + span(key, 2, -0.05, 0.05), base_v[:, 2] + span(key, 3, 0.02, 0.09)], axis=-1))
                tone.append(np.full(len(base_v), rnd(key, 4)))
                ends = np.array([(sx * length / 2, sy * w / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))])
                edges.append(np.stack([gx + ends[:, 0] * ct - ends[:, 1] * st, -(gz + ends[:, 0] * st + ends[:, 1] * ct), 0 * ends[:, 0]], axis=-1))
    v, nrm = np.concatenate(verts).reshape(-1, 3, 3), np.concatenate(normals)
    # oglindirea z -> -z intoarce sensul triunghiurilor
    v = v[:, ::-1].reshape(-1, 3)
    order = np.arange(len(nrm)).reshape(-1, 3)[:, ::-1].ravel()
    mesh = soup('Parchet', v, nrm[order], attributes={'lemn': ('FLOAT_VECTOR', np.concatenate(grain)[order]), 'ton': ('FLOAT', np.concatenate(tone)[order])})
    target = collection('Camera')
    outline(put('Parchet', mesh, target, [M.wood('podea')]), lines=edges)
    box('Sub parchet', (x0 - 0.5, -0.06, z0 - 0.5), (x1 + 0.5, -0.0142, z1 + 0.5), target, M.paint('rost', '#4a3826', 0.9), 0)
    return len(tone)


def window(side, opening, style, sky=6.0, leaves=2):
    """fereastra din peretele lateral: toc, unul sau doua canaturi, pervaz, lumina de afara"""
    target = collection('Camera')
    frame = M.lacquer('fereastra', style.get('window', '#f1eadf'), 0.38)
    z0, z1 = opening['offset'], opening['offset'] + opening['width']
    y0, y1 = opening['sill'], opening['sill'] + opening['height']
    deep, face = -0.17, 0.055
    middle = (z0 + z1) / 2

    def rail(low, high, thick=0.062):
        side.box('Tocul ferestrei', (deep - thick, low[0], low[1]), (deep, high[0], high[1]), target, frame, 0.004)
    rail((y0, z0), (y1, z0 + face)), rail((y0, z1 - face), (y1, z1)), rail((y0, z0 + face), (y0 + face, z1 - face)), rail((y1 - face, z0 + face), (y1, z1 - face))
    for a, b in ((z0 + face, middle), (middle, z1 - face)) if leaves == 2 else ((z0 + face, z1 - face),):
        s, d = 0.052, 0.012
        for low, high in (((y0 + face, a), (y1 - face, a + s)), ((y0 + face, b - s), (y1 - face, b)), ((y0 + face, a + s), (y0 + face + s, b - s)), ((y1 - face - s, a + s), (y1 - face, b - s))):
            side.box('Canat', (deep - 0.05, low[0], low[1]), (deep + d, high[0], high[1]), target, frame, 0.005)
    side.box('Pervaz', (deep - 0.01, y0 - 0.03, z0 - 0.04), (0.055, y0 + 0.002, z1 + 0.04), target, M.stone('pervaz'), 0.004)      # 2 mm peste zid: doua fete in acelasi plan s-ar vedea negre
    # maner de fereastra
    hold, up = middle if leaves == 2 else z0 + face - 0.004, y0 + min(0.62, (y1 - y0) * 0.42)
    side.box('Maner fereastra', (deep + 0.012, up, hold + 0.018), (deep + 0.022, up + 0.07, hold + 0.042), target, M.metal('alama'), 0.004)
    side.tube('Maner fereastra', [(deep + 0.02, up + 0.035, hold + 0.03), (deep + 0.05, up + 0.035, hold + 0.03), (deep + 0.055, up + 0.025, hold + 0.03), (deep + 0.055, up - 0.08, hold + 0.03)], 0.007, target, M.metal('alama'))
    card = side.box('Afara', (-2.6, -0.6, z0 - 9.0), (-2.55, 5.2, z1 + 6.0), collection('Afara'), M.sky_card(sky), 0)
    card.visible_shadow = False
    card.visible_diffuse = False
    return card


def doorway(side, opening, style, height, open_to=1):
    """gol de usa fara prag, cu toc alb; dincolo, camera vecina luminoasa. Foaia sta deschisa pe perete, spre privitor (open_to = 1)"""
    target, white = collection('Camera'), M.lacquer('usa', style.get('door', '#ece5d8'), 0.42)
    z0, z1, top, f, t = opening['offset'], opening['offset'] + opening['width'], opening['height'], 0.075, 0.020
    for face, out in ((0, 1), (-SOLID, -1)):                   # pervazurile de pe cele doua fete ale zidului
        a, b = sorted((face, face + out * t))
        for low, high in (((a, 0, z0 - f), (b, top + f, z0)), ((a, 0, z1), (b, top + f, z1 + f)), ((a, top, z0), (b, top + f, z1))):
            side.box('Toc usa', low, high, target, white, 0.003)
    for low, high in (((-SOLID, 0, z0), (0, top, z0 + 0.018)), ((-SOLID, 0, z1 - 0.018), (0, top, z1)), ((-SOLID, top - 0.018, z0), (0, top, z1))):
        side.box('Toc usa', low, high, target, white, 0.002)
    leaf, thick, gap = opening['width'] - 0.04, 0.040, 0.030
    a, b = (z1 + 0.012, z1 + 0.012 + leaf) if open_to > 0 else (z0 - 0.012 - leaf, z0 - 0.012)
    side.box('Foaie usa', (gap, 0.008, a), (gap + thick, top - 0.022, b), target, white, 0.003)
    x = gap + thick
    for y0, y1 in ((0.16, 0.90), (1.04, top - 0.17)):          # tabliile, desenate prin baghete
        for low, high in (((y0, a + 0.12), (y0 + 0.014, b - 0.12)), ((y1 - 0.014, a + 0.12), (y1, b - 0.12)), ((y0 + 0.0138, a + 0.12), (y1 - 0.0138, a + 0.134)), ((y0 + 0.0138, b - 0.134), (y1 - 0.0138, b - 0.12))):
            side.box('Bagheta usa', (x, low[0], low[1]), (x + 0.008, high[0], high[1]), target, white, 0.003)
    grip = b - 0.065 if open_to > 0 else a + 0.065
    turn = -1 if open_to > 0 else 1
    side.tube('Maner usa', [(x, 1.0, grip), (x + 0.048, 1.0, grip), (x + 0.055, 1.0, grip + turn * 0.012), (x + 0.055, 1.0, grip + turn * 0.125)], 0.0085, target, M.metal('alama'), 18)
    # camera vecina: doar ce se vede prin gol; peretii ei nu opresc soarele
    far, plaster = -3.4, M.plaster(color=style.get('wall', '#efe6d7'))
    for low, high in (((far - 0.05, 0, z0 - 2.4), (far, height, z1 + 2.4)), ((far, 0, z0 - 2.45), (-SOLID, height, z0 - 2.4)), ((far, 0, z1 + 2.4), (-SOLID, height, z1 + 2.45)), ((far, height, z0 - 2.4), (-SOLID, height + 0.05, z1 + 2.4))):
        side.box('Perete vecin', low, high, target, plaster, 0).visible_shadow = False


def curtain(x, z0, z1, top, folds=9, depth=0.055, seed='perdea', color='#f3ecdf', drop=0.012):
    """perdea subtire de in, cu falduri, de la bara pana la podea"""
    nu, nv = folds * 22, 40
    u, v = np.linspace(0, 1, nu), np.linspace(0, 1, nv)
    grid = np.zeros((nu, nv, 3))
    weave = np.zeros((nu, nv, 3))
    phase = rnd(seed) * 6
    for j, s in enumerate(v):
        soft = 0.55 + 0.45 * s
        wave = np.sin(u * folds * 2 * math.pi + phase + 0.5 * math.sin(s * 3 + phase)) + 0.32 * np.sin(u * folds * 4.1 * math.pi + phase * 2 + s * 1.7)
        shift = 0.012 * np.sin(u * 7 + s * 4)
        grid[:, j, 0] = x + wave * depth * 0.5 * soft
        grid[:, j, 1] = -(z0 + (z1 - z0) * u + shift)
        grid[:, j, 2] = top - (top - drop) * s
        weave[:, j, 0], weave[:, j, 1] = u * (z1 - z0) * 2.1, s * top
    mesh = grid_mesh('Perdea', grid, attributes={'tesut': ('FLOAT_VECTOR', weave)})
    thing = put('Perdea', mesh, collection('Camera'), [M.linen('perdea', color, scale=900.0, through=0.45)])
    return thing


def curtain_rod(x, z0, z1, y, wall=0.0):
    """bara de alama; wall = fata peretelui de care e prinsa"""
    target = collection('Camera')
    tube('Bara perdea', [(x, y, z0), (x, y, z1)], 0.011, target, M.metal('alama'))
    for z in (z0, z1):
        box('Capat bara', (x - 0.017, y - 0.017, z - 0.02), (x + 0.017, y + 0.017, z + 0.02), target, M.metal('alama'), 0.012)
    for z in (z0 + 0.12, z1 - 0.12):
        tube('Suport bara', [(wall, y, z), (x, y, z)], 0.006, target, M.metal('alama'))


def blind(side, opening, drop=0.42, folds=3, color='#dccfb9'):
    """stor roman de in, strans in partea de sus a ferestrei: panou lins si cateva falduri late, una sub alta"""
    z0, z1, top = opening['offset'] - 0.05, opening['offset'] + opening['width'] + 0.05, opening['sill'] + opening['height'] + 0.10
    pts = [(0.030, top), (0.030, top - drop * 0.45)]
    for k in range(folds):                                     # faldurile: fiecare iese putin in fata celei de deasupra
        y, out = top - drop * (0.45 + 0.16 * k), 0.046 + 0.016 * k
        pts += [(out, y + 0.012), (out + 0.010, y - drop * 0.12), (0.034 + 0.012 * k, y - drop * 0.15)]
    path = smooth_curve([(x, y, 0) for x, y in pts], 8)
    v = np.linspace(0, 1, 60)
    grid, weave = np.zeros((60, len(path), 3)), np.zeros((60, len(path), 3))
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.asarray(path), axis=0), axis=1))])
    for j, p in enumerate(path):
        sag = 0.010 * np.sin(v * math.pi) * (run[j] / run[-1]) ** 2
        grid[:, j] = np.stack([np.array([side.x(p[0] + 0.0015 * math.sin(a * 21 + j * 0.2)) for a in v]), -(z0 + (z1 - z0) * v), p[1] - sag], axis=-1)
        weave[:, j, 0], weave[:, j, 1] = v * (z1 - z0), run[j]
    thing = put('Stor', grid_mesh('Stor', grid, attributes={'tesut': ('FLOAT_VECTOR', weave)}), collection('Camera'), [M.linen('stor', color, scale=900.0, through=0.35)])
    solid = thing.modifiers.new('grosime', 'SOLIDIFY')
    solid.thickness, solid.offset = 0.002, 0
    side.box('Sina stor', (0.004, top - 0.012, z0), (0.034, top + 0.018, z1), collection('Camera'), M.lacquer('sina stor', color, 0.6), 0.004)
    return thing


def tiles(x0, z0, x1, z1, size=0.30, angle=45.0, colors=('#e3d9c8', '#b9a78c'), joint=0.0025, key='placa'):
    """podea de piatra in tabla de sah: placi separate, fiecare cu nuanta si asezarea ei, rost ingust"""
    cx, cz, reach = (x0 + x1) / 2, (z0 + z1) / 2, math.hypot(x1 - x0, z1 - z0) / 2 + size
    ca, sa, n = math.cos(math.radians(angle)), math.sin(math.radians(angle)), int(reach / size) + 1
    base_v, base_n, _ = rounded_box((size - joint, size - joint, 0.010), 0.0012, 1)
    verts, normals, place, tone, kind, edges = [], [], [], [], [], []
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            mx, mz = i * size, j * size
            gx, gz = cx + mx * ca - mz * sa, cz + mx * sa + mz * ca
            if not (x0 - size < gx < x1 + size and z0 - size < gz < z1 + size):
                continue
            tag = f'{key}/{i}/{j}'
            local = base_v - np.array([(size - joint) / 2, (size - joint) / 2, 0.010])
            tip = np.array([span(tag, 1, -0.0012, 0.0012), span(tag, 2, -0.0012, 0.0012)])
            bx, bz = gx + local[:, 0] * ca - local[:, 1] * sa, gz + local[:, 0] * sa + local[:, 1] * ca
            verts.append(np.stack([bx, -bz, local[:, 2] + local[:, :2] @ tip + span(tag, 3, -0.0002, 0.0002)], axis=-1))
            normals.append(np.stack([base_n[:, 0] * ca - base_n[:, 1] * sa - tip[0], -(base_n[:, 0] * sa + base_n[:, 1] * ca) - tip[1], base_n[:, 2]], axis=-1))
            place.append(np.stack([base_v[:, 0] + span(tag, 4, 0, 40), base_v[:, 1] + span(tag, 5, 0, 40), base_v[:, 2]], axis=-1))
            tone.append(np.full(len(base_v), rnd(tag, 6)))
            kind.append(np.full(len(base_v), float((i + j) % 2)))
            ends = np.array([(sx * size / 2, sy * size / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))])
            edges.append(np.stack([gx + ends[:, 0] * ca - ends[:, 1] * sa, -(gz + ends[:, 0] * sa + ends[:, 1] * ca), 0 * ends[:, 0]], axis=-1))
    v = np.concatenate(verts).reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3)
    order = np.arange(len(v)).reshape(-1, 3)[:, ::-1].ravel()
    mesh = soup('Placi podea', v, np.concatenate(normals)[order], attributes={'lemn': ('FLOAT_VECTOR', np.concatenate(place)[order]), 'ton': ('FLOAT', np.concatenate(tone)[order]), 'fel': ('FLOAT', np.concatenate(kind)[order])})
    outline(put('Placi podea', mesh, collection('Camera'), [M.floor_tile(*colors)]), lines=edges)
    box('Rost podea', (x0 - 0.5, -0.06, z0 - 0.5), (x1 + 0.5, -0.0012, z1 + 0.5), collection('Camera'), M.paint('rost podea', '#cbbda6', 0.95), 0)
    return len(tone)


def backsplash(low, high, kind='piatra', color='#cfb998'):
    """placarea unui perete (din spate, sau lateral daca e subtire pe x): o placa de piatra sau faianta mica smaltuita"""
    target = collection('Camera')
    if kind == 'piatra':
        return [box('Placare', low, high, target, M.stone('placare', 0.30, 1.3), 0.0012)]
    made, tile, gap, glaze = [], 0.1, 0.0022, M.tile(color)
    along, face = (2, 0) if high[0] - low[0] < 0.05 else (0, 2)
    outer = 1 if low[0] < 1 or face == 2 else 0                # fata vazuta a placilor: spre camera
    for i in range(math.ceil((high[along] - low[along]) / tile)):
        for j in range(math.ceil((high[1] - low[1]) / tile)):
            key = f'faianta/{along}/{i}/{j}'
            a, b = list(low), list(high)
            a[along], b[along] = low[along] + i * tile + gap / 2, min(high[along], low[along] + (i + 1) * tile) - gap / 2
            a[1], b[1] = low[1] + j * tile + gap / 2, min(high[1], low[1] + (j + 1) * tile) - gap / 2
            if b[along] - a[along] < 0.01 or b[1] - a[1] < 0.01:
                continue
            (b if outer else a)[face] += span(key, 1, -0.0008, 0.0008)
            made.append(box('Faianta', a, b, target, glaze, 0.0016, 2))
            made[-1].color = (rnd(key, 5), rnd(key, 6), 0.5, 1)
            made[-1].rotation_euler.rotate_axis('X' if face == 2 else 'Y', span(key, 2, -0.007, 0.007))
            made[-1].rotation_euler.rotate_axis('Y' if face == 2 else 'Z', span(key, 3, -0.007, 0.007))
    a, b = list(low), list(high)
    if outer:
        a[face], b[face] = low[face] - 0.002, high[face] - 0.0022
    else:
        a[face], b[face] = low[face] + 0.0022, high[face] + 0.002
    box('Rost faianta', a, b, target, M.paint('rost faianta', '#d8cab3', 0.95), 0)
    return made
