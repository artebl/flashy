# Записи из учебников для курса английского: шаг «Аудио из учебника» в каждом юните.
#
# Источники (папка с материалами, первый аргумент):
#   A1 — English File 5th Elementary, A2 — Pre-intermediate, B1 — Intermediate (файл учебника = юнит курса),
#   B2 — Prepare 2nd ed. Upper-Intermediate, C1 — Prepare 2nd ed. Advanced (треки делятся на 12 юнитов по порядку).
# Кандидаты юнита — три самые длинные записи от 35 секунд до 3,5 минут; остаются две, где больше всего
# связной речи (строк-предложений), а не списков слов из Vocabulary Bank.
#
# Шаг 1, разметка: python3 scripts/course/en_book_audio.py "/путь/к/материалам" asr
#   распознаёт речь (faster-whisper, модель medium.en) и пишет scripts/course/en-book.json:
#   юнит → записи → строки с началом и концом в секундах.
# Шаг 2, клипы: python3 scripts/course/en_book_audio.py "/путь/к/материалам" clips
#   кодирует каждую запись в public/course/en-audio/<хэш>.mp3 (моно, 40 кбит/с) и добавляет в
#   public/course/en-audio.json ключи «n|строка» → «хэш@начало-конец»: упражнения на слух играют отрезок записи.
# Затем node scripts/course/build_en.js подключает записи к юнитам.
import json, os, re, sys, hashlib, subprocess, collections

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, '../../public/course')
BOOK = os.path.join(HERE, 'en-book.json')
SRC = sys.argv[1]
MODE = sys.argv[2] if len(sys.argv) > 2 else 'clips'

LEVELS = {
  '0': ("English File 5th Beginner - Student's Book Audio", 'English File Beginner'),
  'a1': ("elementary/English 5th Elementary - Student's Book Audio", 'English File Elementary'),
  'a2': ("pre-intermidiate/English 5th Pre-intermediate - Student's Book Audio", 'English File Pre-intermediate'),
  'b1': ("intermidiate/English 5th Intermediate - Student's Book Audio", 'English File Intermediate'),
  'b2': ('Prepare 2nd Edition Upper-Intermediate - Class Audio', 'Prepare Upper-Intermediate'),
  'c1': ("Prepare 2nd edition Advanced - Student's Book Audio", 'Prepare Advanced'),
}

def dur(p):
  return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p], capture_output=True, text=True).stdout or 0)

