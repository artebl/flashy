#!/usr/bin/env python3
"""
Собирает готовые наборы карточек (public/library/) из открытых источников.

Запуск (пути к скачанным источникам передаются аргументами):

  python3 -I scripts/library/build_library.py \
      --sloveli   path/to/sloveli-wordlist/library_v3.json \
      --bkrs      path/to/hanyu-screensaver/Resources/words.json \
      --jsonhsk   path/to/json_hsk/hsk.json \
      --openmoji  path/to/openmoji-package \
      --wiki      path/to/wiki.json \
      [--tatoeba  path/to/tatoeba_en.json] \
      --out       public/library

Откуда что берётся — в scripts/library/README.md и на странице «Источники» в приложении.
"""
import argparse
import csv
import hashlib
import json
import math
import os
import re
import shutil
import sys
import unicodedata
from collections import Counter, OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))

# ------------------------------------------------------------------ helpers


def chunks_even(items, max_size):
    """Делит список на части почти равного размера, каждая не больше max_size."""
    if not items:
        return []
    n = math.ceil(len(items) / max_size)
    size = math.ceil(len(items) / n)
    return [items[i:i + size] for i in range(0, len(items), size)]


def strip_stress(s):
    s = unicodedata.normalize('NFD', s)
    s = s.replace('́', '').replace('̀', '')
    return unicodedata.normalize('NFC', s)


def cap(s):
    return s[:1].upper() + s[1:] if s else s


def trim(s, n):
    s = s.strip()
    if len(s) <= n:
        return s
    cut = s[:n].rsplit(' ', 1)[0].rstrip(',;:—–- ')
    return cut + '…'


# ------------------------------------------------------------------ OpenMoji

