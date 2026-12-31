"""Camera dreapta (verticalele raman verticale): pozitie, rotire pe orizontala, obiectiv, deplasarea cadrului."""
import math

import bpy
from mathutils import Euler

from .core import room


def add(shot, name='Camera'):
    """shot: eye [x, y, z] in camera (m), yaw in grade (0 = spre peretele din spate, plus = spre dreapta), lens in mm, shift [x, y]"""
    data = bpy.data.cameras.new(name)
    data.sensor_fit = 'HORIZONTAL'
    data.sensor_width = 36
    data.lens = shot['lens']
    data.shift_x, data.shift_y = shot.get('shift', (0, 0))
    data.clip_start, data.clip_end = 0.05, 60
    thing = bpy.data.objects.new(name, data)
    thing.location = room(*shot['eye'])
    thing.rotation_euler = Euler((math.radians(90 + shot.get('pitch', 0)), 0, math.radians(-shot.get('yaw', 0))))
    bpy.context.scene.collection.objects.link(thing)
    focus = shot.get('focus')
    if focus:
        data.dof.use_dof = True
        data.dof.focus_distance = focus['distance']
        data.dof.aperture_fstop = focus['fstop']
    return thing
