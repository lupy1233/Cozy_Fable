# Cele patru imagini ale paginii „Cum iti schitezi spatiul”: ruleta in coltul camerei, planul in creion, semnele, fotografia.
#
#   blender -b --factory-startup -P tools/render/guide.py -- guide-measure,guide-plan,guide-marks,guide-photo --out <dosar>
#           [--width 600] [--samples 32] [--noise 0.03] [--border x0,y0,x1,y1] [--tag=-proba] [--work <dosar>] [--set look.sun=4]
#
# Aceeasi masa, aceeasi foaie, acelasi creion, aceeasi lumina din stanga, cu umbra aceleiasi ramuri. Pagina decupeaza imaginea din mijloc:
# pe telefon 290...400 x 190, pe calculator 196 x 160...204 (inaltimea vine din textul cardului). Deci tot ce conteaza sta in mijlocul
# cadrului de 1800 x 1200: x intre 324 si 1476, y intre 172 si 1028; la o alta incadrare, asta se verifica din nou.
# --work = unde se tin desenele deja asternute pe foaie (implicit dosarul temporar al sistemului); --set schimba o valoare pentru probe.
import argparse
import hashlib
import json
import math
import os
import sys
import tempfile
import time

import bpy

sys.dont_write_bytecode = True          # fara __pycache__ in depozit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import light, materials as M, props, room as rooms, sketch, stage  # noqa: E402
from kit.core import box, collection  # noqa: E402
from scenes import guide_objects as things, guide_plan as plan  # noqa: E402

# lumina de zi din stanga; umbrele raman calde, ca intr-o casa cu lemn si pereti crem
LOOK = dict(sun=5.4, soft=0.7, window=15.0, fill=4.0, world=0.31, exposure=0.64, balance=(5650, 2), gold='#ffe0b8', cream='#ffe8cc', warm='#ffdfb8')
# masa: stejar mai auriu decat parchetul, ca foaia sa fie cel mai luminos lucru din imagine; se vede de aproape, deci are pori
OAK = dict(pores=0.26, pore=[40, 1200, 1200], stops=((0.0, '#ccaa75'), (0.35, '#ba955f'), (0.65, '#a37f4b'), (0.88, '#886639'), (1.0, '#6e4f2a')))

# view = camera: at (punctul privit; pe masa, in unitatile planului), turn = cat e mutata spre dreapta, high = cat priveste de sus (grade),
# away (m), lens (mm), focus = (diafragma, cu cati metri e focalizat inaintea punctului privit)
# sun_to = incotro merge raza; leaves = ramura de la fereastra, din care se vede doar umbra
PICTURES = {
    'guide-measure': dict(view=dict(at=(0.279, 0.024, 0.035), turn=48, high=26, away=0.795, lens=50, focus=(9, 0.09)), pulled=0.36, look=dict(sun=7.5, soft=0.55, window=8.0),
                          sun_to=(0.80, -0.47, -0.36), leaves=dict(at=(-0.36, 0.40, 0.36), height=0.54, spread=0.20, density=15)),
    'guide-plan': dict(view=dict(at=(264, 220), turn=13, high=57, away=1.165, lens=85, focus=(11, 0)), step='sizes', yaw=5, pencil=(510, 160, -71),
                       sun_to=(0.80, -0.56, 0.20), leaves=dict(at=(-0.64, 0.0, -0.345))),
    'guide-marks': dict(view=dict(at=(279, 278), turn=14, high=42, away=0.655, lens=62, focus=(22, 0.03)), step='marks', yaw=-18, writing=(30, 46),
                        sun_to=(0.80, -0.56, 0.20), leaves=dict(at=(-0.68, 0.0, -0.33))),
    # lumina moale, ca in sfatul paginii („Lumina naturala, fara umbre peste cifre”): umbra telefonului nu ajunge pe niciun numar
    'guide-photo': dict(view=dict(at=(263, 230), turn=6, high=60, away=1.015, lens=85, focus=(13, 0.02)), step='full', yaw=13, phone=(240, 306), hover=0.040,
                        sun_to=(0.80, -0.56, 0.20), look=dict(sun=3.6, soft=7.0, window=15.0, fill=14.0, world=0.5)),
}


