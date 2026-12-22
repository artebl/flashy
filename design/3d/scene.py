import bpy, math, sys, random
from mathutils import Vector
args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
SHOT = args[0]; SAMP = int(args[1]); SCALE = float(args[2]) if len(args) > 2 else 1
random.seed(4); TX = 1.25; CTX = float(__import__('os').environ.get('CTX', 1))
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
def hexc(h, a=1):
    h = h.lstrip('#'); f = lambda c: c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4
    return tuple(f(int(h[i:i+2], 16)/255) for i in (0, 2, 4)) + (a,)
def mat(name, col, rough=.5, metal=0, coat=0, emit=0, sss=0, bump=0, coat_r=.08):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; I = b.inputs
    I['Base Color'].default_value = hexc(col); I['Roughness'].default_value = rough; I['Metallic'].default_value = metal
    I['Coat Weight'].default_value = coat; I['Coat Roughness'].default_value = coat_r
    if emit: I['Emission Color'].default_value = hexc(col); I['Emission Strength'].default_value = emit
    if sss: I['Subsurface Weight'].default_value = sss; I['Subsurface Radius'].default_value = (.08, .04, .02)
    if bump:
        nt = m.node_tree; n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = bump; bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .12; bp.inputs['Distance'].default_value = .01
        nt.links.new(n.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], I['Normal'])
    return m
LAC = mat('lac', '#B3150F', .32, coat=1, coat_r=.06)
LACD = mat('lacd', '#7E0D0B', .35, coat=1, coat_r=.1)
INS = mat('ins', '#2A0605', .6)
BRASS = mat('brass', '#E9B04A', .24, metal=1)
PAPER = mat('paper', '#FBE9C6', .85, bump=60)
PAPERW = mat('paperw', '#FFF6E3', .85)
GOLDP = mat('goldp', '#F2B63A', .6)
WALL = mat('wall', '#7A1020', .9, bump=18)
FLOOR = mat('floor', '#5A0D0B', .35, coat=.5, coat_r=.25)
INKM = mat('ink', '#2A0504', .6)
GREEN = mat('green', '#2E9E63', .42, sss=.25, coat=.25, coat_r=.3)
GREEND = mat('greend', '#1C7447', .45, coat=.2, coat_r=.3)
BELLY = mat('belly', '#FFE9BE', .5, sss=.3)
HORN = mat('horn', '#F4B02E', .35, coat=.5, coat_r=.2)
CHEEK = mat('cheek', '#FF8A6B', .6)
BLK = mat('blk', '#1A0806', .12, coat=1)
WHT = mat('wht', '#FFFFFF', .3, emit=1.2)
SHADE = mat('shade', '#FF8A2B', .8, emit=2.3)
def add(o, m, smooth=True, parent=None):
    o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent
    return o
def box(x, y, z, sx, sy, sz, m, r=.02, parent=None, seg=4):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); o = bpy.context.object; o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if r:
        b = o.modifiers.new('b', 'BEVEL'); b.width = min(r, min(sx, sy, sz)*.48); b.segments = seg; b.harden_normals = False
    return add(o, m, True, parent)
def ball(x, y, z, sx, sy, sz, m, rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=1, location=(x, y, z), rotation=rot); o = bpy.context.object; o.scale = (sx, sy, sz); return add(o, m, True, parent)
def torus(x, y, z, R, r, m, rot=(math.pi/2, 0, 0), parent=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=48, minor_segments=16, location=(x, y, z), rotation=rot); return add(bpy.context.object, m, True, parent)
def cone(x, y, z, r1, r2, h, m, rot=(0, 0, 0), parent=None, v=48):
    bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r1, radius2=r2, depth=h, location=(x, y, z), rotation=rot); return add(bpy.context.object, m, True, parent)
def tube(pts, rad, m, parent=None):
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = 1; c.bevel_resolution = 10; c.use_fill_caps = True; c.resolution_u = 24
    s = c.splines.new('BEZIER'); s.bezier_points.add(len(pts)-1)
    for p, q, r in zip(s.bezier_points, pts, rad): p.co = q; p.radius = r; p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('t', c); S.collection.objects.link(o); c.materials.append(m)
    if parent: o.parent = parent
    return o
