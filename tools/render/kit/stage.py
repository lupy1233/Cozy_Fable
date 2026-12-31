"""Scena unei imagini: motorul de redare, camera cu tot ce e in ea, starile mobilei."""
import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

from . import appliances, boards, camera, details, fittings, light, materials as M, objects, props, room as rooms, sketch, soft
from .core import box, collection, room, shapes


def use_gpu(scene):
    """Cycles pe placa video; intoarce numele dispozitivelor folosite"""
    preferences = bpy.context.preferences.addons['cycles'].preferences
    for backend in ('CUDA', 'OPTIX'):
        try:
            preferences.compute_device_type = backend
        except TypeError:
            continue
        preferences.refresh_devices()
        graphics = [d for d in preferences.devices if d.type == backend]
        if graphics:
            for d in preferences.devices:
                d.use = d.type == backend
            scene.cycles.device = 'GPU'
            return f"{backend} {', '.join(d.name for d in graphics)}"
    scene.cycles.device = 'CPU'
    return 'procesor (nicio placa video gasita)'


def fresh(samples, noise):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M.forget()
    shapes.clear()
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    print(f'[redari] redare pe {use_gpu(scene)}')
    c = scene.cycles
    c.samples, c.use_adaptive_sampling, c.adaptive_threshold = samples, True, noise
    c.use_denoising, c.denoiser, c.denoising_input_passes, c.denoising_prefilter = True, 'OPENIMAGEDENOISE', 'RGB_ALBEDO_NORMAL', 'ACCURATE'
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 10, 6, 4, 6, 8
    c.sample_clamp_indirect, c.sample_clamp_direct, c.blur_glossy = 4.0, 0.0, 0.6
    c.caustics_reflective = c.caustics_refractive = False
    c.use_light_tree = True
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = 'AgX'
    return scene


class Built:
    """tot ce se misca sau se ascunde intre stari si intre cadre; restul scenei e fix"""

    def __init__(self, data):
        self.data, self.made, self.parts, self.loose, self.inner, self.summary = data, [], [], [], [], ''
        self.swings = {}            # fronturile deschise la desfacere: numele obiectului -> pivot, axa, unghi

    def follow(self, things, offset=(0, 0, 0), group=None):
        """obiecte care se misca odata cu mobila (offset in sistemul camerei, m); group = corpul de care tin (un cadru il poate ascunde)"""
        shift = Vector(room(*offset))
        self.parts += [(t, t.matrix_world.copy(), shift, group) for t in things]

    def pose(self, shot, state, amount=1.0):
        """asaza mobila pentru o imagine; intoarce abaterea placilor fata de motor (mm), masurata dupa asezare"""
        t = amount if state == 'boards' else 0.0
        ease = t * t * (3 - 2 * t) if 0 < t < 1 else t
        away = self.data['shots'][shot].get('hide', [])
        inner = {thing.name for thing in self.inner}
        for thing, rest, shift, group in self.parts:
            thing.matrix_world = Matrix.Translation(shift * ease) @ boards.swing(self.swings.get(thing.name), ease) @ rest
            thing.hide_render = group in away or (thing.name in inner and t == 0)
        for thing, only_built, shots, states in self.loose:
            thing.hide_render = (only_built and t > 0) or shot not in (shots or [shot]) or state not in (states or [state])
        bpy.context.view_layer.update()
        worst = boards.measure(self.made, self.data, ease)
        assert worst < 0.05, f'placile nu mai sunt cele din motor ({worst:.3f} mm)'
        return worst


def maker(name):
    """functia care face un obiect de decor, oriunde ar fi ea in trusa"""
    return next(getattr(kit, name) for kit in (props, soft, objects, details) if hasattr(kit, name))


