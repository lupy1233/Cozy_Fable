"""Materiale procedurale: lemn (taietura printr-un bustean), lac mat, piatra, tencuiala, metale, textile, ceramica, sticla."""
import bpy

from .core import srgb


class Tree:
    """scurtaturi pentru nodurile unui material; valorile pot fi numere, tupluri sau iesiri de noduri"""

    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.nodes, self.links = self.material.node_tree.nodes, self.material.node_tree.links
        self.bsdf = self.nodes['Principled BSDF']
        self.output = next(n for n in self.nodes if n.type == 'OUTPUT_MATERIAL')

    def put(self, socket, value):
        if isinstance(value, bpy.types.NodeSocket):
            self.links.new(value, socket)
        elif isinstance(value, (int, float)):
            if hasattr(socket.default_value, '__len__'):
                socket.default_value = [value] * len(socket.default_value)
            else:
                socket.default_value = value
        else:
            value = list(value)
            need = len(socket.default_value)
            socket.default_value = (value + [1.0])[:need] if len(value) < need else value[:need]

    def new(self, kind, inputs=(), out=0, **props):
        node = self.nodes.new(kind)
        for key, value in props.items():
            setattr(node, key, value)
        for key, value in (inputs.items() if isinstance(inputs, dict) else enumerate(inputs)):
            if value is not None:
                self.put(node.inputs[key], value)
        return node.outputs[out]

    def math(self, operation, *values, clamp=False):
        return self.new('ShaderNodeMath', values, operation=operation, use_clamp=clamp)

    def vector(self, operation, *values):
        out = 1 if operation in ('LENGTH', 'DISTANCE', 'DOT_PRODUCT') else 0
        if operation == 'SCALE':
            return self.new('ShaderNodeVectorMath', {0: values[0], 3: values[1]}, operation=operation)
        return self.new('ShaderNodeVectorMath', values, out=out, operation=operation)

    def noise(self, vector, scale=1.0, detail=2.0, rough=0.5, distortion=0.0, color=False):
        return self.new('ShaderNodeTexNoise', {'Vector': vector, 'Scale': scale, 'Detail': detail, 'Roughness': rough, 'Distortion': distortion}, out=1 if color else 0)

    def noise1(self, w, detail=0.0):
        return self.new('ShaderNodeTexNoise', {'W': w, 'Scale': 1.0, 'Detail': detail}, noise_dimensions='1D')

    def white1(self, w):
        return self.new('ShaderNodeTexWhiteNoise', {'W': w}, noise_dimensions='1D')

    def smooth(self, value, low, high, to_low=0.0, to_high=1.0):
        return self.new('ShaderNodeMapRange', {0: value, 1: low, 2: high, 3: to_low, 4: to_high}, interpolation_type='SMOOTHSTEP')

    def linear(self, value, low, high, to_low=0.0, to_high=1.0):
        return self.new('ShaderNodeMapRange', {0: value, 1: low, 2: high, 3: to_low, 4: to_high})

    def mix(self, factor, a, b, blend='MIX'):
        node = self.nodes.new('ShaderNodeMix')
        node.data_type, node.blend_type = 'RGBA', blend
        self.put(node.inputs[0], factor)
        self.put(node.inputs[6], a)
        self.put(node.inputs[7], b)
        return node.outputs[2]

    def ramp(self, factor, stops):
        node = self.nodes.new('ShaderNodeValToRGB')
        self.put(node.inputs[0], factor)
        ramp = node.color_ramp
        while len(ramp.elements) < len(stops):
            ramp.elements.new(0.5)
        for element, (at, color) in zip(ramp.elements, stops):
            element.position, element.color = at, srgb(color)
        return node.outputs[0]

    def attribute(self, name, out=1):
        return self.new('ShaderNodeAttribute', attribute_name=name, out=out)

    def object_coords(self):
        return self.new('ShaderNodeTexCoord', out=3)

    def position(self):
        return self.new('ShaderNodeNewGeometry')

    def scaled(self, vector, *scale):
        return self.vector('MULTIPLY', vector, scale)

    def bump(self, height, distance, strength=1.0, normal=None):
        return self.new('ShaderNodeBump', {0: strength, 1: distance, 3: height, 4: normal})

    def surface(self, **inputs):
        for key, value in inputs.items():
            self.put(self.bsdf.inputs[key.replace('_', ' ')], value)
        return self.material


_memo = {}


def once(make):
    def cached(*args, **kwargs):
        key = (make.__name__, args, tuple(sorted(kwargs.items())))
        if key not in _memo:
            _memo[key] = make(*args, **kwargs)
        return _memo[key]
    return cached


def forget():
    _memo.clear()


