"""Raspunsul "Nu stiu, vreau recomandarea firmei": tablita crem din altul.png, cu un semn de intrebare din nuc si metrul tamplarului."""
import math

import numpy as np

from kit import materials as M
from kit.appliances import _disc
from kit.props import circle, rounded

from . import looks  # noqa: F401  (nucul cald si stejarul deschis)
from .shapes import flat, stroke

WIDE, LONG, THICK = 0.300, 0.369, 0.078          # masurate pe altul.png


def question(height, at, thick=0.016, wood=None, bold=0.150):
    """semnul de intrebare, taiat din aceeasi scandura: un arc mare, o intoarcere lina spre codita si punctul; bold = grosimea dungii, din inaltime"""
    big, small, top = 0.210, 0.150, 0.925 - 0.210          # raza arcului mare, raza intoarcerii, centrul arcului mare
    drop = top - math.sqrt((big + small) ** 2 - small ** 2)
    turn = math.degrees(math.atan2(drop - top, small))
    path = [(big * math.cos(math.radians(a)), top + big * math.sin(math.radians(a))) for a in np.linspace(196, turn, 60)]
    path += [(small + small * math.cos(math.radians(a)), drop + small * math.sin(math.radians(a))) for a in np.linspace(180 + turn, 180, 24)[1:]]
    path += [(0, y) for y in np.linspace(drop, 0.335, 6)[1:]]
    place = np.array([[0, -height / 2]])
    out = [flat('Semn', stroke(np.array(path) * height, bold * height) + place, thick, wood, at, radius=0.0042)]
    out.append(flat('Semn', np.array(circle(bold * 0.63 * height, 0, bold * 0.63 * height, 64)) + place, thick, wood, at, radius=0.0042))
    return out


def rule(joints, layers=None, wide=0.026, thick=0.0060, at=(0, 0, 0), wood=None, ink=None, brass=None, step=0.0165):
    """metrul pliant: segmente de lemn prinse cap la cap cu nituri; joints = [(x, y)] vazute de sus, layers = randul fiecarui segment (unul peste altul)"""
    layers = layers or list(range(len(joints) - 1))
    for i, (a, b) in enumerate(zip(joints[:-1], joints[1:])):
        a, b = np.array(a), np.array(b)
        long, yaw = float(np.linalg.norm(b - a)) + wide, math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
        contour = [(x + long / 2 - wide / 2, y - wide / 2) for x, y in rounded(long, wide, wide * 0.42)]
        base = (at[0] + a[0], at[1] + layers[i] * thick, at[2] - a[1])
        flat('Metru', contour, thick, wood, base, yaw, 0.0012, 'x')
        clear = wide * 0.85                                     # langa nituri nu sunt gradatii
        count = max(1, round((long - wide - 2 * clear) / step))
        for k in range(count + 1):
            t, half = clear + k * (long - wide - 2 * clear) / count, 0.0013
            tall = wide * (0.62 if k % 4 == 2 else 0.40)
            mark = [(t - half, wide / 2 - 0.0012), (t - half, wide / 2 - tall), (t + half, wide / 2 - tall), (t + half, wide / 2 - 0.0012)]
            flat('Gradatie', mark, 0.0006, ink, (base[0], base[1] + thick - 0.0004, base[2]), yaw, 0.0001, 'x')
    for i, (x, y) in enumerate(joints):
        near = [layers[k] for k in (i - 1, i) if 0 <= k < len(layers)]
        _disc('Nit', (at[0] + x, at[1] + (max(near) + 1) * thick - 0.0004, at[2] - y), wide * 0.23, 0.0018, brass, segments=32, soft=0.0006)


def undecided(joints=((-0.108, 0.125), (-0.108, -0.140), (0.105, -0.140)), layers=(1, 0), mark=(0.028, 0.030, 0.245), wide=0.026):
    cream = M.lacquer('tablita', '#f6f3ed', 0.55)
    flat('Tablita', [(x, y - LONG / 2) for x, y in rounded(WIDE, LONG, 0.058, steps=20)], THICK, cream, radius=0.011)
    question(mark[2], (mark[0], THICK, -mark[1]), wood=M.wood('nuc-cald'))
    rule(joints, layers, wide, at=(0, THICK, 0), wood=M.wood('stejar-deschis'), ink=M.paint('gradatii', '#4a3323', 0.7), brass=M.metal('alama', 0.28))


PICTURES = {'firm-decides': (undecided, 'placa')}