import glob
FONT = None
def text(t, x, y, z, size, m, parent=None, font=None, rot=(math.pi/2, 0, 0), ext=.002):
    c = bpy.data.curves.new('tx', 'FONT'); c.body = t; c.size = size; c.extrude = ext; c.align_x = 'CENTER'; c.align_y = 'CENTER'
    c.font = font or FONT; c.materials.append(m); o = bpy.data.objects.new('tx', c); o.location = (x, y, z); o.rotation_euler = rot; S.collection.objects.link(o)
    if parent: o.parent = parent
    return o
def empty(x=0, y=0, z=0, rz=0, s=1):
    e = bpy.data.objects.new('e', None); e.location = (x, y, z); e.rotation_euler = (0, 0, rz); e.scale = (s, s, s); S.collection.objects.link(e); return e

def dragon(x, y, z, s=1, rz=0, look='calm', hold=False, card=None):
    P = empty(x, y, z, rz, s)
    # туловище, хвост, крылья
    ball(0, 0, .50, .46, .42, .54, GREEN, parent=P); ball(0, -.13, .47, .33, .32, .42, BELLY, parent=P)
    for i in range(3): torus(0, -.415 - (.018 if i == 1 else 0), .33 + i*.13, 0, .001, BELLY, parent=P)
    tube([(.25, .15, .2), (.7, .2, .12), (.98, .0, .22), (1.02, -.05, .5)], [.2, .15, .1, .03], GREEN, P)
    cone(1.02, -.05, .6, .13, 0, .26, HORN, parent=P)
    for sx in (-1, 1):
        ball(sx*.26, -.22, .1, .2, .28, .12, GREEND, parent=P)
        for k in range(3): ball(sx*.26 + (k-1)*.1, -.46, .08, .045, .06, .045, HORN, parent=P)
        # крыло
        vs = [(0, 0, 0), (.62, .12, .62), (.86, .12, .3), (.68, .1, .18), (.62, .1, -.06), (.42, .08, .02), (.26, .06, -.16)]
        me = bpy.data.meshes.new('w'); me.from_pydata([(sx*a, b, c) for a, b, c in vs], [], [tuple(range(7))]); o = bpy.data.objects.new('w', me); S.collection.objects.link(o); o.location = (sx*.3, .22, .68); o.parent = P; me.materials.append(HORN)
        so = o.modifiers.new('s', 'SOLIDIFY'); so.thickness = .05; so.offset = 0; bv = o.modifiers.new('b', 'BEVEL'); bv.width = .02; bv.segments = 3
        tube([(sx*.28, .24, .66), (sx*.62, .33, 1.02), (sx*.95, .35, 1.32)], [.06, .05, .025], GREEND, P)
        tube([(sx*.9, .34, 1.28), (sx*1.12, .35, 1.16), (sx*1.18, .34, .96)], [.035, .032, .015], GREEND, P)
        # руки
        if hold: tube([(sx*.36, -.12, .74), (sx*.55, -.42, .72), (sx*.46, -.66, .78)], [.13, .115, .11], GREEN, P); ball(sx*.45, -.7, .79, .13, .11, .12, GREEN, parent=P)
        else: tube([(sx*.38, -.12, .74), (sx*.56, -.34, .56), (sx*.32, -.5, .5)], [.12, .11, .1], GREEN, P); ball(sx*.28, -.5, .5, .12, .1, .11, GREEN, parent=P)
    # голова
    H = empty(0, -.06, 1.42); H.parent = P; H.rotation_euler = (.08, 0, -.1 if look == 'side' else 0)
    ball(0, 0, 0, .68, .58, .54, GREEN, parent=H); ball(0, -.4, -.17, .4, .3, .24, mat('muz', '#7BCB95', .45, sss=.25), parent=H)
    for sx in (-1, 1):
        ball(sx*.12, -.675, -.08, .03, .02, .035, GREEND, parent=H)
        if look == 'happy': tube([(sx*.17, -.565, .09), (sx*.275, -.555, .2), (sx*.38, -.49, .09)], [.024, .032, .024], BLK, H)
        else:
            ball(sx*.27, -.475, .13, .135, .09, .165, BLK, rot=(-.15, 0, sx*.35), parent=H); ball(sx*.27 - .035, -.568, .2, .045, .02, .05, WHT, parent=H); ball(sx*.27 + .045, -.565, .08, .02, .012, .02, WHT, parent=H)
        up = {'oops': .06}.get(look, 0)
        tube([(sx*.17, -.475, .425 + up), (sx*.28, -.44, .435 + up*.6), (sx*.39, -.40, .37)], [.016, .022, .012], GREEND, H)
        ball(sx*.47, -.375, -.08, .1, .06, .065, CHEEK, rot=(0, 0, sx*.75), parent=H)
        tube([(sx*.3, .02, .42), (sx*.42, .06, .68), (sx*.36, .1, .92)], [.13, .095, .02], HORN, H)
        for k in range(2): torus(sx*(.36 + .035*k), .04 + .02*k, .55 + .12*k, .105 - .015*k, .014, mat('r%d%d' % (sx, k), '#C97F14', .4), rot=(0, sx*.35, 0), parent=H)
        o = ball(sx*.74, .08, .03, .2, .05, .13, GREEND, rot=(0, -sx*.45, sx*.3), parent=H)
    for k, (yy, zz, r) in enumerate([(-.3, .5, .07), (-.06, .57, .1), (.22, .52, .09)]): cone(0, yy, zz, r, .01, r*2.4, HORN, rot=(.2 - k*.35, 0, 0), parent=H)
    if look == 'happy':
        ball(0, -.655, -.225, .13, .06, .085, mat('mth', '#6B140C', .5), parent=H); ball(0, -.695, -.265, .07, .03, .035, CHEEK, parent=H); box(-.06, -.715, -.165, .035, .02, .035, WHT, .01, H); box(.06, -.715, -.165, .035, .02, .035, WHT, .01, H)
    elif look == 'oops': ball(0, -.69, -.235, .045, .03, .05, mat('mth', '#6B140C', .5), parent=H)
    else: tube([(-.16, -.675, -.2), (0, -.70, -.255), (.16, -.675, -.2)], [.014, .017, .014], INKM, H)
    if card is not None:
        c = box(0, -.8, .62, .86, .03, .92, mat('cardp', '#FFF7E6', .8, emit=.12), .012, P); c.rotation_euler = (-.1, 0, 0)
        if card: text(card, 0, -.822, .62, .62*TX*CTX, INKM, P, rot=(math.pi/2 - .1, 0, 0))
        for sx in (-1, 1): ball(sx*.45, -.8, .62, .1, .1, .12, GREEN, parent=P)
    return P

