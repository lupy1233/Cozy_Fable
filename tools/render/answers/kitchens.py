"""Bucataria din kitchen-layout-straight.png fara randul de sus: aceleasi corpuri, acelasi blat, acelasi unghi; peretele de deasupra ramane liber."""
import numpy as np

from kit import appliances, materials as M
from kit.core import box

from . import looks, woods  # noqa: F401  (inoxul satinat, stejarul stins)
from .shapes import flat, oblong, target, vessel
from .sinks import steel_tap

COLUMNS = (('sertare', 0.60), ('chiuveta', 0.80), ('cuptor', 0.60), ('sertare', 0.60))
HIGH, DEEP, TOP, PLINTH, GROOVE = 0.900, 0.600, 0.040, 0.100, 0.028          # inaltimea cu blat, adancimea, blatul, soclul, santul de prins cu mana
WIDE = sum(w for _, w in COLUMNS)


def base(wood='stejar-blat'):
    """randul de jos: corpuri de stejar fara manere, chiuveta, plita si cuptorul"""
    oak, dark = M.wood(wood), M.paint('sant', '#80684f', 0.7)
    x0, x1, front, under = -WIDE / 2, WIDE / 2, DEEP / 2, HIGH - TOP
    box('Soclu', (x0 + 0.004, 0, -front), (x1 - 0.004, PLINTH, front - 0.055), target(), oak, 0.0015, grain='x')
    for a, b in ((x0, x0 + 0.020), (x1 - 0.020, x1)):
        box('Lateral', (a, PLINTH, -front), (b, under, front), target(), oak, 0.0015, grain='y')
    box('Umbra fronturilor', (x0 + 0.020, PLINTH, front - 0.050), (x1 - 0.020, under - 0.001, front - 0.034), target(), dark, 0.001)
    box('Spate', (x0 + 0.020, PLINTH, -front), (x1 - 0.020, under - 0.001, -front + 0.010), target(), dark, 0.001)
    top_front = under - GROOVE
    at = x0 + 0.020
    share = (WIDE - 0.040) / WIDE                          # coloanele incap intre cele doua laterale
    places = {}
    for kind, wide in COLUMNS:
        a, b = at + 0.0015, at + wide * share - 0.0015
        middle, at = (a + b) / 2, at + wide * share

        def panel(low, high):
            box('Front', (a, low, front - 0.021), (b, high, front - 0.001), target(), oak, 0.0018, grain='x')
        if kind == 'sertare':
            half = (top_front - PLINTH - GROOVE) / 2
            panel(PLINTH + 0.003, PLINTH + half)
            panel(PLINTH + half + GROOVE, top_front)
        elif kind == 'chiuveta':
            panel(PLINTH + 0.003, top_front)
        else:
            low = under - 0.600
            panel(PLINTH + 0.003, low - 0.004)
            oven((a, low, -front + 0.05), (b, under - 0.004, front + 0.001))
        places[kind] = middle
    x, z, bowl = places['chiuveta'], 0.020, (0.500, 0.400, 0.020)
    slab = [(x0 - 0.002, -front - 0.018), (x1 + 0.002, -front - 0.018), (x1 + 0.002, front), (x0 - 0.002, front)]
    flat('Blat', slab, TOP, oak, (0, under, 0), radius=0.0025, grain='x', holes=[oblong(*bowl) + np.array([[x, -z]])])
    skin = M.paint('cuva taupe', '#b8ac9c', 0.45)
    inside = [(0.012, 0.0002), (0.012, 0.0035), (0.010, 0.0045), (0.001, 0.0045), (-0.001, 0.0025), (-0.002, -0.010), (-0.008, -0.130), (-0.018, -0.155), (-0.038, -0.165)]
    vessel('Cuva', *bowl, [*inside, (None, -0.166, 0.060), (None, -0.168, 0.030), (None, -0.180, 0.030), (0.004, -0.180), (0.004, -0.010)], skin, (x, HIGH, z), drain_at=(0, 0))
    steel_tap((x, HIGH, z - 0.245), 0.95)
    appliances.hob(places['cuptor'], HIGH, front + 0.018, width=0.585, depth=0.505)


def oven(low, high):
    """cuptorul din kit, cu panoul, manerul si butoanele din inox, ca in poza veche"""
    steel = M.metal('inox-satinat', 0.28)
    for part in appliances.oven(low, high, time=''):
        if part.name.split('.')[0] in ('Cuptor panou', 'Cuptor maner', 'Cuptor montant', 'Cuptor buton', 'Cuptor inel'):
            part.data.materials[0] = steel


def wall(high=2.12, color='#ece7de'):
    """bucata de perete din spate, goala"""
    box('Perete', (-WIDE / 2, 0, -DEEP / 2 - 0.022), (WIDE / 2, high, -DEEP / 2 - 0.0005), target(), M.lacquer('perete', color, 0.8), 0.002)


def straight():
    base()
    wall()


VIEW = dict(view='corp', azimuth=24, elevation=27, away=5.4, key_at=(-60, 48), key=0.66, sky=0.42, fill_box=(0.855, 0.84))
PICTURES = {'kitchen-no-wall-cabinets': (straight, VIEW)}
