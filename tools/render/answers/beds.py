"""Salteaua: 120 x 200, din familia celor vechi (mattress-90 / 140), si lungimea saltelei, cu cota de nuc pe latura lunga."""
import math

import numpy as np
from mathutils import Matrix

from kit import materials as M
from kit.core import room, srgb

from . import looks  # noqa: F401  (nucul cald)
from .shapes import flat, oblong
from .upholstery import cord, depth, frame, outline, patch, rings

HIGH, CORNER, PIPE = 0.212, 0.080, 0.0078          # inaltimea la cusatura de sus, raza coltului, raza snurului
CELL, SWAY, PUFF = (0.345, 0.333), 0.066, 0.032    # matlasarea masurata pe mattress-140.png: ochiul, cat serpuieste cusatura, cat se umfla


@M.once
def knit(name='tricot alb', color='#ecebea'):
    """tricotul alb de pe fata saltelei: coaste marunte, de-a latul"""
    t = M.Tree(name)
    at = t.attribute('tesut')
    x = t.new('ShaderNodeSeparateXYZ', [at])
    z = x.node.outputs[1]
    rib = t.math('SINE', t.math('MULTIPLY', z, 2 * math.pi / 0.0115))
    cross = t.math('SINE', t.math('MULTIPLY', x, 2 * math.pi / 0.0090))
    fuzz = t.noise(at, scale=420, detail=2)
    skin = t.math('ADD', t.math('MULTIPLY', rib, 0.5), t.math('ADD', t.math('MULTIPLY', cross, 0.25), fuzz))
    base = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: t.linear(skin, -0.6, 1.4, 0.93, 1.02), 3: 1.0, 4: srgb(color)})
    return t.surface(Base_Color=base, Roughness=0.95, Specular_IOR_Level=0.15, Normal=t.bump(skin, 0.0012, 0.55))


def quilt(x, z):
    """cusaturi serpuite in lungul saltelei, care inchid ochiuri ca frunza: 0 pe cusatura, 1 in mijlocul ochiului"""
    half, turn = CELL[0] / 2, 2 * np.pi * z / CELL[1]
    wave = SWAY * (np.cos(turn) - 0.07 * np.cos(3 * turn)) / 0.93
    steep = np.sqrt(1 + (SWAY * 2 * np.pi / CELL[1] * (np.sin(turn) - 0.21 * np.sin(3 * turn)) / 0.93) ** 2)
    first, out = np.floor(x / half - 0.5), 1.0
    for n in (first - 1, first, first + 1, first + 2):
        far = np.abs(x - (n + 0.5) * half - np.where(n % 2 == 0, wave, -wave)) / steep
        out = out * (0.50 * (1 - np.exp(-far / 0.0100)) + 0.50 * (1 - (1 - np.clip(far / 0.080, 0, 1)) ** 2))
    return out


