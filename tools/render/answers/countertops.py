"""Blaturi: bucata de placa ca in countertop-quartz.png si countertop-hpl.png, din alte materiale."""
import numpy as np

from kit import materials as M
from kit.core import box, srgb

from . import woods  # noqa: F401  (stejarul masiv)
from .shapes import flat, target

LAMELLA = 0.052                                              # latul unei lamele; cele din kit au 42 mm, deci coordonatele se intind


@M.once
def solid_oak():
    """stejar masiv din lamele incleiate: fiecare rand are nuanta lui, iar capetele lamelelor, cu inelele lor, se vad mai inchise decat fata"""
    t = M.Tree.__new__(M.Tree)                                  # aceleasi scurtaturi, pe materialul gata facut din kit
    t.material = M.wood('stejar-masiv', 'lamele')
    t.nodes, t.links = t.material.node_tree.nodes, t.material.node_tree.links
    t.bsdf = t.nodes['Principled BSDF']
    color = t.bsdf.inputs['Base Color'].links[0].from_socket
    row = t.math('FLOOR', t.math('DIVIDE', t.new('ShaderNodeSeparateXYZ', [t.attribute('lemn')], out=2), 0.042))
    color = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: t.linear(t.white1(t.math('ADD', row, 0.61)), 0, 1, 0.80, 1.08), 3: 1.0, 4: color})
    end = t.smooth(t.math('ABSOLUTE', t.vector('DOT_PRODUCT', t.new('ShaderNodeNewGeometry', out=1), (0.0, 1.0, 0.0))), 0.55, 0.85)
    return t.surface(Base_Color=t.mix(end, color, t.mix(1.0, color, srgb('#d6bd98'), 'MULTIPLY')))


def lay_grain(board, thick):
    """fibra placii in lungul lamelelor, care merg de la privitor in adancime (z), cum o cere lemnul din lamele: x = lungul, y = grosimea, z = latul"""
    mesh = board.data
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    along, up, across = co[:, 2] + 3.26, co[:, 1] - thick / 2 + 0.875, (co[:, 0] / LAMELLA + 27) * 0.042      # alese ca imbinarile sa nu lase capete scurte
    mesh.attributes['lemn'].data.foreach_set('vector', np.stack([along, up, across], axis=-1).astype(np.float32).ravel())


def wood(wide=0.40, long=0.54, thick=0.048):
    """blat din lemn masiv, asezat ca placa de cuart"""
    lay_grain(box('Blat', (-wide / 2, 0, -long / 2), (wide / 2, thick, long / 2), target(), solid_oak(), 0.0032, 5), thick)


def slot(x, y0, y1, wide):
    """sant frezat, cu capete rotunde"""
    a = np.radians(np.linspace(0, 180, 9))
    r = wide / 2
    return [(x + r * np.cos(t), y1 - r + r * np.sin(t)) for t in a] + [(x + r * np.cos(t), y0 + r + r * np.sin(t)) for t in a + np.pi]


@M.once
def pressed_core():
    """miezul placii compacte: foi presate, aproape negre, cu scame fine mai deschise, ca pe cantul din countertop-hpl.png"""
    t = M.Tree('Miez compact')
    at = t.object_coords()
    fleck = t.smooth(t.noise(t.scaled(at, 420, 420, 700), detail=3, rough=0.6), 0.54, 0.70)
    return t.surface(Base_Color=t.mix(t.math('MULTIPLY', fleck, 0.85), srgb('#2b2927'), srgb('#7b7771')), Roughness=0.55)


@M.once
def laminate(color='#e4dcd3'):
    """fata mata, in nuanta celei din countertop-hpl.png, cu un nor abia simtit"""
    t = M.Tree('Fata compact')
    cloud = t.linear(t.noise(t.scaled(t.object_coords(), 16, 16, 16), detail=5, rough=0.62), 0.3, 0.7, 0.982, 1.014)
    return t.surface(Base_Color=t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: cloud, 3: 1.0, 4: srgb(color)}), Roughness=0.42)


def compact(wide=0.60, long=0.49, thick=0.0125, grooves=6):
    """HPL compact: placa subtire si plina; miezul inchis se vede pe tot cantul si in santurile de scurgere frezate direct in ea"""
    core, x, y, layer, deep = pressed_core(), wide / 2, long / 2, 0.0008, 0.0030
    slots = [slot(0.085 + 0.034 * i, -0.135, 0.150, 0.0085) for i in range(grooves)]
    around = lambda d: [(-x + d, -y + d), (x - d, -y + d), (x - d, y - d), (-x + d, y - d)]
    flat('Miez', around(0), thick - layer, core, radius=0.0006, holes=slots)                      # o singura bucata, deci cantul nu are rost
    if slots:
        floor = [(0.060, -0.150), (x - 0.010, -0.150), (x - 0.010, 0.165), (0.060, 0.165)]          # fundul santurilor, ascuns in grosimea miezului
        flat('Fund', floor, 0.001, core, (0, thick - layer - deep - 0.001, 0), radius=0.0001)
    flat('Fata', around(0.0011), layer, laminate(), (0, thick - layer - 0.00004, 0), radius=0.0003, holes=slots)


VIEW = dict(view='blat', azimuth=27, elevation=27, away=2.0)
PICTURES = {'countertop-wood': (wood, 'blat'), 'countertop-hpl-compact': (compact, VIEW)}
