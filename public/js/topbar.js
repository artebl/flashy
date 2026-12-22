/*
 * Верхняя панель как в Duolingo: флаг текущего курса (открывает список курсов и карточек),
 * серия, опыт, лига, заморозки и настройки. Одна на всё приложение, страницы курсов
 * только сообщают ей, какой курс открыт и что делать по кнопкам настроек и заморозки.
 */
import { state, esc, $, $$, go, plural } from './core.js';
import { ic } from './bao.js';
import { nyOn, setNewYear } from './newyear.js';

/** Курсы приложения. store: ключ прогресса в localStorage (как в модулях курсов). */
export const COURSES = [
  { id: 'en', name: 'Английский', flag: 'gb', href: '#/en', store: 'flashy-course-en', levels: true },
  { id: 'hsk', name: 'Китайский', flag: 'cn', href: '#/course', store: 'flashy-course-hsk1', levels: true },
  { id: 'hist', name: 'История', flag: 'hist', href: '#/ege/hist', store: 'flashy-course-ege-hist', tag: 'ЕГЭ' },
  { id: 'soc', name: 'Общество', flag: 'soc', href: '#/ege/soc', store: 'flashy-course-ege-soc', tag: 'ЕГЭ' },
];
const byId = (id) => COURSES.find((c) => c.id === id);
const FREEZE_MAX = 2;

/* ---------------------------------------------------------------- флаги */
/** Флаги и значки курсов: свои SVG в одном размере 36×27, скругление как у плашек. */
export function flag(kind, cls = '') {
  const body = {
    cn: `<rect width="36" height="27" fill="#E5384F"/><path fill="#FFD23F" d="M7.5 4.2l1.5 4.5h4.7L9.9 11.5l1.4 4.5-3.8-2.8-3.8 2.8 1.4-4.5-3.8-2.8h4.7z"/>
      <circle cx="15.5" cy="4.5" r="1.3" fill="#FFD23F"/><circle cx="18" cy="7.8" r="1.3" fill="#FFD23F"/><circle cx="18" cy="11.8" r="1.3" fill="#FFD23F"/><circle cx="15.5" cy="15" r="1.3" fill="#FFD23F"/>`,
    gb: `<rect width="36" height="27" fill="#2453A6"/><path d="M0 0l36 27M36 0L0 27" stroke="#fff" stroke-width="5.5"/><path d="M0 0l36 27M36 0L0 27" stroke="#E5384F" stroke-width="2"/>
      <path d="M18 0v27M0 13.5h36" stroke="#fff" stroke-width="8"/><path d="M18 0v27M0 13.5h36" stroke="#E5384F" stroke-width="4.5"/>`,
    hist: `<rect width="36" height="27" fill="#D72101"/><g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 21h16M11.5 18h13M18 5l8 4H10z"/><path d="M13 9.5V18M18 9.5V18M23 9.5V18"/></g>`,
    soc: `<rect width="36" height="27" fill="#0078BD"/><g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5v17M13 22h10M10 8h16"/><path d="M10 8l-3.5 7h7zM26 8l-3.5 7h7z"/></g>`,
    cards: `<rect width="36" height="27" fill="#FFB948"/><g fill="none" stroke="#452800" stroke-width="2.2" stroke-linejoin="round"><rect x="10" y="8" width="13" height="13" rx="2.5"/><path d="M14 5h10a2.5 2.5 0 0 1 2.5 2.5V17"/></g>`,
    none: '<rect width="36" height="27" fill="#DEDAD2"/><path d="M18 8v11M12.5 13.5h11" stroke="#6C6962" stroke-width="2.4" stroke-linecap="round"/>',
  }[kind] || '';
  return `<svg class="flag ${cls}" viewBox="0 0 36 27" aria-hidden="true" focusable="false"><clipPath id="fc-${kind}"><rect width="36" height="27" rx="6"/></clipPath><g clip-path="url(#fc-${kind})">${body}</g></svg>`;
}

/* ---------------------------------------------------------------- данные */
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yesterdayKey = () => { const d = new Date(); d.setDate(d.getDate() - 1); return todayKey(d); };
function readJson(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function writeJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* приватный режим */ } }

