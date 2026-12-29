"""Latimea holului: acelasi coridor decupat, cu usa in capat, un pantofar ingust, un cuier si un covor. Se schimba doar distanta dintre pereti."""
import math

import numpy as np
from mathutils import Matrix

from kit import materials as M, objects, props
from kit.core import box, grid_mesh, put, rnd, room, smooth_curve, tube

from . import looks  # noqa: F401  (stejarul deschis)
from .shapes import target
from .upholstery import ease, frame

LONG, TALL, SOLID, SLAB = 2.50, 2.30, 0.10, 0.09           # coridorul: lungime, inaltimea peretilor, grosimea lor, grosimea planseului
STUB = 0.30                                                # peretele din stanga e taiat jos, ca sa se vada inauntru
NARROW, WIDTH = 1.10, 2.00


def lift(things):
    """ce e facut pe podeaua trusei (y = 0) urca pe planseu"""
    for thing in things:
        thing.matrix_world = Matrix.Translation(room(0, SLAB, 0)) @ thing.matrix_world
    return things


def on_wall(things, y, z, out=0.0):
    """ce e facut pe peretele din spate al trusei trece pe peretele din dreapta, la inaltimea y, in dreptul lui z"""
    props._turn(things, (0, 0, 0), -90)
    for thing in things:
        thing.matrix_world = Matrix.Translation(room(-out, SLAB + y, z)) @ thing.matrix_world
    return things


def shell(wide):
    """podeaua de stejar, peretele din dreapta si cel din capat intregi, cel din stanga taiat; sectiunile sunt ca la baile decupate"""
    plaster, cut, white, oak = M.lacquer('perete hol', '#e8dfd1', 0.8), M.paint('sectiune zid', '#cfc8bd', 0.85), M.lacquer('plinta hol', '#f5f1ea', 0.5), M.wood('stejar-deschis')
    z0, z1, x0 = -LONG / 2, LONG / 2, -wide
    top = SLAB + TALL
    box('Planseu', (x0 - SOLID, 0, z0 - SOLID), (SOLID, SLAB - 0.014, z1), target(), cut, 0.003)
    rows = round(wide / 0.155)
    for i in range(rows):
        a, b = x0 + wide * i / rows, x0 + wide * (i + 1) / rows
        cuts = [z0, *[z0 + LONG * (k + 0.20 + 0.6 * rnd('scanduri', i * 3 + k)) / 2 for k in range(2)], z1]
        for c, d in zip(cuts[:-1], cuts[1:]):
            box('Scandura', (a + 0.0008, SLAB - 0.016, c + 0.0008), (b - 0.0008, SLAB, d - 0.0008), target(), oak, 0.0012, 2, grain='z')
    # sectiunile sunt sus la toti peretii si in fata numai la cei doi din lungul holului: fata peretelui din capat e in camera
    walls = (('Perete dreapta', (0, z0 - SOLID), (SOLID, z1), top, 0.004), ('Perete capat', (x0 - SOLID, z0 - SOLID), (0, z0), top, 0), ('Perete stanga', (x0 - SOLID, z0), (x0, z1), SLAB + STUB, 0.004))
    for name, (xa, za), (xb, zb), high, front in walls:
        box(name, (xa, SLAB - 0.014, za), (xb, high - 0.004, zb - front), target(), plaster, 0.001)
        box(name + ' sectiune', (xa, high - 0.004, za), (xb, high, zb), target(), cut, 0.001)
        if front:
            box(name + ' sectiune', (xa, SLAB - 0.014, zb - front), (xb, high - 0.004, zb), target(), cut, 0.001)
    for low, high in (((-0.014, z0), (0, z1)), ((x0, z0), (0, z0 + 0.014)), ((x0, z0), (x0 + 0.014, z1))):
        box('Plinta perete', (low[0], SLAB, low[1]), (high[0], SLAB + 0.085, high[1] - 0.001), target(), white, 0.003)


def door(x):
    """usa alba din capatul holului, cu tablii si clanta"""
    white = M.lacquer('usa hol', '#f7f4ee', 0.42)
    made = lift(objects.door(x, -LONG / 2, 0.80, 2.03, 1))
    for thing in made:
        if thing.data.materials[0].name.startswith('Lac usa'):
            thing.data.materials[0] = white


def cabinet(z, deep=0.215, wide=0.88, tall=1.04):
    """pantofar ingust cu trei clape, lipit de peretele din dreapta"""
    oak, white = M.wood('stejar-deschis'), M.lacquer('fronturi hol', '#f6f2eb', 0.45)
    a, b, y = z - wide / 2, z + wide / 2, SLAB
    box('Pantofar', (-deep + 0.020, y + 0.06, a), (0, y + tall - 0.024, b), target(), oak, 0.002, grain='z')
    box('Pantofar soclu', (-deep + 0.050, y, a + 0.02), (0, y + 0.06, b - 0.02), target(), oak, 0.002, grain='z')
    box('Pantofar blat', (-deep - 0.006, y + tall - 0.024, a - 0.006), (0, y + tall, b + 0.006), target(), oak, 0.004, grain='z')
    step = (tall - 0.024 - 0.066) / 3
    for i in range(3):
        box('Clapa', (-deep, y + 0.066 + step * i, a + 0.006), (-deep + 0.019, y + 0.066 + step * (i + 1) - 0.016, b - 0.006), target(), white, 0.003)
    top = y + tall
    vase = (-deep * 0.52, top, z - 0.24)
    props.vase(vase, 0.21, 0.066, '#cdb393', 'vaza hol')
    props.branch((vase[0], top + 0.15, vase[2]), 0.40, 4, 'maslin hol', (0.060, 0.017), 0.17, 13, (-0.02, 0))
    props.bowl((-deep * 0.52, top, z + 0.22), 0.075, 0.042, M.ceramic('bol hol', '#efe6d8', 0.4, 0.2), 'bol hol')


