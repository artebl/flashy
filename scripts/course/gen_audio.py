# Генерация озвучки курса (Kokoro v1.1-zh через sherpa-onnx). Модель: github.com/k2-fsa/sherpa-onnx/releases (tts-models/kokoro-multi-lang-v1_1).
# Запуск: python3 scripts/course/gen_audio.py 3 63  (женский sid, мужской sid). Пути к модели — в переменной d.
import sherpa_onnx, numpy as np, json, hashlib, os, re, subprocess, sys, soundfile as sf
d=os.environ.get('KOKORO','/tmp/tts/kokoro-multi-lang-v1_1/')
OUT=os.path.join(os.path.dirname(__file__),'../../public/course/audio/')
os.makedirs(OUT, exist_ok=True)
FEM, MALE = int(sys.argv[1]), int(sys.argv[2])
cfg=sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
  model=d+'model.onnx',voices=d+'voices.bin',tokens=d+'tokens.txt',data_dir=d+'espeak-ng-data',dict_dir=d+'dict',lexicon=d+'lexicon-us-en.txt,'+d+'lexicon-zh.txt'),num_threads=4),
  rule_fsts=d+'date-zh.fst,'+d+'phone-zh.fst,'+d+'number-zh.fst')
tts=sherpa_onnx.OfflineTts(cfg)
c=json.load(open(os.path.join(os.path.dirname(__file__),'../../public/course/hsk1.json')))
MALES={'李文','陈天中','刘明','杨同乐','刘小明','胡医生'}
DIG='零幺二三四五六七八九'
def spoken(t):
  # номера телефонов — по цифре, «1» как yāo (как учит учебник)
  t=re.sub(r'\+(\d+)\s+(\d{6,})', lambda m:'加'+''.join(DIG[int(x)] for x in m.group(1))+'，'+''.join(DIG[int(x)] for x in m.group(2)), t)
  t=re.sub(r'\d{7,}', lambda m:''.join(DIG[int(x)] for x in m.group(0)), t)
  return t.replace('AI','A I')
items={}
def add(text, v): items[f'{v}|{text}']=(text, v)
for L in c['lessons']:
  for w in L['words']:
    add(w['hz'],'f')
    for ch in w['hz']:
      if '㐀'<=ch<='鿿': add(ch,'f')
  for t in L['texts']:
    for ln in t['lines']: add(ln['zh'], 'm' if ln['who'] in MALES else 'f')
  for f in L['fill']: add(f['q'].replace('___', f['a']),'f')
  if L.get('bonus'): add(L['bonus']['zh'],'f')
  for f in L['fill']:
    for o in f['opts']: add(o,'f')
# Имена героев (плитки во фразах), слоги для тонов и примеры теории.
for n in ['王一飞','小语','李文','陈天中','白家月','安妮','刘明','王一雪','杨同乐','刘小雪','刘小明','一飞','家月','同乐','小胡','小雪','小明','天中','学生们','售货员','服务员']: add(n,'f')
for ch in '妈麻马骂': add(ch,'f')
th=json.load(open(os.path.join(os.path.dirname(__file__),'../../public/course/theory.json')))
HAN=re.compile(r'[\u3400-\u9fff]')
for cards in th.values():
  for c in cards:
    for e in c.get('ex',[]): add(e[0],'f')
    for o in c['q']['opts']:
      if HAN.search(o) and not re.search(r'[А-Яа-я]', o): add(o,'f')
manifest={}
for i,(key,(text,v)) in enumerate(items.items()):
  h=hashlib.sha1(key.encode()).hexdigest()[:10]
  manifest[key]=h
  mp3=OUT+h+'.mp3'
  if os.path.exists(mp3): continue
  a=tts.generate(spoken(text), sid=FEM if v=='f' else MALE, speed=0.9 if len(text)<=2 else 1.0)
  x=np.array(a.samples,dtype=np.float32)
  idx=np.where(np.abs(x)>0.01)[0]
  if len(idx): x=x[max(0,idx[0]-int(.05*a.sample_rate)):idx[-1]+int(.12*a.sample_rate)]
  sf.write('/tmp/tts/tmp.wav', x, a.sample_rate)
  subprocess.run(['ffmpeg','-y','-loglevel','error','-i','/tmp/tts/tmp.wav','-ac','1','-ar','24000','-b:a','40k',mp3],check=True)
  if i%100==0: print(i,len(items),flush=True)
json.dump(manifest, open(os.path.join(os.path.dirname(__file__),'../../public/course/audio.json'),'w'), ensure_ascii=False)
print('done',len(manifest))
