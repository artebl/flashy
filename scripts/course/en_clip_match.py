"""Озвучка английского курса отрезками записей из учебников (English File 5th, Prepare 2nd ed.), без синтеза речи.

Шаг 1 (распознавание с таймкодами слов) делается отдельно faster-whisper'ом: на каждую запись JSON
{src, dur, words: [[слово, начало, конец, уверенность]], segs: [[текст, начало, конец]]} в папке ASR.
Шаг 2 (этот скрипт): python3 scripts/course/en_clip_match.py <папка ASR> "<папка с материалами>"
  ищет каждое слово, форму глагола, пару звуков и фразу курса в распознанных записях;
  слово берётся там, где его произносят отдельно (паузы до и после), фраза — где она звучит целиком и дословно;
  вырезает отрезок в public/course/en-audio/w-<хэш>.mp3 и пишет «n|текст» → «w-<хэш>» в public/course/en-audio.json.
Ключи записей шага «Аудио из учебника» (значения «хэш@начало-конец») не трогаются.
"""
import json, os, re, sys, glob, hashlib, subprocess, collections

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, '../../public/course')
ASR, SRC = (sys.argv + ['', ''])[1:3]
OUT = os.path.join(PUB, 'en-audio')

norm = lambda w: re.sub(r"[^a-z0-9']", '', w.lower().replace('’', "'"))
toks = lambda s: [t for t in (norm(x) for x in re.split(r"[\s\-–—/]+", s)) if t]


def targets():
    c = json.load(open(os.path.join(PUB, 'en.json')))
    words, sents = set(), set()
    for L in c['levels']:
        for u in L['units']:
            for w in u.get('words', []):
                words.add(w['en'])
                if w.get('ex'): sents.add(w['ex'])
            for t in u.get('theory', []):
                for e in t.get('ex', []): sents.add(e[0])
            if u.get('dialog'):
                for ln in u['dialog']['lines']: sents.add(ln['en'])
            for f in u.get('fill', []):
                sents.add(f['q'].replace('___', f['a']))
            for f in u.get('fix', []): sents.add(f['good'])
            for p in u.get('pairs', []): words.update([p['a'], p['b']])
            if u.get('read'): sents.add(u['read']['text'])
    for v in c['verbs']:
        for k in ('base', 'past', 'pp'):
            for f in v[k].split(' / '): words.add(f.strip())
    return {t for t in words if t}, {t for t in sents if t}


def load_asr():
    tracks = []
    for f in sorted(glob.glob(os.path.join(ASR, '*.json'))):
        d = json.load(open(f))
        ws = [(norm(w), s, e, p) for w, s, e, p in d['words'] if norm(w)]
        if ws: tracks.append((d['src'], ws))
    return tracks


def book_rank(src):
    # Британское произношение English File предпочтительнее; рабочие тетради после учебников.
    return (0 if 'English' in src or 'EF_' in src else 1) + (0.5 if 'orkbook' in src or 'Work Book' in src else 0)


def find(tracks, seq, isolated, need=None):
    """Вхождения последовательности слов, лучшие первыми: [(оценка, src, начало, конец)]."""
    n, found = len(seq), []
    first = seq[0]
    for src, ws in tracks:
        for i in range(len(ws) - n + 1):
            if ws[i][0] != first or [w[0] for w in ws[i:i + n]] != seq: continue
            s, e = ws[i][1], ws[i + n - 1][2]
            gap_b = s - ws[i - 1][2] if i else 9
            gap_a = ws[i + n][1] - e if i + n < len(ws) else 9
            if need is None: need = 0.45 if isolated else 0.3
            if gap_b < need or gap_a < need: continue
            dur = e - s
            if isolated and dur > 0.9 * n + 1.2: continue
            prob = sum(w[3] for w in ws[i:i + n]) / n
            if prob < 0.6: continue
            score = prob - 0.15 * book_rank(src) + min(gap_b, 1.5) * 0.05 + min(gap_a, 1.5) * 0.05
            # Поля вокруг слова: не дальше середины паузы до соседних слов.
            a = max(0, s - min(0.3, gap_b * 0.6)); b = e + min(0.3, gap_a * 0.6)
            found.append((score, src, round(a, 2), round(b, 2)))
    return sorted(found, reverse=True)


def cut(src, a, b):
    h = 'w-' + hashlib.md5(f'{src}|{a}|{b}'.encode()).hexdigest()[:10]
    out = os.path.join(OUT, h + '.mp3')
    if not os.path.exists(out):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(a), '-to', str(b), '-i', os.path.join(SRC, src), '-ac', '1', '-ar', '24000', '-b:a', '48k',
                        '-af', 'afade=t=in:d=0.03,areverse,afade=t=in:d=0.06,areverse', out], check=True)
    return h


def main():
    # Отрезки, которые проверка повторным распознаванием забраковала (scripts/course/en-clip-reject.txt).
    rej_path = os.path.join(HERE, 'en-clip-reject.txt')
    reject = set(open(rej_path).read().split('\n')) if os.path.exists(rej_path) else set()
    words, sents = targets()
    tracks = load_asr()
    print(len(tracks), 'записей,', len(words), 'слов,', len(sents), 'фраз')
    audio_path = os.path.join(PUB, 'en-audio.json')
    audio = json.load(open(audio_path))
    # пересобираем свои отрезки; синтез (t-, en_tts_inworld.py) уступает записи из учебника и добавляется после
    audio = {k: v for k, v in audio.items() if not v.startswith(('w-', 't-', 'k-'))}
    origin = {}
    hit = collections.Counter()
    for kind, items in (('word', words), ('sent', sents)):
        for t in sorted(items):
            key = f'n|{t}'
            if key in audio: continue
            seq = toks(t)
            if not seq or (kind == 'sent' and len(seq) > 25): continue
            # Сначала слово/фраза с явными паузами вокруг, затем — с короткими (такие чаще бракует проверка, но берём лучшее из оставшегося).
            iso = kind == 'word'
            cands = find(tracks, seq, iso) + find(tracks, seq, iso, need=0.18)
            m = next((c for c in cands if f'{t}|{c[1]}|{c[2]}' not in reject), None)
            if not m: continue
            audio[key] = cut(m[1], m[2], m[3])
            origin[audio[key]] = f'{t}|{m[1]}|{m[2]}'

            hit[kind] += 1
    keep = {v.split('@')[0] for v in audio.values()}
    for f in glob.glob(os.path.join(OUT, 'w-*.mp3')):
        if os.path.basename(f)[:-4] not in keep: os.remove(f)
    json.dump(audio, open(audio_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    # Откуда каждый отрезок: для проверки и пополнения списка забракованных.
    json.dump(origin, open(os.path.join(HERE, 'en-clip-origin.json'), 'w'), ensure_ascii=False, indent=0)
    print('озвучено: слов', hit['word'], 'из', len(words), ', фраз', hit['sent'], 'из', len(sents))


if __name__ == '__main__':
    main()
