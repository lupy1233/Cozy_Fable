"""Lemne in plus, masurate pe imaginile vechi: `stejar-blat` = suprafetele mari (countertop-pal.png, kitchen-layout-straight.png), mai stins decat
`stejar-deschis`; `stejar-masiv` = blatul din lemn plin, mai cald, spre lemn-masiv.png, ca sa nu semene cu decorul de PAL."""
from kit import materials as M

M.WOODS['stejar-blat'] = {**M.WOODS['stejar'], 'stops': ((0.0, '#e0ceb5'), (0.35, '#d4bb9d'), (0.65, '#c5a887'), (0.88, '#af8f6d'), (1.0, '#987856'))}
M.WOODS['stejar-masiv'] = {**M.WOODS['stejar'], 'stops': ((0.0, '#eed1a8'), (0.35, '#e2bc8d'), (0.65, '#d2a574'), (0.88, '#ba8859'), (1.0, '#9e6d43'))}
