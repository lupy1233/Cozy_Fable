"""Studioul imaginilor de raspuns: acelasi fundal alb, aceeasi lumina moale din stanga privitorului, aceleasi trei vederi.

Un model sta in jurul originii, pe podea (y = 0), cu fata spre +z (sistemul camerei din kit: x la dreapta, y in sus, z spre privitor, metri).
Camera se invarte in jurul lui dupa vedere, luminile se invart odata cu ea, iar obiectul se incadreaza singur."""
import math
import os
import struct
import tempfile
import time
import zlib

import bpy
import numpy as np

from kit import light, sketch, stage
from kit.core import room, srgb

GROUND = 254 / 255          # albul imaginilor vechi: cartonasul inmulteste poza peste fondul crem, deci fundalul dispare

# azimuth = cat e rotita camera spre dreapta fata de fata obiectului; elevation = cat priveste de sus (grade); away = distanta, in diagonale de obiect
# key / sky / top / fill = puterea luminilor (masurate pe copii ale imaginilor vechi); key_at = (azimutul fata de camera, inaltarea) luminii principale
# fill_box = cat din cadru ocupa obiectul (latime, inaltime); shift = mutarea lui fata de mijloc, ca umbra din dreapta sa aiba loc
VIEWS = {
    'placa': dict(azimuth=33, elevation=43, away=12, key_at=(-84, 64), key=0.79, sky=0.38, top=0.0, fill=0.0, floor='#dfddda', fill_box=(0.95, 0.90), shift=(-0.006, -0.006)),
    'corp': dict(azimuth=39.5, elevation=23.5, away=18, key_at=(-62, 42), key=0.58, sky=0.45, top=0.0, fill=0.0, floor='#d0cecb', fill_box=(0.93, 0.89), shift=(-0.010, -0.004)),
    'blat': dict(azimuth=32, elevation=35, away=2.4, key_at=(-88, 64), key=0.88, sky=0.34, top=0.03, fill=0.0, floor='#d0cecb', fill_box=(0.94, 0.90), shift=(-0.006, -0.006)),
}
# far = departarea luminilor, in diagonale de obiect; key_size = latimea celei principale, din departarea ei (cat de moale e lumina);
# floor = cat de deschisa e podeaua din care se intoarce lumina
# cast_* = lumina pe care o vede doar podeaua: ea face umbra, aceeasi la toate imaginile, oricum ar fi luminat obiectul; shadow = culoarea umbrei, strength = taria ei,
# reach = pana unde ajunge umbra fata de amprenta obiectului pe podea (in diagonale): umbra vecinilor e scurta si la corpurile inalte
# shine = ce vad in jur suprafetele lucioase (inoxul, robinetele): dreapta-jos, stanga-sus, fereastra; fara trepte metalul iese negru si plat, iar lumina
# principala nu se oglindeste direct, ca sa nu arda pete albe
LOOK = dict(transform='Standard', look='None', exposure=0.0, key_size=0.56, far=8.0, warm='#fffcf8', floor='#d6d5d3',
            cast_at=(-80, 66), cast_size=0.80, cast=1.1, shadow='#2e2620', strength=0.85, reach=0.13, shine=(0.34, 1.15, 2.3))


