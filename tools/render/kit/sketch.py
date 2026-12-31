"""Schita de mana: aceeasi camera si aceleasi obiecte, trase cu creionul pe hartie calda.

Liniile vin din geometrie (muchiile cutiilor, silueta formelor rotunde), iar ce se vede si ce nu spune un cadru cu pozitii redat de Cycles.
Hasura urmeaza lumina din imaginea finita. Cotele sunt calculate din punctele scenei, deci sunt chiar cotele motorului.
"""
import math
import os
import struct
import zlib

import bpy
import numpy as np

from . import materials as M
from .core import rnd, room, shapes, smooth_curve

GRAPHITE, BROWN = 0, 1
WALL, FLOOR, WALNUT, DARK, WHITE, CLOTH, OUTSIDE, LEAVES, OAK, OTHER = range(1, 11)


# ------------------------------------------------------------------ ce se vede: pozitii, normale, feluri de suprafete
def kind_of(thing):
    name = thing.data.materials[0].name if getattr(thing.data, 'materials', None) and thing.data.materials[0] else ''
    if thing.name.startswith('Parchet'):
        return FLOOR
    for start, kind in (('Lemn nuc', WALNUT), ('Lemn stejar', OAK), ('Tencuiala', WALL), ('Afara', OUTSIDE), ('Frunza', LEAVES), ('frunza', LEAVES), ('sticla', DARK), ('plita', DARK), ('geam', DARK), ('Metal bronz', DARK),
                        ('vaza', DARK), ('traversa', CLOTH), ('prosop', CLOTH), ('covor', CLOTH), ('perdea', CLOTH), ('Lac', WHITE), ('HDF', WHITE), ('PAL', WHITE), ('Piatra', WHITE)):
        if name.startswith(start):
            return kind
    return OTHER


def _emission(name, color):
    t = M.Tree(name)
    out = t.new('ShaderNodeEmission', {0: color(t), 1: 1.0})
    t.links.new(out, t.output.inputs[0])
    return t.material


def _raw(path, material):
    """un cadru cu valori brute (EXR, un esantion in centrul pixelului); intoarce (H, W, 3) cu randul 0 sus"""
    scene, layer = bpy.context.scene, bpy.context.view_layer
    c, s = scene.cycles, scene.render.image_settings
    before = (c.samples, c.use_denoising, c.use_adaptive_sampling, c.pixel_filter_type, c.filter_width, s.file_format, s.color_depth, s.color_mode, scene.camera.data.dof.use_dof)
    c.samples, c.use_denoising, c.use_adaptive_sampling, c.pixel_filter_type = 1, False, False, 'BOX'
    c.filter_width = 0.01
    scene.camera.data.dof.use_dof = False
    layer.material_override = material
    s.file_format, s.color_mode, s.color_depth = 'OPEN_EXR', 'RGB', '32'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    layer.material_override = None
    (c.samples, c.use_denoising, c.use_adaptive_sampling, c.pixel_filter_type, c.filter_width, s.file_format, s.color_depth, s.color_mode, scene.camera.data.dof.use_dof) = before
    return read(path)


def read(path):
    image = bpy.data.images.load(path, check_existing=False)
    w, h = image.size
    data = np.empty(w * h * image.channels, dtype=np.float32)
    image.pixels.foreach_get(data)
    channels = image.channels
    bpy.data.images.remove(image)
    os.remove(path)
    return data.reshape(h, w, channels)[::-1, :, :3].copy()


class View:
    """proiectia camerei si distanta pana la prima suprafata, pe fiecare pixel"""

    def __init__(self, folder):
        scene = bpy.context.scene
        self.W, self.H = scene.render.resolution_x, scene.render.resolution_y
        cam = scene.camera
        self.eye = np.array(cam.matrix_world.translation)
        self.matrix = np.array(cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=self.W, y=self.H) @ cam.matrix_world.inverted())
        for thing in scene.objects:
            thing.pass_index = kind_of(thing) if thing.type == 'MESH' else 0
        place = _raw(os.path.join(folder, '_pozitii.exr'), _emission('pozitii', lambda t: t.vector('SCALE', t.vector('ADD', t.position(), (20, 20, 20)), 0.02)))
        self.hit = place.sum(axis=2) > 1e-6
        self.distance = np.where(self.hit, np.linalg.norm(place * 50 - 20 - self.eye, axis=2), 1e3)

        def facing(t):
            n = t.new('ShaderNodeSeparateXYZ', [t.new('ShaderNodeNewGeometry', out=3)])
            index = t.math('DIVIDE', t.new('ShaderNodeObjectInfo', out=3), 64.0)
            return t.new('ShaderNodeCombineXYZ', [t.math('ADD', t.math('MULTIPLY', n, 0.4), 0.5), t.math('ADD', t.math('MULTIPLY', n.node.outputs[2], 0.4), 0.5), index])
        side = _raw(os.path.join(folder, '_normale.exr'), _emission('normale', facing))
        self.nx, self.nz = (side[..., 0] - 0.5) / 0.4, (side[..., 1] - 0.5) / 0.4
        self.kind = np.rint(side[..., 2] * 64).astype(np.int32)

    def project(self, points):
        """puncte Blender (n, 3) -> pixeli (n, 2), distanta pana la ochi, sunt in fata camerei"""
        p = np.asarray(points, dtype=np.float64)
        q = np.concatenate([p, np.ones((len(p), 1))], axis=1) @ self.matrix.T
        w = np.where(np.abs(q[:, 3]) < 1e-9, 1e-9, q[:, 3])
        xy = np.stack([(q[:, 0] / w * 0.5 + 0.5) * self.W, (0.5 - q[:, 1] / w * 0.5) * self.H], axis=1)
        return xy, np.linalg.norm(p - self.eye, axis=1), q[:, 3] > 0.05

    def seen(self, xy, distance, slack=0.010):
        """punctul e la suprafata: vreun pixel vecin e cel putin la fel de departe"""
        ix, iy = np.floor(xy[:, 0]).astype(int), np.floor(xy[:, 1]).astype(int)
        inside = (ix >= 0) & (iy >= 0) & (ix < self.W) & (iy < self.H)
        far = np.zeros(len(xy))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                far = np.maximum(far, self.distance[np.clip(iy + dy, 0, self.H - 1), np.clip(ix + dx, 0, self.W - 1)])
        return inside & (distance <= far + slack * (1 + distance * 0.25))

    def at(self, field, xy):
        return field[np.clip(np.floor(xy[:, 1]).astype(int), 0, self.H - 1), np.clip(np.floor(xy[:, 0]).astype(int), 0, self.W - 1)]


