"""Piese de control: copii simple ale unor imagini vechi. Dupa orice schimbare in studio.py, `answers.py -- --check` spune cat difera fetele lor de original."""
import os

import bpy
import numpy as np

from kit import materials as M, stage
from kit.core import box, room

from . import studio
from .shapes import target


def block():
    """mdf-vopsit.png"""
    box('Bloc', (-0.15, 0, -0.1635), (0.15, 0.111, 0.1635), target(), M.lacquer('alb', '#f3f1ed', 0.5), 0.006, 6)


def cabinet():
    """corpul din maner.png, fara maner"""
    box('Corp', (-0.30, 0, -0.12), (0.30, 0.775, 0.075), target(), M.lacquer('corp', '#f1eee9', 0.5), 0.010, 6)
    box('Usa', (-0.30, 0, 0.081), (0.30, 0.775, 0.12), target(), M.lacquer('alb', '#f3f1ed', 0.5), 0.007, 6)


def slab():
    """countertop-quartz.png, fara pietricele"""
    box('Placa', (-0.20, 0, -0.27), (0.20, 0.04, 0.27), target(), M.lacquer('piatra', '#dddad5', 0.45), 0.0022, 4)


PICTURES = {'replica-bloc': (block, 'placa'), 'replica-corp': (cabinet, 'corp'), 'replica-blat': (slab, 'blat')}
# marimea piesei si, pe fiecare fata, un punct (in jumatati de latime, inaltime, adancime) cu culoarea masurata acolo in imaginea veche
FACES = {
    'replica-bloc': ((0.30, 0.111, 0.327), {'sus': ((0, 1, 0), (247, 244, 239)), 'fata': ((0, 0, 1), (229, 224, 218)), 'dreapta': ((1, 0, 0), (186, 181, 172))}),
    'replica-corp': ((0.60, 0.775, 0.24), {'sus': ((0, 1, -0.2), (215, 211, 206)), 'fata': ((0, 0, 1), (242, 239, 233)), 'fata jos': ((0, -0.8, 1), (238, 235, 229)),
                                           'dreapta': ((1, 0, -0.25), (183, 178, 170)), 'dreapta jos': ((1, -0.8, -0.25), (176, 171, 163))}),
    'replica-blat': ((0.40, 0.04, 0.54), {'sus': ((0, 1, 0), (226, 222, 217)), 'fata': ((0, 0, 1), (191, 185, 176)), 'dreapta': ((1, 0, 0), (163, 156, 148))}),
}


def check(folder, change=None, width=300):
    """reda piesele de control, mici, si scrie cat difera fiecare fata de imaginea veche, in trepte din 255 (pana la 6 nu se vede)"""
    for name, (make, view) in PICTURES.items():
        path, ((wide, high, deep), faces) = os.path.join(folder, name + '.png'), FACES[name]
        studio.shoot(name, make, view, path, width, 48, 0.02, change)
        px, cam = stage.pixels(path)[..., :3] * 255, bpy.context.scene.camera
        lens = np.array(cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=width, y=width) @ cam.matrix_world.inverted())
        for face, ((x, y, z), old) in faces.items():
            u, v, _, w = lens @ np.array([*room(x * wide / 2, (y + 1) / 2 * high, z * deep / 2), 1.0])
            column, row = int((u / w / 2 + 0.5) * width), int((0.5 - v / w / 2) * width)
            now = px[row - 2:row + 3, column - 2:column + 3].mean(axis=(0, 1))
            print(f'[control] {name:12s} {face:11s} acum {now.round().astype(int).tolist()}  vechi {list(old)}  diferenta {(now - old).round().astype(int).tolist()}')
