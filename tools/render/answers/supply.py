"""Cine aduce lavoarul: acelasi lavoar alb, in cutia lui de carton, cu cheia casei si o punga alaturi, sau deja pe mobilier, cu metrul si surubelnita."""
import math

import numpy as np
from mathutils import Matrix

from kit import materials as M
from kit.appliances import _disc
from kit.core import box, lathe, room, smooth_curve, srgb, tube
from kit.props import circle

from .firm import rule
from .shapes import flat, target, vessel
from .sinks import steel_tap
from .upholstery import depth, patch

BASIN = dict(wide=0.440, deep=0.330, corner=0.075, tall=0.128)


def steel():
    return M.metal('inox-satinat', 0.20)


def basin(at):
    """lavoarul alb, pe blat; `at` = mijlocul bazei"""
    h, white = BASIN['tall'], M.paint('portelan', '#f6f4f0', 0.10, 0.5)
    lip = [(0.0126, h - 0.004), (0.0108, h - 0.0008), (0.007, h), (0.003, h - 0.0010), (0.0006, h - 0.004)]
    inside = [(-0.002, h - 0.016), (-0.007, h * 0.66), (-0.013, h * 0.42), (-0.024, h * 0.255), (-0.042, h * 0.165), (-0.070, h * 0.130)]
    bottom = [(None, h * 0.122, 0.062), (None, h * 0.112, 0.040), (None, h * 0.100, 0.024), (None, 0.0065, 0.024), (None, 0.0050, 0.062)]
    outside = [(-0.066, 0.0010), (-0.052, 0.0), (-0.044, 0.0012), (-0.036, 0.006), (-0.016, h * 0.30), (0.0010, h * 0.62), (0.0105, h * 0.90)]
    vessel('Lavoar', BASIN['wide'], BASIN['deep'], BASIN['corner'], [*lip, *inside, *bottom, *outside], white, at)
    y = at[1] + h * 0.103
    _disc('Ventil', (at[0], y, at[2]), 0.0235, 0.0030, steel(), segments=48)
    _disc('Dop ventil', (at[0], y + 0.0025, at[2]), 0.0165, 0.0030, steel(), segments=48)


# ------------------------------------------------------------------ il aduce clientul
@M.once
def kraft(name='carton', color='#c9a981'):
    """carton si hartie de ambalaj: nori blanzi si fibre marunte"""
    t = M.Tree(name)
    at = t.object_coords()
    cloud, fibre = t.noise(at, scale=9, detail=4, rough=0.6), t.noise(at, scale=260, detail=2)
    tone = t.math('ADD', t.linear(cloud, 0.3, 0.7, 0.965, 1.03), t.linear(fibre, 0.3, 0.7, -0.03, 0.03))
    base = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: tone, 3: 1.0, 4: srgb(color)})
    return t.surface(Base_Color=base, Roughness=0.85, Specular_IOR_Level=0.2, Normal=t.bump(fibre, 0.0002, 0.4))


def carton(x, z, wide=0.560, deep=0.450, tall=0.270, thick=0.007):
    """cutia deschisa: patru pereti si patru clape intoarse in afara"""
    skin, a, b = kraft(), wide / 2, deep / 2
    box('Cutie fund', (x - a, 0.001, z - b), (x + a, 0.001 + thick, z + b), target(), skin, 0.002)
    for name, low, high in (('stanga', (x - a, 0.001, z - b), (x - a + thick, tall, z + b)), ('dreapta', (x + a - thick, 0.001, z - b), (x + a, tall, z + b)),
                            ('spate', (x - a + thick, 0.001, z - b), (x + a - thick, tall, z - b + thick)), ('fata', (x - a + thick, 0.001, z + b - thick), (x + a - thick, tall, z + b))):
        box('Cutie ' + name, low, high, target(), skin, 0.0022)
    # clapa: o placa cu muchia pe marginea peretelui, rotita in afara; unghi = cat coboara sub orizontala
    for name, axis, side, span_, reach, drop in (('stanga', 'z', -1, deep, 0.175, 28), ('dreapta', 'z', 1, deep, 0.175, 20), ('spate', 'x', -1, wide, 0.190, -38), ('fata', 'x', 1, wide, 0.190, 58)):
        half = span_ / 2 - 0.004
        flap = flat('Clapa ' + name, [(-half, 0), (half, 0), (half - 0.010, reach), (-half + 0.010, reach)], thick * 0.85, skin, radius=0.0020)
        turn = {('z', -1): 90, ('z', 1): -90, ('x', -1): 0, ('x', 1): 180}[(axis, side)]
        spot = (x + side * (a - thick / 2), tall, z) if axis == 'z' else (x, tall, z + side * (b - thick / 2))
        flap.matrix_world = Matrix.Translation(room(*spot)) @ Matrix.Rotation(math.radians(turn), 4, 'Z') @ Matrix.Rotation(math.radians(-drop), 4, 'X') @ Matrix.Translation((0, 0, -thick * 0.3))


