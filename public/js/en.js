/*
 * Курс английского с нуля до C1. Тот же мир, что у HSK 1: путь шагов, птица и бобёр, XP, серия,
 * цель дня, заморозки, комбо, праздник в конце урока, повторение слов по интервалам.
 *
 * Материал: public/course/en.json (собирается из scripts/course/en/*.txt). Порядок тем идёт за
 * учебниками уровней Elementary, Pre-intermediate и Intermediate, все тексты написаны для flashy.
 *
 * Шаги юнита: теория → слова (порциями до 7) → переписка (диалог, где вы отвечаете за героиню) →
 * грамматика (вставить слово, найти ошибку, собрать фразу) → чтение и аудирование → повторение.
 * В конце уровня тест. Новые механики по сравнению с китайским курсом:
 *   chat   — переписка в мессенджере: собеседник пишет, вы выбираете свою реплику;
 *   fix    — «найдите ошибку»: нажать на неверное слово во фразе;
 *   spell  — диктант: услышать слово и написать его;
 *   typeLine — диктант фразы;
 *   pair   — похожие звуки на слух (ship или sheep);
 *   blitz  — 60 секунд на неправильные глаголы: верно или нет.
 */
import { api, state, esc, $, $$, shuffle, toast, go, plural, checkAnswer } from './core.js';
import { ic, confetti, mascot } from './bao.js';
import { setCourse, commonSettingsHtml, bindCommonSettings } from './topbar.js';
import { unitPath, nodeTint, openLevels, scrollToLevel, pathView, nextLevelBtn } from './nav.js';
import { playDeck, deckModes } from './cards.js';
import { nyCount } from './newyear.js';
import { audioCtx, sfx, haptic, comboStrike, flyBy, lessonIntro, fxPrefs, loadSfx, glideTo, landBounce, micSession, wireBank, fillBar } from './fx.js';

const ID = 'en';
const STORE = 'flashy-course-en';
const GOALS = [[10, 'Лёгкая'], [20, 'Обычная'], [30, 'Серьёзная'], [50, 'Интенсив']];
const DAILY_GOAL = 30;
const FREEZE_MAX = 2;
const PASS = 0.6;
const CHUNK = 7;
const KIND_IC = { theory: 'bulb', sounds: 'tone', words: 'star', chat: 'chat', grammar: 'puzzle', read: 'book', listen: 'headphones', write: 'pencil', review: 'repeat', blitz: 'bolt', exam: 'flag' };
const KIND_NAME = { theory: 'Теория', sounds: 'Звуки на слух', words: 'Слова', chat: 'Переписка', grammar: 'Грамматика', read: 'Чтение и аудирование', listen: 'Аудио из учебника', write: 'Письмо', review: 'Повторение', blitz: 'Блиц', exam: 'Тест уровня' };
const PRAISE = ['Отлично!', 'Верно!', 'Так держать!', 'Здорово!', 'Great!', 'Well done!', 'Точно!'];
const MALE = new Set(['Tom', 'Leo', 'Marco', 'Tourist', 'Guest', 'Daniel', 'Sam']);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const uniqBy = (arr, f) => { const s = new Set(); return arr.filter((x) => { const k = f(x); if (s.has(k)) return false; s.add(k); return true; }); };
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ================================================================ данные */
let COURSE = null;
let AUDIO = {};
async function loadCourse() {
  if (COURSE) return COURSE;
  const [res, audio] = await Promise.all([
    fetch('/course/en.json'),
    fetch('/course/en-audio.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  if (!res.ok) throw new Error('Не удалось загрузить курс');
  AUDIO = audio;
  COURSE = prepare(await res.json());
  return COURSE;
}

/** Слова порциями на один шаг: поровну, не больше CHUNK. */
function pieces(ws) {
  const parts = Math.ceil(ws.length / CHUNK), size = Math.ceil(ws.length / Math.max(1, parts));
  return Array.from({ length: parts }, (_, k) => ws.slice(k * size, (k + 1) * size));
}
function prepare(c) {
  const nodes = [];
  c.words = [];
  c.lines = [];
  c.byWord = new Map();
  c.levels.forEach((L, li) => {
    L.key = L.code === '0' ? 's' : L.code.toLowerCase();
    L.i = li;
    for (const u of L.units) {
      u.key = `${L.key}${u.n}`;
      u.level = L;
      u.words.forEach((w, i) => { w.id = `${u.key}:${i}`; w.unit = u; c.words.push(w); c.byWord.set(w.id, w); });
      if (u.dialog) u.dialog.lines.forEach((ln, i) => { ln.i = i; ln.unit = u; c.lines.push(ln); });
      const add = (kind, extra = {}) => nodes.push({ id: `${u.key}${extra.sfx || kind[0]}`, kind, level: L.key, unit: u.key, u, title: KIND_NAME[kind], ...extra });
      if (u.theory.length) add('theory');
      u.pairs = u.pairs.filter((pr) => hasClip(pr.a) && hasClip(pr.b));
      if (u.pairs.length >= 2) add('sounds', { sfx: 'p' });
      const base = u.words.filter((w) => !w.set);
      pieces(base).forEach((ws, k, all) => add('words', { sfx: `w${k + 1}`, words: ws, title: all.length > 1 ? `Слова ${k + 1}/${all.length}` : 'Слова' }));
      // Наборы слов по темам идут вперемежку с остальными шагами юнита, чтобы слова не стояли сплошной стеной.
      const sets = [...new Set(u.words.map((w) => w.set).filter(Boolean))]
        .flatMap((t) => pieces(u.words.filter((w) => w.set === t)).map((ws, k, all) => ({ words: ws, title: all.length > 1 ? `${t} ${k + 1}/${all.length}` : t })));
      const steps = [];
      if (u.dialog) steps.push(['chat', { sfx: 'd' }]);
      if (u.fill.length || u.fix.length) steps.push(['grammar', { sfx: 'g' }]);
      if (u.read) steps.push(['read', { sfx: 'r' }]);
      if (u.listen && u.listen.length) steps.push(['listen', { sfx: 'l' }]);
      if (u.write) steps.push(['write', { sfx: 'z' }]);
      let put = 0;
      steps.forEach(([kind, extra], i) => {
        add(kind, extra);
        const till = Math.round((sets.length * (i + 1)) / steps.length);
        for (; put < till; put++) add('words', { sfx: `s${put + 1}`, ...sets[put] });
      });
      if (u.words.length) add('review', { sfx: 'x' });
      if ((L.key === 'a1' && u.n === 12) || (L.key === 'a2' && u.n === 5) || (L.key === 'b1' && u.n === 4)) add('blitz', { sfx: 'v', title: 'Блиц: неправильные глаголы' });
    }
    if (L.key !== 's') nodes.push({ id: `${L.key}exam`, kind: 'exam', level: L.key, unit: '', title: `Тест уровня ${L.code}`, L });
  });
  // Слова, известные к началу каждого шага: из них варианты ответа.
  let known = [];
  nodes.forEach((nd, i) => { nd.index = i; if (nd.kind === 'words') known = known.concat(nd.words); nd.known = known; });
  return Object.assign(c, { nodes, byId: new Map(nodes.map((n) => [n.id, n])), unitByKey: new Map(c.levels.flatMap((L) => L.units.map((u) => [u.key, u]))) });
}

/* ================================================================ прогресс */
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayBefore = (k) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() - 1); return today(d); };
const addDays = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return today(d); };
const goalOf = (p) => (GOALS.some((g) => g[0] === p.settings.goal) ? p.settings.goal : DAILY_GOAL);

function blank() {
  return { v: 1, done: {}, best: {}, xp: 0, days: {}, streak: { count: 0, last: '' }, srs: {}, cards: {}, freeze: { n: 1, t: 0 }, frozen: {}, blitz: 0, settings: { sound: true, haptics: true, goal: DAILY_GOAL, speak: true }, updatedAt: 0 };
}
function load() {
  let p;
  try { p = JSON.parse(localStorage.getItem(STORE)); } catch { p = null; }
  p = { ...blank(), ...(p || {}) };
  p.settings = { ...blank().settings, ...p.settings };
  applyFreeze(p);
  fxPrefs.sound = p.settings.sound !== false;
  fxPrefs.haptics = p.settings.haptics !== false;
  return p;
}
function save(p) {
  p.updatedAt = Date.now();
  try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* память переполнена */ }
}
function applyFreeze(p) {
  const t = today(), last = p.streak.last;
  if (!last || !p.streak.count || !p.freeze.n) return;
  const missed = [];
  for (let d = dayBefore(t); d > last && missed.length <= p.freeze.n; d = dayBefore(d)) missed.push(d);
  if (!missed.length || missed.length > p.freeze.n) return;
  p.freeze = { n: p.freeze.n - missed.length, t: Date.now() };
  for (const d of missed) p.frozen[d] = 1;
  p.streak = { ...p.streak, last: dayBefore(t) };
  save(p);
}
const streakNow = (p) => (p.streak.last === today() || p.streak.last === dayBefore(today()) ? p.streak.count : 0);
function award(p, xp) {
  const t = today(), goal = goalOf(p), was = p.days[t] || 0;
  const firstToday = p.streak.last !== t;
  if (firstToday) p.streak = { count: streakNow(p) + 1, last: t };
  p.xp += xp;
  p.days[t] = was + xp;
  let freezeEarned = false;
  if (firstToday && p.streak.count % 7 === 0 && p.freeze.n < FREEZE_MAX) { p.freeze = { n: p.freeze.n + 1, t: Date.now() }; freezeEarned = true; }
  return { firstToday, goalHit: was < goal && was + xp >= goal, freezeEarned };
}
function merge(a, b) {
  if (!b) return a;
  const m = { ...a, done: { ...b.done }, best: { ...(b.best || {}) }, days: { ...b.days }, srs: { ...(b.srs || {}) }, cards: { ...(b.cards || {}) } };
  for (const [k, v] of Object.entries(a.done)) m.done[k] = Math.max(v, m.done[k] || 0);
  for (const [k, v] of Object.entries(a.best || {})) m.best[k] = Math.max(v, m.best[k] || 0);
  for (const [k, v] of Object.entries(a.days)) m.days[k] = Math.max(v, m.days[k] || 0);
  for (const [k, v] of Object.entries(a.srs || {})) if (!m.srs[k] || (v.t || 0) > (m.srs[k].t || 0)) m.srs[k] = v;
  // Карточки: знак числа — знаю или ещё учу, модуль — когда ответили. Побеждает поздний ответ.
  for (const [k, v] of Object.entries(a.cards || {})) if (!m.cards[k] || Math.abs(v) > Math.abs(m.cards[k])) m.cards[k] = v;
  m.xp = Math.max(a.xp || 0, b.xp || 0);
  m.blitz = Math.max(a.blitz || 0, b.blitz || 0);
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
    const r = await api(`/api/course/${ID}`);
    if (r.data) { const m = merge(p, r.data); save(m); return m; }
  } catch { /* офлайн */ }
  return p;
}
function push(p, answers = 0) {
  if (!state.user) return;
  api(`/api/course/${ID}`, { method: 'PUT', body: { data: p, answers } }).catch(() => {});
}
/** С какого шага начинать: человек выбрал уровень или прошёл мини-тест (p.from — ключ уровня). */
const startIdx = (C, p) => (p.from ? Math.max(0, C.nodes.findIndex((n) => n.level === p.from)) : 0);
function nextNode(C, p) {
  let last = startIdx(C, p) - 1;
  C.nodes.forEach((n, i) => { if (p.done[n.id] && i > last) last = i; });
  return C.nodes.slice(last + 1).find((n) => !p.done[n.id]) || C.nodes.find((n) => !p.done[n.id]) || null;
}

/* ---- интервальное повторение слов: коробки Лейтнера */
const SRS_DAYS = [1, 2, 4, 7, 14, 30, 60];
function srsSeed(p, words) {
  const t = today();
  for (const w of words) if (!p.srs[w.id]) p.srs[w.id] = { b: 0, d: addDays(t, 1), t: Date.now() };
}
function srsAnswer(p, w, ok) {
  const s = p.srs[w.id];
  if (!s) return;
  const t = today();
  if (s.d <= t) { s.b = ok ? Math.min(SRS_DAYS.length - 1, s.b + 1) : 0; s.d = addDays(t, ok ? SRS_DAYS[s.b] : 1); }
  else if (!ok) { s.b = Math.max(0, s.b - 1); s.d = addDays(t, 1); }
  s.t = Date.now();
}
const srsDue = (C, p) => C.words.filter((w) => p.srs[w.id] && p.srs[w.id].d <= today());
function weakFirst(words, p) {
  const score = (w) => { const s = p.srs[w.id]; return s ? -s.b + (s.d <= today() ? 3 : 0) + Math.random() : 2 + Math.random(); };
  return [...words].sort((a, b) => score(b) - score(a));
}

