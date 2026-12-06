/*
 * Курс «HSK 1 с нуля»: путь уроков по учебнику 新HSK教程 1.
 * Каждый урок учебника — юнит пути: слова каждого текста, прописи новых иероглифов,
 * диалог, грамматика и повторение; после каждых трёх уроков — контрольная раздела.
 * Уроки состоят из коротких упражнений (выбор, картинки, аудирование, сборка фразы из плиток,
 * подбор пар, пропуски, прописи). XP, серия дней, сердца и комбо хранятся в localStorage
 * и синхронизируются с сервером, если пользователь вошёл.
 */
import { api, state, esc, $, $$, shuffle, toast, go, speak, ttsSupported, plural } from './core.js';
import { loadHanziWriter, HZ_GRID } from './study.js';

const KEY = 'flashy-course-hsk1';
const MAX_HEARTS = 5;
const HEART_MS = 30 * 60 * 1000; // одно сердце восстанавливается за 30 минут
const DAILY_GOAL = 30;
const PUNCT = /[，。！？、：；,.!?:;“”"'（）()…—\s]/g;

/* Имена героев учебника: в словарях уроков их нет, но во фразах они нужны целиком. */
const NAMES = {
  王一飞: 'Wáng Yīfēi', 小语: 'Xiǎoyǔ', 李文: 'Lǐ Wén', 陈天中: 'Chén Tiānzhōng', 白家月: 'Bái Jiāyuè', 安妮: 'Ānnī',
  刘明: 'Liú Míng', 王一雪: 'Wáng Yīxuě', 杨同乐: 'Yáng Tónglè', 刘小雪: 'Liú Xiǎoxuě', 刘小明: 'Liú Xiǎomíng',
  一飞: 'Yīfēi', 家月: 'Jiāyuè', 同乐: 'Tónglè', 小胡: 'Xiǎo Hú', 小雪: 'Xiǎoxuě', 小明: 'Xiǎomíng', 天中: 'Tiānzhōng',
  学生们: 'xuéshengmen', 售货员: 'shòuhuòyuán', 服务员: 'fúwùyuán',
};

/* ================================================================ данные курса */
let COURSE = null;
async function loadCourse() {
  if (COURSE) return COURSE;
  const res = await fetch('/course/hsk1.json');
  if (!res.ok) throw new Error('Не удалось загрузить курс');
  COURSE = prepare(await res.json());
  try { AUDIO = await (await fetch('/course/audio.json')).json(); } catch { AUDIO = {}; }
  return COURSE;
}

const isHan = (ch) => /[㐀-鿿]/.test(ch);
const hanOf = (s) => [...s].filter(isHan);
/** Делит пиньинь слова на слоги, чтобы узнать чтение каждого иероглифа. */
function syllables(py) {
  return py.toLowerCase().replace(/['’]/g, ' ').split(/\s+/).flatMap((p) => p.match(/[^aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]*[aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+(?:ng|n(?![aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ])|r(?![aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]))?/g) || []);
}

function prepare(c) {
  const dict = new Map(); // иероглифы → слово (первое появление)
  const charPy = new Map();
  const allWords = [];
  for (const L of c.lessons) {
    L.words.forEach((w, i) => {
      w.id = `${L.n}:${i}`;
      w.lesson = L.n;
      if (!dict.has(w.hz)) dict.set(w.hz, w);
      allWords.push(w);
      const ch = hanOf(w.hz), sy = syllables(w.py);
      if (ch.length === sy.length) ch.forEach((x, k) => { if (!charPy.has(x)) charPy.set(x, sy[k]); });
    });
    L.texts.forEach((t) => t.lines.forEach((ln, i) => { ln.lesson = L.n; ln.text = t.n; ln.i = i; ln.id = `${L.n}.${t.n}.${i}`; }));
  }
  for (const [hz, py] of Object.entries(NAMES)) if (!dict.has(hz)) dict.set(hz, { hz, py, ru: '', name: true });
  const maxLen = Math.max(...[...dict.keys()].map((k) => k.length));

  /** Делит фразу на слова курса (жадно, самое длинное совпадение). */
  function tokenize(zh) {
    const s = zh.replace(PUNCT, '');
    const out = [];
    for (let i = 0; i < s.length;) {
      if (!isHan(s[i])) { // цифры и латиница — одним куском
        let j = i;
        while (j < s.length && !isHan(s[j])) j++;
        out.push({ t: s.slice(i, j) });
        i = j;
        continue;
      }
      let len = Math.min(maxLen, s.length - i);
      while (len > 1 && !dict.has(s.slice(i, i + len))) len--;
      const t = s.slice(i, i + len);
      const w = dict.get(t);
      out.push({ t, py: w ? w.py : charPy.get(t) || '', ru: w ? w.ru : '' });
      i += len;
    }
    return out;
  }

  // Узлы пути.
  const nodes = [];
  const seenChars = new Set();
  c.sections.forEach((sec, si) => { sec.n = si + 1; for (const n of sec.lessons) c.lessons[n - 1].section = sec.n; });
  for (const L of c.lessons) {
    L.texts.forEach((t) => {
      const words = L.words.filter((w) => w.text === t.n);
      if (words.length) nodes.push({ id: `${L.n}w${t.n}`, kind: 'words', lesson: L.n, text: t.n, words, title: `Слова · текст ${t.n}` });
      const chars = [];
      for (const w of words) for (const ch of hanOf(w.hz)) if (!seenChars.has(ch)) { seenChars.add(ch); chars.push({ ch, py: charPy.get(ch) || '', word: w }); }
      // Не больше 6 иероглифов за шаг, части примерно поровну.
      const parts = Math.ceil(chars.length / 6), size = Math.ceil(chars.length / Math.max(1, parts));
      for (let k = 0; k < parts; k++) {
        const part = chars.slice(k * size, (k + 1) * size);
        nodes.push({ id: `${L.n}h${t.n}${k + 1}`, kind: 'write', lesson: L.n, text: t.n, chars: part, title: `Прописи: ${part.map((x) => x.ch).join(' ')}` });
      }
      nodes.push({ id: `${L.n}d${t.n}`, kind: 'dialog', lesson: L.n, text: t.n, title: `Диалог ${t.n}` });
    });
    nodes.push({ id: `${L.n}g`, kind: 'grammar', lesson: L.n, title: 'Грамматика' });
    nodes.push({ id: `${L.n}r`, kind: 'review', lesson: L.n, title: 'Повторение урока' });
    const sec = c.sections[L.section - 1];
    if (sec.lessons[sec.lessons.length - 1] === L.n) nodes.push({ id: `s${sec.n}`, kind: 'exam', lesson: L.n, lessons: sec.lessons, title: `Контрольная раздела ${sec.n}` });
  }
  // Слова, известные к началу каждого узла (для вариантов ответа и повторений).
  const known = [];
  nodes.forEach((nd, i) => {
    nd.index = i;
    const before = i ? known[i - 1] : [];
    known.push(nd.kind === 'words' ? before.concat(nd.words) : before);
    nd.known = known[i];
  });
  for (const L of c.lessons) for (const t of L.texts) for (const ln of t.lines) ln.tokens = tokenize(ln.zh);
  for (const L of c.lessons) for (const f of L.fill) f.tokens = tokenize(f.q.replace('___', ''));
  Object.assign(c, { nodes, dict, charPy, allWords, tokenize, byId: new Map(nodes.map((n) => [n.id, n])) });
  return c;
}

/* ================================================================ прогресс */
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayBefore = (key) => { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() - 1); return today(d); };

function blank() {
  return { v: 1, done: {}, xp: 0, days: {}, streak: { count: 0, last: '' }, hearts: MAX_HEARTS, heartsAt: Date.now(), words: {}, settings: { pinyin: true, sound: true }, updatedAt: 0 };
}
function load() {
  let p;
  try { p = JSON.parse(localStorage.getItem(KEY)); } catch { p = null; }
  p = { ...blank(), ...(p || {}) };
  p.settings = { ...blank().settings, ...p.settings };
  refillHearts(p);
  return p;
}
function save(p) {
  p.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* память переполнена — прогресс останется на сервере */ }
}
function refillHearts(p) {
  if (p.hearts >= MAX_HEARTS) { p.hearts = MAX_HEARTS; p.heartsAt = Date.now(); return; }
  const add = Math.floor((Date.now() - p.heartsAt) / HEART_MS);
  if (add > 0) { p.hearts = Math.min(MAX_HEARTS, p.hearts + add); p.heartsAt += add * HEART_MS; }
  if (p.hearts >= MAX_HEARTS) p.heartsAt = Date.now();
}
/** Серия «на сегодня»: если вчера не занимались, она прервалась. */
function streakNow(p) {
  const t = today();
  return p.streak.last === t || p.streak.last === dayBefore(t) ? p.streak.count : 0;
}

/** Объединяет прогресс с двух устройств: берём лучшее из обоих. */
function merge(a, b) {
  if (!b) return a;
  const m = { ...a, done: { ...b.done }, days: { ...b.days }, words: { ...b.words } };
  for (const [k, v] of Object.entries(a.done)) m.done[k] = Math.max(v, m.done[k] || 0);
  for (const [k, v] of Object.entries(a.days)) m.days[k] = Math.max(v, m.days[k] || 0);
  for (const [k, v] of Object.entries(a.words)) if (!m.words[k] || (v.last || 0) > (m.words[k].last || 0)) m.words[k] = v;
  m.xp = Math.max(a.xp || 0, b.xp || 0);
  const sa = a.streak || {}, sb = b.streak || {};
  m.streak = (sb.last || '') > (sa.last || '') || (sb.last === sa.last && (sb.count || 0) > (sa.count || 0)) ? sb : sa;
  return m;
}

async function pull(p) {
  if (!state.user) return p;
  try {
    const r = await api('/api/course/hsk1');
    if (r.data) { const m = merge(p, r.data); save(m); return m; }
  } catch { /* офлайн — работаем с локальным */ }
  return p;
}
function push(p, answers = 0) {
  if (!state.user) return;
  api('/api/course/hsk1', { method: 'PUT', body: { data: p, answers } }).catch(() => {});
}

/* ================================================================ звук */
let audioCtx = null;
function beep(ok) {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const notes = ok ? [[660, 0], [880, 0.09]] : [[300, 0], [220, 0.12]];
    for (const [f, d] of notes) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = ok ? 'sine' : 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.18, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + d);
      o.stop(t + d + 0.2);
    }
  } catch { /* без звука */ }
}
/*
 * Озвучка: заранее записанные нейросетевым голосом клипы (public/course/audio, Kokoro v1.1-zh)
 * для всех слов, иероглифов и реплик курса; мужские роли диалогов — мужским голосом.
 * Если клипа нет (или он не загрузился), говорит лучший китайский голос браузера.
 */