# ------------------------------------------------------------------ creionul
def ripple(n, step, period, key):
    """zgomot neted 1D cu perioada data (in pixeli), in [-1, 1]"""
    knots = max(2, int(n * step / period) + 3)
    values = np.array([rnd(key, 100 + k) for k in range(knots)]) * 2 - 1
    t = np.linspace(rnd(key, 99), knots - 1.001, n)
    i = np.minimum(t.astype(int), knots - 2)
    f = t - i
    f = f * f * (3 - 2 * f)
    return values[i] * (1 - f) + values[i + 1] * f


class Pencil:
    """aduna urmele de grafit; fiecare urma e o suma de puncte fine, deci liniile care se suprapun se inchid ca pe hartie"""
    STEP = 0.5

    def __init__(self, view):
        self.W, self.H, self.u = view.W, view.H, view.W / 2400 if view.W > view.H else view.W / 1500
        self.layers = [np.zeros(self.W * self.H, dtype=np.float64) for _ in range(2)]
        self.queue = [[], []]
        self.count = 0

    def stroke(self, points, pressure=1.0, width=1.0, pencil=GRAPHITE, wobble=1.0, over=(0, 0), taper=(0.75, 0.5), key=None):
        """linie trasa cu mana prin punctele date (pixeli); over = cat trece de capete; taper = apasarea la inceput si la sfarsit"""
        self.count += 1
        key = key or f'linie/{self.count}'
        p = np.asarray(points, dtype=np.float64)
        length = np.linalg.norm(np.diff(p, axis=0), axis=1)
        total = length.sum()
        if total < 1.5:
            return
        u = self.u
        for end, amount in ((0, over[0]), (-1, over[1])):
            if amount:
                a, b = (p[0], p[1]) if end == 0 else (p[-1], p[-2])
                d = (a - b) / max(np.linalg.norm(a - b), 1e-9) * amount * u
                p = np.concatenate([[a + d], p]) if end == 0 else np.concatenate([p, [a + d]])
        run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        n = max(4, int(run[-1] / self.STEP))
        s = np.linspace(0, run[-1], n)
        x, y = np.interp(s, run, p[:, 0]), np.interp(s, run, p[:, 1])
        dx, dy = np.gradient(x), np.gradient(y)
        size = np.maximum(np.hypot(dx, dy), 1e-9)
        t = s / run[-1]
        sway = min(2.6 * u, run[-1] * 0.0045) * ripple(n, self.STEP, max(run[-1] / 2.2, 60 * u), key + 'a') * np.sin(np.pi * np.clip(t, 0.04, 0.96)) ** 0.5
        shake = 0.42 * u * ripple(n, self.STEP, 24 * u, key + 'b')
        off = (sway + shake) * wobble
        x, y = x - dy / size * off, y + dx / size * off
        force = pressure * (1 + 0.22 * ripple(n, self.STEP, 90 * u, key + 'c') + 0.10 * ripple(n, self.STEP, 14 * u, key + 'd'))
        ramp = np.minimum(1, t / 0.12) * (1 - taper[0]) + taper[0]
        fall = np.minimum(1, (1 - t) / 0.22) * (1 - taper[1]) + taper[1]
        self.queue[pencil].append(np.stack([x, y, np.maximum(force * ramp * fall, 0), np.full(n, max(0.52, 0.78 * width * u))]))
        if sum(q.shape[1] for q in self.queue[pencil]) > 400000:
            self.flush(pencil)

    def flush(self, pencil):
        if not self.queue[pencil]:
            return
        x, y, force, sigma = np.concatenate(self.queue[pencil], axis=1)
        self.queue[pencil] = []
        ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        reach = int(math.ceil(sigma.max() * 2.6))
        for dy in range(-reach, reach + 1):
            for dx in range(-reach, reach + 1):
                px, py = ix + dx, iy + dy
                ok = (px >= 0) & (py >= 0) & (px < self.W) & (py < self.H)
                d2 = (px + 0.5 - x) ** 2 + (py + 0.5 - y) ** 2
                w = force * np.exp(-d2 / (2 * sigma ** 2)) / (2 * np.pi * sigma ** 2) * self.STEP * sigma
                self.layers[pencil] += np.bincount((py * self.W + px)[ok], weights=w[ok], minlength=self.W * self.H)

    def finish(self):
        for k in (0, 1):
            self.flush(k)
        return [layer.reshape(self.H, self.W) for layer in self.layers]


