/*
 * Навигация внизу экрана: одна полоса из двух половин. Открыт курс: слева маленькие иконки его разделов,
 * справа большая кнопка «Карточки». Открыты карточки: наоборот, слева большая кнопка «Курс», справа режимы
 * карточек. Здесь же свайп между разделами курса и выбор уровня по нажатию на плашку урока.
 */
import { esc, $, $$ } from './core.js';
import { ic } from './bao.js';
import { sfx, haptic } from './fx.js';
import { COURSES, currentCourse, flag } from './topbar.js';
import { DECK_EDGE } from './swipe.js';

/* ---------------------------------------------------------------- нижняя полоса */
const ege = (key) => [
  [`/ege/${key}`, 'path', 'Уроки'],
  [`/ege/${key}/ref`, key === 'hist' ? 'clock' : 'book', 'Факты', 'Справочник'],
  ...(key === 'hist' ? [['/ege/hist/atlas', 'map', 'Атлас']] : []),
  [`/ege/${key}/exam`, 'flag', 'Пробник'],
];
/** Разделы курсов: адрес, иконка, подпись, полное название. */
const SECTIONS = {
  hsk: [['/course', 'path', 'Уроки'], ['/course/words', 'book', 'Слова']],
  en: [['/en', 'path', 'Уроки'], ['/en/words', 'book', 'Слова'], ['/en/gym', 'dumbbell', 'Практика', 'Тренировки']],
  hist: ege('hist'),
  soc: ege('soc'),
};
const HUB = '/cards';
const HUB_MODES = [[HUB, 'cards', 'Наборы'], ['/review', 'repeat', 'Повтор', 'Повторить'], ['/create', 'plus', 'Создать']];
const setModes = (id) => [[HUB, 'back', 'Наборы'], [`/sets/${id}/flashcards`, 'cards', 'Листать', 'Карточки'], [`/sets/${id}/learn`, 'brain', 'Учить', 'Заучивание'], [`/sets/${id}/test`, 'clipboard', 'Тест']];

/** Ссылки, которым хватает места только в меню слева, на компьютере. */
const MORE = [['/course/league', 'trophy', 'Лига'], ['/courses', 'flag', 'Все курсы'], ['/settings', 'user', 'Профиль']];