let AUDIO = {};
let clip = null;
const MALE_ROLES = new Set(['李文', '陈天中', '刘明', '杨同乐', '刘小明', '胡医生']);
function bestVoice() {
  if (!ttsSupported) return null;
  const zh = speechSynthesis.getVoices().filter((v) => /^(zh|cmn)/i.test(v.lang) && !/HK|TW|yue/i.test(v.lang));
  const rank = (v) => (/Xiaoxiao|Xiaoyi|Yunxi|Yunjian|Natural|Online/i.test(v.name) ? 3 : /Google/i.test(v.name) ? 2 : /Tingting|Meijia|Lili|Premium|Enhanced/i.test(v.name) ? 1 : 0);
  return zh.sort((a, b) => rank(b) - rank(a))[0] || null;
}
function sayTts(text, slow) {
  if (!ttsSupported) return;
  const v = bestVoice();
  if (!v) return speak(text, 'zh-CN', slow ? 0.6 : 0.95);
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v; u.lang = v.lang; u.rate = slow ? 0.6 : 0.95;
  speechSynthesis.speak(u);
}
function clipFor(text, who) {
  const first = who && MALE_ROLES.has(who) ? 'm' : 'f';
  return AUDIO[`${first}|${text}`] || AUDIO[`${first === 'm' ? 'f' : 'm'}|${text}`];
}
function stopSay() {
  if (clip) { clip.onended = null; clip.pause(); clip = null; }
  if (ttsSupported) speechSynthesis.cancel();
}
function say(zh, slow, who, onEnd) {
  const text = zh.replace(/___/g, '').trim();
  stopSay();
  const id = clipFor(text, who);
  if (!id) { sayTts(text, slow); if (onEnd) setTimeout(onEnd, 400 + text.length * 250); return; }
  const a = new Audio(`/course/audio/${id}.mp3`);
  a.playbackRate = slow ? 0.7 : 1;
  a.preservesPitch = true;
  a.onended = () => { if (clip === a) clip = null; if (onEnd) onEnd(); };
  clip = a;
  a.play().catch(() => sayTts(text, slow));
}

/* ================================================================ генератор упражнений */
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const uniqBy = (arr, f) => { const s = new Set(); return arr.filter((x) => { const k = f(x); if (s.has(k)) return false; s.add(k); return true; }); };

function distractors(w, pool, n, key = 'hz') {
  const cand = shuffle(uniqBy(pool.filter((x) => x[key] !== w[key] && x.ru !== w.ru && x.hz !== w.hz), (x) => x[key]));
  // Сначала слова той же длины — так вариант не выдаёт себя количеством знаков.
  cand.sort((a, b) => (Math.abs(a.hz.length - w.hz.length) - Math.abs(b.hz.length - w.hz.length)));
  return cand.slice(0, n);
}
const TONES = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' };
/** Тот же пиньинь с другими тонами: упражнение на тоны. */
function toneVariants(py) {
  const out = new Set();
  for (let k = 0; k < 12 && out.size < 6; k++) {
    let changed = false;
    const v = py.replace(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/g, (ch) => {
      if (changed && Math.random() < 0.5) return ch;
      for (const [base, set] of Object.entries(TONES)) {
        const i = set.indexOf(ch);
        if (i >= 0) { changed = true; let j; do j = Math.floor(Math.random() * 5); while (j === i); return j === 4 ? base : set[j]; }
      }
      return ch;
    });
    if (v !== py) out.add(v);
  }
  return [...out];
}

function wordExercise(w, pool, type) {
  const others = pool.length >= 4 ? pool : COURSE.allWords;
  type ||= pick(['pickRu', 'pickHz', 'listen', 'pinyin', w.img ? 'pickImg' : 'pickRu']);
  if (type === 'pickImg') {
    const d = distractors(w, others.filter((x) => x.img), 3);
    if (d.length < 3) type = 'pickHz';
    else return { type, w, opts: shuffle([w, ...d]) };
  }
  if (type === 'pinyin') {
    const tv = toneVariants(w.py);
    const d = tv.slice(0, 2).concat(distractors(w, others, 3, 'py').map((x) => x.py)).filter((x, i, a) => x !== w.py && a.indexOf(x) === i).slice(0, 3);
    if (d.length < 3) type = 'pickRu';
    else return { type, w, opts: shuffle([w.py, ...d]) };
  }
  const d = distractors(w, others, 3, type === 'pickRu' ? 'ru' : 'hz');
  return { type, w, opts: shuffle([w, ...d]) };
}