/** Сохранённый прогресс курса как есть. */
function progressOf(id) {
  const c = byId(id);
  // У китайского прогресс свой на каждом уровне HSK: берём текущий уровень.
  const store = c && c.id === 'hsk' ? `flashy-course-hsk${(() => { try { return Number(localStorage.getItem('flashy-hsk-level')) || 1; } catch { return 1; } })()}` : c && c.store;
  return (store && readJson(store)) || {};
}
/** Серия, опыт и заморозки курса прямо из сохранённого прогресса. */
export function courseStats(id) {
  const p = progressOf(id);
  const s = p.streak || {};
  const streak = s.last === todayKey() || s.last === yesterdayKey() ? s.count || 0 : 0;
  const done = Object.keys(p.done || {}).length;
  return { streak, xp: p.xp || 0, freeze: p.freeze ? p.freeze.n : 1, done, today: s.last === todayKey(), started: done > 0 || (p.xp || 0) > 0 };
}
/** Что курс сам рассказал о себе: подпись уровня и прогресс до следующего. */
export const courseInfo = (id) => readJson(`flashy-cinfo-${id}`) || {};
export function currentCourse() {
  let id = '';
  try { id = localStorage.getItem('flashy-last-course') || ''; } catch { /* ignore */ }
  return byId(id) ? id : '';
}
const labelOf = (id) => courseInfo(id).label || (byId(id).tag || '');

/* ---------------------------------------------------------------- мои курсы */
/** Курсы, которые человек добавил: остаются в переключателе, даже если прогресса ещё нет. */
export function myCourses() {
  let ids = readJson('flashy-my-courses');
  if (!Array.isArray(ids)) {
    // Первый запуск после обновления: берём текущий и начатые курсы.
    const cur = currentCourse();
    ids = COURSES.filter((c) => c.id === cur || courseStats(c.id).started).map((c) => c.id);
    writeJson('flashy-my-courses', ids);
  }
  return ids.filter(byId);
}
export function addCourse(id) {
  if (!byId(id)) return;
  const ids = myCourses();
  if (!ids.includes(id)) writeJson('flashy-my-courses', [...ids, id]);
}

/* ---------------------------------------------------------------- состояние */
let handlers = {};   // { onSettings, onFreeze } открытого курса
let mode = '';       // course | cards | ''

/** Страница курса сообщает панели о себе. info: { label, from, to, pct }. */
/** Цвет шкафа по курсу: панели, главная, урок. На карточках и в настройках остаётся цвет последнего курса. */
const BAR = { hsk: '#560A09', en: '#0B234F', hist: '#063526', soc: '#2B1244' };
export function setLook() {
  const id = currentCourse(), look = BAR[id] ? id : 'hsk';
  document.documentElement.dataset.lx = look;
  const m = $('meta[name="theme-color"]');
  if (m) m.content = BAR[look];
}
export function setCourse(id, { onSettings, onFreeze, info } = {}) {
  if (info) writeJson(`flashy-cinfo-${id}`, { ...courseInfo(id), ...info });
  handlers = { onSettings, onFreeze };
  draw();
}
/** Роутер: смена страницы сбрасывает обработчики прошлого курса. */
export function onRoute(m) {
  mode = m;
  handlers = {};
  closeMenu();
  draw();
}