/* ================================================================ звук */
const bufs = new Map();
function clipFor(text, who) {
  return AUDIO[`${who || 'n'}|${text}`] || AUDIO[`n|${text}`];
}
function loadClip(id) {
  if (!bufs.has(id)) {
    const pr = fetch(`/course/en-audio/${id}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((ab) => new Promise((res, rej) => audioCtx().decodeAudioData(ab, (buf) => res(buf), rej)));
    pr.catch(() => bufs.delete(id));
    bufs.set(id, pr);
  }
  return bufs.get(id);
}
let playing = null;
let sayToken = 0;
function stopSay() {
  sayToken++;
  if (playing) { try { playing.stop(); } catch { /* ignore */ } playing = null; }
  $$('.cz-say.on').forEach((b) => b.classList.remove('on'));
}
/** Есть ли у текста запись из учебника (озвучка курса только из записей, без голоса браузера). */
const hasClip = (text, who = null) => !!clipFor(String(text || '').replace(/___/g, '').trim(), who);
/** Произнести: отрезок записи из учебника («id@начало-конец» в секундах). Без записи молчим. */
function say(text, { slow = false, who = null, onEnd = null, btn = null } = {}) {
  text = String(text || '').replace(/___/g, '').trim();
  stopSay();
  if (!text) return;
  const my = sayToken;
  const done = () => { if (my !== sayToken) return; playing = null; if (btn) btn.classList.remove('on'); if (onEnd) onEnd(); };
  const [id, span] = String(clipFor(text, who) || '').split('@');
  if (!id || !audioCtx()) { if (onEnd) setTimeout(done, 0); return; }
  if (btn) btn.classList.add('on');
  const [from, to] = span ? span.split('-').map(Number) : [0, 0];
  loadClip(id).then((buf) => {
    if (my !== sayToken) return;
    const c = audioCtx();
    if (c.state !== 'running') c.resume().catch(() => {});
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = slow ? 0.8 : 1;
    src.connect(c.destination);
    src.onended = done;
    playing = { stop: () => { src.onended = null; src.stop(); } };
    if (span) src.start(0, from, Math.max(0.1, to - from)); else src.start();
  }).catch(() => { if (my === sayToken) done(); });
}
/** Несколько записей подряд (формы неправильного глагола). */
function sayChain(list) {
  const xs = list.filter((t) => hasClip(t));
  const next = (i) => { if (i < xs.length) say(xs[i], { onEnd: () => setTimeout(() => next(i + 1), 200) }); };
  next(0);
}
const speakerBtn = (big) => `<button class="cz-say${big ? ' big' : ''}" data-say title="Послушать" aria-label="Послушать">${ic('speaker')}</button>${big ? `<button class="cz-say slow" data-slow title="Медленно" aria-label="Послушать медленно">${ic('slow')}</button>` : ''}`;
/** Подключает кнопки «послушать» и «медленно» внутри host к тексту; без записи кнопки убираются. */
function wireSay(host, text, who, auto = true) {
  if (!hasClip(text, who)) { $$('[data-say], [data-slow]', host).forEach((b) => b.remove()); return; }
  $$('[data-say]', host).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); say(text, { who, btn: b }); }));
  $$('[data-slow]', host).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); say(text, { who, slow: true, btn: b }); }));
  if (auto) say(text, { who, btn: $('[data-say]', host) });
}

/* ================================================================ упражнения */
const norm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/[.,!?;:«»"…]/g, '').replace(/\s+/g, ' ').trim();
const wordsOf = (s) => s.replace(/[.,!?;:«»"…]/g, ' ').split(/\s+/).filter(Boolean);
const opt = (html, ok, extra = {}) => ({ html, ok, ...extra });
/** Похожие слова для вариантов: сначала того же юнита, потом пройденные. */
function others(C, w, pool, n, key = (x) => x.en, fits = () => true) {
  // Слова того же набора ближе всего по теме: среди них выбирать интереснее.
  const near = shuffle(w.unit.words.filter((x) => x !== w && fits(x))).sort((a, b) => (b.set === w.set) - (a.set === w.set));
  const far = shuffle((pool && pool.length >= 6 ? pool : C.words).filter((x) => x.unit !== w.unit && fits(x)));
  return uniqBy([...near, ...far].filter((x) => key(x) !== key(w) && x.ru !== w.ru), key).slice(0, n);
}
function wordEx(C, w, pool, type) {
  type ||= pick(['pickRu', 'pickEn', 'listen', w.img ? 'pickImg' : 'pickRu', 'spell']);
  if (type === 'listen' && !hasClip(w.en)) type = 'pickEn';
  // Длинное выражение по буквам не пишем: его проще узнать, чем набрать без ошибки.
  if (type === 'spell' && w.en.length > 18) type = 'pickEn';
  const right = `<b>${esc(w.en)}</b> — ${esc(w.ru)}`;
  if (type === 'spell') return { type: 'spell', w, right };
  if (type === 'pickImg') {
    const d = uniqBy(others(C, w, pool, 12, (x) => x.en, (x) => x.img && x.img !== w.img), (x) => x.img).slice(0, 3);
    if (d.length >= 3) return { type, w, label: `Выберите: «${esc(w.ru)}»`, cls: 'cards img', opts: shuffle([w, ...d]).map((x) => opt(`<div class="cz-emoji">${x.img}</div><span class="en-w">${esc(x.en)}</span>`, x === w, { say: x.en })), right };
    type = 'pickEn';
  }
  const d = others(C, w, pool, 3);
  if (type === 'pickEn') return { type, w, label: `Как сказать «${esc(w.ru)}»?`, opts: shuffle([w, ...d]).map((x) => opt(`<span class="en-w">${esc(x.en)}</span>`, x === w, { say: x.en })), right };
  if (type === 'listen') return { type, w, label: 'Что вы услышали?', listen: w.en, cls: 'cards', opts: shuffle([w, ...d]).map((x) => opt(`<span class="en-w">${esc(x.en)}</span>`, x === w)), right };
  return { type: 'pickRu', w, label: 'Что это значит?', prompt: `<div class="cz-prompt"><span class="en-big">${esc(w.en)}</span>${speakerBtn()}</div>`, sayText: w.en, opts: shuffle([w, ...d]).map((x) => opt(esc(x.ru), x === w)), right };
}
function matchEx(words) {
  const ws = uniqBy(uniqBy(shuffle(words), (w) => w.ru), (w) => w.en).slice(0, 5);
  return ws.length >= 3 ? { type: 'match', ws } : null;
}
/** Перевод фразы: выбрать из трёх. */
function sentEx(C, s, pool) {
  const d = shuffle(pool.filter((x) => x.en !== s.en && x.ru !== s.ru)).slice(0, 2);
  return { type: 'mcq', label: 'Выберите перевод', prompt: `<div class="cz-prompt sent">${speakerBtn()}<div class="en-sent">${esc(s.en)}</div></div>`, sayText: s.en, who: s.who,
    opts: shuffle([s, ...d]).map((x) => opt(esc(x.ru), x === s)), right: `${esc(s.en)}<br><span class="muted">${esc(s.ru)}</span>` };
}
/** Собрать английскую фразу из плиток: по переводу или на слух. */
function buildEx(C, s, pool, listen = false) {
  const mine = wordsOf(s.en);
  const set = new Set(mine.map((x) => x.toLowerCase()));
  const extra = shuffle(uniqBy(pool.flatMap((x) => wordsOf(x.en)).filter((x) => !set.has(x.toLowerCase())), (x) => x.toLowerCase())).slice(0, Math.min(4, Math.max(2, 11 - mine.length)));
  return { type: 'build', s, listen: listen && hasClip(s.en, s.who), bank: shuffle([...mine, ...extra].map((t, k) => ({ t, k }))) };
}
const buildable = (s) => wordsOf(s.en).length <= 10;
/** Предложения юнита для заданий: реплики, примеры к словам, готовые фразы грамматики. */
function unitSents(u) {
  const out = [];
  if (u.dialog) for (const ln of u.dialog.lines) out.push({ en: ln.en, ru: ln.ru, who: ln.who });
  for (const w of u.words) if (w.ex && w.exRu) out.push({ en: w.ex, ru: w.exRu });
  for (const f of u.fill) if (f.ru) out.push({ en: f.q.replace('___', f.a), ru: f.ru });
  return uniqBy(out, (x) => x.en);
}
function fillEx(f) {
  return { type: 'fill', f, opts: shuffle(f.opts).map((o) => opt(esc(o), o === f.a, { text: o })),
    right: `${esc(f.q.replace('___', f.a))}${f.ru ? `<br><span class="muted">${esc(f.ru)}</span>` : ''}` };
}
function fixEx(f) { return { type: 'fix', f }; }
function speakEx(s) { return { type: 'speak', s }; }
const speakOn = () => { const s = load().settings; return s.speak !== false && !(s.noSpeakUntil > Date.now()) && !!SpeechRec; };
const SpeechRec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

function pairEx(pr) {
  const which = Math.random() < 0.5 ? 'a' : 'b';
  return { type: 'pair', pr, which };
}
function cardEx(card) {
  return { type: 'mcq', label: esc(card.q.ask), prompt: '', opts: shuffle(card.q.opts.map((o, i) => opt(esc(o), i === card.q.a))), right: esc(card.q.opts[card.q.a]), why: card.text };
}

/** Слова юнита, которые человек уже встречал; основные слова юнита считаем встреченными. */
const seenWords = (u, p) => u.words.filter((w) => !w.set || p.srs[w.id]);

function buildSession(C, node, p) {
  const ex = [];
  if (node.kind === 'exam') return buildExam(C, node.L, p);
  if (node.kind === 'blitz') return [{ type: 'blitz' }];
  const u = node.u;
  if (node.kind === 'theory') {
    for (const card of u.theory) ex.push({ type: 'learn', card, u }, cardEx(card));
    return ex;
  }
  if (node.kind === 'sounds') {
    ex.push({ type: 'pairsDemo', pairs: u.pairs });
    for (const pr of shuffle(u.pairs).slice(0, 10)) ex.push(pairEx(pr));
    return ex;
  }
  if (node.kind === 'words') {
    const pool = node.known;
    node.words.forEach((w, i) => { ex.push({ type: 'intro', w }); ex.push(wordEx(C, w, pool, i % 2 ? 'listen' : w.img ? 'pickImg' : 'pickRu')); });
    const m = matchEx(node.words);
    if (m) ex.push(m);
    for (const w of shuffle(node.words).slice(0, 3)) ex.push(wordEx(C, w, pool, 'spell'));
    for (const w of shuffle(node.words).slice(0, 4)) ex.push(wordEx(C, w, pool, pick(['pickEn', 'listen', 'pickRu'])));
    if (speakOn()) { const w = shuffle(node.words.filter((x) => x.en.length > 3))[0]; if (w) ex.splice(Math.min(ex.length, node.words.length * 2 + 1), 0, speakEx({ en: w.en, ru: w.ru })); }
    return ex.filter(Boolean);
  }
  const sents = unitSents(u);
  if (node.kind === 'chat') {
    ex.push({ type: 'story', u });
    ex.push({ type: 'chat', u });
    for (const ln of shuffle(u.dialog.lines.filter((x) => buildable(x))).slice(0, 2)) ex.push(buildEx(C, ln, sents));
    for (const ln of shuffle(u.dialog.lines).slice(0, 2)) ex.push(sentEx(C, ln, sents));
    if (speakOn()) { const ln = shuffle(u.dialog.lines.filter((x) => wordsOf(x.en).length <= 8))[0]; if (ln) ex.push(speakEx(ln)); }
    return ex;
  }
  if (node.kind === 'grammar') {
    ex.push({ type: 'rules', u });
    const body = [];
    for (const f of u.fill) body.push(fillEx(f));
    for (const f of u.fix) body.push(fixEx(f));
    for (const f of shuffle(u.fill.filter((x) => x.ru)).slice(0, 2)) body.push(buildEx(C, { en: f.q.replace('___', f.a), ru: f.ru }, sents));
    return [...ex, ...shuffle(body)];
  }
  if (node.kind === 'read') {
    ex.push({ type: 'reading', r: u.read });
    u.read.qs.forEach((q) => ex.push({ type: 'mcq', label: esc(q.ask), prompt: `<details class="en-peek"><summary>${ic('eye')} Текст</summary><p>${esc(u.read.text)}</p></details>`, opts: shuffle(q.opts.map((o, i) => opt(esc(o), i === q.a))), right: esc(q.opts[q.a]) }));
    const short = shuffle(sents.filter((s) => wordsOf(s.en).length >= 3 && wordsOf(s.en).length <= 8));
    if (short[0]) ex.push(hasClip(short[0].en, short[0].who) ? { type: 'typeLine', s: short[0] } : buildEx(C, short[0], sents));
    if (short[1]) ex.push(buildEx(C, short[1], sents, true));
    return ex;
  }
  if (node.kind === 'listen') {
    const lines = u.listen.flatMap((t) => t.lines.map((ln) => ({ en: ln.en, ru: '' })));
    const ok = lines.filter((s) => wordsOf(s.en).length >= 4 && wordsOf(s.en).length <= 11);
    for (const t of u.listen) ex.push({ type: 'bookTrack', t });
    const picks = shuffle(ok).slice(0, 5);
    picks.slice(0, 2).forEach((s) => ex.push(buildEx(C, s, lines, true)));
    picks.slice(2, 4).forEach((s) => {
      const d = shuffle(lines.filter((x) => x !== s && wordsOf(x.en).length >= 3)).slice(0, 2);
      ex.push({ type: 'mcq', label: 'Какая фраза прозвучала?', prompt: `<div class="cz-prompt">${speakerBtn(true)}</div>`, sayText: s.en, opts: shuffle([s, ...d]).map((x) => opt(esc(x.en), x === s)), right: esc(s.en) });
    });
    if (picks[4] && wordsOf(picks[4].en).length <= 8) ex.push({ type: 'typeLine', s: picks[4] });
    return ex;
  }
  if (node.kind === 'write') return [{ type: 'write', u }];
  if (node.kind === 'review') {
    // Повторяем то, что человек уже видел: непройденные наборы в повторение не попадают.
    const words = weakFirst(seenWords(u, p), p);
    const m = matchEx(words.slice(0, 6));
    if (m) ex.push(m);
    for (const w of words.slice(0, 5)) ex.push(wordEx(C, w, node.known));
    ex.push(wordEx(C, words[5] || words[0], node.known, 'spell'));
    for (const f of shuffle(u.fill).slice(0, 2)) ex.push(fillEx(f));
    if (u.fix.length) ex.push(fixEx(pick(u.fix)));
    for (const s of shuffle(sents.filter(buildable)).slice(0, 2)) ex.push(buildEx(C, s, sents, Math.random() < 0.5));
    if (speakOn()) { const s = shuffle(sents.filter((x) => wordsOf(x.en).length <= 7))[0]; if (s) ex.push(speakEx(s)); }
    return shuffle(ex.filter(Boolean));
  }
  return ex;
}
/** Тест уровня: слова, грамматика, ошибки, чтение и аудирование по всем юнитам, без подсказок. */
function buildExam(C, L, p) {
  const ex = [];
  const units = L.units;
  const words = weakFirst(units.flatMap((u) => seenWords(u, p)), p);
  ex.push(matchEx(words.slice(0, 10)));
  for (const w of shuffle(words.slice(0, 30)).slice(0, 6)) ex.push(wordEx(C, w, words, pick(['pickRu', 'pickEn', 'listen', 'spell'])));
  for (const u of shuffle(units).slice(0, 14)) ex.push(fillEx(pick(u.fill)));
  for (const u of shuffle(units.filter((x) => x.fix.length)).slice(0, 4)) ex.push(fixEx(pick(u.fix)));
  for (const u of shuffle(units).slice(0, 3)) {
    const q = pick(u.read.qs);
    const heard = hasClip(u.read.text);
    ex.push({ type: 'mcq', label: `${heard ? 'Послушайте' : 'Прочитайте'} и ответьте: ${esc(q.ask)}`, prompt: heard ? `<div class="cz-prompt">${speakerBtn(true)}</div>` : `<p class="en-read-t">${esc(u.read.text)}</p>`, sayText: heard ? u.read.text : '', opts: shuffle(q.opts.map((o, i) => opt(esc(o), i === q.a))), right: `${esc(q.opts[q.a])}<br><span class="muted">${esc(u.read.text)}</span>` });
  }
  const sents = units.flatMap(unitSents);
  for (const s of shuffle(sents.filter((x) => wordsOf(x.en).length >= 3 && wordsOf(x.en).length <= 7 && hasClip(x.en, x.who))).slice(0, 2)) ex.push({ type: 'typeLine', s });
  return shuffle(ex.filter(Boolean));
}

/** Тренировки вне пути. */
function buildPractice(C, p, what) {
  const doneNodes = C.nodes.filter((n) => p.done[n.id]);
  const knownWords = doneNodes.filter((n) => n.kind === 'words').flatMap((n) => n.words);
  const pool = knownWords.length >= 8 ? knownWords : C.levels[1].units[0].words;
  if (what === 'due') {
    const due = shuffle(srsDue(C, p)).slice(0, 14);
    const ex = due.map((w, i) => wordEx(C, w, pool, ['pickRu', 'listen', 'pickEn', 'spell'][i % 4]));
    const m = due.length >= 4 ? matchEx(due) : null;
    if (m) ex.splice(3, 0, m);
    return { ex, title: 'Повторение слов' };
  }
  if (what === 'spell') return { ex: shuffle(pool).slice(0, 12).map((w) => wordEx(C, w, pool, 'spell')), title: 'Диктант' };
  if (what === 'sounds') {
    const pairs = C.levels[0].units[0].pairs;
    return { ex: [{ type: 'pairsDemo', pairs }, ...shuffle(pairs).concat(shuffle(pairs)).slice(0, 14).map(pairEx)], title: 'Звуки на слух' };
  }
  if (what === 'blitz') return { ex: [{ type: 'blitz' }], title: 'Блиц', blitz: true };
  if (what === 'fix') {
    const units = uniqBy(doneNodes.map((n) => n.u).filter(Boolean), (u) => u.key);
    const src = (units.length ? units : C.levels[1].units.slice(0, 2)).flatMap((u) => u.fix);
    return { ex: shuffle(src).slice(0, 12).map(fixEx), title: 'Найдите ошибку' };
  }
  // слабые слова
  const words = weakFirst(pool, p).slice(0, 12);
  const ex = words.slice(0, 8).map((w) => wordEx(C, w, pool));
  const m = matchEx(words.slice(8));
  if (m) ex.push(m);
  return { ex: shuffle(ex), title: 'Слабые слова' };
}

/* ================================================================ отрисовка упражнений */
function choice(host, ctx, e) {
  host.innerHTML = `<p class="cz-label">${e.label}</p>${e.listen ? `<div class="cz-char">${mascot('bird', 'idle', 'cz-char-m')}<div class="cz-char-bubble"><div class="cz-prompt">${speakerBtn(true)}</div></div></div>` : e.prompt || ''}
    <div class="cz-opts ${e.cls || ''}">${e.opts.map((o, i) => `<button class="cz-opt" data-i="${i}"><span class="cz-key">${i + 1}</span>${o.html}</button>`).join('')}</div>`;
  const btns = $$('[data-i]', host);
  let chosen = null;
  btns.forEach((b) => (b.onclick = () => {
    haptic('tap');
    btns.forEach((x) => x.classList.remove('sel'));
    b.classList.add('sel');
    chosen = e.opts[b.dataset.i];
    if (chosen.say) say(chosen.say);
    if (e.onPick) e.onPick(chosen, host);
    ctx.ready(true);
  }));
  const sayText = e.listen || e.sayText;
  if (sayText) wireSay(host, sayText, e.who, true);
  ctx.keys = (n) => { if (btns[n]) btns[n].click(); };
  return {
    check() {
      btns.forEach((b) => { b.disabled = true; const o = e.opts[b.dataset.i]; if (o.ok) b.classList.add('ok'); else if (b.classList.contains('sel')) b.classList.add('bad'); });
      return { ok: !!(chosen && chosen.ok), right: e.right };
    },
  };
}
const silent = (ctx, label) => { ctx.ready(true, label); return { check: () => ({ ok: true, silent: true }) }; };
const whoMascot = (who) => (MALE.has(who) ? 'beaver' : 'bird');

const RENDER = {
  learn(host, ctx, e) {
    const c = e.card;
    host.innerHTML = `<div class="cz-learn">
      <div class="cz-learn-head">${mascot('bird', 'idle', 'sm')}<div class="cz-bubble-say"><p class="cz-learn-k">Теория · ${esc(e.u.ru)}</p><h2>${esc(c.t)}</h2></div></div>
      <p class="cz-learn-text">${esc(c.text)}</p>
      ${c.ex.length ? `<div class="cz-ex-list">${c.ex.map(([en, ru], i) => `<button class="cz-ex-line${hasClip(en) ? '' : ' mute'}" data-exi="${i}">${hasClip(en) ? `<span class="cz-ex-say">${ic('speaker')}</span>` : ''}<span><span class="en-sent">${esc(en)}</span><span class="cz-ex-ru">${esc(ru)}</span></span></button>`).join('')}</div>` : ''}</div>`;
    $$('[data-exi]', host).forEach((b) => (b.onclick = () => say(c.ex[b.dataset.exi][0], { btn: b })));
    if (c.ex.length && !/^[a-z]+, [a-z]+$/.test(c.ex[0][0])) say(c.ex[0][0], { btn: $('[data-exi]', host) });
    return silent(ctx, 'Понятно');
  },
  intro(host, ctx, e) {
    const w = e.w;
    host.innerHTML = `<p class="cz-label">Новое слово</p>
      <div class="cz-intro">${w.img ? `<div class="cz-emoji">${w.img}</div>` : ''}
        <div class="en-intro-w">${esc(w.en)}</div><div class="cz-intro-py">${speakerBtn(true)}</div>
        <div class="cz-intro-ru">${esc(w.ru)}</div>
        ${w.ex ? `<button class="en-intro-ex${hasClip(w.ex) ? '' : ' mute'}" data-ex>${hasClip(w.ex) ? ic('speaker') : ''}<span><b>${esc(w.ex)}</b>${w.exRu ? `<small>${esc(w.exRu)}</small>` : ''}</span></button>` : ''}</div>`;
    wireSay(host, w.en, null, true);
    if (w.ex) $('[data-ex]', host).onclick = (ev) => say(w.ex, { btn: ev.currentTarget });
    return silent(ctx, 'Дальше');
  },
  pickRu: choice, pickEn: choice, pickImg: choice, listen: choice, mcq: choice,
  fill(host, ctx, e) {
    const q = esc(e.f.q).replace('___', '<span class="cz-blank" data-blank>&nbsp;</span>');
    return choice(host, ctx, { ...e, label: 'Вставьте пропущенное', cls: 'cards', prompt: `<div class="cz-prompt sent"><div class="en-sent fill">${q}</div>${e.f.ru ? `<div class="en-sub">${esc(e.f.ru)}</div>` : ''}</div>`,
      onPick: (o, h) => { const b = $('[data-blank]', h); if (b) b.textContent = o.text; } });
  },
  match(host, ctx, e) {
    const left = shuffle(e.ws), right = shuffle(e.ws);
    host.innerHTML = `<p class="cz-label">Найдите пары</p><div class="cz-match">
      <div>${left.map((w) => `<button class="cz-opt" data-l="${esc(w.id)}"><span class="en-w">${esc(w.en)}</span></button>`).join('')}</div>
      <div>${right.map((w) => `<button class="cz-opt small" data-r="${esc(w.id)}">${esc(w.ru)}</button>`).join('')}</div></div>`;
    let sel = null, left2 = e.ws.length, misses = 0;
    ctx.keys = null;
    $$('[data-l]', host).forEach((b) => (b.onclick = () => { if (b.disabled) return; $$('[data-l]', host).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); sel = b; haptic('tap'); say(e.ws.find((x) => x.id === b.dataset.l).en); }));
    $$('[data-r]', host).forEach((b) => (b.onclick = () => {
      if (b.disabled || !sel) return;
      if (b.dataset.r === sel.dataset.l) {
        [b, sel].forEach((x) => { x.classList.remove('sel'); x.classList.add('ok'); x.disabled = true; });
        sel = null; haptic('tap');
        if (--left2 === 0) setTimeout(() => ctx.done(misses === 0), 250);
      } else {
        misses++; haptic('bad');
        [b, sel].forEach((x) => { x.classList.add('bad'); setTimeout(() => x.classList.remove('bad'), 450); });
      }
    }));
    return { check: () => ({ ok: misses === 0, right: '' }) };
  },
  /** Диктант слова: слушаем, видим перевод, пишем. */
  spell(host, ctx, e) {
    const w = e.w;
    host.innerHTML = `<p class="cz-label">${hasClip(w.en) ? 'Диктант: напишите слово' : 'Напишите по-английски'}</p>
      <div class="cz-char">${mascot('bird', 'idle', 'cz-char-m')}<div class="cz-char-bubble"><div class="cz-prompt">${speakerBtn(true)}</div><div class="en-sub">${esc(w.ru)}</div></div></div>
      <input class="eg-input en-input" data-in autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Пишите по-английски" aria-label="Ответ">
      <p class="eg-hint">${w.en.length} ${plural(w.en.replace(/\s/g, '').length, 'буква', 'буквы', 'букв').replace(/^\d+ /, '')}${/\s/.test(w.en) ? ', есть пробел' : ''}</p>`;
    return typed(host, ctx, w.en, `<b>${esc(w.en)}</b> — ${esc(w.ru)}`, w.en);
  },
  /** Диктант фразы. */
  typeLine(host, ctx, e) {
    host.innerHTML = `<p class="cz-label">Диктант: запишите фразу</p>
      <div class="cz-char">${mascot('beaver', 'idle', 'cz-char-m')}<div class="cz-char-bubble"><div class="cz-prompt">${speakerBtn(true)}</div></div></div>
      <textarea class="eg-input en-input en-area" data-in rows="2" autocapitalize="sentences" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Что вы услышали?" aria-label="Ответ"></textarea>`;
    return typed(host, ctx, e.s.en, `${esc(e.s.en)}<br><span class="muted">${esc(e.s.ru)}</span>`, e.s.en, e.s.who);
  },
  build(host, ctx, e) {
    const prompt = e.listen
      ? `<div class="cz-char">${mascot(whoMascot(e.s.who), 'idle', 'cz-char-m')}<div class="cz-char-bubble"><div class="cz-prompt">${speakerBtn(true)}</div></div></div>`
      : `<div class="cz-prompt sent"><div class="cz-ru">${esc(e.s.ru)}</div></div>`;
    host.innerHTML = `<p class="cz-label">${e.listen ? 'Соберите то, что услышали' : 'Переведите на английский'}</p>${prompt}
      <div class="cz-answer" data-answer></div><div class="cz-bank" data-bank>${e.bank.map((t) => `<button class="cz-tile" data-k="${t.k}">${esc(t.t)}</button>`).join('')}</div>`;
    let chosen = [];
    wireBank(host, { onChange: (keys) => { chosen = keys.map((k) => e.bank.find((x) => String(x.k) === k)); ctx.ready(chosen.length > 0); } });
    if (e.listen) wireSay(host, e.s.en, e.s.who, true);
    return {
      check() {
        $$('.cz-tile', host).forEach((b) => (b.disabled = true));
        const ok = norm(chosen.map((t) => t.t).join(' ')) === norm(e.s.en);
        if (!e.listen) say(e.s.en, { who: e.s.who });
        return { ok, right: `${esc(e.s.en)}<br><span class="muted">${esc(e.s.ru)}</span>` };
      },
    };
  },
  /** Найдите ошибку: нажмите на неверное слово. */
  fix(host, ctx, e) {
    const f = e.f;
    const parts = f.s.split(/(\s+)/);
    const badIdx = parts.findIndex((t) => norm(t) === norm(f.bad));
    host.innerHTML = `<p class="cz-label">Найдите ошибку</p>
      <div class="cz-char">${mascot('beaver', 'think', 'cz-char-m')}<div class="cz-char-bubble"><p class="en-fix-k">Нажмите на слово с ошибкой</p>
      <div class="en-fix">${parts.map((t, i) => (/^\s+$/.test(t) ? ' ' : `<button class="en-fix-w" data-t="${i}">${esc(t)}</button>`)).join('')}</div></div></div>`;
    let chosen = -1;
    const btns = $$('[data-t]', host);
    btns.forEach((b) => (b.onclick = () => { haptic('tap'); btns.forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); chosen = Number(b.dataset.t); ctx.ready(true); }));
    ctx.keys = null;
    return {
      check() {
        btns.forEach((b) => { b.disabled = true; if (Number(b.dataset.t) === badIdx) b.classList.add('miss'); });
        const ok = chosen === badIdx;
        const sel = btns.find((b) => Number(b.dataset.t) === chosen);
        if (sel) sel.classList.add(ok ? 'ok' : 'bad');
        say(f.good);
        return { ok, right: `<s class="en-strike">${esc(f.s)}</s><br><b>${esc(f.good)}</b><br><span class="muted">${esc(f.why)}</span>` };
      },
    };
  },
  /** Диалог целиком: послушать, посмотреть перевод. */
  story(host, ctx, e) {
    const d = e.u.dialog;
    host.innerHTML = `<p class="cz-label">Диалог · ${esc(e.u.ru)}</p><p class="cz-scene">${esc(d.scene)}</p>
      <div class="cz-row cz-story-ctl">${d.lines.some((ln) => hasClip(ln.en, ln.who)) ? `<button class="cz-btn ghost small" data-all>${ic('play')} Слушать диалог</button>` : ''}<button class="cz-btn ghost small" data-tr>${ic('eye')} Перевод</button></div>
      <div class="cz-story">${d.lines.map((ln, i) => `<div class="cz-line${MALE.has(ln.who) ? ' right' : ''}">
        <div class="cz-who">${esc(ln.who)}</div>
        <div class="cz-bubble"><div class="en-sent">${esc(ln.en)}</div>
          ${hasClip(ln.en, ln.who) ? `<button class="cz-say" data-line="${i}" title="Послушать" aria-label="Послушать">${ic('speaker')}</button>` : ''}
          <div class="cz-tr" hidden>${esc(ln.ru)}</div></div></div>`).join('')}</div>`;
    $$('[data-line]', host).forEach((b) => (b.onclick = () => { const ln = d.lines[b.dataset.line]; say(ln.en, { who: ln.who, btn: b }); }));
    $('[data-tr]', host).onclick = (ev) => {
      const show = $$('.cz-tr', host).some((x) => x.hidden);
      $$('.cz-tr', host).forEach((x) => (x.hidden = !show));
      ev.currentTarget.classList.toggle('on', show);
    };
    const all = $('[data-all]', host);
    if (all) all.onclick = () => {
      const lines = $$('.cz-line', host);
      const play = (i) => {
        // Реплики без записи пропускаем.
        while (i < d.lines.length && !hasClip(d.lines[i].en, d.lines[i].who)) i++;
        lines.forEach((x, k) => x.classList.toggle('playing', k === i));
        if (i >= d.lines.length) return;
        say(d.lines[i].en, { who: d.lines[i].who, btn: $(`[data-line="${i}"]`, host), onEnd: () => setTimeout(() => host.isConnected && play(i + 1), 250) });
      };
      play(0);
    };
    return silent(ctx, 'Теперь вы');
  },
  /** Переписка: собеседник пишет, вы выбираете реплику героини. Ошибки видны сразу, разговор продолжается. */
  chat(host, ctx, e) {
    const d = e.u.dialog;
    const me = d.lines.find((x) => x.alt).who;
    host.innerHTML = `<p class="cz-label">Переписка: вы — ${esc(me)}</p>
      <div class="en-chat" data-chat><div class="en-chat-top">${mascot(whoMascot(d.lines.find((x) => x.who !== me)?.who), 'idle', 'en-chat-ava')}<b>${esc(d.lines.find((x) => x.who !== me)?.who || '')}</b><span>в сети</span></div><div class="en-chat-body" data-body></div></div>
      <div class="en-chat-opts" data-opts></div>`;
    const body = $('[data-body]', host), optsEl = $('[data-opts]', host);
    let i = 0, misses = 0;
    ctx.keys = null;
    const bubble = (ln, mine, bad) => {
      const el = document.createElement('div');
      el.className = `en-msg${mine ? ' me' : ''}${bad ? ' bad' : ''}`;
      el.innerHTML = `${ln.who !== me && !mine && d.lines.filter((x) => x.who !== me).some((x) => x.who !== ln.who) ? `<small>${esc(ln.who)}</small>` : ''}<span>${esc(ln.en)}</span><button class="en-msg-tr" aria-label="Перевод">${ic('eye')}</button><em hidden>${esc(ln.ru)}</em>`;
      $('.en-msg-tr', el).onclick = () => { const t = $('em', el); t.hidden = !t.hidden; };
      $('span', el).onclick = () => say(ln.en, { who: ln.who });
      body.append(el);
      body.scrollTop = body.scrollHeight;
      return el;
    };
    const typing = () => { const el = document.createElement('div'); el.className = 'en-msg typing'; el.innerHTML = '<i></i><i></i><i></i>'; body.append(el); body.scrollTop = body.scrollHeight; return el; };
    const step = () => {
      if (!host.isConnected) return;
      if (i >= d.lines.length) { optsEl.innerHTML = ''; setTimeout(() => ctx.done(misses === 0, misses ? `Ошибок в переписке: ${misses}. Верные реплики остались в чате.` : 'Вы ответили без ошибок.'), 300); return; }
      const ln = d.lines[i];
      if (ln.who !== me) {
        const t = typing();
        setTimeout(() => { t.remove(); bubble(ln, false); say(ln.en, { who: ln.who }); i++; setTimeout(step, reduceMotion() ? 200 : 650); }, reduceMotion() ? 150 : 700);
        return;
      }
      if (!ln.alt) { bubble(ln, true); i++; setTimeout(step, 400); return; }
      const opts = shuffle([{ t: ln.en, ok: true }, ...ln.alt.map((t) => ({ t, ok: false }))]);
      optsEl.innerHTML = `<p class="en-chat-k">Ваш ответ:</p>${opts.map((o, k) => `<button class="cz-opt en-chat-opt" data-o="${k}">${esc(o.t)}</button>`).join('')}`;
      $$('[data-o]', optsEl).forEach((b) => (b.onclick = () => {
        const o = opts[b.dataset.o];
        $$('[data-o]', optsEl).forEach((x) => (x.disabled = true));
        if (o.ok) {
          sfx('tap'); haptic('tap');
          optsEl.innerHTML = '';
          bubble(ln, true);
          say(ln.en, { who: ln.who });
          i++;
          setTimeout(step, 700);
        } else {
          misses++; sfx('bad'); haptic('bad');
          b.classList.add('bad');
          const el = bubble({ ...ln, en: o.t }, true, true);
          setTimeout(() => { el.remove(); bubble(ln, true); say(ln.en, { who: ln.who }); optsEl.innerHTML = `<p class="en-chat-fixnote">${ic('bulb')} Правильно: «${esc(ln.en)}»</p>`; i++; setTimeout(step, 1300); }, 900);
        }
      }));
    };
    step();
    return { check: () => ({ ok: misses === 0, right: '' }) };
  },
  /** Правила урока коротко, перед практикой грамматики. */
  rules(host, ctx, e) {
    host.innerHTML = `<p class="cz-label">Грамматика · ${esc(e.u.ru)}</p>
      <div class="cz-tips">${e.u.theory.map((c) => `<div class="cz-tip"><b>${esc(c.t)}</b><br>${esc(c.text)}</div>`).join('')}</div>`;
    return silent(ctx, 'Начать');
  },
  reading(host, ctx, e) {
    const r = e.r;
    host.innerHTML = `<p class="cz-label">Чтение и аудирование</p>
      <div class="en-read"><h2>${esc(r.title)}</h2>
        <div class="cz-row"><button class="cz-btn ghost small" data-say>${ic('play')} Слушать</button><button class="cz-btn ghost small" data-slow>${ic('slow')} Медленно</button>${r.ru ? `<button class="cz-btn ghost small" data-tr>${ic('eye')} Перевод</button>` : ''}</div>
        <p class="en-read-t">${esc(r.text)}</p><p class="en-read-ru" hidden>${esc(r.ru)}</p></div>
      <p class="eg-hint">${hasClip(r.text) ? 'Сначала послушайте, потом прочитайте.' : 'Прочитайте текст.'} Дальше будут вопросы.</p>`;
    wireSay(host, r.text, null, false);
    const tr = $('[data-tr]', host);
    if (tr) tr.onclick = (ev) => { const t = $('.en-read-ru', host); t.hidden = !t.hidden; ev.currentTarget.classList.toggle('on', !t.hidden); };
    return silent(ctx, 'К вопросам');
  },
  /** Письмо: пишем сами, сверяемся по пунктам и с образцом. Черновик остаётся на этом устройстве. */
  write(host, ctx, e) {
    const w = e.u.write, key = `flashy-en-write-${e.u.key}`;
    host.innerHTML = `<p class="cz-label">Письмо</p>
      <div class="en-read en-write"><h2>${esc(w.task)}</h2>
        <ul class="en-write-list">${w.check.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <textarea class="eg-input en-input en-area en-write-in" data-in rows="8" maxlength="4000" autocomplete="off" spellcheck="true" lang="en" placeholder="Пишите по-английски" aria-label="Ваш текст"></textarea>
      <p class="eg-hint" data-n></p>
      <button class="cz-btn ghost small" data-model aria-expanded="false">${ic('eye')} Показать образец</button>
      <div class="en-read en-write-model" hidden><p class="en-read-t" lang="en">${w.model.split(' / ').map(esc).join('<br>')}</p></div>`;
    const ta = $('[data-in]', host), box = $('.en-write-model', host), btn = $('[data-model]', host);
    try { ta.value = localStorage.getItem(key) || ''; } catch { /* приватный режим */ }
    const count = () => { const n = wordsOf(ta.value).length; $('[data-n]', host).textContent = n ? `Написано: ${plural(n, 'слово', 'слова', 'слов')}` : 'Напишите сами, потом сравните с образцом.'; };
    ta.oninput = () => { count(); try { localStorage.setItem(key, ta.value); } catch { /* ignore */ } };
    btn.onclick = () => { box.hidden = !box.hidden; btn.setAttribute('aria-expanded', String(!box.hidden)); btn.innerHTML = `${ic('eye')} ${box.hidden ? 'Показать' : 'Скрыть'} образец`; };
    count();
    return silent(ctx, 'Готово');
  },
  /** Запись из учебника целиком: плеер и расшифровка, строка подсвечивается, по строке можно перемотать. */
  bookTrack(host, ctx, e) {
    const t = e.t;
    host.innerHTML = `<p class="cz-label">Аудио из учебника</p>
      <div class="en-read en-book"><h2>${esc(t.title)}</h2>
        <audio controls preload="metadata" src="/course/en-audio/${esc(t.clip)}.mp3"></audio>
        ${t.lines.length ? `<div class="cz-row"><button class="cz-btn ghost small" data-tr>${ic('eye')} Текст записи</button></div>
        <div class="en-book-lines" hidden>${t.lines.map((ln, i) => `<button type="button" class="en-book-ln" data-i="${i}">${esc(ln.en)}</button>`).join('')}</div>` : ''}</div>
      <p class="eg-hint">${t.lines.length ? 'В записи оставлены только размеченные фразы. Откройте текст и нажмите на строку, чтобы услышать её ещё раз.' : 'Короткая запись упражнения из учебника English File Beginner.'}</p>`;
    stopSay();
    const au = $('audio', host);
    const lns = $$('.en-book-ln', host);
    au.ontimeupdate = () => { const tm = au.currentTime; lns.forEach((b, i) => b.classList.toggle('on', tm >= t.lines[i].s && tm < t.lines[i].e)); };
    lns.forEach((b) => (b.onclick = () => { au.currentTime = t.lines[b.dataset.i].s; au.play(); }));
    $('[data-tr]', host)?.addEventListener('click', (ev) => { const box = $('.en-book-lines', host); box.hidden = !box.hidden; ev.currentTarget.classList.toggle('on', !box.hidden); });
    ctx.ready(true, 'Дальше');
    return { check: () => { au.pause(); return { ok: true, silent: true }; } };
  },
  pairsDemo(host, ctx, e) {
    host.innerHTML = `<p class="cz-label">Похожие слова</p><p class="muted center-text">Нажимайте и слушайте разницу. Потом будем угадывать на слух.</p>
      <div class="en-pairs">${e.pairs.slice(0, 8).map((p, i) => `<div class="en-pair"><button class="cz-opt" data-pw="${i}a"><b>${esc(p.a)}</b><small>${esc(p.ra)}</small></button><button class="cz-opt" data-pw="${i}b"><b>${esc(p.b)}</b><small>${esc(p.rb)}</small></button></div>`).join('')}</div>`;
    $$('[data-pw]', host).forEach((b) => (b.onclick = () => { const p = e.pairs[parseInt(b.dataset.pw, 10)]; say(b.dataset.pw.endsWith('a') ? p.a : p.b); b.classList.add('heard'); }));
    return silent(ctx, 'Дальше');
  },
  pair(host, ctx, e) {
    const w = e.which === 'a' ? e.pr.a : e.pr.b;
    return choice(host, ctx, { ...e, label: 'Какое слово прозвучало?', listen: w, cls: 'cards',
      opts: [opt(`<b class="en-w">${esc(e.pr.a)}</b><small>${esc(e.pr.ra)}</small>`, e.which === 'a'), opt(`<b class="en-w">${esc(e.pr.b)}</b><small>${esc(e.pr.rb)}</small>`, e.which === 'b')],
      right: `<b>${esc(w)}</b> — ${esc(e.which === 'a' ? e.pr.ra : e.pr.rb)}` });
  },
  speak(host, ctx, e) { return speakRender(host, ctx, e); },
};