def padding(x, z, wide, deep, y, base, seed=3):
    """hartie mototolita in cutie, in jurul lavoarului asezat la inaltimea `base`: sub el e turtita"""
    dice = np.random.default_rng(seed)
    u, v = np.meshgrid(np.linspace(-wide / 2, wide / 2, 150), np.linspace(deep / 2, -deep / 2, 120), indexing='ij')
    high = 0 * u
    for _ in range(26):                                       # creste drepte, in toate directiile: hartia se rupe in fete plane
        a, s = dice.uniform(0, math.pi), dice.uniform(0.03, 0.09)
        q = (u * math.cos(a) + v * math.sin(a)) / s + dice.uniform(0, 1)
        high += np.abs(q - np.round(q)) * s * 0.34 * dice.uniform(0.3, 1)
    high = (high - high.mean()) * 0.62
    out = -depth(u, v, BASIN['wide'], BASIN['deep'], BASIN['corner'])
    shell = base + np.interp(out, [-0.052, -0.036, -0.016, 0.001, 0.0105], [0, 0.006, 0.0384, 0.079, 0.115]) - 0.004
    high = np.where(out < 0.0105, np.minimum(high, shell - y), high)
    patch('Hartie', np.stack([x + u, y + high, z + v], axis=-1), kraft('hartie cutie', '#dcc6a4'))


