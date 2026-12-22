/*
 * Курсы ЕГЭ: история и обществознание. Тот же формат, что у курса HSK 1: путь шагов,
 * короткие упражнения, XP, серия дней, заморозки, комбо и праздник в конце урока.
 *
 * Материал лежит в public/course/ege-*.json (собирается из scripts/course/ege/*.txt).
 * Блок курса — период истории или раздел кодификатора ФИПИ. В блоке темы, у темы:
 *   cards   — карточки теории с вопросом на понимание;
 *   dates   — даты (история);  persons — личности;  terms — понятия;  culture — памятники культуры;
 *   judg    — суждения «верно / неверно» (как в заданиях ЕГЭ);  qs — вопросы с вариантами ответа.
 * Шаги пути: теория темы → практика темы (порциями до 8 фактов) → в конце блока «Даты блока»,
 * «Культура блока» и мини-контрольная. В конце курса — итоговый пробник.
 * Факты, на которые уже отвечали, возвращаются по интервалам (коробки Лейтнера).
 */
import { api, state, esc, $, $$, shuffle, toast, go, plural, checkAnswer } from './core.js';
import { ic, confetti, mascot } from './bao.js';
import { setCourse, commonSettingsHtml, bindCommonSettings } from './topbar.js';
import { unitPath, nodeTint, openLevels, scrollToLevel, pathView, nextLevelBtn } from './nav.js';
import { nyCount } from './newyear.js';
import { playDeck, deckModes } from './cards.js';
import { dragSheet } from './swipe.js';
import { wikiImage, cachedImage, figure, hasPicture, withPictures } from './ege-media.js';
import { loadMaps, mapsOfBlock, mapExercises, mapQuiz, mapRenderers, renderAtlas, renderAtlasMap } from './ege-map.js';
import { sfx, haptic, comboStrike, flyBy, lessonIntro, fxPrefs, loadSfx, glideTo, landBounce, fillBar } from './fx.js';

export const EGE = {
  hist: { id: 'ege-hist', file: '/course/ege-history.json', title: 'ЕГЭ по истории', short: 'История', who: 'raccoon', color: 'c3' },
  soc: { id: 'ege-soc', file: '/course/ege-social.json', title: 'ЕГЭ по обществознанию', short: 'Обществознание', who: 'turtle', color: 'c1' },
};
const GOALS = [[10, 'Лёгкая'], [20, 'Обычная'], [30, 'Серьёзная'], [50, 'Интенсив']];
const DAILY_GOAL = 30;
const FREEZE_MAX = 2;
const CHUNK = 8;
const PASS = 0.6;
const KIND_IC = { intro: 'cap', theory: 'bulb', drill: 'star', dates: 'clock', culture: 'image', map: 'map', exam: 'flag', final: 'trophy' };
const PRAISE = ['Отлично!', 'Верно!', 'Так держать!', 'Здорово!', 'Точно!', 'В яблочко!'];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* ================================================================ данные */
const CACHE = {};
async function loadCourse(key) {
  if (CACHE[key]) return CACHE[key];
  const res = await fetch(EGE[key].file);
  if (!res.ok) throw new Error('Не удалось загрузить курс');
  CACHE[key] = prepare(await res.json(), key);
  return CACHE[key];
}

const FACT_KINDS = ['dates', 'persons', 'terms', 'culture', 'judg', 'qs'];
const KIND_OF = { dates: 'date', persons: 'person', terms: 'term', culture: 'culture', judg: 'judg', qs: 'q' };
/** Первый год из подписи даты: «1237–1240» → 1237, «IX век» → 850. */
function yearNum(y) {
  const m = String(y).match(/-?\d{1,4}/);
  if (m) return /до н/.test(y) ? -Number(m[0]) : Number(m[0]);
  const rom = { IX: 850, X: 950, XI: 1050, XII: 1150, XIII: 1250, XIV: 1350, XV: 1450, XVI: 1550, XVII: 1650, XVIII: 1750, XIX: 1850, XX: 1950 };
  const r = String(y).match(/[IVX]+/);
  return r && rom[r[0]] ? rom[r[0]] : 0;
}

function prepare(c, key) {
  c.key = key;
  c.items = [];
  c.byItem = new Map();
  const nodes = [];
  c.blocks.forEach((b) => {
    b.units.forEach((u) => {
      u.block = b.n;
      for (const k of FACT_KINDS) (u[k] || []).forEach((it, i) => {
        it.id = `${b.n}.${u.n}${KIND_OF[k][0]}${i}`;
        it.kind = KIND_OF[k];
        it.block = b.n;
        it.unit = u.n;
        if (it.kind === 'date') it.yn = yearNum(it.y);
        c.items.push(it);
        c.byItem.set(it.id, it);
      });
      if ((u.cards || []).length) nodes.push({ id: `${b.n}-${u.n}t`, kind: b.intro ? 'intro' : 'theory', block: b.n, unit: u.n, title: b.intro ? u.title : `Теория: ${u.title}` });
      const facts = FACT_KINDS.flatMap((k) => u[k] || []).filter((it) => it.kind !== 'judg');
      const parts = Math.ceil(facts.length / CHUNK);
      const size = Math.ceil(facts.length / Math.max(1, parts));
      for (let k = 0; k < parts; k++) {
        const items = facts.slice(k * size, (k + 1) * size);
        // суждения темы идут в последнюю порцию практики
        nodes.push({ id: `${b.n}-${u.n}p${k + 1}`, kind: 'drill', block: b.n, unit: u.n, items, judg: k === parts - 1 ? u.judg || [] : [],
          title: parts > 1 ? `Практика ${k + 1}/${parts}: ${u.title}` : `Практика: ${u.title}` });
      }
      if (!parts && (u.judg || []).length) nodes.push({ id: `${b.n}-${u.n}p1`, kind: 'drill', block: b.n, unit: u.n, items: [], judg: u.judg, title: `Практика: ${u.title}` });
    });
    const its = c.items.filter((x) => x.block === b.n);
    if (its.filter((x) => x.kind === 'date').length >= 5) nodes.push({ id: `${b.n}d`, kind: 'dates', block: b.n, unit: 0, title: 'Даты блока' });
    if (its.filter((x) => x.kind === 'culture').length >= 4) nodes.push({ id: `${b.n}c`, kind: 'culture', block: b.n, unit: 0, title: 'Культура блока' });
    if ((b.maps || []).length) nodes.push({ id: `${b.n}m`, kind: 'map', block: b.n, unit: 0, title: b.maps.length > 1 ? 'Карты блока' : `Карта: ${b.maps[0].title}` });
    if (!b.intro && its.length >= 6) nodes.push({ id: `${b.n}x`, kind: 'exam', block: b.n, unit: 0, title: `Мини-контрольная: ${b.title}` });
  });
  const byName = new Map(c.items.filter((x) => x.kind === 'culture' || x.kind === 'person').map((x) => [x.name, x]));
  c.confuse = (c.confuse || []).map((g) => ({ tip: g.tip, items: g.names.map((n) => byName.get(n)).filter(Boolean) })).filter((g) => g.items.length >= 2);
  nodes.push({ id: 'final', kind: 'final', block: 0, unit: 0, title: 'Итоговый пробник' });
  nodes.forEach((n, i) => (n.index = i));
  Object.assign(c, { nodes, byId: new Map(nodes.map((n) => [n.id, n])) });
  return c;
}

/* ================================================================ прогресс */
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayBefore = (k) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() - 1); return today(d); };
const addDays = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return today(d); };
const goalOf = (p) => (GOALS.some((g) => g[0] === p.settings.goal) ? p.settings.goal : DAILY_GOAL);
const storeKey = (key) => `flashy-course-${EGE[key].id}`;

function blank() {
  return { v: 1, done: {}, best: {}, xp: 0, days: {}, streak: { count: 0, last: '' }, srs: {}, cards: {}, freeze: { n: 1, t: 0 }, frozen: {}, settings: { sound: true, haptics: true, goal: DAILY_GOAL }, updatedAt: 0 };
}
function load(key) {
  let p;
  try { p = JSON.parse(localStorage.getItem(storeKey(key))); } catch { p = null; }
  p = { ...blank(), ...(p || {}) };
  p.settings = { ...blank().settings, ...p.settings };
  applyFreeze(key, p);
  fxPrefs.sound = p.settings.sound !== false;
  fxPrefs.haptics = p.settings.haptics !== false;
  return p;
}
function save(key, p) {
  p.updatedAt = Date.now();
  try { localStorage.setItem(storeKey(key), JSON.stringify(p)); } catch { /* память переполнена */ }
}
function applyFreeze(key, p) {
  const t = today(), last = p.streak.last;
  if (!last || !p.streak.count || !p.freeze.n) return;
  const missed = [];
  for (let d = dayBefore(t); d > last && missed.length <= p.freeze.n; d = dayBefore(d)) missed.push(d);
  if (!missed.length || missed.length > p.freeze.n) return;
  p.freeze = { n: p.freeze.n - missed.length, t: Date.now() };
  for (const d of missed) p.frozen[d] = 1;
  p.streak = { ...p.streak, last: dayBefore(t) };
  save(key, p);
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
  // Карточки: знак числа — знаю или ещё учу, модуль — когда ответили. Побеждает поздний ответ.
  for (const [k, v] of Object.entries(a.cards || {})) if (!m.cards[k] || Math.abs(v) > Math.abs(m.cards[k])) m.cards[k] = v;
  for (const [k, v] of Object.entries(a.done)) m.done[k] = Math.max(v, m.done[k] || 0);
  for (const [k, v] of Object.entries(a.best || {})) m.best[k] = Math.max(v, m.best[k] || 0);
  for (const [k, v] of Object.entries(a.days)) m.days[k] = Math.max(v, m.days[k] || 0);
  for (const [k, v] of Object.entries(a.srs || {})) if (!m.srs[k] || (v.t || 0) > (m.srs[k].t || 0)) m.srs[k] = v;
  m.xp = Math.max(a.xp || 0, b.xp || 0);
  const fa = a.freeze || { n: 1, t: 0 }, fb = b.freeze || { n: 1, t: 0 };
  m.freeze = (fb.t || 0) > (fa.t || 0) ? fb : fa;
  m.frozen = { ...(b.frozen || {}), ...(a.frozen || {}) };
  m.settings = { ...(b.settings || {}), ...(a.settings || {}) };
  const sa = a.streak || {}, sb = b.streak || {};
  m.streak = (sb.last || '') > (sa.last || '') || (sb.last === sa.last && (sb.count || 0) > (sa.count || 0)) ? sb : sa;
  m.exams = { ...(b.exams || {}) };
  for (const [k, v] of Object.entries(a.exams || {})) if (!m.exams[k] || (v.best || 0) >= (m.exams[k].best || 0)) m.exams[k] = v;
  m.p2 = { ...(b.p2 || {}) };
  for (const [k, v] of Object.entries(a.p2 || {})) m.p2[k] = Math.max(v, m.p2[k] || 0);
  return m;
}
async function pull(key, p) {
  if (!state.user) return p;
  try {
    const r = await api(`/api/course/${EGE[key].id}`);
    if (r.data) { const m = merge(p, r.data); save(key, m); return m; }
  } catch { /* офлайн */ }
  return p;
}
function push(key, p, answers = 0) {
  if (!state.user) return;
  api(`/api/course/${EGE[key].id}`, { method: 'PUT', body: { data: p, answers } }).catch(() => {});
}
/** С какого шага начинается путь: уровень, выбранный при добавлении курса (см. placeAt). */
function startIdx(C, p) {
  if (p.from !== 'school' && p.from !== 'ready') return 0;
  const i = C.nodes.findIndex((n) => n.kind !== 'intro');
  return i < 0 ? 0 : i;
}
/** Докуда путь открыт без прохождения: «готовлюсь давно» открывает весь курс. */
const openIdx = (C, p) => (p.from === 'ready' ? C.nodes.length : startIdx(C, p) - 1);
function nextNode(C, p) {
  let last = startIdx(C, p) - 1;
  C.nodes.forEach((n, i) => { if (p.done[n.id]) last = i; });
  return C.nodes.slice(last + 1).find((n) => !p.done[n.id]) || C.nodes.find((n) => !p.done[n.id]) || null;
}

