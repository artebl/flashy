/*
 * Курс китайского «HSK с нуля»: путь уроков по учебникам 新HSK教程 1–3 и HSK Standard Course 4.
 * Уровень (HSK 1–4) выбирается на странице курса, у каждого уровня свой прогресс (flashy-course-hskN).
 * Каждый урок учебника — юнит пути: слова каждого текста, прописи новых иероглифов,
 * диалог, грамматика и повторение; после каждых трёх уроков — контрольная раздела.
 * Перед каждым уроком короткая интерактивная теория, в самом начале юнит «Звуки и тоны».
 * Уроки состоят из коротких упражнений (выбор, картинки, аудирование, тоны, сборка фразы из плиток,
 * подбор пар, пропуски, прописи). Ограничений нет: все шаги открыты, сердец нет.
 * Отдельный режим «Слова» — карточки по урокам и разделам. XP, серия дней и комбо хранятся
 * в localStorage и синхронизируются с сервером, если пользователь вошёл.
 */
import { api, state, esc, $, $$, shuffle, toast, go, speak, ttsSupported, plural } from './core.js';
import { loadHanziWriter, HZ_GRID } from './study.js';
import { bao, ic, confetti, mascot } from './bao.js';
import { setCourse, commonSettingsHtml, bindCommonSettings } from './topbar.js';
import { unitBtn, openLevels, scrollToLevel, nextLevelBtn } from './nav.js';
import { playDeck, deckModes } from './cards.js';
import { nyCount } from './newyear.js';
import { audioCtx, sfx, haptic, comboStrike, flyBy, lessonIntro, fxPrefs, micSession, loadSfx, glideTo, landBounce, wireBank, fillBar } from './fx.js';

