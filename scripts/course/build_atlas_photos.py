"""Вырезает карты из PDF-атласов «История России» (6–10 кл.) для кнопки «Показать атлас» у схем ЕГЭ.
Для каждой схемы: список листов (атлас, страницы PDF, рамка обрезки в долях страницы/разворота).
Без рамки картинка обрезается по полям автоматически. Результат: public/course/maps/atlas/<id>-<n>.webp
и public/course/maps/atlas.json (подписи листов).
usage: python3 scripts/course/build_atlas_photos.py [id ...] [--preview DIR]
"""
import json, os, sys, subprocess, tempfile
from PIL import Image, ImageChops

ROOT = os.path.expanduser('~/Downloads/flashy env/история+общ/Атласы История России -20261207')
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'course', 'maps')
DPI = 150
MAXW = 2000

# id: [(класс, [страницы PDF], подпись, рамка (x0, y0, x1, y1) в долях или None)]
SHEETS = {
    'rus-9-11': [(6, [8], 'Атлас 6 кл., с. 6. Образование Древнерусского государства', (0, .08, 1, .74))],
    'rus-svyat': [(6, [9, 10], 'Атлас 6 кл., с. 7. Становление Древнерусского государства при князе Игоре и княгине Ольге', (0, .06, .5, .72)),
                  (6, [9, 10], 'Атлас 6 кл., с. 8. Развитие Древнерусского государства в 957–972 гг.', (.5, .06, 1, .66))],
    'mongols': [(6, [22], 'Атлас 6 кл., с. 20. Монгольское нашествие на Русь в XIII в.', (0, .07, 1, .74))],
    'north-1240': [(6, [24, 25], 'Атлас 6 кл., с. 22–23. Борьба Руси со шведами и немецкими рыцарями в середине XIII в.', (.14, .06, .62, .7))],
    'moscow-rise': [(6, [30], 'Атлас 6 кл., с. 28. Московское княжество и его соседи во второй половине XIV в.', (0, .08, 1, .64)),
                    (6, [32], 'Атлас 6 кл., с. 30. Московское княжество во второй половине XV — первой трети XVI в.', (0, .08, 1, .86))],
    'xvi': [(7, [8], 'Атлас 7 кл., с. 6. Российское государство во второй половине XVI в.', (0, .05, 1, 1)),
            (7, [10], 'Атлас 7 кл., с. 8. Ливонская война', (0, .06, 1, 1))],
    'ermak': [(7, [8], 'Атлас 7 кл., с. 6. Российское государство во второй половине XVI в.', (0, .05, 1, 1)),
              (7, [24, 25], 'Атлас 7 кл., с. 22–23. Рост территории России в XVII в.', (0, .05, 1, .7))],
    'smuta': [(7, [12], 'Атлас 7 кл., с. 10. Начало Смутного времени', (0, .06, 1, .97)),
              (7, [14, 15], 'Атлас 7 кл., с. 12–13. Шведская интервенция. Окончание Смутного времени', (0, .05, 1, .62))],
    'xvii': [(7, [17], 'Атлас 7 кл., с. 15. Народные движения в XVII в.', (0, .06, 1, .78))],
    'peter': [(8, [6], 'Атлас 8 кл., с. 4. Северная война 1700–1721 гг.', (0, .05, 1, 1))],
    'peter-south': [(8, [5], 'Атлас 8 кл., с. 3. Азовские походы', (0, .06, 1, .8)),
                    (8, [7], 'Атлас 8 кл., с. 5. Прутский поход 1711 г.', (0, .48, 1, .8)),
                    (8, [10], 'Атлас 8 кл., с. 8. Персидский поход 1722–1723 гг.', (0, .06, 1, .6))],
    'pugachev': [(8, [15], 'Атлас 8 кл., с. 13. Восстание под предводительством Е. И. Пугачёва', (0, .06, 1, .6))],
    'cath-turk': [(8, [16], 'Атлас 8 кл., с. 14. Русско-турецкая война 1768–1774 гг.', (0, .06, 1, 1)),
                  (8, [18], 'Атлас 8 кл., с. 16. Русско-турецкая война 1787–1791 гг.', (0, .05, 1, .66))],
    'suvorov-1799': [(8, [23], 'Атлас 8 кл., с. 21. Итальянский и Швейцарский походы А. В. Суворова 1799 г.', (0, .06, 1, .55))],
    '1812': [(9, [8, 9], 'Атлас 9 кл., с. 6–7. Отечественная война 1812 г.', (0, .04, 1, 1))],
    '1813': [(9, [12], 'Атлас 9 кл., с. 10. Заграничные походы русской армии', (0, .06, 1, 1))],
    'crimea': [(9, [18], 'Атлас 9 кл., с. 16. Крымская война 1853–1856 гг.', (0, .06, 1, 1))],
    'balkan-1877': [(9, [26], 'Атлас 9 кл., с. 24. Русско-турецкая война 1877–1878 гг.', (0, .06, 1, 1))],
    'asia': [(9, [27], 'Атлас 9 кл., с. 25. Присоединение Средней Азии', (0, .06, 1, .56))],
    'rus-jap': [(9, [32], 'Атлас 9 кл., с. 30. Русско-японская война 1904–1905 гг.', (0, .06, 1, 1))],
    'ww1': [(10, [6, 7], 'Атлас 10 кл., с. 4–5. Россия в Первой мировой войне. Брусиловский прорыв', (0, .05, 1, 1))],
    'civil': [(10, [12], 'Атлас 10 кл., с. 10. Окончание Гражданской войны в России', (0, .06, 1, 1))],
    'ww2-1941': [(10, [22], 'Атлас 10 кл., с. 20. Общий ход военных действий в 1941–1942 гг.', (0, .06, 1, .92))],
    'ww2-turn': [(10, [29], 'Атлас 10 кл., с. 27. Сталинградская битва', (0, .06, 1, .74)),
                 (10, [30], 'Атлас 10 кл., с. 28. Курская битва', (0, .06, 1, .97))],
    'ww2-end': [(10, [24], 'Атлас 10 кл., с. 22. Общий ход военных действий в 1942–1945 гг.', (0, .06, 1, 1))],
}


