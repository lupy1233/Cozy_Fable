"""Obiecte pentru cadrele apropiate: tacamuri si tavita lor, servete, creion, dibluri. Nu sunt din motor."""
import math

import numpy as np
from mathutils import Matrix

from . import materials as M
from .core import box, collection, grid_mesh, lathe, put, rnd, room, span, tube


def target():
    return collection('Decor')


def _swept(name, stations, material, place, around=40):
    """corp subtire tras de-a lungul lui z: stations = (z, y, jumatate de latime, jumatate de grosime, adancitura); adancitura curbeaza sectiunea (caus)"""
    a = np.linspace(0, 2 * math.pi, around, endpoint=False)
    grid = np.zeros((around, len(stations), 3))
    for j, (z, y, w, h, dish) in enumerate(stations):
        c, s = np.cos(a), np.sin(a)
        px = np.sign(c) * np.abs(c) ** 0.85 * w
        py = y + np.sign(s) * np.abs(s) ** 0.8 * h - dish * (1 - np.clip(np.abs(px) / max(w, 1e-6), 0, 1) ** 2)
        grid[:, j] = np.stack([px, np.full(around, -z), py], axis=-1)
    thing = put(name, grid_mesh(name, grid, closed_u=True), target(), [material], place)
    return thing


def _ease(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def _handle(z0, z1, y0, y1, thin, wide, n=26):
    """coada tacamului: subtire la gat, mai lata si rotunjita la capat, usor arcuita"""
    out = []
    for i in range(n):
        t = i / (n - 1)
        end = math.sqrt(max(0.0, 1 - max(0.0, (t - 0.94) / 0.06) ** 2)) if t > 0.94 else 1.0
        w = (thin + (wide - thin) * _ease(t * 1.05) ** 1.3) * max(end, 0.02)
        out.append((z0 + (z1 - z0) * t, y0 + (y1 - y0) * t + 0.0065 * math.sin(math.pi * min(1, t * 1.1)) * (1 - t * 0.4), w, 0.0011 + 0.0004 * t, 0))
    return out


def cutlery(at, kind='lingura', length=0.20, yaw=0.0, roll=0.0, metal='inox', rough=0.15):
    """un tacam culcat, cu varful spre peretele din spate; `at` = mijlocul lui"""
    material, out, L = M.metal(metal, rough), [], length
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(roll), 4, 'Y')
    tip = -L / 2
    if kind == 'lingura':
        bowl = [(tip + 0.062 * L / 0.20 * t, 0.0052 + 0.0022 * t, 0.0205 * math.sqrt(max(0.0004, 1 - (2 * t - 1) ** 2)) ** 0.92 * (1 + 0.10 * (0.5 - t)), 0.0008, 0.0072 * max(0.0, 1 - (2 * t - 1) ** 2) ** 0.7) for t in np.linspace(0, 0.93, 26)]
        out.append(_swept('Lingura', bowl + _handle(tip + 0.066 * L / 0.20, L / 2, 0.0078, 0.0016, 0.0030, 0.0092), material, place))
    elif kind == 'furculita':
        for k in range(4):
            x = (k - 1.5) * 0.0064
            tine = [(tip + 0.047 * L / 0.20 * t, 0.0032 + 0.0050 * t - 0.0030 * math.sin(math.pi * t), 0.0004 + 0.00125 * min(1, t * 5), 0.0005 + 0.0005 * min(1, t * 4), 0) for t in np.linspace(0, 1, 14)]
            out.append(_swept('Dinte furculita', tine, material, place @ Matrix.Translation((x * 1.0, 0, 0)), 14))
        palm = [(tip + (0.044 + 0.028 * t) * L / 0.20, 0.0080 - 0.0004 * t, 0.0112 * (1 - _ease(t) * 0.72), 0.00095, 0.0014 * (1 - t)) for t in np.linspace(0, 1, 12)]
        out.append(_swept('Furculita', palm + _handle(tip + 0.074 * L / 0.20, L / 2, 0.0076, 0.0016, 0.0031, 0.0092), material, place))
    else:
        blade = [(tip + 0.105 * L / 0.22 * t, 0.0022 + 0.0018 * t, 0.0098 * min(1.0, 0.10 + math.sqrt(min(1, t * 5)) * 0.92) * (1 - 0.10 * t), 0.0007 + 0.0006 * t, 0) for t in np.linspace(0, 1, 22)]
        grip = [(tip + (0.105 + (L * 1.0 - 0.105) * t), 0.0040, (0.0072 + 0.0024 * _ease(t)) * (math.sqrt(max(0.0, 1 - max(0, (t - 0.94) / 0.06) ** 2)) if t > 0.94 else 1), 0.0030 - 0.0004 * t, 0) for t in np.linspace(0.02, 1, 24)]
        out.append(_swept('Cutit', blade + grip, material, place))
    return out


