"""Lucruri moi: perne, asternut (simulare de panza), haine pe bara, stive impaturite, cosuri, fotoliu."""
import hashlib
import math
import os
import time

import bpy
import numpy as np
from mathutils import Matrix

from . import materials as M
from .core import box, collection, grid_mesh, put, rnd, room, smooth_curve, span, tube

CACHE = {'dir': None}        # aici se pastreaza simularile, ca previzualizarile sa nu le refaca


def target():
    return collection('Decor')


def _cloth(name, color, scale=1100.0, slub=0.5, stripe=None):
    return M.linen(name, color, stripe, scale, slub=slub)


def cushion(name, size, material=None, at=(0, 0, 0), yaw=0.0, tilt=0.0, roll=0.0, round_v=0.42, round_h=0.16, crown=0.0, soft=0.006, seed=None, piping=None, nu=120, nv=48, cloth=None):
    """perna de tapiterie: (latime x, grosime y, adancime z); round_v = cat de rotunda e pe grosime, round_h = cat de rotunjite sunt colturile. `at` = centrul"""
    seed, material = seed or name, material or _cloth('perna ' + cloth, cloth, 900.0, 0.8)
    a, b, c = size[0] / 2, size[1] / 2, size[2] / 2
    phi, theta = np.linspace(0, 2 * math.pi, nu, endpoint=False), np.linspace(-math.pi / 2, math.pi / 2, nv)
    P, T = np.meshgrid(phi, theta, indexing='ij')

    def power(value, e):
        return np.sign(value) * np.abs(value) ** e
    ring = power(np.cos(T), round_v)
    x, z, y = a * ring * power(np.cos(P), round_h), c * ring * power(np.sin(P), round_h), b * power(np.sin(T), round_v)
    if crown:                       # mijlocul mai plin decat marginile
        y = y * (1 + crown * (1 - np.clip(np.abs(x) / a, 0, 1) ** 2.2) * (1 - np.clip(np.abs(z) / c, 0, 1) ** 2.2))
    k = [rnd(seed, i) * 6 for i in range(6)]
    push = soft * (np.sin(x * 9 / max(a, 0.1) * 0.5 + k[0]) * np.cos(z * 7 / max(c, 0.1) * 0.5 + k[1]) + 0.6 * np.sin(x * 23 + z * 17 + k[2]))
    y = y + push * (np.abs(np.sin(T)) ** 0.5)
    grid = np.stack([x, -z, y], axis=-1)
    weave = np.stack([x + 0.7 * y * np.sign(np.cos(P)), z + 0.7 * y * np.sign(np.sin(P)), 0 * x], axis=-1)
    mesh = grid_mesh(name, grid, closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', weave)})
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(tilt), 4, 'X') @ Matrix.Rotation(math.radians(roll), 4, 'Y')
    out = [put(name, mesh, target(), [material], place)]
    if piping:
        seam = np.stack([a * power(np.cos(phi), round_h) * 1.004, 0 * phi, c * power(np.sin(phi), round_h) * 1.004], axis=-1)
        cord = tube(name + ' vipusca', [tuple(p) for p in np.concatenate([seam, seam[:1]])], 0.0042, target(), piping, 10, caps=False)
        cord.matrix_world = place @ cord.matrix_world
        out.append(cord)
    return out


