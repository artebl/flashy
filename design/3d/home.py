exec(open('scene.py').read())
import os, os as _os
_c = _os.environ.get('COL', '#B3150F,#7E0D0B,#2A0605,#7A1020,#5A0D0B').split(',')
LAC = mat('lac', _c[0], .32, coat=1, coat_r=.06); LACD = mat('lacd', _c[1], .35, coat=1, coat_r=.1); INS = mat('ins', _c[2], .6); WALL = mat('wall', _c[3], .9, bump=18); FLOOR = mat('floor', _c[4], .35, coat=.5, coat_r=.25)
FONT = bpy.data.fonts.load('serif800.ttf')
LB = _os.environ.get('LB', '你 家 国 时 吃 名 去 天 学 书 车 人 水 狗 爱 考').split(); TX = float(_os.environ.get('TX', 1.25))
KIND = {0: 'done', 1: 'due'}
world('#5A1A2A', .25)
room(1.75)
def build(out=.62, top=True):
    t = cabinet(4, 4, .66, .66, LB, z0=.32, outs={1: out} if out else {}, kinds=KIND)
    return t
LOOK = os.environ.get('LOOK', 'calm'); T = float(os.environ.get('T', 0)); CARD = os.environ.get('CARD', '家') or ('家' if T < 1 else ''); DONE = os.environ.get('DONE')
OUT = 0 if DONE else .5
if DONE: KIND[1] = 'done'; KIND[2] = 'due'
t = build(OUT)
D = dragon(-.33, .3, t, .66, .1*(1-T), look=LOOK, hold=not DONE, card=None if DONE else CARD)
# вещи на шкафу
box(-1.13, .5, t + .05, .5, .36, .1, mat('bk1', '#F2B63A', .6), .015); box(-1.1, .5, t + .145, .44, .33, .09, mat('bk2', '#F6E3C0', .7), .015); box(-1.14, .48, t + .23, .46, .34, .08, mat('bk3', '#D8432B', .6), .015)
# ваза с веткой
V = mat('vase', '#F7EBD3', .25, coat=.8); ball(1.12, .5, t + .2, .17, .17, .2, V); cone(1.12, .5, t + .42, .075, .1, .12, V)
tube([(1.12, .5, t + .4), (1.2, .48, t + .8), (1.05, .42, t + 1.15), (1.22, .4, t + 1.5)], [.02, .017, .013, .007], INKM); tube([(1.17, .47, t + .85), (1.4, .44, t + 1.05), (1.5, .42, t + 1.25)], [.013, .01, .005], INKM)
BL = mat('bl', '#FFC2B4', .6, sss=.4)
for (x, z) in [(1.07, 1.12), (1.2, 1.46), (1.12, 1.3), (1.42, 1.08), (1.49, 1.24), (1.2, .85), (1.3, .98)]:
    for a in range(5): ball(x + .045*math.cos(a*1.257), .39, t + z + .045*math.sin(a*1.257), .036, .018, .036, BL)
    ball(x, .37, t + z, .018, .012, .018, HORN)
lamp(1.0, .15, 5.15, 260, .9); lamp(-1.5, .9, 4.72, 110, .5)
area((-4, -5, 6), (0, 0, 2.2), 2.5, 900, (1, .86, .74)); area((4.5, -3, 3), (0, 0, 2), 2.5, 330, (1, .5, .4)); area((0, -7, 1.2), (0, 0, 1.6), 4, 170, (1, .85, .75))
if not DONE:
    pl = bpy.data.lights.new('p', 'POINT'); pl.energy = 14; pl.color = (1, .7, .35); pl.shadow_soft_size = .1; po = bpy.data.objects.new('p', pl); po.location = (-.33, -.2, t + .02); S.collection.objects.link(po)
if DONE:
    globe = empty(.62, .35, t); cone(.62, .35, t + .03, .16, .13, .06, BRASS); cone(.62, .35, t + .1, .02, .02, .12, BRASS); ball(.62, .35, t + .37, .23, .23, .23, mat('sea', '#2C8FC4', .25, coat=1)); torus(.62, .35, t + .37, .265, .014, BRASS, rot=(math.pi/2, .4, 0))
    LAND = mat('land', '#F2D48A', .5); random.seed(2)
    for a, b, w, hh in [(-.5, .35, .1, .07), (-.75, -.15, .05, .1), (.35, .4, .12, .08), (.3, -.1, .06, .09), (-.1, -.6, .07, .04), (.8, .05, .05, .06)]:
        n = Vector((math.sin(a)*math.cos(b), -math.cos(a)*math.cos(b), math.sin(b))); o = ball(.62 + n.x*.224, .35 + n.y*.224, t + .37 + n.z*.224, w, .012, hh, LAND); o.rotation_euler = (n.to_track_quat('-Y', 'Z')).to_euler()
e = T*T*(3 - 2*T); L = lambda a, b: tuple(p + (q_ - p)*e for p, q_ in zip(a, b))
camera(L((1.5, -9.4, 3.5), (-.33, -5.7, 3.75)), L((0, .3, 2.62), (-.33, .3, 2.88)), 44 + 2*e)
S.camera.data.dof.use_dof = True; S.camera.data.dof.aperture_fstop = 2.8 - 2*e; S.camera.data.dof.focus_distance = (S.camera.location - Vector((-.33, 0, t + .6))).length
if __name__ == '__main__': render(SHOT)