def cutlery_tray(at, width=0.30, depth=0.33, height=0.046, wood='stejar', seed='tacamuri', kinds=('furculita', 'cutit', 'lingura'), count=5, metal='inox', rough=0.24, back=0.0):
    """tavita de lemn cu trei despartituri si tacamurile in ele; `at` = mijlocul ei, pe fundul sertarului"""
    x, y, z = at
    t, out, m = 0.009, [], M.wood(wood)
    x0, x1, z0, z1 = x - width / 2, x + width / 2, z - depth / 2, z + depth / 2
    out.append(box('Tavita tacamuri', (x0, y, z0), (x1, y + 0.005, z1), target(), m, 0.0008, grain='z'))
    for a, b in ((x0, x0 + t), (x1 - t, x1)):
        out.append(box('Tavita tacamuri', (a, y, z0), (b, y + height, z1), target(), m, 0.0016, grain='z'))
    for a, b in ((z0, z0 + t), (z1 - t, z1)):
        out.append(box('Tavita tacamuri', (x0 + t, y, a), (x1 - t, y + height, b), target(), m, 0.0016, grain='x'))
    n = len(kinds)
    room_ = (width - 2 * t - (n - 1) * 0.007) / n
    for i, kind in enumerate(kinds):
        a = x0 + t + i * (room_ + 0.007)
        if i:
            out.append(box('Tavita tacamuri', (a - 0.007, y + 0.005, z0 + t), (a, y + height * 0.86, z1 - t), target(), m, 0.0012, grain='z'))
        length = {'furculita': 0.20, 'cutit': 0.222, 'lingura': 0.198}[kind]
        for j in range(count):
            k = f'{seed}/{kind}/{j}'
            layer, lane = j // 3, (j % 3) - (1 if j < 3 else 0.5)
            out += cutlery((a + room_ / 2 + lane * room_ * 0.27 + span(k, 1, -0.003, 0.003), y + 0.0062 + layer * 0.0075, z + span(k, 2, -0.018, 0.018) + 0.012 - back), kind, length, yaw=span(k, 3, -4, 4) + (3 if layer else 0), roll=span(k, 4, -5, 5), metal=metal, rough=rough)
    return out


def napkins(at, size=(0.21, 0.21), colors=('#e9dfce', '#cdb892', '#e9dfce', '#a98a66'), seed='servete', yaw=0.0, stripe='#8a5f3d'):
    """servete de in impaturite in patru, in teanc; `at` = mijlocul teancului, jos"""
    from .soft import cushion
    out, y = [], at[1]
    for i, color in enumerate(colors):
        k = f'{seed}/{i}'
        cloth = M.linen('servet ' + color, color, stripe if i == len(colors) - 1 and stripe else None, scale=900.0, slub=0.9)
        for j in range(4):                                     # patru straturi la fiecare servet
            t = span(k, j, 0.0022, 0.0030)
            slip = 0.0016 * j
            out += cushion('Servet', (size[0] - slip + span(k, 20 + j, -0.001, 0.001), t, size[1] - slip), cloth, (at[0] + span(k, 5, -0.004, 0.004), y + t / 2, at[2] + span(k, 6, -0.004, 0.004)), yaw=yaw + span(k, 7, -2.2, 2.2), round_v=0.7, round_h=0.07, soft=0.0011, seed=k + str(j), nu=120, nv=16)
            y += t * 0.94
        y += 0.0004
    return out


def pencil(at, yaw=0.0, length=0.168, color='#2c211a', band='alama'):
    """creion hexagonal, ascutit, culcat; `at` = mijlocul lui pe suprafata"""
    r, out = 0.0036, []
    place = Matrix.Translation(room(at[0], at[1] + r * 0.88, at[2])) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')

    def prism(name, x0, x1, r0, r1, material, sides=6, turn=math.pi / 6):
        a = np.linspace(0, 2 * math.pi, sides, endpoint=False) + turn
        ring = [(x0, 0.0), (x0, r0), (x1, r1), (x1, 0.0)]
        grid = np.zeros((sides, 4, 3))
        for j, (x, rad) in enumerate(ring):
            grid[:, j] = np.stack([np.full(sides, x), np.cos(a) * rad, np.sin(a) * rad], axis=-1)
        thing = put(name, grid_mesh(name, grid, closed_u=True, smooth=sides > 8), target(), [material], place)
        bevel = thing.modifiers.new('muchii', 'BEVEL')
        bevel.width, bevel.segments, bevel.limit_method = 0.00035, 2, 'ANGLE'
        out.append(thing)
    h = length / 2
    paint = M.paint('vopsea creion ' + color, color, 0.32, 0.5)
    prism('Creion', -h + 0.010, h - 0.021, r, r, paint)
    prism('Inel creion', -h + 0.004, -h + 0.0102, r * 1.02, r * 1.02, M.metal(band), 32)
    prism('Capat creion', -h, -h + 0.0042, r * 0.86, r * 0.98, paint, 32)
    prism('Lemn creion', h - 0.0212, h - 0.0045, r * 0.985, 0.00115, M.wood('stejar', 'obiect'), 32)
    prism('Mina creion', h - 0.0047, h, 0.00118, 0.00022, M.paint('mina', '#2b2928', 0.38, 0.5), 24)
    return out


def dowels(at, spots, radius=0.004, length=0.035):
    """dibluri de fag aruncate pe masa: spots = [[dx, dz, grade], ...] fata de `at`"""
    out, wood = [], M.wood('stejar', 'obiect')
    for dx, dz, yaw in spots:
        a, x, z, y = math.radians(yaw), at[0] + dx, at[2] + dz, at[1] + radius
        ux, uz, h = math.cos(a), -math.sin(a), length / 2
        path = [(x + ux * s, y, z + uz * s) for s in (-h, -h + 0.0012, -h + 0.0024, h - 0.0024, h - 0.0012, h)]
        n = len(path) - 1
        out.append(tube('Diblu', path, radius, target(), wood, 28, taper=lambda t: 0.80 if t in (0, 1) else 0.93 if abs(t - 0.5) > 0.5 - 1.5 / n else 1.0))
    return out
