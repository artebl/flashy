/*
 * Навигация внизу экрана: одна полоса из двух половин. Открыт курс: слева маленькие иконки его разделов,
 * справа большая кнопка «Карточки». Открыты карточки: наоборот, слева большая кнопка «Курс», справа режимы
 * карточек. Здесь же свайп между разделами курса и выбор уровня по нажатию на плашку урока.
 */
import { esc, $, $$ } from './core.js';
import { ic } from './bao.js';
import { sfx, haptic } from './fx.js';
import { COURSES, currentCourse, flag } from './topbar.js';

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
  return /^\/(cards|library|search|import|stats|users|folders|classes|join|sets)/.test(path) ? 'cards' : 'course';
}
/** Раздел, которому принадлежит страница: сначала точное совпадение, потом самое длинное начало адреса. */
const activeOf = (list, path) => (list.find((x) => x[0] === path) || list.filter((x) => path.startsWith(x[0] + '/')).sort((a, b) => b[0].length - a[0].length)[0] || [])[0];

let barSide = '', here = '/';
/** Роутер: перерисовать полосу под новую страницу. */
export function drawBar(path) {
  here = path;
  const side = sideOf(path);
  const id = currentCourse();
  let bar = $('#botbar');
  document.body.classList.toggle('has-bar', !!side);
  document.documentElement.classList.toggle('side', !!side); // на компьютере полоса становится меню слева
  document.body.classList.toggle('can-swipe', seqAt() >= 0);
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
  const on = MORE.some((x) => x[0] === path) ? '' : side === 'course' ? activeOf(list, path) : setId ? '' : path === HUB ? HUB : '';
  const icons = `<div class="bb-set">${list.map(([href, icon, name, full], i) => `<a href="#${href}" class="${href === on ? 'on' : ''}" style="--i:${i}"${href === on ? ' aria-current="page"' : ''}${full ? ` aria-label="${full}"` : ''}><span class="bb-ic">${ic(icon)}</span><span>${name}</span></a>`).join('')}</div>`;
  const c = COURSES.find((x) => x.id === id);
  const big = side === 'course'
    ? `<a class="bb-big" href="#${HUB}">${ic('cards')}<span>Карточки</span></a>`
    : `<a class="bb-big" href="${c ? c.href : '#/courses'}">${c ? flag(c.flag) : ic('path')}<span>${c ? 'Курс' : 'Курсы'}</span></a>`;
  bar.hidden = false;
  bar.innerHTML = `<div class="bb-in">${side === 'course' ? icons + big : big + icons}</div>
    <div class="bb-more">${MORE.map(([href, icon, name]) => `<a href="#${href}" class="${path === href ? 'on' : ''}"${path === href ? ' aria-current="page"' : ''}><span class="bb-ic">${ic(icon)}</span><span>${name}</span></a>`).join('')}</div>`;
  // Половины меняются ролями только при переходе между курсом и карточками: тогда и анимация.
  bar.className = barSide && barSide !== side ? `turn to-${side}` : '';
  barSide = side;
}
/** Порядок экранов для свайпа: разделы курса, последними карточки. */
const seq = () => { const list = SECTIONS[currentCourse()]; return list ? [...list.map((x) => x[0]), HUB] : []; };
const seqAt = () => seq().indexOf(here);

/* ---------------------------------------------------------------- свайп между разделами */
const EDGE = 24; // у края экрана телефон сам листает назад
let g = null, swallowUntil = 0;
const app = () => $('#app');
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Жест начался там, где палец нужен для другого: поле ввода, лента, карта. */
function taken(el) {
  if (el.closest('input, textarea, select, [contenteditable], [data-noswipe]')) return true;
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.touchAction === 'none') return true;
    if (/auto|scroll/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) return true;
  }
  return false;
}
function neighbours() {
  const list = seq(), i = seqAt(), page = $('.cz-page, .fc-page', app());
  return i < 0 || !page ? null : { page, prev: list[i - 1], next: list[i + 1] };
}
/** Роутер спрашивает, с какой стороны въезжает новая страница: next, prev или пусто. */
let slide = '';
export function takeSlide() { const s = slide; slide = ''; return s; }

function down(e) {
  if (e.pointerType === 'mouse') return;
  if (!e.isPrimary) { cancel(); return; }
  if (g || e.clientX < EDGE || e.clientX > innerWidth - EDGE) return;
  if (document.querySelector('.modal-backdrop, .tb-pick:not(.out), .tb-menu-wrap:not(.out)')) return;
  const nb = neighbours();
  if (!nb || !nb.page.contains(e.target) || taken(e.target)) return;
  g = { ...nb, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, lock: false, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
}
function move(e) {
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.lock) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    g.lock = true;
    g.x = e.clientX; // страница трогается с места без рывка
    g.page.classList.add('swiping');
    g.page.style.transition = 'none';
  }
  const dt = e.timeStamp - g.lastT;
  if (dt > 0) { g.v = 0.6 * ((e.clientX - g.lastX) / dt) + 0.4 * g.v; g.lastX = e.clientX; g.lastT = e.timeStamp; }
  g.dx = e.clientX - g.x;
  const free = g.dx < 0 ? g.next : g.prev;
  // Дальше листать некуда: страница тянется туго, как резинка.
  g.page.style.transform = `translateX(${free ? g.dx : Math.sign(g.dx) * 60 * (1 - Math.exp(-Math.abs(g.dx) / 160))}px)`;
}
function back(s) {
  s.page.style.transition = still() ? 'none' : 'transform .22s cubic-bezier(.2, 1.3, .4, 1)';
  s.page.style.transform = '';
  setTimeout(() => { s.page.classList.remove('swiping'); s.page.style.transition = ''; }, 230);
}
function cancel() {
  if (!g) return;
  const s = g;
  g = null;
  if (s.lock) back(s);
}
function up(e) {
  if (!g || e.pointerId !== g.id) return;
  const s = g;
  if (!s.lock) { g = null; return; }
  swallowUntil = performance.now() + 350;
  const dir = s.dx < 0 ? 'next' : 'prev', link = s[dir];
  const flick = Math.abs(s.v) > 0.35 && Math.sign(s.v) === Math.sign(s.dx) && Math.abs(s.dx) > 24 && e.timeStamp - s.lastT < 80;
  if (!link || !(flick || Math.abs(s.dx) > innerWidth * 0.28)) { cancel(); return; }
  g = null;
  haptic('tap');
  const leave = () => { slide = dir; location.hash = `#${link}`; };
  if (still()) { leave(); return; }
  // Быстро махнули: страница уходит с той же скоростью.
  const ms = Math.round(Math.max(90, Math.min(160, (innerWidth - Math.abs(s.dx)) / Math.max(2, Math.abs(s.v)))));
  s.page.style.transition = `transform ${ms}ms cubic-bezier(.3, .5, .6, 1)`;
  s.page.style.transform = `translateX(${dir === 'next' ? '-100vw' : '100vw'})`;
  setTimeout(leave, ms - 10);
}
export function initSwipe() {
  const root = app();
  root.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  // Палец, который листал страницу, не нажимает на то, что под ним оказалось.
  root.addEventListener('click', (e) => { if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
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