# ------------------------------------------------------------------ liniile
def runs(mask, least, bridge):
    """portiuni continue de `True`: golurile scurte se inchid, bucatile scurte cad"""
    out, start = [], None
    idx = np.flatnonzero(mask)
    if not len(idx):
        return out
    cut = np.flatnonzero(np.diff(idx) > bridge + 1)
    for a, b in zip(np.concatenate([[0], cut + 1]), np.concatenate([cut, [len(idx) - 1]])):
        if idx[b] - idx[a] + 1 >= least:
            out.append((idx[a], idx[b]))
    return out


def line(view, pencil, points, weight, fade, straight=False, width=1.0, again=0.0, key='l', color=GRAPHITE, wobble=1.0, slack=0.010):
    """o linie din spatiu: ramane doar ce se vede; capetele libere trec putin de colt, cele ascunse se opresc"""
    p = np.asarray(points, dtype=np.float64)
    if straight:
        xy, _, front = view.project(p)
        if not front.all():
            t = np.linspace(0, 1, 60)[:, None]
            p = p[0] * (1 - t) + p[1] * t
            xy, _, front = view.project(p)
            p = p[front]
            if len(p) < 2:
                return
            xy, _, _ = view.project(p[[0, -1]])
            p = p[[0, -1]]
        n = int(np.clip(np.linalg.norm(xy[-1] - xy[0]) / 2, 2, 4000))
        t = np.linspace(0, 1, n)[:, None]
        p = p[0] * (1 - t) + p[-1] * t
    xy, distance, front = view.project(p)
    if not front.any():
        return
    if not straight:
        run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(xy, axis=0), axis=1))])
        if run[-1] < 5 * pencil.u:
            return
        n = max(3, int(run[-1] / 2))
        s = np.linspace(0, run[-1], n)
        xy = np.stack([np.interp(s, run, xy[:, 0]), np.interp(s, run, xy[:, 1])], axis=1)
        distance = np.interp(s, run, distance)
    ok = view.seen(xy, distance, slack)
    for i, (a, b) in enumerate(runs(ok, 7 * pencil.u, 4)):
        part = xy[a:b + 1]
        if straight:
            # o margine cu spatiu gol in spate se apasa mai tare decat o muchie dintre doua fete
            d = part[-1] - part[0]
            side = np.array([-d[1], d[0]]) / max(np.linalg.norm(d), 1e-9) * 3.5 * pencil.u
            middle = part[len(part) // 4: -max(1, len(part) // 4)] if len(part) > 8 else part
            jump = np.median(np.abs(view.at(view.distance, middle + side) - view.at(view.distance, middle - side)))
            force = weight * (1.0 if jump > 0.05 else 0.66)
        else:
            force = weight
        force *= float(np.mean(view.at(fade, part)))
        if force < 0.03:
            continue
        k = f'{key}/{i}'
        long = np.linalg.norm(part[-1] - part[0])
        reach = min(13, long / pencil.u * 0.10)
        over = [reach * (0.35 + 0.65 * rnd(k, j)) if straight and free else 0 for j, free in ((1, a == 0), (2, b == len(xy) - 1))]
        ends = part[[0, -1]] if straight else part
        pencil.stroke(ends, force, width, color, wobble, over, key=k)
        if again and long > 40 * pencil.u and rnd(k, 5) < again:
            shift = np.array([rnd(k, 6) - 0.5, rnd(k, 7) - 0.5]) * 3.4 * pencil.u
            pencil.stroke(ends + shift, force * 0.5, width * 0.9, color, wobble * 1.25, [o * 1.8 for o in over], key=k + 'x')


EDGES = [((0, 0, 0), (1, 0, 0), 2, 4), ((0, 1, 0), (1, 1, 0), 3, 4), ((0, 0, 1), (1, 0, 1), 2, 5), ((0, 1, 1), (1, 1, 1), 3, 5),
         ((0, 0, 0), (0, 1, 0), 0, 4), ((1, 0, 0), (1, 1, 0), 1, 4), ((0, 0, 1), (0, 1, 1), 0, 5), ((1, 0, 1), (1, 1, 1), 1, 5),
         ((0, 0, 0), (0, 0, 1), 0, 2), ((1, 0, 0), (1, 0, 1), 1, 2), ((0, 1, 0), (0, 1, 1), 0, 3), ((1, 1, 0), (1, 1, 1), 1, 3)]


def box_lines(view, matrix, size):
    """muchiile cutiei care apartin macar unei fete intoarse spre ochi"""
    matrix = np.array(matrix)
    inverse = np.linalg.inv(matrix)
    eye = inverse[:3, :3] @ view.eye + inverse[:3, 3]
    facing = [eye[0] < 0, eye[0] > size[0], eye[1] < 0, eye[1] > size[1], eye[2] < 0, eye[2] > size[2]]
    for a, b, f, g in EDGES:
        if facing[f] or facing[g]:
            yield (matrix[:3, :3] @ (np.array(a) * size) + matrix[:3, 3], matrix[:3, :3] @ (np.array(b) * size) + matrix[:3, 3])


def contour(grid, eye, closed_u, closed_v):
    """silueta unei suprafete date ca grila: locul unde normala e perpendiculara pe privire (puncte 3D, legate in linii)"""
    nu, nv = grid.shape[:2]

    def slope(axis, closed):
        if closed:
            return np.roll(grid, -1, axis) - np.roll(grid, 1, axis)
        return np.gradient(grid, axis=axis)
    normal = np.cross(slope(0, closed_u), slope(1, closed_v))
    g = np.einsum('ijk,ijk->ij', normal, grid - eye)
    good = np.linalg.norm(normal, axis=2) > 1e-14
    iu, iv = np.arange(nu if closed_u else nu - 1), np.arange(nv if closed_v else nv - 1)
    ju, jv = (iu + 1) % nu, (iv + 1) % nv
    corner = lambda a, b: g[np.ix_(a, b)] > 0  # noqa: E731
    fine = good[np.ix_(iu, iv)] & good[np.ix_(ju, iv)] & good[np.ix_(iu, jv)] & good[np.ix_(ju, jv)]
    code = corner(iu, iv) * 1 + corner(ju, iv) * 2 + corner(ju, jv) * 4 + corner(iu, jv) * 8
    links = {}
    points = {}

    def cross(a, b):
        key = (a, b) if a < b else (b, a)
        if key not in points:
            ga, gb = g[a], g[b]
            t = ga / (ga - gb) if ga != gb else 0.5
            points[key] = grid[a] * (1 - t) + grid[b] * t
        return key
    table = {1: [(3, 0)], 2: [(0, 1)], 3: [(3, 1)], 4: [(1, 2)], 5: [(3, 0), (1, 2)], 6: [(0, 2)], 7: [(3, 2)], 8: [(2, 3)], 9: [(2, 0)], 10: [(0, 1), (2, 3)], 11: [(2, 1)], 12: [(1, 3)], 13: [(1, 0)], 14: [(0, 3)]}
    for i, j in zip(*np.nonzero(fine & (code > 0) & (code < 15))):
        c = [(int(iu[i]), int(iv[j])), (int(ju[i]), int(iv[j])), (int(ju[i]), int(jv[j])), (int(iu[i]), int(jv[j]))]
        for a, b in table[int(code[i, j])]:
            ka, kb = cross(c[a], c[(a + 1) % 4]), cross(c[b], c[(b + 1) % 4])
            links.setdefault(ka, []).append(kb)
            links.setdefault(kb, []).append(ka)
    out, used = [], set()
    for start in sorted(links, key=lambda k: len(links[k])):
        if start in used:
            continue
        chain, here = [start], start
        used.add(start)
        while True:
            step = next((k for k in links[here] if k not in used), None)
            if step is None:
                if len(chain) > 3 and start in links[here]:
                    chain.append(start)
                break
            used.add(step)
            chain.append(step)
            here = step
        if len(chain) > 2:
            out.append(np.array([points[k] for k in chain]))
    return out


# ------------------------------------------------------------------ hasura
def soft_noise(h, w, cell, seed):
    """zgomot neted 2D in [0, 1]"""
    rng = np.random.default_rng(int(rnd(seed) * 2 ** 32))
    gh, gw = int(h / cell) + 3, int(w / cell) + 3
    grid = rng.random((gh, gw))
    y, x = np.arange(h) / cell, np.arange(w) / cell
    iy, ix = y.astype(int), x.astype(int)
    fy, fx = y - iy, x - ix
    fy, fx = (fy * fy * (3 - 2 * fy))[:, None], (fx * fx * (3 - 2 * fx))[None]
    top = grid[np.ix_(iy, ix)] * (1 - fx) + grid[np.ix_(iy, ix + 1)] * fx
    low = grid[np.ix_(iy + 1, ix)] * (1 - fx) + grid[np.ix_(iy + 1, ix + 1)] * fx
    return top * (1 - fy) + low * fy


def hatch(pencil, mask, angle, spacing, pressure, fade, seed, color=GRAPHITE, length=(90, 210), width=1.0, wobble=0.9, least=16):
    """linii paralele in zona `mask`, rupte in trasaturi de lungimea unei miscari de mana; angle in grade, 0 = orizontal, 90 = vertical"""
    H, W = mask.shape
    u = pencil.u
    a = math.radians(angle)
    d, n = np.array([math.cos(a), -math.sin(a)]), np.array([math.sin(a), math.cos(a)])
    centre, reach = np.array([W / 2, H / 2]), math.hypot(W, H) / 2
    ys, xs = np.nonzero(mask[::8, ::8])
    if not len(xs):
        return
    across = (xs * 8 - centre[0]) * n[0] + (ys * 8 - centre[1]) * n[1]
    low, high = across.min() - spacing * u, across.max() + spacing * u
    step = 3.0
    t = np.arange(-reach, reach, step)
    k, at = 0, low
    while at < high:
        key = f'{seed}/{k}'
        k += 1
        at += spacing * u * (0.62 + 0.76 * rnd(key, 1))
        tilt = math.radians((rnd(key, 2) - 0.5) * 2.4)
        dd = np.array([d[0] * math.cos(tilt) - d[1] * math.sin(tilt), d[0] * math.sin(tilt) + d[1] * math.cos(tilt)])
        p = centre + n * at + t[:, None] * dd
        ix, iy = p[:, 0].astype(int), p[:, 1].astype(int)
        ok = (ix >= 0) & (iy >= 0) & (ix < W) & (iy < H)
        ok[ok] = mask[iy[ok], ix[ok]]
        for r, (i, j) in enumerate(runs(ok, least * u / step, 2)):
            q = f'{key}/{r}'
            i, j = i + int(rnd(q, 3) * 5 * u / step), j - int(rnd(q, 4) * 5 * u / step)
            piece = 0
            while i < j - 3:
                want = int((length[0] + (length[1] - length[0]) * rnd(q, 10 + piece)) * u / step)
                stop = min(j, i + want)
                if j - stop < want * 0.35:
                    stop = j
                a0, b0 = p[i], p[stop]
                m = (a0 + b0) / 2
                f = float(fade[int(np.clip(m[1], 0, H - 1)), int(np.clip(m[0], 0, W - 1))])
                if f > 0.05:
                    bow = n * (rnd(q, 40 + piece) - 0.3) * 0.012 * np.linalg.norm(b0 - a0)
                    pencil.stroke([a0, m + bow, b0], pressure * f * (0.72 + 0.5 * rnd(q, 70 + piece)), width, color, wobble, taper=(0.8, 0.28), key=f'{q}/{piece}')
                i = stop + int((rnd(q, 90 + piece) * 9 - 4) * u / step)
                piece += 1


# ------------------------------------------------------------------ cifrele scrise de mana (cutie 0.6 x 1, y in sus)
DIGITS = {
    '0': [[(0.34, 0.98), (0.12, 0.84), (0.03, 0.46), (0.17, 0.05), (0.40, 0.04), (0.56, 0.40), (0.52, 0.80), (0.33, 0.99), (0.24, 0.94)]],
    '1': [[(0.10, 0.70), (0.24, 0.84), (0.35, 1.0), (0.35, 1.0), (0.32, 0.5), (0.28, 0.0)]],
    '2': [[(0.06, 0.76), (0.18, 0.96), (0.42, 0.94), (0.48, 0.70), (0.30, 0.36), (0.03, 0.03), (0.03, 0.03), (0.26, 0.05), (0.56, 0.02)]],
    '3': [[(0.08, 0.88), (0.28, 1.0), (0.48, 0.84), (0.38, 0.60), (0.22, 0.54), (0.22, 0.54), (0.46, 0.46), (0.52, 0.22), (0.30, 0.0), (0.05, 0.10)]],
    '4': [[(0.36, 1.0), (0.18, 0.62), (0.02, 0.32), (0.02, 0.32), (0.30, 0.30), (0.58, 0.33)], [(0.44, 0.62), (0.41, 0.3), (0.38, -0.05)]],
    '5': [[(0.16, 0.96), (0.12, 0.74), (0.09, 0.54), (0.09, 0.54), (0.32, 0.60), (0.52, 0.40), (0.44, 0.10), (0.22, 0.0), (0.03, 0.10)], [(0.15, 0.95), (0.34, 0.97), (0.55, 0.99)]],
    '6': [[(0.46, 0.99), (0.20, 0.76), (0.05, 0.36), (0.14, 0.05), (0.36, 0.02), (0.49, 0.24), (0.36, 0.46), (0.14, 0.38), (0.07, 0.24)]],
    '7': [[(0.05, 0.94), (0.30, 0.96), (0.56, 0.97), (0.56, 0.97), (0.36, 0.52), (0.22, 0.0)], [(0.18, 0.50), (0.34, 0.51), (0.50, 0.54)]],
    '8': [[(0.44, 0.86), (0.28, 0.99), (0.11, 0.82), (0.24, 0.60), (0.42, 0.42), (0.46, 0.15), (0.26, 0.0), (0.08, 0.17), (0.20, 0.44), (0.42, 0.66), (0.44, 0.88)]],
    '9': [[(0.48, 0.80), (0.30, 0.97), (0.10, 0.80), (0.16, 0.56), (0.38, 0.55), (0.49, 0.80), (0.49, 0.80), (0.44, 0.40), (0.28, -0.02)]],
}


def write(pencil, text, centre, height, angle, key, pressure=1.15):
    """numarul, centrat pe `centre`, rotit cu `angle` (grade)"""
    a = math.radians(angle)
    right, up = np.array([math.cos(a), math.sin(a)]), np.array([math.sin(a), -math.cos(a)])
    advance = 0.76
    for i, c in enumerate(text):
        size = height * (1 + 0.09 * (rnd(f'{key}{i}', 1) - 0.5))
        x0 = (i - len(text) / 2) * advance * height + 0.05 * height
        lift = height * (-0.5 + 0.07 * (rnd(f'{key}{i}', 2) - 0.5))
        for j, part in enumerate(DIGITS[c]):
            pts = smooth_curve(np.array(part) + [[0.018 * (rnd(f'{key}{i}{j}{k}', 3) - 0.5), 0.018 * (rnd(f'{key}{i}{j}{k}', 4) - 0.5)] for k in range(len(part))], 9)
            x, y = pts[:, 0] * size + pts[:, 1] * size * 0.14 + x0, pts[:, 1] * size + lift
            pencil.stroke(centre + x[:, None] * right + y[:, None] * up, pressure, 1.12, GRAPHITE, 0.45, taper=(0.85, 0.6), key=f'cifra/{key}/{i}/{j}')


def dimension(view, pencil, spec, index):
    """cota: linia intre doua puncte din camera, liutele de capat, numarul = distanta dintre puncte, in centimetri"""
    a, b = np.array(room(*spec['from'])), np.array(room(*spec['to']))
    text = str(int(round(np.linalg.norm(b - a) * 100)))
    (pa, pb), _, _ = view.project(np.array([a, b]))
    u, key = pencil.u, f'cota/{index}'
    d = pb - pa
    long = np.linalg.norm(d)
    d /= long
    n = np.array([d[1], -d[0]])
    if n[1] > 0 or (abs(n[1]) < 0.2 and n[0] < 0):
        n = -n
    pencil.stroke([pa, pb], 0.62, 0.95, over=(9, 9), key=key)
    for j, p in enumerate((pa, pb)):       # taietura inclinata la capete
        s = (d + n) / math.sqrt(2) * 10 * u
        pencil.stroke([p - s, p + s], 1.0, 1.1, wobble=0.5, key=f'{key}/t{j}')
        ext = spec.get('witness')
        if ext:                            # linia de legatura pana la mobila
            (q,), _, _ = view.project(np.array([room(*np.add(spec['from'] if j == 0 else spec['to'], ext))]))
            pencil.stroke([p - (q - p) * 0.12, p + (q - p) * 0.82], 0.32, 0.8, key=f'{key}/w{j}')
    height = spec.get('height', 40) * u
    angle = math.degrees(math.atan2(d[1], d[0]))
    if angle > 91 or angle < -91:
        angle += 180
    if spec.get('upright'):
        angle = 0
    at = pa + d * long * spec.get('along', 0.5) + n * spec.get('side', 1) * (height * (0.86 if not spec.get('upright') else 1.35))
    write(pencil, text, at, height, angle, key)


# ------------------------------------------------------------------ hartia
def blur(field, sigma):
    """netezire gaussiana prin FFT (marginile se repeta in oglinda)"""
    pad = int(sigma * 3) + 1
    wide = np.pad(field, pad, mode='reflect')
    fy, fx = np.fft.fftfreq(wide.shape[0])[:, None], np.fft.rfftfreq(wide.shape[1])[None]
    out = np.fft.irfft2(np.fft.rfft2(wide) * np.exp(-2 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy)), s=wide.shape)
    return out[pad:-pad, pad:-pad]