class Emoji:
    """Подбор иконок OpenMoji (CC BY-SA 4.0) для конкретных слов."""

    # Значение слова (ключ Sloveli) → подпись эмодзи OpenMoji, где точного совпадения нет.
    ALIASES = {
        'apple_n': 'red apple', 'car_n': 'automobile', 'book_n': 'closed book', 'tree_n': 'deciduous tree',
        'flower_n': 'blossom', 'money_n': 'money bag', 'computer_n': 'desktop computer', 'clock_n': 'mantelpiece clock',
        'shoe_n': 'running shoe', 'hat_n': 'top hat', 'cake_n': 'shortcake', 'coffee_n': 'hot beverage',
        'tea_n': 'teacup without handle', 'milk_n': 'glass of milk', 'cheese_n': 'cheese wedge', 'rain_n': 'cloud with rain',
        'snow_n': 'snowflake', 'moon_n': 'crescent moon', 'heart_n': 'red heart', 'sea_n': 'water wave',
        'beach_n': 'beach with umbrella', 'island_n': 'desert island', 'shirt_n': 't-shirt', 'letter_n': 'envelope',
        'map_n': 'world map', 'football_n': 'soccer ball', 'music_n': 'musical note', 'gift_n': 'wrapped gift',
        'present_n': 'wrapped gift', 'party_n': 'party popper', 'doctor_n': 'health worker', 'police_n': 'police officer',
        'plane_n': 'airplane', 'airplane_n': 'airplane', 'phone_n': 'mobile phone', 'bike_n': 'bicycle', 'water_n': 'droplet',
        'boat_n': 'sailboat', 'hand_n': 'raised hand', 'face_n': 'grinning face', 'wine_n': 'wine glass', 'beer_n': 'beer mug',
        'rice_n': 'cooked rice', 'soup_n': 'pot of food', 'orange_n_fruit': 'tangerine', 'grape_n': 'grapes',
        'strawberry_n': 'strawberry', 'cherry_n': 'cherries', 'chocolate_n': 'chocolate bar', 'sugar_n': 'candy',
        'tv_n': 'television', 'film_n': 'film frames', 'movie_n': 'film frames', 'photo_n': 'camera', 'game_n': 'video game',
        'bag_n': 'handbag', 'suitcase_n': 'luggage', 'skirt_n': 'dress', 'sock_n': 'socks', 'glove_n': 'gloves',
        'airport_n': 'airplane departure', 'library_n': 'books', 'museum_n': 'classical building', 'city_n': 'cityscape',
        'village_n': 'houses', 'road_n': 'motorway', 'bridge_n': 'bridge at night', 'restaurant_n': 'fork and knife with plate',
        'shop_n': 'convenience store', 'office_n': 'office building', 'garden_n': 'potted plant', 'forest_n': 'evergreen tree',
        'river_n': 'water wave', 'lake_n': 'water wave', 'wind_n': 'wind face', 'storm_n': 'cloud with lightning and rain',
        'earth_n': 'globe showing Europe-Africa', 'world_n': 'globe showing Europe-Africa', 'planet_n': 'ringed planet',
        'sky_n': 'sun behind cloud', 'weather_n': 'sun behind cloud', 'hair_n': 'person: blond hair', 'nail_n': 'nail polish',
        'medicine_n': 'pill', 'blood_n': 'drop of blood', 'tired_adj': 'tired face', 'happy_adj': 'grinning face with smiling eyes',
        'sad_adj': 'crying face', 'angry_adj': 'angry face', 'hot_adj': 'hot face', 'cold_adj': 'cold face',
        'sick_adj': 'face with thermometer', 'red_adj': 'red circle', 'blue_adj': 'blue circle', 'green_adj': 'green circle',
        'yellow_adj': 'yellow circle', 'orange_adj': 'orange circle', 'purple_adj': 'purple circle', 'brown_adj': 'brown circle',
        'black_adj': 'black circle', 'white_adj': 'white circle', 'pink_adj': 'pink heart', 'grey_adj': 'grey heart',
        'gray_adj': 'grey heart', 'cricket_n': 'cricket game', 'sport_n': 'soccer ball', 'swim_v': 'person swimming',
        'run_v': 'person running', 'sleep_v': 'sleeping face', 'read_v': 'open book', 'write_v': 'writing hand',
        'dance_v': 'woman dancing', 'sing_v': 'microphone', 'cry_v': 'loudly crying face', 'laugh_v': 'face with tears of joy',
        'smile_v': 'slightly smiling face', 'eat_v': 'fork and knife', 'drink_v': 'cup with straw', 'snow_v': 'snowflake',
        'rain_v': 'cloud with rain', 'cook_v': 'cooking', 'walk_v': 'person walking', 'climb_v': 'person climbing',
        'ski_v': 'skier', 'idea_n': 'light bulb', 'time_n': 'hourglass done', 'birthday_n': 'birthday cake',
        'christmas_n': 'Christmas tree', 'winter_n': 'snowman', 'summer_n': 'sun', 'autumn_n': 'fallen leaf',
        'spring_n_season': 'cherry blossom', 'night_n': 'night with stars', 'morning_n': 'sunrise', 'week_n': 'calendar',
        'month_n': 'calendar', 'year_n': 'calendar', 'email_n': 'e-mail', 'internet_n': 'globe with meridians',
        'police officer_n': 'police officer', 'nurse_n': 'health worker', 'king_n': 'crown', 'queen_n': 'crown',
        'soldier_n': 'military helmet', 'army_n': 'military helmet', 'gold_n': '1st place medal', 'prize_n': 'trophy',
        'medal_n': 'sports medal', 'lock_n': 'locked', 'light_n': 'light bulb', 'lamp_n': 'light bulb', 'candle_n': 'candle',
        'box_n': 'package', 'plant_n': 'potted plant', 'leaf_n': 'leaf fluttering in wind', 'grass_n': 'herb', 'seed_n': 'seedling',
        'fruit_n': 'red apple', 'vegetable_n': 'carrot', 'meat_n': 'cut of meat', 'salad_n': 'green salad', 'juice_n': 'beverage box',
        'honey_n': 'honey pot', 'nut_n': 'peanuts', 'corn_n': 'ear of corn', 'pepper_n': 'hot pepper', 'cucumber_n': 'cucumber',
        'kitchen_n': 'cooking', 'bath_n': 'bathtub', 'bathroom_n': 'bathtub', 'sofa_n': 'couch and lamp', 'table_n': 'chair',
        'towel_n': 'roll of paper', 'plate_n': 'fork and knife with plate', 'knife_n': 'kitchen knife', 'fork_n': 'fork and knife',
        'cup_n': 'hot beverage', 'bottle_n': 'bottle with popping cork', 'glass_n': 'tumbler glass', 'toy_n': 'teddy bear',
        'ball_n': 'soccer ball', 'piano_n': 'musical keyboard', 'song_n': 'musical notes', 'painting_n': 'framed picture',
        'picture_n': 'framed picture', 'art_n': 'artist palette', 'theatre_n': 'performing arts', 'theater_n': 'performing arts',
        'newspaper_n': 'newspaper', 'magazine_n': 'newspaper', 'diary_n': 'notebook', 'paper_n': 'page facing up',
        'school_n': 'school', 'university_n': 'graduation cap', 'exam_n': 'memo', 'homework_n': 'memo', 'lesson_n': 'books',
        'science_n': 'microscope', 'medicine_n_drug': 'pill', 'heart attack_n': 'anatomical heart', 'virus_n': 'microbe',
        'tooth_n': 'tooth', 'teeth_n': 'tooth', 'muscle_n': 'flexed biceps', 'arm_n': 'flexed biceps', 'finger_n': 'backhand index pointing up',
        'thumb_n': 'thumbs up', 'baby_n': 'baby', 'grandmother_n': 'old woman', 'grandfather_n': 'old man', 'mother_n': 'woman',
        'father_n': 'man', 'brother_n': 'boy', 'sister_n': 'girl', 'son_n': 'boy', 'daughter_n': 'girl', 'friend_n': 'people hugging',
        'couple_n': 'couple with heart', 'wife_n': 'woman', 'husband_n': 'man', 'bride_n': 'person with veil', 'cowboy_n': 'cowboy hat face',
        'sheep_n': 'ewe', 'animal_n': 'paw prints', 'insect_n': 'bug', 'bee_n': 'honeybee', 'ant_n': 'ant', 'shark_n': 'shark',
        'whale_n': 'spouting whale', 'dolphin_n': 'dolphin', 'penguin_n': 'penguin', 'camel_n': 'two-hump camel', 'zebra_n': 'zebra',
        'giraffe_n': 'giraffe', 'kangaroo_n': 'kangaroo', 'parrot_n': 'parrot', 'squirrel_n': 'chipmunk', 'dinosaur_n': 'sauropod',
        'dragon_n': 'dragon', 'unicorn_n': 'unicorn', 'cloud_n': 'cloud', 'volcano_n': 'volcano', 'wave_n': 'water wave',
        'fire_n': 'fire', 'smoke_n': 'dashing away', 'earthquake_n': 'house', 'snowman_n': 'snowman', 'temperature_n': 'thermometer',
        'thermometer_n': 'thermometer', 'trash_n': 'wastebasket', 'rubbish_n': 'wastebasket', 'garbage_n': 'wastebasket',
        'recycle_v': 'recycling symbol', 'tool_n': 'hammer and wrench', 'screw_n': 'nut and bolt', 'nail_n_metal': 'nut and bolt',
        'magnet_n': 'magnet', 'telescope_n': 'telescope', 'microscope_n': 'microscope', 'compass_n': 'compass', 'globe_n': 'globe with meridians',
        'flag_n': 'white flag', 'passport_n': 'passport control', 'tax_n': 'money with wings', 'price_n': 'label',
        'dollar_n': 'dollar banknote', 'euro_n': 'euro banknote', 'bill_n_money': 'receipt', 'card_n': 'credit card',
    }
    # Значения, где точное совпадение с подписью эмодзи было бы неверным.
    EXCLUDE = {'bat_n', 'mate_n', 'seal_n', 'link_n', 'gear_n', 'information_n', 'cancer_n', 'copyright_n', 'customs_n',
               'construction_n', 'hole_n', 'bank_n_sloping_land', 'guard_n', 'warning_n', 'ram_n', 'fly_n', 'bug_n',
               'cooking_n', 'label_n', 'thread_n', 'shield_n', 'turkey_n', 'person_n', 'kiss_n', 'seat_n', 'wood_n',
               'rock_n', 'fog_n', 'foggy_adj', 'ice_n', 'star_n', 'family_n', 'motorway_n', 'fairy_n', 'ghost_n'}

    def __init__(self, pkg_dir):
        self.dir = pkg_dir
        self.by_ann = {}
        self.authors = {}
        with open(os.path.join(pkg_dir, 'data', 'openmoji.csv'), encoding='utf-8') as f:
            for r in csv.DictReader(f):
                if r['skintone'] or r['group'] in ('flags', 'extras-unicode', 'extras-openmoji', 'component'):
                    continue
                a = r['annotation'].lower()
                self.by_ann.setdefault(a, r['hexcode'])
                self.authors[r['hexcode']] = r['openmoji_author']
        self.used = set()

    def hex_for(self, annotation):
        return self.by_ann.get(annotation.lower())

    def for_sense(self, key, term, pos):
        if key in self.EXCLUDE:
            return None
        if key in self.ALIASES:
            return self.hex_for(self.ALIASES[key])
        # Точное совпадение только для основного значения существительного.
        if pos == 'noun' and re.fullmatch(r'[a-z_]+_n', key):
            return self.hex_for(term)
        return None

    def url(self, hexcode):
        if not hexcode:
            return ''
        self.used.add(hexcode)
        return f'/library/img/openmoji/{hexcode}.svg'

    def copy_used(self, out_dir):
        dst = os.path.join(out_dir, 'img', 'openmoji')
        os.makedirs(dst, exist_ok=True)
        for h in sorted(self.used):
            shutil.copyfile(os.path.join(self.dir, 'color', 'svg', h + '.svg'), os.path.join(dst, h + '.svg'))


