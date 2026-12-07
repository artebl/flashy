# Генерация озвучки курса.
# Голос: Matcha-TTS, обученный на корпусе Biaobei (Baker, дикторский путунхуа, женский голос) через sherpa-onnx,
# вокодер Vocos. Модель и вокодер: github.com/k2-fsa/sherpa-onnx/releases (tts-models/matcha-icefall-zh-baker,
# vocoder-models/vocos-22khz-univ.onnx). Корпус Baker разрешён только для некоммерческого использования.
# Мужские роли диалогов: тот же голос, пересинтезированный вокодером WORLD (pyworld) с более низким тоном и формантами.
# Одиночные слоги третьего тона доводятся до полного контура «вниз и вверх», как его учат в теории.
# Запуск: MATCHA=/путь/к/моделям python3 scripts/course/gen_audio.py
# После полной перегенерации снова запусти scripts/course/book_audio.py: он вернёт записи из учебника.
import sherpa_onnx, numpy as np, json, hashlib, os, re, subprocess, sys, soundfile as sf, pyworld as pw
d=os.environ.get('MATCHA','/tmp/tts/')
HERE=os.path.dirname(os.path.abspath(__file__))
OUT=os.path.join(HERE,'../../public/course/audio/')
os.makedirs(OUT, exist_ok=True)
SALT='v2|'  # смена голоса → новые имена файлов, чтобы браузеры не играли старые клипы из кэша
tts=sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(matcha=sherpa_onnx.OfflineTtsMatchaModelConfig(
  acoustic_model=d+'matcha-icefall-zh-baker/model-steps-3.onnx',vocoder=d+'vocos-22khz-univ.onnx',lexicon=d+'matcha-icefall-zh-baker/lexicon.txt',
  tokens=d+'matcha-icefall-zh-baker/tokens.txt',dict_dir=d+'matcha-icefall-zh-baker/dict'),num_threads=4),
  rule_fsts=d+'matcha-icefall-zh-baker/phone.fst,'+d+'matcha-icefall-zh-baker/date.fst,'+d+'matcha-icefall-zh-baker/number.fst'))
c=json.load(open(os.path.join(HERE,'../../public/course/hsk1.json')))
th=json.load(open(os.path.join(HERE,'../../public/course/theory.json')))
MALES={'李文','陈天中','刘明','杨同乐','刘小明','胡医生'}
DIG='零幺二三四五六七八九'
def spoken(t):
  # номера телефонов — по цифре, «1» как yāo (как учит учебник)
  t=re.sub(r'\+(\d+)\s+(\d{6,})', lambda m:'加'+''.join(DIG[int(x)] for x in m.group(1))+'，'+''.join(DIG[int(x)] for x in m.group(2)), t)
  t=re.sub(r'\d{7,}', lambda m:''.join(DIG[int(x)] for x in m.group(0)), t)
  return t.replace('AI','诶爱')
TONE3=set('ǎěǐǒǔǚ')
char_py={}
items={}
def add(text, v): items[f'{v}|{text}']=(text, v)
def sylls(py):
  return re.findall(r"[^aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ\s']*[aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+(?:ng|n(?![aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ])|r(?![aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]))?", py.lower())
for L in c['lessons']:
  for w in L['words']:
    add(w['hz'],'f')
    han=[ch for ch in w['hz'] if '㐀'<=ch<='鿿']; sy=sylls(w['py'])
    if len(han)==len(sy):
      for ch,s in zip(han,sy): char_py.setdefault(ch,s)
    for ch in han: add(ch,'f')
  for t in L['texts']:
    for ln in t['lines']: add(ln['zh'], 'm' if ln['who'] in MALES else 'f')
  for f in L['fill']:
    add(f['q'].replace('___', f['a']),'f')
    for o in f['opts']: add(o,'f')
  if L.get('bonus'): add(L['bonus']['zh'],'f')
for n in ['王一飞','小语','李文','陈天中','白家月','安妮','刘明','王一雪','杨同乐','刘小雪','刘小明','一飞','家月','同乐','小胡','小雪','小明','天中','学生们','售货员','服务员']: add(n,'f')
for ch,s in zip('妈麻马骂',['mā','má','mǎ','mà']): add(ch,'f'); char_py[ch]=s
HAN=re.compile(r'[㐀-鿿]')
for cards in th.values():
  for cd in cards:
    for e in cd.get('ex',[]): add(e[0],'f')
    for o in cd['q']['opts']:
      if HAN.search(o) and not re.search(r'[А-Яа-я]', o): add(o,'f')

def world(x, sr, f0_fn=None, warp=1.0):
  x=x.astype(np.float64)
  f0,t=pw.harvest(x,sr,f0_floor=70,f0_ceil=600,frame_period=5)
  sp=pw.cheaptrick(x,f0,t,sr); ap=pw.d4c(x,f0,t,sr)
  if f0_fn: f0=f0_fn(f0)
  if warp!=1.0:  # формантный сдвиг: растягиваем огибающую по частоте (длиннее голосовой тракт)
    n=sp.shape[1]; src=np.clip(np.arange(n)*warp,0,n-1)
    sp=np.array([np.interp(src,np.arange(n),row) for row in sp])
  return pw.synthesize(f0,sp,ap,sr,frame_period=5).astype(np.float32)
def male(x,sr): return world(x,sr,lambda f0: f0*0.6,warp=0.86)
def third_tone(x,sr):
  # полный третий тон: понижение, затем подъём в последней трети слога
  def fn(f0):
    v=np.where(f0>0)[0]
    if len(v)<6: return f0
    a,b=v[0],v[-1]; n=b-a+1; out=f0.copy(); lo=np.min(f0[v])*0.92; start=f0[a]
    for i in range(a,b+1):
      k=(i-a)/n
      out[i]=(start+(lo-start)*k/0.6) if k<0.6 else lo+(start*1.12-lo)*((k-0.6)/0.4)
      if f0[i]==0: out[i]=0
    return out
  return world(x,sr,fn)

manifest={}
keys=list(items.items())
ONLY=os.environ.get('ONLY')
if ONLY: keys=[k for k in keys if k[1][0] in ONLY.split(',')]
for i,(key,(text,v)) in enumerate(keys):
  h=hashlib.sha1((SALT+key).encode()).hexdigest()[:10]
  manifest[key]=h
  mp3=OUT+h+'.mp3'
  if os.path.exists(mp3): continue
  a=tts.generate(spoken(text), sid=0, speed=0.85 if len(text)<=2 else 0.95)
  sr=a.sample_rate; x=np.array(a.samples,dtype=np.float32)
  idx=np.where(np.abs(x)>0.01)[0]
  if len(idx): x=x[max(0,idx[0]-int(.05*sr)):idx[-1]+int(.12*sr)]
  if len(text)==1 and TONE3 & set(char_py.get(text,'')): x=third_tone(x,sr)
  if v=='m': x=male(x,sr)
  x=x/max(1e-6,np.abs(x).max())*0.89
  sf.write('/tmp/tts/tmp.wav', x, sr)
  subprocess.run(['ffmpeg','-y','-loglevel','error','-i','/tmp/tts/tmp.wav','-ac','1','-ar','24000','-b:a','48k',mp3],check=True)
  if i%100==0: print(i,len(keys),flush=True)
if not ONLY: json.dump(manifest, open(os.path.join(HERE,'../../public/course/audio.json'),'w'), ensure_ascii=False)
print('done',len(manifest))
