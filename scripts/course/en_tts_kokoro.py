"""Озвучка остатка английского курса локальным синтезом Kokoro (голос bm_george), без сети и ключей.

Порядок источников: записи из учебников (en_clip_match.py) → голос Clive из Inworld (en_tts_inworld.py) → этот скрипт.
Сюда попадает только то, для чего нет ни записи, ни Clive.
Модель Kokoro-82M (Apache 2.0) в формате ONNX: kokoro-v1.0.onnx (или .int8.onnx) и voices-v1.0.bin
из https://github.com/thewh1teagle/kokoro-onnx/releases (model-files-v1.0); нужен pip-пакет kokoro-onnx.

  python scripts/course/en_tts_kokoro.py <папка с моделью>
Пишет public/course/en-audio/k-<хэш>.mp3 и «n|текст» → «k-<хэш>» в public/course/en-audio.json.
"""
import hashlib, json, multiprocessing, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, '../../public/course')
OUT = os.path.join(PUB, 'en-audio')
VOICE, SPEED = 'bm_george', 0.95
# Герои диалогов говорят каждый своим голосом (ключ «Имя|реплика» главнее общего «n|реплика»).
CAST = {'Anna': 'bf_emma', 'Tom': 'bm_fable', 'Mia': 'bf_isabella', 'Leo': 'bm_lewis', 'Sam': 'bm_daniel', 'Mum': 'bf_alice',
        'Helen': 'bf_lily', 'Julie': 'af_bella', 'Priya': 'af_nicole', 'Manager': 'am_michael', 'Assistant': 'af_sarah',
        'Tourist': 'am_adam', 'Marco': 'am_puck', 'Guest': 'am_eric', 'Daniel': 'am_liam'}
# Слова, которые пишутся одинаково, а читаются по-разному: так они звучат в значении из курса.
SOUNDS = {'close': 'klˈəʊz', 'use': 'jˈuːz', 'permit': 'pəmˈɪt', 'record': 'ɹɪkˈɔːd', 'content': 'kəntˈɛnt', 'tear': 'tˈeə',
          'rebel': 'ɹɪbˈɛl', 'graduate': 'ɡɹˈadʒuːeɪt', 'live': 'lˈɪv', 'excuse': 'ɪkskjˈuːs', 'separate': 'sˈɛpəɹeɪt',
          'convict': 'kənvˈɪkt', 'transfer': 'tɹansfˈɜː', 'misuse': 'mɪsjˈuːz', 'overuse': 'ˌəʊvəjˈuːz', 'insult': 'ɪnsˈʌlt', 'upgrade': 'ʌpɡɹˈeɪd'}
sys.path.insert(0, HERE)
from en_clip_match import targets  # noqa: E402
from en_tts_inworld import ordered, spoken  # noqa: E402


def clip(text, voice):
    tag = SOUNDS.get(text) or spoken(text)
    return 'k-' + hashlib.md5(f'{voice}|{SPEED}|{tag}'.encode()).hexdigest()[:10]


def start(mdir):
    """Голос в каждом процессе свой."""
    global KOKORO
    import onnxruntime as ort
    from kokoro_onnx import Kokoro
    full = os.path.join(mdir, 'kokoro-v1.0.onnx')
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    sess = ort.InferenceSession(full if os.path.exists(full) else os.path.join(mdir, 'kokoro-v1.0.int8.onnx'), opts, providers=['CPUExecutionProvider'])
    KOKORO = Kokoro.from_session(sess, os.path.join(mdir, 'voices-v1.0.bin'))


def make(job):
    import numpy as np
    text, voice = job
    ipa = SOUNDS.get(text)
    a, sr = KOKORO.create(ipa or spoken(text), voice=voice, speed=SPEED, lang='en-gb' if voice[0] == 'b' else 'en-us', is_phonemes=bool(ipa))
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
    f = os.path.join(OUT, clip(text, voice) + '.mp3')
    # Сначала во временный файл: прерванный запуск не оставит половину клипа.
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000', '-b:a', '48k',
                    '-af', 'afade=t=in:d=0.02,areverse,afade=t=in:d=0.05,areverse', '-f', 'mp3', f + '.part'], input=pcm, check=True)
    os.replace(f + '.part', f)


def main():
    audio_path = os.path.join(PUB, 'en-audio.json')
    audio = {kk: v for kk, v in json.load(open(audio_path)).items() if not v.startswith('k-')}
    words, sents = targets()
    todo = [t for t in ordered(words, sents) if f'n|{t}' not in audio and spoken(t)]
    c = json.load(open(os.path.join(PUB, 'en.json')))
    # Реплики диалогов: голос героя.
    lines = sorted({(ln['who'], ln['en']) for L in c['levels'] for u in L['units'] if u.get('dialog') for ln in u['dialog']['lines'] if ln.get('who') in CAST})
    print('без записи и без Clive:', len(todo), 'текстов, реплик героев:', len(lines))
    jobs = {}
    for text, voice in [(t, VOICE) for t in todo] + [(t, CAST[who]) for who, t in lines]:
        if not os.path.exists(os.path.join(OUT, clip(text, voice) + '.mp3')): jobs.setdefault(clip(text, voice), (text, voice))
    print('надо записать:', len(jobs), flush=True)
    with multiprocessing.Pool(4, start, (sys.argv[1],)) as pool:
        for i, _ in enumerate(pool.imap(make, jobs.values(), chunksize=4), 1):
            if i % 100 == 0: print(i, '/', len(jobs), flush=True)
    for t in todo: audio[f'n|{t}'] = clip(t, VOICE)
    for who, t in lines: audio[f'{who}|{t}'] = clip(t, CAST[who])
    keep = {v.split('@')[0] for v in audio.values()}
    for f in os.listdir(OUT):
        if f.startswith('k-') and f.endswith('.mp3') and f[:-4] not in keep: os.remove(os.path.join(OUT, f))
    json.dump(audio, open(audio_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('озвучено голосом', VOICE, len(todo))


if __name__ == '__main__':
    main()