/* ---------------------------------------------------------------- отрисовка */
export function draw() {
  const root = $('#topbar');
  if (!root) return;
  const id = currentCourse();
  const st = id ? courseStats(id) : { streak: 0, xp: 0, freeze: 1 };
  const inCards = mode === 'cards';
  const u = state.user;
  const flagKind = inCards ? 'cards' : id ? byId(id).flag : 'none';
  const label = inCards ? 'Карточки' : id ? labelOf(id) : 'Курсы';
  root.innerHTML = `
    <button class="tb-course" type="button" data-tb-menu aria-haspopup="true" aria-expanded="${menuOpen()}" aria-label="Курсы и карточки: ${esc(inCards ? 'карточки' : id ? byId(id).name : 'выбрать курс')}">
      ${flag(flagKind)}<b>${esc(label)}</b>${ic('down', 'tb-caret')}</button>
    <button class="tb-stat streak${st.today ? ' lit' : ''}" type="button" data-tb-streak title="Дней подряд" aria-haspopup="dialog" aria-label="Серия: ${st.streak}">${ic('flame')}<b>${st.streak}</b></button>
    <button class="tb-stat xp" type="button" data-tb-xp title="Опыт" aria-haspopup="dialog" aria-label="Опыт: ${st.xp}">${ic('bolt')}<b>${st.xp}</b></button>
    <a class="tb-stat league" href="#/course/league" title="Недельная лига" aria-label="Недельная лига">${ic('trophy')}</a>
    <button class="tb-stat ice${st.freeze ? ' lit' : ''}" type="button" data-tb-freeze title="Заморозки серии" aria-label="Заморозки серии: ${st.freeze}">${ic('ice')}<b>${st.freeze}</b></button>
    <button class="tb-gear" type="button" data-tb-settings title="Настройки" aria-label="Настройки">${ic('gear')}</button>
    ${u ? `<a class="tb-user" href="#/settings" title="Аккаунт"><span class="nav-ava">${esc(u.username.slice(0, 1).toUpperCase())}</span><span class="nav-name">${esc(u.username)}</span></a>`
      : '<a class="tb-login cz-btn ghost small" href="#/login">Войти</a>'}`;
  $('[data-tb-menu]', root).onclick = () => (menuOpen() ? closeMenu() : openMenu());
  $('[data-tb-settings]', root).onclick = () => { closeMenu(); handlers.onSettings ? handlers.onSettings() : openSheet(); };
  $('[data-tb-streak]', root).onclick = () => { closeMenu(); openStreak(id); };
  $('[data-tb-xp]', root).onclick = () => { closeMenu(); openXp(id); };
  $('[data-tb-freeze]', root).onclick = () => { closeMenu(); handlers.onFreeze ? handlers.onFreeze() : openFreezeInfo(st.freeze); };
}

/* ---------------------------------------------------------------- меню курсов */
const menuOpen = () => !!document.querySelector('.tb-menu-wrap:not(.out)');
export function closeMenu() {
  const w = document.querySelector('.tb-menu-wrap:not(.out)');
  if (!w) return;
  w.classList.add('out');
  const b = $('[data-tb-menu]');
  if (b) b.setAttribute('aria-expanded', 'false');
  w.closing = setTimeout(() => w.remove(), 200);
  document.removeEventListener('keydown', onKey);
}
const onKey = (e) => { if (e.key === 'Escape') closeMenu(); };

function openMenu() {
  const leaving = document.querySelector('.tb-menu-wrap.out');
  if (leaving) {
    clearTimeout(leaving.closing);
    leaving.classList.remove('out');
    $('[data-tb-menu]').setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onKey);
    return;
  }
  const cur = currentCourse();
  const mine = myCourses().map(byId);
  const tile = (c) => `<a class="tb-tile${c.id === cur && mode !== 'cards' ? ' on' : ''}" href="${c.href}" data-close>
      <span class="tb-tile-f">${flag(c.flag)}</span><b>${esc(c.name)}</b><small>${esc(labelOf(c.id) || 'с нуля')}</small></a>`;
  const info = cur ? courseInfo(cur) : {};
  const pct = Math.max(0, Math.min(100, Math.round(info.pct || 0)));
  const levelBox = cur ? `<div class="tb-level">
      <div class="tb-level-row"><b>${esc(info.from || labelOf(cur))}</b>
        <span class="tb-level-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Прогресс уровня"><span style="width:${Math.max(pct, 3)}%"></span></span>
        <b>${esc(info.to || '')}</b></div>
      ${byId(cur).levels ? `<a class="tb-level-link" href="#/level/${cur}" data-close>Сменить уровень</a>` : `<span class="tb-level-note">Пройдено ${pct}% курса</span>`}</div>` : '';
  const w = document.createElement('div');
  w.className = 'tb-menu-wrap';
  w.innerHTML = `<div class="tb-menu" role="dialog" aria-label="Курсы и карточки">
      <div class="tb-menu-in">
        <div class="tb-tiles">${mine.map(tile).join('')}
          <button type="button" class="tb-tile add" data-add><span class="tb-tile-f">${ic('plus')}</span><b>Курс</b><small>добавить</small></button></div>
        ${levelBox}
        <h3 class="tb-h">Карточки</h3>
        <div class="tb-tiles cards">
          <a class="tb-tile${mode === 'cards' ? ' on' : ''}" href="#/cards" data-close><span class="tb-tile-ic c-jade">${ic('cards')}</span><b>Мои наборы</b></a>
          <a class="tb-tile" href="#/create" data-close><span class="tb-tile-ic c-sky">${ic('plus')}</span><b>Создать</b></a>
          <a class="tb-tile" href="#/review" data-close><span class="tb-tile-ic c-plum">${ic('repeat')}</span><b>Повторить</b></a>
          <a class="tb-tile" href="#/ege/${cur === 'soc' ? 'soc' : 'hist'}/exam/build" data-close><span class="tb-tile-ic c-hurma">${ic('layers')}</span><b>Вариант ЕГЭ</b></a>
        </div>
      </div></div><div class="tb-dim" data-dim></div>`;
  document.body.append(w);
  $('[data-tb-menu]').setAttribute('aria-expanded', 'true');
  $('[data-dim]', w).onclick = closeMenu;
  $$('[data-close]', w).forEach((a) => a.addEventListener('click', () => setTimeout(closeMenu, 0)));
  $('[data-add]', w).onclick = () => { closeMenu(); openPicker(); };
  document.addEventListener('keydown', onKey);
}