# ------------------------------------------------------------------ English

TOPICS_RU = OrderedDict([
    ('people_family', 'Люди и семья'), ('home_things', 'Дом и вещи'), ('food_drink', 'Еда и напитки'),
    ('city_transport', 'Город и транспорт'), ('nature_weather', 'Природа и погода'), ('body_health', 'Тело и здоровье'),
    ('time_calendar', 'Время и календарь'), ('numbers', 'Числа и количество'), ('work_study', 'Работа и учёба'),
    ('common_verbs', 'Частые глаголы'), ('common_adjectives', 'Прилагательные и цвета'), ('pronouns', 'Местоимения и вопросы'),
    ('other', 'Разное'),
])
LEVELS_EN = OrderedDict([
    ('A1', ('A1 — начальный', 'С нуля: самые нужные слова для простых фраз о себе, семье, доме и покупках.')),
    ('A2', ('A2 — элементарный', 'Повседневные темы: путешествия, работа, здоровье, свободное время.')),
    ('B1', ('B1 — средний', 'Слова, чтобы свободно говорить о жизни, учёбе и работе и понимать простые тексты.')),
    ('B2', ('B2 — выше среднего', 'Лексика для беглого общения, новостей, фильмов и экзаменов вроде ЕГЭ.')),
    ('C1', ('C1 — продвинутый', 'Точная и выразительная лексика для академических и профессиональных текстов.')),
])
RU_NOTE = {'pf': 'сов.', 'pl': 'мн.', 'g': None}