const ruWords = (s) => s.replace(/[.,!?«»—:;…"]/g, ' ').split(/\s+/).filter(Boolean);
const normRu = (s) => s.toLowerCase().replace(/ё/g, 'е');

function lineExercise(ln, L, type) {
  const lines = L.texts.flatMap((t) => t.lines);
  const toks = ln.tokens;
  const short = toks.length <= 9 && !/\d/.test(ln.zh);
  const ruShort = ruWords(ln.ru).length <= 9;
  if (!type) {
    const opts = [];
    if (short) opts.push('buildZh', 'buildZh', 'listenZh');
    if (ruShort) opts.push('buildRu');
    opts.push('sentRu');
    const t = L.texts.find((x) => x.n === ln.text);
    if (t && ln.i + 1 < t.lines.length) opts.push('reply');
    type = pick(opts);
  }
  if (type === 'buildZh' || type === 'listenZh') {
    const mine = new Set(toks.map((x) => x.t));
    const extra = shuffle(uniqBy(lines.flatMap((x) => x.tokens).filter((x) => !mine.has(x.t)), (x) => x.t)).slice(0, Math.min(4, Math.max(2, 10 - toks.length)));
    return { type, ln, bank: shuffle([...toks, ...extra].map((x, i) => ({ ...x, k: i }))) };
  }
  if (type === 'buildRu') {
    const mine = ruWords(ln.ru);
    const set = new Set(mine.map(normRu));
    const extra = shuffle(uniqBy(lines.flatMap((x) => ruWords(x.ru)).filter((x) => !set.has(normRu(x))), normRu)).slice(0, 4);
    return { type, ln, bank: shuffle([...mine, ...extra].map((t, i) => ({ t, k: i }))) };
  }
  if (type === 'reply') {
    const t = L.texts.find((x) => x.n === ln.text);
    const ans = t.lines[ln.i + 1];
    const d = shuffle(lines.filter((x) => x !== ans && x !== ln && x.zh !== ans.zh)).slice(0, 2);
    return { type, ln, ans, opts: shuffle([ans, ...d]) };
  }
  // sentRu: фраза → выбрать перевод
  const d = shuffle(lines.filter((x) => x !== ln && x.ru !== ln.ru)).slice(0, 2);
  return { type: 'sentRu', ln, opts: shuffle([ln, ...d]) };
}

function fillExercise(f) { return { type: 'fill', f, opts: shuffle(f.opts) }; }

function matchExercise(words) {
  const ws = uniqBy(shuffle(words), (w) => w.ru).slice(0, 5);
  return ws.length >= 3 ? { type: 'match', ws } : null;
}

/** Слова, которые чаще путают, — первыми в повторениях. */
function weakFirst(words, p) {
  const score = (w) => { const s = p.words[w.hz]; return s ? (s.bad || 0) * 3 - (s.ok || 0) + (Date.now() - (s.last || 0)) / 864e5 : 5; };
  return [...words].sort((a, b) => score(b) - score(a));
}

function buildSession(node, p) {
  const C = COURSE;
  const L = C.lessons[node.lesson - 1];
  const lessonLines = (l) => l.texts.flatMap((t) => t.lines);
  const ex = [];
  if (node.kind === 'words') {
    const pool = node.known;
    node.words.forEach((w, i) => {
      ex.push({ type: 'intro', w });
      ex.push(wordExercise(w, pool, i % 2 ? 'listen' : (w.img ? 'pickImg' : 'pickRu')));
    });
    const m = matchExercise(node.words.filter((w) => !w.proper));
    if (m) ex.push(m);
    for (const w of shuffle(node.words).slice(0, 6)) ex.push(wordExercise(w, pool));
  } else if (node.kind === 'write') {
    for (const c of node.chars) ex.push({ type: 'write', c });
    // Узнать написанные иероглифы в словах.
    for (const c of shuffle(node.chars).slice(0, 2)) ex.push(wordExercise(c.word, node.known, 'pickRu'));
  } else if (node.kind === 'dialog') {
    const t = L.texts[node.text - 1];
    ex.push({ type: 'story', L, t });
    for (const ln of t.lines) ex.push(lineExercise(ln, L));
    for (const ln of shuffle(t.lines).slice(0, 2)) ex.push(lineExercise(ln, L, ln.tokens.length <= 9 && !/\d/.test(ln.zh) ? 'buildZh' : 'sentRu'));
  } else if (node.kind === 'grammar') {
    ex.push({ type: 'tip', L });
    for (const f of L.fill) ex.push(fillExercise(f));
    for (const ln of shuffle(lessonLines(L)).slice(0, 6 - Math.min(4, L.fill.length) + 2)) ex.push(lineExercise(ln, L));
  } else if (node.kind === 'review') {
    const words = weakFirst(L.words.filter((w) => !w.proper), p);
    const m = matchExercise(words.slice(0, 8));
    if (m) ex.push(m);
    for (const w of words.slice(0, 5)) ex.push(wordExercise(w, node.known));
    for (const ln of shuffle(lessonLines(L)).slice(0, 5)) ex.push(lineExercise(ln, L));
    for (const f of shuffle(L.fill).slice(0, 2)) ex.push(fillExercise(f));
  } else if (node.kind === 'exam') {
    const ls = node.lessons.map((n) => C.lessons[n - 1]);
    const words = weakFirst(ls.flatMap((l) => l.words.filter((w) => !w.proper)), p);
    for (let k = 0; k < 2; k++) { const m = matchExercise(words.slice(k * 8, k * 8 + 12)); if (m) ex.push(m); }
    for (const w of shuffle(words.slice(0, 20)).slice(0, 7)) ex.push(wordExercise(w, node.known));
    for (const l of ls) for (const ln of shuffle(lessonLines(l)).slice(0, 3)) ex.push(lineExercise(ln, l));
    for (const l of ls) if (l.fill.length) ex.push(fillExercise(pick(l.fill)));
  }
  if (node.kind === 'words' || node.kind === 'write') return ex.filter(Boolean);
  // Диалог и грамматика: сначала текст или правило, затем упражнения вперемешку.
  const head = ex.filter((e) => e && (e.type === 'story' || e.type === 'tip'));
  return [...head, ...shuffle(ex.filter((e) => e && !head.includes(e)))];
}

/** Практика: слабые слова из пройденных уроков, без потери сердец. */
function buildPractice(p) {
  const doneNodes = COURSE.nodes.filter((n) => p.done[n.id]);
  const last = doneNodes[doneNodes.length - 1];
  const known = last ? last.known.filter((w) => !w.proper) : [];
  if (known.length < 4) return null;
  const words = weakFirst(known, p).slice(0, 12);
  const ex = [];
  const m = matchExercise(words.slice(0, 6));
  if (m) ex.push(m);
  for (const w of words.slice(0, 8)) ex.push(wordExercise(w, known));
  const lessons = [...new Set(doneNodes.filter((n) => n.kind === 'dialog').map((n) => n.lesson))];
  for (const n of shuffle(lessons).slice(0, 3)) {
    const L = COURSE.lessons[n - 1];
    ex.push(lineExercise(pick(L.texts.flatMap((t) => t.lines)), L));
  }
  return shuffle(ex);
}

/* ================================================================ отрисовка упражнений */
const pyOn = () => load().settings.pinyin;
function hzBlock(w, cls = '') {
  return `<span class="cz-hz ${cls}">${pyOn() && w.py ? `<ruby>${esc(w.hz)}<rt>${esc(w.py)}</rt></ruby>` : esc(w.hz)}</span>`;
}
/** Фраза по словам: у каждого слова подсказка с переводом по нажатию. */
function sentenceHtml(tokens, zh) {
  // Идём по исходной строке: знаки препинания и пробелы остаются на своих местах.
  let html = '', ti = 0, pos = 0, buf = '';
  const flush = () => {
    const tok = tokens[ti];
    const py = pyOn() && tok.py ? `<rt>${esc(tok.py)}</rt>` : '';
    html += `<button class="cz-tok" data-tip="${esc([tok.py, tok.ru].filter(Boolean).join(' — '))}"><ruby>${esc(buf)}${py}</ruby></button>`;
    ti++; pos = 0; buf = '';
  };
  for (const ch of zh) {
    const tok = tokens[ti];
    if (tok && ch === tok.t[pos]) {
      buf += ch; pos++;
      if (pos === tok.t.length) flush();
    } else if (buf && /\s/.test(ch)) buf += ch;
    else html += `<span class="cz-punct">${esc(ch)}</span>`;
  }
  return html;
}
const speakerBtn = (big) => `<button class="cz-say${big ? ' big' : ''}" data-say title="Послушать">🔊</button>${big ? '<button class="cz-say slow" data-slow title="Медленно">🐢</button>' : ''}`;

/**
 * Каждое упражнение: render(host, ctx) → { check() → { ok, right } }.
 * ctx.ready(bool) включает кнопку «Проверить», ctx.done(ok) — для упражнений без проверки.
 */
const RENDER = {
  intro(host, ctx, e) {
    const w = e.w;
    host.innerHTML = `<p class="cz-label">Новое слово</p>
      <div class="cz-intro">${w.img ? `<div class="cz-emoji">${w.img}</div>` : ''}
        <div class="cz-intro-hz">${esc(w.hz)}</div><div class="cz-intro-py">${esc(w.py)}${speakerBtn()}</div>
        <div class="cz-intro-ru">${esc(w.ru)}</div>${w.pos ? `<div class="cz-pos">${esc(w.pos)} · ${esc(w.en)}</div>` : `<div class="cz-pos">${esc(w.en)}</div>`}</div>`;
    $('[data-say]', host).onclick = () => say(w.hz);
    say(w.hz);
    ctx.ready(true, 'Дальше');
    return { check: () => ({ ok: true, silent: true }) };
  },

  tip(host, ctx, e) {
    const L = e.L;
    host.innerHTML = `<p class="cz-label">💡 Грамматика урока ${L.n}</p>
      <div class="cz-tips">${L.grammar.map((g) => `<div class="cz-tip">${esc(g)}</div>`).join('')}</div>`;
    ctx.ready(true, 'Понятно');
    return { check: () => ({ ok: true, silent: true }) };
  },

  story(host, ctx, e) {
    const { L, t } = e;
    host.innerHTML = `<p class="cz-label">💬 Урок ${L.n} · текст ${t.n}</p><p class="cz-scene">${esc(t.scene)}</p>
      <div class="cz-story">${t.lines.map((ln, i) => `<div class="cz-line${i % 2 ? ' right' : ''}">
        <div class="cz-who">${esc(ln.who)}<span>${esc(NAMES[ln.who] || COURSE.dict.get(ln.who)?.py || '')}</span></div>
        <div class="cz-bubble"><div class="cz-sent">${sentenceHtml(ln.tokens, ln.zh)}</div>
          <button class="cz-say" data-line="${i}" title="Послушать">🔊</button>
          <div class="cz-tr" hidden>${esc(ln.ru)}</div></div></div>`).join('')}</div>
      <div class="row center"><button class="btn small" data-tr>Показать перевод</button><button class="btn small" data-all>▶ Слушать весь диалог</button></div>`;
    $$('[data-line]', host).forEach((b) => (b.onclick = () => { const ln = t.lines[b.dataset.line]; say(ln.zh, false, ln.who); }));
    $('[data-tr]', host).onclick = (ev) => {
      const show = $$('.cz-tr', host).some((x) => x.hidden);
      $$('.cz-tr', host).forEach((x) => (x.hidden = !show));
      ev.target.textContent = show ? 'Скрыть перевод' : 'Показать перевод';
    };
    $('[data-all]', host).onclick = () => {
      const lines = $$('.cz-line', host);
      const play = (i) => {
        lines.forEach((x, k) => x.classList.toggle('playing', k === i));
        if (i >= t.lines.length) return;
        say(t.lines[i].zh, false, t.lines[i].who, () => setTimeout(() => host.isConnected && play(i + 1), 250));
      };
      play(0);
    };
    ctx.ready(true, 'Дальше');
    return { check: () => ({ ok: true, silent: true }) };
  },

  pickRu(host, ctx, e) { return choice(host, ctx, e, 'Что это значит?', `<div class="cz-prompt">${hzBlock(e.w, 'big')}${speakerBtn()}</div>`, (w) => esc(w.ru), (w) => w === e.w, () => esc(e.w.ru), () => say(e.w.hz)); },
  pickHz(host, ctx, e) { return choice(host, ctx, e, `Как сказать «${esc(e.w.ru)}»?`, '', (w) => hzBlock(w), (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)})`, null, 'cards'); },
  pickImg(host, ctx, e) { return choice(host, ctx, e, `Выберите: «${esc(e.w.ru)}»`, '', (w) => `<div class="cz-emoji">${w.img}</div>${hzBlock(w)}`, (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)})`, null, 'cards img'); },
  listen(host, ctx, e) { return choice(host, ctx, e, 'Что вы услышали?', `<div class="cz-prompt">${speakerBtn(true)}</div>`, (w) => `<span class="cz-hz">${esc(w.hz)}</span>`, (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)}) — ${esc(e.w.ru)}`, () => say(e.w.hz), 'cards'); },
  pinyin(host, ctx, e) { return choice(host, ctx, e, 'Как это читается?', `<div class="cz-prompt"><span class="cz-hz big">${esc(e.w.hz)}</span>${speakerBtn()}</div>`, (py) => esc(py), (py) => py === e.w.py, () => esc(e.w.py), null); },
  sentRu(host, ctx, e) { return choice(host, ctx, e, 'Выберите перевод', `<div class="cz-prompt sent">${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div></div>`, (ln) => esc(ln.ru), (ln) => ln === e.ln, () => esc(e.ln.ru), () => say(e.ln.zh, false, e.ln.who)); },
  reply(host, ctx, e) { return choice(host, ctx, e, 'Что ответить?', `<div class="cz-prompt sent"><div class="cz-who-inline">${esc(e.ln.who)}:</div>${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div></div>`, (ln) => `<div class="cz-sent small">${sentenceHtml(ln.tokens, ln.zh)}</div>`, (ln) => ln === e.ans, () => `${esc(e.ans.zh)} — ${esc(e.ans.ru)}`, () => say(e.ln.zh, false, e.ln.who)); },
  fill(host, ctx, e) {
    const q = esc(e.f.q).replace('___', '<span class="cz-blank" data-blank>&nbsp;</span>');
    return choice(host, ctx, e, 'Вставьте слово', `<div class="cz-prompt sent"><div class="cz-sent fill">${q}</div></div>`,
      (o) => { const w = COURSE.dict.get(o); return w ? hzBlock(w) : `<span class="cz-hz">${COURSE.tokenize(o).map((t) => (pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t))).join('')}</span>`; },
      (o) => o === e.f.a, () => esc(e.f.q.replace('___', e.f.a)), null, 'cards',
      (o) => { const b = $('[data-blank]', host); if (b) b.textContent = o; });
  },

  buildZh(host, ctx, e) { return tiles(host, ctx, e, 'Переведите на китайский', `<div class="cz-prompt sent"><div class="cz-ru">${esc(e.ln.ru)}</div></div>`, true); },
  listenZh(host, ctx, e) { return tiles(host, ctx, e, 'Соберите то, что услышали', `<div class="cz-prompt">${speakerBtn(true)}</div>`, true, () => say(e.ln.zh, false, e.ln.who)); },
  buildRu(host, ctx, e) { return tiles(host, ctx, e, 'Переведите на русский', `<div class="cz-prompt sent">${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div></div>`, false, () => say(e.ln.zh, false, e.ln.who)); },

  match(host, ctx, e) {
    const left = shuffle(e.ws), right = shuffle(e.ws);
    host.innerHTML = `<p class="cz-label">Найдите пары</p><div class="cz-match">
      <div>${left.map((w) => `<button class="cz-opt" data-l="${esc(w.id)}">${hzBlock(w)}</button>`).join('')}</div>
      <div>${right.map((w) => `<button class="cz-opt" data-r="${esc(w.id)}">${esc(w.ru)}</button>`).join('')}</div></div>`;
    let sel = null, left2 = e.ws.length, misses = 0;
    const clickL = (b) => { $$('[data-l]', host).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); sel = b; const w = e.ws.find((x) => x.id === b.dataset.l); say(w.hz); };
    $$('[data-l]', host).forEach((b) => (b.onclick = () => !b.disabled && clickL(b)));
    $$('[data-r]', host).forEach((b) => (b.onclick = () => {
      if (b.disabled || !sel) return;
      if (b.dataset.r === sel.dataset.l) {
        [b, sel].forEach((x) => { x.classList.remove('sel'); x.classList.add('ok'); x.disabled = true; });
        sel = null;
        if (--left2 === 0) setTimeout(() => ctx.done(misses === 0), 250);
      } else {
        misses++;
        [b, sel].forEach((x) => { x.classList.add('bad'); setTimeout(() => x.classList.remove('bad'), 450); });
      }
    }));
    return { check: () => ({ ok: misses === 0, right: '' }) };
  },

  write(host, ctx, e) { return writeEx(host, ctx, e); },
};

function choice(host, ctx, e, label, prompt, optHtml, isRight, rightHtml, sayFn, cls = '', onPick) {
  host.innerHTML = `<p class="cz-label">${label}</p>${prompt}<div class="cz-opts ${cls}">${e.opts.map((o, i) => `<button class="cz-opt" data-i="${i}"><span class="cz-key">${i + 1}</span>${optHtml(o)}</button>`).join('')}</div>`;
  let chosen = null;
  const btns = $$('[data-i]', host);
  btns.forEach((b) => (b.onclick = () => {
    btns.forEach((x) => x.classList.remove('sel'));
    b.classList.add('sel');
    chosen = e.opts[b.dataset.i];
    const w = chosen && chosen.hz ? chosen : null;
    if (w && e.type !== 'pickRu' && e.type !== 'listen') say(w.hz);
    if (onPick) onPick(chosen);
    ctx.ready(true);
  }));
  if (sayFn) { sayFn(); $$('[data-say]', host).forEach((b) => (b.onclick = sayFn)); $$('[data-slow]', host).forEach((b) => (b.onclick = () => (e.w ? say(e.w.hz, true) : say(e.ln.zh, true, e.ln.who)))); }
  ctx.keys = (n) => { if (btns[n]) btns[n].click(); };
  return {
    check() {
      const ok = isRight(chosen);
      btns.forEach((b) => { b.disabled = true; if (isRight(e.opts[b.dataset.i])) b.classList.add('ok'); else if (b.classList.contains('sel')) b.classList.add('bad'); });
      return { ok, right: rightHtml() };
    },
  };
}

function tiles(host, ctx, e, label, prompt, zh, sayFn) {
  host.innerHTML = `<p class="cz-label">${label}</p>${prompt}
    <div class="cz-answer" data-answer></div><div class="cz-bank" data-bank>${e.bank.map((t) => `<button class="cz-tile" data-k="${t.k}">${zh && pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t)}</button>`).join('')}</div>`;
  const answer = $('[data-answer]', host);
  const chosen = [];
  const redraw = () => {
    answer.innerHTML = chosen.map((t) => `<button class="cz-tile" data-a="${t.k}">${$(`[data-k="${t.k}"]`, host).innerHTML}</button>`).join('');
    $$('[data-k]', host).forEach((b) => b.classList.toggle('used', chosen.some((t) => String(t.k) === b.dataset.k)));
    $$('[data-a]', answer).forEach((b) => (b.onclick = () => { const i = chosen.findIndex((t) => String(t.k) === b.dataset.a); chosen.splice(i, 1); redraw(); }));
    ctx.ready(chosen.length > 0);
  };
  $$('[data-k]', host).forEach((b) => (b.onclick = () => {
    if (b.classList.contains('used')) return;
    const t = e.bank.find((x) => String(x.k) === b.dataset.k);
    chosen.push(t);
    if (zh) say(t.t);
    redraw();
  }));
  if (sayFn) { sayFn(); $$('[data-say]', host).forEach((b) => (b.onclick = sayFn)); $$('[data-slow]', host).forEach((b) => (b.onclick = () => say(e.ln.zh, true, e.ln.who))); }
  return {
    check() {
      $$('.cz-tile', host).forEach((b) => (b.disabled = true));
      if (zh) {
        const ok = chosen.map((t) => t.t).join('') === e.ln.zh.replace(PUNCT, '');
        return { ok, right: `${esc(e.ln.zh)}<br><span class="muted">${esc(e.ln.ru)}</span>` };
      }
      const ok = normRu(chosen.map((t) => t.t).join(' ')) === normRu(ruWords(e.ln.ru).join(' '));
      return { ok, right: esc(e.ln.ru) };
    },
  };
}

/** Черты иероглифов курса лежат в /course/strokes (работает офлайн); прочие — с jsDelivr. */
function loadStrokes(ch, onLoad, onError) {
  const get = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  get(`/course/strokes/${ch.codePointAt(0).toString(16)}.json`)
    .catch(() => get(`https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/${encodeURIComponent(ch)}.json`))
    .then(onLoad, onError);
}

/* Прописи внутри урока: смотрим → трафарет → по памяти (механика режима «Прописи»). */
async function writeEx(host, ctx, e) {
  const c = e.c;
  const word = c.word;
  const wordHtml = [...word.hz].map((ch) => (ch === c.ch ? `<b>${esc(ch)}</b>` : esc(ch))).join('');
  host.innerHTML = `<p class="cz-label">🖌 Пропись</p>
    <div class="cz-wr-head"><span class="cz-hz big" data-big>${esc(c.ch)}</span><div><div class="cz-wr-py">${esc(c.py)}${speakerBtn()}</div>
      <div class="muted"><span data-word>${wordHtml}</span> · ${esc(word.py)} — ${esc(word.ru)}</div></div></div>
    <div class="hz-steps" data-steps></div><p class="muted center-text" data-info>Загрузка…</p>
    <div class="hz-box cz-wr-box" data-box>${HZ_GRID}<div class="hz-target"></div></div>
    <div class="row center wrap" data-ctrl></div>`;
  $('[data-say]', host).onclick = () => say(c.ch);
  say(c.ch);
  let HW;
  try { HW = await loadHanziWriter(); } catch (err) { $('[data-info]', host).textContent = err.message; ctx.ready(true, 'Пропустить'); return { check: () => ({ ok: true, silent: true }) }; }
  const box = $('[data-box]', host);
  const size = Math.max(200, Math.min(320, window.innerWidth - 60, window.innerHeight - 380));
  box.style.width = box.style.height = size + 'px';
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const stages = ['watch', 'trace', 'free'];
  const LABEL = { watch: 'Смотрим', trace: 'Трафарет', free: 'Сами' };
  let si = 0, writer = null, strokes = 0, okAll = true;
  const info = (t) => { const el = $('[data-info]', host); if (el) el.textContent = t; };
  const ctrl = $('[data-ctrl]', host);
  ctx.cleanup = () => { if (writer) { try { writer.cancelQuiz(); writer.pauseAnimation(); } catch { /* ignore */ } } };

  function stage() {
    ctx.cleanup();
    $('.hz-target', host).innerHTML = '';
    const st = stages[si];
    // По памяти — без подсказки: иероглиф в заголовке и в слове скрыт.
    $('[data-big]', host).textContent = st === 'free' ? '？' : c.ch;
    $('[data-word]', host).innerHTML = st === 'free' ? [...word.hz].map((x) => (x === c.ch ? '<b>□</b>' : esc(x))).join('') : wordHtml;
    $('[data-steps]', host).innerHTML = stages.map((s, i) => `<span class="hz-step${i === si ? ' active' : i < si ? ' done' : ''}">${i + 1}. ${LABEL[s]}</span>`).join('');
    const w = HW.create($('.hz-target', host), c.ch, {
      width: size, height: size, padding: 10, renderer: 'svg',
      showCharacter: st === 'watch', showOutline: st !== 'free',
      strokeColor: v('--ink'), outlineColor: dark ? '#3b4642' : '#d3d9d4', highlightColor: v('--accent'), drawingColor: v('--accent'), drawingWidth: 6,
      strokeAnimationSpeed: 1, delayBetweenStrokes: 250, delayBetweenLoops: 1400,
      showHintAfterMisses: st === 'trace' ? 1 : 3, highlightOnComplete: true,
      charDataLoader: loadStrokes,
      onLoadCharDataSuccess: (d) => { strokes = d.strokes.length; info(`${plural(strokes, 'черта', 'черты', 'черт')}: ${{ watch: 'смотрите порядок', trace: 'обведите по контуру', free: 'напишите по памяти' }[st]}`); },
      onLoadCharDataError: () => { info('Нет данных о чертах (проверьте интернет).'); ctx.ready(true, 'Пропустить'); },
    });
    writer = w;
    if (st === 'watch') {
      w.loopCharacterAnimation();
      ctrl.innerHTML = '<button class="btn small" data-replay>⟲ Заново</button>';
      $('[data-replay]', ctrl).onclick = () => w.loopCharacterAnimation();
      ctx.ready(true, 'Я понял, пишу');
      ctx.onContinue = () => { si++; stage(); return true; };
      return;
    }
    ctx.ready(false, st === 'trace' ? 'Обведите иероглиф' : 'Напишите иероглиф');
    ctx.onContinue = null;
    let miss = 0, hints = 0, cur = 0;
    ctrl.innerHTML = `<button class="btn small" data-hint>💡 Подсказка</button>${st === 'free' ? '<button class="btn small" data-giveup>🤷 Не помню</button>' : '<button class="btn small" data-show>▶ Показать</button>'}`;
    const quiz = () => w.quiz({
      onMistake: () => { miss++; },
      onCorrectStroke: (d) => { cur = d.strokeNum + 1; },
      onComplete: () => {
        if (writer !== w) return;
        if (st === 'trace') { info(miss ? `Хорошо! Ошибок: ${miss}. Теперь без контура.` : 'Отлично! Теперь без контура.'); setTimeout(() => { if (writer === w) { si++; stage(); } }, 700); return; }
        const errors = miss + hints;
        const ok = errors <= Math.max(1, Math.floor(strokes / 4));
        if (!ok) okAll = false;
        ctx.done(okAll, okAll ? '' : 'Слишком много ошибок в чертах — иероглиф вернётся в конце урока.');
      },
    });
    quiz();
    $('[data-hint]', ctrl).onclick = () => { if (strokes && cur < strokes) { hints++; w.highlightStroke(cur); } };
    const show = $('[data-show]', ctrl);
    if (show) show.onclick = () => w.animateCharacter({ onComplete: () => writer === w && (w.hideCharacter(), quiz()) });
    const give = $('[data-giveup]', ctrl);
    if (give) give.onclick = () => { okAll = false; w.cancelQuiz(); w.animateCharacter({ onComplete: () => writer === w && ctx.done(false, 'Посмотрите ещё раз, как он пишется. Иероглиф вернётся в конце урока.') }); };
  }
  stage();
  return { check: () => ({ ok: okAll, silent: true }) };
}

/* ================================================================ плеер урока */
function playSession(app, { node, exercises, practice }) {
  let p = load();
  const queue = exercises.filter(Boolean).map((e) => ({ ...e }));
  let total = queue.length, doneCount = 0, combo = 0, maxCombo = 0, right = 0, wrongN = 0, answers = 0;
  const started = Date.now();
  const retried = new Map();
  let cur = null, ctx = null, phase = 'answer', onKey = null;

  document.body.classList.add('cz-playing');
  app.innerHTML = `<div class="cz-play">
    <div class="cz-top"><button class="cz-x" data-quit title="Выйти">✕</button><div class="cz-bar"><span></span></div>
      <span class="cz-hearts" data-hearts>${practice ? '🏋️' : `❤️ ${p.hearts}`}</span></div>
    <div class="cz-combo" data-combo></div>
    <div class="cz-ex" data-ex></div>
    <div class="cz-foot" data-foot><div class="cz-fb" data-fb></div><button class="cz-check" data-check disabled>Проверить</button></div></div>`;
  const exHost = $('[data-ex]', app), foot = $('[data-foot]', app), fb = $('[data-fb]', app), btn = $('[data-check]', app);
  $('[data-quit]', app).onclick = () => {
    if (doneCount && !window.confirm('Выйти из урока? Прогресс этого урока не сохранится.')) return;
    go('#/course');
  };

  function bar() {
    $('.cz-bar span', app).style.width = `${Math.min(100, (doneCount / total) * 100)}%`;
    $('[data-hearts]', app).textContent = practice ? '🏋️' : `❤️ ${p.hearts}`;
    const cb = $('[data-combo]', app);
    cb.innerHTML = combo >= 3 ? `<span>🔥 ${combo} подряд!</span>` : '';
  }

  function next() {
    if (ctx && ctx.cleanup) ctx.cleanup();
    if (!queue.length) return finish();
    cur = queue.shift();
    phase = 'answer';
    foot.className = 'cz-foot';
    fb.innerHTML = '';
    btn.textContent = 'Проверить';
    btn.disabled = true;
    ctx = {
      ready(on, label) { btn.disabled = !on; if (label) btn.textContent = label; },
      done(ok, msg) { result(ok, msg); },
    };
    bar();
    exHost.scrollTop = 0;
    const r = RENDER[cur.type](exHost, ctx, cur);
    Promise.resolve(r).then((x) => { ctx.handle = x; });
    // Подсказка к слову фразы по нажатию.
    exHost.onclick = (ev) => {
      const t = ev.target.closest('.cz-tok');
      if (!t) return;
      $$('.cz-pop', exHost).forEach((x) => x.remove());
      if (t.dataset.tip) {
        const pop = document.createElement('span');
        pop.className = 'cz-pop';
        pop.textContent = t.dataset.tip;
        t.append(pop);
        setTimeout(() => pop.remove(), 2200);
      }
      say(t.textContent.replace(t.querySelector('rt')?.textContent || '', ''));
    };
  }

  function check() {
    if (ctx.onContinue) { if (ctx.onContinue()) return; }
    if (!ctx.handle) return;
    const res = ctx.handle.check();
    result(res.ok, res.right, res.silent);
  }

  function result(ok, rightHtml, silent) {
    if (phase !== 'answer') return;
    phase = 'result';
    const graded = !silent && !['intro', 'story', 'tip'].includes(cur.type);
    if (graded || cur.type === 'write' || cur.type === 'match') {
      answers++;
      const w = cur.w || (cur.c && cur.c.word);
      if (w) {
        const s = p.words[w.hz] || { ok: 0, bad: 0 };
        s[ok ? 'ok' : 'bad']++;
        s.last = Date.now();
        p.words[w.hz] = s;
      }
      if (ok) { right++; combo++; maxCombo = Math.max(maxCombo, combo); } else { wrongN++; combo = 0; }
    }
    if (silent && cur.type !== 'write') { doneCount++; bar(); return next(); }
    doneCount++;
    if (!ok) {
      // Ошибку повторим в конце урока (одно и то же упражнение — не больше двух раз).
      const key = JSON.stringify([cur.type, cur.w?.hz, cur.ln?.id, cur.f?.q, cur.c?.ch]);
      const tries = retried.get(key) || 0;
      if (tries < 2) {
        retried.set(key, tries + 1);
        const again = regenerate(cur);
        if (again) { queue.push(again); total++; }
      }
      if (!practice && cur.type !== 'write' && cur.type !== 'match') {
        refillHearts(p);
        if (p.hearts >= MAX_HEARTS) p.heartsAt = Date.now();
        p.hearts = Math.max(0, p.hearts - 1);
      }
    }
    save(p);
    if (p.settings.sound) beep(ok);
    bar();
    foot.className = `cz-foot ${ok ? 'ok' : 'bad'}`;
    const praise = pick(['Отлично!', 'Верно!', 'Так держать!', 'Молодец!', '太好了！', '对！']);
    fb.innerHTML = ok
      ? `<div class="cz-fb-title">✔ ${praise}</div>${cur.type === 'write' || !rightHtml ? '' : `<div class="cz-fb-text">${rightHtml}</div>`}`
      : `<div class="cz-fb-title">✘ ${cur.type === 'write' || cur.type === 'match' ? 'Почти' : 'Правильный ответ:'}</div><div class="cz-fb-text">${rightHtml || ''}</div>`;
    btn.textContent = 'Дальше';
    btn.disabled = false;
    if (!practice && p.hearts <= 0) { btn.textContent = 'Дальше'; phase = 'dead'; }
  }

  function regenerate(e) {
    if (e.w && e.type !== 'intro') return wordExercise(e.w, node ? node.known : COURSE.allWords, e.type === 'pickImg' && !e.w.img ? 'pickRu' : e.type);
    if (e.ln) { const L = COURSE.lessons[e.ln.lesson - 1]; return lineExercise(e.ln, L, e.type); }
    if (e.f) return fillExercise(e.f);
    if (e.type === 'match') return matchExercise(e.ws);
    return { ...e }; // прописи — тот же иероглиф ещё раз
  }

  function outOfHearts() {
    cleanupAll();
    document.body.classList.remove('cz-playing');
    const wait = Math.ceil((HEART_MS - (Date.now() - load().heartsAt)) / 60000);
    app.innerHTML = `<div class="cz-end"><div class="cz-end-ic">💔</div><h2>Сердца закончились</h2>
      <p>Следующее сердце через ${plural(Math.max(1, wait), 'минуту', 'минуты', 'минут')}. Пока можно повторить слова — тренировка вернёт сердце.</p>
      <div class="cz-end-btns"><a class="cz-btn" href="#/course/practice">🏋️ Тренировка</a><a class="cz-btn ghost" href="#/course">На путь</a></div></div>`;
  }

  function finish() {
    cleanupAll();
    document.body.classList.remove('cz-playing');
    p = load();
    const graded = right + wrongN;
    const acc = graded ? Math.round((right / graded) * 100) : 100;
    let xp = practice ? 5 : node.kind === 'exam' ? 20 : 10;
    if (!wrongN && !practice) xp += 5;
    xp += Math.floor(maxCombo / 5) * 2;
    const t = today();
    const before = streakNow(p);
    const firstToday = p.streak.last !== t;
    if (firstToday) p.streak = { count: before + 1, last: t };
    p.xp += xp;
    p.days[t] = (p.days[t] || 0) + xp;
    if (practice) { p.hearts = Math.min(MAX_HEARTS, p.hearts + 1); if (p.hearts >= MAX_HEARTS) p.heartsAt = Date.now(); }
    else p.done[node.id] = (p.done[node.id] || 0) + 1;
    save(p);
    push(p, answers);
    const secs = Math.round((Date.now() - started) / 1000);
    const nextNode = !practice && COURSE.nodes.find((n) => !p.done[n.id]);
    const title = practice ? 'Тренировка окончена!' : node.kind === 'exam' ? 'Раздел пройден!' : 'Урок пройден!';
    app.innerHTML = `<div class="cz-end"><div class="cz-end-ic">${node && node.kind === 'exam' ? '🏆' : practice ? '💪' : '🎉'}</div><h2>${title}</h2>
      ${practice ? '<p>+1 ❤️</p>' : ''}
      <div class="cz-stats">
        <div class="cz-stat xp"><b>ВСЕГО XP</b><span>⚡ ${xp}</span></div>
        <div class="cz-stat acc"><b>${acc >= 90 ? 'ОТЛИЧНО' : acc >= 70 ? 'ХОРОШО' : 'ТОЧНОСТЬ'}</b><span>🎯 ${acc}%</span></div>
        <div class="cz-stat time"><b>${secs < 120 ? 'БЫСТРО' : 'ВРЕМЯ'}</b><span>⏱ ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</span></div>
      </div>
      ${maxCombo >= 5 ? `<p class="muted">Лучшее комбо: ${maxCombo} подряд</p>` : ''}
      <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
    const showStreak = () => {
      app.innerHTML = `<div class="cz-end"><div class="cz-streak-big">🔥<span>${p.streak.count}</span></div><h2>${plural(p.streak.count, 'день', 'дня', 'дней')} подряд!</h2>
        <div class="cz-week">${weekHtml(p)}</div>
        <p class="muted">Занимайтесь каждый день, чтобы серия не прервалась.</p>
        <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
      $('[data-go]', app).onclick = () => go('#/course' + (nextNode ? `?at=${nextNode.id}` : ''));
    };
    $('[data-go]', app).onclick = () => (firstToday ? showStreak() : go('#/course' + (nextNode ? `?at=${nextNode.id}` : '')));
  }

  function cleanupAll() {
    if (ctx && ctx.cleanup) ctx.cleanup();
    document.removeEventListener('keydown', onKey);
    stopSay();
  }

  btn.onclick = () => {
    if (phase === 'answer') check();
    else if (phase === 'dead') outOfHearts();
    else next();
  };
  onKey = (ev) => {
    if (ev.target.closest && ev.target.closest('input, textarea')) return;
    if (ev.key === 'Enter') { ev.preventDefault(); if (!btn.disabled) btn.click(); }
    else if (phase === 'answer' && /^[1-9]$/.test(ev.key) && ctx.keys) ctx.keys(Number(ev.key) - 1);
  };
  document.addEventListener('keydown', onKey);
  if (!practice && p.hearts <= 0) { outOfHearts(); return cleanupAll; }
  next();
  return () => { cleanupAll(); document.body.classList.remove('cz-playing'); };
}

function weekHtml(p) {
  const d = new Date();
  const days = [];
  for (let k = 6; k >= 0; k--) { const x = new Date(d); x.setDate(d.getDate() - k); days.push(x); }
  const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  return days.map((x) => `<span class="${p.days[today(x)] ? 'on' : ''}"><b>${names[x.getDay()]}</b><i>${p.days[today(x)] ? '🔥' : '·'}</i></span>`).join('');
}

/* ================================================================ страницы */
const KIND_IC = { words: '⭐', write: '🖌', dialog: '💬', grammar: '💡', review: '🏆', exam: '🏁' };

/** Путь курса: разделы → уроки → узлы. */
export async function renderPath(app, route) {
  const C = await loadCourse();
  let p = load();
  const draw = () => {
    refillHearts(p);
    const current = C.nodes.find((n) => !p.done[n.id]);
    const streak = streakNow(p);
    const todayXp = p.days[today()] || 0;
    const doneCount = C.nodes.filter((n) => p.done[n.id]).length;
    let html = `<div class="cz-page">
      <div class="cz-stats-bar">
        <span title="Серия дней">🔥 ${streak}</span><span title="Опыт">⚡ ${p.xp}</span>
        <span title="Сердца${p.hearts < MAX_HEARTS ? ': +1 каждые 30 минут' : ''}">❤️ ${p.hearts}</span>
        <a class="cz-guide-btn" href="#/course/practice" title="Тренировка: слабые слова, возвращает сердце">🏋️</a>
        <button class="cz-guide-btn" data-settings title="Настройки курса">⚙</button>
      </div>
      <div class="cz-goal"><div class="cz-goal-ring" style="--p:${Math.min(100, (todayXp / DAILY_GOAL) * 100)}"><span>${Math.min(todayXp, DAILY_GOAL)}/${DAILY_GOAL}</span></div>
        <div><b>Цель на день: ${DAILY_GOAL} XP</b><div class="muted">${C.source}</div>
        <div class="cz-total"><span style="width:${(doneCount / C.nodes.length) * 100}%"></span></div><div class="muted small">${doneCount} из ${C.nodes.length} шагов курса</div></div></div>`;
    for (const sec of C.sections) {
      html += `<div class="cz-section-title">Раздел ${sec.n} · ${esc(sec.title)}</div>`;
      for (const n of sec.lessons) {
        const L = C.lessons[n - 1];
        const ln = C.nodes.filter((x) => x.lesson === n);
        html += `<div class="cz-unit c${(n - 1) % 5}" id="u${n}"><div><div class="cz-unit-k">Урок ${n}</div><div class="cz-unit-t">${esc(L.ru)}</div><div class="cz-unit-zh">${esc(L.title)}</div></div>
          <a class="cz-guide" href="#/course/guide/${n}" title="Справочник урока">📖<span>Справочник</span></a></div><div class="cz-path">`;
        ln.forEach((nd, i) => {
          const done = !!p.done[nd.id];
          const isCur = current && nd.id === current.id;
          const locked = !done && !isCur;
          const off = Math.round(Math.sin((i * Math.PI) / 3.2) * 70);
          html += `<div class="cz-node-wrap" style="transform:translateX(${off}px)">
            ${isCur ? '<div class="cz-start">НАЧАТЬ</div>' : ''}
            <button class="cz-node ${nd.kind} c${(n - 1) % 5}${done ? ' done' : ''}${isCur ? ' cur' : ''}${locked ? ' locked' : ''}" data-node="${nd.id}" id="n-${nd.id}" title="${esc(nd.title)}">
            <span>${locked ? '🔒' : done && nd.kind !== 'exam' && nd.kind !== 'review' ? '✓' : KIND_IC[nd.kind]}</span></button>
            <div class="cz-node-label">${esc(nd.kind === 'write' ? nd.chars.map((c) => c.ch).join('') : nd.title)}</div></div>`;
        });
        html += '</div>';
      }
    }
    html += `<p class="muted center-text small">Материал курса — учебник «新HSK教程 1». Озвучка — синтез речи браузера.</p></div>`;
    app.innerHTML = html;
    $$('[data-node]', app).forEach((b) => (b.onclick = () => openNode(b.dataset.node)));
    $('[data-settings]', app).onclick = () => openSettings();
    const target = route.query.at || (current && current.id);
    const el = target && document.getElementById('n-' + target);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
  };

  function openNode(id) {
    const nd = C.byId.get(id);
    const done = !!p.done[id];
    const current = C.nodes.find((n) => !p.done[n.id]);
    const locked = !done && current && current.id !== id;
    $$('.cz-pop-node', app).forEach((x) => x.remove());
    const pop = document.createElement('div');
    pop.className = `cz-pop-node c${(nd.lesson - 1) % 5}${locked ? ' locked' : ''}`;
    const what = { words: `${plural(nd.words?.length || 0, 'новое слово', 'новых слова', 'новых слов')}: ${(nd.words || []).slice(0, 6).map((w) => w.hz).join('、')}${(nd.words || []).length > 6 ? '…' : ''}`,
      write: 'Порядок черт → обводка → письмо по памяти', dialog: 'Прочитайте и соберите фразы диалога', grammar: 'Правила урока и упражнения из учебника',
      review: 'Все слова и фразы урока', exam: 'Повторение трёх уроков раздела' }[nd.kind];
    pop.innerHTML = `<b>${esc(nd.title)}</b><p>${esc(what)}</p>${locked
      ? '<p class="small">Пройдите предыдущие шаги, чтобы открыть этот.</p><button class="cz-btn small" data-jump>Всё равно начать</button>'
      : `<button class="cz-btn small" data-start>${done ? 'Повторить +XP' : 'Начать +10 XP'}</button>`}`;
    document.getElementById('n-' + id).parentElement.append(pop);
    const start = () => go(`#/course/play/${id}`);
    $('[data-start]', pop)?.addEventListener('click', start);
    $('[data-jump]', pop)?.addEventListener('click', start);
    setTimeout(() => document.addEventListener('click', function close(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', close); } }), 0);
  }

  function openSettings() {
    const s = p.settings;
    const bg = document.createElement('div');
    bg.className = 'modal-backdrop';
    bg.innerHTML = `<div class="modal"><h2>Настройки курса</h2>
      <label class="row"><input type="checkbox" data-s="pinyin" ${s.pinyin ? 'checked' : ''}> Показывать пиньинь над иероглифами</label>
      <label class="row"><input type="checkbox" data-s="sound" ${s.sound ? 'checked' : ''}> Звуки правильного и неправильного ответа</label>
      <hr><button class="btn danger-ghost" data-reset>Сбросить прогресс курса</button>
      <div class="row end"><button class="btn primary" data-close>Готово</button></div></div>`;
    document.body.append(bg);
    $$('[data-s]', bg).forEach((c) => (c.onchange = () => { p.settings[c.dataset.s] = c.checked; save(p); push(p); }));
    $('[data-close]', bg).onclick = () => { bg.remove(); draw(); };
    $('[data-reset]', bg).onclick = () => {
      if (!window.confirm('Сбросить весь прогресс курса HSK 1? Это нельзя отменить.')) return;
      p = { ...blank(), settings: p.settings };
      save(p); push(p);
      bg.remove(); draw();
    };
  }

  draw();
  if (state.user) { p = await pull(p); draw(); }
}

export async function renderPlay(app, route, id) {
  const C = await loadCourse();
  const node = C.byId.get(id);
  if (!node) throw new Error('Шаг курса не найден');
  const p = load();
  return playSession(app, { node, exercises: buildSession(node, p) });
}

export async function renderPractice(app) {
  await loadCourse();
  const ex = buildPractice(load());
  if (!ex) {
    app.innerHTML = '<div class="cz-end"><div class="cz-end-ic">🏋️</div><h2>Пока нечего повторять</h2><p>Пройдите первые шаги курса — и здесь появятся слова для тренировки.</p><div class="cz-end-btns"><a class="cz-btn" href="#/course">На путь</a></div></div>';
    return;
  }
  return playSession(app, { node: null, exercises: ex, practice: true });
}

/** Справочник урока: слова с озвучкой, тексты, грамматика. */
export async function renderGuide(app, route, n) {
  const C = await loadCourse();
  const L = C.lessons[Number(n) - 1];
  if (!L) throw new Error('Урок не найден');
  app.innerHTML = `<div class="cz-page guide">
    <a class="btn ghost small" href="#/course?at=${L.n}w1">← К пути</a>
    <div class="cz-unit c${(L.n - 1) % 5}"><div><div class="cz-unit-k">Урок ${L.n} · справочник</div><div class="cz-unit-t">${esc(L.ru)}</div><div class="cz-unit-zh">${esc(L.title)}</div></div></div>
    <h2>Слова</h2><div class="cz-vocab">${L.words.map((w) => `<button class="cz-voc" data-hz="${esc(w.hz)}">${w.img ? `<i>${w.img}</i>` : ''}<span class="cz-hz">${esc(w.hz)}</span><span class="cz-py">${esc(w.py)}</span><span class="cz-vru">${esc(w.ru)}</span></button>`).join('')}</div>
    <h2>Грамматика</h2>${L.grammar.map((g) => `<div class="cz-tip">${esc(g)}</div>`).join('')}
    <h2>Тексты</h2>${L.texts.map((t) => `<h3>Текст ${t.n}</h3><p class="cz-scene">${esc(t.scene)}</p>
      ${t.lines.map((ln) => `<div class="cz-gline"><button class="cz-say" data-zh="${esc(ln.zh)}" data-who="${esc(ln.who)}">🔊</button><div><b>${esc(ln.who)}:</b> <span class="cz-sent small">${sentenceHtml(ln.tokens, ln.zh)}</span><div class="muted">${esc(ln.ru)}</div></div></div>`).join('')}`).join('')}
    ${L.bonus ? `<h2>Бонус</h2><div class="cz-tip"><div class="cz-sent small">${esc(L.bonus.zh)}</div><div class="muted">${esc(L.bonus.py)}</div><div>${esc(L.bonus.ru)}</div><button class="cz-say" data-zh="${esc(L.bonus.zh)}">🔊</button></div>` : ''}
  </div>`;
  $$('[data-hz]', app).forEach((b) => (b.onclick = () => say(b.dataset.hz)));
  $$('[data-zh]', app).forEach((b) => (b.onclick = () => say(b.dataset.zh, false, b.dataset.who)));
  app.onclick = (ev) => { const t = ev.target.closest('.cz-tok'); if (t && t.dataset.tip) toast(`${t.querySelector('ruby').firstChild.textContent} — ${t.dataset.tip}`); };
  return () => { app.onclick = null; };
}