/* Уровни HSK: у каждого свой файл курса (/course/hskN.json), своя озвучка и свой прогресс. */
export const HSK_LEVELS = [1, 2, 3, 4];
const LEVEL_KEY = 'flashy-hsk-level';
/** Текущий уровень HSK (выбранный на странице курса). */
export function hskLevel() {
  let n = 1;
  try { n = Number(localStorage.getItem(LEVEL_KEY)) || 1; } catch { /* ignore */ }
  return HSK_LEVELS.includes(n) ? n : 1;
}
/** Переключить уровень HSK: следующий рендер загрузит его курс и прогресс. */
export function setHskLevel(n) {
  n = Number(n);
  if (!HSK_LEVELS.includes(n)) return;
  try { localStorage.setItem(LEVEL_KEY, String(n)); } catch { /* ignore */ }
}
let LEVEL = hskLevel();
const courseId = () => `hsk${LEVEL}`;
const keyOf = () => `flashy-course-${courseId()}`;
const DAILY_GOAL = 30;
/** Варианты цели дня (XP). */
const GOALS = [[10, 'Лёгкая', '5 минут'], [20, 'Обычная', '10 минут'], [30, 'Серьёзная', '15 минут'], [50, 'Интенсив', '25 минут']];
const goalOf = (p) => (p.settings && GOALS.some((g) => g[0] === p.settings.goal) ? p.settings.goal : DAILY_GOAL);
const FREEZE_MAX = 2;
const PUNCT = /[，。！？、：；,.!?:;“”"'（）()…—\s]/g;

/* Имена героев учебника: в словарях уроков их нет, но во фразах они нужны целиком. */
const BASE_NAMES = {
  王一飞: 'Wáng Yīfēi', 小语: 'Xiǎoyǔ', 李文: 'Lǐ Wén', 陈天中: 'Chén Tiānzhōng', 白家月: 'Bái Jiāyuè', 安妮: 'Ānnī',
  刘明: 'Liú Míng', 王一雪: 'Wáng Yīxuě', 杨同乐: 'Yáng Tónglè', 刘小雪: 'Liú Xiǎoxuě', 刘小明: 'Liú Xiǎomíng',
  一飞: 'Yīfēi', 家月: 'Jiāyuè', 同乐: 'Tónglè', 小胡: 'Xiǎo Hú', 小雪: 'Xiǎoxuě', 小明: 'Xiǎomíng', 天中: 'Tiānzhōng',
  学生们: 'xuéshengmen', 售货员: 'shòuhuòyuán', 服务员: 'fúwùyuán',
};
/** Имена героев текущего уровня: общие + из файла курса (поле names). */
let NAMES = BASE_NAMES;

/* ================================================================ данные курса */
let COURSE = null;
const loading = new Map();
async function loadCourse() {
  LEVEL = hskLevel();
  if (COURSE && COURSE.level === LEVEL) return COURSE;
  const lv = LEVEL;
  if (!loading.has(lv)) {
    // У HSK 1 файлы без суффикса (так они появились первыми), у остальных уровней — с суффиксом -hskN.
    const extra = (name) => `/course/${lv === 1 ? name : `${name}-hsk${lv}`}.json`;
    const opt = (url, dflt) => fetch(url).then((r) => (r.ok ? r.json() : dflt)).catch(() => dflt);
    loading.set(lv, (async () => {
      const res = await fetch(`/course/hsk${lv}.json`);
      if (!res.ok) throw new Error('Не удалось загрузить курс');
      const [data, audio, theory, book] = await Promise.all([
        res.json(), opt(extra('audio'), {}), opt(extra('theory'), {}), opt(extra('workbook'), { lessons: {} }),
      ]);
      data.level = lv;
      data.audio = audio;
      data.theory = theory;
      data.book = book.lessons || {};
      return prepare(data);
    })().finally(() => loading.delete(lv)));
  }
  const c = await loading.get(lv);
  if (lv === hskLevel()) { COURSE = c; AUDIO = c.audio; MALES = new Set([...MALE_ROLES, ...(c.males || [])]); NAMES = { ...BASE_NAMES, ...(c.names || {}) }; }
  return COURSE || c;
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
  for (const [hz, py] of Object.entries({ ...BASE_NAMES, ...(c.names || {}) })) if (!dict.has(hz)) dict.set(hz, { hz, py, ru: '', name: true });
  // Слова прошлых уровней (поле prev) нужны для пиньиня и подсказок во фразах; в уроки они не входят.
  for (const w of c.prev || []) {
    if (!dict.has(w.hz)) dict.set(w.hz, { ...w, prev: true });
    const ch = hanOf(w.hz), sy = syllables(w.py);
    if (ch.length === sy.length) ch.forEach((x, k) => { if (!charPy.has(x)) charPy.set(x, sy[k]); });
  }
  for (const [ch, py] of Object.entries(c.chars || {})) if (!charPy.has(ch)) charPy.set(ch, py);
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
  // Юнит «Старт»: тоны и пиньинь до первого урока.
  if (c.theory[0]) {
    nodes.push({ id: '0t', kind: 'theory', lesson: 0, title: 'Звуки и тоны' });
    nodes.push({ id: '0k', kind: 'tones', lesson: 0, title: 'Тоны на слух' });
  }
  for (const L of c.lessons) {
    if (c.theory[L.n]) nodes.push({ id: `${L.n}t`, kind: 'theory', lesson: L.n, title: 'Теория урока' });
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
    if (c.book[L.n]) nodes.push({ id: `${L.n}b`, kind: 'book', lesson: L.n, title: 'Рабочая тетрадь' });
    nodes.push({ id: `${L.n}r`, kind: 'review', lesson: L.n, title: 'Повторение урока' });
    const sec = c.sections[L.section - 1];
    if (sec.lessons[sec.lessons.length - 1] === L.n) nodes.push({ id: `s${sec.n}`, kind: 'exam', lesson: L.n, section: sec.n, lessons: sec.lessons, title: `Контрольная раздела ${sec.n}` });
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
/** Где продолжать: первый непройденный шаг после самого дальнего пройденного. */
/** С какого шага начинать: выбранный уровень (p.from — номер урока, с которого старт). */
const startIdx = (p) => (p.from ? Math.max(0, COURSE.nodes.findIndex((n) => n.lesson >= p.from)) : 0);
function nextNode(p) {
  let last = startIdx(p) - 1;
  COURSE.nodes.forEach((n, i) => { if (p.done[n.id] && i > last) last = i; });
  return COURSE.nodes.slice(last + 1).find((n) => !p.done[n.id]) || COURSE.nodes.find((n) => !p.done[n.id]) || null;
}
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayBefore = (key) => { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() - 1); return today(d); };

function blank() {
  return { v: 2, done: {}, xp: 0, days: {}, streak: { count: 0, last: '' }, words: {}, cards: {}, srs: {}, chests: {}, freeze: { n: 1, t: 0 }, frozen: {}, settings: { pinyin: true, sound: true, goal: DAILY_GOAL, remind: false, remindAt: '19:00' }, updatedAt: 0 };
}
function load() {
  let p;
  try { p = JSON.parse(localStorage.getItem(keyOf())); } catch { p = null; }
  p = { ...blank(), ...(p || {}) };
  p.settings = { ...blank().settings, ...p.settings };
  p.cards ||= {};
  p.srs ||= {};
  p.chests ||= {};
  p.freeze ||= { n: 1, t: 0 };
  p.frozen ||= {};
  applyFreeze(p);
  fxPrefs.sound = p.settings.sound !== false;
  fxPrefs.haptics = p.settings.haptics !== false;
  return p;
}
function save(p) {
  p.updatedAt = Date.now();
  try { localStorage.setItem(keyOf(), JSON.stringify(p)); } catch { /* память переполнена — прогресс останется на сервере */ }
}
/** Заморозка серии: пропущенные дни закрываются заморозками, если их хватает. Возвращает, сколько потрачено. */
function applyFreeze(p) {
  const t = today(), last = p.streak.last;
  if (!last || !p.streak.count || !p.freeze.n) return 0;
  const missed = [];
  for (let d = dayBefore(t); d > last && missed.length <= p.freeze.n; d = dayBefore(d)) missed.push(d);
  if (!missed.length || missed.length > p.freeze.n) return 0;
  p.freeze = { n: p.freeze.n - missed.length, t: Date.now() };
  for (const d of missed) p.frozen[d] = 1;
  p.streak = { ...p.streak, last: dayBefore(t) };
  p.frozeNote = (p.frozeNote || 0) + missed.length;
  save(p);
  return missed.length;
}
/** Начисляет опыт за занятие: серия, цель дня, заработанная заморозка. */
function award(p, xp) {
  const t = today(), goal = goalOf(p);
  const was = p.days[t] || 0;
  const firstToday = p.streak.last !== t;
  if (firstToday) p.streak = { count: streakNow(p) + 1, last: t };
  p.xp += xp;
  p.days[t] = was + xp;
  let freezeEarned = false;
  if (firstToday && p.streak.count % 7 === 0 && p.freeze.n < FREEZE_MAX) { p.freeze = { n: p.freeze.n + 1, t: Date.now() }; freezeEarned = true; }
  return { firstToday, goalHit: was < goal && was + xp >= goal, freezeEarned };
}
/** Серия «на сегодня»: если вчера не занимались, она прервалась. */
function streakNow(p) {
  const t = today();
  return p.streak.last === t || p.streak.last === dayBefore(t) ? p.streak.count : 0;
}

/** Объединяет прогресс с двух устройств: берём лучшее из обоих. */
function merge(a, b) {
  if (!b) return a;
  const m = { ...a, done: { ...b.done }, days: { ...b.days }, words: { ...b.words }, cards: { ...(b.cards || {}), ...(a.cards || {}) } };
  // Отметка карточки: время со знаком (плюс — знаю, минус — ещё учу); важнее та, что поставлена позже.
  for (const [k, v] of Object.entries(b.cards || {})) if (Math.abs(v) > Math.abs(m.cards[k] || 0)) m.cards[k] = v;
  for (const [k, v] of Object.entries(a.done)) m.done[k] = Math.max(v, m.done[k] || 0);
  for (const [k, v] of Object.entries(a.days)) m.days[k] = Math.max(v, m.days[k] || 0);
  for (const [k, v] of Object.entries(a.words)) if (!m.words[k] || (v.last || 0) > (m.words[k].last || 0)) m.words[k] = v;
  m.chests = { ...(b.chests || {}), ...(a.chests || {}) };
  m.srs = { ...(b.srs || {}) };
  for (const [k, v] of Object.entries(a.srs || {})) if (!m.srs[k] || (v.t || 0) > (m.srs[k].t || 0)) m.srs[k] = v;
  m.xp = Math.max(a.xp || 0, b.xp || 0);
  const fa = a.freeze || { n: 1, t: 0 }, fb = b.freeze || { n: 1, t: 0 };
  m.freeze = (fb.t || 0) > (fa.t || 0) ? fb : fa;
  m.frozen = { ...(b.frozen || {}), ...(a.frozen || {}) };
  m.settings = { ...(b.settings || {}), ...(a.settings || {}) };
  const sa = a.streak || {}, sb = b.streak || {};
  m.streak = (sb.last || '') > (sa.last || '') || (sb.last === sa.last && (sb.count || 0) > (sa.count || 0)) ? sb : sa;
  return m;
}

async function pull(p) {
  if (!state.user) return p;
  try {
    const r = await api(`/api/course/${courseId()}`);
    if (r.data) { const m = merge(p, r.data); save(m); return m; }
  } catch { /* офлайн — работаем с локальным */ }
  return p;
}
function push(p, answers = 0) {
  if (!state.user) return;
  api(`/api/course/${courseId()}`, { method: 'PUT', body: { data: p, answers } }).catch(() => {});
}

/* ================================================================ звук */
/*
 * Всё звучание курса идёт через один AudioContext: он «разблокируется» первым касанием
 * (iOS и Safari иначе молча не играют звук, запущенный не из обработчика нажатия),
 * а клипы скачиваются заранее целиком, без Range-запросов, и декодируются в память.
 * Озвучка — заранее подготовленные клипы (public/course/audio): реплики диалогов, слова и скороговорки —
 * записи дикторов из аудио к учебнику 新HSK教程 1 (scripts/course/book_audio.py), остальное — нейросетевой голос.
 * Нет клипа — говорит лучший китайский голос браузера.
 */
const ac = audioCtx;

/** Звук и вибрация ответа: верно, ошибка, серия, конец урока. Сами эффекты в fx.js. */
function beep(kind) {
  const name = kind === true || kind === 'ok' ? 'ok' : kind === false || kind === 'bad' ? 'bad' : kind;
  sfx(name);
  haptic(name);
}

let AUDIO = {};
const MALE_ROLES = new Set(['李文', '陈天中', '刘明', '杨同乐', '刘小明', '胡医生']);
/** Мужские роли текущего уровня: общие + из файла курса (поле males). */
let MALES = MALE_ROLES;
const bufs = new Map(); // id → Promise<{ buf, url }>
function clipFor(text, who) {
  const first = who && MALES.has(who) ? 'm' : 'f';
  return AUDIO[`${first}|${text}`] || AUDIO[`${first === 'm' ? 'f' : 'm'}|${text}`];
}
function loadClip(id) {
  if (!bufs.has(id)) {
    const pr = fetch(`/course/audio/${id}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((ab) => {
        const url = URL.createObjectURL(new Blob([ab.slice(0)], { type: 'audio/mpeg' }));
        return new Promise((res, rej) => ac().decodeAudioData(ab, (buf) => res({ buf, url }), rej));
      });
    pr.catch(() => bufs.delete(id));
    bufs.set(id, pr);
  }
  return bufs.get(id);
}
/** Скачать клипы заранее: озвучка в упражнении начинается без задержки. */
function prefetch(texts) {
  if (!ac()) return;
  for (const [t, who] of texts) { const id = clipFor(t.replace(/___/g, '').trim(), who); if (id) loadClip(id).catch(() => {}); }
}

function bestVoice() {
  if (!ttsSupported) return null;
  const zh = speechSynthesis.getVoices().filter((v) => /^(zh|cmn)/i.test(v.lang) && !/HK|TW|yue/i.test(v.lang));
  const rank = (v) => (/Xiaoxiao|Xiaoyi|Yunxi|Yunjian|Natural|Online/i.test(v.name) ? 3 : /Google/i.test(v.name) ? 2 : /Tingting|Meijia|Lili|Premium|Enhanced/i.test(v.name) ? 1 : 0);
  return zh.sort((a, b) => rank(b) - rank(a))[0] || null;
}
function sayTts(text, slow, onEnd) {
  if (!ttsSupported) { if (onEnd) setTimeout(onEnd, 300); return; }
  const v = bestVoice();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'zh-CN';
  u.rate = slow ? 0.6 : 0.95;
  if (onEnd) u.onend = onEnd;
  speechSynthesis.speak(u);
}

let playing = null; // { stop() }
let sayBtn = null; // кнопка, нажатая для следующего say(): она подсвечивается, пока звучит
let sayToken = 0;
function stopSay() {
  sayToken++;
  if (playing) { try { playing.stop(); } catch { /* ignore */ } playing = null; }
  if (ttsSupported) speechSynthesis.cancel();
  $$('.cz-say.on').forEach((b) => b.classList.remove('on'));
}
/** Произнести фразу: клип курса или, если его нет, голос браузера. btn — кнопка, которая «пульсирует», пока звучит. */
function say(zh, slow, who, onEnd, btn) {
  const text = zh.replace(/___/g, '').trim();
  stopSay();
  btn ||= sayBtn; sayBtn = null;
  const my = sayToken;
  const done = () => { if (my !== sayToken) return; playing = null; if (btn) btn.classList.remove('on'); if (onEnd) onEnd(); };
  if (btn) btn.classList.add('on');
  const id = clipFor(text, who);
  if (!id || !ac()) { sayTts(text, slow, done); return; }
  loadClip(id).then(({ buf, url }) => {
    if (my !== sayToken) return;
    const c = ac();
    if (slow) {
      // Медленно — через <audio>: он замедляет, не понижая голос.
      const a = new Audio(url);
      a.playbackRate = 0.7; a.preservesPitch = true; a.webkitPreservesPitch = true;
      a.onended = done;
      playing = { stop: () => { a.onended = null; a.pause(); } };
      a.play().catch(() => playBuf(0.78));
      return;
    }
    playBuf(1);
    function playBuf(rate) {
      if (c.state !== 'running') c.resume().catch(() => {});
      const src = c.createBufferSource();
      src.buffer = buf; src.playbackRate.value = rate;
      src.connect(c.destination);
      src.onended = done;
      playing = { stop: () => { src.onended = null; src.stop(); } };
      src.start();
    }
  }).catch(() => { if (my === sayToken) sayTts(text, slow, done); });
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

/** Тон слога: 1–4, 0 — лёгкий (без знака). */
function toneOf(syl) {
  for (const set of Object.values(TONES)) for (let i = 0; i < 4; i++) if (syl.includes(set[i])) return i + 1;
  return 0;
}
/** Тот же слог со всеми четырьмя тонами: [ā, á, ǎ, à]. */
function allTones(syl) {
  for (const [base, set] of Object.entries(TONES)) {
    const i = [...set].findIndex((ch) => syl.includes(ch));
    if (i >= 0) return [0, 1, 2, 3].map((k) => syl.replace(set[i], set[k]));
  }
  return null;
}
/* Многозвучные иероглифы: отдельно голос может прочитать их не тем тоном, что в слове урока. */
const POLY = new Set('了的得地着那哪行长还都觉要会和便少大为一不子个么们'.split(''));
/** Иероглифы с понятным тоном и записанным клипом — для упражнений «Какой тон?». */
function toneChars(words) {
  const out = [];
  const seen = new Set();
  for (const w of words) for (const ch of hanOf(w.hz)) {
    const syl = COURSE.charPy.get(ch);
    if (!syl || seen.has(ch) || POLY.has(ch) || !toneOf(syl) || !clipFor(ch)) continue;
    seen.add(ch);
    out.push({ ch, syl, w });
  }
  return out;
}
function toneExercise(t) { return { type: 'tone', t, opts: allTones(t.syl) }; }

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
    if (t && ln.i + 1 < t.lines.length && t.lines[ln.i + 1].who !== ln.who) opts.push('reply');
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
  if (node.kind === 'theory') {
    for (const card of C.theory[node.lesson] || []) ex.push({ type: 'learn', card }, { type: 'tq', card, opts: shuffle(card.q.opts.map((o, i) => ({ o, ok: i === card.q.a }))) });
    if (node.lesson === 0) {
      ex.push({ type: 'toneDemo' });
      for (const t of shuffle(toneChars(C.lessons[0].words)).slice(0, 4)) ex.push(toneExercise(t));
    }
    return ex;
  }
  if (node.kind === 'tones') {
    ex.push({ type: 'toneDemo' });
    for (const t of shuffle(toneChars(C.lessons.slice(0, 2).flatMap((l) => l.words))).slice(0, 10)) ex.push(toneExercise(t));
    return ex;
  }
  if (node.kind === 'words') {
    const pool = node.known;
    node.words.forEach((w, i) => {
      ex.push({ type: 'intro', w });
      ex.push(wordExercise(w, pool, i % 2 ? 'listen' : (w.img ? 'pickImg' : 'pickRu')));
    });
    const m = matchExercise(node.words.filter((w) => !w.proper));
    if (m) ex.push(m);
    for (const w of shuffle(node.words).slice(0, 6)) ex.push(wordExercise(w, pool));
    // Говорение: одно-два новых слова вслух.
    if (speakOn()) shuffle(node.words.filter((w) => hanOf(w.hz).length >= 2 && !w.proper)).slice(0, node.words.length >= 4 ? 2 : 1)
      .forEach((w, i) => ex.splice(Math.min(ex.length, node.words.length * 2 + 1 + i * 3), 0, speakExercise(w)));
    // Тоны на слух: два иероглифа из новых слов.
    shuffle(toneChars(node.words)).slice(0, 2).forEach((t, i) => ex.splice(Math.min(ex.length, 6 + i * 5), 0, toneExercise(t)));
  } else if (node.kind === 'write') {
    for (const c of node.chars) ex.push({ type: 'write', c });
    // Узнать написанные иероглифы в словах.
    for (const c of shuffle(node.chars).slice(0, 2)) ex.push(wordExercise(c.word, node.known, 'pickRu'));
  } else if (node.kind === 'dialog') {
    const t = L.texts[node.text - 1];
    ex.push({ type: 'story', L, t });
    for (const ln of t.lines) ex.push(lineExercise(ln, L));
    for (const ln of shuffle(t.lines).slice(0, 2)) ex.push(lineExercise(ln, L, ln.tokens.length <= 9 && !/\d/.test(ln.zh) ? 'buildZh' : 'sentRu'));
    if (speakOn()) for (const ln of shuffle(t.lines.filter(sayable)).slice(0, 2)) ex.push(speakExercise(ln));
  } else if (node.kind === 'grammar') {
    ex.push({ type: 'tip', L });
    for (const f of L.fill) ex.push(fillExercise(f));
    for (const ln of shuffle(lessonLines(L)).slice(0, 6 - Math.min(4, L.fill.length) + 2)) ex.push(lineExercise(ln, L));
  } else if (node.kind === 'book') {
    const B = C.book[node.lesson];
    ex.push({ type: 'bookIntro', L });
    const mopts = B.match.opts.map(([zh, ru]) => ({ zh, ru, tokens: C.tokenize(zh) }));
    for (const [zh, ru, a] of B.match.items) ex.push({ type: 'bookMatch', q: { zh, ru, tokens: C.tokenize(zh) }, ans: mopts[a], opts: shuffle(mopts) });
    for (const [q, a, opts, ru] of B.fill) ex.push({ type: 'fill', f: { q, a, opts, ru, tokens: C.tokenize(q.replace('___', '')) }, opts: shuffle(opts) });
    for (const [zh, ru, ask, askRu, opts, a] of B.read) ex.push({ type: 'bookRead', text: { zh, ru, tokens: C.tokenize(zh) }, ask, askRu, opts: shuffle(opts.map((o, i) => ({ o, ok: i === a }))) });
    return ex;
  } else if (node.kind === 'review') {
    const words = weakFirst(L.words.filter((w) => !w.proper), p);
    const m = matchExercise(words.slice(0, 8));
    if (m) ex.push(m);
    for (const w of words.slice(0, 5)) ex.push(wordExercise(w, node.known));
    for (const ln of shuffle(lessonLines(L)).slice(0, 5)) ex.push(lineExercise(ln, L));
    for (const f of shuffle(L.fill).slice(0, 2)) ex.push(fillExercise(f));
    if (speakOn()) {
      const ln = shuffle(lessonLines(L).filter(sayable))[0];
      if (ln) ex.push(speakExercise(ln));
      const w = shuffle(words.filter((x) => hanOf(x.hz).length >= 2))[0];
      if (w) ex.push(speakExercise(w));
    }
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

/* ================================================================ интервальное повторение */
/*
 * Слова из пройденных уроков возвращаются, когда пора: коробки Лейтнера.
 * p.srs[hz] = { b: коробка 0…6, d: дата следующего повторения, t: когда менялось }.
 * Верный ответ в день повторения — слово переезжает в следующую коробку (интервал растёт),
 * ошибка — обратно в первую, и слово вернётся завтра.
 */
const SRS_DAYS = [1, 2, 4, 7, 14, 30, 60];
const addDays = (key, n) => { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() + n); return today(d); };
/** Слова из уже пройденных шагов попадают в повторение (и у тех, кто прошёл уроки до этой функции). */
function srsSeed(p, now = false) {
  const t = today();
  let added = 0;
  for (const n of COURSE.nodes) {
    if (!p.done[n.id] || !['words', 'write', 'review'].includes(n.kind)) continue;
    const ws = n.kind === 'words' ? n.words : n.kind === 'write' ? n.chars.map((c) => c.word) : COURSE.lessons[n.lesson - 1].words;
    for (const w of ws) if (w && !w.proper && !p.srs[w.hz]) { p.srs[w.hz] = { b: 0, d: now ? t : addDays(t, 1), t: Date.now() }; added++; }
  }
  return added;
}
/** Один раз переносит в повторение слова уроков, пройденных до появления повторения. */
function srsInit(p) {
  if (p.srsInit) return;
  srsSeed(p, true);
  p.srsInit = 1;
  save(p);
}
/** Карточка «Пора повторить» для пути, слов и главной. */
function dueCard(n, cls = '') {
  return `<a class="cz-due ${cls}" href="#/course/review"><span class="cz-due-ic">${ic('repeat')}</span>
    <span class="cz-due-t"><b>Пора повторить</b><small>${plural(n, 'слово ждёт', 'слова ждут', 'слов ждут')} повторения</small></span>
    <span class="cz-due-go">Повторить</span><span class="cz-due-arr">${ic('next')}</span></a>`;
}
function srsDue(p) {
  const t = today();
  const words = uniqBy(COURSE.allWords.filter((w) => !w.proper && p.srs[w.hz] && p.srs[w.hz].d <= t), (w) => w.hz);
  return words.sort((a, b) => (p.srs[a.hz].d < p.srs[b.hz].d ? -1 : p.srs[a.hz].d > p.srs[b.hz].d ? 1 : p.srs[a.hz].b - p.srs[b.hz].b));
}
/** Первый ответ на слово за занятие двигает его по коробкам. */
function srsAnswer(p, hz, ok) {
  const s = p.srs[hz];
  if (!s) return;
  const t = today();
  if (s.d <= t) {
    s.b = ok ? Math.min(SRS_DAYS.length - 1, s.b + 1) : 0;
    s.d = addDays(t, ok ? SRS_DAYS[s.b] : 1);
  } else if (!ok) {
    s.b = Math.max(0, s.b - 1);
    s.d = addDays(t, 1);
  }
  s.t = Date.now();
}
/** Занятие «Повторение»: до 12 слов, которым пора, разными типами заданий. */
function buildSrs(p) {
  const due = srsDue(p).slice(0, 12);
  if (!due.length) return [];
  const pool = uniqBy(COURSE.allWords.filter((w) => !w.proper && p.srs[w.hz]), (w) => w.hz);
  const ex = [];
  const types = ['pickRu', 'listen', 'pickHz', 'pinyin', 'listen'];
  due.forEach((w, i) => ex.push(wordExercise(w, pool.length >= 6 ? pool : COURSE.allWords.filter((x) => !x.proper), types[i % types.length])));
  const m = due.length >= 4 ? matchExercise(due.slice(0, 5)) : null;
  if (m) ex.splice(Math.min(ex.length, 4), 0, m);
  if (speakOn()) { const w = shuffle(due.filter((x) => hanOf(x.hz).length >= 2))[0]; if (w) ex.push(speakExercise(w)); }
  return ex.filter(Boolean);
}

/** Тренировка тонов: иероглифы из пройденных (или первых) уроков. */
function buildTonePractice(p) {
  const last = COURSE.nodes.filter((n) => p.done[n.id]).pop();
  const words = last && last.known.length >= 8 ? last.known : COURSE.lessons.slice(0, 2).flatMap((l) => l.words);
  return [{ type: 'toneDemo' }, ...shuffle(toneChars(words)).slice(0, 12).map(toneExercise)];
}

/** Практика: слабые слова из пройденных уроков. */
function buildPractice(p) {
  const doneNodes = COURSE.nodes.filter((n) => p.done[n.id]);
  const last = doneNodes[doneNodes.length - 1];
  const known = (last && last.known.length >= 6 ? last.known : COURSE.lessons[0].words).filter((w) => !w.proper);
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
/** Фраза для варианта ответа: без вложенных кнопок (кнопка в кнопке ломает разметку). */
const PUNCT1 = /^[，。！？、：；,.!?:;“”"'（）()…—\s]+$/;
const plainSent = (zh) => zh.split(/([，。！？、：；,.!?:;“”"'（）()…—\s]+)/).filter(Boolean)
  .map((part) => (PUNCT1.test(part) ? `<span class="cz-punct">${esc(part)}</span>` : COURSE.tokenize(part).map((t) => (pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t))).join(''))).join('');
const speakerBtn = (big) => `<button class="cz-say${big ? ' big' : ''}" data-say title="Послушать" aria-label="Послушать">${ic('speaker')}</button>${big ? `<button class="cz-say slow" data-slow title="Медленно" aria-label="Послушать медленно">${ic('slow')}</button>` : ''}`;
/** Контур тона: как движется голос. */
const TONE_PATH = ['', 'M4 6 L28 6', 'M4 19 L28 5', 'M4 9 Q11 23 17 18 T28 6', 'M4 4 L28 20'];
const toneSvg = (n) => `<svg class="cz-tone-svg" viewBox="0 0 32 24" aria-hidden="true"><path d="${TONE_PATH[n]}"/></svg>`;
const TONE_NAME = ['лёгкий', 'ровный', 'вверх', 'вниз и вверх', 'вниз'];
const hasHan = (s) => /[㐀-鿿]/.test(s) && !/[А-Яа-яЁё]/.test(s);
/** Пример теории: фраза, чтение, перевод; нажатие — послушать. */
const exampleHtml = ([zh, py, ru], i) => `<button class="cz-ex-line" data-exi="${i}"><span class="cz-ex-say">${ic('speaker')}</span>
  <span><span class="cz-hz">${esc(zh)}</span><span class="cz-ex-py">${esc(py)}</span><span class="cz-ex-ru">${esc(ru)}</span></span></button>`;

/**
 * Каждое упражнение: render(host, ctx) → { check() → { ok, right } }.
 * ctx.ready(bool) включает кнопку «Проверить», ctx.done(ok) — для упражнений без проверки.
 */
/** Маскот-рассказчик с репликой в облачке. Мужские роли диалогов озвучивает Лун, женские Мао. */
function whoMascot(who) { return !who ? pick(['bao', 'mao', 'lun']) : MALES.has(who) ? 'lun' : 'mao'; }
const charSay = (inner, who) => `<div class="cz-char">${mascot(whoMascot(who), 'idle', 'cz-char-m')}<div class="cz-char-bubble">${inner}</div></div>`;

const RENDER = {
  intro(host, ctx, e) {
    const w = e.w;
    host.innerHTML = `<p class="cz-label">Новое слово</p>
      <div class="cz-intro">${w.img ? `<div class="cz-emoji">${w.img}</div>` : ''}
        <div class="cz-intro-hz">${esc(w.hz)}</div><div class="cz-intro-py">${esc(w.py)}${speakerBtn()}</div>
        <div class="cz-intro-ru">${esc(w.ru)}</div>${w.pos ? `<div class="cz-pos">${esc(w.pos)} · ${esc(w.en)}</div>` : `<div class="cz-pos">${esc(w.en)}</div>`}</div>`;
    $('[data-say]', host).onclick = (ev) => say(w.hz, false, null, null, ev.currentTarget);
    say(w.hz, false, null, null, $('[data-say]', host));
    ctx.ready(true, 'Дальше');
    return { check: () => ({ ok: true, silent: true }) };
  },

  /** Карточка теории: коротко, с примерами, которые можно послушать. */
  learn(host, ctx, e) {
    const c = e.card;
    host.innerHTML = `<div class="cz-learn">
      <div class="cz-learn-head">${bao(e.card.tones ? 'happy' : 'idle', 'sm')}<div class="cz-bubble-say"><p class="cz-learn-k">Теория</p><h2>${esc(c.t)}</h2></div></div>
      <p class="cz-learn-text">${esc(c.text)}</p>
      ${c.tones ? `<div class="cz-tone-grid">${['妈', '麻', '马', '骂'].map((ch, i) => `<button class="cz-tone-card t${i + 1}" data-tch="${ch}">${toneSvg(i + 1)}<b>${['mā', 'má', 'mǎ', 'mà'][i]}</b><span class="cz-hz">${ch}</span><small>${['мама', 'конопля', 'лошадь', 'ругать'][i]}</small></button>`).join('')}</div>` : ''}
      ${c.ex ? `<div class="cz-ex-list">${c.ex.map(exampleHtml).join('')}</div>` : ''}</div>`;
    $$('[data-exi]', host).forEach((b) => (b.onclick = () => say(c.ex[b.dataset.exi][0], false, null, null, b)));
    $$('[data-tch]', host).forEach((b) => (b.onclick = () => say(b.dataset.tch, false, null, null, b)));
    if (c.ex) say(c.ex[0][0], false, null, null, $('[data-exi]', host));
    ctx.ready(true, 'Понятно');
    return { check: () => ({ ok: true, silent: true }) };
  },
  /** Вопрос по карточке теории. */
  tq(host, ctx, e) {
    const zh = e.opts.some((x) => hasHan(x.o));
    return choice(host, ctx, e, esc(e.card.q.ask), '', (x) => (hasHan(x.o) ? `<span class="cz-hz">${esc(x.o)}</span>` : esc(x.o)), (x) => x && x.ok,
      () => { const r = e.opts.find((x) => x.ok).o; return hasHan(r) ? `<span class="cz-hz">${esc(r)}</span>` : esc(r); }, null, zh ? 'zh' : '',
      (x) => { if (hasHan(x.o)) say(x.o); });
  },
  /** Четыре тона: послушать каждый перед упражнениями. */
  toneDemo(host, ctx) {
    host.innerHTML = `<p class="cz-label">Послушайте четыре тона</p>
      <div class="cz-tone-grid">${['妈', '麻', '马', '骂'].map((ch, i) => `<button class="cz-tone-card t${i + 1}" data-tch="${ch}">${toneSvg(i + 1)}<b>${['mā', 'má', 'mǎ', 'mà'][i]}</b><span class="cz-hz">${ch}</span><small>${i + 1}-й · ${TONE_NAME[i + 1]}</small></button>`).join('')}</div>
      <p class="muted center-text">Нажмите на каждый. Дальше будем узнавать тон на слух.</p>`;
    const heard = new Set();
    $$('[data-tch]', host).forEach((b) => (b.onclick = () => { say(b.dataset.tch, false, null, null, b); heard.add(b.dataset.tch); b.classList.add('heard'); }));
    ctx.ready(true, 'Дальше');
    return { check: () => ({ ok: true, silent: true }) };
  },
  /** Какой тон? Слушаем слог, выбираем его запись. */
  tone(host, ctx, e) {
    const t = e.t;
    const sayIt = (b) => say(t.ch, false, null, null, b);
    const r = choice(host, ctx, e, 'Какой тон вы слышите?', `<div class="cz-prompt">${speakerBtn(true)}</div>`,
      (o) => { const n = toneOf(o); return `<span class="cz-tone-opt t${n}">${toneSvg(n)}<b class="cz-tone-py">${esc(o)}</b><small>${TONE_NAME[n]}</small></span>`; },
      (o) => o === t.syl, () => `<span class="cz-hz">${esc(t.ch)}</span> ${esc(t.syl)} · ${esc(t.w.hz)} (${esc(t.w.py)}) ${esc(t.w.ru)}`,
      () => sayIt($('[data-say]', host)), 'cards tones');
    $$('[data-slow]', host).forEach((b) => (b.onclick = () => say(t.ch, true, null, null, b)));
    return r;
  },

  /** Рабочая тетрадь: короткое вступление. */
  bookIntro(host, ctx, e) {
    host.innerHTML = `<div class="cz-learn"><div class="cz-learn-head">${bao('think', 'sm')}<div class="cz-bubble-say"><p class="cz-learn-k">Рабочая тетрадь · урок ${e.L.n}</p><h2>Задания как на экзамене</h2></div></div>
      <p class="cz-learn-text">Это задания из раздела «Чтение» рабочей тетради к учебнику: подобрать ответ на вопрос, вставить пропущенное слово и понять короткий текст. Такие же будут на экзамене HSK ${LEVEL}.</p></div>`;
    ctx.ready(true, 'Начать');
    return { check: () => ({ ok: true, silent: true }) };
  },
  /** Подобрать ответ на вопрос. */
  bookMatch(host, ctx, e) {
    return choice(host, ctx, e, 'Подберите ответ', `<div class="cz-prompt sent">${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.q.tokens, e.q.zh)}</div></div>`,
      (o) => `<div class="cz-sent small">${plainSent(o.zh)}</div>`, (o) => o === e.ans, () => `${esc(e.q.zh)} — ${esc(e.ans.zh)}<br><span class="muted">${esc(e.q.ru)} — ${esc(e.ans.ru)}</span>`,
      () => say(e.q.zh));
  },
  /** Прочитать фразу и ответить на вопрос о ней. */
  bookRead(host, ctx, e) {
    return choice(host, ctx, e, e.listen ? 'Послушайте и ответьте' : 'Прочитайте и ответьте', e.listen ? `<div class="cz-prompt">${speakerBtn(true)}</div>` : `<div class="cz-prompt sent">${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.text.tokens, e.text.zh)}</div></div>
      <p class="cz-book-ask"><span class="cz-hz">★ ${COURSE.tokenize(e.ask).map((t) => (pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t))).join('')}${/[：:]$/.test(e.ask) ? '' : ''}</span><small>${esc(e.askRu)}</small></p>`,
      (x) => `<span class="cz-hz">${COURSE.tokenize(x.o).map((t) => (pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t))).join('')}</span>`,
      (x) => x && x.ok, () => `${esc(e.text.zh)}<br>${esc(e.ask)} <b>${esc(e.opts.find((x) => x.ok).o)}</b><br><span class="muted">${esc(e.text.ru)}</span>`, () => say(e.text.zh), 'cards');
  },

  /** Экзамен: верно ли подпись (или услышанное слово) описывает картинку. */
  judge(host, ctx, e) {
    const prompt = `<div class="cz-judge"><div class="cz-emoji huge">${e.img}</div>${e.listen ? speakerBtn(true) : hzBlock(e.w, 'big')}</div>`;
    e.opts = [true, false];
    const r = choice(host, ctx, e, e.listen ? 'Слово совпадает с картинкой?' : 'Подпись совпадает с картинкой?', prompt,
      (v) => `<span class="cz-judge-opt">${ic(v ? 'check' : 'close')}<b>${v ? 'Да' : 'Нет'}</b></span>`, (v) => v === e.ok, () => `${esc(e.w.hz)} (${esc(e.w.py)}) — ${esc(e.w.ru)}`,
      e.listen ? () => say(e.w.hz) : null, 'cards judge');
    return r;
  },
  /** Экзамен: услышать слово и выбрать картинку. */
  listenImg(host, ctx, e) {
    return choice(host, ctx, e, 'Какая картинка подходит?', `<div class="cz-prompt">${speakerBtn(true)}</div>`, (w) => `<div class="cz-emoji">${w.img}</div>`,
      (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)}) — ${esc(e.w.ru)}`, () => say(e.w.hz), 'cards img');
  },
  /** Экзамен: прочитать слово и выбрать картинку. */
  readImg(host, ctx, e) {
    return choice(host, ctx, e, 'Какая картинка подходит?', `<div class="cz-prompt">${hzBlock(e.w, 'big')}</div>`, (w) => `<div class="cz-emoji">${w.img}</div>`,
      (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)}) — ${esc(e.w.ru)}`, null, 'cards img');
  },
  /** Экзамен: услышать фразу и выбрать, какая из записанных прозвучала. */
  listenPick(host, ctx, e) {
    return choice(host, ctx, e, 'Что прозвучало?', `<div class="cz-prompt">${speakerBtn(true)}</div>`, (ln) => `<div class="cz-sent small">${plainSent(ln.zh)}</div>`,
      (ln) => ln === e.ln, () => `${esc(e.ln.zh)}<br><span class="muted">${esc(e.ln.ru)}</span>`, () => say(e.ln.zh, false, e.ln.who));
  },

  tip(host, ctx, e) {
    const L = e.L;
    host.innerHTML = `<p class="cz-label">Грамматика урока ${L.n}</p>
      <div class="cz-tips">${L.grammar.map((g) => `<div class="cz-tip">${esc(g)}</div>`).join('')}</div>`;
    ctx.ready(true, 'Понятно');
    return { check: () => ({ ok: true, silent: true }) };
  },

  story(host, ctx, e) {
    const { L, t } = e;
    host.innerHTML = `<p class="cz-label">Урок ${L.n}, текст ${t.n}</p><p class="cz-scene">${esc(t.scene)}</p>
      <div class="cz-row cz-story-ctl"><button class="cz-btn ghost small" data-all>${ic('play')} Слушать диалог</button><button class="cz-btn ghost small" data-tr>${ic('eye')} Перевод</button></div>
      <div class="cz-story">${t.lines.map((ln, i) => `<div class="cz-line${i % 2 ? ' right' : ''}">
        <div class="cz-who">${esc(ln.who)}<span>${esc(NAMES[ln.who] || COURSE.dict.get(ln.who)?.py || '')}</span></div>
        <div class="cz-bubble"><div class="cz-sent">${sentenceHtml(ln.tokens, ln.zh)}</div>
          <button class="cz-say" data-line="${i}" title="Послушать" aria-label="Послушать">${ic('speaker')}</button>
          <div class="cz-tr" hidden>${esc(ln.ru)}</div></div></div>`).join('')}</div>`;
    $$('[data-line]', host).forEach((b) => (b.onclick = () => { const ln = t.lines[b.dataset.line]; say(ln.zh, false, ln.who, null, b); }));
    $('[data-tr]', host).onclick = (ev) => {
      const show = $$('.cz-tr', host).some((x) => x.hidden);
      $$('.cz-tr', host).forEach((x) => (x.hidden = !show));
      ev.currentTarget.classList.toggle('on', show);
    };
    $('[data-all]', host).onclick = () => {
      const lines = $$('.cz-line', host);
      const play = (i) => {
        lines.forEach((x, k) => x.classList.toggle('playing', k === i));
        if (i >= t.lines.length) return;
        say(t.lines[i].zh, false, t.lines[i].who, () => setTimeout(() => host.isConnected && play(i + 1), 250), $$('[data-line]', host)[i]);
      };
      play(0);
    };
    ctx.ready(true, 'Дальше');
    return { check: () => ({ ok: true, silent: true }) };
  },

  pickRu(host, ctx, e) { return choice(host, ctx, e, 'Что это значит?', `<div class="cz-prompt">${hzBlock(e.w, 'big')}${speakerBtn()}</div>`, (w) => esc(w.ru), (w) => w === e.w, () => esc(e.w.ru), () => say(e.w.hz)); },
  pickHz(host, ctx, e) { return choice(host, ctx, e, `Как сказать «${esc(e.w.ru)}»?`, '', (w) => hzBlock(w), (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)})`, null, 'cards'); },
  pickImg(host, ctx, e) { return choice(host, ctx, e, `Выберите: «${esc(e.w.ru)}»`, '', (w) => `<div class="cz-emoji">${w.img}</div>${hzBlock(w)}`, (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)})`, null, 'cards img'); },
  listen(host, ctx, e) { return choice(host, ctx, e, 'Что вы услышали?', charSay(`<div class="cz-prompt">${speakerBtn(true)}</div>`, null), (w) => `<span class="cz-hz">${esc(w.hz)}</span>`, (w) => w === e.w, () => `${esc(e.w.hz)} (${esc(e.w.py)}) — ${esc(e.w.ru)}`, () => say(e.w.hz), 'cards'); },
  pinyin(host, ctx, e) {
    // Озвучка подсказала бы ответ, поэтому сама не играет — только по кнопке.
    const r = choice(host, ctx, e, 'Как это читается?', `<div class="cz-prompt"><span class="cz-hz big">${esc(e.w.hz)}</span>${speakerBtn()}</div>`, (py) => esc(py), (py) => py === e.w.py, () => esc(e.w.py), null);
    $$('[data-say]', host).forEach((b) => (b.onclick = () => say(e.w.hz, false, null, null, b)));
    return r;
  },
  sentRu(host, ctx, e) { return choice(host, ctx, e, 'Выберите перевод', charSay(`<div class="cz-prompt sent">${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div></div>`, e.ln.who), (ln) => esc(ln.ru), (ln) => ln === e.ln, () => esc(e.ln.ru), () => say(e.ln.zh, false, e.ln.who)); },
  reply(host, ctx, e) { return choice(host, ctx, e, 'Что ответить?', charSay(`<div class="cz-prompt sent"><div class="cz-who-inline">${esc(e.ln.who)}:</div>${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div></div>`, e.ln.who), (ln) => `<div class="cz-sent small">${plainSent(ln.zh)}</div>`, (ln) => ln === e.ans, () => `${esc(e.ans.zh)} — ${esc(e.ans.ru)}`, () => say(e.ln.zh, false, e.ln.who)); },
  fill(host, ctx, e) {
    const q = esc(e.f.q).replace('___', '<span class="cz-blank" data-blank>&nbsp;</span>');
    return choice(host, ctx, e, 'Вставьте слово', `<div class="cz-prompt sent"><div class="cz-sent fill">${q}</div></div>`,
      (o) => { const w = COURSE.dict.get(o); return w ? hzBlock(w) : `<span class="cz-hz">${COURSE.tokenize(o).map((t) => (pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t))).join('')}</span>`; },
      (o) => o === e.f.a, () => esc(e.f.q.replace('___', e.f.a)), null, 'cards',
      (o) => { const b = $('[data-blank]', host); if (b) b.textContent = o; });
  },

  buildZh(host, ctx, e) { return tiles(host, ctx, e, 'Переведите на китайский', `<div class="cz-prompt sent"><div class="cz-ru">${esc(e.ln.ru)}</div></div>`, true); },
  listenZh(host, ctx, e) { return tiles(host, ctx, e, 'Соберите то, что услышали', charSay(`<div class="cz-prompt">${speakerBtn(true)}</div>`, e.ln.who), true, () => say(e.ln.zh, false, e.ln.who)); },
  buildRu(host, ctx, e) { return tiles(host, ctx, e, 'Переведите на русский', charSay(`<div class="cz-prompt sent">${speakerBtn()}<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div></div>`, e.ln.who), false, () => say(e.ln.zh, false, e.ln.who)); },

  match(host, ctx, e) {
    const left = shuffle(e.ws), right = shuffle(e.ws);
    host.innerHTML = `<p class="cz-label">Найдите пары</p><div class="cz-match">
      <div>${left.map((w) => `<button class="cz-opt" data-l="${esc(w.id)}">${hzBlock(w)}</button>`).join('')}</div>
      <div>${right.map((w) => `<button class="cz-opt" data-r="${esc(w.id)}">${esc(w.ru)}</button>`).join('')}</div></div>`;
    let sel = null, left2 = e.ws.length, misses = 0;
    const clickL = (b) => { $$('[data-l]', host).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); sel = b; const w = e.ws.find((x) => x.id === b.dataset.l); say(w.hz); };
    ctx.keys = null;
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
  speak(host, ctx, e) { return speakEx(host, ctx, e); },
};

/* ================================================================ «Почему так?» */
/*
 * Разбор ответа без интернета: всё собирается из данных курса.
 * Слово — чтение по слогам с тонами, иероглифы по отдельности, чем выбранный вариант отличается.
 * Тон — как движется голос у правильного и у выбранного тона, и как их не путать.
 * Фраза — перевод по словам и правила урока, которые в ней работают.
 */
const TONE_HOW = ['', 'ровно и высоко, как будто поёте', 'снизу вверх, как переспрашиваете «да?»', 'опускается вниз и чуть поднимается', 'резко сверху вниз, как команда «стоп!»'];
const TONE_PAIRS = {
  '2-3': '2-й сразу идёт вверх. 3-й сначала проседает вниз, а в быстрой речи часто так и остаётся низким.',
  '1-4': '1-й держится на одной высоте. 4-й начинается высоко и резко падает.',
  '1-2': '1-й ровный. 2-й поднимается, как вопрос.',
  '3-4': '3-й низкий и «проседает». 4-й короткий и падает сверху.',
  '2-4': '2-й поднимается, 4-й падает: они зеркальные.',
  '1-3': '1-й высокий и ровный, 3-й низкий, с провалом.',
};
const bareSyl = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ü/g, 'u');
const bare = (py) => syllables(py).map(bareSyl).join(' ');
const toneChip = (syl) => { const n = toneOf(syl); return `<span class="cz-why-syl t${n}">${n ? toneSvg(n) : ''}<b>${esc(syl)}</b><small>${n ? `${n}-й` : 'лёгкий'}</small></span>`; };

/** Особые правила чтения: два третьих тона, 不 и 一. */
function sandhi(hz, py) {
  const sy = syllables(py), ch = hanOf(hz), out = [];
  for (let i = 0; i + 1 < sy.length; i++) if (toneOf(sy[i]) === 3 && toneOf(sy[i + 1]) === 3) { out.push(`Два третьих тона подряд (${esc(sy[i])} ${esc(sy[i + 1])}): первый произносится как второй.`); break; }
  if (ch.length === sy.length) ch.forEach((c, i) => {
    const nx = sy[i + 1] && toneOf(sy[i + 1]);
    if (c === '不' && nx === 4) out.push('不 перед 4-м тоном читается bú: 不是 bú shì.');
    if (c === '一' && nx) out.push(`一 перед ${nx === 4 ? '4-м тоном читается yí' : 'другими тонами читается yì'}.`);
  });
  return out;
}

function wordBlock(w) {
  const ch = hanOf(w.hz), sy = syllables(w.py);
  const parts = ch.length > 1 && ch.length === sy.length ? ch.map((c, i) => {
    const one = COURSE.dict.get(c);
    return `<span class="cz-why-ch"><b class="cz-hz">${esc(c)}</b><small>${esc(sy[i])}${one && one.ru ? ` · ${esc(one.ru)}` : ''}</small></span>`;
  }).join('') : '';
  return `<div class="cz-why-word"><div class="cz-why-big"><span class="cz-hz">${esc(w.hz)}</span><span class="cz-why-ru">${esc(w.ru || w.en || '')}</span></div>
    <div class="cz-why-syls">${sy.map(toneChip).join('')}</div>
    ${parts ? `<div class="cz-why-chars">${parts}</div>` : ''}
    ${sandhi(w.hz, w.py).map((s) => `<p class="cz-why-note">${s}</p>`).join('')}</div>`;
}

/** Чем выбранное слово отличается от правильного. */
function contrast(w, x) {
  const out = [];
  if (bare(w.py) === bare(x.py)) out.push(`Звучат одинаково, разница только в тонах: ${esc(w.py)} и ${esc(x.py)}.`);
  const common = hanOf(w.hz).filter((c) => x.hz.includes(c));
  if (common.length) out.push(`Общий иероглиф ${common.map(esc).join(', ')}, но слова разные.`);
  return out;
}

/** Правила урока, которые встречаются во фразе. */
function grammarFor(zh, lessonN) {
  const L = COURSE.lessons[lessonN - 1];
  if (!L) return [];
  return L.grammar.filter((g) => {
    const keys = [...g.matchAll(/«([^»]+)»/g)].map((m) => m[1]).filter((k) => hanOf(k).length);
    const ks = keys.length ? keys : (g.slice(0, 20).match(/[㐀-鿿]+/g) || []);
    return ks.some((k) => zh.includes(k.replace(/[^㐀-鿿]/g, '')));
  }).slice(0, 2);
}

function glossTable(ln) {
  return `<div class="cz-why-gloss">${ln.tokens.filter((t) => hanOf(t.t).length).map((t) => `<span class="cz-why-tok"><b class="cz-hz">${esc(t.t)}</b><small>${esc(t.py || '')}</small><i>${esc(t.ru || '')}</i></span>`).join('')}</div>`;
}
const sec = (title, body) => (body ? `<section class="cz-why-sec"><h3>${title}</h3>${body}</section>` : '');
const notes = (arr) => arr.map((s) => `<p class="cz-why-note">${s}</p>`).join('');

/** Разбор ответа или '' если объяснять нечего. picked — что выбрал ученик. */
function explain(e, picked, ok) {
  const wrongPick = !ok && picked != null;
  switch (e.type) {
    case 'pickRu': case 'pickHz': case 'pickImg': case 'listen': {
      let html = sec('Слово', wordBlock(e.w));
      if (wrongPick && picked.hz && picked !== e.w) {
        html += sec('Вы выбрали', `<div class="cz-why-mine"><span class="cz-hz">${esc(picked.hz)}</span> <span>${esc(picked.py)}</span> <span class="muted">${esc(picked.ru)}</span></div>${notes(contrast(e.w, picked))}`);
      }
      return html;
    }
    case 'pinyin': {
      let html = sec('Как читается', wordBlock(e.w));
      if (wrongPick && typeof picked === 'string') {
        const same = bare(picked) === bare(e.w.py);
        const diff = syllables(e.w.py).map((s, i) => [s, syllables(picked)[i]]).filter(([a, b]) => b && a !== b);
        html += sec('Вы выбрали', `<div class="cz-why-mine">${esc(picked)}</div>${same && diff.length
          ? notes(diff.map(([a, b]) => `${esc(b)} — ${toneOf(b)}-й тон, а нужно ${esc(a)} — ${toneOf(a)}-й: голос идёт ${TONE_HOW[toneOf(a)]}.`))
          : notes(['Это другое чтение. Тон — часть слога: ma с разными тонами — разные слова.'])}`);
      }
      return html;
    }
    case 'tone': {
      const n = toneOf(e.t.syl);
      let html = sec('Правильный тон', `<div class="cz-why-tone t${n}">${toneSvg(n)}<div><b>${esc(e.t.syl)} · ${n}-й тон</b><p>Голос идёт ${TONE_HOW[n]}.</p></div></div>
        <p class="cz-why-note">${esc(e.t.ch)} в слове ${esc(e.t.w.hz)} (${esc(e.t.w.py)}): ${esc(e.t.w.ru)}.</p>`);
      if (wrongPick) {
        const m = toneOf(picked);
        const key = [Math.min(n, m), Math.max(n, m)].join('-');
        html += sec('Вы выбрали', `<div class="cz-why-tone t${m}">${toneSvg(m)}<div><b>${esc(picked)} · ${m}-й тон</b><p>Голос идёт ${TONE_HOW[m]}.</p></div></div>${TONE_PAIRS[key] ? notes([`Как не путать: ${TONE_PAIRS[key]}`]) : ''}`);
      }
      return html;
    }
    case 'sentRu': case 'buildRu': case 'buildZh': case 'listenZh': {
      let html = sec('По словам', glossTable(e.ln) + `<p class="cz-why-note"><b>${esc(e.ln.zh)}</b> — ${esc(e.ln.ru)}</p>`);
      if (wrongPick) {
        const mine = e.type === 'sentRu' ? picked.ru : Array.isArray(picked) ? picked.join(e.type === 'buildRu' ? ' ' : '') : '';
        if (mine) html += sec('Ваш ответ', `<div class="cz-why-mine">${esc(mine)}</div>${e.type === 'buildZh' || e.type === 'listenZh'
          ? notes(['В китайском порядок слов строгий: кто → когда → где → действие → что.']) : ''}`);
      }
      html += sec('Правило урока', notes(grammarFor(e.ln.zh, e.ln.lesson).map(esc)));
      return html;
    }
    case 'reply': {
      let html = sec('Вопрос', glossTable(e.ln) + `<p class="cz-why-note">${esc(e.ln.who)}: ${esc(e.ln.ru)}</p>`);
      html += sec('Подходящий ответ', `<p class="cz-why-note"><b>${esc(e.ans.zh)}</b> — ${esc(e.ans.ru)}</p>`);
      if (wrongPick && picked.zh) html += sec('Вы выбрали', `<p class="cz-why-note"><b>${esc(picked.zh)}</b> — ${esc(picked.ru)}</p><p class="cz-why-note">Это не ответ на вопрос «${esc(e.ln.ru)}».</p>`);
      html += sec('Правило урока', notes(grammarFor(e.ln.zh + e.ans.zh, e.ln.lesson).map(esc)));
      return html;
    }
    case 'fill': {
      const full = e.f.q.replace('___', e.f.a);
      const L = COURSE.lessons.find((l) => l.fill.includes(e.f));
      const ln = { tokens: COURSE.tokenize(full) };
      let html = sec('Целиком', glossTable(ln) + `<p class="cz-why-note"><b>${esc(full)}</b>${e.f.ru ? ` — ${esc(e.f.ru)}` : ''}</p>`);
      if (wrongPick && typeof picked === 'string') {
        const pw = COURSE.dict.get(picked);
        html += sec('Вы выбрали', `<div class="cz-why-mine"><span class="cz-hz">${esc(picked)}</span>${pw ? ` <span>${esc(pw.py)}</span> <span class="muted">${esc(pw.ru)}</span>` : ''}</div>`);
      }
      if (L) html += sec('Правило урока', notes(grammarFor(e.f.a, L.n).map(esc)));
      return html;
    }
    case 'judge': case 'listenImg': case 'readImg':
      return sec('Слово', wordBlock(e.w) + (e.type === 'judge' ? `<p class="cz-why-note">На картинке ${e.img}: ${e.ok ? 'это и есть' : 'это не'} «${esc(e.w.ru)}».</p>` : ''));
    case 'listenPick':
      return sec('Прозвучало', glossTable(e.ln) + `<p class="cz-why-note"><b>${esc(e.ln.zh)}</b> — ${esc(e.ln.ru)}</p>`);
    case 'bookMatch': {
      let html = sec('Вопрос', glossTable(e.q) + `<p class="cz-why-note">${esc(e.q.ru)}</p>`);
      html += sec('Ответ', glossTable(e.ans) + `<p class="cz-why-note">${esc(e.ans.ru)}</p>`);
      if (wrongPick && picked.zh) html += sec('Вы выбрали', `<p class="cz-why-note"><b>${esc(picked.zh)}</b> — ${esc(picked.ru)}</p><p class="cz-why-note">Это не ответ на вопрос «${esc(e.q.ru)}».</p>`);
      return html;
    }
    case 'bookRead': {
      let html = sec('Текст', glossTable(e.text) + `<p class="cz-why-note">${esc(e.text.ru)}</p>`);
      html += sec('Вопрос', `<p class="cz-why-note"><b>${esc(e.ask)}</b> ${esc(e.askRu)}</p><p class="cz-why-note">Ответ: <b>${esc(e.opts.find((x) => x.ok).o)}</b></p>`);
      if (wrongPick && picked.o) html += sec('Вы выбрали', `<div class="cz-why-mine"><span class="cz-hz">${esc(picked.o)}</span></div>`);
      return html;
    }
    case 'tq': {
      const c = e.card;
      return sec(esc(c.t), `<p class="cz-why-note">${esc(c.text)}</p>${c.ex ? `<div class="cz-ex-list">${c.ex.map(exampleHtml).join('')}</div>` : ''}`);
    }
    default: return '';
  }
}

/** Лист снизу с разбором. */
function openWhy(html, onClose) {
  const bg = document.createElement('div');
  bg.className = 'cz-why-bg';
  bg.innerHTML = `<div class="cz-why" role="dialog" aria-modal="true" aria-label="Разбор ответа">
    <div class="cz-why-head">${bao('think', 'sm')}<h2>Разбор ответа</h2></div>
    <div class="cz-why-body">${html}</div>
    <button class="cz-btn" data-why-ok>Понятно</button></div>`;
  document.body.append(bg);
  requestAnimationFrame(() => bg.classList.add('open'));
  const close = () => {
    bg.classList.remove('open');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => bg.remove(), 220);
    if (onClose) onClose();
  };
  const onKey = (ev) => { if (ev.key === 'Escape' || ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  bg.addEventListener('click', (ev) => { if (ev.target === bg) close(); });
  $('[data-why-ok]', bg).onclick = close;
  $$('[data-exi]', bg).forEach((b) => (b.onclick = () => say($('.cz-hz', b).textContent, false, null, null, b)));
  $$('.cz-why-big .cz-hz, .cz-why-tok b, .cz-why-ch b', bg).forEach((b) => { b.setAttribute('role', 'button'); b.tabIndex = 0; b.onclick = () => say(b.textContent, false, null, null); });
  $('[data-why-ok]', bg).focus({ preventScroll: true });
  return close;
}

function choice(host, ctx, e, label, prompt, optHtml, isRight, rightHtml, sayFn, cls = '', onPick) {
  host.innerHTML = `<p class="cz-label">${label}</p>${prompt}<div class="cz-opts ${cls}">${e.opts.map((o, i) => `<button class="cz-opt" data-i="${i}"><span class="cz-key">${i + 1}</span>${optHtml(o)}</button>`).join('')}</div>`;
  let chosen = null;
  const btns = $$('[data-i]', host);
  btns.forEach((b) => (b.onclick = () => {
    btns.forEach((x) => x.classList.remove('sel'));
    b.classList.add('sel');
    haptic('tap');
    chosen = e.opts[b.dataset.i];
    const w = chosen && chosen.hz ? chosen : null;
    if (w && e.type !== 'pickRu' && e.type !== 'listen') say(w.hz);
    if (onPick) onPick(chosen);
    ctx.ready(true);
  }));
  if (sayFn) {
    sayFn();
    $$('[data-say]', host).forEach((b) => (b.onclick = () => { sayBtn = b; sayFn(); }));
    $$('[data-slow]', host).forEach((b) => (b.onclick = () => (e.w ? say(e.w.hz, true, null, null, b) : e.ln ? say(e.ln.zh, true, e.ln.who, null, b) : null)));
  }
  ctx.keys = (n) => { if (btns[n]) btns[n].click(); };
  return {
    check() {
      const ok = isRight(chosen);
      btns.forEach((b) => { b.disabled = true; if (isRight(e.opts[b.dataset.i])) b.classList.add('ok'); else if (b.classList.contains('sel')) b.classList.add('bad'); });
      return { ok, right: rightHtml(), picked: chosen };
    },
  };
}

function tiles(host, ctx, e, label, prompt, zh, sayFn) {
  host.innerHTML = `<p class="cz-label">${label}</p>${prompt}
    <div class="cz-answer" data-answer></div><div class="cz-bank" data-bank>${e.bank.map((t) => `<button class="cz-tile" data-k="${t.k}">${zh && pyOn() && t.py ? `<ruby>${esc(t.t)}<rt>${esc(t.py)}</rt></ruby>` : esc(t.t)}</button>`).join('')}</div>`;
  let chosen = [];
  const byKey = (k) => e.bank.find((x) => String(x.k) === k);
  wireBank(host, {
    onPick: (k) => { if (zh) say(byKey(k).t); },
    onChange: (keys) => { chosen = keys.map(byKey); ctx.ready(chosen.length > 0); },
  });
  if (sayFn) {
    sayFn();
    $$('[data-say]', host).forEach((b) => (b.onclick = () => say(e.ln.zh, false, e.ln.who, null, b)));
    $$('[data-slow]', host).forEach((b) => (b.onclick = () => say(e.ln.zh, true, e.ln.who, null, b)));
  }
  return {
    check() {
      $$('.cz-tile', host).forEach((b) => (b.disabled = true));
      if (zh) {
        const ok = chosen.map((t) => t.t).join('') === e.ln.zh.replace(PUNCT, '');
        return { ok, right: `${esc(e.ln.zh)}<br><span class="muted">${esc(e.ln.ru)}</span>`, picked: chosen.map((t) => t.t) };
      }
      const ok = normRu(chosen.map((t) => t.t).join(' ')) === normRu(ruWords(e.ln.ru).join(' '));
      return { ok, right: esc(e.ln.ru), picked: chosen.map((t) => t.t) };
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
  host.innerHTML = `<p class="cz-label">Пропись</p>
    <div class="cz-wr-head"><span class="cz-hz big" data-big>${esc(c.ch)}</span><div><div class="cz-wr-py">${esc(c.py)}${speakerBtn()}</div>
      <div class="muted"><span data-word>${wordHtml}</span> · ${esc(word.py)} — ${esc(word.ru)}</div></div></div>
    <div class="hz-steps" data-steps><span class="hz-step">&nbsp;</span></div><p class="muted center-text" data-info>Загрузка…</p>
    <div class="hz-box cz-wr-box" data-box>${HZ_GRID}<div class="hz-target"></div></div>
    <div class="cz-row" data-ctrl></div>`;
  $('[data-say]', host).onclick = (ev) => say(c.ch, false, null, null, ev.currentTarget);
  say(c.ch);
  let HW;
  try { HW = await loadHanziWriter(); } catch (err) { $('[data-info]', host).textContent = err.message; ctx.ready(true, 'Пропустить'); return { check: () => ({ ok: true, silent: true }) }; }
  const box = $('[data-box]', host);
  // Поле прописи подгоняем под экран: всё, от заголовка до кнопки «Заново», должно помещаться над нижней панелью.
  const fitSize = () => {
    const foot = document.querySelector('[data-foot]');
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    let top = 0; // offsetTop, а не getBoundingClientRect: на входе упражнение ещё едет анимацией
    for (let el = box; el; el = el.offsetParent) top += el.offsetTop;
    const avail = vh - top - (foot ? foot.offsetHeight : 96) - 86; // ряд кнопок под полем и воздух над панелью
    return Math.round(Math.max(150, Math.min(320, window.innerWidth - 60, avail)));
  };
  let size = fitSize();
  box.style.width = box.style.height = size + 'px';
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const dark = document.documentElement.classList.contains('dark');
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
    size = fitSize();
    box.style.width = box.style.height = size + 'px';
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
      onLoadCharDataError: () => { info('Нет данных о чертах. Проверьте интернет.'); ctx.ready(true, 'Пропустить'); },
    });
    writer = w;
    if (st === 'watch') {
      w.loopCharacterAnimation();
      ctrl.innerHTML = `<button class="cz-btn ghost small" data-replay>${ic('replay')} Заново</button>`;
      $('[data-replay]', ctrl).onclick = () => w.loopCharacterAnimation();
      ctx.ready(true, 'Я понял, пишу');
      ctx.onContinue = () => { si++; stage(); return true; };
      return;
    }
    ctx.ready(false, st === 'trace' ? 'Обведите иероглиф' : 'Напишите иероглиф');
    ctx.onContinue = null;
    let miss = 0, hints = 0, cur = 0;
    ctrl.innerHTML = `<button class="cz-btn ghost small" data-hint>${ic('hint')} Подсказка</button>${st === 'free' ? `<button class="cz-btn ghost small" data-giveup>${ic('shrug')} Не помню</button>` : `<button class="cz-btn ghost small" data-show>${ic('play')} Показать</button>`}`;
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

/* ================================================================ говорение */
/*
 * «Скажите вслух»: распознавание китайской речи браузером (Web Speech API, zh-CN; есть в Chrome,
 * Edge и Safari на iPhone). Где его нет (например, во встроенном браузере приложения), — запись
 * с микрофона: слушаем себя и образец и отмечаем, получилось ли.
 */
const SpeechRec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
const canRecord = typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const speakOn = () => { const s = load().settings; return s.speak !== false && !(s.noSpeakUntil > Date.now()) && (SpeechRec || canRecord); };
// Иероглифы, которые распознавание легко пишет иначе при том же звучании.
const SAME_SOUND = [['他', '她', '它'], ['的', '得', '地'], ['在', '再'], ['哪', '那'], ['做', '作', '坐'], ['吗', '嘛', '妈'], ['呢', '哪'], ['儿', '而']];
const soundKey = (ch) => { for (const g of SAME_SOUND) if (g.includes(ch)) return g[0]; return ch; };
const hanOnly = (s) => hanOf(s).map(soundKey);
/** Доля иероглифов фразы, которые прозвучали в том же порядке (наибольшая общая подпоследовательность). */
function speechScore(target, heard) {
  const a = hanOnly(target), b = hanOnly(heard);
  if (!a.length) return { score: 0, hit: [] };
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const hit = new Array(a.length).fill(false);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { hit[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  return { score: L[0][0] / a.length, hit };
}
const markHeard = (zh, hit) => { let k = 0; return [...zh].map((ch) => (isHan(ch) ? `<span class="${hit[k++] ? 'hit' : 'miss'}">${esc(ch)}</span>` : esc(ch))).join(''); };

function speakExercise(item) {
  return item.hz ? { type: 'speak', zh: item.hz, py: item.py, ru: item.ru, w: item } : { type: 'speak', zh: item.zh, ru: item.ru, ln: item, who: item.who };
}
/** Фразы, которые удобно произнести: короткие, без цифр и латиницы. */
const sayable = (ln) => ln.tokens.length <= 8 && !/[0-9A-Za-z]/.test(ln.zh) && hanOf(ln.zh).length >= 2;

function speakEx(host, ctx, e) {
  const body = e.ln ? `<div class="cz-sent">${sentenceHtml(e.ln.tokens, e.ln.zh)}</div>` : `<div>${hzBlock(e.w, 'big')}</div>`;
  host.innerHTML = `<p class="cz-label">Скажите вслух</p>
    <div class="cz-speak-card">${bao('idle', 'sm')}<div class="cz-bubble-say cz-speak-say">${body}
      <div class="cz-speak-ru">${esc(e.ru)}</div></div>${speakerBtn()}</div>
    <div class="cz-mic-wrap"><button class="cz-mic" data-mic aria-label="Нажмите и говорите">${ic('mic')}<span class="cz-mic-ring"></span></button>
      <p class="cz-mic-hint" data-hint>${SpeechRec ? 'Нажмите и скажите фразу' : 'Нажмите, скажите фразу и нажмите ещё раз'}</p>
      <div class="cz-heard" data-heard></div><div class="cz-row" data-rec></div></div>
    <div class="cz-row"><button class="cz-btn ghost small" data-skip>${ic('mute')} Не могу говорить сейчас</button></div>`;
  const sayIt = (b) => say(e.zh, false, e.who || null, null, b);
  $('[data-say]', host).onclick = (ev) => sayIt(ev.currentTarget);
  sayIt($('[data-say]', host));
  const mic = $('[data-mic]', host), hint = $('[data-hint]', host), heard = $('[data-heard]', host), recRow = $('[data-rec]', host);
  let rec = null, mediaRec = null, stream = null, tries = 0, finished = false;
  ctx.ready(false, 'Скажите фразу');
  $('[data-skip]', host).onclick = () => {
    const p = load(); p.settings.noSpeakUntil = Date.now() + 60 * 60 * 1000; save(p);
    toast('Задания на говорение выключены на час');
    ctx.skip();
  };
  const stopAll = () => {
    try { rec && rec.abort(); } catch { /* ignore */ }
    try { mediaRec && mediaRec.state !== 'inactive' && mediaRec.stop(); } catch { /* ignore */ }
    if (stream) stream.getTracks().forEach((t) => t.stop());
    mic.classList.remove('on');
  };
  ctx.cleanup = stopAll;

  function judge(alts) {
    let best = { score: -1, hit: [], text: '' };
    for (const text of alts) { const r = speechScore(e.zh, text); if (r.score > best.score) best = { ...r, text }; }
    tries++;
    const ok = best.score >= (hanOf(e.zh).length <= 2 ? 0.99 : 0.7);
    heard.innerHTML = `<span class="cz-heard-k">Я услышал:</span> <span class="cz-hz">${esc(best.text || '…')}</span>`;
    if (ok || tries >= 3) {
      finished = true;
      ctx.done(ok, `<span class="cz-hz cz-heard-mark">${markHeard(e.zh, best.hit)}</span>${ok ? '' : '<br><span class="muted">Послушайте образец и попробуйте в следующий раз.</span>'}`);
    } else {
      hint.textContent = best.text ? `Почти! Совпало ${Math.round(best.score * 100)}%. Попробуйте ещё раз` : 'Не расслышал. Попробуйте ещё раз';
      heard.innerHTML += `<div class="cz-hz cz-heard-mark">${markHeard(e.zh, best.hit)}</div>`;
    }
  }

  function listen() {
    if (finished) return;
    if (mic.classList.contains('on')) { try { rec.stop(); } catch { /* ignore */ } return; }
    stopSay();
    rec = new SpeechRec();
    rec.lang = 'zh-CN'; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = false;
    let alts = [], gotFinal = false;
    rec.onresult = (ev) => {
      const r = ev.results[ev.results.length - 1];
      alts = [...r].map((x) => x.transcript);
      heard.innerHTML = `<span class="cz-heard-k">Слышу:</span> <span class="cz-hz">${esc(alts[0] || '')}</span>`;
      if (r.isFinal) gotFinal = true;
    };
    rec.onerror = (ev) => {
      mic.classList.remove('on');
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { hint.textContent = 'Разрешите доступ к микрофону в настройках браузера'; if (canRecord) recordMode(); }
      else if (ev.error === 'no-speech') hint.textContent = 'Не расслышал. Нажмите и говорите чуть громче';
      else if (ev.error !== 'aborted') hint.textContent = 'Распознавание недоступно. Попробуйте ещё раз';
    };
    rec.onend = () => { micSession(false); mic.classList.remove('on'); if (alts.length && (gotFinal || alts[0])) judge(alts); };
    micSession(true);
    try { rec.start(); mic.classList.add('on'); hint.textContent = 'Слушаю… Говорите'; heard.innerHTML = ''; }
    catch { hint.textContent = 'Не удалось включить микрофон'; }
  }

  // Запасной режим: запись и самопроверка.
  function recordMode() {
    mic.onclick = async () => {
      if (mediaRec && mediaRec.state === 'recording') { mediaRec.stop(); return; }
      micSession(true);
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch { hint.textContent = 'Нет доступа к микрофону. Можно пропустить задание'; return; }
      stopSay();
      const chunks = [];
      mediaRec = new MediaRecorder(stream);
      mediaRec.ondataavailable = (ev) => chunks.push(ev.data);
      mediaRec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        micSession(false);
        mic.classList.remove('on');
        const url = URL.createObjectURL(new Blob(chunks, { type: mediaRec.mimeType || 'audio/mp4' }));
        hint.textContent = 'Сравните свою запись с образцом';
        recRow.innerHTML = `<button class="cz-btn ghost small" data-mine>${ic('play')} Моя запись</button><button class="cz-btn ghost small" data-model>${ic('speaker')} Образец</button>`;
        $('[data-mine]', recRow).onclick = () => { stopSay(); new Audio(url).play().catch(() => {}); };
        $('[data-model]', recRow).onclick = (ev) => sayIt(ev.currentTarget);
        ctx.ready(true, 'Похоже, дальше');
        ctx.onContinue = () => { finished = true; ctx.onContinue = null; ctx.done(true, `<span class="cz-hz">${esc(e.zh)}</span>`); return true; };
      };
      mediaRec.start();
      mic.classList.add('on');
      hint.textContent = 'Говорите… Нажмите ещё раз, чтобы закончить';
    };
  }
  if (SpeechRec) mic.onclick = listen; else recordMode();
  return { check: () => ({ ok: true, silent: true }) };
}

/* ================================================================ плеер урока */
const PRAISE = ['Отлично!', 'Верно!', 'Так держать!', 'Здорово!', '太好了！', '对！', 'Точно!'];
const KIND_IC = { theory: 'bulb', tones: 'tone', words: 'star', write: 'brush', dialog: 'chat', grammar: 'book', book: 'pencil', review: 'trophy', exam: 'flag' };

/** Слова, которые звучат в упражнениях: скачать их клипы заранее. */
function sessionTexts(exercises) {
  const out = [];
  for (const e of exercises) {
    if (!e) continue;
    if (e.w) out.push([e.w.hz]);
    if (e.ln) out.push([e.ln.zh, e.ln.who]);
    if (e.ans) out.push([e.ans.zh, e.ans.who]);
    if (e.type === 'tone') out.push([e.t.ch]);
    if (e.type === 'speak') out.push([e.zh, e.who]);
    if (e.c) out.push([e.c.ch]);
    if (e.ws) e.ws.forEach((w) => out.push([w.hz]));
    if (e.card && e.card.ex) e.card.ex.forEach((x) => out.push([x[0]]));
    if (e.type === 'toneDemo' || (e.card && e.card.tones)) '妈麻马骂'.split('').forEach((ch) => out.push([ch]));
    if (e.type === 'story') e.t.lines.forEach((ln) => out.push([ln.zh, ln.who]));
  }
  return out;
}

function playSession(app, { node, exercises, practice, title, home = '#/course/words' }) {
  let p = load();
  const queue = exercises.filter(Boolean).map((e) => ({ ...e }));
  prefetch(sessionTexts(queue));
  let total = queue.length, doneCount = 0, combo = 0, maxCombo = 0, right = 0, wrongN = 0, answers = 0;
  const started = Date.now();
  const retried = new Map();
  const srsSeen = new Set();
  let cur = null, ctx = null, phase = 'answer', onKey = null, pendingCel = 0;
  loadSfx();

  document.body.classList.add('cz-playing');
  app.innerHTML = `<div class="cz-play">
    <div class="cz-top"><button class="cz-x" data-quit title="Выйти" aria-label="Выйти">${ic('close')}</button>
      <div class="cz-bar" role="progressbar" aria-label="Прогресс урока"><span></span></div>
      <span class="cz-combo" data-combo aria-live="polite"></span></div>
    <div class="cz-ex" data-ex></div>
    <div class="cz-foot" data-foot><div class="cz-foot-in"><div class="cz-fb" data-fb aria-live="polite"></div>
      <button class="cz-check" data-check disabled>Проверить</button></div></div></div>`;
  const exHost = $('[data-ex]', app), foot = $('[data-foot]', app), fb = $('[data-fb]', app), btn = $('[data-check]', app);
  $('[data-quit]', app).onclick = () => {
    if (doneCount > 1 && !window.confirm('Выйти из урока? Прогресс этого урока не сохранится.')) return;
    go(practice ? home : `#/course?at=${node.id}`);
  };

  function bar() {
    fillBar($('.cz-bar', app), (doneCount / total) * 100, combo);
    const cb = $('[data-combo]', app);
    const html = combo >= 2 ? `${ic('flame')}<b>${combo}</b>` : '';
    if (cb.innerHTML !== html) { cb.innerHTML = html; cb.classList.remove('pop'); void cb.offsetWidth; if (html) cb.classList.add('pop'); }
    cb.classList.toggle('hot', combo >= 5);
  }

  function next() {
    if (ctx && ctx.cleanup) ctx.cleanup();
    stopSay();
    if (!queue.length) return finish();
    // старое задание уезжает влево и гаснет, потом въезжает новое
    if (exHost.childElementCount && exHost.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      phase = 'leaving';
      btn.disabled = true;
      foot.className = 'cz-foot';
      exHost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-28px)' }], { duration: 150, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' })
        .finished.then((a) => { exHost.getAnimations().forEach((x) => x.cancel()); exHost.innerHTML = ''; showNext(); }, () => showNext());
      return;
    }
    showNext();
  }
  function showNext() {
    if (!exHost.isConnected) return;
    cur = queue.shift();
    phase = 'answer';
    foot.className = 'cz-foot';
    fb.innerHTML = '';
    btn.textContent = 'Проверить';
    btn.disabled = true;
    ctx = {
      ready(on, label) { btn.disabled = !on; if (label) btn.textContent = label; },
      done(ok, msg) { result(ok, msg); },
      skip() { result(true, '', true); },
    };
    bar();
    exHost.classList.remove('in'); void exHost.offsetWidth; exHost.classList.add('in');
    window.scrollTo(0, 0);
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
    result(res.ok, res.right, res.silent, res.picked);
  }

  function result(ok, rightHtml, silent, picked) {
    if (phase !== 'answer') return;
    phase = 'result';
    const graded = !silent && !['intro', 'story', 'tip', 'learn', 'toneDemo'].includes(cur.type);
    if (graded || cur.type === 'write' || cur.type === 'match') {
      answers++;
      const w = cur.w || (cur.c && cur.c.word) || (cur.t && cur.t.w);
      if (w) {
        const st = p.words[w.hz] || { ok: 0, bad: 0 };
        st[ok ? 'ok' : 'bad']++;
        st.last = Date.now();
        p.words[w.hz] = st;
        if (!srsSeen.has(w.hz)) { srsSeen.add(w.hz); srsAnswer(p, w.hz, ok); }
      }
      if (ok) { right++; combo++; maxCombo = Math.max(maxCombo, combo); } else { wrongN++; combo = 0; }
    }
    if (silent && cur.type !== 'write') { doneCount++; bar(); return next(); }
    doneCount++;
    if (!ok) {
      // Ошибку повторим в конце урока (одно и то же упражнение — не больше двух раз).
      const key = JSON.stringify([cur.type, cur.w?.hz, cur.ln?.id, cur.f?.q, cur.c?.ch, cur.t?.ch, cur.card?.t]);
      const tries = retried.get(key) || 0;
      if (tries < 2) {
        retried.set(key, tries + 1);
        const again = regenerate(cur);
        if (again) { queue.push(again); total++; }
      }
    }
    save(p);
    const milestone = ok && graded && combo > 0 && combo % 5 === 0;
    if (milestone) {
      pendingCel = combo;
      sfx('combo');
      const target = $('.cz-opt.ok', exHost) || $('.cz-opt.sel', exHost) || $('.cz-answer', exHost) || $('.cz-match', exHost) || exHost;
      requestAnimationFrame(() => comboStrike({ target, button: btn, shakeEl: exHost, n: combo }));
    } else beep(ok);
    bar();
    foot.className = `cz-foot show ${ok ? 'ok' : 'bad'}`;
    const praise = combo >= 5 ? `${combo} подряд!` : pick(PRAISE);
    fb.innerHTML = `${bao(ok ? 'happy' : 'sad', 'fb')}<div class="cz-fb-body">${ok
      ? `<div class="cz-fb-title">${praise}</div>${cur.type === 'write' || !rightHtml ? '' : `<div class="cz-fb-text">${rightHtml}</div>`}`
      : `<div class="cz-fb-title">${cur.type === 'write' || cur.type === 'match' ? 'Почти получилось' : cur.type === 'speak' ? 'Не совсем так' : 'Правильный ответ'}</div><div class="cz-fb-text">${rightHtml || ''}</div>`}</div>`;
    let whyHtml = '';
    try { whyHtml = explain(cur, picked, ok); } catch { whyHtml = ''; }
    if (whyHtml) {
      const wb = document.createElement('button');
      wb.className = 'cz-why-btn';
      wb.type = 'button';
      wb.innerHTML = `${ic('bulb')}<span>${ok ? 'Разбор' : 'Почему так?'}</span>`;
      wb.onclick = () => { haptic('tap'); openWhy(whyHtml, () => btn.focus({ preventScroll: true })); };
      $('.cz-fb-body', fb).append(wb);
    }
    btn.textContent = ok ? 'Дальше' : 'Понятно';
    btn.disabled = false;
    btn.focus({ preventScroll: true });
  }

  function regenerate(e) {
    if (e.type === 'tone') return toneExercise(e.t);
    if (e.type === 'speak') return { ...e };
    if (e.type === 'tq' || e.type === 'bookMatch' || e.type === 'bookRead') return { ...e, opts: shuffle(e.opts) };
    if (e.w && e.type !== 'intro') return wordExercise(e.w, node ? node.known : COURSE.allWords, e.type === 'pickImg' && !e.w.img ? 'pickRu' : e.type);
    if (e.ln) { const L = COURSE.lessons[e.ln.lesson - 1]; return lineExercise(e.ln, L, e.type); }
    if (e.f) return fillExercise(e.f);
    if (e.type === 'match') return matchExercise(e.ws);
    return { ...e }; // прописи — тот же иероглиф ещё раз
  }

  async function finish() {
    cleanupAll();
    document.body.classList.remove('cz-playing');
    p = load();
    const graded = right + wrongN;
    const acc = graded ? Math.round((right / graded) * 100) : 100;
    let xp = practice ? 5 : node.kind === 'exam' ? 20 : 10;
    if (!wrongN && graded) xp += 5;
    xp += Math.floor(maxCombo / 5) * 2;
    const aw = award(p, xp);
    const firstToday = aw.firstToday;
    if (!practice) { p.done[node.id] = (p.done[node.id] || 0) + 1; srsSeed(p); }
    save(p);
    push(p, answers);
    scheduleReminders(p);
    const secs = Math.round((Date.now() - started) / 1000);
    const nextStep = !practice && nextNode(p);
    const back = practice ? home : '#/course' + (nextStep ? `?at=${nextStep.id}` : '');
    const perfect = !wrongN && graded >= 3;
    const head = practice ? (title || 'Тренировка окончена!') : node.kind === 'exam' ? 'Раздел пройден!' : node.kind === 'theory' ? 'Теория пройдена!' : 'Урок пройден!';
    // Карточки после юнита: слова урока (после повторения) или всего раздела (после контрольной).
    const cards = !practice && (node.kind === 'review' ? `l${node.lesson}` : node.kind === 'exam' ? `s${node.section}` : '');
    const showIntro = !practice || answers;
    app.innerHTML = `<div class="cz-end${showIntro ? ' intro' : ''}">
      <div class="cz-end-hero">${bao('star', 'xl')}</div>
      <h1>${perfect ? 'Идеально!' : head}</h1>
      ${perfect ? `<p class="cz-perfect">${ic('star')} ${pick(['Ни одной ошибки. Кто разрешил так хорошо?', 'Без единой ошибки', 'Чистая победа, ни одного промаха'])}</p>` : `<p class="muted">Каждое занятие приближает к HSK ${LEVEL}.</p>`}
      <div class="cz-stats">
        <div class="cz-stat xp"><b>Опыт</b><span>${ic('bolt')}<i data-count="${xp}">0</i></span></div>
        <div class="cz-stat acc"><b>${acc >= 90 ? 'Отлично' : acc >= 70 ? 'Хорошо' : 'Точность'}</b><span>${ic('target')}<i data-count="${acc}" data-suffix="%">0</i></span></div>
        <div class="cz-stat time"><b>${secs < 120 ? 'Быстро' : 'Время'}</b><span>${ic('clock')}<i>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</i></span></div>
      </div>
      ${maxCombo >= 5 ? `<p class="muted">Лучшая серия ответов: ${maxCombo} подряд</p>` : ''}
      <div class="cz-end-btns">${cards ? `<a class="cz-btn ghost" href="#/sets/c-hsk-${cards}">${ic('cards')} Закрепить слова</a>` : ''}
        <button class="cz-btn" data-go>Продолжить</button></div></div>`;
    const endEl = $('.cz-end', app);
    if (showIntro) await lessonIntro({ who: 'bao', title: perfect ? 'Идеально!' : head, perfect, target: $('.cz-end-hero .bao', app) });
    if (!endEl.isConnected) return;
    endEl.classList.remove('intro');
    endEl.classList.add('reveal');
    const hero = $('.cz-end-hero', app).getBoundingClientRect();
    confetti(hero.left + hero.width / 2, hero.top + hero.height / 2);
    // карточки итогов появляются по одной, с щелчком и вибрацией
    $$('.cz-stat', app).forEach((st, i) => setTimeout(() => {
      st.classList.add('in');
      sfx('tap'); haptic('tap');
      countUp(st, 0);
    }, 260 + i * 240));
    setTimeout(() => beep('win'), 260 + 3 * 240);
    $('[data-go]', app).focus({ preventScroll: true });
    // после итогов: серия, затем цель дня (по одному экрану)
    const screens = [];
    if (firstToday) screens.push(() => streakScreen(p, aw.freezeEarned));
    if (aw.goalHit) screens.push(() => goalScreen(p));
    const step = () => {
      const s = screens.shift();
      if (!s) return go(back);
      app.innerHTML = s();
      $('[data-go]', app).onclick = step;
      $('[data-go]', app).focus({ preventScroll: true });
    };
    $('[data-go]', app).onclick = step;
  }

  function cleanupAll() {
    if (ctx && ctx.cleanup) ctx.cleanup();
    document.removeEventListener('keydown', onKey);
    stopSay();
  }

  btn.onclick = () => {
    if (phase === 'answer') return check();
    if (pendingCel) {
      const n = pendingCel; pendingCel = 0;
      phase = 'cel';
      void n;
      return flyBy({ who: pick(['bao', 'mao', 'lun']), bonus: 2, host: exHost }).then(next);
    }
    if (phase === 'result') next();
  };
  onKey = (ev) => {
    if (ev.target.closest && ev.target.closest('input, textarea')) return;
    if (ev.key === 'Enter') { ev.preventDefault(); if (!btn.disabled) btn.click(); }
    else if (phase === 'answer' && /^[1-9]$/.test(ev.key) && ctx.keys) ctx.keys(Number(ev.key) - 1);
  };
  document.addEventListener('keydown', onKey);
  next();
  return () => { cleanupAll(); document.body.classList.remove('cz-playing'); };
}