def alone():
    """asteapta pana nu mai reda nimeni cu studioul acesta pe calculator; incuietoarea se pierde singura cand programul se inchide"""
    spot, told = open(os.path.join(tempfile.gettempdir(), 'imagini-raspunsuri.lock'), 'a+'), False
    while True:
        try:
            if os.name == 'nt':
                import msvcrt
                spot.seek(0)
                msvcrt.locking(spot.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(spot, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return spot
        except OSError:
            if not told:
                print('[raspunsuri] alt Blender reda acum, astept', flush=True)
            told = True
            time.sleep(2)


def around(azimuth, elevation, far=1.0):
    """punct pe sfera din jurul obiectului (sistemul camerei): azimut 0 = in fata lui, plus = spre dreapta"""
    a, e = math.radians(azimuth), math.radians(elevation)
    return far * math.sin(a) * math.cos(e), far * math.sin(e), far * math.cos(a) * math.cos(e)


def corners():
    """toate varfurile a ceea ce se vede in imagine (cu modificatori), in coordonate Blender"""
    graph, out = bpy.context.evaluated_depsgraph_get(), []
    for thing in bpy.context.scene.objects:
        if thing.type != 'MESH' or thing.hide_render or thing.name.startswith('Podea studio'):
            continue
        ready = thing.evaluated_get(graph)
        mesh = ready.to_mesh()
        co = np.empty(len(mesh.vertices) * 3, dtype=np.float64)
        mesh.vertices.foreach_get('co', co)
        m = np.array(ready.matrix_world)
        out.append(co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
        ready.to_mesh_clear()
    return np.concatenate(out)


def shot(view, points):
    """camera vederii, cu obiectivul si deplasarea alese ca obiectul sa umple exact cat i se da; intoarce si mijlocul si diagonala obiectului"""
    low, high = points.min(axis=0), points.max(axis=0)
    middle, size = (low + high) / 2, float(np.linalg.norm(high - low))
    far = view['away'] * size
    toward = np.array(room(*around(view['azimuth'], view['elevation'])))
    eye = middle + toward * far
    right = np.array(room(*around(view['azimuth'] + 90, 0)))
    up = np.cross(toward, right)
    gone = points - eye
    depth = -(gone @ toward)
    x, y = (gone @ right) / depth, (gone @ up) / depth
    scale = min(view['fill_box'][0] / (x.max() - x.min()), view['fill_box'][1] / (y.max() - y.min()))
    shift = [scale * (x.max() + x.min()) / 2 - view['shift'][0], scale * (y.max() + y.min()) / 2 + view['shift'][1]]
    return dict(eye=[eye[0], eye[2], -eye[1]], yaw=-view['azimuth'], pitch=-view['elevation'], lens=36 * scale, shift=shift, size=[1, 1]), middle, size


def lamps(view, look, middle, size):
    """o fereastra mare in stanga, cerul cald in jur, putina lumina de sus; marimile tin de obiect, deci umbra e la fel de moale la toate"""
    x, y, z = middle[0], middle[2], -middle[1]
    out = {}
    for name, (turn, high), power, wide in (('cheie', view['key_at'], view['key'], look['key_size']), ('sus', (0, 89), view['top'], 0.80), ('umplere', (60, 25), view['fill'], 0.66),
                                            ('umbra', look['cast_at'], look['cast'], look['cast_size'])):
        if power:
            far = look['far'] * size
            dx, dy, dz = around(view['azimuth'] + turn, high)
            out[name] = dict(at=(x + dx * far, y + dy * far, z + dz * far), to=(-dx, -dy, -dz), size=(wide * far, wide * far), power=power * math.pi ** 2 * far ** 2, glossy=False)
    return out


def sky(look, view):
    """cerul: uniform pentru lumina, in trepte moi (dreapta-jos inchis, stanga-sus deschis, fereastra) pentru ce se oglindeste in metal"""
    tree = light.world(look['warm'], view['sky']).node_tree

    def node(kind, *inputs, out=0, **props):
        made = tree.nodes.new(kind)
        for key, value in props.items():
            setattr(made, key, value)
        for socket, value in zip(made.inputs, inputs):
            if isinstance(value, bpy.types.NodeSocket):
                tree.links.new(value, socket)
            elif value is not None:
                socket.default_value = value
        return made.outputs[out]

    low, high, window = look['shine']
    toward = node('ShaderNodeVectorMath', node('ShaderNodeTexCoord'), room(*around(view['azimuth'] - 70, 48)), out='Value', operation='DOT_PRODUCT')
    wide = node('ShaderNodeMapRange', toward, -0.35, 0.90, low, high, interpolation_type='SMOOTHSTEP')
    spot = node('ShaderNodeMapRange', toward, 0.80, 0.97, 0.0, window - high, interpolation_type='SMOOTHSTEP')
    seen = node('ShaderNodeMath', wide, spot, operation='ADD')
    level = node('ShaderNodeMix', node('ShaderNodeLightPath', out='Is Glossy Ray'), None, view['sky'], seen, data_type='FLOAT')
    tree.links.new(level, next(n for n in tree.nodes if n.type == 'BACKGROUND').inputs['Strength'])


def share_lights():
    """podeaua primeste doar lumina `umbra` (si cerul), obiectul primeste tot restul"""
    floor = bpy.data.objects['Podea studio']
    for thing in [o for o in bpy.context.scene.objects if o.type == 'LIGHT']:
        only = bpy.data.collections.new('Primeste ' + thing.name)
        only.objects.link(floor)
        only.collection_objects[0].light_linking.link_state = 'INCLUDE' if thing.name == 'umbra' else 'EXCLUDE'
        thing.light_linking.receiver_collection = only


def shoot(name, make, view, path, width=768, samples=128, noise=0.01, change=None):
    """o imagine: modelul, camera, lumina, redarea; `path` = PNG-ul pe fondul alb, langa el si cel transparent"""
    change = change or {}
    view = {**VIEWS[view if isinstance(view, str) else view['view']], **({} if isinstance(view, str) else view)}
    look = {k: change.get(k, view.get(k, v)) for k, v in LOOK.items()}
    view.update({k: v for k, v in change.items() if k in view})
    scene = stage.fresh(samples, noise)
    make()
    bpy.context.view_layer.update()
    points = corners()
    seen, middle, size = shot(view, points)
    stage.studio({'studio': {'ground': look['floor']}, 'light': lamps(view, look, middle, size)})
    sky(look, view)
    share_lights()
    stage.frame(seen, name, width)
    settings = scene.view_settings
    settings.view_transform, settings.look, settings.exposure = look['transform'], look['look'], look['exposure']
    draw(path, look, hull(points[:, :2]), size)


def hull(points):
    """conturul convex al punctelor (n, 2), in sens trigonometric"""
    p = np.unique(np.round(points, 4), axis=0)
    turn = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    half = []
    for row in (p, p[::-1]):
        chain = []
        for q in row:
            while len(chain) > 1 and turn(chain[-2], chain[-1], q) <= 0:
                chain.pop()
            chain.append(q)
        half += chain[:-1]
    return np.array(half)


def away_from(foot, size):
    """pentru fiecare pixel: cat de departe e punctul de podea vazut acolo fata de amprenta obiectului (contur convex), in diagonale de obiect"""
    scene = bpy.context.scene
    n, cam = scene.render.resolution_x, scene.camera
    back = np.linalg.inv(np.array(cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=n, y=n) @ cam.matrix_world.inverted()))
    u, v = np.meshgrid((np.arange(n) + 0.5) / n * 2 - 1, 1 - (np.arange(n) + 0.5) / n * 2)
    ends = []
    for deep in (-1.0, 1.0):
        q = np.stack([u, v, np.full_like(u, deep), np.ones_like(u)], axis=-1) @ back.T
        ends.append(q[..., :3] / q[..., 3:])
    t = ends[0][..., 2] / np.where(np.abs(ends[0][..., 2] - ends[1][..., 2]) < 1e-9, 1e-9, ends[0][..., 2] - ends[1][..., 2])
    spot = (ends[0] + (ends[1] - ends[0]) * t[..., None])[..., :2]
    far, inside = np.full((n, n), 1e9), np.ones((n, n), dtype=bool)
    for a, b in zip(foot, np.roll(foot, -1, axis=0)):
        along, off = b - a, spot - a
        k = np.clip((off @ along) / max(float(along @ along), 1e-12), 0, 1)
        far = np.minimum(far, np.linalg.norm(off - k[..., None] * along, axis=-1))
        inside &= along[0] * off[..., 1] - along[1] * off[..., 0] >= 0
    return np.where(inside, 0, far)[..., None] / size


def draw(path, look, foot, size):
    """redarea cu umbra prinsa de podea, inca una scurta fara podea (conturul curat), apoi obiectul si umbra lui puse pe alb"""
    scene = bpy.context.scene
    cycles, s, floor = scene.cycles, scene.render.image_settings, bpy.data.objects['Podea studio']
    s.file_format, s.color_mode, s.color_depth, s.compression = 'PNG', 'RGBA', '16', 15
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    full = stage.pixels(path)
    samples, denoise = cycles.samples, cycles.use_denoising
    cycles.samples, cycles.use_denoising, floor.hide_render = 64, False, True
    scene.render.filepath = outline = path[:-4] + '-contur.png'
    bpy.ops.render.render(write_still=True)
    cycles.samples, cycles.use_denoising, floor.hide_render = samples, denoise, False
    solid = np.clip(stage.pixels(outline)[..., 3:], 0, 1)
    os.remove(outline)
    # cat din lumina podelei lipseste; pe hartie umbra se vede dupa curba sRGB, nu dupa lumina
    dark = np.clip(1 - (1 - full[..., 3:]) / np.maximum(1 - solid, 1e-4), 0, 1) * (solid < 0.996)
    dark = np.clip((dark - 0.012) / 0.988, 0, 1) * look['strength'] * np.exp(-(away_from(foot, size) / look['reach']) ** 2)
    ink = np.array(srgb(look['shadow'])[:3], dtype=np.float32)
    left = 1 - dark * (1 - ink)                                                # lumina ramasa pe podea, pe culori
    shade = 1 - encode(left)
    h, w = dark.shape[:2]
    x, y = (np.minimum(np.arange(n), np.arange(n)[::-1]) / (0.075 * n) for n in (w, h))
    edge = np.clip(np.minimum(x[None, :], y[:, None]), 0, 1)
    shade = shade * (edge * edge * (3 - 2 * edge))[..., None]                  # umbra se stinge inainte de marginea imaginii
    body = full[..., :3] * np.where(solid > 1e-4, np.minimum(full[..., 3:] / np.maximum(solid, 1e-4), 1.0), 0)
    ground = GROUND * (1 - shade)
    sketch.save(path, body * solid + ground * (1 - solid))
    # aceeasi imagine cu fundal transparent: umbra = negru cald cu transparenta
    veil = shade.max(axis=2, keepdims=True)
    tint = np.where(veil > 1e-4, 1 - shade / np.maximum(veil, 1e-4), 0)
    alpha = solid + (1 - solid) * veil
    sketch.save(path[:-4] + '-transparent.png', np.concatenate([np.where(alpha > 1e-4, (body * solid + tint * (1 - solid) * veil) / np.maximum(alpha, 1e-4), 0), alpha], axis=-1))


def encode(linear):
    """lumina -> valoarea sRGB din fisier"""
    linear = np.clip(linear, 0, 1)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)


# ------------------------------------------------------------------ fisierul din site
def shrink(px, times, lobes=2):
    """micsorare de un numar intreg de ori, cu un filtru Lanczos bland: muchii clare, fara contururi"""
    if times == 1:
        return px
    x = (np.arange(2 * lobes * times) - (2 * lobes * times - 1) / 2) / times
    weights = np.sinc(x) * np.sinc(x / lobes)
    weights = (weights / weights.sum()).astype(np.float32)
    pad = (len(weights) - times) // 2
    for axis in (0, 1):
        px = np.moveaxis(px, axis, 0)
        n = px.shape[0] // times
        wide = np.concatenate([np.repeat(px[:1], pad, axis=0), px, np.repeat(px[-1:], pad, axis=0)])
        px = np.moveaxis(sum(w * wide[k:k + n * times:times][:n] for k, w in enumerate(weights)), 0, axis)
    return px


def pack(path, px):
    """PNG RGB pe 8 biti, cat mai mic: pe fiecare rand filtrul care lasa cele mai mici diferente"""
    h, w, n = px.shape
    now = np.rint(np.clip(px, 0, 1) * 255).astype(np.int16).reshape(h, -1)
    left = np.concatenate([np.zeros((h, n), np.int16), now[:, :-n]], axis=1)
    up = np.concatenate([np.zeros((1, w * n), np.int16), now[:-1]])
    corner = np.concatenate([np.zeros((h, n), np.int16), up[:, :-n]], axis=1)
    guess = left + up - corner
    a, b, c = np.abs(guess - left), np.abs(guess - up), np.abs(guess - corner)
    paeth = np.where((a <= b) & (a <= c), left, np.where(b <= c, up, corner))
    rows = np.stack([now, now - left, now - up, now - (left + up) // 2, now - paeth]).astype(np.uint8)
    cost = np.minimum(rows, 256 - rows.astype(np.int16)).sum(axis=2)
    best = cost.argmin(axis=0)
    body = np.concatenate([best[:, None].astype(np.uint8), rows[best, np.arange(h)]], axis=1).tobytes()
    tight = []
    for how in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED):
        squeeze = zlib.compressobj(9, zlib.DEFLATED, 15, 9, how)
        tight.append(squeeze.compress(body) + squeeze.flush())
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    with open(path, 'wb') as out:
        out.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', min(tight, key=len)) + chunk(b'IEND', b''))


def publish(master, path, side=768, limit=350):
    """imaginea din site, din original: 768 px, fundal alb curat, sub 350 kB; o imagine care nu e buna nu ajunge in site"""
    px = stage.pixels(master)[..., :3]
    times = px.shape[0] // side
    assert times and px.shape[:2] == (side * times, side * times), f'originalul are {px.shape[1]} px: trebuie un multiplu de {side}'
    px = np.minimum(shrink(px, times), GROUND)
    rim = min(edge.min() for edge in (px[0], px[-1], px[:, 0], px[:, -1])) * 255
    assert rim > 252.5, f'obiectul sau umbra atinge marginea imaginii ({rim:.0f})'
    pack(path, px)
    size = os.path.getsize(path) / 1024
    return f'{os.path.basename(path)} {size:.0f} kB' + (f'  PREA MARE (peste {limit} kB)' if size > limit else '')
