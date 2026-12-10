# Озвучка китайского, которого нет в записях учебников (одиночные иероглифы, имена, фразы тетради, слова внутри фраз).
# Записи пользователя (book_audio*.json) не трогаем. Голос: Qwen3-TTS 1.7B CustomVoice, Vivian (лицензия Apache 2.0),
# работает на этом же Маке через mlx-audio.
# Одиночные слоги нейросеть по одному читает с неверным тоном, поэтому они читаются списком «水。是。茶。» и режутся
# по паузам, а тон каждого слога сверяется с эталоном по высоте голоса. Не прошёл — слог читается заново.
# Шаги (каждый можно прервать и запустить снова, готовое не пересчитывается):
#   node scripts/course/zh_targets.mjs > $W/targets.json
#   W=/рабочая/папка python zh_tts_qwen.py chars    слоги
#   W=/рабочая/папка python zh_tts_qwen.py texts    слова и фразы
#   W=/рабочая/папка python zh_tts_qwen.py check    сверка распознаванием речи (faster-whisper)
#   W=/рабочая/папка python zh_tts_qwen.py build    mp3 в public/course/audio и карты audio*.json
import json, os, re, sys, random, hashlib, subprocess, difflib
import numpy as np, soundfile as sf
W = os.environ['W']; HERE = os.path.dirname(os.path.abspath(__file__)); PUB = os.path.join(HERE, '../../public/course/')
RAW = os.path.join(W, 'raw'); os.makedirs(RAW, exist_ok=True)
STATE = os.path.join(W, 'state.json')
MODEL, VOICE = 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit', 'vivian'
SYL_INS = '像普通话老师一样，逐字慢慢朗读，每个字之间停顿，声调准确饱满。'
TXT_INS = '用标准普通话清晰自然地朗读，语速稍慢，声调准确。'
from pypinyin import pinyin, Style
T = json.load(open(os.path.join(W, 'targets.json')))
BOOK = {x['t'] for x in T if x['book']}
han = lambda s: [c for c in s if '㐀' <= c <= '鿿']
NEED = {}
for x in T:
    if x['t'] in BOOK or x['kind'] == 'fill': continue   # предложения с пропуском приложение не произносит
    if x['t'] not in NEED or (x['py'] and not NEED[x['t']]['py']): NEED[x['t']] = x
CH = {t: x for t, x in NEED.items() if len(t) == 1}
TX = {t: x for t, x in NEED.items() if len(t) > 1}
MARK = {}
for base, row in {'a': 'āáǎà', 'e': 'ēéěè', 'i': 'īíǐì', 'o': 'ōóǒò', 'u': 'ūúǔù', 'ü': 'ǖǘǚǜ'}.items():
    for n, m in enumerate(row, 1): MARK[m] = (base, n)
def key(py):  # «shuǐ» → «shui3», без знака — 0
    n = 0; s = ''
    for c in py.lower().strip():
        if c in MARK: c, n = MARK[c]
        s += c
    return s + str(n)
def py_same(a, b):
    a, b = (re.sub(r"[\s'’·-]", '', x.lower()) for x in (a, b))
    if a and not any(c in MARK for c in a): b = ''.join(MARK.get(c, (c,))[0] for c in b)  # безударный слог читаем словарным тоном
    return not a or not b or a == b
def read_of(t):  # чтение иероглифа в курсе, иначе самое частое
    py = NEED[t]['py'].strip() if t in NEED else ''
    if not py or ' ' in py or len(re.findall('[aeiouü]+', key(py))) != 1: py = pinyin(t, style=Style.TONE)[0][0]
    k = key(py)
    # Деление слова на слоги бывает двусмысленным (dàngāo → dàng+āo): чтения, которого у иероглифа нет, не бывает.
    if k[:-1] not in {key(h)[:-1] for h in pinyin(t, style=Style.TONE, heteronym=True)[0]}: k = key(pinyin(t, style=Style.TONE)[0][0])
    # Безударный слог слова (xuésheng → sheng) отдельно читаем его словарным тоном; служебные частицы остаются безударными.
    if k[-1] == '0' and t not in '的了么吗呢吧着们': k = key(pinyin(t, style=Style.TONE)[0][0])
    return k