/** Какая половина открыта на этой странице: course, cards или пусто, если полосы нет. */
function sideOf(path) {
  if (/^\/(login|register|level)/.test(path) || path === '/') return '';
  if (/^\/course\/(play|practice|tones|review|mock|cards)/.test(path) || /^\/en\/(play|train|cards)\//.test(path) || /^\/ege\/\w+\/(play|train|cards)\//.test(path)) return '';
  if (path === '/review' || /^\/sets\/[\w-]+\/./.test(path) || path === '/create') return '';
  return /^\/(cards|dict|library|search|import|stats|users|folders|classes|join|sets)/.test(path) ? 'cards' : 'course';
}
/** Раздел, которому принадлежит страница: сначала точное совпадение, потом самое длинное начало адреса. */
const activeOf = (list, path) => (list.find((x) => x[0] === path) || list.filter((x) => path.startsWith(x[0] + '/')).sort((a, b) => b[0].length - a[0].length)[0] || [])[0];

let barSide = '', here = '/';
/** Роутер: перерисовать полосу под новую страницу. */
export function drawBar(path) {
  here = path;
  remember(path);
  const side = sideOf(path);
  const id = currentCourse();
  let bar = $('#botbar');
  document.body.classList.toggle('has-bar', !!side);
  document.documentElement.classList.toggle('side', !!side); // на компьютере полоса становится меню слева
  if (!side) { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = document.createElement('nav');
    bar.id = 'botbar';
    bar.setAttribute('aria-label', 'Разделы');
    document.body.append(bar);
    bar.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      haptic('tap');
      const s = seq(), to = s.indexOf(a.getAttribute('href').slice(1)), from = s.indexOf(here);
      if (to >= 0 && from >= 0 && to !== from) slide = to > from ? 'next' : 'prev';
    });
  }
  const setId = (path.match(/^\/sets\/(\d+)$/) || [])[1];
  const modes = setId ? setModes(setId) : HUB_MODES;
  const list = side === 'course' ? SECTIONS[id] || [['/courses', 'path', 'Курсы']] : modes;
  const on = MORE.some((x) => x[0] === path) ? '' : side === 'course' ? activeOf(list, path) : setId ? '' : path === HUB || path.startsWith(`${HUB}/`) ? HUB : '';
  const icons = `<div class="bb-set">${list.map(([href, icon, name, full], i) => `<a href="#${href}" class="${href === on ? 'on' : ''}" style="--i:${i}"${href === on ? ' aria-current="page"' : ''}${full ? ` aria-label="${full}"` : ''}><span class="bb-ic">${ic(icon)}</span><span>${name}</span></a>`).join('')}</div>`;
  const c = COURSES.find((x) => x.id === id);
  const big = side === 'course'
    ? `<a class="bb-big" href="#${cardsOf(id)}">${ic('cards')}<span>Карточки</span></a>`
    : `<a class="bb-big" href="${c ? c.href : '#/courses'}">${c ? flag(c.flag) : ic('path')}<span>${c ? 'Курс' : 'Курсы'}</span></a>`;
  bar.hidden = false;
  bar.innerHTML = `<div class="bb-in">${side === 'course' ? icons + big : big + icons}</div>
    <div class="bb-more">${MORE.map(([href, icon, name]) => `<a href="#${href}" class="${path === href ? 'on' : ''}"${path === href ? ' aria-current="page"' : ''}><span class="bb-ic">${ic(icon)}</span><span>${name}</span></a>`).join('')}</div>`;
  // Половины меняются ролями только при переходе между курсом и карточками: тогда и анимация.
  bar.className = barSide && barSide !== side ? `turn to-${side}` : '';
  barSide = side;
}
/** Порядок экранов для свайпа: разделы курса, последними карточки. */
/** Карточки открытого предмета; нет предмета, тогда все наборы. */
const cardsOf = (id) => (SECTIONS[id] ? `${HUB}/${id}` : HUB);
const seq = () => { const id = currentCourse(), list = SECTIONS[id]; return list ? [...list.map((x) => x[0]), cardsOf(id)] : []; };
/** Карточки предмета, открытые со страницы всех наборов: тогда свайп ведёт обратно к ней, а не в курс. */
const fromHub = () => here.startsWith(`${HUB}/`) && trail.length > 1 && bare(trail[trail.length - 2]) === HUB;
const seqAt = () => (fromHub() ? -1 : seq().indexOf(here));

/* ---------------------------------------------------------------- куда ведёт «назад» */
/*
 * След до текущей страницы: раздел, набор внутри него и так далее. Вернулись на страницу из следа, хвост отрезаем,
 * а уроки, режимы и вход в следе не остаются: иначе «назад» после урока открывало бы этот же урок.
 */