/* ---------------------------------------------------------------- выбор нового курса */
const GROUPS = [['Языки', ['en', 'hsk']], ['ЕГЭ', ['hist', 'soc']]];
const FULL = { en: 'Английский', hsk: 'Китайский', hist: 'История', soc: 'Обществознание' };
const SUB = { en: 'С нуля до C1', hsk: 'HSK 1–4', hist: 'ЕГЭ', soc: 'ЕГЭ' };
/** Полноэкранный список курсов: выбрали, «Продолжить», и для нового курса вопрос об уровне. */
export function openPicker() {
  const mine = myCourses();
  let chosen = '';
  const v = document.createElement('div');
  v.className = 'tb-pick';
  v.setAttribute('role', 'dialog');
  v.setAttribute('aria-modal', 'true');
  v.setAttribute('aria-label', 'Курсы');
  v.innerHTML = `<div class="tb-pick-top"><button type="button" class="tb-pick-x" data-x aria-label="Закрыть">${ic('close')}</button><h2>Курсы</h2></div>
    <div class="tb-pick-list" role="radiogroup" aria-label="Курсы">${GROUPS.map(([h, ids], gi) => `<h3>${esc(h)}</h3>${ids.map((id, i) => `<button type="button" class="tb-pick-row" data-id="${id}" role="radio" aria-checked="false" style="--i:${gi * 2 + i}">
      ${flag(byId(id).flag)}<span><b>${esc(FULL[id])}</b><small>${esc(SUB[id])}</small></span>${mine.includes(id) ? '<em>ваш курс</em>' : ''}</button>`).join('')}`).join('')}</div>
    <div class="tb-pick-foot"><button type="button" class="cz-btn" data-go disabled>Продолжить</button></div>`;
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const close = () => {
    document.removeEventListener('keydown', key, true);
    v.classList.add('out');
    setTimeout(() => v.parentNode && v.parentNode.removeChild(v), 200);
  };
  $$('.tb-pick-row', v).forEach((b) => (b.onclick = () => {
    chosen = b.dataset.id;
    $$('.tb-pick-row', v).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    $('[data-go]', v).disabled = false;
  }));
  $('[data-go]', v).onclick = () => {
    if (!chosen) return;
    close();
    // Уже добавленный курс просто открываем; новый сначала спрашивает уровень.
    go(mine.includes(chosen) ? byId(chosen).href : `#/level/${chosen}`);
  };
  $('[data-x]', v).onclick = close;
  document.addEventListener('keydown', key, true);
  document.body.append(v);
  $('[data-x]', v).focus();
}