# Один слог — один клип; читаем по однозначному иероглифу с тем же слогом, чтобы нейросеть не выбрала другое чтение.
POOL = {}
for t in {c for x in T for c in han(x['t'])}:
    h = pinyin(t, style=Style.TONE, heteronym=True)[0]
    if len(h) == 1: POOL.setdefault(key(h[0]), []).append(t)
FREQ = {}
for x in T:
    for c in han(x['t']): FREQ[c] = FREQ.get(c, 0) + 1
SYL = {}
for t in CH: SYL.setdefault(read_of(t), []).append(t)
# У многозначного иероглифа на разных уровнях разное чтение (长 cháng и zhǎng): нужен клип на каждое.
for x in T:
    if len(x['t']) == 1 and not x['book'] and x['kind'] != 'fill' and x['py'] and key(x['py'])[-1] != '0':
        if not any(y['t'] == x['t'] and y['book'] and py_same(x['py'], y['py']) for y in T) and len(re.findall('[aeiouü]+', key(x['py']))) == 1:
            if x['t'] not in SYL.setdefault(key(x['py']), []): SYL[key(x['py'])].append(x['t'])
# У этих слогов ходовой иероглиф многозначный или редкий, читаем по другому с тем же звуком.
GLYPH = {'zi3': '紫', 'gui4': '贵', 'jia4': '价', 'pian2': '骈', 'can1': '餐', 'piao4': '票', 'shen2': '神', 'tao2': '桃', 'ying1': '英', 'chang2': '常', 'bian4': '变', 'ying4': '硬', 'diao4': '掉', 'chai1': '拆', 'de2': '德', 'gan4': '赣', 'fa1': '发'}
def glyph(k):
    if k in GLYPH: return GLYPH[k]
    own = SYL[k]; cand = [c for c in own if c in POOL.get(k, [])] or POOL.get(k) or own
    return max(cand, key=lambda c: FREQ.get(c, 0))
TPL = {1: [17]*10, 2: [11, 10, 10, 9.5, 9.5, 10, 11, 13, 15, 16], 3: [12, 11, 9, 8, 7.5, 7, 7, 8, 9, 11], 4: [18, 18, 18, 17, 15, 12.5, 10, 8, 7, 7.5]}
def contour(a, sr, n=10):
    import parselmouth
    p = parselmouth.Sound(np.asarray(a, np.float64), sr).to_pitch_ac(time_step=.005, pitch_floor=90, pitch_ceiling=480, voicing_threshold=.4)
    f = p.selected_array['frequency']; i = np.where(f > 0)[0]
    if len(i) < 12: return None
    f = f[i[0]:i[-1]+1]; x = np.arange(len(f)); ok = f > 0
    st = 12*np.log2(np.interp(x, x[ok], f[ok])/100)
    return np.interp(np.linspace(.05, .93, n)*(len(st)-1), x, st)
def tone_score(a, sr, tone):  # 0 — идеально; тон чужой → +10
    c = contour(a, sr)
    if c is None: return 99
    if tone == 0: return 0
    d = {k: float(np.mean(np.abs(c-np.array(v)))) for k, v in TPL.items()}
    return d[tone] + (0 if min(d, key=d.get) == tone else 10)
def split(a, sr, gap=.12):
    h = int(.01*sr); e = np.array([np.sqrt(np.mean(a[i:i+h]**2)) for i in range(0, len(a)-h, h)])
    on = e > max(.01, e.max()*.05); lo = e > e.max()*.012; segs = []; st = None; last = 0
    for i, o in enumerate(on):
        if o:
            if st is None: st = i
            last = i
        elif st is not None and (i-last)*.01 > gap: segs.append([st, last+1]); st = None
    if st is not None: segs.append([st, last+1])
    segs = [s for s in segs if s[1]-s[0] >= 8]
    for k, s in enumerate(segs):  # тихие согласные (с, ш, х) в начале и хвост
        low = segs[k-1][1]+2 if k else 0; hi = segs[k+1][0]-16 if k+1 < len(segs) else len(e)
        b = s[0]
        while b > low and s[0]-b < 18 and lo[b-1]: b -= 1
        s0 = max(low, b-4); t = s[1]
        while t < hi and t-s[1] < 15 and lo[min(t, len(lo)-1)]: t += 1
        s[0], s[1] = s0, min(len(e), t+6)
    return [(x*h, y*h) for x, y in segs]
