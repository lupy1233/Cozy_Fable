"""Lavoarul de baie, pe acelasi capat de corp si cu aceeasi baterie: asezat pe blat, incastrat in blat sau dintr-o singura bucata cu blatul.

Cuva e mereu acelasi oval, in acelasi loc: se vede dintr-o privire numai felul in care se leaga de blat."""
import math

import bpy
import numpy as np
from mathutils import Matrix

from kit import materials as M, objects
from kit.appliances import _disc
from kit.core import lathe, room, smooth_curve

from . import woods  # noqa: F401  (stejarul stins al blaturilor)
from .cabinets import short_end
from .shapes import flat, target
from .sinks import steel_tap, window

TOP = dict(wide=0.700, back=-0.245, front=0.240, high=0.225, thick=0.036)         # blatul scurt; `high` = fata lui de sus
OVAL = dict(wide=0.440, deep=0.320, middle=0.022)                                 # gura cuvei
TAP = -0.192                                                                      # locul bateriei, in spatele cuvei


def white(rough=0.10):
    return M.paint('portelan', '#f1eeea', rough, 0.5)


def ellipse(grow=0.0, n=96):
    """conturul gurii, vazut de sus (y = departe de privitor), largit cu `grow` pe latime (pe adancime mai putin: e acelasi oval cu al cuvei)"""
    a, r = np.linspace(0, 2 * math.pi, n, endpoint=False), OVAL['wide'] / 2 + grow
    return np.stack([r * np.cos(a), r * OVAL['deep'] / OVAL['wide'] * np.sin(a) - OVAL['middle']], axis=1)


def top(material, hole=None, radius=0.0025):
    side = TOP['wide'] / 2
    slab = [(-side, -TOP['front']), (side, -TOP['front']), (side, -TOP['back']), (-side, -TOP['back'])]
    flat('Blat', slab, TOP['thick'], material, (0, TOP['high'] - TOP['thick'], 0), radius=radius, grain='x', holes=[] if hole is None else [ellipse(hole)])


def bowl(profile, skin, drain):
    """cuva de rotatie, turtita pana la oval; profilul e dat fata de raza gurii (pe latime) si de fata blatului; drain = inaltimea scurgerii"""
    half, at = OVAL['wide'] / 2, (0, TOP['high'], OVAL['middle'])
    thing = lathe('Lavoar', [(max(half + grow, 0.0), y) for grow, y in profile], target(), skin, at, 160, resample=False)
    thing.matrix_world = Matrix.Translation(room(*at)) @ Matrix.Diagonal((1, OVAL['deep'] / OVAL['wide'], 1, 1))
    valve(TOP['high'] + drain)


def valve(y):
    _disc('Ventil', (0, y, OVAL['middle']), 0.024, 0.0035, M.metal('inox-satinat', 0.18), segments=64)


def arc(x, y, r, start, end, n=10):
    """arc de cerc in profil: centru, raza, unghiuri in grade"""
    return [(x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a))) for a in np.linspace(start, end, n)]


def inside(x, y, deep=0.128):
    """interiorul cuvei, din peretele de la (x, y) pana la scurgere; adanc si rotund, la fel la toate"""
    half, floor = OVAL['wide'] / 2, y - deep
    side = [(x - inward, y - deep * down) for inward, down in ((0.006, 0.28), (0.018, 0.52), (0.040, 0.74), (0.072, 0.90))]
    soft = smooth_curve([(x, y), *side, (x - 0.112, floor + 0.002), (-half * 0.72, floor), (0.024 - half, floor - 0.002)], 8)[1:]
    return [*map(tuple, soft), (-half, floor - 0.002)], floor - 0.002


def around():
    short_end(TOP['wide'], TOP['back'], TOP['front'], TOP['high'] - TOP['thick'], wood='stejar-blat')
    steel_tap((0, TOP['high'], TAP))
    window((0, TOP['high'], 0))


def on_top():
    """lavoarul din kit, ca un vas pus pe blat"""
    top(M.wood('stejar-blat'))
    pot, plug = objects.basin((0, TOP['high'], OVAL['middle']), OVAL['wide'], OVAL['deep'], 0.125)
    pot.data.materials[0], plug.data.materials[0] = white(), M.metal('inox-satinat', 0.18)
    around()
    lever, axis = bpy.data.objects['Baterie maneta'], Matrix.Translation(room(0, 0, TAP))       # maneta trece in stanga, altfel capatul ei iese de dupa vas
    lever.matrix_world = axis @ Matrix.Rotation(math.pi, 4, 'Z') @ axis.inverted() @ lever.matrix_world


def inset():
    """cuva intra in decuparea blatului; marginea ei sta pe blat"""
    top(M.wood('stejar-blat'), hole=0.006)
    down, drain = inside(0.0, 0.004)
    bowl([(0.026, 0.0002), (0.026, 0.004), *arc(0.018, 0.005, 0.008, 0, 90), *arc(0.010, 0.003, 0.010, 90, 180), *down], white(), drain)
    around()


def integrated():
    """blatul si cuva sunt o singura piesa alba: marginea curge in cuva, fara rost"""
    skin = white(0.22)
    top(skin, hole=0.028, radius=0.0035)
    down, drain = inside(0.0, -0.022)
    lip = [(0.050, -0.00012), (0.036, -0.00001), (0.022, 0.00010)]              # intra in blat aproape paralel cu fata lui, deci nu ramane nicio linie
    bowl([*lip, *arc(0.022, -0.0219, 0.022, 90, 180)[1:], *down], skin, drain)
    around()


VIEW = dict(view='blat', elevation=38, strength=0.55, cast_size=1.12, reach=0.10)
PICTURES = {'basin-on-top': (on_top, VIEW), 'basin-inset': (inset, VIEW), 'basin-integrated': (integrated, VIEW)}
