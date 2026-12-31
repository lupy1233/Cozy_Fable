"""Lumina: soare printr-o fereastra laterala, cer moale la gol, umplere calda din spatele privitorului, benzi calde sub corpuri."""
import bpy
from mathutils import Matrix, Vector

from .core import collection, room, srgb


def place(thing, at, direction):
    """matricea se scrie direct: `location` nu ajunge in matrix_world pana la urmatoarea actualizare, iar grupurile care se muta citesc matrix_world"""
    thing.matrix_world = Matrix.Translation(at) @ Vector(direction).to_track_quat('-Z', 'Y').to_matrix().to_4x4()


def _link(name, data):
    thing = bpy.data.objects.new(name, data)
    collection('Lumini').objects.link(thing)
    return thing


def sun(direction, strength=4.0, color='#ffdcae', softness=0.6):
    """directia razei in sistemul camerei; softness = diametrul discului, in grade"""
    data = bpy.data.lights.new('Soare', 'SUN')
    data.energy, data.color, data.angle = strength, srgb(color)[:3], softness * 3.14159 / 180
    thing = _link('Soare', data)
    place(thing, (0, 0, 0), room(*direction))
    return thing


def area(name, at, direction, size, power, color='#ffffff', spread=180, camera=False, glossy=True):
    data = bpy.data.lights.new(name, 'AREA')
    data.shape, data.size, data.size_y = 'RECTANGLE', size[0], size[1]
    data.energy, data.color, data.spread = power, srgb(color)[:3], spread * 3.14159 / 180
    thing = _link(name, data)
    place(thing, room(*at), room(*direction))
    thing.visible_camera = camera
    thing.visible_glossy = glossy
    return thing


def point(name, at, power, color='#ffcf98', radius=0.03):
    data = bpy.data.lights.new(name, 'POINT')
    data.energy, data.color, data.shadow_soft_size = power, srgb(color)[:3], radius
    thing = _link(name, data)
    place(thing, room(*at), (0, 0, -1))
    thing.visible_camera = False
    return thing


def world(color='#fffaf2', strength=0.4):
    data = bpy.data.worlds.new('Cer')
    bpy.context.scene.world = data
    node = next(n for n in data.node_tree.nodes if n.type == 'BACKGROUND')
    node.inputs['Color'].default_value, node.inputs['Strength'].default_value = srgb(color), strength
    return data