const TRAIL = 'flashy-trail';
let trail = [];
try { trail = JSON.parse(sessionStorage.getItem(TRAIL)) || []; } catch { /* приватный режим */ }
const bare = (hash) => hash.replace(/^#/, '').split('?')[0];
function remember(path) {
  if (path === '/') return;
  const at = trail.findIndex((h) => bare(h) === path);
  const inHub = path.startsWith(`${HUB}/`) && trail.length && bare(trail[trail.length - 1]) === HUB;
  if (seq().indexOf(path) >= 0 && !inHub) trail = [];
  else if (at >= 0) trail.length = at;
  trail = trail.filter((h) => sideOf(bare(h)));
  // Фильтры одного набора (всё, даты, личности) для «назад» одна страница.
  const whole = (p) => (p.match(/^\/sets\/c-\w+-\d+(?=-|$)/) || [p])[0];
  if (trail.length && whole(bare(trail[trail.length - 1])) === whole(path)) trail.pop();
  trail.push(location.hash);
  if (trail.length > 20) trail.shift();
  try { sessionStorage.setItem(TRAIL, JSON.stringify(trail)); } catch { /* приватный режим */ }
}
/** Страница уровнем выше: для тех, кто открыл приложение сразу на внутренней странице. */
function parentOf(path) {
  const m = path.match(/^(\/sets\/[^/]+)\/./) || path.match(/^(\/ege\/\w+\/(?:atlas|exam))\/./) || path.match(/^(\/level\/\w+)\/./);
  if (m) return m[1];
  const deck = path.match(/^\/sets\/c-(en|hsk|hist|soc)-/);
  if (deck) return `${HUB}/${deck[1]}`;
  if (/^\/(cards|sets|folders|classes|users|library|search|create|import|review|join)(\/|$)/.test(path)) return HUB;
  if (/^\/level\//.test(path)) return '/courses';
  const c = path.match(/^\/ege\/(?:hist|soc)(?=\/)/) || path.match(/^\/(?:course|en)(?=\/)/);
  if (c) return c[0];
  const home = COURSES.find((x) => x.id === currentCourse());
  return home ? home.href.slice(1) : '/courses';
}
export function backLink() {
  const to = trail.length > 1 && bare(trail[trail.length - 1]) === here ? trail[trail.length - 2].slice(1) : parentOf(here);
  return bare(to) === here ? '' : to;
}

/* ---------------------------------------------------------------- листы: соседняя страница рядом с пальцем */
/*
 * Уходя со страницы, роутер отдаёт её разметку сюда. Когда к ней возвращаются свайпом или нажатием на раздел,
 * она сразу едет на экран листом поверх пустого места и стоит, пока под ней не соберётся настоящая страница.
 * Если страницу ещё не открывали, вместо неё силуэт.
 */
const KEPT = 8;
const kept = new Map(); // адрес → { box, y }
let sheet = null; // лист, который сейчас закрывает страницу: { el, path, y }
/** На широком экране слева меню и свайпов нет: листы не нужны. */
const wide = () => innerWidth >= 1080;
const bones = () => `<div class="cz-page" aria-hidden="true"><div class="cz-skel bar"></div>${'<div class="cz-skel row"></div>'.repeat(7)}</div>`;
/** Роутер закрывает страницу path. */
export function keepPage(path) {
  const root = app();
  if (!path || wide() || !sideOf(path) || !root.firstElementChild || root.querySelector(':scope > .loading, :scope > [aria-busy="true"], :scope > .center-box')) return;
  const box = document.createElement('main'), y = scrollY; // место запоминаем, пока страница не опустела
  box.append(...root.childNodes);
  box.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  box.querySelectorAll('.cz-pop-node').forEach((el) => el.remove());
  for (const el of box.children) { el.classList.remove('swiping'); Object.assign(el.style, { transform: '', transition: '', animation: '' }); }
  kept.delete(path);
  kept.set(path, { box, y });
  if (kept.size > KEPT) kept.delete(kept.keys().next().value);
}
/** Вошёл другой человек: старые страницы показывать нельзя. */
export function forgetPages() { kept.clear(); }
function openSheet(path) {
  const k = kept.get(path);
  const el = document.createElement('div');
  el.className = `sw-sheet${k ? ' snap' : ''}`;
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  el.style.paddingTop = `${app().offsetTop}px`;
  let box = k && k.box;
  if (!box) { box = document.createElement('main'); box.innerHTML = bones(); }
  el.append(box);
  document.body.append(el);
  if (k) el.scrollTop = k.y;
  return { el, path, y: k ? k.y : null };
}
const dropSheet = (s) => { s.el.remove(); if (sheet === s) { sheet = null; document.documentElement.classList.remove('sw-held'); } };
/** Роутер открывает страницу path. Возвращает true, если её пока показывает лист: тогда въезд не нужен. */
export function cover(path, dir) {
  if (sheet && sheet.path !== path) dropSheet(sheet);
  let from = 0;
  if (!sheet) {
    if (!dir || wide() || !kept.has(path)) return false;
    sheet = openSheet(path);
    if (!still()) { sheet.el.classList.add(`in-${dir}`); from = performance.now() + 200; }
  }
  const s = sheet, root = app();
  document.documentElement.classList.add('sw-held');
  const done = () => {
    if (sheet !== s) return;
    watch.disconnect();
    // Страница при открытии могла прокрутить себя сама: ставим её туда, где она стояла.
    const aim = () => { if (s.y !== null) window.scrollTo(0, s.y); };
    aim();
    requestAnimationFrame(() => {
      if (sheet !== s) return;
      aim();
      const end = () => { if (sheet === s) { dropSheet(s); if (s.y === null) root.classList.add('page-in'); } };
      const wait = from - performance.now();
      if (wait > 0) setTimeout(end, wait); else end();
    });
  };
  const watch = new MutationObserver(() => { const f = root.firstElementChild; if (f && !f.matches('.loading, [aria-busy="true"]')) done(); });
  watch.observe(root, { childList: true });
  setTimeout(() => { if (sheet === s) { watch.disconnect(); dropSheet(s); } }, 4000);
  return true;
}

/* ---------------------------------------------------------------- свайп: разделы и «назад» */
/*
 * Вправо — назад с любой страницы, из урока и из окна поверх страницы. Между разделами курса листает в обе стороны.
 * Страница идёт ровно за пальцем, рядом с ней едет соседняя. У самого края в Safari «назад» делает сам телефон,
 * а в установленном приложении край тоже наш.
 */
const APP = navigator.standalone === true || /FlashyApp/.test(navigator.userAgent);
const EDGE = APP ? 0 : 24;
const OVER = '.atl-view:not(.out), .tb-pick:not(.out), .cz-why-bg:not(.out), .modal-backdrop:not(.out)';
const EASE = 'cubic-bezier(.22, .9, .3, 1)';
let g = null, flying = false, swallowUntil = 0;
const app = () => $('#app');
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Жест начался там, где палец нужен для другого: поле, в которое печатают, ползунок, лента, карта. */
function taken(el) {
  if (el.closest('[data-noswipe], input[type="range"], [contenteditable="true"]')) return true;
  const field = el.closest('input, textarea, select');
  if (field && field === document.activeElement) return true;
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.touchAction === 'none' && !n.matches('.cz-play.cards')) return true;
    if (/auto|scroll/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) return true;
  }
  return false;
}
/** Что сдвинется под пальцем и куда ведёт каждая сторона: { parts, prev, next, at }, стороны — функции, at — адреса. */
function plan(target) {
  const over = [...document.querySelectorAll(OVER)].pop();
  if (over) {
    // Окно, куда печатают, случайный свайп не закрывает.
    if (!over.contains(target) || over.querySelector('textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="time"])')) return null;
    const x = over.querySelector('[data-x], [data-close], [data-why-ok], .modal-x') || over;
    const closed = () => !over.isConnected || over.matches('.out') || (over.matches('.cz-why-bg') && !over.matches('.open'));
    return over.firstElementChild ? { parts: [over.matches('.atl-view, .tb-pick') ? over : over.firstElementChild], prev: () => x.click(), closed } : null;
  }
  // Короткая страница не достаёт до низа экрана: пустое место под ней тоже листает.
  const empty = target === document.body || target === document.documentElement;
  if (document.querySelector('.tb-menu-wrap:not(.out)') || sheet || !(empty || app().contains(target))) return null;
  const to = (link, dir) => link && (() => { slide = dir; location.hash = `#${link}`; });
  const i = seqAt(), list = seq(), parts = [...app().children];
  if (!parts.length) return null;
  if (i >= 0) return { parts, prev: to(list[i - 1], 'prev'), next: to(list[i + 1], 'next'), at: { prev: list[i - 1], next: list[i + 1] }, tabs: true };
  const quit = $('[data-quit]', app());
  if (quit) return { parts, prev: () => { slide = 'prev'; quit.click(); }, ask: true };
  const link = backLink();
  return link ? { parts, prev: to(link, 'prev'), at: { prev: bare(link) } } : null;
}
/** Роутер спрашивает, с какой стороны въезжает новая страница: next, prev или пусто. */
let slide = '';
export function takeSlide() { const s = slide; slide = ''; return s; }