def drawer(cx, cz, w, h, label, y0, out=0, kind='done', depth=.9, fs=.3, ring=True, cards=6):
    g = empty(0, -out, 0)
    t = .035
    box(cx, y0, cz, w, .07, h, LAC, .022, g)
    # рамка
    if out:
        for s_ in (-1, 1): box(cx + s_*(w/2 - .05), y0 + depth/2, cz - .02, t, depth, h*.86, LACD, .008, g)
        box(cx, y0 + depth/2, cz - h*.42, w - .08, depth, t, INS, .005, g)
        for i in range(cards):
            o = box(cx + random.uniform(-.01, .01), y0 + .1 + i*.1, cz + h*.11 + random.uniform(-.01, .02) + (.07 if i == 1 else 0), w*.78, .014, h*.9, GOLDP if i == 1 else PAPERW, .006, g); o.rotation_euler = (-.12, 0, random.uniform(-.02, .02))
    ls = min(w, h)*.5
    zl = cz + (h*.12 if ring else 0)
    pm = {'done': PAPER, 'due': GOLDP, 'new': LACD}[kind]
    if kind != 'new':
        box(cx, y0 - .04, zl, ls*1.14, .02, ls*1.14, BRASS, .012, g)
    box(cx, y0 - .046, zl, ls, .024, ls, pm, .004, g)
    text(label, cx, y0 - .061, zl, ls*1.0*TX, INKM if kind != 'new' else BRASS, g)
    if ring:
        ball(cx, y0 - .05, cz - h*.24, .03, .03, .03, BRASS, parent=g); torus(cx, y0 - .075, cz - h*.31, .052, .0105, BRASS, rot=(math.pi/2 - .15, 0, 0), parent=g)
    return g