/** Числа на экране итогов «набегают» от нуля. */
function countUp(root, delay = 250) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  $$('[data-count]', root).forEach((el) => {
    const to = Number(el.dataset.count), suf = el.dataset.suffix || '';
    if (reduce) { el.textContent = to + suf; return; }
    const t0 = performance.now(), dur = 700;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(to * e) + suf;
      if (k < 1) requestAnimationFrame(step);
    };
    setTimeout(() => requestAnimationFrame(step), delay);
  });
}

function weekHtml(p) {
  const d = new Date();
  const days = [];
  for (let k = 6; k >= 0; k--) { const x = new Date(d); x.setDate(d.getDate() - k); days.push(x); }
  const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  return days.map((x) => { const k = today(x), on = p.days[k], fr = !on && p.frozen && p.frozen[k];
    return `<span class="${on ? 'on' : fr ? 'frozen' : ''}${k === today() ? ' today' : ''}"><b>${names[x.getDay()]}</b><i>${on ? ic('flame') : fr ? ic('ice') : ''}</i></span>`; }).join('');
}

/** Экран серии после первого занятия за день. */
function streakScreen(p, freezeEarned) {
  beep('streak');
  return `<div class="cz-end">
    <div class="cz-streak-big">${ic('flame')}<span>${p.streak.count}</span></div>
    <h1>${plural(p.streak.count, 'день', 'дня', 'дней')} подряд!</h1>
    <div class="cz-week">${weekHtml(p)}</div>
    ${freezeEarned ? `<div class="cz-freeze-got">${ic('ice')}<div><b>Новая заморозка</b><span>Неделя без пропусков. Если пропустите день, серия не сгорит.</span></div></div>` : ''}
    <div class="cz-say-row">${bao('happy', 'md')}<p class="cz-bubble-say">Заходите завтра, и огонёк станет ещё больше.</p></div>
    <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
}
/** Экран «цель дня выполнена». */
function goalScreen(p) {
  const g = goalOf(p), xp = p.days[today()] || 0;
  setTimeout(() => { const r = $('.cz-goal-ring'); if (r) { const b = r.getBoundingClientRect(); confetti(b.left + b.width / 2, b.top + b.height / 2); } sfx('combo'); haptic('combo'); }, 520);
  return `<div class="cz-end goal">
    <div class="cz-goal-ring" style="--k:${Math.min(1, xp / g)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="rg-bg"/><circle cx="60" cy="60" r="52" class="rg-fg" pathLength="100"/></svg>
      <div class="cz-goal-ring-in">${ic('target')}<b>${xp}</b><span>из ${g} XP</span></div></div>
    <h1>Цель дня выполнена!</h1>
    <p class="muted">${esc(GOALS.find((x) => x[0] === g)[1])} цель: ${g} XP. Завтра будет новая.</p>
    <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
}

