"""Obiecte tari pentru camere: lampi, ecran, laptop, lavoar si baterie, cuier, cutii, masute, tablouri. Nu sunt din motor."""
import math

import numpy as np
from mathutils import Matrix, Vector

from . import materials as M
from .appliances import _disc
from .core import box, collection, grid_mesh, lathe, put, rnd, room, smooth_curve, span, tube
from .light import point
from .props import _turn, circle, plank, rounded, tag_cloth

WARM = '#ffcf98'


def target():
    return collection('Decor')


# ------------------------------------------------------------------ lampi
def _shade(at, low, high, height, color='#eadfca'):
    """abajur de panza: raza de jos, raza de sus; lumina trece prin el"""
    nu, nv = 128, 20
    a, t = np.linspace(0, 2 * math.pi, nu, endpoint=False), np.linspace(0, 1, nv)
    A, T = np.meshgrid(a, t, indexing='ij')
    r = low + (high - low) * T
    grid = np.stack([np.cos(A) * r, np.sin(A) * r, T * height], axis=-1)
    weave = np.stack([A * (low + high) / 2, T * height, 0 * A], axis=-1)
    cloth = M.linen('abajur ' + color, color, scale=1500.0, through=0.6, slub=0.8)
    skin = put('Abajur', grid_mesh('Abajur', grid, closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', weave)}), target(), [cloth], Matrix.Translation(room(*at)))
    skin.modifiers.new('grosime', 'SOLIDIFY').thickness = 0.0014
    out = [skin]
    for r0, y in ((low, 0.0), (high, height)):
        ring = [(at[0] + math.cos(b) * r0, at[1] + y, at[2] + math.sin(b) * r0) for b in np.linspace(0, 2 * math.pi, 97)]
        cord = tube('Tiv abajur', ring, 0.0022, target(), M.paint('tiv abajur', '#dccdb2', 0.9), 8, caps=False)
        out.append(cord)
    return out


def floor_lamp(at, height=1.56, radius=0.20, power=9.0):
    x, y, z = at
    brass, bronze = M.metal('alama'), M.metal('bronz')
    tall = radius * 1.15
    out = [_disc('Talpa lampa', (x, y, z), 0.135, 0.016, bronze, segments=80), tube('Tija lampa', [(x, y + 0.014, z), (x, y + height - tall * 0.35, z)], 0.0072, target(), brass, 20)]
    out += _shade((x, y + height - tall, z), radius, radius * 0.78, tall)
    out.append(lathe('Bec', [(0, 0), (0.02, 0.006), (0.032, 0.03), (0.024, 0.055), (0, 0.075)], target(), M.glow('bec', '#ffcf94', 14.0), (x, y + height - tall * 0.62, z), 24))
    out.append(point('Lumina lampa', (x, y + height - tall * 0.42, z), power, WARM, 0.035))
    return out


def table_lamp(at, height=0.44, radius=0.125, color='#cdbda4', power=5.0, seed='veioza'):
    x, y, z = at
    h, g = height * 0.52, radius * 0.62
    foot = [(0, 0), (0, 0), (g * 0.62, 0), (g * 0.70, 0.004), (g, h * 0.30), (g * 0.96, h * 0.55), (g * 0.46, h * 0.86), (g * 0.20, h * 0.97), (g * 0.18, h), (0, h)]
    out = [lathe('Picior veioza', foot, target(), M.ceramic('veioza ' + color, color, 0.55, 0.45), at, 80, wobble=0.003, seed=seed)]
    out.append(tube('Tija veioza', [(x, y + h - 0.004, z), (x, y + h + 0.05, z)], 0.005, target(), M.metal('alama'), 14))
    tall = height - h - 0.018
    out += _shade((x, y + h + 0.018, z), radius, radius * 0.72, tall)
    out.append(lathe('Bec', [(0, 0), (0.016, 0.005), (0.026, 0.024), (0.02, 0.045), (0, 0.06)], target(), M.glow('bec', '#ffcf94', 14.0), (x, y + h + 0.05, z), 24))
    out.append(point('Lumina veioza', (x, y + h + 0.018 + tall * 0.5, z), power, WARM, 0.03))
    return out


def desk_lamp(at, yaw=0.0, color='#e6dcc9', power=3.0):
    """lampa de birou cu brat; la yaw = 0 capul e spre dreapta"""
    x, y, z = at
    brass, skin = M.metal('alama'), M.lacquer('lampa birou', color, 0.36)
    elbow, neck = (x - 0.075, y + 0.34, z), (x + 0.17, y + 0.47, z)
    out = [_disc('Talpa lampa', at, 0.078, 0.014, skin, segments=72)]
    out.append(tube('Brat lampa', [(x, y + 0.012, z), elbow], 0.0052, target(), brass, 16))
    out.append(tube('Brat lampa', [elbow, neck], 0.0052, target(), brass, 16))
    out.append(_disc('Articulatie', (elbow[0], elbow[1], z - 0.009), 0.012, 0.018, brass, 'z', 32))
    out.append(_disc('Articulatie', (neck[0], neck[1], z - 0.009), 0.011, 0.018, brass, 'z', 32))
    cone = [(0.012, 0.012), (0.020, 0.008), (0.026, -0.010), (0.062, -0.098), (0.064, -0.106), (0.0615, -0.105), (0.024, -0.012), (0, -0.004)]
    head = lathe('Cap lampa', cone, target(), skin, (0, 0, 0), 72)
    head.matrix_world = Matrix.Translation(room(neck[0] + 0.006, neck[1] - 0.006, z)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
    out.append(head)
    out.append(lathe('Bec', [(0, 0), (0.018, 0.006), (0.024, 0.024), (0, 0.044)], target(), M.glow('bec', '#ffcf94', 14.0), (neck[0] - 0.012, neck[1] - 0.095, z), 24))
    if power:
        out.append(point('Lumina birou', (neck[0] - 0.014, neck[1] - 0.112, z), power, WARM, 0.02))
    return _turn(out, at, yaw)


def wall_lamp(x, y, z=0.0, side=1, power=3.5):
    """aplica: rozeta de alama, brat scurt, glob opal"""
    brass = M.metal('alama')
    out = [_disc('Rozeta aplica', (x, y, z), 0.046, 0.012, brass, 'z', 64)]
    arm = smooth_curve([(x, y, z + 0.008), (x, y, z + 0.055), (x, y + 0.012, z + 0.085), (x, y + 0.040, z + 0.095)], 10)
    out.append(tube('Brat aplica', arm, 0.0058, target(), brass, 18))
    out.append(_disc('Suport glob', (x, y + 0.040, z + 0.095), 0.021, 0.012, brass, segments=48))
    r = 0.056
    ball = [(0, 0)] + [(r * math.sin(b), r - r * math.cos(b)) for b in np.linspace(0.36, math.pi - 0.02, 22)] + [(0, 2 * r)]
    out.append(lathe('Glob', ball, target(), M.glow('glob opal', '#ffe2ba', 2.6), (x, y + 0.050, z + 0.095), 64, resample=False))
    out.append(point('Lumina aplica', (x, y + 0.050 + r, z + 0.175), power, WARM, 0.05))
    return out


# ------------------------------------------------------------------ ecrane, tablouri
def screen(x, y, width, height, z=0.03, seed='ecran', kind='dealuri'):
    """televizor subtire pe perete, oprit pe o imagine linistita (dealuri sau un tipar), cu rama ingusta; (x, y) = coltul din stanga jos"""
    t, f = 0.026, 0.0075
    out = [box('Ecran corp', (x, y, z), (x + width, y + height, z + t), target(), M.metal('negru'), 0.004),
           box('Ecran suport', (x + width * 0.3, y + height * 0.3, 0), (x + width * 0.7, y + height * 0.7, z), target(), M.paint('suport ecran', '#1b1815', 0.7), 0.002)]
    out.append(box('Ecran imagine', (x + f, y + f, z + t - 0.0006), (x + width - f, y + height - f, z + t + 0.0004), target(), M.hills(seed, width - 2 * f, height - 2 * f, 0.92) if kind == 'dealuri' else M.print_(kind, seed, width - 2 * f, height - 2 * f, 0.80), 0, 1))
    return out


def canvas(x, y, width, height, z=0.0, seed='tablou', wood='nuc', depth=0.03, mat=0.0, kind='dealuri'):
    """tablou in rama subtire de lemn, in cateva nuante calde; kind: dealuri | pietre | forme"""
    f, out, frame = 0.013, [], M.wood(wood)
    for grain, low, high in (('y', (x, y, z), (x + f, y + height, z + depth)), ('y', (x + width - f, y, z), (x + width, y + height, z + depth)),
                             ('x', (x + f, y, z), (x + width - f, y + f, z + depth)), ('x', (x + f, y + height - f, z), (x + width - f, y + height, z + depth))):
        out.append(box('Rama', low, high, target(), frame, 0.001, grain=grain))
    out.append(box('Paspartu', (x + f, y + f, z + 0.002), (x + width - f, y + height - f, z + 0.012), target(), M.paint('foaie tablou', '#f1eadd', 0.95), 0))
    m = f + mat
    out.append(box('Panza tablou', (x + m, y + m, z + 0.0125), (x + width - m, y + height - m, z + 0.0135), target(), M.hills(seed, width - 2 * m, height - 2 * m) if kind == 'dealuri' else M.print_(kind, seed, width - 2 * m, height - 2 * m), 0, 1))
    return out


def back_picture(x, y, z, width, height, seed='spate', kind='pietre'):
    """tablou pe peretele din spatele privitorului (se vede doar in oglinzi); (x, y) = coltul din stanga jos, vazut de privitor"""
    out = canvas(-width / 2, 0, width, height, 0, seed, 'nuc', 0.03, 0.05, kind)
    place = Matrix.Translation(room(x + width / 2, y, z)) @ Matrix.Rotation(math.pi, 4, 'Z')
    for thing in out:
        thing.matrix_world = place @ thing.matrix_world
    return out


def small_frame(at, width=0.13, height=0.18, seed='rama', wood='stejar', yaw=0.0, lean=9.0, kind='pietre'):
    """rama mica asezata pe raft, usor inclinata pe spate"""
    out = canvas(0, 0, width, height, 0, seed, wood, 0.016, 0.018, kind)
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(-lean), 4, 'X') @ Matrix.Translation(room(-width / 2, 0.0015, 0))
    for thing in out:
        thing.matrix_world = place @ thing.matrix_world
    return out


def laptop(at, yaw=0.0, opened=108.0, width=0.31):
    """laptop subtire, fara marca, cu ecranul stins; ecranul e spre privitor la yaw = 0"""
    d, shell = width * 0.70, M.metal('laptop')
    out = [box('Laptop baza', (-width / 2, 0.002, -d / 2), (width / 2, 0.0145, d / 2), target(), shell, 0.004),
           box('Laptop taste', (-width * 0.43, 0.0142, -d * 0.38), (width * 0.43, 0.0149, d * 0.10), target(), M.paint('taste', '#2a2622', 0.7), 0.0006),
           box('Laptop touchpad', (-width * 0.16, 0.0143, d * 0.16), (width * 0.16, 0.0148, d * 0.43), target(), M.metal('laptop', 0.45), 0.0006)]
    lid = [box('Laptop capac', (-width / 2, 0, -0.0062), (width / 2, d * 0.96, 0), target(), shell, 0.003),
           box('Laptop ecran', (-width / 2 + 0.006, 0.010, -0.0004), (width / 2 - 0.006, d * 0.96 - 0.006, 0.0005), target(), M.black_glass('ecran stins', '#1d1a17', 0.12), 0, 1)]
    hinge = Matrix.Translation(room(0, 0.0135, -d / 2 + 0.006)) @ Matrix.Rotation(math.radians(90 - opened), 4, 'X')
    for thing in lid:
        thing.matrix_world = hinge @ thing.matrix_world
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    for thing in out + lid:
        thing.matrix_world = place @ thing.matrix_world
    return out + lid


# ------------------------------------------------------------------ baie
def basin(at, width=0.44, depth=0.35, height=0.125):
    """lavoar oval pe blat"""
    r, h = width / 2, height
    profile = [(0, 0), (0, 0), (r * 0.56, 0), (r * 0.63, 0.005), (r * 0.86, h * 0.42), (r * 0.975, h * 0.84), (r, h * 0.965), (r - 0.0035, h), (r - 0.0095, h * 0.985), (r * 0.925, h * 0.84), (r * 0.79, h * 0.44), (r * 0.48, h * 0.17), (0.02, h * 0.13), (0, h * 0.13)]
    bowl = lathe('Lavoar', profile, target(), M.ceramic('portelan', '#efe8dc', 0.16, 0.0), at, 128)
    bowl.matrix_world = Matrix.Translation(room(*at)) @ Matrix.Diagonal((1, depth / width, 1, 1))
    return [bowl, _disc('Ventil', (at[0], at[1] + h * 0.13, at[2]), 0.023, 0.004, M.metal('alama'))]


def wall_tap(x, y, z=0.0, reach=0.185):
    """baterie de perete, alama satinata: pipa si doua robinete"""
    brass, out = M.metal('alama', 0.24), []
    for dx, r in ((0, 0.030), (-0.105, 0.027), (0.105, 0.027)):
        out.append(_disc('Rozeta baterie', (x + dx, y, z), r, 0.008, brass, 'z', 64))
    path = smooth_curve([(x, y, z + 0.004), (x, y, z + reach * 0.6), (x, y - 0.002, z + reach * 0.86), (x, y - 0.014, z + reach * 0.98), (x, y - 0.040, z + reach)], 12)
    out.append(tube('Pipa', path, 0.0108, target(), brass, 28))
    for s in (-1, 1):
        out.append(_disc('Robinet', (x + s * 0.105, y, z + 0.006), 0.0125, 0.040, brass, 'z', 48))
        out.append(tube('Maneta', [(x + s * 0.105, y - 0.002, z + 0.037), (x + s * 0.105 + s * 0.052, y + 0.004, z + 0.039)], 0.0048, target(), brass, 16))
    return out


def soap(at, height=0.16, color='#7a5a3e', seed='sapun'):
    """recipient cu pompa"""
    h, r = height * 0.74, height * 0.20
    out = [lathe('Recipient', [(0, 0), (0, 0), (r * 0.94, 0), (r, 0.004), (r, h * 0.80), (r * 0.86, h * 0.93), (r * 0.40, h), (0, h)], target(), M.ceramic('recipient ' + color, color, 0.35, 0.2), at, 64, seed=seed)]
    x, y, z = at
    out.append(_disc('Guler pompa', (x, y + h - 0.001, z), r * 0.42, 0.012, M.metal('alama')))
    out.append(tube('Pompa', smooth_curve([(x, y + h, z), (x, y + height * 0.94, z), (x + 0.004, y + height, z + 0.004), (x + 0.020, y + height, z + 0.022), (x + 0.028, y + height * 0.965, z + 0.030)], 8), 0.0038, target(), M.metal('alama'), 14))
    return out


def slab(low, high, look='piatra', radius=0.002):
    """blat de piatra (sau lemn) asezat pe corp"""
    return [box('Blat asezat', low, high, target(), M.stone('blat') if look == 'piatra' else M.wood(look), radius)]


def towel_bar(x0, x1, y, z=0.0, reach=0.065):
    brass = M.metal('alama')
    out = [tube('Bara prosop', [(x0, y, z + reach), (x1, y, z + reach)], 0.0068, target(), brass, 20)]
    for x in (x0 + 0.02, x1 - 0.02):
        out += [_disc('Rozeta bara', (x, y, z), 0.021, 0.007, brass, 'z', 48), tube('Suport bara', [(x, y, z + 0.004), (x, y, z + reach)], 0.0056, target(), brass, 16)]
    return out


# ------------------------------------------------------------------ hol
def pegs(x0, x1, y, z, count=5, wood=None):
    """agatatori: butoni strunjiti, la distante egale (numarul vine din corpul motorului)"""
    material, out = M.wood(wood, 'obiect') if wood else M.metal('alama'), []
    for i in range(count):
        x = x0 + (x1 - x0) * (i + 0.5) / count
        profile = [(0, 0), (0, 0), (0.0145, 0), (0.0145, 0.003), (0.0075, 0.007), (0.0070, 0.036), (0.0095, 0.043), (0.0165, 0.048), (0.0175, 0.053), (0.0150, 0.058), (0, 0.060)]
        peg = lathe('Agatatoare', profile, target(), material, (0, 0, 0), 48)
        peg.matrix_world = Matrix.Translation(room(x, y, z)) @ Matrix.Rotation(math.radians(90 - 4), 4, 'X')
        out.append(peg)
    return out


def hat(at, radius=0.165, color='#cdb07e', band='#4a3527', tilt=80, seed='palarie'):
    """palarie de paie atarnata; `at` = locul in care sta fundul calotei"""
    c, h = radius * 0.53, radius * 0.62
    profile = np.array([(0.0, h), (c * 0.60, h * 0.985), (c * 0.90, h * 0.90), (c * 0.98, h * 0.62), (c * 1.02, h * 0.10), (c * 1.10, h * 0.02), (radius * 0.80, 0.004), (radius, 0.010)])
    pts = smooth_curve(profile, 10)
    nu = 160
    a = np.linspace(0, 2 * math.pi, nu, endpoint=False)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    grid, weave = np.zeros((nu, len(pts), 3)), np.zeros((nu, len(pts), 3))
    for j, (r, y) in enumerate(pts):
        droop = 0.010 * np.sin(a * 2 + rnd(seed) * 6) * max(0, (r - c) / (radius - c))
        grid[:, j] = np.stack([np.cos(a) * r, np.sin(a) * r * 1.06, np.full(nu, y) + droop], axis=-1)
        weave[:, j, 0], weave[:, j, 1] = run[j], a * max(r, 0.03)
    straw = M.wool('paie ' + color, color, color, 0.0042)
    skin = put('Palarie', grid_mesh('Palarie', grid[:, ::-1], closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', weave[:, ::-1])}), target(), [straw])
    skin.modifiers.new('grosime', 'SOLIDIFY').thickness = 0.0022
    ring = np.array([[(math.cos(b) * c * 1.03, math.sin(b) * c * 1.03 * 1.06, q) for q in (h * 0.10, h * 0.16, h * 0.30, h * 0.36)] for b in a])
    ribbon = put('Panglica', grid_mesh('Panglica', ring, closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', ring)}), target(), [M.linen('panglica ' + band, band, scale=2200.0)])
    ribbon.modifiers.new('grosime', 'SOLIDIFY').thickness = 0.0016
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(tilt), 4, 'X') @ Matrix.Translation((0, 0, -h * 0.55))
    for thing in (skin, ribbon):
        thing.matrix_world = place
    return [skin, ribbon]


def door(x, z, width=0.86, height=2.05, facing=1):
    """usa interioara simpla, cu toc si maner de alama, pe un perete paralel cu cel din spate (facing = 1: spre privitor, -1: dinspre privitor)"""
    white, f, out = M.lacquer('usa', '#ece5d8', 0.42), 0.075, []
    t = 0.022 * facing

    def slab_(name, x0, y0, x1, y1, a, b, r=0.002):
        out.append(box(name, (x0, y0, min(z + a, z + b)), (x1, y1, max(z + a, z + b)), target(), white, r))
    slab_('Toc usa', x - width / 2 - f, 0, x - width / 2, height + f, 0, t)
    slab_('Toc usa', x + width / 2, 0, x + width / 2 + f, height + f, 0, t)
    slab_('Toc usa', x - width / 2, height, x + width / 2, height + f, 0, t)
    slab_('Foaie usa', x - width / 2 + 0.003, 0.008, x + width / 2 - 0.003, height - 0.003, 0, t * 0.55)
    for y0, y1 in ((0.16, 0.92), (1.04, height - 0.16)):          # doua tablii retrase, desenate prin baghete subtiri
        for a, b, c_, d in ((x - width / 2 + 0.13, y0, x + width / 2 - 0.13, y0 + 0.012), (x - width / 2 + 0.13, y1 - 0.012, x + width / 2 - 0.13, y1), (x - width / 2 + 0.13, y0, x - width / 2 + 0.142, y1), (x + width / 2 - 0.142, y0, x + width / 2 - 0.13, y1)):
            slab_('Bagheta usa', a, b, c_, d, t * 0.55, t * 0.55 + 0.008 * facing, 0.003)
    hx, hz = x + width / 2 - 0.07, z + t * 0.55
    out.append(tube('Maner usa', [(hx, 1.0, hz), (hx, 1.0, hz + 0.05 * facing), (hx - 0.012, 1.0, hz + 0.056 * facing), (hx - 0.125, 1.0, hz + 0.056 * facing)], 0.0085, target(), M.metal('alama'), 18))
    return out


def shower(x, z1, height=2.0, wall=0.0, head=0.0):
    """perete de sticla pentru dus, asezat perpendicular pe peretele din spate la `x`, cu profil subtire de alama; para si bateria la x + head"""
    brass, out = M.metal('alama', 0.24), []
    sheet = np.array([[room(x, y, z) for z in (wall + 0.012, z1 - 0.004)] for y in (0.012, height)])
    out.append(put('Sticla dus', grid_mesh('Sticla dus', sheet, smooth=False), target(), [M.sheet_glass('sticla dus')]))
    out.append(box('Muchie dus', (x - 0.004, 0.012, z1 - 0.004), (x + 0.004, height, z1), target(), M.paint('muchie sticla', '#a9b3a0', 0.12, 0.6), 0.001))
    out.append(box('Profil dus', (x - 0.010, 0.0, wall), (x + 0.010, height, wall + 0.014), target(), brass, 0.0015))
    out.append(box('Profil dus', (x - 0.010, 0.0, wall + 0.014), (x + 0.010, 0.014, z1), target(), brass, 0.0015))
    out.append(box('Profil dus', (x - 0.007, height - 0.004, wall + 0.014), (x + 0.007, height + 0.010, z1), target(), brass, 0.0015))
    hx, top = x + head, 2.08
    out.append(_disc('Rozeta dus', (hx, top, wall), 0.028, 0.008, brass, 'z', 48))
    out.append(tube('Brat dus', smooth_curve([(hx, top, wall), (hx, top, wall + 0.20), (hx, top - 0.004, wall + 0.31), (hx, top - 0.030, wall + 0.345), (hx, top - 0.055, wall + 0.35)], 10), 0.0095, target(), brass, 24))
    out.append(_disc('Para dus', (hx, top - 0.068, wall + 0.35), 0.105, 0.012, brass, 'y', 72))
    for dx in (-0.075, 0.075):
        out.append(_disc('Rozeta dus', (hx + dx, 1.10, wall), 0.026, 0.007, brass, 'z', 48))
        out.append(_disc('Robinet dus', (hx + dx, 1.10, wall + 0.006), 0.0125, 0.042, brass, 'z', 48))
        out.append(tube('Maneta', [(hx + dx, 1.10, wall + 0.040), (hx + dx * 1.62, 1.104, wall + 0.042)], 0.0048, target(), brass, 16))
    return out


def handbag(at, width=0.30, height=0.21, depth=0.115, color='#7a4d30', yaw=0.0, seed='geanta'):
    """geanta de piele, structurata, cu clapa si doua manere"""
    from .soft import cushion
    x, y, z = at
    hide, brass, out = M.paint('piele ' + color, color, 0.42, 0.45), M.metal('alama'), []
    out += cushion('Geanta', (width, height, depth), hide, (x, y + height / 2, z), round_v=0.20, round_h=0.20, soft=0.0025, seed=seed, nu=120, nv=60)
    out += cushion('Clapa geanta', (width * 0.985, height * 0.50, 0.012), hide, (x, y + height * 0.74, z + depth / 2 - 0.001), round_v=0.5, round_h=0.20, soft=0.0012, seed=seed + 'c', nu=90, nv=24)
    out.append(box('Inchizatoare', (x - 0.013, y + height * 0.50, z + depth / 2 + 0.003), (x + 0.013, y + height * 0.60, z + depth / 2 + 0.010), target(), brass, 0.003))
    for dz, tall in ((0.020, 0.135), (-0.020, 0.120)):
        path = smooth_curve([(x - width * 0.27, y + height * 0.95, z + dz), (x - width * 0.25, y + height + tall * 0.55, z + dz), (x - width * 0.12, y + height + tall * 0.94, z + dz), (x, y + height + tall, z + dz),
                             (x + width * 0.12, y + height + tall * 0.94, z + dz), (x + width * 0.25, y + height + tall * 0.55, z + dz), (x + width * 0.27, y + height * 0.95, z + dz)], 10)
        out.append(tube('Maner geanta', path, 0.0058, target(), hide, 16))
    if yaw:
        turn = Matrix.Translation(room(x, 0, z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Translation(-room(x, 0, z))
        for thing in out:
            thing.matrix_world = turn @ thing.matrix_world
    return out


# ------------------------------------------------------------------ cutii, masute, ghiveci
def storage_box(at, size=(0.30, 0.18, 0.28), color='#cbb999', lid=True, tab=True):
    """cutie imbracata in panza; `at` = mijlocul bazei"""
    w, h, d = size
    cloth = M.linen('cutie ' + color, color, scale=1000.0, slub=0.9)
    x, y, z = at
    top = h * 0.80 if lid else h
    out = [box('Cutie', (x - w / 2 + 0.003, y, z - d / 2 + 0.003), (x + w / 2 - 0.003, y + top, z + d / 2 - 0.003), target(), cloth, 0.004)]
    if lid:
        out.append(box('Capac cutie', (x - w / 2, y + top - h * 0.12, z - d / 2), (x + w / 2, y + h, z + d / 2), target(), cloth, 0.005))
    for thing in out:
        tag_cloth(thing)
    if tab:
        out.append(box('Eticheta', (x - 0.030, y + top * 0.46, z + d / 2 - 0.004), (x + 0.030, y + top * 0.46 + 0.024, z + d / 2 + 0.0004), target(), M.metal('alama'), 0.0012))
    return out


def _along(thing, key):
    """fibra lemnului in lungul unei tevi (picior de masa): altfel inelele ies de-a curmezisul, ca la bambus"""
    mesh = thing.data
    nu, nv = mesh['grila'][:2]
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    rings = co.reshape(nu, nv, 3)
    centre = rings.mean(axis=0)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(centre, axis=0), axis=1))]) + span(key, 1, 0, 40)
    off = rings - centre
    at = np.stack([np.broadcast_to(run, (nu, nv)), off[..., 0] + span(key, 2, -0.03, 0.03), off[..., 1] + span(key, 3, 0.03, 0.07)], axis=-1)
    mesh.attributes.new('lemn', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', at.astype(np.float32).ravel())
    thing.color = (rnd(key, 4), rnd(key, 5), 0.5, 1)
    return thing


def round_table(at, radius=0.25, height=0.46, wood='nuc', legs=3, thick=0.024):
    """masuta rotunda de lemn"""
    x, y, z = at
    timber = M.wood(wood, 'obiect')
    profile = [(0, 0), (radius - 0.010, 0), (radius - 0.003, 0.003), (radius, 0.009), (radius, thick - 0.006), (radius - 0.004, thick), (0, thick)]
    out = [lathe('Tablie masuta', profile, target(), timber, (x, y + height - thick, z), 128, resample=False)]
    for i in range(legs):
        a = 2 * math.pi * (i + 0.25) / legs
        low, high = radius * 0.86, radius * 0.60
        leg = tube('Picior masuta', [(x + math.cos(a) * (low + (high - low) * k), y + (height - thick) * k, z + math.sin(a) * (low + (high - low) * k)) for k in np.linspace(0, 1, 14)], 0.0155, target(), M.wood(wood), 20, taper=lambda t: 0.66 + 0.34 * t)
        out.append(_along(leg, f'picior/{wood}/{i}'))
    return out


def tray(at, width=0.34, depth=0.20, wood='stejar', yaw=0.0):
    """tava joasa de lemn"""
    top = plank('Tava', rounded(width, depth, 0.03), [], 0.012, M.wood(wood), 0.003, 'x')
    top.matrix_world = Matrix.Translation(room(at[0], at[1] + 0.0062, at[2])) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Translation((0, -depth / 2, 0))
    return [top]


def candle(at, height=0.09, radius=0.026):
    wax = M.paint('ceara', '#eadfc9', 0.55)
    out = [lathe('Lumanare', [(0, 0), (0, 0), (radius, 0), (radius, height - 0.004), (radius - 0.003, height), (radius * 0.6, height - 0.002), (0, height - 0.004)], target(), wax, at, 48, wobble=0.004, seed='lumanare')]
    out.append(tube('Fitil', [(at[0], at[1] + height - 0.004, at[2]), (at[0] + 0.001, at[1] + height + 0.007, at[2])], 0.0009, target(), M.paint('fitil', '#3a2d22', 0.9), 8))
    return out


def tree(at, pot=(0.17, 0.30), height=1.35, seed='maslin', color='#cbb79a', stems=7, density=22):
    """ramuri inalte intr-un vas mare de lut, pe podea"""
    from .props import branch, vase
    x, y, z = at
    out = [vase((x, y, z), pot[1], pot[0], color, seed)]
    out += branch((x, y + pot[1] * 0.72, z), height - pot[1] * 0.72, stems, seed, (0.066, 0.0165), 0.34, density)
    return out


def casserole(at, radius=0.105, height=0.112, color='#e6dccb', yaw=0.0):
    """oala emailata cu capac bombat, buton de alama si doua toarte"""
    (x, y, z), r, h, enamel = at, radius, height, M.ceramic('email ' + color, color, 0.20, 0.0)
    out = [lathe('Oala', [(0, 0), (0, 0), (r * 0.86, 0), (r * 0.95, 0.004), (r, 0.018), (r, h - 0.003), (r - 0.001, h), (0, h)], target(), enamel, at)]
    out.append(lathe('Capac', [(0, h + 0.001), (0, h + 0.001), (r + 0.0025, h + 0.001), (r + 0.003, h + 0.0045), (r * 0.965, h + 0.011), (r * 0.62, h + 0.024), (r * 0.22, h + 0.030), (0, h + 0.031)], target(), enamel, at))
    out.append(lathe('Buton oala', [(0, h + 0.030), (0, h + 0.030), (0.006, h + 0.030), (0.0055, h + 0.040), (0.015, h + 0.043), (0.016, h + 0.049), (0.013, h + 0.053), (0, h + 0.054)], target(), M.metal('alama'), at, 40))
    for s in (-1, 1):
        a, b, up = x + s * (r - 0.002), x + s * (r + 0.030), y + h * 0.74
        out.append(tube('Toarta oala', smooth_curve([(a, up, z - 0.036), (b - s * 0.006, up + 0.003, z - 0.032), (b, up + 0.004, z), (b - s * 0.006, up + 0.003, z + 0.032), (a, up, z + 0.036)], 8), 0.0058, target(), enamel, 16))
    return _turn(out, at, yaw)


def canister(at, radius=0.048, height=0.13, color='#e2d6c2', wood='stejar'):
    """borcan de ceramica pentru camara, cu capac de lemn"""
    r, h = radius, height
    out = [lathe('Borcan', [(0, 0), (0, 0), (r * 0.90, 0), (r * 0.97, 0.003), (r, 0.012), (r, h - 0.010), (r * 0.97, h - 0.002), (r * 0.92, h), (0, h)], target(), M.ceramic('borcan ' + color, color, 0.42, 0.25), at, 72)]
    out.append(lathe('Capac borcan', [(0, h), (0, h), (r * 0.99, h), (r * 0.99, h + 0.011), (r * 0.97, h + 0.013), (0, h + 0.013)], target(), M.wood(wood, 'obiect'), at, 72))
    out.append(lathe('Buton borcan', [(0, h + 0.012), (0, h + 0.012), (0.009, h + 0.012), (0.012, h + 0.022), (0.009, h + 0.029), (0, h + 0.030)], target(), M.wood(wood, 'obiect'), at, 40))
    return out
