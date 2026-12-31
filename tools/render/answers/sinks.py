"""Chiuveta de bucatarie intr-o bucata de blat, pe un capat de corp. Montajul: piesa e taiata in fata ca sa se vada sectiunea, cu marginea pe blat sau
prinsa sub el. Materialul: aceeasi piesa, intreaga, cu cuva din inox, compozit sau ceramica.

Toate imaginile folosesc aceeasi bucata de blat, aceeasi cuva si aceeasi baterie: se schimba doar ce intreaba formularul."""
import math

import numpy as np
from mathutils import Matrix

from kit import appliances, light, materials as M
from kit.appliances import _disc
from kit.core import room, srgb

from .cabinets import short_end
from .looks import quartz
from .shapes import cut, flat, oblong, vessel

CUT = 0.125                                                                       # planul sectiunii (z); ce e in fata lui se arunca
TOP = dict(wide=0.680, back=-0.265, front=0.36, high=0.200, thick=0.056)          # blatul: `high` = fata lui de sus; e gros, ca sa se vada si la 100 px
BOWL = dict(wide=0.470, deep=0.400, corner=0.045, middle=0.030, floor=0.030, sheet=0.0042)
LAP = 0.040                                                                       # cat sta marginea pe blat; mai lata decat in realitate, din acelasi motiv


def worktop(over, whole=False):
    """bucata de blat cu decuparea cuvei; over = cu cat trece blatul peste marginea ei"""
    side, back, front = TOP['wide'] / 2, -TOP['back'], -TOP['front']
    hole = oblong(BOWL['wide'] - 2 * over, BOWL['deep'] - 2 * over, BOWL['corner'] - over) - np.array([[0, BOWL['middle']]])
    board = flat('Blat', [(-side, front), (side, front), (side, back), (-side, back)], TOP['thick'], quartz(), (0, TOP['high'] - TOP['thick'], 0), radius=0.0028, holes=[hole])
    if not whole:
        cut(board, CUT, soft=0.0012)


def basin(rim, under_rim, skin, whole=False, bend=0.034):
    """cuva: `rim` = marginea, pana unde incepe peretele, `under_rim` = intoarcerea pe dedesubt; bend = raza dintre perete si fund. Restul e mereu la fel"""
    floor, sheet, lean = BOWL['floor'], BOWL['sheet'], 0.012
    turn = np.radians(np.linspace(0, 90, 9))
    x, y = rim[-1]
    wall = [(x - lean * k, y + (floor + bend - y) * k) for k in np.linspace(0.12, 1, 7)]
    x = wall[-1][0]
    inside = [*wall, *[(x - bend * (1 - math.cos(a)), floor + bend * (1 - math.sin(a))) for a in turn[1:]]]
    outside = [(x - bend + (bend + sheet) * math.sin(a), floor + bend - (bend + sheet) * math.cos(a)) for a in turn]
    dish = [(0.092, 0.0), (0.080, 0.0004), (0.068, 0.0016), (0.058, 0.0032), (0.050, 0.0046), (0.044, 0.0056)]       # fundul coboara lin spre scurgere
    bottom = [(None, floor - fall, r) for r, fall in dish] + [(None, floor - fall - sheet, r) for r, fall in dish[::-1]]
    profile = [*rim, *inside, *bottom, *outside, *[(a + sheet, b) for a, b in wall[::-1][1:]], *under_rim]
    bowl = vessel('Cuva', BOWL['wide'], BOWL['deep'], BOWL['corner'], profile, skin, (0, 0, BOWL['middle']), drain_at=(0, BOWL['middle']))
    if not whole:
        cut(bowl, CUT, M.paint('sectiune inox', '#6d6760', 0.5))
    shiny, dark = M.metal('inox-satinat', 0.18), M.paint('sita', '#4d4944', 0.6)
    _disc('Scurgere', (0, floor - 0.0045, 0), 0.047, 0.0022, shiny, segments=64)
    _disc('Sita', (0, floor - 0.0028, 0), 0.033, 0.0014, dark, segments=48)
    _disc('Buton sita', (0, floor - 0.0020, 0), 0.010, 0.0060, shiny, segments=32)


def steel_tap(at, scale=0.66, finish='inox-satinat'):
    """bateria din kit, mai mica si din acelasi metal cu cuva; `at` = locul talpii"""
    for part in appliances.tap(0, 0, 0):
        for i in range(len(part.data.materials)):
            part.data.materials[i] = M.metal(finish, 0.22)
        part.matrix_world = Matrix.Translation(room(*at)) @ Matrix.Scale(scale, 4) @ part.matrix_world


def window(at, turn=-62, high=50, far=3.0, wide=1.7, tall=1.2, power=30.0):
    """fereastra care se vede doar in luciu: smaltul prinde o dunga moale de lumina, fara ca piesa sa fie luminata altfel. `at` = mijlocul piesei"""
    a, e = math.radians(turn), math.radians(high)
    way = (math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e))
    lamp = light.area('Fereastra luciu', [c + far * d for c, d in zip(at, way)], [-d for d in way], (wide, tall), power)
    lamp.visible_diffuse = lamp.visible_transmission = False


