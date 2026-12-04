import json,re,sys,collections
tsv, slov, out = sys.argv[1:4]
d=json.load(open(slov))
E=[e for e in d['entries'] if e['level']!='C2' and e['terms']['en']['status']=='ok' and e['terms']['ru']['status']!='quarantined']
def stem(ru):
    w=re.sub(r'\(.*?\)','',ru.lower().replace('ё','е')).strip().split()
    w=w[0] if w else ''
    w=re.sub(r'(ся|сь)$','',w)
    return w if len(w)<=4 else w[:min(5,max(3,len(w)-3))]
# English sentence -> best Russian translations
pairs=collections.defaultdict(list)
for line in open(tsv,encoding='utf-8-sig'):
    p=line.rstrip('\n').split('\t')
    if len(p)!=4: continue
    rid,ru,eid,en=p
    pairs[(eid,en)].append((rid,ru))
print('pairs',len(pairs),file=sys.stderr)
tok=re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*")
index=collections.defaultdict(list)
sents=[]
for (eid,en),rus in pairs.items():
    words=tok.findall(en)
    if not 4<=len(words)<=12: continue
    if en[:1].islower() or len(en)>90: continue
    i=len(sents); sents.append((eid,en,rus,len(words)))
    for w in set(x.lower() for x in words): index[w].append(i)
BAD={'beat','beating','beaten','sex','sexy','drunk','kill','killed','kills','suicide','rape','naked','hate','hates','stupid','idiot','damn','hell','fuck','shit','bitch','gun','guns','die','died','dead','murder','murdered','prostitute','whore','beer','wine','vodka','drugs','cigarette'}
used=set(); res={}
for e in sorted(E,key=lambda e:-e['rank']):  # редкие слова выбирают первыми
    term=e['terms']['en']['term']; st=stem(e['terms']['ru']['term'])
    parts=[x.lower() for x in tok.findall(term)]
    if not parts: continue
    cand=set(index.get(parts[0],[]))
    for w in parts[1:]: cand&=set(index.get(w,[]))
    best=None
    for i in cand:
        eid,en,rus,n=sents[i]
        if i in used: continue
        if any(w.lower() in BAD and w.lower() not in parts for w in tok.findall(en)): continue
        if len(parts)>1 and not re.search(r'\b'+re.escape(term.lower())+r'\b', en.lower()): continue
        hit=[r for r in rus if st and st in r[1].lower().replace('ё','е')]
        if not hit: continue
        score=abs(n-7)+(0 if n>=5 else 2)
        if best is None or score<best[0] or (score==best[0] and int(eid)<int(best[1])):
            best=(score,eid,en,hit[0][1],hit[0][0])
    if best:
        used.add(next(i for i in cand if sents[i][0]==best[1]))
        res[e['key']]=[best[1],best[2],best[3],best[4]]
json.dump(res,open(out,'w'),ensure_ascii=False)
print('examples',len(res),'of',len(E),file=sys.stderr)
