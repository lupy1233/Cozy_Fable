"""Rama oglinzii: aceeasi oglinda pe aceeasi bucata de perete, cu marginea slefuita sau cu o rama subtire de metal inchis.

Pe polita de sub oglinda sta o vaza, care se vede si ea in oglinda; in spatele ei apare o camera mica, facuta anume: podea de stejar si o fereastra
cu perdele. Camera exista doar pentru razele oglindite, iar scena o primeste printr-o instanta, deci nu intra nici in incadrare, nici in umbra."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

from kit import light, materials as M, props
from kit.core import box, grid_mesh, put, rnd, room, srgb

from . import looks  # noqa: F401  (stejarul deschis)
from .shapes import flat, oblong, soften, target

WIDE, TALL, ROUND = 0.700, 0.860, 0.080            # sticla
WALL = (0.940, 1.150, 0.070)                       # bucata de perete: latime, inaltime, grosime
UP = 0.190                                         # de la podea la marginea de jos a sticlei
SHELF = (0.640, 0.125, 0.026, 0.140)               # polita: latime, adancime, grosime, inaltimea fetei de sus
ROOM = dict(scale=0.33, far=2.15, at=-0.43)        # camera din oglinda: scara, adancimea ei (m, inainte de scara), unde ii cade mijlocul


def upright(thing, x, y, z):
    """ridica o piesa culcata: ce era in sus vine spre privitor"""
    thing.matrix_world = Matrix.Translation(room(x, y, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    return thing


def ring(name, inner, outer, material, z):
    """fasie intre doua contururi cu acelasi numar de puncte: inner / outer = (contur, inaltimea fata de `z`)"""
    rows = np.stack([np.concatenate([c, np.full((len(c), 1), h)], axis=1) for c, h in (inner, outer)], axis=1)
    return upright(put(name, grid_mesh(name, rows[::-1], closed_u=True, smooth=False), target(), [material]), 0, UP + TALL / 2, z)


@M.once
def silver(name='oglinda cu luciu', color='#e9e6e0'):
    """oglinda, cu doua dungi de lumina in diagonala: dupa ele se recunoaste sticla si cand imaginea e mica"""
    t = M.Tree(name)
    x = t.new('ShaderNodeSeparateXYZ', [t.object_coords()])
    across = t.math('SUBTRACT', t.math('MULTIPLY', x, 0.848), t.math('MULTIPLY', x.node.outputs[1], 0.530))
    band = lambda a, b, power, soft=0.007: t.math('MULTIPLY', t.math('SUBTRACT', t.smooth(across, a - soft, a + soft), t.smooth(across, b - soft, b + soft)), power)
    return t.surface(Base_Color=srgb(color), Metallic=1.0, Roughness=0.012, Emission_Color=srgb('#fffaf0'), Emission_Strength=t.math('ADD', band(*SHINE[0]), band(*SHINE[1])))


SHINE = ((-0.115, -0.015, 0.17), (0.020, 0.050, 0.13))      # dungile de lumina: de unde, pana unde, cat de tari
BEVEL = 0.0016                                     # cat coboara fateta pe latimea ei


def glass(bevel):
    """sticla oglinzii, cu marginea fatetata si slefuita: fateta oglindeste putin altfel decat mijlocul"""
    skin, z = silver(), 0.022
    flat_part = oblong(WIDE - 2 * bevel, TALL - 2 * bevel, ROUND - bevel, 16, 4)
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x, y, 0)) for x, y in flat_part])
    mesh = bpy.data.meshes.new('Oglinda')
    bm.to_mesh(mesh)
    bm.free()
    upright(put('Oglinda', mesh, target(), [skin]), 0, UP + TALL / 2, z)
    if bevel:
        full = oblong(WIDE, TALL, ROUND, 16, 4)
        ring('Fateta', (flat_part, 0.0), (full, -BEVEL), skin, z)
        ring('Cant sticla', (full, -BEVEL), (full, -BEVEL - 0.006), M.paint('cant sticla', '#dfe7e0', 0.12, 0.6), z)


def wall():
    """bucata de perete, polita alba si vaza; peretele e mat de tot, altfel ar luci in el camera din oglinda"""
    box('Perete', (-WALL[0] / 2, 0, -WALL[2]), (WALL[0] / 2, WALL[1], 0), target(), M.paint('perete', '#cfbfaa', 1.0, 0.0), 0.004, 4)
    wide, deep, thick, top = SHELF
    box('Polita', (-wide / 2, top - thick, 0), (wide / 2, top, deep), target(), M.paint('polita', '#f4f0e9', 0.5, 0.3), 0.004, 4)
    at = (-0.140, top, deep * 0.56)
    props.vase(at, 0.150, 0.046, '#c9a27c', 'vaza oglinda')
    props.branch((at[0], top + 0.105, at[2]), 0.300, 3, 'maslin oglinda', (0.046, 0.0135), 0.125, 11, (0.010, 0.010))


def frameless():
    wall()
    glass(0.020)
    soften(upright(flat('Suport', oblong(WIDE - 0.10, TALL - 0.10, 0.03), 0.0145, M.paint('suport oglinda', '#8c857b', 0.8), radius=0.001), 0, UP + TALL / 2, 0.00725))
    reflected()


@M.once
def graphite(name='metal rama', color='#4d4b49', rough=0.30):
    return M.Tree(name).surface(Base_Color=srgb(color), Metallic=1.0, Roughness=rough)


def framed(face=0.020, deep=0.034):
    wall()
    glass(0.0)
    outer = oblong(WIDE + 2 * face - 0.004, TALL + 2 * face - 0.004, ROUND + face, 16, 4)
    upright(flat('Rama', outer, deep, graphite(), radius=0.0035, holes=[oblong(WIDE - 0.004, TALL - 0.004, ROUND, 16, 4)[::-1]]), 0, UP + TALL / 2, deep / 2 + 0.002)
    reflected()


# ------------------------------------------------------------------ camera din oglinda
@M.once
def daylight(name='lumina de afara', strength=1.15):
    """ce se vede pe geam: cer cald, foarte deschis, si un verde neclar jos"""
    t = M.Tree(name)
    at = t.attribute('loc')
    y = t.new('ShaderNodeSeparateXYZ', [at], out=1)
    leaves = t.smooth(t.noise(at, scale=2.6, detail=2, rough=0.45), 0.36, 0.62)
    low = t.math('SUBTRACT', 1.0, t.smooth(y, 0.35, 1.35))
    color = t.mix(t.math('MULTIPLY', leaves, t.math('ADD', t.math('MULTIPLY', low, 0.75), 0.10)), srgb('#fffaf0'), srgb('#a9b48c'))
    t.links.new(t.new('ShaderNodeEmission', {0: color, 1: strength}), t.output.inputs[0])
    return t.material


@M.once
def glowing(name, color, own):
    """material mat care are si putina lumina a lui: camera din oglinda e luminata de fereastra ei, nu de studio"""
    return M.Tree(name).surface(Base_Color=srgb(color), Roughness=0.9, Specular_IOR_Level=0.1, Emission_Color=srgb(color), Emission_Strength=own)


def drape(x0, x1, z, top, folds, seed, material, store):
    """perdea subtire, cu falduri, paralela cu peretele"""
    u, v = np.linspace(0, 1, folds * 20), np.linspace(0, 1, 24)
    U, V = np.meshgrid(u, v, indexing='ij')
    p = rnd(seed) * 6
    wave = np.sin(U * folds * 2 * np.pi + p + 0.5 * np.sin(V * 3 + p)) + 0.3 * np.sin(U * folds * 4.1 * np.pi + p * 2 + V * 1.7)
    grid = np.stack([x0 + (x1 - x0) * U + 0.012 * np.sin(U * 7 + V * 4), -(z - 0.055 * wave * (0.6 + 0.4 * V)), top * (1 - V) + 0.012], axis=-1)
    return put('Perdea', grid_mesh('Perdea', grid), store, [material])


def reflected():
    """camera mica din fata oglinzii; numai razele oglindite o vad"""
    store = bpy.data.collections.new('Reflexie')
    size, far = ROOM['scale'], ROOM['far']
    before = set(bpy.data.objects)
    oak = M.wood('stejar-deschis')
    for i in (*range(-8, 12), *range(-14, -8)):                # ultimele se vad doar in fateta din stanga
        box('Scandura', (i * 0.17, -0.02, -0.2), ((i + 1) * 0.17 - 0.002, 0.0, far), store, oak, 0.001, 1, grain='z')
    plaster, white, sheer = glowing('perete oglindit', '#eee4d4', 0.25), glowing('tamplarie oglindita', '#f7f3ea', 0.30), glowing('perdea oglindita', '#f6efe2', 0.42)
    x0, x1, y0, y1, w = -0.62, 0.62, 0.06, 2.20, 0.055     # fereastra pana la podea
    for low, high in (((-2.2, 0), (x0, 3.0)), ((x1, 0), (2.2, 3.0)), ((x0, y1), (x1, 3.0)), ((x0, 0), (x1, y0))):
        box('Perete oglindit', (*low, far), (*high, far + 0.05), store, plaster, 0)
    card = box('Afara', (x0 - 0.4, 0, far + 0.30), (x1 + 0.4, 2.6, far + 0.32), store, daylight(), 0)
    card.data.attributes.new('loc', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.array([(v.co.x, v.co.y, 0) for v in card.data.vertices], dtype=np.float32).ravel())
    for low, high in (((x0, y0), (x0 + w, y1)), ((x1 - w, y0), (x1, y1)), ((x0, y1 - w), (x1, y1)), ((x0, y0), (x1, y0 + w)), ((-w / 2, y0), (w / 2, y1)), ((x0, 1.42), (x1, 1.42 + w * 0.7))):
        box('Rama ferestrei', (*low, far - 0.02), (*high, far + 0.03), store, white, 0.004)
    drape(-1.02, -0.42, far - 0.14, 2.36, 6, 'stanga', sheer, store)
    drape(0.46, 1.02, far - 0.14, 2.36, 6, 'dreapta', sheer, store)
    place = Matrix.Translation(room(ROOM['at'], 0.004, 0.0)) @ Matrix.Scale(size, 4)
    for thing in set(bpy.data.objects) - before:
        thing.matrix_world = place @ thing.matrix_world
        thing.visible_camera = thing.visible_diffuse = thing.visible_shadow = thing.visible_transmission = False
    seen = bpy.data.objects.new('Camera din oglinda', None)
    seen.instance_type, seen.instance_collection = 'COLLECTION', store
    target().objects.link(seen)
    lamp = light.area('Lumina oglindita', (ROOM['at'] + 0.10, 0.86, 0.03), (0, 0, 1), (0.30, 0.20), 1.9, '#fff4e4', 160, glossy=False)
    return seen, lamp


VIEW = dict(view='corp', azimuth=31, key_at=(-64, 42), key=0.66, sky=0.44)
PICTURES = {'mirror-frameless': (frameless, VIEW), 'mirror-frame-metal': (framed, VIEW)}
