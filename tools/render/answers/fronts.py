"""Raspunsuri despre fronturi: usile rabatabile tinute de pistoane (in sus la corpul suspendat, in sus sau in jos la comoda) si corpul din MDF."""
import math

import numpy as np
from mathutils import Matrix

from kit import materials as M
from kit.core import box, room, tube

from .shapes import target

DOOR = 0.024


def turned(name, low, high, hinge, angle, skin, axis='X', radius=0.004):
    """placa data fata de balama (low / high in sistemul balamalei), rotita cu `angle` grade in jurul ei"""
    thing = box(name, low, high, target(), skin, radius, 5)
    thing.matrix_world = Matrix.Translation(room(*hinge)) @ Matrix.Rotation(math.radians(angle), 4, axis) @ thing.matrix_world
    return thing


def strut(name, start, end, body=0.0115, rod=0.0055):
    """piston cu gaz: corpul inchis la culoare, tija lucioasa si cele doua capete"""
    a, b = np.array(start), np.array(end)
    dark, shine = M.paint('corp de piston', '#4a4642', 0.38, 0.5), M.metal('zinc', 0.22)

    def part(label, t0, t1, radius, skin, taper=None):
        tube(f'{name} {label}', [tuple(a + (b - a) * t) for t in np.linspace(t0, t1, 14)], radius, target(), skin, 28, taper)
    part('corp', 0.03, 0.60, body, dark)
    part('tija', 0.58, 0.97, rod, shine)
    for label, spot in (('capat jos', a), ('capat sus', b)):
        x, y, z = spot
        round_ = lambda t: math.sqrt(max(1 - (2 * t - 1) ** 2, 0.0))
        tube(f'{name} {label}', [(x, y - body + 2 * body * t, z) for t in np.linspace(0, 1, 18)], body * 0.92, target(), shine, 24, round_, caps=False)


def open_body(width, height, depth, thick, skin, lift=0.0, walls=()):
    """corp fara fata, ridicat cu `lift` de la podea; `walls` = locul peretilor despartitori"""
    x, z = width / 2, depth / 2

    def board(name, low, high, radius=0.0035):
        return box(name, (low[0], low[1] + lift, low[2]), (high[0], high[1] + lift, high[2]), target(), skin, radius, 5)
    board('Lateral', (-x, 0, -z), (-x + thick, height, z))
    board('Lateral', (x - thick, 0, -z), (x, height, z))
    board('Capac', (-x + thick, height - thick, -z), (x - thick, height, z))
    board('Fund', (-x + thick, 0, -z), (x - thick, thick, z))
    board('Spate', (-x + thick, thick, -z), (x - thick, height - thick, -z + 0.012), 0.001)
    for at in walls:
        board('Perete', (at - thick / 2, thick, -z + 0.012), (at + thick / 2, height - thick, z))


def flap(name, across, hinge, tall, angle, struts, skin, foot, far, back=0.07):
    """usa rabatabila: se ridica (angle < 0) sau coboara (angle > 0) din balamaua (y, z) si ramane asa, tinuta de cate un piston la capete"""
    (x0, x1), (y, z), way, a = across, hinge, -1 if angle < 0 else 1, math.radians(angle)
    turned(f'Usa {name}', (x0, -tall if way < 0 else 0, 0.001), (x1, 0 if way < 0 else tall, DOOR), (0, y, z), angle, skin)
    along = np.array([0, way * math.cos(a), way * math.sin(a)])          # pe usa, dinspre balama
    inward = np.array([0, math.sin(a), -math.cos(a)]) * 0.013            # din usa spre interior
    for side in struts:
        strut(f'Piston {name} {side:.2f}', (side, y + way * foot, z - back), tuple(np.array([side, y, z]) + along * far + inward))


def wall_flap(width=0.66, height=0.44, depth=0.31, thick=0.029, angle=-120):
    """corp suspendat cu o singura usa, care se ridica: la inaltimea capului, o usa care coboara nu are ce cauta"""
    skin, x, z = M.lacquer('corp', '#f5f2ee', 0.5), width / 2, depth / 2
    open_body(width, height, depth, thick, skin)
    inside = x - thick - 0.014
    flap('sus', (-x, x), (height, z), height, angle, (-inside, inside), skin, thick + 0.225, 0.215)


def low_flaps(width=1.02, height=0.40, depth=0.34, thick=0.029, lift=0.10, up=-120, down=88):
    """comoda joasa, ca la televizor: usa din stanga se ridica, cea din dreapta coboara, ca sa se vada amandoua"""
    skin, x, z, gap = M.lacquer('corp', '#f5f2ee', 0.5), width / 2, depth / 2, 0.003
    open_body(width, height, depth, thick, skin, lift, (0,))
    for at in (-x + 0.07, x - 0.07):
        for deep in (-z + 0.06, z - 0.06):
            tube(f'Picior {at:.2f} {deep:.2f}', [(at, t, deep) for t in np.linspace(0, lift, 6)], 0.017, target(), M.metal('zinc', 0.3), 28)
    flap('stanga', (-x, -gap), (lift + height, z), height, up, (-x + thick + 0.014, -thick / 2 - 0.014), skin, thick + 0.215, 0.20)
    flap('dreapta', (gap, x), (lift + thick, z), height - thick, down, (thick / 2 + 0.014, x - thick - 0.014), skin, 0.225, 0.19)


def all_mdf(width=0.56, high=0.54, depth=0.34, thick=0.044, coat=0.0035, ajar=-22):
    """corp alb taiat la mijloc: pe taietura se vede acelasi miez de MDF la laterale, la spate si la usa intredeschisa"""
    skin, core, x, z = M.lacquer('corp', '#f5f2ee', 0.5), M.paint('miez de mdf', '#d8b288', 0.92, 0.2), width / 2, depth / 2

    def board(name, low, up):
        """placa in picioare, cu miezul la vedere pe taietura de sus"""
        (x0, y0, z0), (x1, y1, z1) = low, up
        return [box(name, low, up, target(), skin, 0.003, 5),
                box(name + ' miez', (x0 + coat, y1 - 0.004, z0 + coat), (x1 - coat, y1 + 0.0008, z1 - coat), target(), core, 0.0006, 2)]
    box('Fund', (-x + thick, 0, -z), (x - thick, thick, z), target(), skin, 0.003, 5)
    board('Lateral stanga', (-x, 0, -z), (-x + thick, high, z))
    board('Lateral dreapta', (x - thick, 0, -z), (x, high, z))
    board('Spate', (-x + thick + 0.001, thick, -z), (x - thick - 0.001, high, -z + thick * 0.8))
    turn = Matrix.Translation(room(-x, 0, z + 0.004)) @ Matrix.Rotation(math.radians(ajar), 4, 'Z')
    for thing in board('Usa', (0, 0.004, 0), (width, high, thick)):
        thing.matrix_world = turn @ thing.matrix_world


PICTURES = {
    'front-pistons-up': (wall_flap, dict(view='corp', azimuth=35, elevation=13, key_at=(-66, 34), key=0.72, sky=0.42)),
    'front-pistons': (low_flaps, dict(view='corp', azimuth=35, elevation=17, key_at=(-66, 36), key=0.72, sky=0.40)),
    'material-mdf-integral': (all_mdf, dict(view='corp', elevation=38, key_at=(-66, 46), key=0.72, sky=0.37)),
}
