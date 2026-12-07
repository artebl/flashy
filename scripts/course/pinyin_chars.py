# Чтение иероглифов, которых нет ни в одном слове курса (уровня N и ниже): для пиньиня над фразами.
# Пиньинь берётся из pypinyin по контексту фразы (первое появление иероглифа).
# Запуск: python3 scripts/course/pinyin_chars.py 2   (нужен pip install pypinyin)
import json, os, re, sys
from pypinyin import pinyin, Style
HERE = os.path.dirname(os.path.abspath(__file__))
n = int(sys.argv[1])
HAN = re.compile(r'[㐀-鿿]')
known = set()
for k in range(1, n + 1):
    f = os.path.join(HERE, f'hsk{k}.txt')
    if not os.path.exists(f): continue
    for line in open(f, encoding='utf8'):
        p = line.rstrip('\n').split('|')
        if p[0] in ('W', 'P'): known.update(HAN.findall(p[1]))
out = {}
for line in open(os.path.join(HERE, f'hsk{n}.txt'), encoding='utf8'):
    p = line.rstrip('\n').split('|')
    texts = [p[1], p[2]] if p[0] == 'D' else [p[1].replace('___', p[2])] if p[0] == 'F' else [p[2]] if p[0] == 'L' else []
    for t in texts:
        py = pinyin(t, style=Style.TONE, heteronym=False, errors=lambda x: [[c] for c in x])
        chars = list(t)
        if len(py) != len(chars): continue
        for ch, s in zip(chars, py):
            if HAN.match(ch) and ch not in known and ch not in out: out[ch] = s[0]
json.dump(out, open(os.path.join(HERE, f'hsk{n}.chars.json'), 'w', encoding='utf8'), ensure_ascii=False, sort_keys=True)
print(f'HSK {n}: чтений иероглифов вне слов курса: {len(out)}')