def camera(view, at):
    a, e, away = math.radians(view['turn']), math.radians(view['high']), view['away']
    eye = [at[0] + away * math.sin(a) * math.cos(e), at[1] + away * math.sin(e), at[2] + away * math.cos(a) * math.cos(e)]
    stop, nearer = view['focus']
    return dict(eye=eye, yaw=-view['turn'], pitch=-view['high'], lens=view['lens'], size=[1800, 1200], focus=dict(distance=away - nearer, fstop=stop))


def leaves(at, height=0.36, spread=0.22, density=17):
    """ramura de maslin de la fereastra: camera nu o vede, doar umbra ei moale"""
    for thing in props.branch(at, height, 6, 'maslin', spread=spread, density=density):
        thing.visible_camera = thing.visible_glossy = thing.visible_diffuse = False


def drawing(step, work, width=3200, weight=1.0):
    """foaia desenata pana la un pas, ca PNG (langa ea, SVG-ul din care vine); acelasi desen se asterne o singura data"""
    svg = plan.draw(step, weight)
    sign = hashlib.sha256(f'{svg}{width}{open(plan.__file__, encoding="utf8").read()}'.encode('utf8')).hexdigest()[:10]
    path = os.path.join(work, f'foaie-{step}-{sign}.png')
    if not os.path.exists(path):
        sketch.save(path, plan.paper(svg, width))
        with open(path[:-4] + '.svg', 'w', encoding='utf8') as out:
            out.write(svg)
    return path


# ------------------------------------------------------------------ pasul 1: coltul camerei
def corner(spec, look, work):
    """coltul unei camere goale: carligul ruletei sta in colt, banda merge pe langa plinta pana la ruleta"""
    wall, target = M.plaster(color='#ece9e1'), collection('Camera')
    box('Perete spate', (-0.3, 0, -0.3), (3.2, 2.6, 0), target, wall, 0)
    box('Perete stanga', (-0.3, 0, -0.3), (0, 2.6, 2.8), target, wall, 0).visible_shadow = False          # in el e fereastra, in afara cadrului
    rooms.skirting([(0.015, 0, 3.2, 0), (0, 0, 0, 2.8)], {})
    M.WOODS['podea'] = {**M.WOODS['podea'], 'pores': 0.20, 'pore': [40, 1300, 1300]}
    rooms.herringbone(0, 0, 2.2, 2.0, plank=0.085)
    things.tape((0.0165 + spec['pulled'], 0, 0.045), 180, spec['pulled'])
    light.sun(spec['sun_to'], look['sun'], look['gold'], look['soft'])
    light.area('Fereastra', (-0.02, 1.25, 1.35), (1, -0.35, -0.25), (1.6, 1.5), look['window'], look['cream'])
    light.area('Umplere', (1.9, 1.5, 2.1), (-0.6, -0.5, -0.7), (1.6, 1.6), look['fill'], look['warm'], glossy=False)
    light.world(look['warm'], look['world'])
    return spec['view']['at']


# ------------------------------------------------------------------ pasii 2, 3, 4: foaia pe masa
def table(spec, look, work):
    M.WOODS['masa'] = {**M.WOODS['stejar'], **OAK}
    stage.bench({
        'bench': dict(area=[-1.5, -1.1, 1.5, 1.1], wood='masa', planks=18, thick=0.04, back=-3.2, wall='#e9dfcf'),
        'light': {
            'fereastra': dict(at=[-1.2, 0.85, -0.35], to=[1.2, -0.85, 0.35], size=[1.1, 0.9], power=look['window'], color=look['cream']),
            'umplere': dict(at=[1.3, 1.3, 1.5], to=[-0.6, -0.6, -0.6], size=[1.6, 1.6], power=look['fill'], color=look['warm'], glossy=False),
            'sun': dict(direction=spec['sun_to'], strength=look['sun'], softness=look['soft'], color=look['gold']),
        },
    })
    light.world(look['warm'], look['world'])
    if 'phone' not in spec:
        sheet = things.Sheet(drawing(spec['step'], work), yaw=spec['yaw'])
    else:
        sheet = things.Sheet(drawing(spec['step'], work, 1600, 1.5), yaw=spec['yaw'])          # intai poza de pe ecran: e mica, deci cu linii mai groase
        screen = os.path.join(work, 'ecran.png')
        sketch.save(screen, things.viewfinder(from_above(sheet, screen)))
        sheet.show(drawing(spec['step'], work))
        x, _, z = sheet.point(*spec['phone'])
        things.phone((x, spec['hover'], z), spec['yaw'] + 1, screen, 1.9)
        sheen = light.area('Luciu', (x + 0.13, 1.05, z - 0.60), (0, -0.87, 0.5), (0.10, 0.9), 0.28, look['cream'])
        sheen.visible_diffuse = False          # doar o lumina stinsa pe sticla telefonului
    if 'pencil' in spec:                                 # culcat pe foaie: varful si directia lui
        x, y, heading = spec['pencil']
        things.lying_pencil(sheet, (x, y), heading)
    if 'writing' in spec:                                # tocmai termina X-ul prizei: ultima linie se opreste sus in dreapta, deci creionul nu acopera semnul
        (x, y), r = plan.SOCKET, plan.CROSS + 2
        things.pencil(sheet.point(x + r, y - r), *spec['writing'], length=0.170)
    return sheet.point(*spec['view']['at'])


