"""Feroneria la locul ei din motor: manere (redesenate fin), balamale, glisiere, picioare, suporturi (formele vizualizatorului)."""
import math

import numpy as np
from mathutils import Matrix, Vector

from . import materials as M
from .core import Y_UP, collection, grid_mesh, put, room, soup


def matrix_of(values):
    return Y_UP @ Matrix([values[0:4], values[4:8], values[8:12], (0, 0, 0, 1)])


def bar_handle(length, radius=0.0052, reach=0.030, spacing=0.32):
    """bara subtire pe doi montanti: +Z pe lungimea barei, +X in afara frontului (metri)"""
    grids = []
    sides = 28
    angles = np.linspace(0, 2 * math.pi, sides, endpoint=False)

    def turned(profile, place):
        rows = np.array([[place(r * math.cos(a), r * math.sin(a), h) for r, h in profile] for a in angles])
        return rows
    half, soft = length / 2, 0.0016
    body = [(0.0, -half), (radius - soft, -half), (radius - soft * 0.3, -half + soft * 0.3), (radius, -half + soft)]
    body += [(r, -h) for r, h in reversed(body)]
    grids.append(turned(body, lambda x, y, h: (reach + x, y, h)))
    post = [(0.0072, 0.0), (0.0072, 0.0022), (0.0066, 0.0028), (0.0042, 0.0032), (0.0042, reach)]
    for s in (-1, 1):
        grids.append(turned(post, lambda x, y, h, s=s: (h, x, y + s * spacing / 2)))
    return grids


def build(data, made, kinds=None, handles='alama'):
    """`made` = placile din boards.build; feroneria primeste deplasarea placii pe care sta. Intoarce lista pentru boards.pose"""
    target, by_board = collection('Feronerie'), {b['key']: off for _, _, off, b in made}
    meshes, out = {}, []
    for h in data['hardware']:
        if kinds and h['kind'] not in kinds:
            continue
        board = data['boards'][h['board']] if h['board'] >= 0 else None
        if board is not None and board['key'] not in by_board:
            continue
        offset = by_board[board['key']] if board is not None else Vector((0, 0, 0))
        offset = offset + Vector(room(*h.get('float', (0, 0, 0))))
        rest = matrix_of(h['matrix'])
        if h['kind'] == 'HANDLE':
            length = h['size'] / 1000 + 0.028
            for i, grid in enumerate(bar_handle(length, spacing=h['size'] / 1000)):
                key = ('HANDLE', h['size'], i)
                if key not in meshes:
                    meshes[key] = grid_mesh(f'Maner {i}', grid, closed_u=True)
                    meshes[key].materials.append(M.metal(handles))
                out.append((put('Maner', meshes[key], target, (), rest), rest, offset, h))
            continue
        if h['shape'] not in meshes:
            s = data['hardwareShapes'][h['shape']]
            color = np.array(s['color'], dtype=np.float32).reshape(-1, 3)
            mesh = soup(h['shape'], s['position'], s['normal'], attributes={'culoare': ('FLOAT_COLOR', np.concatenate([color, np.ones((len(color), 1))], axis=1)), 'metal': ('FLOAT', s['metal'])})
            mesh.materials.append(M.fittings())
            meshes[h['shape']] = mesh
        out.append((put(h['kind'], meshes[h['shape']], target, (), rest), rest, offset, h))
    return out