/* ---- интервальное повторение фактов: коробки Лейтнера */
const SRS_DAYS = [1, 2, 4, 7, 14, 30, 60];
const SRS_KINDS = new Set(['date', 'person', 'term', 'culture']);
function srsAnswer(p, it, ok) {
  if (!it || !SRS_KINDS.has(it.kind)) return;
  const t = today();
  const s = p.srs[it.id];
  if (!s) { p.srs[it.id] = { b: ok ? 1 : 0, d: addDays(t, ok ? SRS_DAYS[1] : 1), t: Date.now() }; return; }
  if (s.d > t) { if (!ok) p.srs[it.id] = { b: 0, d: addDays(t, 1), t: Date.now() }; return; }
  const b = ok ? Math.min(SRS_DAYS.length - 1, s.b + 1) : 0;
  p.srs[it.id] = { b, d: addDays(t, SRS_DAYS[b]), t: Date.now() };
}
const srsDue = (C, p) => Object.entries(p.srs).filter(([id, s]) => s.d <= today() && C.byItem.has(id)).map(([id]) => C.byItem.get(id));

/* ================================================================ упражнения */
/** Короткая разметка материала: **жирный**, абзацы, списки «- ». */
function md(s) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<i>$1</i>');
  const out = [];
  let list = [];
  const flush = () => { if (list.length) { out.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`); list = []; } };
  for (const line of String(s || '').split('\n')) {
    if (/^\s*-\s+/.test(line)) list.push(line.replace(/^\s*-\s+/, ''));
    else { flush(); if (line.trim()) out.push(`<p>${inline(line)}</p>`); }
  }
  flush();
  return out.join('');
}
const factText = (it) => (it.kind === 'date' ? it.ev : it.kind === 'person' ? it.name : it.kind === 'term' ? it.term : it.name);
const factInfo = (it) => (it.kind === 'person' || it.kind === 'culture' ? it.info : it.kind === 'term' ? it.def : it.ev);
const kindName = { date: 'Дата', person: 'Личность', term: 'Понятие', culture: 'Культура' };

/** Похожие факты того же вида: сначала из того же блока, затем из всего курса. */
function others(C, it, n, key = factText) {
  const same = C.items.filter((x) => x.kind === it.kind && x !== it && key(x) !== key(it));
  const near = shuffle(same.filter((x) => x.block === it.block));
  const far = shuffle(same.filter((x) => x.block !== it.block));
  const seen = new Set([key(it)]), out = [];
  for (const x of [...near, ...far]) { if (out.length >= n) break; const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(x); } }
  return out;
}
/** Годы-ловушки: соседние даты курса и сдвиги на несколько лет. */
function yearOpts(C, it) {
  const ys = [...new Set(C.items.filter((x) => x.kind === 'date' && x.y !== it.y).map((x) => x.y))];
  ys.sort((a, b) => Math.abs(yearNum(a) - it.yn) - Math.abs(yearNum(b) - it.yn));
  const pool = shuffle(ys.slice(0, 7)).slice(0, 3);
  return shuffle([it.y, ...pool]);
}
const opt = (html, ok) => ({ html, ok });

function factEx(C, it, variant) {
  if (it.kind === 'date') {
    const v = variant || pick(['ev2y', 'y2ev', 'ev2y']);
    if (v === 'type' && /^\d{3,4}$/.test(it.y)) return { type: 'type', it, label: 'Напишите год', prompt: `<div class="eg-q">${esc(it.ev)}</div>`, answer: it.y, right: dateRight(it), numeric: true };
    if (v === 'y2ev') return { type: 'mcq', it, label: 'Что произошло в этот год?', prompt: `<div class="eg-year">${esc(it.y)}</div>`,
      opts: shuffle([opt(esc(it.ev), true), ...others(C, it, 3, (x) => x.ev).filter((x) => x.y !== it.y).map((x) => opt(esc(x.ev), false))]), right: dateRight(it) };
    return { type: 'mcq', it, label: 'Когда это было?', prompt: `<div class="eg-q">${esc(it.ev)}</div>`, cls: 'cards years', opts: yearOpts(C, it).map((y) => opt(`<b class="eg-y${String(y).length > 6 ? ' long' : ''}">${esc(y)}</b>`, y === it.y)), right: dateRight(it) };
  }
  if (it.kind === 'q') return { type: 'mcq', it, label: esc(it.ask), prompt: '', opts: shuffle([opt(esc(it.a), true), ...it.opts.map((o) => opt(esc(o), false))]), right: esc(it.a) + (it.why ? `<br><span class="muted">${esc(it.why)}</span>` : '') };
  const name = factText(it), info = factInfo(it);
  const right = `<b>${esc(name)}</b>: ${esc(info)}`;
  const v = variant || pick(['n2i', 'i2n']);
  if (v === 'type' && it.kind === 'term' && name.length <= 28) return { type: 'type', it, label: 'Какое это понятие?', prompt: `<div class="eg-q">${esc(info)}</div>`, answer: name, right };
  const label = { person: ['Чем известен этот человек?', 'О ком это?'], term: ['Что означает это понятие?', 'Какое это понятие?'], culture: ['Что это за памятник культуры?', 'О каком памятнике культуры речь?'] }[it.kind];
  if (v === 'i2n') return { type: 'mcq', it, label: label[1], prompt: `<div class="eg-q">${esc(info)}</div>`, opts: shuffle([opt(esc(name), true), ...others(C, it, 3).map((x) => opt(esc(factText(x)), false))]), right };
  return { type: 'mcq', it, label: label[0], prompt: `<div class="eg-big">${esc(name)}</div>`, opts: shuffle([opt(esc(info), true), ...others(C, it, 3, factInfo).map((x) => opt(esc(factInfo(x)), false))]), right };
}
const dateRight = (it) => `<b>${esc(it.y)}</b>: ${esc(it.ev)}${it.hint ? `<br><span class="muted">${esc(it.hint)}</span>` : ''}`;

function orderEx(dates) {
  const ds = [];
  for (const d of shuffle(dates)) if (!ds.some((x) => x.yn === d.yn)) ds.push(d);
  const set = ds.slice(0, 4);
  return set.length >= 3 ? { type: 'order', items: set, label: 'Расположите события по порядку, от раннего к позднему' } : null;
}
function matchEx(items) {
  const set = [];
  for (const it of shuffle(items)) if (!set.some((x) => factText(x) === factText(it) || factInfo(x) === factInfo(it))) set.push(it);
  // Длинные описания (культура, понятия) на невысоком экране: 4 пары, чтобы всё помещалось над нижней панелью.
  const long = set.slice(0, 5).some((x) => x.kind !== 'date');
  const ws = set.slice(0, long && window.innerHeight < 820 ? 4 : 5);
  if (ws.length < 3) return null;
  const dates = ws.every((x) => x.kind === 'date');
  return { type: 'match', ws, dates, label: dates ? 'Соедините даты и события' : 'Найдите пары' };
}
function multiEx(judg, n = 5) {
  const t = shuffle(judg.filter((x) => x.ok)), f = shuffle(judg.filter((x) => !x.ok));
  if (t.length < 1 || judg.length < 3) return null;
  const nt = Math.max(1, Math.min(t.length, Math.round(n / 2) + (Math.random() < 0.5 ? 0 : -1)));
  const set = shuffle([...t.slice(0, nt), ...f.slice(0, n - nt)]);
  return set.length >= 3 ? { type: 'multi', items: set, label: 'Выберите все верные суждения' } : null;
}
function cardEx(card) {
  if (!card.q) return null;
  return { type: 'mcq', card, label: esc(card.q.ask), prompt: '', opts: shuffle(card.q.opts.map((o, i) => opt(esc(o), i === card.q.a))), right: esc(card.q.opts[card.q.a]) };
}

function unitOf(C, b, u) { return C.blocks.find((x) => x.n === b).units.find((x) => x.n === u); }
function buildSession(C, node, p) {
  const ex = [];
  if (node.kind === 'theory' || node.kind === 'intro') {
    const u = unitOf(C, node.block, node.unit);
    for (const card of u.cards) ex.push({ type: 'learn', card, unit: u.title }, cardEx(card));
    return ex.filter(Boolean);
  }
  if (node.kind === 'drill') {
    const dates = node.items.filter((x) => x.kind === 'date');
    if (dates.length) {
      ex.push({ type: 'timeline', items: dates, label: 'Запомните даты' });
      dates.forEach((d, i) => ex.push(factEx(C, d, i % 2 ? 'y2ev' : 'ev2y')));
      if (dates.length >= 3) ex.push(orderEx(dates));
      const typed = shuffle(dates.filter((d) => /^\d{3,4}$/.test(d.y))).slice(0, 2);
      for (const d of typed) ex.push(factEx(C, d, 'type'));
    }
    const rest = node.items.filter((x) => x.kind !== 'date' && x.kind !== 'q');
    for (const it of rest) ex.push({ type: 'fact', it }, factEx(C, it, it.kind === 'term' ? 'i2n' : 'n2i'));
    const m = matchEx(rest);
    if (m) ex.push(m);
    for (const it of node.items.filter((x) => x.kind === 'q')) ex.push(factEx(C, it));
    if (node.judg.length >= 3) { ex.push(multiEx(node.judg)); if (node.judg.length >= 8) ex.push(multiEx(node.judg)); }
    // закрепление: два факта ещё раз, с другой стороны
    for (const it of shuffle(rest).slice(0, 2)) ex.push(factEx(C, it, it.kind === 'term' && Math.random() < 0.5 ? 'type' : 'i2n'));
    return ex.filter(Boolean);
  }
  const blockItems = C.items.filter((x) => x.block === node.block);
  if (node.kind === 'dates') {
    const dates = blockItems.filter((x) => x.kind === 'date');
    ex.push({ type: 'timeline', items: dates, label: 'Лента дат блока' });
    for (const d of weakFirst(dates, p).slice(0, 12)) ex.push(factEx(C, d));
    ex.push(orderEx(dates), orderEx(dates), matchEx(dates));
    for (const d of shuffle(dates.filter((x) => /^\d{3,4}$/.test(x.y))).slice(0, 3)) ex.push(factEx(C, d, 'type'));
    return mix(ex);
  }
  if (node.kind === 'map') {
    for (const m of mapsOfBlock(node.block)) ex.push(...mapExercises(m, { study: true, n: 5 }));
    return ex;
  }
  if (node.kind === 'culture') {
    const cul = blockItems.filter((x) => x.kind === 'culture');
    for (const it of shuffle(cul).slice(0, 10)) ex.push(factEx(C, it));
    ex.push(matchEx(cul), matchEx(cul));
    return mix(ex);
  }
  // мини-контрольная блока и итоговый пробник: без подсказок и карточек
  const pool = node.kind === 'final' ? C.items : blockItems;
  const k = node.kind === 'final' ? 2 : 1;
  const of = (kind) => pool.filter((x) => x.kind === kind);
  for (const d of shuffle(of('date')).slice(0, 4 * k)) ex.push(factEx(C, d, pick(['ev2y', 'y2ev', 'type'])));
  for (let i = 0; i < k; i++) ex.push(orderEx(of('date')));
  for (const it of shuffle(of('person')).slice(0, 2 * k)) ex.push(factEx(C, it));
  for (const it of shuffle(of('term')).slice(0, 3 * k)) ex.push(factEx(C, it, pick(['n2i', 'i2n', 'type'])));
  for (const it of shuffle(of('culture')).slice(0, 2 * k)) ex.push(factEx(C, it));
  const judg = of('judg');
  const groups = node.kind === 'final' ? shuffle([...new Set(judg.map((x) => `${x.block}.${x.unit}`))]).slice(0, 5) : shuffle([...new Set(judg.map((x) => `${x.block}.${x.unit}`))]).slice(0, 2);
  for (const g of groups) ex.push(multiEx(judg.filter((x) => `${x.block}.${x.unit}` === g)));
  for (const it of shuffle(of('q')).slice(0, 3 * k)) ex.push(factEx(C, it));
  ex.push(...mapQuiz(node.kind === 'final' ? mapsOfBlock.all() : mapsOfBlock(node.block), node.kind === 'final' ? 4 : 1));
  return shuffle(ex.filter(Boolean));
}
function mix(ex) {
  const head = ex.filter((e) => e && e.type === 'timeline');
  return [...head, ...shuffle(ex.filter((e) => e && !head.includes(e)))];
}
function weakFirst(items, p) {
  const score = (it) => { const s = p.srs[it.id]; return s ? -s.b + (s.d <= today() ? 3 : 0) + Math.random() : 2 + Math.random(); };
  return [...items].sort((a, b) => score(b) - score(a));
}

/** Тренировки вне пути: повторение по интервалам, даты, понятия блока. */
function buildPractice(C, p, what) {
  const ex = [];
  if (what === 'due') {
    for (const it of shuffle(srsDue(C, p)).slice(0, 20)) ex.push(factEx(C, it, it.kind === 'date' ? pick(['ev2y', 'y2ev', 'type']) : it.kind === 'term' ? pick(['n2i', 'i2n', 'type']) : undefined));
    return { ex, title: 'Повторение' };
  }
  if (what === 'maps' || what.startsWith('map-')) {
    const all = mapsOfBlock.all();
    const ms = what === 'maps' ? shuffle(all.slice()).slice(0, 4) : all.filter((m) => `map-${m.id}` === what);
    for (const m of ms) ex.push(...mapExercises(m, { study: what !== 'maps', n: what === 'maps' ? 3 : 8 }));
    return { ex, title: ms.length === 1 ? `Карта · ${ms[0].title}` : 'Карты и схемы' };
  }
  if (what === 'confuse') return { ex: [], confuse: true, title: 'Часто путают' };
  const m = what.match(/^(dates|terms|persons|culture|judg)(?:-(\d+))?$/);
  if (!m) return { ex, title: '' };
  const kind = KIND_OF[m[1]], b = m[2] ? Number(m[2]) : 0;
  const pool = C.items.filter((x) => x.kind === kind && (!b || x.block === b));
  const blockT = b ? C.blocks.find((x) => x.n === b)?.title : 'весь курс';
  if (kind === 'judg') {
    const units = shuffle([...new Set(pool.map((x) => `${x.block}.${x.unit}`))]).slice(0, 8);
    for (const u of units) ex.push(multiEx(pool.filter((x) => `${x.block}.${x.unit}` === u)));
    return { ex: ex.filter(Boolean), title: `Суждения · ${blockT}` };
  }
  const items = weakFirst(pool, p).slice(0, 16);
  for (const it of items) ex.push(factEx(C, it, kind === 'date' ? pick(['ev2y', 'y2ev', 'type']) : kind === 'term' ? pick(['n2i', 'i2n', 'type']) : undefined));
  if (kind === 'date') ex.push(orderEx(pool), orderEx(pool));
  ex.push(matchEx(items));
  return { ex: shuffle(ex.filter(Boolean)), title: `${{ date: 'Даты', person: 'Личности', term: 'Понятия', culture: 'Культура' }[kind]} · ${blockT}` };
}

/* ================================================================ отрисовка упражнений */
function choice(host, ctx, e, multi = false) {
  host.innerHTML = `<p class="cz-label">${e.label}</p>${e.prompt || ''}${multi ? '<p class="eg-hint">Верных может быть несколько</p>' : ''}
    <div class="cz-opts ${e.cls || ''}">${e.opts.map((o, i) => `<button class="cz-opt" data-i="${i}" ${multi ? 'aria-pressed="false"' : ''}><span class="cz-key">${i + 1}</span>${o.html}</button>`).join('')}</div>`;
  const btns = $$('[data-i]', host);
  let chosen = null;
  btns.forEach((b) => (b.onclick = () => {
    haptic('tap');
    if (multi) {
      const on = !b.classList.contains('sel');
      b.classList.toggle('sel', on);
      b.setAttribute('aria-pressed', on);
      ctx.ready(btns.some((x) => x.classList.contains('sel')));
      return;
    }
    btns.forEach((x) => x.classList.remove('sel'));
    b.classList.add('sel');
    chosen = e.opts[b.dataset.i];
    ctx.ready(true);
  }));
  ctx.keys = (n) => { if (btns[n]) btns[n].click(); };
  return {
    check() {
      btns.forEach((b) => (b.disabled = true));
      if (multi) {
        let ok = true;
        btns.forEach((b) => {
          const o = e.opts[b.dataset.i], sel = b.classList.contains('sel');
          if (o.ok && sel) b.classList.add('ok');
          else if (o.ok) { b.classList.add('miss'); ok = false; } else if (sel) { b.classList.add('bad'); ok = false; }
        });
        return { ok, right: ok ? '' : 'Верные суждения отмечены зелёным.' };
      }
      btns.forEach((b) => { const o = e.opts[b.dataset.i]; if (o.ok) b.classList.add('ok'); else if (b.classList.contains('sel')) b.classList.add('bad'); });
      return { ok: !!(chosen && chosen.ok), right: e.right };
    },
  };
}

const RENDER = {
  picName(host, ctx, e) { return choice(host, ctx, { ...e, prompt: figure(e.im, 'Иллюстрация к заданию', 'eg-quiz-fig') }); },
  namePic(host, ctx, e) { return choice(host, ctx, { ...e, cls: 'pics' }); },
  learn(host, ctx, e, K) {
    const c = e.card;
    host.innerHTML = `<div class="cz-learn eg-learn">
      <div class="cz-learn-head">${mascot(K.who, 'idle', 'sm')}<div class="cz-bubble-say"><p class="cz-learn-k">${esc(e.unit)}</p><h2>${esc(c.t)}</h2></div></div>
      <div class="eg-text">${md(c.text)}</div></div>`;
    ctx.ready(true, 'Понятно');
    return { check: () => ({ ok: true, silent: true }) };
  },
  fact(host, ctx, e) {
    const it = e.it;
    const icon = { person: 'user', term: 'book', culture: 'image' }[it.kind];
    host.innerHTML = `<p class="cz-label">Новый факт</p>
      <div class="eg-fact ${it.kind}"><span class="eg-fact-k">${ic(icon)}${kindName[it.kind]}${it.type ? ` · ${esc(it.type)}` : ''}</span>
        ${cachedImage(it) ? figure(cachedImage(it), factText(it), 'eg-fact-fig') : ''}
        <div class="eg-fact-t">${esc(factText(it))}</div><div class="eg-fact-i">${esc(factInfo(it))}</div>
        ${it.hint ? `<div class="eg-fact-h">${ic('bulb')}<span>${esc(it.hint)}</span></div>` : ''}</div>`;
    ctx.ready(true, 'Запомнил');
    return { check: () => ({ ok: true, silent: true }) };
  },
  timeline(host, ctx, e) {
    const items = [...e.items].sort((a, b) => a.yn - b.yn);
    host.innerHTML = `<p class="cz-label">${esc(e.label)}</p>
      <ol class="eg-timeline">${items.map((d) => `<li><b class="eg-tl-y">${esc(d.y)}</b><div><span>${esc(d.ev)}</span>${d.hint ? `<small>${esc(d.hint)}</small>` : ''}</div></li>`).join('')}</ol>
      <p class="eg-hint">Прочитайте вслух каждую дату с событием. Дальше спросим.</p>`;
    ctx.ready(true, 'Запомнил');
    return { check: () => ({ ok: true, silent: true }) };
  },
  mcq(host, ctx, e) { return choice(host, ctx, e); },
  multi(host, ctx, e) {
    e.opts = e.items.map((x) => opt(esc(x.s), x.ok));
    const r = choice(host, ctx, { ...e, opts: e.opts, cls: 'multi' }, true);
    return { check() { const res = r.check(); const why = e.items.filter((x) => x.why).map((x) => `<li>${esc(x.why)}</li>`).join(''); return { ...res, right: res.right + (why && !res.ok ? `<ul class="eg-why">${why}</ul>` : '') }; } };
  },
  type(host, ctx, e) {
    host.innerHTML = `<p class="cz-label">${e.label}</p>${e.prompt}
      <input class="eg-input${e.numeric ? ' num' : ''}" data-in ${e.numeric ? 'inputmode="numeric" maxlength="4"' : 'autocapitalize="off"'} autocomplete="off" spellcheck="false" placeholder="${e.numeric ? 'Год' : 'Ответ'}" aria-label="Ответ">`;
    const inp = $('[data-in]', host);
    inp.oninput = () => ctx.ready(inp.value.trim().length > 0);
    inp.onkeydown = (ev) => { if (ev.key === 'Enter' && inp.value.trim()) { ev.preventDefault(); ev.stopPropagation(); ctx.submit(); } };
    setTimeout(() => inp.focus({ preventScroll: true }), 60);
    return {
      check() {
        inp.disabled = true;
        const v = inp.value.trim();
        const r = e.numeric ? { correct: v.replace(/\D/g, '') === e.answer, almost: false } : checkAnswer(v, e.answer);
        inp.classList.add(r.correct ? 'ok' : 'bad');
        return { ok: r.correct, right: (r.almost ? 'Засчитано, но проверьте написание. ' : '') + e.right };
      },
    };
  },
  order(host, ctx, e) {
    const right = [...e.items].sort((a, b) => a.yn - b.yn);
    host.innerHTML = `<p class="cz-label">${e.label}</p><div class="eg-order" data-answer></div>
      <div class="eg-bank" data-bank>${shuffle(e.items).map((d) => `<button class="cz-opt eg-ev" data-id="${d.id}">${esc(d.ev)}</button>`).join('')}</div>`;
    const ans = $('[data-answer]', host), chosen = [];
    const redraw = () => {
      ans.innerHTML = chosen.map((d, i) => `<button class="cz-opt eg-ev in" data-a="${d.id}"><span class="eg-n">${i + 1}</span>${esc(d.ev)}</button>`).join('') || '<p class="eg-hint">Нажимайте на события по порядку</p>';
      $$('[data-id]', host).forEach((b) => (b.hidden = chosen.some((d) => d.id === b.dataset.id)));
      $$('[data-a]', ans).forEach((b) => (b.onclick = () => { chosen.splice(chosen.findIndex((d) => d.id === b.dataset.a), 1); redraw(); }));
      ctx.ready(chosen.length === e.items.length);
    };
    $$('[data-id]', host).forEach((b) => (b.onclick = () => { haptic('tap'); chosen.push(e.items.find((d) => d.id === b.dataset.id)); redraw(); }));
    redraw();
    return {
      check() {
        $$('button', host).forEach((b) => (b.disabled = true));
        const ok = chosen.every((d, i) => d.yn === right[i].yn);
        $$('[data-a]', ans).forEach((b, i) => b.classList.add(chosen[i].yn === right[i].yn ? 'ok' : 'bad'));
        return { ok, right: right.map((d) => `<b>${esc(d.y)}</b> ${esc(d.ev)}`).join('<br>') };
      },
    };
  },
  match(host, ctx, e) {
    const L = (it) => (e.dates ? it.y : factText(it)), R = (it) => (e.dates ? it.ev : factInfo(it));
    const left = shuffle(e.ws), rightCol = shuffle(e.ws);
    host.innerHTML = `<p class="cz-label">${e.label}</p><div class="cz-match eg-match${e.dates ? ' dates' : ''}">
      <div>${left.map((w) => `<button class="cz-opt" data-l="${w.id}">${esc(L(w))}</button>`).join('')}</div>
      <div>${rightCol.map((w) => `<button class="cz-opt small" data-r="${w.id}">${esc(R(w))}</button>`).join('')}</div></div>`;
    let sel = null, left2 = e.ws.length, misses = 0;
    ctx.keys = null;
    $$('[data-l]', host).forEach((b) => (b.onclick = () => { if (b.disabled) return; $$('[data-l]', host).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); sel = b; haptic('tap'); }));
    $$('[data-r]', host).forEach((b) => (b.onclick = () => {
      if (b.disabled || !sel) return;
      if (b.dataset.r === sel.dataset.l) {
        [b, sel].forEach((x) => { x.classList.remove('sel'); x.classList.add('ok'); x.disabled = true; });
        sel = null;
        haptic('tap');
        if (--left2 === 0) setTimeout(() => ctx.done(misses === 0), 250);
      } else {
        misses++;
        haptic('bad');
        [b, sel].forEach((x) => { x.classList.add('bad'); setTimeout(() => x.classList.remove('bad'), 450); });
      }
    }));
    return { check: () => ({ ok: misses === 0, right: '' }) };
  },
};

Object.assign(RENDER, mapRenderers(choice));

/* ================================================================ картинки в заданиях */
/** Задание «что изображено»: картинка и четыре названия того же вида (культура той же категории). */
function picNameEx(C, it, im, pool, tip) {
  const same = (pool || C.items.filter((x) => x.kind === it.kind && x !== it && (it.kind !== 'culture' || !it.type || x.type === it.type)));
  const near = shuffle(same.filter((x) => x !== it && x.block === it.block)), far = shuffle(same.filter((x) => x !== it && x.block !== it.block));
  const alt = [...new Map([...near, ...far].map((x) => [x.name, x])).values()].filter((x) => x.name !== it.name).slice(0, 3);
  if (alt.length < 2) return null;
  const label = tip ? 'Часто путают: что изображено?' : it.kind === 'person' ? 'Кто изображён на портрете?' : 'Какой памятник культуры изображён?';
  return { type: 'picName', it, im, label, opts: shuffle([opt(esc(it.name), true), ...alt.map((x) => opt(esc(x.name), false))]),
    right: `<b>${esc(it.name)}</b>: ${esc(it.info)}${tip ? `<br><span class="muted">${esc(tip)}</span>` : ''}` };
}
/** Обратное задание: название и четыре картинки. */
function namePicEx(it, im, alts) {
  if (alts.length < 3) return null;
  const cell = (x, y, ok) => opt(`<img src="${esc(y.src)}" alt="Вариант" loading="lazy">`, ok);
  return { type: 'namePic', it, label: `Где ${it.kind === 'person' ? 'портрет' : 'изображение'}: ${esc(it.name)}?`, prompt: `<div class="eg-q">${esc(it.info)}</div>`,
    opts: shuffle([cell(it, im, true), ...alts.slice(0, 3).map((a) => cell(a.it, a.im, false))]), right: `<b>${esc(it.name)}</b>: ${esc(it.info)}` };
}
/**
 * Добавляет в урок задания по картинкам. Картинки грузятся из Википедии; если сеть не дала их
 * за несколько секунд, урок идёт без них.
 */
async function addPictures(C, ex, { node, practice, confuse }) {
  let want = [];
  if (confuse) want = C.confuse.flatMap((g) => g.items);
  else if (node && node.kind === 'drill') want = node.items.filter(hasPicture);
  else if (node && node.kind === 'culture') want = shuffle(C.items.filter((x) => x.block === node.block && x.kind === 'culture')).slice(0, 10);
  else if (node && (node.kind === 'exam' || node.kind === 'final')) want = shuffle(C.items.filter((x) => (node.kind === 'final' || x.block === node.block) && x.kind === 'culture')).slice(0, node.kind === 'final' ? 8 : 4);
  else if (practice && practice.what && /^(culture|persons)/.test(practice.what)) want = ex.map((e) => e.it).filter(hasPicture).slice(0, 10);
  if (!want.length) return ex;
  const got = await withPictures(want, 480, confuse ? 6000 : 3500);
  if (!got.length) return ex;
  const out = ex.slice();
  if (confuse) {
    for (const g of shuffle(C.confuse.slice())) {
      for (const it of shuffle(g.items.slice()).slice(0, 2)) {
        const hit = got.find((x) => x.it === it);
        if (hit) out.push(picNameEx(C, it, hit.im, g.items, g.tip));
      }
    }
    return out.filter(Boolean);
  }
  const add = [];
  for (const { it, im } of got.slice(0, node && node.kind === 'drill' ? 4 : 5)) add.push(picNameEx(C, it, im));
  if (got.length >= 4) { const [a, ...rest] = shuffle(got.slice()); add.push(namePicEx(a.it, a.im, rest.filter((x) => x.it.kind === a.it.kind))); }
  // в уроке картинки идут после карточки «новый факт», в остальных — вперемешку
  if (node && node.kind === 'drill') return [...out, ...add.filter(Boolean)];
  return shuffle([...out, ...add.filter(Boolean)]);
}

/* ================================================================ плеер */
function playSession(app, K, C, { node, exercises, practice, title }) {
  const key = C.key;
  const home = `#/ege/${key}`;
  let p = load(key);
  const exam = node && (node.kind === 'exam' || node.kind === 'final');
  const queue = exercises.filter(Boolean);
  let total = queue.length, doneCount = 0, combo = 0, maxCombo = 0, right = 0, wrongN = 0, answers = 0;
  const started = Date.now();
  const retried = new Map();
  const seen = new Set();
  let cur = null, ctx = null, phase = 'answer', pendingCel = 0;
  loadSfx();

  document.body.classList.add('cz-playing');
  app.innerHTML = `<div class="cz-play eg-play">
    <div class="cz-top"><button class="cz-x" data-quit title="Выйти" aria-label="Выйти">${ic('close')}</button>
      <div class="cz-bar" role="progressbar" aria-label="Прогресс урока"><span></span></div>
      <span class="cz-combo" data-combo aria-live="polite"></span></div>
    <div class="cz-ex" data-ex></div>
    <div class="cz-foot" data-foot><div class="cz-foot-in"><div class="cz-fb" data-fb aria-live="polite"></div>
      <button class="cz-check" data-check disabled>Проверить</button></div></div></div>`;
  const exHost = $('[data-ex]', app), foot = $('[data-foot]', app), fb = $('[data-fb]', app), btn = $('[data-check]', app);
  $('[data-quit]', app).onclick = () => {
    if (doneCount > 1 && !window.confirm('Выйти из урока? Прогресс этого урока не сохранится.')) return;
    go(practice ? `${home}/ref` : `${home}?at=${node.id}`);
  };
  const bar = () => {
    fillBar($('.cz-bar', app), (doneCount / total) * 100, combo);
    const cb = $('[data-combo]', app);
    const html = combo >= 2 ? `${ic('flame')}<b>${combo}</b>` : '';
    if (cb.innerHTML !== html) { cb.innerHTML = html; cb.classList.remove('pop'); void cb.offsetWidth; if (html) cb.classList.add('pop'); }
    cb.classList.toggle('hot', combo >= 5);
  };

  function next() {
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
      done(ok) { result(ok, ''); },
      submit() { if (!btn.disabled) btn.click(); },
    };
    bar();
    exHost.classList.remove('in'); void exHost.offsetWidth; exHost.classList.add('in');
    window.scrollTo(0, 0);
    ctx.handle = RENDER[cur.type](exHost, ctx, cur, K);
  }
  function check() {
    if (!ctx.handle) return;
    const res = ctx.handle.check();
    result(res.ok, res.right, res.silent);
  }
  function result(ok, rightHtml, silent) {
    if (phase !== 'answer') return;
    phase = 'result';
    doneCount++;
    if (silent) { bar(); return next(); }
    answers++;
    if (cur.it && !seen.has(cur.it.id)) { seen.add(cur.it.id); srsAnswer(p, cur.it, ok); }
    if (cur.type === 'match' && cur.ws) for (const w of cur.ws) if (!seen.has(w.id)) { seen.add(w.id); srsAnswer(p, w, ok); }
    if (ok) { right++; combo++; maxCombo = Math.max(maxCombo, combo); } else { wrongN++; combo = 0; }
    if (!ok && !exam) {
      // ошибку повторим в конце урока, не больше двух раз
      const k = JSON.stringify([cur.type, cur.it?.id, cur.card?.t, (cur.items || cur.ws || []).map((x) => x.id)]);
      const tries = retried.get(k) || 0;
      if (tries < 2) { retried.set(k, tries + 1); queue.push(regenerate(cur)); total++; }
    }
    save(key, p);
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
    fb.innerHTML = `${mascot(K.who, ok ? 'happy' : 'sad', 'fb')}<div class="cz-fb-body">${ok
      ? `<div class="cz-fb-title">${praise}</div>${rightHtml ? `<div class="cz-fb-text">${rightHtml}</div>` : ''}`
      : `<div class="cz-fb-title">${cur.type === 'match' ? 'Почти получилось' : cur.type === 'multi' ? 'Не все суждения' : 'Правильный ответ'}</div><div class="cz-fb-text">${rightHtml || ''}</div>`}</div>`;
    btn.textContent = ok ? 'Дальше' : 'Понятно';
    btn.disabled = false;
    btn.focus({ preventScroll: true });
  }
  function regenerate(e) {
    if (e.it) return factEx(C, e.it, e.type === 'type' ? 'type' : undefined);
    if (e.type === 'multi') return { ...e, items: shuffle(e.items) };
    if (e.type === 'order') return orderEx(e.items) || { ...e };
    if (e.type === 'match') return matchEx(e.ws) || { ...e };
    return { ...e, opts: e.opts ? shuffle(e.opts) : e.opts };
  }

  async function finish() {
    document.body.classList.remove('cz-playing');
    document.removeEventListener('keydown', onKey);
    p = load(key);
    const graded = right + wrongN;
    const acc = graded ? Math.round((right / graded) * 100) : 100;
    const passed = !exam || acc >= PASS * 100;
    let xp = practice ? 5 : node.kind === 'final' ? 40 : node.kind === 'exam' ? 20 : 10;
    if (!wrongN && graded) xp += 5;
    xp += Math.floor(maxCombo / 5) * 2;
    if (!passed) xp = 5;
    const aw = award(p, xp);
    if (!practice) {
      if (passed) p.done[node.id] = (p.done[node.id] || 0) + 1;
      if (exam) p.best[node.id] = Math.max(p.best[node.id] || 0, acc);
    }
    save(key, p);
    push(key, p, answers);
    const secs = Math.round((Date.now() - started) / 1000);
    const nx = !practice && nextNode(C, p);
    const back = practice ? `${home}/ref` : home + (nx ? `?at=${nx.id}` : '');
    const perfect = !wrongN && graded >= 3;
    const head = practice ? (title || 'Тренировка окончена!') : exam ? (passed ? (node.kind === 'final' ? 'Пробник сдан!' : 'Контрольная сдана!') : 'Нужно ещё немного')
      : node.kind === 'theory' || node.kind === 'intro' ? 'Теория пройдена!' : 'Урок пройден!';
    const sub = exam ? `${right} из ${graded} верно. ${passed ? (acc >= 90 ? 'Уровень высокого балла.' : 'Для зачёта нужно 60%, у вас получилось.') : 'Для зачёта нужно 60% верных ответов. Повторите тему и попробуйте снова.'}`
      : 'Каждое занятие приближает к высокому баллу.';
    app.innerHTML = `<div class="cz-end intro">
      <div class="cz-end-hero">${mascot(K.who, passed ? 'star' : 'think', 'xl')}</div>
      <h1>${perfect ? 'Идеально!' : head}</h1>
      <p class="${perfect ? 'cz-perfect' : 'muted'}">${perfect && !exam ? `${ic('star')} Без единой ошибки` : esc(sub)}</p>
      <div class="cz-stats">
        <div class="cz-stat xp"><b>Опыт</b><span>${ic('bolt')}<i data-count="${xp}">0</i></span></div>
        <div class="cz-stat acc"><b>${acc >= 90 ? 'Отлично' : acc >= 70 ? 'Хорошо' : 'Точность'}</b><span>${ic('target')}<i data-count="${acc}" data-suffix="%">0</i></span></div>
        <div class="cz-stat time"><b>${secs < 120 ? 'Быстро' : 'Время'}</b><span>${ic('clock')}<i>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</i></span></div>
      </div>
      ${maxCombo >= 5 ? `<p class="muted">Лучшая серия ответов: ${maxCombo} подряд</p>` : ''}
      <div class="cz-end-btns">${!passed ? `<a class="cz-btn ghost" href="#/ege/${key}/play/${node.id}">${ic('replay')} Пересдать</a>` : ''}<button class="cz-btn" data-go>Продолжить</button></div></div>`;
    const endEl = $('.cz-end', app);
    if (passed) await lessonIntro({ who: K.who, title: perfect ? 'Идеально!' : head, perfect, target: $('.cz-end-hero .bao', app) });
    if (!endEl.isConnected) return;
    endEl.classList.remove('intro');
    endEl.classList.add('reveal');
    if (passed) { const hero = $('.cz-end-hero', app).getBoundingClientRect(); confetti(hero.left + hero.width / 2, hero.top + hero.height / 2); }
    $$('.cz-stat', app).forEach((st, i) => setTimeout(() => { st.classList.add('in'); sfx('tap'); haptic('tap'); countUp(st); }, 260 + i * 240));
    if (passed) setTimeout(() => { sfx('win'); haptic('win'); }, 260 + 3 * 240);
    $('[data-go]', app).focus({ preventScroll: true });
    const screens = [];
    if (aw.firstToday) screens.push(() => streakScreen(K, p, aw.freezeEarned));
    if (aw.goalHit) screens.push(() => goalScreen(K, p));
    const step = () => {
      const s = screens.shift();
      if (!s) return go(back);
      app.innerHTML = s();
      $('[data-go]', app).onclick = step;
      $('[data-go]', app).focus({ preventScroll: true });
    };
    $('[data-go]', app).onclick = step;
  }

  btn.onclick = () => {
    if (phase === 'answer') return check();
    if (pendingCel) { pendingCel = 0; phase = 'cel'; return flyBy({ who: pick(['raccoon', 'turtle', 'dragon']), bonus: 2, host: exHost }).then(next); }
    if (phase === 'result') next();
  };
  const onKey = (ev) => {
    if (ev.target.closest && ev.target.closest('input, textarea')) return;
    if (ev.key === 'Enter') { ev.preventDefault(); if (!btn.disabled) btn.click(); }
    else if (phase === 'answer' && /^[1-9]$/.test(ev.key) && ctx.keys) ctx.keys(Number(ev.key) - 1);
  };
  document.addEventListener('keydown', onKey);
  next();
  return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('cz-playing'); };
}