/* ---------------------------------------------------------------- напоминания */
const REMIND_IDS = [101, 102, 103, 104, 105, 106, 107];
const REMIND_TEXT = [
  ['Бао скучает', 'Пять минут китайского, и огонёк серии горит дальше.'],
  ['Мао заварил чай', 'Самое время для короткого урока.'],
  ['Лун ждёт на дорожке', 'Один урок, и цель дня ваша.'],
  ['Не дайте серии погаснуть', 'Загляните в Flashy, урок займёт пару минут.'],
];
/** Приложение для iPhone: локальные уведомления на ближайшие 7 дней (сегодня пропускаем, если цель уже есть). */
const notif = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
async function scheduleReminders(p) {
  const LN = notif();
  if (!LN) return;
  try {
    await LN.cancel({ notifications: REMIND_IDS.map((id) => ({ id })) });
    if (!p.settings.remind) return;
    const [h, m] = (p.settings.remindAt || '19:00').split(':').map(Number);
    const now = new Date(), met = (p.days[today()] || 0) >= goalOf(p);
    const list = [];
    for (let k = 0; k < 7; k++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, h, m);
      if (at <= now || (k === 0 && met)) continue;
      const [title, body] = REMIND_TEXT[(at.getDate() + k) % REMIND_TEXT.length];
      list.push({ id: REMIND_IDS[k], title, body, schedule: { at, allowWhileIdle: true } });
    }
    if (list.length) await LN.schedule({ notifications: list });
  } catch { /* нет разрешения: просто без напоминаний */ }
}
async function askNotify() {
  const LN = notif();
  if (!LN) return false;
  try { const r = await LN.requestPermissions(); return r.display === 'granted'; } catch { return false; }
}