# ------------------------------------------------------------------ lemn
WOODS = {
    # ring = latimea medie a inelului (m); lines / bands / fibre = cat inchid inelul, dunga lata si fibra; stops: de la lemnul deschis la dunga inchisa
    'nuc': dict(ring=0.0092, wander=6.0, taper=0.040, sway=0.046, lines=0.27, bands=0.36, fibre=0.22, rough=(0.42, 0.56), spec=0.40, vary=0.05,
                stops=((0.0, '#835f43'), (0.30, '#6e4c34'), (0.58, '#5a3b27'), (0.82, '#482e1e'), (1.0, '#382417'))),
    'stejar': dict(ring=0.0050, wander=4.5, taper=0.013, sway=0.024, lines=0.32, bands=0.22, fibre=0.30, pores=0.20, rough=(0.46, 0.60), spec=0.38, vary=0.05,
                   stops=((0.0, '#ddc49b'), (0.35, '#ceaf82'), (0.65, '#bd996b'), (0.88, '#a67f53'), (1.0, '#8d6740'))),
    'stejar-inchis': dict(ring=0.0055, wander=4.5, taper=0.013, sway=0.024, lines=0.34, bands=0.26, fibre=0.30, pores=0.16, rough=(0.46, 0.60), spec=0.36, vary=0.05,
                          stops=((0.0, '#6a5543'), (0.35, '#564434'), (0.65, '#453529'), (0.88, '#36291f'), (1.0, '#2a2018'))),
    'podea': dict(ring=0.0058, wander=4.5, taper=0.014, sway=0.024, lines=0.34, bands=0.36, fibre=0.24, rough=(0.42, 0.58), spec=0.42, vary=0.13,
                  stops=((0.0, '#d2b893'), (0.35, '#c2a67f'), (0.65, '#b0926b'), (0.88, '#997a54'), (1.0, '#826342'))),
}


def lamella(t, wide=0.042, long=0.72):
    """blat din lamele incleiate: locul punctului intr-o lamela taiata din alt loc al trunchiului (lungul sirului = x), doua numere ale ei si rosturile"""
    x = t.new('ShaderNodeSeparateXYZ', [t.attribute('lemn')])
    y, z = x.node.outputs[1], x.node.outputs[2]
    across = t.math('DIVIDE', z, wide)
    row = t.math('FLOOR', across)
    along = t.math('ADD', t.math('DIVIDE', x, long), t.math('MULTIPLY', t.white1(t.math('ADD', row, 0.37)), 7.3))
    cell = t.math('ADD', t.math('MULTIPLY', row, 57.0), t.math('FLOOR', along))
    a, b, c = (t.white1(t.math('ADD', cell, shift)) for shift in (0.13, 0.41, 0.77))
    middle = t.math('MULTIPLY', t.math('SUBTRACT', t.math('FRACT', across), 0.5), wide)
    place = t.new('ShaderNodeCombineXYZ', [t.math('ADD', x, t.math('MULTIPLY', a, 40.0)), t.math('ADD', middle, t.math('MULTIPLY', t.math('SUBTRACT', b, 0.5), 0.09)), t.math('ADD', t.math('SUBTRACT', y, 0.875), t.math('MULTIPLY', c, 0.07))])
    edge = lambda q, size: t.smooth(t.math('MULTIPLY', t.math('SUBTRACT', 0.5, t.math('ABSOLUTE', t.math('SUBTRACT', t.math('FRACT', q), 0.5))), size), 0.0002, 0.0007, 1.0, 0.0)
    return place, a, b, t.math('MAXIMUM', edge(across, wide), edge(along, long))