def carcass(whole=False):
    """capatul de corp de sub blat: taiat de acelasi plan cu blatul, sau intreg, inchis in fata"""
    short_end(TOP['wide'], TOP['back'], TOP['front'] if whole else CUT - 0.004, TOP['high'] - TOP['thick'], closed=whole)


def tap(scale=0.66, finish='inox-satinat'):
    """bateria din spatele cuvei"""
    steel_tap((0, TOP['high'], (TOP['back'] + BOWL['middle'] - BOWL['deep'] / 2 - 0.02) / 2), scale, finish)


@M.once
def composite(name='compozit', color='#4a4641', rough=0.46):
    """granitul compozit: masa inchisa, calda, mata, plina de graunte fine, mai deschise si mai inchise"""
    t = M.Tree(name)
    at, skin = t.object_coords(), srgb(color)
    for scale, share, wide, shade in ((520, 0.40, 0.36, '#2e2b28'), (430, 0.42, 0.34, '#857d72'), (250, 0.20, 0.27, '#a59b8d'), (160, 0.09, 0.20, '#c4b9a9')):
        cell = t.new('ShaderNodeTexVoronoi', {'Vector': at, 'Scale': scale})
        pick = t.new('ShaderNodeSeparateColor', [cell.node.outputs['Color']])
        inside = t.math('SUBTRACT', 1.0, t.smooth(cell, wide * 0.72, wide))
        skin = t.mix(t.math('MULTIPLY', t.math('MULTIPLY', inside, t.math('LESS_THAN', pick, share)), 0.85), skin, srgb(shade))
    return t.surface(Base_Color=skin, Roughness=rough, Specular_IOR_Level=0.45)


def sheet_rim(y):
    """marginea de tabla: lata, subtire, usor ridicata de pe blat"""
    return [(LAP, y + 0.0002), (LAP + 0.0005, y + 0.0035), (LAP - 0.0015, y + 0.0068), (LAP - 0.0055, y + 0.0082), (LAP * 0.6, y + 0.0080),
            (0.008, y + 0.0070), (0.001, y + 0.0050), (-0.0035, y - 0.0005), (-0.0052, y - 0.008)]


def thick_rim(y, high, edge, inner, lap=LAP):
    """marginea unei cuve turnate: inaltimea `high`, muchia din afara rotunjita cu raza `edge`, cea dinspre cuva cu raza `inner`"""
    turn = np.radians(np.linspace(0, 90, 8))
    out = [(lap - edge * (1 - math.cos(a)), y + high - edge * (1 - math.sin(a))) for a in turn]
    return [(lap, y + 0.0002), *out, *[(inner * (1 - math.sin(a)) - 0.0055, y + high - inner * (1 - math.cos(a))) for a in turn]]


def inset():
    """marginea cuvei sta pe blat, jur imprejur"""
    y = TOP['high']
    worktop(0)
    basin(sheet_rim(y), [(-0.0010, y - 0.010), (-0.0010, y - 0.0002), (0.004, y + 0.0001)], M.metal('inox-satinat', 0.30))
    carcass()
    tap()


def undermount():
    """cuva e prinsa sub blat: se vede cantul blatului jur imprejur"""
    y, sheet = TOP['high'] - TOP['thick'], BOWL['sheet']
    worktop(0.007)
    rim = [(0.026, y - sheet), (0.026, y - 0.0002), (0.012, y - 0.0002), (0.0035, y - 0.0010), (0.0, y - 0.0050), (-0.0006, y - 0.012)]
    basin(rim, [(0.0036, y - 0.013), (0.0045, y - sheet - 0.0014), (0.008, y - sheet)], M.metal('inox-satinat', 0.30))
    carcass()
    tap()


def of(kind):
    """piesa intreaga, cu cuva din materialul cerut; ca in realitate, inoxul e subtire, compozitul are muchii ferme, ceramica e groasa si moale"""
    y = TOP['high']
    skin, rim, bend = {
        'inox': (M.metal('inox-satinat', 0.30), sheet_rim(y), 0.034),
        'compozit': (composite(), thick_rim(y, 0.011, 0.0035, 0.007), 0.030),
        'ceramica': (M.paint('portelan', '#f1eeea', 0.09, 0.5), thick_rim(y, 0.019, 0.0085, 0.013), 0.045),
    }[kind]
    worktop(0, whole=True)
    basin(rim, [(-0.0010, y - 0.010), (-0.0010, y - 0.0002), (0.004, y + 0.0001)], skin, whole=True, bend=bend)
    carcass(whole=True)
    tap()
    if kind == 'ceramica':
        window((0, y, 0), power=50.0)


VIEW = dict(view='blat', elevation=39, strength=0.55, cast_size=1.12, reach=0.10)
PICTURES = {'sink-inset': (inset, VIEW), 'sink-undermount': (undermount, VIEW),
            'sink-stainless': (lambda: of('inox'), VIEW), 'sink-composite': (lambda: of('compozit'), VIEW), 'sink-ceramic': (lambda: of('ceramica'), VIEW)}
