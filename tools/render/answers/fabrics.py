"""Stofa patului tapitat: acelasi bloc moale, cu snur la cusatura, imbracat in tesatura, in bucle sau in catifea, vazut de aproape."""
import math

import bpy
import numpy as np

from kit import materials as M
from kit.core import srgb

from .shapes import target
from .upholstery import blender, cord, ease, frame, normals, outline, patch, rings

WIDE, DEEP, CORNER = 0.300, 0.330, 0.050          # amprenta blocului, ca la blocurile de material (mdf-vopsit.png)
SEAM, RISE = 0.074, 0.056                         # inaltimea cusaturii cu snur; cat se umfla perna deasupra ei
CORD = 0.0042                                     # raza snurului


def light_of(color):
    return np.array(srgb(color)[:3])


# ------------------------------------------------------------------ forma blocului
def high(x, z):
    """inaltimea pernei de sus: trei suluri umflate, despartite de cusaturi in lung, ca la tablia tapitata"""
    soft = 0.021                                              # distanta pana la contur, fara muchii pe diagonalele colturilor
    k = np.clip(-soft * np.log(np.exp((np.abs(x) - WIDE / 2) / soft) + np.exp((np.abs(z) - DEEP / 2) / soft)) / 0.090, 0, 1)
    rise = 1 - (1 - k) ** 3
    crown = (1 - np.abs(x / WIDE * 2) ** 2.4) * (1 - np.abs(z / DEEP * 2) ** 2.4)
    line = (x / WIDE + 0.5) * 3
    away = np.sqrt((line - np.clip(np.round(line), 1, 2)) ** 2 + 0.022 ** 2) - 0.013                  # pana la cusatura, cu fundul rotunjit
    near = np.clip(1 - 2 * away, 0, 1)                         # 1 pe cusatura, 0 in mijlocul sulului
    return SEAM + RISE * (0.80 * rise ** 0.70 + 0.20 * crown * rise) - 0.030 * (1 - np.sqrt(1 - (0.985 * near) ** 2.2)) * rise ** 1.4


def travel(section, half):
    """drumul pe suprafata, de-a lungul unei sectiuni: pozitiile de la -half la +half si lungimea parcursa pana la fiecare"""
    q = np.linspace(-half, half, 8001)
    return q, np.concatenate([[0], np.cumsum(np.hypot(np.diff(q), np.diff(section(q))))])