def coat(z, y, color='#b48e63', long=0.98):
    """palton agatat in cuier: umeri, falduri care cad, doua maneci si gulerul"""
    cloth = M.linen('palton', color, None, 520.0, slub=0.3)

    def dressed(thing, weave):
        thing.data.attributes.new('tesut', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.asarray(weave, dtype=np.float32).ravel())
    A, T = np.meshgrid(np.linspace(0, 2 * np.pi, 120, endpoint=False), np.linspace(0, 1, 70), indexing='ij')
    half, deep = 0.030 + 0.150 * ease(T, 0, 0.16) ** 0.8 + 0.045 * T, 0.020 + 0.040 * ease(T, 0, 0.14) + 0.012 * T
    folds = 1 + (0.05 + 0.20 * T) * (0.6 * np.sin(A * 6 + 0.7 + T) + 0.4 * np.sin(A * 11 + 2.1 - T * 0.6)) * ease(T, 0.10, 0.50)
    along, out = np.cos(A) * half * (1 + 0.04 * np.sin(A * 3 + 1)), np.sin(A) * deep * folds
    fall = -T * long + 0.030 * (1 - np.cos(A) ** 2 * ease(T, 0, 0.10)) * (1 - T)
    skirt = put('Palton', grid_mesh('Palton', np.stack([-0.066 + out, -(z + along), y + fall], axis=-1), closed_u=True), target(), [cloth])
    dressed(skirt, np.stack([A * 0.09, T * long, 0 * A], axis=-1))
    tubes = [('Guler palton', [(-0.066 + 0.034 * math.sin(a), y - 0.028 - 0.020 * math.sin(a), z + 0.056 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 49)], 0.0125, None)]
    for s in (-1, 1):
        path = smooth_curve([(-0.070, y - 0.070, z + s * 0.120), (-0.074, y - 0.150, z + s * 0.182), (-0.082, y - 0.38, z + s * 0.206), (-0.080, y - 0.64, z + s * 0.198)], 12)
        tubes.append(('Maneca palton', path, 0.047, lambda t, s=s: 0.92 + 0.10 * math.sin(t * 9 + s) - 0.10 * t))
    for name, path, radius, taper in tubes:
        thing = tube(name, path, radius, target(), cloth, 28, taper=taper)
        co = np.empty(len(thing.data.vertices) * 3, dtype=np.float32)
        thing.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        dressed(thing, np.stack([co[:, 1], co[:, 2], 0 * co[:, 0]], axis=-1))


def rack(z0, z1, y):
    """cuier: o scandura cu patru butoni; pe unul sta paltonul, pe altul o palarie"""
    box('Cuier', (-0.020, SLAB + y - 0.050, z0), (0, SLAB + y + 0.050, z1), target(), M.wood('stejar-deschis'), 0.004, grain='z')
    on_wall(objects.pegs(0, z1 - z0, 0, 0, 4, 'stejar-deschis'), y, z0, 0.020)
    step = (z1 - z0) / 4
    coat(z0 + step * 2.5 + 0.05, SLAB + y - 0.012)
    on_wall(objects.hat((0, 0, 0), 0.165, tilt=80, seed='palarie hol'), y - 0.045, z0 + step * 0.5, 0.070)


def runner(x, wide=0.56, long=1.75):
    """covor ingust, in lungul holului"""
    made = props.rug(-long / 2, -wide / 2, long / 2, wide / 2, '#ecd6ba', '#a9714c')
    lift(props._turn(made, (0, 0, 0), 90))
    for thing in made:
        thing.matrix_world = Matrix.Translation(room(x, 0.001, 0.12)) @ thing.matrix_world


def hall(wide):
    shell(wide)
    door(-wide / 2)
    cabinet(-0.42)
    on_wall(objects.canvas(-0.20, 0, 0.40, 0.52, 0, 'tablou hol', 'stejar-deschis', 0.022, 0.050, 'pietre'), 1.36, -0.42)
    rack(0.26, 1.06, 1.74)
    runner(-(0.215 + wide) / 2)
    middle, half = -wide / 2, WIDTH / 2 + SOLID                    # acelasi cadru la amandoua: aceeasi camera, aceeasi scara
    frame([(x, y, z) for x in (middle - half, middle + half) for y in (0.0, SLAB + TALL) for z in (-LONG / 2 - SOLID, LONG / 2)])


VIEW = dict(view='corp', azimuth=-31, elevation=33, away=9, key_at=(-38, 52), key=0.60, sky=0.46, cast_at=(-46, 76), cast_size=1.10)
PICTURES = {'hall-narrow': (lambda: hall(NARROW), VIEW), 'hall-wide': (lambda: hall(WIDTH), VIEW)}