_cache = {}


def render(cls, pages):
    if (cls, tuple(pages)) in _cache:
        return _cache[(cls, tuple(pages))].copy()
    ims = []
    with tempfile.TemporaryDirectory() as td:
        for p in pages:
            base = os.path.join(td, f'p{p}')
            subprocess.run(['pdftoppm', '-r', str(DPI), '-f', str(p), '-l', str(p), '-png', '-singlefile',
                            os.path.join(ROOT, f'{cls} класс.pdf'), base], check=True)
            ims.append(Image.open(base + '.png').convert('RGB'))
    full = Image.new('RGB', (sum(i.width for i in ims), max(i.height for i in ims)), 'white')
    x = 0
    for im in ims:
        full.paste(im, (x, 0)); x += im.width
    _cache[(cls, tuple(pages))] = full
    return full.copy()


def trim(im):
    """Обрезка белых полей (порог, чтобы не цеплять шум сканирования)."""
    g = ImageChops.difference(im, Image.new('RGB', im.size, 'white')).convert('L').point(lambda v: 255 if v > 40 else 0)
    box = g.getbbox()
    return im.crop(box) if box else im


def main():
    args = sys.argv[1:]
    preview = None
    if '--preview' in args:
        i = args.index('--preview'); preview = args[i + 1]; del args[i:i + 2]
    ids = args or list(SHEETS)
    os.makedirs(os.path.join(OUT, 'atlas'), exist_ok=True)
    meta_path = os.path.join(OUT, 'atlas.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    for mid in ids:
        meta[mid] = []
        for n, (cls, pages, cap, box) in enumerate(SHEETS[mid], 1):
            im = render(cls, pages)
            if box:
                W, H = im.size
                im = im.crop((int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H)))
            if im.width > MAXW:
                im = im.resize((MAXW, round(im.height * MAXW / im.width)), Image.LANCZOS)
            name = f'{mid}-{n}.webp'
            im.save(os.path.join(OUT, 'atlas', name), 'WEBP', quality=72, method=6)
            if preview:
                os.makedirs(preview, exist_ok=True)
                im.save(os.path.join(preview, f'{mid}-{n}.jpg'), quality=70)
            meta[mid].append({'src': f'/course/maps/atlas/{name}', 'w': im.width, 'h': im.height, 'cap': cap})
            print(mid, n, im.size, os.path.getsize(os.path.join(OUT, 'atlas', name)) // 1024, 'KB')
    json.dump({k: meta[k] for k in SHEETS if k in meta}, open(meta_path, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
