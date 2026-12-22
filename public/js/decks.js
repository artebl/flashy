/*
 * Наборы из слов курсов. Слова и термины из пройденных уроков сами попадают в «Карточки», создавать набор не нужно.
 * Адрес набора: c-<курс>-<раздел>, например c-en-a13, c-hsk-l3, c-hist-2-dates; разделы all (всё изученное) и again («Ещё учу»).
 * Для режимов (заучивание, тест, подбор и другие из study.js) такой набор выглядит как обычный, только данные берутся
 * из курса, а ответы пишутся в его прогресс. Каждый курс отдаёт deckSource:
 *   deck(scope) → { title, words: [{ key, term, definition, example, py, mark }], cards, filters }, rows(), mark(), reset(), say(), can()
 */
import { esc, $$, plural, local, currentRoute, state, hanChars } from './core.js';
import { showStrokes } from './hanzi.js';
import { ic, dragon } from './bao.js';
import { flag, myCourses, currentCourse, courseStats, COURSES } from './topbar.js';
import { deckModes, deckRow } from './cards.js';
import { backLink } from './nav.js';

/* Код курса грузится, только когда из него правда нужен набор. */
const SRC = {};
const SRC_LOAD = {
  hsk: () => import('./course.js').then((m) => m.deckSource),
  en: () => import('./en.js').then((m) => m.deckSource),
  hist: () => import('./ege.js').then((m) => m.deckSource('hist')),
  soc: () => import('./ege.js').then((m) => m.deckSource('soc')),
};
/** Как считать карточки курса: нужно и до того, как его код загрузится. */
const WORDS = ['слово', 'слова', 'слов'], CARDS = ['карточка', 'карточки', 'карточек'];
const NOUN = { hsk: WORDS, en: WORDS, hist: CARDS, soc: CARDS };
const need = async (course) => (SRC[course] ||= await SRC_LOAD[course]());
/** То же, что parse, но источник курса уже загружен. */
const parseReady = async (id) => {
  const at = parse(id);
  if (at) at.src = await need(at.course);
  return at;
};
const parse = (id) => {
  const m = String(id || '').match(/^c-(hsk|en|hist|soc)-([a-z0-9-]+)$/);
  return m ? { course: m[1], src: SRC[m[1]], scope: m[2] } : null;
};
/** Набор, в котором сейчас идёт занятие. */
const opened = () => parse((currentRoute().path.match(/^\/sets\/(c-[a-z0-9-]+)\/./) || [])[1]);

/* Режимы различают карточки по числам: словам курса достаются отрицательные. */
const numOf = new Map();
const keys = [];
function cardId(course, key) {
  const k = `${course}:${key}`;
  if (!numOf.has(k)) { keys.push(key); numOf.set(k, -keys.length); }
  return numOf.get(k);
}

async function studySet(id) {
  const at = await parseReady(id);
  const d = at && await at.src.deck(at.scope);
  if (!d) throw new Error('Набор не найден');
  const progress = {};
  const cards = d.words.map((w) => {
    const n = cardId(at.course, w.key);
    // Отметка слова: плюс — знаю, минус — ещё учу, нет — новое.
    if (w.mark) progress[n] = { level: w.mark > 0 ? 2 : 1, correct: 0, incorrect: 0 };
    return { id: n, term: w.term, definition: w.definition, example: w.example || '', py: w.py || '', image: '' };
  });
  return { id, title: d.title, cards, progress, starred: [], isOwner: false, termLang: at.src.lang, defLang: 'ru', ask: at.src.ask, pk: at.src.pk || '' };
}