def top(step, inset=0.0):
    """perna de sus: grila, normala si drumul pe suprafata de la contur pana la fiecare inel (inelele stau la pasi egali pe suprafata)"""
    q, far = travel(lambda x: high(x, 0 * x), WIDE / 2)
    q, far = q[:4001] + WIDE / 2, far[:4001]
    run = np.linspace(0, far[-1], round(far[-1] / step) + 1)
    X, Z, _ = rings(WIDE, DEEP, CORNER, step, np.interp(run, far, q))
    h = 0.0005
    n = np.stack([high(X - h, Z) - high(X + h, Z), 0 * X + 2 * h, high(X, Z - h) - high(X, Z + h)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.stack([X, high(X, Z) - inset, Z], axis=-1), n, np.broadcast_to(run, X.shape)


def side(step, inset=0.0):
    """banda laterala, de la podea la cusatura: bombata, intoarsa sub bloc la podea"""
    p, out, s = outline(WIDE, DEEP, CORNER, step)
    t = np.linspace(0, 1, round(SEAM / step) + 1)
    bulge = 0.0100 * np.sin(np.pi * np.clip(t, 0, 1)) ** 0.75 - 0.010 * np.clip(1 - t / 0.10, 0, 1) ** 2 - inset
    grid = np.empty((len(p), len(t), 3))
    for k in (0, 1):
        grid[..., 2 * k] = p[:, None, k] + out[:, None, k] * bulge[None]
    grid[..., 1] = 0.0012 + (SEAM - 0.0012) * t[None]
    return grid, s, t * SEAM


def seam(step, radius=CORD, around=40):
    """snurul de la cusatura"""
    return cord(outline(WIDE, DEEP, CORNER, step), SEAM + 0.0005, radius, around, 0.0012)


def same_frame():
    """cadrul comun: conturul blocului, cu loc si pentru bucle"""
    p, out, _ = outline(WIDE, DEEP, CORNER, 0.02)
    p = p + out * 0.013
    frame([(x, y, z) for y in (0.0, SEAM + 0.010) for x, z in p])


def body(material, inset):
    """miezul: ce se vede in golurile dintre fire"""
    for grid in (top(0.005, inset)[0], side(0.005, inset)[0], seam(0.005, CORD - inset, 16)[0]):
        patch('Miez', grid, material)


# ------------------------------------------------------------------ tesatura
def threads(u, v, pitch, seed, warp, weft, up=0.26, half=0.46):
    """fire rotunde, rasucite, care trec pe rand unul peste altul: inaltimea si culoarea in fiecare punct (u, v = metri; pitch = un fir)"""
    dice = np.random.default_rng(seed)
    a, b = u / pitch, v / pitch
    a = a + 0.10 * np.sin(b * 0.33 + 1.0) + 0.05 * np.sin(b * 0.87 + a * 0.21)
    b = b + 0.10 * np.sin(a * 0.29 + 2.0) + 0.05 * np.sin(a * 0.81 + b * 0.19 + 4.0)
    out, tone = [], []
    for along, across, shades, first in ((b, a, warp, 0), (a, b, weft, 1)):
        n = 1024
        colors = np.stack([light_of(c) for c in shades])[dice.integers(0, len(shades), n)] * dice.uniform(0.94, 1.06, (n, 1))
        fat, start = dice.uniform(0.88, 1.10, n), dice.uniform(0, 6.28, n)
        own, j = np.floor(across).astype(int), np.floor(along - 0.5).astype(int)
        f = ease(along - 0.5 - j, 0.12, 0.88)
        wave = np.where((own + j + first) % 2 == 0, 1 - 2 * f, 2 * f - 1)       # +1 deasupra, -1 dedesubt
        line = (own + 400) % n
        d = (2 * (across - own) - 1) / (fat[line] * (1 + 0.07 * np.sin(along * 0.47 + start[line])))
        cut = np.sqrt(np.clip(1 - d * d, 0, 1))
        twist = np.sin(2 * np.pi * along * 0.85 + d * 2.6 + start[line])       # rasucirea firului: dungi oblice pe el
        high = pitch * (up * wave + half * cut * (1 + 0.10 * twist))
        out.append(np.where(np.abs(d) < 1, high, -pitch))
        tone.append(colors[line] * (0.91 + 0.09 * twist)[..., None])
    height = np.maximum(np.maximum(out[0], out[1]), -0.20 * pitch)
    deep = np.clip((height / pitch + 0.20) / 0.70, 0, 1)
    return height, np.where((out[0] > out[1])[..., None], tone[0], tone[1]) * (0.60 + 0.40 * deep ** 0.8)[..., None]


@M.once
def yarn(name='fire'):
    t = M.Tree(name)
    at = t.object_coords()
    fuzz = t.noise(at, scale=1300, detail=3, rough=0.75)
    color = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: t.linear(fuzz, 0.3, 0.7, 0.86, 1.12), 3: 1.0, 4: t.attribute('culoare', out=0)})
    return t.surface(Base_Color=color, Roughness=1.0, Specular_IOR_Level=0.0, Sheen_Weight=0.30, Sheen_Roughness=0.6, Normal=t.bump(fuzz, 0.0009, 0.6))


def rgba(color):
    return ('FLOAT_COLOR', np.concatenate([np.clip(color, 0, 1), np.ones((*color.shape[:2], 1))], axis=-1))