def pick():
  out = {}
  for k, (folder, book) in LEVELS.items():
    files = sorted(f for f in os.listdir(os.path.join(SRC, folder)) if f.endswith('.mp3') and '_wb_' not in f)
    tr = [(f, dur(os.path.join(SRC, folder, f))) for f in files]
    if k in ('b2', 'c1'):
      tr = [t for t in tr if not re.search(r'_00[01]\.mp3$', t[0])]
      n = len(tr)
      groups = {u: tr[(u - 1) * n // 12:u * n // 12] for u in range(1, 13)}
    else:
      groups = collections.defaultdict(list)
      for f, d in tr:
        m = re.search(r'(\d+)-(\d+)\.mp3$', f)
        if m: groups[int(m.group(1))].append((f, d))
    for u in range(1, 13):
      g = sorted((t for t in groups.get(u, []) if 35 <= t[1] <= 210), key=lambda t: -t[1])[:3]
      out[f'{k}{u}'] = [(folder, f, book) for f, _ in g]
  return out

def title(book, f):
  m = re.search(r'(\d+)-(\d+)\.mp3$', f)
  if m: return f'{book}, файл {m.group(1)}, запись {m.group(1)}.{m.group(2)}'
  m = re.search(r'_(\d+)\.mp3$', f)
  return f'{book}, запись {int(m.group(1))}'

def lines_of(segs):
  """Слова распознавания → строки по предложениям (2–22 слова)."""
  words = [w for s in segs for w in s.words]
  out, cur = [], []
  for w in words:
    cur.append(w)
    t = w.word.strip()
    if (t.endswith(('.', '?', '!')) and len(cur) >= 2) or len(cur) >= 22:
      out.append(cur); cur = []
  if cur: out.append(cur)
  res = []
  for ws in out:
    text = ''.join(w.word for w in ws).strip()
    if not re.search(r'[A-Za-z]', text): continue
    res.append({'en': text, 's': round(max(0, ws[0].start - 0.08), 2), 'e': round(ws[-1].end + 0.12, 2)})
  return res

if MODE == 'asr':
  import numpy as np
  from faster_whisper import WhisperModel
  model = WhisperModel(os.environ.get('WHISPER_MODEL', 'medium.en'), device=os.environ.get('WHISPER_DEVICE', 'cpu'), compute_type='int8', cpu_threads=8)
  book = json.load(open(BOOK)) if os.path.exists(BOOK) else {}
  for key, tracks in pick().items():
    if key in book: continue
    cand = []
    for folder, f, name in tracks:
      raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, folder, f), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
      segs, _ = model.transcribe(np.frombuffer(raw, np.float32), beam_size=1, word_timestamps=True, vad_filter=True)
      cand.append({'src': f'{folder}/{f}', 'title': title(name, f), 'lines': lines_of(list(segs))})
    good = lambda t: sum(1 for ln in t['lines'] if 4 <= len(ln['en'].split()) <= 16 and ln['en'][-1] in '.?!')
    book[key] = sorted(sorted(cand, key=lambda t: -good(t))[:2], key=lambda t: t['src'])
    book[key] = [t for t in book[key] if good(t) >= 5]
    print(key, [(t['src'].rsplit('/', 1)[1], good(t)) for t in book[key]], flush=True)
    json.dump(book, open(BOOK, 'w'), ensure_ascii=False, indent=1)
  sys.exit()

book = json.load(open(BOOK))
# The Start unit is a single phonetics lesson. These two short Student's Book
# tracks are identified as the sound-picture exercises on p. 9 in the Beginner
# teacher's notes; keep them whole because no printed transcript was supplied.
beginner_dir = LEVELS['0'][0]
book['00'] = [
  {'src': f"{beginner_dir}/EF_5e_Beginner_SB_1.22_new.mp3", 'title': 'English File Beginner · звуковые картинки (1.22)', 'lines': [], 'whole_track': True},
  {'src': f"{beginner_dir}/EF_5e_Beginner_SB_1.23.mp3", 'title': 'English File Beginner · звуки в словах (1.23)', 'lines': [], 'whole_track': True},
]
OUT = os.path.join(PUB, 'en-audio')
os.makedirs(OUT, exist_ok=True)
amap_path = os.path.join(PUB, 'en-audio.json')
amap = {}
for key, tracks in book.items():
  for t in tracks:
    h = 'b' + hashlib.md5(t['src'].encode()).hexdigest()[:9]
    t['clip'] = h
    dst = os.path.join(OUT, h + '.mp3')
    src = os.path.join(SRC, t['src'])
    if t.get('whole_track'):
      if not os.path.exists(dst):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-ac', '1', '-ar', '24000', '-b:a', '40k', dst], check=True)
      continue
    # Keep only recognized speech windows. Concatenate short phrases with a
    # small pause so learners don't hear unrelated exercises from the track.
    lines = sorted(t['lines'], key=lambda x: (x['s'], x['e']))
    source_duration = dur(src)
    windows = []
    for ln in lines:
      start = max(0, float(ln['s']))
      end = min(float(ln['e']), source_duration)
      if windows and start < windows[-1][1]:
        # Recognition windows can overlap; split at their midpoint.
        mid = (start + windows[-1][1]) / 2
        windows[-1][1] = mid
        start = mid
      if end <= start: continue
      windows.append([start, end, ln])
    if not windows: continue
    # Build one filter graph per recording rather than producing thousands of
    # tiny MP3 files. Rewritten timestamps point into this compact clip.
    filters = []
    for i, (start, end, _) in enumerate(windows):
      filters.append(f"[0:a]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{i}]")
    labels = ''.join(f'[a{i}]' for i in range(len(windows)))
    filters.append(f'{labels}concat=n={len(windows)}:v=0:a=1[out]')
    if not os.path.exists(dst):
      subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-filter_complex', ';'.join(filters),
        '-map', '[out]', '-ac', '1', '-ar', '24000', '-b:a', '40k', dst], check=True)
    offset = 0.0
    for start, end, ln in windows:
      length = end - start
      ln['s'] = round(offset, 2)
      ln['e'] = round(offset + length, 2)
      offset += length
    t['lines'] = [ln for _, _, ln in windows]
    for ln in t['lines']:
      amap['n|' + ln['en']] = f"{h}@{ln['s']}-{ln['e']}"
json.dump(book, open(BOOK, 'w'), ensure_ascii=False, indent=1)
json.dump(amap, open(amap_path, 'w'), ensure_ascii=False, separators=(',', ':'))
print('записей', sum(len(v) for v in book.values()), 'строк', sum(len(t['lines']) for v in book.values() for t in v))
