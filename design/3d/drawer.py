# Один широкий ящик: KIND = done | due | new, COL = лак,грань,нутро
exec(open('scene.py').read())
import os
cl = os.environ['COL'].split(','); k = os.environ['KIND']
LAC = mat('lac', cl[0], .4, coat=.5, coat_r=.22); LACD = mat('lacd', cl[1], .4, coat=.4, coat_r=.3); INS = mat('ins', cl[2], .6); MATT = mat('matt', cl[1], .95)
world('#FFE6D6', .35)
w, h = 4, 1
if k == 'due':
    for j in range(5):
        o = box(random.uniform(-.015, .015), .09 + j*.09, .17 + j*.02 + random.uniform(0, .015), w*.9, .013, h*.9, GOLDP if j == 1 else PAPERW, .012); o.rotation_euler = (-.08, 0, random.uniform(-.006, .006))
box(0, 0, 0, w, .12, h, LAC, .04)
pw, ph, px = w*.80, h*.72, -.2
if k != 'new': box(px, -.065, 0, pw + .05, .025, ph + .05, BRASS, .02)
box(px, -.072, 0, pw, .03, ph, {'done': PAPER, 'due': GOLDP, 'new': MATT}[k], .012)
ball(w/2 - .28, -.08, .12, .045, .045, .045, BRASS); torus(w/2 - .28, -.115, -.02, .105, .02, BRASS, rot=(math.pi/2 - .12, 0, 0))
area((-3, -4.5, 4), (0, 0, 0), 1.6, 420, (1, .94, .88)); area((4, -4, -1.5), (0, 0, 0), 2, 90, (1, .85, .75))
top = .28 if k == 'due' else 0
camera((0, -14, 1.1 + top/2), (0, 0, top/2), 36*14.04/(1.04 + top), w=1200, h=int(1200*(1.04 + top)/4.06))
render(SHOT, True)