def pillow(name, width, height, thick, material, at, tilt=0.0, yaw=0.0, roll=0.0, seed=None, n=90):
    """perna de dormit: colturi subtiri, mijloc plin, cute care pornesc din colturi. Sta in picioare pe latura de jos, sprijinita (tilt in grade fata de verticala)"""
    seed = seed or name
    u = np.linspace(-1, 1, n)
    U, V = np.meshgrid(u, u, indexing='ij')
    body = np.clip(1 - np.abs(U) ** 2.7, 0, 1) ** 0.60 * np.clip(1 - np.abs(V) ** 2.5, 0, 1) ** 0.60
    k = [rnd(seed, i) * 6 for i in range(8)]
    corner = (np.abs(U) * np.abs(V)) ** 1.5
    scale = min(width, height) / 0.46
    creases = (0.010 * np.sin(9 * np.arctan2(V, U) + k[0]) * corner * body + 0.006 * np.sin(5 * U + 3 * V + k[1]) * body + 0.004 * np.sin(11 * U - 7 * V + k[2]) * body) * scale
    pinch = 1 - 0.030 * (1 - np.abs(V) ** 2) * np.abs(U) ** 6, 1 - 0.030 * (1 - np.abs(U) ** 2) * np.abs(V) ** 6
    x, y = U * width / 2 * pinch[0], V * height / 2 * pinch[1]
    # conturul nu e o linie dreapta: marginea de sus se lasa la mijloc, celelalte joaca putin
    y = y - 0.030 * height * np.exp(-((U - 0.16 * np.sin(k[3])) / 0.42) ** 2) * np.clip(V, 0, 1) ** 2 + 0.010 * height * np.sin(3.2 * U + k[4]) * np.abs(V) ** 3
    x = x + 0.008 * width * np.sin(3.6 * V + k[5]) * np.abs(U) ** 3
    sag = -0.16 * thick * (V > 0) * V          # partea de sus mai subtire
    out = []
    place = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(-tilt), 4, 'X') @ Matrix.Rotation(math.radians(roll), 4, 'Y') @ Matrix.Translation((0, 0, height / 2))
    weave = np.stack([x, y, 0 * x], axis=-1)
    for side in (1, -1):
        depth = (thick / 2 * body + creases * (1 if side > 0 else 0.6) + sag * body) * side
        grid = np.stack([x, -depth, y], axis=-1)
        out.append(put(name, grid_mesh(name, grid if side < 0 else grid[::-1], attributes={'tesut': ('FLOAT_VECTOR', weave if side < 0 else weave[::-1])}), target(), [material], place))
    return out


# ------------------------------------------------------------------ panza simulata
def simulate(key, grid, obstacles, frames=70, pins=None, stiff=8.0, bend=0.6, mass=0.35, air=2.0, friction=12.0, shrink=0.0, gap=0.006, folds=False):
    """lasa o panza (grila de puncte, in Blender) sa cada peste obstacole (obiecte); intoarce grila asezata. Rezultatul se tine minte pe disc"""
    grid = np.asarray(grid, dtype=np.float64)
    parts = [np.array(o.matrix_world).round(4).tobytes() + str(len(o.data.vertices)).encode() for o in obstacles]
    stamp = hashlib.blake2b(b''.join([repr((key, frames, stiff, bend, mass, air, friction, shrink, gap)).encode(), grid.round(4).tobytes(), *(pins.tobytes() if pins is not None else b'',), *parts]), digest_size=8).hexdigest()
    path = os.path.join(CACHE['dir'], f'panza-{key}-{stamp}.npy') if CACHE['dir'] else None
    if path and os.path.exists(path):
        return np.load(path)
    nu, nv = grid.shape[:2]
    scene = bpy.context.scene
    thing = put('panza', grid_mesh('panza', grid), collection('Simulare'))
    if pins is not None:
        group = thing.vertex_groups.new(name='prins')
        group.add([int(i) for i in np.flatnonzero(pins.ravel())], 1.0, 'REPLACE')
    cloth = thing.modifiers.new('panza', 'CLOTH')
    s, c = cloth.settings, cloth.collision_settings
    s.quality, s.mass, s.air_damping = 5, mass, air
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness, s.bending_stiffness = stiff * 0.5, bend
    s.shrink_min = shrink
    if pins is not None:
        s.vertex_group_mass = 'prins'
    c.collision_quality, c.distance_min, c.use_self_collision, c.self_distance_min = 2, gap, folds, gap * 0.8
    made = []
    for o in obstacles:
        hit = o.modifiers.new('obstacol', 'COLLISION')
        o.collision.thickness_outer, o.collision.cloth_friction, o.collision.use_culling = gap, friction, False        # fara `use_culling` panza cade prin grilele cu normala in jos
        made.append((o, hit))
    cloth.point_cache.frame_start, cloth.point_cache.frame_end = 1, frames
    scene.frame_start, scene.frame_end = 1, frames
    began = time.time()
    for f in range(1, frames + 1):
        scene.frame_set(f)
        if f % 10 == 0:
            print(f'[panza] {key}: {f}/{frames}, {time.time() - began:.0f} s', flush=True)
    done = thing.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    co = np.empty(nu * nv * 3, dtype=np.float32)
    done.vertices.foreach_get('co', co)
    result = co.reshape(nu, nv, 3).astype(np.float64)
    for o, hit in made:
        o.modifiers.remove(hit)
    bpy.data.objects.remove(thing)
    scene.frame_set(1)
    if path:
        os.makedirs(CACHE['dir'], exist_ok=True)
        np.save(path, result)
    return result