/** Лист выбора цели дня. */
function openGoal(p, redraw) {
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop';
  const cur = goalOf(p);
  bg.innerHTML = `<div class="modal cz-modal cz-goal-pick"><div class="cz-say-row">${bao('happy', 'md')}<p class="cz-bubble-say">Сколько занимаемся в день?</p></div>
    <div class="cz-goal-opts" role="radiogroup" aria-label="Цель дня">${GOALS.map(([xp, name, min]) => `<button role="radio" aria-checked="${xp === cur}" class="cz-goal-opt${xp === cur ? ' on' : ''}" data-g="${xp}"><b>${name}</b><span>${min} в день</span><i>${xp} XP</i></button>`).join('')}</div>
    <div class="row end"><button class="cz-btn small" data-close>Готово</button></div></div>`;
  document.body.append(bg);
  $$('[data-g]', bg).forEach((b) => (b.onclick = () => {
    p.settings.goal = Number(b.dataset.g); save(p); push(p); scheduleReminders(p);
    $$('[data-g]', bg).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    sfx('tap'); haptic('tap');
  }));
  const close = () => { bg.remove(); redraw(); };
  $('[data-close]', bg).onclick = close;
  bg.onclick = (ev) => { if (ev.target === bg) close(); };
}
/** Лист про заморозки серии. */
function openFreeze(p, note = 0) {
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop';
  bg.innerHTML = `<div class="modal cz-modal cz-freeze-sheet">
    <div class="cz-freeze-ic">${ic('ice')}<b>${p.freeze.n}/${FREEZE_MAX}</b></div>
    <h2>${note ? `Заморозка спасла серию!` : 'Заморозка серии'}</h2>
    <p>${note ? `Вы пропустили ${plural(note, 'день', 'дня', 'дней')}, но огонёк не погас: ${note > 1 ? 'сработали заморозки' : 'сработала заморозка'}. Серия: ${plural(p.streak.count, 'день', 'дня', 'дней')}.`
    : 'Если пропустить день, заморозка сработает сама, и серия не сгорит. Новая заморозка даётся за каждые 7 дней подряд, держать можно две.'}</p>
    <div class="row end"><button class="cz-btn small" data-close>${note ? 'Ура' : 'Понятно'}</button></div></div>`;
  document.body.append(bg);
  const close = () => bg.remove();
  $('[data-close]', bg).onclick = close;
  bg.onclick = (ev) => { if (ev.target === bg) close(); };
  if (note) { sfx('combo'); haptic('ok'); }
}