def free_wall(data):
    """bucatile din peretele din spate pe care nu sta nicio mobila la podea (plinta de perete se opreste langa corpuri)"""
    x, runs = 0.0, []
    for low, high in sorted((c['box']['min'][0], c['box']['max'][0]) for c in data['cabinets'] if c['box']['min'][1] < 0.085 and c['box']['min'][2] < 0.02):
        if low - x > 0.02:
            runs.append((x, 0, low, 0))
        x = max(x, high)
    return [*runs, (x, 0, data['room']['walls'][0]['x1'], 0)]


def reach(data, board):
    """cutia unei placi montate, in sistemul camerei"""
    size, m = data['shapes'][board['part']]['size'], board['matrix']
    corners = [[sum(m[r * 4 + k] * size[k] * ((i >> k) & 1) for k in range(3)) + m[r * 4 + 3] for r in range(3)] for i in range(8)]
    return [min(c[k] for c in corners) for k in range(3)], [max(c[k] for c in corners) for k in range(3)]


def straight(data, name):
    """placile si barele unui corp ca si cum n-ar fi rotit in camera, plus rotirea care il pune la loc: (placi, feronerie, pivot, grade)"""
    m = next(c['place'] for c in data['cabinets'] if c['id'] == name)
    yaw, px, pz = math.atan2(m[2], m[0]), m[3], m[11]
    ca, sa = math.cos(yaw), math.sin(yaw)

    def back(item):
        q = item['matrix']
        first = [ca * q[k] - sa * q[8 + k] for k in range(3)] + [px + ca * (q[3] - px) - sa * (q[11] - pz)]
        last = [sa * q[k] + ca * q[8 + k] for k in range(3)] + [pz + sa * (q[3] - px) + ca * (q[11] - pz)]
        return {**item, 'matrix': [*first, *q[4:8], *last]}
    same = abs(yaw) < 1e-6
    pick = lambda items: [i if same else back(i) for i in items if i['cabinet'] == name]
    return pick(data['boards']), pick(data['hardware']), (px, 0, pz), 0 if same else math.degrees(yaw)


def facing(c):
    """corpul ca si cum bratul lui de L n-ar fi rotit in jurul coltului camerei: (grade, mijlocul in lungul sirului, adancimea mijlocului, cutia)"""
    yaw = math.atan2(c['place'][2], c['place'][0])
    ca, sa = (1.0, 0.0) if abs(yaw) < 1e-6 else (math.cos(yaw), math.sin(yaw))
    back = lambda x, z: (ca * x - sa * z, sa * x + ca * z)
    low, high = c['box']['min'], c['box']['max']
    ends = [back(x, z) for x in (low[0], high[0]) for z in (low[2], high[2])]
    return round(math.degrees(yaw)), *back(c['place'][3], c['place'][11]), (min(p[0] for p in ends), low[1], min(p[1] for p in ends)), (max(p[0] for p in ends), high[1], max(p[1] for p in ends))


def settle(data, spec):
    """locul unui obiect dat fata de mobila: shelf = [corp, etaj] (etajele placilor orizontale, de jos in sus; at = fata de mijlocul marginii din fata),
    rail = [corp, numarul barei] (x0, x1, y, z = bara de haine din motor); la un corp rotit, obiectul se roteste odata cu el: intoarce si (pivot, grade)"""
    spec, turn = dict(spec), None
    if 'shelf' in spec:
        name, level = spec.pop('shelf')
        own, _, pivot, yaw = straight(data, name)
        reaches = [(b, reach(data, b)) for b in own]
        tops = {}
        for b, (low, high) in reaches:
            if b['kind'] in ('TOP', 'BOTTOM', 'SHELF', 'FIXED_SHELF', 'TABLE_TOP', 'FURNITURE') and high[1] - low[1] < 0.03:
                y = round(high[1], 3)
                tops[y] = max(tops.get(y, -99), high[2])
        y = sorted(tops)[level]
        middle = (min(low[0] for _, (low, _) in reaches) + max(high[0] for _, (_, high) in reaches)) / 2
        dx, dy, dz = spec['at']
        spec['at'], turn = [middle + dx, y + dy, tops[y] + dz], (pivot, yaw)
    if 'rail' in spec:
        name, index = spec.pop('rail')
        _, metal, pivot, yaw = straight(data, name)
        bar = [h for h in metal if h['kind'] == 'RAIL'][index]
        x, y, z = bar['matrix'][3], bar['matrix'][7], bar['matrix'][11]
        half = bar['size'] / 2000 - 0.035
        a, b = spec.pop('span', (0, 1))
        spec.update(x0=x - half + 2 * half * a, x1=x - half + 2 * half * b, y=y, z=z)
        turn = (pivot, yaw)
    return spec, turn