@once
def wood(kind, source='lemn'):
    """source: 'lemn' = coordonatele scrise pe piesa, 'lamele' = blat incleiat din lamele, altceva = coordonatele obiectului"""
    o, joint = WOODS[kind], None
    t = Tree(f'Lemn {kind}')
    if source == 'lamele':
        at, first, second, joint = lamella(t)
    else:
        at = t.attribute(source) if source == 'lemn' else t.object_coords()
    # trunchiul nu e drept: axul lui se leagana incet, iar firul are si unde mici
    slow = t.vector('SUBTRACT', t.noise(t.scaled(at, 0.75, 1.7, 1.7), detail=2, color=True), (0.5, 0.5, 0.5))
    wavy = t.vector('SUBTRACT', t.noise(t.scaled(at, 3.1, 17, 17), detail=2, color=True), (0.5, 0.5, 0.5))
    p = t.vector('ADD', at, t.vector('ADD', t.scaled(slow, 0, o['sway'] * 2, o['sway'] * 2), t.scaled(wavy, 0, 0.0045, 0.0045)))
    x = t.new('ShaderNodeSeparateXYZ', [p])
    radius = t.math('ADD', t.vector('LENGTH', t.scaled(p, 0, 1, 1)), t.math('MULTIPLY', x, o['taper']))
    q = t.math('DIVIDE', radius, o['ring'])
    q = t.math('ADD', q, t.math('MULTIPLY', t.noise1(t.math('MULTIPLY', q, 0.31), detail=1), o['wander']))
    ring, within = t.math('FLOOR', q), t.math('FRACT', q)
    late = t.math('MULTIPLY', t.smooth(within, 0.30, 0.90), t.math('SUBTRACT', 1.0, t.smooth(within, 0.93, 1.0)))
    late = t.math('MULTIPLY', late, t.math('POWER', t.white1(ring), 1.6))
    # dungi late (3-5 cm) si fibra fina, intinse pe lungime
    bands = t.smooth(t.noise(t.scaled(at, 0.42, 24, 24), detail=3, rough=0.55), 0.28, 0.74)
    fibre = t.smooth(t.noise(t.scaled(at, 5.0, 330, 330), detail=2, rough=0.6), 0.25, 0.75)
    tone = t.math('ADD', t.math('MULTIPLY', late, o['lines']), t.math('ADD', t.math('MULTIPLY', bands, o['bands']), t.math('MULTIPLY', fibre, o['fibre'])))
    if 'pores' in o:                    # porii: liniute subtiri si inchise, de 1-2 cm, pe directia fibrei; `pore` = desimea lor (cadrele apropiate cer una mai fina)
        tone = t.math('ADD', tone, t.math('MULTIPLY', t.smooth(t.noise(t.scaled(at, *o.get('pore', (34, 760, 760))), detail=1), 0.56, 0.70), o['pores']))
    if joint is not None:
        tone = t.math('ADD', tone, t.math('MULTIPLY', joint, 0.35))
    color = t.ramp(tone, o['stops'])
    # nuanta fiecarei placi (culoarea obiectului), a fiecarei scanduri (atributul `ton`) sau a fiecarei lamele
    dark, light = 1 - o['vary'], 1 + o['vary']
    if joint is not None:
        a, b, dark, light = first, second, 0.80, 1.02        # blatul uns cu ulei: putin mai inchis decat rafturile, lamelele se deosebesc usor
    elif kind == 'podea':
        a, b = t.attribute('ton', out=2), t.white1(t.math('MULTIPLY', t.attribute('ton', out=2), 913.7))
    else:
        rgb = t.new('ShaderNodeSeparateColor', [t.new('ShaderNodeObjectInfo', out=1)])
        a, b = rgb, rgb.node.outputs[1]
    color = t.new('ShaderNodeHueSaturation', {0: t.linear(b, 0, 1, 0.4985, 0.5015), 1: t.linear(b, 0, 1, 0.95, 1.05), 2: t.linear(a, 0, 1, dark, light), 3: 1.0, 4: color})
    rough = t.linear(fibre, 0, 1, *o['rough'])
    grain = t.math('SUBTRACT', t.math('MULTIPLY', fibre, 0.6), t.math('MULTIPLY', late, 0.4))
    return t.surface(Base_Color=color, Roughness=rough, Specular_IOR_Level=o['spec'], Normal=t.bump(grain, 0.00012, 0.55))


@once
def raw_edge(kind='pal'):
    """muchia necantuita: aschii de PAL, sau HDF brun"""
    t = Tree(f'Muchie {kind}')
    at = t.object_coords()
    if kind == 'hdf':
        return t.surface(Base_Color=srgb('#8d6c4a'), Roughness=0.9)
    cells = t.new('ShaderNodeTexVoronoi', {'Vector': t.scaled(at, 260, 420, 700), 'Scale': 1.0}, out=1)
    pick = t.new('ShaderNodeSeparateColor', [cells])
    color = t.ramp(pick, ((0.0, '#dcc6a2'), (0.45, '#cdb189'), (0.8, '#b3926a'), (1.0, '#8d6d4a')))
    return t.surface(Base_Color=color, Roughness=0.95, Normal=t.bump(pick, 0.0002, 0.6))


# ------------------------------------------------------------------ lac, HDF, piatra, pereti
@once
def lacquer(name='ivoriu', color='#ece4d6', rough=0.46):
    t = Tree(f'Lac {name}')
    at = t.attribute('lemn')
    info = t.new('ShaderNodeSeparateColor', [t.new('ShaderNodeObjectInfo', out=1)])
    tint = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: t.linear(info, 0, 1, 0.985, 1.015), 3: 1.0, 4: srgb(color)})
    skin = t.noise(at, scale=420, detail=1)
    broad = t.noise(at, scale=5, detail=1)
    return t.surface(Base_Color=tint, Roughness=t.linear(broad, 0.3, 0.7, rough - 0.03, rough + 0.03), Specular_IOR_Level=0.45, Normal=t.bump(skin, 0.00003, 0.35))


@once
def paint(name, color, rough=0.6, spec=0.4):
    return Tree(name).surface(Base_Color=srgb(color), Roughness=rough, Specular_IOR_Level=spec)