def paper_grain(h, w, u):
    """relieful hartiei, 0..1: adancituri fine in care grafitul nu ajunge"""
    rng = np.random.default_rng(90125)
    noise = rng.standard_normal((h, w))
    field = blur(noise, max(0.75, 1.0 * u)) * 1.0 / 0.28 + blur(rng.standard_normal((h, w)), 2.4 * max(u, 0.6)) / 0.118 * 0.55
    field = (field - field.mean()) / field.std()
    return np.clip(0.5 + field * 0.22, 0, 1)


def draw(view, tone, data, style, shot):
    """toata schita; `tone` = luminanta imaginii finite (H, W), 0..1. Intoarce RGB sRGB (H, W, 3)"""
    W, H = view.W, view.H
    pencil = Pencil(view)
    u = pencil.u
    # desenul se pierde spre marginile foii
    y, x = np.mgrid[0:H, 0:W]
    edge = np.minimum(np.minimum(x, W - x) / W, np.minimum(y, H - y) / H * (H / W if H < W else 1))
    rough = soft_noise(H, W, 170 * u, 'margine') * 0.6 + soft_noise(H, W, 46 * u, 'margine2') * 0.4
    margin = style.get('margin', 0.055)
    margin = margin.get(shot, 0.055) if isinstance(margin, dict) else margin
    fade = np.clip((edge - margin * (0.35 + 0.9 * rough)) / (margin * 1.1), 0, 1)
    fade = fade * fade * (3 - 2 * fade)

    # ---- umbra relativa la fiecare fel de suprafata
    kind = view.kind
    shade = np.zeros((H, W))
    for k in np.unique(kind):
        here = kind == k
        if here.sum() < 50:
            continue
        light = np.percentile(tone[here], 88)
        shade[here] = np.clip(1 - tone[here] / max(light, 0.02), 0, 1)
    shade = np.clip(shade + (soft_noise(H, W, 60 * u, 'umbra') - 0.5) * 0.09, 0, 1)
    up, down = view.nz > 0.72, view.nz < -0.72
    side = (np.abs(view.nx) > 0.72) & ~up & ~down
    front = ~up & ~down & ~side

    def slant(a, b):
        (p, q), _, _ = view.project(np.array([room(*a), room(*b)]))
        return math.degrees(math.atan2(-(q[1] - p[1]), q[0] - p[0]))
    flat = slant((1.2, 0, 1.4), (3.2, 0, 1.4))
    plain = np.isin(kind, (WALL, WHITE, OTHER, OAK, CLOTH))
    light = style.get('hatch', 1.0)
    start = style.get('walls', 0.17)                       # umbra de la care se hasureaza peretii: pe un perete mare, petele palide arata a murdarie
    start = start.get(shot, 0.17) if isinstance(start, dict) else start
    hatch(pencil, plain & front & (shade > np.where(kind == WALL, start, 0.17)), 57, 9.5, 0.27 * light, fade, 'fata1')
    hatch(pencil, plain & front & (shade > 0.36), 48, 8.0, 0.34 * light, fade, 'fata2')
    hatch(pencil, plain & front & (shade > 0.55), 74, 6.5, 0.42 * light, fade, 'fata3')
    hatch(pencil, plain & side & (shade > 0.15), 76, 10.0, 0.26 * light, fade, 'lat1')
    hatch(pencil, plain & side & (shade > 0.36), 60, 8.5, 0.34 * light, fade, 'lat2')
    hatch(pencil, plain & up & (shade > 0.22), flat, 8.0, 0.30 * light, fade, 'sus1', length=(120, 300))
    floor = kind == FLOOR
    hatch(pencil, floor & (shade > 0.20), flat, 10.5, 0.30 * light, fade, 'podea1', length=(120, 320))
    hatch(pencil, floor & (shade > 0.40), flat - 3, 8.0, 0.44 * light, fade, 'podea2', length=(90, 240))
    hatch(pencil, floor & (shade > 0.60), 52, 7.0, 0.40 * light, fade, 'podea3')
    # nucul: creion maro in lungul fibrei, mai des in umbra
    walnut = kind == WALNUT
    stand = walnut & ~up
    streak = soft_noise(H, W, 26 * u, 'fibra')
    hatch(pencil, stand & (streak > 0.22), 90, 7.5, 0.40, fade, 'nuc1', BROWN, (150, 420), 1.15, 1.3)
    hatch(pencil, stand & (streak > 0.46), 89, 9.0, 0.52, fade, 'nuc2', BROWN, (90, 260), 1.0, 1.5)
    hatch(pencil, stand & (shade > 0.20), 90, 6.5, 0.50, fade, 'nuc3', BROWN, (110, 260), 1.1)
    hatch(pencil, stand & (shade > 0.34), 62, 8.0, 0.42, fade, 'nuc4')
    hatch(pencil, stand & (shade > 0.56), 48, 7.0, 0.46, fade, 'nuc5')
    lying = walnut & up
    hatch(pencil, lying, flat, 7.0, 0.46, fade, 'masa1', BROWN, (160, 420), 1.1)
    hatch(pencil, lying & (shade > 0.30), flat + 2, 7.5, 0.36, fade, 'masa2')
    dark = kind == DARK
    hatch(pencil, dark, 58, 5.2, 0.78, fade, 'inchis1', length=(60, 170), width=1.2)
    hatch(pencil, dark & (shade < 0.96), 47, 6.0, 0.66, fade, 'inchis2', length=(60, 150), width=1.15)
    hatch(pencil, dark & (soft_noise(H, W, 34 * u, 'luciu') > 0.34), 88, 7.0, 0.55, fade, 'inchis3', length=(50, 160))
    hatch(pencil, (kind == LEAVES) & (shade > 0.30), 40, 5.0, 0.38, fade, 'frunze', length=(12, 40), least=7)

    # ---- liniile
    deps = bpy.context.evaluated_depsgraph_get()
    weights = {'Sub parchet': 0, 'Afara': 0, 'Perete': 0, 'Tavan': 0, 'Placare': 0.45, 'Plinta perete': 0.4, 'Canat': 0.5, 'Tocul': 0.55, 'Cuptor': 0.8, 'Ceas': 0, 'Cotor': 0.4, 'Coperta': 0.55, 'Pagini': 0.3, 'Cuva': 0.3}
    grids = {'Perdea': 0.42, 'Covor': 0.7, 'Traversa': 0.75, 'Cerc plita': 0.25, 'Bec': 0, 'Lumina': 0, 'Franjuri': 0, 'Lingura': 0.6}

    def weigh(table, name, usual):
        return next((w for start, w in table.items() if name.startswith(start)), usual)
    for item in shapes:
        thing = item['thing']
        if thing.hide_render:
            continue
        world = np.array(thing.matrix_world)
        if item['size'] is not None:
            w = weigh(weights, thing.name, 0.86)
            if w:
                for j, (a, b) in enumerate(box_lines(view, world @ np.array(item['frame']), item['size'])):
                    line(view, pencil, [a, b], w, fade, True, 1.0, 0.45, f'{thing.name}/{j}')
        else:
            patches = style.get('floor', []) if thing.name.startswith('Parchet') else None
            for j, pts in enumerate(item['lines']):
                p = np.asarray(pts) @ world[:3, :3].T + world[:3, 3]
                if patches is None:
                    # ce e marunt in cadru (frunze departate) se sugereaza: mai putine linii si mai usoare
                    flat_view, _, _ = view.project(p)
                    big = max(np.ptp(flat_view[:, 0]), np.ptp(flat_view[:, 1])) / u
                    if big < 34 and rnd(f'{thing.name}/{j}', 3) > max(0.30, big / 34):
                        continue
                    line(view, pencil, p, 0.72 * min(1, max(0.45, big / 34)), fade, False, 0.95, 0, f'{thing.name}/{j}', slack=0.02)
                    continue
                # parchetul: cateva pete de spic care se pierd, nu toata podeaua
                middle = p[:4].mean(axis=0)
                near = max((1 - math.hypot(middle[0] - x, -middle[1] - z) / r for x, z, r in patches), default=0)
                if near <= 0.05:
                    continue
                for m in range(len(p) - 1):
                    if rnd(f'{thing.name}/{j}/{m}', 2) < 0.35 + 0.6 * near:
                        line(view, pencil, [p[m], p[m + 1]], 0.16 + 0.26 * near, fade, True, 0.85, 0, f'{thing.name}/{j}/{m}')
    for thing in bpy.context.scene.objects:
        if thing.type != 'MESH' or thing.hide_render or 'grila' not in thing.data:
            continue
        w = weigh(grids, thing.name, 0.80)
        if not w:
            continue
        nu, nv, cu, cv = thing.data['grila']
        co = np.empty(nu * nv * 3, dtype=np.float32)
        thing.data.vertices.foreach_get('co', co)
        world = np.array(thing.matrix_world)
        grid = (co.reshape(-1, 3).astype(np.float64) @ world[:3, :3].T + world[:3, 3]).reshape(nu, nv, 3)
        reach, _, ahead = view.project(grid.reshape(-1, 3))
        if not ahead.all() or np.ptp(reach[:, 0]) + np.ptp(reach[:, 1]) < 5 * u:
            continue
        view_kind = kind_of(thing)
        ribbons = contour(grid, view.eye, bool(cu), bool(cv))
        if not cu:
            ribbons += [grid[0], grid[-1]]
        if not cv:
            ribbons += [grid[:, 0], grid[:, -1]]
        for j, pts in enumerate(ribbons):
            line(view, pencil, pts, w, fade, False, 1.0, 0.25, f'{thing.name}/s{j}', slack=0.030 if view_kind == CLOTH else 0.016)
    # muchiile camerei si golul ferestrei
    back, left = data['room']['walls'][0], data['room']['walls'][1]
    wide, high, deep = back['x1'], back['height'], data['set']['depth']
    corners = [((0, 0, 0), (0, high, 0)), ((0, 0, 0), (wide, 0, 0)), ((0, high, 0), (wide, high, 0)), ((0, 0, 0), (0, 0, deep)), ((0, high, 0), (0, high, deep)), ((wide, 0, 0), (wide, high, 0))]
    for o in data['room']['openings']:
        z0, z1, y0, y1 = o['offset'], o['offset'] + o['width'], o['sill'], o['sill'] + o['height']
        corners += [((0, y0, z0), (0, y1, z0)), ((0, y1, z0), (0, y1, z1)), ((0, y0, z1), (0, y1, z1)), ((-0.17, y0, z0), (-0.17, y1, z0)), ((0, y1, z0), (-0.17, y1, z0)), ((0, y0, z0), (-0.17, y0, z0))]
    for j, (a, b) in enumerate(corners):
        line(view, pencil, [room(*a), room(*b)], 0.60, fade, True, 0.95, 0.4, f'camera/{j}')
    # liniile de constructie: usoare, trec mult de mobila
    for j, (a, b) in enumerate(style.get('guides', [])):
        (p, q), _, _ = view.project(np.array([room(*a), room(*b)]))
        pencil.stroke([p, q], 0.17, 0.85, over=(130 * (0.5 + rnd(f'g{j}', 1)), 130 * (0.5 + rnd(f'g{j}', 2))), taper=(0.3, 0.2), key=f'ajutor/{j}')
    for j, spec in enumerate(style.get('dims', [])):
        if shot in spec.get('shots', [shot]):
            dimension(view, pencil, spec, j)
    graphite, brown = pencil.finish()
    print(f'[schita] {pencil.count} trasaturi')

    # ---- grafitul pe hartie
    grain = paper_grain(H, W, u)
    paper = np.array(srgb_floats(style.get('paper', '#faf5eb')))
    fibres = (grain - 0.5) * 0.014 + (soft_noise(H, W, 420 * u, 'foaie') - 0.5) * 0.010
    out = paper[None, None] * (1 + fibres[..., None])
    for layer, ink, k in ((brown, '#7d5134', 2.3), (graphite, '#352c26', 2.9)):
        bite = np.clip(0.18 + 1.55 * grain, 0, 2) ** 1.15
        dark = 1 - np.exp(-k * layer * bite)
        dust = blur(layer, 5 * u) * 0.10                      # praful intins cu degetul
        cover = np.clip(dark * 0.93 + dust, 0, 0.95)[..., None]
        out = out * (1 - cover) + np.array(srgb_floats(ink))[None, None] * cover
    return np.clip(out, 0, 1)


