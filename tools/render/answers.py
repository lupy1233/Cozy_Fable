# Imaginile de pe cartonasele cu raspunsuri ale formularului de cerere: un singur studio (answers/studio.py), o singura comanda.
#
#   blender -t 2 -b --factory-startup -P tools/render/answers.py -- <nume,nume | subiect | toate> --out <dosar>
#           [--width 480] [--samples 48] [--final] [--set key=0.7] [--tag -proba] [--list] [--check]
#
# Fara --final iese o proba mica in <dosar>. Cu --final iese originalul de 1536 px in <dosar> (langa el, varianta transparenta), iar imaginea de
# 768 px ajunge direct in apps/frontend/public/illustrations/options/. `--set` schimba o valoare a studioului doar pentru proba (VIEWS si LOOK din
# studio.py). --check reda piesele de control si le masoara fata de imaginile vechi: se ruleaza dupa orice schimbare in studio.py.
# Imaginile sunt descrise in answers/<subiect>.py, in PICTURES; un fisier nou se gaseste singur. Doua porniri deodata se asteapta una pe alta.
import argparse
import json
import os
import sys
import time

sys.dont_write_bytecode = True          # fara __pycache__ in depozit
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from answers import pictures, replici, studio  # noqa: E402

parser = argparse.ArgumentParser(prog='answers.py')
parser.add_argument('names', nargs='?', default='', help='numele imaginilor, cu virgula, un subiect (numele fisierului) sau `toate`')
parser.add_argument('--out', default='')
parser.add_argument('--width', type=int, default=0, help='latimea in pixeli (480 la probe, 1536 la --final)')
parser.add_argument('--samples', type=int, default=0, help='esantioane pe pixel (48 la probe, 128 la --final)')
parser.add_argument('--final', action='store_true', help='scrie si imaginea de 768 px din site')
parser.add_argument('--set', action='append', default=[], help='o valoare a studioului, doar pentru proba: key=0.7')
parser.add_argument('--tag', default='')
parser.add_argument('--list', action='store_true')
parser.add_argument('--check', action='store_true', help='masoara piesele de control fata de imaginile vechi')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])

every = pictures()
if args.list or not (args.names or args.check):
    for name, (subject, _, _) in every.items():
        print(f'[raspunsuri] {subject}: {name}')
    sys.exit(0)
wanted = []
for ask in filter(None, args.names.split(',')):
    wanted += [n for n, (subject, _, _) in every.items() if n == ask or subject == ask or (ask == 'toate' and subject != 'replici')] or [f'?{ask}']
unknown = [n[1:] for n in wanted if n.startswith('?')]
if unknown or not args.out:
    sys.exit(f'[raspunsuri] nu exista: {", ".join(unknown)}' if unknown else '[raspunsuri] lipseste --out <dosar>')
if args.final and args.set:
    sys.exit('[raspunsuri] --set e doar pentru probe: valoarea buna se scrie in studio.py sau in vederea imaginii')
change = {k: json.loads(v) for k, v in (item.split('=', 1) for item in args.set)}
width, samples = args.width or (1536 if args.final else 480), args.samples or (128 if args.final else 48)
turn = studio.alone()                   # tinut pana la sfarsit: o singura redare odata pe placa video
os.makedirs(args.out, exist_ok=True)
if args.check:
    replici.check(args.out, change)
for name in dict.fromkeys(wanted):
    subject, make, view = every[name]
    started, path = time.time(), os.path.join(args.out, f'{name}{args.tag}.png')
    studio.shoot(name, make, view, path, width, samples, 0.008 if args.final else 0.02, change)
    said = f'[raspunsuri] {name}: {width} px, {samples} esantioane, {time.time() - started:.1f} s'
    if args.final and subject != 'replici':
        said += ' -> ' + studio.publish(path, os.path.join(HERE, '../../apps/frontend/public/illustrations/options', f'{name}.png'))
    print(said)
