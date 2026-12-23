"""Rooms behind the windows, rendered with Cycles: one picture per room, seen from straight in front through the missing outer wall, once in the light of the window and once in the light
of its own lamps. The shader (glsl.ts, roomAt) looks up where the line of sight hits floor, ceiling or a wall and reads that point out of the picture. The camera stands exactly as far in front
of the opening as the room is deep, so the back wall fills the middle half. Own work, CC0.   python rooms.py out.npz first last"""
import math, random, sys
import bpy, numpy as np
W, H, D, RX, RY = 4.4, 3.0, 5.0, 308, 210
WOOD, DARKW, WHITE, GREY, BLACK, STEEL = (.36, .22, .12), (.12, .07, .04), (.72, .71, .68), (.35, .35, .36), (.02, .02, .022), (.45, .46, .48)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles; c.device = 'CPU'; c.samples = 40; c.use_denoising = True; c.max_bounces = 5; c.diffuse_bounces = 4; s.render.threads_mode = 'FIXED'; s.render.threads = 3
    s.render.resolution_x = RX; s.render.resolution_y = RY; s.view_settings.view_transform = 'Raw'; s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_mode = 'RGB'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0
    cam = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', cam); s.collection.objects.link(o); s.camera = o; o.location = (0, -D, H / 2); o.rotation_euler = (math.pi / 2, 0, 0); cam.type = 'PERSP'; cam.sensor_fit = 'HORIZONTAL'; cam.angle = 2 * math.atan(W / 2 / D); return s
MATS = {}
def material(c, rough=.6, emit=0.0):
    k = (tuple(c), rough, emit)
    if k in MATS and MATS[k].name in bpy.data.materials: return MATS[k]
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough
    if emit: b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = emit
    MATS[k] = m; return m