def inner_light(data, cabinet, spec, power, color):
    """banda calda sub fiecare polita deschisa a unui corp inalt (spec: from = de la ce inaltime incepe partea fara usi)"""
    out = []
    own, _, pivot, yaw = straight(data, cabinet['id'])
    for b in own:
        if b['kind'] not in ('TOP', 'SHELF', 'FIXED_SHELF'):
            continue
        low, high = reach(data, b)
        if low[1] < spec.get('from', 0) + 0.05:
            continue
        out.append(light.area('Banda calda', ((low[0] + high[0]) / 2, low[1] - 0.003, high[2] - 0.022), (0, -1, -0.55), (high[0] - low[0] - 0.03, 0.009), power * (high[0] - low[0]), color, 150))
    return props._turn(out, pivot, yaw) if yaw else out


def house(data, setting, out):
    """camera: pereti, podea, fereastra (sau golul de usa) din peretele lateral, perdea ori stor, lumina de zi; intoarce numarul de piese din podea"""
    style, side = setting.get('style', {}), rooms.Side(data)
    openings = rooms.walls(data, style, setting['depth'])
    opening = openings[0] if openings else None
    width, height = data['room']['walls'][0]['x1'], data['room']['walls'][0]['height']
    floor = dict(setting.get('floor', {}))
    beyond = 3.5 if opening and opening['kind'] == 'DOOR' else 0        # prin golul usii se vede podeaua camerei vecine
    lay = rooms.tiles if floor.pop('kind', 'spic') == 'piatra' else rooms.herringbone
    pieces = lay(0 if side.right else -beyond, 0, width + (beyond if side.right else 0), setting['depth'], **floor)
    rooms.skirting(free_wall(data) if setting.get('skirting') == 'auto' else setting.get('skirting', []), style)
    lamp = setting['light']
    first = setting.get('window', {})
    for opening, look in zip(openings, [first, *first.get('next', [{}] * len(openings))]):        # window.next = celelalte ferestre: { leaves, blind, power }
        z0, z1, y0, y1 = opening['offset'], opening['offset'] + opening['width'], opening['sill'], opening['sill'] + opening['height']
        if opening['kind'] == 'DOOR':
            rooms.doorway(side, opening, style, height, look.get('open_to', 1))
            light.area('Lumina vecina', (side.x(-1.9), height - 0.1, (z0 + z1) / 2), (0, -1, 0), (2.2, 3.0), lamp.get('beyond', 70), lamp['window'].get('color', '#ffffff'))
        else:
            rooms.window(side, opening, style, lamp.get('sky', 5), look.get('leaves', 2))
        if 'blind' in look:
            rooms.blind(side, opening, **look['blind'])
        light.area('Cer la fereastra', (side.x(-0.09), (y0 + y1) / 2, (z0 + z1) / 2), (-1 if side.right else 1, -0.10, 0), (z1 - z0 - 0.12, y1 - y0 - 0.12), look.get('power', lamp['window']['power']), lamp['window'].get('color', '#ffffff'))
    if setting.get('curtain'):
        c = setting['curtain']
        rooms.curtain(side.x(c['x']), c['z'][0], c['z'][1], c['top'], color=c.get('color', '#d9cdb9'))
        rooms.curtain_rod(side.x(c['x']), c['rod'][0], c['rod'][1], c['top'] + 0.018, side.x(0))
    walls = setting.get('backsplash', [])
    for b in walls if isinstance(walls, list) else [walls]:
        rooms.backsplash(b['from'], b['to'], b.get('kind', 'piatra'), b.get('color', '#cfb998'))
    light.sun(lamp['sun']['direction'], lamp['sun']['strength'], lamp['sun'].get('color', '#ffffff'), lamp['sun'].get('softness', 1))
    fill = lamp['fill']
    light.area('Umplere', fill.get('at', (width * 0.55, 1.55, setting['depth'] - 0.15)), (0, 0, -1), fill.get('size', (3.4, 2.1)), fill['power'], fill.get('color', '#ffffff'), glossy=False)
    for extra in lamp.get('extra', []):       # panouri de reflexie, ca la o sedinta foto
        panel = light.area('Panou', extra['at'], extra['to'], extra.get('size', (1.6, 1.6)), extra['power'], extra.get('color', '#fff8ee'), extra.get('spread', 180), glossy=False)
        out.loose.append((panel, False, extra.get('shots'), None))
    light.world(strength=lamp.get('world', 0.2))
    return pieces