const BEST = 'flashy:deck-match';
const readBest = () => { try { return JSON.parse(localStorage.getItem(BEST)) || {}; } catch { return {}; } };
local.api = (path, opts) => {
  const m = path.match(/^\/api\/sets\/(c-[a-z0-9-]+)(?:\/(\w+))?$/);
  if (!m) return null;
  const [, id, what] = m;
  if (!what) return studySet(id);
  const at = parse(id), best = readBest();
  if (what === 'match' && opts.method === 'POST') {
    const prev = best[id] || null, pb = !prev || opts.body.ms < prev;
    if (pb) { best[id] = Math.round(opts.body.ms); try { localStorage.setItem(BEST, JSON.stringify(best)); } catch { /* память переполнена */ } }
    return Promise.resolve({ personalBest: pb, previousBest: prev });
  }
  if (what === 'match') return Promise.resolve({ top: [], best: best[id] || null });
  if (what === 'progress') return parseReady(id).then((x) => x.src.deck(x.scope)).then((d) => SRC[at.course].reset(d.words.map((w) => w.key)));
  return Promise.reject(new Error('Для слов курса это недоступно'));
};
local.active = () => !!opened();
local.progress = (items) => {
  const at = opened();
  // «Знаю» ставим за уверенный ответ: верный ответ на первой ступени заучивания слово ещё не выучил.
  if (at && at.src) at.src.mark(items.map((x) => ({ key: keys[-x.cardId - 1], ok: x.correct, sure: x.correct && (x.level === undefined || x.level >= 2) })).filter((x) => x.key));
};
local.say = (text, slow) => { if (local.can(text)) opened().src.say(text, slow); };
local.can = (text) => { const at = opened(); return !!(at && at.src && at.src.say && at.src.can(text)); };

/** Карточки «знаю / ещё учу» у каждого курса свои. */
export async function openCards(id) {
  const at = await parseReady(id), d = at && await at.src.deck(at.scope);
  location.replace(d && d.words.length ? d.cards : '#/cards');
}

/* Последний открытый набор предмета: его предлагаем первым на странице карточек. */
const LAST = 'flashy-last-deck-';
function rememberDeck(course, id, title) {
  try { localStorage.setItem(LAST + course, JSON.stringify({ id, title })); } catch { /* приватный режим */ }
}
/** «Продолжить»: прошлый набор и текущий урок. */
async function goOn(src, course) {
  const rows = await src.rows().then((r) => r.rows).catch(() => []);
  const now = rows.find((r) => !/-(all|again)$/.test(r.href));
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST + course)); } catch { /* приватный режим */ }
  const at = last && parse(last.id);
  // Сменили уровень, и под тем же адресом теперь другие слова: такой набор не предлагаем.
  const d = at && at.course === course && await src.deck(at.scope).catch(() => null);
  const out = [];
  if (d && d.title === last.title && d.words.length && !(now && now.href === `#/sets/${last.id}`)) {
    out.push({ href: `#/sets/${last.id}`, badge: ic('replay'), color: 'c2', title: d.title, sub: 'Открывали в прошлый раз' });
  }
  if (now) out.push({ ...now, sub: `Урок сейчас, ${now.sub}` });
  return out;
}