def woven(pitch=0.0060, step=0.0008, warp=('#ebdecb', '#e6d9c4', '#efe4d3'), weft=('#dcc8ad', '#d5c0a4', '#e2d0b7')):
    """firele au grosimea lor: trec unele peste altele, iar la cusatura intra sub snur"""
    skin = yarn()
    same_frame()
    body(M.paint('miez', '#978368', 1.0, 0.0), 0.0040)

    def dress(name, grid, n, u, v, free, size=pitch, seed=1):
        lift, color = threads(u, v, size, seed, warp, weft)
        patch(name, grid + n * (lift * free)[..., None], skin, {'culoare': rgba(color)})
    grid, n, run = top(step)
    # firele se masoara pe suprafata, nu de sus: altfel pe panta de la margine ar iesi lungite
    u, v = np.interp(grid[..., 0], *travel(lambda x: high(x, 0 * x), WIDE / 2)), np.interp(grid[..., 2], *travel(lambda z: high(0 * z, z), DEEP / 2))
    dress('Fata', grid, n, u, v, 0.15 + 0.85 * ease(run, 0.001, 0.010))
    grid, s, y = side(step)
    S, Y = np.meshgrid(s, y, indexing='ij')
    dress('Banda', grid, normals(grid), S, Y, 0.15 + 0.85 * ease(SEAM - Y, 0.002, 0.010) * ease(Y, 0.0, 0.006), seed=2)
    grid, s, r = seam(step, CORD, 48)
    S, R = np.meshgrid(s, r, indexing='ij')
    size = 2 * np.pi * CORD * math.sqrt(0.5) / 6              # firele snurului merg in diagonala si se inchid pe contur
    dress('Snur', grid, normals(grid), (S + R) * math.sqrt(0.5), (S - R) * math.sqrt(0.5), 0.8, size=size, seed=3)


# ------------------------------------------------------------------ bucle
@M.once
def boucle_yarn(name='fir buclat', color='#dacdb8', own=0.15):
    """lana: `own` = lumina care trece prin fire si umple golurile dintre carlionti"""
    t = M.Tree(name)
    pick = t.new('ShaderNodeHairInfo', out='Random')
    tint = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: t.linear(pick, 0, 1, 0.92, 1.06), 2: t.linear(pick, 0, 1, 0.92, 1.06), 3: 1.0, 4: srgb(color)})
    return t.surface(Base_Color=tint, Roughness=1.0, Specular_IOR_Level=0.0, Sheen_Weight=0.35, Sheen_Roughness=0.6, Emission_Color=tint, Emission_Strength=own)