def cabinet(cols, rows, cw, ch, labels, z0=.35, y0=0, outs={}, kinds={}, depth=1.0):
    W = cols*cw + .22; H = rows*ch + .2
    box(0, y0 + depth/2 + .06, z0 + H/2, W, depth, H, INS, .02)
    fr = .1; f = y0 - .015
    for sx in (-1, 1): box(sx*(W/2), y0 + depth/2, z0 + H/2, fr, depth + .1, H + .1, LACD, .03)
    box(0, y0 + depth/2 - .02, z0 + H + .06, W + .42, depth + .3, .13, LAC, .05); box(0, y0 + depth/2, z0 + H - .03, W + .14, depth + .14, .07, LACD, .02)
    box(0, y0 + depth/2, z0, W + .16, depth + .12, .12, LACD, .03)
    for sx in (-1, 1):
        for yy in (y0 + .02, y0 + depth - .05): box(sx*(W/2 - .06), yy, z0/2 - .02, .16, .16, z0, LACD, .04)
    for c in range(cols + 1): box((c - cols/2)*cw, f + .04, z0 + H/2, .03, .06, H, LACD, .008)
    for r in range(rows + 1): box(0, f + .04, z0 + .1 + r*ch, W, .06, .03, LACD, .008)
    for i, l in enumerate(labels):
        r, c = divmod(i, cols)
        drawer((c - (cols-1)/2)*cw, z0 + .1 + (rows - r - .5)*ch, cw - .05, ch - .05, l, f, outs.get(i, 0), kinds.get(i, 'new'))
    return z0 + H + .125

def lamp(x, y, z, power=120, s=1):
    # бумажный фонарь
    P = empty(x, y, z, 0, s)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=33, radius=1, location=(0, 0, 0)); o = bpy.context.object; o.scale = (.42, .42, .36)
    for v in o.data.vertices:
        k = 1 + .025*math.cos(v.co.z*42); v.co.x *= k; v.co.y *= k
    add(o, SHADE, True, P); o.visible_shadow = False
    cone(0, 0, .35, .17, .17, .06, BRASS, parent=P); cone(0, 0, -.35, .17, .17, .06, BRASS, parent=P); cone(0, 0, 2.4, .012, .012, 4, INKM, parent=P)
    tube([(0, 0, -.36), (0, 0, -.62)], [.012, .012], BRASS, P); cone(0, 0, -.72, .05, .03, .22, LAC, parent=P)
    l = bpy.data.lights.new('l', 'POINT'); l.energy = power; l.color = (1, .62, .3); l.shadow_soft_size = .4*s; lo = bpy.data.objects.new('l', l); lo.location = (x, y - .05, z); S.collection.objects.link(lo)
def area(loc, target, size, power, col=(1, .85, .7)):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = power; l.size = size; l.color = col; o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); S.collection.objects.link(o)
def camera(loc, target, lens, shift=(0, 0), w=1170, h=2532):
    c = bpy.data.cameras.new('c'); c.lens = lens; c.sensor_fit = 'VERTICAL'; c.sensor_height = 36; c.shift_x, c.shift_y = shift; o = bpy.data.objects.new('c', c); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); S.collection.objects.link(o); S.camera = o
    S.render.resolution_x = int(w*SCALE); S.render.resolution_y = int(h*SCALE); S.render.resolution_percentage = 100
def room(back=1.6):
    box(0, back + .1, 3, 14, .2, 9, WALL, 0); box(0, -2, -.1, 14, 9, .2, FLOOR, 0)
def world(col, k):
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; b = w.node_tree.nodes['Background']; b.inputs[0].default_value = hexc(col); b.inputs[1].default_value = k
def render(name, transparent=False):
    S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = SAMP; S.cycles.use_denoising = True; S.cycles.max_bounces = 6; S.cycles.use_adaptive_sampling = True; S.cycles.adaptive_threshold = .03
    S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Punchy'; S.render.film_transparent = transparent
    S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'; S.render.filepath = name; bpy.ops.render.render(write_still=True)