def ru_definition(t):
    s = t['term']
    extra = []
    for item in (t.get('note') or '').split(';'):
        if ':' not in item:
            continue
        k, v = [x.strip() for x in item.split(':', 1)]
        if k == 'pf':
            extra.append('сов. ' + v)
        elif k == 'pl' and v != 'pl':
            extra.append('мн. ' + v)
    if t.get('sense_note'):
        note = t['sense_note'].strip().rstrip('.')
        if note[:1].isupper() and not note[1:2].isupper():
            note = note[0].lower() + note[1:]
        extra.append(note)
    if extra:
        s += ' (' + '; '.join(extra) + ')'
    return s


def build_english(args, emoji, tatoeba):
    data = json.load(open(args.sloveli, encoding='utf-8'))
    entries = [e for e in data['entries'] if e['level'] in LEVELS_EN and e['terms']['en']['status'] == 'ok'
               and e['terms']['ru']['status'] != 'quarantined']
    entries.sort(key=lambda e: e['rank'])
    groups = []
    sets = []
    stats = Counter()
    for lv, (lv_title, lv_desc) in LEVELS_EN.items():
        by_topic = OrderedDict((t, []) for t in TOPICS_RU)
        for e in entries:
            if e['level'] != lv:
                continue
            t = e['topic']
            t = {'colours': 'common_adjectives', 'question_words': 'pronouns'}.get(t, t)
            by_topic[t].append(e)
        # Маленькие темы вливаются в «Разное».
        for t in list(by_topic):
            if t != 'other' and 0 < len(by_topic[t]) < 12:
                by_topic['other'] = by_topic[t] + by_topic['other']
                by_topic[t] = []
        by_topic['other'].sort(key=lambda e: e['rank'])
        gsets = []
        for t, items in by_topic.items():
            parts = chunks_even(items, 40)
            for i, part in enumerate(parts):
                slug = f'en-{lv.lower()}-{t.replace("_", "-")}' + (f'-{i + 1}' if len(parts) > 1 else '')
                title = f'Английский {lv} · {TOPICS_RU[t]}' + (f' ({i + 1}/{len(parts)})' if len(parts) > 1 else '')
                cards = []
                for e in part:
                    en, ru = e['terms']['en'], e['terms']['ru']
                    term = en['term']
                    note = en.get('note') or ''
                    ex_lines = []
                    m = re.search(r'past:\s*([^;]+)', note)
                    if m:
                        ex_lines.append('Формы: ' + term + ' — ' + m.group(1).strip().replace(', ', ' — '))
                    m = re.search(r'pl:\s*([^;]+)', note)
                    if m:
                        ex_lines.append('Мн. ч.: ' + m.group(1).strip())
                    ex = tatoeba.get(e['key'])
                    if ex:
                        ex_lines.append(ex[1] + ' — ' + ex[2])
                        stats['examples'] += 1
                    img = emoji.url(emoji.for_sense(e['key'], term, e['pos']))
                    if img:
                        stats['images'] += 1
                    cards.append({'term': term, 'definition': ru_definition(ru), 'example': '\n'.join(ex_lines), 'image': img})
                desc = f'{lv_title}. Тема «{TOPICS_RU[t]}»: {len(cards)} слов с переводом, примерами и картинками.'
                sets.append({'slug': slug, 'title': title, 'description': desc, 'termLang': 'en', 'defLang': 'ru', 'cards': cards,
                             'credits': []})
                gsets.append(slug)
                stats['cards'] += len(cards)
        groups.append({'title': lv_title, 'description': lv_desc, 'sets': gsets})
    course = {
        'id': 'english', 'title': 'Английский язык', 'icon': '🇬🇧',
        'description': 'Около 4 700 слов по уровням A1–C1 (от нуля до продвинутого), разбитых по темам. '
                       'У каждого слова перевод, формы неправильных глаголов, пример из Tatoeba и картинка, где она помогает.',
        'groups': groups,
        'sources': [
            'Слова и уровни: CEFR-J Wordlist 1.5 (Ёсида Тоно, Токийский университет иностранных языков) и Octanove Vocabulary Profile C1 (CC BY-SA 4.0)',
            'Переводы: Sloveli word list v3 (github.com/propush/sloveli-wordlist, CC BY-SA 4.0), на основе переводов из Викисловаря',
            'Примеры: Tatoeba (tatoeba.org, CC BY 2.0 FR)',
            'Картинки: OpenMoji (openmoji.org, CC BY-SA 4.0)',
        ],
    }
    print('english', dict(stats), 'sets', len(sets), file=sys.stderr)
    return course, sets


# ------------------------------------------------------------------ Chinese

HSK_DESC = {
    1: ('HSK 1 — первые 150 слов', 'Самый старт (≈A1): приветствия, числа, семья, время, еда.'),
    2: ('HSK 2 — ещё 150 слов', 'Простые бытовые фразы (≈A1–A2).'),
    3: ('HSK 3 — 300 слов', 'Повседневное общение на базовые темы (≈A2–B1).'),
    4: ('HSK 4 — 600 слов', 'Свободные разговоры на знакомые темы (≈B1–B2).'),
    5: ('HSK 5 — 1 300 слов', 'Газеты, фильмы, речь на сложные темы (≈B2–C1).'),
    6: ('HSK 6 — 2 500 слов', 'Свободное понимание письменной и устной речи (≈C1).'),
}