/** Поле ввода с проверкой. Принимает неаккуратный ввод: регистр, пунктуация, мелкая опечатка. */
function typed(host, ctx, answer, rightHtml, sayText, who) {
  const inp = $('[data-in]', host);
  inp.oninput = () => ctx.ready(inp.value.trim().length > 0);
  inp.onkeydown = (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && inp.value.trim()) { ev.preventDefault(); ev.stopPropagation(); ctx.submit(); } };
  wireSay(host, sayText, who, true);
  setTimeout(() => inp.focus({ preventScroll: true }), 80);
  ctx.keys = null;
  return {
    check() {
      inp.disabled = true;
      const v = inp.value;
      const exact = norm(v).replace(/'/g, '') === norm(answer).replace(/'/g, '');
      const r = exact ? { correct: true, almost: false } : checkAnswer(v, answer);
      inp.classList.add(r.correct ? 'ok' : 'bad');
      return { ok: r.correct, right: (r.almost && !exact ? 'Засчитано, но проверьте написание. ' : '') + rightHtml };
    },
  };
}

/** Говорение: распознавание речи браузера, сравнение по словам. */
function speakRender(host, ctx, e) {
  const target = wordsOf(e.s.en).map((x) => x.toLowerCase().replace(/[’']/g, "'"));
  host.innerHTML = `<p class="cz-label">Скажите вслух</p>
    <div class="cz-speak-card">${mascot('bird', 'idle', 'sm')}<div class="cz-bubble-say cz-speak-say"><div class="en-sent">${esc(e.s.en)}</div>
      <div class="cz-speak-ru">${esc(e.s.ru)}</div></div>${speakerBtn()}</div>
    <div class="cz-mic-wrap"><button class="cz-mic" data-mic aria-label="Нажмите и говорите">${ic('mic')}<span class="cz-mic-ring"></span></button>
      <p class="cz-mic-hint" data-hint>Нажмите и скажите фразу</p><div class="cz-heard" data-heard></div></div>
    <div class="cz-row"><button class="cz-btn ghost small" data-skip>${ic('mute')} Не могу говорить сейчас</button></div>`;
  wireSay(host, e.s.en, e.s.who, true);
  const mic = $('[data-mic]', host), hint = $('[data-hint]', host), heard = $('[data-heard]', host);
  let rec = null, tries = 0, finished = false;
  ctx.ready(false, 'Скажите фразу');
  ctx.keys = null;
  $('[data-skip]', host).onclick = () => {
    const p = load(); p.settings.noSpeakUntil = Date.now() + 60 * 60 * 1000; save(p);
    toast('Задания на говорение выключены на час');
    ctx.skip();
  };
  ctx.cleanup = () => { try { rec && rec.abort(); } catch { /* ignore */ } };
  const score = (text) => {
    const got = wordsOf(text).map((x) => x.toLowerCase().replace(/[’']/g, "'"));
    const a = target, b = got;
    const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const hit = new Array(a.length).fill(false);
    for (let i = 0, j = 0; i < a.length && j < b.length;) { if (a[i] === b[j]) { hit[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
    return { s: L[0][0] / a.length, hit };
  };
  const marked = (hit) => wordsOf(e.s.en).map((w, i) => `<span class="${hit[i] ? 'hit' : 'miss'}">${esc(w)}</span>`).join(' ');
  mic.onclick = () => {
    if (finished) return;
    if (mic.classList.contains('on')) { try { rec.stop(); } catch { /* ignore */ } return; }
    stopSay();
    rec = new SpeechRec();
    rec.lang = 'en-GB'; rec.interimResults = true; rec.maxAlternatives = 5;
    let alts = [];
    rec.onresult = (ev) => { const r = ev.results[ev.results.length - 1]; alts = [...r].map((x) => x.transcript); heard.innerHTML = `<span class="cz-heard-k">Слышу:</span> ${esc(alts[0] || '')}`; };
    rec.onerror = (ev) => { mic.classList.remove('on'); hint.textContent = ev.error === 'not-allowed' ? 'Разрешите доступ к микрофону в настройках браузера' : ev.error === 'no-speech' ? 'Не расслышал. Говорите чуть громче' : 'Попробуйте ещё раз'; };
    rec.onend = () => {
      micSession(false); mic.classList.remove('on');
      if (!alts.length) return;
      let best = { s: -1, hit: [], text: '' };
      for (const t of alts) { const r = score(t); if (r.s > best.s) best = { ...r, text: t }; }
      tries++;
      const ok = best.s >= (target.length <= 2 ? 0.99 : 0.75);
      if (ok || tries >= 3) { finished = true; ctx.done(ok, `<span class="en-heard">${marked(best.hit)}</span>${ok ? '' : '<br><span class="muted">Послушайте образец и попробуйте в следующий раз.</span>'}`); }
      else { hint.textContent = `Почти! Совпало ${Math.round(best.s * 100)}%. Ещё раз`; heard.innerHTML = `<div class="en-heard">${marked(best.hit)}</div>`; }
    };
    micSession(true);
    try { rec.start(); mic.classList.add('on'); hint.textContent = 'Слушаю… Говорите'; heard.innerHTML = ''; } catch { hint.textContent = 'Не удалось включить микрофон'; }
  };
  return { check: () => ({ ok: true, silent: true }) };
}

/* ================================================================ блиц */
/** 60 секунд: форма глагола верна или нет. Ответ мгновенный, ошибка отнимает 3 секунды. */
function playBlitz(app, C, { node, home }) {
  const verbs = C.verbs;
  const forms = (v) => [v.past, v.pp];
  const make = () => {
    const v = pick(verbs);
    const ask = Math.random() < 0.5 ? 'past' : 'pp';
    const real = ask === 'past' ? v.past : v.pp;
    let shown = real, ok = true;
    if (Math.random() < 0.5) {
      ok = false;
      const fakes = [v.base + (v.base.endsWith('e') ? 'd' : 'ed'), ...forms(pick(verbs.filter((x) => x !== v))), ask === 'past' ? v.pp : v.past].filter((x) => x !== real);
      shown = pick(fakes);
    }
    return { v, ask, shown, ok };
  };
  document.body.classList.add('cz-playing');
  app.innerHTML = `<div class="cz-play en-blitz">
    <div class="cz-top"><button class="cz-x" data-quit aria-label="Выйти">${ic('close')}</button><div class="cz-bar en-blitz-bar"><span></span></div><span class="cz-combo" data-score></span></div>
    <div class="en-blitz-in" data-stage>
      <div class="en-blitz-intro">${mascot('beaver', 'cheer', 'xl')}<h1>Блиц</h1><p class="muted">60 секунд. Верна ли форма неправильного глагола? Ошибка отнимает 3 секунды. Клавиши ← и →.</p>
      <button class="cz-btn" data-start>Поехали</button></div></div></div>`;
  loadSfx();
  const stage = $('[data-stage]', app), barEl = $('.en-blitz-bar span', app), scoreEl = $('[data-score]', app);
  let cur = null, left = 60000, last = 0, score = 0, wrong = 0, streak = 0, best = 0, raf = 0, over = false;
  const draw = () => {
    cur = make();
    stage.innerHTML = `<div class="en-blitz-card" data-card><small>${cur.ask === 'past' ? 'Прошедшее (2-я форма)' : 'Причастие (3-я форма)'}</small>
      <b>${esc(cur.v.base)}</b><span class="en-blitz-ru">${esc(cur.v.ru)}</span><div class="en-blitz-f">${esc(cur.shown)}</div></div>
      <div class="en-blitz-btns"><button class="cz-btn bad" data-a="0">${ic('close')} Неверно</button><button class="cz-btn" data-a="1">${ic('check')} Верно</button></div>`;
    $$('[data-a]', stage).forEach((b) => (b.onclick = () => answer(b.dataset.a === '1')));
  };
  const answer = (yes) => {
    if (over) return;
    const ok = yes === cur.ok;
    const card = $('[data-card]', stage);
    if (ok) { score++; streak++; best = Math.max(best, streak); sfx(streak && streak % 5 === 0 ? 'combo' : 'ok'); haptic('ok'); }
    else { wrong++; streak = 0; left -= 3000; sfx('bad'); haptic('bad'); }
    card.classList.add(ok ? 'ok' : 'bad');
    scoreEl.innerHTML = `${ic('bolt')}<b>${score}</b>`;
    if (!ok) { stage.insertAdjacentHTML('beforeend', `<p class="en-blitz-note">${esc(cur.v.base)} → ${esc(cur.v.past)} → ${esc(cur.v.pp)}</p>`); }
    setTimeout(() => { if (!over) draw(); }, ok ? 160 : 900);
  };
  const tick = (t) => {
    if (!app.isConnected || over) return;
    if (last) left -= t - last;
    last = t;
    barEl.style.width = `${Math.max(0, left / 600)}%`;
    if (left <= 0) return finish();
    raf = requestAnimationFrame(tick);
  };
  const onKey = (ev) => { if (!cur || over) return; if (ev.key === 'ArrowRight') answer(true); else if (ev.key === 'ArrowLeft') answer(false); };
  document.addEventListener('keydown', onKey);
  $('[data-start]', app).onclick = () => { draw(); raf = requestAnimationFrame(tick); };
  $('[data-quit]', app).onclick = () => { over = true; go(home); };
  function finish() {
    over = true;
    cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('cz-playing');
    const p = load();
    const record = score > (p.blitz || 0);
    p.blitz = Math.max(p.blitz || 0, score);
    const passed = !node || score >= 10;
    const xp = Math.min(20, 5 + Math.floor(score / 3));
    const aw = award(p, xp);
    if (node && passed) p.done[node.id] = (p.done[node.id] || 0) + 1;
    save(p); push(p, score + wrong);
    app.innerHTML = `<div class="cz-end"><div class="cz-end-hero">${mascot('beaver', passed ? 'star' : 'think', 'xl')}</div>
      <h1>${record ? 'Новый рекорд!' : passed ? 'Блиц пройден!' : 'Нужно ещё немного'}</h1>
      <p class="muted">${node && !passed ? 'Для зачёта нужно 10 верных ответов. Попробуйте ещё раз.' : `Ваш рекорд: ${p.blitz}`}</p>
      <div class="cz-stats"><div class="cz-stat xp in"><b>Опыт</b><span>${ic('bolt')}<i>${xp}</i></span></div>
        <div class="cz-stat acc in"><b>Верно</b><span>${ic('target')}<i>${score}</i></span></div>
        <div class="cz-stat time in"><b>Серия</b><span>${ic('flame')}<i>${best}</i></span></div></div>
      <div class="cz-end-btns"><button class="cz-btn ghost" data-again>${ic('replay')} Ещё раз</button><button class="cz-btn" data-go>Продолжить</button></div></div>`;
    if (passed) { sfx('win'); haptic('win'); confetti(); }
    $('[data-again]', app).onclick = () => playBlitz(app, C, { node, home });
    $('[data-go]', app).onclick = () => (aw.firstToday ? showScreens(app, p, aw, home) : go(home));
  }
  return () => { over = true; cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); document.body.classList.remove('cz-playing'); stopSay(); };
}

/* ================================================================ плеер урока */
function playSession(app, C, { node, exercises, practice, title }) {
  const home = practice ? '#/en/gym' : `#/en?at=${node.id}`;
  let p = load();
  const exam = node && node.kind === 'exam';
  const queue = exercises.filter(Boolean);
  let total = queue.length, doneCount = 0, combo = 0, maxCombo = 0, right = 0, wrongN = 0, answers = 0;
  const started = Date.now();
  const retried = new Map();
  const seen = new Set();
  let cur = null, ctx = null, phase = 'answer', pendingCel = 0;
  loadSfx();
  document.body.classList.add('cz-playing');
  app.innerHTML = `<div class="cz-play en-play">
    <div class="cz-top"><button class="cz-x" data-quit title="Выйти" aria-label="Выйти">${ic('close')}</button>
      <div class="cz-bar" role="progressbar" aria-label="Прогресс урока"><span></span></div>
      <span class="cz-combo" data-combo aria-live="polite"></span></div>
    <div class="cz-ex" data-ex></div>
    <div class="cz-foot" data-foot><div class="cz-foot-in"><div class="cz-fb" data-fb aria-live="polite"></div>
      <button class="cz-check" data-check disabled>Проверить</button></div></div></div>`;
  const exHost = $('[data-ex]', app), foot = $('[data-foot]', app), fb = $('[data-fb]', app), btn = $('[data-check]', app);
  $('[data-quit]', app).onclick = () => {
    if (doneCount > 1 && !window.confirm('Выйти из урока? Прогресс этого урока не сохранится.')) return;
    go(home);
  };
  const bar = () => {
    if (!$('.cz-bar span', app)) return;
    fillBar($('.cz-bar', app), (doneCount / total) * 100, combo);
    const cb = $('[data-combo]', app);
    const html = combo >= 2 ? `${ic('flame')}<b>${combo}</b>` : '';
    if (cb.innerHTML !== html) { cb.innerHTML = html; cb.classList.remove('pop'); void cb.offsetWidth; if (html) cb.classList.add('pop'); }
    cb.classList.toggle('hot', combo >= 5);
  };
  function next() {
    if (ctx && ctx.cleanup) try { ctx.cleanup(); } catch { /* ignore */ }
    stopSay();
    if (!queue.length) return finish();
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
      done(ok, rightHtml) { result(ok, rightHtml || ''); },
      submit() { if (!btn.disabled) btn.click(); },
      skip() { phase = 'result'; doneCount++; total = Math.max(total, doneCount); bar(); next(); },
    };
    bar();
    exHost.classList.remove('in'); void exHost.offsetWidth; exHost.classList.add('in');
    window.scrollTo(0, 0);
    ctx.handle = RENDER[cur.type](exHost, ctx, cur);
  }
  function check() {
    if (!ctx.handle) return;
    const res = ctx.handle.check();
    result(res.ok, res.right, res.silent);
  }
  function result(ok, rightHtml, silentRes) {
    if (phase !== 'answer') return;
    phase = 'result';
    doneCount++;
    if (silentRes) { bar(); return next(); }
    answers++;
    const ws = cur.w ? [cur.w] : cur.ws || [];
    for (const w of ws) if (!seen.has(w.id)) { seen.add(w.id); srsAnswer(p, w, ok); }
    if (ok) { right++; combo++; maxCombo = Math.max(maxCombo, combo); } else { wrongN++; combo = 0; }
    if (!ok && !exam && !['chat', 'speak'].includes(cur.type)) {
      const k = JSON.stringify([cur.type, cur.w?.id, cur.f?.q || cur.f?.s, cur.s?.en, cur.label]);
      const tries = retried.get(k) || 0;
      if (tries < 2) { retried.set(k, tries + 1); queue.push(regenerate(cur)); total++; }
    }
    save(p);
    const milestone = ok && combo > 0 && combo % 5 === 0;
    if (milestone) {
      pendingCel = combo;
      sfx('combo');
      const target = $('.cz-opt.ok', exHost) || $('.cz-opt.sel', exHost) || exHost;
      requestAnimationFrame(() => comboStrike({ target, button: btn, shakeEl: exHost, n: combo }));
    } else { sfx(ok ? 'ok' : 'bad'); haptic(ok ? 'ok' : 'bad'); }
    bar();
    foot.className = `cz-foot show ${ok ? 'ok' : 'bad'}`;
    const praise = combo >= 5 ? `${combo} подряд!` : pick(PRAISE);
    const why = !ok && cur.why ? `<br><span class="muted">${esc(cur.why)}</span>` : '';
    fb.innerHTML = `${mascot(pick(['bird', 'beaver']), ok ? 'happy' : 'sad', 'fb')}<div class="cz-fb-body">${ok
      ? `<div class="cz-fb-title">${praise}</div>${rightHtml ? `<div class="cz-fb-text">${rightHtml}</div>` : ''}`
      : `<div class="cz-fb-title">${cur.type === 'match' || cur.type === 'chat' ? 'Почти получилось' : cur.type === 'fix' ? 'Ошибка была здесь' : 'Правильный ответ'}</div><div class="cz-fb-text">${rightHtml || ''}${why}</div>`}</div>`;
    btn.textContent = ok ? 'Дальше' : 'Понятно';
    btn.disabled = false;
    btn.focus({ preventScroll: true });
  }
  function regenerate(e) {
    if (e.type === 'build') return { ...e, bank: shuffle(e.bank) };
    if (e.opts) return { ...e, opts: shuffle(e.opts) };
    return { ...e };
  }
  async function finish() {
    document.body.classList.remove('cz-playing');
    document.removeEventListener('keydown', onKey);
    p = load();
    const graded = right + wrongN;
    const acc = graded ? Math.round((right / graded) * 100) : 100;
    const passed = !exam || acc >= PASS * 100;
    let xp = practice ? 5 : exam ? 30 : 10;
    if (!wrongN && graded) xp += 5;
    xp += Math.floor(maxCombo / 5) * 2;
    if (!passed) xp = 5;
    const aw = award(p, xp);
    if (!practice) {
      if (passed) p.done[node.id] = (p.done[node.id] || 0) + 1;
      if (exam) p.best[node.id] = Math.max(p.best[node.id] || 0, acc);
      if (passed && node.kind === 'words') srsSeed(p, node.words);
      if (passed && node.kind === 'review') srsSeed(p, seenWords(node.u, p));
    }
    save(p);
    push(p, answers);
    const secs = Math.round((Date.now() - started) / 1000);
    const nx = !practice && nextNode(COURSE, p);
    const back = practice ? '#/en/gym' : '#/en' + (nx ? `?at=${nx.id}` : '');
    const perfect = !wrongN && graded >= 3;
    const head = practice ? (title || 'Тренировка окончена!') : exam ? (passed ? 'Тест сдан!' : 'Нужно ещё немного') : node.kind === 'theory' ? 'Теория пройдена!' : 'Урок пройден!';
    const sub = exam ? `${right} из ${graded} верно. ${passed ? 'Уровень пройден.' : 'Для зачёта нужно 60% верных ответов. Повторите юниты и попробуйте снова.'}` : 'Немного каждый день, и английский заговорит.';
    const who = node && node.kind === 'chat' ? 'bird' : pick(['bird', 'beaver']);
    app.innerHTML = `<div class="cz-end intro">
      <div class="cz-end-hero">${mascot(who, passed ? 'star' : 'think', 'xl')}</div>
      <h1>${perfect ? 'Идеально!' : head}</h1>
      <p class="${perfect ? 'cz-perfect' : 'muted'}">${perfect && !exam ? `${ic('star')} Без единой ошибки` : esc(sub)}</p>
      <div class="cz-stats">
        <div class="cz-stat xp"><b>Опыт</b><span>${ic('bolt')}<i data-count="${xp}">0</i></span></div>
        <div class="cz-stat acc"><b>${acc >= 90 ? 'Отлично' : acc >= 70 ? 'Хорошо' : 'Точность'}</b><span>${ic('target')}<i data-count="${acc}" data-suffix="%">0</i></span></div>
        <div class="cz-stat time"><b>${secs < 120 ? 'Быстро' : 'Время'}</b><span>${ic('clock')}<i>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</i></span></div>
      </div>
      ${maxCombo >= 5 ? `<p class="muted">Лучшая серия ответов: ${maxCombo} подряд</p>` : ''}
      <div class="cz-end-btns">${!passed ? `<a class="cz-btn ghost" href="#/en/play/${node.id}">${ic('replay')} Пересдать</a>` : ''}<button class="cz-btn" data-go>Продолжить</button></div></div>`;
    const endEl = $('.cz-end', app);
    if (passed) await lessonIntro({ who, title: perfect ? 'Идеально!' : head, perfect, target: $('.cz-end-hero .bao', app) });
    if (!endEl.isConnected) return;
    endEl.classList.remove('intro');
    endEl.classList.add('reveal');
    if (passed) { const hero = $('.cz-end-hero', app).getBoundingClientRect(); confetti(hero.left + hero.width / 2, hero.top + hero.height / 2); }
    $$('.cz-stat', app).forEach((st, i) => setTimeout(() => { st.classList.add('in'); sfx('tap'); haptic('tap'); countUp(st); }, 260 + i * 240));
    if (passed) setTimeout(() => { sfx('win'); haptic('win'); }, 260 + 3 * 240);
    $('[data-go]', app).focus({ preventScroll: true });
    $('[data-go]', app).onclick = () => showScreens(app, p, aw, back);
  }
  btn.onclick = () => {
    if (phase === 'answer') return check();
    if (pendingCel) { pendingCel = 0; phase = 'cel'; return flyBy({ who: pick(['bird', 'beaver', 'dragon']), bonus: 2, host: exHost }).then(next); }
    if (phase === 'result') next();
  };
  const onKey = (ev) => {
    if (ev.target.closest && ev.target.closest('input, textarea')) return;
    if (ev.key === 'Enter') { ev.preventDefault(); if (!btn.disabled) btn.click(); }
    else if (phase === 'answer' && /^[1-9]$/.test(ev.key) && ctx.keys) ctx.keys(Number(ev.key) - 1);
  };
  document.addEventListener('keydown', onKey);
  next();
  return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('cz-playing'); stopSay(); if (ctx && ctx.cleanup) try { ctx.cleanup(); } catch { /* ignore */ } };
}

/** Экраны после урока: серия дней и цель дня. */
function showScreens(app, p, aw, back) {
  const screens = [];
  if (aw.firstToday) screens.push(() => streakScreen(p, aw.freezeEarned));
  if (aw.goalHit) screens.push(() => goalScreen(p));
  const step = () => {
    const s = screens.shift();
    if (!s) return go(back);
    app.innerHTML = s();
    $('[data-go]', app).onclick = step;
    $('[data-go]', app).focus({ preventScroll: true });
  };
  step();
}
function countUp(root) {
  $$('[data-count]', root).forEach((el) => {
    const to = Number(el.dataset.count), suf = el.dataset.suffix || '';
    if (reduceMotion()) { el.textContent = to + suf; return; }
    const t0 = performance.now(), dur = 700;
    const stepF = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))) + suf; if (k < 1) requestAnimationFrame(stepF); };
    requestAnimationFrame(stepF);
  });
}
function weekHtml(p) {
  const d = new Date(), names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], out = [];
  for (let k = 6; k >= 0; k--) {
    const x = new Date(d); x.setDate(d.getDate() - k);
    const t = today(x), on = p.days[t], fr = !on && p.frozen[t];
    out.push(`<span class="${on ? 'on' : fr ? 'frozen' : ''}${t === today() ? ' today' : ''}"><b>${names[x.getDay()]}</b><i>${on ? ic('flame') : fr ? ic('ice') : ''}</i></span>`);
  }
  return out.join('');
}
function streakScreen(p, freezeEarned) {
  sfx('streak'); haptic('streak');
  return `<div class="cz-end">
    <div class="cz-streak-big">${ic('flame')}<span>${p.streak.count}</span></div>
    <h1>${plural(p.streak.count, 'день', 'дня', 'дней')} подряд!</h1>
    <div class="cz-week">${weekHtml(p)}</div>
    ${freezeEarned ? `<div class="cz-freeze-got">${ic('ice')}<div><b>Новая заморозка</b><span>Неделя без пропусков. Если пропустите день, серия не сгорит.</span></div></div>` : ''}
    <div class="cz-say-row">${mascot('bird', 'happy', 'md')}<p class="cz-bubble-say">See you tomorrow! Пять минут каждый день работают лучше, чем час раз в неделю.</p></div>
    <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
}
function goalScreen(p) {
  setTimeout(() => { sfx('combo'); haptic('combo'); confetti(); }, 300);
  return `<div class="cz-end goal"><div class="cz-end-hero">${mascot('dragon', 'cheer', 'xl')}</div>
    <h1>Цель дня выполнена!</h1><p class="muted">${goalOf(p)} XP за сегодня. Завтра продолжим.</p>
    <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
}

/* ================================================================ страницы */
const skeleton = () => `<div class="cz-page has-rail" aria-busy="true"><div class="cz-rail"><div class="cz-skel hello"></div></div><div class="cz-col"><div class="cz-skel bar"></div>
  <div class="cz-skel unit"></div>${'<div class="cz-skel node"></div>'.repeat(4)}</div></div>`;
const LEVEL_COLOR = { s: 'c5', a1: 'c0', a2: 'c2', b1: 'c4', b2: 'c1', c1: 'c3' };
const unitColor = (L, u) => (L.key === 's' ? 'c5' : `c${(['a1', 'a2', 'b1', 'b2', 'c1'].indexOf(L.key) * 2 + (u.n - 1) % 2) % 5}`);
const dueCard = (n) => `<a class="cz-due" href="#/en/train/due"><span class="cz-due-ic">${ic('repeat')}</span>
  <span class="cz-due-t"><b>Пора повторить</b><small>${plural(n, 'слово ждёт', 'слова ждут', 'слов ждут')} повторения</small></span><span class="cz-due-go">Повторить</span><span class="cz-due-arr">${ic('next')}</span></a>`;

function openSettings(p, redraw) {
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop';
  bg.innerHTML = `<div class="modal cz-modal"><h2>Настройки</h2>
    <label class="cz-switch"><input type="checkbox" data-s="sound" ${p.settings.sound ? 'checked' : ''}><span></span>Звуки ответов и награды</label>
    <label class="cz-switch"><input type="checkbox" data-s="haptics" ${p.settings.haptics !== false ? 'checked' : ''}><span></span>Вибрация</label>
    <label class="cz-switch"><input type="checkbox" data-s="speak" ${p.settings.speak !== false ? 'checked' : ''}><span></span>Задания на говорение</label>
    <hr><h3 class="cz-set-h">Цель дня</h3>
    <div class="cz-seg" role="radiogroup" aria-label="Цель дня">${GOALS.map(([xp, name]) => `<button role="radio" aria-checked="${xp === goalOf(p)}" class="${xp === goalOf(p) ? 'on' : ''}" data-goal="${xp}"><b>${xp}</b><span>${name}</span></button>`).join('')}</div>
    <p class="cz-set-note">Прогресс хранится в этом браузере и, если вы вошли, в аккаунте. Озвучка идёт голосом вашего устройства: в настройках системы можно скачать британский голос получше.</p>
    <hr>${commonSettingsHtml()}
    <hr><button class="btn danger-ghost" data-reset>Сбросить прогресс курса</button>
    <div class="row end"><button class="cz-btn small" data-close>Готово</button></div></div>`;
  document.body.append(bg);
  bindCommonSettings(bg, () => bg.remove());
  $$('[data-s]', bg).forEach((c) => (c.onchange = () => { p.settings[c.dataset.s] = c.checked; fxPrefs.sound = p.settings.sound !== false; fxPrefs.haptics = p.settings.haptics !== false; save(p); push(p); }));
  $$('[data-goal]', bg).forEach((b) => (b.onclick = () => {
    p.settings.goal = Number(b.dataset.goal); save(p); push(p);
    $$('[data-goal]', bg).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    sfx('tap'); haptic('tap');
  }));
  const close = () => { bg.remove(); redraw(); };
  $('[data-close]', bg).onclick = close;
  bg.onclick = (ev) => { if (ev.target === bg) close(); };
  $('[data-reset]', bg).onclick = () => {
    if (!window.confirm('Сбросить весь прогресс курса английского? Это нельзя отменить.')) return;
    Object.assign(p, { ...blank(), settings: p.settings });
    save(p); push(p); close();
  };
}

const qv = (route, n) => { const q = route && route.query; return q ? (typeof q.get === 'function' ? q.get(n) : q[n]) || '' : ''; };
const NODE_WHAT = {
  theory: 'Короткие карточки с правилами и примерами, вопрос на понимание после каждой',
  sounds: 'Похожие английские слова на слух: ship или sheep, think или sink',
  chat: 'Сначала слушаете диалог, потом переписываетесь сами: выбирайте свою реплику',
  grammar: 'Вставить слово, найти ошибку, собрать фразу',
  read: 'Короткий текст: послушать, прочитать, ответить, записать фразу на слух',
  listen: 'Настоящие записи из учебника: послушать целиком, потом собрать и записать фразы на слух',
  write: 'Напишите свой текст и сверьте его с образцом',
  review: 'Слова и фразы юнита вперемешку, слабые первыми',
  blitz: '60 секунд на неправильные глаголы: верна ли форма. Зачёт от 10 ответов',
  exam: 'Задания по всем юнитам уровня без подсказок. Зачёт от 60%',
};

export async function renderPath(app, route) {
  if (!COURSE) app.innerHTML = skeleton();
  const C = await loadCourse();
  let p = load();
  // Первый вход: сначала спрашиваем уровень, чтобы человека с B2 не учили алфавиту.
  if (!Object.keys(p.done).length && !p.from && !levelChosen()) {
    if (state.user) p = await pull(p);
    if (!Object.keys(p.done).length && !p.from) return go('#/level/en');
  }
  // «Старт» (звуки) живёт в начале A1, отдельного экрана у него нет.
  const levelOf = (n) => (n.level === 's' ? 'a1' : n.level);
  const view = pathView('en', C.nodes, levelOf);
  if (C.byId.has(qv(route, 'at'))) view.set(levelOf(C.byId.get(qv(route, 'at'))));
  let aimed = ''; // к какому шагу уже прокрутили: ответ сервера перерисует путь, но с места не сдвинет
  const draw = () => {
    const whole = nextNode(C, p), vk = view.now(p, whole);
    const VL = C.levels.find((L) => L.key === vk), lvNodes = view.list(vk), nextL = C.levels[C.levels.indexOf(VL) + 1];
    const current = view.next(vk, p, whole);
    const lvDone = lvNodes.filter((n) => p.done[n.id]).length;
    const lastIdx = Math.max(startIdx(C, p) - 1, ...C.nodes.filter((n) => p.done[n.id]).map((n) => n.index));
    const due = srsDue(C, p).length;
    const todayXp = p.days[today()] || 0;
    const doneCount = C.nodes.filter((n) => p.done[n.id]).length;
    const fromL = p.from && p.from !== 's' ? C.levels.find((L) => L.key === p.from) : null;
    const hello = !doneCount && fromL ? `Hi! Начинаем с уровня ${fromL.code}. Другой уровень можно выбрать по нажатию на плашку юнита.`
      : !doneCount ? 'Hi! Начнём со звуков, а потом шаг за шагом дойдём до свободных разговоров уровня C1.'
      : !current && whole ? `Уровень ${VL.code} пройден! Можно повторить его или идти дальше.`
      : !current ? 'Курс пройден! Well done! Повторяйте слова и проходите тесты уровней ещё раз.'
        : todayXp >= goalOf(p) ? 'Цель дня выполнена! Можно ещё немного.' : `Дальше: ${current.title}${current.u ? ` · ${current.u.ru}` : ''}. Let's go?`;
    let html = `<div class="cz-page en-page has-rail">
      <div class="cz-rail"><div class="cz-hello">${mascot('bird', todayXp >= goalOf(p) ? 'happy' : 'idle', 'md')}
        <div class="cz-hello-body"><p class="cz-bubble-say">${esc(hello)}</p>
        ${current ? `<a class="cz-btn" href="#/en/play/${current.id}">${doneCount ? 'Продолжить' : 'Начать курс'}</a>` : ''}</div></div>
      ${due ? dueCard(due) : ''}
      ${nyCount()}
      <div class="cz-goal${todayXp >= goalOf(p) ? ' met' : ''}"><div class="cz-goal-top"><b>Цель дня</b><span>${Math.min(todayXp, goalOf(p))} / ${goalOf(p)} XP</span></div>
        <div class="cz-meter"><span style="width:${Math.min(100, (todayXp / goalOf(p)) * 100)}%"></span></div>
        <div class="cz-goal-sub">${lvDone} из ${lvNodes.length} шагов уровня ${esc(VL.code)}</div></div>
      <a class="cz-rail-link" href="#/course/league">${ic('trophy')}<span><b>Недельная лига</b><small>Сравните свой опыт с другими</small></span>${ic('next')}</a></div><div class="cz-col">`;
    html += `<h2 class="cz-section-title en-level"><span class="en-lv ${LEVEL_COLOR[vk]}">${esc(VL.code)}</span>${esc(VL.ru)}</h2><p class="eg-block-sub">${esc(VL.sub)}</p>`;
    const units = unitPath();
    for (const L of C.levels.filter((x) => x.key === vk || (vk === 'a1' && x.key === 's'))) {
      const groups = L.units.map((u) => ({ u, nodes: C.nodes.filter((x) => x.unit === u.key) }));
      const tail = C.nodes.filter((x) => x.level === L.key && !x.unit);
      for (const { u, nodes } of groups) {
        const done = nodes.filter((x) => p.done[x.id]).length;
        html += `<section class="cz-unit-block">${units.start({
          color: unitColor(L, u), title: u.ru, what: `${L.key === 's' ? 'Старт' : `${L.code}, юнит ${u.n}`}. ${u.ru}. Выбрать уровень английского`,
          guide: `#/en/guide/${u.key}`, guideWhat: `Справочник: ${u.ru}`,
          inner: `<span class="cz-unit-k">${L.key === 's' ? 'Старт' : `${L.code} · юнит ${u.n}`} · ${done}/${nodes.length}${ic('down', 'cz-unit-caret')}</span>
          <span class="cz-unit-t">${esc(u.ru)}</span>`,
        })}<div class="cz-path">`;
        nodes.forEach((nd, i) => {
          const off = Math.round(Math.sin((i * Math.PI) / 2.6) * 56);
          const isDone = !!p.done[nd.id], isCur = current && nd.id === current.id, locked = !isDone && !isCur && nd.index > lastIdx;
          html += `<div class="cz-node-wrap" style="--off:${off}px">
            ${isCur ? '<div class="cz-start">Начать</div>' : ''}
            <button class="cz-node ${nd.kind} ${unitColor(L, u)}${isDone ? ' done' : ''}${isCur ? ' cur' : ''}${locked ? ' lock' : ''}" data-node="${nd.id}" id="n-${nd.id}" aria-label="${esc(nd.title)}${locked ? ', ещё не пройден' : ''}">
              ${ic(locked ? 'lock' : isDone ? 'check' : KIND_IC[nd.kind])}</button>
            ${isCur ? `<div class="cz-node-label">${esc(nd.title)}</div>` : ''}</div>`;
        });
        html += '</div></section>';
      }
      for (const nd of tail) {
        const isCur = current && nd.id === current.id;
        // Финиш янтарный; после янтарного или персикового юнита голубой, чтобы смена была видна.
        const last = groups.length ? unitColor(L, groups[groups.length - 1].u) : '', tint = ['c1', 'c4', 'c5'].includes(last) ? 'c0' : 'c5';
        html += `<section class="cz-unit-block">${units.start({
          color: tint, title: nd.title, what: `${nd.title}. Выбрать уровень английского`,
          inner: `<span class="cz-unit-k">Финиш уровня ${esc(L.code)}${ic('down', 'cz-unit-caret')}</span><span class="cz-unit-t">${esc(nd.title)}</span>`,
        })}
          <div class="cz-path"><div class="cz-node-wrap" style="--off:0px">${isCur ? '<div class="cz-start">Начать</div>' : ''}
          <button class="cz-node exam ${tint}${p.done[nd.id] ? ' done' : ''}${isCur ? ' cur' : ''}${!p.done[nd.id] && !isCur && nd.index > lastIdx ? ' lock' : ''}" data-node="${nd.id}" id="n-${nd.id}" aria-label="${esc(nd.title)}">${ic('trophy')}</button>
          ${p.best[nd.id] ? `<div class="eg-best">${p.best[nd.id]}%</div>` : ''}</div></div></section>`;
      }
    }
    if (nextL) html += nextLevelBtn(nextL.key, `${nextL.code} ${nextL.ru}`);
    html += `<p class="cz-foot-note">Темы, грамматика и словарь идут за учебниками English File и Prepare. Тексты, диалоги и задания написаны для flashy, озвучка: записи из учебников, остальное синтезом речи.</p></div></div>`;
    app.innerHTML = html;
    $$('[data-node]', app).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); openNode(b.dataset.node); }));
    units.pin(app, pickLevel);
    const curEl = current && document.getElementById('n-' + current.id);
    if (curEl && 'IntersectionObserver' in window) {
      const jump = document.createElement('button');
      jump.className = 'cz-jump';
      jump.setAttribute('aria-label', 'К текущему шагу');
      jump.innerHTML = ic('next');
      $('.cz-page', app).append(jump);
      jump.onclick = () => { sfx('tap'); haptic('tap'); glideTo(curEl, { land: () => { landBounce(curEl); haptic('ok'); } }); };
      new IntersectionObserver(([e]) => { jump.classList.toggle('show', !e.isIntersecting); jump.classList.toggle('up', e.boundingClientRect.top < 0); }).observe(curEl);
    }
    setCourse('en', { onSettings: () => openSettings(p, draw), info: { label: VL.code, from: VL.code, to: nextL ? nextL.code : 'C2', pct: (lvDone / lvNodes.length) * 100 } });
    const nb = $('[data-to-level]', app);
    if (nb) nb.onclick = () => openLevel(nb.dataset.toLevel);
    const target = qv(route, 'at') || (current && current.id);
    const el = target && document.getElementById('n-' + target);
    if (el && aimed !== target && (qv(route, 'at') || lvDone)) { aimed = target; requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); }
  };
  /** Показать на пути другой уровень. Путь начинается с выбранного, пройденное остаётся. */
  function openLevel(k) {
    const whole = nextNode(C, p);
    if ((!whole || levelOf(whole) !== k) && view.list(k).some((n) => !p.done[n.id])) {
      p.from = k === 'a1' ? 's' : k;
      save(p); push(p);
      try { localStorage.setItem('flashy-level-en', p.from); } catch { /* ignore */ }
    }
    view.set(k, p);
    if (qv(route, 'at')) { history.replaceState(null, '', '#/en'); route = { ...route, query: new URLSearchParams() }; }
    draw();
    scrollToLevel(view.list(k), p, nextNode(C, p));
  }
  /** Нажали на плашку юнита: список уровней. */
  function pickLevel() {
    const vk = view.now(p, nextNode(C, p));
    openLevels({
      title: 'Уровень английского',
      items: C.levels.filter((L) => L.key !== 's').map((L) => {
        const ns = view.list(L.key);
        return { key: L.key, badge: L.code, color: LEVEL_COLOR[L.key], title: L.ru, sub: L.sub, done: ns.filter((n) => p.done[n.id]).length, total: ns.length, cur: L.key === vk };
      }),
      onPick: openLevel,
    });
  }
  function openNode(id) {
    const nd = C.byId.get(id);
    const old = $('.cz-pop-node', app);
    if (old) { const same = old.dataset.id === id; old.remove(); if (same) return; }
    const pop = document.createElement('div');
    pop.className = `cz-pop-node ${nodeTint(id)}`;
    pop.dataset.id = id;
    const what = nd.kind === 'words' ? nd.words.map((w) => w.en).join(', ') : nd.kind === 'theory' ? nd.u.theory.map((c) => c.t).join(' · ') : NODE_WHAT[nd.kind];
    const xp = nd.kind === 'exam' ? 30 : 10;
    pop.innerHTML = `<b>${esc(nd.title)}</b><p>${esc(what)}</p>${p.best[id] ? `<p>Лучший результат: ${p.best[id]}%</p>` : ''}<a class="cz-btn small" href="#/en/play/${id}">${p.done[id] ? 'Повторить' : 'Начать'} · +${xp} XP</a>`;
    document.getElementById('n-' + id).parentElement.append(pop);
    setTimeout(() => document.addEventListener('click', function close(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', close); } }), 0);
  }
  draw();
  if (state.user) { p = await pull(p); draw(); }
}

/** Справочник юнита: чему научимся, правила с примерами, слова и диалог с озвучкой. */
export async function renderGuide(app, route, key) {
  const C = await loadCourse();
  const L = C.levels.find((x) => x.units.some((u) => u.key === key));
  const u = L && L.units.find((x) => x.key === key);
  if (!u) throw new Error('Юнит не найден');
  const sayBtn = (t, who = '') => (hasClip(t, who || null) ? `<button class="cz-say" data-t="${esc(t)}" data-who="${esc(who)}" aria-label="Послушать">${ic('speaker')}</button>` : '');
  app.innerHTML = `<div class="cz-page guide en-guide">
    <a class="cz-back" href="#/en">${ic('back')} К пути</a>
    <div class="cz-unit ${unitColor(L, u)}"><div class="cz-unit-txt"><div class="cz-unit-k">${L.key === 's' ? 'Старт' : `${esc(L.code)} · юнит ${u.n}`} · справочник</div><div class="cz-unit-t">${esc(u.ru)}</div></div></div>
    ${u.can ? `<p class="en-guide-can"><b>Научимся:</b> ${esc(u.can)}</p>` : ''}
    ${u.theory?.length ? `<h2>Правила</h2>${u.theory.map((c) => `<div class="cz-tip"><b>${esc(c.t)}</b><p>${esc(c.text)}</p>
      ${(c.ex || []).map(([en, ru]) => `<div class="cz-gline">${sayBtn(en)}<div><span class="en-sent">${esc(en)}</span><div class="muted">${esc(ru)}</div></div></div>`).join('')}</div>`).join('')}` : ''}
    ${u.words?.length ? `<h2>Слова</h2><div class="en-guide-words">${u.words.map((w) => `<div class="cz-gline">${sayBtn(w.en)}<div><b>${esc(w.en)}</b> · ${esc(w.ru)}${w.ex ? `<div class="muted">${esc(w.ex)}</div>` : ''}</div></div>`).join('')}</div>` : ''}
    ${u.dialog ? `<h2>Диалог</h2><p class="cz-scene">${esc(u.dialog.scene)}</p>${u.dialog.lines.map((ln) => `<div class="cz-gline">${sayBtn(ln.en, ln.who)}<div><b>${esc(ln.who)}:</b> ${esc(ln.en)}<div class="muted">${esc(ln.ru)}</div></div></div>`).join('')}` : ''}
  </div>`;
  $$('[data-t]', app).forEach((b) => (b.onclick = () => say(b.dataset.t, { who: b.dataset.who || null, btn: b })));
  return () => stopSay();
}

export async function renderPlay(app, route, id) {
  const C = await loadCourse();
  const node = C.byId.get(id);
  if (!node) return go('#/en');
  if (node.kind === 'blitz') return playBlitz(app, C, { node, home: `#/en?at=${id}` });
  return playSession(app, C, { node, exercises: buildSession(C, node, load()) });
}
export async function renderTrain(app, route, what) {
  const C = await loadCourse();
  const { ex, title, blitz } = buildPractice(C, load(), what);
  if (blitz) return playBlitz(app, C, { home: '#/en/gym' });
  if (!ex.length) { toast(what === 'due' ? 'Повторять пока нечего' : 'Здесь пока нет заданий'); return go('#/en/gym'); }
  return playSession(app, C, { exercises: ex, practice: true, title });
}

/** Словарь курса: все слова по юнитам, поиск, послушать, отметки выученного. */
export async function renderWords(app, route) {
  if (!COURSE) app.innerHTML = skeleton();
  const C = await loadCourse();
  const p = load();
  const q = qv(route, 'q').toLowerCase().replace(/ё/g, 'е');
  const due = srsDue(C, p).length;
  const learned = C.words.filter((w) => p.srs[w.id]).length;
  let html = `<div class="cz-page en-page">
    ${due ? dueCard(due) : ''}
    <div class="en-words-sum"><b>${learned}</b> из ${C.words.length} слов в повторении</div>
    <div class="eg-ref-tools"><input class="eg-search" type="search" placeholder="Поиск по-английски или по-русски" value="${esc(qv(route, 'q'))}" aria-label="Поиск по словам" data-q></div>`;
  let found = 0;
  for (const L of C.levels) {
    if (L.key === 's') continue;
    for (const u of L.units) {
      const ws = u.words.filter((w) => !q || `${w.en} ${w.ru}`.toLowerCase().replace(/ё/g, 'е').includes(q));
      if (!ws.length) continue;
      found += ws.length;
      const lr = ws.filter((w) => p.srs[w.id]).length;
      html += `<details class="eg-acc"${q ? ' open' : ''}><summary><span class="eg-acc-n en-lv-n">${esc(L.code)}</span>
        <span class="eg-acc-t"><b>${u.n}. ${esc(u.ru)}</b><small>${plural(ws.length, 'слово', 'слова', 'слов')}${lr ? ` · в повторении ${lr}` : ''}</small></span><span class="eg-acc-ar" aria-hidden="true">${ic('next')}</span></summary>
        ${q ? '' : `<a class="cz-btn small en-cards-go" href="#/sets/c-en-${u.key}">${ic('cards')} Карточки и тренировки</a>`}<ul class="en-wlist">${ws.map((w) => { const s = p.srs[w.id]; return `<li class="${s ? (s.b >= 3 ? 'm' : 'l') : ''}"><button data-w="${w.id}"><span class="en-wl-e">${w.img || ''}</span><b>${esc(w.en)}</b><span>${esc(w.ru)}</span>${hasClip(w.en) ? ic('speaker', 'en-wl-s') : ''}</button></li>`; }).join('')}</ul></details>`;
    }
  }
  if (!found) html += '<p class="eg-empty">Ничего не нашлось.</p>';
  html += '<p class="cz-foot-note">Слова попадают в повторение, когда вы проходите урок. Точка: слово в повторении, двойная: держится в памяти.</p></div>';
  app.innerHTML = html;
  setCourse('en', { onSettings: () => openSettings(p, () => renderWords(app, route)) });
  $$('[data-w]', app).forEach((b) => (b.onclick = () => { const w = C.byWord.get(b.dataset.w); say(w.en, { btn: b }); }));
  const inp = $('[data-q]', app);
  let tm;
  inp.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { history.replaceState(null, '', `#/en/words${inp.value ? `?q=${encodeURIComponent(inp.value)}` : ''}`); renderWords(app, { ...route, query: new URLSearchParams({ q: inp.value }) }).then(() => { const i = $('[data-q]', app); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 250); };
}

/** Слова, которые человек отложил в стопку «Ещё учу». */
const againWords = (C, p) => C.words.filter((w) => p.cards[w.id] < 0);
/** Слово уже встречалось: пройдено в уроке или попадалось в карточках. */
const seen = (p, w) => !!(p.srs[w.id] || p.cards[w.id]);
const deckWords = (C, p, what) => (what === 'again' ? againWords(C, p) : what === 'all' ? C.words.filter((w) => seen(p, w)) : (C.unitByKey.get(what) || { words: [] }).words);
const deckTitle = (u, what) => (what === 'again' ? 'Ещё учу' : what === 'all' ? 'Все пройденные слова' : `${u.level.key === 's' ? 'Старт' : `${u.level.code} · юнит ${u.n}`}. ${u.ru}`);
/** Порция из большого набора: сначала то, что ещё не знаю. */
const portion = (list, known, n = 30) => [...shuffle(list.filter((w) => !known(w))), ...shuffle(list.filter(known))].slice(0, n);
/** Карточки слов: what — ключ юнита (a13), all — всё пройденное или again — стопка «Ещё учу» всего курса. */
export async function renderCards(app, route, what) {
  const C = await loadCourse();
  const p = load();
  const u = C.unitByKey.get(what);
  const words = what === 'all' ? portion(C.words.filter((w) => seen(p, w)), (w) => p.cards[w.id] > 0) : deckWords(C, p, what);
  if (!words.length) return go('#/cards');
  return playDeck(app, {
    words, title: deckTitle(u, what),
    beep: (k) => sfx(k === true ? 'ok' : k),
    home: `#/sets/c-en-${what}`,
    again: what === 'again' ? '#/cards' : `#/en/cards/${what}?r=${Date.now()}`,
    modes: (done) => deckModes(`c-en-${what === 'again' && done ? 'all' : what}`, { skip: ['flashcards'], n: words.length }),
    front: (w) => `${w.img ? `<span class="cz-emoji">${w.img}</span>` : ''}<span class="en-fc-w${w.en.length > 14 ? ' long' : ''}">${esc(w.en)}</span>`,
    back: (w) => `<span class="cz-fc-py">${esc(w.en)}</span><span class="cz-fc-ru">${esc(w.ru)}</span>${w.ex ? `<span class="cz-fc-line"><span>${esc(w.ex)}</span></span>` : ''}`,
    rest: (w) => `<b>${esc(w.en)}</b><span class="cz-vru">${esc(w.ru)}</span>`,
    hasVoice: (w) => hasClip(w.en),
    say: (w, btn) => say(w.en, { btn }),
    hush: stopSay,
    known: (w) => p.cards[w.id] > 0,
    mark: (w, ok) => { p.cards[w.id] = ok ? Date.now() : -Date.now(); srsAnswer(p, w, ok); save(p); },
    sync: (k) => push(p, k),
    finish: () => {
      const aw = award(p, 5);
      save(p);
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
  lang: 'en', noun: ['слово', 'слова', 'слов'], listTitle: 'Слова',
  async deck(scope) {
    const C = await loadCourse(), p = load();
    const u = C.unitByKey.get(scope);
    if (!u && scope !== 'all' && scope !== 'again') return null;
    const words = deckWords(C, p, scope).map((w) => ({ key: w.id, term: w.en, definition: w.ru, example: w.ex || '', mark: p.cards[w.id] || 0 }));
    return { title: deckTitle(u, scope), words, cards: `#/en/cards/${scope}` };
  },
  /** Наборы на странице «Карточки»: всё пройденное, «Ещё учу», текущий юнит и пройденные до него. */
  async rows() {
    const C = await loadCourse(), p = load();
    const cur = nextNode(C, p);
    const units = C.levels.flatMap((L) => L.units).filter((x) => x.words.length);
    const now = (cur && cur.u && cur.u.words.length && cur.u) || units.find((x) => cur && x.level.key === cur.level) || units[0];
    const past = units.filter((u) => u !== now && u.words.some((w) => seen(p, w))).reverse().slice(0, 5);
    const all = deckWords(C, p, 'all'), again = againWords(C, p).length;
    const known = (ws) => ws.filter((w) => p.cards[w.id] > 0).length;
    const rows = [now, ...past].map((u) => ({ href: `#/sets/c-en-${u.key}`, badge: u.level.code, color: LEVEL_COLOR[u.level.key], title: `${u.n}. ${u.ru}`, sub: plural(u.words.length, ...this.noun), done: known(u.words), total: u.words.length }));
    if (again) rows.unshift({ href: '#/sets/c-en-again', badge: ic('replay'), color: 'c4', title: 'Ещё учу', sub: plural(again, 'слово отложено', 'слова отложены', 'слов отложено') });
    if (all.length) rows.unshift({ href: '#/sets/c-en-all', badge: ic('layers'), color: 'c1', title: 'Все пройденные слова', sub: plural(all.length, ...this.noun), done: known(all), total: all.length });
    return { title: 'Слова курса', all: '#/cards/en', allName: 'Все наборы', rows };
  },
  /** Готовые наборы по всему курсу: уровни, внутри юниты. */
  async ready() {
    const C = await loadCourse(), p = load(), cur = nextNode(C, p);
    const known = (ws) => ws.filter((w) => p.cards[w.id] > 0).length;
    const all = deckWords(C, p, 'all'), again = againWords(C, p).length;
    const top = [];
    if (again) top.push({ href: '#/sets/c-en-again', badge: ic('replay'), color: 'c4', title: 'Ещё учу', sub: plural(again, 'слово отложено', 'слова отложены', 'слов отложено') });
    if (all.length) top.push({ href: '#/sets/c-en-all', badge: ic('layers'), color: 'c1', title: 'Все пройденные слова', sub: plural(all.length, ...this.noun), done: known(all), total: all.length });
    const groups = C.levels.map((L) => ({ L, units: L.units.filter((u) => u.words.length) })).filter((g) => g.units.length).map(({ L, units }) => ({
      badge: L.code, color: LEVEL_COLOR[L.key], title: L.ru, open: !!cur && cur.level === L.key,
      sub: `${plural(units.length, 'набор', 'набора', 'наборов')}, ${plural(units.reduce((n, u) => n + u.words.length, 0), ...this.noun)}`,
      rows: units.map((u) => ({ href: `#/sets/c-en-${u.key}`, badge: u.n, color: LEVEL_COLOR[L.key], title: u.ru, sub: plural(u.words.length, ...this.noun), done: known(u.words), total: u.words.length })),
    }));
    return { top, groups };
  },
  mark(items) {
    const p = load();
    for (const { key, ok, sure } of items) {
      const w = COURSE.byWord.get(key);
      if (!w) continue;
      if (sure || !ok || !(p.cards[key] > 0)) p.cards[key] = sure ? Date.now() : -Date.now();
      srsAnswer(p, w, ok);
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
  say: (text, slow, btn) => say(text, { slow, btn }),
  can: (text) => hasClip(text),
  hush: stopSay,
};

/** Тренировки: повторение, диктант, ошибки, звуки, блиц. */
export async function renderGym(app) {
  if (!COURSE) app.innerHTML = skeleton();
  const C = await loadCourse();
  const p = load();
  const due = srsDue(C, p).length;
  const item = (what, icon, t, s, cls = '') => `<a class="en-gym-i ${cls}" href="#/en/train/${what}"><span class="en-gym-ic">${ic(icon)}</span><span><b>${t}</b><small>${s}</small></span>${ic('next', 'home-arrow')}</a>`;
  app.innerHTML = `<div class="cz-page en-page">
    <div class="en-gym">
      ${item('due', 'repeat', 'Повторение', due ? `${plural(due, 'слово ждёт', 'слова ждут', 'слов ждут')} повторения` : 'Сегодня всё повторено, можно ещё раз', due ? 'hot' : '')}
      ${item('blitz', 'bolt', 'Блиц: неправильные глаголы', `60 секунд, верно или нет. Рекорд: ${p.blitz || 0}`)}
      ${item('spell', 'pencil', 'Диктант', 'Слушайте слово и пишите его по-английски')}
      ${item('fix', 'puzzle', 'Найдите ошибку', 'Типичные ошибки русскоговорящих из пройденных юнитов')}
      ${item('sounds', 'tone', 'Звуки на слух', 'ship или sheep, think или sink, west или vest')}
      ${item('weak', 'target', 'Слабые слова', 'Слова, в которых вы чаще ошибаетесь')}
    </div>
    <h2 class="cz-section-title">Неправильные глаголы</h2>
    <div class="en-verbs">${C.verbs.map((v) => `<button data-v="${esc(v.base)}"><b>${esc(v.base)}</b><span>${esc(v.past)}</span><span>${esc(v.pp)}</span><small>${esc(v.ru)}</small></button>`).join('')}</div></div>`;
  setCourse('en', { onSettings: () => openSettings(p, () => renderGym(app)) });
  $$('[data-v]', app).forEach((b) => (b.onclick = () => { const v = C.verbs.find((x) => x.base === b.dataset.v); sayChain(`${v.base}, ${v.past}, ${v.pp}`.replace(/ \/ /g, ', ').split(', ')); }));
}

const levelChosen = () => { try { return !!localStorage.getItem('flashy-level-en'); } catch { return false; } };
/** Выбор уровня: курс начинается с выбранного уровня, шаги ниже открыты, но не засчитаны. */
export async function placeAt(level) {
  const C = await loadCourse();
  const p = load();
  p.from = C.levels.some((L) => L.key === level) ? level : 's';
  save(p); push(p);
  try { localStorage.setItem('flashy-level-en', level); } catch { /* ignore */ }
  const first = C.nodes[startIdx(C, p)];
  const lastDone = Math.max(-1, ...C.nodes.filter((n) => p.done[n.id]).map((n) => n.index));
  return lastDone > first.index ? `#/en?at=${first.id}` : '#/en';
}

/** Сводка для каталога курсов и главной. */
export async function enSummary() {
  const C = await loadCourse();
  const p = load();
  return { done: C.nodes.filter((n) => p.done[n.id]).length, total: C.nodes.length, current: nextNode(C, p), due: srsDue(C, p).length, units: C.levels.filter((L) => L.key !== 's').reduce((a, L) => a + L.units.length, 0), words: C.words.length };
}
