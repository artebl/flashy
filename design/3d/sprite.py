# Дракон на прозрачном фоне: LOOK = calm | happy | oops
exec(open('scene.py').read())
import os
world('#FFD9C0', .55)
dragon(0, 0, 0, 1, .12, look=os.environ['LOOK'])
area((-4, -5, 5), (0, 0, 1), 2.5, 620, (1, .92, .84)); area((4.5, -2, 2), (0, 0, 1), 2, 260, (1, .62, .45)); area((0, -6, .6), (0, 0, 1), 3, 110, (1, .9, .85))
camera((.7, -8, 1.75), (0.02, 0, 1.1), 90, w=1000, h=1000)
render(SHOT, True)