def clean_ru_meanings(lst):
    out = []
    for m in lst:
        m = re.sub(r'\s+', ' ', m).strip(' ,;')
        m = re.sub(r'(\D)\d\)\s*', r'\1; ', m)  # «аллегория2) пример» → «аллегория; пример»
        m = re.sub(r'\(сч[её]т?\.?\s*(?:сл\.|слово)[^)]*\)', '', m).strip(' ,;')
        if m and m not in out:
            out.append(m)
    return out


def classifier(lst):
    for m in lst:
        g = re.search(r'\((сч[её]т?\.?\s*(?:сл\.|слово)[^)]*)\)', m)
        if g:
            return re.sub(r'сч[её]т?\.?\s*(?:сл\.|слово)', 'сч. слово', g.group(1))
    return ''


def build_chinese(args, emoji):
    bk = json.load(open(args.bkrs, encoding='utf-8'))['systems']['hsk2']
    jh = {}
    for x in json.load(open(args.jsonhsk, encoding='utf-8')):
        jh.setdefault(x['hanzi'], x)
    easy_chars = set()
    for lv in '1234':
        for w in bk[lv]:
            easy_chars.update(w['w'])
    groups, sets, stats = [], [], Counter()
    seen = set()
    for lv in range(1, 7):
        words = []
        for w in bk[str(lv)]:
            key = (w['w'], w['p'])
            if key in seen:
                continue
            seen.add(key)
            words.append(w)
        gsets = []
        parts = chunks_even(words, 50)
        start = 1
        for i, part in enumerate(parts):
            cards = []
            for w in part:
                j = jh.get(w['w'])
                rus = (j or {}).get('translations', {}).get('rus') or []
                meanings = clean_ru_meanings(rus)[:3]
                if not meanings:
                    meanings = [trim(m, 90) for m in clean_ru_meanings(w.get('m', []))[:2]]
                    stats['bkrs_meanings'] += 1
                cl = classifier(rus)
                definition = w['p'] + '\n' + '; '.join(meanings) + (f'\n({cl})' if cl else '')
                # Пример из БКРС: содержит слово, короткий и из простых иероглифов.
                best = None
                for zh, py, ru in w.get('e', []):
                    if w['w'] not in zh or not ru or len(zh) < 3 or len(zh) > 16:
                        continue
                    score = sum(ch in easy_chars or ch in w['w'] for ch in zh if '一' <= ch <= '鿿') / max(1, len(zh))
                    if best is None or score > best[0]:
                        best = (score, zh, py, ru)
                example = ''
                if best and best[0] >= 0.6:
                    example = f'{best[1]}\n{best[2]}\n{cap(best[3])}'
                    stats['examples'] += 1
                img = ''
                eng = (j or {}).get('translations', {}).get('eng') or []
                if eng:
                    g = eng[0].lower().strip()
                    if not g.startswith('to ') and not g.startswith('cl:'):
                        hx = emoji.hex_for(g)
                        if hx and g not in ('person', 'information', 'star', 'ice', 'kiss', 'bat', 'link', 'construction', 'ghost', 'fairy', 'warning', 'family'):
                            img = emoji.url(hx)
                            stats['images'] += 1
                cards.append({'term': w['w'], 'definition': definition, 'example': example, 'image': img})
            end = start + len(part) - 1
            slug = f'zh-hsk{lv}-{i + 1}'
            title = f'Китайский HSK {lv} · часть {i + 1} (слова {start}–{end})'
            desc = f'{HSK_DESC[lv][0]}. Иероглиф на лицевой стороне, на обороте пиньинь, перевод и пример.'
            sets.append({'slug': slug, 'title': title, 'description': desc, 'termLang': 'zh', 'defLang': 'ru', 'cards': cards, 'credits': []})
            gsets.append(slug)
            stats['cards'] += len(cards)
            start = end + 1
        groups.append({'title': HSK_DESC[lv][0], 'description': HSK_DESC[lv][1], 'sets': gsets})
    course = {
        'id': 'chinese', 'title': 'Китайский язык', 'icon': '🇨🇳',
        'description': 'Все 5 000 слов экзамена HSK 1–6 (от нуля до ≈C1) в порядке уровней. '
                       'На обороте пиньинь, перевод, счётное слово и пример с пиньинем и переводом.',
        'groups': groups,
        'sources': [
            'Список слов HSK 2.0 (уровни 1–6) и пиньинь: github.com/clem109/hsk-vocabulary через github.com/yungscientist/hanyu-screensaver',
            'Переводы: github.com/LiudmilaLV/json_hsk (по материалам chineseplus.club); где их нет — словарь 大БКРС (bkrs.info)',
            'Примеры с пиньинем и переводом: 大БКРС (bkrs.info) через github.com/yungscientist/hanyu-screensaver',
            'Картинки: OpenMoji (openmoji.org, CC BY-SA 4.0)',
        ],
    }
    print('chinese', dict(stats), 'sets', len(sets), file=sys.stderr)
    return course, sets


