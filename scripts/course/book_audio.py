# Записи из учебника вместо синтезированной озвучки.
# Берёт разметку scripts/course/book_audio.json (текст → трек учебника и отрезок в секундах; её составляют
# распознаванием речи и сверкой с hsk1.json), вырезает фрагменты из треков 新HSK教程 1 и подменяет клипы
# в public/course/audio.json для всех ключей с тем же текстом (женский и мужской голос — одна запись диктора).
# Клипы, которым нет пары в учебнике (отдельные иероглифы, задания, теория), остаются синтезированными.
# Запуск: python3 scripts/course/book_audio.py "/путь/к/HSK1/учебник/Audio"
import json, os, sys, hashlib, subprocess, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '../../public/course/')
SRC = sys.argv[1]
SR = 24000
marks = json.load(open(os.path.join(HERE, 'book_audio.json')))
manifest = json.load(open(ROOT + 'audio.json'))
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
    h = hashlib.sha1(('book|' + m['text']).encode()).hexdigest()[:10]
    out = ROOT + 'audio/' + h + '.mp3'
    pcm = (y * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', '64k', out], input=pcm, check=True)
    for k in keys: manifest[k] = h
    done += 1
for h in old - set(manifest.values()):
    p = ROOT + 'audio/' + h + '.mp3'
    if os.path.exists(p): os.remove(p)
json.dump(manifest, open(ROOT + 'audio.json', 'w'), ensure_ascii=False)
print('book clips:', done, '· keys from book:', sum(1 for k, v in manifest.items() if v not in old), 'of', len(manifest))