/* ---------------------------------------------------------------- настройки */
function themeNow() { try { return localStorage.getItem('flashy-theme') || 'auto'; } catch { return 'auto'; } }
/** Общий блок любых настроек: тема и аккаунт. Вставляется и в настройки курсов. */
export function commonSettingsHtml() {
  const t = themeNow();
  const u = state.user;
  return `<h3 class="cz-set-h">Тема</h3>
    <div class="cz-seg three" role="radiogroup" aria-label="Тема">${[['light', 'Светлая', 'sun'], ['dark', 'Тёмная', 'moon'], ['auto', 'Как в системе', 'phone']].map(([k, l, i]) =>
      `<button type="button" role="radio" aria-checked="${t === k}" class="${t === k ? 'on' : ''}" data-theme="${k}">${ic(i)}<span>${l}</span></button>`).join('')}</div>
    <label class="cz-switch"><input type="checkbox" data-ny ${nyOn() ? 'checked' : ''}><span></span>Новогоднее оформление</label>
    <h3 class="cz-set-h">Аккаунт</h3>
    ${u ? `<a class="tb-acc" href="#/settings" data-acc><span class="nav-ava">${esc(u.username.slice(0, 1).toUpperCase())}</span><span><b>${esc(u.username)}</b><small>Пароль, приложение, выход</small></span>${ic('next')}</a>`
      : `<p class="cz-set-note">Войдите, чтобы прогресс и карточки были на всех устройствах.</p>
        <div class="tb-acc-btns"><a class="cz-btn small" href="#/login" data-acc>Войти</a><a class="cz-btn ghost small" href="#/register" data-acc>Создать аккаунт</a></div>`}`;
}
export function bindCommonSettings(root, close) {
  const ny = $('[data-ny]', root);
  if (ny) ny.onchange = () => setNewYear(ny.checked);
  $$('[data-theme]', root).forEach((b) => (b.onclick = () => {
    const k = b.dataset.theme;
    try { k === 'auto' ? localStorage.removeItem('flashy-theme') : localStorage.setItem('flashy-theme', k); } catch { /* ignore */ }
    document.documentElement.classList.add('theme-anim');
    window.__applyTheme && window.__applyTheme();
    setTimeout(() => document.documentElement.classList.remove('theme-anim'), 400);
    $$('[data-theme]', root).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
  }));
  $$('[data-acc]', root).forEach((a) => a.addEventListener('click', () => close && close()));
}

/** Окно поверх страницы. learn — адрес курса: тогда рядом с «Готово» есть «Заниматься». */
function sheet(html, learn = '') {
  const from = document.activeElement;
  const bg = document.createElement('div');
  bg.className = 'modal-backdrop';
  bg.innerHTML = `<div class="modal cz-modal" role="dialog" aria-modal="true">${html}<div class="row end"><button class="cz-btn small${learn ? ' ghost' : ''}" data-close>Готово</button>${learn ? `<a class="cz-btn small" href="${learn}" data-shut>Заниматься</a>` : ''}</div></div>`;
  document.body.append(bg);
  const esc1 = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { document.removeEventListener('keydown', esc1); bg.remove(); if (from && from.isConnected) from.focus({ preventScroll: true }); };
  document.addEventListener('keydown', esc1);
  $('[data-close]', bg).onclick = close;
  $$('[data-shut]', bg).forEach((a) => a.addEventListener('click', () => setTimeout(close, 0)));
  bg.onclick = (ev) => { if (ev.target === bg) close(); };
  $('[data-close]', bg).focus({ preventScroll: true });
  return { bg, close };
}
/** Настройки вне курса: тема и аккаунт. */
export function openSheet() {
  const { bg, close } = sheet(`<h2>Настройки</h2>${commonSettingsHtml()}`);
  bindCommonSettings(bg, close);
}
function openFreezeInfo(n) {
  sheet(`<div class="cz-freeze-ic">${ic('ice')}<b>${n}/${FREEZE_MAX}</b></div><h2>Заморозки серии</h2>
    <p>Если пропустите день, заморозка сработает сама и огонёк не погаснет. Новую дают за каждую неделю без пропусков и за подарки на дорожке.</p>`);
}