@once
def stone(name='blat', rough=0.32, veins=1.0, source='lemn'):
    """piatra calda, crem: nori blanzi si vine lungi, in diagonala, care apar si se pierd"""
    t = Tree(f'Piatra {name}')
    at = t.attribute('lemn') if source == 'lemn' else t.object_coords()
    clouds = t.noise(t.vector('MULTIPLY', at, (1.0, 1.7, 1.3)), scale=2.3, detail=5, rough=0.6, distortion=0.4)
    base = t.ramp(clouds, ((0.25, '#ddd2c0'), (0.5, '#e8dfd0'), (0.75, '#f0e9dd')))

    def family(direction, per_metre, thin, wide, seed, low, high):
        """linii aproape paralele, serpuite de un camp larg si de unul marunt; fiecare are grosimea ei"""
        place = t.vector('ADD', at, (seed, seed * 0.7, seed * 1.3))
        sway = t.math('MULTIPLY', t.math('SUBTRACT', t.noise(place, scale=0.85, detail=2, rough=0.5), 0.5), 1.15)
        shake = t.math('MULTIPLY', t.math('SUBTRACT', t.noise(place, scale=4.6, detail=4, rough=0.6), 0.5), 0.15)
        q = t.math('MULTIPLY', t.math('ADD', t.vector('DOT_PRODUCT', at, direction), t.math('ADD', sway, shake)), per_metre)
        off = t.math('ABSOLUTE', t.math('SUBTRACT', t.math('FRACT', q), 0.5))
        pick = t.white1(t.math('ADD', t.math('FLOOR', q), seed))
        width = t.linear(pick, 0, 1, thin, wide)
        fade = t.math('MULTIPLY', t.smooth(t.noise(place, scale=1.25, detail=3), low, high), t.linear(pick, 0, 1, 0.45, 1.0))
        line = t.math('MULTIPLY', t.math('SUBTRACT', 1.0, t.smooth(t.math('DIVIDE', off, width), 0.25, 1.0)), fade)
        halo = t.math('MULTIPLY', t.math('SUBTRACT', 1.0, t.smooth(t.math('DIVIDE', off, t.math('MULTIPLY', width, 14.0)), 0.0, 1.0)), fade)
        return line, halo
    line, halo = family((0.52, 0.80, 0.30), 2.1, 0.007, 0.020, 3.1, 0.40, 0.62)
    fine, _ = family((-0.30, 0.90, 0.32), 3.4, 0.004, 0.008, 11.7, 0.50, 0.70)
    color = t.mix(t.math('MULTIPLY', halo, 0.30 * veins), base, srgb('#cdb795'))
    color = t.mix(t.math('MULTIPLY', line, 0.62 * veins), color, srgb('#a98f6b'))
    color = t.mix(t.math('MULTIPLY', fine, 0.40 * veins), color, srgb('#b39a78'))
    specks = t.smooth(t.noise(at, scale=900, detail=0), 0.62, 0.74)
    color = t.mix(t.math('MULTIPLY', specks, 0.10), color, srgb('#b9a88f'))
    return t.surface(Base_Color=color, Roughness=t.linear(clouds, 0.3, 0.7, rough - 0.04, rough + 0.06), Specular_IOR_Level=0.5)


@once
def plaster(name='perete', color='#efe6d7', rough=0.92):
    """tencuiala de var: nuante foarte apropiate si urme fine de mistrie"""
    t = Tree(f'Tencuiala {name}')
    at = t.position()
    broad = t.noise(at, scale=0.9, detail=4, rough=0.6, distortion=0.6)
    trowel = t.noise(t.scaled(at, 6, 6, 9), detail=5, rough=0.62, distortion=1.2)
    tone = t.math('ADD', t.math('MULTIPLY', broad, 0.7), t.math('MULTIPLY', trowel, 0.3))
    color = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: t.linear(tone, 0.35, 0.65, 1.10, 0.92), 2: t.linear(tone, 0.32, 0.68, 0.955, 1.03), 3: 1.0, 4: srgb(color)})
    fine = t.noise(at, scale=260, detail=2)
    height = t.math('ADD', t.math('MULTIPLY', trowel, 1.0), t.math('MULTIPLY', fine, 0.06))
    return t.surface(Base_Color=color, Roughness=rough, Specular_IOR_Level=0.2, Normal=t.bump(height, 0.0022, 0.5))


# ------------------------------------------------------------------ metale, sticla, ceramica
METALS = {'alama': ('#bd9660', 0.31), 'bronz': ('#4a3a2c', 0.36), 'inox': ('#8f8a82', 0.30), 'zinc': ('#b7b4ae', 0.34), 'negru': ('#1d1a18', 0.40), 'laptop': ('#a69c8e', 0.36)}


@once
def metal(kind='alama', rough=None):
    color, base = METALS[kind]
    t = Tree(f'Metal {kind}')
    at = t.object_coords()
    r = rough if rough is not None else base
    blur = t.noise(at, scale=9, detail=2)          # variatie lina: petele marunte fac dintr-o teava lunga o nuia de bambus
    return t.surface(Base_Color=srgb(color), Metallic=1.0, Roughness=t.linear(blur, 0.3, 0.7, r - 0.015, r + 0.025))


@once
def fittings():
    """feroneria mica: culoarea si metalul vin din vizualizator"""
    t = Tree('Feronerie')
    return t.surface(Base_Color=t.attribute('culoare', out=0), Metallic=t.attribute('metal', out=2), Roughness=0.34)