def studio(setting):
    """fundal curat: podeaua doar prinde umbra, iar culoarea fundalului se pune dupa redare, exact cea ceruta"""
    ground = box('Podea studio', (-9, -0.02, -9), (9, 0, 9), collection('Camera'), M.paint('fundal', setting['studio']['ground'], 0.95), 0)
    ground.is_shadow_catcher = True
    bpy.context.scene.render.film_transparent = True
    for name, l in setting['light'].items():
        if name != 'world':
            light.area(name, l['at'], l['to'], l['size'], l['power'], l.get('color', '#ffffff'), glossy=l.get('glossy', True))
    light.world(strength=setting['light'].get('world', 0.3))


def bench(setting):
    """banc de lemn intr-o incapere calda, cu fundalul in umbra: pentru cadrele apropiate cu placi intinse"""
    b, target = setting['bench'], collection('Camera')
    (x0, z0, x1, z1), thick = b['area'], b.get('thick', 0.06)
    wide = (z1 - z0) / b.get('planks', 4)
    for i in range(b.get('planks', 4)):                        # blatul din scanduri groase, incleiate cu un rost abia vazut
        box('Banc', (x0, -thick, z0 + wide * i), (x1, 0, z0 + wide * (i + 1) - 0.0006), target, M.wood(b.get('wood', 'stejar-inchis')), 0.0014, grain='x')
    box('Fundal', (x0 - 3, -1.5, b.get('back', -1.6) - 0.05), (x1 + 3, 3, b.get('back', -1.6)), target, M.plaster('fundal', b.get('wall', '#4a3626')), 0)
    for name, l in setting['light'].items():
        if name not in ('world', 'sun'):
            light.area(name, l['at'], l['to'], l['size'], l['power'], l.get('color', '#ffffff'), l.get('spread', 180), glossy=l.get('glossy', True))
    if 'sun' in setting['light']:
        l = setting['light']['sun']
        light.sun(l['direction'], l['strength'], l.get('color', '#ffffff'), l.get('softness', 1))
    light.world('#fff0dc', setting['light'].get('world', 0.05))
    if 'opening' in b:                 # soarele intra printr-o fereastra din stanga: patul de lumina cade pe placi, restul bancului ramane in umbra
        o, dark = b['opening'], M.paint('umbra', '#2a1d14', 0.95)
        x, (y0, y1), (za, zb), half = o['x'], o['y'], o['z'], o.get('bar', 0.03) / 2
        pieces = [((y1, -4), (4, 4)), ((-1, -4), (y0, 4)), ((y0, -4), (y1, za)), ((y0, zb), (y1, 4)), *(((y0, z - half), (y1, z + half)) for z in o.get('bars', []))]
        for low, high in pieces:
            panel = box('Perete cu fereastra', (x - 0.02, *low), (x, *high), target, dark, 0)
            panel.visible_camera = panel.visible_glossy = panel.visible_diffuse = False