def bag(x, z, wide=0.250, deep=0.115, tall=0.330, yaw=0.0):
    """punga de hartie, plina pe jumatate, cu toarte rasucite"""
    paper, inner = kraft('punga', '#efe6d8'), kraft('punga inauntru', '#d9cbb6')
    s, t = np.linspace(0, 1, 201), np.linspace(0, 1, 60)
    corners = np.array([(-1, 1), (1, 1), (1, -1), (-1, -1), (-1, 1)], dtype=float) * [wide / 2, deep / 2]
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(corners, axis=0), axis=1))])
    base = np.stack([np.interp(s * run[-1], run, corners[:, k]) for k in (0, 1)], axis=-1)
    S, T = np.meshgrid(np.arange(201), t, indexing='ij')
    X, Zc = base[S, 0], base[S, 1]
    lean = 1 - 0.10 * T ** 2                                   # gura se strange putin
    side = np.abs(np.abs(X) - wide / 2) < 1e-6                 # fetele inguste intra spre mijloc, pe pliul lor
    pinch = np.where(side, (1 - np.abs(Zc) / (deep / 2)) * 0.034 * T ** 1.3, 0)
    puff = 0.008 * np.sin(np.pi * np.clip(T, 0, 1)) * np.where(side, 0, np.cos(X / wide * np.pi))
    crease = 0.0022 * np.sin(X * 60 + T * 9) * np.sin(T * 14 + X * 25)
    X2, Z2 = X - np.sign(X) * pinch, Zc * lean + np.sign(Zc) * (puff + crease * (1 - side))
    out = []
    for name, skin, shrink in (('Punga', paper, 0.0), ('Punga inauntru', inner, 0.0016)):
        grid = np.stack([X2 * (1 - shrink / 0.12), 0.002 + T * (tall - 0.002), Z2 * (1 - shrink / 0.055)], axis=-1)
        out.append(patch(name, grid if shrink == 0 else grid[::-1], skin))
    for q in (-1, 1):
        zq = q * deep / 2 * 0.90
        left = [(-0.055, tall - 0.045, zq + q * 0.002), (-0.052, tall + 0.045, zq + q * 0.004), (-0.030, tall + 0.092, zq * 0.9)]
        path = smooth_curve([*left, *((-a, b, c) for a, b, c in left[::-1])], 12)
        out.append(tube('Toarta punga', path, 0.0042, target(), kraft('toarta', '#cbb08a'), 14))
    place = Matrix.Translation(room(x, 0, z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    for thing in out:
        thing.matrix_world = place @ thing.matrix_world


@M.once
def bright(name='alama lustruita'):
    return M.Tree(name).surface(Base_Color=srgb('#e3c184'), Metallic=1.0, Roughness=0.36)


def key(x, z, yaw=0.0, size=1.0, roof=78):
    """cheia casei, pe inelul ei, cu o casuta de nuc, toate culcate pe podea; roof = incotro arata coama casutei, in grade fata de cheie"""
    brass, wood, thick = bright(), M.wood('nuc-cald'), 0.0075
    teeth = [(0.034, 0.013), (0.130, 0.013), (0.143, 0.002), (0.134, -0.009), (0.122, -0.009), (0.116, -0.003), (0.108, -0.011), (0.099, -0.011), (0.092, -0.004), (0.083, -0.013),
             (0.072, -0.013), (0.066, -0.005), (0.058, -0.013), (0.034, -0.013)]
    head = circle(0.036, 0, 0, 56)
    parts = [flat('Cheie', teeth, thick, brass, radius=0.0014, grain='x'), flat('Cheie', head, thick * 1.25, brass, radius=0.0018, holes=[circle(0.0125, -0.013, 0, 32)[::-1]])]
    ring = [(-0.047 + 0.034 * math.cos(a), 0.0110 + 0.006 * math.cos(a), 0.034 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 73)]
    parts.append(tube('Inel', ring, 0.0030, target(), steel(), 14, caps=False))
    house = [(-0.038, 0), (0.038, 0), (0.038, 0.050), (0.0, 0.088), (-0.038, 0.050)]
    tag = flat('Casuta', house, 0.010, wood, radius=0.0022, holes=[circle(0.0065, 0, 0.066, 24)[::-1]])
    way = math.radians(roof)                                  # inelul trece prin gaura de sub coama
    hole = (-0.047 - 0.034 * math.cos(way), -0.034 * math.sin(way))
    tag.matrix_world = Matrix.Translation(room(hole[0] - 0.066 * math.cos(way), 0.006, 0.066 * math.sin(way) - hole[1])) @ Matrix.Rotation(way - math.pi / 2, 4, 'Z')
    parts.append(tag)
    place = Matrix.Translation(room(x, 0.0008, z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Scale(size, 4)
    for thing in parts:
        thing.matrix_world = place @ thing.matrix_world


def client():
    carton(-0.10, 0.0)
    padding(-0.10, 0.0, 0.542, 0.432, 0.212, 0.196)
    basin((-0.10, 0.196, 0.0))
    bag(0.405, -0.075, yaw=-14)
    key(0.290, 0.300, yaw=20, size=1.45)


# ------------------------------------------------------------------ il aduce firma
def screwdriver(x, y, z, yaw=0.0, size=1.0):
    """surubelnita cu maner de nuc, culcata"""
    wood, metal = M.wood('nuc-cald', 'obiect'), steel()
    grip = lathe('Maner surubelnita', [(0, 0), (0, 0), (0.010, 0.001), (0.0155, 0.010), (0.0165, 0.035), (0.0150, 0.060), (0.0165, 0.082), (0.0125, 0.096), (0.0095, 0.100), (0, 0.100)], target(), wood, (0, 0, 0), 48)
    collar = lathe('Guler surubelnita', [(0, 0.099), (0, 0.099), (0.0098, 0.099), (0.0098, 0.108), (0.0060, 0.111), (0, 0.111)], target(), M.metal('alama', 0.26), (0, 0, 0), 40, resample=False)
    shaft = lathe('Tija surubelnita', [(0, 0.110), (0, 0.110), (0.0042, 0.110), (0.0042, 0.205), (0.0034, 0.212), (0.0010, 0.222), (0, 0.222)], target(), metal, (0, 0, 0), 32, resample=False)
    place = Matrix.Translation(room(x, y + 0.0165 * size, z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Scale(size, 4) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    for thing in (grip, collar, shaft):
        thing.matrix_world = place


def vanity(wide=0.90, deep=0.460, tall=0.400, thick=0.030):
    """corpul de lavoar, cu doua sertare si blat alb"""
    oak, white = M.wood('stejar-deschis'), M.lacquer('blat lavoar', '#f6f3ee', 0.32)
    a, b = wide / 2, deep / 2
    box('Corp lavoar', (-a + 0.004, 0.001, -b), (a - 0.004, tall, b - 0.026), target(), oak, 0.002, grain='y')
    step = (tall - 0.012) / 2
    for i in range(2):
        box('Sertar', (-a + 0.004, 0.004 + step * i, b - 0.022), (a - 0.004, step * (i + 1) - 0.010, b - 0.003), target(), oak, 0.002, grain='x')
    box('Blat lavoar', (-a, tall, -b), (a, tall + thick, b), target(), white, 0.004, 4)
    return tall + thick


def firm():
    top = vanity()
    basin((-0.170, top, 0.020))
    steel_tap((-0.170, top, -0.188), 0.62)
    ink = M.paint('gradatii', '#4a3323', 0.7)
    rule([(0.115, 0.150), (0.385, 0.150), (0.385, -0.120)], [0, 1], 0.042, 0.0080, (0, top, 0), M.wood('stejar-deschis'), ink, M.metal('alama', 0.28), 0.020)
    screwdriver(0.084, top, 0.135, yaw=15, size=1.25)


VIEW = dict(view='blat', azimuth=31, elevation=34, away=4.0, strength=0.65)
PICTURES = {'supply-client': (client, VIEW), 'supply-firm': (firm, VIEW)}