def mattress(wide, deep, along='z'):
    """salteaua, cu mijlocul in origine; along = axa lungimii ei (matlasarea se intoarce odata cu ea)"""
    X, Z, _ = rings(wide, deep, CORNER, 0.0042)
    near = depth(X, Z, wide, deep, CORNER)
    x, z = (X, Z) if along == 'z' else (Z, X)
    fade = 1 - (1 - np.clip(near / 0.12, 0, 1)) ** 2            # spre margine perna scade incet, ca snurul din spate sa ramana la vedere
    Y = HIGH + (0.012 + PUFF * quilt(x, z)) * fade
    patch('Fata saltea', np.stack([X, Y, Z], axis=-1), knit(), {'tesut': ('FLOAT_VECTOR', np.stack([x, z, 0 * x], axis=-1))})

    ring = outline(wide, deep, CORNER, 0.0045)
    p, out, s = ring
    linen, piping = M.linen('banda saltea', '#c9bbab', '#85776a', 330.0, slub=0.7), M.linen('snur saltea', '#c6baab', None, 420.0, slub=0.3)
    count = round(s[-1] / 0.088)                               # canalele benzii: cusaturi drepte, de sus pana jos
    far = np.abs(s / s[-1] * count - np.round(s / s[-1] * count)) * s[-1] / count
    t = np.linspace(0, 1, 40)
    grid = np.empty((len(p), len(t), 3))
    bulge = 0.0125 * (1 - np.exp(-far / 0.0075))[:, None] * np.sin(np.pi * t[None]) ** 0.40 - 0.0020
    for i in (0, 1):
        grid[..., 2 * i] = p[:, None, i] + out[:, None, i] * bulge
    grid[..., 1] = 0.010 + (HIGH - 0.010) * t[None]
    S, T = np.meshgrid(s, t * HIGH, indexing='ij')
    dark = np.exp(-(far / 0.0042) ** 2)[:, None] * 0.50 * np.ones_like(T)
    patch('Banda saltea', grid, linen, {'tesut': ('FLOAT_VECTOR', np.stack([S, T, 0 * S], axis=-1)), 'dunga': ('FLOAT', dark)})
    for y in (PIPE + 0.001, HIGH + 0.002):
        grid, s, r = cord(ring, y, PIPE, 20, 0.002)
        S, R = np.meshgrid(s, r, indexing='ij')
        patch('Snur saltea', grid, piping, {'tesut': ('FLOAT_VECTOR', np.stack([S, R, 0 * S], axis=-1))})


# ------------------------------------------------------------------ cota de nuc
def pen(path, width):
    """conturul unei dungi de latime data pe o linie franta: coltul e ascutit inauntru si rotund in afara, capetele sunt rotunde"""
    p, half = np.asarray(path, dtype=float), width / 2
    way = np.diff(p, axis=0)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    left = np.stack([-way[:, 1], way[:, 0]], axis=1)

    def arc(centre, a, b, sign):                              # de la directia a la directia b, ocolind in sensul `sign`
        start = math.atan2(a[1], a[0])
        sweep = (math.atan2(b[1], b[0]) - start) * sign % (2 * math.pi)
        return [centre + half * np.array([math.cos(start + sign * sweep * k), math.sin(start + sign * sweep * k)]) for k in np.linspace(0, 1, 2 + int(sweep / 0.13))]

    def edge(q, side):
        out = [q[0] + side[0] * half]
        for i in range(1, len(q) - 1):
            a, b = side[i - 1], side[i]
            bend = a[0] * b[1] - a[1] * b[0]
            if bend < -1e-3 and a @ b < 0.98:                  # partea din afara a coltului
                out += arc(q[i], a, b, -1)
            else:
                out.append(q[i] + (a + b) * half / (1 + a @ b))
        return [*out, q[-1] + side[-1] * half]
    there, back = edge(p, left), edge(p[::-1], -left[::-1])
    return np.array([*there, *arc(p[-1], left[-1], -left[-1], -1)[1:-1], *back, *arc(p[0], -left[0], left[0], -1)[1:-1]])