# ------------------------------------------------------------------ Wikipedia (ЕГЭ)

ABBR_END = re.compile(r'(?:\b[А-ЯЁA-Z]|\bг|\bгг|\bвв|\bв|\bт|\bе|\bн|\bэ|\bлат|\bгреч|\bнем|\bангл|\bфр|\bдр|\bрус|\bст|\bсм|\bим|\bок|\bр|\bкон|\bнач|\bпр|\bтыс|\bмлн|\bмлрд|\bруб)\.$')


def sentences(text):
    out, buf = [], ''
    for part in re.split(r'(?<=[.!?…])\s+(?=[А-ЯЁA-Z«"0-9])', text):
        buf = (buf + ' ' + part).strip() if buf else part
        if ABBR_END.search(buf):
            continue
        out.append(buf)
        buf = ''
    if buf:
        out.append(buf)
    return out


def split_dash(par):
    """Делит первый абзац статьи на «заголовок» и определение по тире вне скобок."""
    depth = 0
    dashes = []
    for i, ch in enumerate(par):
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth = max(0, depth - 1)
        elif depth == 0 and ch in '—―' and par[i - 1:i] == ' ':
            dashes.append(i)
    if dashes:
        # «Иван IV, в постриге — Иона (1530—1584) — государь…»: главное тире стоит после скобок.
        after_paren = [i for i in dashes if par[:i].rstrip().endswith(')') and i < 500 and '. ' not in par[:i]]
        i = after_paren[0] if after_paren and '(' not in par[:dashes[0]] else dashes[0]
        return par[:i].strip(), par[i + 1:].strip()
    # Без тире: «Имя (годы жизни) кто такой…» — определение после первой скобки.
    m = re.match(r'^([^()]{2,80}\((?:[^()]|\([^()]*\))*\))\s+(.+)$', par)
    if m:
        return m.group(1), m.group(2)
    return '', par


def wiki_definition(extract, max_len=260, min_len=70):
    pars = [re.sub(r'\s+', ' ', x).replace(' ,', ',').strip() for x in strip_stress(extract).split('\n') if x.strip()]
    head, rest = '', pars[0] if pars else ''
    for par in pars:
        h, r = split_dash(par)
        if h:
            head, rest = h, r
            break
    ss = sentences(rest)
    if not ss:
        return head, ''
    d = ss[0]
    if len(d) < min_len and len(ss) > 1:
        d += ' ' + ss[1]
    d = re.sub(r'^(это|—)\s+', '', d.strip())
    d = trim(d, max_len)
    if d.count('(') > d.count(')'):
        d = d[:d.rindex('(')].rstrip(' ,;') + '.'
    if d.endswith(':'):
        d = re.split(r',\s(?=[^,]*$)', d[:-1])[0].rstrip(' ,;') + '.'
    return head, cap(d)


def life_years(head):
    inner = re.findall(r'\(([^()]*(?:\([^()]*\)[^()]*)*)\)', head)
    for s in inner:
        s = re.sub(r'\[[^\]]*\]', '', s)
        ys = re.findall(r'(?<!\d)(\d{3,4})(?!\d)', s)
        ys = [y for y in ys if 800 <= int(y) <= 2030]
        if len(ys) >= 2:
            return f'{ys[0]}–{ys[-1]}'
        if len(ys) == 1 and ('род' in s or 'р.' in s):
            return f'род. {ys[0]}'
    return ''


class Wiki:
    def __init__(self, path):
        d = json.load(open(path, encoding='utf-8'))
        self.W, self.IMG = d['W'], d['IMG']

    def get(self, title):
        return self.W.get(title.split('#')[0])

    def image(self, title, allow_svg=False):
        p = self.get(title)
        if not p or not p.get('img'):
            return None
        f = p['img']
        if not allow_svg and (f.lower().endswith('.svg') or re.search(r'map|карта|locator|flag|флаг|coat_of_arms|герб|seal|logo|логотип|emblem|эмблем', f, re.I)):
            return None
        meta = self.IMG.get(f)
        if not meta or not meta.get('thumb'):
            return None
        lic = meta.get('lic') or ''
        if not re.search(r'public domain|общественное достояние|cc|fal|gfdl|no restrictions|attribution', lic, re.I):
            return None
        url = re.sub(r'\?.*$', '', meta['thumb'])
        credit = {'image': url, 'file': f, 'page': meta.get('page', ''), 'author': meta.get('artist', ''), 'license': lic,
                  'article': p['title']}
        return url, credit


def parse_list(path):
    sections, cur = [], None
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('@'):
            sid, title = line[1:].split('|', 1)
            cur = {'id': sid, 'title': title, 'items': []}
            sections.append(cur)
            continue
        cur['items'].append(line.split('|'))
    return sections


def year_in(label, text):
    ys = re.findall(r'\d{3,4}', label)
    return all(y in text for y in ys[:1])


