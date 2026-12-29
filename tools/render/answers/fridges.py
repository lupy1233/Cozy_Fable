"""Frigiderul: ascuns intr-un corp inalt de mobilier, cu usa deschisa si lumina aprinsa, sau de sine statator, la vedere. Aceeasi marime si aceeasi camera."""
import math

import bpy
from mathutils import Matrix

from kit import light, materials as M, objects, props
from kit.appliances import _disc
from kit.core import box, room, srgb, tube

from . import looks, woods  # noqa: F401  (inoxul satinat, stejarul stins)
from .shapes import target

WIDE, HIGH, DEEP = 0.620, 2.020, 0.600


def bar(x, y0, y1, z, metal, thick=0.0085, reach=0.042):
    """maner bara, in picioare, pe doi montanti"""
    tube('Maner', [(x, y0, z + reach), (x, y1, z + reach)], thick, target(), metal, 28)
    for y in (y0 + 0.045, y1 - 0.045):
        tube('Montant', [(x, y, z - 0.002), (x, y, z + reach)], thick * 0.72, target(), metal, 20)


def swing(things, x, z, turn):
    """deschide usa: rotire in jurul muchiei din stanga (balamaua la x, z), spre privitor"""
    turned = Matrix.Translation(room(x, 0, z)) @ Matrix.Rotation(math.radians(-turn), 4, 'Z') @ Matrix.Translation(room(-x, 0, -z))
    for thing in things:
        thing.matrix_world = turned @ thing.matrix_world


def inside(x, low, high, back, front):
    """interiorul luminat: cuva alba, trei rafturi de sticla, sertarul de legume si cateva lucruri linistite pe ele"""
    white, glass = M.paint('cuva frigider', '#fbfaf7', 0.35), M.sheet_glass('raft', '#f1f3f0')
    t = 0.030
    box('Spate cuva', (-x, low, back), (x, high, back + 0.010), target(), white, 0.001)
    for s in (-1, 1):
        box('Perete cuva', (min(s * x, s * (x - t)), low, back), (max(s * x, s * (x - t)), high, front), target(), white, 0.007, 5)
    box('Tavan cuva', (-x, high - t, back), (x, high, front), target(), white, 0.007, 5)
    box('Podea cuva', (-x, low, back), (x, low + t, front), target(), white, 0.007, 5)
    x -= t
    steps = [low + 0.330, low + 0.610, low + 0.880]
    rim = M.paint('muchie raft', '#dfe1de', 0.25)
    for y in steps:
        box('Raft', (-x, y - 0.0025, back + 0.012), (x, y + 0.0025, front - 0.060), target(), glass, 0.0005, 1)
        box('Muchie raft', (-x, y - 0.007, front - 0.064), (x, y + 0.006, front - 0.052), target(), rim, 0.003, 4)
    drawer = M.paint('sertar legume', '#ebedea', 0.22)
    box('Sertar legume', (-x + 0.010, low + t + 0.008, back + 0.030), (x - 0.010, low + 0.255, front - 0.050), target(), drawer, 0.012, 5)
    box('Prindere sertar', (-0.090, low + 0.205, front - 0.052), (0.090, low + 0.222, front - 0.044), target(), M.paint('prindere sertar', '#c3c9c6', 0.4), 0.004, 4)
    z = (back + front) / 2 + 0.030
    props.fruit_bowl((-0.075, steps[0] + 0.003, z + 0.01))
    objects.canister((0.130, steps[0] + 0.003, z - 0.02), 0.050, 0.120, '#e8dfd1', 'stejar-blat')
    objects.casserole((0.070, steps[1] + 0.003, z), 0.092, 0.098, '#d9c9ae')
    props.bowls((-0.130, steps[1] + 0.003, z + 0.02), 3, 0.066, '#f1ece3')
    props.plates((-0.080, steps[2] + 0.003, z), 4, 0.100, '#f1ece3')
    objects.canister((0.110, steps[2] + 0.003, z), 0.044, 0.105, '#cfc0a8', 'stejar-blat')
    # lumina: becul din tavan si o lumina lina din dreptul usii, ca sa fie luminate la fel toate rafturile
    light.area('Lumina frigider', (0, high - t - 0.006, front - 0.110), (0, -1, -0.10), (0.36, 0.14), 0.45, '#fffdf9', glossy=False)
    light.area('Lumina din usa', (0, (low + high) / 2, front + 0.010), (0, 0.0, -1), (2 * x - 0.02, high - low - 0.10), 1.25, '#fffdf9', glossy=False)
    box('Bec', (-0.150, high - t - 0.004, front - 0.190), (0.150, high - t + 0.001, front - 0.130), target(), M.glow('bec frigider', '#fffdf6', 1.6), 0.001, 1)