const each = (s, style) => s.parts.forEach((p) => Object.assign(p.style, style));
const shift = (x) => `translate3d(${x}px, 0, 0)`;
/** Положение соседнего листа, когда страница сдвинута на x. */
const beside = (dir, x) => shift(x + (dir === 'next' ? innerWidth : -innerWidth));
function down(e) {
  if (e.pointerType === 'mouse') return;
  if (!e.isPrimary) { cancel(); return; }
  if (g || flying || e.clientX > innerWidth - EDGE) return;
  // Колода карточек занята своим смахиванием: назад от её левого края.
  const deck = e.clientX < DECK_EDGE && e.target.closest('.cz-play.cards, .fc-swipe');
  if (!deck && (e.clientX < EDGE || taken(e.target))) return;
  const p = plan(e.target);
  if (p) g = { ...p, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, lock: false, track: [], sheets: {} };
}
/** Скорость пальца за последние 100 мс, пикселей в миллисекунду. */
function speed(s, now) {
  const t = s.track.filter((p) => now - p[0] < 100);
  if (t.length < 2) return 0;
  const a = t[0], b = t[t.length - 1];
  return b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
}
function move(e) {
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.lock) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ay > 10 && ay > ax * 1.1) { g = null; return; }
    if (ax < 8 || ax < ay) return;
    if (dx < 0 && !g.tabs) { if (ax > 16) g = null; return; }
    g.lock = true;
    g.x = e.clientX; // страница трогается с места без рывка
    g.parts.forEach((p) => p.classList.add('swiping'));
    each(g, { transition: 'none', animation: 'none', willChange: 'transform' });
  }
  g.track.push([e.timeStamp, e.clientX]);
  if (g.track.length > 24) g.track.shift();
  g.dx = e.clientX - g.x;
  if (!g.tabs && g.dx < 0) g.dx = 0;
  const dir = g.dx < 0 ? 'next' : 'prev';
  // Дальше листать некуда: страница тянется туго, как резинка.
  const x = g[dir] ? g.dx : Math.sign(g.dx) * 60 * (1 - Math.exp(-Math.abs(g.dx) / 160));
  if (g.dx && g.at && g.at[dir] && !wide()) {
    if (!g.sheets[dir]) g.sheets[dir] = openSheet(g.at[dir]);
  }
  for (const d in g.sheets) g.sheets[d].el.style.transform = beside(d, x);
  each(g, { transform: shift(x) });
}
function settle(s) {
  const how = still() ? 'none' : `transform .24s ${EASE}`;
  each(s, { transition: how, transform: '' });
  for (const d in s.sheets) Object.assign(s.sheets[d].el.style, { transition: how, transform: beside(d, 0) });
  setTimeout(() => {
    for (const d in s.sheets) dropSheet(s.sheets[d]);
    if (g && g.lock) return; // страницу уже снова ведут
    s.parts.forEach((p) => p.classList.remove('swiping'));
    each(s, { transition: '', animation: '', willChange: '' });
  }, 250);
}
function cancel() {
  if (!g) return;
  const s = g;
  g = null;
  if (s.lock) settle(s);
}
function up(e) {
  if (!g || e.pointerId !== g.id) return;
  const s = g;
  if (!s.lock) { g = null; return; }
  swallowUntil = performance.now() + 350;
  const W = innerWidth, v = speed(s, e.timeStamp), dir = s.dx < 0 ? 'next' : 'prev', act = s[dir];
  // Считаем, куда страница доехала бы сама: короткого взмаха хватает, а остановиться и вернуть её можно.
  const way = s.dx + v * 220, far = s.ask ? W * 0.3 : Math.min(W * 0.22, 100);
  if (!act || Math.sign(way) !== Math.sign(s.dx) || Math.abs(s.dx) < 14 || Math.abs(way) < far) { cancel(); return; }
  g = null;
  haptic('tap');
  const leave = () => {
    flying = false;
    const was = location.hash;
    if (s.sheets[dir]) sheet = s.sheets[dir];
    act();
    // Остались на месте (передумали выходить): страница возвращается.
    setTimeout(() => {
      if (s.closed ? s.closed() : location.hash !== was) return;
      slide = '';
      sheet = null;
      settle(s);
    }, 120);
  };
  for (const d in s.sheets) if (d !== dir) { dropSheet(s.sheets[d]); delete s.sheets[d]; }
  const side = s.sheets[dir];
  // Урок может спросить, точно ли выйти: страница ждёт ответа там, где её отпустили.
  if (s.ask || still()) { if (side) side.el.style.transform = 'none'; leave(); return; }
  // Быстро махнули: страница доезжает с той же скоростью.
  const ms = Math.round(Math.max(120, Math.min(230, (W - Math.abs(s.dx)) / Math.max(1.5, Math.abs(v) * 0.9))));
  const how = `transform ${ms}ms ${EASE}`;
  each(s, { transition: how, transform: shift(dir === 'next' ? -W : W) });
  if (side) Object.assign(side.el.style, { transition: how, transform: 'translate3d(0, 0, 0)' });
  flying = true;
  setTimeout(leave, ms);
}
/*
 * iPhone, начав прокрутку, забирает палец себе (pointercancel), и страница отскакивает на место.
 * Поэтому, пока палец идёт вбок, прокрутку отменяем: тогда свайп доходит до конца.
 */
