# Ролик «火 → огонёк»

Процедурная сцена Blender (модуль `bpy`), 10 с, 9:16, 60 к/с. Панда повторяет `public/js/mascots.js`, иероглиф взят из `public/course/strokes/706b.json`.

```sh
pip install bpy==5.3.1 numpy scipy pillow scikit-image OpenEXR   # Python 3.13
node tex.mjs .                                    # текстуры мордочки и ушей (нужен playwright)
python film.py --frames 0:600 --w 1080 --spp 12 --th 4 --out frames
python sound.py                                   # sound.wav
python encode.py frames 60 1 1080 fire.mp4        # папка, к/с, шаг кадров, ширина, файл
```

Для 4K: `--w 2160` (лучше на машине с видеокартой). Рендер продолжается с места остановки: готовые кадры пропускаются.