def built_in(opened=102):
    """corpul inalt de mobilier; usa de sus, cu frontul de stejar prins pe usa frigiderului, e deschisa"""
    oak, white, brass = M.wood('stejar-blat'), M.lacquer('corp alb', '#f3f0ea', 0.45), M.metal('alama', 0.28)
    x, z, t, split, foot = WIDE / 2, DEEP / 2, 0.020, 0.760, 0.080
    for s in (-1, 1):
        box('Lateral', (min(s * x, s * (x - t)), 0, -z), (max(s * x, s * (x - t)), HIGH, z - 0.0215), target(), oak, 0.0015, grain='y')
    box('Capac', (-x + t, HIGH - t, -z), (x - t, HIGH, z - 0.0215), target(), oak, 0.0015, grain='x')
    box('Spate', (-x + t, foot, -z), (x - t, HIGH - t, -z + 0.010), target(), white, 0.001)
    box('Soclu', (-x + t, 0, z - 0.085), (x - t, foot, z - 0.067), target(), oak, 0.001, grain='x')
    box('Polita', (-x + t, split - 0.024, -z + 0.010), (x - t, split - 0.002, z - 0.0215), target(), white, 0.001)
    box('Umbra corp', (-x + t, foot, z - 0.045), (x - t, split - 0.026, z - 0.040), target(), M.paint('umbra corp', '#8d877e', 0.8), 0.0005, 1)
    box('Front', (-x + 0.0015, foot + 0.004, z - 0.0200), (x - 0.0015, split - 0.0015, z), target(), oak, 0.0018, grain='y')
    bar(x - 0.052, split - 0.330, split - 0.060, z, brass, 0.0062, 0.034)
    inside(x - t - 0.006, split + 0.012, HIGH - t - 0.010, -z + 0.014, z - 0.075)
    before = {o.name for o in bpy.data.objects}
    box('Front', (-x + 0.0015, split + 0.0015, z - 0.0200), (x - 0.0015, HIGH - 0.0015, z), target(), oak, 0.0018, grain='y')
    shell, bin_ = M.paint('usa frigider', '#f7f5f1', 0.35), M.paint('raft usa', '#e9ebe8', 0.22)
    low, high, d = split + 0.030, HIGH - 0.034, z - 0.0205
    box('Usa frigider', (-x + 0.028, low, d - 0.036), (x - 0.028, high, d), target(), shell, 0.008, 5)
    for y in (low + 0.070, low + 0.480, low + 0.850):
        box('Raft usa', (-x + 0.062, y, d - 0.128), (x - 0.062, y + 0.012, d - 0.034), target(), bin_, 0.004, 4)
        box('Raft usa', (-x + 0.062, y, d - 0.128), (x - 0.062, y + 0.082, d - 0.116), target(), bin_, 0.005, 4)
        for s in (-1, 1):
            box('Raft usa', (min(s * (x - 0.062), s * (x - 0.074)), y, d - 0.128), (max(s * (x - 0.062), s * (x - 0.074)), y + 0.082, d - 0.034), target(), bin_, 0.005, 4)
    props.bottle((-0.120, low + 0.083, d - 0.078), 0.290, 0.036, '#5d6a45')
    props.bottle((-0.030, low + 0.083, d - 0.078), 0.270, 0.036, '#8b6a3c')
    box('Lapte', (0.075, low + 0.083, d - 0.112), (0.145, low + 0.300, d - 0.044), target(), M.paint('cutie lapte', '#f2ede4', 0.5), 0.004, 4)
    for i, tone in enumerate(('#d8c6a6', '#c9b28c')):
        objects.canister((-0.090 + 0.105 * i, low + 0.493, d - 0.080), 0.036, 0.085, tone, 'stejar-blat')
    swing([o for o in bpy.data.objects if o.name not in before], -x + 0.002, z - 0.002, opened)


@M.once
def brushed(wide, color='#c9c8c6'):
    """inoxul periat al usilor: linii fine, culcate, si o trecere lina de la stanga luminata spre dreapta"""
    t = M.Tree('Inox periat')
    at = t.object_coords()
    across = t.new('ShaderNodeSeparateXYZ', [at])
    lines = t.math('ADD', t.math('MULTIPLY', t.noise(t.scaled(at, 1.1, 190, 190), detail=2, rough=0.6), 0.6), t.math('MULTIPLY', t.noise(t.scaled(at, 2.3, 620, 620), detail=1), 0.4))
    tone = t.math('MULTIPLY', t.linear(across, 0.0, wide, 1.10, 0.80), t.linear(lines, 0.3, 0.7, 0.965, 1.035))
    skin = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: tone, 3: 1.0, 4: srgb(color)})
    return t.surface(Base_Color=skin, Metallic=1.0, Roughness=t.linear(lines, 0.3, 0.7, 0.27, 0.35))


def freestanding():
    """frigiderul de inox, singur: doua usi cu manere lungi, laterale deschise, picioare"""
    steel, side, dark = M.metal('inox-satinat', 0.30), M.lacquer('lateral frigider', '#e9e6e1', 0.42), M.paint('garnitura', '#55514c', 0.7)
    x, z, high, foot, split, door = WIDE / 2, DEEP / 2 + 0.02, HIGH - 0.08, 0.038, 0.700, 0.060
    box('Corp frigider', (-x, foot, -z), (x, high - 0.004, z - door - 0.008), target(), side, 0.006, 5)
    box('Garnitura', (-x + 0.012, foot + 0.012, z - door - 0.010), (x - 0.012, high - 0.016, z - door + 0.002), target(), dark, 0.002)
    for low, top in ((foot + 0.004, split - 0.004), (split + 0.004, high)):
        box('Usa', (-x, low, z - door), (x, top, z), target(), brushed(WIDE), 0.010, 8)
    bar(x - 0.058, split + 0.120, split + 0.700, z, steel, 0.0105, 0.048)
    bar(x - 0.058, split - 0.440, split - 0.080, z, steel, 0.0105, 0.048)
    for sx in (-1, 1):
        for sz in (-z + 0.060, z - 0.110):
            _disc('Picior', (sx * (x - 0.055), 0, sz), 0.024, foot + 0.004, M.paint('picior', '#3b3835', 0.7), segments=32)


VIEW = dict(view='corp', azimuth=35, elevation=9, away=3.4, key_at=(-66, 42), key=0.72, sky=0.40, fill_box=(0.93, 0.90))
PICTURES = {'fridge-built-in': (built_in, VIEW), 'fridge-freestanding': (freestanding, VIEW)}
