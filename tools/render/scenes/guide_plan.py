"""Planul din ghidul „Cum iti schitezi spatiul”, desenat cu creionul pe hartie cu patratele.

Cotele sunt cele ale paginii (sketch-guide/_components/room-plan.tsx, viewBox 540 x 440, y in jos). Din ele iese un SVG cu linii trase de
mana, iar SVG-ul se asterne ca grafit: aceeasi foaie ajunge pe masa si pe ecranul telefonului."""
import math
import re
from xml.etree import ElementTree

import numpy as np

from kit import sketch
from kit.core import smooth_curve, span

# ------------------------------------------------------------------ cotele paginii
WALLS = (84, 84, 484, 404)                       # stanga, sus, dreapta, jos
RULER, TICK = 48, 8                              # cotele camerei: la ce distanta de marginea desenului, jumatate din liniuta de capat
WINDOW = (216, 78, 352, 90)
DOOR = (120, 198)                                # golul din peretele de jos; foaia usii sta la primul capat
SOCKET, CROSS = (484, 378), 16                   # mijlocul X-ului si jumatate din latimea lui
FURNITURE = ((143, 86), (482, 86), (482, 347), (416, 347), (416, 152), (143, 152))
NUMBERS = {'340': (284, 17, 0), '280': (17, 244, -90)}
INNER = {'290': (280, 119, 0), '230': (449, 236, -90)}
STAGES = ('sizes', 'marks', 'full')              # fiecare pas adauga ceva peste cel dinainte

# ------------------------------------------------------------------ foaia
SHEET = (-56, -36, 640, 520)                     # stanga, sus, latime, inaltime, in unitatile planului
SQUARE, FIRST = 20, 4                            # patratelul; peretii cad pe liniile foii
UNIT = 0.0005                                    # o unitate a planului pe hartie, in metri: foaia are 32 x 26 cm, patratelul 1 cm

LEAD = 2.1                                       # urma unei singure treceri cu creionul
INKS = {'#2a2522': 0, '#74411f': 1}              # grafit, creion nuc: culoarea din SVG -> stratul
GRAPHITE, WALNUT = INKS