@once
def black_glass(name='sticla neagra', color='#0b0a0a', rough=0.045):
    return Tree(name).surface(Base_Color=srgb(color), Roughness=rough, Specular_IOR_Level=0.55, Coat_Weight=0.3, Coat_Roughness=0.02)


@once
def ceramic(name='ceramica', color='#e9e0d2', rough=0.5, speckle=0.35, dots='#7d6248'):
    t = Tree(name)
    at = t.object_coords()
    soft = t.noise(at, scale=9, detail=4)
    base = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: t.linear(soft, 0.3, 0.7, 0.94, 1.04), 3: 1.0, 4: srgb(color)})
    spots = t.smooth(t.noise(at, scale=420, detail=1), 0.68, 0.78)
    color = t.mix(t.math('MULTIPLY', spots, speckle), base, srgb(dots))
    return t.surface(Base_Color=color, Roughness=rough, Specular_IOR_Level=0.5, Normal=t.bump(t.noise(at, scale=55, detail=3), 0.0006, 0.3))


@once
def tile(color='#cfb998'):
    """placa mica smaltuita: fiecare are nuanta ei (culoarea obiectului), smaltul se aduna usor la mijloc"""
    t = Tree('Faianta ' + color)
    rgb = t.new('ShaderNodeSeparateColor', [t.new('ShaderNodeObjectInfo', out=1)])
    a, b = rgb, rgb.node.outputs[1]
    at = t.object_coords()
    cloud = t.noise(at, scale=16, detail=3)
    value = t.math('ADD', t.linear(a, 0, 1, 0.86, 1.08), t.linear(cloud, 0.3, 0.7, -0.05, 0.05))
    skin = t.new('ShaderNodeHueSaturation', {0: t.linear(b, 0, 1, 0.492, 0.506), 1: t.linear(b, 0, 1, 0.86, 1.10), 2: value, 3: 1.0, 4: srgb(color)})
    return t.surface(Base_Color=skin, Roughness=t.linear(cloud, 0.3, 0.7, 0.14, 0.24), Specular_IOR_Level=0.5, Normal=t.bump(t.noise(at, scale=22, detail=2), 0.0016, 0.35))


@once
def floor_tile(light='#e3d9c8', dark='#b9a78c'):
    """placa de piatra lustruita mat, in doua nuante (atributul 'fel'), cu nori si vine marunte; 'ton' = nuanta fiecarei placi"""
    t = Tree('Placa podea ' + dark)
    at, own, pick = t.attribute('lemn'), t.attribute('ton', 2), t.attribute('fel', 2)
    cloud = t.noise(at, scale=5.5, detail=5, rough=0.62, distortion=0.5)
    vein = t.math('ABSOLUTE', t.math('SUBTRACT', t.noise(at, scale=3.2, detail=4, rough=0.55, distortion=1.4), 0.5))
    line = t.math('MULTIPLY', t.math('SUBTRACT', 1.0, t.smooth(vein, 0.0, 0.020)), t.smooth(t.noise(at, scale=2.1, detail=2), 0.44, 0.62))
    base = t.mix(pick, srgb(light), srgb(dark))
    base = t.mix(t.math('MULTIPLY', line, 0.34), base, t.mix(pick, srgb('#b8a384'), srgb('#d9cab2')))
    value = t.math('ADD', t.linear(own, 0, 1, 0.94, 1.05), t.linear(cloud, 0.3, 0.7, -0.05, 0.05))
    skin = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: t.linear(cloud, 0.3, 0.7, 1.08, 0.92), 2: value, 3: 1.0, 4: base})
    return t.surface(Base_Color=skin, Roughness=t.linear(cloud, 0.3, 0.7, 0.26, 0.38), Specular_IOR_Level=0.45)


# ------------------------------------------------------------------ textile, frunze
@once
def linen(name='in', color='#e4d8c4', stripe=None, scale=1500.0, through=0.0, slub=0.5):
    """tesatura de in: fire in doua directii (coordonatele `tesut`, in metri), ingrosari ici-colo, optional o dunga lata"""
    t = Tree(name)
    at = t.attribute('tesut')
    warp = t.noise(t.scaled(at, scale, scale * 0.045, 1), detail=2)
    weft = t.noise(t.scaled(at, scale * 0.045, scale, 1), detail=2)
    thick = t.math('MAXIMUM', t.smooth(t.noise(t.scaled(at, scale * 0.24, scale * 0.012, 1), detail=2), 0.52, 0.74), t.smooth(t.noise(t.scaled(at, scale * 0.012, scale * 0.24, 1), detail=2), 0.52, 0.74))
    threads = t.math('ADD', t.math('MULTIPLY', warp, 0.5), t.math('MULTIPLY', weft, 0.5))
    value = t.math('SUBTRACT', t.linear(threads, 0.38, 0.62, 0.86, 1.08), t.math('MULTIPLY', thick, 0.16 * slub))
    base = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: 1.0, 2: value, 3: 1.0, 4: srgb(color)})
    if stripe:
        base = t.mix(t.attribute('dunga', out=2), base, srgb(stripe))
    height = t.math('ADD', threads, t.math('MULTIPLY', thick, 0.6 * slub))
    t.surface(Base_Color=base, Roughness=0.95, Specular_IOR_Level=0.15, Sheen_Weight=0.25, Sheen_Roughness=0.5, Normal=t.bump(height, 0.0006, 0.6))
    if through:
        glow = t.new('ShaderNodeBsdfTranslucent', [base])
        mixed = t.new('ShaderNodeMixShader', {0: through, 1: t.bsdf.outputs[0], 2: glow})
        t.links.new(mixed, t.output.inputs[0])
    return t.material