def build(data):
    setting, lamp = data['set'], data['set']['light']
    for kind, extra in setting.get('grain', {}).items():        # cadrele apropiate cer o fibra mai fina
        M.WOODS[kind] = {**M.WOODS[kind], **extra}
    out, planks = Built(data), 0
    if 'studio' in setting:
        studio(setting)
    elif 'bench' in setting:
        bench(setting)
    else:
        planks = house(data, setting, out)

    made = boards.build(data, M.board_look)
    assert len(made) == data['counts']['boards'], f'lipsesc placi: {len(made)} din {data["counts"]["boards"]}'
    out.made = made
    hardware = fittings.build(data, made, handles=setting.get('handles', 'alama'))
    out.parts += [(t, rest, shift, item['cabinet']) for t, rest, shift, item in [*made, *hardware]]
    out.swings = {t.name: item['swing'] for t, _, _, item in [*made, *hardware] if 'swing' in item}
    out.inner = [t for t, _, _, h in hardware if h['kind'] not in ('HANDLE', 'RAIL')]     # ce nu se vede cand mobila e montata
    by_id = {c['id']: c for c in data['cabinets']}
    offsets, hole = data.get('extraOffsets', {}), {}
    for a in data.get('appliances', []):
        c, kind, size = by_id[a['cabinet']], a['type'], {k: a[k] for k in ('width', 'depth') if k in a}
        yaw, middle, deep, low, high = facing(c)
        front = deep + c['size'][2] / 2 + 0.02
        if kind == 'oven':
            half = c['size'][0] / 2 - 0.002
            made = appliances.oven((middle - half, c['niche']['y0'] + 0.002, low[2] + 0.03), (middle + half, c['niche']['y1'] - 0.002, front), a.get('clock', '08:30'))
        elif kind == 'hob':
            made = appliances.hob(middle, high[1] + 0.038, front, **size)
        elif kind == 'hood':
            made = appliances.hood((middle - c['size'][0] / 2 + 0.02, low[1] - 0.012, low[2] + 0.03), (middle + c['size'][0] / 2 - 0.02, low[1] - 0.0005, front - 0.03))
        elif kind == 'sink':
            made, cut = appliances.sink(middle, high[1] + 0.038, front, **size)
            hole[c['id']] = cut
            made += appliances.tap(middle, high[1] + 0.038, cut[2] - a.get('tap', 0.045))
        out.follow(props._turn(made, (0, 0, 0), yaw) if yaw else made, offsets.get(kind, (0, 0, 0)))
    for w in data['worktops']:
        cut = next((hole[c] for c in w['cabinets'] if c in hole), None)
        made = appliances.worktop(w['min'], w['max'], w['look'], cut)
        out.follow(props._turn(made, (0, 0, 0), w['yaw']) if 'yaw' in w else made, w['offset'])
    for p in data.get('plinths', []):
        made = [box('Plinta', p['min'], p['max'], collection('Accesorii'), M.paint('Metal bronz plinta', setting.get('plinth', '#2a201a'), 0.5), 0.001)]
        out.follow(props._turn(made, (0, 0, 0), p['yaw']) if 'yaw' in p else made, offsets.get('plinth', (0, 0, 0)))
    for leg in data['legs']:
        out.follow([box('Picior masa', leg['min'], leg['max'], collection('Accesorii'), M.wood(leg['look']), 0.002, grain='y')], group=leg['cabinet'])

    for g in data.get('mirrors', []):         # sticla la m2: nu e placa de taiat, dar locul ei vine din motor
        out.follow([box('Oglinda', g['min'], g['max'], collection('Accesorii'), M.mirror(), 0.0008)], group=g['cabinet'])

    if 'under' in lamp:       # banda calda din corpurile cu lumina: sub corp (cele suspendate) sau sub fiecare polita (cele deschise)
        for c, spec in ((by_id[i if isinstance(i, str) else i['cabinet']], i) for i in data.get('led', [])):
            if not isinstance(spec, str):
                out.follow(inner_light(data, c, spec, lamp['under']['power'] * spec.get('power', 0.5), lamp['under'].get('color', '#ffcf98')), c['spread'])
                continue
            strip = light.area('Banda calda', (c['place'][3], c['box']['min'][1] - 0.004, c['place'][11] + c['size'][2] / 2 - 0.05), (0, -1, -0.35), (c['size'][0] - 0.08, 0.012), lamp['under']['power'] * c['size'][0], lamp['under'].get('color', '#ffcf98'), 140)
            out.follow([strip], c['spread'])
    for p in setting.get('props', []):
        spec, turned = settle(data, {k: v for k, v in p.items() if k not in ('do', 'on', 'shots', 'states', 'turn')})
        things = maker(p['do'])(**spec)
        things = things if isinstance(things, list) else [things]
        for pivot, yaw in filter(None, (turned, p.get('turn'))):       # turn = [[x, y, z], grade]: orice obiect, rotit in jurul unui punct
            if yaw:
                props._turn(things, pivot, yaw)
        out.loose += [(t, p.get('on') == 'mobila', p.get('shots'), p.get('states')) for t in things]
    for b in setting.get('boards', []):
        wood = M.wood(b['wood'])
        if b['shape'] == 'handle':
            thing = props.board_with_handle(b['name'], b['size'][0], b['size'][1], b['size'][2], wood)
        else:
            thing = props.plank(b['name'], props.rounded(b['size'][0], b['size'][1], 0.045), [props.circle(0.012, 0, b['size'][1] - 0.045)], 0.018, wood)
        props.lean_on_wall(thing, b['x'], b.get('y', 0.9), b['z'], b['angle'], roll=b.get('roll', 0))
        out.loose.append((thing, True, b.get('shots'), b.get('states')))
    scene = bpy.context.scene
    scene.view_settings.look = setting.get('contrast', 'AgX - Medium High Contrast')
    scene.view_settings.exposure = setting.get('exposure', 0)
    balance = setting.get('balance')      # temperatura luminii pe care fotograful o considera alba
    scene.view_settings.use_white_balance = bool(balance)
    if balance:
        scene.view_settings.white_balance_temperature, scene.view_settings.white_balance_tint = balance
    out.summary = f"{data['counts']['boards']} placi, {len(data['hardware'])} piese de feronerie, {planks} piese de podea"
    return out