class Hand:
    """aduna liniile trase de mana; o linie groasa inseamna mai multe treceri una langa alta"""

    def __init__(self, weight=1.0):
        self.weight, self.paths = weight, []

    def line(self, points, width, key, ink=GRAPHITE, over=0.0, press=0.85, calm=1.0):
        """linie prin punctele date; over = cat trece de capete, press = apasarea, calm = 0 pentru semne scurte, fara leganare"""
        p = np.asarray(points, dtype=np.float64)
        width *= self.weight
        passes = max(1, round(width / LEAD * 2.1 - 0.6))
        for k in range(passes):
            q = f'{key}/{k}'
            aside = (width - LEAD) / 2 * (2 * k / (passes - 1) - 1) if passes > 1 else 0.0
            self.paths.append((self.trace(p, q, aside + span(q, 1, -0.22, 0.22), over * span(q, 2, 0.3, 1.0), over * span(q, 3, 0.3, 1.0), calm), LEAD * span(q, 4, 0.86, 1.12), press * span(q, 5, 0.86, 1.1), ink))

    @staticmethod
    def trace(p, key, aside, before, after, calm):
        """o singura trecere: palma deviaza lin, degetele tremura putin"""
        ends = [(p[0] - p[1]) / np.linalg.norm(p[0] - p[1]), (p[-1] - p[-2]) / np.linalg.norm(p[-1] - p[-2])]
        p = np.concatenate([[p[0] + ends[0] * before], p, [p[-1] + ends[1] * after]]) if before or after else p
        run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        n = max(8, int(run[-1] / 2.5))
        s = np.linspace(0, run[-1], n)
        x, y = np.interp(s, run, p[:, 0]), np.interp(s, run, p[:, 1])
        dx, dy = np.gradient(x), np.gradient(y)
        size = np.maximum(np.hypot(dx, dy), 1e-9)
        step = run[-1] / n
        sway = calm * min(1.1, run[-1] * 0.0035) * sketch.ripple(n, step, max(60, run[-1] / 2.2), key + 'a')
        shake = 0.24 * sketch.ripple(n, step, 11, key + 'b')
        off = aside + sway + shake
        return np.stack([x - dy / size * off, y + dx / size * off], axis=1)

    def number(self, text, place, height, width, ink=GRAPHITE):
        """un numar centrat, in scrisul schitelor de pe site"""
        cx, cy, angle = place
        a = math.radians(angle)
        right, up = np.array([math.cos(a), math.sin(a)]), np.array([math.sin(a), -math.cos(a)])
        for i, digit in enumerate(text):
            for j, part in enumerate(sketch.DIGITS[digit]):
                p = smooth_curve(part, 9)
                x, y = (i - len(text) / 2) * 0.80 + 0.10 + p[:, 0] + p[:, 1] * 0.10, p[:, 1] - 0.5
                self.line(np.array([cx, cy]) + height * (x[:, None] * right + y[:, None] * up), width, f'{text}/{i}/{j}', ink, calm=0.0, press=0.95)

    def svg(self):
        x, y, w, h = SHEET
        rows = [f'<path d="M{"L".join(f"{a:.2f} {b:.2f}" for a, b in p)}" stroke="{ink}" stroke-width="{width:.2f}" stroke-opacity="{press:.2f}"/>' for p, width, press, ink in self.paths]
        return '\n'.join([f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" fill="none" stroke-linecap="round" stroke-linejoin="round">', *rows, '</svg>'])


def draw(stage, weight=1.0):
    """desenul de la un pas al ghidului, ca SVG; weight = liniile mai groase (ecranul telefonului e mic)"""
    hand, marks, full = Hand(weight), stage != 'sizes', stage == 'full'
    x0, y0, x1, y1 = WALLS
    # masurile camerei, din colt in colt
    hand.line([(x0, RULER), (x1, RULER)], 3.0, 'cota sus', press=0.75)
    hand.line([(RULER, y1), (RULER, y0)], 3.0, 'cota stanga', press=0.75)
    for i, at in enumerate((x0, x1)):
        hand.line([(at, RULER - TICK), (at, RULER + TICK)], 3.2, f'capat sus {i}', over=1.2, calm=0.0)
    for i, at in enumerate((y0, y1)):
        hand.line([(RULER - TICK, at), (RULER + TICK, at)], 3.2, f'capat stanga {i}', over=1.2, calm=0.0)
    for text, place in NUMBERS.items():
        hand.number(text, place, 37, 4.7)
    if full:
        shade(hand)
        for i, line in enumerate(((FURNITURE[0], FURNITURE[5]), (FURNITURE[5], FURNITURE[4]), (FURNITURE[4], FURNITURE[3]), (FURNITURE[3], FURNITURE[2]))):
            hand.line(line, 4.0, f'mobila {i}', WALNUT, over=2.0)          # celelalte doua laturi stau lipite de pereti
        for text, place in INNER.items():
            hand.number(text, place, 35, 4.7, WALNUT)
    # peretii; de la pasul al treilea, cel de sus lasa loc ferestrei si cel de jos usii
    top = [(x0, WINDOW[0]), (WINDOW[2], x1)] if marks else [(x0, x1)]
    low = [(x0, DOOR[0]), (DOOR[1], x1)] if marks else [(x0, x1)]
    for name, y, runs in (('sus', y0, top), ('jos', y1, low)):
        for a, b in runs:
            hand.line([(a, y), (b, y)], 6.0, f'perete {name} {a}', over=5.0 if len(runs) == 1 else 0.6)
    for name, x in (('stanga', x0), ('dreapta', x1)):
        hand.line([(x, y0), (x, y1)], 6.0, f'perete {name}', over=5.0)
    if marks:
        a, b, c, d = WINDOW                       # fereastra: linie dubla in perete
        for i, line in enumerate(([(a, b), (c, b)], [(a, d), (c, d)], [(a, b), (a, d)], [(c, b), (c, d)])):
            hand.line(line, 4.0, f'fereastra {i}', over=1.2, calm=0.4)
        hinge, free = DOOR
        reach = free - hinge
        hand.line([(hinge, y1), (hinge, y1 - reach)], 4.6, 'usa')
        for i in range(7):                        # arcul, din liniute
            angles = np.radians(np.linspace(-90 + i * 13.2, -90 + i * 13.2 + 7.8, 6))
            hand.line(np.stack([hinge + reach * np.cos(angles), y1 + reach * np.sin(angles)], axis=1), 3.4, f'arc {i}', over=0.8, calm=0.0)
        (sx, sy), r = SOCKET, CROSS
        hand.line([(sx - r, sy - r), (sx + r, sy + r)], 6.2, 'priza 1', over=3.4, calm=0.0, press=1.0)
        hand.line([(sx - r, sy + r), (sx + r, sy - r)], 6.2, 'priza 2', over=3.4, calm=0.0, press=1.0)          # se termina sus in dreapta, unde sta creionul
    return hand.svg()


def shade(hand):
    """hasura mobilei: linii usoare la 45 de grade, taiate pe conturul L-ului; ocoleste numerele"""
    xs, ys = [p[0] for p in FURNITURE], [p[1] for p in FURNITURE]
    inner_x, inner_y = FURNITURE[4]
    clear = [(cx - 44, cy - 21, cx + 44, cy + 21) if not angle else (cx - 21, cy - 44, cx + 21, cy + 44) for cx, cy, angle in INNER.values()]

    def inside(x, y):
        solid = min(xs) + 2 < x < max(xs) - 2 and min(ys) + 2 < y < max(ys) - 2 and (y < inner_y - 2 or x > inner_x + 2)
        return solid and not any(a < x < c and b < y < d for a, b, c, d in clear)
    at, k = min(xs) + min(ys), 0
    while at < max(xs) + max(ys):                 # x + y = at: de jos-stanga spre sus-dreapta
        key = f'hasura/{k}'
        k, at = k + 1, at + 7.6 * span(key, 1, 0.8, 1.2)
        run = [(x, at - x) for x in np.arange(min(xs), max(xs), 1.0)]
        good = [inside(*p) for p in run]
        for first, last in sketch.runs(np.array(good), 5, 0):
            hand.line([run[first], run[last]], 1.6, f'{key}/{first}', WALNUT, press=0.36 * span(key, 2, 0.8, 1.15), calm=0.3)


# ------------------------------------------------------------------ grafitul pe hartie
def deposit(svg, scale):
    """liniile din SVG ca straturi de grafit (inaltime, latime), cate unul de creion; scale = pixeli pe unitate"""
    root = ElementTree.fromstring(svg)
    x0, y0, w, h = (float(v) for v in root.get('viewBox').split())
    layers = [np.zeros((round(h * scale), round(w * scale)), dtype=np.float32) for _ in INKS]
    for index, path in enumerate(root):
        p = (np.array(re.findall(r'-?[\d.]+', path.get('d')), dtype=np.float64).reshape(-1, 2) - (x0, y0)) * scale
        r, press, layer = float(path.get('stroke-width')) * scale / 2, float(path.get('stroke-opacity')), layers[INKS[path.get('stroke')]]
        run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        n = max(4, int(run[-1] / 0.7))
        s = np.linspace(0, run[-1], n)
        x, y = np.interp(s, run, p[:, 0]), np.interp(s, run, p[:, 1])
        key, t, step = f'trecere/{index}', s / run[-1], run[-1] / n
        force = press * (1 + 0.20 * sketch.ripple(n, step, 70 * scale, key + 'a') + 0.12 * sketch.ripple(n, step, 9 * scale, key + 'b'))
        force *= (0.80 + 0.20 * np.minimum(1, t / 0.10)) * (0.66 + 0.34 * np.minimum(1, (1 - t) / 0.16))          # apasa la inceput, se ridica la sfarsit
        reach = int(math.ceil(r + 1.5))
        low, high = np.floor([y.min(), x.min()]).astype(int) - reach - 1, np.floor([y.max(), x.max()]).astype(int) + reach + 2
        box, ix, iy = np.zeros(high - low, dtype=np.float32), np.floor(x).astype(int), np.floor(y).astype(int)
        for dy in range(-reach, reach + 1):
            for dx in range(-reach, reach + 1):
                d = np.hypot(ix + dx + 0.5 - x, iy + dy + 0.5 - y)
                np.maximum.at(box, (iy + dy - low[0], ix + dx - low[1]), force * np.clip((r + 0.9 - d) / (0.45 * r + 0.9), 0, 1))
        a, b = np.maximum(low, 0), np.minimum(high, layer.shape)
        layer[a[0]:b[0], a[1]:b[1]] += box[a[0] - low[0]:b[0] - low[0], a[1] - low[1]:b[1] - low[1]]
    return layers


def paper(svg, width=3200, ground='#fbf3e4', lines='#c9b48e'):
    """foaia intreaga, ca imagine sRGB: hartie calda, patratele tiparite, grafit prins in relieful hartiei"""
    x0, y0, w, h = SHEET
    scale = width / w
    graphite, walnut = deposit(svg, scale)
    H, W = graphite.shape
    grain = np.tile(sketch.paper_grain(1024, 1024, scale / 3.2).astype(np.float32), (H // 1024 + 1, W // 1024 + 1))[:H, :W]        # o bucata repetata: ajunge, si tine memoria mica
    # ce variaza lin se calculeaza de 8 ori mai mic
    small = (H // 8 + 1, W // 8 + 1)
    wide = lambda field: np.repeat(np.repeat(field.astype(np.float32), 8, axis=0), 8, axis=1)[:H, :W]  # noqa: E731
    tone = 1 + (grain - 0.5) * 0.012 + wide(sketch.soft_noise(*small, 60 * scale / 8, 'foaie') - 0.5) * 0.010
    # patratelele: linii subtiri, tiparite putin inegal
    half, edge = 0.40 * scale, 0.35 * scale
    away = lambda n, first: np.abs(((np.arange(n) + 0.5) / scale - first + SQUARE / 2) % SQUARE - SQUARE / 2) * scale  # noqa: E731
    print_ = np.maximum(np.clip((half + edge - away(W, FIRST - x0)) / edge, 0, 1)[None], np.clip((half + edge - away(H, FIRST - y0)) / edge, 0, 1)[:, None]).astype(np.float32)
    print_ *= 0.58 + 0.30 * wide(sketch.soft_noise(*small, 9 * scale / 8, 'tipar'))
    # creionul: formula schitelor de pe site (kit/sketch.py), cu mina mai moale: foaia se vede de aproape
    bite, covers = np.clip(0.34 + 1.30 * grain, 0, 2) ** 1.10, []
    for layer, ink, k in ((walnut, WALNUT, 2.0), (graphite, GRAPHITE, 2.6)):
        dust = sketch.blur(np.pad(layer, ((0, small[0] * 8 - H), (0, small[1] * 8 - W))).reshape(small[0], 8, small[1], 8).mean(axis=(1, 3)), 2.0 * scale / 8)
        covers.append((sketch.srgb_floats(ink), np.clip((1 - np.exp(-k * layer * bite)) * 0.95 + wide(dust) * 0.07, 0, 0.96)))
    out = np.empty((H, W, 3), dtype=np.float32)
    for c in range(3):
        value = sketch.srgb_floats(ground)[c] * tone
        value += (sketch.srgb_floats(lines)[c] - value) * print_
        for ink, cover in covers:
            value += (ink[c] - value) * cover
        out[..., c] = value
    return np.clip(out, 0, 1, out=out)