/* ================================================================ недельные лиги */
const LEAGUES = [
  ['Бамбуковая', '竹', '#5C8A45', '#38602A', '#E8EFD6'],
  ['Фарфоровая', '瓷', '#4C8696', '#2E5A67', '#E3EFEC'],
  ['Нефритовая', '玉', '#1F8A58', '#0B5A37', '#DDEBDD'],
  ['Золотая', '金', '#D0900F', '#7A4A00', '#FFECC5'],
  ['Драконья', '龙', '#C8281C', '#8F0500', '#FBE4D8'],
];
/** Значок лиги: щит с иероглифом. */
function leagueBadge(t, cls = '', locked = false) {
  const [, zh, c, d, l] = LEAGUES[t];
  const f = locked ? 'var(--z-line-2)' : c, s = locked ? 'var(--z-line-2)' : d, h = locked ? 'var(--z-line)' : l;
  return `<svg class="cz-lg-badge ${cls}" viewBox="0 0 64 72" aria-hidden="true">
    <path d="M32 4 L57 14 V37 C57 53 46 63 32 68 C18 63 7 53 7 37 V14 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M32 11 L51 18.5 V37 C51 49 43 57 32 61 C21 57 13 49 13 37 V18.5 Z" fill="${h}" opacity="${locked ? 1 : 0.28}"/>
    <path d="M16 20 L32 13.5 L48 20" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="${locked ? 0 : 0.55}"/>
    ${locked ? `<g transform="translate(22 28)" fill="var(--z-ink-2)" opacity=".7"><rect x="2" y="9" width="16" height="12" rx="3"/><path d="M5.5 9.5V6.5a4.5 4.5 0 0 1 9 0v3" fill="none" stroke="var(--z-ink-2)" stroke-width="3"/></g>`
    : `<text x="32" y="47" text-anchor="middle" font-size="26" font-weight="700" fill="#fff" stroke="${d}" stroke-width="5" paint-order="stroke" font-family="PingFang SC, Noto Sans SC, sans-serif">${zh}</text>`}
  </svg>`;
}
const avaColor = (name) => ['#8F0500', '#562400', '#0B5A37', '#3F6B45', '#A8322B', '#9A5A12'][[...name].reduce((a, ch) => a + ch.codePointAt(0), 0) % 6];
function leftText(ms) {
  const h = Math.max(0, Math.floor(ms / 3600000)), d = Math.floor(h / 24);
  return d >= 1 ? `${plural(d, 'день', 'дня', 'дней')} ${h % 24} ч` : `${plural(h, 'час', 'часа', 'часов')}`;
}

export async function renderLeague(app) {
  const p = load();
  if (!state.user) {
    app.innerHTML = `<div class="cz-page league"><a class="cz-back" href="#/course">${ic('back')} К курсу</a>
      <div class="cz-lg-empty">${leagueBadge(0, 'xl')}<h1>Недельные лиги</h1>
      <p class="muted">Каждую неделю вы соревнуетесь по опыту с другими учениками Flashy. Лучшие поднимаются в следующую лигу: от Бамбуковой до Драконьей.</p>
      <p class="muted">Лиги работают с аккаунтом, чтобы видеть друг друга.</p>
      <a class="cz-btn" href="#/login?next=${encodeURIComponent('#/course/league')}">Войти</a></div></div>`;
    return;
  }
  app.innerHTML = `<div class="cz-page league" aria-busy="true"><div class="cz-skel hello"></div>${'<div class="cz-skel bar"></div>'.repeat(5)}</div>`;
  if (p.updatedAt) await api(`/api/course/${courseId()}`, { method: 'PUT', body: { data: p, answers: 0 } }).catch(() => {});
  const r = await api('/api/league');
  const [name, , c, d] = LEAGUES[r.tier];
  const n = r.list.length;
  const rows = r.list.map((u, i) => {
    const zone = i < r.up ? 'up' : i >= n - r.down ? 'down' : '';
    let sep = '';
    if (r.up && i === r.up && n > r.up) sep = `<li class="cz-lg-sep up">${ic('next')}Зона повышения</li>`;
    if (r.down && i === n - r.down) sep += `<li class="cz-lg-sep down">${ic('next')}Зона понижения</li>`;
    return `${sep}<li class="cz-lg-row ${zone}${u.me ? ' me' : ''}" style="--d:${Math.min(i, 12) * 40}ms">
      <span class="cz-lg-rank">${i < 3 && u.xp > 0 ? `<i class="m${i}">${i + 1}</i>` : i + 1}</span>
      <span class="cz-lg-ava" style="--a:${avaColor(u.name)}">${esc([...u.name][0].toUpperCase())}</span>
      <b class="cz-lg-name">${esc(u.name)}${u.me ? ' <small>вы</small>' : ''}</b>
      <span class="cz-lg-xp">${u.xp} XP</span></li>`;
  }).join('');
  app.innerHTML = `<div class="cz-page league">
    <div class="cz-lg-head" style="--lc:${c};--ld:${d}">
      <div class="cz-lg-tiers">${LEAGUES.map((_, t) => leagueBadge(t, t === r.tier ? 'cur' : '', t > r.tier)).join('')}</div>
      <h1>${name} лига</h1>
      <p class="muted">${r.tier < r.top ? (r.up > 1 ? `Первые ${plural(r.up, 'место', 'места', 'мест')} в конце недели поднимаются выше.` : 'Первое место в конце недели поднимается выше.') : 'Высшая лига. Удержитесь в ней!'} До конца недели ${leftText(r.ends - Date.now())}.</p>
    </div>
    ${r.moved > 0 ? `<div class="cz-lg-moved up">${ic('trophy')}<span>Вы поднялись в ${name.toLowerCase()} лигу! Так держать.</span></div>` : r.moved < 0 ? `<div class="cz-lg-moved down">${ic('flame')}<span>На этой неделе вы в ${name.toLowerCase()} лиге. Наберите опыт, чтобы вернуться.</span></div>` : ''}
    <ol class="cz-lg-list">${rows}</ol>
    ${n < 2 ? `<div class="cz-say-row">${bao('happy', 'md')}<p class="cz-bubble-say">Пока в группе только вы. Позовите друзей во Flashy, будет с кем соревноваться.</p></div>` : ''}
    <p class="cz-foot-note">Опыт недели считается с понедельника. В группе до 30 человек.</p></div>`;
  const me = $('.cz-lg-row.me', app);
  if (me) setTimeout(() => { if (me.isConnected && me.getBoundingClientRect().top > innerHeight - 80) glideTo(me); }, 500);
}

/* ================================================================ страницы */
const skeleton = () => `<div class="cz-page" aria-busy="true"><div class="cz-skel bar"></div><div class="cz-skel hello"></div>
  <div class="cz-skel unit"></div>${'<div class="cz-skel node"></div>'.repeat(4)}</div>`;
const unitColor = (n) => (n === 0 ? 'c5' : `c${(n - 1) % 5}`);

function openSettings(p, redraw) {
  const s = p.settings;
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop';
  bg.innerHTML = `<div class="modal cz-modal"><h2>Настройки</h2>
    <label class="cz-switch"><input type="checkbox" data-s="pinyin" ${s.pinyin ? 'checked' : ''}><span></span>Пиньинь над иероглифами</label>
    <label class="cz-switch"><input type="checkbox" data-s="sound" ${s.sound ? 'checked' : ''}><span></span>Звуки ответов и награды</label>
    <label class="cz-switch"><input type="checkbox" data-s="haptics" ${s.haptics !== false ? 'checked' : ''}><span></span>Вибрация</label>
    <label class="cz-switch"><input type="checkbox" data-s="speak" ${s.speak !== false ? 'checked' : ''}><span></span>Задания на говорение (микрофон)</label>
    <hr><h3 class="cz-set-h">Цель дня</h3>
    <div class="cz-seg" role="radiogroup" aria-label="Цель дня">${GOALS.map(([xp, name]) => `<button role="radio" aria-checked="${xp === goalOf(p)}" class="${xp === goalOf(p) ? 'on' : ''}" data-goal="${xp}"><b>${xp}</b><span>${name}</span></button>`).join('')}</div>
    <h3 class="cz-set-h">Напоминание</h3>
    ${notif() ? `<div class="cz-remind"><label class="cz-switch"><input type="checkbox" data-remind ${s.remind ? 'checked' : ''}><span></span>Каждый день в</label>
      <input type="time" class="cz-time" data-remind-at value="${esc(s.remindAt || '19:00')}" ${s.remind ? '' : 'disabled'}></div>
      <p class="cz-set-note">Если цель дня уже выполнена, в этот день напоминания не будет.</p>`
    : `<p class="cz-set-note">Напоминания приходят в приложении Flashy для iPhone. На сайте их нет, чтобы не просить доступ к уведомлениям браузера.</p>`}
    <hr>${commonSettingsHtml()}
    <hr><button class="btn danger-ghost" data-reset>Сбросить прогресс курса</button>
    <div class="row end"><button class="cz-btn small" data-close>Готово</button></div></div>`;
  document.body.append(bg);
  bindCommonSettings(bg, () => bg.remove());
  $$('[data-s]', bg).forEach((c) => (c.onchange = () => { p.settings[c.dataset.s] = c.checked; fxPrefs.sound = p.settings.sound !== false; fxPrefs.haptics = p.settings.haptics !== false; if (c.checked && c.dataset.s === 'haptics') haptic('ok'); if (c.dataset.s === 'speak') delete p.settings.noSpeakUntil; save(p); push(p); }));
  $$('[data-goal]', bg).forEach((b) => (b.onclick = () => {
    p.settings.goal = Number(b.dataset.goal); save(p); push(p); scheduleReminders(p);
    $$('[data-goal]', bg).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    sfx('tap'); haptic('tap');
  }));
  const rm = $('[data-remind]', bg), rt = $('[data-remind-at]', bg);
  if (rm) rm.onchange = async () => {
    if (rm.checked && !(await askNotify())) { rm.checked = false; toast('Разрешите уведомления для Flashy в настройках iPhone'); return; }
    p.settings.remind = rm.checked; rt.disabled = !rm.checked; save(p); push(p); scheduleReminders(p);
  };
  if (rt) rt.onchange = () => { p.settings.remindAt = rt.value || '19:00'; save(p); push(p); scheduleReminders(p); };
  $('[data-close]', bg).onclick = () => { bg.remove(); redraw(); };
  bg.onclick = (ev) => { if (ev.target === bg) { bg.remove(); redraw(); } };
  $('[data-reset]', bg).onclick = () => {
    if (!window.confirm(`Сбросить весь прогресс курса HSK ${LEVEL}? Это нельзя отменить.`)) return;
    Object.assign(p, { ...blank(), settings: p.settings });
    save(p); push(p);
    bg.remove(); redraw();
  };
}

/** Путь курса: разделы → уроки → шаги. Все шаги открыты. */
/** Подарок на дорожке: закрытый и открытый. */
function chestSvg(open) {
  const bow = '<path d="M48 22 C41 5 22 2 22 12 C22 21 36 24 48 22 Z" class="gf-bow"/><path d="M48 22 C55 5 74 2 74 12 C74 21 60 24 48 22 Z" class="gf-bow"/><circle cx="48" cy="21" r="6" class="gf-bow"/>';
  const lid = `<rect x="10" y="23" width="76" height="17" rx="5" class="gf-lid"/><rect x="41" y="23" width="14" height="17" class="gf-rib"/><rect x="10" y="23" width="76" height="17" rx="5" class="gf-line"/>${bow}`;
  return `<svg class="cz-chest-svg" viewBox="0 0 96 84" aria-hidden="true">
    <ellipse cx="48" cy="80" rx="34" ry="4" class="ch-shadow"/>
    ${open ? '<path d="M16 42 L20 28 H76 L80 42 Z" class="gf-in"/><circle cx="32" cy="34" r="6" class="gf-ball"/><circle cx="49" cy="31" r="7" class="gf-ball r"/><circle cx="65" cy="35" r="6" class="gf-ball c"/>' : ''}
    <rect x="16" y="38" width="64" height="38" rx="6" class="gf-box"/><rect x="41" y="38" width="14" height="38" class="gf-rib"/><rect x="16" y="38" width="64" height="38" rx="6" class="gf-line"/>
    ${open ? `<g transform="translate(2 -20) rotate(-10 48 30)">${lid}</g>` : lid}
  </svg>`;
}
/** Иллюстрации у дорожки: маскот с предметом. */
const VIGNETTES = [['bao', 'happy', 'book'], ['mao', 'idle', 'tea'], ['lun', 'happy', 'ball'], ['bao', 'idle', 'brush'], ['mao', 'happy', 'phone'], ['lun', 'idle', 'lantern']];
const PROPS = {
  book: '<g transform="translate(34 74)"><path d="M0 4 Q13 -2 26 4 L26 28 Q13 22 0 28 Z" fill="#8F0500" stroke="#3A1800" stroke-width="3" stroke-linejoin="round"/><path d="M26 4 Q39 -2 52 4 L52 28 Q39 22 26 28 Z" fill="#B5302A" stroke="#3A1800" stroke-width="3" stroke-linejoin="round"/><path d="M6 10 Q13 7 20 10 M32 10 Q39 7 46 10 M6 16 Q13 13 20 16" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></g>',
  tea: '<g transform="translate(42 76)"><path d="M0 4 H30 L27 24 Q15 30 3 24 Z" fill="#fff" stroke="#3A1800" stroke-width="3" stroke-linejoin="round"/><path d="M30 9 Q40 10 36 18 Q33 21 28 20" fill="none" stroke="#3A1800" stroke-width="3"/><path d="M5 12 H25" stroke="#0B6B45" stroke-width="3"/><path d="M10 -2 Q6 -8 10 -13 M19 -2 Q15 -8 19 -13" stroke="#B5A699" stroke-width="2.4" fill="none" stroke-linecap="round"/></g>',
  ball: '<g transform="translate(60 92)"><circle r="15" fill="#FF6B2C" stroke="#3A1800" stroke-width="3"/><path d="M-15 0 H15 M0 -15 Q-8 0 0 15 M0 -15 Q8 0 0 15" stroke="#3A1800" stroke-width="2.4" fill="none"/></g>',
  brush: '<g transform="translate(78 58) rotate(28)"><rect x="-3" y="0" width="6" height="34" rx="3" fill="#C26A00" stroke="#3A1800" stroke-width="2.6"/><path d="M-5 34 H5 L3 46 Q0 50 -3 46 Z" fill="#2B211A"/></g>',
  phone: '<g transform="translate(46 70)"><rect width="28" height="40" rx="6" fill="#2B211A"/><rect x="3" y="5" width="22" height="28" rx="2" fill="#7CC3FF"/><rect x="6" y="9" width="12" height="4" rx="2" fill="#fff"/><rect x="9" y="16" width="13" height="4" rx="2" fill="#fff"/></g>',
  lantern: '<g transform="translate(86 50)"><path d="M0 0 V8" stroke="#3A1800" stroke-width="2.4"/><rect x="-7" y="6" width="14" height="5" rx="2" fill="#FFC21A" stroke="#3A1800" stroke-width="2"/><ellipse cy="22" rx="13" ry="13" fill="#F0483E" stroke="#3A1800" stroke-width="2.6"/><rect x="-7" y="33" width="14" height="5" rx="2" fill="#FFC21A" stroke="#3A1800" stroke-width="2"/></g>',
};
function vignette([who, mood, prop]) {
  const svg = mascot(who, mood, 'cz-vig-m');
  return `<div class="cz-vig-in">${svg.replace('</svg>', `${PROPS[prop] || ''}</svg>`).replace('viewBox="0 0 120 112"', 'viewBox="0 0 120 124"')}</div>`;
}

const HSK_SUB = { 1: 'Знакомство, семья, время, покупки', 2: 'Поездки, спорт, учёба, здоровье', 3: 'Переезд, работа, погода, праздники', 4: 'Работа, климат, искусство, перемены' };
/** Пройденные шаги другого уровня: из сохранённого прогресса, без загрузки курса. */
function storedDone(lv) { try { return JSON.parse(localStorage.getItem(`flashy-course-hsk${lv}`)).done || {}; } catch { return {}; } }
/** Переключатель уровня HSK над путём курса. */
const levelBar = () => `<nav class="cz-levels" aria-label="Уровень HSK">${HSK_LEVELS.map((n) => `<a href="#/course?level=${n}" class="${n === LEVEL ? 'on' : ''}"${n === LEVEL ? ' aria-current="page"' : ''}>HSK ${n}</a>`).join('')}</nav>`;