def frame(shot, name, width=0, border=''):
    scene = bpy.context.scene
    scene.camera = camera.add(shot, name)
    w, h = shot['size']
    width = width or int(w)
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = width, round(width * h / w), 100
    r.use_border = r.use_crop_to_border = bool(border)
    if border:
        r.border_min_x, r.border_min_y, r.border_max_x, r.border_max_y = [float(v) for v in border.split(',')]


def pixels(path):
    """imaginea ca tablou (inaltime, latime, 4), cu valorile din fisier (fara conversie de culoare)"""
    image = bpy.data.images.load(path)
    image.alpha_mode, image.colorspace_settings.name = 'CHANNEL_PACKED', 'Non-Color'
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    return px.reshape(h, w, 4)[::-1]


def on_ground(path, setting, deep):
    """studio: umbra prinsa de podea devine calda si se stinge inainte de marginea cadrului; ies doua imagini, pe culoarea ceruta si transparenta.
    Umbra curata = redarea cu podea minus conturul mobilei (inca o redare scurta, fara podea)"""
    scene, cycles, floor = bpy.context.scene, bpy.context.scene.cycles, bpy.data.objects['Podea studio']
    full = pixels(path)
    samples, denoise = cycles.samples, cycles.use_denoising
    cycles.samples, cycles.use_denoising, floor.hide_render = 48, False, True
    scene.render.filepath = outline = path[:-4] + '-contur.png'
    bpy.ops.render.render(write_still=True)
    cycles.samples, cycles.use_denoising, floor.hide_render = samples, denoise, False
    solid = np.clip(pixels(outline)[..., 3:], 0, 1)
    os.remove(outline)
    shadow = setting.get('shadow', {})
    dark = np.clip(1 - (1 - full[..., 3:]) / np.maximum(1 - solid, 1e-4), 0, 1) * (solid < 0.996)
    dark = np.clip((dark - 0.012) / 0.988, 0, 1) * shadow.get('strength', 0.85)
    h, w = dark.shape[:2]
    x, y = np.minimum(np.arange(w), np.arange(w)[::-1]) / (0.13 * w), np.minimum(np.arange(h), np.arange(h)[::-1]) / (0.11 * h)
    edge = np.clip(np.minimum(x[None, :], y[:, None]), 0, 1)
    dark *= (edge * edge * (3 - 2 * edge))[..., None]
    rgb = lambda text: np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)
    body = full[..., :3] * np.where(solid > 1e-4, np.minimum(full[..., 3:] / np.maximum(solid, 1e-4), 1.0), 0)      # culoarea mobilei, fara umbra amestecata pe contur
    alpha = solid + (1 - solid) * dark
    ink = body * solid + rgb(shadow.get('color', '#4a2f1d')) * (1 - solid) * dark
    sketch.save(path, ink + rgb(setting['ground']) * (1 - alpha), deep)
    sketch.save(path[:-4] + '-transparent.png', np.concatenate([np.where(alpha > 1e-4, ink / np.maximum(alpha, 1e-4), 0), alpha], axis=-1), deep)


