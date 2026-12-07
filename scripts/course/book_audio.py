# Записи из учебника вместо синтезированной озвучки.
# Берёт разметку scripts/course/book_audio.json (текст → трек учебника и отрезок в секундах; её составляют
# распознаванием речи и сверкой с hsk1.json), вырезает фрагменты из треков 新HSK教程 1 и подменяет клипы
# в public/course/audio.json для всех ключей с тем же текстом (женский и мужской голос — одна запись диктора).
# Клипы, которым нет пары в учебнике (отдельные иероглифы, задания, теория), остаются синтезированными.
# Запуск: python3 scripts/course/book_audio.py "/путь/к/HSK1/учебник/Audio"
# Уровни 2–4: python3 scripts/course/book_audio.py "/путь/к/папке/HSK3_0" N — разметка book_audio-hskN.json
# (трек — путь от корня папки), клипы пишутся в public/course/audio-hskN.json (только записи учебника, без синтеза).
import json, os, sys, hashlib, subprocess, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '../../public/course/')
SRC = sys.argv[1]
SR = 24000
LV = int(sys.argv[2]) if len(sys.argv) > 2 else 1
SUF = '' if LV == 1 else f'-hsk{LV}'
marks = json.load(open(os.path.join(HERE, f'book_audio{SUF}.json')))
MAN = ROOT + f'audio{SUF}.json'
if LV == 1: manifest = json.load(open(MAN))
else:  # на уровнях 2+ манифест строится только из записей: ключ f|текст (клиент ищет и m|, и f|)
    manifest = json.load(open(MAN)) if os.path.exists(MAN) else {}
    for m in marks: manifest.setdefault('f|' + m['text'], '')
tracks = {}
def track(name):
    if name not in tracks:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, name + '.mp3'), '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'],
                             capture_output=True, check=True).stdout
        tracks[name] = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    return tracks[name]
by_text = {}
for k in manifest:
    by_text.setdefault(k.split('|', 1)[1], []).append(k)
old = set(manifest.values())
done = 0
for m in marks:
    keys = by_text.get(m['text'])
    if not keys: continue
    x = track(m['track'])
    parts = m.get('parts') or [[m['from'], m['to']]]  # несколько отрезков — склеиваются, длинная пауза между ними выбрасывается
    f = int(0.012 * SR); pieces = []
    for a, b in parts:
        y = x[int(a * SR):int(b * SR)].copy()
        y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
        pieces += [y, np.zeros(int(0.35 * SR), np.float32)]
    y = np.concatenate(pieces[:-1])
    y = y / max(1e-6, np.abs(y).max()) * 0.89
    h = hashlib.sha1(('book|' + ('' if LV == 1 else f'hsk{LV}|') + m['text']).encode()).hexdigest()[:10]
    out = ROOT + 'audio/' + h + '.mp3'
    pcm = (y * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', '64k', out], input=pcm, check=True)
    for k in keys: manifest[k] = h
    done += 1
import glob
used = set(manifest.values())
for f in glob.glob(ROOT + 'audio*.json'):
    if os.path.abspath(f) != os.path.abspath(MAN): used |= set(json.load(open(f)).values())
for h in old - used:
    p = ROOT + 'audio/' + h + '.mp3'
    if os.path.exists(p): os.remove(p)
manifest = {k: v for k, v in manifest.items() if v}
json.dump(manifest, open(MAN, 'w'), ensure_ascii=False)
print('book clips:', done, '· keys from book:', sum(1 for k, v in manifest.items() if v not in old), 'of', len(manifest))
