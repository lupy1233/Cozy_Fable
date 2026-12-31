"""Materialele imaginilor de raspuns care lipsesc din kit: lemnul deschis si nucul cald din pozele vechi, inoxul satinat, cuartul cu pietricele."""
from kit import materials as M
from kit.core import srgb

M.WOODS['stejar-deschis'] = {**M.WOODS['stejar'], 'stops': ((0.0, '#e6d0b0'), (0.35, '#dabd97'), (0.65, '#cbaa80'), (0.88, '#b38f66'), (1.0, '#9a774f'))}
M.WOODS['nuc-cald'] = {**M.WOODS['nuc'], 'stops': ((0.0, '#ae8864'), (0.30, '#9a7452'), (0.58, '#866142'), (0.82, '#705036'), (1.0, '#5d412c'))}
M.METALS['inox-satinat'] = ('#cac9c7', 0.30)


@M.once
def quartz(name='cuart', color='#e3e0da', rough=0.34):
    """piatra compozita deschisa: fond aproape uni, pietricele rotunde rare, gri-verzui si bej, in doua marimi"""
    t = M.Tree(name)
    at = t.attribute('lemn')
    cloud = t.noise(at, scale=7, detail=4, rough=0.6)
    base = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: t.linear(cloud, 0.3, 0.7, 0.975, 1.02), 3: 1.0, 4: srgb(color)})
    shades = ((0.0, '#c9c0b2'), (0.35, '#b9b6ab'), (0.7, '#d6cbb9'), (1.0, '#a9a89f'))
    for scale, share, wide in ((300, 0.26, 0.30), (130, 0.20, 0.27), (62, 0.16, 0.20)):
        cell = t.new('ShaderNodeTexVoronoi', {'Vector': at, 'Scale': scale})
        pick = t.new('ShaderNodeSeparateColor', [cell.node.outputs['Color']])
        inside = t.math('SUBTRACT', 1.0, t.smooth(cell, wide * 0.72, wide))
        there = t.math('LESS_THAN', pick, share)
        base = t.mix(t.math('MULTIPLY', t.math('MULTIPLY', inside, there), 0.85), base, t.ramp(pick.node.outputs[1], shades))
    return t.surface(Base_Color=base, Roughness=rough, Specular_IOR_Level=0.45)
