"""Masina de spalat rufe, cu incarcare din fata sau de sus: acelasi corp, acelasi panou, aceeasi camera; se schimba doar locul pe unde intra rufele."""
import math

import numpy as np
from mathutils import Matrix

from kit import materials as M
from kit.appliances import _disc
from kit.core import box, grid_mesh, put, room, srgb
from kit.props import circle

from . import looks  # noqa: F401  (inoxul satinat)
from .shapes import flat, oblong, target

WIDE, HIGH, DEEP = 0.600, 0.850, 0.560
FOOT, PANEL, LID, WALL = 0.022, 0.118, 0.030, 0.018          # picioarele, panoul de comenzi, placa de sus, grosimea tablei
TOP, SPLIT, FRONT = HIGH - LID, HIGH - LID - PANEL, DEEP / 2


def enamel():
    return M.lacquer('email', '#f2f2f1', 0.34)


def upright(name, contour, thick, material, z, radius=0.003, holes=()):
    """placa in picioare, cu fata spre privitor: contur (x, y in sus), fata din spate la adancimea z"""
    thing = flat(name, contour, thick, material, radius=radius, holes=holes)
    thing.matrix_world = Matrix.Translation(room(0, 0, z + thick / 2)) @ Matrix.Rotation(math.radians(90), 4, 'X')
    return thing