def dim_edges(path, spec, deep):
    """marginile se pierd intr-o umbra calda: spec = { color, left, right, top, bottom } (partea din latime / inaltime pe care se stinge), power"""
    px = pixels(path)[..., :3]
    h, w = px.shape[:2]
    x, y = (np.arange(w) + 0.5) / w, (np.arange(h) + 0.5) / h
    keep = np.ones((h, w), dtype=np.float32)
    for name, along in (('left', x[None, :]), ('right', 1 - x[None, :]), ('top', y[:, None]), ('bottom', 1 - y[:, None])):
        if spec.get(name):
            t = np.clip(along / spec[name], 0, 1)
            keep = keep * (t * t * (3 - 2 * t))
    keep = keep[..., None] ** spec.get('power', 1.0)
    shade = np.array([int(spec['color'][i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)
    sketch.save(path, px * keep + shade * (1 - keep), deep)


def render(path, deep=False, ground=None, edges=None, raw=False):
    """imaginea finala; ground = setarile studioului (fundal curat, cu umbra pusa dupa redare); raw = si valorile liniare, langa ea (.exr)"""
    scene = bpy.context.scene
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.color_depth, s.compression = 'PNG', 'RGBA' if ground else 'RGB', '16' if deep else '8', 60
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    if raw:
        s.file_format, s.color_depth = 'OPEN_EXR', '16'
        bpy.data.images['Render Result'].save_render(path[:-4] + '.exr', scene=scene)
        s.file_format, s.color_depth = 'PNG', '16' if deep else '8'
    if ground:
        on_ground(path, ground, deep)
    elif edges:
        dim_edges(path, edges, deep)


def draw(path, data, shot, deep=False):
    """starea `sketch`: mobila montata, trasa de mana peste aceeasi camera"""
    scene, r = bpy.context.scene, bpy.context.scene.render
    folder = os.path.dirname(os.path.abspath(path))
    width, height, samples = r.resolution_x, r.resolution_y, scene.cycles.samples
    small = min(800, width)
    r.resolution_x, r.resolution_y, scene.cycles.samples = small, round(small * height / width), 64
    tone_path = os.path.join(folder, '_ton.png')
    render(tone_path)
    tone = sketch.resize(sketch.luminance(sketch.read(tone_path)), height, width)
    r.resolution_x, r.resolution_y, scene.cycles.samples = width, height, samples
    view = sketch.View(folder)
    sketch.save(path, sketch.draw(view, tone, data, data['set'].get('sketch', {}), shot), deep)
