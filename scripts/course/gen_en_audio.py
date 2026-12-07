# Озвучка курса английского.
# Голоса: Kokoro-82M (лицензия Apache 2.0) через sherpa-onnx, модель kokoro-en-v0_19 из
# github.com/k2-fsa/sherpa-onnx/releases (tts-models). Британские голоса для слов и диктора,
# у персонажей диалогов свои голоса по полу.
# Запуск: KOKORO=/путь/к/kokoro-en-v0_19 python3 scripts/course/gen_en_audio.py
# Клипы пишутся в public/course/en-audio/<hash>.mp3, карта «голос|текст → файл» в public/course/en-audio.json.
# Уже существующие клипы не пересинтезируются.
import sherpa_onnx, json, hashlib, os, re, subprocess, sys, tempfile
import soundfile as sf

K = os.environ.get('KOKORO', '/tmp/kokoro-en-v0_19')
HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, '../../public/course')
OUT = os.path.join(PUB, 'en-audio')
os.makedirs(OUT, exist_ok=True)

# Номера голосов в voices.bin модели v0_19.
VOICE = {'af': 0, 'af_bella': 1, 'af_nicole': 2, 'af_sarah': 3, 'af_sky': 4, 'am_adam': 5, 'am_michael': 6,
         'bf_emma': 7, 'bf_isabella': 8, 'bm_george': 9, 'bm_lewis': 10}
# Кто каким голосом говорит. n — диктор (слова, примеры, тексты для чтения).
CAST = {'n': 'bf_emma', 'Anna': 'af_sarah', 'Mia': 'bf_isabella', 'Julie': 'bf_isabella', 'Mum': 'bf_emma',
        'Manager': 'bf_isabella', 'Assistant': 'af_bella', 'Tom': 'bm_george', 'Leo': 'am_michael',
        'Marco': 'am_michael', 'Tourist': 'bm_lewis', 'Guest': 'bm_lewis'}

c = json.load(open(os.path.join(PUB, 'en.json')))
items = {}
def add(text, who='n'):
  text = text.strip()
  if text: items[f'{who}|{text}'] = (text, CAST.get(who, 'bf_emma'))

for L in c['levels']:
  for u in L['units']:
    for card in u['theory']:
      for en, ru in card['ex']: add(en)
    for w in u['words']:
      add(w['en']); add(w['ex'])
    if u['dialog']:
      for ln in u['dialog']['lines']: add(ln['en'], ln['who'])
    for f in u['fill']: add(f['q'].replace('___', f['a']))
    for f in u['fix']: add(f['good'])
    if u['read']: add(u['read']['text'])
    for p in u['pairs']: add(p['a']); add(p['b'])
for v in c['verbs']: add(f"{v['base']}, {v['past']}, {v['pp']}")

def spoken(t):
  t = t.replace('£', ' pounds ').replace('/', ', ')
  t = re.sub(r'(\d+) pounds ', r'\1 pounds ', t)
  return t

amap_path = os.path.join(PUB, 'en-audio.json')
# записи учебников (en_book_audio.py) хранятся как «хэш@начало-конец» и при пересинтезе не трогаются
amap = {k: v for k, v in (json.load(open(amap_path)) if os.path.exists(amap_path) else {}).items() if '@' in v}
tts = None
todo = []
for key, (text, voice) in items.items():
  h = hashlib.md5(('k1|' + voice + '|' + text).encode()).hexdigest()[:10]
  amap[key] = h
  if not os.path.exists(os.path.join(OUT, h + '.mp3')): todo.append((h, text, voice))
print(f'{len(items)} клипов, нужно синтезировать {len(todo)}', flush=True)
if todo:
  tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
    kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(model=f'{K}/model.onnx', voices=f'{K}/voices.bin',
      tokens=f'{K}/tokens.txt', data_dir=f'{K}/espeak-ng-data'), num_threads=6), max_num_sentences=2))
  tmp = tempfile.mkdtemp()
  for i, (h, text, voice) in enumerate(todo):
    a = tts.generate(spoken(text), sid=VOICE[voice], speed=0.95)
    wav = os.path.join(tmp, 'x.wav')
    sf.write(wav, a.samples, a.sample_rate)
    # тишина по краям обрезается, затем mp3 моно 48 кбит/с
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-af',
      'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,apad=pad_dur=0.08',
      '-ac', '1', '-ar', '24000', '-b:a', '48k', os.path.join(OUT, h + '.mp3')], check=True)
    if i % 100 == 0: print(i, text[:50], flush=True)
# лишние клипы от старых версий текста удаляем
keep = {v.split('@')[0] for v in amap.values()}
for f in os.listdir(OUT):
  if f.endswith('.mp3') and f[:-4] not in keep: os.remove(os.path.join(OUT, f))
json.dump(amap, open(amap_path, 'w'), ensure_ascii=False, separators=(',', ':'))
print('готово', len(amap))