/** Страница раздела слов: все режимы сразу, ниже список слов. */
export async function renderDeck(app, route, id) {
  const at = await parseReady(id), d = at && await at.src.deck(at.scope);
  if (!d) throw new Error('Набор не найден');
  const src = at.src, n = d.words.length;
  if (n) rememberDeck(at.course, id, d.title);
  const known = d.words.filter((w) => w.mark > 0).length, learning = d.words.filter((w) => w.mark < 0).length;
  const c = COURSES.find((x) => x.id === at.course);
  const filters = d.filters ? `<div class="dk-filters">${d.filters.map(([to, name, count]) => `<a class="${to === id ? 'on' : ''}" href="#/sets/${to}"${to === id ? ' aria-current="page"' : ''}>${name} <small>${count}</small></a>`).join('')}</div>` : '';
  const word = (w, i) => `<div class="dk-word"><i class="dk-dot${w.mark > 0 ? ' m' : w.mark < 0 ? ' l' : ''}"${w.mark ? ` title="${w.mark > 0 ? 'Знаю' : 'Ещё учу'}"` : ''}></i>
      ${hanChars(w.term).length ? `<button type="button" class="dk-word-t dk-open" data-w="${i}" aria-label="Как пишется ${esc(w.term)}">` : '<div class="dk-word-t">'}<b${at.course === 'hsk' ? ' class="cz-hz"' : ''}>${esc(w.term)}</b>${w.py ? `<small>${esc(w.py)}</small>` : ''}<span>${esc(w.definition)}</span>${hanChars(w.term).length ? '</button>' : '</div>'}
      ${src.say && src.can(w.term) ? `<button class="fc-ic" data-i="${i}" aria-label="Послушать: ${esc(w.term)}">${ic('speaker')}</button>` : ''}</div>`;
  const body = n ? `<a class="cz-btn fc-learn" href="${d.cards}">${ic('cards')} Карточки</a>
    ${deckModes(id, { skip: ['flashcards'], voice: !!src.say, hanzi: at.course === 'hsk', n })}
    ${known + learning ? `<div class="fc-prog"><div class="progress-bar"><span class="pb-m" style="flex:${known}"></span><span class="pb-l" style="flex:${learning}"></span><span class="pb-n" style="flex:${n - known - learning}"></span></div>
      <div class="fc-prog-k"><span><i class="dot m"></i>Знаю ${known}</span><span><i class="dot l"></i>Ещё учу ${learning}</span><span><i class="dot n"></i>Новые ${n - known - learning}</span></div></div>` : ''}
    <h2 class="fc-h">${src.listTitle}</h2>${d.words.some((w) => hanChars(w.term).length) ? '<p class="muted dk-hint">Нажмите на слово, чтобы увидеть, как оно пишется.</p>' : ''}<div class="dk-list">${d.words.map(word).join('')}</div>`
    : `<div class="fc-empty">${dragon('happy', 'md')}<p>${at.scope === 'again' ? 'В стопке «Ещё учу» пусто.' : 'Здесь появится всё из пройденных уроков.'}</p></div>`;
  app.innerHTML = `<div class="fc-page fc-set">
    <div class="fc-edit-top"><a class="fc-back" href="#${backLink() || `/cards/${at.course}`}" aria-label="Назад">${ic('back')}</a></div>
    <div class="fc-set-head"><span class="fc-set-f">${flag(c.flag)}</span><div><h1>${esc(d.title)}</h1><p>${plural(n, ...src.noun)}</p></div></div>
    ${filters}${body}</div>`;
  $$('[data-i]', app).forEach((b) => (b.onclick = () => src.say(d.words[b.dataset.i].term, false, b)));
  $$('[data-w]', app).forEach((b) => (b.onclick = () => {
    const w = d.words[b.dataset.w];
    showStrokes(w.term, { py: w.py, ru: w.definition, say: src.say && src.can(w.term) ? () => src.say(w.term) : null });
  }));
  return () => { src.hush && src.hush(); document.querySelector('.hz-pop')?.closest('.modal-backdrop').remove(); };
}