export async function renderPath(app, route) {
  const lq = route.query && (typeof route.query.get === 'function' ? route.query.get('level') : route.query.level);
  if (lq) { setHskLevel(lq); try { if (!localStorage.getItem('flashy-level-hsk')) localStorage.setItem('flashy-level-hsk', `hsk${lq}`); } catch { /* ignore */ } }
  if (!COURSE || COURSE.level !== hskLevel()) app.innerHTML = skeleton();
  const C = await loadCourse();
  let p = load();
  // Первый вход: сначала спрашиваем уровень.
  if (!Object.keys(p.done).length && !p.from && !levelChosen()) {
    if (state.user) p = await pull(p);
    if (!Object.keys(p.done).length && !p.from) return go('#/level/hsk');
  }
  srsInit(p);
  const draw = () => {
    const current = nextNode(p);
    const due = srsDue(p).length;
    const todayXp = p.days[today()] || 0;
    const doneCount = C.nodes.filter((n) => p.done[n.id]).length;
    const hello = !doneCount && p.from ? `Привет! Начинаем с урока ${p.from}. Уроки выше открыты, к ним можно вернуться.`
      : !doneCount ? (C.nodes[0] && C.nodes[0].kind === 'theory' && !C.nodes[0].lesson ? 'Привет! Я Бао. Начнём с тонов: это пять минут.' : `Привет! Я Бао. Начнём HSK ${LEVEL} с первого урока.`)
      : !current ? 'Курс пройден! Повторяйте слова в режиме «Слова».'
        : todayXp >= goalOf(p) ? 'Цель дня выполнена! Можно ещё немного.' : `Дальше: ${current.title.toLowerCase()}. Поехали?`;
    let html = `<div class="cz-page">${levelBar()}
      <div class="cz-hello">${bao(todayXp >= goalOf(p) ? 'happy' : 'idle', 'md')}
        <div class="cz-hello-body"><p class="cz-bubble-say">${esc(hello)}</p>
        ${current ? `<a class="cz-btn" href="#/course/play/${current.id}">${doneCount ? 'Продолжить' : 'Начать курс'}</a>` : ''}</div></div>
      ${due ? dueCard(due) : ''}
      ${nyCount()}
      <div class="cz-goal${todayXp >= goalOf(p) ? ' met' : ''}"><div class="cz-goal-top"><b>Цель дня</b><span>${Math.min(todayXp, goalOf(p))} / ${goalOf(p)} XP</span>
        <button class="cz-goal-edit" data-goal-edit aria-label="Изменить цель дня">${ic('pencil')}</button></div>
        <div class="cz-meter"><span style="width:${Math.min(100, (todayXp / goalOf(p)) * 100)}%"></span></div>
        <div class="cz-goal-sub">${doneCount} из ${C.nodes.length} шагов курса</div></div>`;
    const startNodes = C.nodes.filter((x) => x.lesson === 0);
    const sections = [{ n: 0, title: 'Старт', lessons: startNodes.length ? [0] : [] }, ...C.sections];
    for (const sec of sections) {
      if (!sec.lessons.length) continue;
      html += `<h2 class="cz-section-title">${sec.n ? `Раздел ${sec.n}. ` : ''}${esc(sec.title)}</h2>`;
      for (const n of sec.lessons) {
        const L = C.lessons[n - 1];
        const ln = C.nodes.filter((x) => x.lesson === n);
        const done = ln.filter((x) => p.done[x.id]).length;
        html += `<section class="cz-unit-block"><div class="cz-unit ${unitColor(n)}" id="u${n}">${unitBtn(`${n ? `Урок ${n}. ${L.ru}` : 'Звуки и тоны'}. Выбрать уровень HSK`, `<span class="cz-unit-k">HSK ${LEVEL} · ${n ? `урок ${n}` : 'старт'} · ${done}/${ln.length}${ic('down', 'cz-unit-caret')}</span>
            <span class="cz-unit-t">${n ? esc(L.ru) : 'Звуки и тоны'}</span><span class="cz-unit-zh">${n ? esc(L.title) : '声调 · pīnyīn'}</span>`)}
          ${n ? `<a class="cz-guide" href="#/course/guide/${n}" title="Справочник урока" aria-label="Справочник урока ${n}">${ic('book')}</a>` : ''}</div><div class="cz-path">`;
        // Шаги, подарок в середине урока и маскоты-иллюстрации по сторонам дорожки.
        const items = ln.map((nd) => ({ nd }));
        if (ln.length >= 4) items.splice(Math.ceil(ln.length / 2) + 1, 0, { chest: `c${n}`, after: ln[Math.ceil(ln.length / 2)] });
        const lessonOpen = ln.some((x) => p.done[x.id]) || (current && current.lesson === n) || !current;
        const stars = Math.round((done / ln.length) * 3);
        items.forEach((it, i) => {
          const off = Math.round(Math.sin((i * Math.PI) / 3.2) * 64);
          if (it.chest) {
            const opened = !!p.chests[it.chest];
            const ready = !opened && !!p.done[it.after.id];
            html += `<div class="cz-node-wrap chest-wrap" style="--off:${off}px"><button class="cz-chest ${opened ? 'open' : ready ? 'ready' : 'lock'}" data-chest="${it.chest}" aria-label="${opened ? 'Подарок открыт' : ready ? 'Открыть подарок' : 'Подарок откроется после шагов выше'}">${chestSvg(opened)}</button></div>`;
          } else {
            const nd = it.nd;
            const isDone = !!p.done[nd.id];
            const isCur = current && nd.id === current.id;
            const locked = !isDone && !isCur && C.nodes.indexOf(nd) >= startIdx(p);
            html += `<div class="cz-node-wrap" style="--off:${off}px">
              ${isCur ? '<div class="cz-start">Начать</div>' : ''}
              <button class="cz-node ${nd.kind} ${unitColor(n)}${isDone ? ' done' : ''}${isCur ? ' cur' : ''}${locked ? ' lock' : ''}" data-node="${nd.id}" id="n-${nd.id}" aria-label="${esc(nd.title)}${locked ? ', ещё закрыт' : ''}">
                ${ic(locked ? 'lock' : isDone && !['exam', 'review'].includes(nd.kind) ? 'check' : KIND_IC[nd.kind])}</button>
              ${isCur ? `<div class="cz-node-label">${esc(nd.kind === 'write' ? nd.chars.map((c) => c.ch).join(' ') : nd.title)}</div>` : ''}</div>`;
          }
          // иллюстрации: там, где дорожка уходит в другую сторону
          if (i === 1 || (i === 4 && items.length >= 8)) {
            const side = i === 1 ? -1 : 1;
            const v = VIGNETTES[(n * 2 + (i === 4 ? 1 : 0)) % VIGNETTES.length];
            html += `<div class="cz-vig${lessonOpen ? '' : ' lock'}" style="--side:${side}">${vignette(v)}
              ${i === 1 ? `<div class="cz-vig-stars" aria-label="${stars} из 3 звёзд">${[0, 1, 2].map((k) => `<span class="${k < stars ? 'on' : ''}">${ic('star')}</span>`).join('')}</div>` : ''}</div>`;
          }
        });
        html += '</div></section>';
      }
      if (sec.n) html += `<a class="cz-unit-cards" href="#/sets/c-hsk-s${sec.n}">${ic('cards')}<span>Слова раздела ${sec.n} карточками</span></a>`;
    }
    if (LEVEL < HSK_LEVELS.length) html += nextLevelBtn(LEVEL + 1, `HSK ${LEVEL + 1}`);
    html += `<p class="cz-foot-note">Материал курса: ${esc(C.source || 'учебник «新HSK教程 1»')}. Озвучка: записи дикторов из аудио к учебнику${LEVEL === 1 ? ', остальное — нейросетевой голос (Matcha-TTS, корпус Baker)' : ', остальное — голос браузера'}.</p></div>`;
    app.innerHTML = html;
    $$('[data-node]', app).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); openNode(b.dataset.node); }));
    $$('[data-chest]', app).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); openChest(b); }));
    $$('[data-levels]', app).forEach((b) => (b.onclick = pickLevel));
    const nb = $('[data-to-level]', app);
    if (nb) nb.onclick = () => openLevel(nb.dataset.toLevel);
    const curEl = current && document.getElementById('n-' + current.id);
    if (curEl && 'IntersectionObserver' in window) {
      const jump = document.createElement('button');
      jump.className = 'cz-jump';
      jump.setAttribute('aria-label', 'К текущему шагу');
      jump.innerHTML = ic('next');
      app.querySelector('.cz-page').append(jump);
      jump.onclick = () => { sfx('tap'); haptic('tap'); glideTo(curEl, { land: () => { landBounce(curEl); haptic('ok'); } }); };
      const io = new IntersectionObserver(([e]) => {
        jump.classList.toggle('show', !e.isIntersecting);
        jump.classList.toggle('up', e.boundingClientRect.top < 0);
      });
      io.observe(curEl);
    }
    setCourse('hsk', { onSettings: () => openSettings(p, draw), onFreeze: () => openFreeze(p), info: { label: `HSK ${LEVEL}`, from: `HSK ${LEVEL}`, to: `HSK ${LEVEL + 1}`, pct: (doneCount / C.nodes.length) * 100 } });
    const ge = $('[data-goal-edit]', app); if (ge) ge.onclick = () => openGoal(p, draw);
    if (p.frozeNote) { const n = p.frozeNote; delete p.frozeNote; save(p); setTimeout(() => openFreeze(p, n), 400); }
    const target = route.query.at || (current && current.id);
    const el = target && document.getElementById('n-' + target);
    if (el && (route.query.at || doneCount || p.from)) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
  };

  function pickLevel() {
    openLevels({
      title: 'Уровень китайского',
      items: HSK_LEVELS.map((lv) => {
        const here = lv === LEVEL;
        const passed = here ? 0 : Object.keys(storedDone(lv)).length;
        return { key: lv, badge: lv, color: `c${lv - 1}`, title: `HSK ${lv}`, sub: HSK_SUB[lv], cur: here,
          done: C.nodes.filter((x) => p.done[x.id]).length, total: here ? C.nodes.length : 0, note: passed ? `Пройдено ${plural(passed, 'шаг', 'шага', 'шагов')}` : '' };
      }),
      onPick: openLevel,
    });
  }
  function openLevel(lv) {
    if (Number(lv) === LEVEL) return scrollToLevel(C.nodes, p, nextNode(p));
    const to = `#/course?level=${lv}`;
    // Тот же адрес роутер не перерисует: сначала выбираем уровень, потом обновляем страницу.
    if (location.hash === to) { setHskLevel(lv); renderPath(app, route); } else go(to);
  }

  function openChest(b) {
    const id = b.dataset.chest;
    if (b.classList.contains('lock')) { toast('Подарок откроется, когда пройдёте шаги выше'); return; }
    if (p.chests[id]) return;
    const gain = 5;
    p.chests[id] = Date.now();
    p.xp += gain;
    const t = today();
    p.days[t] = (p.days[t] || 0) + gain;
    const ice = Object.keys(p.chests).length % 3 === 0 && p.freeze.n < FREEZE_MAX;
    if (ice) p.freeze = { n: p.freeze.n + 1, t: Date.now() };
    save(p);
    push(p);
    b.classList.remove('ready');
    b.classList.add('opening');
    sfx('combo'); haptic('combo');
    setTimeout(() => {
      b.innerHTML = chestSvg(true);
      b.classList.add('open');
      const r = b.getBoundingClientRect();
      confetti(r.left + r.width / 2, r.top + r.height / 3);
      const tag = document.createElement('span');
      tag.className = 'cz-chest-gain';
      tag.innerHTML = `${ic('bolt')}+${gain} XP${ice ? ` <span class="ice">${ic('ice')}+1</span>` : ''}`;
      b.parentElement.append(tag);
      setTimeout(() => { tag.remove(); draw(); }, 1300);
    }, 420);
  }

  function openNode(id) {
    const nd = C.byId.get(id);
    const done = !!p.done[id];
    const old = $('.cz-pop-node', app);
    if (old) { const same = old.dataset.id === id; old.remove(); if (same) return; }
    const pop = document.createElement('div');
    pop.className = `cz-pop-node ${unitColor(nd.lesson)}`;
    pop.dataset.id = id;
    const what = { book: 'Задания из рабочей тетради: ответ на вопрос, пропущенное слово, короткий текст', theory: nd.lesson ? 'Коротко о главном перед уроком, с примерами и вопросами' : 'Тоны и пиньинь: слушаем, повторяем, узнаём',
      tones: 'Слушаем слог и узнаём его тон',
      words: `${plural(nd.words?.length || 0, 'новое слово', 'новых слова', 'новых слов')}: ${(nd.words || []).slice(0, 6).map((w) => w.hz).join('、')}${(nd.words || []).length > 6 ? '…' : ''}`,
      write: 'Порядок черт, обводка и письмо по памяти', dialog: 'Читаем, слушаем и собираем фразы диалога', grammar: 'Правила урока и упражнения из учебника',
      review: 'Все слова и фразы урока', exam: 'Повторение трёх уроков раздела' }[nd.kind];
    pop.innerHTML = `<b>${esc(nd.title)}</b><p>${esc(what)}</p><a class="cz-btn small" href="#/course/play/${id}">${done ? 'Повторить' : 'Начать'} · +${nd.kind === 'exam' ? 20 : 10} XP</a>`;
    document.getElementById('n-' + id).parentElement.append(pop);
    setTimeout(() => document.addEventListener('click', function close(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', close); } }), 0);
  }

  draw();
  if (state.user) { p = await pull(p); srsInit(p); draw(); }
}

/** Режим «Слова»: карточки по урокам и разделам, тренировки слабых слов и тонов. */
export async function renderWords(app) {
  if (!COURSE) app.innerHTML = skeleton();
  const C = await loadCourse();
  let p = load();
  srsInit(p);
  const learned = (ws) => ws.filter((w) => p.cards[w.hz] > 0 || p.srs[w.hz]).length;
  const draw = () => {
    const all = C.allWords.filter((w) => !w.proper);
    const due = srsDue(p).length;
    const inSrs = Object.keys(p.srs).length;
    const nextDay = Object.values(p.srs).map((x) => x.d).sort()[0];
    let html = `<div class="cz-page">
      <div class="cz-words-hero">${bao('think', 'md')}<div><h1>Слова HSK ${LEVEL}</h1>
        <p class="muted">${learned(uniqBy(all, (w) => w.hz))} из ${uniqBy(all, (w) => w.hz).length} слов уже в прогрессе. Слова пройденных уроков попадают сюда сами.</p></div></div>
      ${due ? dueCard(due) : inSrs ? `<div class="cz-due calm"><span class="cz-due-ic">${ic('check')}</span><span class="cz-due-t"><b>Все слова повторены</b><small>Следующее повторение ${nextDay === addDays(today(), 1) ? 'завтра' : nextDay ? new Date(nextDay + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : 'скоро'}. В повторении ${plural(inSrs, 'слово', 'слова', 'слов')}.</small></span></div>` : ''}
      <div class="cz-quick">
        <a class="cz-quick-card c3" href="#/course/practice">${ic('dumbbell')}<b>Слабые слова</b><span>Те, где чаще ошибки</span></a>
        <a class="cz-quick-card c1" href="#/course/tones">${ic('tone')}<b>Тоны на слух</b><span>Слушаем и узнаём тон</span></a>
        <a class="cz-quick-card c4 wide" href="#/course/league">${ic('trophy')}<b>Недельная лига</b><span>Соревнуйтесь по опыту, поднимайтесь до Драконьей лиги</span></a>
        ${Object.keys(C.book).length ? `<a class="cz-quick-card c2 wide" href="#/course/mock">${ic('flag')}<b>Пробный экзамен HSK ${LEVEL}</b><span>${p.mock && p.mock.best ? `Лучший результат ${p.mock.best} из 200` : '40 заданий, как на настоящем экзамене'}</span></a>` : ''}
      </div>`;
    for (const sec of C.sections) {
      const ws = uniqBy(sec.lessons.flatMap((n) => C.lessons[n - 1].words.filter((w) => !w.proper)), (w) => w.hz);
      html += `<div class="cz-wsec"><h2 class="cz-section-title">Раздел ${sec.n}. ${esc(sec.title)}</h2>
        <a class="cz-wrow all" href="#/course/cards/s${sec.n}"><span class="cz-wrow-ic c${(sec.n - 1) % 5}">${ic('cards')}</span>
          <span class="cz-wrow-t"><b>Все слова раздела</b><small>${ws.length} слов</small></span>${meter(learned(ws), ws.length)}<span class="cz-wrow-go">${ic('next')}</span></a>`;
      for (const n of sec.lessons) {
        const L = C.lessons[n - 1];
        const lw = uniqBy(L.words.filter((w) => !w.proper), (w) => w.hz);
        html += `<a class="cz-wrow" href="#/sets/c-hsk-l${n}"><span class="cz-wrow-n ${unitColor(n)}">${n}</span>
          <span class="cz-wrow-t"><b>${esc(L.ru)}</b><small><span class="cz-hz">${lw.slice(0, 5).map((w) => esc(w.hz)).join(' ')}</span>${lw.length > 5 ? '…' : ''}</small></span>
          ${meter(learned(lw), lw.length)}<span class="cz-wrow-go">${ic('next')}</span></a>`;
      }
      html += '</div>';
    }
    app.innerHTML = html + '</div>';
    setCourse('hsk', { onSettings: () => openSettings(p, draw), onFreeze: () => openFreeze(p) });
  };
  const meter = (a, b) => `<span class="cz-wrow-m"><span class="cz-meter sm"><span style="width:${b ? (a / b) * 100 : 0}%"></span></span><small>${a}/${b}</small></span>`;
  draw();
  if (state.user) { p = await pull(p); draw(); }
}

/** Слова урока без имён собственных и повторов. */
const lessonWords = (C, n) => uniqBy(C.lessons[n - 1].words.filter((w) => !w.proper), (w) => w.hz);
/** Слова, которые человек отложил в стопку «Ещё учу». */
const againWords = (C, p) => uniqBy(C.allWords.filter((w) => !w.proper && p.cards[w.hz] < 0), (w) => w.hz);

/** Слово уже встречалось: пройдено в уроке или попадалось в карточках. */
const seen = (p, w) => !!(p.srs[w.hz] || p.cards[w.hz]);
/** Порция из большого набора: сначала то, что ещё не знаю. */
const portion = (list, known, n = 30) => [...shuffle(list.filter((w) => !known(w))), ...shuffle(list.filter(known))].slice(0, n);
/** Набор слов: l3 — урок, s2 — раздел, all — всё пройденное, again — «Ещё учу». */
function deckOf(C, p, scope) {
  const n = Number(scope.slice(1));
  if (scope === 'again') return { title: 'Ещё учу', words: againWords(C, p) };
  if (scope === 'all') return { title: 'Все пройденные слова', words: uniqBy(C.allWords.filter((w) => !w.proper && seen(p, w)), (w) => w.hz) };
  if (scope[0] === 'l' && C.lessons[n - 1]) return { title: `Урок ${n}. ${C.lessons[n - 1].ru}`, words: lessonWords(C, n) };
  if (scope[0] === 's' && C.sections[n - 1]) return { title: `Раздел ${n}. ${C.sections[n - 1].title}`, words: uniqBy(C.sections[n - 1].lessons.flatMap((k) => lessonWords(C, k)), (w) => w.hz) };
  return null;
}
/**
 * Карточки слов: scope l3 — урок 3, s2 — раздел 2, again — стопка «Ещё учу» всего курса.
 * Отметки хранятся в p.cards: время со знаком плюс — знаю, со знаком минус — ещё учу.
 */
export async function renderCards(app, route, scope) {
  const C = await loadCourse();
  const p = load();
  const d = deckOf(C, p, scope);
  if (!d) throw new Error('Набор слов не найден');
  const { title } = d;
  const words = scope === 'all' ? portion(d.words, (w) => p.cards[w.hz] > 0) : d.words;
  if (!words.length) return go('#/cards');
  prefetch(words.map((w) => [w.hz]));
  const lineFor = (w) => C.lessons.flatMap((L) => L.texts.flatMap((t) => t.lines)).find((ln) => ln.zh.includes(w.hz) && ln.zh.length <= 16);
  return playDeck(app, {
    words, title, beep,
    home: `#/sets/c-hsk-${scope}`,
    again: scope === 'again' ? '#/cards' : `#/course/cards/${scope}?r=${Date.now()}`,
    modes: (done) => deckModes(`c-hsk-${scope === 'again' && done ? 'all' : scope}`, { skip: ['flashcards'], hanzi: true, n: words.length }),
    front: (w) => `${w.img ? `<span class="cz-emoji">${w.img}</span>` : ''}<span class="cz-hz cz-fc-hz">${esc(w.hz)}</span>${p.settings.pinyin ? `<span class="cz-fc-py">${esc(w.py)}</span>` : ''}`,
    back: (w) => { const ln = lineFor(w); return `<span class="cz-hz">${esc(w.hz)}</span><span class="cz-fc-py">${esc(w.py)}</span><span class="cz-fc-ru">${esc(w.ru)}</span>
      ${ln ? `<span class="cz-fc-line"><span class="cz-hz">${esc(ln.zh)}</span><small>${esc(ln.ru)}</small></span>` : ''}`; },
    rest: (w) => `<span class="cz-hz">${esc(w.hz)}</span><span class="cz-py">${esc(w.py)}</span><span class="cz-vru">${esc(w.ru)}</span>`,
    say: (w, btn) => say(w.hz, false, null, null, btn),
    hush: stopSay,
    known: (w) => p.cards[w.hz] > 0,
    mark: (w, ok) => {
      const st = p.words[w.hz] || { ok: 0, bad: 0 };
      st[ok ? 'ok' : 'bad']++; st.last = Date.now(); p.words[w.hz] = st;
      p.cards[w.hz] = ok ? Date.now() : -Date.now();
      save(p);
    },
    sync: (k) => push(p, k),
    finish: () => {
      const aw = award(p, 5);
      save(p); scheduleReminders(p);
      const screens = [];
      if (aw.firstToday) screens.push(() => streakScreen(p, aw.freezeEarned));
      if (aw.goalHit) screens.push(() => goalScreen(p));
      return screens;
    },
  });
}

let deckSent = 0, deckTimer = 0;
/** Слова курса для «Карточек» и режимов изучения (см. decks.js). */
export const deckSource = {
  lang: 'zh', noun: ['слово', 'слова', 'слов'], listTitle: 'Слова',
  async deck(scope) {
    const C = await loadCourse(), p = load();
    srsInit(p);
    const d = deckOf(C, p, scope);
    return d && { title: d.title, words: d.words.map((w) => ({ key: w.hz, term: w.hz, py: w.py, definition: w.ru, mark: p.cards[w.hz] || 0 })), cards: `#/course/cards/${scope}` };
  },
  /** Наборы на странице «Карточки»: всё пройденное, «Ещё учу», текущий урок и пройденные до него. */
  async rows() {
    const C = await loadCourse(), p = load();
    srsInit(p);
    const cur = nextNode(p), now = Math.max(1, (cur && cur.lesson) || 1);
    const past = C.lessons.map((L) => L.n).filter((n) => n !== now && lessonWords(C, n).some((w) => seen(p, w))).reverse().slice(0, 5);
    const known = (ws) => ws.filter((w) => p.cards[w.hz] > 0).length;
    const rows = [now, ...past].map((n) => { const ws = lessonWords(C, n); return { href: `#/sets/c-hsk-l${n}`, badge: n, color: unitColor(n), title: `Урок ${n}. ${C.lessons[n - 1].ru}`, sub: plural(ws.length, ...this.noun), done: known(ws), total: ws.length }; });
    const again = againWords(C, p).length, all = deckOf(C, p, 'all').words;
    if (again) rows.unshift({ href: '#/sets/c-hsk-again', badge: ic('replay'), color: 'c4', title: 'Ещё учу', sub: plural(again, 'слово отложено', 'слова отложены', 'слов отложено') });
    if (all.length) rows.unshift({ href: '#/sets/c-hsk-all', badge: ic('layers'), color: 'c1', title: 'Все пройденные слова', sub: plural(all.length, ...this.noun), done: known(all), total: all.length });
    return { title: `Слова HSK ${LEVEL}`, all: '#/course/words', allName: 'Все разделы', rows };
  },
  mark(items) {
    const p = load();
    for (const { key, ok, sure } of items) {
      const st = p.words[key] || { ok: 0, bad: 0 };
      st[ok ? 'ok' : 'bad']++; st.last = Date.now(); p.words[key] = st;
      if (sure || !ok || !(p.cards[key] > 0)) p.cards[key] = sure ? Date.now() : -Date.now();
      srsAnswer(p, key, ok);
    }
    p.deckN = (p.deckN || 0) + items.length;
    const xp = Math.floor(p.deckN / 10) * 5; // за каждые десять ответов в любом режиме
    p.deckN %= 10;
    if (xp) { award(p, xp); toast(`+${xp} XP`); }
    save(p);
    deckSent += items.length;
    clearTimeout(deckTimer);
    deckTimer = setTimeout(() => { push(load(), deckSent); deckSent = 0; }, 1500);
  },
  async reset(keys) { const p = load(); for (const k of keys) if (p.cards[k] > 0) p.cards[k] = -Date.now(); save(p); },
  say: (text, slow, btn) => say(text, slow, null, null, btn),
  can: (text) => /[㐀-鿿]/.test(text),
  hush: stopSay,
};

export async function renderPlay(app, route, id) {
  const C = await loadCourse();
  const node = C.byId.get(id);
  if (!node) throw new Error('Шаг курса не найден');
  return playSession(app, { node, exercises: buildSession(node, load()) });
}

export async function renderPractice(app) {
  await loadCourse();
  return playSession(app, { node: null, exercises: buildPractice(load()), practice: true, title: 'Тренировка окончена!' });
}

export async function renderReview(app) {
  await loadCourse();
  const p = load();
  srsInit(p);
  const ex = buildSrs(p);
  if (!ex.length) { go('#/course/words'); return; }
  return playSession(app, { node: null, exercises: ex, practice: true, title: 'Слова повторены!', home: '#/course' });
}

/* ================================================================ пробный экзамен HSK 1 */
/*
 * Формат как на HSK 1: аудирование (20 заданий) и чтение (20), по 5 баллов за задание,
 * максимум 200, порог — 120. Подсказок по ходу нет, разбор ошибок в конце.
 */
const MOCK_PASS = 120;
function buildMock() {
  const C = COURSE;
  const pics = uniqBy(C.allWords.filter((w) => w.img && !w.proper && !/[0-9]️?⃣|🔟|💯/.test(w.img)), (w) => w.img);
  const picOpts = (w, n = 3) => shuffle([w, ...shuffle(pics.filter((x) => x !== w && x.img !== w.img && x.hz !== w.hz)).slice(0, n - 1)]);
  const judgeEx = (listen) => {
    const w = pick(pics);
    const ok = Math.random() < 0.5;
    const other = pick(pics.filter((x) => x.img !== w.img));
    return { type: 'judge', listen, w, img: ok ? w.img : other.img, ok };
  };
  const lines = C.lessons.flatMap((L) => L.texts.flatMap((t) => t.lines)).filter((ln) => ln.zh.length <= 16 && !/\d/.test(ln.zh));
  const books = Object.values(C.book);
  const reads = shuffle(books.flatMap((B) => B.read));
  const matches = shuffle(books.flatMap((B) => B.match.items.map((it) => ({ it, B }))));
  const fills = shuffle(books.flatMap((B) => B.fill));
  const tok = (zh, ru) => ({ zh, ru, tokens: C.tokenize(zh) });
  const L = [], R = [];
  const p1 = shuffle(pics).slice(0, 5), p2 = shuffle(pics).slice(0, 5);
  for (let i = 0; i < 5; i++) L.push(judgeEx(true));
  for (const w of p1) L.push({ type: 'listenImg', w, opts: picOpts(w) });
  for (const ln of shuffle(lines).slice(0, 5)) L.push({ type: 'listenPick', ln, opts: shuffle([ln, ...shuffle(lines.filter((x) => x.zh !== ln.zh)).slice(0, 2)]) });
  for (const [zh, ru, ask, askRu, opts, a] of reads.slice(0, 5)) L.push({ type: 'bookRead', listen: true, text: tok(zh, ru), ask, askRu, opts: shuffle(opts.map((o, i) => ({ o, ok: i === a }))) });
  for (let i = 0; i < 5; i++) R.push(judgeEx(false));
  for (const w of p2) R.push({ type: 'readImg', w, opts: picOpts(w) });
  for (const { it: [zh, ru, a], B } of matches.slice(0, 5)) {
    const mopts = B.match.opts.map(([z, r]) => tok(z, r));
    R.push({ type: 'bookMatch', q: tok(zh, ru), ans: mopts[a], opts: shuffle(mopts) });
  }
  for (const [q, a, opts, ru] of fills.slice(0, 5)) R.push({ type: 'fill', f: { q, a, opts, ru, tokens: C.tokenize(q.replace('___', '')) }, opts: shuffle(opts) });
  L.forEach((e) => (e.part = 'listen'));
  R.forEach((e) => (e.part = 'read'));
  return [...L, ...R];
}

export async function renderMock(app) {
  const C = await loadCourse();
  if (!Object.keys(C.book).length) { go('#/course/words'); return; } // пробник собран из рабочей тетради, она есть не у всех уровней
  const p = load();
  const best = p.mock && p.mock.best;
  app.innerHTML = `<div class="cz-page"><a class="cz-back" href="#/course/words">${ic('back')} Назад</a>
    <div class="cz-mock-hero">${mascot('lun', 'happy', 'md')}<div><p class="cz-learn-k">Пробный экзамен</p><h1>HSK ${LEVEL}, как настоящий</h1>
      <p class="muted">40 заданий: аудирование и чтение, по 5 баллов. Порог сдачи — 120 из 200. Подсказок по ходу не будет, разбор ошибок в конце.</p></div></div>
    <div class="cz-mock-parts">
      <div class="cz-mock-part">${ic('speaker')}<b>Аудирование</b><span>20 заданий · слова, картинки, короткие фразы</span></div>
      <div class="cz-mock-part">${ic('book')}<b>Чтение</b><span>20 заданий · подписи, ответы на вопросы, пропуски</span></div>
    </div>
    ${best ? `<p class="cz-mock-best">${ic('trophy')} Лучший результат: <b>${best}</b> из 200${best >= MOCK_PASS ? ' · сдано' : ''}</p>` : ''}
    <button class="cz-btn" data-start>Начать экзамен</button></div>`;
  $('[data-start]', app).onclick = () => runMock(app);
}

function runMock(app) {
  const queue = buildMock();
  prefetch(sessionTexts(queue));
  loadSfx();
  const answers = [];
  let i = 0, handle = null;
  const started = Date.now();
  document.body.classList.add('cz-playing');
  app.innerHTML = `<div class="cz-play exam">
    <div class="cz-top"><button class="cz-x" data-quit title="Выйти" aria-label="Выйти">${ic('close')}</button>
      <div class="cz-bar" role="progressbar" aria-label="Прогресс экзамена"><span></span></div><span class="cz-exam-part" data-part></span></div>
    <div class="cz-ex" data-ex></div>
    <div class="cz-foot" data-foot><div class="cz-foot-in"><div class="cz-fb" data-fb></div><button class="cz-check" data-check disabled>Дальше</button></div></div></div>`;
  const exHost = $('[data-ex]', app), btn = $('[data-check]', app), barEl = $('.cz-bar span', app), partEl = $('[data-part]', app);
  $('[data-quit]', app).onclick = () => { if (i < 2 || window.confirm('Выйти из экзамена? Результат не сохранится.')) { stopSay(); document.body.classList.remove('cz-playing'); go('#/course/mock'); } };
  const ctx = { ready(on) { btn.disabled = !on; }, done() { advance(); }, skip() { advance(true); } };
  const show = () => {
    const e = queue[i];
    barEl.style.width = `${(i / queue.length) * 100}%`;
    partEl.textContent = `${e.part === 'listen' ? 'Аудирование' : 'Чтение'} · ${i + 1}/${queue.length}`;
    btn.disabled = true;
    btn.textContent = i === queue.length - 1 ? 'Завершить' : 'Дальше';
    exHost.classList.remove('in'); void exHost.offsetWidth; exHost.classList.add('in');
    window.scrollTo(0, 0);
    ctx.keys = null;
    handle = RENDER[e.type](exHost, ctx, e);
  };
  const advance = (skipped) => {
    const e = queue[i];
    let res = { ok: false };
    try { if (!skipped && handle && handle.check) res = handle.check(); } catch { /* пустой ответ */ }
    answers.push({ e, ok: !!res.ok, picked: res.picked, right: res.right });
    haptic('tap');
    i++;
    if (i >= queue.length) return finishMock();
    show();
  };
  btn.onclick = () => advance();
  const onKey = (ev) => {
    if (ev.key === 'Enter' && !btn.disabled) { ev.preventDefault(); btn.click(); }
    else if (/^[1-9]$/.test(ev.key) && ctx.keys) ctx.keys(Number(ev.key) - 1);
  };
  document.addEventListener('keydown', onKey);

  async function finishMock() {
    document.removeEventListener('keydown', onKey);
    stopSay();
    document.body.classList.remove('cz-playing');
    const score = (part) => answers.filter((a) => a.e.part === part && a.ok).length * 5;
    const ls = score('listen'), rs = score('read'), total = ls + rs, pass = total >= MOCK_PASS;
    const secs = Math.round((Date.now() - started) / 1000);
    const p = load();
    p.mock = { best: Math.max(total, (p.mock && p.mock.best) || 0), last: total, at: Date.now(), n: ((p.mock && p.mock.n) || 0) + 1 };
    const gain = pass ? 30 : 10;
    award(p, gain);
    save(p); push(p, answers.length); scheduleReminders(p);
    const wrong = answers.filter((a) => !a.ok);
    app.innerHTML = `<div class="cz-end intro">
      <div class="cz-end-hero">${mascot('lun', 'star', 'xl')}</div>
      <h1>${pass ? 'Экзамен сдан!' : 'Почти получилось'}</h1>
      <p class="muted">${pass ? 'С таким результатом HSK ${LEVEL} вам по силам.' : `До порога не хватило ${MOCK_PASS - total} баллов. Разбор ошибок ниже.`}</p>
      <div class="cz-mock-score ${pass ? 'pass' : ''}"><b data-count="${total}">0</b><span>из 200</span></div>
      <div class="cz-stats">
        <div class="cz-stat acc"><b>Аудирование</b><span>${ic('speaker')}<i data-count="${ls}">0</i></span></div>
        <div class="cz-stat xp"><b>Чтение</b><span>${ic('book')}<i data-count="${rs}">0</i></span></div>
        <div class="cz-stat time"><b>Время</b><span>${ic('clock')}<i>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</i></span></div>
      </div>
      ${wrong.length ? `<div class="cz-mock-wrong"><h2>Ошибки · ${wrong.length}</h2>${wrong.map((a, k) => `<button class="cz-mock-err" data-err="${k}"><span>${a.e.part === 'listen' ? ic('speaker') : ic('book')}</span><span class="cz-mock-err-t">${a.right || ''}</span>${ic('next')}</button>`).join('')}</div>` : ''}
      <div class="cz-end-btns"><button class="cz-btn ghost" data-again>${ic('replay')} Пройти ещё раз</button><a class="cz-btn" href="#/course">К курсу</a></div></div>`;
    const endEl = $('.cz-end', app);
    await lessonIntro({ who: 'lun', title: pass ? 'Экзамен сдан!' : `${total} из 200`, perfect: pass, target: $('.cz-end-hero .bao', app) });
    if (!endEl.isConnected) return;
    endEl.classList.remove('intro'); endEl.classList.add('reveal');
    countUp($('.cz-mock-score', app), 100);
    $$('.cz-stat', app).forEach((st, k) => setTimeout(() => { st.classList.add('in'); sfx('tap'); haptic('tap'); countUp(st, 0); }, 300 + k * 240));
    if (pass) { const r = $('.cz-end-hero', app).getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2); }
    $$('[data-err]', app).forEach((b) => (b.onclick = () => { const a = wrong[Number(b.dataset.err)]; let h = ''; try { h = explain(a.e, a.picked, false); } catch { h = ''; } openWhy(h || `<p class="cz-why-note">${a.right || ''}</p>`); }));
    $('[data-again]', app).onclick = () => runMock(app);
  }
  show();
  return () => { document.removeEventListener('keydown', onKey); stopSay(); document.body.classList.remove('cz-playing'); };
}

export async function renderTones(app) {
  await loadCourse();
  return playSession(app, { node: null, exercises: buildTonePractice(load()), practice: true, title: 'Тоны натренированы!' });
}

/** Справочник урока: слова с озвучкой, тексты, грамматика. */
export async function renderGuide(app, route, n) {
  const C = await loadCourse();
  const L = C.lessons[Number(n) - 1];
  if (!L) throw new Error('Урок не найден');
  prefetch(L.words.map((w) => [w.hz]));
  app.innerHTML = `<div class="cz-page guide">
    <a class="cz-back" href="#/course?at=${L.n}w1">${ic('back')} К пути</a>
    <div class="cz-unit ${unitColor(L.n)}"><div class="cz-unit-txt"><div class="cz-unit-k">Урок ${L.n} · справочник</div><div class="cz-unit-t">${esc(L.ru)}</div><div class="cz-unit-zh">${esc(L.title)}</div></div>
      <a class="cz-guide" href="#/course/cards/l${L.n}" title="Учить слова карточками" aria-label="Учить слова карточками">${ic('cards')}</a></div>
    <h2>Слова</h2><div class="cz-vocab">${L.words.map((w) => `<button class="cz-voc" data-hz="${esc(w.hz)}">${w.img ? `<i>${w.img}</i>` : ''}<span class="cz-hz">${esc(w.hz)}</span><span class="cz-py">${esc(w.py)}</span><span class="cz-vru">${esc(w.ru)}</span></button>`).join('')}</div>
    <h2>Грамматика</h2>${L.grammar.map((g) => `<div class="cz-tip">${esc(g)}</div>`).join('')}
    <h2>Тексты</h2>${L.texts.map((t) => `<h3>Текст ${t.n}</h3><p class="cz-scene">${esc(t.scene)}</p>
      ${t.lines.map((ln) => `<div class="cz-gline"><button class="cz-say" data-zh="${esc(ln.zh)}" data-who="${esc(ln.who)}" aria-label="Послушать">${ic('speaker')}</button><div><b>${esc(ln.who)}:</b> <span class="cz-sent small">${sentenceHtml(ln.tokens, ln.zh)}</span><div class="muted">${esc(ln.ru)}</div></div></div>`).join('')}`).join('')}
    ${L.bonus ? `<h2>Бонус</h2><div class="cz-tip"><div class="cz-sent small">${esc(L.bonus.zh)}</div><div class="muted">${esc(L.bonus.py)}</div><div>${esc(L.bonus.ru)}</div><button class="cz-say" data-zh="${esc(L.bonus.zh)}" aria-label="Послушать">${ic('speaker')}</button></div>` : ''}
  </div>`;
  $$('[data-hz]', app).forEach((b) => (b.onclick = () => say(b.dataset.hz, false, null, null, b)));
  $$('[data-zh]', app).forEach((b) => (b.onclick = () => say(b.dataset.zh, false, b.dataset.who || null, null, b)));
  app.onclick = (ev) => { const t = ev.target.closest('.cz-tok'); if (t && t.dataset.tip) toast(`${t.querySelector('ruby').firstChild.textContent}: ${t.dataset.tip}`); };
  return () => { app.onclick = null; stopSay(); };
}

/** Сводка курса для главной: где остановились, серия, цель дня и неделя. sync — подтянуть прогресс с сервера. */
const levelChosen = () => { try { return !!localStorage.getItem('flashy-level-hsk'); } catch { return false; } };
/** Выбор уровня китайского: старт с нужного урока, уроки до него открыты. */
export async function placeAt(level) {
  // HSK 2–4 — отдельные курсы: переключаемся на уровень и начинаем его с первого урока.
  const lv = Number((/^hsk([2-9])$/.exec(level) || [])[1]) || 1;
  setHskLevel(lv);
  try { localStorage.setItem('flashy-level-hsk', level); } catch { /* ignore */ }
  const C = await loadCourse();
  const p = load();
  if (lv > 1) return `#/course?level=${lv}`;
  p.from = { zero: 0, tones: 1, half: 7, hsk1: 13 }[level] || 0;
  save(p); push(p);
  const first = C.nodes[startIdx(p)];
  const lastDone = Math.max(-1, ...C.nodes.map((n, i) => (p.done[n.id] ? i : -1)));
  return lastDone > C.nodes.indexOf(first) ? `#/course?at=${first.id}` : '#/course';
}

export async function courseSummary(sync = false) {
  const C = await loadCourse();
  let p = load();
  if (sync && state.user) { try { p = await pull(p); } catch { /* офлайн: берём локальный */ } }
  srsInit(p);
  scheduleReminders(p);
  const current = nextNode(p);
  const lessonsDone = C.lessons.filter((L, i) => C.nodes.filter((x) => x.lesson === i + 1).every((x) => p.done[x.id])).length;
  return {
    level: LEVEL, current, doneCount: C.nodes.filter((n) => p.done[n.id]).length, total: C.nodes.length,
    lessonsDone, lessonsTotal: C.lessons.length, lesson: current ? current.lesson : C.lessons.length,
    lessonTitle: current && current.lesson ? C.lessons[current.lesson - 1].ru : 'Звуки и тоны',
    due: srsDue(p).length, dueCard: (n) => dueCard(n, 'home-due'),
    streak: streakNow(p), xp: p.xp, todayXp: p.days[today()] || 0, goal: goalOf(p), freeze: p.freeze.n, week: weekHtml(p),
  };
}