def turned(name, profile, at, material, facing='z', segments=144):
    """corp de rotatie cu axa spre privitor ('z') sau in sus ('y'); profil = [(raza, cat iese)]; atributul `tambur` = (tura, drumul pe profil)"""
    a, p = np.linspace(0, 2 * math.pi, segments, endpoint=False), np.asarray(profile, dtype=np.float64)
    grid = np.stack([np.cos(a)[:, None] * p[None, :, 0], np.sin(a)[:, None] * p[None, :, 0], np.broadcast_to(p[None, :, 1], (segments, len(p)))], axis=-1)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(90 if facing == 'z' else 0), 4, 'X')
    thing = put(name, grid_mesh(name, grid, closed_u=True), target(), [material], place)
    co = np.empty(len(thing.data.vertices) * 3, dtype=np.float32)
    thing.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    near = np.linalg.norm(np.stack([np.hypot(co[:, 0], co[:, 1]), co[:, 2]], axis=1)[:, None] - p[None], axis=2).argmin(axis=1)
    seen = np.stack([co[:, 0], co[:, 1], along[near]], axis=1).astype(np.float32)
    thing.data.attributes.new('tambur', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', seen.ravel())
    return thing


@M.once
def drum_steel():
    """tabla tamburului: inox cu gauri mici, in randuri decalate"""
    t = M.Tree('Tambur')
    x = t.new('ShaderNodeSeparateXYZ', [t.attribute('tambur')])
    angle = t.math('DIVIDE', t.math('ARCTAN2', x.node.outputs[1], x), 2 * math.pi)
    row = t.math('DIVIDE', x.node.outputs[2], 0.024)
    turn = t.math('ADD', t.math('MULTIPLY', angle, 48.0), t.math('MULTIPLY', t.math('FLOORED_MODULO', t.math('FLOOR', row), 2.0), 0.5))
    off = [t.math('ABSOLUTE', t.math('SUBTRACT', t.math('FRACT', q), 0.5)) for q in (turn, row)]
    hole = t.math('SUBTRACT', 1.0, t.smooth(t.math('SQRT', t.math('ADD', *[t.math('MULTIPLY', q, q) for q in off])), 0.15, 0.21))
    return t.surface(Base_Color=t.mix(hole, srgb('#cbc9c5'), srgb('#2f2d2b')), Metallic=t.math('SUBTRACT', 1.0, hole), Roughness=0.32)


def body(door=None):
    """corpul alb, din table: laterale presate, fata (cu gura usii, daca are), panoul de comenzi, picioarele; `door` = (inaltimea centrului, raza gurii)"""
    white, x, seam = enamel(), WIDE / 2, M.paint('rost', '#9a958e', 0.8)
    for sx in (-1, 1):
        box('Lateral', (min(sx * x, sx * (x - WALL)), FOOT, -FRONT), (max(sx * x, sx * (x - WALL)), TOP, FRONT - 0.021), target(), white, 0.004, 5)
    panel = flat('Presaj', oblong(0.600, 0.370, 0.045), 0.0050, white, radius=0.0024)
    panel.matrix_world = Matrix.Translation(room(x - 0.0008, FOOT + 0.385, -0.010)) @ Matrix.Rotation(math.radians(90), 4, 'Y')
    box('Spate', (-x + 0.004, FOOT, -FRONT), (x - 0.004, TOP, -FRONT + 0.012), target(), white, 0.001)
    box('Fund', (-x + 0.004, FOOT, -FRONT + 0.004), (x - 0.004, FOOT + 0.012, FRONT - 0.022), target(), seam, 0.001)
    sheet = [(-x, FOOT), (x, FOOT), (x, SPLIT - 0.0012), (-x, SPLIT - 0.0012)]
    upright('Fata', sheet, 0.020, white, FRONT - 0.020, 0.0065, holes=[circle(door[1], 0, door[0], 128)] if door else ())
    box('Panou', (-x, SPLIT + 0.0012, FRONT - 0.020), (x, TOP - 0.0012, FRONT + 0.0015), target(), white, 0.0065, 6)
    box('Rost', (-x + 0.006, SPLIT - 0.010, FRONT - 0.034), (x - 0.006, TOP + 0.002, FRONT - 0.021), target(), seam, 0.001)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _disc('Picior', (sx * (x - 0.050), 0, sz * (FRONT - 0.050)), 0.023, FOOT + 0.004, M.paint('picior', '#3b3835', 0.7), segments=32)
    controls((SPLIT + TOP) / 2, FRONT + 0.0015)
    flap = [(px + 0.205, py + 0.105) for px, py in oblong(0.115, 0.095, 0.010)]
    upright('Clapeta', flap, 0.0032, white, FRONT - 0.0014, 0.0012)


def controls(y, z):
    """panoul: sertarul pentru detergent, butonul rotund, afisajul inchis si trei taste mici; acelasi la amandoua"""
    upright('Sertar', [(px - 0.198, py + y) for px, py in oblong(0.160, 0.078, 0.007)], 0.0040, enamel(), z - 0.0012, 0.0013)
    upright('Prindere', [(px - 0.198, py + y - 0.017) for px, py in oblong(0.118, 0.020, 0.005)], 0.0016, M.paint('prindere', '#aaa59d', 0.7), z + 0.0020, 0.0003)
    _disc('Inel buton', (-0.040, y, z - 0.001), 0.0400, 0.0035, M.paint('inel', '#d6d2cb', 0.5), 'z', 72)
    _disc('Buton', (-0.040, y, z), 0.0315, 0.022, M.metal('inox-satinat', 0.24), 'z', 72, soft=0.003)
    upright('Afisaj', [(px + 0.146, py + y) for px, py in oblong(0.150, 0.056, 0.006)], 0.0020, M.black_glass('afisaj', '#201f1e', 0.12), z - 0.0004, 0.0005)
    for i in range(3):
        _disc('Tasta', (0.252, y + 0.019 * (1 - i), z - 0.001), 0.0055, 0.003, M.paint('tasta', '#b7b2aa', 0.5), 'z', 24)


def front(y=0.366, r=0.228):
    """hubloul: inel satinat, rama inchisa, geamul si tamburul din spatele lui"""
    g = r - 0.082                                                                # raza geamului
    body(door=(y, g + 0.030))
    box('Capac', (-WIDE / 2 - 0.002, TOP + 0.0015, -FRONT - 0.002), (WIDE / 2 + 0.002, HIGH, FRONT + 0.006), target(), enamel(), 0.010, 6)
    at, steel = (0, y, FRONT), M.metal('inox-satinat', 0.27)
    turned('Umbra usii', [(r + 0.0055, -0.001), (r + 0.0055, 0.0010), (r - 0.02, 0.0010)], at, M.paint('umbra usii', '#6f6b66', 0.8))
    ring = [(r - 0.001, 0.001), (r, 0.018), (r - 0.002, 0.026), (r - 0.008, 0.032), (r - 0.018, 0.034), (r - 0.028, 0.032), (r - 0.035, 0.027), (r - 0.037, 0.018)]
    band = [(r - 0.036, 0.021), (r - 0.043, 0.026), (r - 0.058, 0.027), (r - 0.072, 0.024), (r - 0.080, 0.016), (g, 0.004), (g, -0.028)]
    drum = [(g - 0.002, -0.026), (g + 0.020, -0.030), (g + 0.058, -0.046), (g + 0.066, -0.070), (g + 0.066, -0.250), (g + 0.050, -0.276), (0.080, -0.290), (0.055, -0.282), (0.0, -0.280)]
    turned('Inel', ring, at, steel)
    turned('Rama', band, at, M.black_glass('rama hublou', '#242322', 0.14))
    turned('Tambur', drum, at, drum_steel())
    for k in range(3):
        rib = box('Paleta', (-0.020, -0.012, -0.235), (0.020, 0.040, -0.070), target(), M.metal('inox-satinat', 0.34), 0.016, 6)
        rib.matrix_world = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(35 + 120 * k), 4, 'Y') @ Matrix.Translation(room(0, -(g + 0.062), 0)) @ rib.matrix_world
    turned('Geam', [(g + 0.001, 0.010), (g - 0.005, 0.001), (g - 0.016, -0.018), (g - 0.036, -0.038), (g - 0.072, -0.052), (0.0, -0.057)], at, M.sheet_glass('hublou', '#d3d5d4'))