@once
def wool(name='lana', color='#b9a487', stripe='#5d4634', rib=0.0085):
    """covor tesut gros: randuri de noduri, fire de nuante apropiate, zone mai deschise si mai inchise"""
    t = Tree(name)
    at = t.attribute('tesut')
    x = t.new('ShaderNodeSeparateXYZ', [at])
    z = x.node.outputs[1]
    row = t.math('DIVIDE', x, rib)
    line, across = t.math('FLOOR', row), t.math('FRACT', row)
    along = t.math('ADD', t.math('DIVIDE', z, rib * 2.3), t.math('MULTIPLY', t.math('MODULO', line, 2.0), 0.5))
    knot = t.new('ShaderNodeCombineXYZ', [line, t.math('FLOOR', along), 0.0])
    tone = t.new('ShaderNodeTexWhiteNoise', [knot], noise_dimensions='3D')
    bump_x = t.math('SINE', t.math('MULTIPLY', across, 3.14159))
    bump_z = t.math('SINE', t.math('MULTIPLY', t.math('FRACT', along), 3.14159))
    height = t.math('POWER', t.math('MULTIPLY', bump_x, bump_z), 0.45)
    abrash = t.noise(t.scaled(at, 6.5, 0.7, 1), detail=3)
    wear = t.noise(at, scale=2.4, detail=4, rough=0.6)
    base = t.mix(t.attribute('dunga', out=2), srgb(color), srgb(stripe))
    value = t.math('ADD', t.linear(tone, 0, 1, 0.80, 1.10), t.math('ADD', t.linear(abrash, 0.3, 0.7, -0.10, 0.10), t.linear(wear, 0.3, 0.7, -0.08, 0.08)))
    value = t.math('MULTIPLY', value, t.linear(height, 0, 1, 0.62, 1.04))
    base = t.new('ShaderNodeHueSaturation', {0: 0.5, 1: t.linear(abrash, 0.3, 0.7, 0.9, 1.1), 2: value, 3: 1.0, 4: base})
    fuzz = t.noise(at, scale=1400, detail=1)
    return t.surface(Base_Color=base, Roughness=1.0, Specular_IOR_Level=0.08, Sheen_Weight=0.35, Sheen_Roughness=0.6, Normal=t.bump(t.math('ADD', height, t.math('MULTIPLY', fuzz, 0.25)), 0.0022, 0.8))


@once
def leaf(name='frunza', top='#79835c', under='#b3b596'):
    t = Tree(name)
    seed = t.attribute('ton', out=2)
    back = t.new('ShaderNodeNewGeometry', out=6)
    color = t.mix(back, srgb(top), srgb(under))
    color = t.new('ShaderNodeHueSaturation', {0: t.linear(seed, 0, 1, 0.475, 0.515), 1: t.linear(seed, 0, 1, 0.8, 1.05), 2: t.linear(seed, 0, 1, 0.72, 1.18), 3: 1.0, 4: color})
    t.surface(Base_Color=color, Roughness=0.5, Specular_IOR_Level=0.4)
    glow = t.new('ShaderNodeBsdfTranslucent', [color])
    t.links.new(t.new('ShaderNodeMixShader', {0: 0.28, 1: t.bsdf.outputs[0], 2: glow}), t.output.inputs[0])
    return t.material


@once
def glow(name='lumina', color='#ffd9a8', strength=6.0):
    t = Tree(name)
    t.surface(Base_Color=(0, 0, 0, 1), Emission_Color=srgb(color), Emission_Strength=strength, Roughness=0.9)
    return t.material


@once
def sky_card(strength=6.0):
    """ce se vede pe fereastra: cer cald, deschis, si frunzis luminat, foarte neclar"""
    t = Tree('Afara')
    at = t.position()
    z = t.new('ShaderNodeSeparateXYZ', [at], out=2)
    crowns = t.smooth(t.noise(at, scale=0.9, detail=2, rough=0.45), 0.40, 0.60)
    leaves = t.smooth(t.noise(at, scale=3.4, detail=2, rough=0.5), 0.36, 0.64)
    height = t.math('SUBTRACT', 1.0, t.smooth(z, 1.0, 2.9))
    green = t.mix(leaves, srgb('#8f9670'), srgb('#e3e0ba'))
    color = t.mix(t.math('MULTIPLY', t.math('ADD', t.math('MULTIPLY', crowns, 0.75), 0.25), height), srgb('#fff4e2'), green)
    out = t.new('ShaderNodeEmission', {0: color, 1: strength})
    t.links.new(out, t.output.inputs[0])
    return t.material


