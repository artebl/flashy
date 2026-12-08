"""Озвучка английского курса голосом Inworld TTS (Clive) там, где в записях учебников нет нужного слова или фразы.

Записи из учебников (en_clip_match.py, ключи «w-…» и «хэш@начало-конец») главнее: сюда идут только тексты без записи.
Ключ API берётся из .env.local в корне проекта (INWORLD_API_KEY=…, файл не попадает в git) и нигде не печатается.

  python3 scripts/course/en_tts_inworld.py            # озвучить всё недостающее
  python3 scripts/course/en_tts_inworld.py --try 4    # пробные несколько фраз (в scratch, без записи в курс)
Пишет public/course/en-audio/t-<хэш>.mp3 и «n|текст» → «t-<хэш>» в public/course/en-audio.json.
"""
import base64, concurrent.futures as cf, hashlib, json, os, re, ssl, sys, threading, time, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '../..')
PUB = os.path.join(ROOT, 'public/course')
OUT = os.path.join(PUB, 'en-audio')
VOICE, MODEL = 'Clive', 'inworld-tts-2'
# python.org-сборка Python на macOS не видит системных сертификатов: берём системный набор.
SSL = ssl.create_default_context(cafile='/etc/ssl/cert.pem' if os.path.exists('/etc/ssl/cert.pem') else None)
sys.path.insert(0, HERE)
from en_clip_match import targets  # noqa: E402


def api_key():
    for line in open(os.path.join(ROOT, '.env.local')):
        k, _, v = line.strip().partition('=')
        if k == 'INWORLD_API_KEY': return v.strip().strip('"\'')
    sys.exit('нет INWORLD_API_KEY в .env.local')


def spoken(t):
    # «big / small» читаем как два слова, «___» не произносим.
    return re.sub(r'\s*/\s*', ', ', t.replace('___', '')).strip()


class NoCredits(Exception):
    """Кредиты Inworld кончились или ключ не действует: дальше не просим."""


def ordered(words, sents):
    """Сначала то, что звучит чаще всего: слова, формы глаголов, примеры; потом диалоги, упражнения, тексты."""
    c = json.load(open(os.path.join(PUB, 'en.json')))
    tiers = [[] for _ in range(6)]
    for L in c['levels']:
        for u in L['units']:
            for w in u.get('words', []): tiers[0].append(w['en']); tiers[1].append(w.get('ex'))
            for p in u.get('pairs', []): tiers[0] += [p['a'], p['b']]
            for t in u.get('theory', []): tiers[2] += [e[0] for e in t.get('ex', [])]
            if u.get('dialog'): tiers[3] += [ln['en'] for ln in u['dialog']['lines']]
            tiers[4] += [f['q'].replace('___', f['a']) for f in u.get('fill', [])] + [f['good'] for f in u.get('fix', [])]
            if u.get('read'): tiers[5].append(u['read']['text'])
    for v in c['verbs']:
        for k in ('base', 'past', 'pp'): tiers[0] += [f.strip() for f in v[k].split(' / ')]
    out, seen = [], set()
    for t in [x for tier in tiers for x in tier] + sorted(words | sents):
        if t and t not in seen: seen.add(t); out.append(t)
    return out


def synth(key, text):
    body = json.dumps({'text': text, 'voiceId': VOICE, 'modelId': MODEL, 'language': 'en', 'deliveryMode': 'STABLE',
                       'audioConfig': {'audioEncoding': 'MP3', 'sampleRateHertz': 24000, 'bitRate': 64000}}).encode()
    last = None
    for attempt in range(5):
        req = urllib.request.Request('https://api.inworld.ai/tts/v1/voice', data=body, method='POST',
                                     headers={'Authorization': f'Basic {key}', 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=60, context=SSL) as r:
                return base64.b64decode(json.load(r)['audioContent'])
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors='replace')[:200]
            if e.code in (401, 402, 403) or re.search(r'credit|balance|quota|insufficient|payment|billing|exhaust', msg, re.I):
                raise NoCredits(f'HTTP {e.code}: {msg}')
            if e.code in (429, 500, 502, 503, 504): time.sleep(2 + attempt * 3); continue
            raise RuntimeError(f'HTTP {e.code}: {msg}')
        except (urllib.error.URLError, TimeoutError) as e:
            last = e; time.sleep(2 + attempt * 3)
    raise RuntimeError(f'нет ответа: {last}')


def main():
    key = api_key()
    words, sents = targets()
    audio_path = os.path.join(PUB, 'en-audio.json')
    audio = json.load(open(audio_path))
    if '--try' in sys.argv:
        n = int(sys.argv[sys.argv.index('--try') + 1])
        dst = sys.argv[sys.argv.index('--try') + 2] if len(sys.argv) > sys.argv.index('--try') + 2 else '/tmp'
        for t in ['good evening', 'I get up at seven.', "Excuse me, where's the station?", 'big / small'][:n]:
            open(os.path.join(dst, f'try-{hashlib.md5(t.encode()).hexdigest()[:6]}.mp3'), 'wb').write(synth(key, spoken(t)))
            print('ok', t)
        return
    # Свои старые t-ключи пересобираем: если для текста появилась запись из учебника, синтез не нужен.
    # Kokoro (k-, en_tts_inworld → en_tts_kokoro) уступает Clive: после пополнения кредитов Clive заменит его.
    audio = {k: v for k, v in audio.items() if not v.startswith(('t-', 'k-'))}
    todo = [t for t in ordered(words, sents) if f'n|{t}' not in audio and spoken(t)]
    print('без записи из учебника:', len(todo), 'текстов,', sum(len(spoken(t)) for t in todo), 'символов')
    made, stop = {}, threading.Event()

    def one(t):
        h = 't-' + hashlib.md5(f'{VOICE}|{MODEL}|{spoken(t)}'.encode()).hexdigest()[:10]
        f = os.path.join(OUT, h + '.mp3')
        if not os.path.exists(f):
            if stop.is_set(): return None
            data = synth(key, spoken(t))
            tmp = f'{f}.{threading.get_ident()}.part'  # одинаковый текст может прийти из двух потоков
            open(tmp, 'wb').write(data); os.replace(tmp, f)
        return t, h

    errs, why = 0, ''
    with cf.ThreadPoolExecutor(4) as ex:
        for i, fut in enumerate(cf.as_completed([ex.submit(one, t) for t in todo]), 1):
            try:
                r = fut.result()
                if r: made[r[0]] = r[1]
            except NoCredits as e:
                if not stop.is_set(): why = str(e); print('СТОП:', why, flush=True)
                stop.set()
            except Exception as e:  # noqa: BLE001
                errs += 1; print('ошибка:', e, flush=True)
                if errs > 20: ex.shutdown(cancel_futures=True); break
            if i % 100 == 0: print(i, '/', len(todo), flush=True)
    for t, h in made.items(): audio[f'n|{t}'] = h
    keep = {v.split('@')[0] for v in audio.values()}
    for f in os.listdir(OUT):
        if f.startswith('t-') and f.endswith('.mp3') and f[:-4] not in keep: os.remove(os.path.join(OUT, f))
    json.dump(audio, open(audio_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('озвучено голосом', VOICE, len(made), 'из', len(todo), ', ошибок', errs)
    left = [t for t in todo if t not in made]
    if left: print('осталось без звука:', len(left), 'текстов,', sum(len(spoken(t)) for t in left), 'символов', '(кредиты/ключ)' if why else '')


if __name__ == '__main__':
    main()