def state(): return json.load(open(STATE)) if os.path.exists(STATE) else {}
def keep(s): json.dump(s, open(STATE+'.t', 'w'), ensure_ascii=False); os.replace(STATE+'.t', STATE)
fn = lambda k: os.path.join(RAW, hashlib.md5(k.encode()).hexdigest()[:12]+'.wav')
def model():
    from mlx_audio.tts.utils import load_model
    m = load_model(MODEL)
    def gen(text, ins, maxt, voice=VOICE):
        r = list(m.generate(text=text, voice=voice, lang_code='chinese', instruct=ins, max_tokens=maxt))
        return np.concatenate([np.array(x.audio) for x in r]), r[0].sample_rate
    return gen
def chars():
    gen = model(); S = state()
    for rnd in range(7):
        todo = [k for k in SYL if S.get('s:'+k, {}).get('q', 99) > 2.6]
        if rnd >= 4: todo = [k for k in todo if S.get('s:'+k, {}).get('q', 99) >= 5]
        print('круг', rnd, 'слогов', len(todo), 'из', len(SYL), flush=True)
        if not todo: break
        random.shuffle(todo)
        for i in range(0, len(todo), 6):
            L = todo[i:i+6]
            while len(L) < 5: L.append(random.choice([k for k in SYL if k not in L]))
            txt = '。'.join(glyph(k) for k in L)+'。'
            try: a, sr = gen(txt, SYL_INS, 240)
            except Exception as ex: print('сбой', ex, flush=True); continue
            seg = split(a, sr)
            if len(seg) != len(L): continue
            for k, (x, y) in zip(L, seg):
                d = (y-x)/sr
                q = tone_score(a[x:y], sr, int(k[-1])) + (6 if d < .3 or d > 1.5 else 0)
                if q < S.get('s:'+k, {}).get('q', 99):
                    sf.write(fn('s:'+k), a[x:y], sr); S['s:'+k] = {'q': round(q, 2), 'g': glyph(k)}
            keep(S)
    bad = {k: v['q'] for k, v in S.items() if k.startswith('s:') and v['q'] >= 5}
    print('слогов готово', sum(k.startswith('s:') for k in S), 'из', len(SYL), 'с сомнительным тоном', bad, flush=True)
def texts():
    gen = model(); S = state()
    for n, (t, x) in enumerate(TX.items()):
        k = 't:'+t; s = S.get(k, {})
        if s.get('r', 0) >= .9 or s.get('n', 0) >= 4 or ('n' in s and 'r' not in s): continue
        short = len(han(t)) <= 4
        voice = 'uncle_fu' if x['male'] and s.get('n', 0) < 2 and not short else VOICE
        # AI — по слогам; короткое слово с точкой, чтобы тон последнего слога не уходил вверх
        a, sr = gen(re.sub('[。！？，]?$', lambda m: m.group(0) or '。', t), TXT_INS, 30+10*len(t), voice)
        seg = split(a, sr, .6)
        if not seg: continue
        a = a[seg[0][0]:seg[-1][1]]
        sf.write(fn(k)+f'.{s.get("n", 0)}.wav', a, sr); S[k] = {**s, 'n': s.get('n', 0)+1}; S[k].pop('r', None) if not s else None
        S[k]['fresh'] = 1; keep(S)
        if n % 25 == 0: print(n, '/', len(TX), flush=True)
    print('фразы готовы', flush=True)
def py0(s): return [re.sub(r'\d', '', p[0]) for p in pinyin(''.join(han(s)), style=Style.NORMAL)]
def check():
    from faster_whisper import WhisperModel
    w = WhisperModel('medium', device='cpu', compute_type='int8'); S = state(); worst = []
    for t in TX:
        s = S.get('t:'+t)
        if not s or not s.get('fresh'): continue
        f = fn('t:'+t)+f'.{s["n"]-1}.wav'
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True).stdout
        got = ''.join(g.text for g in w.transcribe(np.frombuffer(raw, np.float32), language='zh', beam_size=3, vad_filter=False, condition_on_previous_text=False)[0])
        r = difflib.SequenceMatcher(None, py0(t), py0(got)).ratio() if re.search('[0-9A-Z]', t+got) is None else .91
        s.pop('fresh'); s['got'] = got
        if r > s.get('r', -1): s['r'] = round(r, 2); s['best'] = s['n']-1
        S['t:'+t] = s; keep(S)
    low = {t: (S['t:'+t]['r'], S['t:'+t]['got']) for t in TX if S.get('t:'+t, {}).get('r', 0) < .9 and 't:'+t in S}
    print('ниже 0.9:', len(low), low, flush=True)