/** С чего начать свой набор, если готовых мало: тип набора в редакторе. */
const OWN = { en: 'en', hsk: 'hsk', hist: 'ege', soc: 'ege' };
/** Готовые карточки курса: все наборы по его материалам, создавать ничего не нужно. */
export async function renderReady(app, route, course) {
  const c = COURSES.find((x) => x.id === course);
  const head = `<div class="fc-edit-top"><a class="fc-back" href="#/cards" aria-label="К карточкам">${ic('back')}</a></div>
    <div class="fc-set-head"><span class="fc-set-f">${flag(c.flag)}</span><div><h1>${esc(c.name)}</h1><p>Готовые карточки по курсу</p></div></div>`;
  app.innerHTML = `<div class="fc-page fc-ready" aria-busy="true">${head}<div class="fc-decks">${'<div class="cz-skel fc-deck-skel"></div>'.repeat(5)}</div></div>`;
  const src = await need(course);
  const draw = async () => {
    const r = await src.ready();
    const next = await goOn(src, course);
    const list = (rows) => `<div class="fc-decks">${rows.map(deckRow).join('')}</div>`;
    const levels = r.levels ? `<div class="dk-filters" role="group" aria-label="Уровень">${r.levels.map((l) => `<button type="button" class="${l.on ? 'on' : ''}" data-level="${l.key}" aria-pressed="${l.on}">${l.name}</button>`).join('')}</div>` : '';
    const opened = r.groups && (r.groups.find((g) => g.open) || r.groups[0]);
    const groups = (r.groups || []).map((g) => `<details class="eg-acc fc-group"${g === opened ? ' open' : ''}><summary><span class="cz-wrow-n ${g.color}">${esc(String(g.badge))}</span>
      <span class="eg-acc-t"><b>${esc(g.title)}</b><small>${g.sub}</small></span><span class="eg-acc-ar" aria-hidden="true">${ic('next')}</span></summary>
      <div class="eg-acc-body">${list(g.rows)}</div></details>`).join('');
    const parts = (r.parts || []).map((x) => `<h2 class="fc-h">${x.title}</h2>${list(x.rows)}`).join('');
    const own = `#/create?kind=${OWN[course]}`;
    app.innerHTML = `<div class="fc-page fc-ready">${head}${levels}
      ${next.length ? `<h2 class="fc-h">Продолжить</h2>${list(next)}` : ''}
      ${r.top.length ? `<h2 class="fc-h">Моё</h2>${list(r.top)}` : ''}
      ${groups ? `<h2 class="fc-h">${course === 'hsk' ? 'По разделам' : 'По уровням'}</h2>${groups}` : ''}${parts}
      <a class="cz-btn ghost fc-own" href="${state.user ? own : `#/login?next=${encodeURIComponent(own)}`}">${ic('plus')} Создать свой набор</a></div>`;
    $$('[data-level]', app).forEach((b) => (b.onclick = () => { if (b.classList.contains('on')) return; r.setLevel(b.dataset.level); draw(); }));
  };
  await draw();
}

const HUB = 'flashy-hub-rows';
/**
 * Наборы для страницы «Карточки»: сначала открытый курс, потом остальные, где уже что-то выучено.
 * Остальные курсы тяжёлые, страница их не ждёт: сразу показывает числа с прошлого раза, а свежие
 * приходят через late(html).
 */
export async function hubDecks(late) {
  const cur = currentCourse();
  const others = myCourses().filter((id) => id !== cur && SRC_LOAD[id]);
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(HUB)) || {}; } catch { /* приватный режим */ }
  const row = (id, r) => {
    if (r === undefined) return courseStats(id).started ? '<div class="cz-skel fc-deck-skel" aria-hidden="true"></div>' : '';
    if (!r || !(r.n > 0)) return '';
    const c = COURSES.find((x) => x.id === id);
    return deckRow({ href: `#/sets/c-${id}-all`, badge: flag(c.flag), color: 'flagged', title: c.name || c.title, sub: plural(+r.n, ...NOUN[id]), done: +r.done || 0, total: +r.n });
  };
  const view = (data) => { const h = others.map((id) => row(id, data[id])).join(''); return h ? `<h2 class="fc-h">Из других курсов</h2><div class="fc-decks">${h}</div>` : ''; };
  const before = view(seen);
  const fresh = () => Promise.all(others.map(async (id) => {
    const d = await need(id).then((src) => src.deck('all')).catch(() => null);
    return [id, d && d.words.length ? { n: d.words.length, done: d.words.filter((w) => w.mark > 0).length } : null];
  })).then((got) => {
    const now = Object.fromEntries(got), after = view(now);
    try { localStorage.setItem(HUB, JSON.stringify({ ...seen, ...now })); } catch { /* память переполнена */ }
    if (after !== before) late(after);
  });
  const first = SRC_LOAD[cur] ? await need(cur).then((src) => src.rows()).catch(() => null) : null;
  // Сначала страница покажется, потом, не мешая ей, подтянутся остальные курсы.
  setTimeout(fresh, 0);
  return { first, others: `<div data-other-decks>${before}</div>` };
}