@once
def mirror(name='oglinda'):
    return Tree(name).surface(Base_Color=srgb('#e9e6e0'), Metallic=1.0, Roughness=0.012)


@once
def pane(name='geam'):
    """sticla subtire: lumina trece dreapta, marginile si unghiurile razante oglindesc"""
    t = Tree(name)
    clear, shine = t.new('ShaderNodeBsdfTransparent', [srgb('#f1f1ea')]), t.new('ShaderNodeBsdfGlossy', {'Color': srgb('#ffffff'), 'Roughness': 0.02})
    t.links.new(t.new('ShaderNodeMixShader', {0: t.new('ShaderNodeFresnel', [1.35]), 1: clear, 2: shine}), t.output.inputs[0])
    return t.material


@once
def sheet_glass(name='foaie de sticla', tint='#f2f0e6'):
    """o foaie de sticla fara grosime, vazuta la fel din ambele parti: trece lumina, iar la unghi razant oglindeste (aproximarea lui Schlick)"""
    t = Tree(name)
    facing = t.new('ShaderNodeLayerWeight', [0.5], out=1)
    shine = t.math('ADD', 0.04, t.math('MULTIPLY', 0.96, t.math('POWER', facing, 5.0)))
    t.links.new(t.new('ShaderNodeMixShader', {0: shine, 1: t.new('ShaderNodeBsdfTransparent', [srgb(tint)]), 2: t.new('ShaderNodeBsdfGlossy', {'Color': srgb('#ffffff'), 'Roughness': 0.015})}), t.output.inputs[0])
    return t.material


@once
def hills(seed, width, height, glow=0.0):
    """peisaj din cateva nuante calde: cer, un soare palid, cinci randuri de dealuri; glow > 0 = ecran"""
    from .core import rnd
    t = Tree(f'Peisaj {seed}')
    at = t.new('ShaderNodeSeparateXYZ', [t.object_coords()])
    x, y = t.math('DIVIDE', at, width), t.math('DIVIDE', at.node.outputs[1], height)
    ratio = width / height
    color = t.mix(t.smooth(y, 0.35, 1.0), srgb('#f6dcb0'), srgb('#efd2a2'))
    sun = t.vector('LENGTH', t.new('ShaderNodeCombineXYZ', [t.math('MULTIPLY', t.math('SUBTRACT', x, 0.24 + 0.5 * rnd(seed, 1)), ratio), t.math('SUBTRACT', y, 0.72), 0.0]))
    color = t.mix(t.math('SUBTRACT', 1.0, t.smooth(sun, 0.082, 0.088)), color, srgb('#f6e8cd'))
    for i, (level, swing, shade) in enumerate(((0.56, 0.20, '#d3bc9b'), (0.45, 0.22, '#bb9d79'), (0.33, 0.20, '#977757'), (0.21, 0.18, '#6d5640'), (0.09, 0.14, '#46382c'))):
        ridge = t.math('ADD', level - swing / 2, t.math('MULTIPLY', t.noise1(t.math('ADD', t.math('MULTIPLY', x, ratio * (1.5 + i * 0.35)), 7 + 31 * rnd(seed, i + 2)), detail=1.5), swing))
        mist = t.mix(t.smooth(t.math('SUBTRACT', ridge, y), 0.0, 0.16), srgb(shade), t.mix(0.35, srgb(shade), srgb('#e4d0b1')))
        color = t.mix(t.math('SUBTRACT', 1.0, t.smooth(t.math('SUBTRACT', y, ridge), -0.002, 0.002)), color, mist)
    if glow:                      # ecranul are lumina lui: o incalzim, ca sa nu para rece langa pereti
        color = t.mix(1.0, color, srgb('#ffdfb4'), 'MULTIPLY')
        return t.surface(Base_Color=(0.01, 0.009, 0.008, 1), Emission_Color=color, Emission_Strength=glow, Roughness=0.12, Specular_IOR_Level=0.45)
    weave = t.noise(t.object_coords(), scale=900, detail=1)
    return t.surface(Base_Color=color, Roughness=0.9, Specular_IOR_Level=0.15, Normal=t.bump(weave, 0.0002, 0.5))