def build_history(args, wiki):
    sections = parse_list(os.path.join(HERE, 'history.txt'))
    groups, sets, stats, warn = [], [], Counter(), []
    kinds = [('D', 'Даты'), ('P', 'Личности'), ('T', 'Термины'), ('C', 'Культура')]
    for n, sec in enumerate(sections, 1):
        gsets = []
        for kind, kind_title in kinds:
            cards, credits = [], []
            for it in sec['items']:
                if it[0] != kind:
                    continue
                if kind == 'D':
                    _, year, label, art = it
                    p = wiki.get(art)
                    if p and not year_in(year, strip_stress(p['ex'])):
                        warn.append(f'дата {year} не найдена в статье «{art}»')
                    im = wiki.image(art)
                    card = {'term': year, 'definition': label, 'example': '', 'image': ''}
                else:
                    art, label = it[1], it[2]
                    custom = it[3] if len(it) > 3 else ''
                    p = wiki.get(art)
                    if custom:
                        im = wiki.image(art)
                        cards.append({'term': label, 'definition': custom, 'example': '', 'image': im[0] if im else ''})
                        if im:
                            credits.append(im[1])
                        continue
                    if not p:
                        warn.append(f'нет статьи «{art}»')
                        continue
                    head, d = wiki_definition(p['ex'], max_len=300 if kind == 'C' else 260, min_len=200 if kind == 'C' else 70)
                    if not head:
                        warn.append(f'нет тире в начале статьи «{art}»: {d[:80]}')
                    if not d:
                        warn.append(f'пустое определение «{art}»')
                        continue
                    if kind == 'P':
                        yrs = life_years(head)
                        d = d + (f'\nГоды жизни: {yrs}' if yrs else '')
                    im = wiki.image(art)
                    card = {'term': label, 'definition': d, 'example': '', 'image': ''}
                if im and kind in ('P', 'C', 'D', 'T'):
                    card['image'] = im[0]
                    credits.append(im[1])
                    stats['images'] += 1
                cards.append(card)
            if not cards:
                continue
            parts = chunks_even(cards, 45)
            for i, part in enumerate(parts):
                slug = f'ege-hist-{n:02d}-{kind.lower()}' + (f'-{i + 1}' if len(parts) > 1 else '')
                title = f'ЕГЭ история · {sec["title"]} · {kind_title}' + (f' ({i + 1}/{len(parts)})' if len(parts) > 1 else '')
                desc = {
                    'D': 'Ключевые даты периода по кодификатору ФИПИ: год на лицевой стороне, событие на обороте.',
                    'P': 'Исторические личности периода: кто это и годы жизни, с портретами.',
                    'T': 'Термины периода с определениями из Википедии.',
                    'C': 'Памятники культуры периода: что это, кто автор, когда создан. С изображениями — как в задании ЕГЭ по культуре.',
                }[kind]
                urls = {c['image'] for c in part}
                sets.append({'slug': slug, 'title': title, 'description': desc, 'termLang': 'ru', 'defLang': 'ru', 'cards': part,
                             'credits': [c for c in credits if c['image'] in urls]})
                gsets.append(slug)
                stats['cards'] += len(part)
        groups.append({'title': f'{n}. {sec["title"]}', 'description': '', 'sets': gsets})
    course = {
        'id': 'ege-history', 'title': 'ЕГЭ: история России', 'icon': '🏛️',
        'description': 'Десять периодов от Древней Руси до наших дней по кодификатору ФИПИ: даты, личности, термины и культура. '
                       'Начните с дат и личностей, потом термины и культура — это путь от нуля до высокого балла.',
        'groups': groups,
        'sources': [
            'Список тем, дат и понятий: кодификатор ЕГЭ по истории (ФИПИ) и историко-культурный стандарт',
            'Определения: русская Википедия (CC BY-SA 4.0)',
            'Портреты и фотографии: Wikimedia Commons, авторы и лицензии — на странице «Источники»',
        ],
    }
    print('history', dict(stats), 'sets', len(sets), file=sys.stderr)
    return course, sets, warn


def build_social(args, wiki):
    sections = parse_list(os.path.join(HERE, 'social.txt'))
    groups, sets, stats, warn = [], [], Counter(), []
    for n, sec in enumerate(sections, 1):
        gsets = []
        for lvl, lvl_title in (('B', 'Основы'), ('A', 'Углублённо')):
            cards = []
            for it in sec['items']:
                if it[0] != lvl:
                    continue
                art, label = it[1], it[2]
                if len(it) > 3:
                    cards.append({'term': label, 'definition': it[3], 'example': '', 'image': ''})
                    continue
                p = wiki.get(art)
                if not p:
                    warn.append(f'нет статьи «{art}»')
                    continue
                head, d = wiki_definition(p['ex'], max_len=300)
                if len(d) < 25 or d.startswith('Многозначн'):
                    warn.append(f'короткое определение «{art}»: {d}')
                    continue
                if not head:
                    warn.append(f'нет тире в начале статьи «{art}»: {d[:80]}')
                if not d:
                    warn.append(f'пустое определение «{art}»')
                    continue
                cards.append({'term': label, 'definition': d, 'example': '', 'image': ''})
            parts = chunks_even(cards, 40)
            for i, part in enumerate(parts):
                slug = f'ege-soc-{n}-{"basic" if lvl == "B" else "adv"}' + (f'-{i + 1}' if len(parts) > 1 else '')
                title = f'ЕГЭ обществознание · {sec["title"]} · {lvl_title}' + (f' ({i + 1}/{len(parts)})' if len(parts) > 1 else '')
                desc = ('Базовые понятия раздела: с них стоит начинать.' if lvl == 'B'
                        else 'Понятия для высокого балла: типологии, виды и тонкости, которые встречаются в части 2.')
                sets.append({'slug': slug, 'title': title, 'description': desc, 'termLang': 'ru', 'defLang': 'ru', 'cards': part, 'credits': []})
                gsets.append(slug)
                stats['cards'] += len(part)
        groups.append({'title': f'{n}. {sec["title"]}', 'description': '', 'sets': gsets})
    course = {
        'id': 'ege-social', 'title': 'ЕГЭ: обществознание', 'icon': '⚖️',
        'description': 'Понятия всех пяти разделов кодификатора ФИПИ: человек и общество, экономика, социальные отношения, политика, право. '
                       'В каждом разделе сначала «Основы», потом «Углублённо».',
        'groups': groups,
        'sources': [
            'Список понятий: кодификатор ЕГЭ по обществознанию (ФИПИ)',
            'Определения: русская Википедия (CC BY-SA 4.0)',
        ],
    }
    print('social', dict(stats), 'sets', len(sets), file=sys.stderr)
    return course, sets, warn


