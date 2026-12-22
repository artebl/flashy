# Готовые картинки сайта из рендеров: python pack.py <папка с PNG> <public>
import sys, io, base64
from PIL import Image, ImageEnhance
src, pub = sys.argv[1:3]; out = pub + '/art/1/'
def P(n): return Image.open(f'{src}/{n}.png')
only = sys.argv[3:] or ['hsk', 'en', 'hist', 'soc']
for c in only:
    for k in ('', '-done'):
        im = P(f'room-{c}{k}').convert('RGB').crop((0, 190, 780, 1010))
        im.save(f'{out}room-{c}{k}.avif', quality=66, speed=4); im.save(f'{out}room-{c}{k}.webp', quality=76, method=6)
        if not k:
            b = io.BytesIO(); im.resize((20, 21), Image.LANCZOS).save(b, 'WEBP', quality=40, method=6)
            print(f'html[data-lx="{c}"] {{ --lx-blur: url(data:image/webp;base64,{base64.b64encode(b.getvalue()).decode()}); }}')
            im.crop((110, 130, 540, 560)).resize((240, 240), Image.LANCZOS).save(f'{out}thumb-{c}.webp', quality=80, method=6)
    for k in ('done', 'due', 'new'):
        ImageEnhance.Brightness(P(f'drawer-{c}-{k}')).enhance(1.32).save(f'{out}drawer-{c}-{k}.webp', quality=82, method=6)
for l in ('calm', 'happy', 'oops'):
    P(f'luna-{l}').resize((360, 360), Image.LANCZOS).save(f'{out}luna-{l}.webp', quality=80, method=6)
face = P('luna-happy').crop((60, 60, 470, 470)) if P('luna-happy').width < 700 else P('luna-happy').crop((115, 95, 875, 855))
def icon(n, pad):
    bg = Image.new('RGB', (n * 4, n * 4), '#B3150F'); f = face.resize((int(n * 4 * pad),) * 2, Image.LANCZOS); o = (n * 4 - f.width) // 2
    bg.paste(f, (o, o + n // 6), f); return bg.resize((n, n), Image.LANCZOS)
def png(n, pad, f): icon(n, pad).quantize(200, dither=Image.Dither.FLOYDSTEINBERG).save(f'{pub}/{f}.png', optimize=True)
png(96, 1.05, 'icon-96'); png(192, .98, 'icon-192'); png(180, .9, 'apple-touch-icon'); png(512, .98, 'icon-512'); png(512, .74, 'icon-maskable-512')
