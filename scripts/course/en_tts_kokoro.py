"""Озвучка остатка английского курса локальным синтезом Kokoro (голос bm_george), без сети и ключей.

Порядок источников: записи из учебников (en_clip_match.py) → голос Clive из Inworld (en_tts_inworld.py) → этот скрипт.
Сюда попадает только то, для чего нет ни записи, ни Clive.
Модель Kokoro-82M (Apache 2.0) в формате ONNX: kokoro-v1.0.int8.onnx и voices-v1.0.bin
из https://github.com/thewh1teagle/kokoro-onnx/releases (model-files-v1.0); нужен pip-пакет kokoro-onnx.

  python scripts/course/en_tts_kokoro.py <папка с моделью>
Пишет public/course/en-audio/k-<хэш>.mp3 и «n|текст» → «k-<хэш>» в public/course/en-audio.json.
"""
import hashlib, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, '../../public/course')
OUT = os.path.join(PUB, 'en-audio')
VOICE, SPEED = 'bm_george', 0.95
sys.path.insert(0, HERE)
from en_clip_match import targets  # noqa: E402
from en_tts_inworld import ordered, spoken  # noqa: E402


def main():
    import numpy as np
    from kokoro_onnx import Kokoro
    mdir = sys.argv[1]
    k = Kokoro(os.path.join(mdir, 'kokoro-v1.0.int8.onnx'), os.path.join(mdir, 'voices-v1.0.bin'))
    audio_path = os.path.join(PUB, 'en-audio.json')
    audio = {kk: v for kk, v in json.load(open(audio_path)).items() if not v.startswith('k-')}
    words, sents = targets()
    todo = [t for t in ordered(words, sents) if f'n|{t}' not in audio and spoken(t)]
    print('без записи и без Clive:', len(todo), 'текстов')
    for i, t in enumerate(todo, 1):
        h = 'k-' + hashlib.md5(f'{VOICE}|{SPEED}|{spoken(t)}'.encode()).hexdigest()[:10]
        f = os.path.join(OUT, h + '.mp3')
        if not os.path.exists(f):
            a, sr = k.create(spoken(t), voice=VOICE, speed=SPEED, lang='en-gb')
            pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000', '-b:a', '48k',
                            '-af', 'afade=t=in:d=0.02,areverse,afade=t=in:d=0.05,areverse', f], input=pcm, check=True)
        audio[f'n|{t}'] = h
        if i % 50 == 0: print(i, '/', len(todo), flush=True)
    keep = {v.split('@')[0] for v in audio.values()}
    for f in os.listdir(OUT):
        if f.startswith('k-') and f.endswith('.mp3') and f[:-4] not in keep: os.remove(os.path.join(OUT, f))
    json.dump(audio, open(audio_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('озвучено голосом', VOICE, len(todo))


if __name__ == '__main__':
    main()