def from_above(sheet, path):
    """poza facuta de telefon: foaia intreaga, drept de sus, cu masa in jur; valorile raman liniare, ecranul se expune odata cu scena"""
    scene, tall, (width, height) = bpy.context.scene, 1.6, things.VIEW
    x0, y0, w, h = plan.SHEET
    wide = h * plan.UNIT / 0.88 * width / height          # foaia ocupa 88% din inaltimea ecranului, iar mijlocul ei e mijlocul pozei
    x, _, z = sheet.point(x0 + w / 2, y0 + h / 2)
    stage.frame(dict(eye=[x, tall, z], yaw=-sheet.yaw, pitch=-90, lens=36 * tall / wide, shift=(0.5 - sum(things.SHOT) / 2, 0), size=things.VIEW), 'De sus', width)
    view, samples = scene.view_settings, scene.cycles.samples
    view.view_transform, view.look, view.exposure, scene.cycles.samples = 'Standard', 'None', -0.95, min(samples, 64)
    stage.render(path)
    view.view_transform, scene.cycles.samples = 'AgX', samples
    return stage.pixels(path)[..., :3]


# ------------------------------------------------------------------ comanda
parser = argparse.ArgumentParser(prog='guide.py')
parser.add_argument('names', help='numele imaginilor, cu virgula')
parser.add_argument('--out', required=True)
parser.add_argument('--work', default=tempfile.gettempdir())
parser.add_argument('--width', type=int, default=1800)
parser.add_argument('--samples', type=int, default=256)
parser.add_argument('--noise', type=float, default=0.006)
parser.add_argument('--border', default='', help='doar o parte din cadru, 0..1 de la stanga jos: x0,y0,x1,y1')
parser.add_argument('--tag', default='')
parser.add_argument('--set', action='append', default=[], help='view.away=0.8, look.sun=4, yaw=7 ...')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
for folder in (args.out, args.work):
    os.makedirs(folder, exist_ok=True)
for name in args.names.split(','):
    began, spec = time.time(), json.loads(json.dumps(PICTURES[name]))
    for path, value in (item.split('=', 1) for item in args.set):
        *steps, last = path.split('.')
        node = spec
        for step in steps:
            node = node.setdefault(step, {})
        node[last] = json.loads(value)
    look = {**LOOK, **spec.get('look', {})}
    scene = stage.fresh(args.samples, args.noise)
    shot = camera(spec['view'], (table if 'step' in spec else corner)(spec, look, args.work))
    if 'leaves' in spec:
        leaves(**spec['leaves'])
    settings = scene.view_settings
    settings.look, settings.exposure, settings.use_white_balance = 'AgX - Medium High Contrast', look['exposure'], True
    settings.white_balance_temperature, settings.white_balance_tint = look['balance']
    stage.frame(shot, name, args.width, args.border)
    built = time.time()
    stage.render(os.path.join(args.out, f'{name}{args.tag}.png'))
    print(f'[ghid] {name}: {scene.render.resolution_x}x{scene.render.resolution_y}, {args.samples} esantioane, scena {built - began:.1f} s, redarea {time.time() - built:.1f} s')
