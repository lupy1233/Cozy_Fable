"""Corpuri mici, deschise sau inchise, vazute ca la sistemele de deschidere (maner, gola, push), si capatul scurt de corp de sub un blat."""
from kit import materials as M
from kit.core import box

from . import looks  # noqa: F401  (stejarul deschis)
from .shapes import target


def open_cabinet(width=0.62, height=0.72, depth=0.255, thick=0.029):
    """corpul mic fara usi sau sertare: laterale, fund, spate si doua polite"""
    skin = M.lacquer('corp', '#f5f2ee', 0.5)
    x, z = width / 2, depth / 2

    def board(name, low, high, radius=0.0035):
        return box(name, low, high, target(), skin, radius, 5)
    board('Lateral', (-x, 0, -z), (-x + thick, height, z))
    board('Lateral', (x - thick, 0, -z), (x, height, z))
    board('Capac', (-x + thick, height - thick, -z), (x - thick, height, z))
    board('Fund', (-x + thick, 0, -z), (x - thick, thick, z))
    board('Spate', (-x + thick, thick, -z), (x - thick, height - thick, -z + 0.012), 0.001)
    inside = height - 2 * thick
    for i in (1, 2):
        y = thick + inside * i / 3
        board('Polita', (-x + thick, y - thick * 0.42, -z + 0.012), (x - thick, y + thick * 0.42, z - 0.012))


def short_end(wide, back, front, high, closed=True, wood='stejar-deschis'):
    """capatul scurt de corp de sub un blat, din stejar deschis: laterale si spate; `closed` = cu un front, altfel lateralele se opresc la planul de taiere.
    wide, back, front = marginile blatului, high = pana unde ajunge corpul"""
    side, oak, back = wide / 2 - 0.012, M.wood(wood), back + 0.012
    if closed:
        front -= 0.034
        box('Front', (-side, 0.003, front + 0.002), (side, high - 0.007, front + 0.021), target(), oak, 0.0015, grain='x')
    box('Lateral', (-side, 0, back), (0.020 - side, high, front), target(), oak, 0.0012, grain='y')
    box('Lateral', (side - 0.020, 0, back), (side, high, front), target(), oak, 0.0012, grain='y')
    box('Spate', (0.020 - side, 0, back), (side - 0.020, high, back + 0.012), target(), oak, 0.0008, grain='y')


PICTURES = {'cabinet-no-fronts': (open_cabinet, dict(view='corp', key_at=(-66, 42), key=0.72, sky=0.37))}