# ------------------------------------------------------------------ main

def main():
    ap = argparse.ArgumentParser()
    for a in ('sloveli', 'bkrs', 'jsonhsk', 'openmoji', 'wiki', 'out'):
        ap.add_argument('--' + a, required=True)
    ap.add_argument('--tatoeba', default='')
    args = ap.parse_args()

    emoji = Emoji(args.openmoji)
    tatoeba = json.load(open(args.tatoeba, encoding='utf-8')) if args.tatoeba else {}
    wiki = Wiki(args.wiki)

    courses, all_sets, warns = [], [], []
    c, s = build_english(args, emoji, tatoeba); courses.append(c); all_sets += s
    c, s = build_chinese(args, emoji); courses.append(c); all_sets += s
    c, s, w = build_history(args, wiki); courses.append(c); all_sets += s; warns += w
    c, s, w = build_social(args, wiki); courses.append(c); all_sets += s; warns += w

    # Дубликаты внутри курса недопустимы.
    by_slug = {}
    for course in courses:
        terms = Counter()
        for g in course['groups']:
            for slug in g['sets']:
                st = next(x for x in all_sets if x['slug'] == slug)
                for cd in st['cards']:
                    terms[(cd['term'].lower(), cd['definition'].split('\n')[0].lower())] += 1
        dups = [k for k, v in terms.items() if v > 1]
        if dups:
            warns.append(f'{course["id"]}: дубликаты {dups[:10]}')

    out = args.out
    if os.path.isdir(os.path.join(out, 'sets')):
        shutil.rmtree(os.path.join(out, 'sets'))
    os.makedirs(os.path.join(out, 'sets'), exist_ok=True)
    if os.path.isdir(os.path.join(out, 'img')):
        shutil.rmtree(os.path.join(out, 'img'))
    for st in all_sets:
        body = json.dumps(st, ensure_ascii=False, separators=(',', ':'))
        st['version'] = hashlib.sha1(body.encode()).hexdigest()[:12]
        with open(os.path.join(out, 'sets', st['slug'] + '.json'), 'w', encoding='utf-8') as f:
            json.dump({**st, 'version': st['version']}, f, ensure_ascii=False, separators=(',', ':'))
        by_slug[st['slug']] = st
    emoji.copy_used(out)

    def preview(st):
        for cd in st['cards']:
            if cd['image']:
                return cd['image']
        return ''

    index = {'courses': []}
    for course in courses:
        groups = []
        for g in course['groups']:
            groups.append({**g, 'sets': [{'slug': sl, 'title': by_slug[sl]['title'], 'count': len(by_slug[sl]['cards']),
                                          'image': preview(by_slug[sl]), 'version': by_slug[sl]['version'],
                                          'sample': [cd['term'] for cd in by_slug[sl]['cards'][:4]]} for sl in g['sets']]})
        index['courses'].append({**course, 'groups': groups,
                                 'setCount': sum(len(g['sets']) for g in groups),
                                 'cardCount': sum(by_slug[s['slug']] and len(by_slug[s['slug']]['cards']) for g in groups for s in g['sets'])})
    index['openmoji'] = 'Иконки OpenMoji — проект Хохшуле Шваебиш-Гмюнд, лицензия CC BY-SA 4.0 (openmoji.org)'
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    # Источники картинок Википедии одним файлом — для страницы «Источники».
    credits = []
    for st in all_sets:
        for c in st['credits']:
            credits.append({**c, 'set': st['title']})
    with open(os.path.join(out, 'credits.json'), 'w', encoding='utf-8') as f:
        json.dump(credits, f, ensure_ascii=False, separators=(',', ':'))
    for w in warns:
        print('WARN', w, file=sys.stderr)
    print('total sets', len(all_sets), 'cards', sum(len(s['cards']) for s in all_sets), 'emoji', len(emoji.used), file=sys.stderr)


if __name__ == '__main__':
    main()