function hold(e) {
  if (!g || !e.cancelable || e.touches.length > 1) return;
  if (!g.lock) {
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (Math.abs(dx) <= Math.abs(dy) || (dx < 0 && !g.tabs)) return;
  }
  e.preventDefault();
}
export function initSwipe() {
  document.addEventListener('pointerdown', down);
  document.addEventListener('touchmove', hold, { passive: false });
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  // Палец, который листал страницу, не нажимает на то, что под ним оказалось.
  document.addEventListener('click', (e) => { if (e.isTrusted && performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
}

/* ---------------------------------------------------------------- выбор уровня */
/** Разметка плашки урока: нажатие открывает список уровней. */
const unitBtn = (what, inner) => `<button type="button" class="cz-unit-txt" data-levels aria-haspopup="dialog" aria-label="${esc(what)}">${inner}</button>`;

/**
 * Полноэкранный список уровней курса.
 * items: { key, badge, color, title, sub, done, total, note, cur }. onPick(key) после выбора.
 */
export function openLevels({ title, items, onPick }) {
  if (document.querySelector('.lv-pick:not(.out)')) return;
  const from = document.activeElement;
  const v = document.createElement('div');
  v.className = 'tb-pick lv-pick';
  v.setAttribute('role', 'dialog');
  v.setAttribute('aria-modal', 'true');
  v.setAttribute('aria-label', title);
  v.innerHTML = `<div class="tb-pick-top"><button type="button" class="tb-pick-x" data-x aria-label="Закрыть">${ic('close')}</button><h2>${esc(title)}</h2></div>
    <div class="tb-pick-list">${items.map((it, i) => `<button type="button" class="tb-pick-row lv-row${it.cur ? ' on' : ''}" data-k="${esc(it.key)}"${it.cur ? ' aria-current="true"' : ''} style="--i:${Math.min(i, 8)}">
      <span class="cz-wrow-n lv-badge ${it.color}">${it.badge}</span>
      <span><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}
        ${it.total ? `<span class="lv-prog"><span class="cz-meter sm"><span style="width:${(it.done / it.total) * 100}%"></span></span><small>${it.done} из ${it.total}</small></span>` : it.note ? `<small class="lv-note">${esc(it.note)}</small>` : ''}</span>
      ${it.cur ? '<em>вы здесь</em>' : ic('next', 'lv-go')}</button>`).join('')}</div>`;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', key, true);
    window.removeEventListener('hashchange', close);
    v.classList.add('out');
    setTimeout(() => v.parentNode && v.parentNode.removeChild(v), 200);
    if (from && from.isConnected) from.focus({ preventScroll: true });
  };
  const key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const all = $$('button', v), first = all[0], last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  $('[data-x]', v).onclick = close;
  $$('[data-k]', v).forEach((b) => (b.onclick = () => { sfx('tap'); haptic('tap'); close(); onPick(b.dataset.k); }));
  document.addEventListener('keydown', key, true);
  window.addEventListener('hashchange', close);
  document.body.append(v);
  $('[data-x]', v).focus({ preventScroll: true });
  const cur = $('.lv-row.on', v);
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}
/**
 * Плашка урока на дорожке одна на всю страницу: она стоит под шапкой, а когда под неё уходит строка с названием
 * следующего урока, сразу меняет цвет и надпись. start(u) отдаёт разметку начала урока: у первого это сама плашка,
 * у остальных строка с названием. u: { color, title, what, inner, guide, guideWhat }.
 */
export function unitPath() {
  const units = [];
  const plate = (u) => `<div class="cz-unit ${u.color}">${unitBtn(u.what, u.inner)}${u.guide ? `<a class="cz-guide" href="${u.guide}" title="${esc(u.guideWhat)}" aria-label="${esc(u.guideWhat)}">${ic('book')}</a>` : ''}</div>`;
  return {
    start(u) {
      units.push(u);
      return units.length === 1 ? `<div class="cz-pin">${plate(u)}</div>` : `<h3 class="cz-unit-line"><span>${esc(u.title)}</span></h3>`;
    },
    /** Оживить плашку: root уже на экране, onLevels открывает выбор уровня. */
    pin(root, onLevels) {
      const pin = $('.cz-pin', root), lines = $$('.cz-unit-line', root);
      if (!pin) return;
      pin.onclick = (e) => { if (e.target.closest('[data-levels]')) onLevels(); };
      let shown = 0, asked = 0, width = 0;
      const show = (k) => {
        if (k === shown) return;
        shown = k;
        const held = pin.contains(document.activeElement);
        pin.innerHTML = plate(units[k]);
        if (held) $('[data-levels]', pin).focus({ preventScroll: true });
      };
      const look = () => {
        asked = 0;
        if (!pin.isConnected) { off(); return; }
        const edge = pin.getBoundingClientRect().bottom;
        let k = 0;
        for (const el of lines) {
          const r = el.getBoundingClientRect();
          if ((r.top + r.bottom) / 2 > edge) break;
          k++;
        }
        show(k);
      };
      const later = () => { if (!asked) asked = requestAnimationFrame(look); };
      // Высота по самой длинной надписи, чтобы дорожка не прыгала, когда надпись меняется.
      const size = () => {
        if (!pin.isConnected) { off(); return; }
        const box = document.createElement('div');
        box.className = 'cz-pin ghost';
        box.style.width = `${pin.offsetWidth}px`;
        box.inert = true;
        box.innerHTML = units.map(plate).join('');
        pin.after(box);
        pin.style.setProperty('--unit-h', `${Math.ceil(Math.max(...[...box.children].map((x) => x.getBoundingClientRect().height)))}px`);
        box.remove();
        look();
      };
      // Панель Safari при прокрутке меняет только высоту окна, пересчёт нужен лишь при новой ширине.
      const resized = () => { if (innerWidth !== width) { width = innerWidth; size(); } };
      const off = () => { window.removeEventListener('scroll', later); window.removeEventListener('resize', resized); };
      window.addEventListener('scroll', later, { passive: true });
      window.addEventListener('resize', resized);
      resized();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(size);
    },
  };
}
/** Цвет шага на дорожке: в нём же открывается его окошко. */
export const nodeTint = (id) => { const el = document.getElementById('n-' + id), m = el && el.className.match(/\bc\d\b/); return m ? m[0] : 'c5'; };
/** Куда прокрутить путь после выбора: текущий шаг уровня, иначе первый непройденный, иначе первый. */
export function scrollToLevel(nodes, p, current) {
  const nd = nodes.find((n) => current && n.id === current.id) || nodes.find((n) => !p.done[n.id]) || nodes[0];
  const el = nd && document.getElementById('n-' + nd.id);
  // Новый уровень открываем с начала страницы, начатый с места, где остановились.
  if (!nodes.some((n) => p.done[n.id])) window.scrollTo(0, 0);
  else if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
}

/**
 * Какой уровень (или блок) показывает путь курса: на странице всегда только он один.
 * key — имя для памяти, of(node) — уровень шага, nodes — все шаги курса.
 */
const looking = {};
export function pathView(key, nodes, of) {
  const store = `flashy-view-${key}`;
  const saved = () => { try { return localStorage.getItem(store) || ''; } catch { return ''; } };
  const open = (k, p) => nodes.some((n) => String(of(n)) === k && !p.done[n.id]);
  const has = (k) => nodes.some((n) => String(of(n)) === k);
  return {
    /** Уровень, который сейчас на экране: выбранный руками, иначе тот, где человек остановился. */
    now(p, current) {
      const s = saved();
      if (looking[key] && has(looking[key])) return looking[key];
      if (s && open(s, p)) return s;
      return String(of(current || nodes[nodes.length - 1]));
    },
    set(k, p) {
      looking[key] = String(k);
      // Пройденный уровень открываем только посмотреть: в следующий раз вернёмся туда, где остановились.
      if (p && open(String(k), p)) { try { localStorage.setItem(store, String(k)); } catch { /* ignore */ } }
    },
    list: (k) => nodes.filter((n) => String(of(n)) === String(k)),
    /** С какого шага продолжать внутри уровня. */
    next(k, p, current) {
      if (current && String(of(current)) === String(k)) return current;
      const ns = this.list(k);
      let last = -1;
      ns.forEach((n, i) => { if (p.done[n.id]) last = i; });
      return ns.slice(last + 1).find((n) => !p.done[n.id]) || ns.find((n) => !p.done[n.id]) || null;
    },
  };
}
/** Кнопка в конце пути: следующий уровень. */
export const nextLevelBtn = (k, name) => `<button type="button" class="cz-btn ghost lv-next" data-to-level="${esc(String(k))}"><span><small>Дальше</small>${esc(name)}</span>${ic('next')}</button>`;