@once
def print_(kind, seed, width, height, glow=0.0):
    """tiparituri pentru rame, altele decat dealurile: `pietre` = pietre asezate una peste alta, `forme` = un disc peste doua blocuri, `arce` = porti una in alta,
    `vaze` = natura statica (trei vase pe o masa, pentru format lat); glow > 0 = ecran"""
    from .core import rnd
    t = Tree(f'Tipar {kind} {seed}')
    at = t.new('ShaderNodeSeparateXYZ', [t.object_coords()])
    x, y = t.math('DIVIDE', at, height), t.math('DIVIDE', at.node.outputs[1], height)       # aceeasi scara pe ambele axe
    middle = width / height / 2
    color = srgb('#d8c6a6' if kind == 'vaze' else '#f0e6d6')
    if kind == 'pietre':
        marks, low = [], 0.20
        for i, (half, tall, shade) in enumerate(((0.215, 0.085, '#6d5640'), (0.175, 0.075, '#b08a63'), (0.135, 0.068, '#8a8c70'), (0.090, 0.052, '#d2b48c'))):
            marks.append((middle + 0.05 * (rnd(seed, i + 9) - 0.5), low + tall, half * (0.94 + 0.12 * rnd(seed, i)), tall, 2.4, shade))
            low += tall * 2 + 0.006
    elif kind == 'arce':         # trei arce unul in altul, ca o poarta, pe un orizont
        marks = [(middle, 0.40, 0.300, 0.330, 2.6, '#9c7350'), (middle, 0.36, 0.215, 0.255, 2.6, '#d9bf9b'), (middle, 0.32, 0.130, 0.180, 2.6, '#7d7a5c'), (middle, 0.105, 0.420, 0.045, 9.0, '#5c4431')]
    elif kind == 'vaze':
        marks = [(middle, 0.080, 3.0, 0.150, 14.0, '#a98a63')]
        for cx, body, neck, lip, shade in ((middle - 0.40, (0.430, 0.112, 0.215, 3.0), (0.690, 0.032, 0.095), (0.778, 0.044), '#6a4d37'), (middle - 0.02, (0.385, 0.200, 0.170, 2.2), (0.570, 0.074, 0.040), (0.606, 0.088), '#efe4d0'),
                                           (middle + 0.38, (0.320, 0.128, 0.110, 2.5), (0.440, 0.056, 0.050), (0.486, 0.068), '#868567')):
            marks += [(cx, body[0], body[1], body[2], body[3], shade), (cx, neck[0], neck[1], neck[2], 9.0, shade), (cx, lip[0], lip[1], 0.013, 5.0, shade)]
    else:
        marks = [(middle + 0.045, 0.60, 0.165, 0.165, 2.0, '#bf946a'), (middle - 0.025, 0.375, 0.205, 0.100, 9.0, '#654d39'), (middle + 0.035, 0.235, 0.145, 0.030, 9.0, '#a88762')]
    for cx, cy, half, tall, power, shade in marks:                    # fiecare semn = o superelipsa (2 = disc, 9 = bloc cu colturi rotunjite)
        d = t.math('ADD', t.math('POWER', t.math('ABSOLUTE', t.math('DIVIDE', t.math('SUBTRACT', x, cx), half)), power),
                   t.math('POWER', t.math('ABSOLUTE', t.math('DIVIDE', t.math('SUBTRACT', y, cy), tall)), power))
        edge = 0.02 * power
        color = t.mix(t.math('SUBTRACT', 1.0, t.smooth(d, 1 - edge, 1 + edge)), color, srgb(shade))
    if glow:                      # aceeasi compozitie pe un ecran
        return t.surface(Base_Color=(0.01, 0.009, 0.008, 1), Emission_Color=t.mix(1.0, color, srgb('#ffdfb4'), 'MULTIPLY'), Emission_Strength=glow, Roughness=0.12, Specular_IOR_Level=0.45)
    grit = t.noise(t.object_coords(), scale=700, detail=2)
    color = t.mix(t.linear(grit, 0.35, 0.75, 0.0, 0.16), color, srgb('#f0e6d6'))
    return t.surface(Base_Color=color, Roughness=0.92, Specular_IOR_Level=0.12)


# ------------------------------------------------------------------ aspectul placilor din motor
# salvie-verde: lumina calda a casei o aduce in imagine pe la #b2b59d (luminat) si #a5ad95 (mai in umbra), adica o salvie stinsa langa pereti
LACQUER_COLORS = {'lac-ivoriu': '#ece4d6', 'lac-salvie': '#96937a', 'lac-salvie-verde': '#8a9d8a', 'lac-espresso': '#2a221d', 'lac-lut': '#8d7d67'}


def board_look(look, zone):
    """materialul unei zone de placa (fata, cant, muchie bruta, gaura) dupa rolul ei de aspect"""
    if look in WOODS:
        return wood(look) if zone in ('fata', 'cant') else raw_edge()
    if look in LACQUER_COLORS:
        return lacquer(look[4:], LACQUER_COLORS[look]) if zone != 'gaura' else raw_edge()
    if look in ('oglinda', 'sticla'):
        return (mirror() if look == 'oglinda' else pane()) if zone == 'fata' else paint('muchie sticla', '#9aa89c', 0.2)
    if look == 'hdf':
        return paint('HDF lacuit', '#e9dfcd', 0.5) if zone == 'fata' else raw_edge('hdf')
    if look == 'ivoriu':
        return paint('PAL ivoriu', '#ebe2d3', 0.5) if zone in ('fata', 'cant') else raw_edge()
    raise KeyError(f'aspect necunoscut: {look}')
