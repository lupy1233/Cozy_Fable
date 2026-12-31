"""Imagini de site mai usoare. Buclele si tesatura au atatea detalii, incat PNG-ul lasat de studio.publish trece de limita de 350 kB.

Acolo unde imaginea e plina de detalii, diferenta fata de randul de sus se rotunjeste la un pas mic (abaterea ramane sub 1,5 % si nu se vede nici la
o marire de trei ori); fondul, umbra si suprafetele netede raman neatinse. Fisierul ramane PNG RGB pe 8 biti. Se ruleaza dupa `--final`:

    blender -t 2 -b --factory-startup -P tools/render/answers/slim.py -- fabric-woven,fabric-boucle [dosar]
"""
import os
import struct
import sys
import zlib

import numpy as np


def busy(px, reach=3):
    """abaterea standard a luminii in jurul fiecarui pixel: 0 pe suprafetele netede"""
    def around(a):
        for axis in (0, 1):
            pad = [(reach + 1, reach) if k == axis else (0, 0) for k in (0, 1)]
            run = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis)
            ends = np.arange(2 * reach + 1, run.shape[axis])
            a = (np.take(run, ends, axis) - np.take(run, ends - 2 * reach - 1, axis)) / (2 * reach + 1)
        return a
    light = px.astype(np.float64).mean(axis=2)
    return np.sqrt(np.maximum(around(light * light) - around(light) ** 2, 0))


def rounded(px, step, low):
    """randurile PNG (filtrul Up), cu diferentele rotunjite la multipli de `step` unde e plin de detalii"""
    h, w, n = px.shape
    steps, above, rows = np.where(busy(px) > low, step, 1)[..., None], np.zeros((w, n), np.int64), []
    for y in range(h):
        now = np.clip(above + np.rint((px[y] - above) / steps[y]).astype(np.int64) * steps[y], 0, 255)
        rows.append(b'\x02' + (now - above).astype(np.uint8).tobytes())
        above = now
    return b''.join(rows), (h, w)


def slim(path, limit=345, low=4.0):
    """scrie peste `path` cea mai fidela varianta sub `limit` kB; un fisier care incape deja ramane cum e. low = de la ce abatere standard incepe `plin de detalii`"""
    from kit import stage
    before = os.path.getsize(path) / 1024
    if before <= limit:
        return f'{os.path.basename(path)} {before:.0f} kB, neatins'
    px = np.rint(stage.pixels(path)[..., :3] * 255).astype(np.int64)
    for step in range(2, 10):
        body, (h, w) = rounded(px, step, low)
        tight = []
        for how in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED):
            squeeze = zlib.compressobj(9, zlib.DEFLATED, 15, 9, how)
            tight.append(squeeze.compress(body) + squeeze.flush())
        if min(map(len, tight)) / 1024 < limit:
            break
    else:
        return f'{os.path.basename(path)} {before:.0f} kB, neatins: NU INCAPE sub {limit} kB'
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    with open(path, 'wb') as out:
        out.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', min(tight, key=len)) + chunk(b'IEND', b''))
    return f'{os.path.basename(path)} {before:.0f} -> {os.path.getsize(path) / 1024:.0f} kB (pas {step})'


if __name__ == '__main__':
    HERE = os.path.dirname(os.path.abspath(__file__))
    sys.dont_write_bytecode = True
    sys.path.insert(0, os.path.dirname(HERE))
    names, *folder = sys.argv[sys.argv.index('--') + 1:]
    for name in names.split(','):
        print('[raspunsuri]', slim(os.path.join(folder[0] if folder else os.path.join(HERE, '../../../apps/frontend/public/illustrations/options'), f'{name}.png')))