/* ---------------------------------------------------------------- серия и опыт */
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
/** Самая длинная серия за всё время: дни занятий и дни под заморозкой подряд. */
function bestStreak(p, now) {
  const days = [...new Set([...Object.keys(p.days || {}).filter((k) => p.days[k] > 0), ...Object.keys(p.frozen || {})])].sort();
  let best = now, run = 0, prev = 0;
  for (const k of days) {
    const t = Math.round(Date.parse(k + 'T12:00:00Z') / 864e5);
    run = t - prev === 1 ? run + 1 : 1;
    prev = t;
    best = Math.max(best, run);
  }
  return best;
}
/** Нажали на огонёк: календарь занятий, рекорд и заморозки. */
function openStreak(id) {
  const p = id ? progressOf(id) : {}, st = id ? courseStats(id) : { streak: 0, freeze: 1, today: false };
  const now = new Date();
  let y = now.getFullYear(), m = now.getMonth();
  const tip = st.today ? 'Сегодня уже позанимались, огонёк горит.' : st.streak ? 'Пройдите сегодня урок, чтобы огонёк не погас.' : 'Пройдите урок, и огонёк загорится.';
  const { bg, close } = sheet(`<div class="st-head"><span class="st-flame${st.streak ? '' : ' off'}">${ic('flame')}</span><div><h2>${plural(st.streak, 'день', 'дня', 'дней')} подряд</h2><p>${tip}</p></div></div>
    <div class="st-cal"><div class="st-nav"><button type="button" data-prev aria-label="Прошлый месяц">${ic('back')}</button><b data-month></b><button type="button" data-next aria-label="Следующий месяц">${ic('next')}</button></div>
      <div class="st-grid" data-grid></div></div>
    <div class="st-nums"><div><b>${bestStreak(p, st.streak)}</b><span>рекорд</span></div><div><b data-active></b><span>за месяц</span></div><button type="button" data-ice><b>${ic('ice')}${st.freeze}</b><span>заморозки</span></button></div>`, st.today || !id ? '' : byId(id).href);
  const draw = () => {
    const first = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate();
    let active = 0, cells = '';
    for (let d = 1; d <= n; d++) {
      const k = todayKey(new Date(y, m, d)), on = (p.days || {})[k] > 0, fr = !on && (p.frozen || {})[k];
      if (on) active++;
      cells += `<span class="${on ? 'on' : fr ? 'ice' : ''}${k === todayKey() ? ' today' : ''}"${d === 1 ? ` style="grid-column:${first + 1}"` : ''} aria-label="${d}${on ? ', было занятие' : fr ? ', заморозка' : ''}">${fr ? ic('ice') : d}</span>`;
    }
    $('[data-month]', bg).textContent = `${MONTHS[m]} ${y}`;
    $('[data-grid]', bg).innerHTML = WEEK.map((w) => `<i>${w}</i>`).join('') + cells;
    $('[data-active]', bg).textContent = active;
    $('[data-next]', bg).disabled = y === now.getFullYear() && m === now.getMonth();
  };
  $('[data-prev]', bg).onclick = () => { if (--m < 0) { m = 11; y--; } draw(); };
  $('[data-next]', bg).onclick = () => { if (++m > 11) { m = 0; y++; } draw(); };
  $('[data-ice]', bg).onclick = () => { close(); handlers.onFreeze ? handlers.onFreeze() : openFreezeInfo(st.freeze); };
  draw();
}
/** Нажали на молнию: опыт за неделю столбиками, цель дня и дорога в лигу. */
function openXp(id) {
  const p = id ? progressOf(id) : {}, days = p.days || {};
  const goal = (p.settings && p.settings.goal) || 30, got = days[todayKey()] || 0;
  const list = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return { name: WEEK[(d.getDay() + 6) % 7], xp: days[todayKey(d)] || 0, today: i === 6 }; });
  const max = Math.max(goal, ...list.map((x) => x.xp)), sum = list.reduce((a, x) => a + x.xp, 0);
  sheet(`<div class="st-head"><span class="st-bolt">${ic('bolt')}</span><div><h2>${p.xp || 0} XP</h2><p>Опыт за уроки, карточки и тренировки.</p></div></div>
    <div class="st-goal"><div><b>Цель дня</b><span>${Math.min(got, goal)} / ${goal} XP</span></div><div class="cz-meter"><span style="width:${Math.min(100, (got / goal) * 100)}%"></span></div>
      <p>${got >= goal ? 'Цель выполнена!' : `Ещё ${goal - got} XP, и цель выполнена.`}</p></div>
    <div class="st-week"><div class="st-week-h"><b>За неделю</b><span>${sum} XP</span></div>
      <div class="st-bars">${list.map((x) => `<div class="${x.today ? 'today' : ''}${x.xp >= goal ? ' met' : ''}"><small>${x.xp || ''}</small><i style="height:${x.xp ? Math.max(8, Math.round((x.xp / max) * 92)) : 4}px"></i><b>${x.name}</b></div>`).join('')}</div></div>
    <a class="st-link" href="#/course/league" data-shut>${ic('trophy')}<span><b>Недельная лига</b><small>Сравнить свой опыт с другими</small></span>${ic('next')}</a>`, got >= goal || !id ? '' : byId(id).href);
}

/* ---------------------------------------------------------------- главная */
/** Главная открывает последний курс сразу, как Duolingo. Новичку показываем выбор курса. */
export function homeTarget() {
  const id = currentCourse();
  return id ? byId(id).href : '#/courses';
}

