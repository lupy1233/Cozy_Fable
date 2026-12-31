# Redari foto ale mobilei calculate de motorul nostru (JSON-ul scris de export-scene.mjs).
#
#   blender -b --factory-startup -P tools/render/render-scene.py -- <scena.json> --out <dosar>
#           [--shot desktop,telefon] [--state finished,boards,sketch] [--width 600] [--samples 48] [--border x0,y0,x1,y1]
#           [--amount 0.5] [--deep] [--save scena.blend]
#
# Starile folosesc aceeasi camera si aceeasi lumina: `finished` = mobila asezata, `boards` = placile despartite in aer,
# `sketch` = aceeasi vedere trasa cu creionul (kit/sketch.py).
# Merge pe placa video (Cycles, CUDA / OptiX); daca nu gaseste niciuna, spune asta si reda pe procesor.
# Cand se lucreaza si la altceva pe acelasi calculator: prioritate sub normal si `-t 2` in fata lui `-b` (doua fire de procesor).
import argparse
import json
import os
import sys
import time

import bpy

sys.dont_write_bytecode = True          # fara __pycache__ in depozit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import soft, stage  # noqa: E402

parser = argparse.ArgumentParser(prog='render-scene.py')
parser.add_argument('scene')
parser.add_argument('--out', required=True)
parser.add_argument('--shot', default='desktop')
parser.add_argument('--state', default='finished')
parser.add_argument('--width', type=int, default=0, help='latimea in pixeli (0 = marimea finala)')
parser.add_argument('--samples', type=int, default=48)
parser.add_argument('--noise', type=float, default=0.02, help='pragul de zgomot al esantionarii adaptive')
parser.add_argument('--border', default='', help='doar o parte din cadru, 0..1 de la stanga jos: x0,y0,x1,y1')
parser.add_argument('--amount', type=float, default=1.0, help='cat de desfacuta e mobila in starea `boards`')
parser.add_argument('--deep', action='store_true', help='PNG pe 16 biti')
parser.add_argument('--raw', action='store_true', help='scrie si valorile liniare (.exr): expunerea se poate schimba fara alta redare')
parser.add_argument('--tag', default='')
parser.add_argument('--set', action='append', default=[], help='schimba o valoare din JSON pentru probe: set.light.sun.strength=4')
parser.add_argument('--save', default='', help='scrie si fisierul .blend')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
data = json.load(open(args.scene, encoding='utf8'))
for change in args.set:
    path, value = change.split('=', 1)
    *steps, last = path.split('.')
    node = data
    for step in steps:
        node = node[int(step)] if isinstance(node, list) else node.setdefault(step, {})
    node[int(last) if isinstance(node, list) else last] = json.loads(value)

soft.CACHE['dir'] = os.path.join(os.path.dirname(os.path.abspath(args.scene)), 'panza')
began = time.time()
scene = stage.fresh(args.samples, args.noise)
built = stage.build(data)
print(f'[redari] scena construita in {time.time() - began:.1f} s: {built.summary}')
os.makedirs(args.out, exist_ok=True)
for shot in args.shot.split(','):
    stage.frame(data['shots'][shot], shot, args.width, args.border)
    for state in args.state.split(','):
        worst = built.pose(shot, state, args.amount)
        path = os.path.join(args.out, f'{shot}-{state}{args.tag}.png')
        started = time.time()
        if state == 'sketch':
            stage.draw(path, data, shot, args.deep)
        else:
            stage.render(path, args.deep, data['set'].get('studio'), data['set'].get('edges'), args.raw)
        print(f'[redari] {shot} {state}: {scene.render.resolution_x}x{scene.render.resolution_y}, {args.samples} esantioane, {time.time() - started:.1f} s, placi fata de motor {worst:.3f} mm -> {os.path.basename(path)}')
if args.save:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.save), compress=True)