LAMPS = []
def box(x, y, z, sx, sy, sz, c, rough=.6, rot=0.0, bevel=.012, lamp=0.0):
    """Centre x, distance into the room y, underside z."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + sz / 2), rotation=(0, 0, rot)); o = bpy.context.object; o.scale = (sx, sy, sz); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.data.materials.append(material(c, rough))
    if bevel and min(sx, sy, sz) > bevel * 3: m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = 2
    if lamp: LAMPS.append((o, c, lamp))
    return o
def cyl(x, y, z, r, h, c, rough=.6, r2=None, lamp=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=r, radius2=r if r2 is None else r2, depth=h, location=(x, y, z + h / 2)); o = bpy.context.object; o.data.materials.append(material(c, rough)); bpy.ops.object.shade_smooth()
    if lamp: LAMPS.append((o, c, lamp))
    return o
def shell(floor, wall, ceil, back=None):
    t = .1; box(0, D / 2, -t, W + 1, D + .4, t, floor, .45, bevel=0); box(0, D / 2, H, W + 1, D + .4, t, ceil, .9, bevel=0); box(-W / 2 - t / 2, D / 2, 0, t, D, H, wall, .8, bevel=0); box(W / 2 + t / 2, D / 2, 0, t, D, H, wall, .8, bevel=0); box(0, D + t / 2, 0, W + 1, t, H, back or wall, .8, bevel=0)
    for x in (-W / 2 + .02, W / 2 - .02): box(x, D / 2, 0, .03, D, .1, (.3, .3, .3), bevel=0)
    box(0, D - .02, 0, W, .03, .1, (.3, .3, .3), bevel=0)
def grid_ceiling(n=4, m=5, lit=((1, 1), (2, 1), (1, 3), (2, 3))):
    for i in range(1, n): box(-W / 2 + W * i / n, D / 2, H - .015, .025, D, .02, (.6, .6, .6), bevel=0)
    for j in range(1, m): box(0, D * j / m, H - .015, W, .025, .02, (.6, .6, .6), bevel=0)
    for i, j in lit: box(-W / 2 + W * (i + .5) / n, D * (j + .5) / m, H - .02, W / n * .8, D / m * .62, .03, (.9, .95, 1), lamp=9, bevel=0)
def chair(x, y, c=(.05, .05, .06), rot=0.0): box(x, y, .44, .46, .46, .08, c, rot=rot, bevel=.03); box(x + .2 * math.sin(rot), y - .2 * math.cos(rot), .55, .44, .07, .5, c, rot=rot, bevel=.03); cyl(x, y, .05, .03, .4, STEEL); cyl(x, y, .02, .26, .05, BLACK)
def desk(x, y, w=1.5, c=WHITE, screens=2):
    box(x, y, .70, w, .75, .035, c); [box(x + s * (w / 2 - .05), y, 0, .04, .7, .7, GREY) for s in (-1, 1)]; box(x, y + .33, .35, w - .1, .02, .35, GREY)
    for i in range(screens): u = x + (i - (screens - 1) / 2) * .6; box(u, y + .12, .86, .54, .035, .33, BLACK, .2); box(u, y + .12, .73, .06, .05, .14, STEEL)
    box(x + w * .3, y - .2, .735, .22, .3, .02 + .06 * random.random(), (.8, .8, .76)); box(x, y - .18, .735, .42, .14, .02, (.08, .08, .09)); chair(x + .05, y - .68, rot=random.uniform(-.6, .6))
def shelf(x, y, w, h, cols, rows, rot=0.0, body=WOOD, hue=None, depth=.35):
    """Bookcase or shop shelf against a wall, filled with things in all colours. rot 0 = back wall, +-pi/2 = side walls."""
    ca, sa = math.cos(rot), math.sin(rot); at = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca); X, Y = at(0, .02); box(X, Y, 0, w, .03, h, body, rot=rot)
    for j in range(rows + 1): X, Y = at(0, -depth / 2); box(X, Y, .05 + (h - .08) * j / rows, w, depth, .03, body, rot=rot, bevel=0)
    for s in (-1, 1): X, Y = at(s * w / 2, -depth / 2); box(X, Y, 0, .03, depth, h, body, rot=rot, bevel=0)
    for j in range(rows):
        u, room = -w / 2 + .04, (h - .08) / rows - .05
        while u < w / 2 - .06:
            q = random.uniform(.04, .09) if hue is None else random.uniform(.10, .2); q = min(q, w / 2 - .03 - u); k = room * random.uniform(.6, .95); c = (random.choice(((.35, .06, .05), (.05, .12, .28), (.55, .5, .4), (.08, .2, .12), (.5, .32, .08), (.12, .12, .13), (.6, .6, .58))) if hue is None else random.choice(hue))
            if random.random() < .9: X, Y = at(u + q / 2, -depth * .5); box(X, Y, .08 + (h - .08) * j / rows, q * .92, depth * .7, k, c, rot=rot, bevel=0)
            u += q
def picture(x, z, w, h, c, side=0):
    if side: box(side * (W / 2 - .02), x, z, .03, w, h, BLACK); box(side * (W / 2 - .035), x, z + .04, .02, w - .08, h - .08, c, bevel=0)
    else: box(x, D - .02, z, w, .03, h, BLACK); box(x, D - .04, z + .04, w - .08, .02, h - .08, c, bevel=0)
def door(x, c=WOOD): box(x, D - .02, 0, 1.0, .06, 2.12, WHITE); box(x, D - .05, 0, .88, .05, 2.05, c); box(x + .36, D - .09, .95, .1, .03, .03, STEEL, .3)
def plant(x, y, h=1.3):
    cyl(x, y, 0, .16, .34, (.55, .52, .47), r2=.21)
    for k in range(26): a = random.uniform(0, 6.28); r = random.uniform(.05, .34); z = random.uniform(.4, h); o = box(x + r * math.cos(a), y + r * math.sin(a), z, .05, .3, .012, (.04, .13 + .08 * random.random(), .03), rot=a, bevel=0); o.rotation_euler[0] = random.uniform(-.9, .3)
def lamp_floor(x, y): cyl(x, y, 0, .14, .03, BLACK); cyl(x, y, .03, .015, 1.45, BLACK); cyl(x, y, 1.42, .2, .28, (1, .74, .42), r2=.13, lamp=14)
def pendant(x, y, z=1.95): cyl(x, y, z + .2, .008, H - z - .2, BLACK); cyl(x, y, z, .2, .2, (1, .78, .5), r2=.06, lamp=16)

def office(a=0):
    shell((.17, .18, .21), (.62, .62, .60), (.78, .78, .77)); grid_ceiling(); [desk(x, y) for x in (-1.15, 1.05) for y in (1.5, 3.3)]
    if a: box(0, 2.4, 0, W, .06, 1.35, (.24, .30, .36), .95); picture(-1.1, 1.1, 1.4, .9, (.85, .86, .88))
    else: door(1.5, (.3, .32, .35)); picture(-1.0, 1.2, 1.2, .8, (.10, .22, .34)); plant(-1.9, 4.6)
def meeting():
    shell((.30, .22, .15), (.66, .65, .61), (.8, .8, .8), (.10, .16, .20)); grid_ceiling(3, 4, ((1, 1), (1, 2))); box(0, 2.6, .70, 1.25, 2.9, .05, WOOD, .3); box(0, 2.6, 0, .5, 1.9, .7, BLACK)
    for y in (1.5, 2.3, 3.1, 3.9): chair(-.95, y, rot=-1.57); chair(.95, y, rot=1.57)
    box(0, D - .05, 1.0, 1.9, .06, 1.1, BLACK, .15); picture(2.6, 1.1, 1.5, .9, (.9, .9, .88), 1)
def archive(): shell((.25, .24, .22), (.60, .57, .50), (.74, .74, .73)); grid_ceiling(4, 5, ((1, 2), (2, 2))); shelf(-1.0, D - .02, 2.1, 2.2, 8, 6, body=GREY); shelf(-W / 2 + .02, 3.0, 2.6, 2.2, 8, 6, rot=1.5708, body=GREY); desk(.95, 2.1, 1.6, WOOD, 1); [box(random.uniform(-1.4, -.6), random.uniform(1.0, 1.8), .33 * k, .5, .38, .32, (.45, .33, .2), rot=random.uniform(-.3, .3)) for k in range(4)]; door(1.45)
def bare():
    shell((.36, .35, .33), (.50, .49, .47), (.33, .33, .33), (.42, .41, .39)); [box(x, D / 2, H - .42, .34, D, .3, STEEL, .3) for x in (-.9,)]; [cyl(x, 3.4, 0, .22, H, (.5, .49, .47)) for x in (1.1,)]; [box(.5, y, H - .12, .12, 1.3, .06, (.9, .95, 1), lamp=10, bevel=0) for y in (1.4, 3.6)]
    [box(-1.3, 3.6 - .02 * k, .06 * k, 1.2, .6, .05, WHITE) for k in range(9)]; box(.2, 4.2, 0, .5, .5, .9, (.5, .35, .1)); box(1.7, 1.4, 0, .06, .9, 1.8, WOOD, rot=.1)
def living(v=0):
    w = ((.66, .60, .50), (.30, .38, .38), (.62, .47, .38))[v]; shell(((.30, .17, .08), (.24, .14, .08), (.42, .36, .28))[v], w, (.8, .79, .76)); s = ((.42, .40, .36), (.45, .20, .07), (.12, .20, .30))[v]; z = 3.6 if v != 1 else 2.6
    box(-.6, z, .12, 2.1, .9, .32, s, .95, bevel=.05); box(-.6, z + .36, .3, 2.1, .24, .55, s, .95, bevel=.06); [box(-.6 + q * 1.0, z, .15, .2, .9, .48, s, .95, bevel=.05) for q in (-1, 1)]; box(-1.1, z - .05, .45, .42, .16, .34, (.6, .45, .2), .95, rot=.2, bevel=.04)
    box(-.5, z - 1.25, 0, 2.6, 1.7, .015, ((.35, .08, .07), (.55, .52, .45), (.22, .24, .26))[v], .98); box(-.5, z - 1.2, .32, 1.1, .55, .05, WOOD); [box(-.5 + a * .48, z - 1.2 + b * .22, 0, .05, .05, .32, WOOD, bevel=0) for a in (-1, 1) for b in (-1, 1)]
    picture(-.6, 1.4, 1.3, .8, ((.12, .25, .35), (.7, .62, .4), (.5, .12, .08))[v]); lamp_floor(.75, z + .5); shelf(W / 2 - .02, 2.8, 1.8, 2.1, 6, 5, rot=-1.5708, body=(WOOD, WHITE, DARKW)[v]); plant(-1.85, 1.2, 1.5) if v != 2 else box(1.3, 1.0, .5, .1, 1.1, .65, BLACK, .15); pendant(-.4, 1.9, 2.1)
def bedroom(): shell((.38, .30, .22), (.55, .58, .62), (.8, .8, .78)); box(-.5, 3.5, .1, 1.8, 2.2, .35, WOOD); box(-.5, 3.4, .42, 1.7, 2.0, .2, (.75, .74, .72), .95, bevel=.07); box(-.5, 2.9, .58, 1.75, 1.1, .1, (.20, .28, .36), .95, bevel=.05); [box(-.5 + s * .45, 4.25, .6, .65, .4, .16, WHITE, .95, bevel=.07) for s in (-1, 1)]; box(-.5, 4.72, .3, 1.9, .08, .9, DARKW); box(1.75, 3.2, 0, .75, 2.4, 2.3, (.66, .64, .60)); [box(.7, 4.4, 0, .45, .45, .5, WOOD), cyl(.7, 4.4, .5, .05, .2, STEEL), cyl(.7, 4.4, .68, .15, .2, (1, .72, .4), r2=.1, lamp=16)]; picture(-.5, 1.6, .9, .6, (.6, .45, .3))
def kitchen():
    shell((.45, .43, .40), (.70, .69, .62), (.82, .82, .8)); c = (.10, .20, .20); box(.2, 4.65, 0, 3.6, .62, .88, c); box(.2, 4.62, .88, 3.65, .68, .04, (.6, .58, .55), .25); [box(-1.3 + .75 * k, 4.80, 1.5, .7, .36, .75, c) for k in range(5)]; [box(-1.3 + .75 * k, 4.32, .45, .3, .02, .02, STEEL, .3) for k in range(5)]
    box(-1.75, 4.5, 0, .75, .75, 1.95, STEEL, .25); box(.2, 4.98, .95, 3.6, .02, .5, WHITE, .2); box(0, 2.3, .72, 1.5, .85, .05, WOOD); [box(a * .65, 2.3 + b * .35, 0, .06, .06, .72, WOOD, bevel=0) for a in (-1, 1) for b in (-1, 1)]; [chair(x, y, WOOD, r) for x, y, r in ((-.5, 1.6, 3.1), (.5, 1.65, 3.2), (-.4, 3.0, 0), (.45, 3.0, .1))]; pendant(0, 2.3, 1.8); shelf(W / 2 - .02, 3.4, 1.0, 1.9, 4, 4, rot=-1.5708, body=WHITE)
GOODS = ((.55, .08, .05), (.06, .25, .10), (.60, .42, .05), (.05, .15, .40), (.7, .68, .6), (.45, .10, .28), (.1, .1, .1), (.65, .3, .06))
def grocery(): shell((.60, .58, .52), (.72, .70, .64), (.8, .8, .8)); [box(x, D / 2, H - .08, .12, D * .85, .06, (.95, 1, 1), lamp=12, bevel=0) for x in (-1.1, 1.1)]; shelf(0, D - .02, W, 2.2, 12, 5, body=WHITE, hue=GOODS); [shelf(s * (W / 2 - .02), 2.9, 3.6, 2.1, 12, 5, rot=-s * 1.5708, body=WHITE, hue=GOODS) for s in (-1, 1)]; shelf(0, 2.9, 1.6, 1.4, 6, 3, body=STEEL, hue=GOODS, depth=.6); box(-.9, .8, 0, 1.5, .6, .9, WOOD)
def clothes():
    shell((.52, .45, .36), (.80, .79, .76), (.15, .15, .16)); [cyl(x, y, H - .25, .07, .22, (1, .9, .72), lamp=22) for x in (-1.4, 0, 1.4) for y in (1.2, 3.0)]
    for x, y, r in ((-1.75, 2.8, 1.5708), (1.75, 2.8, 1.5708), (0, 3.4, 0)):
        w = 1.8; ca, sa = math.cos(r), math.sin(r); box(x, y, 1.55, w, .03, .03, BLACK, rot=r, bevel=0); [box(x + s * w / 2 * ca, y + s * w / 2 * sa, 0, .03, .03, 1.55, BLACK, bevel=0) for s in (-1, 1)]; base = random.choice(GOODS)
        for k in range(22): u = (k / 21 - .5) * w * .94; c = tuple(min(.8, v * random.uniform(.6, 1.6)) for v in (base if k % 7 else (.7, .7, .68))); box(x + u * ca, y + u * sa, .55 + .15 * random.random(), .05, .45, .95, c, .95, rot=r + random.uniform(-.1, .1), bevel=.015)
    box(0, 1.3, 0, 1.3, .8, .75, WOOD); [box(-.45 + .3 * k, 1.3, .75, .24, .3, .05 * (1 + k % 3), GOODS[k], .95) for k in range(4)]; box(1.2, 4.7, 0, 1.4, .5, 1.05, WHITE); picture(-.9, .9, 1.0, 1.6, (.75, .55, .45))
def cafe():
    shell((.20, .13, .08), (.13, .19, .17), (.10, .10, .10), (.55, .30, .16)); box(.6, 3.9, 0, 2.9, .65, 1.1, DARKW); box(.6, 3.85, 1.1, 3.0, .75, .05, WHITE, .2); box(1.5, 3.9, 1.15, .6, .4, .45, STEEL, .2); box(.1, 3.7, 1.15, .7, .3, .35, (.6, .7, .7), .1); [box(-.6 + 1.1 * k, D - .06, 1.7, 1.0, .05, .75, BLACK, .9) for k in range(3)]
    shelf(-1.65, D - .02, .9, 2.0, 4, 4, body=DARKW); [pendant(x, 3.6, 2.0) for x in (-.4, .6, 1.6)]; [(cyl(x, y, .72, .34, .035, WOOD), cyl(x, y, 0, .03, .72, BLACK), chair(x - .5, y, WOOD, -1.5), chair(x + .5, y, WOOD, 1.5)) for x, y in ((-1.2, 1.3), (1.1, 1.6))]; pendant(-1.2, 1.3, 2.0)
def lobby(): shell((.50, .48, .44), (.62, .56, .46), (.82, .81, .78), (.30, .18, .10)); [box(x, D - .05, 0, .95, .08, 2.3, STEEL, .2) for x in (-1.3, 0, 1.3)]; [box(x, D - .1, 0, .02, .03, 2.3, BLACK, bevel=0) for x in (-1.3, 0, 1.3)]; box(-.2, 3.0, 0, 2.0, .7, 1.1, (.16, .14, .13), .15); box(-.2, 3.0, 1.1, 2.1, .8, .05, WHITE, .1); box(0, 2.2, H - .06, W * .7, .25, .05, (1, .86, .62), lamp=12, bevel=0); box(0, 4.0, H - .06, W * .7, .25, .05, (1, .86, .62), lamp=12, bevel=0); plant(-1.8, 1.0, 1.7); plant(1.8, 1.0, 1.7)
def garage(): shell((.20, .20, .20), (.40, .39, .37), (.34, .33, .32), (.30, .30, .29)); [box(x, 2.6, 0, .4, .4, H, (.42, .41, .39)) for x in (-1.6, 1.6)]; [box(x, 2.6, 0, .42, .42, 1.0, (.55, .42, .04)) for x in (-1.6, 1.6)]; box(0, 2.6, H - .4, W, .5, .4, (.36, .35, .34)); [box(0, y, H - .1, 1.3, .14, .07, (.85, .95, 1), lamp=16, bevel=0) for y in (1.3, 3.9)]; [box(x, 3.7, .004, .1, 2.4, .004, (.6, .6, .56), bevel=0) for x in (-1.1, 1.1)]; box(0, 3.6, .28, 1.75, 1.2, .55, (.25, .05, .05), .25, bevel=.15); box(0, 3.75, .78, 1.45, .9, .48, (.04, .05, .06), .1, bevel=.18)
def works():
    shell((.28, .27, .25), (.42, .43, .44), (.25, .26, .27)); [box(0, y, H - .3, W, .12, .25, (.4, .14, .06)) for y in (1.2, 3.2)]; [cyl(x, 2.2, H - .55, .25, .25, (1, .85, .6), r2=.08, lamp=24) for x in (-1.0, 1.0)]
    for x in (-1.45, 1.45):
        [box(x, 3.4, .1 + 1.05 * k, 1.35, 2.4, .07, (.55, .22, .04)) for k in range(3)]; [box(x + a * .67, 3.4 + b * 1.2, 0, .08, .08, H - .2, (.06, .12, .3)) for a in (-1, 1) for b in (-1, 1)]; [box(x + random.uniform(-.25, .25), 2.7 + .75 * j, .17 + 1.05 * k, .9, .62, random.uniform(.5, .85), random.choice(((.45, .32, .18), (.5, .38, .22), (.6, .6, .58), (.1, .2, .3)))) for k in range(3) for j in range(3)]
def diner(): shell((.62, .60, .55), (.75, .66, .52), (.82, .8, .76), (.50, .08, .06)); [box(s * 1.45, y, 0, 1.2, .5, .95, (.45, .05, .05), .4, bevel=.06) for s in (-1, 1) for y in (1.0, 2.6, 4.2)]; [box(s * 1.45, y, .72, 1.1, .7, .04, WHITE, .2) for s in (-1, 1) for y in (1.8, 3.4)]; [pendant(s * 1.45, y, 1.9) for s in (-1, 1) for y in (1.8, 3.4)]; [picture(x, 1.2, .8, .8, c) for x, c in ((-1.3, (.7, .6, .4)), (0, (.1, .3, .35)), (1.3, (.6, .5, .1)))]; [box(0, y, .003, .5, .5, .004, BLACK, bevel=0) for y in (.8, 1.8, 2.8, 3.8)]
ROOMS = [office, lambda: office(1), meeting, archive, bare, living, lambda: living(1), lambda: living(2), bedroom, kitchen, grocery, clothes, cafe, lobby, garage, works]

def render(i, out):
    random.seed(100 + i); LAMPS.clear(); MATS.clear(); s = reset(); ROOMS[i](); r = []
    L = bpy.data.lights.new('win', 'AREA'); L.shape = 'RECTANGLE'; L.size = W * .98; L.size_y = H * .86; L.color = (.86, .93, 1); L.energy = 210; o = bpy.data.objects.new('win', L); s.collection.objects.link(o); o.location = (0, .02, H * .52); o.rotation_euler = (math.pi / 2, 0, 0); o.visible_camera = False; o.visible_glossy = False
    for k in (0, 1):
        if k: o.hide_render = True
        for ob, c, e in LAMPS: ob.data.materials[0] = material(c, .5, e if k else .0)
        s.render.filepath = f'{out}.{i}.{k}.exr'; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(s.render.filepath); a = np.array(im.pixels[:], np.float32).reshape(RY, RX, -1)[..., :3]; r.append(a); print('room', i, k, a.mean(), a.max(), flush=True)
    return r
if __name__ == '__main__':
    out, a, b = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    for i in range(a, b): np.save(f'{out}.{i}.npy', np.stack(render(i, out)))