def srgb_floats(hex_color):
    return [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]


def save(path, px, deep=False):
    """PNG scris direct (RGB sau RGBA drept, 8 sau 16 biti): valorile sRGB ajung in fisier asa cum sunt, fara transformarea de culoare a scenei"""
    h, w, n = px.shape
    top = 65535 if deep else 255
    data = np.rint(np.clip(px, 0, 1) * top).astype('>u2' if deep else np.uint8).reshape(h, -1).view(np.uint8)
    rows = np.empty((h, data.shape[1] + 1), dtype=np.uint8)
    rows[:, 0] = 2                                                    # filtrul "Up": diferenta fata de randul de deasupra se comprima bine
    rows[0, 1:], rows[1:, 1:] = data[0], data[1:] - data[:-1]
    chunk = lambda kind, body: struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))
    with open(path, 'wb') as out:
        out.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 16 if deep else 8, {3: 2, 4: 6}[n], 0, 0, 0)))
        out.write(chunk(b'IDAT', zlib.compress(rows.tobytes(), 6)) + chunk(b'IEND', b''))


def luminance(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722])


def resize(field, h, w):
    """marire biliniara"""
    H, W = field.shape
    y, x = np.clip((np.arange(h) + 0.5) * H / h - 0.5, 0, H - 1), np.clip((np.arange(w) + 0.5) * W / w - 0.5, 0, W - 1)
    iy, ix = np.minimum(y.astype(int), H - 2), np.minimum(x.astype(int), W - 2)
    fy, fx = (y - iy)[:, None], (x - ix)[None]
    return (field[np.ix_(iy, ix)] * (1 - fx) + field[np.ix_(iy, ix + 1)] * fx) * (1 - fy) + (field[np.ix_(iy + 1, ix)] * (1 - fx) + field[np.ix_(iy + 1, ix + 1)] * fx) * fy