def top(opened=50, mouth=0.176, middle=0.030):
    """incarcarea de sus: capacul ridicat, sub el gura rotunda si tamburul"""
    body()
    white, x = enamel(), WIDE / 2
    plate = [(-x - 0.002, -FRONT - 0.006), (x + 0.002, -FRONT - 0.006), (x + 0.002, FRONT + 0.002), (-x - 0.002, FRONT + 0.002)]
    flat('Placa', plate, LID - 0.0015, white, (0, TOP + 0.0015, 0), radius=0.0085, holes=[circle(mouth, 0, -middle, 128)])
    at = (0, HIGH, middle)
    m = mouth
    turned('Guler', [(m + 0.002, -0.010), (m - 0.004, -0.012), (m - 0.008, -0.020), (m - 0.008, -0.050), (m - 0.002, -0.058)], at, M.paint('guler', '#cfcac3', 0.45), 'y')
    turned('Tambur', [(m - 0.006, -0.050), (m + 0.010, -0.066), (m + 0.022, -0.090), (m + 0.022, -0.400), (m, -0.425), (0.0, -0.430)], at, drum_steel(), 'y')
    turned('Butuc', [(0.060, -0.430), (0.056, -0.300), (0.040, -0.240), (0.022, -0.225), (0.0, -0.222)], at, M.paint('butuc', '#dedad3', 0.4), 'y')
    hinge = Matrix.Translation(room(0, HIGH + 0.004, middle - mouth - 0.040)) @ Matrix.Rotation(math.radians(-opened), 4, 'X')
    wide, deep = 0.225, 2 * mouth + 0.075
    lid = flat('Capac', [(px, py - deep / 2) for px, py in oblong(2 * wide, deep, 0.030)], 0.022, white, radius=0.007)
    lining = [(px, py - deep / 2) for px, py in oblong(2 * wide - 0.060, deep - 0.060, 0.022)]
    inner = flat('Fata capacului', lining, 0.006, M.paint('captuseala', '#dcd8d1', 0.45), (0, -0.0035, 0), radius=0.002)
    for part in (lid, inner):
        part.matrix_world = hinge @ part.matrix_world


VIEW = dict(view='corp', azimuth=36, elevation=27, away=6, key_at=(-66, 48), key=0.72, sky=0.40)
# capacul ridicat cere inaltime: cu masurile astea corpul masinii are aceeasi marime in amandoua imaginile
PICTURES = {'washer-front': (front, {**VIEW, 'fill_box': (0.93, 0.80)}), 'washer-top': (top, {**VIEW, 'fill_box': (0.93, 0.90)})}
