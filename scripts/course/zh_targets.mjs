/*
 * Всё китайское, что приложение может произнести, и что из этого есть в записях учебников.
 * Запуск: node scripts/course/zh_targets.mjs > /путь/zh-targets.json
 * Правила те же, что в public/js/course.js: слова, иероглифы прописей, слова внутри фраз, реплики, тетрадь, теория.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(HERE, '../../public/course');
const read = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
const src = fs.readFileSync(path.join(HERE, '../../public/js/course.js'), 'utf8');
// Имена и знаки препинания берём из самого приложения, чтобы списки не разошлись.
const BASE_NAMES = eval('(' + /const BASE_NAMES = (\{[\s\S]*?\});/.exec(src)[1] + ')');
const PUNCT = eval(/const PUNCT = (\/.*?\/\w*);/.exec(src)[1]);
const isHan = (ch) => /[㐀-鿿]/.test(ch), hanOf = (s) => [...s].filter(isHan);
const V = 'aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ';
const syllables = (py) => py.toLowerCase().replace(/['’]/g, ' ').split(/\s+/).flatMap((p) => p.match(new RegExp(`[^${V}]*[${V}]+(?:ng(?![${V}])|n(?![${V}])|r(?![${V}]))?`, 'g')) || []);
const MALE = ['李文', '陈天中', '刘明', '杨同乐', '刘小明', '胡医生'];
const clean = (s) => s.replace(/___/g, '').trim();
const out = [];
const bookKey = (lv) => read(path.join(HERE, `book_audio${lv === 1 ? '' : `-hsk${lv}`}.json`), []);
for (const lv of [1, 2, 3, 4]) {
  const suf = lv === 1 ? '' : `-hsk${lv}`;
  const c = read(path.join(PUB, `hsk${lv}.json`)), theory = read(path.join(PUB, `theory${suf}.json`), {}), wb = read(path.join(PUB, `workbook${suf}.json`), { lessons: {} }).lessons || {};
  const males = new Set([...MALE, ...(c.males || [])]);
  const dict = new Map(), charPy = new Map();
  const addW = (hz, py) => { if (!dict.has(hz)) dict.set(hz, py); const ch = hanOf(hz), sy = syllables(py); if (ch.length === sy.length) ch.forEach((x, k) => { if (!charPy.has(x)) charPy.set(x, sy[k]); }); };
  for (const L of c.lessons) for (const w of L.words) addW(w.hz, w.py);
  for (const [hz, py] of Object.entries({ ...BASE_NAMES, ...(c.names || {}) })) if (!dict.has(hz)) dict.set(hz, py);
  for (const w of c.prev || []) addW(w.hz, w.py);
  for (const [ch, py] of Object.entries(c.chars || {})) if (!charPy.has(ch)) charPy.set(ch, py);
  const maxLen = Math.max(...[...dict.keys()].map((k) => k.length));
  const tokens = (zh) => { const s = zh.replace(PUNCT, ''), r = []; for (let i = 0; i < s.length;) { if (!isHan(s[i])) { i++; continue; } let n = Math.min(maxLen, s.length - i); while (n > 1 && !dict.has(s.slice(i, i + n))) n--; r.push(s.slice(i, i + n)); i += n; } return r; };
  const seen = new Map();
  const add = (t, kind, py = '', male = false) => { t = clean(t); if (!t || !hanOf(t).length) return; const was = seen.get(t); if (!was) seen.set(t, { lv, t, kind, py, male }); else if (was.kind === 'fill' && kind !== 'fill') Object.assign(was, { kind, py: py || was.py, male }); };
  const phrase = (t, male, kind = 'line') => { add(t, kind, '', male); for (const x of tokens(t)) add(x, 'tok', dict.get(x) || charPy.get(x) || ''); };
  for (const L of c.lessons) {
    for (const w of L.words) { add(w.hz, 'word', w.py); }
    for (const t of L.texts) for (const ln of t.lines) { phrase(ln.zh, males.has(ln.who)); for (const x of [ln.who]) if (dict.has(x)) add(x, 'tok', dict.get(x)); }
    for (const f of L.fill || []) { phrase(f.q.replace('___', f.a), false, 'fill'); f.opts.forEach((o) => add(o, 'tok', dict.get(o) || '')); }
    if (L.bonus) add(L.bonus.zh, 'line');
    for (const w of L.words) for (const ch of hanOf(w.hz)) add(ch, 'char', charPy.get(ch) || '');
  }
  for (const b of Object.values(wb)) {
    for (const x of b.match?.opts || []) phrase(x[0], false);
    for (const x of b.match?.items || []) phrase(x[0], false);
    for (const x of b.fill || []) phrase(x[0].replace('___', x[1]), false, 'fill');
    for (const x of b.read || []) { phrase(x[0], false); add(x[2], 'line'); x[4].forEach((o) => phrase(o, false, 'fill')); }
  }
  for (const cards of Object.values(theory)) for (const cd of cards) { for (const e of cd.ex || []) add(e[0], 'line', e[1]); for (const o of cd.q?.opts || []) if (hanOf(o).length && !/[А-Яа-я]/.test(o)) add(o, 'line'); }
  if (lv === 1) [...'妈麻马骂'].forEach((ch, i) => add(ch, 'char', ['mā', 'má', 'mǎ', 'mà'][i]));
  const book = new Set(bookKey(lv).map((m) => m.text));
  for (const x of seen.values()) out.push({ ...x, book: book.has(x.t) });
}
process.stdout.write(JSON.stringify(out));