def digit(name, bold):
    """conturul unei cifre inalte de 1, cu mijlocul bazei in origine: contur, gauri, latime"""
    r, low = 0.215, bold / 2
    top = 1 - low - r
    turn = lambda x, y, radius, a, b: [(x + radius * math.cos(k), y + radius * math.sin(k)) for k in np.radians(np.linspace(a, b, 48))]
    if name == '0':
        ring = lambda grow: oblong(2 * r + grow, 1 - bold + grow, r + grow / 2, 24, 4) + [0, 0.5]
        return ring(bold), [ring(-bold)[::-1]], 2 * r + bold
    if name == '1':
        return pen([(-0.125, 1 - low - 0.155), (0.055, 1 - low), (0.055, low)], bold), [], 0.34 + bold * 0.6
    if name == '2':
        return pen([*turn(0, top, r, 170, -40), (-r + 0.005, low), (r + 0.015, low)], bold), [], 2 * r + bold
    tail = math.radians(-52)                                    # 9: un cerc si o coada, arc dintr-un cerc mai mare, tangent la el in dreapta
    big = (low - top) / math.sin(tail)
    far, inner, disc = big - r, big - low, r + low
    x = (inner ** 2 - disc ** 2 - far ** 2) / (2 * far)         # unde iese coada din cerc
    meet = -math.acos(x / disc)
    leave = math.atan2(disc * math.sin(meet), x + far)
    around = [(disc * math.cos(a), top + disc * math.sin(a)) for a in np.linspace(0, 2 * math.pi + meet, 72)]
    down = [(-far + inner * math.cos(a), top + inner * math.sin(a)) for a in np.linspace(leave, tail, 24)[1:]]
    end = np.array([-far + big * math.cos(tail), top + big * math.sin(tail)])
    cap = [end + low * np.array([math.cos(a), math.sin(a)]) for a in np.linspace(tail - math.pi, tail, 16)[1:-1]]
    up = [(-far + (big + low) * math.cos(a), top + (big + low) * math.sin(a)) for a in np.linspace(tail, 0, 40)[:-1]]
    return np.array([*around, *down, *cap, *up]), [np.array([((r - low) * math.cos(a), top + (r - low) * math.sin(a)) for a in np.linspace(0, -2 * math.pi, 49)[:-1]])], 2 * r + bold


def number(text, high, at, wood, bold=0.165, thick=0.050, scale=2.2):
    """numarul culcat, citit de la stanga la dreapta; `at` = mijlocul bazei lui. Cifrele se fac mici si se maresc, ca fibra nucului sa fie cea din firm-decides.png"""
    shapes, unit = [digit(c, bold) for c in text], high / scale
    gap = 0.085
    x = -(sum(w for *_, w in shapes) + gap * (len(text) - 1)) / 2
    for contour, holes, wide in shapes:
        thing = flat('Cifra', np.asarray(contour) * unit, thick / scale, wood, radius=0.0042, holes=[np.asarray(h) * unit for h in holes])
        thing.matrix_world = Matrix.Translation(room(*at)) @ Matrix.Scale(scale, 4) @ Matrix.Translation(((x + wide / 2) * unit, 0, thick / scale / 2))
        x += wide + gap


def length(text, long, full=2.0, deep=1.30):
    """salteaua cu latura lunga spre privitor si cota pe ea, din capat in capat"""
    mattress(long, deep, 'x')
    lift, wood = HIGH + 0.012 + PUFF * 0.88, M.wood('nuc-cald')
    z, end, wide = deep / 2 - 0.215, long / 2, 0.030
    flat('Linie cota', [(-end + wide, -wide / 2), (end - wide, -wide / 2), (end - wide, wide / 2), (-end + wide, wide / 2)], 0.024, wood, (0, lift, z), radius=0.005, grain='x')
    for x in (-end + wide / 2 + 0.004, end - wide / 2 - 0.004):
        flat('Capat cota', [(-wide / 2, -0.095), (wide / 2, -0.095), (wide / 2, 0.095), (-wide / 2, 0.095)], 0.030, wood, (x, lift, z), radius=0.006)
    number(text, 0.56, (0, lift, z - 0.120), wood)
    p, _, _ = outline(full, deep, CORNER, 0.05)                                       # acelasi cadru la amandoua: capatul din stanga sta pe loc
    frame([(x + (full - long) / 2, y, z) for y in (0.0, HIGH) for x, z in p])


# lumina vine din spate-stanga, ca pernitele matlasate sa se vada umflate, nu scobite
SEEN = dict(view='placa', azimuth=-25, elevation=37, away=2.15, key_at=(-136, 58), key=0.72, sky=0.40, fill=0.23, cast_at=(128, 62), fill_box=(0.90, 0.80), shift=(0.004, 0.0), strength=0.70)
SIDE = dict(view='placa', azimuth=27, elevation=42, away=3.0, key_at=(-125, 58), key=0.72, fill=0.12)
PICTURES = {'mattress-120': (lambda: mattress(1.20, 2.00), SEEN), 'mattress-length-200': (lambda: length('200', 2.0), SIDE), 'mattress-length-190': (lambda: length('190', 1.78), SIDE)}