def mp3(wav, h):
    """Обрезка, ровная громкость по речи (как у записей учебника), мягкие края."""
    out = os.path.join(PUB, 'audio', h+'.mp3')
    a, sr = sf.read(wav); a = a - a.mean()
    e = np.sqrt(np.convolve(a**2, np.ones(int(.02*sr))/int(.02*sr), 'same'))
    loud = np.sqrt(np.mean(a[e > e.max()*.2]**2)); a = a*(0.16/max(loud, 1e-6)); pk = np.abs(a).max()
    if pk > .89: a = a*(.89/pk)
    f = int(.012*sr); a[:f] *= np.linspace(0, 1, f); a[-f*3:] *= np.linspace(1, 0, f*3)
    a = np.concatenate([np.zeros(int(.02*sr)), a, np.zeros(int(.06*sr))])
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000', '-b:a', '64k', out], input=(np.clip(a, -1, 1)*32767).astype(np.int16).tobytes(), check=True)
def build():
    S = state(); M = {}; py = {}
    for lv in (1, 2, 3, 4): M[lv] = json.load(open(os.path.join(PUB, 'audio.json' if lv == 1 else f'audio-hsk{lv}.json')))
    book = {lv: {x['t'] for x in T if x['lv'] == lv and x['book']} for lv in M}
    for lv in M:  # записи учебника, включая тексты, которых нет в списке целей
        suf = '' if lv == 1 else f'-hsk{lv}'
        book[lv] |= {m['text'] for m in json.load(open(os.path.join(HERE, f'book_audio{suf}.json')))}
    for x in T: py.setdefault((x['lv'], x['t']), x['py'])
    made, other, miss, gone = {}, 0, [], []
    for lv in M:
        new = {k: v for k, v in M[lv].items() if k.split('|', 1)[1] in book[lv]}
        for x in (x for x in T if x['lv'] == lv and x['t'] not in book[lv]):
            t = x['t']
            # 1. та же запись есть на другом уровне (слово прошлого HSK) и читается так же
            hit = next((M[o][w+t] for o in M if t in book[o] and py_same(x['py'], py.get((o, t), '')) for w in ('f|', 'm|') if w+t in M[o]), None)
            if hit: new['f|'+t] = hit; other += 1; continue
            if len(t) == 1:
                own = key(x['py']) if x['py'] else ''
                k = 's:'+(own if own in SYL else read_of(t))
                w = fn(k) if k in S and (not own or own[-1] == '0' or own == k[2:]) else None
            else:
                k = 't:'+t; w = fn(k)+f'.{S[k]["best"]}.wav' if 'best' in S.get(k, {}) else None
            if not w:
                if x['kind'] != 'fill': miss.append((lv, t))
                continue
            h = made.get(k)
            if not h:
                h = 'q'+hashlib.md5((k+str(S[k])).encode()).hexdigest()[:10]; mp3(w, h); made[k] = h
            new['f|'+t] = h
        gone += [k for k in M[lv] if k not in new and k.split('|', 1)[1] not in {y.split('|', 1)[1] for y in new}]
        json.dump(new, open(os.path.join(PUB, 'audio.json' if lv == 1 else f'audio-hsk{lv}.json'), 'w'), ensure_ascii=False)
    print('новых клипов', len(made), '· записей с другого уровня', other, '· без звука', len(miss), miss[:20], '· снято старых ключей', len(gone), gone[:12])
if __name__ == '__main__':
    print('нужно: иероглифов', len(CH), '→ слогов', len(SYL), '· слов и фраз', len(TX), flush=True)
    {'chars': chars, 'texts': texts, 'check': check, 'build': lambda: build()}.get(sys.argv[1], lambda: None)()
