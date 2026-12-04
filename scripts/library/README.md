# Каталог готовых наборов

`build_library.py` собирает `public/library/` (наборы, `index.json`, `credits.json`, картинки OpenMoji).
Сайт отдаёт эти файлы как есть; набор копируется в базу при первом открытии (`POST /api/catalog/:slug/open`)
и обновляется на месте, когда меняется `version`.

## Источники

| Курс | Источник | Лицензия |
|---|---|---|
| Английский A1–C1 | [propush/sloveli-wordlist](https://github.com/propush/sloveli-wordlist) `library_v3.json` (уровни CEFR-J/Octanove) | CC BY-SA |
| Примеры к английскому | [Tatoeba](https://tatoeba.org) через [0xFEE1DEAD/tatoeba_rus_to_eng](https://github.com/0xFEE1DEAD/tatoeba_rus_to_eng) | CC BY 2.0 FR |
| Китайский HSK 1–6 | [yungscientist/hanyu-screensaver](https://github.com/yungscientist/hanyu-screensaver) `Resources/words.json` (БКРС) | БКРС: свободная лицензия |
| Переводы HSK | [LiudmilaLV/json_hsk](https://github.com/LiudmilaLV/json_hsk) `hsk.json` | не указана |
| Иконки | [OpenMoji 17](https://openmoji.org) (npm `openmoji`) | CC BY-SA 4.0 |
| ЕГЭ история и обществознание | Русская Википедия (вступления статей, изображения Wikimedia Commons) | CC BY-SA 4.0 / лицензии файлов |

Списки тем ЕГЭ лежат в `history.txt` и `social.txt` (формат описан в начале `build_library.py`).

## Пересборка

```sh
python3 scripts/library/tatoeba_pick.py rus_eng.tsv library_v3.json tatoeba_en.json
python3 -I scripts/library/build_library.py \
  --sloveli library_v3.json --bkrs words.json --jsonhsk hsk.json \
  --openmoji node_modules/openmoji --wiki wiki.json --tatoeba tatoeba_en.json \
  --out public/library
```

`wiki.json` это выгрузка Wikipedia API (extracts + pageimages + imageinfo) для заголовков из `history.txt` и `social.txt`.