function countUp(root) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  $$('[data-count]', root).forEach((el) => {
    const to = Number(el.dataset.count), suf = el.dataset.suffix || '';
    if (reduce) { el.textContent = to + suf; return; }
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
function streakScreen(K, p, freezeEarned) {
  sfx('streak'); haptic('streak');
  return `<div class="cz-end">
    <div class="cz-streak-big">${ic('flame')}<span>${p.streak.count}</span></div>
    <h1>${plural(p.streak.count, 'день', 'дня', 'дней')} подряд!</h1>
    <div class="cz-week">${weekHtml(p)}</div>
    ${freezeEarned ? `<div class="cz-freeze-got">${ic('ice')}<div><b>Новая заморозка</b><span>Неделя без пропусков. Если пропустите день, серия не сгорит.</span></div></div>` : ''}
    <div class="cz-say-row">${mascot(K.who, 'happy', 'md')}<p class="cz-bubble-say">Понемногу каждый день работает лучше, чем всё за неделю до экзамена.</p></div>
    <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
}
function goalScreen(K, p) {
  const g = goalOf(p);
  setTimeout(() => { sfx('combo'); haptic('combo'); confetti(); }, 300);
  return `<div class="cz-end goal">
    <div class="cz-end-hero">${mascot('dragon', 'cheer', 'xl')}</div>
    <h1>Цель дня выполнена!</h1><p class="muted">${g} XP за сегодня. Завтра продолжим.</p>
    <div class="cz-end-btns"><button class="cz-btn" data-go>Продолжить</button></div></div>`;
}

/* ================================================================ страницы */
const skeleton = () => `<div class="cz-page has-rail" aria-busy="true"><div class="cz-rail"><div class="cz-skel hello"></div></div><div class="cz-col"><div class="cz-skel bar"></div>
  <div class="cz-skel unit"></div>${'<div class="cz-skel node"></div>'.repeat(4)}</div></div>`;
const colorOf = (n) => `c${n % 5}`;
const dueCard = (key, n) => `<a class="cz-due" href="#/ege/${key}/train/due"><span class="cz-due-ic">${ic('repeat')}</span>
  <span class="cz-due-t"><b>Пора повторить</b><span>${plural(n, 'факт ждёт', 'факта ждут', 'фактов ждут')} повторения</span></span><span class="cz-due-go cz-btn small">Повторить</span><span class="cz-due-arr">${ic('next')}</span></a>`;

function openSettings(key, p, redraw) {
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop';
  bg.innerHTML = `<div class="modal cz-modal"><h2>Настройки</h2>
    <label class="cz-switch"><input type="checkbox" data-s="sound" ${p.settings.sound ? 'checked' : ''}><span></span>Звуки ответов и награды</label>
    <label class="cz-switch"><input type="checkbox" data-s="haptics" ${p.settings.haptics !== false ? 'checked' : ''}><span></span>Вибрация</label>
    <hr><h3 class="cz-set-h">Цель дня</h3>
    <div class="cz-seg" role="radiogroup" aria-label="Цель дня">${GOALS.map(([xp, name]) => `<button role="radio" aria-checked="${xp === goalOf(p)}" class="${xp === goalOf(p) ? 'on' : ''}" data-goal="${xp}"><b>${xp}</b><span>${name}</span></button>`).join('')}</div>
    <p class="cz-set-note">Прогресс хранится в этом браузере и, если вы вошли, в аккаунте.</p>
    <hr>${commonSettingsHtml()}
    <hr><button class="btn danger-ghost" data-reset>Сбросить прогресс курса</button>
    <div class="row end"><button class="cz-btn small" data-close>Готово</button></div></div>`;
  document.body.append(bg);
  bindCommonSettings(bg, () => bg.remove());
  $$('[data-s]', bg).forEach((c) => (c.onchange = () => { p.settings[c.dataset.s] = c.checked; fxPrefs.sound = p.settings.sound !== false; fxPrefs.haptics = p.settings.haptics !== false; save(key, p); push(key, p); }));
  $$('[data-goal]', bg).forEach((b) => (b.onclick = () => {
    p.settings.goal = Number(b.dataset.goal); save(key, p); push(key, p);
    $$('[data-goal]', bg).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    sfx('tap'); haptic('tap');
  }));
  const close = () => { bg.remove(); redraw(); };
  $('[data-close]', bg).onclick = close;
  bg.onclick = (ev) => { if (ev.target === bg) close(); };
  $('[data-reset]', bg).onclick = () => {
    if (!window.confirm(`Сбросить весь прогресс курса «${EGE[key].title}»? Это нельзя отменить.`)) return;
    Object.assign(p, { ...blank(), settings: p.settings });
    save(key, p); push(key, p); close();
  };
}

const NODE_WHAT = {
  map: 'Исторические схемы: походы, сражения, города, как в заданиях 9–12',
  intro: 'Как устроен экзамен и как готовиться',
  theory: 'Короткие карточки теории и вопросы на понимание',
  drill: 'Новые факты и упражнения на них',
  dates: 'Все даты блока: когда, что раньше, впишите год',
  culture: 'Памятники культуры блока: авторы, годы, стили',
  exam: 'Задания по всему блоку без подсказок. Зачёт от 60%',
  final: 'Пробник по всему курсу. Зачёт от 60%',
};

export async function renderPath(app, route, key) {
  const K = EGE[key];
  if (!CACHE[key]) app.innerHTML = skeleton();
  const C = await loadCourse(key);
  let p = load(key);
  // На пути один блок. «Как готовиться» стоит в начале первого, итоговый пробник в конце последнего.
  const lastBlock = C.blocks[C.blocks.length - 1].n, main = C.blocks.filter((b) => !b.intro);
  const blockOf = (n) => (n.kind === 'final' ? lastBlock : Math.max(n.block, main[0].n));
  const view = pathView(`ege-${key}`, C.nodes, blockOf);
  if (C.byId.has(qv(route, 'at'))) view.set(blockOf(C.byId.get(qv(route, 'at'))));
  let aimed = ''; // к какому шагу уже прокрутили: ответ сервера перерисует путь, но с места не сдвинет
  const draw = () => {
    const whole = nextNode(C, p), vk = view.now(p, whole);
    const VB = main.find((b) => String(b.n) === vk), lvNodes = view.list(vk), nextB = main[main.indexOf(VB) + 1];
    const current = view.next(vk, p, whole);
    const lvDone = lvNodes.filter((n) => p.done[n.id]).length;
    const lastIdx = Math.max(-1, openIdx(C, p), ...C.nodes.filter((n) => p.done[n.id]).map((n) => n.index));
    const due = srsDue(C, p).length;
    const todayXp = p.days[today()] || 0;
    const doneCount = C.nodes.filter((n) => p.done[n.id]).length;
    const hello = !doneCount ? C.hello
      : !current && whole ? 'Блок пройден! Можно повторить его или идти дальше.'
      : !current ? 'Курс пройден! Повторяйте факты в разделе справочника и решайте пробник ещё раз.'
        : todayXp >= goalOf(p) ? 'Цель дня выполнена! Можно ещё немного.' : `Дальше: ${current.title}. Поехали?`;
    let html = `<div class="cz-page eg-page has-rail">
      <div class="cz-rail"><div class="cz-hello">${mascot(K.who, todayXp >= goalOf(p) ? 'happy' : 'idle', 'md')}
        <div class="cz-hello-body"><p class="cz-bubble-say">${esc(hello)}</p>
        ${current ? `<a class="cz-btn" href="#/ege/${key}/play/${current.id}">${doneCount ? 'Продолжить' : 'Начать курс'}</a>` : ''}</div></div>
      ${due ? dueCard(key, due) : ''}
      ${nyCount()}
      <div class="cz-goal${todayXp >= goalOf(p) ? ' met' : ''}"><div class="cz-goal-top"><b>Цель дня</b><span>${Math.min(todayXp, goalOf(p))} / ${goalOf(p)} XP</span></div>
        <div class="cz-meter"><span style="width:${Math.min(100, (todayXp / goalOf(p)) * 100)}%"></span></div>
        <div class="cz-goal-sub">${lvDone} из ${lvNodes.length} шагов блока</div></div>
      <a class="cz-rail-link" href="#/course/league">${ic('trophy')}<span><b>Недельная лига</b><small>Сравните свой опыт с другими</small></span>${ic('next')}</a></div><div class="cz-col">`;
    // Соседние темы разного цвета: пять цветов по кругу, начиная с цвета блока.
    const units = unitPath();
    let turn = VB.n;
    for (const b of VB === main[0] ? C.blocks.filter((x) => x.intro || x === VB) : [VB]) {
      html += `<h2 class="cz-section-title${turn === VB.n ? '' : ' cz-part'}">${b.intro ? '' : `Блок ${b.n}. `}${esc(b.title)}</h2>${b.sub ? `<p class="eg-block-sub">${esc(b.sub)}</p>` : ''}`;
      const groups = b.units.map((u) => ({ u, nodes: C.nodes.filter((x) => x.block === b.n && x.unit === u.n) }));
      const tail = C.nodes.filter((x) => x.block === b.n && x.unit === 0);
      if (tail.length) groups.push({ u: { n: 0, title: 'Итог блока' }, nodes: tail });
      for (const { u, nodes } of groups) {
        if (!nodes.length) continue;
        const done = nodes.filter((x) => p.done[x.id]).length;
        const tint = colorOf(turn++);
        html += `<section class="cz-unit-block">${units.start({
          color: tint, title: u.title, what: `${u.title}. Выбрать блок курса`,
          inner: `<span class="cz-unit-k">${b.intro ? 'Старт' : u.n ? `Тема ${b.n}.${u.n}` : `Блок ${b.n}`} · ${done}/${nodes.length}${ic('down', 'cz-unit-caret')}</span>
          <span class="cz-unit-t">${esc(u.title)}</span>`,
        })}<div class="cz-path">`;
        nodes.forEach((nd, i) => {
          const off = Math.round(Math.sin((i * Math.PI) / 2.6) * 56);
          const isDone = !!p.done[nd.id], isCur = current && nd.id === current.id, locked = !isDone && !isCur && nd.index > lastIdx;
          const best = p.best[nd.id];
          html += `<div class="cz-node-wrap" style="--off:${off}px">
            ${isCur ? '<div class="cz-start">Начать</div>' : ''}
            <button class="cz-node ${nd.kind === 'final' ? 'exam' : nd.kind} ${tint}${isDone ? ' done' : ''}${isCur ? ' cur' : ''}${locked ? ' lock' : ''}" data-node="${nd.id}" id="n-${nd.id}" aria-label="${esc(nd.title)}${locked ? ', ещё не пройден' : ''}">
              ${ic(locked ? 'lock' : isDone && !['exam', 'final'].includes(nd.kind) ? 'check' : KIND_IC[nd.kind])}</button>
            ${isCur ? `<div class="cz-node-label">${esc(nd.title)}</div>` : best ? `<div class="eg-best">${best}%</div>` : ''}</div>`;
        });
        html += '</div></section>';
      }
    }
    const fin = C.byId.get('final');
    if (nextB) html += nextLevelBtn(nextB.n, `Блок ${nextB.n}. ${nextB.title}`);
    else html += `<section class="cz-unit-block">${units.start({
      color: colorOf(turn), title: 'Итоговый пробник', what: 'Итоговый пробник. Выбрать блок курса',
      inner: `<span class="cz-unit-k">Финиш${ic('down', 'cz-unit-caret')}</span><span class="cz-unit-t">Итоговый пробник по всему курсу</span>`,
    })}
      <div class="cz-path"><div class="cz-node-wrap" style="--off:0px">${current && current.id === 'final' ? '<div class="cz-start">Начать</div>' : ''}
      <button class="cz-node exam ${colorOf(turn)}${p.done.final ? ' done' : ''}${current && current.id === 'final' ? ' cur' : ''}" data-node="final" id="n-final" aria-label="${esc(fin.title)}">${ic('trophy')}</button>
      ${p.best.final ? `<div class="eg-best">${p.best.final}%</div>` : ''}</div></div></section>`;
    html += `<p class="cz-foot-note">${esc(C.note || '')}</p></div></div>`;
    app.innerHTML = html;
    $$('[data-node]', app).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); openNode(b.dataset.node); }));
    units.pin(app, pickBlock);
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
    setCourse(key, { onSettings: () => openSettings(key, p, draw), info: { label: 'ЕГЭ', from: 'Старт', to: '100', pct: (doneCount / C.nodes.length) * 100 } });
    const nb = $('[data-to-level]', app);
    if (nb) nb.onclick = () => openBlock(nb.dataset.toLevel);
    const target = qv(route, 'at') || (current && current.id);
    const el = target && document.getElementById('n-' + target);
    if (el && aimed !== target && (qv(route, 'at') || lvDone)) { aimed = target; requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); }
  };
  /** Показать на пути другой блок. */
  function openBlock(k) {
    view.set(k, p);
    if (qv(route, 'at')) { history.replaceState(null, '', `#/ege/${key}`); route = { ...route, query: new URLSearchParams() }; }
    draw();
    scrollToLevel(view.list(k), p, nextNode(C, p));
  }
  /** Нажали на плашку темы: список блоков курса. */
  function pickBlock() {
    const vk = view.now(p, nextNode(C, p));
    openLevels({
      title: 'Блоки курса',
      items: main.map((b) => {
        const ns = view.list(b.n);
        return { key: b.n, badge: b.n, color: colorOf(b.n), title: b.title, sub: b.sub || '', done: ns.filter((n) => p.done[n.id]).length, total: ns.length, cur: String(b.n) === vk };
      }),
      onPick: openBlock,
    });
  }
  function openNode(id) {
    const nd = C.byId.get(id);
    const old = $('.cz-pop-node', app);
    if (old) { const same = old.dataset.id === id; old.remove(); if (same) return; }
    const pop = document.createElement('div');
    pop.className = `cz-pop-node ${nodeTint(id)}`;
    pop.dataset.id = id;
    const what = nd.kind === 'drill' ? `${nd.items.length ? plural(nd.items.length, 'факт', 'факта', 'фактов') : ''}${nd.judg.length ? `${nd.items.length ? ' и ' : ''}суждения` : ''}: ${nd.items.slice(0, 3).map((x) => (x.kind === 'date' ? x.y : factText(x))).join(', ')}${nd.items.length > 3 ? '…' : ''}` : NODE_WHAT[nd.kind];
    const xp = nd.kind === 'final' ? 40 : nd.kind === 'exam' ? 20 : 10;
    pop.innerHTML = `<b>${esc(nd.title)}</b><p>${esc(what)}</p>${p.best[id] ? `<p>Лучший результат: ${p.best[id]}%</p>` : ''}<a class="cz-btn small" href="#/ege/${key}/play/${id}">${p.done[id] ? 'Повторить' : 'Начать'} · +${xp} XP</a>`;
    document.getElementById('n-' + id).parentElement.append(pop);
    setTimeout(() => document.addEventListener('click', function close(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', close); } }), 0);
  }
  draw();
  if (state.user) { p = await pull(key, p); draw(); }
}

/* ---------------------------------------------------------------- карточки */
/** Слова и термины курса, которые можно учить карточками. Суждения и вопросы сюда не подходят. */
const isCard = (it) => SRS_KINDS.has(it.kind);
const seen = (p, it) => !!(p.srs[it.id] || p.cards[it.id]);
const wholeName = (k, name) => `${k === 'culture' ? 'Вся' : 'Все'} ${name.toLowerCase()}`;
const KIND_ICON = { dates: 'clock', persons: 'user', terms: 'book', culture: 'image' };
const FILTERS = [['dates', 'Даты'], ['persons', 'Личности'], ['terms', 'Понятия'], ['culture', 'Культура']];
/** Набор: 3 — весь блок, 3-dates — даты блока, all — всё пройденное, again — «Ещё учу». */
function deckOf(C, p, scope) {
  if (scope === 'again') return { title: 'Ещё учу', items: C.items.filter((it) => isCard(it) && p.cards[it.id] < 0) };
  if (scope === 'all') return { title: 'Всё пройденное', items: C.items.filter((it) => isCard(it) && seen(p, it)) };
  const whole = FILTERS.find(([k]) => k === scope);
  if (whole) return { title: wholeName(...whole), items: C.items.filter((it) => isCard(it) && it.kind === KIND_OF[scope]) };
  const m = scope.match(/^(\d+)(?:-(dates|persons|terms|culture))?$/);
  const b = m && C.blocks.find((x) => x.n === Number(m[1]));
  if (!b) return null;
  const items = C.items.filter((it) => it.block === b.n && isCard(it));
  const kinds = FILTERS.map(([k, name]) => [k, name, items.filter((it) => it.kind === KIND_OF[k]).length]).filter((x) => x[2]);
  return { title: b.title, items: m[2] ? items.filter((it) => it.kind === KIND_OF[m[2]]) : items,
    filters: kinds.length > 1 ? [['', 'Всё', items.length], ...kinds].map(([k, name, n]) => [`c-${C.key}-${b.n}${k ? `-${k}` : ''}`, name, n]) : null };
}
const cardFront = (it) => (it.kind === 'date' ? it.y : factText(it));
/** Чем длиннее текст, тем мельче: определение целиком помещается на карточке. */
const fit = (s) => (s.length > 150 ? ' xlong' : s.length > 60 ? ' long' : '');
export async function renderCards(app, route, key, scope) {
  const C = await loadCourse(key), p = load(key);
  const d = deckOf(C, p, scope);
  if (!d) throw new Error('Набор не найден');
  const known = (it) => p.cards[it.id] > 0;
  // Большой блок учим порциями: сначала то, что ещё не знаю.
  const words = [...shuffle(d.items.filter((it) => !known(it))), ...shuffle(d.items.filter(known))].slice(0, 30);
  if (!words.length) return go('#/cards');
  return playDeck(app, {
    words, title: d.title, noun: ['карточку', 'карточки', 'карточек'],
    beep: (k) => sfx(k === true ? 'ok' : k),
    home: `#/sets/c-${key}-${scope}`,
    again: scope === 'again' ? '#/cards' : `#/ege/${key}/cards/${scope}?r=${Date.now()}`,
    modes: (done) => deckModes(`c-${key}-${scope === 'again' && done ? 'all' : scope}`, { skip: ['flashcards'], voice: false, n: words.length }),
    front: (it) => `<span class="eg-fc-k">${kindName[it.kind]}</span><span class="eg-fc-w${fit(cardFront(it))}">${esc(cardFront(it))}</span>`,
    back: (it) => `<span class="cz-fc-py">${esc(cardFront(it))}</span><span class="cz-fc-ru${fit(factInfo(it))}">${esc(factInfo(it))}</span>`,
    rest: (it) => `<b>${esc(cardFront(it))}</b><span class="cz-vru">${esc(factInfo(it))}</span>`,
    hasVoice: () => false, say: () => {}, hush: () => {},
    known,
    mark: (it, ok) => { p.cards[it.id] = ok ? Date.now() : -Date.now(); srsAnswer(p, it, ok); save(key, p); },
    sync: (n) => push(key, p, n),
    finish: () => {
      const aw = award(p, 5);
      save(key, p);
      const screens = [];
      if (aw.firstToday) screens.push(() => streakScreen(EGE[key], p, aw.freezeEarned));
      if (aw.goalHit) screens.push(() => goalScreen(EGE[key], p));
      return screens;
    },
  });
}
const deckSent = {}, deckTimer = {};
/** Термины курса для «Карточек» и режимов изучения (см. decks.js). Ответ пишем термином: определения слишком длинные. */
export const deckSource = (key) => ({
  lang: 'ru', noun: ['карточка', 'карточки', 'карточек'], listTitle: 'Что внутри', ask: { answerWith: 'term' }, pk: '-ege',
  async deck(scope) {
    const C = await loadCourse(key), p = load(key);
    const d = deckOf(C, p, scope);
    return d && { title: d.title, filters: d.filters, words: d.items.map((it) => ({ key: it.id, term: cardFront(it), definition: factInfo(it), mark: p.cards[it.id] || 0 })), cards: `#/ege/${key}/cards/${scope}` };
  },
  /** Наборы на странице «Карточки»: всё пройденное, «Ещё учу», текущий блок и пройденные до него. */
  async rows() {
    const C = await loadCourse(key), p = load(key);
    const cards = C.items.filter(isCard), of = (b) => cards.filter((it) => it.block === b.n);
    const blocks = C.blocks.filter((b) => of(b).length);
    const cur = nextNode(C, p);
    const now = blocks.find((b) => cur && b.n === cur.block) || blocks[0];
    const past = blocks.filter((b) => b !== now && of(b).some((it) => seen(p, it))).reverse().slice(0, 5);
    const known = (its) => its.filter((it) => p.cards[it.id] > 0).length;
    const rows = [now, ...past].map((b) => ({ href: `#/sets/c-${key}-${b.n}`, badge: b.intro ? ic('cap') : b.n, color: colorOf(b.n), title: b.title, sub: plural(of(b).length, ...this.noun), done: known(of(b)), total: of(b).length }));
    const again = deckOf(C, p, 'again').items.length, all = deckOf(C, p, 'all').items;
    if (again) rows.unshift({ href: `#/sets/c-${key}-again`, badge: ic('replay'), color: 'c4', title: 'Ещё учу', sub: plural(again, 'карточка отложена', 'карточки отложены', 'карточек отложено') });
    if (all.length) rows.unshift({ href: `#/sets/c-${key}-all`, badge: ic('layers'), color: 'c1', title: 'Всё пройденное', sub: plural(all.length, ...this.noun), done: known(all), total: all.length });
    return { title: key === 'hist' ? 'История ЕГЭ' : 'Обществознание ЕГЭ', all: `#/cards/${key}`, allName: 'Все наборы', rows };
  },
  /** Готовые наборы по всему курсу: даты, личности и прочее целиком, потом блоки. */
  async ready() {
    const C = await loadCourse(key), p = load(key);
    const cards = C.items.filter(isCard), known = (its) => its.filter((it) => p.cards[it.id] > 0).length;
    const row = (scope, badge, color, title, its) => ({ href: `#/sets/c-${key}-${scope}`, badge, color, title, sub: plural(its.length, ...this.noun), done: known(its), total: its.length });
    const again = deckOf(C, p, 'again').items, all = deckOf(C, p, 'all').items;
    const top = [];
    if (again.length) top.push({ ...row('again', ic('replay'), 'c4', 'Ещё учу', again), done: 0, total: 0 });
    if (all.length) top.push(row('all', ic('layers'), 'c1', 'Всё пройденное', all));
    const kinds = FILTERS.map(([k, name], i) => [k, name, i, cards.filter((it) => it.kind === KIND_OF[k])]).filter((x) => x[3].length);
    const parts = [];
    if (kinds.length > 1) parts.push({ title: 'По видам', rows: kinds.map(([k, name, i, its]) => row(k, ic(KIND_ICON[k]), colorOf(i), wholeName(k, name), its)) });
    parts.push({ title: key === 'hist' ? 'По периодам' : 'По темам', rows: C.blocks.map((b) => [b, cards.filter((it) => it.block === b.n)]).filter((x) => x[1].length).map(([b, its]) => row(b.n, b.intro ? ic('cap') : b.n, colorOf(b.n), b.title, its)) });
    return { top, parts };
  },
  mark(items) {
    const p = load(key), C = CACHE[key];
    for (const { key: id, ok, sure } of items) {
      const it = C.byItem.get(id);
      if (!it) continue;
      if (sure || !ok || !(p.cards[id] > 0)) p.cards[id] = sure ? Date.now() : -Date.now();
      srsAnswer(p, it, ok);
    }
    p.deckN = (p.deckN || 0) + items.length;
    const xp = Math.floor(p.deckN / 10) * 5; // за каждые десять ответов в любом режиме
    p.deckN %= 10;
    if (xp) { award(p, xp); toast(`+${xp} XP`); }
    save(key, p);
    deckSent[key] = (deckSent[key] || 0) + items.length;
    clearTimeout(deckTimer[key]);
    deckTimer[key] = setTimeout(() => { push(key, load(key), deckSent[key]); deckSent[key] = 0; }, 1500);
  },
  async reset(keys) { const p = load(key); for (const k of keys) if (p.cards[k] > 0) p.cards[k] = -Date.now(); save(key, p); },
});

export async function renderPlay(app, route, key, id) {
  const C = await loadCourse(key);
  const node = C.byId.get(id);
  if (!node) return go(`#/ege/${key}`);
  if (key === 'hist') await loadMaps().catch(() => null);
  let exercises = buildSession(C, node, load(key));
  if (key === 'hist') { app.innerHTML = skeleton(); exercises = await addPictures(C, exercises, { node }); }
  return playSession(app, EGE[key], C, { node, exercises });
}
export async function renderTrain(app, route, key, what) {
  const C = await loadCourse(key);
  if (key === 'hist') await loadMaps().catch(() => null);
  let { ex, title, confuse } = buildPractice(C, load(key), what);
  if (key === 'hist' && (confuse || /^(culture|persons)/.test(what))) { app.innerHTML = skeleton(); ex = await addPictures(C, ex, { practice: { what }, confuse }); }
  if (confuse && !ex.length) { toast('Не удалось загрузить картинки. Проверьте интернет.'); return go(`#/ege/${key}/ref?k=culture`); }
  if (!ex.length) { toast(what === 'due' ? 'Повторять пока нечего' : 'Здесь пока нет заданий'); return go(`#/ege/${key}/ref`); }
  return playSession(app, EGE[key], C, { exercises: ex, practice: true, title });
}

/** Абзацы конспекта, где упоминается факт: так карточка даёт больше, чем одна строка. */
function notesFor(C, it) {
  const keys = [];
  if (it.kind === 'date') { const m = String(it.y).match(/\d{3,4}/); if (m) keys.push(m[0]); }
  const name = it.kind === 'date' ? '' : factText(it);
  if (it.kind === 'person') {
    const ws = name.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[А-ЯЁ][а-яё-]{3,}$/.test(w));
    if (ws.length) keys.push(ws[ws.length > 1 && /(ович|евич|ична|овна)$/.test(ws[1]) ? 0 : ws.length - 1].slice(0, 6));
  } else if (it.kind === 'culture') {
    const w = name.replace(/[«»]/g, '').split(/\s+/).filter((x) => x.length >= 4)[0];
    if (w) keys.push(w.slice(0, 6));
  } else if (it.kind === 'term') {
    keys.push(name.split(/[\s(]/)[0].slice(0, Math.max(5, Math.min(7, name.length - 2))));
  }
  if (!keys.length) return [];
  const re = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
  const out = [];
  const scan = (blocks) => {
    for (const b of blocks) for (const u of b.units) for (const card of u.cards || []) {
      for (const par of card.text.split('\n')) {
        if (out.length >= 3) return;
        if (re.test(par.replace(/\*\*/g, '')) && !out.some((o) => o.text === par)) out.push({ t: card.t, text: par });
      }
    }
  };
  scan(C.blocks.filter((b) => b.n === it.block));
  if (!out.length) scan(C.blocks.filter((b) => b.n !== it.block));
  return out;
}

const KIND_WORD = { date: 'Дата', person: 'Личность', term: 'Понятие', culture: 'Культура', judg: 'Суждение' };
/** Подробная карточка факта: шторка снизу на телефоне, окно на компьютере. */
export function openFact(C, key, it, p) {
  document.querySelectorAll('.eg-sheet-bg').forEach((x) => x.remove());
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop eg-sheet-bg';
  const b = C.blocks.find((x) => x.n === it.block);
  const u = b && b.units.find((x) => x.n === it.unit);
  const draw = (it) => {
    const notes = notesFor(C, it);
    const sameUnit = C.items.filter((x) => x.block === it.block && x.unit === it.unit && x !== it && x.kind !== 'judg' && x.kind !== 'q');
    let near = [];
    if (it.kind === 'date') {
      const ds = C.items.filter((x) => x.kind === 'date').sort((a, c) => a.yn - c.yn);
      const i = ds.indexOf(it);
      near = [ds[i - 1], ds[i + 1]].filter(Boolean);
    }
    const st = p && p.srs[it.id];
    const title = it.kind === 'date' ? it.y : factText(it);
    const body = it.kind === 'date' ? it.ev : factInfo(it);
    const im = cachedImage(it);
    bg.innerHTML = `<div class="modal eg-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="eg-sheet-grab" aria-hidden="true"></div>
      <div class="eg-sheet-top"><span class="eg-sheet-k ${it.kind}">${KIND_WORD[it.kind] || ''}${it.type ? ` · ${esc(it.type)}` : ''}</span>
        <button class="cz-icon-btn" data-close aria-label="Закрыть">${ic('close')}</button></div>
      <h2 class="eg-sheet-h ${it.kind}">${esc(title)}</h2>
      <p class="eg-sheet-main">${esc(body)}</p>
      ${it.hint ? `<p class="eg-sheet-hint">${ic('bulb')}<span>${esc(it.hint)}</span></p>` : ''}
      <div class="eg-sheet-pic" data-pic>${im ? figure(im, title) : hasPicture(it) ? '<div class="eg-fig-skel" aria-hidden="true"></div>' : ''}</div>
      ${notes.length ? `<section class="eg-sheet-sec"><h3>Из конспекта</h3>${notes.map((n) => `<div class="eg-note"><b>${esc(n.t)}</b>${md(n.text)}</div>`).join('')}</section>` : ''}
      ${near.length ? `<section class="eg-sheet-sec"><h3>До и после</h3><div class="eg-near">${near.map((x) => `<button class="eg-near-i" data-id="${x.id}"><b>${esc(x.y)}</b><span>${esc(x.ev)}</span></button>`).join('')}</div></section>` : ''}
      ${sameUnit.length ? `<section class="eg-sheet-sec"><h3>В этой теме${u ? `: ${esc(u.title)}` : ''}</h3><div class="eg-rel">${sameUnit.slice(0, 14).map((x) => `<button class="eg-rel-i ${x.kind}" data-id="${x.id}">${esc(x.kind === 'date' ? `${x.y} · ${x.ev}` : factText(x))}</button>`).join('')}</div></section>` : ''}
      <div class="eg-sheet-foot"><span class="muted">${b ? `${b.intro ? '' : `Блок ${b.n}. `}${esc(b.title)}` : ''}${st ? ` · ${st.b >= 3 ? 'держится в памяти' : 'уже отвечали'}` : ''}</span>
        ${b && !b.intro ? `<a class="cz-btn small ghost" href="#/ege/${key}/train/${({ date: 'dates', person: 'persons', term: 'terms', culture: 'culture' })[it.kind] || 'terms'}-${b.n}">${ic('dumbbell')} Тренировать блок</a>` : ''}</div></div>`;
    $$('[data-id]', bg).forEach((x) => (x.onclick = () => { draw(C.byItem.get(x.dataset.id)); $('.eg-sheet', bg).scrollTop = 0; }));
    $('[data-close]', bg).onclick = close;
    $$('.eg-sheet a', bg).forEach((a) => { if (a.getAttribute('href') && a.getAttribute('href').startsWith('#')) a.addEventListener('click', () => bg.remove()); });
    if (hasPicture(it) && !im) {
      wikiImage(it).then((got) => {
        const slot = $('[data-pic]', bg);
        if (!slot || !bg.isConnected || bg.dataset.cur !== it.id) return;
        slot.innerHTML = got ? figure(got, title) : '';
      });
    }
    bg.dataset.cur = it.id;
  };
  const close = () => { if (bg.classList.contains('out')) return; bg.classList.add('out'); setTimeout(() => bg.remove(), 180); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  draw(it);
  dragSheet(bg, '.eg-sheet', close);
  document.body.append(bg);
  // Дальше содержимое меняется на месте, второй раз шторка не выезжает.
  setTimeout(() => bg.classList.add('ready'), 320);
  requestAnimationFrame(() => { const x = $('[data-close]', bg); if (x) x.focus({ preventScroll: true }); });
}

const qv = (route, n) => { const q = route && route.query; return q ? (typeof q.get === 'function' ? q.get(n) : q[n]) || '' : ''; };
const OPEN_KEY = 'flashy-ege-ref-open';
const openSet = () => { try { return new Set(JSON.parse(sessionStorage.getItem(OPEN_KEY) || '[]')); } catch { return new Set(); } };

/** Справочник: периоды свёрнуты, по нажатию раскрываются, факт открывается подробной карточкой. */
export async function renderRef(app, route, key) {
  if (!CACHE[key]) app.innerHTML = skeleton();
  const C = await loadCourse(key);
  const p = load(key);
  const kinds = key === 'hist'
    ? [['dates', 'Даты'], ['persons', 'Личности'], ['terms', 'Понятия'], ['culture', 'Культура']]
    : [['terms', 'Понятия'], ['judg', 'Суждения']];
  const kindQ = kinds.some((k) => k[0] === qv(route, 'k')) ? qv(route, 'k') : kinds[0][0];
  const kind = KIND_OF[kindQ];
  const q = qv(route, 'q').toLowerCase().replace(/ё/g, 'е');
  const due = srsDue(C, p).length;
  const learned = (it) => { const s = p.srs[it.id]; return s ? (s.b >= 3 ? 'm' : 'l') : ''; };
  const opened = openSet();
  const word = { date: ['дата', 'даты', 'дат'], person: ['личность', 'личности', 'личностей'], term: ['понятие', 'понятия', 'понятий'], culture: ['памятник', 'памятника', 'памятников'], judg: ['суждение', 'суждения', 'суждений'] }[kind];
  let html = `<div class="cz-page eg-page">
    ${due ? dueCard(key, due) : ''}
    <div class="eg-ref-kinds" role="tablist">${kinds.map(([k, t]) => `<a role="tab" aria-selected="${k === kindQ}" class="${k === kindQ ? 'on' : ''}" href="#/ege/${key}/ref?k=${k}">${t}<small>${C.items.filter((x) => x.kind === KIND_OF[k]).length}</small></a>`).join('')}</div>
    <div class="eg-ref-tools"><input class="eg-search" type="search" placeholder="${key === 'soc' ? 'Поиск по всем разделам' : 'Поиск по всем периодам'}" value="${esc(qv(route, 'q'))}" aria-label="Поиск по справочнику" data-q>
      <a class="cz-btn small" href="#/ege/${key}/train/${kindQ}">${ic('dumbbell')} Тренировать всё</a></div>
    ${kind === 'culture' && (C.confuse || []).length ? `<a class="eg-confuse" href="#/ege/${key}/train/confuse">${ic('image')}<span><b>Часто путают</b><small>${plural(C.confuse.length, 'группа', 'группы', 'групп')} похожих храмов и картин: узнайте по картинке и запомните, как различать</small></span>${ic('next')}</a>` : ''}`;
  let found = 0;
  for (const b of C.blocks) {
    const items = C.items.filter((x) => x.block === b.n && x.kind === kind)
      .filter((x) => !q || JSON.stringify([x.y, x.ev, x.name, x.info, x.term, x.def, x.s, x.hint]).toLowerCase().replace(/ё/g, 'е').includes(q));
    if (!items.length) continue;
    found += items.length;
    if (kind === 'date') items.sort((a, c) => a.yn - c.yn);
    const lr = items.filter((x) => p.srs[x.id]).length;
    const isOpen = q || opened.has(`${key}-${kindQ}-${b.n}`);
    html += `<details class="eg-acc" data-b="${b.n}"${isOpen ? ' open' : ''}><summary>
      <span class="eg-acc-n">${b.intro ? ic('cap') : b.n}</span>
      <span class="eg-acc-t"><b>${esc(b.title)}</b><small>${b.sub ? `${esc(b.sub)} · ` : ''}${plural(items.length, ...word)}${lr ? ` · отвечали ${lr}` : ''}</small></span>
      <span class="eg-acc-ar" aria-hidden="true">${ic('next')}</span></summary>
      <div class="eg-acc-body">
      ${items.length >= 3 && !q && kind !== 'judg' ? `<a class="cz-btn ghost small eg-acc-train" href="#/ege/${key}/train/${kindQ}-${b.n}">${ic('dumbbell')} Тренировать этот период</a>
        <a class="cz-btn ghost small eg-acc-train" href="#/sets/c-${key}-${b.n}-${kindQ}">${ic('cards')} Карточки</a>` : ''}
      <ul class="eg-ref-list ${kind}">`;
    for (const it of items) {
      const st = learned(it);
      html += kind === 'judg'
        ? `<li class="${it.ok ? 'yes' : 'no'}"><span class="eg-tf">${it.ok ? 'Верно' : 'Неверно'}</span><span>${esc(it.s)}${it.why ? `<small>${esc(it.why)}</small>` : ''}</span></li>`
        : `<li${st ? ` class="${st}"` : ''}><button class="eg-ref-i" data-id="${it.id}"><b>${esc(kind === 'date' ? it.y : factText(it))}</b><span>${esc(kind === 'date' ? it.ev : factInfo(it))}${it.type ? `<small>${esc(it.type)}</small>` : ''}</span>${ic('next', 'eg-ref-ar')}</button></li>`;
    }
    html += '</ul></div></details>';
  }
  if (!found) html += `<p class="eg-empty">Ничего не нашлось. Попробуйте другое слово или год.</p>`;
  html += `<p class="cz-foot-note">Нажмите на период, чтобы раскрыть список, и на факт, чтобы открыть подробную карточку. Зелёная точка: вы уже отвечали; двойная: держится в памяти больше недели.</p></div>`;
  app.innerHTML = html;
  setCourse(key, { onSettings: () => openSettings(key, p, () => renderRef(app, route, key)) });
  $$('.eg-acc', app).forEach((d) => d.addEventListener('toggle', () => {
    if (q) return;
    const s = openSet(), id = `${key}-${kindQ}-${d.dataset.b}`;
    if (d.open) s.add(id); else s.delete(id);
    try { sessionStorage.setItem(OPEN_KEY, JSON.stringify([...s])); } catch { /* приватный режим */ }
  }));
  $$('[data-id]', app).forEach((x) => (x.onclick = () => openFact(C, key, C.byItem.get(x.dataset.id), p)));
  const inp = $('[data-q]', app);
  let tm;
  inp.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { history.replaceState(null, '', `#/ege/${key}/ref?k=${kindQ}${inp.value ? `&q=${encodeURIComponent(inp.value)}` : ''}`); renderRef(app, { ...route, query: new URLSearchParams({ k: kindQ, q: inp.value }) }, key).then(() => { const i = $('[data-q]', app); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 250); };
}

/** Атлас: список схем по периодам и страница одной схемы. */
export async function renderAtlasPage(app, route, key, id) {
  if (key !== 'hist') return go(`#/ege/${key}`);
  app.innerHTML = skeleton();
  const C = await loadCourse(key);
  const p = load(key);
  const head = `<div class="cz-page eg-page egm-page">`;
  if (id) await renderAtlasMap(app, key, head, id); else await renderAtlas(app, key, head, C.blocks);
  setCourse(key, { onSettings: () => openSettings(key, p, () => renderAtlasPage(app, route, key, id)) });
}

/** Пробники и тренажёр второй части. */
export async function renderExamPage(app, route, key, sub, id) {
  app.innerHTML = skeleton();
  const p = load(key);
  const head = `<div class="cz-page eg-page ex-page">`;
  const ctx = { load: () => load(key), finish: (q, xp) => { award(q, xp); save(key, q); push(key, q); } };
  const { renderExamHub, renderVariant, renderP2, renderBuilder } = await import('./ege-exam.js');
  if (sub === 'p2') await renderP2(app, key, head, id, ctx);
  else if (sub === 'build') await renderBuilder(app, key, head);
  else if (sub) await renderVariant(app, key, head, sub, ctx);
  else await renderExamHub(app, key, head, ctx);
  setCourse(key, { onSettings: () => openSettings(key, p, () => renderExamPage(app, route, key, sub, id)) });
}

/** Короткая сводка для выбора предмета и главной страницы. */
export async function egeSummary(key) {
  const C = await loadCourse(key);
  const p = load(key);
  const cur = nextNode(C, p);
  return { key, title: EGE[key].title, done: C.nodes.filter((n) => p.done[n.id]).length, total: C.nodes.length, current: cur, xp: p.xp, streak: streakNow(p), facts: C.items.length, blocks: C.blocks.filter((b) => !b.intro).length, due: srsDue(C, p).length };
}

/** Каталог курсов: «Языки» и «ЕГЭ», внутри предметы. Сверху «Продолжить» последний курс. */
/** Старт курса ЕГЭ с выбранного уровня: zero — с вводной части, school — сразу с тем, ready — весь курс открыт. */
export async function placeAt(key, level) {
  const C = await loadCourse(key);
  const p = load(key);
  p.from = ['zero', 'school', 'ready'].includes(level) ? level : 'zero';
  save(key, p); push(key, p);
  return `#/ege/${key}`;
}

export async function renderCourses(app) {
  app.innerHTML = skeleton();
  const [hsk, en, ...sums] = await Promise.all([import('./course.js').then((m) => m.courseSummary(false)).catch(() => null), import('./en.js').then((m) => m.enSummary()).catch(() => null), ...Object.keys(EGE).map((k) => egeSummary(k).catch(() => null))]);
  const desc = {
    hist: 'История России от Древней Руси до наших дней: даты, личности, культура с иллюстрациями, атлас, вторая часть и пробники.',
    soc: 'Человек и общество, экономика, социальные отношения, политика, право. Понятия, суждения, задания второй части и пробники.',
  };
  const meter = (pct) => `<span class="home-meter" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${Math.max(pct, 2)}%"></span></span>`;
  const egeCard = (s) => {
    const pct = Math.round((s.done / s.total) * 100);
    return `<a class="eg-hub-card ${EGE[s.key].color}" href="#/ege/${s.key}">
      <span class="eg-hub-m">${mascot(EGE[s.key].who, s.done ? 'happy' : 'idle')}</span>
      <span class="eg-hub-t"><b>${esc(EGE[s.key].short)}</b><span>${esc(desc[s.key])}</span>
        <span class="eg-hub-meta">${plural(s.blocks, 'блок', 'блока', 'блоков')} · ${plural(s.facts, 'факт', 'факта', 'фактов')}${s.done ? ` · пройдено ${pct}%` : ''}${s.due ? ` · к повторению ${s.due}` : ''}</span>
        ${s.done ? meter(pct) : ''}</span>${ic('next', 'home-arrow')}</a>`;
  };
  const hpct = hsk ? Math.round((hsk.doneCount / hsk.total) * 100) : 0;
  let last = '';
  try { last = localStorage.getItem('flashy-last-course') || ''; } catch { /* ignore */ }
  const epct = en && en.done ? Math.max(1, Math.round((en.done / en.total) * 100)) : 0;
  const lastS = last === 'en' ? (en && en.done ? { t: 'Английский · A1–C1', href: '#/en' } : null) : last === 'hsk' ? (hsk && hsk.doneCount ? { t: `Китайский · HSK ${hsk.level || 1}`, href: '#/course' } : null)
    : sums.find((s) => s && s.key === last && s.done) ? { t: EGE[last].title, href: `#/ege/${last}` } : null;
  app.innerHTML = `<div class="cz-page eg-hub">
    <h1 class="eg-cat-h">Курсы</h1>
    ${lastS ? `<a class="eg-cat-last" href="${lastS.href}">${ic('play')}<span><small>Продолжить</small><b>${esc(lastS.t)}</b></span>${ic('next')}</a>` : ''}
    <section class="eg-cat"><h2>${ic('chat')} Языки</h2>
      <div class="eg-hub-list"><a class="eg-hub-card c1" href="#/en">
        <span class="eg-hub-m">${mascot('bird', en && en.done ? 'happy' : 'idle')}</span>
        <span class="eg-hub-t"><b>Английский с нуля до C1</b><span>Звуки, слова, грамматика и живые диалоги: от «Hello!» до свободных разговоров. Переписка с героями, диктанты, блиц на неправильные глаголы.</span>
          <span class="eg-hub-meta">${en ? `${en.units} юнитов · ${en.words} слов${en.done ? ` · пройдено ${epct}%` : ''}${en.due ? ` · к повторению ${en.due}` : ''}` : '36 юнитов'}</span>
          ${en && en.done ? meter(epct) : ''}</span>${ic('next', 'home-arrow')}</a>
      <a class="eg-hub-card c0" href="#/course">
        <span class="eg-hub-m">${mascot('panda', hsk && hsk.doneCount ? 'happy' : 'idle')}</span>
        <span class="eg-hub-t"><b>Китайский с нуля · HSK 1–4</b><span>Тоны, иероглифы, слова и фразы по учебникам HSK, по пять минут в день. Сейчас: HSK ${hsk ? hsk.level : 1}.</span>
          <span class="eg-hub-meta">${hsk ? `${hsk.lessonsTotal} уроков${hsk.doneCount ? ` · пройдено ${hpct}%` : ''}${hsk.due ? ` · к повторению ${hsk.due}` : ''}` : '15 уроков'}</span>
          ${hsk && hsk.doneCount ? meter(hpct) : ''}</span>${ic('next', 'home-arrow')}</a></div></section>
    <section class="eg-cat"><h2>${ic('cap')} ЕГЭ</h2>
      <div class="eg-hub-list">${sums.filter(Boolean).map(egeCard).join('')}</div></section>
    <p class="cz-foot-note">Прогресс у каждого курса свой, опыт идёт в общую недельную лигу.</p></div>`;
}
export const renderHub = renderCourses;