def scatter(size, seed=5):
    """locuri raspandite uniform pe tot blocul, la cel putin `size` unul de altul: punct si normala"""
    dice = np.random.default_rng(seed)
    grid, n, _ = top(0.002)
    places = [(grid.reshape(-1, 3), n.reshape(-1, 3))]
    for grid in (side(0.002)[0], seam(0.002, CORD, 24)[0][:, 1:]):
        places.append((grid.reshape(-1, 3), normals(grid).reshape(-1, 3)))
    p, n = (np.concatenate(k) for k in zip(*places))
    order = dice.permutation(len(p))
    p, n, taken, keep = p[order], n[order], {}, []
    for i, spot in enumerate(p):
        cell = tuple((spot // size).astype(int))
        near = [taken[c] for c in ((cell[0] + a, cell[1] + b, cell[2] + c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)) if c in taken]
        if all(((spot - q) ** 2).sum() > size ** 2 for q in near):
            taken[cell] = spot
            keep.append(i)
    return p[keep], n[keep], dice


def loops(p, n, dice, radius=(0.0045, 0.0066), thick=0.0020, turns=(1.5, 2.2), plies=3, points=40):
    """cate un carliont in fiecare loc: un inel strans, cu una-doua ture, din trei fire rasucite intre ele, pe jumatate iesit din stofa"""
    count = len(p)
    one = lambda low, high: dice.uniform(low, high, count)[:, None]
    a = np.cross(n, dice.normal(size=(count, 3)))
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    lean = np.radians(one(0, 65))
    up = np.cross(n, a) * np.cos(lean) + n * np.sin(lean)     # planul carliontului: de la culcat la aproape in picioare
    face = np.cross(a, up)
    r, t = one(*radius), np.linspace(0, 1, points)[None]
    turn = 2 * np.pi * t * one(*turns) + one(0, 6.28)
    wobble = 1 + 0.13 * np.sin(turn * 2 + one(0, 6.28)) + 0.10 * np.sin(turn * 3 + one(0, 6.28)) - 0.22 * t
    path = p[:, None] + n[:, None] * (one(-0.15, 0.50) * r + thick * 0.8)[..., None]
    path = path + (a[:, None] * np.cos(turn)[..., None] + up[:, None] * np.sin(turn)[..., None]) * (r * wobble)[..., None]
    path = path + face[:, None] * ((t - 0.5) * thick * 2.6 * one(0.6, 1.3) + 0.22 * r * np.sin(turn * 1.5 + one(0, 6.28)))[..., None]
    path[..., 1] = np.maximum(path[..., 1], thick * 1.2)      # niciunul sub podea
    away = path - path.mean(axis=1, keepdims=True)
    away /= np.maximum(np.linalg.norm(away, axis=-1, keepdims=True), 1e-9)
    size = thick * one(0.85, 1.15) * (1 + 0.14 * np.sin(turn * 2.3 + one(0, 6.28)))
    strands = []
    for k in range(plies):
        phase = 2 * np.pi * k / plies + turn * 2.6
        strands.append(path + (size * 0.52)[..., None] * (np.cos(phase)[..., None] * away + np.sin(phase)[..., None] * face[:, None]))
    return np.concatenate(strands), np.concatenate([size * 0.60] * plies)


def curves(name, strands, radius, material):
    data = bpy.data.hair_curves.new(name)
    count, points = strands.shape[:2]
    data.add_curves([points] * count)
    co = strands.reshape(-1, 3)
    data.attributes['position'].data.foreach_set('vector', blender(co).astype(np.float32).ravel())
    layer = data.attributes.get('radius') or data.attributes.new('radius', 'FLOAT', 'POINT')
    layer.data.foreach_set('value', radius.astype(np.float32).ravel())
    data.materials.append(material)
    thing = bpy.data.objects.new(name, data)
    target().objects.link(thing)
    bpy.context.scene.cycles_curves.shape = 'THICK'
    return thing


def boucle(size=0.0086):
    same_frame()
    body(M.paint('miez bucle', '#d1c2a9', 1.0, 0.0), 0.0004)
    p, n, dice = scatter(size)
    curves('Bucle', *loops(p, n, dice), boucle_yarn())


# ------------------------------------------------------------------ catifea
@M.once
def pile(name='catifea', dark='#b19e89', middle='#d1c1aa', light='#f3e9d9', rim='#fefaf3', at=(0.08, 0.30, 0.56, 0.86)):
    """catifea: privita de sus e adanca, privita razant e luminoasa; `culcat` = incotro sta firul in fiecare punct"""
    t = M.Tree(name)
    lean = t.attribute('culcat')
    fine = t.vector('SUBTRACT', t.noise(t.object_coords(), scale=700, detail=2, color=True), (0.5, 0.5, 0.5))
    normal = t.vector('NORMALIZE', t.vector('ADD', t.new('ShaderNodeNewGeometry', out=1), t.vector('ADD', lean, t.vector('SCALE', fine, 0.16))))
    facing = t.new('ShaderNodeLayerWeight', {0: 0.5, 1: normal}, out=1)
    color = t.ramp(facing, tuple(zip(at, (dark, middle, light, rim))))
    return t.surface(Base_Color=color, Roughness=1.0, Specular_IOR_Level=0.0, Sheen_Weight=0.6, Sheen_Roughness=0.30, Sheen_Tint=srgb('#fff1dc'), Normal=normal)


def brushed(points, much=1.0):
    """incotro e culcat firul: aproape peste tot la fel, cu mici abateri, ca dupa o mana trecuta peste el (vectori in Blender)"""
    x, z = points[..., 0], points[..., 2]
    amount = much * (0.26 + 0.08 * (np.sin(x * 31 + z * 17) * np.sin(z * 23 - x * 11) + 0.6 * np.sin(x * 57 - z * 39)))
    return ('FLOAT_VECTOR', np.stack([amount * 0.45, amount * -0.90, 0 * x], axis=-1))


def velvet(step=0.0009):
    same_frame()
    grid, _, _ = top(step)
    patch('Fata', grid, pile(), {'culcat': brushed(grid)})
    grid, _, _ = side(step)
    patch('Banda', grid, pile(), {'culcat': brushed(grid, 0.5)})
    grid, _, _ = seam(step)
    patch('Snur', grid, pile('catifea snur', light='#d7c8b1', rim='#e6d9c5'), {'culcat': brushed(grid, 0.0)})


PICTURES = {'fabric-woven': (woven, 'placa'), 'fabric-boucle': (boucle, 'placa'), 'fabric-velvet': (velvet, 'placa')}