def smooth_grid(grid, times=1):
    for _ in range(times):
        g = np.pad(grid, ((1, 1), (1, 1), (0, 0)), mode='edge')
        grid = 0.5 * grid + 0.125 * (g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:])
    return grid


def fabric(name, grid, material, thickness=0.004, weave_size=None, levels=1):
    nu, nv = grid.shape[:2]
    lu = weave_size[0] if weave_size else np.linalg.norm(np.diff(grid[:, nv // 2], axis=0), axis=1).sum()
    lv = weave_size[1] if weave_size else np.linalg.norm(np.diff(grid[nu // 2], axis=0), axis=1).sum()
    U, V = np.meshgrid(np.linspace(0, lu, nu), np.linspace(0, lv, nv), indexing='ij')
    thing = put(name, grid_mesh(name, grid, attributes={'tesut': ('FLOAT_VECTOR', np.stack([U, V, 0 * U], axis=-1))}), target(), [material])
    solid = thing.modifiers.new('grosime', 'SOLIDIFY')
    solid.thickness, solid.offset = thickness, -1        # grilele de aici au normala in jos: grosimea creste in sus
    if levels:
        sub = thing.modifiers.new('neted', 'SUBSURF')
        sub.levels = sub.render_levels = levels
    return thing


def bedding(x, z0, z1, width, top, floor=0.06, seed='asternut', sheet='#eae2d4', duvet='#d8cab4', throw='#94714f', front='#c7b393', mattress=0.20, pillows=2, throw_at=0.60, frame=None):
    """salteaua, cearsaful, pilota lasata sa cada peste pat, un pled la picioare si pernele; `top` = fata de sus a saltelei"""
    out = []
    white, linen = _cloth('cearsaf ' + sheet, sheet, 1500.0, 0.3), _cloth('pilota ' + duvet, duvet, 1000.0, 0.7)
    half = width / 2
    out += cushion('Saltea', (width, mattress, z1 - z0), white, (x, top - mattress / 2, (z0 + z1) / 2), round_v=0.16, round_h=0.07, soft=0.0015)
    bed = out[0]
    # obstacol simplu: saltea + cadrul de dedesubt, putin mai inguste decat panza
    block = box('Obstacol pat', (x - half, floor, z0), (x + half, top, z1), collection('Simulare'), white, 0.03, 4)
    block.hide_render = True
    solid = [block]
    if frame:                # rama patului: (latime, inaltime, pana unde vine in fata)
        solid.append(box('Obstacol rama', (x - frame[0] / 2, 0.0, z0), (x + frame[0] / 2, frame[1], frame[2]), collection('Simulare'), white, 0.006, 3))
        solid[-1].hide_render = True
    side, foot = 0.24, 0.10
    head = z0 + (z1 - z0) * 0.34
    nu, nv = 104, 92
    us, vs = np.linspace(-half - side, half + side, nu), np.linspace(head, z1 + foot, nv)
    U, V = np.meshgrid(us, vs, indexing='ij')
    lift = top + 0.03 + 0.012 * np.sin(U * 5 + rnd(seed) * 6) * np.sin(V * 4) + 0.03 * np.clip(1 - (V - head) / 0.35, 0, 1)
    start = np.stack([x + U, -V, lift], axis=-1)
    fallen = simulate(seed + '-pilota', start, solid, frames=46, stiff=14, bend=4.0, mass=0.9, air=1.5, gap=0.010)
    puff = smooth_grid(fallen, 1)
    out.append(fabric('Pilota', puff, linen, 0.022, (2 * (half + side), z1 + foot - head)))
    # marginea de sus a pilotei, intoarsa
    turn = 0.20
    roll = []
    for i in range(0, nu):
        a = puff[i, 0]
        roll.append([a + np.array([0, -0.0 - turn * t, 0.026 + 0.010 * math.sin(i * 0.35) * t + 0.004 * math.sin(i * 1.3 + t * 3)]) for t in np.linspace(0, 1, 14)])
    fold = np.array(roll)
    inner = np.abs(fold[:, 0, 0] - x) < half + 0.02
    fold = fold[inner]
    edge = np.array([[p + np.array([0, 0.016, -0.012]) for p in fold[:, 0]], [p + np.array([0, 0.012, 0.010]) for p in fold[:, 0]]]).transpose(1, 0, 2)
    out.append(fabric('Pilota intoarsa', np.concatenate([edge, fold], axis=1), white, 0.010))
    if throw:
        z = z0 + (z1 - z0) * throw_at
        nu2, nv2 = 116, 40
        us, vs = np.linspace(-half - 0.27, half + 0.27, nu2), np.linspace(z, z + 0.52, nv2)
        U, V = np.meshgrid(us, vs, indexing='ij')
        turn = math.radians(-4.5)          # aruncat putin stramb
        middle = z + 0.26
        start = np.stack([x + 0.03 + U * math.cos(turn) - (V - middle) * math.sin(turn), -(middle + U * math.sin(turn) + (V - middle) * math.cos(turn) + 0.02 * np.sin(U * 3)), np.full_like(U, top + 0.10) + 0.02 * np.sin(U * 7) * np.sin(V * 9)], axis=-1)
        bump = put('Obstacol pilota', grid_mesh('Obstacol pilota', puff + np.array([0, 0, 0.022])), collection('Simulare'))
        bump.hide_render = True
        laid = simulate(seed + '-pled', start, [bump, *solid], frames=44, stiff=9, bend=1.2, mass=0.6, air=1.5, gap=0.007)
        out.append(fabric('Pled', smooth_grid(laid, 1), M.wool('pled ' + throw, throw, throw, 0.007), 0.007))
    tall, wide = 0.46, min(0.66, width / max(pillows, 1) * 0.96)
    small = _cloth('perna mica ' + front, front, 900.0, 0.8)
    for i in range(pillows):
        cx = x + (i - (pillows - 1) / 2) * width / pillows * 0.98
        out += pillow(f'Perna {i}', wide, tall, 0.19, white, (cx, top + 0.004, z0 + 0.225), tilt=22 + 3 * rnd(seed, i), yaw=span(seed, 20 + i, -3, 3), roll=span(seed, 60 + i, -1.5, 1.5), seed=f'{seed}{i}')
        out += pillow(f'Perna mica {i}', wide * 0.92, tall * 0.90, 0.18, small, (cx + span(seed, 30 + i, -0.02, 0.02), top + 0.010, z0 + 0.43), tilt=31 + 3 * rnd(seed, i + 9), yaw=span(seed, 40 + i, -5, 5), roll=span(seed, 70 + i, -3, 3), seed=f'{seed}m{i}')
    return out


# ------------------------------------------------------------------ haine
def garment(at, length, color, width=0.055, depth=0.44, seed='haina'):
    """haina pe umeras, vazuta din lateral (umerasul sta perpendicular pe perete). `at` = locul de pe bara"""
    x, y, z = at
    out, cloth = [], _cloth('haina ' + color, color, 1300.0, 0.45)
    k = [rnd(seed, i) * 6 for i in range(8)]
    P, T = np.meshgrid(np.linspace(0, 2 * math.pi, 84, endpoint=False), np.linspace(0, 1, 60), indexing='ij')
    shoulder = np.clip(T / 0.10, 0, 1) ** 0.55
    half_d = depth / 2 * (0.16 + 0.84 * shoulder) * (1 + 0.05 * T)
    half_w = (width / 2) * (0.35 + 0.65 * np.clip(T / 0.05, 0, 1) ** 0.6) * (1 + 0.45 * T)
    slope = 0.075 * np.abs(np.sin(P)) ** 1.6 * (1 - T) ** 3        # umerii cad spre margini
    folds = 1 + (0.10 + 0.34 * T) * (np.sin(P * 5 + k[0] + T * 1.2) * 0.55 + np.sin(P * 9 + k[1] - T * 0.8) * 0.35) * np.clip((T - 0.08) / 0.3, 0, 1)
    px = np.sign(np.cos(P)) * np.abs(np.cos(P)) ** 0.75 * half_w * folds + 0.012 * np.sin(T * 3 + k[2]) * T
    pz = np.sin(P) * half_d * (1 + 0.015 * np.sin(T * 7 + k[3]))
    py = -(0.045 + T * length + slope) - 0.010 * np.sin(P * 2 + k[4]) * T
    grid, weave = np.stack([x + px, -(z + pz), y + py], axis=-1), np.stack([P * 0.11, T * length, 0 * P], axis=-1)
    out.append(put('Haina', grid_mesh('Haina', grid[:, ::-1], closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', weave[:, ::-1])}), target(), [cloth]))
    n = 30                                                        # maneca dinspre privitor
    s = np.linspace(0, 1, n)
    reach = min(0.62, length * 0.62)
    axis = np.stack([x + 0.004 * np.sin(s * 5 + k[5]) + 0.004, y - 0.115 - s * reach, z + depth / 2 * 0.90 + 0.030 * np.sin(s * 2.4) + 0.006], axis=-1)
    arm, w2 = np.zeros((36, n, 3)), np.zeros((36, n, 3))
    for i, a in enumerate(np.linspace(0, 2 * math.pi, 36, endpoint=False)):
        r = 0.030 * (1 - 0.18 * s) * (1 + 0.10 * np.sin(a * 3 + s * 9 + k[6]) + 0.06 * np.sin(s * 40 + k[7]) * np.cos(a)) * np.clip(s / 0.03 + 0.45, 0, 1)
        arm[i, :, 0], arm[i, :, 1], arm[i, :, 2] = axis[:, 0] + np.cos(a) * r * 0.80, -(axis[:, 2] + np.sin(a) * r * 1.25), axis[:, 1]
        w2[i, :, 0], w2[i, :, 1] = a * 0.03, s * reach
    out.append(put('Maneca', grid_mesh('Maneca', arm[:, ::-1], closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', w2[:, ::-1])}), target(), [cloth]))
    wood = M.wood('stejar', 'obiect')
    arms = smooth_curve([(x, y - 0.115, z - depth / 2 * 0.86), (x, y - 0.062, z - depth * 0.22), (x, y - 0.040, z), (x, y - 0.062, z + depth * 0.22), (x, y - 0.115, z + depth / 2 * 0.86)], 8)
    out.append(tube('Umeras', arms, 0.0085, target(), wood, 12))
    hook = smooth_curve([(x, y - 0.040, z), (x, y - 0.016, z), (x, y + 0.004, z - 0.016), (x, y + 0.019, z - 0.002), (x, y + 0.008, z + 0.016)], 8)
    out.append(tube('Carlig umeras', hook, 0.0017, target(), M.metal('alama'), 10))
    return out


def hung_cloth(at, width=1.25, height=1.05, color='#a98a66', wall=0.0, seed='sal', material=None, frames=70):
    """sal mare de lana agatat intr-un cuier (simulare): prins la mijlocul marginii de sus, restul cade in falduri; `at` = varful agatatorii, wall = fata peretelui"""
    x, y, z = at
    nu, nv = 92, 78
    us, vs = np.linspace(-width / 2, width / 2, nu), np.linspace(0, height, nv)
    U, V = np.meshgrid(us, vs, indexing='ij')
    # pornire: panza deja stransa in evantai in jurul agatatorii, ca faldurile sa aiba de unde porni
    a = U / (width / 2) * 1.15
    wave = 0.022 * np.sin(U * 34 + rnd(seed) * 6) * np.clip(V / 0.15, 0.15, 1)
    reach = np.sqrt(U ** 2 + V ** 2)
    start = np.stack([x + np.sin(a) * reach * 0.55, -(z + 0.028 + wave + 0.02 * np.cos(a * 2)), y - np.cos(a * 0.75) * reach], axis=-1)
    pins = (np.abs(U) < width / nu * 1.6) & (V < height / nv * 1.6)
    panel = box('Obstacol perete', (x - 1.2, y - 2.0, wall - 0.05), (x + 1.2, y + 0.4, wall), collection('Simulare'), M.paint('obstacol', '#ffffff'), 0)
    panel.hide_render = True
    hung = simulate(f'{seed}-agatat', start, [panel], frames=frames, pins=pins, stiff=9, bend=0.5, mass=0.45, air=2.5, gap=0.007, folds=True)
    wool = material or M.wool('sal ' + color, color, color, 0.0055)
    return [fabric('Sal', smooth_grid(hung, 1), wool, 0.005, (width, height))]


def tote(at, width=0.36, height=0.38, color='#ddcfb6', seed='sacosa'):
    """sacosa de panza atarnata de toarte; `at` = agatatoarea"""
    x, y, z = at
    cloth, drop = _cloth('sacosa ' + color, color, 700.0, 0.9), 0.24
    out = pillow('Sacosa', width, height, 0.085, cloth, (x, y - drop - height, z + 0.035), tilt=-1.5, seed=seed)
    for dz, wide in ((0.012, 0.075), (0.052, 0.068)):
        path = smooth_curve([(x - wide, y - drop - 0.03, z + dz), (x - wide * 0.82, y - drop * 0.45, z + dz), (x - 0.010, y + 0.006, z + dz * 0.6), (x + 0.010, y + 0.006, z + dz * 0.6), (x + wide * 0.82, y - drop * 0.45, z + dz), (x + wide, y - drop - 0.03, z + dz)], 10)
        band = tube('Toarta sacosa', path, 0.0075, target(), cloth, 12)
        out.append(band)
    return out


WARDROBE = ('#e9e0d0', '#cfbfa5', '#8b6a4c', '#3d332b', '#d9cbb4', '#7c7a64', '#efe8dc', '#5a4636', '#b89d7a', '#a7a08d', '#2f2a27', '#c9b79a')


def clothes(x0, x1, y, z, seed='haine', lengths=(0.72, 1.0), step=0.062, palette=WARDROBE, gaps=()):
    """sir de haine pe bara, intre x0 si x1; gaps = locuri libere (x0, x1)"""
    out, x, i = [], x0, 0
    while x < x1:
        key = f'{seed}/{i}'
        if not any(a <= x <= b for a, b in gaps):
            out += garment((x, y, z), span(key, 1, *lengths), palette[int(rnd(key, 2) * len(palette))], span(key, 3, 0.042, 0.066), span(key, 4, 0.40, 0.44), key)
        x += step * span(key, 5, 0.82, 1.25)
        i += 1
    return out


def folded(at, size=(0.30, 0.044, 0.26), colors=('#e6ddcd', '#b99f7c', '#efe9dd'), seed='stiva', loose=0.0):
    """stiva de haine impaturite: fiecare cu marginea din fata rotunda; loose = 0..1, cat de diferite si de lejer asezate sunt"""
    out, y = [], at[1]
    for i, color in enumerate(colors):
        k = f'{seed}/{i}'
        w, t, d = size[0] * span(k, 1, 0.94 - 0.16 * loose, 1.02 + 0.03 * loose), size[1] * span(k, 2, 0.85 - 0.25 * loose, 1.2 + 0.45 * loose), size[2] * span(k, 3, 0.95 - 0.10 * loose, 1.02)
        cloth = _cloth('tricot ' + color, color, 700.0, 0.6)
        layers = 2 + (rnd(k, 7) < 0.45 * loose)                    # doua straturi, ca la o impaturire adevarata; un pulover gros are trei
        side, yaw = span(k, 4, -0.006, 0.006) * (1 + 2.6 * loose), span(k, 6, -1.6, 1.6) * (1 + 1.6 * loose)
        for j in range(layers):
            slip = loose * span(k, 10 + j, -0.006, 0.006)
            out += cushion('Impaturit', (w - loose * 0.012 * j, t * 1.08 / layers, d), cloth, (at[0] + side + slip, y + t * ((j + 0.5) / layers * 0.92 + 0.02), at[2] + span(k, 5, -0.005, 0.005) * (1 + 2 * loose) - loose * 0.004 * j), yaw=yaw, round_v=0.62, round_h=0.10, soft=0.0022 + 0.0022 * loose, seed=k + str(j), nu=90, nv=20)
        y += t * 0.98
    return out


def rolled(at, colors=('#e6dccb', '#c9b38f', '#efe8db'), radius=0.052, length=0.26, rows=2, seed='rulou'):
    """prosoape sau pleduri facute sul, cu capetele spre privitor, in gramada (randul de jos are cel mai mult)"""
    out, i = [], 0
    for row in range(rows):
        n = len(colors) - i if row == rows - 1 else (len(colors) + 1) // 2 + (1 if rows == 1 else 0)
        n = min(n, len(colors) - i)
        for j in range(n):
            color, k = colors[i], f'{seed}/{i}'
            r = radius * span(k, 1, 0.94, 1.05)
            cx, cy = at[0] + (j - (n - 1) / 2) * radius * 2.04, at[1] + radius + row * radius * 1.74
            turns, m = 3.4, 220
            a = np.linspace(0, turns * 2 * math.pi, m)
            rr = r * (0.10 + 0.90 * (a / a[-1]) ** 0.92) * (1 + 0.018 * np.sin(a * 2 + rnd(k) * 6))
            start, spin = rnd(k, 2) * 6, 1 if rnd(k, 3) < 0.5 else -1
            depth = np.linspace(0, 1, 12)
            grid, weave = np.zeros((m, 12, 3)), np.zeros((m, 12, 3))
            for q, s in enumerate(depth):
                out_by = 0.004 * np.sin(a * 0.7 + rnd(k, 4) * 6) * (1 - s)            # capatul spre privitor nu e taiat drept
                grid[:, q] = np.stack([cx + spin * np.cos(a + start) * rr, -(at[2] + length / 2 - s * length + out_by), cy + np.sin(a + start) * rr * 0.96], axis=-1)
                weave[:, q, 0], weave[:, q, 1] = a * radius * 0.6, s * length
            thing = put('Sul', grid_mesh('Sul', grid, attributes={'tesut': ('FLOAT_VECTOR', weave)}), target(), [_cloth('sul ' + color, color, 700.0, 0.8)])
            solid = thing.modifiers.new('grosime', 'SOLIDIFY')
            solid.thickness, solid.offset = r * 0.17, 0
            out.append(thing)
            i += 1
    return out


def basket(at, radius=0.15, height=0.24, color='#b8966a', seed='cos', handles=True, oval=1.0):
    """cos impletit, cu doua toarte"""
    n, m = 140, 70
    a, s = np.linspace(0, 2 * math.pi, n, endpoint=False), np.linspace(0, 1, m)
    grid, weave = np.zeros((n, m, 3)), np.zeros((n, m, 3))
    rows = 17
    for j, t in enumerate(s):
        if t < 0.80:
            h, r, sign = height * t / 0.80, radius * (0.86 + 0.14 * math.sin(math.pi * min(1, t / 0.80 * 0.62 + 0.12))), 1
        else:
            q = (t - 0.80) / 0.20
            h, r, sign = height * (1 - q * 0.9), radius * 0.955 * (0.90 + 0.10 * (1 - q)), -1
        rib = 0.0036 * np.abs(np.sin(h / height * rows * math.pi)) ** 0.7 * (1 + 0.35 * np.sin(a * 36 + (int(h / height * rows) % 2) * math.pi)) * sign
        grid[:, j, 0], grid[:, j, 1], grid[:, j, 2] = np.cos(a) * (r + rib) * oval, np.sin(a) * (r + rib), h
        weave[:, j, 0], weave[:, j, 1] = h, a * radius
    straw = M.wool('cos ' + color, color, color, height / rows)
    out = [put('Cos', grid_mesh('Cos', grid, closed_u=True, attributes={'tesut': ('FLOAT_VECTOR', weave)}), target(), [straw], Matrix.Translation(room(*at)))]
    if handles:
        for sx in (-1, 1):
            path = smooth_curve([(at[0] + sx * radius * oval * 0.94, at[1] + height * 0.90, at[2] - 0.045), (at[0] + sx * (radius * oval + 0.012), at[1] + height * 1.16, at[2] - 0.022), (at[0] + sx * (radius * oval + 0.012), at[1] + height * 1.16, at[2] + 0.022), (at[0] + sx * radius * oval * 0.94, at[1] + height * 0.90, at[2] + 0.045)], 8)
            cord = tube('Toarta cos', path, 0.0062, target(), straw, 10)
            out.append(cord)
    return out


def armchair(at, yaw=0.0, wood='nuc', color='#d8cab3', seed='fotoliu'):
    """fotoliu cu cadru de lemn si doua perne groase; yaw = incotro priveste (0 = spre privitor)"""
    out, frame, cloth = [], M.wood(wood, 'obiect'), _cloth('bucle ' + color, color, 620.0, 0.55)
    W, D = 0.70, 0.74
    x, z = W / 2 - 0.02, D / 2 - 0.04
    for s in (-1, 1):
        out.append(tube('Picior fotoliu', [(s * (x + 0.010 * (1 - k)), 0.60 * k, z + 0.018 * (1 - k)) for k in np.linspace(0, 1, 14)], 0.019, target(), frame, 24, taper=lambda t: 0.66 + 0.34 * min(1, t * 1.3)))
        out.append(tube('Picior fotoliu', [(s * (x + 0.008 * (1 - k)), 0.53 * k, -z - 0.050 * (1 - k)) for k in np.linspace(0, 1, 14)], 0.019, target(), frame, 24, taper=lambda t: 0.66 + 0.34 * min(1, t * 1.3)))
        # bratul: scandura lata, usor curbata, cu capetele rotunde
        n, m = 50, 22
        t = np.linspace(0, 1, n)
        arm = np.zeros((m, n, 3))
        for i, a in enumerate(np.linspace(0, 2 * math.pi, m, endpoint=False)):
            c, q = math.cos(a), math.sin(a)
            wide = 0.036 * (1 - 0.22 * t) * np.sqrt(np.clip(1 - np.clip((np.abs(t - 0.5) - 0.44) / 0.06, 0, 1) ** 2, 0.02, 1))
            arm[i, :, 0] = s * (x + 0.004) + math.copysign(abs(c) ** 0.7, c) * wide
            arm[i, :, 2] = 0.612 - 0.075 * t ** 1.4 + math.copysign(abs(q) ** 0.6, q) * 0.0125
            arm[i, :, 1] = -(z + 0.045 - t * (2 * z + 0.12))
        ends = [np.repeat(arm[:, [k]].mean(axis=0, keepdims=True), m, axis=0) for k in (0, n - 1)]
        out.append(put('Brat', grid_mesh('Brat', np.concatenate([ends[0], arm, ends[1]], axis=1), closed_u=True), target(), [frame]))      # capetele inchise
        out.append(tube('Rama fotoliu', [(s * x, 0.265, z), (s * x, 0.225, -z - 0.02)], 0.0155, target(), frame, 20))
    out.append(tube('Rama fotoliu', [(-x, 0.255, z - 0.02), (x, 0.255, z - 0.02)], 0.0155, target(), frame, 20))
    out.append(tube('Rama fotoliu', [(-x, 0.215, -z + 0.06), (x, 0.215, -z + 0.06)], 0.0155, target(), frame, 20))
    out += cushion('Sezut fotoliu', (0.61, 0.15, 0.62), cloth, (0, 0.352, 0.035), tilt=-5, round_v=0.36, round_h=0.17, crown=0.10, soft=0.004, seed=seed, piping=cloth)
    out += cushion('Spatar fotoliu', (0.61, 0.15, 0.56), cloth, (0, 0.655, -0.245), tilt=72, round_v=0.38, round_h=0.18, crown=0.14, soft=0.005, seed=seed + 's', piping=cloth)
    spin = Matrix.Translation(room(*at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    for thing in out:
        thing.matrix_world = spin @ thing.matrix_world
    return out


def throw_pillow(at, size=0.46, color='#a5774f', tilt=18, yaw=0, seed='pernuta'):
    return pillow('Pernuta', size, size, 0.15, _cloth('pernuta ' + color, color, 900.0, 0.5), at, tilt=tilt, yaw=yaw, seed=seed)


def pouf(at, radius=0.24, height=0.40, color='#c9b797', seed='puf'):
    """taburet rotund tapitat"""
    return cushion('Puf', (radius * 2, height, radius * 2), _cloth('bucle ' + color, color, 620.0, 0.55), (at[0], at[1] + height / 2, at[2]), round_v=0.22, round_h=1.0, soft=0.002, crown=0.04, seed=seed)


def scarf(x, y, z, width=0.16, front=0.86, back=0.70, color='#b48d62', seed='fular'):
    """fular peste un cuier"""
    from .props import cloth_strip
    r = 0.016
    path = [(x - 0.012, y - back, z - r - 0.002), (x - 0.008, y - back * 0.4, z - r - 0.003), (x, y - 0.012, z - r), (x, y + r * 0.7, z), (x, y - 0.012, z + r), (x + 0.010, y - front * 0.4, z + r + 0.012), (x + 0.016, y - front, z + r + 0.016)]
    total = front + back + 0.03
    return cloth_strip('Fular', path, width, M.linen('fular ' + color, color, '#efe6d6', 620.0, slub=1.0), 'x', 0.011, seed, ((total - 0.12, total - 0.10), (total - 0.085, total - 0.065), (total - 0.05, total - 0.03)), 0.0045, flare=0.32)
